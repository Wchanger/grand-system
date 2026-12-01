-- =============================================================================
--  GRAND SYSTEM: WORLD-SEEKER PROTOCOL — PostgreSQL schema (Supabase compatible)
--
--  Run:   psql "$DATABASE_URL" -f db/schema.sql
--  Safe to re-run: every object is created idempotently and seeds use ON CONFLICT.
--
--  Core guarantee: rows in `quests` with is_locked = TRUE ("canon quests") can
--  never be edited, deleted or truncated. This is enforced inside the database
--  by triggers, so no client, API bug or SQL console session can bypass it by
--  accident. Daily progress lives in `quest_completions`, so canon quest rows
--  never need to change.
-- =============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto; -- gen_random_uuid()

-- -----------------------------------------------------------------------------
-- players
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS players (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  handle           TEXT NOT NULL UNIQUE CHECK (handle ~ '^[a-z0-9_]{3,32}$'),
  level            INTEGER NOT NULL DEFAULT 1   CHECK (level >= 1),
  xp               INTEGER NOT NULL DEFAULT 0   CHECK (xp >= 0),           -- XP inside current level
  total_xp         INTEGER NOT NULL DEFAULT 0   CHECK (total_xp >= 0),
  hp               INTEGER NOT NULL DEFAULT 100 CHECK (hp BETWEEN 0 AND 100),
  gold             INTEGER NOT NULL DEFAULT 50  CHECK (gold >= 0),
  rank             TEXT GENERATED ALWAYS AS (
                     CASE
                       WHEN level >= 50 THEN 'S'
                       WHEN level >= 35 THEN 'A'
                       WHEN level >= 20 THEN 'B'
                       WHEN level >= 10 THEN 'C'
                       WHEN level >= 5  THEN 'D'
                       ELSE 'E'
                     END) STORED,
  travel_fund_npr  NUMERIC(14,2) NOT NULL DEFAULT 0      CHECK (travel_fund_npr >= 0),
  travel_goal_npr  NUMERIC(14,2) NOT NULL DEFAULT 400000 CHECK (travel_goal_npr > 0),
  usd_rate         NUMERIC(10,4) NOT NULL DEFAULT 138    CHECK (usd_rate > 0),  -- NPR per 1 USD
  mode             TEXT NOT NULL DEFAULT 'pocket' CHECK (mode IN ('pocket', 'raid')),
  mode_auto        BOOLEAN NOT NULL DEFAULT TRUE,
  clean_since      DATE NOT NULL DEFAULT CURRENT_DATE,
  taper_start      DATE NOT NULL DEFAULT CURRENT_DATE,
  timezone         TEXT NOT NULL DEFAULT 'Asia/Kathmandu',
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- quests  (canon = is_locked TRUE, side quests = is_locked FALSE)
-- `slug` is the stable key the frontend uses ("canon-savings", or the uuid of a side quest).
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS quests (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  player_id     UUID NOT NULL REFERENCES players(id) ON DELETE RESTRICT,
  slug          TEXT NOT NULL,
  title         TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 140),
  description   TEXT NOT NULL DEFAULT '',
  category      TEXT NOT NULL DEFAULT 'custom'
                CHECK (category IN ('dev', 'hygiene', 'dopamine', 'savings', 'raid', 'custom')),
  xp            INTEGER NOT NULL CHECK (xp BETWEEN 0 AND 500),
  gold          INTEGER NOT NULL CHECK (gold BETWEEN 0 AND 500),
  duration_min  INTEGER NOT NULL CHECK (duration_min BETWEEN 1 AND 60),
  is_locked     BOOLEAN NOT NULL DEFAULT FALSE,
  schedule      TEXT NOT NULL DEFAULT 'daily' CHECK (schedule IN ('workday', 'daily', 'saturday')),
  steps         TEXT[] NOT NULL DEFAULT '{}',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (player_id, slug)
);
CREATE INDEX IF NOT EXISTS quests_player_idx ON quests (player_id, is_locked);

-- -----------------------------------------------------------------------------
-- IMMUTABILITY TRIGGER — the "System Vow"
-- -----------------------------------------------------------------------------
-- Custom SQLSTATE 'GSV01' lets the API map this error to HTTP 403.
--
-- Maintenance escape hatch (account deletion only): inside a transaction run
--   SET LOCAL grand_system.vow_override = 'on';
-- The application code never sets this.
CREATE OR REPLACE FUNCTION enforce_locked_quest_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  -- Columns that may change on a locked row (bookkeeping only).
  mutable_cols CONSTANT TEXT[] := ARRAY['updated_at'];
BEGIN
  IF coalesce(current_setting('grand_system.vow_override', TRUE), 'off') = 'on' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF OLD.is_locked THEN
      RAISE EXCEPTION 'SYSTEM VOW — CANNOT EDIT OR DELETE: quest "%" (%) is locked', OLD.title, OLD.slug
        USING ERRCODE = 'GSV01',
              HINT = 'Canon quests are permanent. Log progress in quest_completions instead.';
    END IF;
    RETURN OLD;
  END IF;

  -- TG_OP = 'UPDATE'
  IF OLD.is_locked THEN
    IF (to_jsonb(NEW) - mutable_cols) IS DISTINCT FROM (to_jsonb(OLD) - mutable_cols) THEN
      RAISE EXCEPTION 'SYSTEM VOW — CANNOT EDIT OR DELETE: quest "%" (%) is locked', OLD.title, OLD.slug
        USING ERRCODE = 'GSV01',
              HINT = 'Canon quests are permanent. Only side quests (is_locked = false) can be edited.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS quests_locked_guard ON quests;
CREATE TRIGGER quests_locked_guard
  BEFORE UPDATE OR DELETE ON quests
  FOR EACH ROW
  EXECUTE FUNCTION enforce_locked_quest_immutability();

-- TRUNCATE bypasses row triggers, so guard it at statement level as well.
CREATE OR REPLACE FUNCTION block_truncate_with_locked_quests()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF coalesce(current_setting('grand_system.vow_override', TRUE), 'off') <> 'on'
     AND EXISTS (SELECT 1 FROM quests WHERE is_locked) THEN
    RAISE EXCEPTION 'SYSTEM VOW — CANNOT TRUNCATE quests while locked canon quests exist'
      USING ERRCODE = 'GSV01';
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS quests_truncate_guard ON quests;
CREATE TRIGGER quests_truncate_guard
  BEFORE TRUNCATE ON quests
  FOR EACH STATEMENT
  EXECUTE FUNCTION block_truncate_with_locked_quests();

-- Generic updated_at maintenance.
CREATE OR REPLACE FUNCTION touch_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS players_touch ON players;
CREATE TRIGGER players_touch BEFORE UPDATE ON players FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- Runs after quests_locked_guard (triggers fire in name order: "quests_l…" < "quests_t…").
DROP TRIGGER IF EXISTS quests_touch ON quests;
CREATE TRIGGER quests_touch BEFORE UPDATE ON quests FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- -----------------------------------------------------------------------------
-- quest_completions — one row per quest per day
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS quest_completions (
  id            BIGSERIAL PRIMARY KEY,
  player_id     UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  quest_id      UUID NOT NULL REFERENCES quests(id)  ON DELETE CASCADE,
  completed_on  DATE NOT NULL,
  xp_awarded    INTEGER NOT NULL DEFAULT 0,
  gold_awarded  INTEGER NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (quest_id, completed_on)
);
CREATE INDEX IF NOT EXISTS quest_completions_day_idx ON quest_completions (player_id, completed_on);

-- -----------------------------------------------------------------------------
-- fact_warnings — verified fact database for Fact-Punishment cards
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fact_warnings (
  id          SERIAL PRIMARY KEY,
  category    TEXT NOT NULL CHECK (category IN ('missed', 'weed', 'tobacco', 'urge', 'hygiene', 'sitting')),
  fact        TEXT NOT NULL,
  source      TEXT NOT NULL,
  sort        INTEGER NOT NULL DEFAULT 0,
  UNIQUE (category, sort)
);

-- -----------------------------------------------------------------------------
-- penalties
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS penalties (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  player_id        UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  category         TEXT NOT NULL CHECK (category IN ('missed', 'weed', 'tobacco', 'urge', 'hygiene', 'sitting')),
  reason           TEXT NOT NULL,
  task             TEXT NOT NULL,
  fact_warning_id  INTEGER REFERENCES fact_warnings(id) ON DELETE SET NULL,
  hp_loss          INTEGER NOT NULL DEFAULT 20 CHECK (hp_loss BETWEEN 0 AND 100),
  auto             BOOLEAN NOT NULL DEFAULT FALSE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  paid_at          TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS penalties_unpaid_idx ON penalties (player_id) WHERE paid_at IS NULL;

-- -----------------------------------------------------------------------------
-- dopamine_items + purchases
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS dopamine_items (
  id            TEXT PRIMARY KEY,
  title         TEXT NOT NULL,
  cost_gold     INTEGER NOT NULL CHECK (cost_gold > 0),
  pass_minutes  INTEGER CHECK (pass_minutes IS NULL OR pass_minutes > 0),
  description   TEXT NOT NULL DEFAULT '',
  sort          INTEGER NOT NULL DEFAULT 0,
  active        BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS purchases (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  player_id     UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  item_id       TEXT NOT NULL REFERENCES dopamine_items(id),
  cost_gold     INTEGER NOT NULL CHECK (cost_gold > 0),
  purchased_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at    TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS purchases_player_idx ON purchases (player_id, purchased_at DESC);

-- Purchases are refused while HP < 50 or any penalty is unpaid (mirrors the UI lock).
CREATE OR REPLACE FUNCTION enforce_shop_gate()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  p players%ROWTYPE;
BEGIN
  SELECT * INTO p FROM players WHERE id = NEW.player_id FOR UPDATE;
  IF p.hp < 50 THEN
    RAISE EXCEPTION 'DOPAMINE SHOP SEALED: HP is % (needs 50+)', p.hp USING ERRCODE = 'GSS01';
  END IF;
  IF EXISTS (SELECT 1 FROM penalties WHERE player_id = NEW.player_id AND paid_at IS NULL) THEN
    RAISE EXCEPTION 'DOPAMINE SHOP SEALED: unpaid penalties exist' USING ERRCODE = 'GSS01';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS purchases_shop_gate ON purchases;
CREATE TRIGGER purchases_shop_gate BEFORE INSERT ON purchases FOR EACH ROW EXECUTE FUNCTION enforce_shop_gate();

-- -----------------------------------------------------------------------------
-- motivation_media — user-added YouTube / audio / video links
-- (Local uploads stay in the browser's IndexedDB; `storage_path` is for an
--  optional Supabase Storage bucket if you later want cloud copies.)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS motivation_media (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  player_id     UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  title         TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 100),
  kind          TEXT NOT NULL CHECK (kind IN ('youtube', 'audio', 'video', 'synth')),
  url           TEXT,
  youtube_id    TEXT CHECK (youtube_id IS NULL OR youtube_id ~ '^[A-Za-z0-9_-]{11}$'),
  synth_preset  TEXT CHECK (synth_preset IS NULL OR synth_preset IN ('pulse', 'drone', 'drums')),
  storage_path  TEXT,
  is_builtin    BOOLEAN NOT NULL DEFAULT FALSE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (url IS NOT NULL OR storage_path IS NOT NULL OR kind = 'synth'),
  CHECK (url IS NULL OR url ~* '^https?://')
);
CREATE INDEX IF NOT EXISTS motivation_media_player_idx ON motivation_media (player_id, created_at);

-- -----------------------------------------------------------------------------
-- world_destinations + travel_deposits
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS world_destinations (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  plan          TEXT NOT NULL,
  est_cost_npr  NUMERIC(14,2) NOT NULL CHECK (est_cost_npr > 0),
  sort          INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS travel_deposits (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  player_id     UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  amount_npr    NUMERIC(14,2) NOT NULL CHECK (amount_npr > 0),
  note          TEXT NOT NULL DEFAULT '',
  deposited_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS travel_deposits_player_idx ON travel_deposits (player_id, deposited_at DESC);

-- =============================================================================
-- SEED DATA
-- =============================================================================

INSERT INTO players (handle) VALUES ('zorofan') ON CONFLICT (handle) DO NOTHING;

-- Canon quests (locked). ON CONFLICT DO NOTHING never touches an existing locked row.
INSERT INTO quests (player_id, slug, title, description, category, xp, gold, duration_min, is_locked, schedule, steps)
SELECT p.id, v.slug, v.title, v.description, v.category, v.xp, v.gold, v.duration_min, TRUE, v.schedule, v.steps
FROM players p
CROSS JOIN (VALUES
  ('canon-sandbox-or-math',
   '10-Min Safe-Sandbox Hack/Dev OR 2 Math/Discrete Problems',
   'One pocket gap. Either a sandboxed lab drill (UTM VM, Docker container or browser lab — never host macOS) or 2 back-paper problems (Mathematics-I / Discrete Structure).',
   'dev', 60, 30, 10, 'workday',
   ARRAY['Pick ONE: UTM Kali VM (snapshot first), a disposable Docker container, a TryHackMe browser AttackBox — OR pen + paper.',
         'Do exactly one drill or 2 problems.',
         'Write one line of notes: what you learned or where you got stuck.']),
  ('canon-hygiene-fitness',
   'Daily Shower, Grooming & 10-Min Bodyweight/Walk Reset',
   'Look sharp, feel sharp. A 5-minute shower plus 10 minutes of movement.',
   'hygiene', 50, 25, 10, 'daily',
   ARRAY['Shower (5 min is enough): soap, shampoo, deodorant.',
         'Groom: brush teeth, wash face, fix hair, fresh clothes.',
         '10 min: brisk walk OR 3 rounds of 10 squats, 8 push-ups (knees OK), 20s plank.']),
  ('canon-dopamine-vow',
   'Dopamine Vow: Weed/Edible Taper Check + No-Fap + Screen Cutoff',
   'Follow today''s taper step, keep the vow, cut screens before bed.',
   'dopamine', 70, 35, 5, 'daily',
   ARRAY['Follow today''s taper step.',
         'No-fap check: honest log. Slipped? Log it in the Penalty Box.',
         'Screens off 30 min before sleep; phone charges outside the bed.']),
  ('canon-savings',
   'World-Seeker Savings / SIP Log (Kumari/NIBL/Travel Jar)',
   'Every rupee moved is a step out of the room. Log real NPR only.',
   'savings', 50, 30, 3, 'daily',
   ARRAY['Move any amount, even NPR 100, to your SIP or Travel Jar.',
         'Log the real NPR amount.',
         'Check that your monthly SIP auto-debit is still active.']),
  ('canon-saturday-raid',
   'Saturday Grand Raid: 60-Min Sandbox Lab or Back-Paper Mock',
   'Saturday is Raid Day. One deep 60-minute block, then guilt-free rest.',
   'raid', 150, 80, 60, 'saturday',
   ARRAY['Switch to Raid Mode (60:00 timer).',
         'Option A: full TryHackMe room or VM lab (snapshot before, revert after).',
         'Option B: timed Mathematics-I or Discrete Structure past paper, 60 min, phone in another room.',
         'Write down weak topics for next week''s drills.'])
) AS v(slug, title, description, category, xp, gold, duration_min, schedule, steps)
WHERE p.handle = 'zorofan'
ON CONFLICT (player_id, slug) DO NOTHING;

-- Default side quests (editable). Their slug equals their id, like side quests created in the app.
INSERT INTO quests (id, player_id, slug, title, category, xp, gold, duration_min, is_locked, schedule)
SELECT v.id::uuid, p.id, v.id, v.title, 'custom', v.xp, v.gold, v.duration_min, FALSE, 'daily'
FROM players p
CROSS JOIN (VALUES
  ('00000000-0000-4000-8000-000000000001', 'Drink 500 ml water + stand up for 2 minutes', 10, 5, 5),
  ('00000000-0000-4000-8000-000000000002', 'Read 1 remote job post & note 3 skills it asks for', 30, 15, 10)
) AS v(id, title, xp, gold, duration_min)
WHERE p.handle = 'zorofan'
ON CONFLICT DO NOTHING;

INSERT INTO fact_warnings (category, sort, fact, source) VALUES
  ('missed', 0, 'In a UCL study of habit formation (Lally et al., 2010), new habits took a median of 66 days to become automatic (range 18–254 days), and missing a single day did not significantly set the process back.', 'Lally et al., European Journal of Social Psychology (2010)'),
  ('missed', 1, 'Breaking a large goal into small, specific actions with a set time and place ("implementation intentions") consistently improves follow-through compared with intentions alone.', 'Gollwitzer & Sheeran, Advances in Experimental Social Psychology (2006)'),
  ('weed', 0, 'Frequent cannabis use is linked to problems with short-term memory, attention and learning, and these effects can last for days after the high fades.', 'U.S. CDC — Cannabis and Brain Health; NIDA'),
  ('weed', 1, 'Edibles are processed by the liver, which converts THC into 11-hydroxy-THC. Effects can take 30 minutes to 2 hours to start and last many hours, which is why people re-dose too early and over-consume.', 'U.S. CDC; NIDA — Cannabis (Marijuana) Research Report'),
  ('weed', 2, 'About 3 in 10 people who use cannabis have cannabis use disorder. Withdrawal (irritability, sleep problems, low appetite, cravings) usually peaks within the first week after quitting and can last up to 2 weeks.', 'U.S. CDC; NIDA'),
  ('tobacco', 0, 'Tobacco smoke contains more than 7,000 chemicals, including about 70 known to cause cancer. Smoking damages blood vessels, raising the risk of heart disease and stroke, and damages the airways and air sacs of the lungs.', 'U.S. CDC; U.S. Surgeon General''s Report (2014)'),
  ('tobacco', 1, 'Smokeless (chewing) tobacco is not a safe alternative: it causes cancer of the mouth, esophagus (throat) and pancreas, and contains nicotine, which is highly addictive.', 'U.S. CDC — Smokeless Tobacco: Health Effects'),
  ('urge', 0, 'Masturbation itself is not medically harmful, and there is no good evidence it drains testosterone. The real cost is the loop around it — late-night scrolling and lost sleep. Too little sleep measurably lowers next-day energy, mood and focus.', 'American Academy of Sleep Medicine; urology consensus'),
  ('urge', 1, 'Using bright screens and stimulating content late at night can delay when you feel sleepy and shorten total sleep.', 'American Academy of Sleep Medicine'),
  ('hygiene', 0, 'Adults need at least 7 hours of sleep per night. Regularly sleeping less is linked to weight gain, high blood pressure, weaker immunity, worse mood and more mistakes at work.', 'American Academy of Sleep Medicine & Sleep Research Society consensus (2015)'),
  ('hygiene', 1, 'Body odor comes from skin bacteria breaking down sweat. Skipping washing lets sweat, oil and bacteria build up, which can irritate skin and clog pores.', 'American Academy of Dermatology'),
  ('sitting', 0, 'Long, uninterrupted sitting is associated with higher risk of type 2 diabetes, heart disease and early death. Breaking it up with a few minutes of light walking lowers blood-sugar and insulin spikes after meals.', 'WHO Guidelines on Physical Activity and Sedentary Behaviour (2020); Dunstan et al., Diabetes Care (2012)'),
  ('sitting', 1, 'WHO recommends 150–300 minutes of moderate activity per week for adults, and says any amount counts, including short bouts.', 'WHO Guidelines on Physical Activity and Sedentary Behaviour (2020)'),
  ('sitting', 2, 'Long screen sessions commonly cause digital eye strain. The 20-20-20 rule (every 20 minutes, look at something 20 feet away for 20 seconds) helps relieve it.', 'American Academy of Ophthalmology')
ON CONFLICT (category, sort) DO UPDATE SET fact = EXCLUDED.fact, source = EXCLUDED.source;

INSERT INTO dopamine_items (id, title, cost_gold, pass_minutes, description, sort) VALUES
  ('scroll-pass',  '15-Min YouTube / Anime / Social Scroll Pass', 80,  15,   'A timed, guilt-free scroll. The timer ends it.', 1),
  ('snooker',      '1-Hour Snooker / Pool Session',               200, 60,   'Real-world fun with real people.', 2),
  ('xpulse-ride',  'Hero XPulse 200 Scenic Ride + Coffee',        300, NULL, 'Fuel up, ride out, clear your head.', 3),
  ('travel-boost', 'World-Travel Flight / Experience Jar Boost',  400, NULL, 'Redeem, then move real NPR into the Travel Jar and log it.', 4)
ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, cost_gold = EXCLUDED.cost_gold,
  pass_minutes = EXCLUDED.pass_minutes, description = EXCLUDED.description, sort = EXCLUDED.sort;

INSERT INTO world_destinations (id, name, plan, est_cost_npr, sort) VALUES
  ('th', 'Thailand', 'Bangkok + islands · 10 days', 150000, 1),
  ('vn', 'Vietnam',  'Hanoi → Hoi An · 12 days',    160000, 2),
  ('ge', 'Georgia',  'Tbilisi + Kazbegi · 14 days', 280000, 3),
  ('jp', 'Japan',    'Tokyo + Kyoto · 10 days',     400000, 4),
  ('pt', 'Portugal', 'Lisbon + Porto · 14 days',    550000, 5)
ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, plan = EXCLUDED.plan,
  est_cost_npr = EXCLUDED.est_cost_npr, sort = EXCLUDED.sort;

COMMIT;

-- =============================================================================
-- Self-test (run manually):
--   UPDATE quests SET xp = 999 WHERE slug = 'canon-savings';   -- ERROR: SYSTEM VOW …
--   DELETE FROM quests WHERE slug = 'canon-dopamine-vow';      -- ERROR: SYSTEM VOW …
--   TRUNCATE quests CASCADE;                                   -- ERROR: SYSTEM VOW …
--   UPDATE quests SET xp = 40 WHERE slug = '00000000-0000-4000-8000-000000000001'; -- OK (side quest)
-- =============================================================================
