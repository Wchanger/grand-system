/* =============================================================================
 *  GRAND SYSTEM: WORLD-SEEKER PROTOCOL — API server
 *  Express + PostgreSQL (Supabase or any Postgres) + Claude AI Game Master
 *
 *  Run:   cp .env.example .env   (set DATABASE_URL, optionally ANTHROPIC_API_KEY)
 *         psql "$DATABASE_URL" -f db/schema.sql
 *         npm run server
 *  Then set VITE_API_URL=http://localhost:8787 for the frontend.
 *
 *  Canon-quest immutability is enforced by the database trigger
 *  (SQLSTATE GSV01 → HTTP 403); this server also refuses locked edits up front.
 * ========================================================================== */

import "dotenv/config";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import express, { type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import pg from "pg";
import Anthropic from "@anthropic-ai/sdk";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 8787);

// DATE → 'YYYY-MM-DD' strings (avoid timezone shifts); NUMERIC → number.
pg.types.setTypeParser(1082, (v) => v);
pg.types.setTypeParser(1700, (v) => Number(v));

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: /supabase\.co|sslmode=require/.test(process.env.DATABASE_URL ?? "") ? { rejectUnauthorized: false } : undefined,
  max: 10,
});

interface GameMasterConfig {
  model: { id: string; effort: "low" | "medium" | "high" | "xhigh" | "max"; max_tokens: number };
  system_prompt: string;
  user_message_template: string;
  output_schema: Record<string, unknown>;
}
const gm = JSON.parse(readFileSync(join(__dirname, "..", "ai", "ai-gm.json"), "utf8")) as GameMasterConfig;

const app = express();
app.use(cors({ origin: process.env.CORS_ORIGIN?.split(",") ?? true }));
app.use(express.json({ limit: "256kb" }));

/* ---------------------------------------------------------------- helpers */

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

type Handler = (req: Request, res: Response) => Promise<unknown>;
const route = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => fn(req, res).catch(next);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const asUuid = (v: unknown): string | null => (typeof v === "string" && UUID_RE.test(v) ? v : null);
const str = (v: unknown, max = 500) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const int = (v: unknown, lo: number, hi: number, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : fallback;
};
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const FACT_CATS = new Set(["missed", "weed", "tobacco", "urge", "hygiene", "sitting"]);

async function playerId(handle: unknown): Promise<string> {
  const h = str(handle, 32).toLowerCase();
  const { rows } = await pool.query<{ id: string }>("SELECT id FROM players WHERE handle = $1", [h]);
  if (!rows[0]) throw new HttpError(404, `Unknown player "${h}"`);
  return rows[0].id;
}

async function questRow(pid: string, slug: string) {
  const { rows } = await pool.query<{ id: string; is_locked: boolean; xp: number; gold: number; title: string }>(
    "SELECT id, is_locked, xp, gold, title FROM quests WHERE player_id = $1 AND slug = $2",
    [pid, slug],
  );
  if (!rows[0]) throw new HttpError(404, "Quest not found");
  return rows[0];
}

/* ------------------------------------------------------------------ routes */

app.get(
  "/api/health",
  route(async (_req, res) => {
    await pool.query("SELECT 1");
    res.json({ ok: true, db: "up", ai: Boolean(process.env.ANTHROPIC_API_KEY) });
  }),
);

/** Static catalog: verified facts, shop items, destinations. */
app.get(
  "/api/catalog",
  route(async (_req, res) => {
    const [facts, items, dests] = await Promise.all([
      pool.query("SELECT id, category, fact, source, sort FROM fact_warnings ORDER BY category, sort"),
      pool.query("SELECT id, title, cost_gold AS cost, pass_minutes AS \"passMin\", description AS desc FROM dopamine_items WHERE active ORDER BY sort"),
      pool.query("SELECT id, name, plan, est_cost_npr AS \"costNpr\" FROM world_destinations ORDER BY sort"),
    ]);
    res.json({ facts: facts.rows, shop: items.rows, destinations: dests.rows });
  }),
);

/** Full app state in the exact shape the frontend stores in localStorage. */
app.get(
  "/api/players/:handle/state",
  route(async (req, res) => {
    const pid = await playerId(req.params.handle);
    const [player, quests, completions, penalties, purchases, media, deposits] = await Promise.all([
      pool.query(
        `SELECT handle, level, xp, total_xp AS "totalXp", hp, gold, travel_fund_npr AS "travelFundNpr",
                travel_goal_npr AS "travelGoalNpr", usd_rate AS "usdRate", mode, mode_auto AS "modeAuto",
                clean_since AS "cleanSince", taper_start AS "taperStart"
           FROM players WHERE id = $1`,
        [pid],
      ),
      pool.query(
        `SELECT slug AS id, title, description, category, xp, gold, duration_min AS "durationMin",
                is_locked AS "isLocked", schedule, steps, created_at AS "createdAt"
           FROM quests WHERE player_id = $1 ORDER BY is_locked DESC, created_at`,
        [pid],
      ),
      pool.query<{ day: string; slugs: string[] }>(
        `SELECT c.completed_on AS day, array_agg(q.slug) AS slugs
           FROM quest_completions c JOIN quests q ON q.id = c.quest_id
          WHERE c.player_id = $1 AND c.completed_on >= CURRENT_DATE - 30
          GROUP BY c.completed_on`,
        [pid],
      ),
      pool.query(
        `SELECT p.id, p.category, p.reason, p.task, coalesce(f.sort, 0) AS "factIndex", p.hp_loss AS "hpLoss",
                p.created_at AS "createdAt", p.paid_at AS "paidAt", p.auto
           FROM penalties p LEFT JOIN fact_warnings f ON f.id = p.fact_warning_id
          WHERE p.player_id = $1 ORDER BY p.created_at DESC LIMIT 200`,
        [pid],
      ),
      pool.query(
        `SELECT pu.id, pu.item_id AS "itemId", d.title, pu.cost_gold AS cost, pu.purchased_at AS at, pu.expires_at AS "expiresAt"
           FROM purchases pu JOIN dopamine_items d ON d.id = pu.item_id
          WHERE pu.player_id = $1 ORDER BY pu.purchased_at DESC LIMIT 100`,
        [pid],
      ),
      pool.query(
        `SELECT id, title, kind, url AS src, youtube_id AS "youtubeId", synth_preset AS preset
           FROM motivation_media WHERE player_id = $1 AND NOT is_builtin ORDER BY created_at`,
        [pid],
      ),
      pool.query(
        `SELECT id, amount_npr AS "amountNpr", note, deposited_at AS at
           FROM travel_deposits WHERE player_id = $1 ORDER BY deposited_at DESC LIMIT 500`,
        [pid],
      ),
    ]);
    res.json({
      player: player.rows[0],
      quests: quests.rows,
      completions: Object.fromEntries(completions.rows.map((r) => [r.day, r.slugs])),
      penalties: penalties.rows,
      purchases: purchases.rows,
      media: media.rows,
      deposits: deposits.rows,
    });
  }),
);

/** Absolute player snapshot from the client (debounced). */
app.patch(
  "/api/players/:handle",
  route(async (req, res) => {
    const pid = await playerId(req.params.handle);
    const b = req.body as Record<string, unknown>;
    const cols: Record<string, unknown> = {
      level: b.level === undefined ? undefined : int(b.level, 1, 10_000, 1),
      xp: b.xp === undefined ? undefined : int(b.xp, 0, 10_000_000, 0),
      total_xp: b.totalXp === undefined ? undefined : int(b.totalXp, 0, 100_000_000, 0),
      hp: b.hp === undefined ? undefined : int(b.hp, 0, 100, 100),
      gold: b.gold === undefined ? undefined : int(b.gold, 0, 100_000_000, 0),
      travel_fund_npr: typeof b.travelFundNpr === "number" && b.travelFundNpr >= 0 ? b.travelFundNpr : undefined,
      travel_goal_npr: typeof b.travelGoalNpr === "number" && b.travelGoalNpr > 0 ? b.travelGoalNpr : undefined,
      usd_rate: typeof b.usdRate === "number" && b.usdRate > 0 ? b.usdRate : undefined,
      mode: b.mode === "pocket" || b.mode === "raid" ? b.mode : undefined,
      mode_auto: typeof b.modeAuto === "boolean" ? b.modeAuto : undefined,
      clean_since: typeof b.cleanSince === "string" && DATE_RE.test(b.cleanSince) ? b.cleanSince : undefined,
      taper_start: typeof b.taperStart === "string" && DATE_RE.test(b.taperStart) ? b.taperStart : undefined,
    };
    const entries = Object.entries(cols).filter(([, v]) => v !== undefined);
    if (entries.length === 0) return res.status(204).end();
    const sets = entries.map(([k], i) => `${k} = $${i + 2}`).join(", ");
    await pool.query(`UPDATE players SET ${sets} WHERE id = $1`, [pid, ...entries.map(([, v]) => v)]);
    res.status(204).end();
  }),
);

/** Create a SIDE quest. Locked quests can only come from schema.sql seeds. */
app.post(
  "/api/quests",
  route(async (req, res) => {
    const b = req.body as Record<string, unknown>;
    const pid = await playerId(b.handle);
    const title = str(b.title, 140);
    if (!title) throw new HttpError(400, "title is required");
    // The client's id becomes the slug, so later PATCH/DELETE/complete calls can address it.
    const id = asUuid(b.id) ?? randomUUID();
    const slug = str(b.id, 64) || id;
    if (slug.startsWith("canon-")) throw new HttpError(400, "The canon- prefix is reserved for System Vow quests");
    const { rows } = await pool.query(
      `INSERT INTO quests (id, player_id, slug, title, category, xp, gold, duration_min, is_locked, schedule)
       VALUES ($1, $2, $3, $4, 'custom', $5, $6, $7, FALSE, 'daily')
       RETURNING slug AS id`,
      [id, pid, slug, title, int(b.xp, 0, 500, 20), int(b.gold, 0, 500, 10), int(b.durationMin, 1, 60, 10)],
    );
    res.status(201).json(rows[0]);
  }),
);

app.patch(
  "/api/quests/:slug",
  route(async (req, res) => {
    const b = req.body as Record<string, unknown>;
    const pid = await playerId(b.handle ?? "zorofan");
    const q = await questRow(pid, req.params.slug!);
    if (q.is_locked) throw new HttpError(403, "SYSTEM VOW — CANNOT EDIT OR DELETE");
    await pool.query(
      `UPDATE quests SET
         title = coalesce($2, title),
         duration_min = coalesce($3, duration_min),
         xp = coalesce($4, xp),
         gold = coalesce($5, gold)
       WHERE id = $1`,
      [
        q.id,
        b.title === undefined ? null : str(b.title, 140) || null,
        b.durationMin === undefined ? null : int(b.durationMin, 1, 60, 10),
        b.xp === undefined ? null : int(b.xp, 0, 500, 0),
        b.gold === undefined ? null : int(b.gold, 0, 500, 0),
      ],
    );
    res.status(204).end();
  }),
);

app.delete(
  "/api/quests/:slug",
  route(async (req, res) => {
    const pid = await playerId(req.query.handle ?? "zorofan");
    const q = await questRow(pid, req.params.slug!);
    if (q.is_locked) throw new HttpError(403, "SYSTEM VOW — CANNOT EDIT OR DELETE");
    await pool.query("DELETE FROM quests WHERE id = $1", [q.id]); // trigger double-checks
    res.status(204).end();
  }),
);

app.post(
  "/api/quests/:slug/complete",
  route(async (req, res) => {
    const b = req.body as Record<string, unknown>;
    const pid = await playerId(b.handle);
    const q = await questRow(pid, req.params.slug!);
    const day = typeof b.date === "string" && DATE_RE.test(b.date) ? b.date : null;
    const { rowCount } = await pool.query(
      `INSERT INTO quest_completions (player_id, quest_id, completed_on, xp_awarded, gold_awarded)
       VALUES ($1, $2, coalesce($3::date, (now() AT TIME ZONE 'Asia/Kathmandu')::date), $4, $5)
       ON CONFLICT (quest_id, completed_on) DO NOTHING`,
      [pid, q.id, day, q.xp, q.gold],
    );
    res.json({ ok: true, alreadyCompleted: rowCount === 0 });
  }),
);

app.post(
  "/api/penalties",
  route(async (req, res) => {
    const b = req.body as Record<string, unknown>;
    const pid = await playerId(b.handle);
    const category = str(b.category, 20);
    if (!FACT_CATS.has(category)) throw new HttpError(400, "invalid category");
    const hpLoss = int(b.hpLoss, 0, 100, 20);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const { rows } = await client.query(
        `INSERT INTO penalties (id, player_id, category, reason, task, fact_warning_id, hp_loss, auto)
         VALUES (coalesce($1::uuid, gen_random_uuid()), $2, $3, $4, $5,
                 (SELECT id FROM fact_warnings WHERE category = $3 AND sort = $6), $7, $8)
         RETURNING id`,
        [asUuid(b.id), pid, category, str(b.reason) || category, str(b.task) || "10-minute walk", int(b.factIndex, 0, 50, 0), hpLoss, b.auto === true],
      );
      await client.query("UPDATE players SET hp = GREATEST(0, hp - $2) WHERE id = $1", [pid, hpLoss]);
      await client.query("COMMIT");
      res.status(201).json(rows[0]);
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    } finally {
      client.release();
    }
  }),
);

app.patch(
  "/api/penalties/:id/pay",
  route(async (req, res) => {
    const id = asUuid(req.params.id);
    if (!id) throw new HttpError(400, "invalid id");
    const { rows } = await pool.query<{ player_id: string }>(
      "UPDATE penalties SET paid_at = now() WHERE id = $1 AND paid_at IS NULL RETURNING player_id",
      [id],
    );
    if (rows[0]) await pool.query("UPDATE players SET hp = LEAST(100, hp + 10) WHERE id = $1", [rows[0].player_id]);
    res.status(204).end();
  }),
);

/** Purchases: the DB trigger refuses them while HP < 50 or a penalty is unpaid (SQLSTATE GSS01 → 409). */
app.post(
  "/api/purchases",
  route(async (req, res) => {
    const b = req.body as Record<string, unknown>;
    const pid = await playerId(b.handle);
    const { rows } = await pool.query(
      `INSERT INTO purchases (id, player_id, item_id, cost_gold, expires_at)
       SELECT coalesce($1::uuid, gen_random_uuid()), $2, d.id, d.cost_gold,
              CASE WHEN d.pass_minutes IS NULL THEN NULL ELSE now() + make_interval(mins => d.pass_minutes) END
         FROM dopamine_items d WHERE d.id = $3 AND d.active
       RETURNING id, expires_at AS "expiresAt"`,
      [asUuid(b.id), pid, str(b.itemId, 40)],
    );
    if (!rows[0]) throw new HttpError(404, "Unknown shop item");
    res.status(201).json(rows[0]);
  }),
);

app.post(
  "/api/media",
  route(async (req, res) => {
    const b = req.body as Record<string, unknown>;
    const pid = await playerId(b.handle);
    const kind = str(b.kind, 10);
    if (!["youtube", "audio", "video"].includes(kind)) throw new HttpError(400, "invalid kind");
    const url = str(b.src, 2000);
    if (!/^https?:\/\//i.test(url)) throw new HttpError(400, "src must be an http(s) URL");
    const { rows } = await pool.query(
      `INSERT INTO motivation_media (id, player_id, title, kind, url, youtube_id)
       VALUES (coalesce($1::uuid, gen_random_uuid()), $2, $3, $4, $5, $6) RETURNING id`,
      [asUuid(b.id), pid, str(b.title, 100) || "Track", kind, url, kind === "youtube" ? str(b.youtubeId, 11) || null : null],
    );
    res.status(201).json(rows[0]);
  }),
);

app.patch(
  "/api/media/:id",
  route(async (req, res) => {
    const id = asUuid(req.params.id);
    const title = str((req.body as Record<string, unknown>).title, 100);
    if (!id || !title) throw new HttpError(400, "invalid id or title");
    await pool.query("UPDATE motivation_media SET title = $2 WHERE id = $1 AND NOT is_builtin", [id, title]);
    res.status(204).end();
  }),
);

app.delete(
  "/api/media/:id",
  route(async (req, res) => {
    const id = asUuid(req.params.id);
    if (!id) throw new HttpError(400, "invalid id");
    await pool.query("DELETE FROM motivation_media WHERE id = $1 AND NOT is_builtin", [id]);
    res.status(204).end();
  }),
);

app.post(
  "/api/deposits",
  route(async (req, res) => {
    const b = req.body as Record<string, unknown>;
    const pid = await playerId(b.handle);
    const amount = Number(b.amountNpr);
    if (!Number.isFinite(amount) || amount <= 0) throw new HttpError(400, "amountNpr must be > 0");
    const { rows } = await pool.query(
      `INSERT INTO travel_deposits (id, player_id, amount_npr, note)
       VALUES (coalesce($1::uuid, gen_random_uuid()), $2, $3, $4) RETURNING id`,
      [asUuid(b.id), pid, amount, str(b.note, 80)],
    );
    res.status(201).json(rows[0]);
  }),
);

/* ------------------------------------------------------ AI Game Master */

let anthropic: Anthropic | null = null;
const getAnthropic = () => (anthropic ??= new Anthropic());

const fill = (tpl: string, vars: Record<string, string>) => tpl.replace(/\{\{(\w+)\}\}/g, (_, k: string) => vars[k] ?? "");

app.post(
  "/api/gm/generate",
  route(async (req, res) => {
    const b = req.body as Record<string, unknown>;
    const request = ["quest", "hourly_checkin", "reality_check"].includes(String(b.request)) ? String(b.request) : "quest";
    const mode = b.mode === "raid" ? "raid" : "pocket";
    const completed = Array.isArray(b.completedToday) ? b.completedToday.map((t) => str(t, 140)).filter(Boolean).slice(0, 10) : [];

    let notes = str(b.notes, 300) || "none";
    try {
      const pid = await playerId(b.handle);
      const { rows } = await pool.query<{ category: string; n: number }>(
        `SELECT category, count(*)::int AS n FROM penalties
          WHERE player_id = $1 AND created_at > now() - interval '7 days' GROUP BY category`,
        [pid],
      );
      if (rows.length) notes = `penalties in last 7 days: ${rows.map((r) => `${r.category}×${r.n}`).join(", ")}`;
    } catch {
      /* DB optional for the GM route */
    }

    const userMessage = fill(gm.user_message_template, {
      request,
      mode,
      localTime: str(b.localTime, 80) || new Date().toString(),
      hp: String(int(b.hp, 0, 100, 100)),
      level: String(int(b.level, 1, 10_000, 1)),
      completedToday: completed.length ? completed.join("; ") : "nothing yet",
      notes,
    });

    let response;
    try {
      response = await getAnthropic().beta.messages.create({
        model: gm.model.id,
        max_tokens: gm.model.max_tokens,
        // Server-side fallback: if a safety classifier declines (e.g. security-flavoured drills), the API
        // re-runs the request on a fallback model inside the same call.
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        system: gm.system_prompt,
        output_config: {
          effort: gm.model.effort,
          format: { type: "json_schema", schema: gm.output_schema },
        },
        messages: [{ role: "user", content: userMessage }],
      });
    } catch (e) {
      if (e instanceof Anthropic.AuthenticationError) throw new HttpError(503, "AI Game Master not configured (no valid ANTHROPIC_API_KEY)");
      if (e instanceof Anthropic.RateLimitError) throw new HttpError(429, "AI Game Master is rate-limited; use the offline GM");
      if (e instanceof Anthropic.APIError) throw new HttpError(502, `AI Game Master error: ${e.message}`);
      if (e instanceof Error && /api key|apiKey|authToken|credentials/i.test(e.message)) throw new HttpError(503, "AI Game Master not configured");
      throw e;
    }

    if (response.stop_reason === "refusal") throw new HttpError(502, "AI Game Master declined this request; use the offline GM");
    if (response.stop_reason === "max_tokens") throw new HttpError(502, "AI Game Master response was cut off; try again");
    const text = response.content.find((blk) => blk.type === "text");
    if (!text || text.type !== "text") throw new HttpError(502, "AI Game Master returned no text");
    res.json(JSON.parse(text.text));
  }),
);

/* ----------------------------------------------------------- errors */

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  void _next;
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  const e = err as { code?: string; message?: string };
  if (e.code === "GSV01") return res.status(403).json({ error: e.message ?? "SYSTEM VOW — CANNOT EDIT OR DELETE" });
  if (e.code === "GSS01") return res.status(409).json({ error: e.message ?? "DOPAMINE SHOP SEALED" });
  if (e.code === "23505") return res.status(409).json({ error: "Duplicate" });
  if (e.code === "23514" || e.code === "22P02") return res.status(400).json({ error: e.message ?? "Invalid input" });
  console.error(err);
  res.status(500).json({ error: "Internal error" });
});

app.listen(PORT, () => {
  console.log(`GRAND SYSTEM API listening on http://localhost:${PORT}`);
});
