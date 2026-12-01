/* =============================================================================
 *  GRAND SYSTEM: WORLD-SEEKER PROTOCOL — MongoDB / Mongoose models
 *
 *  Same collections as db/schema.sql. Canon quests (isLocked: true) are protected
 *  by middleware on every write path Mongoose exposes:
 *    document: save, deleteOne
 *    query:    updateOne, updateMany, findOneAndUpdate, replaceOne,
 *              findOneAndReplace, deleteOne, deleteMany, findOneAndDelete
 *    model:    bulkWrite
 *  (Raw driver calls via Model.collection.* bypass Mongoose entirely — don't use
 *   them for quests. For defense in depth, also apply the $jsonSchema validator
 *   exported at the bottom.)
 *
 *  Usage:
 *    import mongoose from "mongoose";
 *    import { Quest, seedPlayer } from "./db/models";
 *    await mongoose.connect(process.env.MONGODB_URI!);
 *    await seedPlayer("zorofan");
 * ========================================================================== */

import mongoose, { Schema, type HydratedDocument, type InferSchemaType, type Query } from "mongoose";

export class SystemVowError extends Error {
  readonly code = "GSV01";
  readonly status = 403;
  constructor(detail = "") {
    super(`SYSTEM VOW — CANNOT EDIT OR DELETE${detail ? `: ${detail}` : ""}`);
    this.name = "SystemVowError";
  }
}

export class ShopSealedError extends Error {
  readonly code = "GSS01";
  readonly status = 409;
  constructor(detail: string) {
    super(`DOPAMINE SHOP SEALED: ${detail}`);
    this.name = "ShopSealedError";
  }
}

const FACT_CATEGORIES = ["missed", "weed", "tobacco", "urge", "hygiene", "sitting"] as const;

/* -------------------------------------------------------------------------- */
/* players                                                                    */
/* -------------------------------------------------------------------------- */
const playerSchema = new Schema(
  {
    handle: { type: String, required: true, unique: true, match: /^[a-z0-9_]{3,32}$/ },
    level: { type: Number, default: 1, min: 1 },
    xp: { type: Number, default: 0, min: 0 },
    totalXp: { type: Number, default: 0, min: 0 },
    hp: { type: Number, default: 100, min: 0, max: 100 },
    gold: { type: Number, default: 50, min: 0 },
    travelFundNpr: { type: Number, default: 0, min: 0 },
    travelGoalNpr: { type: Number, default: 400000, min: 1 },
    usdRate: { type: Number, default: 138, min: 0.0001 },
    mode: { type: String, enum: ["pocket", "raid"], default: "pocket" },
    modeAuto: { type: Boolean, default: true },
    cleanSince: { type: Date, default: () => new Date() },
    taperStart: { type: Date, default: () => new Date() },
    timezone: { type: String, default: "Asia/Kathmandu" },
  },
  { timestamps: true, toJSON: { virtuals: true } },
);

playerSchema.virtual("rank").get(function (this: { level: number }) {
  const l = this.level;
  return l >= 50 ? "S" : l >= 35 ? "A" : l >= 20 ? "B" : l >= 10 ? "C" : l >= 5 ? "D" : "E";
});

export const Player = mongoose.model("Player", playerSchema);
export type PlayerDoc = HydratedDocument<InferSchemaType<typeof playerSchema>>;

/* -------------------------------------------------------------------------- */
/* quests + immutability middleware                                           */
/* -------------------------------------------------------------------------- */
const questSchema = new Schema(
  {
    player: { type: Schema.Types.ObjectId, ref: "Player", required: true, index: true },
    slug: { type: String, required: true },
    title: { type: String, required: true, minlength: 1, maxlength: 140 },
    description: { type: String, default: "" },
    category: { type: String, enum: ["dev", "hygiene", "dopamine", "savings", "raid", "custom"], default: "custom" },
    xp: { type: Number, required: true, min: 0, max: 500 },
    gold: { type: Number, required: true, min: 0, max: 500 },
    durationMin: { type: Number, required: true, min: 1, max: 60 },
    isLocked: { type: Boolean, default: false, index: true },
    schedule: { type: String, enum: ["workday", "daily", "saturday"], default: "daily" },
    steps: { type: [String], default: [] },
  },
  { timestamps: true },
);
questSchema.index({ player: 1, slug: 1 }, { unique: true });

/** Fields that may change on a locked document (bookkeeping only). */
const MUTABLE_ON_LOCKED = new Set(["updatedAt"]);

// document.save(): new docs are fine; existing locked docs may not change.
questSchema.pre("save", async function () {
  if (this.isNew) return;
  const original = await Quest.findById(this._id).select("isLocked title").lean();
  if (!original?.isLocked) return;
  const changed = this.modifiedPaths().filter((p) => !MUTABLE_ON_LOCKED.has(p));
  if (changed.length > 0) throw new SystemVowError(`"${original.title}" is locked (tried to change ${changed.join(", ")})`);
});

// document.deleteOne()
questSchema.pre("deleteOne", { document: true, query: false }, function () {
  if (this.isLocked) throw new SystemVowError(`"${this.title}" is locked`);
});

/** Shared guard for query middleware: refuse if the filter touches any locked quest. */
async function refuseIfFilterHitsLocked(this: Query<unknown, unknown>) {
  const filter = this.getFilter();
  const hit = await this.model.findOne({ ...filter, isLocked: true }).select("title slug").lean<{ title: string; slug: string } | null>();
  if (hit) throw new SystemVowError(`"${hit.title}" (${hit.slug}) is locked`);
}

for (const op of ["updateOne", "updateMany", "findOneAndUpdate", "replaceOne", "findOneAndReplace"] as const) {
  questSchema.pre(op, refuseIfFilterHitsLocked);
}
questSchema.pre("deleteOne", { document: false, query: true }, refuseIfFilterHitsLocked);
questSchema.pre("deleteMany", refuseIfFilterHitsLocked);
questSchema.pre("findOneAndDelete", refuseIfFilterHitsLocked);

// Model.bulkWrite(): inspect every op that could modify/delete existing docs.
questSchema.pre("bulkWrite", async function (ops: mongoose.AnyBulkWriteOperation[]) {
  for (const op of ops) {
    const filter =
      ("updateOne" in op && op.updateOne.filter) ||
      ("updateMany" in op && op.updateMany.filter) ||
      ("replaceOne" in op && op.replaceOne.filter) ||
      ("deleteOne" in op && op.deleteOne.filter) ||
      ("deleteMany" in op && op.deleteMany.filter) ||
      null;
    if (!filter) continue;
    const hit = await Quest.findOne({ ...(filter as object), isLocked: true }).select("title").lean();
    if (hit) throw new SystemVowError(`bulkWrite touches locked quest "${hit.title}"`);
  }
});

export const Quest = mongoose.model("Quest", questSchema);
export type QuestDoc = HydratedDocument<InferSchemaType<typeof questSchema>>;

/* -------------------------------------------------------------------------- */
/* quest completions (one per quest per day)                                  */
/* -------------------------------------------------------------------------- */
const questCompletionSchema = new Schema(
  {
    player: { type: Schema.Types.ObjectId, ref: "Player", required: true },
    quest: { type: Schema.Types.ObjectId, ref: "Quest", required: true },
    completedOn: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ }, // local YYYY-MM-DD
    xpAwarded: { type: Number, default: 0 },
    goldAwarded: { type: Number, default: 0 },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
questCompletionSchema.index({ quest: 1, completedOn: 1 }, { unique: true });
questCompletionSchema.index({ player: 1, completedOn: 1 });
export const QuestCompletion = mongoose.model("QuestCompletion", questCompletionSchema);

/* -------------------------------------------------------------------------- */
/* fact warnings                                                              */
/* -------------------------------------------------------------------------- */
const factWarningSchema = new Schema({
  category: { type: String, enum: FACT_CATEGORIES, required: true },
  fact: { type: String, required: true },
  source: { type: String, required: true },
  sort: { type: Number, default: 0 },
});
factWarningSchema.index({ category: 1, sort: 1 }, { unique: true });
export const FactWarning = mongoose.model("FactWarning", factWarningSchema);

/* -------------------------------------------------------------------------- */
/* penalties                                                                  */
/* -------------------------------------------------------------------------- */
const penaltySchema = new Schema(
  {
    player: { type: Schema.Types.ObjectId, ref: "Player", required: true, index: true },
    category: { type: String, enum: FACT_CATEGORIES, required: true },
    reason: { type: String, required: true },
    task: { type: String, required: true },
    factWarning: { type: Schema.Types.ObjectId, ref: "FactWarning" },
    hpLoss: { type: Number, default: 20, min: 0, max: 100 },
    auto: { type: Boolean, default: false },
    paidAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
export const Penalty = mongoose.model("Penalty", penaltySchema);

/* -------------------------------------------------------------------------- */
/* dopamine shop                                                              */
/* -------------------------------------------------------------------------- */
const dopamineItemSchema = new Schema({
  _id: { type: String }, // slug, e.g. "scroll-pass"
  title: { type: String, required: true },
  costGold: { type: Number, required: true, min: 1 },
  passMinutes: { type: Number, default: null, min: 1 },
  description: { type: String, default: "" },
  sort: { type: Number, default: 0 },
  active: { type: Boolean, default: true },
});
export const DopamineItem = mongoose.model("DopamineItem", dopamineItemSchema);

const purchaseSchema = new Schema(
  {
    player: { type: Schema.Types.ObjectId, ref: "Player", required: true, index: true },
    item: { type: String, ref: "DopamineItem", required: true },
    costGold: { type: Number, required: true, min: 1 },
    expiresAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: "purchasedAt", updatedAt: false } },
);

// Shop gate: HP must be >= 50 and no unpaid penalties (mirrors the UI + SQL trigger).
purchaseSchema.pre("save", async function () {
  if (!this.isNew) return;
  const playerRef = this.get("player") as mongoose.Types.ObjectId;
  const player = await Player.findById(playerRef).select("hp").lean();
  if (!player) throw new Error("Unknown player");
  if (player.hp < 50) throw new ShopSealedError(`HP is ${player.hp} (needs 50+)`);
  const unpaid = await Penalty.exists({ player: playerRef, paidAt: null });
  if (unpaid) throw new ShopSealedError("unpaid penalties exist");
});
export const Purchase = mongoose.model("Purchase", purchaseSchema);

/* -------------------------------------------------------------------------- */
/* motivation media                                                           */
/* -------------------------------------------------------------------------- */
const motivationMediaSchema = new Schema(
  {
    player: { type: Schema.Types.ObjectId, ref: "Player", required: true, index: true },
    title: { type: String, required: true, minlength: 1, maxlength: 100 },
    kind: { type: String, enum: ["youtube", "audio", "video", "synth"], required: true },
    url: { type: String, match: /^https?:\/\//i },
    youtubeId: { type: String, match: /^[A-Za-z0-9_-]{11}$/ },
    synthPreset: { type: String, enum: ["pulse", "drone", "drums"] },
    storagePath: { type: String }, // optional cloud copy of a local upload (e.g. GridFS / S3 key)
    isBuiltin: { type: Boolean, default: false },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
motivationMediaSchema.pre("validate", function () {
  if (this.kind !== "synth" && !this.url && !this.storagePath) {
    this.invalidate("url", "url or storagePath is required for non-synth media");
  }
});
export const MotivationMedia = mongoose.model("MotivationMedia", motivationMediaSchema);

/* -------------------------------------------------------------------------- */
/* world destinations + travel deposits                                       */
/* -------------------------------------------------------------------------- */
const worldDestinationSchema = new Schema({
  _id: { type: String }, // "jp"
  name: { type: String, required: true },
  plan: { type: String, required: true },
  estCostNpr: { type: Number, required: true, min: 1 },
  sort: { type: Number, default: 0 },
});
export const WorldDestination = mongoose.model("WorldDestination", worldDestinationSchema);

const travelDepositSchema = new Schema(
  {
    player: { type: Schema.Types.ObjectId, ref: "Player", required: true, index: true },
    amountNpr: { type: Number, required: true, min: 0.01 },
    note: { type: String, default: "" },
  },
  { timestamps: { createdAt: "depositedAt", updatedAt: false } },
);
export const TravelDeposit = mongoose.model("TravelDeposit", travelDepositSchema);

/* -------------------------------------------------------------------------- */
/* Seeding                                                                    */
/* -------------------------------------------------------------------------- */
const CANON_SEED = [
  {
    slug: "canon-sandbox-or-math",
    title: "10-Min Safe-Sandbox Hack/Dev OR 2 Math/Discrete Problems",
    category: "dev",
    xp: 60,
    gold: 30,
    durationMin: 10,
    schedule: "workday",
    steps: [
      "Pick ONE: UTM Kali VM (snapshot first), a disposable Docker container, a TryHackMe browser AttackBox — OR pen + paper.",
      "Do exactly one drill or 2 problems.",
      "Write one line of notes.",
    ],
  },
  {
    slug: "canon-hygiene-fitness",
    title: "Daily Shower, Grooming & 10-Min Bodyweight/Walk Reset",
    category: "hygiene",
    xp: 50,
    gold: 25,
    durationMin: 10,
    schedule: "daily",
    steps: ["Shower (5 min).", "Groom: teeth, face, hair, fresh clothes.", "10 min walk or 3 rounds squats/push-ups/plank."],
  },
  {
    slug: "canon-dopamine-vow",
    title: "Dopamine Vow: Weed/Edible Taper Check + No-Fap + Screen Cutoff",
    category: "dopamine",
    xp: 70,
    gold: 35,
    durationMin: 5,
    schedule: "daily",
    steps: ["Follow today's taper step.", "No-fap honest log.", "Screens off 30 min before sleep."],
  },
  {
    slug: "canon-savings",
    title: "World-Seeker Savings / SIP Log (Kumari/NIBL/Travel Jar)",
    category: "savings",
    xp: 50,
    gold: 30,
    durationMin: 3,
    schedule: "daily",
    steps: ["Move any amount to SIP / Travel Jar.", "Log the real NPR amount.", "Check SIP auto-debit."],
  },
  {
    slug: "canon-saturday-raid",
    title: "Saturday Grand Raid: 60-Min Sandbox Lab or Back-Paper Mock",
    category: "raid",
    xp: 150,
    gold: 80,
    durationMin: 60,
    schedule: "saturday",
    steps: ["Raid Mode 60:00.", "Option A: TryHackMe room / VM lab.", "Option B: timed past paper.", "Write weak topics."],
  },
] as const;

/** Idempotent: creates the player, canon quests and shop catalog if missing. Never modifies locked quests. */
export async function seedPlayer(handle = "zorofan") {
  const player = await Player.findOneAndUpdate({ handle }, { $setOnInsert: { handle } }, { upsert: true, new: true });
  for (const q of CANON_SEED) {
    const exists = await Quest.exists({ player: player._id, slug: q.slug });
    if (!exists) await Quest.create({ ...q, steps: [...q.steps], player: player._id, isLocked: true });
  }
  const items = [
    { _id: "scroll-pass", title: "15-Min YouTube / Anime / Social Scroll Pass", costGold: 80, passMinutes: 15, sort: 1 },
    { _id: "snooker", title: "1-Hour Snooker / Pool Session", costGold: 200, passMinutes: 60, sort: 2 },
    { _id: "xpulse-ride", title: "Hero XPulse 200 Scenic Ride + Coffee", costGold: 300, passMinutes: null, sort: 3 },
    { _id: "travel-boost", title: "World-Travel Flight / Experience Jar Boost", costGold: 400, passMinutes: null, sort: 4 },
  ];
  for (const it of items) await DopamineItem.updateOne({ _id: it._id }, { $set: it }, { upsert: true });
  const dests = [
    { _id: "th", name: "Thailand", plan: "Bangkok + islands · 10 days", estCostNpr: 150000, sort: 1 },
    { _id: "vn", name: "Vietnam", plan: "Hanoi → Hoi An · 12 days", estCostNpr: 160000, sort: 2 },
    { _id: "ge", name: "Georgia", plan: "Tbilisi + Kazbegi · 14 days", estCostNpr: 280000, sort: 3 },
    { _id: "jp", name: "Japan", plan: "Tokyo + Kyoto · 10 days", estCostNpr: 400000, sort: 4 },
    { _id: "pt", name: "Portugal", plan: "Lisbon + Porto · 14 days", estCostNpr: 550000, sort: 5 },
  ];
  for (const d of dests) await WorldDestination.updateOne({ _id: d._id }, { $set: d }, { upsert: true });
  return player;
}

/**
 * Optional server-side validator (defense in depth for raw driver writes):
 *   db.runCommand({ collMod: "quests", validator: QUEST_JSON_SCHEMA_VALIDATOR, validationLevel: "strict" })
 * Note: $jsonSchema validates shape, it cannot block deletes — keep app writes on the Mongoose models.
 */
export const QUEST_JSON_SCHEMA_VALIDATOR = {
  $jsonSchema: {
    bsonType: "object",
    required: ["player", "slug", "title", "xp", "gold", "durationMin", "isLocked"],
    properties: {
      title: { bsonType: "string", minLength: 1, maxLength: 140 },
      xp: { bsonType: ["int", "double"], minimum: 0, maximum: 500 },
      gold: { bsonType: ["int", "double"], minimum: 0, maximum: 500 },
      durationMin: { bsonType: ["int", "double"], minimum: 1, maximum: 60 },
      isLocked: { bsonType: "bool" },
      schedule: { enum: ["workday", "daily", "saturday"] },
    },
  },
} as const;
