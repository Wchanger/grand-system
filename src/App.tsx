/* =============================================================================
 *  GRAND SYSTEM: WORLD-SEEKER PROTOCOL — App.tsx (single-file app)
 *  React + TypeScript + Tailwind + Framer Motion + Lucide
 *
 *  Zones:
 *    1. TOP BAR      — sticky status HUD (handle, rank, level, HP, XP, gold,
 *                      travel fund, clean streak, shift-mode switcher)
 *    2. LEFT COLUMN  — 10-min pocket timer, hourly harsh-alert engine,
 *                      System Game Master (offline or AI-backed drills)
 *    3. CENTER       — Quest board: locked canon quests + editable side quests
 *    4. RIGHT        — Dopamine Shop · Penalty & Fact-Punishment Box ·
 *                      Motivation Media Vault (+ persistent Now-Playing dock)
 *
 *  Persistence: localStorage (works offline, out of the box). If VITE_API_URL
 *  is set, every mutation is mirrored to the Express/PostgreSQL API in /server.
 *  Uploaded audio/video files are stored as Blobs in IndexedDB.
 * ========================================================================== */

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  cloudConfigured,
  deleteCloudState,
  loadCloudState,
  onCloudUser,
  saveCloudState,
  signInWithGoogle,
  signOutCloud,
  type CloudUser,
} from "./cloud";
import {
  Activity,
  Cloud,
  CloudOff,
  LogIn,
  LogOut,
  User,
  AlertTriangle,
  Bell,
  BellOff,
  BellRing,
  Bike,
  BookOpen,
  Bot,
  Brain,
  Check,
  ChevronDown,
  CircleCheck,
  Coffee,
  Coins,
  Crown,
  Disc3,
  Droplets,
  Dumbbell,
  Eye,
  EyeOff,
  Film,
  Flame,
  Footprints,
  Gamepad2,
  Globe,
  HeartPulse,
  Link as LinkIcon,
  Lock,
  Music,
  Pause,
  Pencil,
  PiggyBank,
  Plane,
  Play,
  Plus,
  Repeat,
  RotateCcw,
  Save,
  ScrollText,
  ShieldAlert,
  ShieldCheck,
  Siren,
  Skull,
  Sparkles,
  Square,
  Store,
  Swords,
  Target,
  Terminal,
  Timer as TimerIcon,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  Wand2,
  X,
  Zap,
} from "lucide-react";

/* ============================================================================
 * 1. TYPES
 * ========================================================================== */

type Mode = "pocket" | "raid";
type Schedule = "workday" | "daily" | "saturday";
type QuestCategory = "dev" | "hygiene" | "dopamine" | "savings" | "raid" | "custom";
type FactCategory = "missed" | "weed" | "tobacco" | "urge" | "hygiene" | "sitting";
type MediaKind = "synth" | "youtube" | "audio" | "video";
type SynthPreset = "pulse" | "drone" | "drums";
type Tone = "info" | "success" | "warn" | "error";
type RankLetter = "E" | "D" | "C" | "B" | "A" | "S";

interface Quest {
  id: string;
  title: string;
  description: string;
  category: QuestCategory;
  xp: number;
  gold: number;
  durationMin: number;
  isLocked: boolean;
  schedule: Schedule;
  steps: string[];
  createdAt: string;
}

interface Player {
  handle: string;
  level: number;
  xp: number; // xp inside current level
  totalXp: number;
  hp: number;
  gold: number;
  travelFundNpr: number;
  travelGoalNpr: number;
  usdRate: number; // NPR per 1 USD
  mode: Mode;
  modeAuto: boolean;
  cleanSince: string; // YYYY-MM-DD of last weed/tobacco/urge relapse (or start)
  taperStart: string; // YYYY-MM-DD day 1 of the 7-day weed taper
}

interface Penalty {
  id: string;
  category: FactCategory;
  reason: string;
  task: string;
  factIndex: number;
  hpLoss: number;
  createdAt: string;
  paidAt: string | null;
  auto: boolean;
}

interface Purchase {
  id: string;
  itemId: string;
  title: string;
  cost: number;
  at: string;
  expiresAt: string | null;
}

interface MediaItem {
  id: string;
  title: string;
  kind: MediaKind;
  src: string; // url | "idb:<id>" | "synth:<preset>"
  youtubeId?: string;
  preset?: SynthPreset;
  local?: boolean;
  builtIn?: boolean;
  mime?: string;
}

interface Deposit {
  id: string;
  amountNpr: number;
  note: string;
  at: string;
}

interface AlertEntry {
  id: string;
  at: string;
  message: string;
  kind: "hourly" | "test" | "final" | "raid";
}

interface AppState {
  version: 1;
  player: Player;
  quests: Quest[];
  completions: Record<string, string[]>; // date -> quest ids cleared that day
  checks: Record<string, boolean>; // `${date}|${questId}|${stepIndex}`
  penalties: Penalty[];
  purchases: Purchase[];
  media: MediaItem[];
  deposits: Deposit[];
  alertLog: AlertEntry[];
  lastEvalDate: string;
  lastAlertKey: string;
  alertsEnabled: boolean;
  soundOn: boolean;
  profile: Profile;
}

interface Profile {
  name: string; // display name chosen at onboarding
  onboarded: boolean;
}

interface GMQuest {
  title: string;
  category: "sandbox_hack" | "sandbox_dev" | "math_i" | "discrete" | "hygiene_fitness" | "dopamine_vow" | "savings" | "raid";
  duration_minutes: number;
  xp: number;
  gold: number;
  environment: "utm_vm" | "docker_container" | "browser_lab" | "paper_and_pen" | "real_world";
  safety_note: string;
  steps: string[];
  success_check: string;
}

interface GMResult {
  system_message: string;
  hourly_checkin: { headline: string; body: string; tone: "harsh" | "firm" | "hype" };
  quests: GMQuest[];
  reality_check: { topic: string; fact: string; source: string; confidence: "established" | "emerging" };
}

/* ============================================================================
 * 2. CONSTANTS, SEED DATA & VERIFIED FACT DATABASE
 * ========================================================================== */

const HANDLE = "zorofan";
const STORAGE_KEY = "grand-system:v1";
const TIMER_KEY = "grand-system:timer:v1";
const API_URL = ((import.meta.env.VITE_API_URL as string | undefined) ?? "").replace(/\/$/, "");
const ALERT_START_HOUR = 9; // 09:00
const ALERT_END_HOUR = 22; // 22:00 (last check of the shift)
const PENALTY_HP = 20;
const SHOP_HP_GATE = 50;

const NEON = { cyan: "#00F0FF", gold: "#FFD700", emerald: "#00FF88", crimson: "#FF2A55" } as const;

const NOW_ISO = () => new Date().toISOString();

const CANON_QUESTS: Quest[] = [
  {
    id: "canon-sandbox-or-math",
    title: "10-Min Safe-Sandbox Hack/Dev OR 2 Math/Discrete Problems",
    description:
      "One pocket gap. Either a sandboxed lab drill (UTM VM, Docker container or browser lab — never host macOS) or 2 back-paper problems (Mathematics-I / Discrete Structure).",
    category: "dev",
    xp: 60,
    gold: 30,
    durationMin: 10,
    isLocked: true,
    schedule: "workday",
    steps: [
      "Pick ONE: UTM Kali VM (snapshot first), a disposable Docker container, a TryHackMe browser AttackBox — OR pen + paper.",
      "Do exactly one drill or 2 problems. Stuck choosing? Hit “Summon Drill”.",
      "Write one line of notes: what you learned or where you got stuck.",
    ],
    createdAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "canon-hygiene-fitness",
    title: "Daily Shower, Grooming & 10-Min Bodyweight/Walk Reset",
    description: "Look sharp, feel sharp. A 5-minute shower plus 10 minutes of movement beats a 2-hour plan you never start.",
    category: "hygiene",
    xp: 50,
    gold: 25,
    durationMin: 10,
    isLocked: true,
    schedule: "daily",
    steps: [
      "Shower (5 min is enough): soap, shampoo, deodorant.",
      "Groom: brush teeth, wash face, fix hair, fresh clothes.",
      "10 min: brisk walk OR 3 rounds of 10 squats · 8 push-ups (knees OK) · 20s plank.",
    ],
    createdAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "canon-dopamine-vow",
    title: "Dopamine Vow: Weed/Edible Taper Check + No-Fap + Screen Cutoff",
    description: "Energy is the currency for everything else. Follow today's taper step, keep the vow, and cut screens before bed.",
    category: "dopamine",
    xp: 70,
    gold: 35,
    durationMin: 5,
    isLocked: true,
    schedule: "daily",
    steps: [
      "Follow today's taper step (shown below).",
      "No-fap check: honest log. If you slipped, log it in the Penalty Box instead of hiding it.",
      "Screens off 30 min before sleep; phone charges outside the bed.",
    ],
    createdAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "canon-savings",
    title: "World-Seeker Savings / SIP Log (Kumari/NIBL/Travel Jar)",
    description: "Every rupee moved is a step out of the room. Log real NPR only.",
    category: "savings",
    xp: 50,
    gold: 30,
    durationMin: 3,
    isLocked: true,
    schedule: "daily",
    steps: [
      "Move any amount, even NPR 100, to your SIP or Travel Jar.",
      "Log the real NPR amount in the Travel Fund panel.",
      "Check: is your monthly SIP auto-debit still active?",
    ],
    createdAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "canon-saturday-raid",
    title: "Saturday Grand Raid: 60-Min Sandbox Lab or Back-Paper Mock",
    description: "Saturday is Raid Day. One deep 60-minute block, then guilt-free rest.",
    category: "raid",
    xp: 150,
    gold: 80,
    durationMin: 60,
    isLocked: true,
    schedule: "saturday",
    steps: [
      "Switch to Raid Mode → timer becomes 60:00.",
      "Option A: a full TryHackMe room or VM lab (snapshot before, revert after).",
      "Option B: timed back-paper mock, Mathematics-I or Discrete Structure past paper, 60 min, phone in another room.",
      "Write down weak topics; they become next week's 10-min drills.",
    ],
    createdAt: "2026-01-01T00:00:00.000Z",
  },
];
const CANON_IDS = new Set(CANON_QUESTS.map((q) => q.id));

const DEFAULT_SIDE_QUESTS: Quest[] = [
  {
    id: "side-water",
    title: "Drink 500 ml water + stand up for 2 minutes",
    description: "",
    category: "custom",
    xp: 10,
    gold: 5,
    durationMin: 5,
    isLocked: false,
    schedule: "daily",
    steps: [],
    createdAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "side-remote-job",
    title: "Read 1 remote job post & note 3 skills it asks for",
    description: "",
    category: "custom",
    xp: 30,
    gold: 15,
    durationMin: 10,
    isLocked: false,
    schedule: "daily",
    steps: [],
    createdAt: "2026-01-01T00:00:00.000Z",
  },
];

/** 7-day weed/edible taper — one line per day. */
const TAPER_PLAN: string[] = [
  "Day 1 — Write down your usual amount and time. Use HALF of it today.",
  "Day 2 — Half amount again, and nothing before 9 PM.",
  "Day 3 — Quarter amount. Answer the first craving with a 10-min walk.",
  "Day 4 — Quarter amount, no edibles (delayed onset makes over-consuming easy).",
  "Day 5 — Smallest dose or skip it. Give away or bin what's left.",
  "Day 6 — Zero. Irritability or poor sleep is normal withdrawal; it peaks in week one.",
  "Day 7 — Zero. Log how your sleep and mood feel. You're through the hardest part.",
];

interface Fact {
  text: string;
  source: string;
}

interface FactGroup {
  label: string;
  icon: typeof Skull;
  penalties: string[];
  facts: Fact[];
}

/**
 * Verified fact database. Every statement is worded to match the cited public-health
 * source. Do not add claims here without a named, reputable source.
 */
const FACTS: Record<FactCategory, FactGroup> = {
  missed: {
    label: "Missed Task / Quest",
    icon: Target,
    penalties: [
      "Cold-water face wash + 10-min sandbox drill",
      "15 squats + 10-minute outdoor walk",
      "2 Discrete/Math-I problems before your next break ends",
    ],
    facts: [
      {
        text: "In a UCL study of habit formation (Lally et al., 2010), new habits took a median of 66 days to become automatic (range 18–254 days), and missing a single day did not significantly set the process back. Missing once is data. Missing twice is a pattern. Do the penalty and resume.",
        source: "Lally et al., European Journal of Social Psychology (2010)",
      },
      {
        text: "Breaking a large goal into small, specific actions with a set time and place (“implementation intentions”) consistently improves follow-through compared with intentions alone.",
        source: "Gollwitzer & Sheeran, meta-analysis, Advances in Experimental Social Psychology (2006)",
      },
    ],
  },
  weed: {
    label: "Weed / Edible Relapse",
    icon: Flame,
    penalties: [
      "10-minute outdoor walk + drink 500 ml water",
      "Cold-water face wash + 15 squats + reset taper to today's step",
      "Write 3 lines: trigger, time, what you'll do instead next time",
    ],
    facts: [
      {
        text: "Frequent cannabis use is linked to problems with short-term memory, attention and learning, and these effects can last for days after the high fades.",
        source: "U.S. CDC — Cannabis and Brain Health; NIDA",
      },
      {
        text: "Edibles are processed by the liver, which converts THC into 11-hydroxy-THC. Effects can take 30 minutes to 2 hours to start and last many hours, which is why people re-dose too early and over-consume.",
        source: "U.S. CDC; NIDA — Cannabis (Marijuana) Research Report",
      },
      {
        text: "About 3 in 10 people who use cannabis have cannabis use disorder. Withdrawal (irritability, sleep problems, low appetite, cravings) usually peaks within the first week after quitting and can last up to 2 weeks.",
        source: "U.S. CDC; NIDA",
      },
    ],
  },
  tobacco: {
    label: "Tobacco / Smoke / Chew",
    icon: Skull,
    penalties: [
      "10-minute brisk walk + cold-water face wash",
      "Drink 500 ml water + 20 slow deep breaths outside",
      "15 squats + bin the remaining pack/pouch",
    ],
    facts: [
      {
        text: "Tobacco smoke contains more than 7,000 chemicals, including about 70 known to cause cancer. Smoking damages blood vessels, raising the risk of heart disease and stroke, and damages the airways and air sacs of the lungs.",
        source: "U.S. CDC; U.S. Surgeon General's Report (2014)",
      },
      {
        text: "Smokeless (chewing) tobacco is not a safe alternative: it causes cancer of the mouth, esophagus (throat) and pancreas, and contains nicotine, which is highly addictive.",
        source: "U.S. CDC — Smokeless Tobacco: Health Effects",
      },
    ],
  },
  urge: {
    label: "Fap / Late-Night Screen Loop",
    icon: Eye,
    penalties: [
      "20 push-ups (knees OK) + phone charges outside the bedroom tonight",
      "Cold shower or cold face wash + 10-minute walk",
      "Delete/close the trigger app for the rest of the day + 15 squats",
    ],
    facts: [
      {
        text: "Fact check, not shame: masturbation itself isn't medically harmful, and there's no good evidence it drains testosterone. The real cost is the loop around it — late-night scrolling and lost sleep. Too little sleep measurably lowers next-day energy, mood and focus.",
        source: "American Academy of Sleep Medicine; urology consensus",
      },
      {
        text: "Using bright screens and stimulating content late at night can delay when you feel sleepy and shorten total sleep.",
        source: "American Academy of Sleep Medicine",
      },
    ],
  },
  hygiene: {
    label: "Skipped Shower / Poor Sleep",
    icon: Droplets,
    penalties: [
      "Shower within the next hour + fresh clothes",
      "Brush teeth + wash face + 10-minute walk",
      "Lights out 30 min earlier tonight; phone outside the bed",
    ],
    facts: [
      {
        text: "Adults need at least 7 hours of sleep per night. Regularly sleeping less is linked to weight gain, high blood pressure, weaker immunity, worse mood and more mistakes at work.",
        source: "American Academy of Sleep Medicine & Sleep Research Society consensus (2015)",
      },
      {
        text: "Body odor comes from skin bacteria breaking down sweat. Skipping washing lets sweat, oil and bacteria build up, which can irritate skin and clog pores.",
        source: "American Academy of Dermatology",
      },
    ],
  },
  sitting: {
    label: "Doom-Scroll / Sat All Day",
    icon: Activity,
    penalties: [
      "15 squats + 10-minute outdoor walk",
      "5 minutes of stretching + 20-20-20 eye break",
      "Walk during your next 3 pocket gaps (phone in pocket)",
    ],
    facts: [
      {
        text: "Long, uninterrupted sitting is associated with higher risk of type 2 diabetes, heart disease and early death. Breaking it up with a few minutes of light walking lowers blood-sugar and insulin spikes after meals.",
        source: "WHO Guidelines on Physical Activity and Sedentary Behaviour (2020); Dunstan et al., Diabetes Care (2012)",
      },
      {
        text: "WHO recommends 150–300 minutes of moderate activity per week for adults, and says any amount counts, including short bouts. Ten minutes after each work block adds up fast.",
        source: "WHO Guidelines on Physical Activity and Sedentary Behaviour (2020)",
      },
      {
        text: "Long screen sessions commonly cause digital eye strain. The 20-20-20 rule (every 20 minutes, look at something 20 feet away for 20 seconds) helps relieve it.",
        source: "American Academy of Ophthalmology",
      },
    ],
  },
};
const FACT_CATEGORIES = Object.keys(FACTS) as FactCategory[];

interface ShopItem {
  id: string;
  title: string;
  cost: number;
  passMin: number | null;
  desc: string;
  icon: typeof Store;
  color: "cyan" | "gold" | "emerald";
}

const SHOP_ITEMS: ShopItem[] = [
  { id: "scroll-pass", title: "15-Min YouTube / Anime / Social Scroll Pass", cost: 80, passMin: 15, desc: "A timed, guilt-free scroll. The timer ends it.", icon: Gamepad2, color: "cyan" },
  { id: "snooker", title: "1-Hour Snooker / Pool Session", cost: 200, passMin: 60, desc: "Real-world fun with real people.", icon: Target, color: "emerald" },
  { id: "xpulse-ride", title: "Hero XPulse 200 Scenic Ride + Coffee", cost: 300, passMin: null, desc: "Fuel up, ride out, clear your head.", icon: Bike, color: "gold" },
  { id: "travel-boost", title: "World-Travel Flight / Experience Jar Boost", cost: 400, passMin: null, desc: "Redeem, then move real NPR into the Travel Jar and log it.", icon: Plane, color: "gold" },
];

const WORLD_DESTINATIONS = [
  { id: "th", name: "Thailand", plan: "Bangkok + islands · 10 days", costNpr: 150000 },
  { id: "vn", name: "Vietnam", plan: "Hanoi → Hoi An · 12 days", costNpr: 160000 },
  { id: "ge", name: "Georgia", plan: "Tbilisi + Kazbegi · 14 days", costNpr: 280000 },
  { id: "jp", name: "Japan", plan: "Tokyo + Kyoto · 10 days", costNpr: 400000 },
  { id: "pt", name: "Portugal", plan: "Lisbon + Porto · 14 days", costNpr: 550000 },
];

const BUILTIN_MEDIA: MediaItem[] = [
  { id: "synth-pulse", title: "System Awakening Pulse (118 BPM)", kind: "synth", src: "synth:pulse", preset: "pulse", builtIn: true },
  { id: "synth-drone", title: "Shadow Monarch Dark Drone", kind: "synth", src: "synth:drone", preset: "drone", builtIn: true },
  { id: "synth-drums", title: "Raid Day War Drums (92 BPM)", kind: "synth", src: "synth:drums", preset: "drums", builtIn: true },
];

const HOURLY_MESSAGES = [
  "Don't you want to be successful?",
  "You have 10 free minutes right now. Do one small thing before this hour dies.",
  "15 hours of screens won't buy you a plane ticket. Move.",
  "Hunters don't wait for motivation. Open the sandbox. 10 minutes.",
  "Every hour you scroll, someone else ships. One drill. Now.",
  "Your passport is waiting. Your excuses aren't paying for it.",
  "Two math problems. That's the whole ask. Back papers don't clear themselves.",
  "Stand up. 15 squats. Your spine is not a chair accessory.",
  "Weak hour or strong hour? You decide in the next 10 minutes.",
  "Remote money comes from skills. Skills come from reps. Rep now.",
  "Drink water, stand up, then one 10-minute quest. Go.",
  "Future you in Tokyo is watching this exact hour.",
];

const RAID_MESSAGES = [
  "RAID DAY. 60 minutes. Sandbox lab or a back-paper mock. No negotiations.",
  "Saturday is not for rotting. Clear the Grand Raid, then rest guilt-free.",
  "Ride, snooker, anime: all purchasable. Earn the gold first.",
  "One deep hour today is worth a week of 'tomorrow'.",
];

/* Offline Game Master drill pool — every hack/dev drill runs in a VM, container or browser lab. */
const DRILL_POOL: GMQuest[] = [
  {
    title: "Nmap Service Recon (Isolated Lab Only)",
    category: "sandbox_hack",
    duration_minutes: 10,
    xp: 60,
    gold: 30,
    environment: "utm_vm",
    safety_note: "Scan only machines you own inside an isolated Host-Only network. Snapshot before, revert after. Nothing runs on host macOS.",
    steps: [
      "In UTM, snapshot your Kali VM as 'pre-drill'.",
      "Boot Kali + Metasploitable2 on a Host-Only (isolated) network, not bridged Wi-Fi.",
      "Run: nmap -sV -T4 <metasploitable-ip>",
      "Write down 3 open services and their versions.",
    ],
    success_check: "3 services + versions written in your notes.",
  },
  {
    title: "TryHackMe Micro-Task",
    category: "sandbox_hack",
    duration_minutes: 10,
    xp: 60,
    gold: 30,
    environment: "browser_lab",
    safety_note: "Zero installs on macOS. Everything runs in the browser AttackBox.",
    steps: [
      "Open TryHackMe and launch the in-browser AttackBox.",
      "Complete exactly ONE task block of your current room.",
      "Copy the key command you used into your notes.",
    ],
    success_check: "One task marked complete on TryHackMe.",
  },
  {
    title: "Python Port Checker in a Throwaway Container",
    category: "sandbox_dev",
    duration_minutes: 10,
    xp: 60,
    gold: 30,
    environment: "docker_container",
    safety_note: "`--rm` makes the container disposable. No volume mounts, so it can't touch macOS files.",
    steps: [
      "docker run --rm -it python:3.12-slim bash",
      "Start a target inside it: python3 -m http.server 8000 &",
      "Write scan.py: loop ports 7990–8010 on 127.0.0.1 with socket.connect_ex and print open ones.",
      "Run python3 scan.py",
    ],
    success_check: "Your script prints that port 8000 is open.",
  },
  {
    title: "Linux Permissions Drill",
    category: "sandbox_dev",
    duration_minutes: 10,
    xp: 60,
    gold: 30,
    environment: "docker_container",
    safety_note: "Disposable Ubuntu container; exit and it's gone.",
    steps: [
      "docker run --rm -it ubuntu:24.04 bash",
      "useradd -m hunter && echo top-secret > /root/secret.txt && chmod 600 /root/secret.txt",
      "su hunter -c 'cat /root/secret.txt'",
      "Explain in one line why it failed.",
    ],
    success_check: "You get 'Permission denied' and can explain owner/group/other bits.",
  },
  {
    title: "Bash Log Hunt",
    category: "sandbox_dev",
    duration_minutes: 10,
    xp: 60,
    gold: 30,
    environment: "docker_container",
    safety_note: "Use a disposable container and fake log lines. No real systems involved.",
    steps: [
      "docker run --rm -it alpine sh",
      "Create 6 fake lines: 'Failed password for root from 10.0.0.X' with 3 different IPs.",
      "grep -c 'Failed password' log.txt",
      "grep -o 'from [0-9.]*' log.txt | sort | uniq -c | sort -rn",
    ],
    success_check: "You can name the IP with the most failed logins.",
  },
  {
    title: "Snapshot Discipline Drill",
    category: "sandbox_dev",
    duration_minutes: 8,
    xp: 50,
    gold: 25,
    environment: "utm_vm",
    safety_note: "This drill is the Unbreakable Mac rule in action: break the VM, never the Mac.",
    steps: [
      "In UTM, snapshot your Kali VM.",
      "Inside the VM, install a random package (e.g. sudo apt install cowsay).",
      "Revert to the snapshot.",
      "Confirm the package is gone.",
    ],
    success_check: "`cowsay` is not found after revert.",
  },
  {
    title: "OWASP Top 10 Flash Read",
    category: "sandbox_hack",
    duration_minutes: 10,
    xp: 50,
    gold: 25,
    environment: "browser_lab",
    safety_note: "Reading only. Nothing to install.",
    steps: [
      "Open the OWASP Top 10 and pick one category you haven't read.",
      "Write 3 bullets: what it is, a real example, how it's fixed.",
    ],
    success_check: "3 bullets saved in your notes.",
  },
  {
    title: "Discrete: Tautology Check",
    category: "discrete",
    duration_minutes: 10,
    xp: 60,
    gold: 30,
    environment: "paper_and_pen",
    safety_note: "Paper only.",
    steps: ["Build the full truth table for ((p → q) ∧ (q → r)) → (p → r).", "Decide: tautology, contradiction or contingency?"],
    success_check: "All 8 rows are T, so it's a tautology (hypothetical syllogism).",
  },
  {
    title: "Discrete: Proof by Induction",
    category: "discrete",
    duration_minutes: 10,
    xp: 60,
    gold: 30,
    environment: "paper_and_pen",
    safety_note: "Paper only.",
    steps: ["Prove 1 + 2 + … + n = n(n+1)/2 for all n ≥ 1.", "Write the base case, the hypothesis and the inductive step separately."],
    success_check: "Inductive step: k(k+1)/2 + (k+1) = (k+1)(k+2)/2.",
  },
  {
    title: "Discrete: Counting Subsets",
    category: "discrete",
    duration_minutes: 5,
    xp: 40,
    gold: 20,
    environment: "paper_and_pen",
    safety_note: "Paper only.",
    steps: ["How many 3-element subsets does a 7-element set have?", "How many subsets in total?"],
    success_check: "C(7,3) = 35 and 2⁷ = 128.",
  },
  {
    title: "Discrete: Euclid's GCD",
    category: "discrete",
    duration_minutes: 5,
    xp: 40,
    gold: 20,
    environment: "paper_and_pen",
    safety_note: "Paper only.",
    steps: ["Find gcd(252, 198) using the Euclidean algorithm. Show every division step."],
    success_check: "252 = 1·198 + 54 → 198 = 3·54 + 36 → 54 = 1·36 + 18 → 36 = 2·18, so gcd = 18.",
  },
  {
    title: "Math-I: Product Rule",
    category: "math_i",
    duration_minutes: 5,
    xp: 40,
    gold: 20,
    environment: "paper_and_pen",
    safety_note: "Paper only.",
    steps: ["Differentiate f(x) = x² · sin x."],
    success_check: "f′(x) = 2x·sin x + x²·cos x.",
  },
  {
    title: "Math-I: Standard Limit",
    category: "math_i",
    duration_minutes: 5,
    xp: 40,
    gold: 20,
    environment: "paper_and_pen",
    safety_note: "Paper only.",
    steps: ["Evaluate lim (x→0) sin(3x) / x.", "Show the substitution you used."],
    success_check: "= 3 · lim sin(3x)/(3x) = 3.",
  },
  {
    title: "Math-I: Integration by Parts",
    category: "math_i",
    duration_minutes: 10,
    xp: 60,
    gold: 30,
    environment: "paper_and_pen",
    safety_note: "Paper only.",
    steps: ["Evaluate ∫ x·eˣ dx.", "State your choice of u and dv."],
    success_check: "u = x, dv = eˣdx → eˣ(x − 1) + C.",
  },
  {
    title: "Math-I: Critical Points",
    category: "math_i",
    duration_minutes: 10,
    xp: 60,
    gold: 30,
    environment: "paper_and_pen",
    safety_note: "Paper only.",
    steps: ["Find and classify the critical points of f(x) = x³ − 3x."],
    success_check: "x = ±1. f″(1) = 6 > 0 → local min at x = 1; f″(−1) = −6 < 0 → local max at x = −1.",
  },
];

/* ============================================================================
 * 3. UTILITIES
 * ========================================================================== */

const pad = (n: number) => String(n).padStart(2, "0");
const dateKey = (d: Date = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseKey = (k: string) => {
  const [y, m, d] = k.split("-").map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1);
};
const daysBetween = (a: string, b: string) => Math.round((parseKey(b).getTime() - parseKey(a).getTime()) / 86_400_000);
const isSaturday = (d: Date) => d.getDay() === 6;
const appliesOn = (q: Quest, d: Date) => (q.schedule === "daily" ? true : q.schedule === "workday" ? !isSaturday(d) : isSaturday(d));
const scheduleLabel = (s: Schedule) => (s === "daily" ? "Daily" : s === "workday" ? "Sun–Fri" : "Saturday only");
const uid = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(Math.random() * arr.length)]!;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const fmtClock = (sec: number) => `${pad(Math.floor(sec / 60))}:${pad(sec % 60)}`;
const fmtNpr = (n: number) => `NPR ${Math.round(n).toLocaleString("en-IN")}`;
const fmtUsd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const fmtDateTime = (iso: string) =>
  new Date(iso).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

/** Display names: 2–24 letters/numbers/spaces/._- ; returns null when invalid. */
const cleanName = (raw: string): string | null => {
  const n = raw.replace(/\s+/g, " ").trim();
  return /^[\p{L}\p{N} ._-]{2,24}$/u.test(n) ? n : null;
};
const LINKED_UID_KEY = "grand-system:linked-uid";
const LOCAL_UPDATED_KEY = "grand-system:local-updated-at";
const hasProgress = (s: AppState) => s.player.totalXp > 0 || s.penalties.length > 0 || s.deposits.length > 0;

const xpToNext = (level: number) => 100 + (level - 1) * 40;
function rankFor(level: number): RankLetter {
  if (level >= 50) return "S";
  if (level >= 35) return "A";
  if (level >= 20) return "B";
  if (level >= 10) return "C";
  if (level >= 5) return "D";
  return "E";
}
const RANK_STYLE: Record<RankLetter, string> = {
  E: "text-slate-300 border-slate-500/60 bg-slate-500/10",
  D: "text-emerald-neon border-emerald-neon/60 bg-emerald-neon/10",
  C: "text-cyan-neon border-cyan-neon/60 bg-cyan-neon/10",
  B: "text-violet-300 border-violet-400/60 bg-violet-500/10",
  A: "text-gold-neon border-gold-neon/60 bg-gold-neon/10 shadow-glow-gold",
  S: "text-crimson-neon border-crimson-neon/70 bg-crimson-neon/10 shadow-glow-crimson",
};

function parseYouTubeId(raw: string): string | null {
  const input = raw.trim();
  try {
    const u = new URL(input);
    const host = u.hostname.replace(/^(www\.|m\.|music\.)/, "");
    if (host === "youtu.be") return /^[\w-]{11}/.exec(u.pathname.slice(1))?.[0] ?? null;
    if (host.endsWith("youtube.com") || host.endsWith("youtube-nocookie.com")) {
      const v = u.searchParams.get("v");
      if (v && /^[\w-]{11}$/.test(v)) return v;
      const m = /^\/(embed|shorts|live|v)\/([\w-]{11})/.exec(u.pathname);
      if (m) return m[2]!;
    }
  } catch {
    /* not a URL */
  }
  return null;
}

const looksLikeVideoUrl = (url: string) => /\.(mp4|webm|mov|m4v|ogv)(\?|#|$)/i.test(url);

function systemNotify(title: string, body: string) {
  if (typeof window === "undefined" || !("Notification" in window) || Notification.permission !== "granted") return;
  try {
    new Notification(title, { body, icon: "./favicon.svg", tag: "grand-system", requireInteraction: true });
  } catch {
    /* some mobile browsers only allow notifications via a service worker */
  }
}

/* ---------- IndexedDB blob store for uploaded music/video ---------- */
const idb = {
  open(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open("grand-system-media", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("files");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  },
  async run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await idb.open();
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction("files", mode);
      const req = fn(tx.objectStore("files"));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  },
  put: (id: string, blob: Blob) => idb.run("readwrite", (s) => s.put(blob, id)),
  get: (id: string) => idb.run<Blob | undefined>("readonly", (s) => s.get(id) as IDBRequest<Blob | undefined>),
  del: (id: string) => idb.run("readwrite", (s) => s.delete(id)),
};

/* ---------- Optional API sync (PostgreSQL via /server) ---------- */
const remote = {
  enabled: API_URL.length > 0,
  async req<T = unknown>(path: string, method = "GET", body?: unknown): Promise<T | null> {
    if (!API_URL) return null;
    const res = await fetch(`${API_URL}${path}`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) throw new Error((await res.text()) || res.statusText);
    return res.status === 204 ? null : ((await res.json()) as T);
  },
  fire(path: string, method: string, body?: unknown) {
    if (!API_URL) return;
    remote.req(path, method, body).catch((e: unknown) => console.warn("[grand-system sync]", path, e));
  },
};

/* ============================================================================
 * 4. AUDIO — SFX (Web Audio) + BUILT-IN SYNTH HYPE TRACKS
 * ========================================================================== */

function createAudioContext(): AudioContext | null {
  const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  const AC = w.AudioContext ?? w.webkitAudioContext;
  return AC ? new AC() : null;
}

function makeNoise(ctx: AudioContext): AudioBuffer {
  const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}

class Sfx {
  private ctx: AudioContext | null = null;
  enabled = true;

  private get(): AudioContext | null {
    if (!this.enabled) return null;
    if (!this.ctx) this.ctx = createAudioContext();
    if (this.ctx?.state === "suspended") void this.ctx.resume();
    return this.ctx;
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, delay = 0, slideTo?: number) {
    const ctx = this.get();
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  click() {
    this.tone(1200, 0.04, "square", 0.04);
  }
  coin() {
    this.tone(988, 0.08, "square", 0.07);
    this.tone(1319, 0.3, "square", 0.07, 0.08);
  }
  levelUp() {
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => this.tone(f, 0.22, "triangle", 0.12, i * 0.09));
    this.tone(1568, 0.6, "sine", 0.1, 0.5);
  }
  warn() {
    this.tone(220, 0.25, "sawtooth", 0.16);
    this.tone(155, 0.5, "sawtooth", 0.16, 0.25);
  }
  chime() {
    [783.99, 987.77, 1174.66].forEach((f, i) => this.tone(f, 0.5, "sine", 0.14, i * 0.14));
  }
  alarm() {
    for (let i = 0; i < 6; i++) this.tone(620, 0.3, "square", 0.13, i * 0.34, 1240);
    this.tone(140, 2, "sawtooth", 0.08);
  }
}
const sfx = new Sfx();

/** Original generative “hype tracks” rendered live with Web Audio — always available offline. */
class SynthPlayer {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private iv: number | null = null;
  private sustained: AudioScheduledSourceNode[] = [];
  private noise: AudioBuffer | null = null;
  private step = 0;
  private nextTime = 0;
  private preset: SynthPreset = "pulse";

  start(preset: SynthPreset, volume: number) {
    this.stop();
    const ctx = this.ctx ?? createAudioContext();
    if (!ctx) return;
    this.ctx = ctx;
    void ctx.resume();
    this.preset = preset;
    const master = ctx.createGain();
    master.gain.value = volume * 0.5;
    master.connect(ctx.destination);
    this.master = master;
    this.noise = this.noise ?? makeNoise(ctx);
    this.step = 0;
    this.nextTime = ctx.currentTime + 0.06;
    if (preset === "drone") this.startDrone();
    if (preset === "drums") this.startSub(41.2);
    this.iv = window.setInterval(() => this.schedule(), 25);
  }

  stop() {
    if (this.iv !== null) window.clearInterval(this.iv);
    this.iv = null;
    this.sustained.forEach((n) => {
      try {
        n.stop();
      } catch {
        /* already stopped */
      }
    });
    this.sustained = [];
    if (this.master && this.ctx) {
      const m = this.master;
      m.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
      window.setTimeout(() => m.disconnect(), 400);
    }
    this.master = null;
  }

  setVolume(v: number) {
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(v * 0.5, this.ctx.currentTime, 0.05);
  }

  private bpm() {
    return this.preset === "pulse" ? 118 : this.preset === "drums" ? 92 : 60;
  }

  private schedule() {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const sixteenth = 60 / this.bpm() / 4;
    while (this.nextTime < ctx.currentTime + 0.12) {
      this.playStep(this.step, this.nextTime, sixteenth);
      this.nextTime += sixteenth;
      this.step = (this.step + 1) % 64;
    }
  }

  private playStep(s: number, t: number, sixteenth: number) {
    if (this.preset === "pulse") {
      if (s % 4 === 0) this.kick(t);
      if (s % 4 === 2) this.hat(t, 0.05);
      if (s % 8 === 4) this.snare(t, 0.12);
      const BASS = [55, 55, 65.41, 55, 82.41, 55, 73.42, 55, 55, 55, 65.41, 55, 98, 82.41, 73.42, 65.41];
      if (s % 2 === 0) this.bass(BASS[(s / 2) % 16]!, t, sixteenth * 1.8);
      if (s % 32 === 0) [220, 261.63, 329.63].forEach((f) => this.pad(f, t, sixteenth * 30));
    } else if (this.preset === "drone") {
      if (s % 16 === 0) this.bell(pick([440, 523.25, 587.33, 659.25, 392]), t);
    } else {
      const TAIKO = [1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 1, 1];
      if (TAIKO[s % 16]) this.tom(t, s % 16 === 0 ? 0.9 : 0.55);
      if (s % 8 === 4) this.snare(t, 0.08);
    }
  }

  private env(t: number, peak: number, decay: number) {
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    g.connect(this.master!);
    return g;
  }

  private kick(t: number) {
    const o = this.ctx!.createOscillator();
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(40, t + 0.18);
    o.connect(this.env(t, 0.9, 0.3));
    o.start(t);
    o.stop(t + 0.32);
  }

  private tom(t: number, vol: number) {
    const o = this.ctx!.createOscillator();
    o.frequency.setValueAtTime(95, t);
    o.frequency.exponentialRampToValueAtTime(48, t + 0.35);
    o.connect(this.env(t, vol, 0.55));
    o.start(t);
    o.stop(t + 0.6);
  }

  private noiseHit(t: number, vol: number, decay: number, filterType: BiquadFilterType, freq: number) {
    const src = this.ctx!.createBufferSource();
    src.buffer = this.noise;
    const f = this.ctx!.createBiquadFilter();
    f.type = filterType;
    f.frequency.value = freq;
    src.connect(f).connect(this.env(t, vol, decay));
    src.start(t, Math.random() * 0.5);
    src.stop(t + decay + 0.02);
  }

  private hat(t: number, vol: number) {
    this.noiseHit(t, vol, 0.05, "highpass", 7000);
  }

  private snare(t: number, vol: number) {
    this.noiseHit(t, vol, 0.16, "bandpass", 1800);
  }

  private bass(freq: number, t: number, dur: number) {
    const o = this.ctx!.createOscillator();
    o.type = "sawtooth";
    o.frequency.value = freq;
    const f = this.ctx!.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.setValueAtTime(900, t);
    f.frequency.exponentialRampToValueAtTime(180, t + dur);
    o.connect(f).connect(this.env(t, 0.22, dur));
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private pad(freq: number, t: number, dur: number) {
    const o = this.ctx!.createOscillator();
    o.type = "triangle";
    o.frequency.value = freq;
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.035, t + dur * 0.3);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master!);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private bell(freq: number, t: number) {
    [1, 2.76, 5.4].forEach((ratio, i) => {
      const o = this.ctx!.createOscillator();
      o.type = "sine";
      o.frequency.value = freq * ratio;
      o.connect(this.env(t, 0.09 / (i + 1), 3.2 / (i + 1)));
      o.start(t);
      o.stop(t + 3.3);
    });
  }

  private startSub(freq: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.value = 0.12;
    o.connect(g).connect(this.master!);
    o.start();
    this.sustained.push(o);
  }

  private startDrone() {
    const ctx = this.ctx!;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 420;
    filter.Q.value = 6;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 260;
    lfo.connect(lfoGain).connect(filter.frequency);
    const g = ctx.createGain();
    g.gain.value = 0.09;
    filter.connect(g).connect(this.master!);
    [55, 55.35, 82.41, 110.2].forEach((f) => {
      const o = ctx.createOscillator();
      o.type = "sawtooth";
      o.frequency.value = f;
      o.connect(filter);
      o.start();
      this.sustained.push(o);
    });
    lfo.start();
    this.sustained.push(lfo);
    this.startSub(55);
  }
}
const synth = new SynthPlayer();

/* ============================================================================
 * 5. STATE: DEFAULTS, LOAD, PERSIST
 * ========================================================================== */

function defaultState(): AppState {
  const today = dateKey();
  return {
    version: 1,
    player: {
      handle: HANDLE,
      level: 1,
      xp: 0,
      totalXp: 0,
      hp: 100,
      gold: 50,
      travelFundNpr: 0,
      travelGoalNpr: 400000,
      usdRate: 138,
      mode: isSaturday(new Date()) ? "raid" : "pocket",
      modeAuto: true,
      cleanSince: today,
      taperStart: today,
    },
    quests: [...CANON_QUESTS, ...DEFAULT_SIDE_QUESTS],
    completions: {},
    checks: {},
    penalties: [],
    purchases: [],
    media: [...BUILTIN_MEDIA],
    deposits: [],
    alertLog: [],
    lastEvalDate: today,
    lastAlertKey: "",
    alertsEnabled: true,
    soundOn: true,
    profile: { name: "", onboarded: false },
  };
}

/** Rebuilds state from storage and re-asserts the canon quests so localStorage tampering can't edit/delete them. */
function hydrate(raw: Partial<AppState> | null): AppState {
  const def = defaultState();
  if (!raw || typeof raw !== "object") return def;
  const side = (Array.isArray(raw.quests) ? raw.quests : def.quests).filter((q) => q && !q.isLocked && !CANON_IDS.has(q.id));
  const userMedia = (Array.isArray(raw.media) ? raw.media : []).filter((m) => m && !m.builtIn);
  return {
    ...def,
    ...raw,
    version: 1,
    player: { ...def.player, ...(raw.player ?? {}), handle: HANDLE },
    profile: {
      name: cleanName(raw.profile?.name ?? "") ?? "",
      onboarded: raw.profile?.onboarded === true && Boolean(cleanName(raw.profile?.name ?? "")),
    },
    quests: [...CANON_QUESTS, ...side],
    media: [...BUILTIN_MEDIA, ...userMedia],
    completions: raw.completions ?? {},
    checks: raw.checks ?? {},
    penalties: raw.penalties ?? [],
    purchases: raw.purchases ?? [],
    deposits: raw.deposits ?? [],
    alertLog: raw.alertLog ?? [],
  };
}

function loadState(): AppState {
  try {
    const txt = localStorage.getItem(STORAGE_KEY);
    return hydrate(txt ? (JSON.parse(txt) as Partial<AppState>) : null);
  } catch {
    return defaultState();
  }
}

/* ============================================================================
 * 6. COUNTDOWN TIMER HOOK (timestamp-based, survives reloads)
 * ========================================================================== */

type TimerStatus = "idle" | "running" | "paused" | "done";
interface TimerState {
  durationSec: number;
  remainingSec: number;
  endAt: number | null;
  status: TimerStatus;
  targetId: string | null;
}

function loadTimer(): TimerState {
  const fallback: TimerState = { durationSec: 600, remainingSec: 600, endAt: null, status: "idle", targetId: null };
  try {
    const t = JSON.parse(localStorage.getItem(TIMER_KEY) ?? "null") as TimerState | null;
    return t && typeof t.durationSec === "number" ? t : fallback;
  } catch {
    return fallback;
  }
}

function useCountdown(onDone: () => void) {
  const [t, setT] = useState<TimerState>(loadTimer);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    try {
      localStorage.setItem(TIMER_KEY, JSON.stringify(t));
    } catch {
      /* storage full / private mode */
    }
  }, [t]);

  useEffect(() => {
    if (t.status !== "running" || t.endAt === null) return;
    const endAt = t.endAt;
    const iv = window.setInterval(() => {
      const rem = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
      if (rem <= 0) {
        window.clearInterval(iv);
        setT((p) => ({ ...p, remainingSec: 0, endAt: null, status: "done" }));
        onDoneRef.current();
      } else {
        setT((p) => (p.remainingSec === rem ? p : { ...p, remainingSec: rem }));
      }
    }, 250);
    return () => window.clearInterval(iv);
  }, [t.status, t.endAt]);

  const start = useCallback((opts?: { durationSec?: number; targetId?: string | null }) => {
    setT((p) => {
      const durationSec = opts?.durationSec ?? p.durationSec;
      const fresh = opts?.durationSec !== undefined || p.status === "done" || p.status === "idle";
      const remainingSec = fresh ? durationSec : p.remainingSec;
      return {
        durationSec,
        remainingSec,
        endAt: Date.now() + remainingSec * 1000,
        status: "running",
        targetId: opts && "targetId" in opts ? (opts.targetId ?? null) : p.targetId,
      };
    });
  }, []);
  const pause = useCallback(() => setT((p) => (p.status === "running" ? { ...p, endAt: null, status: "paused" } : p)), []);
  const reset = useCallback(
    (durationSec?: number) =>
      setT((p) => {
        const d = durationSec ?? p.durationSec;
        return { ...p, durationSec: d, remainingSec: d, endAt: null, status: "idle" };
      }),
    [],
  );
  const setTarget = useCallback((targetId: string | null) => setT((p) => ({ ...p, targetId })), []);

  return { t, start, pause, reset, setTarget };
}
type Countdown = ReturnType<typeof useCountdown>;

/* ============================================================================
 * 7. SMALL UI PRIMITIVES
 * ========================================================================== */

function Card({ children, className = "", glow }: { children: ReactNode; className?: string; glow?: "cyan" | "gold" | "emerald" | "crimson" }) {
  const glowCls =
    glow === "cyan"
      ? "border-cyan-neon/30 shadow-glow-cyan"
      : glow === "gold"
        ? "border-gold-neon/30 shadow-glow-gold"
        : glow === "emerald"
          ? "border-emerald-neon/30 shadow-glow-emerald"
          : glow === "crimson"
            ? "border-crimson-neon/40 shadow-glow-crimson"
            : "";
  return <section className={`glass relative overflow-hidden ${glowCls} ${className}`}>{children}</section>;
}

function CardHeader({ icon, title, color, right }: { icon: ReactNode; title: string; color: string; right?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2 border-b border-slate-800/80 px-4 py-3">
      <div className="flex min-w-0 items-center gap-2">
        <span style={{ color }} className="shrink-0">
          {icon}
        </span>
        <h2 className="truncate font-display text-sm font-bold uppercase tracking-[0.14em]" style={{ color }}>
          {title}
        </h2>
      </div>
      {right}
    </div>
  );
}

function Bar({ value, max, color, height = 8, label }: { value: number; max: number; color: string; height?: number; label?: string }) {
  const pct = max > 0 ? clamp((value / max) * 100, 0, 100) : 0;
  return (
    <div
      className="w-full overflow-hidden rounded-full bg-slate-800/90 ring-1 ring-slate-700/60"
      style={{ height }}
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(value)}
      aria-valuemin={0}
      aria-valuemax={max}
    >
      <motion.div
        className="h-full rounded-full"
        style={{ background: `linear-gradient(90deg, ${color}99, ${color})`, boxShadow: `0 0 12px ${color}88` }}
        initial={false}
        animate={{ width: `${pct}%` }}
        transition={{ type: "spring", stiffness: 120, damping: 20 }}
      />
    </div>
  );
}

function Chip({ children, color = "slate" }: { children: ReactNode; color?: "slate" | "cyan" | "gold" | "emerald" | "crimson" }) {
  const cls = {
    slate: "border-slate-700 text-slate-300 bg-slate-800/60",
    cyan: "border-cyan-neon/40 text-cyan-neon bg-cyan-neon/10",
    gold: "border-gold-neon/40 text-gold-neon bg-gold-neon/10",
    emerald: "border-emerald-neon/40 text-emerald-neon bg-emerald-neon/10",
    crimson: "border-crimson-neon/50 text-crimson-neon bg-crimson-neon/10",
  }[color];
  return <span className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider ${cls}`}>{children}</span>;
}

/* ============================================================================
 * 8. MAIN APP
 * ========================================================================== */

interface ToastMsg {
  id: string;
  text: string;
  tone: Tone;
}
interface LiveAlert {
  id: string;
  message: string;
  kind: AlertEntry["kind"];
  remaining: string[];
}
interface LevelUpInfo {
  level: number;
  rank: RankLetter;
  rankUp: boolean;
}

export default function App() {
  const [state, setState] = useState<AppState>(loadState);
  const stateRef = useRef(state);
  const commit = useCallback((next: AppState) => {
    stateRef.current = next;
    setState(next);
  }, []);
  const patch = useCallback((fn: (s: AppState) => AppState) => commit(fn(stateRef.current)), [commit]);

  const [now, setNow] = useState(() => new Date());
  const [toasts, setToasts] = useState<ToastMsg[]>([]);
  const [alert, setAlert] = useState<LiveAlert | null>(null);
  const [levelUp, setLevelUp] = useState<LevelUpInfo | null>(null);
  const [factPenalty, setFactPenalty] = useState<Penalty | null>(null);
  const [fundOpen, setFundOpen] = useState(false);
  const [rightTab, setRightTab] = useState<"shop" | "penalty" | "media">("shop");
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | "unsupported">(() =>
    typeof window !== "undefined" && "Notification" in window ? Notification.permission : "unsupported",
  );

  // media controller (the dock renders the actual elements)
  const [activeMediaId, setActiveMediaId] = useState<string | null>(null);
  const [activeSrc, setActiveSrc] = useState("");
  const [playing, setPlaying] = useState(false);
  const [loop, setLoop] = useState(true);
  const [volume, setVolume] = useState(0.7);
  const objectUrls = useRef(new Map<string, string>());

  sfx.enabled = state.soundOn;

  /* ---------- persistence ---------- */
  // Ask the browser to keep this site's storage even under disk pressure.
  useEffect(() => {
    void navigator.storage?.persist?.().catch(() => undefined);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      localStorage.setItem(LOCAL_UPDATED_KEY, String(Date.now()));
    } catch {
      /* quota / private mode — app keeps running in memory */
    }
  }, [state]);

  /* ---------- optional: pull authoritative state from the API on boot ---------- */
  useEffect(() => {
    if (!remote.enabled) return;
    remote
      .req<Partial<AppState>>(`/api/players/${HANDLE}/state`)
      .then((srv) => {
        if (!srv) return;
        const local = stateRef.current;
        commit(
          hydrate({
            ...local,
            ...srv,
            media: [...(srv.media ?? []), ...local.media.filter((m) => m.local)],
          }),
        );
      })
      .catch((e: unknown) => console.warn("[grand-system sync] using local state:", e));
  }, [commit]);

  /* debounced player push */
  useEffect(() => {
    if (!remote.enabled) return;
    const id = window.setTimeout(() => remote.fire(`/api/players/${HANDLE}`, "PATCH", state.player), 1200);
    return () => window.clearTimeout(id);
  }, [state.player]);

  /* ---------- toasts ---------- */
  const toast = useCallback((text: string, tone: Tone = "info") => {
    const id = uid();
    setToasts((t) => [...t.slice(-3), { id, text, tone }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);

  /* ---------- derived ---------- */
  const today = dateKey(now);
  const saturday = isSaturday(now);
  const effectiveMode: Mode = state.player.modeAuto ? (saturday ? "raid" : "pocket") : state.player.mode;
  const doneToday = useMemo(() => new Set(state.completions[today] ?? []), [state.completions, today]);
  const unpaid = state.penalties.filter((p) => !p.paidAt);
  const shopLocked = state.player.hp < SHOP_HP_GATE || unpaid.length > 0;
  const cleanStreak = Math.max(0, daysBetween(state.player.cleanSince, today));
  const taperDay = clamp(daysBetween(state.player.taperStart, today), 0, 6);
  const canonToday = state.quests.filter((q) => q.isLocked && appliesOn(q, now));
  const canonRemaining = canonToday.filter((q) => !doneToday.has(q.id));

  /* ---------- rewards / leveling ---------- */
  const grant = useCallback(
    (xp: number, gold: number, hpDelta: number, label: string) => {
      const s = stateRef.current;
      let { level, xp: cur } = s.player;
      const startRank = rankFor(level);
      cur += xp;
      let gained = 0;
      while (cur >= xpToNext(level)) {
        cur -= xpToNext(level);
        level += 1;
        gained += 1;
      }
      commit({
        ...s,
        player: {
          ...s.player,
          level,
          xp: cur,
          totalXp: s.player.totalXp + xp,
          gold: s.player.gold + gold,
          hp: clamp(s.player.hp + hpDelta, 0, 100),
        },
      });
      if (gained > 0) {
        const rank = rankFor(level);
        setLevelUp({ level, rank, rankUp: rank !== startRank });
        sfx.levelUp();
        systemNotify("LEVEL UP", `Level ${level} — ${rank}-Rank Hunter`);
      } else {
        sfx.coin();
      }
      toast(`${label}: +${xp} XP · +${gold} Gold${hpDelta ? ` · +${hpDelta} HP` : ""}`, "success");
    },
    [commit, toast],
  );

  /* ---------- quests ---------- */
  const completeQuest = useCallback(
    (id: string) => {
      const s = stateRef.current;
      const q = s.quests.find((x) => x.id === id);
      if (!q) return;
      const d = new Date();
      const k = dateKey(d);
      if (q.isLocked && !appliesOn(q, d)) {
        toast(q.schedule === "saturday" ? "The Grand Raid opens on Saturday." : "Rest day: the Grand Raid replaces this quest today.", "warn");
        return;
      }
      if ((s.completions[k] ?? []).includes(id)) {
        toast("Already cleared today. Come back tomorrow, Hunter.", "info");
        return;
      }
      commit({ ...s, completions: { ...s.completions, [k]: [...(s.completions[k] ?? []), id] } });
      grant(q.xp, q.gold, 5, "Quest cleared");
      remote.fire(`/api/quests/${encodeURIComponent(id)}/complete`, "POST", { handle: HANDLE, date: k });
      if (id === "canon-savings") setFundOpen(true);
    },
    [commit, grant, toast],
  );

  const addQuest = useCallback(
    (q: Pick<Quest, "title" | "durationMin" | "xp" | "gold">) => {
      const quest: Quest = {
        id: uid(),
        title: q.title.trim(),
        description: "",
        category: "custom",
        xp: clamp(Math.round(q.xp), 0, 500),
        gold: clamp(Math.round(q.gold), 0, 500),
        durationMin: q.durationMin,
        isLocked: false,
        schedule: "daily",
        steps: [],
        createdAt: NOW_ISO(),
      };
      patch((s) => ({ ...s, quests: [...s.quests, quest] }));
      remote.fire(`/api/quests`, "POST", { handle: HANDLE, ...quest });
      sfx.click();
      toast("Side quest registered.", "success");
    },
    [patch, toast],
  );

  const updateQuest = useCallback(
    (id: string, changes: Partial<Pick<Quest, "title" | "durationMin" | "xp" | "gold">>) => {
      const target = stateRef.current.quests.find((q) => q.id === id);
      if (!target) return;
      if (target.isLocked || CANON_IDS.has(id)) {
        sfx.warn();
        toast("SYSTEM VOW — CANNOT EDIT OR DELETE", "error");
        return;
      }
      patch((s) => ({ ...s, quests: s.quests.map((q) => (q.id === id ? { ...q, ...changes } : q)) }));
      remote.fire(`/api/quests/${encodeURIComponent(id)}`, "PATCH", changes);
      toast("Side quest updated.", "success");
    },
    [patch, toast],
  );

  const deleteQuest = useCallback(
    (id: string) => {
      const target = stateRef.current.quests.find((q) => q.id === id);
      if (!target) return;
      if (target.isLocked || CANON_IDS.has(id)) {
        sfx.warn();
        toast("SYSTEM VOW — CANNOT EDIT OR DELETE", "error");
        return;
      }
      patch((s) => ({ ...s, quests: s.quests.filter((q) => q.id !== id) }));
      remote.fire(`/api/quests/${encodeURIComponent(id)}`, "DELETE");
      toast("Side quest deleted.", "info");
    },
    [patch, toast],
  );

  const toggleCheck = useCallback(
    (questId: string, i: number) => {
      const key = `${dateKey()}|${questId}|${i}`;
      sfx.click();
      patch((s) => ({ ...s, checks: { ...s.checks, [key]: !s.checks[key] } }));
    },
    [patch],
  );

  /* ---------- penalties ---------- */
  const addPenalty = useCallback(
    (category: FactCategory, reason: string, auto = false) => {
      const s = stateRef.current;
      const group = FACTS[category];
      const pen: Penalty = {
        id: uid(),
        category,
        reason: reason.trim() || group.label,
        task: pick(group.penalties),
        factIndex: Math.floor(Math.random() * group.facts.length),
        hpLoss: PENALTY_HP,
        createdAt: NOW_ISO(),
        paidAt: null,
        auto,
      };
      const relapse = category === "weed" || category === "tobacco" || category === "urge";
      commit({
        ...s,
        penalties: [pen, ...s.penalties].slice(0, 200),
        player: {
          ...s.player,
          hp: clamp(s.player.hp - PENALTY_HP, 0, 100),
          cleanSince: relapse ? dateKey() : s.player.cleanSince,
        },
      });
      sfx.warn();
      navigator.vibrate?.([200, 80, 200]);
      setFactPenalty(pen);
      systemNotify(`−${PENALTY_HP} HP · PENALTY ASSIGNED`, `${pen.reason}\nPenalty: ${pen.task}`);
      remote.fire(`/api/penalties`, "POST", { handle: HANDLE, ...pen });
    },
    [commit],
  );

  const payPenalty = useCallback(
    (id: string) => {
      const s = stateRef.current;
      const p = s.penalties.find((x) => x.id === id);
      if (!p || p.paidAt) return;
      const paidAt = NOW_ISO();
      commit({
        ...s,
        penalties: s.penalties.map((x) => (x.id === id ? { ...x, paidAt } : x)),
        player: { ...s.player, hp: clamp(s.player.hp + 10, 0, 100) },
      });
      sfx.coin();
      toast("Penalty cleared. +10 HP. Respect.", "success");
      remote.fire(`/api/penalties/${encodeURIComponent(id)}/pay`, "PATCH", { paidAt });
    },
    [commit, toast],
  );

  /* ---------- shop ---------- */
  const buy = useCallback(
    (item: ShopItem) => {
      const s = stateRef.current;
      const locked = s.player.hp < SHOP_HP_GATE || s.penalties.some((p) => !p.paidAt);
      if (locked) {
        sfx.warn();
        toast("Dopamine Shop is sealed. Restore HP ≥ 50 and clear every penalty.", "error");
        return;
      }
      if (s.player.gold < item.cost) {
        sfx.warn();
        toast(`Not enough Gold. You need ${item.cost - s.player.gold} more.`, "warn");
        return;
      }
      const purchase: Purchase = {
        id: uid(),
        itemId: item.id,
        title: item.title,
        cost: item.cost,
        at: NOW_ISO(),
        expiresAt: item.passMin ? new Date(Date.now() + item.passMin * 60_000).toISOString() : null,
      };
      commit({ ...s, player: { ...s.player, gold: s.player.gold - item.cost }, purchases: [purchase, ...s.purchases].slice(0, 100) });
      sfx.coin();
      remote.fire(`/api/purchases`, "POST", { handle: HANDLE, ...purchase });
      if (item.id === "travel-boost") {
        toast("Voucher redeemed. Now move real NPR into your Travel Jar and log it.", "success");
        setFundOpen(true);
      } else {
        toast(`Unlocked: ${item.title}. Enjoy it guilt-free.`, "success");
      }
    },
    [commit, toast],
  );

  /* ---------- travel fund ---------- */
  const addDeposit = useCallback(
    (amountNpr: number, note: string) => {
      if (!Number.isFinite(amountNpr) || amountNpr <= 0) return;
      const dep: Deposit = { id: uid(), amountNpr: Math.round(amountNpr), note: note.trim(), at: NOW_ISO() };
      patch((s) => ({
        ...s,
        deposits: [dep, ...s.deposits].slice(0, 500),
        player: { ...s.player, travelFundNpr: s.player.travelFundNpr + dep.amountNpr },
      }));
      sfx.coin();
      toast(`${fmtNpr(dep.amountNpr)} logged to the World-Seeker fund.`, "success");
      remote.fire(`/api/deposits`, "POST", { handle: HANDLE, ...dep });
    },
    [patch, toast],
  );

  /* ---------- timer ---------- */
  const countdown = useCountdown(() => {
    sfx.chime();
    systemNotify("POCKET COMPLETE", "Timer done. Claim your XP & Gold.");
    toast("Timer complete. Claim your reward.", "success");
  });

  const claimTimer = useCallback(() => {
    const { t } = countdown;
    if (t.status !== "done") return;
    const s = stateRef.current;
    const target = t.targetId ? s.quests.find((q) => q.id === t.targetId) : undefined;
    const k = dateKey();
    if (target && appliesOn(target, new Date()) && !(s.completions[k] ?? []).includes(target.id)) {
      completeQuest(target.id);
    } else {
      const raid = t.durationSec >= 1800;
      grant(raid ? 40 : 20, raid ? 20 : 10, 2, raid ? "Raid block" : "Pocket session");
    }
    countdown.reset();
  }, [countdown, completeQuest, grant]);

  const startFocus = useCallback(
    (questId: string | null, minutes?: number) => {
      sfx.click();
      const q = questId ? stateRef.current.quests.find((x) => x.id === questId) : undefined;
      const durationSec = (minutes ?? (q ? Math.min(q.durationMin, 60) : effectiveMode === "raid" ? 60 : 10)) * 60;
      countdown.start({ durationSec, targetId: questId });
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    [countdown, effectiveMode],
  );

  /* ---------- hourly harsh alert engine ---------- */
  const fireAlert = useCallback(
    (kind: AlertEntry["kind"]) => {
      const s = stateRef.current;
      const d = new Date();
      const remaining = s.quests
        .filter((q) => q.isLocked && appliesOn(q, d) && !(s.completions[dateKey(d)] ?? []).includes(q.id))
        .map((q) => q.title);
      let message: string;
      if (kind === "final") {
        message = remaining.length
          ? `FINAL SYSTEM CHECK. ${remaining.length} canon quest${remaining.length > 1 ? "s" : ""} still open. Clear them before midnight or eat the penalty.`
          : "FINAL SYSTEM CHECK. All canon quests cleared. Screens off soon — protect tomorrow's energy.";
      } else if (isSaturday(d)) {
        message = pick(RAID_MESSAGES);
      } else {
        const last = s.alertLog[0]?.message;
        const pool = HOURLY_MESSAGES.filter((m) => m !== last);
        message = pick(pool);
      }
      const entry: AlertEntry = { id: uid(), at: d.toISOString(), message, kind: kind === "hourly" && isSaturday(d) ? "raid" : kind };
      commit({
        ...s,
        alertLog: [entry, ...s.alertLog].slice(0, 30),
        lastAlertKey: kind === "test" ? s.lastAlertKey : `${dateKey(d)}-${d.getHours()}`,
      });
      setAlert({ id: entry.id, message, kind: entry.kind, remaining });
      sfx.alarm();
      navigator.vibrate?.([300, 100, 300, 100, 300]);
      systemNotify("⚠ GRAND SYSTEM — HOURLY CHECK", message);
    },
    [commit],
  );

  /** Midnight rollover: auto-penalty for canon quests missed on the last active day. */
  const evaluateMissed = useCallback(() => {
    const s = stateRef.current;
    const k = dateKey();
    if (!s.lastEvalDate || s.lastEvalDate >= k) return;
    const evalDay = s.lastEvalDate;
    const evalDate = parseKey(evalDay);
    const required = s.quests.filter((q) => q.isLocked && appliesOn(q, evalDate));
    const done = new Set(s.completions[evalDay] ?? []);
    const missed = required.filter((q) => !done.has(q.id));
    const prunedChecks = Object.fromEntries(Object.entries(s.checks).filter(([key]) => key.startsWith(k)));
    commit({ ...s, lastEvalDate: k, checks: prunedChecks });
    if (missed.length > 0) {
      addPenalty("missed", `Auto-trigger: missed ${missed.length} canon quest${missed.length > 1 ? "s" : ""} on ${evalDay} — ${missed.map((q) => q.title.split(":")[0]).join(", ")}`, true);
    } else if (required.length > 0) {
      grant(0, 20, 10, `Perfect day bonus (${evalDay})`);
    }
  }, [addPenalty, commit, grant]);

  /** Master tick: clock, missed-quest triggers, hourly alerts, pass expiry. */
  useEffect(() => {
    const tick = () => {
      const d = new Date();
      setNow(d);
      evaluateMissed();
      const s = stateRef.current;
      const h = d.getHours();
      const key = `${dateKey(d)}-${h}`;
      if (s.alertsEnabled && h >= ALERT_START_HOUR && h <= ALERT_END_HOUR && d.getMinutes() < 10 && s.lastAlertKey !== key) {
        fireAlert(h === ALERT_END_HOUR ? "final" : "hourly");
      }
      const expired = s.purchases.filter((p) => p.expiresAt && new Date(p.expiresAt).getTime() <= d.getTime() && new Date(p.expiresAt).getTime() > d.getTime() - 16_000);
      expired.forEach((p) => {
        sfx.warn();
        toast(`Pass expired: ${p.title}. Back to the grind.`, "warn");
        systemNotify("PASS EXPIRED", `${p.title} is over. Back to the grind.`);
      });
    };
    tick();
    const iv = window.setInterval(tick, 15_000);
    return () => window.clearInterval(iv);
  }, [evaluateMissed, fireAlert, toast]);

  /* flash tab title while an alert is live */
  useEffect(() => {
    const base = "GRAND SYSTEM: World-Seeker Protocol";
    if (!alert) {
      document.title = base;
      return;
    }
    let on = false;
    const iv = window.setInterval(() => {
      on = !on;
      document.title = on ? "⚠ MOVE — 10 MINUTES" : base;
    }, 900);
    return () => {
      window.clearInterval(iv);
      document.title = base;
    };
  }, [alert]);

  const requestNotifications = useCallback(async () => {
    if (!("Notification" in window)) {
      toast("This browser doesn't support notifications.", "warn");
      return;
    }
    const res = await Notification.requestPermission();
    setNotifPerm(res);
    toast(res === "granted" ? "Browser notifications armed." : "Notifications blocked. On-screen alerts still work.", res === "granted" ? "success" : "warn");
  }, [toast]);

  /* ---------- mode / settings ---------- */
  const setMode = useCallback(
    (mode: Mode | "auto") => {
      sfx.click();
      patch((s) => ({ ...s, player: { ...s.player, mode: mode === "auto" ? s.player.mode : mode, modeAuto: mode === "auto" } }));
      const next = mode === "auto" ? (isSaturday(new Date()) ? "raid" : "pocket") : mode;
      if (countdown.t.status === "idle") countdown.reset(next === "raid" ? 3600 : 600);
    },
    [patch, countdown],
  );

  /* ---------- media ---------- */
  const resolveSrc = useCallback(
    async (item: MediaItem): Promise<string | null> => {
      if (item.kind === "synth") return item.src;
      if (!item.local) return item.src;
      const cached = objectUrls.current.get(item.id);
      if (cached) return cached;
      const blob = await idb.get(item.id).catch(() => undefined);
      if (!blob) {
        toast("Local file missing from this browser. Re-upload it.", "error");
        return null;
      }
      const url = URL.createObjectURL(blob);
      objectUrls.current.set(item.id, url);
      return url;
    },
    [toast],
  );

  const playMedia = useCallback(
    async (item: MediaItem) => {
      if (activeMediaId === item.id) {
        setPlaying((p) => !p);
        return;
      }
      const src = await resolveSrc(item);
      if (!src) return;
      setPlaying(false);
      setActiveMediaId(item.id);
      setActiveSrc(src);
      window.setTimeout(() => setPlaying(true), 30);
    },
    [activeMediaId, resolveSrc],
  );

  const stopMedia = useCallback(() => {
    setPlaying(false);
    setActiveMediaId(null);
    setActiveSrc("");
  }, []);

  const addMedia = useCallback(
    async (input: { title: string; url?: string; file?: File }) => {
      const id = uid();
      let item: MediaItem;
      if (input.file) {
        const f = input.file;
        try {
          await idb.put(id, f);
        } catch {
          toast("Could not store the file (browser storage full?).", "error");
          return;
        }
        item = { id, title: input.title || f.name, kind: f.type.startsWith("video") ? "video" : "audio", src: `idb:${id}`, local: true, mime: f.type };
      } else {
        const url = (input.url ?? "").trim();
        const yt = parseYouTubeId(url);
        if (yt) item = { id, title: input.title || "YouTube clip", kind: "youtube", src: url, youtubeId: yt };
        else {
          try {
            const u = new URL(url);
            if (!/^https?:$/.test(u.protocol)) throw new Error("bad protocol");
          } catch {
            toast("Paste a valid http(s) URL, a YouTube link, or upload a file.", "error");
            return;
          }
          item = { id, title: input.title || url.split("/").pop() || "Track", kind: looksLikeVideoUrl(url) ? "video" : "audio", src: url };
        }
        remote.fire(`/api/media`, "POST", { handle: HANDLE, ...item });
      }
      patch((s) => ({ ...s, media: [...s.media, item] }));
      sfx.coin();
      toast(`Added to Vault: ${item.title}`, "success");
    },
    [patch, toast],
  );

  const renameMedia = useCallback(
    (id: string, title: string) => {
      const item = stateRef.current.media.find((m) => m.id === id);
      if (!item || item.builtIn || !title.trim()) return;
      patch((s) => ({ ...s, media: s.media.map((m) => (m.id === id ? { ...m, title: title.trim() } : m)) }));
      if (!item.local) remote.fire(`/api/media/${encodeURIComponent(id)}`, "PATCH", { title: title.trim() });
    },
    [patch],
  );

  const deleteMedia = useCallback(
    (id: string) => {
      const item = stateRef.current.media.find((m) => m.id === id);
      if (!item || item.builtIn) return;
      if (activeMediaId === id) stopMedia();
      if (item.local) {
        void idb.del(id).catch(() => undefined);
        const u = objectUrls.current.get(id);
        if (u) URL.revokeObjectURL(u);
        objectUrls.current.delete(id);
      } else {
        remote.fire(`/api/media/${encodeURIComponent(id)}`, "DELETE");
      }
      patch((s) => ({ ...s, media: s.media.filter((m) => m.id !== id) }));
      toast("Removed from Vault.", "info");
    },
    [activeMediaId, patch, stopMedia, toast],
  );

  const activeMedia = state.media.find((m) => m.id === activeMediaId) ?? null;

  /* ---------- Google sign-in + cloud sync ---------- */
  const [cloudUser, setCloudUser] = useState<CloudUser | null>(null);
  const [authReady, setAuthReady] = useState(!cloudConfigured);
  const [syncReady, setSyncReady] = useState(false);
  const [syncStatus, setSyncStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [conflict, setConflict] = useState<{ uid: string; cloud: AppState } | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [signingIn, setSigningIn] = useState(false);

  /** Decide whose progress wins when a Google account appears on this device. */
  const reconcile = useCallback(
    async (user: CloudUser) => {
      setSyncReady(false);
      try {
        const doc = await loadCloudState(user.uid);
        const local = stateRef.current;
        let linked: string | null = null;
        let localUpdated = 0;
        try {
          linked = localStorage.getItem(LINKED_UID_KEY);
          localUpdated = Number(localStorage.getItem(LOCAL_UPDATED_KEY) ?? 0);
        } catch {
          /* storage blocked */
        }
        const cloudState = doc ? hydrate(JSON.parse(doc.stateJson) as Partial<AppState>) : null;
        if (!cloudState) {
          // First sign-in for this account: upload this device's progress.
        } else if (linked === user.uid) {
          if (doc!.clientUpdatedAt > localUpdated) commit(cloudState);
        } else if (!hasProgress(local)) {
          commit(cloudState);
        } else {
          setConflict({ uid: user.uid, cloud: cloudState });
          return; // wait for the player's choice
        }
        try {
          localStorage.setItem(LINKED_UID_KEY, user.uid);
        } catch {
          /* ignore */
        }
        setSyncReady(true);
      } catch (e) {
        console.warn("[cloud] load failed", e);
        setSyncStatus("error");
        toast("Couldn't reach cloud save. Progress stays on this device and will sync when it can.", "warn");
        setSyncReady(true);
      }
    },
    [commit, toast],
  );

  useEffect(() => {
    if (!cloudConfigured) return;
    return onCloudUser((u) => {
      setCloudUser(u);
      setAuthReady(true);
      if (u) void reconcile(u);
      else setSyncReady(false);
    });
  }, [reconcile]);

  // Debounced auto-save to Firestore.
  useEffect(() => {
    if (!cloudUser || !syncReady) return;
    setSyncStatus("saving");
    const id = window.setTimeout(() => {
      saveCloudState(cloudUser.uid, JSON.stringify(state), Date.now())
        .then(() => setSyncStatus("saved"))
        .catch((e: unknown) => {
          console.warn("[cloud] save failed", e);
          setSyncStatus("error");
        });
    }, 1500);
    return () => window.clearTimeout(id);
  }, [state, cloudUser, syncReady]);

  // Retry a failed save when the connection comes back.
  useEffect(() => {
    const retry = () => {
      if (syncStatus === "error") patch((s) => ({ ...s }));
    };
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [syncStatus, patch]);

  const doSignIn = useCallback(async () => {
    setSigningIn(true);
    try {
      const u = await signInWithGoogle();
      if (u) toast(`Signed in as ${u.email}. Progress now syncs to your Google account.`, "success");
    } catch (e) {
      console.warn("[cloud] sign-in failed", e);
      const code = (e as { code?: string }).code ?? "";
      toast(
        code === "auth/unauthorized-domain"
          ? "This site isn't on the Firebase authorized-domains list yet."
          : "Google sign-in failed. Check your connection and try again.",
        "error",
      );
    } finally {
      setSigningIn(false);
    }
  }, [toast]);

  const doSignOut = useCallback(
    async (wipeDevice: boolean) => {
      try {
        await signOutCloud();
      } catch {
        /* already signed out */
      }
      setCloudUser(null);
      setSyncReady(false);
      setSyncStatus("idle");
      setAccountOpen(false);
      try {
        localStorage.removeItem(LINKED_UID_KEY);
        if (wipeDevice) {
          localStorage.removeItem(STORAGE_KEY);
          localStorage.removeItem(TIMER_KEY);
        }
      } catch {
        /* ignore */
      }
      if (wipeDevice) commit(defaultState());
      toast(wipeDevice ? "Signed out and removed progress from this device." : "Signed out. Progress stays on this device.", "info");
    },
    [commit, toast],
  );

  const deleteCloudData = useCallback(async () => {
    if (!cloudUser) return;
    try {
      setSyncReady(false);
      await deleteCloudState(cloudUser.uid);
      await doSignOut(false);
      toast("Your cloud save was deleted. Local progress is kept on this device.", "info");
    } catch {
      toast("Couldn't delete the cloud save. Try again.", "error");
      setSyncReady(true);
    }
  }, [cloudUser, doSignOut, toast]);

  const setProfileName = useCallback(
    (name: string) => {
      const n = cleanName(name);
      if (!n) return false;
      patch((s) => ({ ...s, profile: { name: n, onboarded: true } }));
      return true;
    },
    [patch],
  );

  /* ---------- backup / restore ---------- */
  const backupInputRef = useRef<HTMLInputElement>(null);

  const exportBackup = useCallback(() => {
    const data = { app: "grand-system", exportedAt: NOW_ISO(), state: stateRef.current };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `grand-system-backup-${dateKey()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    try {
      localStorage.setItem("grand-system:last-backup", NOW_ISO());
    } catch {
      /* ignore */
    }
    toast("Backup saved to your Downloads. Keep it somewhere safe (iCloud / Google Drive).", "success");
  }, [toast]);

  const importBackup = useCallback(
    async (file: File) => {
      try {
        const parsed = JSON.parse(await file.text()) as { app?: string; state?: Partial<AppState> };
        if (parsed.app !== "grand-system" || !parsed.state?.player) throw new Error("not a Grand System backup");
        commit(hydrate(parsed.state));
        toast(`Progress restored: Level ${parsed.state.player.level ?? 1}.`, "success");
      } catch {
        toast("That file isn't a valid Grand System backup.", "error");
      }
    },
    [commit, toast],
  );

  const [lastBackup] = useState<string | null>(() => {
    try {
      return localStorage.getItem("grand-system:last-backup");
    } catch {
      return null;
    }
  });
  const backupStale = !lastBackup || Date.now() - new Date(lastBackup).getTime() > 7 * 86_400_000;

  /* ---------- render ---------- */
  return (
    <div className="min-h-screen pb-10 font-sans text-slate-200">
      <TopHud
        name={state.profile.name || "Hunter"}
        photoURL={cloudUser?.photoURL ?? ""}
        syncLabel={!cloudUser ? "local" : syncStatus === "error" ? "error" : syncStatus === "saving" ? "saving" : "synced"}
        onOpenAccount={() => setAccountOpen(true)}
        player={state.player}
        mode={effectiveMode}
        cleanStreak={cleanStreak}
        soundOn={state.soundOn}
        onToggleSound={() => patch((s) => ({ ...s, soundOn: !s.soundOn }))}
        onMode={setMode}
        onOpenFund={() => setFundOpen(true)}
        alert={alert}
        onDismissAlert={() => setAlert(null)}
        onAlertStart={() => {
          setAlert(null);
          startFocus(null, effectiveMode === "raid" ? 60 : 10);
        }}
      />

      <main className="mx-auto grid max-w-[1680px] gap-5 px-4 pt-5 md:grid-cols-2 xl:grid-cols-12">
        {/* LEFT */}
        <div className="flex flex-col gap-5 xl:col-span-3">
          <PocketTimer
            countdown={countdown}
            mode={effectiveMode}
            quests={state.quests.filter((q) => appliesOn(q, now) && !doneToday.has(q.id))}
            onClaim={claimTimer}
            activeMedia={activeMedia}
            playing={playing}
            onToggleMedia={() => (activeMedia ? setPlaying((p) => !p) : void playMedia(BUILTIN_MEDIA[effectiveMode === "raid" ? 2 : 0]!))}
          />
          <AlertEngine
            enabled={state.alertsEnabled}
            onToggle={() => patch((s) => ({ ...s, alertsEnabled: !s.alertsEnabled }))}
            perm={notifPerm}
            onRequestPerm={() => void requestNotifications()}
            onTest={() => fireAlert("test")}
            log={state.alertLog}
            now={now}
          />
          <GameMaster
            mode={effectiveMode}
            player={state.player}
            completedTitles={state.quests.filter((q) => doneToday.has(q.id)).map((q) => q.title)}
            onAddQuest={(q) => addQuest({ title: q.title, durationMin: q.duration_minutes, xp: q.xp, gold: q.gold })}
            onStart={(min) => startFocus(state.quests.find((q) => q.id === "canon-sandbox-or-math" && appliesOn(q, new Date()))?.id ?? null, min)}
            toast={toast}
          />
        </div>

        {/* CENTER */}
        <div className="flex flex-col gap-5 xl:col-span-5">
          <QuestBoard
            quests={state.quests}
            now={now}
            doneToday={doneToday}
            checks={state.checks}
            today={today}
            taperDay={taperDay}
            canonDone={canonToday.length - canonRemaining.length}
            canonTotal={canonToday.length}
            onComplete={completeQuest}
            onFocus={(id) => startFocus(id)}
            onToggleCheck={toggleCheck}
            onAdd={addQuest}
            onUpdate={updateQuest}
            onDelete={deleteQuest}
          />
        </div>

        {/* RIGHT */}
        <div className="flex flex-col gap-5 md:col-span-2 xl:col-span-4">
          <Card>
            <div className="flex border-b border-slate-800" role="tablist" aria-label="System panels">
              {(
                [
                  ["shop", "Dopamine Shop", Store, NEON.gold],
                  ["penalty", "Penalty Box", ShieldAlert, NEON.crimson],
                  ["media", "Media Vault", Music, NEON.cyan],
                ] as const
              ).map(([id, label, Icon, color]) => (
                <button
                  key={id}
                  role="tab"
                  aria-selected={rightTab === id}
                  onClick={() => {
                    sfx.click();
                    setRightTab(id);
                  }}
                  className={`relative flex flex-1 items-center justify-center gap-1.5 px-2 py-3 font-mono text-[11px] font-bold uppercase tracking-wider transition ${
                    rightTab === id ? "text-white" : "text-slate-500 hover:text-slate-300"
                  }`}
                >
                  <Icon size={14} style={{ color: rightTab === id ? color : undefined }} />
                  <span className="hidden sm:inline">{label}</span>
                  <span className="sm:hidden">{label.split(" ")[0]}</span>
                  {id === "penalty" && unpaid.length > 0 && (
                    <span className="ml-1 rounded-full bg-crimson-neon px-1.5 text-[10px] text-black">{unpaid.length}</span>
                  )}
                  {rightTab === id && (
                    <motion.span layoutId="tab-underline" className="absolute inset-x-2 -bottom-px h-0.5 rounded-full" style={{ background: color, boxShadow: `0 0 10px ${color}` }} />
                  )}
                </button>
              ))}
            </div>
            <div className="p-4">
              {rightTab === "shop" && (
                <DopamineShop
                  gold={state.player.gold}
                  hp={state.player.hp}
                  unpaid={unpaid.length}
                  locked={shopLocked}
                  purchases={state.purchases}
                  now={now}
                  onBuy={buy}
                  onGoPenalty={() => setRightTab("penalty")}
                />
              )}
              {rightTab === "penalty" && (
                <PenaltyBox penalties={state.penalties} cleanStreak={cleanStreak} onLog={(c, r) => addPenalty(c, r)} onPay={payPenalty} onShowFact={setFactPenalty} />
              )}
              {rightTab === "media" && (
                <MediaVault
                  media={state.media}
                  activeId={activeMediaId}
                  playing={playing}
                  onPlay={(m) => void playMedia(m)}
                  onAdd={(m) => void addMedia(m)}
                  onRename={renameMedia}
                  onDelete={deleteMedia}
                />
              )}
            </div>
          </Card>
          <NowPlayingDock
            item={activeMedia}
            src={activeSrc}
            playing={playing}
            loop={loop}
            volume={volume}
            onPlaying={setPlaying}
            onLoop={setLoop}
            onVolume={setVolume}
            onStop={stopMedia}
            onOpenVault={() => setRightTab("media")}
          />
        </div>
      </main>

      <footer className="mx-auto mt-8 max-w-[1680px] px-4">
        <div className="glass flex flex-col gap-2 px-4 py-3 text-xs text-slate-400 sm:flex-row sm:items-center sm:justify-between">
          <span className="flex items-center gap-2">
            <ShieldCheck size={14} className="text-emerald-neon" />
            <b className="font-mono uppercase tracking-wider text-emerald-neon">Unbreakable Mac Protocol</b> — every hack/dev quest runs in a UTM VM (snapshot first), a
            disposable Docker container, or a browser lab. Never touch host macOS system files.
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[10px] uppercase tracking-widest text-slate-500">{remote.enabled ? "Synced · PostgreSQL API" : "Saved in this browser"}</span>
            <button onClick={exportBackup} className={backupStale ? "btn-gold" : "btn-ghost"} title={lastBackup ? `Last backup ${fmtDateTime(lastBackup)}` : "No backup yet"}>
              <Save size={13} /> {backupStale ? "Backup Progress" : "Backup"}
            </button>
            <button onClick={() => backupInputRef.current?.click()} className="btn-ghost">
              <Upload size={13} /> Restore
            </button>
            <input
              ref={backupInputRef}
              type="file"
              accept="application/json,.json"
              className="sr-only"
              aria-label="Restore backup file"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void importBackup(f);
                e.target.value = "";
              }}
            />
          </div>
        </div>
      </footer>

      {/* overlays */}
      <AnimatePresence>
        {authReady && (conflict || (!state.profile.onboarded && !(cloudUser && !syncReady && syncStatus !== "error"))) && (
          <WelcomeGate
            key="welcome"
            cloudUser={cloudUser}
            signingIn={signingIn}
            onSignIn={() => void doSignIn()}
            defaultName={state.profile.name || (cloudUser?.displayName ?? "").split(" ")[0] || ""}
            onName={setProfileName}
            conflict={
              conflict
                ? {
                    cloudLevel: conflict.cloud.player.level,
                    cloudGold: conflict.cloud.player.gold,
                    localLevel: state.player.level,
                    localGold: state.player.gold,
                  }
                : null
            }
            onResolve={(useCloud) => {
              if (!conflict) return;
              if (useCloud) commit(conflict.cloud);
              try {
                localStorage.setItem(LINKED_UID_KEY, conflict.uid);
              } catch {
                /* ignore */
              }
              setConflict(null);
              setSyncReady(true);
              toast(useCloud ? "Loaded your cloud progress." : "Kept this device's progress and uploaded it.", "success");
            }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {accountOpen && (
          <AccountModal
            name={state.profile.name}
            cloudUser={cloudUser}
            syncStatus={syncStatus}
            signingIn={signingIn}
            onClose={() => setAccountOpen(false)}
            onRename={setProfileName}
            onSignIn={() => void doSignIn()}
            onSignOut={(wipe) => void doSignOut(wipe)}
            onDeleteCloud={() => void deleteCloudData()}
            onBackup={exportBackup}
          />
        )}
      </AnimatePresence>
      <Toasts toasts={toasts} />
      <AnimatePresence>{levelUp && <LevelUpOverlay info={levelUp} onDone={() => setLevelUp(null)} />}</AnimatePresence>
      <AnimatePresence>
        {factPenalty && (
          <FactPunishmentModal
            penalty={factPenalty}
            onClose={() => setFactPenalty(null)}
            onStartNow={() => {
              setFactPenalty(null);
              startFocus(null, 10);
            }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {fundOpen && (
          <FundModal
            player={state.player}
            deposits={state.deposits}
            onClose={() => setFundOpen(false)}
            onDeposit={addDeposit}
            onSettings={(goal, rate) => patch((s) => ({ ...s, player: { ...s.player, travelGoalNpr: goal, usdRate: rate } }))}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

/* ============================================================================
 * 9. ZONE 1 — TOP STATUS HUD (+ HOURLY ALERT BANNER)
 * ========================================================================== */

function TopHud(props: {
  name: string;
  photoURL: string;
  syncLabel: "local" | "saving" | "synced" | "error";
  onOpenAccount: () => void;
  player: Player;
  mode: Mode;
  cleanStreak: number;
  soundOn: boolean;
  onToggleSound: () => void;
  onMode: (m: Mode | "auto") => void;
  onOpenFund: () => void;
  alert: LiveAlert | null;
  onDismissAlert: () => void;
  onAlertStart: () => void;
}) {
  const { player: p, mode } = props;
  const rank = rankFor(p.level);
  const need = xpToNext(p.level);
  const hpColor = p.hp < 30 ? NEON.crimson : p.hp < SHOP_HP_GATE ? "#FF8A3D" : NEON.emerald;
  const fundPct = p.travelGoalNpr > 0 ? (p.travelFundNpr / p.travelGoalNpr) * 100 : 0;

  return (
    <header className="sticky top-0 z-40 border-b border-slate-800/80 bg-obsidian/85 backdrop-blur-xl">
      <div className="mx-auto max-w-[1680px] px-4 py-2.5">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 lg:grid-cols-[auto_1fr_auto] lg:gap-x-4">
          {/* identity */}
          <button
            onClick={props.onOpenAccount}
            className="flex min-w-0 items-center gap-3 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-neon/70"
            aria-label="Open account"
          >
            <div className="relative grid h-9 w-9 shrink-0 place-items-center sm:h-11 sm:w-11">
              <svg viewBox="0 0 48 48" className="absolute inset-0 h-full w-full" aria-hidden>
                <path d="M24 2 44 13v22L24 46 4 35V13z" fill="rgba(0,240,255,.08)" stroke={NEON.cyan} strokeWidth="2" />
              </svg>
              <span className="relative font-mono text-sm font-extrabold text-gold-neon">{p.level}</span>
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="truncate font-display text-base font-bold tracking-wide text-white">{props.name}</span>
                <span className={`shrink-0 whitespace-nowrap rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-extrabold tracking-widest ${RANK_STYLE[rank]}`}>{rank}-RANK</span>
              </div>
              <div className="flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.2em] text-slate-400">
                {props.photoURL ? <img src={props.photoURL} alt="" referrerPolicy="no-referrer" className="h-3.5 w-3.5 rounded-full" /> : null}
                {props.syncLabel === "local" ? (
                  <>
                    <CloudOff size={11} /> <span className="hidden sm:inline">This device</span>
                  </>
                ) : props.syncLabel === "error" ? (
                  <span className="flex items-center gap-1 text-gold-neon">
                    <CloudOff size={11} /> <span className="hidden sm:inline">Sync paused</span>
                  </span>
                ) : (
                  <span className="flex items-center gap-1 text-emerald-neon">
                    <Cloud size={11} /> <span className="hidden sm:inline">{props.syncLabel === "saving" ? "Saving…" : "Synced"}</span>
                  </span>
                )}
              </div>
            </div>
          </button>

          {/* controls (top-right on mobile) */}
          <div className="flex items-center justify-end gap-2 lg:order-3">
            <div className="flex items-center gap-1.5 rounded-lg border border-gold-neon/30 bg-gold-neon/5 px-2.5 py-1.5" title="Gold Coins">
              <Coins size={14} className="text-gold-neon" />
              <motion.span key={p.gold} initial={{ scale: 1.25 }} animate={{ scale: 1 }} className="font-mono text-sm font-bold text-gold-neon">
                {p.gold.toLocaleString()}
              </motion.span>
            </div>
            <div className="hidden lg:block">
              <ModeSwitch mode={mode} auto={p.modeAuto} onMode={props.onMode} />
            </div>
            <button onClick={props.onToggleSound} className="rounded-lg border border-slate-700 p-2 text-slate-400 hover:text-white" aria-label={props.soundOn ? "Mute sounds" : "Unmute sounds"}>
              {props.soundOn ? <Volume2 size={14} /> : <VolumeX size={14} />}
            </button>
          </div>

          {/* bars */}
          <div className="col-span-2 grid grid-cols-2 items-center gap-x-4 gap-y-1.5 lg:order-2 lg:col-span-1 lg:grid-cols-4">
            <div>
              <div className="flex items-center justify-between">
                <span className="hud-label flex items-center gap-1">
                  <HeartPulse size={11} style={{ color: hpColor }} /> HP
                </span>
                <span className="font-mono text-[11px] font-bold" style={{ color: hpColor }}>
                  {p.hp}/100
                </span>
              </div>
              <Bar value={p.hp} max={100} color={hpColor} label="HP" />
            </div>
            <div>
              <div className="flex items-center justify-between">
                <span className="hud-label flex items-center gap-1">
                  <Zap size={11} className="text-cyan-neon" /> XP · Lv {p.level}
                </span>
                <span className="font-mono text-[11px] font-bold text-cyan-neon">
                  {p.xp}/{need}
                </span>
              </div>
              <Bar value={p.xp} max={need} color={NEON.cyan} label="XP" />
            </div>
            <button onClick={props.onOpenFund} className="min-w-0 text-left" aria-label="Open World-Travel Fund">
              <div className="flex items-center justify-between">
                <span className="hud-label flex items-center gap-1">
                  <Plane size={11} className="text-gold-neon" /> Travel Fund
                </span>
                <span className="font-mono text-[11px] font-bold text-gold-neon">
                  {fmtNpr(p.travelFundNpr)} <span className="hidden text-slate-500 sm:inline">/ {fmtUsd(p.travelFundNpr / p.usdRate)}</span>
                </span>
              </div>
              <Bar value={fundPct} max={100} color={NEON.gold} label="Travel fund" />
            </button>
            <div className="flex justify-end lg:hidden">
              <ModeSwitch mode={mode} auto={p.modeAuto} onMode={props.onMode} />
            </div>
            <div className="hidden items-center justify-between rounded-lg border border-emerald-neon/25 bg-emerald-neon/5 px-2.5 py-1 lg:flex">
              <span className="hud-label flex items-center gap-1">
                <ShieldCheck size={11} className="text-emerald-neon" /> Clean Streak
              </span>
              <span className="font-mono text-sm font-bold text-emerald-neon">{props.cleanStreak}d</span>
            </div>
          </div>
        </div>
      </div>

      <AnimatePresence>
        {props.alert && (
          <motion.div
            key={props.alert.id}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden"
            role="alert"
            aria-live="assertive"
          >
            <div
              className={`relative border-y ${props.alert.kind === "raid" ? "border-gold-neon/60" : "border-crimson-neon/70"} overflow-hidden`}
              style={{
                background:
                  props.alert.kind === "raid"
                    ? "linear-gradient(90deg, rgba(255,215,0,.22), rgba(255,42,85,.15), rgba(255,215,0,.22))"
                    : "linear-gradient(90deg, rgba(255,42,85,.30), rgba(255,215,0,.16), rgba(255,42,85,.30))",
              }}
            >
              <motion.div
                className="pointer-events-none absolute inset-0"
                animate={{ opacity: [0.15, 0.45, 0.15] }}
                transition={{ repeat: Infinity, duration: 1 }}
                style={{ background: props.alert.kind === "raid" ? NEON.gold : NEON.crimson, mixBlendMode: "overlay" }}
              />
              <div className="relative mx-auto flex max-w-[1680px] flex-col gap-3 px-4 py-3 md:flex-row md:items-center">
                <motion.div animate={{ rotate: [0, -12, 12, -8, 8, 0] }} transition={{ repeat: Infinity, duration: 1.4 }} className="shrink-0">
                  <Siren size={28} className={props.alert.kind === "raid" ? "text-gold-neon" : "text-crimson-neon"} />
                </motion.div>
                <div className="min-w-0 flex-1">
                  <div className="font-mono text-[10px] font-bold uppercase tracking-[0.3em] text-white/80">
                    {props.alert.kind === "test" ? "Test Alert" : props.alert.kind === "final" ? "Final System Check" : "Hourly System Check"} · {new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  </div>
                  <div className="font-display text-lg font-bold leading-tight text-white md:text-xl">{props.alert.message}</div>
                  {props.alert.remaining.length > 0 && (
                    <div className="mt-1 truncate font-mono text-[11px] text-white/75">
                      Open canon quests: {props.alert.remaining.map((t) => t.split(":")[0]).join(" · ")}
                    </div>
                  )}
                </div>
                <div className="flex shrink-0 gap-2">
                  <button onClick={props.onAlertStart} className="btn bg-white text-black hover:bg-cyan-neon">
                    <Play size={14} /> Start {props.alert.kind === "raid" ? "60" : "10"}-Min
                  </button>
                  <button onClick={props.onDismissAlert} className="btn border border-white/40 text-white hover:bg-white/10">
                    <X size={14} /> Dismiss
                  </button>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}

function ModeSwitch({ mode, auto, onMode }: { mode: Mode; auto: boolean; onMode: (m: Mode | "auto") => void }) {
  return (
    <div className="flex rounded-lg border border-slate-700 bg-slate-900/80 p-0.5" role="group" aria-label="Shift mode">
      <button
        onClick={() => onMode("pocket")}
        className={`rounded-md px-2 py-1 font-mono text-[10px] font-bold uppercase tracking-wider transition ${mode === "pocket" ? "bg-cyan-neon/15 text-cyan-neon shadow-glow-cyan" : "text-slate-500 hover:text-slate-300"}`}
        title="Sun–Fri 10-minute Pocket Mode"
      >
        <span className="hidden xl:inline">Sun–Fri </span>10m Pocket
      </button>
      <button
        onClick={() => onMode("raid")}
        className={`rounded-md px-2 py-1 font-mono text-[10px] font-bold uppercase tracking-wider transition ${mode === "raid" ? "bg-gold-neon/15 text-gold-neon shadow-glow-gold" : "text-slate-500 hover:text-slate-300"}`}
        title="Saturday Raid Mode"
      >
        <span className="hidden xl:inline">Sat </span>Raid
      </button>
      <button
        onClick={() => onMode("auto")}
        className={`rounded-md px-1.5 py-1 font-mono text-[10px] font-bold uppercase transition ${auto ? "text-emerald-neon" : "text-slate-600 hover:text-slate-300"}`}
        title="Auto-switch by weekday"
      >
        Auto
      </button>
    </div>
  );
}

/* ============================================================================
 * 10. ZONE 2 — POCKET TIMER, ALERT ENGINE, GAME MASTER
 * ========================================================================== */

function PocketTimer(props: {
  countdown: Countdown;
  mode: Mode;
  quests: Quest[];
  onClaim: () => void;
  activeMedia: MediaItem | null;
  playing: boolean;
  onToggleMedia: () => void;
}) {
  const { t, start, pause, reset, setTarget } = props.countdown;
  const raid = props.mode === "raid";
  const color = raid ? NEON.gold : NEON.cyan;
  const presets = raid ? [30, 45, 60] : [2, 5, 10];
  const progress = t.durationSec > 0 ? t.remainingSec / t.durationSec : 0;
  const R = 92;
  const CIRC = 2 * Math.PI * R;
  const target = props.quests.find((q) => q.id === t.targetId);
  const statusLabel = { idle: "Ready", running: "In Progress", paused: "Paused", done: "Complete — Claim It" }[t.status];

  return (
    <Card glow={t.status === "running" ? (raid ? "gold" : "cyan") : t.status === "done" ? "emerald" : undefined}>
      <CardHeader
        icon={<TimerIcon size={16} />}
        title={raid ? "Saturday Raid Timer" : "10-Min Pocket Timer"}
        color={color}
        right={<Chip color={raid ? "gold" : "cyan"}>{raid ? "Raid" : "Pocket"}</Chip>}
      />
      <div className="flex flex-col items-center gap-4 p-4">
        <div className="flex gap-1.5">
          {presets.map((m) => (
            <button
              key={m}
              disabled={t.status === "running"}
              onClick={() => {
                sfx.click();
                reset(m * 60);
              }}
              className={`rounded-md border px-2.5 py-1 font-mono text-[11px] font-bold transition disabled:opacity-40 ${
                t.durationSec === m * 60 ? "border-current bg-white/5" : "border-slate-700 text-slate-400 hover:text-slate-200"
              }`}
              style={t.durationSec === m * 60 ? { color } : undefined}
            >
              {m}m
            </button>
          ))}
        </div>

        <div className="relative h-56 w-56">
          <svg viewBox="0 0 220 220" className="h-full w-full -rotate-90">
            <circle cx="110" cy="110" r={R} fill="none" stroke="#1e293b" strokeWidth="10" />
            {Array.from({ length: 60 }).map((_, i) => {
              const a = (i / 60) * Math.PI * 2;
              const r1 = 104;
              const r2 = i % 5 === 0 ? 98 : 101;
              return <line key={i} x1={110 + r1 * Math.cos(a)} y1={110 + r1 * Math.sin(a)} x2={110 + r2 * Math.cos(a)} y2={110 + r2 * Math.sin(a)} stroke="#334155" strokeWidth={i % 5 === 0 ? 1.6 : 0.8} />;
            })}
            <motion.circle
              cx="110"
              cy="110"
              r={R}
              fill="none"
              stroke={t.status === "done" ? NEON.emerald : color}
              strokeWidth="10"
              strokeLinecap="round"
              strokeDasharray={CIRC}
              initial={false}
              animate={{ strokeDashoffset: CIRC * (1 - progress) }}
              transition={{ duration: 0.3, ease: "linear" }}
              style={{ filter: `drop-shadow(0 0 8px ${t.status === "done" ? NEON.emerald : color})` }}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <motion.div
              className="font-mono text-5xl font-extrabold tabular-nums"
              style={{ color: t.status === "done" ? NEON.emerald : "#fff", textShadow: `0 0 18px ${t.status === "done" ? NEON.emerald : color}66` }}
              animate={t.status === "done" ? { scale: [1, 1.08, 1] } : { scale: 1 }}
              transition={{ repeat: t.status === "done" ? Infinity : 0, duration: 1.2 }}
            >
              {fmtClock(t.remainingSec)}
            </motion.div>
            <div className="mt-1 font-mono text-[10px] uppercase tracking-[0.25em]" style={{ color: t.status === "done" ? NEON.emerald : "#94a3b8" }}>
              {statusLabel}
            </div>
          </div>
        </div>

        <label className="w-full">
          <span className="hud-label">Focus Target</span>
          <select className="input mt-1 font-mono text-xs" value={t.targetId ?? ""} onChange={(e) => setTarget(e.target.value || null)}>
            <option value="">Free pocket session (+{raid ? 40 : 20} XP · +{raid ? 20 : 10} Gold)</option>
            {props.quests.map((q) => (
              <option key={q.id} value={q.id}>
                {q.isLocked ? "🔒 " : ""}
                {q.title} (+{q.xp} XP)
              </option>
            ))}
          </select>
        </label>

        <div className="grid w-full grid-cols-3 gap-2">
          {t.status === "running" ? (
            <motion.button whileTap={{ scale: 0.94 }} onClick={() => { sfx.click(); pause(); }} className={raid ? "btn-gold" : "btn-cyan"}>
              <Pause size={14} /> Pause
            </motion.button>
          ) : (
            <motion.button whileTap={{ scale: 0.94 }} onClick={() => { sfx.click(); start(); }} disabled={t.status === "done"} className={raid ? "btn-gold" : "btn-cyan"}>
              <Play size={14} /> {t.status === "paused" ? "Resume" : "Start"}
            </motion.button>
          )}
          <motion.button whileTap={{ scale: 0.94 }} onClick={() => { sfx.click(); reset(); }} className="btn-ghost">
            <RotateCcw size={14} /> Reset
          </motion.button>
          <motion.button
            whileTap={{ scale: 0.94 }}
            onClick={props.onClaim}
            disabled={t.status !== "done"}
            className="btn-emerald"
            title={t.status !== "done" ? "Finish the timer to claim" : "Complete & claim XP/Gold"}
          >
            <CircleCheck size={14} /> Claim
          </motion.button>
        </div>
        <div className="w-full text-center font-mono text-[10px] uppercase tracking-wider text-slate-500">
          {t.status === "done"
            ? `Complete & Claim: ${target ? `+${target.xp} XP · +${target.gold} Gold` : `+${raid ? 40 : 20} XP · +${raid ? 20 : 10} Gold`}`
            : "Complete & Claim unlocks when the timer hits 00:00"}
        </div>

        <button
          onClick={props.onToggleMedia}
          className="flex w-full items-center gap-2 rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2 text-left transition hover:border-cyan-neon/40"
        >
          <span className={`grid h-7 w-7 place-items-center rounded-md ${props.playing ? "bg-cyan-neon/20 text-cyan-neon" : "bg-slate-800 text-slate-400"}`}>
            {props.playing ? <Pause size={13} /> : <Play size={13} />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="hud-label block">Hype Track</span>
            <span className="block truncate text-xs text-slate-200">{props.activeMedia?.title ?? (raid ? "Raid Day War Drums" : "System Awakening Pulse")}</span>
          </span>
          {props.playing && <EqBars />}
        </button>
      </div>
    </Card>
  );
}

function EqBars() {
  return (
    <span className="flex h-4 items-end gap-0.5" aria-hidden>
      {[0, 1, 2, 3].map((i) => (
        <motion.span key={i} className="w-0.5 rounded bg-cyan-neon" animate={{ height: ["20%", "100%", "35%", "80%", "20%"] }} transition={{ repeat: Infinity, duration: 0.9 + i * 0.13 }} />
      ))}
    </span>
  );
}

function AlertEngine(props: {
  enabled: boolean;
  onToggle: () => void;
  perm: NotificationPermission | "unsupported";
  onRequestPerm: () => void;
  onTest: () => void;
  log: AlertEntry[];
  now: Date;
}) {
  const h = props.now.getHours();
  let next: Date;
  if (h < ALERT_START_HOUR) next = new Date(props.now.getFullYear(), props.now.getMonth(), props.now.getDate(), ALERT_START_HOUR);
  else if (h >= ALERT_END_HOUR) next = new Date(props.now.getFullYear(), props.now.getMonth(), props.now.getDate() + 1, ALERT_START_HOUR);
  else next = new Date(props.now.getFullYear(), props.now.getMonth(), props.now.getDate(), h + 1);
  const mins = Math.max(0, Math.round((next.getTime() - props.now.getTime()) / 60000));

  return (
    <Card>
      <CardHeader
        icon={<BellRing size={16} />}
        title="Hourly Harsh Alerts"
        color={NEON.crimson}
        right={
          <button
            onClick={props.onToggle}
            className={`relative h-6 w-11 rounded-full border transition ${props.enabled ? "border-crimson-neon/60 bg-crimson-neon/30" : "border-slate-700 bg-slate-800"}`}
            role="switch"
            aria-checked={props.enabled}
            aria-label="Toggle hourly alerts"
          >
            <motion.span layout className={`absolute top-0.5 h-4 w-4 rounded-full ${props.enabled ? "right-0.5 bg-crimson-neon" : "left-0.5 bg-slate-500"}`} />
          </button>
        }
      />
      <div className="space-y-3 p-4">
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
            <div className="hud-label">Window</div>
            <div className="font-mono text-sm font-bold text-white">09:00–22:00</div>
            <div className="font-mono text-[10px] text-slate-500">Every hour · daily</div>
          </div>
          <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
            <div className="hud-label">Next Check</div>
            <div className="font-mono text-sm font-bold text-white">{props.enabled ? next.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—"}</div>
            <div className="font-mono text-[10px] text-slate-500">{props.enabled ? `in ${Math.floor(mins / 60) ? `${Math.floor(mins / 60)}h ` : ""}${mins % 60}m` : "engine off"}</div>
          </div>
        </div>

        <motion.button whileTap={{ scale: 0.96 }} onClick={props.onTest} className="btn-crimson w-full py-2.5">
          <Siren size={15} /> Test Hourly Alert Now
        </motion.button>

        {props.perm === "unsupported" ? (
          <p className="text-[11px] text-slate-500">This browser has no Notification API. On-screen alert + sound still fire.</p>
        ) : props.perm === "granted" ? (
          <div className="flex items-center gap-2 text-[11px] text-emerald-neon">
            <Bell size={13} /> Browser notifications armed (keep this tab open).
          </div>
        ) : (
          <button onClick={props.onRequestPerm} className="btn-ghost w-full">
            {props.perm === "denied" ? <BellOff size={13} /> : <Bell size={13} />}
            {props.perm === "denied" ? "Blocked — enable in browser settings" : "Enable Browser Notifications"}
          </button>
        )}

        {props.log.length > 0 && (
          <div>
            <div className="hud-label mb-1.5">Recent Alerts</div>
            <ul className="max-h-32 space-y-1 overflow-y-auto pr-1">
              {props.log.slice(0, 6).map((a) => (
                <li key={a.id} className="flex gap-2 text-[11px] leading-snug">
                  <span className="shrink-0 font-mono text-slate-500">{fmtTime(a.at)}</span>
                  <span className={a.kind === "raid" ? "text-gold-neon/90" : "text-slate-300"}>{a.message}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Card>
  );
}

const ENV_LABEL: Record<GMQuest["environment"], string> = {
  utm_vm: "UTM VM · Snapshot",
  docker_container: "Docker · Disposable",
  browser_lab: "Browser Lab",
  paper_and_pen: "Paper & Pen",
  real_world: "Real World",
};

function offlineGM(kind: "drill" | "reality", mode: Mode): GMResult {
  const raid = mode === "raid";
  const base = pick(DRILL_POOL);
  const quest: GMQuest = raid
    ? {
        ...base,
        title: `RAID: ${base.title} — Extended`,
        duration_minutes: 60,
        xp: 150,
        gold: 80,
        category: "raid",
        steps: [...base.steps, "Repeat with a harder variant, then write a 5-line summary of what you learned."],
      }
    : base;
  const cats: FactCategory[] = ["sitting", "hygiene", "weed", "missed", "tobacco"];
  const c = pick(cats);
  const f = pick(FACTS[c].facts);
  return {
    system_message: raid ? "Raid gate open. One deep hour. Snapshot first." : "Pocket gap detected. Ten minutes. One drill. Begin.",
    hourly_checkin: { headline: raid ? "Raid Day" : "Hourly Check", body: pick(raid ? RAID_MESSAGES : HOURLY_MESSAGES), tone: kind === "reality" ? "firm" : "harsh" },
    quests: [quest],
    reality_check: { topic: c, fact: f.text, source: f.source, confidence: "established" },
  };
}

function GameMaster(props: {
  mode: Mode;
  player: Player;
  completedTitles: string[];
  onAddQuest: (q: GMQuest) => void;
  onStart: (minutes: number) => void;
  toast: (t: string, tone?: Tone) => void;
}) {
  const [result, setResult] = useState<GMResult | null>(null);
  const [source, setSource] = useState<"offline" | "ai">("offline");
  const [loading, setLoading] = useState(false);
  const [reveal, setReveal] = useState(false);

  const summon = async (kind: "drill" | "reality") => {
    sfx.click();
    setReveal(false);
    if (remote.enabled) {
      setLoading(true);
      try {
        const r = await remote.req<GMResult>(`/api/gm/generate`, "POST", {
          handle: HANDLE,
          request: kind === "drill" ? "quest" : "reality_check",
          mode: props.mode,
          hp: props.player.hp,
          level: props.player.level,
          completedToday: props.completedTitles,
          localTime: new Date().toString(),
        });
        if (r?.quests) {
          setResult(r);
          setSource("ai");
          return;
        }
      } catch (e) {
        console.warn("[gm] falling back to offline GM", e);
        props.toast("AI Game Master unreachable. Offline GM took over.", "warn");
      } finally {
        setLoading(false);
      }
    }
    setResult(offlineGM(kind, props.mode));
    setSource("offline");
  };

  const q = result?.quests[0];

  return (
    <Card>
      <CardHeader icon={<Bot size={16} />} title="System Game Master" color={NEON.cyan} right={<Chip color={source === "ai" ? "emerald" : "slate"}>{source === "ai" ? "AI GM" : "Offline GM"}</Chip>} />
      <div className="space-y-3 p-4">
        <div className="grid grid-cols-2 gap-2">
          <motion.button whileTap={{ scale: 0.95 }} onClick={() => void summon("drill")} disabled={loading} className="btn-cyan">
            <Wand2 size={14} /> {loading ? "Summoning…" : "Summon Drill"}
          </motion.button>
          <motion.button whileTap={{ scale: 0.95 }} onClick={() => void summon("reality")} disabled={loading} className="btn-gold">
            <Brain size={14} /> Reality Check
          </motion.button>
        </div>
        <AnimatePresence mode="wait">
          {result && q && (
            <motion.div key={q.title + result.reality_check.fact} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} className="space-y-3">
              <p className="font-mono text-[11px] text-cyan-neon">&gt; {result.system_message}</p>
              <div className="rounded-lg border border-cyan-neon/25 bg-cyan-neon/5 p-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Chip color="cyan">{ENV_LABEL[q.environment]}</Chip>
                  <Chip>{q.duration_minutes}m</Chip>
                  <Chip color="cyan">+{q.xp} XP</Chip>
                  <Chip color="gold">+{q.gold} G</Chip>
                </div>
                <h3 className="mt-2 font-display text-sm font-bold text-white">{q.title}</h3>
                <ol className="mt-2 list-decimal space-y-1 pl-4 text-xs text-slate-300">
                  {q.steps.map((s, i) => (
                    <li key={i} className={/^(docker|nmap|python|grep|su |useradd)/.test(s) ? "font-mono text-[11px] text-cyan-100" : ""}>
                      {s}
                    </li>
                  ))}
                </ol>
                <div className="mt-2 flex items-start gap-1.5 rounded-md bg-emerald-neon/5 p-2 text-[11px] text-emerald-neon/90">
                  <ShieldCheck size={13} className="mt-0.5 shrink-0" /> {q.safety_note}
                </div>
                <button onClick={() => setReveal((r) => !r)} className="mt-2 flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-slate-400 hover:text-white">
                  {reveal ? <EyeOff size={12} /> : <Eye size={12} />} {reveal ? "Hide" : "Reveal"} success check
                </button>
                {reveal && <p className="mt-1 text-[11px] text-slate-300">{q.success_check}</p>}
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button onClick={() => props.onStart(q.duration_minutes)} className="btn-cyan">
                    <Play size={13} /> Start {q.duration_minutes}m
                  </button>
                  <button onClick={() => props.onAddQuest(q)} className="btn-ghost">
                    <Plus size={13} /> Add Side Quest
                  </button>
                </div>
              </div>
              <div className="rounded-lg border border-gold-neon/25 bg-gold-neon/5 p-3">
                <div className="hud-label mb-1 flex items-center gap-1 text-gold-neon">
                  <BookOpen size={11} /> Reality Check
                </div>
                <p className="text-xs leading-relaxed text-slate-200">{result.reality_check.fact}</p>
                <p className="mt-1 font-mono text-[10px] text-slate-500">Source: {result.reality_check.source}</p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        {!result && <p className="text-[11px] text-slate-500">Can't decide what to do with 10 minutes? Let the System choose. Every hack/dev drill is sandbox-only.</p>}
      </div>
    </Card>
  );
}

/* ============================================================================
 * 11. ZONE 3 — QUEST BOARD (LOCKED CANON vs EDITABLE SIDE QUESTS)
 * ========================================================================== */

const QUEST_ICON: Record<QuestCategory, typeof Terminal> = {
  dev: Terminal,
  hygiene: Dumbbell,
  dopamine: Flame,
  savings: PiggyBank,
  raid: Swords,
  custom: Sparkles,
};

function QuestBoard(props: {
  quests: Quest[];
  now: Date;
  doneToday: Set<string>;
  checks: Record<string, boolean>;
  today: string;
  taperDay: number;
  canonDone: number;
  canonTotal: number;
  onComplete: (id: string) => void;
  onFocus: (id: string) => void;
  onToggleCheck: (id: string, i: number) => void;
  onAdd: (q: Pick<Quest, "title" | "durationMin" | "xp" | "gold">) => void;
  onUpdate: (id: string, c: Partial<Pick<Quest, "title" | "durationMin" | "xp" | "gold">>) => void;
  onDelete: (id: string) => void;
}) {
  const canon = props.quests.filter((q) => q.isLocked);
  const side = props.quests.filter((q) => !q.isLocked);
  const allClear = props.canonTotal > 0 && props.canonDone === props.canonTotal;

  return (
    <Card>
      <CardHeader
        icon={<ScrollText size={16} />}
        title="Quest Board"
        color="#e2e8f0"
        right={<span className="font-mono text-[10px] uppercase tracking-wider text-slate-500">{props.now.toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" })}</span>}
      />
      <div className="space-y-5 p-4">
        {/* progress */}
        <div className="rounded-lg border border-slate-800 bg-slate-950/50 p-3">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="hud-label">Today's Canon Progress</span>
            <span className={`font-mono text-xs font-bold ${allClear ? "text-emerald-neon" : "text-white"}`}>
              {props.canonDone}/{props.canonTotal} {allClear && "· ALL CLEAR"}
            </span>
          </div>
          <Bar value={props.canonDone} max={props.canonTotal} color={allClear ? NEON.emerald : NEON.cyan} label="Canon progress" />
          <p className="mt-2 text-[11px] text-slate-500">Missed canon quests trigger an automatic −{PENALTY_HP} HP penalty at midnight. A perfect day pays +20 Gold and +10 HP.</p>
        </div>

        {/* Section A */}
        <div>
          <div className="mb-2 flex items-center gap-2">
            <Lock size={14} className="text-gold-neon drop-shadow-[0_0_6px_rgba(255,215,0,.8)]" />
            <h3 className="font-display text-xs font-bold uppercase tracking-[0.2em] text-gold-neon">Section A — Locked Canon Quests</h3>
          </div>
          <div className="space-y-2.5">
            {canon.map((q) => (
              <CanonQuestCard
                key={q.id}
                quest={q}
                done={props.doneToday.has(q.id)}
                active={appliesOn(q, props.now)}
                checks={props.checks}
                today={props.today}
                taperDay={props.taperDay}
                onComplete={() => props.onComplete(q.id)}
                onFocus={() => props.onFocus(q.id)}
                onToggleCheck={(i) => props.onToggleCheck(q.id, i)}
              />
            ))}
          </div>
        </div>

        {/* Section B */}
        <div>
          <div className="mb-2 flex items-center gap-2">
            <Pencil size={14} className="text-cyan-neon" />
            <h3 className="font-display text-xs font-bold uppercase tracking-[0.2em] text-cyan-neon">Section B — Editable Side Quests</h3>
          </div>
          <AddQuestForm onAdd={props.onAdd} />
          <div className="mt-3 space-y-2">
            <AnimatePresence initial={false}>
              {side.map((q) => (
                <SideQuestCard
                  key={q.id}
                  quest={q}
                  done={props.doneToday.has(q.id)}
                  onComplete={() => props.onComplete(q.id)}
                  onFocus={() => props.onFocus(q.id)}
                  onUpdate={(c) => props.onUpdate(q.id, c)}
                  onDelete={() => props.onDelete(q.id)}
                />
              ))}
            </AnimatePresence>
            {side.length === 0 && <p className="rounded-lg border border-dashed border-slate-800 p-4 text-center text-xs text-slate-500">No side quests yet. Add a 5–10 minute one above.</p>}
          </div>
        </div>
      </div>
    </Card>
  );
}

function CanonQuestCard(props: {
  quest: Quest;
  done: boolean;
  active: boolean;
  checks: Record<string, boolean>;
  today: string;
  taperDay: number;
  onComplete: () => void;
  onFocus: () => void;
  onToggleCheck: (i: number) => void;
}) {
  const { quest: q, done, active } = props;
  const [open, setOpen] = useState(false);
  const Icon = QUEST_ICON[q.category];
  const accent = q.category === "raid" ? NEON.gold : q.category === "hygiene" ? NEON.emerald : q.category === "dopamine" ? NEON.crimson : q.category === "savings" ? NEON.gold : NEON.cyan;

  return (
    <motion.div
      layout
      className={`relative overflow-hidden rounded-xl border bg-slate-950/60 transition ${
        done ? "border-emerald-neon/40" : active ? "border-gold-neon/25 hover:border-gold-neon/50" : "border-slate-800 opacity-60"
      }`}
      style={done ? { boxShadow: "0 0 20px -8px rgba(0,255,136,.6)" } : undefined}
    >
      <div className="absolute inset-y-0 left-0 w-1" style={{ background: done ? NEON.emerald : accent, boxShadow: `0 0 12px ${done ? NEON.emerald : accent}` }} />
      <div className="p-3 pl-4">
        <div className="flex items-start gap-3">
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border" style={{ borderColor: `${accent}55`, background: `${accent}12`, color: accent }}>
            <Icon size={17} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-md border border-gold-neon/50 bg-gold-neon/10 px-1.5 py-0.5 font-mono text-[9px] font-extrabold uppercase tracking-wider text-gold-neon">
                <motion.span animate={{ opacity: [1, 0.5, 1] }} transition={{ repeat: Infinity, duration: 2 }}>
                  <Lock size={10} />
                </motion.span>
                System Vow — Cannot Edit or Delete
              </span>
              <Chip>{scheduleLabel(q.schedule)}</Chip>
            </div>
            <h4 className={`mt-1.5 font-display text-sm font-semibold leading-snug ${done ? "text-emerald-neon" : "text-white"}`}>{q.title}</h4>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              <Chip color="cyan">+{q.xp} XP</Chip>
              <Chip color="gold">+{q.gold} Gold</Chip>
              <Chip>{q.durationMin} min</Chip>
            </div>
          </div>
          <AnimatePresence>
            {done && (
              <motion.div initial={{ scale: 2, opacity: 0, rotate: -20 }} animate={{ scale: 1, opacity: 1, rotate: -8 }} className="shrink-0 rounded-md border-2 border-emerald-neon px-2 py-0.5 font-mono text-[10px] font-extrabold uppercase tracking-widest text-emerald-neon">
                Cleared
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <motion.button whileTap={{ scale: 0.94 }} onClick={props.onComplete} disabled={done || !active} className="btn-emerald">
            <Check size={13} /> {done ? "Cleared" : "Complete"}
          </motion.button>
          <motion.button whileTap={{ scale: 0.94 }} onClick={props.onFocus} disabled={done || !active} className={q.category === "raid" ? "btn-gold" : "btn-cyan"}>
            <TimerIcon size={13} /> Focus {Math.min(q.durationMin, 60)}m
          </motion.button>
          <button onClick={() => setOpen((o) => !o)} className="btn-ghost ml-auto" aria-expanded={open}>
            Steps <motion.span animate={{ rotate: open ? 180 : 0 }}><ChevronDown size={13} /></motion.span>
          </button>
        </div>
        {!active && (
          <p className="mt-2 font-mono text-[10px] uppercase tracking-wider text-slate-500">
            {q.schedule === "saturday" ? "Unlocks Saturday — Raid Day" : "Rest day — the Grand Raid replaces this quest"}
          </p>
        )}

        <AnimatePresence initial={false}>
          {open && (
            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
              <p className="mt-3 text-xs text-slate-400">{q.description}</p>
              <ul className="mt-2 space-y-1.5">
                {q.steps.map((s, i) => {
                  const checked = !!props.checks[`${props.today}|${q.id}|${i}`];
                  return (
                    <li key={i}>
                      <button onClick={() => props.onToggleCheck(i)} className="flex w-full items-start gap-2 text-left text-xs text-slate-300 hover:text-white">
                        <span className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded border ${checked ? "border-emerald-neon bg-emerald-neon/20 text-emerald-neon" : "border-slate-600"}`}>
                          {checked && <Check size={11} />}
                        </span>
                        <span className={checked ? "text-slate-500 line-through" : ""}>{s}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {q.id === "canon-dopamine-vow" && (
                <div className="mt-3 rounded-lg border border-crimson-neon/30 bg-crimson-neon/5 p-2.5">
                  <div className="hud-label mb-1 text-crimson-neon">7-Day Taper · Today</div>
                  <p className="text-xs text-slate-200">{TAPER_PLAN[props.taperDay]}</p>
                  <div className="mt-2 flex gap-1">
                    {TAPER_PLAN.map((_, i) => (
                      <span key={i} className={`h-1.5 flex-1 rounded-full ${i < props.taperDay ? "bg-emerald-neon" : i === props.taperDay ? "bg-crimson-neon" : "bg-slate-700"}`} />
                    ))}
                  </div>
                  {props.taperDay >= 6 && <p className="mt-2 text-[11px] text-slate-400">Taper complete — hold zero. Strong cravings or withdrawal that won't settle? Talking to a doctor is a power move, not a weakness.</p>}
                </div>
              )}
              {q.category === "dev" && (
                <div className="mt-3 flex items-start gap-2 rounded-lg border border-emerald-neon/25 bg-emerald-neon/5 p-2.5 text-[11px] text-emerald-neon/90">
                  <ShieldCheck size={14} className="mt-0.5 shrink-0" />
                  Unbreakable Mac rule: UTM VM with a snapshot, a disposable Docker container (<code className="font-mono">--rm</code>, no host mounts), or a browser lab. Never edit macOS system files, never sudo on the host for a drill.
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  );
}

const DURATIONS = [5, 10, 15, 30] as const;

function AddQuestForm({ onAdd }: { onAdd: (q: Pick<Quest, "title" | "durationMin" | "xp" | "gold">) => void }) {
  const [title, setTitle] = useState("");
  const [dur, setDur] = useState<number>(10);
  const [xp, setXp] = useState(30);
  const [gold, setGold] = useState(15);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    onAdd({ title, durationMin: dur, xp, gold });
    setTitle("");
  };

  return (
    <form onSubmit={submit} className="rounded-lg border border-cyan-neon/20 bg-cyan-neon/[0.03] p-3">
      <div className="hud-label mb-2 flex items-center gap-1 text-cyan-neon">
        <Plus size={11} /> Add Custom Quest
      </div>
      <input className="input" placeholder="e.g. Write 1 Upwork proposal draft" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={140} aria-label="Quest title" />
      <div className="mt-2 grid grid-cols-[1fr_auto_auto] items-end gap-2 sm:grid-cols-[auto_1fr_1fr_auto]">
        <div className="col-span-3 flex gap-1 sm:col-span-1" role="group" aria-label="Duration">
          {DURATIONS.map((d) => (
            <button
              type="button"
              key={d}
              onClick={() => setDur(d)}
              className={`rounded-md border px-2 py-1.5 font-mono text-[11px] font-bold ${dur === d ? "border-cyan-neon/70 bg-cyan-neon/15 text-cyan-neon" : "border-slate-700 text-slate-400"}`}
            >
              {d}m
            </button>
          ))}
        </div>
        <label className="block">
          <span className="hud-label">XP</span>
          <input type="number" min={0} max={500} className="input mt-0.5 font-mono" value={xp} onChange={(e) => setXp(Number(e.target.value))} />
        </label>
        <label className="block">
          <span className="hud-label">Gold</span>
          <input type="number" min={0} max={500} className="input mt-0.5 font-mono" value={gold} onChange={(e) => setGold(Number(e.target.value))} />
        </label>
        <button type="submit" className="btn-cyan h-[38px]" disabled={!title.trim()}>
          <Plus size={14} /> Add
        </button>
      </div>
    </form>
  );
}

function SideQuestCard(props: {
  quest: Quest;
  done: boolean;
  onComplete: () => void;
  onFocus: () => void;
  onUpdate: (c: Partial<Pick<Quest, "title" | "durationMin" | "xp" | "gold">>) => void;
  onDelete: () => void;
}) {
  const { quest: q } = props;
  const [editing, setEditing] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const [title, setTitle] = useState(q.title);
  const [dur, setDur] = useState(q.durationMin);
  const [xp, setXp] = useState(q.xp);
  const [gold, setGold] = useState(q.gold);

  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    props.onUpdate({ title: title.trim(), durationMin: dur, xp: clamp(Math.round(xp), 0, 500), gold: clamp(Math.round(gold), 0, 500) });
    setEditing(false);
  };

  return (
    <motion.div layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 40 }} className={`rounded-lg border bg-slate-950/50 p-3 ${props.done ? "border-emerald-neon/40" : "border-slate-800"}`}>
      {editing ? (
        <form onSubmit={save} className="space-y-2">
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={140} aria-label="Edit title" autoFocus />
          <div className="grid grid-cols-3 gap-2">
            <select className="input font-mono" value={dur} onChange={(e) => setDur(Number(e.target.value))} aria-label="Duration">
              {DURATIONS.map((d) => (
                <option key={d} value={d}>
                  {d} min
                </option>
              ))}
            </select>
            <input type="number" className="input font-mono" value={xp} onChange={(e) => setXp(Number(e.target.value))} aria-label="XP" />
            <input type="number" className="input font-mono" value={gold} onChange={(e) => setGold(Number(e.target.value))} aria-label="Gold" />
          </div>
          <div className="flex gap-2">
            <button type="submit" className="btn-cyan">
              <Save size={13} /> Save
            </button>
            <button type="button" className="btn-ghost" onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            <div className={`text-sm font-medium ${props.done ? "text-emerald-neon line-through decoration-emerald-neon/50" : "text-slate-100"}`}>{q.title}</div>
            <div className="mt-1 flex flex-wrap gap-1.5">
              <Chip>{q.durationMin}m</Chip>
              <Chip color="cyan">+{q.xp} XP</Chip>
              <Chip color="gold">+{q.gold} G</Chip>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button onClick={props.onComplete} disabled={props.done} className="btn-emerald px-2" aria-label="Complete">
              <Check size={13} /> <span className="sm:hidden lg:inline">{props.done ? "Done" : "Complete"}</span>
            </button>
            <button onClick={props.onFocus} disabled={props.done} className="btn-cyan px-2" aria-label="Focus timer">
              <TimerIcon size={13} />
            </button>
            <button
              onClick={() => {
                setTitle(q.title);
                setDur(q.durationMin);
                setXp(q.xp);
                setGold(q.gold);
                setEditing(true);
              }}
              className="btn-ghost px-2"
              aria-label="Edit"
            >
              <Pencil size={13} /> <span className="sm:hidden lg:inline">Edit</span>
            </button>
            {confirmDel ? (
              <>
                <button onClick={props.onDelete} className="btn-crimson px-2">
                  Confirm
                </button>
                <button onClick={() => setConfirmDel(false)} className="btn-ghost px-2" aria-label="Cancel delete">
                  <X size={13} />
                </button>
              </>
            ) : (
              <button onClick={() => setConfirmDel(true)} className="btn-crimson px-2" aria-label="Delete">
                <Trash2 size={13} /> <span className="sm:hidden lg:inline">Delete</span>
              </button>
            )}
          </div>
        </div>
      )}
    </motion.div>
  );
}

/* ============================================================================
 * 12. ZONE 4 — DOPAMINE SHOP, PENALTY BOX, MEDIA VAULT, NOW-PLAYING DOCK
 * ========================================================================== */

function DopamineShop(props: {
  gold: number;
  hp: number;
  unpaid: number;
  locked: boolean;
  purchases: Purchase[];
  now: Date;
  onBuy: (i: ShopItem) => void;
  onGoPenalty: () => void;
}) {
  const activePasses = props.purchases.filter((p) => p.expiresAt && new Date(p.expiresAt).getTime() > props.now.getTime());
  const ICON_COLOR = { cyan: NEON.cyan, gold: NEON.gold, emerald: NEON.emerald };

  return (
    <div className="space-y-3">
      <AnimatePresence>
        {props.locked && (
          <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="rounded-lg border border-crimson-neon/60 bg-crimson-neon/10 p-3 shadow-glow-crimson">
            <div className="flex items-center gap-2 font-mono text-xs font-extrabold uppercase tracking-wider text-crimson-neon">
              <Lock size={14} /> Shop Sealed
            </div>
            <p className="mt-1 text-xs text-slate-200">
              {props.hp < SHOP_HP_GATE && `HP is ${props.hp} (needs ${SHOP_HP_GATE}+). `}
              {props.unpaid > 0 && `${props.unpaid} unpaid penalt${props.unpaid > 1 ? "ies" : "y"}. `}
              Rewards are earned, not borrowed.
            </p>
            {props.unpaid > 0 && (
              <button onClick={props.onGoPenalty} className="btn-crimson mt-2">
                <ShieldAlert size={13} /> Go Pay Penalties
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex items-center justify-between rounded-lg border border-gold-neon/25 bg-gold-neon/5 px-3 py-2">
        <span className="hud-label">Balance</span>
        <span className="flex items-center gap-1.5 font-mono text-lg font-extrabold text-gold-neon">
          <Coins size={16} /> {props.gold.toLocaleString()}
        </span>
      </div>

      <div className={`grid gap-2 sm:grid-cols-2 ${props.locked ? "pointer-events-none select-none opacity-40 grayscale" : ""}`} aria-disabled={props.locked}>
        {SHOP_ITEMS.map((item) => {
          const Icon = item.icon;
          const afford = props.gold >= item.cost;
          return (
            <motion.div key={item.id} whileHover={{ y: -2 }} className="flex flex-col rounded-lg border border-slate-800 bg-slate-950/60 p-3">
              <div className="flex items-start gap-2">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md" style={{ background: `${ICON_COLOR[item.color]}15`, color: ICON_COLOR[item.color] }}>
                  <Icon size={16} />
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-semibold leading-snug text-white">{item.title}</div>
                  <div className="mt-0.5 text-[11px] text-slate-500">{item.desc}</div>
                </div>
              </div>
              <motion.button whileTap={{ scale: 0.95 }} onClick={() => props.onBuy(item)} disabled={props.locked || !afford} className="btn-gold mt-3 w-full">
                <Coins size={13} /> {item.cost} Gold
              </motion.button>
            </motion.div>
          );
        })}
      </div>

      {activePasses.length > 0 && (
        <div className="rounded-lg border border-cyan-neon/30 bg-cyan-neon/5 p-3">
          <div className="hud-label mb-1.5 text-cyan-neon">Active Passes</div>
          {activePasses.map((p) => {
            const left = Math.max(0, Math.round((new Date(p.expiresAt!).getTime() - props.now.getTime()) / 60000));
            return (
              <div key={p.id} className="flex items-center justify-between text-xs">
                <span className="truncate text-slate-200">{p.title}</span>
                <span className="font-mono font-bold text-cyan-neon">{left}m left</span>
              </div>
            );
          })}
        </div>
      )}

      {props.purchases.length > 0 && (
        <div>
          <div className="hud-label mb-1">Recent Unlocks</div>
          <ul className="space-y-1">
            {props.purchases.slice(0, 4).map((p) => (
              <li key={p.id} className="flex items-center justify-between text-[11px]">
                <span className="truncate text-slate-400">{p.title}</span>
                <span className="font-mono text-slate-500">
                  −{p.cost}G · {fmtDateTime(p.at)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function PenaltyBox(props: {
  penalties: Penalty[];
  cleanStreak: number;
  onLog: (c: FactCategory, reason: string) => void;
  onPay: (id: string) => void;
  onShowFact: (p: Penalty) => void;
}) {
  const [cat, setCat] = useState<FactCategory>("missed");
  const [note, setNote] = useState("");
  const [dbOpen, setDbOpen] = useState(false);
  const unpaid = props.penalties.filter((p) => !p.paidAt);
  const paid = props.penalties.filter((p) => p.paidAt);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-lg border border-emerald-neon/25 bg-emerald-neon/5 p-2.5">
          <div className="hud-label">Clean Streak</div>
          <div className="font-mono text-xl font-extrabold text-emerald-neon">{props.cleanStreak} days</div>
        </div>
        <div className="rounded-lg border border-crimson-neon/25 bg-crimson-neon/5 p-2.5">
          <div className="hud-label">Unpaid Penalties</div>
          <div className="font-mono text-xl font-extrabold text-crimson-neon">{unpaid.length}</div>
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          props.onLog(cat, note ? `${FACTS[cat].label}: ${note}` : FACTS[cat].label);
          setNote("");
        }}
        className="rounded-lg border border-crimson-neon/30 bg-crimson-neon/[0.04] p-3"
      >
        <div className="hud-label mb-2 text-crimson-neon">Honest Log — the System rewards truth</div>
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
          {FACT_CATEGORIES.map((c) => {
            const Icon = FACTS[c].icon;
            return (
              <button
                type="button"
                key={c}
                onClick={() => setCat(c)}
                className={`flex items-center gap-1.5 rounded-md border px-2 py-1.5 text-left text-[11px] transition ${cat === c ? "border-crimson-neon/70 bg-crimson-neon/15 text-white" : "border-slate-700 text-slate-400 hover:text-slate-200"}`}
              >
                <Icon size={12} className={cat === c ? "text-crimson-neon" : ""} />
                <span className="leading-tight">{FACTS[c].label}</span>
              </button>
            );
          })}
        </div>
        <input className="input mt-2" placeholder="Optional note (trigger, time, what happened)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={160} />
        <motion.button whileTap={{ scale: 0.96 }} type="submit" className="btn-crimson mt-2 w-full py-2.5">
          <AlertTriangle size={14} /> Log Missed Task / Relapse (−{PENALTY_HP} HP)
        </motion.button>
      </form>

      {unpaid.length > 0 && (
        <div className="space-y-2">
          <div className="hud-label text-crimson-neon">Assigned Penalties</div>
          {unpaid.map((p) => (
            <motion.div layout key={p.id} className="rounded-lg border border-crimson-neon/40 bg-slate-950/70 p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <Chip color="crimson">−{p.hpLoss} HP</Chip>
                    {p.auto && <Chip color="gold">Auto-Trigger</Chip>}
                    <span className="font-mono text-[10px] text-slate-500">{fmtDateTime(p.createdAt)}</span>
                  </div>
                  <div className="mt-1 text-xs text-slate-400">{p.reason}</div>
                  <div className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-white">
                    <Footprints size={14} className="shrink-0 text-crimson-neon" /> {p.task}
                  </div>
                </div>
              </div>
              <div className="mt-2 flex gap-2">
                <button onClick={() => props.onPay(p.id)} className="btn-emerald">
                  <Check size={13} /> Penalty Done (+10 HP)
                </button>
                <button onClick={() => props.onShowFact(p)} className="btn-ghost">
                  <BookOpen size={13} /> Fact
                </button>
              </div>
            </motion.div>
          ))}
        </div>
      )}

      {paid.length > 0 && (
        <div>
          <div className="hud-label mb-1">Cleared Penalties</div>
          <ul className="max-h-28 space-y-1 overflow-y-auto pr-1">
            {paid.slice(0, 10).map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2 text-[11px]">
                <span className="truncate text-slate-500 line-through">{p.task}</span>
                <span className="shrink-0 font-mono text-emerald-neon/70">✓ {fmtDateTime(p.paidAt!)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="rounded-lg border border-slate-800">
        <button onClick={() => setDbOpen((o) => !o)} className="flex w-full items-center justify-between px-3 py-2 text-left" aria-expanded={dbOpen}>
          <span className="hud-label flex items-center gap-1">
            <BookOpen size={11} /> Verified Fact Database
          </span>
          <motion.span animate={{ rotate: dbOpen ? 180 : 0 }}>
            <ChevronDown size={14} className="text-slate-500" />
          </motion.span>
        </button>
        <AnimatePresence initial={false}>
          {dbOpen && (
            <motion.div initial={{ height: 0 }} animate={{ height: "auto" }} exit={{ height: 0 }} className="overflow-hidden">
              <div className="max-h-80 space-y-3 overflow-y-auto px-3 pb-3">
                {FACT_CATEGORIES.map((c) => (
                  <div key={c}>
                    <div className="mb-1 font-mono text-[10px] font-bold uppercase tracking-wider text-crimson-neon">{FACTS[c].label}</div>
                    {FACTS[c].facts.map((f, i) => (
                      <div key={i} className="mb-1.5 border-l-2 border-slate-700 pl-2">
                        <p className="text-[11px] leading-relaxed text-slate-300">{f.text}</p>
                        <p className="font-mono text-[9px] text-slate-500">{f.source}</p>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

function MediaVault(props: {
  media: MediaItem[];
  activeId: string | null;
  playing: boolean;
  onPlay: (m: MediaItem) => void;
  onAdd: (m: { title: string; url?: string; file?: File }) => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
}) {
  const [srcType, setSrcType] = useState<"url" | "file">("url");
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (srcType === "url" && !url.trim()) return;
    if (srcType === "file" && !file) return;
    props.onAdd({ title: title.trim(), url: srcType === "url" ? url : undefined, file: srcType === "file" ? (file ?? undefined) : undefined });
    setTitle("");
    setUrl("");
    setFile(null);
    if (fileRef.current) fileRef.current.value = "";
  };

  const KIND_ICON: Record<MediaKind, typeof Music> = { synth: Disc3, youtube: Film, audio: Music, video: Film };

  return (
    <div className="space-y-3">
      <form onSubmit={submit} className="rounded-lg border border-cyan-neon/25 bg-cyan-neon/[0.03] p-3">
        <div className="hud-label mb-2 flex items-center gap-1 text-cyan-neon">
          <Plus size={11} /> Add My Own Music / Video
        </div>
        <div className="mb-2 flex rounded-lg border border-slate-700 p-0.5">
          {(
            [
              ["url", "YouTube / Audio URL", LinkIcon],
              ["file", "Upload from Mac", Upload],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              type="button"
              key={id}
              onClick={() => setSrcType(id)}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-md py-1.5 font-mono text-[10px] font-bold uppercase tracking-wider ${srcType === id ? "bg-cyan-neon/15 text-cyan-neon" : "text-slate-500"}`}
            >
              <Icon size={12} /> {label}
            </button>
          ))}
        </div>
        <input className="input" placeholder='Title, e.g. "Solo Leveling Dark Aria"' value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} />
        {srcType === "url" ? (
          <input className="input mt-2 font-mono text-xs" placeholder="https://youtube.com/watch?v=…  or  https://…/track.mp3" value={url} onChange={(e) => setUrl(e.target.value)} inputMode="url" />
        ) : (
          <label className="mt-2 flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-slate-600 px-3 py-3 text-xs text-slate-400 hover:border-cyan-neon/50 hover:text-slate-200">
            <Upload size={14} />
            <span className="truncate">{file ? `${file.name} (${(file.size / 1_048_576).toFixed(1)} MB)` : "Choose an audio or video file…"}</span>
            <input ref={fileRef} type="file" accept="audio/*,video/*" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </label>
        )}
        <button type="submit" className="btn-cyan mt-2 w-full" disabled={srcType === "url" ? !url.trim() : !file}>
          <Plus size={13} /> Add to Vault
        </button>
        <p className="mt-1.5 text-[10px] text-slate-500">Uploads stay in this browser (IndexedDB) — nothing leaves your Mac.</p>
      </form>

      <ul className="space-y-1.5">
        {props.media.map((m) => {
          const Icon = KIND_ICON[m.kind];
          const isActive = props.activeId === m.id;
          return (
            <li key={m.id} className={`flex items-center gap-2 rounded-lg border p-2 ${isActive ? "border-cyan-neon/50 bg-cyan-neon/5" : "border-slate-800 bg-slate-950/50"}`}>
              <button
                onClick={() => props.onPlay(m)}
                className={`grid h-8 w-8 shrink-0 place-items-center rounded-md ${isActive && props.playing ? "bg-cyan-neon text-black" : "bg-slate-800 text-cyan-neon hover:bg-slate-700"}`}
                aria-label={isActive && props.playing ? `Pause ${m.title}` : `Play ${m.title}`}
              >
                {isActive && props.playing ? <Pause size={14} /> : <Play size={14} />}
              </button>
              <div className="min-w-0 flex-1">
                {editId === m.id ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      props.onRename(m.id, editTitle);
                      setEditId(null);
                    }}
                    className="flex gap-1"
                  >
                    <input className="input py-1 text-xs" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} autoFocus />
                    <button type="submit" className="btn-cyan px-2 py-1" aria-label="Save title">
                      <Save size={12} />
                    </button>
                  </form>
                ) : (
                  <>
                    <div className="truncate text-xs font-medium text-slate-100">{m.title}</div>
                    <div className="flex items-center gap-1 font-mono text-[9px] uppercase tracking-wider text-slate-500">
                      <Icon size={10} /> {m.builtIn ? "System Synth" : m.kind}
                      {m.local && " · local file"}
                    </div>
                  </>
                )}
              </div>
              {isActive && props.playing && <EqBars />}
              {!m.builtIn && editId !== m.id && (
                <>
                  <button
                    onClick={() => {
                      setEditId(m.id);
                      setEditTitle(m.title);
                    }}
                    className="rounded p-1.5 text-slate-500 hover:text-white"
                    aria-label={`Rename ${m.title}`}
                  >
                    <Pencil size={13} />
                  </button>
                  <button onClick={() => props.onDelete(m.id)} className="rounded p-1.5 text-slate-500 hover:text-crimson-neon" aria-label={`Delete ${m.title}`}>
                    <Trash2 size={13} />
                  </button>
                </>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function NowPlayingDock(props: {
  item: MediaItem | null;
  src: string;
  playing: boolean;
  loop: boolean;
  volume: number;
  onPlaying: (p: boolean) => void;
  onLoop: (l: boolean) => void;
  onVolume: (v: number) => void;
  onStop: () => void;
  onOpenVault: () => void;
}) {
  const { item, src, playing, loop, volume } = props;
  const audioRef = useRef<HTMLAudioElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const ytRef = useRef<HTMLIFrameElement>(null);

  const ytCommand = useCallback((func: string, args: unknown[] = []) => {
    ytRef.current?.contentWindow?.postMessage(JSON.stringify({ event: "command", func, args }), "*");
  }, []);

  // stop synth whenever the active item changes or the dock unmounts
  useEffect(() => {
    return () => synth.stop();
  }, [item?.id]);

  // play / pause
  useEffect(() => {
    if (!item) return;
    if (item.kind === "synth") {
      if (playing) synth.start(item.preset ?? "pulse", volume);
      else synth.stop();
    } else if (item.kind === "audio" || item.kind === "video") {
      const el = item.kind === "audio" ? audioRef.current : videoRef.current;
      if (!el) return;
      if (playing) el.play().catch(() => props.onPlaying(false));
      else el.pause();
    } else if (item.kind === "youtube") {
      ytCommand(playing ? "playVideo" : "pauseVideo");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item?.id, playing, src]);

  // volume
  useEffect(() => {
    synth.setVolume(volume);
    if (audioRef.current) audioRef.current.volume = volume;
    if (videoRef.current) videoRef.current.volume = volume;
    ytCommand("setVolume", [Math.round(volume * 100)]);
  }, [volume, ytCommand, item?.id]);

  const ytSrc = item?.youtubeId
    ? `https://www.youtube.com/embed/${item.youtubeId}?enablejsapi=1&autoplay=1&playsinline=1&rel=0&modestbranding=1&loop=${loop ? 1 : 0}&playlist=${item.youtubeId}`
    : "";

  return (
    <Card glow={playing ? "cyan" : undefined}>
      <CardHeader
        icon={<Disc3 size={16} className={playing ? "animate-spin [animation-duration:3s]" : ""} />}
        title="Now Playing"
        color={NEON.cyan}
        right={
          item ? (
            <button onClick={props.onStop} className="rounded p-1 text-slate-500 hover:text-white" aria-label="Stop and close">
              <Square size={13} />
            </button>
          ) : null
        }
      />
      <div className="p-4">
        {!item ? (
          <button onClick={props.onOpenVault} className="flex w-full items-center gap-3 rounded-lg border border-dashed border-slate-700 p-4 text-left text-xs text-slate-500 hover:border-cyan-neon/40 hover:text-slate-300">
            <Music size={18} /> Nothing playing. Open the Media Vault and pick a hype track for your next pocket session.
          </button>
        ) : (
          <div className="space-y-3">
            {item.kind === "youtube" && (
              <div className="aspect-video w-full overflow-hidden rounded-lg border border-slate-800 bg-black">
                <iframe
                  key={`${item.id}-${loop}`}
                  ref={ytRef}
                  src={ytSrc}
                  title={item.title}
                  className="h-full w-full"
                  allow="autoplay; encrypted-media; picture-in-picture"
                  allowFullScreen
                  onLoad={() => {
                    ytCommand("setVolume", [Math.round(volume * 100)]);
                    if (!playing) ytCommand("pauseVideo");
                  }}
                />
              </div>
            )}
            {item.kind === "video" && (
              <video
                ref={videoRef}
                src={src}
                loop={loop}
                playsInline
                controls
                className="aspect-video w-full rounded-lg border border-slate-800 bg-black"
                onPlay={() => props.onPlaying(true)}
                onPause={() => props.onPlaying(false)}
              />
            )}
            {item.kind === "audio" && <audio ref={audioRef} src={src} loop={loop} onPlay={() => props.onPlaying(true)} onPause={() => props.onPlaying(false)} onEnded={() => !loop && props.onPlaying(false)} />}
            {item.kind === "synth" && <SynthVisualizer playing={playing} preset={item.preset ?? "pulse"} />}

            <div className="flex items-center gap-3">
              <motion.button
                whileTap={{ scale: 0.9 }}
                onClick={() => props.onPlaying(!playing)}
                className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-cyan-neon text-black shadow-glow-cyan"
                aria-label={playing ? "Pause" : "Play"}
              >
                {playing ? <Pause size={18} /> : <Play size={18} className="ml-0.5" />}
              </motion.button>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold text-white">{item.title}</div>
                <div className="font-mono text-[10px] uppercase tracking-wider text-slate-500">{item.builtIn ? "System Synth · generated live" : item.kind}</div>
              </div>
              <button
                onClick={() => props.onLoop(!loop)}
                className={`rounded-lg border p-2 ${loop ? "border-cyan-neon/60 text-cyan-neon" : "border-slate-700 text-slate-500"}`}
                aria-pressed={loop}
                aria-label="Loop"
                title={item.kind === "synth" ? "System synth tracks always loop" : "Loop"}
              >
                <Repeat size={14} />
              </button>
            </div>
            <label className="flex items-center gap-2">
              <Volume2 size={13} className="text-slate-500" />
              <input type="range" min={0} max={1} step={0.01} value={volume} onChange={(e) => props.onVolume(Number(e.target.value))} className="w-full accent-cyan-400" aria-label="Volume" />
            </label>
          </div>
        )}
      </div>
    </Card>
  );
}

function SynthVisualizer({ playing, preset }: { playing: boolean; preset: SynthPreset }) {
  const bars = 28;
  const color = preset === "drums" ? NEON.gold : preset === "drone" ? "#a78bfa" : NEON.cyan;
  return (
    <div className="flex h-20 items-end justify-between gap-[3px] rounded-lg border border-slate-800 bg-slate-950/80 p-2" aria-hidden>
      {Array.from({ length: bars }).map((_, i) => (
        <motion.span
          key={i}
          className="flex-1 rounded-sm"
          style={{ background: `linear-gradient(to top, ${color}33, ${color})` }}
          animate={playing ? { height: ["15%", `${30 + ((i * 37) % 70)}%`, "25%", `${20 + ((i * 53) % 80)}%`, "15%"] } : { height: "8%" }}
          transition={{ repeat: playing ? Infinity : 0, duration: preset === "drone" ? 3 + (i % 5) * 0.4 : 0.7 + (i % 6) * 0.12, ease: "easeInOut" }}
        />
      ))}
    </div>
  );
}

/* ============================================================================
 * 13. OVERLAYS — FACT-PUNISHMENT MODAL, LEVEL-UP FLASH, FUND MODAL, TOASTS
 * ========================================================================== */

function Modal({ children, onClose, label }: { children: ReactNode; onClose: () => void; label: string }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <motion.div
      className="fixed inset-0 z-50 grid place-items-center bg-black/75 p-4 backdrop-blur-sm"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      role="dialog"
      aria-modal="true"
      aria-label={label}
    >
      {children}
    </motion.div>
  );
}

function FactPunishmentModal({ penalty, onClose, onStartNow }: { penalty: Penalty; onClose: () => void; onStartNow: () => void }) {
  const group = FACTS[penalty.category];
  const fact = group.facts[penalty.factIndex] ?? group.facts[0]!;
  const Icon = group.icon;
  return (
    <Modal onClose={onClose} label="Fact punishment">
      <motion.div
        initial={{ scale: 0.85, y: 20, opacity: 0 }}
        animate={{ scale: 1, y: 0, opacity: 1, x: [0, -10, 10, -6, 6, 0] }}
        exit={{ scale: 0.9, opacity: 0 }}
        transition={{ duration: 0.45 }}
        className="relative w-full max-w-lg overflow-hidden rounded-2xl border border-crimson-neon/70 bg-slate-950/95 shadow-glow-crimson"
      >
        <div className="pointer-events-none absolute inset-0 bg-[repeating-linear-gradient(0deg,rgba(255,42,85,.05)_0_2px,transparent_2px_4px)]" />
        <div className="relative border-b border-crimson-neon/40 bg-crimson-neon/10 px-5 py-4">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 font-mono text-xs font-extrabold uppercase tracking-[0.3em] text-crimson-neon">
              <Skull size={16} /> Fact-Punishment
            </span>
            <button onClick={onClose} className="text-slate-400 hover:text-white" aria-label="Close">
              <X size={18} />
            </button>
          </div>
          <motion.div initial={{ scale: 2.2, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: 0.15, type: "spring" }} className="mt-2 font-mono text-5xl font-black text-crimson-neon drop-shadow-[0_0_16px_rgba(255,42,85,.8)]">
            −{penalty.hpLoss} HP
          </motion.div>
          <div className="mt-1 text-xs text-slate-300">{penalty.reason}</div>
        </div>
        <div className="relative space-y-4 p-5">
          <div>
            <div className="hud-label mb-1 text-gold-neon">Penalty Assigned (2–10 min, do it now)</div>
            <div className="flex items-center gap-2 font-display text-lg font-bold text-white">
              <Footprints size={20} className="shrink-0 text-gold-neon" /> {penalty.task}
            </div>
          </div>
          <div className="rounded-xl border border-slate-700 bg-slate-900/80 p-4">
            <div className="hud-label mb-2 flex items-center gap-1.5 text-crimson-neon">
              <Icon size={12} /> Verified Fact · {group.label}
            </div>
            <p className="text-sm leading-relaxed text-slate-100">{fact.text}</p>
            <p className="mt-2 font-mono text-[10px] text-slate-500">Source: {fact.source}</p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button onClick={onStartNow} className="btn-gold py-2.5">
              <TimerIcon size={14} /> Start 10-Min Reset
            </button>
            <button onClick={onClose} className="btn-ghost py-2.5">
              Acknowledge
            </button>
          </div>
          <p className="text-center font-mono text-[10px] uppercase tracking-wider text-slate-500">Dopamine Shop stays sealed until this penalty is paid</p>
        </div>
      </motion.div>
    </Modal>
  );
}

function LevelUpOverlay({ info, onDone }: { info: LevelUpInfo; onDone: () => void }) {
  useEffect(() => {
    const id = window.setTimeout(onDone, 2800);
    return () => window.clearTimeout(id);
  }, [onDone]);
  return (
    <motion.div className="pointer-events-auto fixed inset-0 z-[60] grid place-items-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onDone}>
      <motion.div className="absolute inset-0" initial={{ opacity: 0.9 }} animate={{ opacity: 0.75 }} style={{ background: "radial-gradient(circle at center, rgba(0,240,255,.35), rgba(7,9,15,.95) 60%)" }} />
      <motion.div className="absolute inset-0 bg-white" initial={{ opacity: 0.8 }} animate={{ opacity: 0 }} transition={{ duration: 0.5 }} />
      <div className="relative text-center">
        <motion.div initial={{ scale: 0.3, letterSpacing: "1em", opacity: 0 }} animate={{ scale: 1, letterSpacing: "0.3em", opacity: 1 }} transition={{ type: "spring", stiffness: 140, damping: 14 }} className="font-display text-4xl font-black uppercase text-cyan-neon drop-shadow-[0_0_24px_rgba(0,240,255,.9)] md:text-6xl">
          Level Up
        </motion.div>
        <motion.div initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.25 }} className="mt-3 font-mono text-7xl font-black text-white md:text-8xl">
          Lv.{info.level}
        </motion.div>
        <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 0.5, type: "spring" }} className={`mx-auto mt-4 inline-flex items-center gap-2 rounded-lg border px-4 py-2 font-mono text-lg font-extrabold tracking-widest ${RANK_STYLE[info.rank]}`}>
          <Crown size={18} /> {info.rank}-RANK {info.rankUp && "· RANK UP!"}
        </motion.div>
        <div className="mt-4 font-mono text-xs uppercase tracking-[0.3em] text-slate-400">The System acknowledges your growth</div>
      </div>
    </motion.div>
  );
}

function FundModal(props: {
  player: Player;
  deposits: Deposit[];
  onClose: () => void;
  onDeposit: (amount: number, note: string) => void;
  onSettings: (goal: number, rate: number) => void;
}) {
  const p = props.player;
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [goal, setGoal] = useState(String(p.travelGoalNpr));
  const [rate, setRate] = useState(String(p.usdRate));
  const pct = p.travelGoalNpr > 0 ? (p.travelFundNpr / p.travelGoalNpr) * 100 : 0;

  return (
    <Modal onClose={props.onClose} label="World-Travel Fund">
      <motion.div initial={{ scale: 0.92, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }} className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-gold-neon/40 bg-slate-950/95 shadow-glow-gold">
        <div className="flex items-center justify-between border-b border-gold-neon/25 px-5 py-4">
          <span className="flex items-center gap-2 font-display text-sm font-bold uppercase tracking-[0.2em] text-gold-neon">
            <Globe size={16} /> World-Seeker Fund
          </span>
          <button onClick={props.onClose} className="text-slate-400 hover:text-white" aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div className="space-y-5 p-5">
          <div>
            <div className="flex items-end justify-between">
              <div>
                <div className="font-mono text-3xl font-extrabold text-gold-neon">{fmtNpr(p.travelFundNpr)}</div>
                <div className="font-mono text-xs text-slate-400">
                  ≈ {fmtUsd(p.travelFundNpr / p.usdRate)} · goal {fmtNpr(p.travelGoalNpr)} ({fmtUsd(p.travelGoalNpr / p.usdRate)})
                </div>
              </div>
              <div className="font-mono text-lg font-bold text-white">{pct.toFixed(1)}%</div>
            </div>
            <div className="mt-2">
              <Bar value={pct} max={100} color={NEON.gold} height={10} label="Travel fund" />
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const n = Number(amount);
              if (n > 0) {
                props.onDeposit(n, note);
                setAmount("");
                setNote("");
              }
            }}
            className="rounded-lg border border-gold-neon/25 bg-gold-neon/[0.04] p-3"
          >
            <div className="hud-label mb-2 text-gold-neon">Log a real deposit (SIP / Kumari / NIBL / Travel Jar)</div>
            <div className="grid grid-cols-[1fr_1.4fr_auto] gap-2">
              <input type="number" min={1} className="input font-mono" placeholder="NPR" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus aria-label="Amount NPR" />
              <input className="input" placeholder="Note (e.g. NIBL SIP)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={80} aria-label="Note" />
              <button type="submit" className="btn-gold" disabled={!(Number(amount) > 0)}>
                <PiggyBank size={14} /> Log
              </button>
            </div>
          </form>

          <div>
            <div className="hud-label mb-2">Destination Targets (rough estimates incl. flights from KTM)</div>
            <div className="space-y-2">
              {WORLD_DESTINATIONS.map((d) => {
                const dp = (p.travelFundNpr / d.costNpr) * 100;
                return (
                  <div key={d.id} className="rounded-lg border border-slate-800 bg-slate-900/60 p-2.5">
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <span className="flex items-center gap-1.5 font-semibold text-white">
                        <Plane size={12} className="text-gold-neon" /> {d.name} <span className="font-normal text-slate-500">· {d.plan}</span>
                      </span>
                      <span className="font-mono text-slate-400">{fmtNpr(d.costNpr)}</span>
                    </div>
                    <Bar value={Math.min(dp, 100)} max={100} color={dp >= 100 ? NEON.emerald : NEON.gold} height={5} label={d.name} />
                  </div>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
            <label>
              <span className="hud-label">Goal (NPR)</span>
              <input type="number" className="input mt-0.5 font-mono" value={goal} onChange={(e) => setGoal(e.target.value)} />
            </label>
            <label>
              <span className="hud-label">NPR per 1 USD</span>
              <input type="number" step="0.01" className="input mt-0.5 font-mono" value={rate} onChange={(e) => setRate(e.target.value)} />
            </label>
            <button
              className="btn-ghost h-[38px]"
              onClick={() => {
                const g = Number(goal);
                const r = Number(rate);
                if (g > 0 && r > 0) props.onSettings(g, r);
              }}
            >
              <Save size={13} /> Save
            </button>
          </div>

          {props.deposits.length > 0 && (
            <div>
              <div className="hud-label mb-1">Deposit Log</div>
              <ul className="max-h-36 space-y-1 overflow-y-auto pr-1">
                {props.deposits.map((d) => (
                  <li key={d.id} className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate text-slate-400">
                      <Coffee size={11} className="mr-1 inline text-slate-600" />
                      {d.note || "Deposit"} · {fmtDateTime(d.at)}
                    </span>
                    <span className="shrink-0 font-mono font-bold text-gold-neon">+{fmtNpr(d.amountNpr)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </motion.div>
    </Modal>
  );
}

function Toasts({ toasts }: { toasts: ToastMsg[] }) {
  const style: Record<Tone, string> = {
    info: "border-slate-600 text-slate-100",
    success: "border-emerald-neon/50 text-emerald-neon",
    warn: "border-gold-neon/50 text-gold-neon",
    error: "border-crimson-neon/60 text-crimson-neon",
  };
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[70] flex w-[min(92vw,380px)] flex-col gap-2" aria-live="polite">
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            layout
            initial={{ opacity: 0, x: 40 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 40 }}
            className={`pointer-events-auto rounded-lg border bg-slate-950/95 px-3 py-2.5 font-mono text-xs shadow-xl backdrop-blur ${style[t.tone]}`}
          >
            {t.text}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

/* ============================================================================
 * 14. ACCOUNT — WELCOME GATE (sign-in + name) AND ACCOUNT MODAL
 * ========================================================================== */

function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" width="18" height="18" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

function GoogleButton({ onClick, busy }: { onClick: () => void; busy: boolean }) {
  return (
    <button
      onClick={onClick}
      disabled={busy}
      className="flex w-full items-center justify-center gap-3 rounded-lg bg-white px-4 py-3 text-sm font-semibold text-slate-800 transition hover:bg-slate-100 disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-neon"
    >
      <GoogleMark /> {busy ? "Opening Google…" : "Sign in with Google"}
    </button>
  );
}

function NameForm({ defaultName, onName, cta }: { defaultName: string; onName: (n: string) => boolean; cta: string }) {
  const [name, setName] = useState(defaultName);
  const [err, setErr] = useState("");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!onName(name)) setErr("Use 2–24 letters, numbers, spaces, dots, dashes or underscores.");
      }}
      className="space-y-2"
    >
      <label htmlFor="hunter-name" className="hud-label block">
        What should the System call you?
      </label>
      <input
        id="hunter-name"
        className="input font-display text-lg"
        value={name}
        onChange={(e) => {
          setName(e.target.value);
          setErr("");
        }}
        placeholder="e.g. Zoro"
        maxLength={24}
        autoComplete="nickname"
        autoFocus
      />
      {err && <p className="text-xs text-crimson-neon">{err}</p>}
      <button type="submit" className="btn-cyan w-full py-3" disabled={!name.trim()}>
        <Zap size={14} /> {cta}
      </button>
    </form>
  );
}

function WelcomeGate(props: {
  cloudUser: CloudUser | null;
  signingIn: boolean;
  onSignIn: () => void;
  defaultName: string;
  onName: (n: string) => boolean;
  conflict: { cloudLevel: number; cloudGold: number; localLevel: number; localGold: number } | null;
  onResolve: (useCloud: boolean) => void;
}) {
  const [localChosen, setLocalChosen] = useState(false);
  const step: "conflict" | "choose" | "name" = props.conflict ? "conflict" : props.cloudUser || localChosen || !cloudConfigured ? "name" : "choose";

  return (
    <motion.div
      className="fixed inset-0 z-[80] grid place-items-center overflow-y-auto bg-obsidian/95 p-4 backdrop-blur"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      role="dialog"
      aria-modal="true"
      aria-label="Welcome"
    >
      <motion.div initial={{ y: 20, scale: 0.96 }} animate={{ y: 0, scale: 1 }} className="w-full max-w-md rounded-2xl border border-cyan-neon/40 bg-slate-950/95 p-6 shadow-glow-cyan">
        <div className="mb-5 text-center">
          <div className="font-mono text-[10px] uppercase tracking-[0.35em] text-cyan-neon">[ System Notification ]</div>
          <h1 className="mt-2 font-display text-2xl font-bold text-white">You have been chosen as a Player.</h1>
          <p className="mt-2 text-sm text-slate-400">GRAND SYSTEM: World-Seeker Protocol</p>
        </div>

        {step === "choose" && (
          <div className="space-y-3">
            <GoogleButton onClick={props.onSignIn} busy={props.signingIn} />
            <p className="text-center text-[11px] text-slate-500">Saves your progress to your Google account so it's safe across devices.</p>
            <div className="flex items-center gap-3 py-1 text-[10px] uppercase tracking-widest text-slate-600">
              <span className="h-px flex-1 bg-slate-800" /> or <span className="h-px flex-1 bg-slate-800" />
            </div>
            <button onClick={() => setLocalChosen(true)} className="btn-ghost w-full py-3">
              <User size={14} /> Continue on this device only
            </button>
          </div>
        )}

        {step === "name" && (
          <div className="space-y-4">
            {props.cloudUser && (
              <div className="flex items-center gap-2 rounded-lg border border-emerald-neon/30 bg-emerald-neon/5 px-3 py-2 text-xs text-emerald-neon">
                <Cloud size={14} /> Signed in as {props.cloudUser.email}
              </div>
            )}
            <NameForm defaultName={props.defaultName} onName={props.onName} cta="Arise" />
          </div>
        )}

        {step === "conflict" && props.conflict && (
          <div className="space-y-3">
            <p className="text-sm text-slate-300">This Google account already has saved progress, and this device has different progress. Which one do you want to keep?</p>
            <div className="grid grid-cols-2 gap-2">
              <button onClick={() => props.onResolve(true)} className="rounded-xl border border-emerald-neon/40 bg-emerald-neon/5 p-3 text-left hover:bg-emerald-neon/10">
                <div className="hud-label text-emerald-neon">Cloud save</div>
                <div className="font-mono text-lg font-bold text-white">Lv {props.conflict.cloudLevel}</div>
                <div className="font-mono text-xs text-gold-neon">{props.conflict.cloudGold} Gold</div>
              </button>
              <button onClick={() => props.onResolve(false)} className="rounded-xl border border-cyan-neon/40 bg-cyan-neon/5 p-3 text-left hover:bg-cyan-neon/10">
                <div className="hud-label text-cyan-neon">This device</div>
                <div className="font-mono text-lg font-bold text-white">Lv {props.conflict.localLevel}</div>
                <div className="font-mono text-xs text-gold-neon">{props.conflict.localGold} Gold</div>
              </button>
            </div>
            <p className="text-[11px] text-slate-500">The one you don't pick is replaced. Download a backup first if you're unsure.</p>
          </div>
        )}
      </motion.div>
    </motion.div>
  );
}

function AccountModal(props: {
  name: string;
  cloudUser: CloudUser | null;
  syncStatus: "idle" | "saving" | "saved" | "error";
  signingIn: boolean;
  onClose: () => void;
  onRename: (n: string) => boolean;
  onSignIn: () => void;
  onSignOut: (wipeDevice: boolean) => void;
  onDeleteCloud: () => void;
  onBackup: () => void;
}) {
  const [confirm, setConfirm] = useState<"signout" | "delete" | null>(null);
  const [renamed, setRenamed] = useState(false);
  const u = props.cloudUser;
  return (
    <Modal onClose={props.onClose} label="Account">
      <motion.div initial={{ scale: 0.94, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.96, opacity: 0 }} className="w-full max-w-md overflow-hidden rounded-2xl border border-cyan-neon/40 bg-slate-950/95 shadow-glow-cyan">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <span className="flex items-center gap-2 font-display text-sm font-bold uppercase tracking-[0.2em] text-cyan-neon">
            <User size={16} /> Player Account
          </span>
          <button onClick={props.onClose} className="text-slate-400 hover:text-white" aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div className="space-y-5 p-5">
          <div>
            <NameForm
              key={props.name}
              defaultName={props.name}
              onName={(n) => {
                const ok = props.onRename(n);
                if (ok) setRenamed(true);
                return ok;
              }}
              cta="Save Name"
            />
            {renamed && <p className="mt-1 text-xs text-emerald-neon">Name updated.</p>}
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            {u ? (
              <div className="space-y-3">
                <div className="flex items-center gap-3">
                  {u.photoURL ? <img src={u.photoURL} alt="" referrerPolicy="no-referrer" className="h-10 w-10 rounded-full" /> : <User size={28} />}
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-white">{u.displayName || "Google account"}</div>
                    <div className="truncate text-xs text-slate-400">{u.email}</div>
                  </div>
                </div>
                <div className={`flex items-center gap-1.5 text-xs ${props.syncStatus === "error" ? "text-gold-neon" : "text-emerald-neon"}`}>
                  {props.syncStatus === "error" ? <CloudOff size={13} /> : <Cloud size={13} />}
                  {props.syncStatus === "error" ? "Sync paused (offline?). It will retry automatically." : props.syncStatus === "saving" ? "Saving…" : "Progress synced to your Google account."}
                </div>
                {confirm === "signout" ? (
                  <div className="space-y-2 rounded-lg border border-slate-700 p-3">
                    <p className="text-xs text-slate-300">Keep a copy of your progress on this device after signing out?</p>
                    <div className="grid grid-cols-2 gap-2">
                      <button onClick={() => props.onSignOut(false)} className="btn-ghost">Keep copy</button>
                      <button onClick={() => props.onSignOut(true)} className="btn-crimson">Remove from device</button>
                    </div>
                    <p className="text-[10px] text-slate-500">On a shared computer, choose “Remove from device”. Your cloud save stays safe.</p>
                  </div>
                ) : confirm === "delete" ? (
                  <div className="space-y-2 rounded-lg border border-crimson-neon/40 p-3">
                    <p className="text-xs text-slate-300">Permanently delete your cloud save? This can't be undone. Progress on this device is kept.</p>
                    <div className="grid grid-cols-2 gap-2">
                      <button onClick={() => setConfirm(null)} className="btn-ghost">Cancel</button>
                      <button onClick={props.onDeleteCloud} className="btn-crimson">Delete cloud save</button>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <button onClick={() => setConfirm("signout")} className="btn-ghost">
                      <LogOut size={13} /> Sign out
                    </button>
                    <button onClick={() => setConfirm("delete")} className="btn-crimson">
                      <Trash2 size={13} /> Delete cloud save
                    </button>
                  </div>
                )}
              </div>
            ) : cloudConfigured ? (
              <div className="space-y-2">
                <p className="text-xs text-slate-400">Progress is saved only in this browser. Sign in to keep it safe in your Google account and use it on other devices.</p>
                <GoogleButton onClick={props.onSignIn} busy={props.signingIn} />
              </div>
            ) : (
              <p className="flex items-start gap-2 text-xs text-slate-400">
                <LogIn size={14} className="mt-0.5 shrink-0" /> Google sign-in isn't set up on this site yet. Progress is saved in this browser; use Backup to keep a copy.
              </p>
            )}
          </div>

          <button onClick={props.onBackup} className="btn-gold w-full">
            <Save size={13} /> Download Backup File
          </button>
          <p className="text-center text-[10px] text-slate-500">Only your progress is stored. No passwords, no data sharing. Each account can read only its own save.</p>
        </div>
      </motion.div>
    </Modal>
  );
}
