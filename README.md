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

## Hosting on GitHub Pages

`.github/workflows/deploy-pages.yml` builds and deploys on every push to `main`.

1. **Settings → General → Danger Zone → Change visibility → Public** (free GitHub plans only serve Pages from public repos).
2. **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. **Actions** tab → *Deploy to GitHub Pages* → **Run workflow** (or push any commit).

The site is then live at `https://wchanger.github.io/grand-system/`.

## Google sign-in + cloud save (Firebase, free)

Without this setup the app still works: progress is saved in the browser, and players are asked for a name on first visit.

1. Go to https://console.firebase.google.com → **Add project** (Google Analytics not needed).
2. **Build → Authentication → Get started → Sign-in method → Google → Enable**, pick a support email, **Save**.
3. **Authentication → Settings → Authorized domains → Add domain**: `wchanger.github.io`.
4. **Build → Firestore Database → Create database** (production mode, any region close to you, e.g. `asia-south1`).
5. **Firestore → Rules**: paste the contents of [`firestore.rules`](firestore.rules) → **Publish**.
6. **Project settings (gear) → Your apps → Web (`</>`)** → register an app → copy `apiKey`, `authDomain`, `projectId`, `appId`.
7. On GitHub: **Settings → Secrets and variables → Actions → Variables tab → New repository variable**, add:
   `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID`.
8. Re-run the deploy workflow. The welcome screen now shows **Sign in with Google**.

These four values are a public web config by design (they end up in the page). What keeps data safe is below.

## Security

- **Each account sees only its own save.** `firestore.rules` allows `users/{uid}` to be read or written only by the signed-in Google user with that uid; every other path is denied, listing is denied, and writes are checked for exact shape, type and size (< 900 KB).
- **Only Google sign-in** is accepted, and only from domains on Firebase's authorized list.
- **No passwords or tokens are stored by the app.** Firebase handles the Google session. The save contains game progress and the name you chose; your email and photo are shown in the UI but not written to the save.
- **Content-Security-Policy** is added to production builds: scripts only from this site and Google's sign-in hosts, no plugins/objects, restricted frames (YouTube + Google sign-in), restricted form targets.
- **No HTML injection paths:** all user text (quest titles, names, media titles) is rendered as text by React; names are validated (2–24 letters/numbers/spaces/._-).
- **Sign out on shared computers:** the account menu offers *Remove from device*, which clears local progress; your cloud save stays.
- **Delete cloud save** in the account menu permanently removes your data from Firestore.

## Where your progress lives

Signed in: in your Google account (Firestore) and cached in the browser; it syncs automatically about 1.5 seconds after each change and retries when you come back online. If you sign in on a device that already has different progress, you choose which one to keep.

Not signed in: only in this browser's storage. Use **Backup** (footer or account menu) to download a `.json` file and **Restore** to load it anywhere. Uploaded music files stay on the device and aren't synced or backed up.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server (frontend) |
| `npm run build` | Typecheck + production build to `dist/` |
| `npm run server` | Express API on `:8787` |
| `npm run typecheck` | Typecheck frontend, server and Mongoose models |

## A note on the health content

The fact cards are deliberately conservative and sourced. They state the honest version of a claim even when it's less dramatic: for example, the urge-loop card says masturbation itself isn't medically harmful and that the measurable cost is lost sleep and late-night screen time. This app is a motivation tool, not medical advice. If cravings or withdrawal feel severe, talk to a doctor.
