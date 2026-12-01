# GRAND SYSTEM: WORLD-SEEKER PROTOCOL

A dark-mode, anime-HUD habit and skill system (inspired by *Solo Leveling*'s "System" and *Hunter x Hunter*) built for one Hunter: **`zorofan`**, a 27-year-old in Nepal who works Sunday–Friday 09:00–22:00 with ~10 free minutes each hour, takes Saturday off as Raid Day, and is building remote-income skills, clearing two CS back papers, resetting low-energy habits, and saving NPR toward world travel.

![Dashboard](docs/dashboard.png)

## What's inside

| # | Deliverable | Path |
|---|---|---|
| 1 | Single-file React + Tailwind + Framer Motion app (all 4 dashboard zones) | [`src/App.tsx`](src/App.tsx) |
| 2 | PostgreSQL schema + immutability trigger + seed data (Supabase compatible) | [`db/schema.sql`](db/schema.sql) |
| 2b | Prisma schema mirroring the SQL | [`db/schema.prisma`](db/schema.prisma) |
| 3 | MongoDB / Mongoose models with lock middleware | [`db/models.ts`](db/models.ts) |
| 4 | AI Game Master system prompt + strict JSON output schema | [`ai/ai-gm.json`](ai/ai-gm.json) |
| + | Express API (PostgreSQL routes + Claude-powered Game Master) | [`server/index.ts`](server/index.ts) |

## Quick start (works offline, no backend)

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:5173. Everything persists to `localStorage`. Uploaded music and video are stored in the browser's IndexedDB, so nothing leaves your Mac.

## Optional: PostgreSQL sync + AI Game Master

```bash
cp .env.example .env
```

Set `DATABASE_URL` (Supabase works: use the connection string from Project Settings → Database) and optionally `ANTHROPIC_API_KEY`. Then:

```bash
psql "$DATABASE_URL" -f db/schema.sql
```

```bash
npm run server
```

Set `VITE_API_URL=http://localhost:8787` in `.env` and restart `npm run dev`. The footer switches to **SYNCED · POSTGRESQL API**. The app loads state from the API on boot and mirrors every change to it. If the API is unreachable, it keeps working on local state.

Without `ANTHROPIC_API_KEY`, the **Summon Drill** and **Reality Check** buttons use the built-in offline Game Master (15 hand-written drills plus the verified fact database).

## The 4-zone dashboard

**1. Top HUD (sticky):** handle, Hunter rank (E → S by level), level, HP bar, XP bar, Gold, World-Travel Fund (NPR / USD, click to log deposits and see destination targets), clean streak, and the shift-mode switcher (`Sun–Fri 10m Pocket` / `Saturday Raid` / `Auto` by weekday).

**2. Left column:**
- **10-minute pocket timer:** circular countdown with Start / Pause / Reset / Complete & Claim. It's timestamp-based, so it survives reloads and background tabs. In Raid Mode it becomes 60:00. Link it to a quest via *Focus Target* to claim that quest's reward.
- **Hourly harsh alert engine:** fires at the top of every hour 09:00–22:00 with a red/gold banner, a Web Audio siren, vibration, a flashing tab title, and a browser notification (after you enable it). 22:00 is the *Final System Check* listing open canon quests. **Test Hourly Alert Now** fires one on demand.
- **System Game Master:** generates a sandbox-only drill or a reality check.

**3. Center: Quest Board**
- **Section A, Locked Canon Quests:** glowing padlock and a `SYSTEM VOW — CANNOT EDIT OR DELETE` badge. No Edit/Delete buttons are rendered, the state layer refuses edits, and canon quests are re-asserted from code on every load (so tampering with localStorage doesn't work either). Includes step checklists and the 7-day weed/edible taper tracker.
- **Section B, Editable Side Quests:** add (title, 5/10/15/30 min, XP, Gold), edit, complete, delete.
- **Automatic missed-quest trigger:** at midnight rollover, any missed canon quest from the last active day costs −20 HP and assigns a penalty. A perfect day pays +20 Gold and +10 HP.

**4. Right column (tabs):**
- **Dopamine Shop:** 15-min scroll pass (80), 1-hour snooker (200), XPulse 200 ride + coffee (300), Travel Jar boost (400). Sealed with a red banner while HP < 50 or any penalty is unpaid.
- **Penalty & Fact-Punishment Box:** log a missed task or relapse → −20 HP, warning sound, a 2–10 minute physical penalty, and a Fact-Punishment card from the verified fact database (each fact names its source: WHO, CDC, NIDA, AASM, AAO, peer-reviewed studies). Paying a penalty restores +10 HP.
- **Motivation Media Vault:** three original built-in hype tracks generated live with Web Audio, plus **Add My Own Music / Video**: paste a YouTube URL (watch, youtu.be, shorts, embed), any MP3/audio/video URL, or upload a local file. Play, pause, loop and set volume from the persistent **Now Playing** dock, which keeps playing while you switch tabs and run the timer.

![Fact-Punishment](docs/fact-punishment.png)

## The Unbreakable Mac rule

Every hacking/cybersecurity/coding quest, built-in drill and AI-generated drill runs **only** in:
- a **UTM virtual machine** with a snapshot taken first (Kali + Metasploitable on a Host-Only network),
- a **disposable Docker container** (`--rm`, no host volume mounts, no `--privileged`), or
- a **browser lab** (TryHackMe AttackBox, etc.).

Nothing ever touches host macOS system files. The AI Game Master prompt enforces this as a hard rule and requires an `environment` + `safety_note` on every quest.

## Database guarantees

`db/schema.sql` enforces the System Vow **inside PostgreSQL**:

```sql
UPDATE quests SET xp = 999 WHERE slug = 'canon-savings';
-- ERROR: SYSTEM VOW — CANNOT EDIT OR DELETE: quest "World-Seeker Savings …" is locked
DELETE FROM quests WHERE slug = 'canon-dopamine-vow';   -- ERROR (GSV01)
TRUNCATE quests CASCADE;                                 -- ERROR (GSV01)
```

- `BEFORE UPDATE OR DELETE` row trigger compares the whole row (minus `updated_at`) and raises SQLSTATE `GSV01` (mapped to HTTP 403 by the API). A statement-level `BEFORE TRUNCATE` trigger closes the TRUNCATE loophole.
- Daily progress lives in `quest_completions`, so canon rows never need to change.
- A `BEFORE INSERT` trigger on `purchases` refuses shop purchases while HP < 50 or a penalty is unpaid (SQLSTATE `GSS01` → HTTP 409).
- Tables: `players`, `quests`, `quest_completions`, `penalties`, `fact_warnings`, `dopamine_items`, `purchases`, `motivation_media`, `world_destinations`, `travel_deposits`.

`db/models.ts` gives the same collections in Mongoose 9, with lock middleware on `save`, document `deleteOne`, every update/replace/delete query hook, and `bulkWrite`.

## AI Game Master

`ai/ai-gm.json` contains the system prompt (user profile, 9 hard rules covering duration, sandboxing, legality, factual accuracy, math correctness and tone), a user-message template, and a strict JSON Schema. `POST /api/gm/generate` sends it to Claude with structured outputs (`output_config.format: json_schema`), so responses always match the schema the frontend renders. Server-side refusal fallback is enabled (`fallbacks: "default"`), so a declined security-flavoured drill is retried on a fallback model in the same call. If the model still declines, the app falls back to the offline GM.

## Free hosting

The app is a static site (`npm run build` → `dist/`), so any free static host works. Asset paths are relative, so it also works under a sub-path.

- **Cloudflare Pages / Netlify / Vercel** (free, and they deploy from a **private** repo): sign in with GitHub, import this repo, build command `npm run build`, output directory `dist`.
- **GitHub Pages**: `.github/workflows/deploy-pages.yml` builds and deploys on every push. One-time setup: Settings → Pages → Source → **GitHub Actions**. On a free GitHub plan, Pages only works for **public** repos, and making the repo public exposes all the code and personal habit content in it.

## Where your progress lives

No account or sign-in. Progress is saved in your browser's storage on that device, and the app asks the browser to keep it permanently. It's lost only if you clear site data, use a private window, or switch browser/device. Use **Backup** (footer) to download a `.json` file and **Restore** to load it on another browser or device; the button turns gold when your last backup is over 7 days old. Uploaded music files are not included in backups.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server (frontend) |
| `npm run build` | Typecheck + production build to `dist/` |
| `npm run server` | Express API on `:8787` |
| `npm run typecheck` | Typecheck frontend, server and Mongoose models |

## A note on the health content

The fact cards are deliberately conservative and sourced. They state the honest version of a claim even when it's less dramatic: for example, the urge-loop card says masturbation itself isn't medically harmful and that the measurable cost is lost sleep and late-night screen time. This app is a motivation tool, not medical advice. If cravings or withdrawal feel severe, talk to a doctor.
