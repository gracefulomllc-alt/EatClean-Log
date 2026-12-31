import { suggestMeals, avoidNote, ALLERGENS, DIETS } from "./mealLibrary.js";
import { roadPicks, ROAD_CHAINS, searchChains, visitCounts, chainGroups } from "./fastFood.js";
import { gradeFood, gradeTone, letterFor } from "./grade.js";
import { labFocus, parseLabReport, mergeNewLabs } from "./labs.js";
import { STAGE_DETAIL } from "./stageDetail.js";
import { activityTip } from "./activityTip.js";
import { orderParts, applyParts, partsLabel } from "./orderParts.js";
import { FRUITS, fruitMacros, fruitStep, fruitStart } from "./fruit.js";
import { buildStatBook, RANGES } from "./statbook.js";
import { applyWatch } from "./watch.js";
import { cyclePhase } from "./cycle.js";
import { totals as prepTotals, perServing, servingsLeft, servingItem, countEaten, fromRecipe, madeCount } from "./prep.js";
import { macrosLeft, checkDay, weightInfo, knowledge, topFoods, taste, recipePrompt } from "./agent.js";
import { KINDS as WK, FOCUS as WFOCUS, EFFORT as WEFFORT, DURATIONS as WDUR, newSession, netCal, sessionExtra, kindsOf, describeSession } from "./training.js";
import { decodeFrame } from "./barcode.js";
import { MORE_FOODS, COMMON_NAMES, ingredientClass, isAddon } from "./ingredients.js";
import { SNACKS } from "./snacks.js";
import { typicalServing, measureOf, plural } from "./portions.js";
import { scaleIngredient, tagsFor, TAG_FILTERS, swapsFor, applySwaps } from "./mealTools.js";
import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import { SPC_GAMES, SPC_URL } from "./spcSchedule.js";
import { LineChart, Line, XAxis, YAxis, ResponsiveContainer, Tooltip, ReferenceLine, CartesianGrid } from "recharts";
import { Timer, Scale, Users, CalendarDays, Settings as Cog, Plus, X, Star, ChevronLeft, ChevronRight, ChefHat, MessageCircle, Dribbble, Utensils, MoreHorizontal, Dumbbell, Droplets, Bot } from "lucide-react";

/* ---------- storage: this device's log ---------- */
const ACCESS = () => localStorage.getItem("cutlog:code") || "";
const store = {
  async get(key) {
    const v = localStorage.getItem(key);
    if (v === null) throw new Error("missing");
    return { key, value: v };
  },
  async set(key, value) {
    localStorage.setItem(key, value);
    return { key, value };
  },
};

/* ---------- sync: merging two copies of the log ---------- */
// Every item carries `u`, the time it was last edited. Deleting leaves a
// tombstone in `deleted` stamped with the deletion time. An item is dead only
// if it was deleted AFTER its last edit - so re-adding something you once
// deleted still works, and a stale device can't resurrect what you removed.
const TOMB_TTL = 90 * 864e5;
function mergeData(a, b) {
  if (!b) return a;
  if (!a) return b;
  const tomb = { ...(b.deleted || {}) };
  for (const [k, t] of Object.entries(a.deleted || {})) tomb[k] = Math.max(tomb[k] || 0, t);
  const now = Date.now();
  for (const k of Object.keys(tomb)) if (now - tomb[k] > TOMB_TTL) delete tomb[k];
  const alive = (key, it) => !(tomb[key] >= (it?.u || 0));
  const newer = (x, y) => ((x?.u || 0) >= (y?.u || 0) ? x : y);
  const byKey = (xs, ys, keyOf, prefix) => {
    const m = new Map();
    for (const it of [...(xs || []), ...(ys || [])]) {
      const k = keyOf(it);
      if (k == null || !alive(prefix + k, it)) continue;
      m.set(k, m.has(k) ? newer(m.get(k), it) : it);
    }
    return [...m.values()];
  };
  const days = {};
  for (const k of new Set([...Object.keys(a.days || {}), ...Object.keys(b.days || {})])) {
    const da = a.days?.[k], db = b.days?.[k];
    const base = !da ? db : !db ? da : newer(da, db);
    const grades = { ...(da?.grades || {}) };
    for (const [gk, gv] of Object.entries(db?.grades || {})) {
      if (!grades[gk] || (gv.at || 0) >= (grades[gk].at || 0)) grades[gk] = gv;
    }
    days[k] = { ...base, foods: byKey(da?.foods, db?.foods, (f) => f.id, "food:"), grades };
    if ((da?.sessions || []).length || (db?.sessions || []).length) days[k].sessions = byKey(da?.sessions, db?.sessions, (x) => x.id, "sess:");
    if ((da?.lifts || []).length || (db?.lifts || []).length) days[k].lifts = byKey(da?.lifts, db?.lifts, (l) => l.id, "lift:");
  }
  const top = newer(a, b);
  return {
    ...top, days,
    fasts: byKey(a.fasts, b.fasts, (f) => String(f.id ?? f.end), "fast:").sort((x, y) => y.end - x.end).slice(0, 30),
    favorites: byKey(a.favorites, b.favorites, (f) => f.name, "fav:"),
    labs: byKey(a.labs, b.labs, (l) => l.id, "lab:"),
    list: byKey(a.list, b.list, (l) => l.id, "list:"),
    recipes: byKey(a.recipes, b.recipes, (r) => r.id, "recipe:"),
    photos: byKey(a.photos, b.photos, (p) => p.id, "photo:"),
    groups: byKey(a.groups, b.groups, (g) => g.id, "group:"),
    orders: byKey(a.orders, b.orders, (o) => o.id, "order:"),
    preps: byKey(a.preps, b.preps, (o) => o.id, "prep:"),
    history: byKey(a.history, b.history, (h) => h.id, "chal:"),
    deleted: tomb,
    u: Math.max(a.u || 0, b.u || 0),
  };
}
const tombstone = (d, key) => ({ ...(d.deleted || {}), [key]: Date.now() });

async function api(path, payload) {
  const r = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-access-code": ACCESS() },
    body: JSON.stringify(payload),
  });
  if (!r.ok) throw new Error(await r.text());
  return r.json();
}
const syncApi = (p) => api("/api/sync", p);
const accountApi = (p) => api("/api/accounts", p);
const readAcct = () => { try { return JSON.parse(localStorage.getItem("cutlog:acct") || "null"); } catch { return null; } };
const writeAcct = (a) => { try { localStorage.setItem("cutlog:acct", JSON.stringify({ id: a.id, name: a.name, admin: !!a.admin })); } catch { /* private mode */ } };
const pushApi = (p) => api("/api/push", p);
const groupsApi = (p) => api("/api/groups", p);
// A backup is something people paste into chats and notes. Group logins (member token, invite
// code) never go in it; restoring keeps whatever groups this phone is already in.
const backupJson = (d) => JSON.stringify({ ...d, groups: [] });

// 16 characters from an alphabet with no look-alikes (no 0/O, 1/I/L) - about 79 bits.
const genCode = () => {
  const A = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const b = crypto.getRandomValues(new Uint8Array(16));
  return [...b].map((x) => A[x % A.length]).join("").match(/.{4}/g).join("-");
};
const normCode = (s) => {
  const c = String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  return c.length === 16 ? c.match(/.{4}/g).join("-") : null;
};
const deviceId = () => {
  let id = localStorage.getItem("cutlog:device");
  if (!id) { id = crypto.randomUUID(); localStorage.setItem("cutlog:device", id); }
  return id;
};
const b64ToBytes = (b64) => {
  const s = (b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
};

// "6oz", "250g", "2 servings", "1 scoop"
const fmtQty = (q, unit) => (unit === "g" || unit === "oz") ? `${q}${unit}`
  : unit === "serving" ? `${q} serving${+q === 1 ? "" : "s"}` : `${q} ${unit}${+q <= 1 || /s$/.test(unit) ? "" : "s"}`;

/* ---------- progress photos: kept in this browser, and on your server if sync is on ---------- */
const photoDb = (() => {
  let dbp;
  const open = () => dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open("cutlog", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("photos");
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
  const run = async (mode, fn) => {
    const db = await open();
    return new Promise((res, rej) => {
      const t = db.transaction("photos", mode);
      const q = fn(t.objectStore("photos"));
      t.oncomplete = () => res(q?.result);
      t.onerror = () => rej(t.error);
    });
  };
  return {
    get: (k) => run("readonly", (st) => st.get(k)),
    put: (k, v) => run("readwrite", (st) => st.put(v, k)),
    del: (k) => run("readwrite", (st) => st.delete(k)),
  };
})();

// Phone photos are 3-5 MB. Shrink to 1080px JPEG (~200 KB) before storing anything.
async function shrinkPhoto(file, max = 1080, quality = 0.82) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", quality);
}

async function loadPhoto(id) {
  const local = await photoDb.get(id).catch(() => null);
  if (local) return local;
  const code = localStorage.getItem("cutlog:sync");
  if (!code) return null;
  try {
    const { image } = await api("/api/photos", { op: "get", code, id });
    if (image) photoDb.put(id, image).catch(() => {});
    return image || null;
  } catch { return null; }
}

const KEY = "cutlog:v2";

/* ---------- dates ---------- */
const dayKey = (d = new Date()) => {
  const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return z.toISOString().slice(0, 10);
};
const prettyDay = (k) => {
  const [y, m, d] = k.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
};
const shiftDay = (k, n) => {
  const [y, m, d] = k.split("-").map(Number);
  return dayKey(new Date(y, m - 1, d + n));
};
const clock = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

/* ---------- fasting stages ---------- */
const STAGES = [
  { at: 0, name: "Fed", body: "Insulin is up and you're absorbing the meal. Nothing is coming out of storage yet." },
  { at: 4, name: "Post-absorptive", body: "Insulin is falling. Your liver starts releasing stored glucose to hold blood sugar steady." },
  { at: 8, name: "Glycogen drawdown", body: "Liver glycogen is running down and fat is starting to cover more of the load." },
  { at: 12, name: "Fat burning", body: "Most of your fuel is now fat. Hunger comes in waves here rather than steadily — it passes." },
  { at: 16, name: "Ketosis building", body: "Ketones are climbing. Appetite usually flattens out and focus often sharpens." },
  { at: 18, name: "Growth hormone rise", body: "Growth hormone trends upward. Part of why muscle holds up reasonably well through a fast." },
  { at: 20, name: "Autophagy window", body: "Cellular cleanup is thought to step up here. The human timing is poorly pinned down and most hard data is from animals." },
  { at: 24, name: "Deep fast", body: "Liver glycogen is largely gone and ketones are the main fuel. Mind your electrolytes and don't train hard in here." },
  // Past 24 hours the benefits stop growing and the risks keep climbing. Shown so you know what's going on, not as a goal.
  { at: 30, name: "Ketones high, electrolytes dropping", body: "Ketones are now a major fuel for your brain and hunger often eases. You're losing sodium, potassium and magnesium, which is where headaches, cramps and lightheadedness come from.", caution: true },
  { at: 36, name: "Muscle protection matters", body: "Your body is making glucose from amino acids and fat by-products. Some lean tissue is used. Blood pressure can run low and standing up fast can make you dizzy. This app tells you to break the fast here.", caution: true },
  { at: 48, name: "Two days", body: "Insulin is at its lowest and ketones level off. Extra fat loss is small compared with the strain. Break it gently with a small meal, since a big one can cause stomach trouble and swelling.", caution: true },
  { at: 72, name: "Three days or more", body: "This is medical-supervision territory. Claims about immune reset come from small studies and animals and aren't settled in people. Re-feeding too fast can upset body salts to a dangerous level.", caution: true },
];
STAGES.forEach((st, i) => Object.defineProperty(st, "hue", { get: () => { const h = PALETTES[THEME].stages; return h[i] ?? h[h.length - 1]; }, enumerable: true }));
const stageAt = (h) => STAGES.reduce((a, s) => (h >= s.at ? s : a), STAGES[0]);
const nextStage = (h) => STAGES.find((s) => s.at > h) || null;

/* ---------- targets ---------- */
const ACTIVITY = {
  sedentary: { label: "Mostly desk and driving", mult: 1.2 },
  light: { label: "On my feet some days", mult: 1.375 },
  moderate: { label: "Active most days", mult: 1.55 },
  high: { label: "Hard physical work or training", mult: 1.725 },
};
const TAGS = {
  lift: { label: "Lifted", cal: 180, hard: true }, ball: { label: "Played ball", cal: 400, hard: true }, site: { label: "Job site", cal: 300, hard: true },
  walk: { label: "Walked", cal: 60 }, stretch: { label: "Stretched", cal: 0 },
};

/* ---------- adaptive maintenance: what your own results say ---------- */
// Energy balance: what you ate, minus what the scale says you lost, is what you burned.
//   maintenance ≈ average intake − (pounds lost × 3500 ÷ days)
// Pounds lost comes from a straight-line fit through your weigh-ins, which cancels out
// day-to-day water swings. The result is blended with the formula until there's enough
// data to trust it on its own, and clamped so a stretch of missed logging can't drag it
// somewhere absurd.
const ADAPT = { window: 28, minSpan: 21, minLogged: 14, minWeighIns: 8, completeDay: 800 };
function estimateTdee(days, formulaTdee, today = dayKey()) {
  const start = shiftDay(today, -(ADAPT.window - 1));
  const inWin = (k) => k >= start && k <= today;
  const keys = Object.keys(days || {}).sort();
  const firstW = keys.find((k) => +days[k]?.weight > 0);
  const base = { ready: false, formula: Math.round(formulaTdee), tdee: Math.round(formulaTdee) };
  if (!firstW) return { ...base, loggedDays: 0, weighIns: 0, span: 0, need: "Log your weight most mornings." };

  const dayNum = (k) => Math.round((new Date(k + "T12:00") - new Date(start + "T12:00")) / 864e5);
  const pts = keys.filter((k) => inWin(k) && +days[k]?.weight > 0).map((k) => [dayNum(k), +days[k].weight]);
  const intakes = keys.filter(inWin)
    .map((k) => (days[k].foods || []).reduce((a, f) => a + (+f.calories || 0), 0))
    .filter((c) => c >= ADAPT.completeDay);
  const span = Math.round((new Date(today + "T12:00") - new Date(firstW + "T12:00")) / 864e5) + 1;
  const stats = { loggedDays: intakes.length, weighIns: pts.length, span };

  if (span < ADAPT.minSpan || intakes.length < ADAPT.minLogged || pts.length < ADAPT.minWeighIns) {
    const need = [];
    if (span < ADAPT.minSpan) need.push(`${ADAPT.minSpan - span} more day${ADAPT.minSpan - span === 1 ? "" : "s"} of history`);
    if (intakes.length < ADAPT.minLogged) need.push(`${ADAPT.minLogged - intakes.length} more fully logged day${ADAPT.minLogged - intakes.length === 1 ? "" : "s"}`);
    if (pts.length < ADAPT.minWeighIns) need.push(`${ADAPT.minWeighIns - pts.length} more weigh-in${ADAPT.minWeighIns - pts.length === 1 ? "" : "s"}`);
    return { ...base, ...stats, need: `Needs ${need.join(", ")}.` };
  }

  const n = pts.length, mx = pts.reduce((a, p) => a + p[0], 0) / n, my = pts.reduce((a, p) => a + p[1], 0) / n;
  const slope = pts.reduce((a, p) => a + (p[0] - mx) * (p[1] - my), 0) / (pts.reduce((a, p) => a + (p[0] - mx) ** 2, 0) || 1);
  const avgIntake = intakes.reduce((a, c) => a + c, 0) / intakes.length;
  const raw = avgIntake - slope * 3500;                     // slope is lb/day; negative when losing
  const est = Math.min(formulaTdee * 1.35, Math.max(formulaTdee * 0.7, raw));
  // Sparse weigh-ins make the slope noisy, so trust grows with how many there are - full at ~20 in 4 weeks.
  const trust = Math.min(1, intakes.length / ADAPT.window) * Math.min(1, pts.length / 20);
  const tdee = Math.round((trust * est + (1 - trust) * formulaTdee) / 10) * 10;
  return { ...base, ...stats, ready: true, tdee, raw: Math.round(raw), avgIntake: Math.round(avgIntake),
    lbPerWeek: +(slope * 7).toFixed(2), clamped: raw !== est, trust: Math.round(trust * 100) };
}

// recovering: injury or recovery mode. No activity calories get "earned" and protein stays high to support healing.
// extra: { earned, protein } from logged workouts with details (see training.js). Without it, the quick tags decide.
function computeTargets(p, tags = [], tdeeOverride = null, recovering = false, extra = null) {
  const bmr = 10 * (p.weight * 0.4536) + 6.25 * (p.heightIn * 2.54) - 5 * p.age + (p.sex === "male" ? 5 : -161);
  const tdee = tdeeOverride || bmr * ACTIVITY[p.activity].mult;
  // Under 18 there is no calorie cut. Growing bodies and sports need the fuel, so the budget is
  // what the body burns, and weight goals are a talk for a parent, doctor or coach.
  const minor = Number.isFinite(+p.age) && +p.age > 0 && +p.age < 18;
  const floor = p.sex === "male" ? 1500 : 1200;
  const raw = tdee - (minor ? 0 : p.pace) * 500;
  // The recommendation is the starting point. People can nudge it up or down (calAdjust), within reason.
  const adj = minor ? 0 : Math.max(-600, Math.min(600, Math.round(+p.calAdjust || 0)));
  const base = minor ? Math.round(raw / 10) * 10 : Math.max(adj ? 1000 : floor, Math.round((raw + adj) / 10) * 10);
  const earned = recovering ? 0 : extra ? extra.earned : Math.min(500, tags.reduce((a, t) => a + (TAGS[t]?.cal || 0), 0));
  const calories = base + earned;
  const protein = Math.max(30, (minor ? 0 : Math.max(-60, Math.min(80, Math.round(+p.proteinAdjust || 0)))) + Math.round((minor ? Math.min(p.weight, p.goalWeight || p.weight) * 0.75 : p.goalWeight) * (minor ? 1 : recovering ? 1.0 : extra ? 0.8 + 0.2 * Math.min(1, (extra.protein || 0) / 30) : tags.some((t) => TAGS[t]?.hard) ? 1.0 : 0.8)));
  const fat = Math.round((calories * 0.27) / 9);
  const carbs = Math.max(0, Math.round((calories - protein * 4 - fat * 9) / 4));
  return { bmr: Math.round(bmr), tdee: Math.round(tdee), base, earned, calories, protein, fat, carbs,
    clamped: !minor && !adj && raw < floor, floor, actualPace: minor ? 0 : (tdee - base) / 500, minor };
}

/* ---------- food table (per 100 g as eaten) ---------- */
const FOODS = [
  { n: "Chicken breast, cooked", m: [165, 31, 0, 3.6], r: 1 },
  { n: "Chicken thigh, cooked", m: [209, 26, 0, 10.9], r: 1 },
  { n: "Ground beef 93/7, cooked", m: [182, 26, 0, 8], r: 1 },
  { n: "Ground beef 85/15, cooked", m: [250, 26, 0, 15], r: 1 },
  { n: "Ground turkey 93%, cooked", m: [203, 27, 0, 10], r: 1 },
  { n: "Sirloin steak, cooked", m: [212, 31, 0, 9], r: 1 },
  { n: "Pork chop, cooked", m: [231, 27, 0, 13], r: 1 },
  { n: "Salmon, cooked", m: [208, 22, 0, 13], r: 1 },
  { n: "White fish, cooked", m: [128, 26, 0, 2.7], r: 1 },
  { n: "Shrimp, cooked", m: [99, 24, 0.2, 0.3], r: 1 },
  { n: "Bacon, cooked", m: [541, 37, 1.4, 42] },
  { n: "Eggs", m: [143, 12.6, 0.7, 9.5], s: { label: "egg", g: 50 } },
  { n: "Greek yogurt, nonfat", m: [59, 10, 3.6, 0.4], s: { label: "cup", g: 227 } },
  { n: "Cottage cheese 2%", m: [84, 11, 4.3, 2.3], s: { label: "cup", g: 226 } },
  { n: "Cheddar cheese", m: [403, 25, 1.3, 33] },
  { n: "Whey protein powder", m: [400, 80, 8, 5], s: { label: "scoop", g: 30 } },
  { n: "White rice, cooked", m: [130, 2.7, 28, 0.3], s: { label: "cup", g: 158 } },
  { n: "Brown rice, cooked", m: [123, 2.7, 26, 1], s: { label: "cup", g: 195 } },
  { n: "Pasta, cooked", m: [158, 5.8, 31, 0.9], s: { label: "cup", g: 140 } },
  { n: "Oats, dry", m: [379, 13, 67, 6.5], s: { label: "half cup", g: 40 } },
  { n: "Potato, baked", m: [93, 2.5, 21, 0.1] },
  { n: "Sweet potato, baked", m: [90, 2, 21, 0.15] },
  { n: "Black beans, cooked", m: [132, 8.9, 24, 0.5], s: { label: "cup", g: 172 } },
  { n: "Bread", m: [265, 9, 49, 3.2], s: { label: "slice", g: 28 } },
  { n: "Flour tortilla", m: [306, 8, 51, 7.5], s: { label: "tortilla", g: 45 } },
  { n: "Broccoli, cooked", m: [35, 2.4, 7, 0.4] },
  { n: "Mixed greens", m: [20, 1.5, 3, 0.2] },
  { n: "Avocado", m: [160, 2, 8.5, 15] },
  { n: "Banana", m: [89, 1.1, 23, 0.3], s: { label: "banana", g: 118 } },
  { n: "Apple", m: [52, 0.3, 14, 0.2], s: { label: "apple", g: 182 } },
  { n: "Peanut butter", m: [588, 25, 20, 50], s: { label: "tbsp", g: 16 } },
  { n: "Almonds", m: [579, 21, 22, 50] },
  { n: "Olive oil", m: [884, 0, 0, 100], s: { label: "tbsp", g: 13.5 } },
  { n: "Butter", m: [717, 0.9, 0.1, 81], s: { label: "tbsp", g: 14 } },
];

FOODS.push(...MORE_FOODS.filter((f) => !FOODS.some((x) => x.n === f.n)));
FOODS.push(...SNACKS.filter((f) => !FOODS.some((x) => x.n === f.n)));
let MEASURE = "weigh";   // "serving" for people who go by portions instead of a scale, set each render
let USUAL_FOODS = [];   // ingredients you log most, set each render, shown first in the ingredient dropdown

const MEALS = ["Breakfast", "Lunch", "Dinner", "Snack"];
const tsToHHMM = (ts) => (ts ? new Date(ts).toTimeString().slice(0, 5) : "");
const hhmmToTs = (dk, hhmm) => {
  const [y, m, d] = dk.split("-").map(Number);
  const [H, M] = hhmm.split(":").map(Number);
  return new Date(y, m - 1, d, H || 0, M || 0).getTime();
};
// Right now's clock time, but on the day being viewed - so logging something
// to yesterday doesn't stamp it with today's date.
const stampFor = (dk) => (dk === dayKey() ? Date.now() : hhmmToTs(dk, tsToHHMM(Date.now())));
const prettyTime = (ts) => (ts ? new Date(ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "");
/* ---------- themes ----------
   Every color the components set themselves lives here, in both looks. C and MEAL_COLOR
   read from whichever theme is active, so no screen can end up half-switched.
   Glow effects append an alpha byte ("#6EE7F988"), so every entry used that way stays 6-digit hex. */
/* ---------- NBA team colors, for the Arena theme's scoreboard accent ---------- */
const NBA_TEAMS = [
  ["Hawks", "#E03A3E", "#FDB927"], ["Celtics", "#007A33", "#BA9653"], ["Nets", "#000000", "#FFFFFF"],
  ["Hornets", "#1D1160", "#00788C"], ["Bulls", "#CE1141", "#000000"], ["Cavaliers", "#860038", "#FDBB30"],
  ["Mavericks", "#00538C", "#B8C4CA"], ["Nuggets", "#0E2240", "#FEC524"], ["Pistons", "#C8102E", "#1D42BA"],
  ["Warriors", "#1D428A", "#FFC72C"], ["Rockets", "#CE1141", "#000000"], ["Pacers", "#002D62", "#FDBB30"],
  ["Clippers", "#C8102E", "#1D428A"], ["Lakers", "#552583", "#FDB927"], ["Grizzlies", "#5D76A9", "#12173F"],
  ["Heat", "#98002E", "#F9A01B"], ["Bucks", "#00471B", "#EEE1C6"], ["Timberwolves", "#0C2340", "#78BE20"],
  ["Pelicans", "#0C2340", "#C8102E"], ["Knicks", "#006BB6", "#F58426"], ["Thunder", "#007AC1", "#EF3B24"],
  ["Magic", "#0077C0", "#C4CED4"], ["76ers", "#006BB6", "#ED174C"], ["Suns", "#1D1160", "#E56020"],
  ["Trail Blazers", "#E03A3E", "#000000"], ["Kings", "#5A2D81", "#63727A"], ["Spurs", "#000000", "#C4CED4"],
  ["Raptors", "#CE1141", "#000000"], ["Jazz", "#002B5C", "#00471B"], ["Wizards", "#002B5C", "#E31837"],
];

function hexLum(hex) {
  const [r, g, b] = [hex.slice(1, 3), hex.slice(3, 5), hex.slice(5, 7)].map((h) => parseInt(h, 16) / 255);
  const f = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
function hexContrast(a, b) {
  const l1 = hexLum(a), l2 = hexLum(b), hi = Math.max(l1, l2), lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}
function mixHex(hex, toward, frac) {
  const a = [hex.slice(1, 3), hex.slice(3, 5), hex.slice(5, 7)].map((h) => parseInt(h, 16));
  const b = [toward.slice(1, 3), toward.slice(3, 5), toward.slice(5, 7)].map((h) => parseInt(h, 16));
  return "#" + a.map((v, i) => Math.round(v + (b[i] - v) * frac).toString(16).padStart(2, "0")).join("");
}
function teamCue(name) {
  const t = NBA_TEAMS.find((x) => x[0] === name) || NBA_TEAMS[13];
  // A near-black primary disappears against this theme's near-black cards, so lead with the
  // secondary color instead for those teams (Nets, Spurs) - the black stays as an accent border.
  const dark = hexLum(t[1]) < 0.02;
  const primary = dark ? t[2] : t[1], secondary = dark ? t[1] : t[2];
  // The button itself needs to (a) stand out from a near-black card and (b) hold readable text.
  // Some team colors (deep purple, dark red) satisfy neither as-is, so nudge toward white in small
  // steps - only for the button fill, never for borders, glows or the raw team identity elsewhere.
  // Same treatment for whichever color a background is painted with: nudge toward white just
  // enough to read against a near-black card and hold readable text, then hand back both.
  const readable = (hex) => {
    let bg = hex, ink = "#FFFFFF";
    for (let f = 0; f <= 1; f += 0.04) {
      bg = mixHex(hex, "#FFFFFF", f);
      ink = hexLum(bg) > 0.32 ? "#0A0C11" : "#FFFFFF";
      if (hexContrast(bg, "#14161C") >= 2.6 && hexContrast(bg, ink) >= 4.5) break;
    }
    return { bg, ink };
  };
  const btn = readable(primary), chip = readable(secondary);
  return { name: t[0], primary, secondary, button: btn.bg, ink: btn.ink, chipBg: chip.bg, chipInk: chip.ink };
}

const PALETTES = {
  glass: {
    cal: "#6EE7F9", protein: "#A3E635", carbs: "#A78BFA", fat: "#FBBF24", bad: "#FB7185",
    water: "#7DD3FC", warn: "#FBBF24", idle: "#64748B",
    track: "rgba(255,255,255,0.09)", tickOff: "rgba(255,255,255,0.25)", dimText: "rgba(255,255,255,0.55)", faint: "rgba(255,255,255,0.28)",
    grid: "rgba(255,255,255,0.07)", axis: "rgba(255,255,255,0.45)",
    tip: { fontSize: 12, borderRadius: 12, border: "1px solid rgba(255,255,255,0.15)", background: "rgba(20,22,40,0.92)", color: "#fff" },
    cap: "round", glow: true, ringFade: 0.55,
    meal: { Breakfast: "#6EE7F9", Lunch: "#A3E635", Dinner: "#A78BFA", Snack: "#FBBF24" },
    stages: ["#94A3B8", "#7DD3FC", "#6EE7F9", "#5EEAD4", "#A3E635", "#FBBF24", "#FB923C", "#FB7185"],
  },
  arena: {
    cal: "#F58426", protein: "#22C55E", carbs: "#38BDF8", fat: "#FACC15", bad: "#EF4444",
    water: "#38BDF8", warn: "#FACC15", idle: "#374151",
    track: "#111318", tickOff: "#374151", dimText: "#8B93A1", faint: "#4B5563",
    grid: "#1F2430", axis: "#8B93A1",
    tip: { fontSize: 12, borderRadius: 4, border: "1px solid #F58426", background: "#0B0D12", color: "#fff" },
    cap: "butt", glow: true, ringFade: 0.4,
    meal: { Breakfast: "#38BDF8", Lunch: "#22C55E", Dinner: "#A78BFA", Snack: "#FACC15" },
    stages: ["#4B5563", "#38BDF8", "#22D3EE", "#22C55E", "#FACC15", "#FB923C", "#F58426", "#EF4444"],
    get primary() { return teamCue(TEAM).primary; }, get secondary() { return teamCue(TEAM).secondary; },
  },
  pro: {
    cal: "#4C8DFF", protein: "#22C55E", carbs: "#8FB8FF", fat: "#FFC72C", bad: "#E5384F",
    water: "#4C8DFF", warn: "#FFC72C", idle: "#3A3D47",
    track: "#23252C", tickOff: "#3A3D47", dimText: "#A3A7B3", faint: "#5A5E6B",
    grid: "#23252C", axis: "#A3A7B3",
    tip: { fontSize: 12, borderRadius: 8, border: "1px solid #2E313A", background: "#15161A", color: "#fff" },
    cap: "butt", glow: false, ringFade: 0.5,
    meal: { Breakfast: "#4C8DFF", Lunch: "#22C55E", Dinner: "#A78BFA", Snack: "#FFC72C" },
    stages: ["#5A5E6B", "#4C8DFF", "#38BDF8", "#22C55E", "#FFC72C", "#FB923C", "#F58426", "#E5384F"],
  },
  bloom: {
    cal: "#C4A1FF", protein: "#7EE7C1", carbs: "#F4A6D7", fat: "#FFD27A", bad: "#FF7A9A",
    water: "#9DB8FF", warn: "#FFD27A", idle: "#4A3F66",
    track: "#2A2140", tickOff: "#4A3F66", dimText: "#B5A9D1", faint: "#6A5C8C",
    grid: "#2A2140", axis: "#B5A9D1",
    tip: { fontSize: 12, borderRadius: 14, border: "1px solid #3B2E5C", background: "#1B1430", color: "#F5F0FF" },
    cap: "round", glow: false, ringFade: 0.6,
    meal: { Breakfast: "#C4A1FF", Lunch: "#7EE7C1", Dinner: "#F4A6D7", Snack: "#FFD27A" },
    stages: ["#6A5C8C", "#9DB8FF", "#C4A1FF", "#7EE7C1", "#B8F28A", "#FFD27A", "#FFA97A", "#FF7A9A"],
  },
  modern: {
    cal: "#818CF8", protein: "#34D399", carbs: "#22D3EE", fat: "#FBBF24", bad: "#FB7185",
    water: "#38BDF8", warn: "#FBBF24", idle: "#475569",
    track: "rgba(255,255,255,0.07)", tickOff: "rgba(255,255,255,0.22)", dimText: "#8D93A5", faint: "rgba(255,255,255,0.25)",
    grid: "rgba(255,255,255,0.06)", axis: "#8D93A5",
    tip: { fontSize: 12, borderRadius: 14, border: "1px solid #232739", background: "#11131A", color: "#ECEDF2" },
    cap: "round", glow: false, ringFade: 0.6,
    meal: { Breakfast: "#818CF8", Lunch: "#34D399", Dinner: "#22D3EE", Snack: "#FBBF24" },
    stages: ["#64748B", "#38BDF8", "#22D3EE", "#34D399", "#A3E635", "#FBBF24", "#FB923C", "#FB7185"],
  },
};
let TEAM = "Lakers";
let THEME = "glass";
let PRO = true;
let GRADE_CTX = { goal: "lose", targetCal: 2000 };   // set each render so badges can grade against your plan
let FOOD_RULES = "";   // allergies and diet, told to the AI on every request
let COURT = true;   // the hardwood basketball look + hoops language (default for everyone)
const H = (court, plain) => plain;   // plain words everywhere; the basketball is in the look, not the wording
const QTR = { Breakfast: "Q1", Lunch: "Q2", Dinner: "Q3", Snack: "OT" };
const C = new Proxy({}, { get: (_, k) => PALETTES[THEME][k] });
const MEAL_COLOR = new Proxy({}, { get: (_, k) => PALETTES[THEME].meal[k] });
const blankDay = () => ({ foods: [], steps: "", weight: "", tags: [], sleep: "", workouts: [], sessions: [] });
const guessMeal = () => { const h = new Date().getHours(); return h < 10 ? "Breakfast" : h < 15 ? "Lunch" : h < 21 ? "Dinner" : "Snack"; };
const reduced = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

async function foodApi(payload) {
  const r = await fetch("/api/food", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-access-code": ACCESS() },
    body: JSON.stringify(payload),
  });
  if (!r.ok) throw new Error(await r.text());
  return r.json();
}

async function askClaude(content, maxTokens = 2000) {
  const r = await fetch("/api/claude", {
    method: "POST", headers: { "Content-Type": "application/json", "x-access-code": ACCESS() },
    body: JSON.stringify({ max_tokens: maxTokens, messages: [{ role: "user", content: FOOD_RULES ? [{ type: "text", text: FOOD_RULES + " Follow these rules in every answer." }, ...(Array.isArray(content) ? content : [{ type: "text", text: String(content) }])] : content }] }),
  });
  if (!r.ok) throw new Error(await r.text());
  const j = await r.json();
  const txt = j.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  const clean = txt.replace(/```json|```/g, "").trim();
  try { return JSON.parse(clean); }
  catch {
    // Models sometimes wrap the JSON in a sentence. Take the outermost object.
    const i = clean.indexOf("{"), j = clean.lastIndexOf("}");
    if (i >= 0 && j > i) return JSON.parse(clean.slice(i, j + 1));
    throw new Error("The coach's answer came back garbled. Try again.");
  }
}

/* ---------- motion helpers ---------- */
function useCountUp(value, ms = 700) {
  const [v, setV] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    if (reduced()) { from.current = value; setV(value); return; }
    const a = from.current, b = value, t0 = performance.now();
    let raf;
    const step = (t) => {
      const p = Math.min(1, (t - t0) / ms);
      setV(a + (b - a) * (1 - Math.pow(1 - p, 3)));
      if (p < 1) raf = requestAnimationFrame(step); else from.current = b;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return v;
}

function Ring({ pct, color, size = 240, stroke = 16, ticks = [], children, glow = true }) {
  const r = (size - stroke) / 2 - 8;
  const circ = 2 * Math.PI * r;
  const p = Number.isFinite(pct) ? Math.max(0, Math.min(1, pct)) : 0;
  const gid = "rg" + String(color).replace(/[^a-zA-Z0-9]/g, "");
  return (
    <div className="ringwrap" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="ring">
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={C.ringFade} />
            <stop offset="100%" stopColor={color} />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={C.track} strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={`url(#${gid})`} strokeWidth={stroke}
          strokeLinecap={C.cap} strokeDasharray={circ} strokeDashoffset={circ * (1 - p)}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          style={{ transition: reduced() ? "none" : "stroke-dashoffset 900ms cubic-bezier(.22,1,.36,1)", filter: glow && C.glow ? `drop-shadow(0 0 10px ${color}88)` : "none" }} />
        {ticks.map((t, i) => {
          const a = (t.at * 2 * Math.PI) - Math.PI / 2;
          return <circle key={i} cx={size / 2 + Math.cos(a) * r} cy={size / 2 + Math.sin(a) * r} r={t.hit ? 3.5 : 2.5}
            fill={t.hit ? t.color : C.tickOff} />;
        })}
      </svg>
      {COURT && !PRO && (
        <svg className="ballseams" width={size * 0.6} height={size * 0.6} viewBox="0 0 100 100" aria-hidden="true">
          <g fill="none" stroke="currentColor" strokeWidth="1.6">
            <circle cx="50" cy="50" r="46" /><line x1="50" y1="4" x2="50" y2="96" /><line x1="4" y1="50" x2="96" y2="50" />
            <path d="M14 17 C34 34 34 66 14 83" /><path d="M86 17 C66 34 66 66 86 83" />
          </g>
        </svg>
      )}
      <div className="ringinner">{children}</div>
    </div>
  );
}

function Bar({ label, have, want, color }) {
  const shown = useCountUp(have);
  const met = have >= want;
  return (
    <div className="bar">
      <div className="row tiny"><span>{label}</span><span style={{ color: met ? color : C.dimText }}>{Math.round(shown)} / {want}g</span></div>
      <div className="track"><div style={{ width: `${Math.min(100, (have / want) * 100)}%`, background: color, boxShadow: `0 0 12px ${color}77` }} /></div>
    </div>
  );
}

/* ---------- app ---------- */
export default function CutLog() {
  const [data, setRawData] = useState(null);
  // Every edit you make stamps the log with the time, so sync can tell which copy is newer.
  // Loading from storage and merging from the server use setRawData, which doesn't stamp.
  const setData = useCallback((fn) => setRawData((d) => {
    const n = typeof fn === "function" ? fn(d) : fn;
    return n && n !== d ? { ...n, u: Date.now() } : n;
  }), []);
  const [locked, setLocked] = useState(null);
  const th = data?.theme === "retro" ? "court" : data?.theme;   // the old Desktop '95 look is gone; those logs land on hardwood
  PRO = !th || th === "pro" || th === "bloom";    // the default look: ESPN layout in NBA colors (Lavender shares the layout)
  COURT = th === "court";                          // basketball language (Court, Plays, box score) only on Hardwood
  THEME = th === "bloom" ? "bloom" : PRO ? "pro" : COURT ? "arena" : ["modern", "arena"].includes(th) ? th : "glass";
  TEAM = data?.team || "Lakers";
  FOOD_RULES = avoidNote(data?.profile);
  const [sync, setSync] = useState({ state: localStorage.getItem("cutlog:sync") ? "idle" : "off" });
  const dataRef = useRef(null);
  const syncBusy = useRef(false);
  const syncTimer = useRef(null);
  const didFirstSync = useRef(false);
  dataRef.current = data;

  const syncNow = useCallback(async () => {
    const code = localStorage.getItem("cutlog:sync");
    if (!code || syncBusy.current || !dataRef.current) return false;
    syncBusy.current = true;
    let worked = false;
    setSync((x) => ({ ...x, state: "syncing" }));
    try {
      const remote = (await syncApi({ op: "get", code })).data;
      // Merge against whatever is current at the moment React applies it, and hand back the
      // same object when nothing changed - that's what stops sync from looping on itself.
      if (remote) setRawData((cur) => { const m = mergeData(cur, remote); return JSON.stringify(m) === JSON.stringify(cur) ? cur : m; });
      await syncApi({ op: "put", code, data: remote ? mergeData(dataRef.current, remote) : dataRef.current });
      setSync({ state: "ok", at: Date.now() });
      worked = true;
    } catch (e) {
      setSync({ state: "error", at: Date.now(), err: String(e.message || e).slice(0, 160) });
    }
    syncBusy.current = false;
    return worked;
  }, []);

  const startSync = useCallback(async () => {
    const code = genCode();
    localStorage.setItem("cutlog:sync", code);
    setSync({ state: "idle" });
    await syncNow();
    return code;
  }, [syncNow]);

  const joinSync = useCallback(async (raw) => {
    const code = normCode(raw);
    if (!code) throw new Error("That code should be 16 letters and numbers.");
    const remote = (await syncApi({ op: "get", code })).data;
    if (!remote) throw new Error("No log found for that code. Check it on your other device.");
    localStorage.setItem("cutlog:sync", code);
    setRawData((cur) => mergeData(cur, remote));
    setSync({ state: "ok", at: Date.now() });
  }, []);

  const leaveSync = useCallback(() => {
    localStorage.removeItem("cutlog:sync");
    setSync({ state: "off" });
  }, []);

  // Name + 4-digit code. The account holds a normal sync code, so signing in is "join that sync log".
  const [acct, setAcct] = useState(readAcct);
  const [seeAll, setSeeAll] = useState(() => { try { return localStorage.getItem("cutlog:seeall") === "1"; } catch { return false; } });
  const [skipLogin, setSkipLogin] = useState(() => { try { return localStorage.getItem("cutlog:nologin") === "1"; } catch { return false; } });
  const finishLogin = useCallback(async (r, fresh, keep = true) => {
    const code = normCode(r.code);
    localStorage.setItem("cutlog:sync", code);
    // Not your own phone or computer? Not keeping it signed in means this device clears itself the next time it's opened.
    try { if (keep) localStorage.removeItem("cutlog:temp"); else { localStorage.setItem("cutlog:temp", "1"); sessionStorage.setItem("cutlog:alive", "1"); } } catch { /* fine */ }
    writeAcct(r); setAcct(readAcct());
    if (fresh) { setSync({ state: "idle" }); await syncNow(); return; }
    const remote = (await syncApi({ op: "get", code })).data;
    if (remote) setRawData((cur) => mergeData(cur, remote));
    setSync({ state: remote ? "ok" : "idle", at: Date.now() });
    if (!remote) await syncNow();
  }, [syncNow]);
  const signIn = useCallback(async (id, pin, keep) => finishLogin(await accountApi({ op: "login", id, pin }), false, keep), [finishLogin]);
  const createAccount = useCallback(async (name, pin, keep = true) => {
    const had = normCode(localStorage.getItem("cutlog:sync"));   // already syncing? keep that log and attach the name to it
    const r = await accountApi({ op: "create", name, pin, ...(had ? { code: had } : {}) });
    await finishLogin(r, true, keep);
  }, [finishLogin]);
  const signOut = useCallback(async () => {
    if (localStorage.getItem("cutlog:sync") && !(await syncNow())) throw new Error("Couldn't save your latest changes to the cloud, so nothing was cleared. Check your connection and try again.");
    try { Object.keys(localStorage).filter((k) => k.startsWith("cutlog:") && k !== "cutlog:code").forEach((k) => localStorage.removeItem(k)); } catch { /* fine */ }
    location.reload();
  }, [syncNow]);
  const [tempDevice, setTempDevice] = useState(() => { try { return localStorage.getItem("cutlog:temp") === "1"; } catch { return false; } });
  const keepDevice = useCallback(() => { try { localStorage.removeItem("cutlog:temp"); } catch { /* fine */ } setTempDevice(false); }, []);
  // A device that was signed in "just for now" signs itself out (after saving) when it's opened again later.
  const didTempCheck = useRef(false);
  useEffect(() => {
    if (!data || didTempCheck.current) return;
    didTempCheck.current = true;
    try {
      if (localStorage.getItem("cutlog:temp") === "1" && !sessionStorage.getItem("cutlog:alive")) signOut().catch(() => {});
      else if (localStorage.getItem("cutlog:temp") === "1") sessionStorage.setItem("cutlog:alive", "1");
    } catch { /* fine */ }
  }, [data, signOut]);

  // The strip above the app (phone status bar, page edges) matches the theme too
  useEffect(() => {
    const bg = (!data?.theme || data.theme === "pro") ? "#12151B" : data?.theme === "arena" ? "#05060A" : data?.theme === "modern" ? "#08090D" : (data.theme === "court" || data.theme === "retro") ? "#2A190C" : "#0A0E1F";
    document.body.style.background = bg;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", bg);
  }, [data?.theme, data?.team]);

  // First sync once the local copy has loaded
  useEffect(() => {
    if (data && !didFirstSync.current) { didFirstSync.current = true; syncNow(); }
  }, [data, syncNow]);

  // Pull when you come back to the app, and every few minutes while it's open
  useEffect(() => {
    const onVis = () => document.visibilityState === "visible" && syncNow();
    document.addEventListener("visibilitychange", onVis);
    const t = setInterval(() => document.visibilityState === "visible" && syncNow(), 180000);
    return () => { document.removeEventListener("visibilitychange", onVis); clearInterval(t); };
  }, [syncNow]);

  // Steps, sleep and workouts a watch or phone sent to the sync address. Pulled when you open the app and every few minutes.
  const pullWatch = useCallback(async () => {
    const code = localStorage.getItem("cutlog:sync");
    if (!code || !dataRef.current) return { ok: false, why: "Turn on sync first." };
    try {
      const r = await fetch("/api/health?days=10", { headers: { "x-sync-code": code } });
      if (!r.ok) { let why = ""; try { why = (await r.json()).error; } catch { /* plain text */ } return { ok: false, why: why || "The sync address didn't answer." }; }
      const { records } = await r.json();
      let counts = { steps: 0, sessions: 0, sleep: 0 };
      setData((d) => { if (!d) return d; const res = applyWatch(d.days, records, d.deleted || {}); counts = res; return res.changed ? { ...d, days: res.days, u: Date.now() } : d; });
      const info = { at: Date.now(), n: records.length };
      try { localStorage.setItem("cutlog:watch", JSON.stringify(info)); } catch { /* fine */ }
      window.dispatchEvent(new CustomEvent("cutlog:watch", { detail: info }));
      return { ok: true, n: records.length };
    } catch { return { ok: false, why: "Couldn't reach the sync address. Check your connection." }; }
  }, [setData]);
  useEffect(() => {
    if (!data) return;
    const go = () => document.visibilityState === "visible" && pullWatch();
    go();
    document.addEventListener("visibilitychange", go);
    const t = setInterval(go, 300000);
    return () => { document.removeEventListener("visibilitychange", go); clearInterval(t); };
  }, [!!data, pullWatch]);

  // Tell the alert server when you last logged, so reminders stay quiet if you already did
  const lastLog = useMemo(() => {
    let m = 0;
    for (const d of Object.values(data?.days || {})) for (const f of d.foods || []) if ((f.at || 0) > m) m = f.at;
    return m;
  }, [data?.days]);
  useEffect(() => {
    if (!lastLog || localStorage.getItem("cutlog:alerts") !== "1") return;
    pushApi({ op: "logged", deviceId: deviceId(), at: lastLog }).catch(() => {});
  }, [lastLog]);

  // Tell the alert server when a fast starts or ends on this device
  useEffect(() => {
    if (!data || localStorage.getItem("cutlog:alerts") !== "1") return;
    pushApi({ op: "fast", deviceId: deviceId(), start: data.fast?.start || null }).catch(() => {});
  }, [data?.fast?.start]);
  const [tab, setTab] = useState("now");
  const [logView, setLogView] = useState("mine");
  useEffect(() => { window.scrollTo?.(0, 0); }, [tab]);
  const openCrew = () => { setTab("team"); window.scrollTo?.(0, 0); };
  const [viewDay, setViewDay] = useState(dayKey());
  const [saveErr, setSaveErr] = useState(false);
  const first = useRef(true);

  useEffect(() => {
    (async () => {
      try { await groupsApi({ op: "ping" }); setLocked(false); }
      catch (e) { setLocked(/access code/i.test(String(e.message))); }
    })();
  }, []);

  useEffect(() => {
    (async () => {
      const empty = { profile: null, days: {}, favorites: [], fast: null, fasts: [], calib: [], list: [], labs: [], menus: {}, recipes: [], deleted: {} };
      try { setRawData({ ...empty, ...JSON.parse((await store.get(KEY)).value) }); }
      catch { setRawData(empty); }
    })();
  }, []);

  useEffect(() => {
    if (!data) return;
    if (first.current) { first.current = false; return; }
    (async () => {
      try { await store.set(KEY, JSON.stringify(data)); setSaveErr(false); } catch { setSaveErr(true); }
      if (localStorage.getItem("cutlog:sync")) {
        clearTimeout(syncTimer.current);
        syncTimer.current = setTimeout(syncNow, 1500);
      }
    })();
  }, [data]);

  const day = { ...blankDay(), ...(data?.days?.[viewDay] || {}) };
  // Once there are ~3 weeks of weigh-ins and logged days, your real results replace the formula.
  const adaptive = useMemo(() => (data?.profile ? estimateTdee(data.days, computeTargets(data.profile, []).tdee) : null), [data?.days, data?.profile]);
  const useAdaptive = data?.useAdaptive !== false && !!adaptive?.ready;
  const targets = useMemo(() => (data?.profile ? computeTargets(data.profile, day.tags, useAdaptive ? adaptive.tdee : null, !!data?.recovery?.on, sessionExtra(day.sessions, data.profile.weight, !!data?.recovery?.on)) : null),
    [data?.profile, day.tags, day.sessions, useAdaptive, adaptive, data?.recovery?.on]);
  // Publish what this person chose to share with each group: after a change, and every 5 minutes as a heartbeat.
  const todayKey = dayKey();
  const todayTags = data?.days?.[todayKey]?.tags;
  const todaySessions = data?.days?.[todayKey]?.sessions;
  const todayTargets = useMemo(() => (data?.profile ? computeTargets(data.profile, todayTags || [], useAdaptive ? adaptive.tdee : null, !!data?.recovery?.on, sessionExtra(todaySessions, data.profile.weight, !!data?.recovery?.on)) : null),
    [data?.profile, todayTags, todaySessions, useAdaptive, adaptive, data?.recovery?.on]);
  const usual = useMemo(() => {
    const n = new Map();
    Object.values(data?.days || {}).forEach((d) => (d.foods || []).forEach((f) => { if (f.baseName) n.set(f.baseName, (n.get(f.baseName) || 0) + 1); }));
    return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => FOODS.find((f) => f.n === k)).filter(Boolean).slice(0, 6);
  }, [data?.days]);
  USUAL_FOODS = usual;
  MEASURE = measureOf(data?.profile);
  GRADE_CTX = { goal: data?.profile ? goalOf(data.profile) : "lose", targetCal: todayTargets?.calories || 2000, labs: labFocus(data?.labs) };
  useEffect(() => {
    if (!data?.groups?.length || !todayTargets) return;
    const pub = () => (dataRef.current?.groups || []).forEach((g) => {
      if (g.lost) return;
      groupsApi({ op: "publish", groupId: g.id, memberId: g.memberId, token: g.token, status: buildStatus(dataRef.current, g.scopes, todayTargets) })
        .catch((e) => { if (/not in this group/i.test(String(e.message))) setRawData((d) => ({ ...d, groups: (d.groups || []).map((x) => (x.id === g.id ? { ...x, lost: true } : x)) })); });
    });
    const t = setTimeout(pub, 4000), hb = setInterval(pub, 300000);
    return () => { clearTimeout(t); clearInterval(hb); };
  }, [data?.groups, data?.fast, data?.fastingOn, data?.days?.[todayKey], data?.profile, data?.recovery, todayTargets]);

  // Everyone is on the one open team. Join it in the background as soon as there is a name, so people show up
  // for each other without anyone having to open the Team tab first. Leaving (or being removed) is respected.
  const joinedOpen = useRef(false);
  useEffect(() => {
    if (!data?.profile?.name || joinedOpen.current) return;
    if ((data.groups || []).some((g) => g.open)) return;
    try { if (localStorage.getItem("cutlog:teamleft") === "1") return; } catch { /* fine */ }
    joinedOpen.current = true;
    groupsApi({ op: "joinopen", member: data.profile.name }).then((r) => {
      setData((d) => ((d.groups || []).some((x) => x.open) ? d : { ...d, groups: [...(d.groups || []), { id: r.groupId, name: "Team", memberId: r.memberId, token: r.token, open: true,
        scopes: { fast: true, weight: false, cal: true, habits: true }, u: Date.now() }] }));
    }).catch(() => { joinedOpen.current = false; });
  }, [data?.profile?.name, data?.groups]);   // eslint-disable-line

  const updateDay = useCallback((k, fn) => setData((d) => ({ ...d, days: { ...d.days, [k]: { ...fn(d.days[k] || blankDay()), u: Date.now() } } })), [setData]);

  if (locked) return <Shell theme={THEME}><Gate onOk={() => setLocked(false)} /></Shell>;
  if (!data) return <Shell theme={THEME}><div className="glass pad center"><p className="dim">Waking up…</p></div></Shell>;
  if (!data.profile && !acct && !skipLogin && !localStorage.getItem("cutlog:sync")) return <Shell theme={THEME}>
    <LoginScreen onSignIn={signIn} onCreate={createAccount} onSkip={() => { try { localStorage.setItem("cutlog:nologin", "1"); } catch { /* fine */ } setSkipLogin(true); }} /></Shell>;
  if (!data.profile) return <Shell theme={THEME}>
    <FirstRun name={acct?.name || ""} extra={<JoinSync onJoin={joinSync} />}
      onSave={(profile, o) => { if (o?.openMeal) { try { localStorage.setItem("cutlog:openmeal", "1"); } catch { /* fine */ } }
        setData((d) => ({ ...d, profile, ...(o?.fasting ? { fastingOn: true, fastAck: Date.now() } : {}) })); }} /></Shell>;

  const everLogged = Object.values(data.days || {}).some((d) => (d.foods || []).length);
  const fresh = !everLogged && !seeAll;
  const TABS = [["now", H("Court", "Today"), COURT ? Dribbble : Timer], ["plan", H("Plays", "Meals"), ChefHat], ["out", "Eat out", Utensils], ["coach", "Coach", MessageCircle], ["team", "Team", Users], ["weight", "Stat Book", Scale], ["more", "More", MoreHorizontal], ["log", H("Scores", "History"), CalendarDays], ["setup", H("Locker", "Settings"), Cog]];

  return (
    <Shell theme={THEME} top={PRO ? <ProTop onSettings={() => setTab("setup")} settingsOn={tab === "setup"} /> : null}>
      {saveErr && <div className="glass pad alert">That change didn’t save. Back up from Setup before closing.</div>}
      <TabHeader tab={tab} title={tab === "log" ? "History and friends" : tab === "team" ? "Team progress" : (TABS.find((t) => t[0] === tab) || [])[1]} dayId={viewDay} setDayId={setViewDay} onSettings={() => setTab("setup")}
        sub={{ team: "See how everyone is doing", now: "Log food, water and workouts", plan: "Meal ideas, a weekly plan and a shopping list", out: "Best picks at restaurants and drive-thrus", coach: "Ask anything about your food", weight: "Track your weight and see your progress", log: "Your past days, your friends and your group", setup: "Your profile and options" }[tab]} />
      {(tab === "weight" || tab === "log") && <ProgressSwitch tab={tab} setTab={setTab} />}
      <PopHost />
      <div key={tab} className="fadein">
        {tab === "now" && <Now {...{ data, setData, dayId: viewDay, setDayId: setViewDay, day, targets, updateDay, openCrew, pullWatch, fresh, onSeeAll: () => { try { localStorage.setItem("cutlog:seeall", "1"); } catch { /* fine */ } setSeeAll(true); }, goTab: () => { try { localStorage.setItem("cutlog:setsec", "health"); } catch { /* fine */ } setTab("setup"); setTimeout(() => document.getElementById("fasting-panel")?.scrollIntoView({ behavior: "smooth", block: "start" }), 250); } }} />}
        {tab === "team" && <TeamTab data={data} setData={setData} />}
        {tab === "more" && <Now {...{ data, setData, dayId: viewDay, setDayId: setViewDay, day, targets, updateDay, openCrew, pullWatch, view: "more", go: setTab }} />}
        {tab === "out" && <RoadTab data={data} setData={setData} targets={targets} day={day} updateDay={updateDay} dayId={viewDay} setDayId={setViewDay} />}
        {tab === "plan" && <Plan data={data} setData={setData} targets={targets} day={day} updateDay={updateDay} dayId={viewDay} setDayId={setViewDay} goSettings={() => setTab("setup")} />}
        {tab === "weight" && <Weight data={data} setData={setData} targets={targets} updateDay={updateDay} />}
        {tab === "coach" && <Coach data={data} setData={setData} targets={targets} adaptive={adaptive} />}
        {tab === "log" && <LogTab view={logView} setView={setLogView} data={data} setData={setData} onPick={(k) => { setViewDay(k); setTab("now"); }} />}
        {tab === "setup" && <Settings data={data} setData={setData} onSave={(p) => setData((d) => ({ ...d, profile: p }))} adaptive={adaptive} useAdaptive={useAdaptive}
          sync={sync} syncNow={syncNow} startSync={startSync} joinSync={joinSync} leaveSync={leaveSync} pullWatch={pullWatch} acct={acct} setAcct={setAcct} createAccount={createAccount} signOut={signOut} tempDevice={tempDevice} keepDevice={keepDevice} />}
      </div>
      {!(fresh && tab === "now") && <nav className="dock">
        {TABS.filter((t) => t[0] !== "log" && t[0] !== "setup" && t[0] !== "weight").map(([id, label, Icon]) => (
          <button key={id} className={(["weight", "log", "setup"].includes(tab) ? "more" : tab) === id ? "dockbtn on" : "dockbtn"} onClick={() => setTab(id)}>
            <Icon size={23} strokeWidth={1.7} /><span>{label}</span>
          </button>
        ))}
        <TrayClock />
      </nav>}
    </Shell>
  );
}

function TrayClock() {
  const [t, setT] = useState(() => new Date());
  useEffect(() => { const i = setInterval(() => setT(new Date()), 20000); return () => clearInterval(i); }, []);
  return <span className="tray">{t.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>;
}

/* ---------- first run: one simple question per screen, big buttons, then straight to your first meal ---------- */
function FirstRun({ name, onSave, extra }) {
  const [p, setP] = useState({ ...BLANK_PROFILE, name: name || "", sex: "", goal: "", pace: 1 });
  const [i, setI] = useState(0);
  const [ack, setAck] = useState(false);
  const [fasting, setFasting] = useState(false);
  const [askFast, setAskFast] = useState(false);
  const set = (k, v) => setP((x) => ({ ...x, [k]: v }));
  const goal = p.goal || "lose";
  const ageOk = +p.age >= 13 && +p.age <= 100;
  const aboutOk = (p.sex === "male" || p.sex === "female") && ageOk && +p.heightIn >= 48 && +p.heightIn <= 90;
  const wtOk = +p.weight >= 80 && +p.weight <= 600 && (goal === "maintain" || (+p.goalWeight >= 80 && +p.goalWeight <= 600));
  const gate = fastGate({ age: p.age, weight: p.weight, heightIn: p.heightIn });
  const steps = ["hero", "goal", "about", "weight", "allergy", "eat", "macros", "measure", ...(aboutOk && wtOk && gate.ok ? ["fast"] : []), "plan"];
  const key = steps[Math.min(i, steps.length - 1)];
  const next = () => { setAskFast(false); setI((n) => n + 1); };
  const back = () => { setAskFast(false); setI((n) => Math.max(0, n - 1)); };
  const full = { ...p, goal, sex: p.sex || "male", goalWeight: goal === "maintain" ? p.weight : p.goalWeight, pace: goal === "maintain" ? 0 : goal === "gain" ? -0.5 : 1 };
  const pv = computeTargets({ ...full, weight: wtOk ? +full.weight : 180, goalWeight: wtOk ? +full.goalWeight : 160, age: ageOk ? +p.age : 30, heightIn: +p.heightIn || 69 }, []);
  const oz = Math.max(16, Math.min(300, waterPlan(full).oz));
  const finish = (openMeal) => onSave({ ...full, age: +p.age, heightIn: +p.heightIn, weight: +p.weight, goalWeight: +full.goalWeight, waterOz: oz, waterCustom: false, calAdjust: 0, proteinAdjust: 0, meals: 3,
    allergyNone: !(p.allergies || []).length, dislikesNone: true, trackMacros: p.trackMacros === true, measure: p.measure === "weigh" ? "weigh" : "serving" }, { openMeal, fasting });
  const ft = Math.floor(p.heightIn / 12), inch = p.heightIn % 12;
  const tog = (k) => setP((x) => ({ ...x, allergyNone: false, allergies: (x.allergies || []).includes(k) ? x.allergies.filter((y) => y !== k) : [...(x.allergies || []), k] }));
  const nq = steps.length - 2;   // questions between the hero and the plan
  const Q = ({ children, sub }) => <><h1 className="frq">{children}</h1>{sub && <p className="dim small" style={{ margin: 0 }}>{sub}</p>}</>;
  return (
    <div className="glass pad stack firstrun">
      {key !== "hero" && <>
        <div className="row"><GoBack small onClick={back} to="the last question" /><span className="dim small">{key === "plan" ? "Done" : `${i} of ${nq}`}</span></div>
        <div className="track"><div style={{ width: `${(i / (steps.length - 1)) * 100}%`, background: C.water }} /></div>
      </>}
      {key === "hero" && <>
        <h1 className="welcomehead">Let's set up your plan{name ? `, ${name}` : ""}.</h1>
        <p style={{ margin: 0 }}>{nq} quick questions. About a minute. Then you log your first meal.</p>
        <button className="btn solid wide big" onClick={next}>Start</button>
        <p className="dim tiny" style={{ margin: 0 }}>This app is not a doctor. If you're under 18, pregnant, or have a health condition, check with a parent or doctor before changing how you eat.</p>
        {extra}
      </>}
      {key === "goal" && <>
        <Q>What do you want to do?</Q>
        <div className="optlist">{[["lose", "Lose weight"], ["maintain", "Stay where I am"], ["gain", "Gain weight or build muscle"]].map(([k, l]) => (
          <button key={k} className={p.goal === k ? "bigopt on" : "bigopt"} onClick={() => { set("goal", k); next(); }}>{l}</button>))}</div>
      </>}
      {key === "about" && <>
        <Q sub="This sets your starting calories.">A little about you</Q>
        <div className="optlist" style={{ flexDirection: "row" }}>{["male", "female"].map((x) => (
          <button key={x} className={p.sex === x ? "bigopt on" : "bigopt"} style={{ flex: 1, textAlign: "center" }} onClick={() => set("sex", x)}>{x === "male" ? "Male" : "Female"}</button>))}</div>
        <div><label>How old are you?</label><input className="frin" type="number" inputMode="numeric" value={p.age} onChange={(e) => set("age", e.target.value)} /></div>
        {p.age !== "" && !ageOk && <p className="alert">Enter an age from 13 to 100.</p>}
        <div><label>How tall are you?</label><div className="row gap">
          <input className="frin" aria-label="Feet" type="number" inputMode="numeric" value={ft} onChange={(e) => set("heightIn", (+e.target.value) * 12 + inch)} /><span className="dim">ft</span>
          <input className="frin" aria-label="Inches" type="number" inputMode="numeric" value={inch} onChange={(e) => set("heightIn", ft * 12 + (+e.target.value))} /><span className="dim">in</span></div></div>
        <button className="btn solid wide big" disabled={!aboutOk} onClick={next}>Next</button>
      </>}
      {key === "weight" && <>
        <Q>What do you weigh now?</Q>
        <div className="row gap"><input className="frin" aria-label="Weight in pounds" type="number" inputMode="decimal" value={p.weight} onChange={(e) => set("weight", e.target.value)} /><span className="dim">lb</span></div>
        {goal !== "maintain" && <div><label>What weight do you want to reach?</label>
          <div className="row gap"><input className="frin" aria-label="Goal weight in pounds" type="number" inputMode="decimal" value={p.goalWeight} onChange={(e) => set("goalWeight", e.target.value)} /><span className="dim">lb</span></div></div>}
        {p.weight !== "" && !(+p.weight >= 80 && +p.weight <= 600) && <p className="alert">Weight should be 80 to 600 lb.</p>}
        <button className="btn solid wide big" disabled={!wtOk} onClick={next}>Next</button>
      </>}
      {key === "allergy" && <>
        <Q sub="Tap all that apply. Meal ideas will stay away from them.">Any food allergies?</Q>
        <div className="chips">
          {Object.entries(ALLERGENS).map(([k, a]) => <button key={k} className={(p.allergies || []).includes(k) ? "chip on big" : "chip big"} onClick={() => tog(k)}>{a.label}</button>)}</div>
        <button className="btn solid wide big" onClick={next}>{(p.allergies || []).length ? "Next" : "None, I'm fine"}</button>
      </>}
      {key === "eat" && <>
        <Q>Do you eat a special way?</Q>
        <div className="optlist">
          <button className={p.diet === "none" ? "bigopt on" : "bigopt"} onClick={() => { set("diet", "none"); next(); }}>No, I eat everything</button>
          {Object.entries(DIETS).map(([k, d]) => <button key={k} className={p.diet === k ? "bigopt on" : "bigopt"} onClick={() => { set("diet", k); next(); }}>{d.label}</button>)}</div>
      </>}
      {key === "macros" && <>
        <Q sub="Macros are protein, carbs and fat. Counting them gives you a daily goal for each one.">Do you want to count macros?</Q>
        <div className="optlist">
          <button className={p.trackMacros === true ? "bigopt on" : "bigopt"} onClick={() => { set("trackMacros", true); next(); }}>Yes, count protein, carbs and fat</button>
          <button className={p.trackMacros === false ? "bigopt on" : "bigopt"} onClick={() => { set("trackMacros", false); next(); }}>No, just calories and protein<small>Simpler. You can add macros later in Settings.</small></button>
          <button className="bigopt" onClick={() => { set("trackMacros", false); next(); }}>Not sure yet<small>We'll keep it simple. You can switch it on any time.</small></button>
        </div>
      </>}
      {key === "measure" && <>
        <Q sub="No scale is fine. We'll use normal serving sizes, like a cup of rice or a palm of chicken.">Do you weigh your food?</Q>
        <div className="optlist">
          <button className={p.measure === "weigh" ? "bigopt on" : "bigopt"} onClick={() => { set("measure", "weigh"); next(); }}>Yes, I use a food scale<small>You pick grams or ounces.</small></button>
          <button className={p.measure === "serving" ? "bigopt on" : "bigopt"} onClick={() => { set("measure", "serving"); next(); }}>No, I go by servings<small>You pick how many servings. Less exact, much easier.</small></button>
        </div>
      </>}
      {key === "fast" && <>
        <Q sub="Eating in a window of the day, like 8 hours. You can change this any time.">Want to try fasting?</Q>
        {!askFast ? <div className="optlist">
          <button className="bigopt" onClick={() => setAskFast(true)}>Yes, I want to try it</button>
          <button className="bigopt" onClick={() => { setFasting(false); next(); }}>Not now<small>You can turn it on later in Settings</small></button>
          <button className="bigopt" onClick={() => { setFasting(false); next(); }}>Not sure yet</button>
        </div> : <>
          <p className="small">Skip fasting if you are pregnant or nursing, have a history of disordered eating, take diabetes or blood-pressure medication, or have any condition where skipping meals is risky, unless your doctor says it's fine. Stop if you feel dizzy, faint, or unwell. Eating on a regular schedule is always a valid choice.</p>
          <label className="row small" style={{ gap: 8, justifyContent: "flex-start" }}><input type="checkbox" style={{ width: "auto" }} checked={ack} onChange={(e) => setAck(e.target.checked)} /> I've read this and fasting is okay for me</label>
          <button className="btn solid wide big" disabled={!ack} onClick={() => { setFasting(true); next(); }}>Turn on fasting</button>
          <button className="btn ghost wide" onClick={() => { setFasting(false); setAskFast(false); }}>Never mind</button></>}
      </>}
      {key === "plan" && <>
        <Q>Your daily plan</Q>
        {pv.minor
          ? <p className="cue">You're under 18, so we don't set a calorie cut. These numbers are the fuel your body needs to grow.</p>
          : <p style={{ margin: 0 }}>{goal === "maintain" ? "These keep your weight steady." : goal === "gain" ? "A small surplus so you gain slowly." : "A steady, safe deficit."} You can change them any time.</p>}
        <div className="quad">
          <div className="center"><div className="midnum" style={{ color: C.cal }}>{pv.base.toLocaleString()}</div><div className="dim small">calories a day</div></div>
          <div className="center"><div className="midnum" style={{ color: C.protein }}>{pv.protein}g</div><div className="dim small">protein a day</div></div>
        </div>
        {p.trackMacros === true && <div className="quad">
          <div className="center"><div className="midnum" style={{ color: C.carbs }}>{pv.carbs}g</div><div className="dim small">carbs a day</div></div>
          <div className="center"><div className="midnum" style={{ color: C.fat }}>{pv.fat}g</div><div className="dim small">fat a day</div></div>
        </div>}
        <p className="dim small center" style={{ margin: 0 }}>Water goal: {oz} oz a day{fasting ? ". Fasting tracker is on." : "."}</p>
        <button className="btn solid wide big" onClick={() => finish(true)}>Log my first meal</button>
        <button className="btn ghost wide" onClick={() => finish(false)}>Just show me Today</button>
      </>}
    </div>
  );
}

/* ---------- tap confirmation: a small "Logged" pop so you know it worked ---------- */
const pop = (item) => {
  try {
    const p = Math.round(+item?.protein || 0), c = Math.round(+item?.calories || 0);
    window.dispatchEvent(new CustomEvent("cutlog:pop", { detail: `Logged · +${p}g protein · ${c} cal` }));
    navigator.vibrate?.(15);
  } catch { /* fine */ }
};
function PopHost() {
  const [m, setM] = useState(null);
  useEffect(() => {
    let t;
    const on = (e) => { setM({ text: e.detail, id: Date.now() }); clearTimeout(t); t = setTimeout(() => setM(null), 1700); };
    window.addEventListener("cutlog:pop", on);
    return () => { window.removeEventListener("cutlog:pop", on); clearTimeout(t); };
  }, []);
  return m ? <div key={m.id} className="logpop" role="status"><span className="logcheck">✓</span> {m.text}</div> : null;
}

/* ---------- fast edits: forgot to start or stop? Fix the times. ---------- */
const MAX_FAST_H = 7 * 24;
// <input type="datetime-local"> speaks local time as "YYYY-MM-DDTHH:mm".
const toLocalInput = (ms) => { const d = new Date(ms), z = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`; };
const fromLocalInput = (str) => { const t = new Date(str).getTime(); return Number.isFinite(t) ? t : null; };
// An active fast's start can be moved earlier (forgot to tap Start) or a bit later, never into the future.
function checkFastStart(start, now = Date.now()) {
  if (!Number.isFinite(start)) return "Pick a date and time.";
  if (start > now + 60000) return "The start can't be in the future.";
  if (now - start > MAX_FAST_H * 36e5) return "That's more than 7 days ago. Pick a closer time.";
  return "";
}
// A finished fast: validates the times and builds the record. `prev` keeps the same id when editing.
function fastRecord(start, end, prev = null, now = Date.now()) {
  if (!Number.isFinite(start) || !Number.isFinite(end)) return { error: "Pick both times." };
  if (end > now + 60000) return { error: "The end can't be in the future." };
  if (end <= start) return { error: "The end has to be after the start." };
  if (end - start > MAX_FAST_H * 36e5) return { error: "That's longer than 7 days. Check the dates." };
  return { rec: { id: String(prev?.id ?? prev?.end ?? end), start, end, hours: +((end - start) / 36e5).toFixed(1), u: now } };
}
const saveFastIn = (fasts, rec, oldKey) => [rec, ...(fasts || []).filter((f) => String(f.id ?? f.end) !== String(oldKey ?? rec.id))].sort((x, y) => y.end - x.end).slice(0, 30);
/* ---------- fast edits end ---------- */

/* ---------- starting a fast: say what it is before the clock starts ---------- */
function FastStart({ data, onStart, onCancel, early }) {
  const crew = (data.groups || []).filter((g) => !g.lost && (g.scopes?.fast ?? DEFAULT_SCOPES.fast));
  const [ago, setAgo] = useState(0);   // hours since the last meal
  const [exact, setExact] = useState(early ? Date.now() - 10 * 36e5 : null);   // or an exact time
  const [picking, setPicking] = useState(!!early);
  const [step, setStep] = useState(1);   // 1 when did you last eat, 2 confirm
  const startMs = exact || Date.now() - ago * 36e5;
  return (
    <div className="steps fadein">
      {step === 1 && <div className="stepbox">
        <div className="steptitle"><span className="stepnum">1</span>{early ? "When did you stop eating?" : "When did you last eat?"}</div>
        <p className="small">{early ? <>The clock will count from that time and keep running, so you're current right away.</> : <>A fast means <strong>no food</strong> until you end it. Water is fine.</>}</p>
        {!picking && <div className="optlist">
          {[[0, "Just now"], [2, "2 hours ago"], [4, "4 hours ago"], [8, "8 hours ago"]].map(([v, l]) => (
            <button key={v} className="bigopt" onClick={() => { setExact(null); setAgo(v); setStep(2); }}>{l}</button>))}
          <button className="bigopt" onClick={() => { setExact(Date.now() - 36e5); setPicking(true); }}>Pick a time</button>
        </div>}
        {picking && <>
          <TimeField label="I stopped eating at" ms={exact || Date.now() - 36e5} onChange={setExact} max={Date.now()} />
          {exact && checkFastStart(exact) && <p className="alert">{checkFastStart(exact)}</p>}
          <div className="rowbtns">
            {!early && <GoBack onClick={() => { setPicking(false); setExact(null); }} to="the quick choices" />}
            <button className="btn solid wide" disabled={!exact || !!checkFastStart(exact)} onClick={() => setStep(2)}>Next</button>
          </div>
        </>}
        <button className="btn ghost wide" onClick={onCancel}>Not now</button>
      </div>}
      {step === 2 && <div className="stepbox">
        <div className="steptitle"><span className="stepnum">2</span>Ready to start?</div>
        <p className="small">Your fast starts counting from <strong>{fmtWhen(startMs)}</strong>.</p>
        <p className="small">{crew.length
          ? <>Your crew ({crew.map((g) => g.name).join(", ")}) will see that you're fasting and for how long. At 24 hours, and every 12 hours after, you'll be asked to confirm you're still going. Change this under Crew → sharing.</>
          : "Nobody else sees your fast. Sharing only happens if you join a crew and leave fasting switched on."}</p>
        <p className="dim tiny">Skip it if you're pregnant or nursing, have a history of disordered eating, take diabetes or blood-pressure medication, or just don't feel right. If you feel dizzy, faint or unwell, end it and eat. A longer fast never scores higher.</p>
        <div className="rowbtns">
          <GoBack onClick={() => setStep(1)} to="when you last ate" />
          <button className="btn solid wide" disabled={!!exact && !!checkFastStart(exact)} onClick={() => onStart(startMs)}>Start fast</button>
        </div>
      </div>}
    </div>
  );
}

function TimeField({ label, ms, onChange, min, max }) {
  return (
    <div><label>{label}</label>
      <input type="datetime-local" value={Number.isFinite(ms) ? toLocalInput(ms) : ""} min={min ? toLocalInput(min) : undefined} max={max ? toLocalInput(max) : undefined}
        onChange={(e) => onChange(fromLocalInput(e.target.value))} /></div>
  );
}
const fmtWhen = (ms) => new Date(ms).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

// Changing when the running fast began.
function FastStartEdit({ start, onSave, onCancel }) {
  const [v, setV] = useState(start);
  const err = checkFastStart(v);
  const nudge = (min) => setV((x) => (Number.isFinite(x) ? x + min * 6e4 : x));
  return (
    <div className="glass pad stack fadein">
      <h2>Change the start time</h2>
      <p className="dim small">Forgot to tap Start? Set the time you actually stopped eating.</p>
      <TimeField label="I started fasting at" ms={v} onChange={setV} max={Date.now()} />
      <div className="chips">{[[-60, "1h earlier"], [-30, "30m earlier"], [30, "30m later"]].map(([m, l]) => <button key={m} className="chip" onClick={() => nudge(m)}>{l}</button>)}</div>
      {!err && <p className="small">That makes it <strong>{((Date.now() - v) / 36e5).toFixed(1)} hours</strong> so far.</p>}
      {err && <p className="alert">{err}</p>}
      <div className="rowbtns">
        <button className="btn ghost wide" onClick={onCancel}>Cancel</button>
        <button className="btn solid wide" disabled={!!err} onClick={() => onSave(v)}>Save</button>
      </div>
    </div>
  );
}

// Ending the running fast: now, or the time you really stopped.
function FastEndEdit({ start, onSave, onCancel }) {
  const [end, setEnd] = useState(Date.now());
  const r = fastRecord(start, end);
  return (
    <div className="glass pad stack fadein">
      <h2>End your fast</h2>
      <p className="dim small">Forgot to stop it? Pick the time you really ate.</p>
      <div className="chips">{[[0, "Just now"], [30, "30 min ago"], [60, "1 hour ago"], [120, "2 hours ago"]].map(([m, l]) => <button key={m} className="chip" onClick={() => setEnd(Date.now() - m * 6e4)}>{l}</button>)}</div>
      <TimeField label="I ended my fast at" ms={end} onChange={setEnd} min={start} max={Date.now()} />
      {r.rec && <p className="small">Total fast: <strong>{r.rec.hours} hours</strong> ({fmtWhen(start)} to {fmtWhen(end)})</p>}
      {r.error && <p className="alert">{r.error}</p>}
      <div className="rowbtns">
        <button className="btn ghost wide" onClick={onCancel}>Keep fasting</button>
        <button className="btn solid wide" disabled={!r.rec} onClick={() => onSave(r.rec)}>Save fast</button>
      </div>
    </div>
  );
}

// The list of finished fasts, with edit, delete, and "add one I forgot".
function PastFasts({ data, setData }) {
  const fasts = data.fasts || [];
  const [editing, setEditing] = useState(null);   // fast key, or "new"
  const [s, setS] = useState(0), [e, setE] = useState(0);
  const [still, setStill] = useState(false);
  const open = (f) => {
    setStill(false);
    if (f) { setEditing(String(f.id ?? f.end)); setE(f.end); setS(f.start ?? f.end - (f.hours || 16) * 36e5); }
    else { setEditing("new"); setE(Date.now()); setS(Date.now() - 16 * 36e5); }
  };
  const prev = editing && editing !== "new" ? fasts.find((f) => String(f.id ?? f.end) === editing) : null;
  const r = fastRecord(s, e, prev);
  const save = () => {
    if (editing === "new" && still && !data.fast) {
      if (checkFastStart(s)) return;
      setData((d) => ({ ...d, fast: { start: s } })); setEditing(null); return;
    }
    if (!r.rec) return;
    setData((d) => ({ ...d, fasts: saveFastIn(d.fasts, editing === "new" ? { ...r.rec, id: crypto.randomUUID() } : r.rec, editing === "new" ? null : editing) }));
    setEditing(null);
  };
  const del = (f) => { if (!confirm("Delete this fast?")) return;
    const key = String(f.id ?? f.end);
    setData((d) => ({ ...d, deleted: tombstone(d, "fast:" + key), fasts: (d.fasts || []).filter((x) => String(x.id ?? x.end) !== key) })); setEditing(null); };
  return (
    <div className="glass">
      <div className="mealhead">Past fasts</div>
      {fasts.length === 0 && editing !== "new" && <p className="dim small pad">No finished fasts yet.</p>}
      {fasts.slice(0, 10).map((f) => {
        const key = String(f.id ?? f.end);
        return (
          <div key={key} className="dish">
            <div className="row gap"><div><div className="dishname">{f.hours} hours</div>
              <div className="dim tiny">{f.start ? `${fmtWhen(f.start)} to ${fmtWhen(f.end)}` : `Ended ${fmtWhen(f.end)}`}</div></div>
              <button className="chip" onClick={() => (editing === key ? setEditing(null) : open(f))}>{editing === key ? "Close" : "Edit"}</button></div>
            {editing === key && (
              <div className="stack fadein" style={{ marginTop: 8 }}>
                <TimeField label="Started" ms={s} onChange={setS} max={Date.now()} />
                <TimeField label="Ended" ms={e} onChange={setE} min={s} max={Date.now()} />
                {r.rec && <p className="small">Total: <strong>{r.rec.hours} hours</strong></p>}
                {r.error && <p className="alert">{r.error}</p>}
                <div className="rowbtns">
                  <button className="btn ghost" onClick={() => del(f)}>Delete</button>
                  <button className="btn solid wide" disabled={!r.rec} onClick={save}>Save</button>
                </div>
              </div>)}
          </div>);
      })}
      {editing === "new"
        ? (
          <div className="dish stack fadein">
            <div className="dishname">Add a fast I forgot to log</div>
            <TimeField label="Started" ms={s} onChange={setS} max={Date.now()} />
            {!data.fast && <label className="row small" style={{ gap: 8, justifyContent: "flex-start" }}><input type="checkbox" checked={still} onChange={(ev) => setStill(ev.target.checked)} /> I'm still fasting (keep the clock running)</label>}
            {!(still && !data.fast) && <TimeField label="Ended" ms={e} onChange={setE} min={s} max={Date.now()} />}
            {still && !data.fast
              ? (checkFastStart(s) ? <p className="alert">{checkFastStart(s)}</p> : <p className="small">The clock will show <strong>{((Date.now() - s) / 36e5).toFixed(1)} hours</strong> and keep going.</p>)
              : <>{r.rec && <p className="small">Total: <strong>{r.rec.hours} hours</strong></p>}{r.error && <p className="alert">{r.error}</p>}</>}
            <div className="rowbtns"><button className="btn ghost wide" onClick={() => setEditing(null)}>Cancel</button><button className="btn solid wide" disabled={still && !data.fast ? !!checkFastStart(s) : !r.rec} onClick={save}>{still && !data.fast ? "Start the clock" : "Save"}</button></div>
          </div>)
        : <div className="pad"><button className="btn ghost wide" onClick={() => open(null)}>+ Add a fast I forgot to log</button></div>}
    </div>
  );
}

/* ---------- now ---------- */
/* ---------- what to eat next: A-grade meals that fit the calories and protein you have left ---------- */
function QuickRecipe({ recipe }) {
  return (
    <div className="recipe fadein">
      <div className="small" style={{ fontWeight: 600 }}>What you need{recipe.servings > 1 ? ` (makes ${recipe.servings} servings)` : ""}</div>
      <ul>{recipe.ingredients.map((i, n) => <li key={n}>{i}</li>)}</ul>
      <div className="small" style={{ fontWeight: 600 }}>How to make it</div>
      <ol>{recipe.steps.map((st, n) => <li key={n}>{st}</li>)}</ol>
    </div>
  );
}

function NextUp({ data, left, proteinLeft, dayId, updateDay }) {
  const [slot, setSlot] = useState(guessMeal());
  const [added, setAdded] = useState({});
  const [openName, setOpenName] = useState(null);
  const tight = left < 120;
  const picks = useMemo(() => {
    const cap = tight ? 220 : left * 1.05;
    const pool = suggestMeals("", tight ? "Snack" : slot, tight ? Infinity : left, proteinLeft, 80, data.profile).filter((m) => m.calories <= cap);
    return pool.map((m) => ({ m, g: gradeFood(m, ingredientClass(m.name, () => false) ?? Math.min(2, guessClass(m.name)), { ...GRADE_CTX, names: m.name }) }))
      .sort((a, b) => b.g.score - a.g.score || Math.abs(a.m.protein - Math.min(proteinLeft, 50)) - Math.abs(b.m.protein - Math.min(proteinLeft, 50)))
      .slice(0, 3);
  }, [slot, Math.round(left / 25), Math.round(proteinLeft / 10), data.profile, data.labs]);
  const log = (m) => { updateDay(dayId, (d) => ({ ...d, foods: [...d.foods, { id: crypto.randomUUID(), meal: tight ? "Snack" : slot, at: stampFor(dayId), u: Date.now(), name: m.name, calories: Math.round(m.calories), protein: Math.round(m.protein), carbs: Math.round(m.carbs), fat: Math.round(m.fat) }] }));
    pop(m); setAdded((a) => ({ ...a, [m.name]: true })); };
  return (
    <div className="glass pad stack">
      <div className="row"><h2>What to eat next</h2><span className="dim tiny">{Math.max(0, Math.round(left)).toLocaleString()} cal · {Math.max(0, Math.round(proteinLeft))}g protein left</span></div>
      {(GRADE_CTX.labs?.heart || GRADE_CTX.labs?.sugar) && <p className="dim tiny">Picked with your lab results in mind.</p>}
      {tight ? <p className="small">{left <= 0 ? "You've used today's calories." : "Only a little room left today."} If you're still hungry, these are light and filling:</p>
        : <>
          <div className="chips" style={{ marginBottom: 0 }}>{MEALS.map((m) => <button key={m} className={slot === m ? "chip on" : "chip"} onClick={() => setSlot(m)}>{m}</button>)}</div>
          <p className="dim tiny">The healthiest meals (Tier 1, A grades) that fit what you have left. Tap a meal to see how to make it.</p></>}
      {picks.length === 0 && <p className="dim small">Nothing in the built-in list fits right now. Try the Meals tab and ask the coach.</p>}
      {picks.map(({ m }) => (
        <div key={m.name}>
        <div className="histcard">
          <div className="histinfo tapable" role="button" tabIndex={0} aria-expanded={openName === m.name} onClick={() => setOpenName(openName === m.name ? null : m.name)} onKeyDown={(e) => { if (e.key === "Enter") setOpenName(openName === m.name ? null : m.name); }}>
            <div className="histname">{m.name}{m.recipe && <span className="dim tiny"> {openName === m.name ? "▴" : "▾"} recipe</span>}</div>
            <div className="histmacros"><strong>{Math.round(m.calories)} cal</strong><span className="mP">P {Math.round(m.protein)}g</span><span className="mC">C {Math.round(m.carbs)}g</span><span className="mF">F {Math.round(m.fat)}g</span></div>
          </div>
          <GradeBadge food={m} />
          <button className="plusbtn" disabled={added[m.name]} aria-label={`Log ${m.name}`} onClick={() => log(m)}>{added[m.name] ? "✓" : "+"}</button>
        </div>
        {openName === m.name && m.recipe && <QuickRecipe recipe={m.recipe} />}
        </div>
      ))}
    </div>
  );
}

/* ---------- section banners: a clear break between fasting, food, water and activity ---------- */
function SectionBar({ title, sub, right, id }) {
  return (
    <div className="secbar" id={id} role="heading" aria-level="2">
      <div><div className="sectitle">{title}</div>{sub && <div className="secsub">{sub}</div>}</div>
      {right && <div className="secright mono">{right}</div>}
    </div>
  );
}

// A banner you can tap to fold away. Remembers open or closed on this device, so each person keeps the page the way they like it.
/* ---------- the "go back" button: always highlighted, always says where it goes ---------- */
function GoBack({ onClick, to, small }) {
  return <button type="button" className={small ? "goback small" : "goback"} onClick={onClick}><ChevronLeft size={20} /> (Go back{to ? ` to ${to}` : ""})</button>;
}
// A list of drop-downs where only one is open at a time. Pass open/setOpen to control it from outside.
const AccCtx = React.createContext(null);
function Accordion({ open, setOpen, children }) {
  const [own, setOwn] = useState(null);
  const v = setOpen ? { open, set: setOpen } : { open: own, set: setOwn };
  return <AccCtx.Provider value={v}>{children}</AccCtx.Provider>;
}
function Fold({ id, title, sub, right, defaultOpen = true, icon: Icon, children }) {
  const acc = React.useContext(AccCtx);
  const key = "cutlog:fold:" + id;
  const [openLocal, setOpenLocal] = useState(() => { try { const v = localStorage.getItem(key); return v === null ? defaultOpen : v === "1"; } catch { return defaultOpen; } });
  const open = acc ? acc.open === id : openLocal;
  const toggle = () => {
    if (acc) { acc.set(open ? null : id); return; }
    const n = !open; setOpenLocal(n); try { localStorage.setItem(key, n ? "1" : "0"); } catch { /* fine */ }
  };
  return (
    <section className={open ? "fold open" : "fold"}>
      <button type="button" className="secbar foldhead" aria-expanded={open} onClick={toggle}>
        <div className="foldt">{Icon && <Icon size={26} />}<div><div className="sectitle">{title}</div>{sub && <div className="secsub">{sub}</div>}</div></div>
        <div className="secright mono">{right ? `${right} ` : ""}<span className="chev" aria-hidden="true">{open ? "▴" : "▾"}</span>{!acc && <> <span className="foldhint">{open ? "Tap to close" : "Tap to open"}</span></>}</div>
      </button>
      {open && <div className="foldbody">{children}</div>}
    </section>
  );
}

// One plain sentence saying what to do right now.
function NextStep({ data, day, left, proteinLeft }) {
  const goal = data.profile?.waterOz || 100, water = +day.water || 0, n = day.foods.length;
  const hr = new Date().getHours();
  let head, body;
  if (!n) { head = hr < 11 ? "Log your breakfast" : "Log your first meal"; body = "Tap Eat a meal, pick the meal, add what you ate, then log it."; }
  else if (left < 0) { head = "You're over your budget today"; body = "No more food needed. Water and a walk are the best move. Tomorrow is a fresh start."; }
  else if (proteinLeft > 25 && left > 150) { head = `Get about ${Math.round(proteinLeft)}g more protein`; body = `You have ${Math.round(left).toLocaleString()} calories left. See What to eat next under More.`; }
  else if (water < goal * 0.5) { head = "Drink some water"; body = `You're at ${water} of ${goal} oz. Tap Drink water above and press a button.`; }
  else { head = "You're on track"; body = "Keep going. Log what you eat as you eat it."; }
  return (
    <div className="glass pad center nextstep"><div className="dim tiny" style={{ letterSpacing: ".1em", textTransform: "uppercase" }}>Your next step</div>
      <div className="midnum" style={{ margin: "4px 0" }}>{head}</div><p className="dim small">{body}</p></div>
  );
}

function Now({ data, setData, dayId, setDayId, day, targets, updateDay, openCrew, goTab, pullWatch, view = "home", go, fresh, onSeeAll }) {
  const home = view !== "more";
  const [panel, setPanel] = useState(() => { try { return home && localStorage.getItem("cutlog:openmeal") === "1" ? "meal" : null; } catch { return null; } });   // the one thing open on Today: meal, workout, fast or water
  useEffect(() => { try { localStorage.removeItem("cutlog:openmeal"); } catch { /* fine */ } }, []);
  const pick = (k) => setPanel((p) => (p === k ? null : k));
  const [moreOpen, setMoreOpen] = useState(null);
  const [watchInfo, setWatchInfo] = useState(() => { try { return JSON.parse(localStorage.getItem("cutlog:watch")) || null; } catch { return null; } });
  useEffect(() => { const on = (e) => setWatchInfo(e.detail); window.addEventListener("cutlog:watch", on); return () => window.removeEventListener("cutlog:watch", on); }, []);
  const watchOn = !!(watchInfo && watchInfo.n > 0) || Object.values(data.days || {}).some((d) => (d.sessions || []).some((x) => x.src === "watch"));
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const removeFood = (id) => setData((d) => ({ ...d, deleted: tombstone(d, "food:" + id),
    days: { ...d.days, [dayId]: { ...(d.days[dayId] || blankDay()), foods: (d.days[dayId]?.foods || []).filter((x) => x.id !== id), u: Date.now() } } }));
  const [showStages, setShowStages] = useState(false);
  const [confirmFast, setConfirmFast] = useState(false);
  const [editStart, setEditStart] = useState(false);
  const [endOpen, setEndOpen] = useState(false);
  const [showPast, setShowPast] = useState(false);
  const [now, setNow] = useState(Date.now());
  const fast = data.fast;
  const fastEnabled = fastingEnabled(data);
  const fastOn = fastEnabled && dayId === dayKey();   // the fasting clock belongs to today
  const isToday = dayId === dayKey();

  useEffect(() => {
    if (!fast) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [fast]);

  const t = day.foods.reduce((a, f) => ({ cal: a.cal + f.calories, p: a.p + f.protein, c: a.c + f.carbs, ft: a.ft + f.fat }), { cal: 0, p: 0, c: 0, ft: 0 });
  const left = targets.calories - t.cal;
  const shownLeft = useCountUp(Math.abs(left));
  const hours = fast ? (now - fast.start) / 36e5 : 0;
  const st = fast ? stageAt(hours) : null;
  const nx = fast ? nextStage(hours) : null;
  const proteinBonus = Math.max(0, targets.protein - computeTargets(data.profile, [], null, !!data.recovery?.on, { earned: 0, protein: 0 }).protein);
  const waterGoal = data.profile.waterOz || 100, waterHave = +day.water || 0;
  const fastTile = fastOn || (!fastEnabled && !fast && isToday && fastGate(data.profile).ok);
  const checkDue = fast && fastOn && (() => { const st0 = fastConfirmState(fast.start, fast.confirmedAt, now).state; return st0 === "due" || st0 === "unconfirmed"; })();
  const waterBox = (
    <div className="glass pad">
      <div className="row"><label style={{ margin: 0 }}>Water</label>
        <span className="mono" style={{ color: waterHave >= waterGoal ? C.water : undefined }}>{waterHave} / {waterGoal} oz</span></div>
      <div className="track"><div style={{ width: `${Math.min(100, (waterHave / waterGoal) * 100)}%`, background: C.water, boxShadow: `0 0 10px ${C.water}88` }} /></div>
      <div className="chips" style={{ marginTop: 10, marginBottom: 0 }}>
        {[8, 16, 24].map((n) => (
          <button key={n} className="chip" onClick={() => updateDay(dayId, (d) => ({ ...d, water: (+d.water || 0) + n }))}>+{n} oz</button>))}
        <button className="chip" disabled={!waterHave} onClick={() => updateDay(dayId, (d) => ({ ...d, water: Math.max(0, (+d.water || 0) - 8) }))}>−8</button>
      </div>
    </div>
  );

  if (home && fresh && isToday && !panel) return (
    <div className="glass pad center stack firsthero">
      <h1 className="welcomehead">{new Date().getHours() < 11 ? "Log your breakfast" : "Log your first meal"}</h1>
      <p style={{ margin: 0 }}>Tap the button, then tell us what you ate. It takes about 30 seconds.</p>
      <button className="btn solid wide big" onClick={() => setPanel("meal")}>Log my first meal</button>
      <button className="btn ghost wide" onClick={onSeeAll}>Skip, show me everything</button>
    </div>
  );

  return (
    <Accordion open={home ? panel : moreOpen} setOpen={home ? setPanel : setMoreOpen}>
      {!home && <>
        <p className="dim small" style={{ margin: "2px 2px 10px" }}>Pick what you want to look at.</p>
        <div className="morelinks">
          <button className="morebtn" onClick={() => go && go("weight")}><b>Stat Book</b><small>Weight and progress</small></button>
          <button className="morebtn" onClick={() => go && go("team")}><b>Team progress</b><small>See how everyone is doing</small></button>
          <button className="morebtn" onClick={() => go && go("log")}><b>History and friends</b><small>Past days and your group</small></button>
          <button className="morebtn" onClick={() => go && go("setup")}><b>Settings</b><small>Profile, account, watch, labs</small></button>
        </div>
      </>}
      {!home && isToday && !PRO && <Fold id="games" title="Games" sub="Today's games" defaultOpen={false}><GamesPanel /></Fold>}
      {!home && data.cycle?.on && data.cycle.start && data.profile?.sex === "female" && <Fold id="cycle" title="Cycle" sub="Where you are in your cycle" defaultOpen={false}><CycleCard cycle={data.cycle} dayId={dayId} /></Fold>}
      {home && <div className="glass pad">
        <div className="dials">
          <div className="dial">
            <Ring pct={t.cal / Math.max(1, targets.calories)} color={left < 0 ? C.bad : C.cal} size={156} stroke={14}>
              <div className="bignum dialnum" style={{ color: left < 0 ? C.bad : "#fff" }}>{Math.round(shownLeft).toLocaleString()}</div>
              <div className="dim tiny">{left < 0 ? "calories over" : "calories left today"}</div>
            </Ring>
            <div className="dim tiny dialsub">{t.cal.toLocaleString()} eaten · {targets.calories.toLocaleString()} budget{targets.earned ? ` +${targets.earned}` : ""}</div>
          </div>
          <div className="dial">
            {t.p >= targets.protein ? (
              <Ring pct={1} color="#22C55E" size={156} stroke={14}>
                <div className="bignum dialnum" style={{ color: "#22C55E" }}>✓</div>
                <div className="tiny" style={{ color: "#22C55E" }}>Protein goal hit</div>
              </Ring>
            ) : (
              <Ring pct={t.p / Math.max(1, targets.protein)} color={C.protein} size={156} stroke={14}>
                <div className="bignum dialnum">{Math.round(targets.protein - t.p)}g</div>
                <div className="dim tiny">protein left</div>
              </Ring>
            )}
            <div className="dim tiny dialsub">{Math.round(t.p)} of {targets.protein}g protein</div>
          </div>
        </div>
        <div className="bars">
          {data.profile?.trackMacros === true && <><Bar label="Carbs" have={t.c} want={targets.carbs} color={C.carbs} /><Bar label="Fat" have={t.ft} want={targets.fat} color={C.fat} /></>}
        </div>
      </div>}

      {home && fastTile && fastOn && fast && <button type="button" className="fastclock" onClick={() => setPanel("fast")}><Timer size={22} /> Fasting {fmtHM(now - fast.start)}{st?.name ? ` · ${st.name}` : ""}{checkDue ? " · check in" : ""}</button>}
      {home && <>
      <div className="actq">What do you want to do?</div>
      <Fold id="meal" title="Eat a meal" sub="Log what you ate" icon={Plus} defaultOpen={false}>
      <LogMeal data={data} setData={setData} dayId={dayId} budget={targets.calories} budgetLeft={left} onDone={() => setPanel(null)}
        commit={(items, grade) => {
          // A shared mealId groups these items so a grade (if any) can attach to the right ones,
          // even for a one-item "meal" — grading a single food should still show its verdict.
          const mealId = crypto.randomUUID();
          updateDay(dayId, (d) => ({ ...d, foods: [...d.foods, ...items.map((i) => ({ at: stampFor(dayId), ...i, mealId, u: Date.now() }))],
            grades: grade ? { ...(d.grades || {}), [mealId]: { ...grade, at: Date.now() } } : d.grades }));
          if (items.some((i) => i.prepId)) setData((d) => ({ ...d, preps: countEaten(d.preps || [], items) }));
          pop({ calories: items.reduce((a, f) => a + (+f.calories || 0), 0), protein: items.reduce((a, f) => a + (+f.protein || 0), 0) });
        }} />
      </Fold>
      <Fold id="workout" title="Log a workout" sub={(day.sessions || []).length || (day.lifts || []).length ? "Logged today" : "Lifting, cardio, sports"} icon={Dumbbell} defaultOpen={false}>
      <div className="stack fadein">
        <QuickWorkout day={day} dayId={dayId} updateDay={updateDay} setData={setData} days={data.days} onDone={() => setPanel(null)} />
      </div>
      </Fold>
      {fastTile && <Fold id="fast" title="Fasting" sub={fast && fastOn ? (checkDue ? "Check in" : `${fmtHM(now - fast.start)} · ${st?.name || ""}`) : "Go without food for a set time. Optional."} icon={Timer} defaultOpen={false}>
      <div className="fadein">
      {fastOn && fast && (() => {
        const cs = fastConfirmState(fast.start, fast.confirmedAt, now);
        if (cs.state !== "due" && cs.state !== "unconfirmed") return null;
        const inGroup = (data.groups || []).some((g) => !g.lost);
        return (
          <div className="glass pad stack">
            <h2>Check-in</h2>
            <p className="small">{Math.floor(hours)} hours in. Still fasting, and feeling okay? {cs.state === "unconfirmed" && inGroup ? "Your group can see you haven't confirmed." : ""}</p>
            <div className="rowbtns">
              <button className="btn solid" onClick={() => setData((d) => ({ ...d, fast: { ...d.fast, confirmedAt: Date.now() } }))}>Still fasting</button>
              <button className="btn ghost" onClick={() => setEndOpen(true)}>End fast</button>
            </div>
            <p className="dim tiny">If you feel dizzy, faint or unwell, break it and eat.</p>
          </div>
        );
      })()}
      {!fastEnabled && !fast && isToday && fastGate(data.profile).ok && (
        <div className="glass pad stack">
          <strong>Planning to fast?</strong>
          <p className="dim small">Fasting is off. Press here to turn on the fasting tracker. You'll see what it is first, then you can start the clock any time.</p>
          <button className="btn ghost wide" onClick={goTab}>Set up fasting</button>
        </div>
      )}
      {!fastOn ? null : fast && endOpen ? (
        <FastEndEdit start={fast.start} onCancel={() => setEndOpen(false)}
          onSave={(rec) => { setData((d) => ({ ...d, fast: null, fasts: saveFastIn(d.fasts, rec, null) })); setEndOpen(false); }} />
      ) : fast && editStart ? (
        <FastStartEdit start={fast.start} onCancel={() => setEditStart(false)}
          onSave={(v) => { setData((d) => ({ ...d, fast: { ...d.fast, start: v } })); setEditStart(false); }} />
      ) : fast ? (
        <div className="glass hero">
          <Ring pct={Math.min(1, hours / 24)} color={st.hue}
            ticks={STAGES.filter((sg) => sg.at <= 24).map((sg) => ({ at: sg.at / 24, hit: hours >= sg.at, color: sg.hue }))}>
            <div className="mono huge">{clock(now - fast.start)}</div>
            <div className="stagename" style={{ color: st.hue }}>{st.name}</div>
            <div className="dim tiny">{nx ? `${nx.name} in ${(nx.at - hours).toFixed(1)}h` : "deep fast"}</div>
          </Ring>
          <p className="dim tiny center">Started {fmtWhen(fast.start)}</p>
          <p className="stagebody">{st.body}</p>
          {STAGE_DETAIL[st.at] && <p className="dim small" style={{ marginTop: 6 }}><b>Inside your body:</b> {STAGE_DETAIL[st.at].inside}</p>}
          {(() => { const c = fastCaution(hours, { trained: day.tags.some((x) => x === "lift" || x === "ball"), recovering: !!day.rest || !!data.recovery?.on }); return c ? <p className={c.level === "note" ? "cue" : "alert"}>{c.text}</p> : null; })()}
          <p className="center" style={{ margin: "4px 0 0" }}><strong>{Math.floor(hours)} hours {Math.floor((hours % 1) * 60)} min</strong> fasted</p>
          <button className="btn solid wide big" onClick={() => setEndOpen(true)}>End fast</button>
          <div className="rowbtns">
            <button className="btn ghost wide" onClick={() => setEditStart(true)}>Edit start time</button>
            <button className="btn ghost wide" onClick={() => setShowStages(!showStages)}>{showStages ? "Hide stages" : "All stages"}</button>
          </div>
          <button className="btn ghost wide" onClick={() => { if (window.confirm("Delete this fast without saving it? It won't be added to your past fasts.")) setData((d) => ({ ...d, fast: null })); }}>Delete this fast (don't save it)</button>
        </div>
      ) : confirmFast ? (
        <FastStart data={data} early={confirmFast === "early"} onCancel={() => setConfirmFast(false)}
          onStart={(start) => { setData((d) => ({ ...d, fast: { start } })); setConfirmFast(false); }} />
      ) : (
        <div className="glass hero">
          <Ring pct={0} color={C.idle} glow={false}>
            <div className="mono huge dim">0:00:00</div>
            <div className="dim tiny">{H("shot clock off", "not fasting")}</div>
          </Ring>
          <button className="btn solid wide big" onClick={() => setConfirmFast(true)}>{H("Start the clock", "Start fasting")}</button>
          <p className="dim tiny center">Starting a fast means no food until you end it. You'll see what it involves first.</p>
          {(data.fasts || [])[0] && <p className="dim tiny center">{H("Last game", "Last fast")}: {data.fasts[0].hours}h</p>}
          <button className="btn ghost wide" onClick={() => setConfirmFast("early")}>I forgot to press start. Start it from earlier</button>
          <button className="chip" onClick={() => setShowPast(!showPast)}>{showPast ? "Hide past fasts" : "Edit or add a finished fast"}</button>
        </div>
      )}
      {fastOn && !fast && showPast && <PastFasts data={data} setData={setData} />}

      {showStages && (
        <div className="glass fadein">
          {STAGES.map((s) => (
            <div key={s.at} className={st && s.at === st.at ? "stagerow on" : "stagerow"}>
              <span className="mono hr" style={{ color: hours >= s.at && fast ? s.hue : undefined }}>{s.at}h</span>
              <div><div className="sname">{s.name}</div><div className="dim tiny">{s.body}</div>
                {STAGE_DETAIL[s.at] && <div className="stageinside"><div className="tiny"><b>Inside your body:</b> {STAGE_DETAIL[s.at].inside}</div><div className="tiny" style={{ marginTop: 4 }}><b>What you may feel:</b> {STAGE_DETAIL[s.at].feel}</div></div>}{s.caution && <div className="tiny" style={{ color: "#FB923C", marginTop: 3 }}>Past what this app recommends. Talk to a doctor first.</div>}</div>
            </div>
          ))}
          <p className="dim tiny pad">Rough averages. Your own switchover depends on your last meal, your training, and how depleted you already were. Timing is based on standard human physiology and varies a lot. After 24 hours the extra benefit is small and the risks grow, so breaking the fast on plan is the win.</p>
        </div>
      )}
      </div>
      </Fold>}
      <Fold id="water" title="Drink water" sub={`${waterHave} of ${waterGoal} oz`} icon={Droplets} defaultOpen={false}>
      <div className="fadein">{waterBox}</div>
      </Fold>
      <Fold id="prep" title="Meal prep" sub={(data.preps || []).length ? `${(data.preps || []).reduce((a, p) => a + servingsLeft(p), 0)} servings ready` : "Plan a batch and split it into servings"} icon={ChefHat} defaultOpen={false}>
      <PrepPanel data={data} setData={setData} dayId={dayId} updateDay={updateDay} onDone={() => setPanel(null)} />
      </Fold>
      <Fold id="agent" title="Check my day" sub="Checks your protein, carbs and fat and suggests what to eat next" icon={Bot} defaultOpen={false}>
      <AgentPanel data={data} setData={setData} day={day} dayId={dayId} targets={targets} left={left} removeFood={removeFood} updateDay={updateDay} onDone={() => setPanel(null)} />
      </Fold>
      </>}

      {!home && <>
      <Fold id="numbers" title="Today's numbers" sub="Carbs, fat and the full breakdown" defaultOpen={false}>
        <div className="glass pad"><div className="bars">
          <Bar label="Protein" have={t.p} want={targets.protein} color={C.protein} />
          <Bar label="Carbs" have={t.c} want={targets.carbs} color={C.carbs} />
          <Bar label="Fat" have={t.ft} want={targets.fat} color={C.fat} />
        </div></div>
      </Fold>
      <Fold id="tip" title="What today's activity means" sub="How your movement affects eating" defaultOpen={false}><ActivityTipCard day={day} data={data} targets={targets} /></Fold>
      {isToday && <Fold id="nextup" title="What to eat next" sub="Ideas that fit what you have left" defaultOpen={false}><NextUp data={data} left={left} proteinLeft={targets.protein - t.p} dayId={dayId} updateDay={updateDay} /></Fold>}
      </>}

      {!home && (() => {
        const ts = day.foods.map((f) => f.at).filter(Boolean);
        if (ts.length < 2) return null;
        const a = Math.min(...ts), b = Math.max(...ts), mins = (b - a) / 60000;
        if (mins < 5) return null;
        return <p className="dim tiny center" style={{ marginBottom: 8 }}>Eating window {prettyTime(a)} – {prettyTime(b)} · {Math.floor(mins / 60)}h {Math.round(mins % 60)}m</p>;
      })()}

      {home && <Fold id="meals2" title="What you've eaten" sub="Tap to see or fix what you logged" defaultOpen={false} right={`${day.foods.length} item${day.foods.length === 1 ? "" : "s"}`}>
      <div className="glass">
        {day.foods.length === 0 ? <p className="dim center pad">{H("Empty box score. Get on the board.", "Nothing logged yet. Tap Eat a meal above to start.")}</p> :
          MEALS.filter((m) => day.foods.some((f) => f.meal === m)).map((m) => (
            <div key={m}>
              <div className="mealhead"><span className="dot" style={{ background: MEAL_COLOR[m], boxShadow: `0 0 8px ${MEAL_COLOR[m]}` }} />{m}
                <span className="right dim"><GradeBadge items={day.foods.filter((f) => f.meal === m)} share={m === "Snack" ? 0.15 : 0.4} /> {day.foods.filter((f) => f.meal === m).reduce((a, f) => a + f.calories, 0)}</span></div>
              {(() => { const rows = day.foods.slice().sort((a, b) => (a.at || 0) - (b.at || 0)).filter((f) => f.meal === m);
                return rows.map((f, i) => {
                  const grade = f.mealId && day.grades?.[f.mealId] && rows[i + 1]?.mealId !== f.mealId ? day.grades[f.mealId] : null;
                  return (
                <React.Fragment key={f.id}>
                <div className="fooditem">
                  <div className="tapable" onClick={() => setEditing(editing === f.id ? null : f.id)}>
                    <div>{f.name}</div>
                    <div className="dim tiny timerow">
                      <input className="timeinput" type="time" value={tsToHHMM(f.at)} onClick={(e) => e.stopPropagation()}
                        onChange={(e) => updateDay(dayId, (d) => ({ ...d, foods: d.foods.map((x) => x.id === f.id ? { ...x, at: hhmmToTs(dayId, e.target.value), u: Date.now() } : x) }))} />
                      <span>{Math.round(f.protein)}p · {Math.round(f.carbs)}c · {Math.round(f.fat)}f</span>
                    </div>
                  </div>
                  <div className="fright">
                    <GradeBadge food={f} /><span className="mono">{f.calories}</span>
                    <button className="icon" title="Save as favorite" onClick={() => setData((d) => ({ ...d, favorites: [{ name: f.name, calories: f.calories, protein: f.protein, carbs: f.carbs, fat: f.fat, per: f.per, qty: f.qty, unit: f.unit, baseName: f.baseName, raw: f.raw, u: Date.now() }, ...d.favorites.filter((x) => x.name !== f.name)].slice(0, 40) }))}><Star size={15} /></button>
                    <button className="icon" title="Remove" onClick={() => removeFood(f.id)}><X size={15} /></button>
                  </div>
                </div>
                {editing === f.id && <EditFood food={f} onClose={() => setEditing(null)}
                  onDelete={() => { removeFood(f.id); setEditing(null); }}
                  onSave={(nf) => { updateDay(dayId, (d) => ({ ...d, foods: d.foods.map((x) => x.id === f.id ? { ...nf, u: Date.now() } : x) })); setEditing(null); }} />}
                <TierBox grade={grade} />
                </React.Fragment>
                  );
                }); })()}
            </div>
          ))}
      </div>
      </Fold>}

      {!home && data.favorites.length > 0 && (
        <Fold id="favs" title="My favorites" sub="Tap one to add it to today" defaultOpen={false}>
        <div className="chips">
          {data.favorites.map((f) => (
            <button key={f.name} className="chip"
              onClick={() => updateDay(dayId, (d) => ({ ...d, foods: [...d.foods, { ...f, id: crypto.randomUUID(), meal: guessMeal(), at: stampFor(dayId), u: Date.now() }] }))}
              onContextMenu={(e) => { e.preventDefault(); setData((d) => ({ ...d, deleted: tombstone(d, "fav:" + f.name), favorites: d.favorites.filter((x) => x.name !== f.name) })); }}>
              {f.name} <span className="dim">{f.calories}</span>
            </button>
          ))}
        </div>
        </Fold>
      )}


      {!home && <Fold id="activity" title="Activity and daily check" sub="Workouts, lifts, steps, sleep and your score" defaultOpen={false} right={day.steps ? `${Number(day.steps).toLocaleString()} steps` : ""}>
      <div className="glass pad">
        <WorkoutLog day={day} dayId={dayId} updateDay={updateDay} setData={setData} weight={data.profile.weight} recovering={!!data.recovery?.on} proteinBonus={proteinBonus} />
        <div className="chips">
          <button className={day.rest === "rest" ? "chip on" : "chip"} onClick={() => updateDay(dayId, (d) => ({ ...d, rest: d.rest === "rest" ? "" : "rest" }))}>{H("Timeout", "Rest day")}</button>
          <button className={data.recovery?.on ? "chip on" : "chip"} onClick={() => setData((d) => ({ ...d, recovery: d.recovery?.on ? { on: false, u: Date.now() } : { on: true, since: dayId, u: Date.now() } }))}>{H("Injury report", "Hurt / recovering")}</button>
        </div>
        {data.recovery?.on && <p className="cue">{H("Injury report: you're on the bench, not out of the season.", "")} Recovery mode is on. No activity calories get earned, protein stays high to help healing, and your step goal is halved. A rest day, stretching, or an easy walk still counts toward your score. Nothing is penalized. See a professional if it doesn't improve.</p>}
        <p className="dim tiny">{(day.sessions || []).length || day.tags.length ? `Today's protein target ${targets.protein}g and ${targets.earned} extra calories earned. Use the extra calories sparingly, they are the easiest place to overshoot.` : "Add a workout and the app adds protein and a few calories back to today's targets."}</p>
        {fast && day.tags.some((x) => x === "lift" || x === "ball") && (
          <p className="cue">Trained fasted. Get protein in within two hours of breaking this — that decides whether what comes off is fat or muscle.</p>
        )}
        {fast && hours >= 16 && <p className="cue">Past 16h on water, headaches and cramps are sodium. A pinch of salt handles it.</p>}
        {fast && targets.protein - t.p > 0 && <p className="cue">{Math.round(targets.protein - t.p)}g of protein still to go. Front-load it when you break.</p>}
      </div>

      <LiftLog {...{ data, setData, dayId, day, updateDay }} />

      <ScoreCard {...{ data, dayId, day, targets, updateDay }} />

      <div className="glass pad">
        <div className="row"><label>Steps</label>
          <input className="mini" type="number" inputMode="numeric" placeholder="—" value={day.steps}
            onChange={(e) => updateDay(dayId, (d) => ({ ...d, steps: e.target.value }))} /></div>
        <div className="row"><label>Sleep (h)</label>
          <input className="mini" type="number" step="0.1" inputMode="decimal" placeholder="—" value={day.sleep || ""}
            onChange={(e) => updateDay(dayId, (d) => ({ ...d, sleep: e.target.value }))} /></div>
        {(day.workouts || []).map((w, i) => <div key={i} className="dim tiny">{w.name} · {Math.round(w.minutes)} min</div>)}
        {day.sleep && +day.sleep < 6 && <p className="cue">Under six hours. Short sleep pushes appetite up hard — if today is a fight, that's why, not willpower.</p>}
      </div>
      </Fold>}
      {!home && watchOn && <Fold id="watch" title="Your watch" sub="Steps, sleep and workouts it sent" defaultOpen={false} right={day.steps ? `${Number(day.steps).toLocaleString()} steps` : ""}>
        <WatchCard day={day} pullWatch={pullWatch} />
      </Fold>}
    </Accordion>
  );
}


// What today's movement means for eating. Information only: it never changes your budget on its own.
function ActivityTipCard({ day, data, targets }) {
  const tip = activityTip({ steps: day.steps, sessions: day.sessions, weightLb: data.profile.weight, activity: data.profile.activity, recovering: !!data.recovery?.on });
  if (!tip.has) return null;
  return (
    <div className="glass pad stack">
      <h2>Your activity today</h2>
      {tip.workouts.length > 0 && <p className="small"><b>{tip.workouts.join(" and ")}.</b> {tip.recovering ? "Recovery mode is on, so no activity calories or protein are added."
        : <>Already in your budget: <b>+{tip.inBudgetCal} cal</b>{tip.inBudgetProtein ? <> and <b>+{tip.inBudgetProtein}g protein</b></> : null}. That's about half of what the workout burned.</>}</p>}
      {tip.steps > 0 && <p className="small"><b>{tip.steps.toLocaleString()} steps.</b> {tip.extraSteps
        ? <>About {tip.extraSteps.toLocaleString()} more than usual for your activity level.{tip.stepCal ? <> If you're hungry, you could eat around <b>{tip.stepCal} more cal</b>. That is not added to your budget.</> : null}</>
        : "That's in line with what your budget already expects, so nothing extra to eat for it."}</p>}
      <p className="small">Protein target today: <b>{targets.protein}g</b>.{tip.inBudgetProtein ? ` That includes +${tip.inBudgetProtein}g for training.` : ""}</p>
      <p className="dim tiny">Information only. This card doesn't change your numbers. Estimates vary a lot from person to person.</p>
    </div>
  );
}

function WatchCard({ day, pullWatch }) {
  const [info, setInfo] = useState(() => { try { return JSON.parse(localStorage.getItem("cutlog:watch")) || null; } catch { return null; } });
  const [busy, setBusy] = useState(false);
  useEffect(() => { const on = (e) => setInfo(e.detail); window.addEventListener("cutlog:watch", on); return () => window.removeEventListener("cutlog:watch", on); }, []);
  const ws = (day.sessions || []).filter((x) => x.src === "watch");
  const at = info?.at ? new Date(info.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "";
  return (
    <div className="glass pad stack">
      <div className="quad">
        <div><div className="midnum">{day.steps ? Number(day.steps).toLocaleString() : "—"}</div><div className="dim tiny">Steps</div></div>
        <div><div className="midnum">{day.sleep ? `${day.sleep}h` : "—"}</div><div className="dim tiny">Sleep</div></div>
        <div><div className="midnum">{ws.length}</div><div className="dim tiny">Workouts</div></div>
      </div>
      {ws.map((x) => <div key={x.id} className="row small"><span>{describeSession(x)}</span><span className="dim">{Math.round(x.min)} min</span></div>)}
      <div className="row"><span className="dim tiny">{at ? `Last checked ${at}` : "Not checked yet"}</span>
        <button className="chip" disabled={busy} onClick={async () => { setBusy(true); await pullWatch?.(); setBusy(false); }}>{busy ? "Checking…" : "Check now"}</button></div>
    </div>
  );
}

function ScoreCard({ data, dayId, day, targets, updateDay }) {
  const prof = { ...data.profile, recovering: !!data.recovery?.on };
  const sc = dayScore(day, targets, prof);
  const hasGroup = !!(data.groups && data.groups.length);
  const week = weekOnTrack(data.days, dayId, () => targets, prof);
  const pct = sc.total;
  return (
    <div className="glass pad stack">
      <div className="row">
        <label style={{ margin: 0 }}>{H("Box score", "Today's score")}</label>
        <span className="mono"><strong style={{ fontSize: 20 }}>{pct}</strong><span className="dim">{H(" PTS", " / 100")}</span></span>
      </div>
      <div className="track"><div style={{ width: `${pct}%`, background: pct >= ON_TRACK ? C.water : C.accent || C.water }} /></div>
      {COURT ? (
        <div className="wlstrip">
          {weekRecord(data.days, dayId, () => targets, prof).map((w, i) => <span key={i} className={w === true ? "wl w" : w === false ? "wl l" : "wl n"}>{w === true ? "W" : w === false ? "L" : "–"}</span>)}
          <span className="dim tiny" style={{ marginLeft: 8 }}>Last 7: {week}-{weekRecord(data.days, dayId, () => targets, prof).filter((x) => x === false).length}. A win is 70+ points. Points reward habits, never eating less.</span>
        </div>
      ) : <p className="dim tiny">{week} of the last 7 days on track (70+). Points reward habits, never eating less.</p>}
      {sc.parts.map((p) => (
        <div key={p.key} className="row small scorerow" style={{ opacity: p.done ? 1 : 0.85 }}>
          <span style={{ flex: 1 }}>{p.done ? "✓ " : ""}{p.label}</span>
          {p.key === "veg" && !p.done
            ? <button className="chip" onClick={() => updateDay(dayId, (d) => ({ ...d, veg: true }))}>I had them +15</button>
            : p.key === "checkin" && !p.done
              ? (hasGroup
                ? <button className="chip" onClick={() => updateDay(dayId, (d) => ({ ...d, checkin: Date.now() }))}>Check in +10</button>
                : <span className="dim tiny">join a group to unlock</span>)
              : <span className="mono dim">{p.pts}/{p.max}</span>}
          {p.key === "veg" && p.done && <button className="icon" title="Undo" onClick={() => updateDay(dayId, (d) => ({ ...d, veg: false }))}><X size={13} /></button>}
        </div>
      ))}
    </div>
  );
}

function LiftRow({ lift, last, onSets, onRemove }) {
  const [reps, setReps] = useState("");
  const [wt, setWt] = useState("");
  const sets = lift.sets || [];
  const add = () => {
    if (!(+reps > 0)) return;
    onSets([...sets, { reps: +reps, wt: +wt || 0 }]);
    setReps("");
  };
  return (
    <div className="liftrow stack">
      <div className="row"><strong>{lift.name}</strong>
        <button className="icon" title="Remove exercise" onClick={onRemove}><X size={14} /></button></div>
      {last && <p className="dim tiny">Last time: {last.sets.map((s) => `${s.reps}×${s.wt}`).join(", ")}</p>}
      {sets.map((s, i) => (
        <div key={i} className="row small">
          <span className="mono">Set {i + 1}</span>
          <span className="mono">{s.reps} × {s.wt} lb</span>
          <button className="icon" onClick={() => onSets(sets.filter((_, n) => n !== i))}><X size={12} /></button>
        </div>
      ))}
      <div className="row gap">
        <input className="mini" type="number" inputMode="numeric" placeholder="reps" value={reps} onChange={(e) => setReps(e.target.value)} />
        <span className="dim">×</span>
        <input className="mini" type="number" inputMode="decimal" placeholder="lb" value={wt} onChange={(e) => setWt(e.target.value)} />
        <button className="chip" onClick={add}>Add set</button>
      </div>
    </div>
  );
}

function LiftLog({ data, setData, dayId, day, updateDay }) {
  const [name, setName] = useState("");
  const [open, setOpen] = useState(false);
  const lifts = day.lifts || [];
  const names = useMemo(() => exerciseNames(data.days), [data.days]);
  const addEx = () => {
    const n = name.trim(); if (!n) return;
    updateDay(dayId, (d) => ({ ...d, lifts: [...(d.lifts || []), { id: crypto.randomUUID(), name: n, sets: [], u: Date.now() }] }));
    setName("");
  };
  const patch = (id, fn) => updateDay(dayId, (d) => ({ ...d, lifts: (d.lifts || []).map((l) => (l.id === id ? { ...fn(l), u: Date.now() } : l)) }));
  if (!open && !lifts.length) return <button className="btn ghost wide" onClick={() => setOpen(true)}>+ Log lifting</button>;
  return (
    <div className="glass pad stack">
      <label style={{ margin: 0 }}>Lifting</label>
      {lifts.map((l) => (
        <LiftRow key={l.id} lift={l} last={lastSets(data.days, l.name, dayId)}
          onSets={(sets) => patch(l.id, (x) => ({ ...x, sets }))}
          onRemove={() => { setData((d) => ({ ...d, deleted: tombstone(d, "lift:" + l.id) })); updateDay(dayId, (d) => ({ ...d, lifts: (d.lifts || []).filter((x) => x.id !== l.id) })); }} />
      ))}
      <div className="row gap">
        <input list="exnames" placeholder="Exercise (bench press, squat…)" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addEx()} />
        <datalist id="exnames">{names.map((n) => <option key={n} value={n} />)}</datalist>
        <button className="chip" onClick={addEx} disabled={!name.trim()}>Add</button>
      </div>
    </div>
  );
}

function ChallengePanel({ data, setData }) {
  const prof = { ...data.profile, recovering: !!data.recovery?.on };
  const today = dayKey();
  const ch = data.challenge || null;
  const st = ch ? challengeStatus(ch, data.days, (day) => computeTargets(data.profile, day?.tags || [], null, false, sessionExtra(day?.sessions, data.profile.weight)), prof, today) : null;
  const start = (id) => setData((d) => ({ ...d, challenge: { id, start: dayKey(), u: Date.now() }, u: Date.now() }));
  const archive = () => setData((d) => ({ ...d, history: st?.finished ? [...(d.history || []), { id: crypto.randomUUID(), challenge: st.def.name, start: ch.start, hits: st.hits, badge: st.badge, u: Date.now() }] : d.history || [], challenge: null, u: Date.now() }));
  return (
    <div className="glass pad stack">
      <h2>{H("30-day challenge", "30-day challenge")}</h2>
      {!st ? (
        <>
          <p className="dim small">Pick one habit and run it for thirty days. You get a weekly check and a final report.</p>
          {CHALLENGES.map((c) => <button key={c.id} className="listbtn" onClick={() => start(c.id)}>{c.name}<span className="dim tiny" style={{ display: "block" }}>{c.blurb}</span></button>)}
          {(data.history || []).length > 0 && <p className="dim tiny">Finished: {(data.history || []).map((h) => `${h.challenge}${h.badge ? ` (${h.badge})` : ""}`).join(", ")}</p>}
        </>
      ) : (
        <>
          <div className="row"><strong>{st.def.name}</strong><span className="dim tiny">{st.finished ? "Complete" : `Day ${st.dayNo} of 30`}</span></div>
          <div className="chalgrid" role="img" aria-label={`${st.hits} of 30 days hit`}>
            {st.cells.map((c) => <span key={c.key} className={`chalcell ${c.st}`} title={c.key} />)}
          </div>
          <div className="row small"><span>{st.hits} days hit</span><span className="dim">{st.streak} streak · best {st.best}</span></div>
          {st.weeks.length > 0 && <div className="dim tiny">{st.weeks.map((w) => `Week ${w.n}: ${w.hits}/${w.of}`).join("  ·  ")}</div>}
          {st.finished ? (
            <>
              <p className="small">{st.badge ? <><strong>{st.badge} badge.</strong> </> : ""}{st.hits} of 30 days ({st.pct}%), best run {st.best}. {st.badge ? "That is a real month of work." : "A month in the books. Start another and beat it."}</p>
              <button className="btn solid wide" onClick={archive}>Finish and pick another</button>
            </>
          ) : <button className="btn ghost wide" onClick={() => { if (confirm("Stop this challenge?")) setData((d) => ({ ...d, challenge: null, u: Date.now() })); }}>Stop challenge</button>}
        </>
      )}
    </div>
  );
}

function StrengthPanel({ data }) {
  const rows = useMemo(() => strengthSummary(data.days), [data.days]);
  if (!rows.length) return null;
  return (
    <div className="glass pad stack">
      <h2>Strength</h2>
      <p className="dim tiny">Estimated one-rep max from your best set each session. Holding or growing strength while the scale drops means the loss is fat.</p>
      {rows.map((r) => (
        <div key={r.name} className="row small">
          <span style={{ flex: 1 }}>{r.name}<span className="dim tiny"> · {r.sessions} session{r.sessions > 1 ? "s" : ""}</span></span>
          <span className="mono">{r.last} lb{r.change != null && <span style={{ color: r.change >= 0 ? C.water : C.bad }}> {r.change >= 0 ? "+" : ""}{r.change}%</span>}</span>
        </div>
      ))}
    </div>
  );
}

function GamesPanel() {
  const [nba, setNba] = useState(null);
  const [err, setErr] = useState(false);
  const load = useCallback(async () => {
    try {
      const d = new Date();
      const ds = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
      const r = await fetch(`/api/scores?dates=${ds}`, { headers: { "x-access-code": ACCESS() } });
      if (!r.ok) throw new Error("bad");
      const j = await r.json();
      if (j.error) throw new Error(j.error);
      setNba(j.games || []); setErr(false);
    } catch { setErr(true); }
  }, []);
  useEffect(() => {
    load();
    // 15s while a game is live, otherwise once a minute.
    const t = setInterval(() => { if (!document.hidden) load(); }, (nba || []).some((g) => g.state === "in") ? 15000 : 60000);
    return () => clearInterval(t);
  }, [load, (nba || []).some((g) => g.state === "in")]);
  // Recent headlines/results from the school's own feed. Quietly absent if the feed isn't there.
  const [news, setNews] = useState([]);
  useEffect(() => {
    let dead = false;
    const go = () => fetch("/api/spc", { headers: { "x-access-code": ACCESS() } }).then((r) => (r.ok ? r.json() : null)).then((j) => { if (!dead && j?.items) setNews(j.items.slice(0, 3)); }).catch(() => {});
    go(); const t = setInterval(() => { if (!document.hidden) go(); }, 300000);
    return () => { dead = true; clearInterval(t); };
  }, []);
  const spc = spcView(SPC_GAMES);
  const live = (nba || []).some((g) => g.state === "in");
  const [gOpen, setGOpen] = useState(() => { try { return localStorage.getItem("cutlog:games") === "open"; } catch { return false; } });
  const toggleGames = () => setGOpen((o) => { try { localStorage.setItem("cutlog:games", o ? "closed" : "open"); } catch { /* fine */ } return !o; });
  const liveGame = (nba || []).find((g) => g.state === "in");
  const gameSummary = liveGame ? `${liveGame.away.abbr} ${liveGame.away.score} - ${liveGame.home.abbr} ${liveGame.home.score} · ${liveGame.status}`
    : nba === null ? (err ? "NBA scores didn't load" : "Checking…")
    : `${nba.length ? `${nba.length} NBA game${nba.length === 1 ? "" : "s"} today` : "No NBA games today"}${spc.today.length ? " · Texans today" : ""}`;
  const gt = (iso) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", timeZoneName: "short" });
  const gd = (iso) => new Date(iso).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
  return (
    <div className="gamespanel">
      <button className="gamebar" aria-expanded={gOpen} onClick={toggleGames}>
        <strong>{live ? <><span className="live">● LIVE</span> Games</> : "Games"}</strong>
        <span className="dim tiny gamesum">{gameSummary}</span>
        <span className="dim tiny">{gOpen ? "Hide ▲" : "Show ▼"}</span>
      </button>
      {gOpen && <div className="gamestrip" tabIndex={0} aria-label="Today's games, swipe sideways">
        {nba === null && !err && <div className="gcard"><span className="dim tiny">Checking games…</span></div>}
        {err && nba === null && <div className="gcard"><span className="dim tiny">NBA scores didn't load.</span></div>}
        {nba && nba.length === 0 && <div className="gcard"><span className="gl">NBA today</span><span className="dim tiny">No games today.</span></div>}
        {(nba || []).map((g) => (
          <div key={g.id} className={g.state === "in" ? "gcard livecard" : "gcard"}>
            <span className="gl">{g.phase || "NBA"}{g.state === "in" ? <span className="live"> ● {g.status}</span> : ""}</span>
            <div className="grow"><span>{g.away.logo && <img className="glogo" width="18" height="18" src={g.away.logo} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.display = "none"; }} />}{g.away.abbr || g.away.name}</span><b className="gscore">{g.state !== "pre" ? g.away.score : ""}</b></div>
            <div className="grow"><span>{g.home.logo && <img className="glogo" width="18" height="18" src={g.home.logo} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.display = "none"; }} />}{g.home.abbr || g.home.name}</span><b className="gscore">{g.state !== "pre" ? g.home.score : ""}</b></div>
            {g.start && <span className="gf">{g.state === "pre" ? "Starts" : "Started"} {gd(g.start)} · {gt(g.start)}</span>}
            {(g.state !== "pre" || g.tv) && <span className="gf">{g.state === "post" ? "Final" : g.state === "in" ? "Live" : ""}{g.state !== "pre" && g.tv ? " · " : ""}{g.tv}</span>}
          </div>
        ))}
        {[...spc.today, ...spc.upcoming].map((g) => (
          <div key={g.start} className="gcard spccard">
            <span className="gl">Texans{g.event ? ` · ${g.event}` : g.conf ? " · Conf" : ""}</span>
            <div className="grow"><span>South Plains</span></div>
            <div className="grow"><span>{g.home === false ? "at " : "vs "}{g.opp}</span></div>
            <span className="gf">{gd(g.start)} · {g.tba ? "Time TBA" : gt(g.start)}</span>
          </div>
        ))}
      </div>}
      {gOpen && <div className="gamefoot dim tiny">
        {news[0] ? <span>Texans: {news[0].link ? <a href={news[0].link} target="_blank" rel="noreferrer">{news[0].title}</a> : news[0].title} · </span> : null}
        <a href={SPC_URL} target="_blank" rel="noreferrer">Texans schedule and live stats</a>
      </div>}
    </div>
  );
}

/* ---------- groups: what a phone publishes, and how a friend's fast reads ---------- */
// Fasts get a check-in every 12 hours from the 24th. No answer within 2 hours of a mark shows friends "not confirmed".
const CONFIRM_FIRST_H = 24, CONFIRM_EVERY_H = 12, CONFIRM_GRACE_H = 2;
function fastConfirmState(start, confirmedAt, now = Date.now()) {
  const h = (now - start) / 36e5;
  if (!(h >= CONFIRM_FIRST_H)) return { state: "ok", mark: null };
  const k = Math.floor((h - CONFIRM_FIRST_H) / CONFIRM_EVERY_H);
  const mark = start + (CONFIRM_FIRST_H + CONFIRM_EVERY_H * k) * 36e5;
  if ((confirmedAt || 0) >= mark) return { state: "confirmed", mark };
  return { state: now - mark < CONFIRM_GRACE_H * 36e5 ? "due" : "unconfirmed", mark };
}
const fmtHM = (ms) => { const m = Math.max(0, Math.floor(ms / 60000)); return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`; };
const DEFAULT_SCOPES = { fast: true, weight: true, cal: true, habits: true };
const HABIT_LABELS = { meals: "Logged meals", cal: "Calorie range", protein: "Protein", veg: "Veggies", move: "Moved or rested", water: "Water", checkin: "Check-in" };
// Privacy is enforced here, at the source: anything a person switched off is never put in the payload.
function buildStatus(data, scopes, targets, today = dayKey()) {
  const p = data?.profile || {};
  const day = { ...blankDay(), ...(data?.days?.[today] || {}) };
  const sc = { ...DEFAULT_SCOPES, ...(scopes || {}) };
  const out = { scopes: sc };
  if (sc.fast && fastingEnabled(data) && data?.fast?.start) {
    out.fast = { start: data.fast.start };
    if (data.fast.confirmedAt) out.fast.confirmedAt = data.fast.confirmedAt;
  }
  if (sc.weight) {
    const ws = Object.entries(data?.days || {}).filter(([, d]) => +d?.weight > 0).sort();
    out.weight = { start: +p.weight || null, current: ws.length ? +ws[ws.length - 1][1].weight : +p.weight || null, goal: +p.goalWeight || null };
  }
  if (sc.cal) {
    out.cal = { eaten: Math.round(day.foods.reduce((a, f) => a + (+f.calories || 0), 0)), target: targets?.calories || 0,
      protein: Math.round(day.foods.reduce((a, f) => a + (+f.protein || 0), 0)), proteinTarget: targets?.protein || 0 };
  }
  if (sc.habits) {
    const prof = { ...p, recovering: !!data?.recovery?.on };
    out.habits = Object.fromEntries(dayScore(day, targets, prof).parts.map((x) => [x.key, x.done]));
    out.week = weekRecord(data?.days, today, () => targets, prof);
  }
  return out;
}
const groupErr = (e) => { try { return JSON.parse(e.message).error || e.message; } catch { return e.message || "Something went wrong."; } };

/* ---------- groups UI ---------- */
function SharingToggles({ scopes, onChange, who = "friends" }) {
  const rows = [["fast", "Fasting clock"], ["weight", "Weight"], ["cal", "Calories and protein"], ["habits", "Daily habits (yes or no)"]];
  return (
    <div className="stack">
      <label style={{ margin: 0 }}>What {who} can see</label>
      {rows.map(([k, l]) => (
        <div key={k} className="row small">
          <span>{l}</span>
          <input type="checkbox" style={{ width: 22, height: 22, flex: "none", margin: 0 }} checked={!!scopes[k]} onChange={(e) => onChange({ ...scopes, [k]: e.target.checked })} />
        </div>
      ))}
      <p className="dim tiny">{who === "friends" ? "Starts as everything. " : ""}Lab results and points are never shared. The standings only use what you share here. You can change this any time, and anything you switch off stops being sent.</p>
    </div>
  );
}

function useBoard(g, everyMs = 30000) {
  const [board, setBoard] = useState(null);
  const [err, setErr] = useState("");
  const load = useCallback(async () => {
    if (!g || g.lost) return;
    try { setBoard(await groupsApi({ op: "board", groupId: g.id, memberId: g.memberId, token: g.token })); setErr(""); }
    catch (e) { setErr(groupErr(e)); }
  }, [g?.id, g?.memberId, g?.token, g?.lost]);
  useEffect(() => {
    load();
    const t = setInterval(() => { if (!document.hidden) load(); }, everyMs);
    return () => clearInterval(t);
  }, [load, everyMs]);
  return { board, err, load };
}

// Who in your group is fasting right now. Hidden when nobody is.
function CrewFastStrip({ data }) {
  const g = (data.groups || []).find((x) => !x.lost);
  const { board } = useBoard(g, 60000);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(t); }, []);
  const fasting = (board?.members || []).filter((m) => !m.isMe && m.status?.fast);
  if (!g || !fasting.length) return null;
  return (
    <div className="glass pad stack">
      <h2>{H("Crew on the clock", "Friends fasting now")}</h2>
      {fasting.map((m) => {
        const f = m.status.fast, cs = fastConfirmState(f.start, f.confirmedAt, now);
        return (
          <div key={m.id} className="row small">
            <span>{m.name}</span>
            <span className="mono">{fmtHM(now - f.start)}{cs.state === "unconfirmed" ? " · not confirmed" : cs.state === "due" ? " · check-in due" : ""}</span>
          </div>
        );
      })}
    </div>
  );
}

// Home card: your group's standings and who is fasting, one tap to the full view. Always visible.
function CrewCard({ data, onOpen }) {
  const g = (data.groups || []).find((x) => !x.lost);
  const { board } = useBoard(g, 60000);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(t); }, []);
  if (!g) return (
    <div className="glass pad stack">
      <div className="row"><h2>{H("Your crew", "Friends")}</h2></div>
      <p className="small">Everyone on the app shares their progress here. No code needed.</p>
      <button className="btn solid wide" onClick={() => onOpen()}>See everyone's progress</button>
    </div>
  );
  const members = board?.members || [];
  const wins = (s) => (s?.week || []).filter((w) => w === true).length;
  const pct = (s) => (s?.cal && s.cal.proteinTarget > 0 ? Math.min(1.5, s.cal.protein / s.cal.proteinTarget) : -1);
  const ranked = members.slice().sort((a, b) => wins(b.status) - wins(a.status) || pct(b.status) - pct(a.status));
  return (
    <div className="glass pad stack">
      <div className="row"><h2>{g.name}</h2><button className="chip" onClick={onOpen}>See all</button></div>
      {!board && <p className="dim tiny">Loading…</p>}
      {ranked.slice(0, 5).map((m, i) => {
        const s = m.status, f = s?.fast, w = wins(s), p = pct(s);
        return (
          <div key={m.id} className="row small">
            <span><strong className="mono">{i + 1}</strong> {m.name}{m.isMe ? " (you)" : ""}{f ? ` · fasting ${fmtHM(now - f.start)}` : ""}</span>
            <span className="mono dim">{s?.week ? `${w}W` : ""}{p >= 0 ? ` · ${Math.round(p * 100)}% protein` : ""}</span>
          </div>
        );
      })}
      {board && members.length < 2 && <p className="dim tiny">{g?.open ? "Just you so far. Tell your friends to open the Team tab and they will show up here." : "Just you so far. Send your invite code to a friend."}</p>}
      <div className="rowbtns"><button className="chip" onClick={onOpen}>Invite friends</button><button className="chip" onClick={onOpen}>Cheer someone on</button></div>
    </div>
  );
}

function GroupBoard({ g, data, setData }) {
  const { board, err, load } = useBoard(g);
  const [now, setNow] = useState(Date.now());
  const [sent, setSent] = useState({});
  const [msg, setMsg] = useState("");
  const [showCode, setShowCode] = useState(false);
  const [pics, setPics] = useState({});          // memberId -> loaded image
  const [caption, setCaption] = useState("");
  const [posting, setPosting] = useState(false);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 20000); return () => clearInterval(t); }, []);
  const call = (p) => groupsApi({ groupId: g.id, memberId: g.memberId, token: g.token, ...p });
  const patchGroup = (fn) => setData((d) => ({ ...d, groups: (d.groups || []).map((x) => (x.id === g.id ? { ...fn(x), u: Date.now() } : x)) }));
  const dropLocal = () => {
    if (g.open) { try { localStorage.setItem("cutlog:teamleft", "1"); } catch { /* fine */ } setData((d) => ({ ...d, groups: (d.groups || []).filter((x) => x.id !== g.id) })); return; }   // the team has one fixed id, so no tombstone: you can rejoin
    setData((d) => ({ ...d, deleted: tombstone(d, "group:" + g.id), groups: (d.groups || []).filter((x) => x.id !== g.id) }));
  };

  if (g.lost) return (
    <div className="glass pad stack">
      <h2>{g.name}</h2>
      <p className="alert">You're not in this group anymore.</p>
      <button className="btn ghost wide" onClick={dropLocal}>Remove it from this app</button>
    </div>
  );
  const nudge = async (to, kind) => {
    setMsg("");
    try { await call({ op: "nudge", to, kind }); setSent((s) => ({ ...s, [to + kind]: true })); }
    catch (e) { setMsg(groupErr(e)); }
  };
  const ack = async () => { try { await call({ op: "ack", upTo: Math.max(...board.nudges.map((n) => n.at)) }); load(); } catch { /* try again next refresh */ } };
  const run = async (p, after) => { setMsg(""); try { const r = await call(p); after && after(r); load(); } catch (e) { setMsg(groupErr(e)); } };
  const grp = board?.group;
  const viewPic = async (id) => {
    if (pics[id]) { setPics((p) => { const n = { ...p }; delete n[id]; return n; }); return; }
    setMsg("");
    try { const r = await call({ op: "photoget", target: id }); setPics((p) => ({ ...p, [id]: r.image })); }
    catch (e) { setMsg(groupErr(e)); load(); }
  };
  const postPic = async (e) => {
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f) return;
    setPosting(true); setMsg("");
    try {
      // Shrink until it fits what the server accepts; a meal photo doesn't need to be sharp.
      let img = null;
      for (const [max, q] of [[900, 0.6], [700, 0.5], [500, 0.45]]) { img = await shrinkPhoto(f, max, q); if (img.length <= 220000) break; }
      if (!img || img.length > 220000) throw new Error("That photo is too big to share.");
      await call({ op: "photo", image: img, caption });
      setCaption(""); load();
    } catch (er) { setMsg(groupErr(er)); }
    setPosting(false);
  };

  return (
    <Accordion>
      <div className="glass pad stack">
        <div className="row"><h2>{g.name}</h2><button className="chip" onClick={load}>Refresh</button></div>
        {grp && <p className="dim tiny">{grp.count} {grp.count === 1 ? "person" : "people"}{grp.ready || g.open ? "" : ` · works best with 3 or more, send them the invite code`}{grp.locked ? " · closed to new members" : ""}</p>}
        {err && <p className="alert">{err}</p>}
        {msg && <p className="alert">{msg}</p>}
      </div>

      {(board?.nudges || []).length > 0 && (
        <div className="glass pad stack">
          {board.nudges.slice().reverse().map((n, i) => (
            <p key={i} className="small">{n.kind === "check" ? `${n.from} is checking in on you. How are you feeling?` : `${n.from} is cheering you on.`}</p>))}
          <button className="chip" onClick={ack}>Got it</button>
        </div>
      )}

      {!board && !err && <div className="glass pad center"><p className="dim">Loading…</p></div>}
      {(board?.members || []).map((m) => {
        const s = m.status, f = s?.fast, cs = f ? fastConfirmState(f.start, f.confirmedAt, now) : null;
        const hrs = f ? (now - f.start) / 36e5 : 0;
        const stale = s && now - s.at > 3 * 36e5;
        const sum = [s?.cal?.target > 0 ? `${s.cal.eaten.toLocaleString()} cal` : null, s?.cal?.proteinTarget > 0 ? `${Math.round((100 * s.cal.protein) / s.cal.proteinTarget)}% protein` : null,
          f ? `fasting ${fmtHM(now - f.start)}` : null].filter(Boolean).join(" · ") || (s ? "Nothing shared yet" : "Hasn't opened the app yet");
        return (
          <Fold key={m.id} id={"m" + m.id} title={`${m.name}${m.isMe ? " (you)" : ""}`} sub={sum} defaultOpen={false}>
          <div className="glass pad stack">
            <div className="row"><strong>{m.creator && !g.open ? "Host" : "Today"}</strong>
              {s && <span className="dim tiny">{stale ? `last seen ${fmtHM(now - s.at)} ago` : "up to date"}</span>}</div>
            {!s && <p className="dim tiny">Hasn't opened the app since joining.</p>}
            {s && s.scopes?.fast === false && <p className="dim tiny">Keeping fasting private.</p>}
            {s && s.scopes?.fast && !f && <p className="dim tiny">Not fasting.</p>}
            {f && (
              <div>
                <div className="row"><span className="mono">Fasting {fmtHM(now - f.start)}</span><span className="dim tiny">{stageAt(hrs).name}</span></div>
                <p className={cs.state === "unconfirmed" ? "alert tiny" : "dim tiny"}>
                  {cs.state === "confirmed" ? "Checked in and still fasting." : cs.state === "due" ? "Check-in due." : cs.state === "unconfirmed" ? "Hasn't confirmed since the last check-in." : "Under 24 hours, no check-in needed yet."}
                  {stale ? " Their phone hasn't reported in for a while." : ""}
                </p>
                {hrs >= 36 && !m.isMe && <p className="cue">That's a long one. A message from you goes a long way.</p>}
              </div>
            )}
            {s?.weight?.current != null && s.weight.start != null && <div className="row small"><span className="dim">Weight</span><span className="mono">{s.weight.current} lb · {(s.weight.start - s.weight.current).toFixed(1)} down</span></div>}
            {s?.cal && s.cal.target > 0 && (
              <div>
                <div className="row small"><span className="dim">Today</span><span className="mono">{s.cal.eaten.toLocaleString()} / {s.cal.target.toLocaleString()} cal · {s.cal.protein}/{s.cal.proteinTarget}g protein</span></div>
                <div className="track"><div style={{ width: `${Math.min(100, (s.cal.eaten / s.cal.target) * 100)}%`, background: C.cal }} /></div>
              </div>
            )}
            {s?.habits && (
              <div className="chips" style={{ marginBottom: 0 }}>
                {Object.entries(HABIT_LABELS).map(([k, l]) => <span key={k} className={s.habits[k] ? "chip on" : "chip"} style={{ cursor: "default", opacity: s.habits[k] ? 1 : 0.55 }}>{s.habits[k] ? "✓ " : ""}{l}</span>)}
              </div>
            )}
            {s?.week && <div className="wlstrip">{s.week.map((w, i) => <span key={i} className={w === true ? "wl w" : w === false ? "wl l" : "wl n"}>{w === true ? "W" : w === false ? "L" : "–"}</span>)}</div>}
            {m.photo && (
              <div className="stack" style={{ gap: 6 }}>
                <button className="chip" onClick={() => viewPic(m.id)}>{pics[m.id] ? "Hide photo" : `Meal photo${m.photo.caption ? `: ${m.photo.caption}` : ""} · ${fmtHM(now - m.photo.at)} ago`}</button>
                {pics[m.id] && <img src={pics[m.id]} alt={m.photo.caption || "Shared meal"} style={{ width: "100%", borderRadius: 10 }} />}
              </div>
            )}
            {m.isMe && (
              <div className="stack" style={{ gap: 6 }}>
                <input placeholder="Caption (optional)" value={caption} maxLength={60} onChange={(e) => setCaption(e.target.value)} aria-label="Photo caption" />
                <div className="rowbtns">
                  <label className="chip" style={{ cursor: "pointer" }}>{posting ? "Posting…" : "Share a meal photo"}
                    <input type="file" accept="image/*" capture="environment" onChange={postPic} style={{ display: "none" }} disabled={posting} /></label>
                  {m.photo && <button className="chip" onClick={() => run({ op: "photodel" })}>Remove mine</button>}
                </div>
                <p className="dim tiny">Meal photos only. The crew sees it for 24 hours. Progress photos can't be shared.</p>
              </div>
            )}
            {!m.isMe && (
              <div className="rowbtns">
                <button className="chip" disabled={sent[m.id + "check"]} onClick={() => nudge(m.id, "check")}>{sent[m.id + "check"] ? "Sent" : "Check on them"}</button>
                <button className="chip" disabled={sent[m.id + "cheer"]} onClick={() => nudge(m.id, "cheer")}>{sent[m.id + "cheer"] ? "Sent" : "Cheer"}</button>
                {grp?.isCreator && !g.open && <button className="chip" onClick={() => { if (window.confirm(`Remove ${m.name} from the group?`)) run({ op: "remove", target: m.id }); }}>Remove</button>}
              </div>
            )}
          </div>
          </Fold>
        );
      })}

      <Fold id="share" title="What I share" sub="Turn things on or off for the team" defaultOpen={false}>
      <div className="glass pad stack">
        <SharingToggles who={g.open ? "the team" : "friends"} scopes={{ ...DEFAULT_SCOPES, ...(g.scopes || {}) }} onChange={(sc) => patchGroup((x) => ({ ...x, scopes: sc }))} />
      </div>
      </Fold>

      <Fold id="leave" title={g.open ? "Leave the team" : "Group settings"} sub={g.open ? "You can join again any time" : "Invite code, close, leave"} defaultOpen={false}>
      <div className="glass pad stack">
        {grp?.isCreator && !g.open && (
          <>
            {g.code ? (
              <>
                <button className="chip" onClick={() => setShowCode(!showCode)}>{showCode ? "Hide invite code" : "Show invite code"}</button>
                {showCode && <div className="codebox mono">{g.code.match(/.{4}/g).join("-")}</div>}
              </>
            ) : <p className="dim tiny">Reset the code to get a new invite code to share.</p>}
            <div className="rowbtns">
              <button className="chip" onClick={() => run({ op: "lock", locked: !grp.locked })}>{grp.locked ? "Open to new members" : "Close to new members"}</button>
              <button className="chip" onClick={() => { if (window.confirm("Reset the invite code? The old one stops working. People already in stay in.")) run({ op: "reset" }, (r) => { patchGroup((x) => ({ ...x, code: r.code })); setShowCode(true); }); }}>Reset code</button>
            </div>
          </>
        )}
        <button className="btn ghost wide" onClick={() => { if (window.confirm(g.open ? "Leave the team? You can join again any time." : "Leave this group?")) call({ op: "leave" }).catch(() => {}).finally(dropLocal); }}>{g.open ? "Leave the team" : "Leave group"}</button>
      </div>
      </Fold>
    </Accordion>
  );
}

/* ---------- Team progress: one open team, no code. Everyone on the app is in it; each person chooses what they share ---------- */
function TeamTab({ data, setData }) {
  const g = (data.groups || []).find((x) => !x.lost && x.open);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const tried = useRef(false);
  const left = () => { try { return localStorage.getItem("cutlog:teamleft") === "1"; } catch { return false; } };
  const join = async () => {
    setBusy(true); setErr("");
    try {
      const r = await groupsApi({ op: "joinopen", member: data.profile?.name || "Me" });
      try { localStorage.removeItem("cutlog:teamleft"); } catch { /* fine */ }
      setData((d) => ({ ...d, groups: [...(d.groups || []).filter((x) => x.id !== r.groupId), { id: r.groupId, name: "Team", memberId: r.memberId, token: r.token, open: true,
        scopes: { fast: true, weight: false, cal: true, habits: true }, u: Date.now() }] }));
    } catch (e) { setErr(groupErr(e)); }
    setBusy(false);
  };
  useEffect(() => { if (!g && !tried.current && !left()) { tried.current = true; join(); } }, []);   // eslint-disable-line
  if (!g) return (
    <div className="glass pad stack center">
      <h2>Team progress</h2>
      <p className="small" style={{ margin: 0 }}>{busy ? "Joining the team…" : left() ? "You left the team." : "Everyone on the app can see each other's progress here."}</p>
      {err && <p className="alert">{err}</p>}
      {!busy && <button className="btn solid wide big" onClick={join}>Join the team</button>}
    </div>
  );
  return (
    <>
      <div className="glass pad stack">
        <p className="small" style={{ margin: 0 }}>Everyone on the app is here. You choose what you share, under "What I share". Weight is off until you switch it on.</p>
      </div>
      <GroupBoard g={g} data={data} setData={setData} />
    </>
  );
}

function GroupsView({ data, setData }) {
  const groups = data.groups || [];
  const [modeRaw, setMode] = useState(() => { const m = window.__crewMode; window.__crewMode = null; return m || null; });
  const mode = modeRaw ?? (groups.length ? null : "choose");   // no groups (first visit, or just left one) -> start screen
  const [gname, setGname] = useState("");
  const [me, setMe] = useState(data.profile?.name || "");
  const [code, setCode] = useState("");
  const [scopes, setScopes] = useState(DEFAULT_SCOPES);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const add = (r, extra) => {
    setData((d) => ({ ...d, groups: [...(d.groups || []), { id: r.groupId, name: r.groupName, memberId: r.memberId, token: r.token, scopes, u: Date.now(), ...extra }] }));
    setMode(null);
  };
  const create = async () => {
    setBusy(true); setErr("");
    try { const r = await groupsApi({ op: "create", name: gname, member: me }); add(r, { code: r.code }); }
    catch (e) { setErr(groupErr(e)); }
    setBusy(false);
  };
  const join = async () => {
    setBusy(true); setErr("");
    try { const r = await groupsApi({ op: "join", code, member: me }); add(r); }
    catch (e) { setErr(groupErr(e)); }
    setBusy(false);
  };

  if (!mode) return (
    <>
      {groups.map((g) => <GroupBoard key={g.id} g={g} data={data} setData={setData} />)}
      <button className="btn ghost wide" onClick={() => setMode("choose")}>Create or join another group</button>
    </>
  );
  if (mode === "choose") return (
    <div className="glass pad stack">
      <h2>{H("Your crew", "Friends")}</h2>
      <p className="dim small">Invite-only groups of up to 20. Friends only see what you allow, and nothing is public.</p>
      <p className="small">Starting it yourself? Press <strong>Start a group</strong>, then send the code to your friends. Got a code from a friend? Press <strong>I have an invite code</strong>.</p>
      <button className="btn solid wide" onClick={() => setMode("create")}>Start a group</button>
      <button className="btn ghost wide" onClick={() => setMode("join")}>I have an invite code</button>
      {groups.length > 0 && <GoBack onClick={() => setMode(null)} to="the options" />}
    </div>
  );
  return (
    <div className="glass pad stack">
      <h2>{mode === "create" ? "Start a group" : "Join a group"}</h2>
      {mode === "create" && <input placeholder="Group name" maxLength={32} value={gname} onChange={(e) => setGname(e.target.value)} />}
      {mode === "join" && <input placeholder="Invite code" autoCapitalize="characters" value={code} onChange={(e) => setCode(e.target.value)} />}
      <input placeholder="Your name in the group" maxLength={24} value={me} onChange={(e) => setMe(e.target.value)} />
      <SharingToggles scopes={scopes} onChange={setScopes} />
      {err && <p className="alert">{err}</p>}
      <button className="btn solid wide" disabled={busy || !me.trim() || (mode === "create" ? !gname.trim() : !code.trim())} onClick={mode === "create" ? create : join}>{busy ? "One sec…" : mode === "create" ? "Create group" : "Join group"}</button>
      <GoBack onClick={() => setMode(groups.length ? null : "choose")} to="the options" />
    </div>
  );
}

/* ---------- edit a logged entry ---------- */
// Anything logged by weight, label or recipe knows its per-unit values, so changing
// the amount rescales everything. Photo and describe entries are treated as one
// portion, so you can still say "that was actually 1.5 of those".
function EditFood({ food, onSave, onDelete, onClose }) {
  const per = food.per || [food.calories, food.protein, food.carbs, food.fat];
  const unit = food.per ? food.unit : "portion";
  const [qty, setQty] = useState(String(food.per ? food.qty : 1));
  const [name, setName] = useState(food.name);
  const [nameTouched, setNameTouched] = useState(false);
  const [meal, setMeal] = useState(food.meal);
  const [v, setV] = useState({ calories: food.calories, protein: food.protein, carbs: food.carbs, fat: food.fat });

  const rescale = (q) => {
    setQty(q);
    const n = +q || 0;
    setV({ calories: Math.round(per[0] * n), protein: +(per[1] * n).toFixed(1), carbs: +(per[2] * n).toFixed(1), fat: +(per[3] * n).toFixed(1) });
    if (food.baseName && !nameTouched && n) setName(`${food.baseName}, ${fmtQty(q, unit)}${food.raw ? " raw" : ""}`);
  };

  const save = () => {
    const n = +qty || 0;
    const vals = { calories: Math.round(+v.calories || 0), protein: +v.protein || 0, carbs: +v.carbs || 0, fat: +v.fat || 0 };
    onSave({ ...food, name: name.trim() || food.name, meal, ...vals,
      // Keep the per-unit values in step with whatever was typed, so the next edit still scales right.
      ...(n > 0 ? { qty: n, unit, per: [vals.calories / n, vals.protein / n, vals.carbs / n, vals.fat / n] } : {}) });
  };

  return (
    <div className="editbox fadein">
      <input value={name} onChange={(e) => { setName(e.target.value); setNameTouched(true); }} />
      <div className="row gap">
        <label style={{ margin: 0, flex: 1 }}>Amount</label>
        <input className="mini" type="number" step="any" inputMode="decimal" value={qty} onChange={(e) => rescale(e.target.value)} />
        <span className="dim small" style={{ minWidth: 56 }}>{unit === "portion" ? "× portion" : unit}</span>
      </div>
      {unit === "portion" && (
        <div className="chips">{["0.5", "0.75", "1", "1.25", "1.5", "2"].map((q) => (
          <button key={q} className={qty === q ? "chip on" : "chip"} onClick={() => rescale(q)}>{q}×</button>))}</div>
      )}
      <div className="quad small">
        {[["calories", "Cal"], ["protein", "P"], ["carbs", "C"], ["fat", "F"]].map(([k, l]) => (
          <div key={k}><label>{l}</label><input type="number" inputMode="decimal" value={v[k]}
            onChange={(e) => setV((x) => ({ ...x, [k]: e.target.value }))} /></div>))}
      </div>
      <MealPick meal={meal} setMeal={setMeal} />
      <div className="rowbtns">
        <button className="btn ghost" onClick={onDelete}>Delete</button>
        <button className="btn ghost wide" onClick={onClose}>Cancel</button>
        <button className="btn solid wide" onClick={save}>Save</button>
      </div>
    </div>
  );
}

/* ---------- join an existing log from a new device ---------- */
/* ---------- name + 4-digit code login ---------- */
const PinBox = ({ value, onChange, onEnter, label = "4-digit code", autoFocus }) => (
  <input type="password" inputMode="numeric" pattern="[0-9]*" maxLength={4} autoComplete="off" aria-label={label} placeholder={label} value={value} autoFocus={autoFocus}
    onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 4))} onKeyDown={(e) => e.key === "Enter" && onEnter?.()} style={{ textAlign: "center", letterSpacing: "0.4em" }} />
);

function LoginScreen({ onSignIn, onCreate, onSkip }) {
  const [keep, setKeep] = useState(true);
  const [list, setList] = useState(null);   // { names, admin } or "error"
  const [who, setWho] = useState("");        // an account id, or "new"
  const [name, setName] = useState("");
  const [pin, setPin] = useState("");
  const [pin2, setPin2] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => { accountApi({ op: "list" }).then(setList).catch(() => setList("error")); }, []);
  const names = list && list !== "error" ? list.names : [];
  const isNew = who === "new" || (list && list !== "error" && !names.length);
  const go = async () => {
    setBusy(true); setErr("");
    try {
      if (isNew) { if (pin !== pin2) throw new Error("The two codes don't match."); await onCreate(name, pin, keep); }
      else await onSignIn(who, pin, keep);
    } catch (e) { setErr(String(e.message || e)); setPin(""); setPin2(""); }
    setBusy(false);
  };
  const ready = isNew ? name.trim().length >= 2 && pin.length === 4 && pin2.length === 4 : !!who && pin.length === 4;
  return (
    <div className="glass pad stack">
      <h2>Who's this?</h2>
      {list === null && <p className="dim small">Loading names…</p>}
      {list === "error" && <p className="alert small">Couldn't reach the app's server. Check your connection, or continue below on this device only.</p>}
      {list && list !== "error" && <>
        <p className="dim small">{names.length ? "Pick your name and enter your 4-digit code. It works on any phone or computer." : `You're the first one in. Add your name and pick a 4-digit code. You'll be the admin, who can reset anyone's code.`}</p>
        {names.length > 0 && (
          <select value={who} onChange={(e) => { setWho(e.target.value); setErr(""); setPin(""); }} aria-label="Your name">
            <option value="">Pick your name…</option>
            {names.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
            <option value="new">+ I'm new, add my name</option>
          </select>)}
        {isNew && <input placeholder="Your first name" value={name} maxLength={24} onChange={(e) => setName(e.target.value)} autoCapitalize="words" />}
        {(who || isNew) && <PinBox value={pin} onChange={setPin} onEnter={isNew ? undefined : go} label={isNew ? "Pick a 4-digit code" : "Your 4-digit code"} />}
        {isNew && <PinBox value={pin2} onChange={setPin2} onEnter={go} label="Type the code again" />}
        {(who || isNew) && <label className="row small" style={{ justifyContent: "center", gap: 8, cursor: "pointer" }}>
          <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} style={{ width: "auto" }} /> Keep me signed in on this device</label>}
        {(who || isNew) && !keep && <p className="dim tiny center">Not your own phone or computer? Good. This device will clear itself the next time it's opened.</p>}
        {(who || isNew) && <button className="btn accent wide" disabled={busy || !ready} onClick={go}>{busy ? "One moment…" : isNew ? "Add me and start" : "Sign in"}</button>}
        {err && <p className="alert small">{err}</p>}
        {!isNew && list.admin && <p className="dim tiny">Forgot your code? Ask {list.admin} to reset it.</p>}
      </>}
      <button className="btn ghost wide" onClick={onSkip}>Skip. Use this device only</button>
    </div>
  );
}

function AccountPanel({ acct, createAccount, signOut, tempDevice, keepDevice, setAcct }) {
  const [name, setName] = useState("");
  const [pin, setPin] = useState("");
  const [oldPin, setOldPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [list, setList] = useState([]);
  const [target, setTarget] = useState("");
  const [adminPin, setAdminPin] = useState("");
  const [resetPin, setResetPin] = useState("");
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);   // { ok, text }
  const [delOpen, setDelOpen] = useState(false);
  const [delName, setDelName] = useState("");
  const [delPin, setDelPin] = useState("");
  const [aTarget, setATarget] = useState("");
  const [aName, setAName] = useState("");
  const [aPin, setAPin] = useState("");
  // After a profile is deleted this device forgets it too. No sync first: that would put the log back in the cloud.
  const wipe = () => { try { Object.keys(localStorage).filter((k) => k.startsWith("cutlog:") && k !== "cutlog:code").forEach((k) => localStorage.removeItem(k)); } catch { /* fine */ } location.reload(); };
  const [people, setPeople] = useState([]);
  const [mkTarget, setMkTarget] = useState("");
  const [mkPin, setMkPin] = useState("");
  const [ownerKey, setOwnerKey] = useState("");
  const [claimPin, setClaimPin] = useState("");
  // Ask the server who is an admin, so a stale "not admin" on this device fixes itself.
  const reload = () => accountApi({ op: "list" }).then((r) => {
    setPeople(r.names); setList(r.names.filter((n) => n.id !== acct?.id));
    const me = r.names.find((n) => n.id === acct?.id);
    if (me && acct && !!me.admin !== !!acct.admin) { writeAcct({ ...acct, admin: !!me.admin }); setAcct && setAcct(readAcct()); }
  }).catch(() => {});
  useEffect(() => { if (acct?.id) reload(); }, [acct?.id]);
  const run = async (fn, okText) => { setBusy(true); setMsg(null); try { await fn(); setMsg(okText ? { ok: true, text: okText } : null); } catch (e) { setMsg({ ok: false, text: String(e.message || e) }); } setBusy(false); };

  if (!acct) return (
    <div className="glass pad stack">
      <h2>Your name and code</h2>
      <p className="dim small">Add a name and a 4-digit code. Then you can sign in on any phone or computer by picking your name. Your log stays as it is.</p>
      <input placeholder="Your first name" value={name} maxLength={24} onChange={(e) => setName(e.target.value)} autoCapitalize="words" />
      <PinBox value={pin} onChange={setPin} label="Pick a 4-digit code" />
      <button className="btn accent wide" disabled={busy || name.trim().length < 2 || pin.length !== 4} onClick={() => run(async () => { await createAccount(name, pin); }, "Done. You can now sign in anywhere with your name and code.")}>{busy ? "Setting up…" : "Save my name and code"}</button>
      {msg && <p className={msg.ok ? "dim small" : "alert small"}>{msg.text}</p>}
    </div>);

  return (
    <div className="glass pad stack">
      <h2>Signed in as {acct.name}{acct.admin ? " (admin)" : ""}</h2>
      <p className="dim small">On another phone or computer, pick your name and enter your 4-digit code.</p>
      {tempDevice
        ? <div className="alert small">This device is signed in just for now and will clear itself the next time it's opened. <button className="chip" onClick={keepDevice}>Keep me signed in here</button></div>
        : <p className="dim tiny">This device is remembered, so you won't sign in again here.</p>}
      <label>Change my code</label>
      <div className="row gap"><PinBox value={oldPin} onChange={setOldPin} label="Current code" /><PinBox value={newPin} onChange={setNewPin} label="New code" /></div>
      <button className="btn ghost wide" disabled={busy || oldPin.length !== 4 || newPin.length !== 4}
        onClick={() => run(async () => { await accountApi({ op: "setpin", id: acct.id, pin: oldPin, newPin }); setOldPin(""); setNewPin(""); }, "Your code was changed.")}>Change code</button>
      {acct.admin && list.length > 0 && <>
        <label>Reset someone's code <span className="dim tiny">(admin)</span></label>
        <select value={target} onChange={(e) => setTarget(e.target.value)} aria-label="Whose code">
          <option value="">Pick a name…</option>{list.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}</select>
        <div className="row gap"><PinBox value={adminPin} onChange={setAdminPin} label="Your code" /><PinBox value={resetPin} onChange={setResetPin} label="Their new code" /></div>
        <button className="btn ghost wide" disabled={busy || !target || adminPin.length !== 4 || resetPin.length !== 4}
          onClick={() => run(async () => { await accountApi({ op: "reset", adminId: acct.id, adminPin, id: target, newPin: resetPin }); setAdminPin(""); setResetPin(""); setTarget(""); }, "Their code was reset. Tell them the new one.")}>Reset their code</button>
      </>}
      {acct.admin && list.length > 0 && <>
        <label>Make someone an admin <span className="dim tiny">(admins can delete profiles and reset codes)</span></label>
        <select value={mkTarget} onChange={(e) => setMkTarget(e.target.value)} aria-label="Who to make admin">
          <option value="">Pick a name…</option>{list.map((n) => <option key={n.id} value={n.id}>{n.name}{n.admin ? " (admin)" : ""}</option>)}</select>
        <PinBox value={mkPin} onChange={setMkPin} label="Your code" />
        {(() => { const t = list.find((n) => n.id === mkTarget); const on = !t?.admin; return (
          <button className="btn ghost wide" disabled={busy || !mkTarget || mkPin.length !== 4}
            onClick={() => run(async () => { await accountApi({ op: "setadmin", adminId: acct.id, adminPin: mkPin, id: mkTarget, admin: on }); setMkPin(""); setMkTarget(""); await reload(); }, on ? "They're an admin now." : "They're not an admin anymore.")}>{on ? "Make them an admin" : "Remove their admin"}</button>); })()}
      </>}
      {!acct.admin && <>
        <label>Can't see admin tools? <span className="dim tiny">(owner key)</span></label>
        <p className="dim tiny">Admins can delete other people's profiles. If the first profile was an old test one, the app owner can give you admin with the owner key.</p>
        <input placeholder="Owner key" type="password" value={ownerKey} onChange={(e) => setOwnerKey(e.target.value)} aria-label="Owner key" />
        <PinBox value={claimPin} onChange={setClaimPin} label="Your code" />
        <button className="btn ghost wide" disabled={busy || !ownerKey || claimPin.length !== 4}
          onClick={() => run(async () => { await accountApi({ op: "claimadmin", id: acct.id, pin: claimPin, key: ownerKey }); setOwnerKey(""); setClaimPin(""); await reload(); }, "You're an admin now.")}>Make me admin</button>
      </>}
      {acct.admin && list.length > 0 && <>
        <label>Delete someone's profile <span className="dim tiny">(admin)</span></label>
        <select value={aTarget} onChange={(e) => { setATarget(e.target.value); setAName(""); }} aria-label="Profile to delete">
          <option value="">Pick a name…</option>{list.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}</select>
        {aTarget && <>
          <p className="alert small">This erases their name, synced log, watch data and photos. It can't be undone.</p>
          <input placeholder={`Type ${list.find((n) => n.id === aTarget)?.name || "their name"} to confirm`} value={aName} onChange={(e) => setAName(e.target.value)} aria-label="Type their name to confirm" />
          <PinBox value={aPin} onChange={setAPin} label="Your code" />
          <button className="btn ghost wide" disabled={busy || !aName.trim() || aPin.length !== 4}
            onClick={() => run(async () => { await accountApi({ op: "delete", adminId: acct.id, adminPin: aPin, id: aTarget, confirm: aName }); setList((l) => l.filter((n) => n.id !== aTarget)); setATarget(""); setAName(""); setAPin(""); }, "That profile was deleted.")}>Delete that profile forever</button>
        </>}
      </>}
      {msg && <p className={msg.ok ? "dim small" : "alert small"}>{msg.text}</p>}
      <button className="btn ghost wide" disabled={busy} onClick={() => { if (!sure) { setSure(true); setTimeout(() => setSure(false), 4000); return; } run(signOut); }}>
        {sure ? "Tap again: save, sign out and clear this device" : "Sign out and clear this device"}</button>
      <p className="dim tiny">Use this on a shared phone or computer. Your log stays safe in the cloud under your name.</p>
      <button className="btn ghost wide" onClick={() => setDelOpen(!delOpen)}>{delOpen ? "Never mind" : "Delete my profile"}</button>
      {delOpen && (
        <div className="stack">
          <p className="alert small">This erases your name, your synced log, watch data and photos for good. It can't be undone. Back up first in Settings if you want a copy.</p>
          <input placeholder={`Type ${acct.name} to confirm`} value={delName} onChange={(e) => setDelName(e.target.value)} aria-label="Type your name to confirm" />
          <PinBox value={delPin} onChange={setDelPin} label="Your code" />
          <button className="btn solid wide" disabled={busy || !delName.trim() || delPin.length !== 4}
            onClick={() => run(async () => { await accountApi({ op: "delete", id: acct.id, pin: delPin, confirm: delName }); wipe(); })}>Delete my profile forever</button>
        </div>)}
    </div>
  );
}

function JoinSync({ onJoin }) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const go = async () => {
    setBusy(true); setErr("");
    try { await onJoin(code); } catch (e) { setErr(String(e.message || e)); }
    setBusy(false);
  };
  if (!open) return (
    <button className="btn ghost wide" style={{ marginBottom: 12 }} onClick={() => setOpen(true)}>
      Already use D1 Reload on another device?</button>
  );
  return (
    <div className="glass pad stack">
      <h2>Bring your log over</h2>
      <p className="dim small">On your other device, open Setup → Sync and copy the code shown there.</p>
      <input placeholder="XXXX-XXXX-XXXX-XXXX" value={code} autoCapitalize="characters"
        onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => e.key === "Enter" && go()} />
      <button className="btn accent wide" onClick={go} disabled={busy || !code.trim()}>{busy ? "Pulling your log…" : "Connect"}</button>
      {err && <p className="alert">{err}</p>}
    </div>
  );
}

/* ---------- add food ---------- */
/* ---------- logging a meal, in clear steps: 1 which meal, 2 add what you ate (or eat it again), 3 review and log ---------- */
// Everything you've logged, grouped back into meals, most-eaten first, so a regular meal is one tap.
function mealHistory(days, slot) {
  const seen = new Map();
  for (const k of Object.keys(days || {}).sort().reverse()) {
    const foods = days[k]?.foods || [];
    const groups = new Map();
    foods.forEach((f) => { const g = f.mealId || f.id; (groups.get(g) || groups.set(g, []).get(g)).push(f); });
    for (const items of groups.values()) {
      const meal = items[0].meal;
      const sig = meal + "|" + items.map((f) => String(f.name).toLowerCase()).sort().join("+");
      const cur = seen.get(sig);
      if (cur) cur.count++;
      else seen.set(sig, { sig, meal, count: 1, last: k, items });
    }
  }
  return [...seen.values()].sort((a, b) => (b.meal === slot) - (a.meal === slot) || b.count - a.count || (a.last < b.last ? 1 : -1));
}
const scaleItem = (f, x) => x === 1 ? f : ({ ...f, name: `${f.name} (${x}x)`, calories: Math.round(f.calories * x), protein: +(f.protein * x).toFixed(1), carbs: +(f.carbs * x).toFixed(1), fat: +(f.fat * x).toFixed(1), ...(f.qty ? { qty: +(f.qty * x).toFixed(2) } : {}) });
const histTitle = (items) => items[0].mealName ? items[0].mealName : items.length === 1 ? items[0].name : `${items[0].name.replace(/,.*$/, "")} + ${items.length - 1} more`;

function LogMeal({ data, setData, dayId, onDone, budget, budgetLeft, commit }) {
  const [slot, setSlot] = useState(guessMeal());
  const [tray, setTray] = useState([]);
  const [grade, setGrade] = useState(null);
  const [x, setX] = useState(1);
  const [mealName, setMealName] = useState("");
  const [editId, setEditId] = useState(null);
  const [all, setAll] = useState(false);
  const [round, setRound] = useState(0);   // changes after each add so the builder starts clean
  const [mode, setMode] = useState(null);   // null = ask "how do you want to add it?" each time
  const hist = useMemo(() => mealHistory(data.days, slot), [data.days, slot]);
  const shown = all ? hist.slice(0, 30) : hist.slice(0, 5);
  const [step, setStep] = useState(1);   // one question at a time: 1 which meal, 2 what you ate, 3 review
  const preppedLeft = (data.preps || []).filter((p) => servingsLeft(p) > 0);
  const [src, setSrc] = useState(preppedLeft.length ? "prepped" : hist.length ? "again" : "new");
  const leave = () => { if (!tray.length || window.confirm("Throw away the ingredients you added?")) onDone(); };
  const [askMore, setAskMore] = useState(false);   // the "add more or log it?" sheet after each add
  const stage = (items, g) => { setTray((t) => [...t, ...items.map((i) => ({ ...i, id: crypto.randomUUID() }))]); if (g) setGrade(g); setAskMore(true); };
  const sum = tray.reduce((a, f) => ({ cal: a.cal + (+f.calories || 0), p: a.p + (+f.protein || 0) }), { cal: 0, p: 0 });
  const finish = () => { commit(tray.map((f) => ({ ...f, meal: slot, ...(mealName.trim() ? { mealName: mealName.trim() } : {}) })), grade); onDone(); };
  return (
    <div className="steps fadein">
      {askMore && tray.length > 0 && createPortal(
        <div className="mealsheet-wrap" role="dialog" aria-label="Add more or log this meal" onClick={(e) => e.target === e.currentTarget && setAskMore(false)}>
          <div className="mealsheet">
            <div className="steptitle"><span className="stepnum">✓</span>Added to your {slot.toLowerCase()}</div>
            <div className="sheetitems">{tray.map((f) => <div key={f.id} className="row small"><span>{f.name}</span><span className="mono">{Math.round(f.calories)}</span></div>)}</div>
            <div className="row"><strong>{Math.round(sum.cal)} cal · {Math.round(sum.p)}g protein so far</strong></div>
            <div className="sheetask">What do you want to do next?</div>
            <button className="btn sheetdone" onClick={finish}><span className="sheetbig">✓ This meal is done</span><span className="sheetsm">Save it to my day</span></button>
            <button className="btn sheetmore" onClick={() => { setAskMore(false); setSrc("new"); setMode(null); setStep(2); }}><span className="sheetbig">+ Add another food</span><span className="sheetsm">Keep building this {slot.toLowerCase()}</span></button>
          </div>
        </div>, document.querySelector(".app") || document.body)}
      {step === 1 && <div className="stepbox">
        <div className="steptitle"><span className="stepnum">1</span>Which meal is this?</div>
        <div className="optlist">{MEALS.map((m) => <button key={m} className={slot === m ? "bigopt on" : "bigopt"} onClick={() => { setSlot(m); setStep(2); }}>{m}</button>)}</div>
        <button className="btn ghost wide" onClick={leave}>Cancel</button>
      </div>}

      {step === 2 && <div className="stepbox">
        <div className="steptitle"><span className="stepnum">2</span>What did you eat?</div>
        <div className="optlist">
          {preppedLeft.length > 0 && <button className={src === "prepped" ? "bigopt on" : "bigopt"} onClick={() => setSrc("prepped")}>Something I prepped<small>{preppedLeft.reduce((a, p) => a + servingsLeft(p), 0)} servings ready</small></button>}
          {hist.length > 0 && <button className={src === "again" ? "bigopt on" : "bigopt"} onClick={() => setSrc("again")}>Something I've had before</button>}
          <button className={src === "new" ? "bigopt on" : "bigopt"} onClick={() => setSrc("new")}>Something new</button>
        </div>
        {src === "again" && <div className="substep">
          <div className="subhead">Eat it again <span className="dim tiny">from your history</span></div>
          {hist.length === 0 ? <p className="dim tiny">Your meals will show up here after you log them, so a regular meal takes one tap.</p> : (
            <>
              <div className="row small"><span className="dim">Portion</span>
                <div className="chips" style={{ marginBottom: 0 }}>{[0.5, 1, 1.5, 2].map((v) => <button key={v} className={x === v ? "chip on" : "chip"} onClick={() => setX(v)}>{v}x</button>)}</div></div>
              {shown.map((h) => {
                const tot = h.items.reduce((m, f) => ({ c: m.c + f.calories, p: m.p + f.protein, cb: m.cb + f.carbs, f: m.f + f.fat }), { c: 0, p: 0, cb: 0, f: 0 });
                const d = new Date(h.last + "T12:00:00");
                return (
                  <div key={h.sig} className="histcard">
                    <div className="histinfo">
                      <div className="histwhen">{d.toLocaleDateString(undefined, { month: "short", day: "numeric" })} · {h.meal}{h.count > 1 ? ` · eaten ${h.count}x` : ""}</div>
                      <div className="histname">{h.items[0].mealName || h.items.map((f) => f.name.replace(/,\s*[\d.]+.*$/, "")).join(", ")}</div>
                      {h.items[0].mealName && <div className="dim tiny">{h.items.map((f) => f.name.replace(/,\s*[\d.]+.*$/, "")).join(", ")}</div>}
                      <div className="histmacros"><strong>{Math.round(tot.c * x)} cal</strong>
                        <span className="mP">P {Math.round(tot.p * x)}g</span><span className="mC">C {Math.round(tot.cb * x)}g</span><span className="mF">F {Math.round(tot.f * x)}g</span></div>
                    </div>
                    <GradeBadge items={h.items.map((f) => scaleItem(f, x))} />
                    <button className="plusbtn" aria-label={`Add ${histTitle(h.items)}`} onClick={() => { stage(h.items.map((f) => { const { id, at, u, mealId, ...rest } = f; return scaleItem(rest, x); })); }}>+</button>
                  </div>
                );
              })}
              {hist.length > 5 && <button className="chip" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show more (${Math.min(30, hist.length) - 5})`}</button>}
            </>
          )}
        </div>}
        {src === "prepped" && <div className="substep">
          <div className="subhead">Pick a prepped meal</div>
          {preppedLeft.map((pr) => { const ps = perServing(pr.ingredients, pr.servings); return (
            <div key={pr.id} className="histcard">
              <div className="histinfo"><div className="histname">{pr.name}</div>
                <div className="histmacros"><strong>{ps.calories} cal</strong><span className="mP">P {Math.round(ps.protein)}g</span><span className="dim tiny">{servingsLeft(pr)} of {pr.servings} left</span></div></div>
              <button className="plusbtn" aria-label={`Add one serving of ${pr.name}`} onClick={() => stage([servingItem(pr)])}>+</button>
            </div>); })}
        </div>}
        {src === "new" && <div className="substep">
          <AddFood key={round} bare mode0={mode} onMode={setMode} meal={slot} setMeal={setSlot} budget={budget} budgetLeft={budgetLeft} onCancel={leave}
            calib={data.calib || []} recipes={data.recipes || []} setData={setData}
            onCalib={(n) => setData((d) => ({ ...d, calib: [n, ...(d.calib || [])].slice(0, 12) }))}
            onAdd={(items, g) => { stage(items, g); setMode(null); setRound((r) => r + 1); }} />
        </div>}
        <div className="rowbtns">
          <GoBack onClick={() => setStep(1)} to="which meal" />
          {tray.length > 0 && <button className="btn solid wide" onClick={() => setStep(3)}>Review ({Math.round(sum.cal)} cal)</button>}
        </div>
      </div>}

      {step === 3 && <div className="stepbox">
        <div className="steptitle"><span className="stepnum">3</span>Your meal: review and log</div>
        {tray.length === 0 ? <p className="dim tiny">Nothing added yet. Add your ingredients above, one at a time. When you have them all, press Log this meal.</p> : (
          <>
            {tray.map((f) => {
              const canEdit = Array.isArray(f.per) && f.per.length === 4 && +f.qty > 0;
              const open = editId === f.id && canEdit;
              const st = f.unit === "g" ? 10 : f.unit === "oz" ? 0.5 : f.qty >= 2 ? 1 : 0.5;
              const setQty = (q) => { q = Math.max(0, Math.round(q * 100) / 100); setTray((t) => t.map((y) => y.id !== f.id ? y : ({ ...y, qty: q,
                name: `${y.baseName || y.name}, ${fmtQty(q, y.unit)}${y.raw ? " raw" : ""}`,
                calories: Math.round(y.per[0] * q), protein: +(y.per[1] * q).toFixed(1), carbs: +(y.per[2] * q).toFixed(1), fat: +(y.per[3] * q).toFixed(1) }))); };
              return (
                <div key={f.id} className="trayitem">
                  <div className="row small trayrow">
                    <span className={canEdit ? "tapable" : ""} style={{ flex: 1 }} onClick={() => canEdit && setEditId(open ? null : f.id)}>{f.name}{canEdit && <span className="dim tiny"> · tap to change</span>}</span>
                    <span className="fright"><span className="mono">{Math.round(f.calories)}</span>
                      <button className="icon" title="Remove" onClick={() => setTray((t) => t.filter((y) => y.id !== f.id))}><X size={15} /></button></span>
                  </div>
                  {open && (
                    <div className="stepper" style={{ marginBottom: 8 }}>
                      <button className="stepbtn" aria-label={`Less ${f.baseName || ""}`} onClick={() => setQty(f.qty - st)}>−</button>
                      <input type="number" inputMode="decimal" value={f.qty} aria-label="Edit amount" onChange={(e) => setQty(+e.target.value || 0)} />
                      <span className="dim small">{f.unit}</span>
                      <button className="stepbtn" aria-label={`More ${f.baseName || ""}`} onClick={() => setQty(f.qty + st)}>+</button>
                    </div>
                  )}
                </div>
              );
            })}
            <input placeholder="Name this meal (optional), like My usual breakfast" value={mealName} maxLength={50} onChange={(e) => setMealName(e.target.value)} aria-label="Meal name" />
            <div className="row"><strong>{slot}: {Math.round(sum.cal)} cal · {Math.round(sum.p)}g protein</strong><GradeBadge items={tray} /></div>
          </>
        )}
        <div className="rowbtns">
          <button className="btn ghost wide" onClick={() => setStep(2)}>Add more</button>
          <button className="btn solid wide" disabled={!tray.length} onClick={finish}>Log this meal</button>
        </div>
        <button className="btn ghost wide" onClick={leave}>Cancel</button>
      </div>}
    </div>
  );
}

function AddFood({ onAdd, onCancel, calib, onCalib, recipes, setData, budget, budgetLeft, meal: mealIn, setMeal: setMealIn, bare, mode0, onMode }) {
  const [mode, setModeRaw] = useState(mode0 === undefined ? "weigh" : mode0);
  const setMode = (k) => { setModeRaw(k); onMode && onMode(k); };
  const [mealOwn, setMealOwn] = useState(guessMeal());
  const meal = mealIn ?? mealOwn, setMeal = setMealIn ?? setMealOwn;
  return (
    <div className={bare ? "stack fadein" : "glass pad stack fadein"}>
      {!mode ? (
        <>
          <div className="subhead">How do you want to add it?</div>
          <div className="optlist">
            {[["weigh", "Search a food", "Type it in and pick an amount"], ["fruit", "Fruit", "Pick a fruit and a portion"], ["photo", "Take a photo", "Snap your plate"],
              ["scan", "Scan a barcode", "Packaged food"], ["label", "Read a nutrition label", "Photo of the label"], ["desc", "Describe it", "Tell me in your own words"], ["recipe", "A recipe", "One of your saved recipes"]].map(([k, l, h]) => (
              <button key={k} className="bigopt" onClick={() => setMode(k)}>{l}<small>{h}</small></button>))}
          </div>
        </>
      ) : (
        <GoBack onClick={() => setMode(null)} to="how I add it" />
      )}
      {mode === "meal" && <MealBuilder meal={meal} setMeal={setMeal} onAdd={onAdd} onCancel={onCancel} calib={calib} onCalib={onCalib} budget={budget} budgetLeft={budgetLeft} />}
      {mode === "recipe" && <Recipes recipes={recipes} setData={setData} meal={meal} setMeal={setMeal} onAdd={onAdd} onCancel={onCancel} />}
      {mode === "fruit" && <FruitIt meal={meal} setMeal={setMeal} onAdd={onAdd} onCancel={onCancel} />}
      {mode === "weigh" && <WeighIt meal={meal} setMeal={setMeal} onAdd={onAdd} onCancel={onCancel} />}
      {mode === "scan" && <ScanIt meal={meal} setMeal={setMeal} onAdd={onAdd} onCancel={onCancel} />}
      {mode === "label" && <LabelIt meal={meal} setMeal={setMeal} onAdd={onAdd} onCancel={onCancel} />}
      {mode === "photo" && <SnapIt meal={meal} setMeal={setMeal} onAdd={onAdd} onCancel={onCancel} calib={calib} onCalib={onCalib} />}
      {mode === "desc" && <DescribeIt meal={meal} setMeal={setMeal} onAdd={onAdd} onCancel={onCancel} />}
    </div>
  );
}

/* ---------- fruit portion calculator: pick a fruit, slide the amount, add it to the meal ---------- */
function FruitIt({ meal, setMeal, onAdd, onCancel }) {
  const [name, setName] = useState("Grapes");
  const f = FRUITS.find((x) => x.n === name) || FRUITS[0];
  const [qty, setQty] = useState(fruitStart(f));
  const pickFruit = (n) => { setName(n); setQty(fruitStart(FRUITS.find((x) => x.n === n) || FRUITS[0])); };
  const step = fruitStep(f), m = fruitMacros(f, qty);
  const label = `${qty} ${f.unit}${f.unit === "cup" || qty <= 1 ? "" : f.unit === "peach" ? "es" : "s"}`;
  return (
    <>
      <label>Choose your fruit</label>
      <select value={name} onChange={(e) => pickFruit(e.target.value)} aria-label="Fruit">
        {FRUITS.map((x) => <option key={x.n} value={x.n}>{x.n}</option>)}
      </select>
      <div className="row"><label style={{ margin: 0 }}>Portion size</label><strong className="mono">{label}</strong></div>
      <input type="range" min={step} max={f.max} step={step} value={qty} aria-label="Portion size" onChange={(e) => setQty(+e.target.value)} />
      <div className="quad">
        <div><div className="midnum" style={{ color: C.cal }}>{m.calories}</div><div className="dim tiny">Calories</div></div>
        <div><div className="midnum">{m.fiber}g</div><div className="dim tiny">Fiber</div></div>
        <div><div className="midnum" style={{ color: C.protein }}>{m.protein}g</div><div className="dim tiny">Protein</div></div>
      </div>
      <p className="dim tiny">Approximate values for fresh fruit. Actual sizes and weights vary.</p>
      <MealPick meal={meal} setMeal={setMeal} />
      <div className="rowbtns">
        <button className="btn ghost wide" onClick={onCancel}>Cancel</button>
        <button className="btn solid wide" disabled={!qty} onClick={() => onAdd([{ id: crypto.randomUUID(), meal, name: `${f.n}, ${fmtQty(qty, f.unit)}`, baseName: f.n, raw: false, unit: f.unit, qty,
          per: f.per.slice(0, 4), calories: m.calories, protein: m.protein, carbs: m.carbs, fat: m.fat }])}>Add to meal</button>
      </div>
    </>
  );
}

/* ---------- optional fasting: off by default for new logs, gated, never rewarded ---------- */
const fastingEnabled = (data) => data?.fastingOn ?? (((data?.fasts || []).length > 0) || !!data?.fast);
function fastGate(p) {
  const age = +p?.age, w = +p?.weight, h = +p?.heightIn;
  if (Number.isFinite(age) && age > 0 && age < 18) return { ok: false, reason: "Fasting isn't offered under 18. Growing bodies need regular meals." };
  if (w > 0 && h > 0) {
    const bmi = (w * 703) / (h * h);
    if (bmi < 18.5) return { ok: false, reason: "Fasting isn't offered when BMI is under 18.5. Regular meals come first." };
  }
  return { ok: true, reason: "" };
}
function fastCaution(hours, { trained = false, recovering = false } = {}) {
  if (hours >= 36) return { level: "stop", text: "That's 36+ hours. Break this fast now. If you feel dizzy, faint, or unwell, eat and get medical help." };
  if (hours >= 24) return { level: "warn", text: "Past 24 hours there is no extra credit for going longer, and the risks climb. Breaking it on plan is the win." };
  if (hours >= 20 && (trained || recovering)) return { level: "warn", text: recovering ? "You're in recovery mode. Eat, don't push the fast." : "You trained today. Don't push a long fast on top of it. Eat protein soon." };
  if (hours >= 20) return { level: "note", text: "Longer isn't better here. Same points whether you stop at 14 hours or 20." };
  return null;
}

/* ---------- lifting log: exercises -> sets of reps x weight ---------- */
const liftKey = (n) => String(n || "").trim().toLowerCase().replace(/\s+/g, " ");
const e1rm = (wt, reps) => (+wt > 0 && +reps > 0 ? +wt * (1 + Math.min(+reps, 30) / 30) : 0);   // Epley
const cleanSets = (sets) => (sets || []).filter((s) => +s.reps > 0 && +s.wt >= 0);
function exerciseNames(days) {
  const seen = new Map();
  for (const d of Object.values(days || {})) for (const l of d?.lifts || []) if (liftKey(l.name)) seen.set(liftKey(l.name), l.name.trim());
  return [...seen.values()].sort();
}
function lastSets(days, name, beforeKey) {
  const k = liftKey(name);
  const keys = Object.keys(days || {}).filter((d) => d < beforeKey).sort().reverse();
  for (const dk of keys) {
    const hit = (days[dk]?.lifts || []).find((l) => liftKey(l.name) === k && cleanSets(l.sets).length);
    if (hit) return { day: dk, sets: cleanSets(hit.sets) };
  }
  return null;
}
// Per exercise across days: best estimated 1RM per session, so the trend isn't thrown by one easy day.
function strengthSummary(days, sinceKey = "0000-00-00") {
  const by = new Map();
  for (const dk of Object.keys(days || {}).filter((d) => d >= sinceKey).sort()) {
    for (const l of days[dk]?.lifts || []) {
      const sets = cleanSets(l.sets); if (!sets.length) continue;
      const k = liftKey(l.name);
      const e = by.get(k) || { name: l.name.trim(), sessions: [] };
      e.sessions.push({ day: dk, best: Math.max(...sets.map((s) => e1rm(s.wt, s.reps))), volume: sets.reduce((a, s) => a + s.reps * s.wt, 0), top: Math.max(...sets.map((s) => +s.wt)) });
      by.set(k, e);
    }
  }
  return [...by.values()].map((e) => {
    const f = e.sessions[0], l = e.sessions[e.sessions.length - 1];
    return { name: e.name, sessions: e.sessions.length, first: Math.round(f.best), last: Math.round(l.best), best: Math.round(Math.max(...e.sessions.map((s) => s.best))),
      change: f.best > 0 && e.sessions.length > 1 ? Math.round(((l.best - f.best) / f.best) * 100) : null, volume: Math.round(e.sessions.reduce((a, s) => a + s.volume, 0)) };
  }).sort((a, b) => b.sessions - a.sessions);
}

// South Plains games for the panel: what's on today, then the next few. Past games drop off.
function spcView(games, nowMs = Date.now(), nUpcoming = 3) {
  const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
  const all = (games || []).filter((g) => g && g.start && !Number.isNaN(new Date(g.start).getTime())).sort((a, b) => new Date(a.start) - new Date(b.start));
  const today = all.filter((g) => sameDay(g.start, nowMs));
  const upcoming = all.filter((g) => new Date(g.start).getTime() > nowMs && !sameDay(g.start, nowMs)).slice(0, nUpcoming);
  return { today, upcoming, total: all.length };
}

/* ---------- accountability score: 100 points a day, built from habits ---------- */
// No points for eating less or fasting longer. Calorie points only land inside +/-10% of your budget.
const SCORE_MAX = { meals: 20, cal: 20, protein: 20, veg: 15, move: 10, water: 5, checkin: 10 };
const ON_TRACK = 70;
function dayScore(day, targets, profile = {}) {
  const d = day || {};
  const foods = d.foods || [];
  const cal = foods.reduce((a, f) => a + (+f.calories || 0), 0);
  const prot = foods.reduce((a, f) => a + (+f.protein || 0), 0);
  const meals = new Set(foods.map((f) => f.meal || "x")).size;
  const tCal = +targets?.calories || 0, tProt = +targets?.protein || 0;
  const stepGoal = (+profile.stepGoal || 6000) / (profile.recovering ? 2 : 1);
  const water = +d.water || 0, waterGoal = +profile.waterOz || 100;
  const moved = !!d.rest || (d.tags || []).length > 0 || (d.workouts || []).length > 0 || (d.sessions || []).length > 0 || (d.lifts || []).length > 0 || (+d.steps || 0) >= stepGoal;
  const parts = [
    { key: "meals", label: "Logged your meals", pts: meals >= 2 ? 20 : meals === 1 ? 10 : 0, hint: "Log at least two meals" },
    { key: "cal", label: "Inside your calorie range", pts: meals >= 2 && tCal > 0 && cal >= tCal * 0.9 && cal <= tCal * 1.1 ? 20 : 0, hint: "Land within 10% of your budget" },
    { key: "protein", label: "Hit your protein", pts: tProt > 0 ? Math.round(20 * Math.min(1, prot / (tProt * 0.9))) : 0, hint: "Reach 90% of your protein target" },
    { key: "veg", label: "Fiber and veggies", pts: d.veg ? 15 : 0, hint: "Tap when you've had your veggies, fruit or fiber" },
    { key: "move", label: d.rest ? "Recovery day" : "Right-sized activity", pts: moved ? 10 : 0, hint: "Train, walk, or log a rest day" },
    { key: "water", label: "Hydration", pts: water >= waterGoal ? 5 : 0, hint: "Reach your water goal" },
    { key: "checkin", label: "Group check-in", pts: d.checkin ? 10 : 0, hint: "Check in with your group" },
  ].map((p) => ({ ...p, max: SCORE_MAX[p.key], done: p.pts >= SCORE_MAX[p.key] }));
  return { total: parts.reduce((a, p) => a + p.pts, 0), parts, cal, prot };
}
// The 7 days ending at endKey, oldest first: true = on track (70+), false = logged but short, null = nothing logged.
function weekRecord(days, endKey, targetsFor, profile) {
  const [y, m, dd] = endKey.split("-").map(Number);
  const out = [];
  for (let i = 6; i >= 0; i--) {
    const dt = new Date(y, m - 1, dd - i);
    const k = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
    out.push(days?.[k] ? dayScore(days[k], targetsFor(days[k]), profile).total >= ON_TRACK : null);
  }
  return out;
}
const weekOnTrack = (days, endKey, targetsFor, profile) => weekRecord(days, endKey, targetsFor, profile).filter((x) => x === true).length;


/* ---------- 30-day challenges: one habit, thirty days, a final report ---------- */
// A day counts when it clears the habit. No points, and nothing about eating less or fasting longer.
const CHALLENGES = [
  { id: "board", name: "30 on the board", blurb: "Score 70+ every day.", pass: (sc) => sc.total >= ON_TRACK },
  { id: "protein", name: "Protein 30", blurb: "Hit your protein target daily.", pass: (sc) => sc.parts.find((x) => x.key === "protein")?.done },
  { id: "log", name: "Log every play", blurb: "Log at least two meals a day.", pass: (sc) => sc.parts.find((x) => x.key === "meals")?.done },
  { id: "move", name: "Move daily", blurb: "A workout, a walk, or a logged rest day.", pass: (sc) => sc.parts.find((x) => x.key === "move")?.done },
  { id: "water", name: "Water 30", blurb: "Reach your water goal daily.", pass: (sc) => sc.parts.find((x) => x.key === "water")?.done },
];
const ymdAdd = (key, n) => { const [y, m, d] = key.split("-").map(Number); const t = new Date(y, m - 1, d + n); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`; };
const ymdDiff = (a, b) => { const f = (k) => { const [y, m, d] = k.split("-").map(Number); return Date.UTC(y, m - 1, d); }; return Math.round((f(b) - f(a)) / 864e5); };
// Bronze 18 days, silver 24, gold 27 (60 / 80 / 90%).
const badgeFor = (hits) => (hits >= 27 ? "Gold" : hits >= 24 ? "Silver" : hits >= 18 ? "Bronze" : null);
function challengeStatus(ch, days, targetsFor, profile, todayKey) {
  const def = CHALLENGES.find((c) => c.id === ch?.id);
  if (!def) return null;
  const cells = [];
  for (let i = 0; i < 30; i++) {
    const k = ymdAdd(ch.start, i);
    let st = "future";
    if (k <= todayKey) {
      const day = days?.[k];
      const hit = !!day && !!def.pass(dayScore(day, targetsFor(day), profile));
      st = hit ? "hit" : k === todayKey ? "open" : "miss";
    }
    cells.push({ key: k, st });
  }
  const dayNo = Math.min(31, ymdDiff(ch.start, todayKey) + 1);
  const hits = cells.filter((c) => c.st === "hit").length;
  let best = 0, run = 0;
  for (const c of cells) { run = c.st === "hit" ? run + 1 : 0; best = Math.max(best, run); }
  let streak = 0;
  for (let i = cells.length - 1; i >= 0; i--) { if (cells[i].st === "future" || cells[i].st === "open") continue; if (cells[i].st === "hit") streak++; else break; }
  const weeks = [];
  for (let w = 0; w < 4; w++) { const seg = cells.slice(w * 7, w * 7 + 7); if (seg.every((c) => c.st !== "future" && c.st !== "open")) weeks.push({ n: w + 1, hits: seg.filter((c) => c.st === "hit").length, of: 7 }); }
  const finished = dayNo > 30;
  return { def, cells, dayNo: Math.max(1, Math.min(30, dayNo)), hits, best, streak, weeks, finished, badge: finished ? badgeFor(hits) : null, pct: Math.round((hits / 30) * 100) };
}

/* ---------- meal tiers: rated on the whole plate, never on a single food ---------- */
// cls per item: 1 = whole / minimally processed, 2 = mixed or lightly processed, 3 = heavily processed.
// The AI only sorts each item into a class; the tier itself is plain rules, so it's consistent and explainable.
const TIER_INFO = {
  1: { label: "Tier 1", name: "Whole foods", hue: "#22C55E" },
  2: { label: "Tier 2", name: "Mixed", hue: "#EAB308" },
  3: { label: "Tier 3", name: "Processed", hue: "#F97316" },
  off: { label: "Off-plan", name: "Outside budget", hue: "#EF4444" },
};
const WHOLE_RE = /\b(chicken breast|chicken|turkey|salmon|fish|shrimp|steak|sirloin|egg|eggs|broccoli|spinach|greens|salad|lettuce|vegetable|veggies|carrot|pepper|onion|tomato|cucumber|rice|oats|oatmeal|potato|sweet potato|beans|lentil|apple|banana|berries|orange|fruit|avocado|almonds|nuts|yogurt|cottage cheese|water)\b/i;
const PROC_RE = /\b(fries|chips|soda|candy|cookie|cake|donut|doughnut|pizza|nugget|hot dog|bacon|sausage|cereal|pop-?tart|ice cream|milkshake|fast food|burger|bun|frosted|fried|breaded|syrup|energy drink)\b/i;
function guessClass(name) {
  const n = String(name || "");
  if (PROC_RE.test(n)) return 3;
  if (WHOLE_RE.test(n)) return 1;
  return 2;
}
function tierMeal(items, cls, ctx = {}) {
  const its = (items || []).map((i) => ({ cal: Math.max(0, +i.calories || 0), p: Math.max(0, +i.protein || 0) }));
  const total = its.reduce((a, i) => a + i.cal, 0);
  const prot = its.reduce((a, i) => a + i.p, 0);
  const share = (k) => (total > 0 ? its.reduce((a, i, n) => a + ((cls?.[n] ?? 2) === k ? i.cal : 0), 0) / total : 0);
  const whole = share(1), proc = share(3);
  const proteinShare = total > 0 ? (prot * 4) / total : 0;
  const { budget, budgetLeft } = ctx;
  const haveBudget = Number.isFinite(budget) && budget > 0 && Number.isFinite(budgetLeft);
  const reasons = [];
  let tier;
  if (haveBudget && total > Math.max(0, budgetLeft) * 1.1 && total > 0.2 * budget) {
    tier = "off";
    reasons.push(`About ${Math.round(total - Math.max(0, budgetLeft))} cal more than you have left today.`);
  } else if (haveBudget && proc >= 0.6 && total > 0.35 * budget) {
    tier = "off";
    reasons.push("A large portion that's mostly processed food.");
  } else if (proc >= 0.5) {
    tier = 3; reasons.push(`${Math.round(proc * 100)}% of the calories are heavily processed.`);
  } else if (whole >= 0.7 && proc <= 0.1 && proteinShare >= 0.15) {
    tier = 1; reasons.push("Mostly whole foods with solid protein.");
  } else {
    tier = 2;
    reasons.push(whole >= 0.7 ? "Mostly whole foods, but protein is on the light side." : "A mix of whole and processed foods.");
  }
  // Portion note: the same food reads differently at different sizes.
  if (tier !== "off" && haveBudget && total > 0 && total > Math.max(0, budgetLeft)) reasons.push("Slightly over what's left today. A smaller portion would keep it on plan.");
  return { tier, reasons, whole: Math.round(whole * 100), processed: Math.round(proc * 100), cal: Math.round(total) };
}

/* ---------- build a whole meal from several items, then optionally rate its tier ---------- */
function TierBox({ grade }) {
  if (!grade) return null;
  const ti = TIER_INFO[grade.tier];
  if (!ti) return <div className="gradebox"><strong>{grade.verdict}</strong><p className="dim tiny">{grade.why}</p></div>;
  return (
    <div className="gradebox tierbox fadein" style={{ "--tier": ti.hue }}>
      <strong><span className="tierpill">{ti.label}</span> {ti.name}</strong>
      <p className="dim tiny">{grade.why}</p>
      {grade.tip && <p className="tiny"><b>To move up:</b> {grade.tip}</p>}
    </div>
  );
}
/* ---------- school grades: every food and meal gets an A+ to F automatically ---------- */
// Grade one food or a whole meal (several foods). The processing class comes from the food names, weighted by calories.
// A meal from the built-in list is never counted as heavily processed just because its name says "burger".
function gradeItems(list, share) {
  const sum = list.reduce((a, f) => ({ calories: a.calories + (+f.calories || 0), protein: a.protein + (+f.protein || 0), carbs: a.carbs + (+f.carbs || 0), fat: a.fat + (+f.fat || 0) }), { calories: 0, protein: 0, carbs: 0, fat: 0 });
  if (sum.calories <= 0) return null;
  const classOf = (f) => ingredientClass(f.baseName || f.name, (n) => FOODS.some((x) => x.n === n)) ?? (f.effort ? Math.min(2, guessClass(f.name)) : guessClass(f.name));
  const cls = list.reduce((a, f) => a + classOf(f) * (+f.calories || 0), 0) / sum.calories;
  return gradeFood(sum, cls < 1.5 ? 1 : cls > 2.4 ? 3 : 2, { ...GRADE_CTX, share, addon: list.every((f) => isAddon(f.baseName || f.name)), names: list.map((f) => f.baseName || f.name).join(" ") });
}
function GradeBadge({ food, items, share }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(null);
  const ref = useRef(null), dropRef = useRef(null);
  // The box is drawn on top of the page (not inside the card), so no card can clip it. It sits right under the grade.
  const place = () => {
    const r = ref.current?.getBoundingClientRect(); if (!r) return;
    const w = Math.min(320, window.innerWidth - 24);
    setPos({ top: r.bottom + 6, left: Math.max(12, Math.min(r.right - w, window.innerWidth - w - 12)), width: w });
  };
  useEffect(() => {
    if (!open) return;
    place();
    const off = (e) => { if (!ref.current?.contains(e.target) && !dropRef.current?.contains(e.target)) setOpen(false); };
    const close = () => setOpen(false);
    document.addEventListener("pointerdown", off);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => { document.removeEventListener("pointerdown", off); window.removeEventListener("scroll", close, true); window.removeEventListener("resize", close); };
  }, [open]);
  const list = items || [food];
  const g = gradeItems(list, share);
  if (!g) return null;
  const tone = gradeTone(g.letter);
  return (
    <span className="gradewrap" ref={ref} style={{ "--g": tone }}>
      <button className={open ? "grade open" : "grade"} aria-expanded={open} aria-label={`Grade ${g.letter}. Tap to see why.`}
        onClick={(e) => { e.stopPropagation(); setOpen(!open); }}>{g.letter}<span className="gcaret">{open ? "▴" : "▾"}</span></button>
      {open && pos && createPortal(
        <div className="gradedrop" ref={dropRef} style={{ "--g": tone, top: pos.top, left: pos.left, width: pos.width }} role="region" aria-label="Why this grade" onClick={(e) => e.stopPropagation()}>
          <div className="gd-head"><strong>{g.letter}</strong><span>{g.score} out of 100</span></div>
          <div className="gd-tier">{g.tier.name}</div>
          {g.parts.map((p) => {
            const f = p.pts / p.max;
            return (
              <div key={p.key} className="gd-row">
                <div className="gd-line"><span>{f >= 0.85 ? "✓" : f >= 0.5 ? "~" : "✗"} {p.label}</span><span className="mono">{p.pts}/{p.max}</span></div>
                <div className="gd-bar"><div style={{ width: `${Math.round(f * 100)}%`, background: f >= 0.85 ? "#22C55E" : f >= 0.5 ? "#EAB308" : "#EF4444" }} /></div>
                <div className="gd-note">{p.note}</div>
              </div>
            );
          })}
          {g.tip && <div className="gd-tip"><strong>To move up:</strong> {g.tip}</div>}
          <div className="gd-foot">Health comes first: how whole the food is, protein, portion size, added sugar and fat quality, against your daily goal. Good health is what keeps the weight off.</div>
        </div>, document.querySelector(".app") || document.body)}
    </span>
  );
}

function MealBuilder({ meal, setMeal, onAdd, onCancel, calib, onCalib, budget, budgetLeft }) {
  const [items, setItems] = useState([]);
  const [adding, setAdding] = useState(null);   // null | "weigh" | "label" | "photo" | "desc"
  const [grading, setGrading] = useState(false);
  const [grade, setGrade] = useState(null);
  const [err, setErr] = useState("");
  const noop = () => {};

  const [addKey, setAddKey] = useState(0);
  // Ingredient mode stays open and clears, so you can add the next ingredient straight away.
  const addItems = (its) => { setItems((x) => [...x, ...its]); setGrade(null); setAddKey((k) => k + 1); setAdding((a) => (a === "weigh" ? a : null)); };
  const removeItem = (i) => { setItems((x) => x.filter((_, n) => n !== i)); setGrade(null); };
  const tot = sumMacros(items);

  const gradeIt = async () => {
    setGrading(true); setErr("");
    let cls = null, tip = "";
    try {
      const p = await askClaude([{ type: "text", text: `Sort each food in this meal by how processed it is. 1 = whole or minimally processed (meat, fish, eggs, vegetables, fruit, plain rice/oats/potatoes, beans, plain dairy, nuts). 2 = mixed or lightly processed (bread, pasta, sauces, cheese, restaurant dishes made from real ingredients). 3 = heavily processed (fried fast food, chips, candy, soda, pastries, packaged snacks, processed meats).
Never call any food "bad". Then give one friendly tip for making this same meal more whole-food (a swap or portion tweak, not eating less overall).

Items:
${items.map((i, n) => `${n}. ${i.name} (${Math.round(i.calories)} cal, ${Math.round(i.protein)}g protein)`).join("\n")}

Respond with ONLY JSON: {"classes":[one number 1-3 per item, in order],"tip":"one short sentence"}` }], 600);
      if (Array.isArray(p.classes) && p.classes.length === items.length) cls = p.classes.map((x) => (x === 1 || x === 3 ? x : 2));
      tip = typeof p.tip === "string" ? p.tip.slice(0, 200) : "";
    } catch { /* fall back to the offline guess below */ }
    if (!cls) { cls = items.map((i) => guessClass(i.name)); setErr("Couldn't reach the AI, so this tier is a quick estimate from the food names."); }
    const r = tierMeal(items, cls, { budget, budgetLeft });
    setGrade({ tier: r.tier, why: r.reasons.join(" "), tip, cls });
    setGrading(false);
  };

  return (
    <>
      {items.length > 0 && (
        <div className="ingredients">
          {items.map((i, n) => (
            <div key={n} className="row small ingrow">
              <span style={{ flex: 1 }}>{i.name}</span>
              <span className="mono dim">{Math.round(i.calories)}</span>
              <button className="icon" onClick={() => removeItem(n)}><X size={13} /></button>
            </div>
          ))}
          <div className="row small" style={{ paddingTop: 8 }}>
            <strong>Total</strong>
            <span className="mono">{Math.round(tot[0]).toLocaleString()} cal · {Math.round(tot[1])}p · {Math.round(tot[2])}c · {Math.round(tot[3])}f</span>
          </div>
        </div>
      )}

      {adding ? (
        <div className="subpanel stack">
          <div className="chips">
            {[["scan", "Scan"], ["weigh", "Ingredient"], ["label", "Label"], ["photo", "Photo"], ["desc", "Describe"]].map(([k, l]) => (
              <button key={k} className={adding === k ? "chip on" : "chip"} onClick={() => setAdding(k)}>{l}</button>))}
          </div>
          {adding === "weigh" && <WeighIt key={addKey} focus={addKey > 0} meal={meal} setMeal={noop} hideMeal cta="Add to meal" onAdd={addItems} onCancel={() => setAdding(null)} />}
          {adding === "scan" && <ScanIt meal={meal} setMeal={noop} hideMeal cta="Add to meal" onAdd={addItems} onCancel={() => setAdding(null)} />}
          {adding === "label" && <LabelIt meal={meal} setMeal={noop} hideMeal cta="Add to meal" onAdd={addItems} onCancel={() => setAdding(null)} />}
          {adding === "photo" && <SnapIt meal={meal} setMeal={noop} hideMeal cta="Add to meal" onAdd={addItems} onCancel={() => setAdding(null)} calib={calib} onCalib={onCalib} />}
          {adding === "desc" && <DescribeIt meal={meal} setMeal={noop} hideMeal cta="Add to meal" onAdd={addItems} onCancel={() => setAdding(null)} />}
        </div>
      ) : (
        <button className="btn ghost wide" onClick={() => setAdding("weigh")}>+ Add item</button>
      )}

      {items.length > 0 && (
        <button className="btn accent wide" onClick={gradeIt} disabled={grading}>{grading ? "Rating…" : grade ? "Re-rate this meal" : "Rate this meal"}</button>
      )}
      <TierBox grade={grade} />
      {err && <p className="alert">{err}</p>}

      <MealPick meal={meal} setMeal={setMeal} />
      <div className="rowbtns">
        <button className="btn ghost wide" onClick={onCancel}>Cancel</button>
        <button className="btn solid wide" disabled={!items.length} onClick={() => onAdd(items, grade)}>
          Add {items.length ? `${items.length} item${items.length > 1 ? "s" : ""}` : "items"} to this meal
        </button>
      </div>
    </>
  );
}

/* ---------- recipes: home-cooked dishes, logged by the gram ---------- */
const sumMacros = (items) => items.reduce((a, i) => [a[0] + (+i.calories || 0), a[1] + (+i.protein || 0), a[2] + (+i.carbs || 0), a[3] + (+i.fat || 0)], [0, 0, 0, 0]);

function Recipes({ recipes, setData, meal, setMeal, onAdd, onCancel }) {
  const [building, setBuilding] = useState(null);   // null | "new" | a recipe being edited
  const [pick, setPick] = useState(null);
  const [by, setBy] = useState("g");
  const [amt, setAmt] = useState("");

  if (building) return (
    <RecipeBuilder initial={building === "new" ? null : building}
      onDone={(r) => {
        if (r) setData((d) => ({ ...d, recipes: [...(d.recipes || []).filter((x) => x.id !== r.id), { ...r, u: Date.now() }] }));
        setBuilding(null);
      }} />
  );

  if (pick) {
    const tot = sumMacros(pick.items);
    const div = by === "g" ? pick.cookedG : pick.servings;
    const per = tot.map((v) => v / (div || 1));
    const n = +amt || 0;
    const m = per.map((v) => v * n);
    const unit = by === "g" ? "g" : "serving";
    return (
      <>
        <div className="row"><h2>{pick.name}</h2><button className="icon" onClick={() => setPick(null)}><X size={16} /></button></div>
        <p className="dim tiny">Whole recipe: {Math.round(tot[0]).toLocaleString()} cal · {Math.round(tot[1])}g protein
          {pick.cookedG ? ` · ${pick.cookedG}g finished` : ""}{pick.servings ? ` · ${pick.servings} servings` : ""}</p>
        {pick.cookedG > 0 && pick.servings > 0 && (
          <div className="chips">
            <button className={by === "g" ? "chip on" : "chip"} onClick={() => setBy("g")}>By weight</button>
            <button className={by === "serving" ? "chip on" : "chip"} onClick={() => setBy("serving")}>By servings</button>
          </div>
        )}
        <div className="row gap">
          <input autoFocus type="number" inputMode="decimal" placeholder={by === "g" ? "Grams on your plate" : "Servings"}
            value={amt} onChange={(e) => setAmt(e.target.value)} />
          <span className="dim small">{by === "g" ? "g" : "servings"}</span>
        </div>
        <div className="quad">
          {[["calories", m[0]], ["protein", m[1]], ["carbs", m[2]], ["fat", m[3]]].map(([l, v], i) => (
            <div key={l}><div className="midnum" style={{ color: [C.cal, C.protein, C.carbs, C.fat][i] }}>{Math.round(v)}</div><div className="dim tiny">{l}</div></div>))}
        </div>
        <MealPick meal={meal} setMeal={setMeal} />
        <div className="rowbtns">
          <GoBack onClick={() => setPick(null)} to="the list" />
          <button className="btn solid wide" disabled={!n} onClick={() => onAdd([{
            id: crypto.randomUUID(), meal, name: `${pick.name}, ${fmtQty(amt, unit)}`,
            baseName: pick.name, unit, qty: n, per: per.map((v) => +v.toFixed(4)),
            calories: Math.round(m[0]), protein: +m[1].toFixed(1), carbs: +m[2].toFixed(1), fat: +m[3].toFixed(1) }])}>Add to meal</button>
        </div>
      </>
    );
  }

  return (
    <>
      {!recipes.length && <p className="dim small">Build a dish once — chili, a casserole, overnight oats — and log any portion of it by weight after that.</p>}
      {recipes.map((r) => {
        const t = sumMacros(r.items);
        return (
          <div key={r.id} className="recipeRow">
            <button className="listbtn" style={{ flex: 1 }} onClick={() => { setPick(r); setBy(r.cookedG ? "g" : "serving"); setAmt(""); }}>
              {r.name}
              <span className="dim tiny" style={{ display: "block" }}>
                {r.cookedG ? `${Math.round((t[0] / r.cookedG) * 100)} cal per 100g` : `${Math.round(t[0] / r.servings)} cal per serving`}
              </span>
            </button>
            <button className="icon" title="Edit" onClick={() => setBuilding(r)}>✎</button>
            <button className="icon" title="Delete" onClick={() => setData((d) => ({ ...d, deleted: tombstone(d, "recipe:" + r.id),
              recipes: (d.recipes || []).filter((x) => x.id !== r.id) }))}><X size={15} /></button>
          </div>
        );
      })}
      <div className="rowbtns">
        <button className="btn ghost wide" onClick={onCancel}>Cancel</button>
        <button className="btn accent wide" onClick={() => setBuilding("new")}>+ New recipe</button>
      </div>
    </>
  );
}

function RecipeBuilder({ initial, onDone }) {
  const [name, setName] = useState(initial?.name || "");
  const [items, setItems] = useState(initial?.items || []);
  const [cookedG, setCookedG] = useState(initial?.cookedG ? String(initial.cookedG) : "");
  const [servings, setServings] = useState(initial?.servings ? String(initial.servings) : "");
  const [adding, setAdding] = useState(initial ? null : "weigh");
  const noop = () => {};
  const tot = sumMacros(items);
  const addItems = (its) => { setItems((x) => [...x, ...its]); setAdding(null); };
  const ready = name.trim() && items.length && (+cookedG > 0 || +servings > 0);

  return (
    <>
      <h2>{initial ? "Edit recipe" : "New recipe"}</h2>
      <input placeholder="Name it — e.g. Turkey chili" value={name} onChange={(e) => setName(e.target.value)} />

      {items.length > 0 && (
        <div className="ingredients">
          {items.map((i, n) => (
            <div key={i.id || n} className="row small ingrow">
              <span style={{ flex: 1 }}>{i.name}</span>
              <span className="mono dim">{Math.round(i.calories)}</span>
              <button className="icon" onClick={() => setItems((x) => x.filter((_, k) => k !== n))}><X size={13} /></button>
            </div>
          ))}
          <div className="row small" style={{ paddingTop: 8 }}>
            <strong>Total</strong>
            <span className="mono">{Math.round(tot[0]).toLocaleString()} cal · {Math.round(tot[1])}p · {Math.round(tot[2])}c · {Math.round(tot[3])}f</span>
          </div>
        </div>
      )}

      {adding ? (
        <div className="subpanel stack">
          <div className="chips">
            {[["weigh", "Ingredient"], ["label", "Label"], ["desc", "Describe"]].map(([k, l]) => (
              <button key={k} className={adding === k ? "chip on" : "chip"} onClick={() => setAdding(k)}>{l}</button>))}
          </div>
          <p className="dim tiny">Weigh ingredients before they go in. For meat, pick a raw USDA entry or tick "Weighed raw". Don't forget the oil.</p>
          {adding === "weigh" && <WeighIt meal="Dinner" setMeal={noop} hideMeal cta="Add" onAdd={addItems} onCancel={() => setAdding(null)} />}
          {adding === "label" && <LabelIt meal="Dinner" setMeal={noop} hideMeal cta="Add" onAdd={addItems} onCancel={() => setAdding(null)} />}
          {adding === "desc" && <DescribeIt meal="Dinner" setMeal={noop} hideMeal cta="Add" onAdd={addItems} onCancel={() => setAdding(null)} />}
        </div>
      ) : (
        <button className="btn ghost wide" onClick={() => setAdding("weigh")}>+ Add ingredient</button>
      )}

      <div className="subpanel stack">
        <div className="row gap"><label style={{ margin: 0, flex: 1 }}>Finished weight</label>
          <input className="mini" type="number" inputMode="decimal" placeholder="grams" value={cookedG} onChange={(e) => setCookedG(e.target.value)} /></div>
        <p className="dim tiny">Weigh the full pot when it's done, then subtract what the empty pot weighs. Cooking drives off water, so this — not the raw total — is what makes each portion exact.</p>
        <div className="row gap"><label style={{ margin: 0, flex: 1 }}>Or servings it makes</label>
          <input className="mini" type="number" inputMode="decimal" placeholder="e.g. 6" value={servings} onChange={(e) => setServings(e.target.value)} /></div>
      </div>

      <div className="rowbtns">
        <button className="btn ghost wide" onClick={() => onDone(null)}>Cancel</button>
        <button className="btn solid wide" disabled={!ready} onClick={() => onDone({
          id: initial?.id || crypto.randomUUID(), name: name.trim(), items,
          cookedG: +cookedG || 0, servings: +servings || 0 })}>Save recipe</button>
      </div>
    </>
  );
}

const MealPick = ({ meal, setMeal }) => (
  <div className="chips mealpick">{MEALS.map((m) => <button key={m} className={meal === m ? "chip on" : "chip"} onClick={() => setMeal(m)}>{m}</button>)}</div>
);

function Scanner({ onCode, onClose }) {
  const ref = useRef(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    let stream, raf, stop = false, last = "", seen = 0, lastAt = 0;
    // A code counts once two reads in a row agree, so a smudge can't log the wrong food.
    const hit = (code) => {
      if (!code) return false;
      seen = code === last ? seen + 1 : 1; last = code;
      if (seen >= 2) { stop = true; try { navigator.vibrate?.(30); } catch { /* fine */ } onCode(code); return true; }
      return false;
    };
    (async () => {
      try {
        // Chrome and Android have a built-in reader. iPhones don't, so we read the frames ourselves.
        const det = "BarcodeDetector" in window ? new window.BarcodeDetector({ formats: ["ean_13", "ean_8", "upc_a", "upc_e", "code_128"] }) : null;
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
        ref.current.srcObject = stream;
        await ref.current.play();
        const cv = document.createElement("canvas"), cx = cv.getContext("2d", { willReadFrequently: true });
        const tick = async () => {
          if (stop) return;
          const now = Date.now();
          if (now - lastAt > 110) {
            lastAt = now;
            try {
              const v = ref.current;
              if (det) { const codes = await det.detect(v); if (hit(codes[0]?.rawValue)) return; }
              else if (v.videoWidth) {
                cv.width = Math.min(1280, v.videoWidth); cv.height = Math.round((cv.width * v.videoHeight) / v.videoWidth);
                cx.drawImage(v, 0, 0, cv.width, cv.height);
                const img = cx.getImageData(0, 0, cv.width, cv.height);
                if (hit(decodeFrame(img.data, cv.width, cv.height))) return;
              }
            } catch { /* frame not ready */ }
          }
          raf = requestAnimationFrame(tick);
        };
        tick();
      } catch {
        setErr("Couldn't open the camera. Allow camera access in your browser settings, or type the number under the barcode.");
      }
    })();
    return () => { stop = true; cancelAnimationFrame(raf); stream?.getTracks().forEach((t) => t.stop()); };
  }, [onCode]);

  return (
    <div className="qbox">
      <div className="scanwrap"><video ref={ref} className="shot" playsInline muted /><div className="scanline" /></div>
      <p className="dim tiny">Hold the barcode flat, about a hand's width away, with light on it.</p>
      {err && <p className="alert">{err}</p>}
      <button className="btn ghost wide" onClick={onClose}>Close scanner</button>
    </div>
  );
}

// Scan the barcode on a package and pull its nutrition: per serving when the package says, plus fiber, sugar and sodium.
function ScanIt({ meal, setMeal, onAdd, onCancel, hideMeal, cta = "Add to meal" }) {
  const [scanning, setScanning] = useState(true);
  const [food, setFood] = useState(null);
  const [note, setNote] = useState("");
  const [bc, setBc] = useState("");
  const [qty, setQty] = useState("1");
  const [unit, setUnit] = useState("s");   // s = servings, g = grams

  const lookup = async (codeIn) => {
    const code = String(codeIn || bc).trim();
    if (!code) return;
    setScanning(false); setNote("Looking it up…"); setFood(null);
    try {
      const d = await foodApi({ op: "barcode", barcode: code });
      if (d.food) { setFood(d.food); setNote(""); setUnit(d.food.s ? "s" : "g"); setQty(d.food.s ? "1" : "100"); }
      else setNote(d.reason || "Not found.");
    } catch { setNote("The lookup didn't go through. Check your connection and try again."); }
  };
  const again = () => { setFood(null); setNote(""); setBc(""); setScanning(true); };

  const n = +qty || 0;
  const grams = food ? (unit === "s" ? n * (food.s?.g || 0) : n) : 0;
  const tot = food ? food.m.map((v) => (v * grams) / 100) : [0, 0, 0, 0];
  const ex = food?.extra ? { fiber: (food.extra.fiber * grams) / 100, sugar: (food.extra.sugar * grams) / 100, sodium: (food.extra.sodiumMg * grams) / 100 } : null;
  const asFood = food ? { name: food.name, calories: tot[0], protein: tot[1], carbs: tot[2], fat: tot[3] } : null;

  return (
    <>
      {scanning && <Scanner onClose={() => setScanning(false)} onCode={(c) => { setBc(c); lookup(c); }} />}
      {!scanning && !food && (
        <>
          <button className="btn accent wide" onClick={again}>Scan a barcode</button>
          <div className="row gap">
            <input placeholder="Or type the number under it" value={bc} inputMode="numeric" onChange={(e) => setBc(e.target.value)} onKeyDown={(e) => e.key === "Enter" && lookup()} />
            <button className="btn ghost" onClick={() => lookup()} disabled={!bc.trim()}>Look up</button>
          </div>
        </>
      )}
      {note && <p className={/Looking/.test(note) ? "dim tiny" : "alert"}>{note}</p>}
      {food && (
        <div className="fadein stack">
          <div className="row"><strong>{food.name}</strong>{asFood && grams > 0 && <GradeBadge food={asFood} />}</div>
          <p className="dim tiny">From the package label{food.size ? ` · serving: ${food.size}` : ""}{!food.s ? " · no serving size on file, so enter grams" : ""}</p>
          <div className="row gap">
            <input type="number" inputMode="decimal" step={unit === "s" ? "0.25" : "1"} value={qty} onChange={(e) => setQty(e.target.value)} aria-label="Amount" />
            <div className="chips">
              {food.s && <button className={unit === "s" ? "chip on" : "chip"} onClick={() => { setUnit("s"); setQty("1"); }}>servings</button>}
              <button className={unit === "g" ? "chip on" : "chip"} onClick={() => { setUnit("g"); setQty(String(Math.round(food.s?.g || 100))); }}>grams</button>
            </div>
          </div>
          <div className="quad">
            {[["calories", tot[0]], ["protein", tot[1]], ["carbs", tot[2]], ["fat", tot[3]]].map(([l, v], i) => (
              <div key={l}><div className="midnum" style={{ color: [C.cal, C.protein, C.carbs, C.fat][i] }}>{Math.round(v)}</div><div className="dim tiny">{l}</div></div>))}
          </div>
          {ex && <p className="dim tiny">Fiber {Math.round(ex.fiber)}g · Sugar {Math.round(ex.sugar)}g · Sodium {Math.round(ex.sodium)}mg</p>}
          {!hideMeal && <MealPick meal={meal} setMeal={setMeal} />}
          <button className="btn ghost wide" onClick={again}>Scan a different one</button>
        </div>
      )}
      <div className="rowbtns">
        <button className="btn ghost wide" onClick={onCancel}>Cancel</button>
        <button className="btn solid wide" disabled={!food || !(grams > 0)} onClick={() => {
          const perG = food.m.map((v) => v / 100);
          const useS = unit === "s";
          onAdd([{ id: crypto.randomUUID(), meal,
            name: `${food.name}, ${useS ? fmtQty(n, "serving") : fmtQty(n, "g")}`,
            baseName: food.name, unit: useS ? "serving" : "g", qty: n,
            per: perG.map((v) => +(v * (useS ? food.s.g : 1)).toFixed(4)),
            calories: Math.round(tot[0]), protein: +tot[1].toFixed(1), carbs: +tot[2].toFixed(1), fat: +tot[3].toFixed(1) }]);
        }}>{cta}</button>
      </div>
    </>
  );
}

function LabelIt({ meal, setMeal, onAdd, onCancel, hideMeal, cta = "Add to meal" }) {
  const [img, setImg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [panel, setPanel] = useState(null);
  const [servings, setServings] = useState("1");
  const [err, setErr] = useState("");

  const pickFile = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const b64 = await new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(r.result.split(",")[1]); r.onerror = () => rej(); r.readAsDataURL(f);
    });
    setImg({ data: b64, type: f.type, url: URL.createObjectURL(f) });
    setPanel(null); setErr("");
  };

  const read = async () => {
    setBusy(true); setErr("");
    try {
      const p = await askClaude([
        { type: "image", source: { type: "base64", media_type: img.type, data: img.data } },
        { type: "text", text: `This is a photograph of a Nutrition Facts panel. Transcribe it exactly as printed. Do not estimate, infer, or correct anything - if a number is unreadable, use null rather than guessing.

Respond with ONLY JSON:
{"name":"product name if visible, else null","servingSize":"the serving size exactly as printed, e.g. 2/3 cup (55g)","servingGrams":the serving weight in grams as a number, or null if not printed,"servingsPerContainer":number or null,"calories":number,"protein":number,"carbs":number,"fat":number}

The macro numbers are PER SERVING, exactly as the panel states them.` }]);
      if (!p.calories) throw new Error();
      setPanel(p);
    } catch { setErr("Couldn't read that panel. Get closer, straight on, good light."); }
    setBusy(false);
  };

  const n = +servings || 0;
  const total = panel ? {
    calories: Math.round(panel.calories * n), protein: Math.round((panel.protein || 0) * n),
    carbs: Math.round((panel.carbs || 0) * n), fat: Math.round((panel.fat || 0) * n),
  } : null;

  return (
    <>
      {!img ? (
        <>
          <label className="dropzone">Photograph the Nutrition Facts panel
            <input type="file" accept="image/*" capture="environment" onChange={pickFile} style={{ display: "none" }} /></label>
          <p className="dim tiny">Fill the frame with the panel and shoot straight on. This reads the printed numbers rather than estimating, so it's the most accurate way to log anything packaged.</p>
        </>
      ) : (
        <>
          <img src={img.url} alt="Nutrition label" className="shot" />
          {!panel && <button className="btn accent wide" onClick={read} disabled={busy}>{busy ? "Reading the panel…" : "Read this label"}</button>}
        </>
      )}

      {panel && (
        <div className="fadein stack">
          <input value={panel.name || ""} placeholder="Product name"
            onChange={(e) => setPanel((p) => ({ ...p, name: e.target.value }))} />
          <p className="dim tiny">
            Panel says: {panel.calories} cal per serving{panel.servingSize ? ` (${panel.servingSize})` : ""}
            {panel.servingsPerContainer ? ` · ${panel.servingsPerContainer} servings per container` : ""}
          </p>
          <div className="row"><label>How many servings did you eat?</label>
            <input className="mini" type="number" step="0.25" inputMode="decimal" value={servings}
              onChange={(e) => setServings(e.target.value)} /></div>
          <div className="quad">
            {[["calories", total.calories], ["protein", total.protein], ["carbs", total.carbs], ["fat", total.fat]].map(([l, v], i) => (
              <div key={l}><div className="midnum" style={{ color: [C.cal, C.protein, C.carbs, C.fat][i] }}>{v}</div><div className="dim tiny">{l}</div></div>))}
          </div>
          {!hideMeal && <MealPick meal={meal} setMeal={setMeal} />}
        </div>
      )}

      {err && <p className="alert">{err}</p>}
      <div className="rowbtns">
        <button className="btn ghost wide" onClick={onCancel}>Cancel</button>
        <button className="btn solid wide" disabled={!panel || !n} onClick={() => onAdd([{
          id: crypto.randomUUID(), meal,
          name: `${panel.name || "Packaged food"}, ${fmtQty(servings, "serving")}`,
          baseName: panel.name || "Packaged food", unit: "serving", qty: n,
          per: [panel.calories, panel.protein || 0, panel.carbs || 0, panel.fat || 0],
          ...total }])}>{cta}</button>
      </div>
    </>
  );
}

function WeighIt({ meal, setMeal, onAdd, onCancel, hideMeal, focus = false, cta = "Add to meal" }) {
  const [q, setQ] = useState(""); const [pick, setPick] = useState(null);
  const [amt, setAmt] = useState(""); const [unit, setUnit] = useState("g"); const [raw, setRaw] = useState(false);
  const [remote, setRemote] = useState([]); const [branded, setBranded] = useState([]); const [searching, setSearching] = useState(false); const [searchErr, setSearchErr] = useState("");
  const [bc, setBc] = useState(""); const [note, setNote] = useState(""); const [scanning, setScanning] = useState(false);

  // The dropdown fills as you type ("egg" -> Eggs ...) and shows common foods before you type anything.
  const local = (() => {
    if (pick) return [];
    const t = q.trim().toLowerCase();
    if (!t) { const first = [...USUAL_FOODS, ...COMMON_NAMES.map((n) => FOODS.find((f) => f.n === n)).filter(Boolean)]; return first.filter((f, i) => first.indexOf(f) === i).slice(0, 10); }
    const starts = FOODS.filter((f) => f.n.toLowerCase().startsWith(t) || f.n.toLowerCase().split(/[ ,]+/).some((w) => w.startsWith(t)));
    return [...starts, ...FOODS.filter((f) => !starts.includes(f) && f.n.toLowerCase().includes(t))].slice(0, 7);
  })();
  const perLine = (f) => (f.s ? `${Math.round((f.m[0] * f.s.g) / 100)} cal per ${f.s.label}` : `${Math.round(f.m[0])} cal per 100 g`);
  const UNIT_DEF = { s: ["1", 1, 0, 12, 0.5], g: ["100", 10, 0, 600, 5], oz: ["4", 0.5, 0, 24, 0.5] };   // start, step, min, max, slider step
  const setU = (u) => { setUnit(u); setAmt(UNIT_DEF[u][0]); };
  const bump = (dir) => { const st = UNIT_DEF[unit][1]; setAmt(String(Math.max(0, Math.round(((+amt || 0) + dir * st) * 100) / 100))); };

  // USDA lookup, debounced, only once the query is worth sending
  useEffect(() => {
    if (pick || q.trim().length < 3) { setRemote([]); setBranded([]); return; }
    const t = setTimeout(async () => {
      setSearching(true);
      setSearchErr("");
      try { const d = await foodApi({ op: "search", query: q.trim() }); setRemote(d.foods || []); setBranded(d.branded || []); }
      catch (e) {
        setRemote([]); setBranded([]);
        setSearchErr(/429/.test(String(e.message)) ? "USDA lookups are rate-limited right now — add a USDA_API_KEY or wait an hour."
          : "USDA search isn't responding. The built-in foods above still work.");
      }
      setSearching(false);
    }, 450);
    return () => clearTimeout(t);
  }, [q, pick]);

  const take = (f, src) => {
    const nm = f.n || f.name;
    const sv = f.s || (MEASURE === "serving" ? typicalServing(nm) : null);   // no scale? use a typical serving
    setPick({ n: f.brand ? `${f.brand} ${nm}` : nm, m: f.m, s: sv, r: f.r, src, general: !!sv?.general });
    setQ(nm); const u = sv ? "s" : "g"; setUnit(u); setAmt(UNIT_DEF[u][0]); setRaw(false); setNote("");
  };

  const scanCode = async (codeIn) => {
    const codeStr = String(codeIn || bc).trim();
    if (!codeStr) return;
    setNote("Looking it up…");
    try {
      const d = await foodApi({ op: "barcode", barcode: codeStr });
      if (d.food) { take(d.food, "Label"); setBc(""); }
      else setNote(d.reason || "Not found.");
    } catch { setNote("Lookup failed."); }
  };
  const scan = () => scanCode(bc);

  const entered = pick ? (unit === "g" ? +amt || 0 : unit === "oz" ? (+amt || 0) * 28.35 : (+amt || 0) * (pick.s?.g || 0)) : 0;
  const grams = raw ? entered * 0.75 : entered;
  const m = pick ? pick.m.map((v) => (v * grams) / 100) : [0, 0, 0, 0];

  return (
    <>
      <input autoFocus={focus} placeholder="Type a food or brand: egg, rice, Little Debbie…" value={q} aria-label="Ingredient"
        onChange={(e) => { setQ(e.target.value); setPick(null); }} />

      {!pick && (
        <div className="dropdown" role="listbox">
          <div className="dd-head">{q.trim() ? "Matches" : USUAL_FOODS.length ? "Your usual and common foods" : "Common foods"}</div>
          {local.map((f) => (
            <button key={f.n} className="dd-row" role="option" onClick={() => take(f, "Table")}>
              <span>{f.n}</span><span className="dim tiny">{perLine(f)}</span>
            </button>
          ))}
          {searching && <div className="dim tiny dd-note">Searching foods and brands…</div>}
          {branded.length > 0 && <div className="dd-head">Packaged foods and brands</div>}
          {branded.map((f, i) => (
            <button key={`b${i}`} className="dd-row" role="option" onClick={() => take(f, "Label")}>
              <span>{f.brand ? `${f.brand} · ` : ""}{f.name}</span>
              <span className="dim tiny">{f.s ? `${Math.round((f.m[0] * f.s.g) / 100)} cal per ${f.size || "serving"} (${Math.round(f.s.g)} g)` : `${Math.round(f.m[0])} cal per 100 g`}</span>
            </button>
          ))}
          {remote.length > 0 && <div className="dd-head">Whole foods (USDA)</div>}
          {remote.map((f, i) => (
            <button key={`u${i}`} className="dd-row" role="option" onClick={() => take(f, "USDA")}>
              <span>{f.name}</span><span className="dim tiny">{Math.round(f.m[0])} cal per 100 g · USDA</span>
            </button>
          ))}
          {searchErr && <div className="alert dd-note">{searchErr}</div>}
          {q.trim().length >= 3 && !searching && !searchErr && !local.length && !remote.length && !branded.length && <div className="dim tiny dd-note">Nothing found. Try a simpler word, or use Scan, Photo or Describe.</div>}
        </div>
      )}

      {!pick && !scanning && (
        <div className="row gap">
          <button className="btn ghost" onClick={() => setScanning(true)}>Scan a barcode</button>
          <input placeholder="or type its number" value={bc} inputMode="numeric"
            onChange={(e) => setBc(e.target.value)} onKeyDown={(e) => e.key === "Enter" && scan()} />
          {bc.trim() && <button className="btn ghost" onClick={scan}>Look up</button>}
        </div>
      )}
      {scanning && <Scanner onClose={() => setScanning(false)}
        onCode={(code) => { setScanning(false); setBc(code); setTimeout(() => scanCode(code), 0); }} />}
      {note && <p className="dim tiny">{note}</p>}

      {pick && (
        <>
          <div className="row"><strong>{pick.n}</strong><button className="chip" onClick={() => { setPick(null); setQ(""); }}>Change</button></div>
          <p className="dim tiny">{pick.m[0]} cal per 100 g · {pick.src === "USDA" ? "USDA lab data" : pick.src === "Label" ? "off the package label" : "built-in table"}</p>
          {pick.general && <p className="dim tiny">A general serving, about {pick.s.g} g. Weighing is more exact if you have a scale.</p>}
          <label style={{ margin: 0 }}>How much?</label>
          <div className="stepper">
            <button className="stepbtn" aria-label="Less" onClick={() => bump(-1)}>−</button>
            <input type="number" inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} aria-label="Amount" />
            <button className="stepbtn" aria-label="More" onClick={() => bump(1)}>+</button>
          </div>
          <div className="chips" style={{ marginBottom: 0 }}>
            {pick.s && <button className={unit === "s" ? "chip on" : "chip"} onClick={() => setU("s")}>{plural(pick.s.label)}</button>}
            <button className={unit === "g" ? "chip on" : "chip"} onClick={() => setU("g")}>grams</button>
            <button className={unit === "oz" ? "chip on" : "chip"} onClick={() => setU("oz")}>ounces</button>
          </div>
          <input type="range" className="slide" min={UNIT_DEF[unit][2]} max={UNIT_DEF[unit][3]} step={UNIT_DEF[unit][4]} value={Math.min(+amt || 0, UNIT_DEF[unit][3])}
            onChange={(e) => setAmt(e.target.value)} aria-label="Amount slider" />
          {pick.r && <button className={raw ? "listbtn on" : "listbtn"} onClick={() => setRaw(!raw)}>{raw ? "✓ " : ""}Weighed raw (−25% for cooking loss)</button>}
          <div className="quad">
            {[["calories", m[0]], ["protein", m[1]], ["carbs", m[2]], ["fat", m[3]]].map(([l, v], i) => (
              <div key={l}><div className="midnum" style={{ color: [C.cal, C.protein, C.carbs, C.fat][i] }}>{Math.round(v)}</div><div className="dim tiny">{l}</div></div>))}
          </div>
          {!hideMeal && <MealPick meal={meal} setMeal={setMeal} />}
          <div className="rowbtns">
            <button className="btn ghost wide" onClick={onCancel}>Cancel</button>
            <button className="btn solid wide" disabled={!grams} onClick={() => {
              const unitLabel = unit === "s" ? pick.s.label : unit;
              const gPerUnit = (unit === "g" ? 1 : unit === "oz" ? 28.35 : pick.s.g) * (raw ? 0.75 : 1);
              onAdd([{ id: crypto.randomUUID(), meal,
                name: `${pick.n}, ${fmtQty(amt, unitLabel)}${raw ? " raw" : ""}`,
                baseName: pick.n, raw, unit: unitLabel, qty: +amt,
                per: pick.m.map((v) => +((v * gPerUnit) / 100).toFixed(4)),
                calories: Math.round(m[0]), protein: +m[1].toFixed(1), carbs: +m[2].toFixed(1), fat: +m[3].toFixed(1) }]);
            }}>{cta}</button>
          </div>
        </>
      )}
    </>
  );
}

function SnapIt({ meal, setMeal, onAdd, onCancel, calib, onCalib }) {
  const [img, setImg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [items, setItems] = useState(null);
  const [original, setOriginal] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [answers, setAnswers] = useState({});
  const [notes, setNotes] = useState("");
  const [err, setErr] = useState("");

  const pickFile = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const b64 = await new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(r.result.split(",")[1]); r.onerror = () => rej(); r.readAsDataURL(f);
    });
    setImg({ data: b64, type: f.type, url: URL.createObjectURL(f) });
    setItems(null); setQuestions([]); setAnswers({}); setNotes(""); setErr("");
  };

  const analyze = async (extra) => {
    if (!img) return;
    setBusy(true); setErr("");
    try {
      const p = await askClaude([
        { type: "image", source: { type: "base64", media_type: img.type, data: img.data } },
        { type: "text", text: `Estimate what is on this plate for a calorie log. Two steps.

Step 1 — portions. For each distinct food, estimate served weight in grams. Scale against whatever is visible: dinner plate ~27cm, side plate ~20cm, fork ~19cm, a can, a hand. Say what you scaled against.

Step 2 — hidden calories. List cooking oil, butter, dressing, sauce, cheese and glaze as separate items. These are the most commonly missed calories and usually the difference between a right answer and one 300 calories light. Glossy, seared, fried or dressed food has fat on it — estimate it rather than omitting it.

Where a food matches one of these keys, use the key exactly so the app can apply real per-100g data:
${FOODS.map((f) => f.n).join(" | ")}
${calib?.length ? `\nThis user's past corrections, calibrate against them:\n${calib.join("\n")}` : ""}${extra ? `\n\nExtra detail from the user:\n${extra}` : ""}

Respond with ONLY JSON:
{"items":[{"name":"short label","grams":number,"tableKey":"exact key or null","calories":number,"protein":number,"carbs":number,"fat":number,"confidence":"high"|"medium"|"low"}],
"questions":["up to two short questions whose answers would most change this estimate"],
"notes":"one short line on what you scaled against and what you can't see"}` }]);

      const mapped = p.items.map((i) => {
        const table = FOODS.find((f) => f.n === i.tableKey);
        const g = +i.grams || 0;
        const mm = table && g ? table.m.map((v) => (v * g) / 100) : [i.calories, i.protein, i.carbs, i.fat];
        return { id: crypto.randomUUID(), name: i.name, grams: Math.round(g), fromTable: !!table,
          confidence: i.confidence || "medium", calories: Math.round(mm[0]), protein: Math.round(mm[1]),
          carbs: Math.round(mm[2]), fat: Math.round(mm[3]) };
      });
      setItems(mapped);
      setOriginal(mapped.map((i) => ({ name: i.name, calories: i.calories })));
      setQuestions(extra ? [] : (p.questions || []).slice(0, 2));
      setNotes(p.notes || "");
    } catch { setErr("Couldn’t read that photo. Better light and a straight-on angle, or describe it instead."); }
    setBusy(false);
  };

  const total = (items || []).reduce((a, i) => a + i.calories, 0);
  const logIt = () => {
    if (onCalib && original) items.forEach((i) => {
      const o = original.find((x) => x.name === i.name);
      if (o?.calories && Math.abs(i.calories - o.calories) / o.calories > 0.15)
        onCalib(`${i.name}: estimated ${o.calories} cal, corrected to ${i.calories}`);
    });
    onAdd(items.map(({ id, name, calories, protein, carbs, fat }) => ({ id, name, calories, protein, carbs, fat, meal })));
  };

  return (
    <>
      {!img ? (
        <>
          <label className="dropzone">Take or choose a photo
            <input type="file" accept="image/*" capture="environment" onChange={pickFile} style={{ display: "none" }} /></label>
          <p className="dim tiny">Shoot at an angle, not straight down, and leave a fork or your hand in frame. Depth is what a photo hides.</p>
        </>
      ) : (
        <>
          <img src={img.url} alt="Your meal" className="shot" />
          {!items && <button className="btn accent wide" onClick={() => analyze("")} disabled={busy}>{busy ? "Working through it…" : "Estimate this meal"}</button>}
        </>
      )}

      {questions.length > 0 && (
        <div className="qbox fadein">
          <p className="dim tiny">Answer these and it re-runs with better information.</p>
          {questions.map((q, i) => (
            <div key={i}><label>{q}</label>
              <input value={answers[i] || ""} onChange={(e) => setAnswers((a) => ({ ...a, [i]: e.target.value }))} /></div>
          ))}
          <button className="btn accent wide" onClick={() => analyze(questions.map((q, i) => `${q} — ${answers[i] || "not sure"}`).join("\n"))} disabled={busy}>
            {busy ? "Redoing it…" : "Re-estimate"}</button>
        </div>
      )}

      {items && (
        <div className="fadein stack">
          {notes && <p className="dim tiny">{notes}</p>}
          {items.map((i) => (
            <div key={i.id} className="itemcard">
              <div className="row gap">
                <input value={i.name} onChange={(e) => setItems((s) => s.map((x) => x.id === i.id ? { ...x, name: e.target.value } : x))} />
                <span className={`badge ${i.fromTable ? "good" : i.confidence}`}>{i.fromTable ? "table" : i.confidence}</span>
              </div>
              {i.grams > 0 && (
                <div className="row"><label>Grams</label>
                  <input className="mini" type="number" inputMode="numeric" value={i.grams}
                    onChange={(e) => setItems((s) => s.map((x) => {
                      if (x.id !== i.id) return x;
                      const g = +e.target.value || 0, f = x.grams ? g / x.grams : 1;
                      return { ...x, grams: g, calories: Math.round(x.calories * f), protein: Math.round(x.protein * f),
                        carbs: Math.round(x.carbs * f), fat: Math.round(x.fat * f) };
                    }))} /></div>
              )}
              <div className="quad small">
                {[["calories", "Cal"], ["protein", "P"], ["carbs", "C"], ["fat", "F"]].map(([k, l]) => (
                  <div key={k}><label>{l}</label>
                    <input type="number" inputMode="numeric" value={i[k]}
                      onChange={(e) => setItems((s) => s.map((x) => x.id === i.id ? { ...x, [k]: +e.target.value || 0 } : x))} /></div>))}
              </div>
              <button className="linkbtn" onClick={() => setItems((s) => s.filter((x) => x.id !== i.id))}>Remove</button>
            </div>
          ))}
          <div className="center">
            <div className="bignum" style={{ color: C.cal }}>{total.toLocaleString()}</div>
            <div className="dim tiny">calories · likely {Math.round(total * 0.8).toLocaleString()}–{Math.round(total * 1.25).toLocaleString()}</div>
          </div>
          <MealPick meal={meal} setMeal={setMeal} />
        </div>
      )}
      {err && <p className="alert">{err}</p>}
      <div className="rowbtns">
        <button className="btn ghost wide" onClick={onCancel}>Cancel</button>
        <button className="btn solid wide" disabled={!items?.length} onClick={logIt}>Add {items?.length || ""} to this meal</button>
      </div>
    </>
  );
}

function DescribeIt({ meal, setMeal, onAdd, onCancel, hideMeal, cta = "Add to meal" }) {
  const [desc, setDesc] = useState("");
  const [v, setV] = useState({ calories: "", protein: "", carbs: "", fat: "" });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const estimate = async () => {
    if (!desc.trim()) return;
    setBusy(true); setErr("");
    try {
      const p = await askClaude([{ type: "text", text: `Estimate nutrition for this food as eaten: "${desc}". If no portion is stated assume one typical serving. Count cooking fat and sauces. Respond with ONLY JSON: {"name": short label under 40 chars, "calories": number, "protein": number, "carbs": number, "fat": number}` }]);
      setDesc(p.name || desc);
      setV({ calories: String(Math.round(p.calories)), protein: String(Math.round(p.protein)), carbs: String(Math.round(p.carbs)), fat: String(Math.round(p.fat)) });
    } catch { setErr("Couldn’t estimate that. Type the numbers in yourself."); }
    setBusy(false);
  };
  return (
    <>
      <input autoFocus placeholder="Chipotle bowl, double chicken, no rice" value={desc} onChange={(e) => setDesc(e.target.value)} />
      <button className="btn accent wide" onClick={estimate} disabled={busy}>{busy ? "Working it out…" : "Estimate the macros"}</button>
      <div className="quad small">
        {[["calories", "Cal"], ["protein", "P"], ["carbs", "C"], ["fat", "F"]].map(([k, l]) => (
          <div key={k}><label>{l}</label><input type="number" inputMode="numeric" value={v[k]}
            onChange={(e) => setV((x) => ({ ...x, [k]: e.target.value }))} /></div>))}
      </div>
      {!hideMeal && <MealPick meal={meal} setMeal={setMeal} />}
      {err && <p className="alert">{err}</p>}
      <div className="rowbtns">
        <button className="btn ghost wide" onClick={onCancel}>Cancel</button>
        <button className="btn solid wide" onClick={() => {
          if (!desc.trim() || v.calories === "") { setErr("Needs a name and a calorie number."); return; }
          onAdd([{ id: crypto.randomUUID(), meal, name: desc.trim(), calories: +v.calories || 0, protein: +v.protein || 0, carbs: +v.carbs || 0, fat: +v.fat || 0 }]);
        }}>{cta}</button>
      </div>
    </>
  );
}

/* ---------- plan ---------- */
const LAB_PRESETS = ["Total cholesterol", "LDL", "HDL", "Triglycerides", "A1c", "Fasting glucose",
  "ALT", "AST", "Vitamin D", "Ferritin", "TSH", "Creatinine", "eGFR", "CRP", "Uric acid"];

function Plan({ data, setData, targets, day, updateDay, dayId, setDayId, goSettings }) {
  const today = dayId || dayKey();
  const menu = data.menus?.[today] || null;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [openRecipe, setOpenRecipe] = useState(null);
  const [cook, setCook] = useState({});            // dish id -> how many people to cook for
  const [swapApplied, setSwapApplied] = useState({});   // dish id -> applied swap ids
  const [swapOpen, setSwapOpen] = useState(null);
  const [tagFilter, setTagFilter] = useState("");
  const [showList, setShowList] = useState(false);
  const [craving, setCraving] = useState("");
  const [slot, setSlot] = useState(guessMeal());
  const [mode, setMode] = useState(null);   // null = the "what do you want to do?" screen
  const [ideaStep, setIdeaStep] = useState(1);

  const eaten = day.foods.reduce((a, f) => ({ cal: a.cal + f.calories, p: a.p + f.protein }), { cal: 0, p: 0 });
  const remainCal = targets.calories - eaten.cal;
  const remainP = targets.protein - eaten.p;
  const labs = data.labs || [];

  const build = async () => {
    setBusy(true); setErr("");
    try {
      const likes = (data.favorites || []).map((f) => f.name).slice(0, 12);
      const p = await askClaude([{ type: "text", text: `Give someone ${data.profile?.age < 18 ? "who is a growing athlete (under 18, so never a calorie cut; fuel for growth and sports)" : "cutting weight"} exactly three ${slot.toLowerCase()} options to choose between.

${craving.trim() ? `What they're in the mood for: "${craving.trim()}". Take this seriously — all three options should satisfy that craving, worked into their numbers rather than replaced with something virtuous.` : "No particular craving — give three genuinely different options."}

Their numbers: ${targets.calories} calorie budget today, ${targets.protein}g protein target. ${remainCal} calories and ${Math.max(0, Math.round(remainP))}g protein left for the rest of the day. Size these options so they fit what's left without using all of it, unless this is their last meal of the day.
${data.fast ? "They are fasting right now, so this will break the fast — lead with protein." : ""}
${likes.length ? `Foods they already eat: ${likes.join(", ")}.` : ""}
${labs.length ? `\nLab values they entered:\n${labs.slice(0, 12).map((l) => `${l.name}: ${l.value}${l.unit ? " " + l.unit : ""} (${l.date})`).join("\n")}\n\n${labFocus(labs).hints.length ? "Lean toward: " + labFocus(labs).hints.join(" ") + "\n" : ""}Use these ONLY to lean on well-established dietary patterns. Do NOT diagnose or name conditions. If a value looks meaningfully out of range, put one plain sentence in "flag" telling them to raise it with their doctor.` : ""}

Repetition is fine — do not avoid obvious or familiar meals. Real food, honestly counted, including the oil it's cooked in.

"effort": "grab" is no cooking, "simple" is under 10 minutes, "cook" is a real recipe. Include a short recipe object for EVERY dish (grab and simple too): 3 to 6 ingredients with amounts and 2 to 4 short steps, for one serving.

Respond with ONLY JSON:
{"menu":[{"name":"short dish name","blurb":"one short line","calories":number,"protein":number,"carbs":number,"fat":number,"effort":"grab"|"simple"|"cook","recipe":{"servings":number,"ingredients":["amount + item"],"steps":["step"]}}],
"note":"one line on how this fits today",
"flag":"one sentence about a lab value worth raising with a doctor, or null"}` }]);

      const items = (p.menu || []).slice(0, 3).map((m) => ({ ...m, slot, id: crypto.randomUUID() }));
      setData((d) => ({ ...d, menus: { [today]: { items, note: p.note, flag: p.flag, slot, craving: craving.trim() } } }));
      setOpenRecipe(null);
    } catch (e) {
      const why = String(e?.message || "").slice(0, 160);
      setErr(`The coach couldn't build a custom menu${why ? ` (${why})` : ""}. The ideas below still work.`);
    }
    setBusy(false);
  };

  const addToList = (m, people, ings) => {
    if (!m.recipe) return;
    setData((d) => {
      // Replacing a dish of the same name: mark the old one deleted so another device can't bring it back.
      const old = (d.list || []).filter((x) => x.name === m.name);
      const deleted = old.reduce((acc, x) => ({ ...acc, ["list:" + x.id]: Date.now() }), d.deleted || {});
      return { ...d, deleted, list: [...(d.list || []).filter((x) => x.name !== m.name),
        { id: crypto.randomUUID(), name: m.name, servings: people || m.recipe.servings || 1, u: Date.now(),
          items: (ings || m.recipe.ingredients).map((t) => ({ text: t, done: false })) }] };
    });
    setShowList(true);
  };

  const choose = (m) => {
    pop(m);
    updateDay(today, (d) => ({ ...d, foods: [...d.foods, { id: crypto.randomUUID(), meal: m.slot, name: m.name, at: stampFor(today),
      calories: Math.round(m.calories), protein: Math.round(m.protein), carbs: Math.round(m.carbs), fat: Math.round(m.fat) }] }));
  };

  const logToday = (item) => { updateDay(today, (d) => ({ ...d, foods: [...d.foods, { id: crypto.randomUUID(), at: stampFor(today), u: Date.now(), ...item }] })); pop(item); };
  const dishCard = (m0) => {
    const ids = swapApplied[m0.id] || [];
    const m = ids.length ? applySwaps(m0, ids) : m0;
    const opts = swapsFor(m);
    const base = m0.recipe?.servings || 1;
    const people = cook[m0.id] || base;
    const f = people / base;
    const ings = m.recipe ? m.recipe.ingredients.map((i) => (/^Swap:/.test(i) ? i : scaleIngredient(i, f))) : [];
    const sizes = [...new Set([1, 2, 3, 4, 6, base])].sort((x, y) => x - y);
    const lost = Math.round(m0.protein - m.protein);
    return (
            <div key={m0.id} className="dish">
              <div className="row gap">
                <div className="tapable" style={{ flex: 1 }} role="button" tabIndex={0} onClick={() => m.recipe && setOpenRecipe(openRecipe === m0.id ? null : m0.id)}><div className="dishname">{m.name}{m.recipe && <span className="dim tiny"> {openRecipe === m0.id ? "▴" : "▾"} recipe</span>}</div><div className="dim tiny">{m.blurb}</div></div>
                <span className={`badge ${m.effort === "cook" ? "" : "good"}`}>{m.effort}</span>
              </div>
              <div className="dishmacros">
                <span className="mono" style={{ color: C.cal }}>{Math.round(m.calories)}</span><GradeBadge food={m} />
                <span className="dim tiny">{Math.round(m.protein)}p · {Math.round(m.carbs)}c · {Math.round(m.fat)}f · per serving</span>
              </div>
              <div className="tagrow">{tagsFor(m).slice(0, 5).map((t) => <span key={t} className="tagpill">{t}</span>)}</div>
              <div className="rowbtns">
                {m.recipe && <button className="btn ghost wide" onClick={() => setOpenRecipe(openRecipe === m0.id ? null : m0.id)}>
                  {openRecipe === m0.id ? "Hide recipe" : "Recipe"}</button>}
                {(opts.length > 0 || ids.length > 0) && <button className="btn ghost wide" onClick={() => setSwapOpen(swapOpen === m0.id ? null : m0.id)}>{swapOpen === m0.id ? "Hide swaps" : "Swap"}</button>}
                {m.recipe && <button className="btn ghost wide" onClick={() => addToList(m, people, ings)}>+ List</button>}
                <button className="btn solid wide" onClick={() => choose(m)}>Eat this</button>
              </div>
              {swapOpen === m0.id && (
                <div className="stack fadein" style={{ marginTop: 8 }}>
                  {opts.map((o) => (
                    <button key={o.id} className="listbtn" onClick={() => setSwapApplied((x) => ({ ...x, [m0.id]: [...(x[m0.id] || []), o.id] }))}>
                      {o.label}<span className="dim tiny" style={{ display: "block" }}>{o.d[0]} cal · {o.d[1] >= 0 ? "+" : ""}{o.d[1]}g protein · {o.d[2]}g carbs</span></button>))}
                  {ids.length > 0 && <button className="chip" onClick={() => setSwapApplied((x) => ({ ...x, [m0.id]: [] }))}>Undo my swaps</button>}
                  {lost >= 5 && <p className="cue">That drops protein by {lost}g. Add a Greek yogurt, an egg or a scoop of whey to keep it up.</p>}
                  <p className="dim tiny">Swap numbers are estimates for a typical portion.</p>
                </div>)}
              {openRecipe === m0.id && m.recipe && (
                <div className="recipe fadein">
                  <label>Cooking for</label>
                  <div className="chips">{sizes.map((n) => <button key={n} className={people === n ? "chip on" : "chip"} onClick={() => setCook((x) => ({ ...x, [m0.id]: n }))}>{n} {n === 1 ? "person" : "people"}</button>)}</div>
                  <div className="dim tiny" style={{ marginTop: 6 }}>Amounts below are for {people}. Calories and protein above are per serving.</div>
                  <ul>{ings.map((i, n) => <li key={n}>{i}</li>)}</ul>
                  <ol>{m.recipe.steps.map((st, n) => <li key={n}>{st}</li>)}</ol>
                </div>
              )}
            </div>
    );
  };
  const ideas = suggestMeals(craving, slot, remainCal, remainP, 40, data.profile).filter((m) => !tagFilter || tagsFor(m).includes(tagFilter)).slice(0, 6).map((m) => ({ ...m, slot, id: "lib-" + slot + m.name }));
  const otherIdeas = ideas.length || !craving.trim() ? [] : suggestMeals(craving, null, remainCal, remainP, 4, data.profile).map((m) => ({ ...m, slot: m.slots[0], id: "lib-x" + m.name }));
  return (
    <>
      {!mode && <div className="optlist" style={{ marginTop: 8 }}>
        <button className="bigopt" onClick={() => { setIdeaStep(1); setMode("today"); }}>Give me meal ideas<small>Meals that fit what you have left today</small></button>
        <button className="bigopt" onClick={() => setMode("build")}>Build my own meal<small>Add what you're eating, then log it</small></button>
        <button className="bigopt" onClick={() => setMode("week")}>Plan my week<small>A week of meals</small></button>
        <button className="bigopt" onClick={() => setMode("list")}>Shopping list{(data.list || []).length ? ` (${(data.list || []).length})` : ""}</button>
        <button className="bigopt" onClick={goSettings}>Lab results<small>{labs.length ? `${labs.length} saved, shaping your meals` : "Add blood work so meals fit it"}</small></button>
      </div>}
      {mode && <GoBack onClick={() => setMode(null)} to="the Meals menu" />}
      {mode === "list" && <Shopping data={data} setData={setData} />}
      {mode === "build" && <SectionBar title="Build my own meal" sub="Add your ingredients one at a time, then log the whole meal" />}
      {mode === "build" && <LogMeal data={data} setData={setData} dayId={today} budget={targets.calories} budgetLeft={remainCal} onDone={() => setMode(null)}
        commit={(items, grade) => {
          const mealId = crypto.randomUUID();
          updateDay(today, (d) => ({ ...d, foods: [...d.foods, ...items.map((i) => ({ at: stampFor(today), ...i, mealId, u: Date.now() }))],
            grades: grade ? { ...(d.grades || {}), [mealId]: { ...grade, at: Date.now() } } : d.grades }));
          if (items.some((i) => i.prepId)) setData((d) => ({ ...d, preps: countEaten(d.preps || [], items) }));
          pop({ calories: items.reduce((a, f) => a + (+f.calories || 0), 0), protein: items.reduce((a, f) => a + (+f.protein || 0), 0) });
        }} />}
      {mode === "week" && <WeekPlan data={data} setData={setData} onLog={logToday} onOpenList={() => setShowList(true)} />}
      {mode === "today" && (<>
      <SectionBar title="Meal ideas" sub="The coach and the built-in list suggest meals that fit what you have left today" right={`${remainCal.toLocaleString()} cal left`} />
      <div className="steps">
      {ideaStep === 1 && <div className="stepbox">
        <div className="steptitle"><span className="stepnum">1</span>Which meal is it for?</div>
        <div className="optlist">{MEALS.map((s) => (
          <button key={s} className={slot === s ? "bigopt on" : "bigopt"} onClick={() => { setSlot(s); setIdeaStep(2); }}>{s}</button>))}</div>
        <p className="dim tiny">{remainCal.toLocaleString()} calories and {Math.max(0, Math.round(remainP))}g protein left today.</p>
      </div>}

      {ideaStep === 2 && <div className="stepbox">
        <div className="steptitle"><span className="stepnum">2</span>What sounds good?</div>
        <div className="chips" style={{ flexWrap: "nowrap", overflowX: "auto", paddingBottom: 4, marginBottom: 0 }}>
          <button className={!tagFilter ? "chip on" : "chip"} style={{ flex: "none" }} onClick={() => setTagFilter("")}>All</button>
          {TAG_FILTERS.map((t) => <button key={t} className={tagFilter === t ? "chip on" : "chip"} style={{ flex: "none", whiteSpace: "nowrap" }} onClick={() => setTagFilter(tagFilter === t ? "" : t)}>{t}</button>)}
        </div>
        <input placeholder="burgers, something Mexican, steak — or leave it blank" value={craving}
          onChange={(e) => setCraving(e.target.value)} onKeyDown={(e) => e.key === "Enter" && build().then(() => setIdeaStep(3))} />
        <button className="btn accent wide big" onClick={() => build().then(() => setIdeaStep(3))} disabled={busy}>
          {busy ? "Thinking…" : `Ask the coach for three custom ${slot.toLowerCase()} options`}</button>
        <button className="btn ghost wide" onClick={() => setIdeaStep(3)}>Just show me ideas</button>
        <GoBack onClick={() => setIdeaStep(1)} to="which meal" />
        {err && <p className="alert">{err}</p>}
      </div>}

      {ideaStep === 3 && <div className="stepbox">
        <div className="steptitle"><span className="stepnum">3</span>Pick one and press Eat this</div>
        <GoBack onClick={() => setIdeaStep(2)} to="what sounds good" />
      <div className="glass fadein">
        <div className="mealhead">
          <span className="dot" style={{ background: MEAL_COLOR[slot], boxShadow: `0 0 8px ${MEAL_COLOR[slot]}` }} />
          {craving.trim() ? `${slot} ideas for “${craving.trim()}”` : `${slot} ideas`}
        </div>
        {ideas.length === 0 && (
          <>
            <p className="dim small pad">Nothing for “{craving.trim()}” at {slot.toLowerCase()}. {otherIdeas.length ? "These work at other meals:" : "Try the coach button above, or a simpler word like chicken, beef, fish, eggs or tacos."}</p>
            {otherIdeas.map((m) => dishCard(m))}
          </>
        )}
        {ideas.map((m) => dishCard(m))}
      </div>

      {menu && (
        <div className="glass fadein">
          <div className="mealhead">
            <span className="dot" style={{ background: MEAL_COLOR[menu.slot], boxShadow: `0 0 8px ${MEAL_COLOR[menu.slot]}` }} />
            {menu.slot}{menu.craving ? ` · ${menu.craving}` : ""}
          </div>
          {menu.note && <p className="dim tiny pad" style={{ paddingBottom: 0 }}>{menu.note}</p>}
          {menu.flag && <p className="cue" style={{ color: C.warn, borderColor: `${C.warn}55`, margin: "10px 16px 0" }}>{menu.flag}</p>}
          {menu.items.map((m) => dishCard(m))}
        </div>
      )}
      </div>}
      </div>
      </>)}
      {showList && mode !== "list" && <Shopping data={data} setData={setData} />}
    </>
  );
}
/* ---------- Eating Out tab: built-in drive-thru picks, ranked for what's left today ---------- */
function RoadTab({ data, setData, targets, day, updateDay, dayId, setDayId }) {
  const today = dayId || dayKey();
  const eaten = day.foods.reduce((a, f) => ({ cal: a.cal + f.calories, p: a.p + f.protein }), { cal: 0, p: 0 });
  const remainCal = targets.calories - eaten.cal, remainP = targets.protein - eaten.p;
  const [slot, setSlot] = useState(guessMeal());
  const [chain, setChain] = useState("");
  const [more, setMore] = useState(false);
  const [sort, setSort] = useState("");
  const [edits, setEdits] = useState({});       // key -> the parts you changed (took out or added)
  const [editOpen, setEditOpen] = useState({});
  const [portion, setPortion] = useState({});
  const [logged, setLogged] = useState({});
  const [saved, setSaved] = useState({});
  const [ai, setAi] = useState(false);
  const [rstep, setRstep] = useState(1);   // 1 where, 2 pick an order, 3 make it yours
  const [sel, setSel] = useState(null);
  const orders = data.orders || [];
  const [q, setQ] = useState("");
  const [qOpen, setQOpen] = useState(false);
  const visits = useMemo(() => visitCounts(data.days), [data.days]);
  const groups = chainGroups(visits);
  const found = searchChains(q, 6);
  const pickChain = (c) => { setChain(c); setQ(c); setQOpen(false); setMore(false); };
  const logToday = (item) => { updateDay(today, (d) => ({ ...d, foods: [...d.foods, { id: crypto.randomUUID(), at: stampFor(today), u: Date.now(), ...item }] })); pop(item); };
  const picks = roadPicks(slot, remainCal, remainP, data.profile, chain, more ? 40 : 8, sort);
  const hasMore = !more && roadPicks(slot, remainCal, remainP, data.profile, chain, 40, sort).length > 8;
  const mapsUrl = (c) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(c === "Gas station or store" ? "gas station near me" : `${c} near me`)}`;
  const allPicks = useMemo(() => roadPicks(slot, remainCal, remainP, data.profile, chain, 40, sort), [slot, remainCal, remainP, data.profile, chain, sort]);
  const selected = sel ? allPicks.find((x) => x.chain + x.name === sel) : null;
  const leftLine = `${Math.max(0, Math.round(remainCal)).toLocaleString()} cal · ${Math.max(0, Math.round(remainP))}g protein left`;
  const goPlace = (c) => { pickChain(c); setRstep(2); };
  const logOrder = (m0, key) => {
    const ids = edits[key] || [], f = portion[key] || 1;
    const mm = applyParts(m0, ids), m = scaleOrder(mm, f), label = partsLabel(m0, ids);
    logToday({ meal: slot, name: `${label}${f !== 1 ? ` (${PORTIONS.find((p) => p[0] === f)[1]} portion)` : ""} (${m0.chain})`, calories: m.calories, protein: m.protein, carbs: m.carbs, fat: m.fat });
    setLogged((x) => ({ ...x, [key]: true }));
  };
  return (
    <>
      <div className="glass pad row"><strong>What's left {today === dayKey() ? "today" : "that day"}</strong><span className="dim tiny">{leftLine}</span></div>

      {rstep === 1 && !ai && (
        <div className="steps fadein">
          <div className="stepbox">
            <div className="steptitle"><span className="stepnum">1</span>Where are you going?</div>
            <input type="search" value={q} placeholder="Search (Subway, Chipotle, gas station…)" autoComplete="off" enterKeyHint="search"
              onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && found[0]) goPlace(found[0]); }} />
            <div className="optlist">
              {q.trim()
                ? (found.length ? found.map((c) => <button key={c} className="bigopt" onClick={() => goPlace(c)}>{c}{visits[c] ? <small>{visits[c]} visit{visits[c] > 1 ? "s" : ""}</small> : null}</button>)
                  : <p className="dim small">Not in our list yet. Try "Gas station or store", or ask the coach for a custom order below.</p>)
                : <>
                  {groups.mine.length > 0 && <div className="dim tiny">Your most visited</div>}
                  {groups.mine.map((c) => <button key={c} className="bigopt" onClick={() => goPlace(c)}>{c}<small>{visits[c]} visit{visits[c] > 1 ? "s" : ""}</small></button>)}
                  <div className="dim tiny">Popular</div>
                  {groups.popular.map((c) => <button key={c} className="bigopt" onClick={() => goPlace(c)}>{c}</button>)}
                  <button className="bigopt" onClick={() => { setChain(""); setQ(""); setRstep(2); }}>Anywhere<small>Show the best picks from all places</small></button>
                </>}
            </div>
          </div>
          {orders.length > 0 && (
            <div className="stepbox">
              <div className="steptitle">Your saved orders</div>
              {orders.map((o) => (
                <div key={o.id} className="dish">
                  <div className="row gap"><div><div className="dishname">{o.name}</div>{o.where && <div className="dim tiny">{o.where}</div>}</div>
                    <span className="mono" style={{ color: C.cal }}>{o.calories}</span></div>
                  <span className="dim tiny">{o.protein}p · {o.carbs}c · {o.fat}f</span>
                  <div className="rowbtns">
                    <button className="btn solid wide" onClick={() => logToday({ meal: slot, name: `${o.name}${o.where ? ` (${o.where})` : ""}`, calories: o.calories, protein: o.protein, carbs: o.carbs, fat: o.fat })}>Eat this</button>
                    <button className="btn ghost" aria-label="Remove saved order" onClick={() => setData((d) => ({ ...d, orders: (d.orders || []).filter((x) => x.id !== o.id), deleted: tombstone(d, "order:" + o.id) }))}>Remove</button>
                  </div>
                </div>))}
            </div>)}
          <div className="stepbox">
            <div className="steptitle">Not on the list?</div>
            <p className="dim small">Type any restaurant, or take a photo of the menu, and the coach will pick the best order.</p>
            <button className="btn accent wide" onClick={() => setAi(true)}>Ask the coach for a custom order</button>
          </div>
        </div>)}

      {rstep === 1 && ai && (
        <div className="stack fadein">
          <GoBack onClick={() => setAi(false)} to="the other options" />
          <EatingOut remainCal={remainCal} remainP={remainP} onLog={logToday} data={data} setData={setData} noSaved />
        </div>)}

      {rstep === 2 && (
        <div className="steps fadein">
          <div className="stepbox">
            <div className="steptitle"><span className="stepnum">2</span>{chain ? `Pick an order at ${chain}` : "Pick an order"}</div>
            <div className="chips">{MEALS.map((m) => <button key={m} className={slot === m ? "chip on" : "chip"} onClick={() => { setSlot(m); setMore(false); }}>{m}</button>)}</div>
            <div className="chips">{[["", "Best match"], ["protein", "Most protein"], ["calories", "Fewest calories"], ["ratio", "Protein per calorie"]].map(([k, l]) => (
              <button key={k} className={sort === k ? "chip on" : "chip"} onClick={() => { setSort(k); setMore(false); }}>{l}</button>))}</div>
            {picks.length === 0 && <p className="dim small">Nothing matches your food rules here. Try a different meal or place, or ask the coach.</p>}
            <div className="optlist">
              {picks.map((m0) => { const key = m0.chain + m0.name; return (
                <button key={key} className="bigopt" onClick={() => { setSel(key); setRstep(3); }}>
                  {m0.name}<small>{m0.chain} · {m0.calories} cal · {m0.protein}g protein</small></button>); })}
            </div>
            {hasMore && <button className="btn ghost wide" onClick={() => setMore(true)}>Show more</button>}
            <button className="btn ghost wide" onClick={() => setRstep(1)}>Back to places</button>
            {chain && <a className="dim tiny" href={mapsUrl(chain)} target="_blank" rel="noreferrer">Find the nearest {chain === "Gas station or store" ? "gas station" : chain}</a>}
          </div>
        </div>)}

      {rstep === 3 && selected && (() => {
        const m0 = selected, key = m0.chain + m0.name, f = portion[key] || 1, ids = edits[key] || [];
        const parts = orderParts(m0), mm = applyParts(m0, ids), m = scaleOrder(mm, f), label = partsLabel(m0, ids);
        const flip = (id) => setEdits((o) => ({ ...o, [key]: ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id] }));
        return (
          <div className="steps fadein">
            <div className="stepbox">
              <div className="steptitle"><span className="stepnum">3</span>Make it yours</div>
              <div><div className="dishname">{m0.name}</div><div className="dim tiny">{m0.chain}</div></div>
              <div className="dishmacros">
                <span className="mono" style={{ color: C.cal }}>{m.calories}</span><GradeBadge food={{ ...m, name: m0.name }} />
                <span className="dim tiny">{m.protein}p · {m.carbs}c · {m.fat}f · estimate</span>
              </div>
              {m0.tweak && <ul className="tweaks"><li>{m0.tweak}</li></ul>}
              {parts.some((x) => x.kind === "in") && <div className="dim tiny">What's in it. Tap to take something out.</div>}
              {parts.filter((x) => x.kind === "in").map((x) => { const off = ids.includes(x.id); return (
                <button key={x.id} className={off ? "partrow off" : "partrow"} aria-pressed={!off} onClick={() => flip(x.id)}>
                  <span>{off ? "✕" : "✓"} {x.label}</span><span className="mono">{off ? `removed −${Math.round(-x.d[0])}` : `${Math.round(-x.d[0])} cal`}</span></button>); })}
              {parts.some((x) => x.kind === "add") && <div className="dim tiny">Add extras</div>}
              {parts.filter((x) => x.kind === "add").map((x) => { const on = ids.includes(x.id); return (
                <button key={x.id} className={on ? "partrow on" : "partrow"} aria-pressed={on} onClick={() => flip(x.id)}>
                  <span>{on ? "✓" : "+"} {x.label}</span><span className="mono">{x.d[0] > 0 ? "+" : ""}{Math.round(x.d[0])} cal</span></button>); })}
              <div className="dim tiny">How much of it</div>
              <div className="chips" aria-label="Portion">{PORTIONS.map(([v, l]) => <button key={v} className={f === v ? "chip on" : "chip"} onClick={() => setPortion((x) => ({ ...x, [key]: v }))}>{l}</button>)}</div>
              <div className="dim tiny">Which meal</div>
              <div className="chips">{MEALS.map((ml) => <button key={ml} className={slot === ml ? "chip on" : "chip"} onClick={() => setSlot(ml)}>{ml}</button>)}</div>
              {logged[key] ? (
                <>
                  <p className="small"><strong>Logged ✓</strong> It's on your {slot.toLowerCase()}.</p>
                  <button className="btn ghost wide" onClick={() => setRstep(2)}>Pick something else</button>
                  <button className="btn solid wide" onClick={() => { setRstep(1); setSel(null); setLogged({}); }}>Done</button>
                </>
              ) : (
                <>
                  <div className="rowbtns">
                    <button className="btn solid wide" onClick={() => logOrder(m0, key)}>Eat this</button>
                    <button className="btn ghost" disabled={saved[key]} onClick={() => {
                      setData((d) => ({ ...d, orders: [...(d.orders || []), { id: crypto.randomUUID(), name: label, where: m0.chain, calories: mm.calories, protein: mm.protein, carbs: mm.carbs, fat: mm.fat, u: Date.now() }] }));
                      setSaved((x) => ({ ...x, [key]: true }));
                    }}>{saved[key] ? "Saved ✓" : "Save"}</button>
                  </div>
                  <GoBack onClick={() => setRstep(2)} to="pick an order" />
                </>)}
              <p className="dim tiny">Numbers are estimates from each place's published nutrition. Menus change, so check the app or board if it matters. Allergy info here is a helper, not a guarantee. Always ask the restaurant.</p>
            </div>
          </div>);
      })()}
    </>
  );
}

/* ---------- eating out: best orders from a menu photo or a restaurant name ---------- */
const CHAINS = ["Chipotle", "Chick-fil-A", "Subway", "McDonald's", "Starbucks", "Taco Bell", "Wendy's", "Panera", "Whataburger", "Raising Cane's", "Panda Express", "Jimmy John's"];
const PORTIONS = [[0.5, "½"], [0.75, "¾"], [1, "Full"], [1.25, "1¼"]];
// Eating half and saving the rest is the most useful trim there is, so macros scale with the portion.
const scaleOrder = (m, f) => ({ ...m, calories: Math.round(m.calories * f), protein: Math.round(m.protein * f), carbs: Math.round(m.carbs * f), fat: Math.round(m.fat * f) });
function EatingOut({ remainCal, remainP, onLog, data, setData, noSaved }) {
  const orders = data?.orders || [];
  const [portion, setPortion] = useState({});
  const [savedPick, setSavedPick] = useState({});
  const [where, setWhere] = useState("");
  const [img, setImg] = useState(null);
  const [slot, setSlot] = useState(guessMeal());
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState(null);
  const [err, setErr] = useState("");
  const [logged, setLogged] = useState({});

  const pick = async (e) => {
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f) return;
    try { setImg(await shrinkPhoto(f, 1600, 0.85)); setRes(null); } catch { setErr("Couldn't read that photo."); }
  };

  const go = async () => {
    setBusy(true); setErr(""); setRes(null); setLogged({});
    try {
      const content = [];
      if (img) content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: img.split(",")[1] } });
      content.push({ type: "text", text: `Someone ${data?.profile?.age < 18 ? "who is a growing athlete under 18 (no calorie cutting)" : "cutting weight"} is eating out${where.trim() ? ` at ${where.trim()}` : ""}. This is ${slot.toLowerCase()}.
${img ? "The photo is the menu. Only recommend items actually on it." : "There's no menu photo. Use what you genuinely know of this restaurant's menu. If you don't know it, set known to false and give picks that would exist at a typical place of that kind."}
They have ${Math.max(0, remainCal)} calories and ${Math.max(0, Math.round(remainP))}g protein left today.

Pick the 3 best orders that fit what's left, best protein-per-calorie first. Where you know a chain's published nutrition, use it; otherwise estimate honestly — count the oil, sauce, cheese and sides, and lean high rather than low. For each, give concrete ordering tweaks that cut calories without ruining the meal.

Respond with ONLY JSON:
{"known":true|false,"picks":[{"name":"exactly how to order it","why":"one short line","calories":number,"protein":number,"carbs":number,"fat":number,"tweaks":["short tweak"]}],"avoid":"the one item on this menu that looks healthy but isn't, or null","note":"one line"}` });
      const p = await askClaude(content, 2500);
      if (!p.picks?.length) throw new Error("No picks came back.");
      setRes(p);
    } catch (e) { setErr(String(e.message || e).slice(0, 200)); }
    setBusy(false);
  };

  return (
    <>
      <div className="glass pad stack">
        <div className="row"><h2>Custom order</h2><span className="dim tiny">{Math.max(0, remainCal).toLocaleString()} cal · {Math.max(0, Math.round(remainP))}g left</span></div>
        <div className="chips">{MEALS.map((m) => <button key={m} className={slot === m ? "chip on" : "chip"} onClick={() => setSlot(m)}>{m}</button>)}</div>
        <div className="chips">{CHAINS.map((c) => <button key={c} className={where === c ? "chip on" : "chip"} onClick={() => setWhere(where === c ? "" : c)}>{c}</button>)}</div>
        <input placeholder="Or type a place: Texas Roadhouse, the diner" value={where} onChange={(e) => setWhere(e.target.value)} />
        {img ? (
          <div className="row gap"><img src={img} alt="Menu" className="menuthumb" /><button className="btn ghost" onClick={() => setImg(null)}>Remove photo</button></div>
        ) : (
          <label className="dropzone">Photograph the menu (optional)
            <input type="file" accept="image/*" capture="environment" onChange={pick} style={{ display: "none" }} /></label>
        )}
        <button className="btn accent wide" onClick={go} disabled={busy || (!where.trim() && !img)}>{busy ? "Reading the menu…" : "What should I order?"}</button>
        {err && <p className="alert">{err}</p>}
      </div>

      {!noSaved && orders.length > 0 && (
        <div className="glass">
          <div className="mealhead">Saved orders</div>
          {orders.map((o) => (
            <div key={o.id} className="dish">
              <div className="row gap"><div><div className="dishname">{o.name}</div>{o.where && <div className="dim tiny">{o.where}</div>}</div>
                <span className="mono" style={{ color: C.cal }}>{o.calories}</span></div>
              <span className="dim tiny">{o.protein}p · {o.carbs}c · {o.fat}f</span>
              <div className="rowbtns">
                <button className="btn solid wide" onClick={() => onLog({ meal: slot, name: `${o.name}${o.where ? ` (${o.where})` : ""}`, calories: o.calories, protein: o.protein, carbs: o.carbs, fat: o.fat })}>Eat this</button>
                <button className="btn ghost" aria-label="Remove saved order" onClick={() => setData((d) => ({ ...d, orders: (d.orders || []).filter((x) => x.id !== o.id), deleted: tombstone(d, "order:" + o.id) }))}>Remove</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {res && (
        <div className="glass fadein">
          {res.known === false && <p className="cue" style={{ margin: "14px 16px 0", color: C.warn, borderColor: `${C.warn}55` }}>It doesn't know this place's menu well — treat these as ballpark. A menu photo gets you real items.</p>}
          {res.note && <p className="dim tiny pad" style={{ paddingBottom: 0 }}>{res.note}</p>}
          {res.picks.map((m0, i) => {
            const f = portion[i] || 1, m = scaleOrder(m0, f);
            return (
            <div key={i} className="dish">
              <div><div className="dishname">{m0.name}</div><div className="dim tiny">{m0.why}</div></div>
              <div className="dishmacros">
                <span className="mono" style={{ color: C.cal }}>{m.calories}</span><GradeBadge food={{ ...m, name: m0.name }} />
                <span className="dim tiny">{m.protein}p · {m.carbs}c · {m.fat}f · estimate</span>
              </div>
              <div className="chips" aria-label="Portion">{PORTIONS.map(([v, l]) => <button key={v} className={f === v ? "chip on" : "chip"} onClick={() => setPortion((x) => ({ ...x, [i]: v }))}>{l}</button>)}</div>
              {m0.tweaks?.length > 0 && <ul className="tweaks">{m0.tweaks.map((t, j) => <li key={j}>{t}</li>)}</ul>}
              <div className="rowbtns">
                <button className="btn solid wide" disabled={logged[i]} onClick={() => {
                  onLog({ meal: slot, name: `${m0.name}${f !== 1 ? ` (${PORTIONS.find((p) => p[0] === f)[1]} portion)` : ""}${where.trim() ? ` (${where.trim()})` : ""}`, calories: m.calories,
                    protein: m.protein, carbs: m.carbs, fat: m.fat });
                  setLogged((x) => ({ ...x, [i]: true }));
                }}>{logged[i] ? "Logged ✓" : "Eat this"}</button>
                <button className="btn ghost" disabled={savedPick[i]} onClick={() => {
                  setData((d) => ({ ...d, orders: [...(d.orders || []), { id: crypto.randomUUID(), name: m0.name, where: where.trim(), calories: Math.round(m0.calories), protein: Math.round(m0.protein), carbs: Math.round(m0.carbs), fat: Math.round(m0.fat), u: Date.now() }] }));
                  setSavedPick((x) => ({ ...x, [i]: true }));
                }}>{savedPick[i] ? "Saved ✓" : "Save order"}</button>
              </div>
            </div>);
          })}
          {res.avoid && <p className="cue" style={{ margin: "0 16px 14px" }}>Skip: {res.avoid}</p>}
        </div>
      )}
    </>
  );
}

// Totals come from the dishes themselves, not from anything the model summed.
const weekCost = (w) => (w?.dishes || []).reduce((a, d) => ({ cost: a.cost + Math.max(0, Math.round(+d.costUsd || 0)), minutes: a.minutes + Math.max(0, Math.round(+d.cookMinutes || 0)) }), { cost: 0, minutes: 0 });
/* ---------- week: batch-cook meal prep, one grocery list ---------- */
function WeekPlan({ data, setData, onLog, onOpenList }) {
  const week = data.week;
  const base = computeTargets(data.profile, []);
  const fasts = (data.fasts || []).length >= 3;
  const [ifMode, setIfMode] = useState(fasts);
  const [prefs, setPrefs] = useState("");
  const [budget, setBudget] = useState("");            // weekly grocery budget, dollars
  const [maxCook, setMaxCook] = useState(0);           // longest the person will cook in one go, minutes (0 = no limit)
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState(null);
  const [saved, setSaved] = useState({});
  const [logged, setLogged] = useState({});

  const since = week ? Math.round((new Date(dayKey() + "T12:00") - new Date(week.start + "T12:00")) / 864e5) : 0;
  const [dayIdx, setDayIdx] = useState(Math.min(6, Math.max(0, since)));

  const build = async () => {
    setBusy(true); setErr("");
    try {
      const likes = (data.favorites || []).map((f) => f.name).slice(0, 12);
      const p = await askClaude([{ type: "text", text: `Plan 7 days of meal prep for someone ${data.profile?.age < 18 ? "who is a growing athlete under 18 (no calorie cutting, plenty of fuel)" : "cutting weight"}, around a small set of batch-cooked dishes that repeat through the week — they cook twice and eat all week. Repetition is good here.

Every day should land within 100 calories of ${base.calories} and reach at least ${base.protein}g protein.
${ifMode ? "They do intermittent fasting: plan 2 meals plus 1 snack a day inside an eating window — no breakfast." : "Plan breakfast, lunch, dinner and one snack each day."}
${prefs.trim() ? `Their preferences: ${prefs.trim()}.` : ""}
${+budget > 0 ? `Grocery budget: about $${Math.round(+budget)} for the whole week. Choose cheap staples and keep the total ingredient cost at or under that.` : ""}
${maxCook > 0 ? `No single dish may take more than ${maxCook} minutes of hands-on cooking.` : ""}
${likes.length ? `Foods they already eat: ${likes.join(", ")}.` : ""}
Use 4 to 7 distinct dishes. Ingredient amounts are for the WHOLE batch, as you'd buy them. Keep steps to at most 4 short lines. Count cooking oil in the macros.

Respond with ONLY JSON:
{"dishes":[{"id":"d1","name":"...","servingsMade":number,"cookMinutes":number,"costUsd":number,"perServing":{"calories":number,"protein":number,"carbs":number,"fat":number},"ingredients":["amount + item"],"steps":["short step"]}],
"days":[{"meals":[{"slot":"Breakfast"|"Lunch"|"Dinner"|"Snack","dish":"d1"}]}],
"prepDay":"one line on what to cook when",
"note":"one line"}
Exactly 7 entries in days.` }], 7000);
      if (!p.dishes?.length || !p.days?.length) throw new Error("The plan came back incomplete. Try again.");
      setData((d) => ({ ...d, week: { start: dayKey(), budget: +budget > 0 ? Math.round(+budget) : null, dishes: p.dishes, days: p.days.slice(0, 7), prepDay: p.prepDay, note: p.note, u: Date.now() } }));
      setDayIdx(0); setOpen(null); setSaved({}); setLogged({});
    } catch (e) { setErr(String(e.message || e).slice(0, 200)); }
    setBusy(false);
  };

  const dish = (id) => week?.dishes.find((x) => x.id === id);
  // Recompute every day's totals here rather than trusting the model's arithmetic.
  const dayTotal = (i) => (week?.days[i]?.meals || []).reduce((a, m) => {
    const ps = dish(m.dish)?.perServing || {};
    return { c: a.c + (+ps.calories || 0), p: a.p + (+ps.protein || 0) };
  }, { c: 0, p: 0 });

  const toList = () => {
    setData((d) => {
      const names = new Set(week.dishes.map((x) => x.name));
      const old = (d.list || []).filter((x) => names.has(x.name));
      const deleted = old.reduce((acc, x) => ({ ...acc, ["list:" + x.id]: Date.now() }), d.deleted || {});
      return { ...d, deleted, list: [...(d.list || []).filter((x) => !names.has(x.name)),
        ...week.dishes.map((x) => ({ id: crypto.randomUUID(), name: x.name, servings: x.servingsMade, u: Date.now(),
          items: (x.ingredients || []).map((t) => ({ text: t, done: false })) }))] };
    });
    onOpenList();
  };

  const saveRecipe = (x) => {
    const n = +x.servingsMade || 1, ps = x.perServing || {};
    setData((d) => ({ ...d, recipes: [...(d.recipes || []), { id: crypto.randomUUID(), name: x.name, servings: n, cookedG: 0, u: Date.now(),
      items: [{ id: crypto.randomUUID(), name: "Whole batch (plan estimate — rebuild by weighing for accuracy)",
        calories: Math.round((+ps.calories || 0) * n), protein: (+ps.protein || 0) * n, carbs: (+ps.carbs || 0) * n, fat: (+ps.fat || 0) * n }] }] }));
    setSaved((s) => ({ ...s, [x.id]: true }));
  };

  const dateFor = (i) => shiftDay(week.start, i);

  return (
    <>
      <div className="glass pad stack">
        <div className="row"><h2>Meal prep week</h2><span className="dim tiny">{base.calories.toLocaleString()} cal · {base.protein}g / day</span></div>
        <input placeholder="Anything to include or avoid? e.g. chicken and rice, no fish, under $80" value={prefs} onChange={(e) => setPrefs(e.target.value)} />
        <div className="grid2">
          <div><label>Grocery budget ($/week)</label><input type="number" inputMode="numeric" placeholder="No limit" value={budget} onChange={(e) => setBudget(e.target.value)} /></div>
          <div><label>Longest cook</label><div className="chips">{[[0, "Any"], [30, "30m"], [45, "45m"], [60, "60m"]].map(([v, l]) => <button key={v} className={maxCook === v ? "chip on" : "chip"} onClick={() => setMaxCook(v)}>{l}</button>)}</div></div>
        </div>
        <button className={ifMode ? "listbtn on" : "listbtn"} onClick={() => setIfMode(!ifMode)}>{ifMode ? "✓ " : ""}I fast — 2 meals + a snack, no breakfast</button>
        <button className="btn accent wide" onClick={build} disabled={busy}>{busy ? "Planning the week — about 20 seconds…" : week ? "Plan a new week" : "Plan my week"}</button>
        {err && <p className="alert">{err}</p>}
      </div>

      {week && (
        <>
          {since > 7 && <p className="cue" style={{ marginBottom: 12 }}>This plan is from {prettyDay(week.start)}. Plan a new week when you're ready.</p>}
          {week.prepDay && <div className="glass pad"><p className="small"><strong>Prep:</strong> {week.prepDay}</p>{week.note && <p className="dim tiny" style={{ marginTop: 6 }}>{week.note}</p>}
            {(() => { const t = weekCost(week); return (t.cost > 0 || t.minutes > 0) && (
              <p className="dim tiny" style={{ marginTop: 6 }}>
                {t.cost > 0 && <>Groceries about ${t.cost}{week.budget ? <span style={{ color: t.cost > week.budget * 1.1 ? C.warn : undefined }}> of your ${week.budget}{t.cost > week.budget * 1.1 ? " (over, an estimate)" : ""}</span> : ""}. </>}
                {t.minutes > 0 && <>About {t.minutes} min of cooking in all.</>}
              </p>); })()}
          </div>}

          <div className="chips">{week.days.map((_, i) => {
            const t = dayTotal(i);
            return <button key={i} className={dayIdx === i ? "chip on" : "chip"} onClick={() => setDayIdx(i)}>
              {new Date(dateFor(i) + "T12:00").toLocaleDateString(undefined, { weekday: "short" })} <span className="dim">{Math.round(t.c)}</span></button>;
          })}</div>

          <div className="glass">
            {(() => { const t = dayTotal(dayIdx); const off = Math.round(t.c - base.calories);
              return <div className="mealhead">{prettyDay(dateFor(dayIdx))}<span className="right mono" style={{ color: Math.abs(off) > 150 ? C.warn : undefined }}>
                {Math.round(t.c)} cal · {Math.round(t.p)}g{Math.abs(off) > 150 ? ` (${off > 0 ? "+" : ""}${off})` : ""}</span></div>; })()}
            {(week.days[dayIdx]?.meals || []).map((m, j) => {
              const x = dish(m.dish); if (!x) return null;
              const ps = x.perServing || {}, key = `${dayIdx}-${j}`;
              return (
                <div key={j} className="dish">
                  <div className="row gap"><div><div className="dim tiny">{m.slot}</div><div className="dishname">{x.name}</div></div>
                    <span className="mono" style={{ color: C.cal }}>{Math.round(ps.calories)}</span></div>
                  <span className="dim tiny">{Math.round(ps.protein)}p · {Math.round(ps.carbs)}c · {Math.round(ps.fat)}f per serving</span>
                  {dateFor(dayIdx) === dayKey() && (
                    <button className="btn solid wide" disabled={logged[key]} onClick={() => {
                      onLog({ meal: m.slot, name: `${x.name}, 1 serving`, baseName: x.name, unit: "serving", qty: 1,
                        per: [+ps.calories || 0, +ps.protein || 0, +ps.carbs || 0, +ps.fat || 0],
                        calories: Math.round(ps.calories), protein: Math.round(ps.protein), carbs: Math.round(ps.carbs), fat: Math.round(ps.fat) });
                      setLogged((z) => ({ ...z, [key]: true }));
                    }}>{logged[key] ? "Logged ✓" : "Eat this"}</button>
                  )}
                </div>
              );
            })}
          </div>

          <button className="btn accent wide big" onClick={toList}>Build my grocery list</button>

          <div className="glass">
            <div className="mealhead">The dishes · {week.dishes.length} to cook</div>
            {week.dishes.map((x) => (
              <div key={x.id} className="dish">
                <div className="row gap"><div className="dishname">{x.name}</div><span className="dim tiny">makes {x.servingsMade}{+x.cookMinutes > 0 ? ` · ${Math.round(x.cookMinutes)} min` : ""}{+x.costUsd > 0 ? ` · ~$${Math.round(x.costUsd)}` : ""}</span></div>
                <div className="rowbtns">
                  <button className="btn ghost wide" onClick={() => setOpen(open === x.id ? null : x.id)}>{open === x.id ? "Hide recipe" : "Recipe"}</button>
                  <button className="btn ghost wide" disabled={saved[x.id]} onClick={() => saveRecipe(x)}>{saved[x.id] ? "Saved ✓" : "Save to my recipes"}</button>
                </div>
                {open === x.id && (
                  <div className="recipe fadein">
                    <ul>{(x.ingredients || []).map((t, n) => <li key={n}>{t}</li>)}</ul>
                    <ol>{(x.steps || []).map((t, n) => <li key={n}>{t}</li>)}</ol>
                  </div>
                )}
              </div>
            ))}
            <p className="dim tiny pad">Macros here are the planner's estimates. When you cook a dish, rebuild it in Add food → Recipe by weighing — that's what makes it exact.</p>
          </div>
        </>
      )}
    </>
  );
}

function Labs({ data, setData }) {
  const labs = data.labs || [];
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  const [unit, setUnit] = useState("");
  const [date, setDate] = useState(dayKey());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [found, setFound] = useState(null);   // rows read from a report, waiting for you to confirm
  const [manual, setManual] = useState(false);
  const focus = labFocus(labs);

  const add = () => {
    if (!name.trim() || value === "") return;
    setData((d) => ({ ...d, labs: [{ id: crypto.randomUUID(), name: name.trim(), value, unit: unit.trim(), date, u: Date.now() }, ...(d.labs || [])].slice(0, 150) }));
    setName(""); setValue(""); setUnit("");
  };

  const readReport = async (e) => {
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f) return;
    setBusy(true); setErr(""); setFound(null);
    try {
      const isPdf = f.type === "application/pdf";
      if (isPdf && f.size > 4 * 1024 * 1024) throw new Error("big");
      const data64 = isPdf
        ? await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result.split(",")[1]); r.onerror = rej; r.readAsDataURL(f); })
        : (await shrinkPhoto(f, 1800, 0.85)).split(",")[1];
      const p = await askClaude([
        { type: "image", source: { type: "base64", media_type: isPdf ? "application/pdf" : "image/jpeg", data: data64 } },
        { type: "text", text: `This is a lab report or blood work results. Transcribe the numeric results exactly as printed. Do not estimate or correct anything. Skip anything without a number. Use short common names (LDL, HDL, Total cholesterol, Triglycerides, A1c, Fasting glucose, ALT, AST, Vitamin D, Ferritin, TSH, Creatinine, eGFR, CRP, Uric acid, or the name as printed). Respond with ONLY JSON: {"date":"collection date as YYYY-MM-DD, or null","labs":[{"name":"...","value":"number as printed","unit":"unit as printed or empty"}]}` }], 3000);
      const rows = parseLabReport(p, dayKey());
      if (!rows.length) throw new Error("none");
      setFound(rows);
    } catch (x) { setErr(x.message === "big" ? "That PDF is over 4 MB. Take a photo of each page instead." : "Couldn't find lab values in that. Try a clearer, straight-on photo, or type them in."); }
    setBusy(false);
  };
  const saveFound = () => {
    setData((d) => ({ ...d, labs: mergeNewLabs(d.labs, found, () => crypto.randomUUID()).labs }));
    setFound(null);
  };

  return (
    <div className="glass pad stack">
      <h2>Lab results</h2>
      <p className="dim tiny">Saved to your profile and synced to your other devices. Never shared with friends, even with sharing on. This isn't medical advice and doesn't replace your doctor. It lets meal ideas, Next Up picks and food grades lean on general healthy-eating patterns for your numbers.</p>
      {focus.any && <div className="alert">{focus.hints.map((h, i) => <div key={i} className="small">{h}</div>)}</div>}
      <label className="btn solid wide" style={{ textAlign: "center", cursor: "pointer" }}>{busy ? "Reading your report…" : "Upload a photo or PDF of your results"}
        <input type="file" accept="image/*,application/pdf" onChange={readReport} style={{ display: "none" }} disabled={busy} /></label>
      {err && <p className="alert small">{err}</p>}
      {found && (
        <div className="glass pad stack">
          <strong>Check these against your report</strong>
          {found.map((r, i) => (
            <div key={i} className="row tiny"><span>{r.name}</span><span className="dim">{r.value}{r.unit ? ` ${r.unit}` : ""} · {r.date}</span>
              <button className="icon" onClick={() => setFound(found.filter((_, j) => j !== i))}><X size={14} /></button></div>))}
          <div className="row gap"><button className="btn solid wide" onClick={saveFound} disabled={!found.length}>Add {found.length} to my profile</button>
            <button className="btn ghost" onClick={() => setFound(null)}>Cancel</button></div>
        </div>)}
      <button className="btn ghost wide" onClick={() => setManual(!manual)}>{manual ? "Hide typing them in" : "Or type them in"}</button>
      {manual && <>
        <div className="chips">{LAB_PRESETS.map((l) => (
          <button key={l} className={name === l ? "chip on" : "chip"} onClick={() => setName(l)}>{l}</button>))}</div>
        <div className="row gap">
          <input placeholder="Marker" value={name} onChange={(e) => setName(e.target.value)} />
          <input className="mini" placeholder="Value" value={value} onChange={(e) => setValue(e.target.value)} />
        </div>
        <div className="row gap">
          <input placeholder="Unit (mg/dL, %, ng/mL)" value={unit} onChange={(e) => setUnit(e.target.value)} />
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <button className="btn solid wide" onClick={add} disabled={!name.trim() || value === ""}>Add marker</button>
      </>}
      {labs.map((l) => (
        <div key={l.id} className="row tiny">
          <span>{l.name}</span>
          <span className="dim">{l.value}{l.unit ? ` ${l.unit}` : ""} · {l.date}</span>
          <button className="icon" onClick={() => setData((d) => ({ ...d, deleted: tombstone(d, "lab:" + l.id), labs: d.labs.filter((x) => x.id !== l.id) }))}><X size={14} /></button>
        </div>
      ))}
    </div>
  );
}


/* ---------- access gate ---------- */
function Gate({ onOk }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const submit = async () => {
    if (!code.trim()) return;
    setBusy(true); setErr("");
    localStorage.setItem("cutlog:code", code.trim());
    try { await groupsApi({ op: "ping" }); onOk(); }
    catch {
      localStorage.removeItem("cutlog:code");
      setErr("That code didn't work. Check it with whoever sent you here.");
    }
    setBusy(false);
  };

  return (
    <div className="glass pad stack" style={{ marginTop: "22vh" }}>
      <h2>D1 Reload</h2>
      <p className="dim small">This one's invite-only. Enter the code you were given.</p>
      <input autoFocus placeholder="Access code" value={code}
        onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submit()} />
      <button className="btn accent wide" onClick={submit} disabled={busy || !code.trim()}>
        {busy ? "Checking…" : "Let me in"}</button>
      {err && <p className="alert">{err}</p>}
      <p className="dim tiny">Entered once per device, then remembered.</p>
    </div>
  );
}

/* ---------- shopping list ---------- */
function Shopping({ data, setData }) {
  const list = data.list || [];
  const [busy, setBusy] = useState(false);
  const [merged, setMerged] = useState(null);

  const toggle = (mealId, idx) => setData((d) => ({ ...d, list: d.list.map((m) => m.id !== mealId ? m
    : { ...m, u: Date.now(), items: m.items.map((it, i) => i === idx ? { ...it, done: !it.done } : it) }) }));

  const tidy = async () => {
    setBusy(true);
    try {
      const all = list.flatMap((m) => m.items.map((i) => i.text));
      const p = await askClaude([{ type: "text", text: `Combine this shopping list. Add up duplicate ingredients into a single line with a total amount, round to what a shop actually sells (you buy a dozen eggs, not 7), and group by supermarket section.

${all.join("\n")}

Respond with ONLY JSON:
{"sections":[{"name":"Produce"|"Meat & fish"|"Dairy"|"Pantry"|"Frozen"|"Other","items":["total amount + item"]}]}` }]);
      setMerged(p.sections || []);
    } catch { setMerged(null); }
    setBusy(false);
  };

  if (!list.length) return (
    <div className="glass pad fadein" style={{ marginTop: 12 }}>
      <p className="dim small">Nothing on the list yet. Hit "+ List" on any menu option that has a recipe and its ingredients land here.</p>
    </div>
  );

  return (
    <div className="glass fadein" style={{ marginTop: 12 }}>
      {list.map((m) => (
        <div key={m.id}>
          <div className="mealhead">
            {m.name}
            <span className="right"><button className="icon" onClick={() => setData((d) => ({ ...d, deleted: tombstone(d, "list:" + m.id), list: d.list.filter((x) => x.id !== m.id) }))}><X size={14} /></button></span>
          </div>
          {m.items.map((it, i) => (
            <button key={i} className="listitem" onClick={() => toggle(m.id, i)}>
              <span className={it.done ? "tick on" : "tick"}>{it.done ? "✓" : ""}</span>
              <span style={{ opacity: it.done ? 0.4 : 1, textDecoration: it.done ? "line-through" : "none" }}>{it.text}</span>
            </button>
          ))}
        </div>
      ))}
      <div className="pad stack">
        <button className="btn accent wide" onClick={tidy} disabled={busy}>
          {busy ? "Adding it up…" : "Combine into one shopping list"}</button>
        {merged && merged.map((sec) => (
          <div key={sec.name}>
            <div className="dim tiny" style={{ marginTop: 8, textTransform: "uppercase", letterSpacing: ".06em" }}>{sec.name}</div>
            {sec.items.map((i, n) => <div key={n} style={{ fontSize: 14, padding: "3px 0" }}>{i}</div>)}
          </div>
        ))}
        <button className="btn ghost wide" onClick={() => { setData((d) => ({ ...d, list: [], deleted: (d.list || []).reduce((acc, x) => ({ ...acc, ["list:" + x.id]: Date.now() }), d.deleted || {}) })); setMerged(null); }}>Clear the list</button>
      </div>
    </div>
  );
}

/* ---------- weight ---------- */
function WaistCard({ days }) {
  const pts = Object.entries(days).filter(([, d]) => +d.waist > 0).map(([k, d]) => ({ day: k, waist: +d.waist })).sort((a, b) => a.day.localeCompare(b.day));
  if (!pts.length) return null;
  const first = pts[0].waist, last = pts[pts.length - 1].waist, change = +(last - first).toFixed(2);
  return (
    <div className="glass pad">
      <div className="row"><h2>Waist</h2>
        <span className="mono" style={{ color: change < 0 ? C.protein : undefined }}>{last}" {pts.length > 1 ? `· ${change > 0 ? "+" : ""}${change}"` : ""}</span></div>
      {pts.length > 1 && (
        <ResponsiveContainer width="100%" height={140}>
          <LineChart data={pts} margin={{ top: 8, right: 8, left: -22, bottom: 0 }}>
            <CartesianGrid stroke={C.grid} vertical={false} />
            <XAxis dataKey="day" tick={{ fontSize: 10, fill: C.axis }} tickFormatter={(k) => k.slice(5)} axisLine={false} tickLine={false} />
            <YAxis domain={["dataMin - 1", "dataMax + 1"]} tick={{ fontSize: 10, fill: C.axis }} axisLine={false} tickLine={false} />
            <Line type="monotone" dataKey="waist" stroke={C.carbs} strokeWidth={2.5} dot={{ r: 3 }} />
          </LineChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}

function Thumb({ id, onClick }) {
  const [src, setSrc] = useState(null);
  useEffect(() => { let live = true; loadPhoto(id).then((s) => live && setSrc(s)); return () => { live = false; }; }, [id]);
  return <button className="thumb" onClick={onClick}>{src ? <img src={src} alt="" /> : <span className="dim tiny">…</span>}</button>;
}

function Progress({ data, setData }) {
  const photos = (data.photos || []).slice().sort((a, b) => b.date.localeCompare(a.date) || b.u - a.u);
  const [view, setView] = useState(null);           // null | id | "compare"
  const [big, setBig] = useState({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const code = localStorage.getItem("cutlog:sync");

  // Photos taken before sync was switched on: upload them now.
  useEffect(() => {
    if (!code) return;
    (async () => {
      for (const p of photos.filter((x) => !x.up)) {
        const img = await photoDb.get(p.id).catch(() => null);
        if (!img) continue;
        try {
          await api("/api/photos", { op: "put", code, id: p.id, image: img });
          setData((d) => ({ ...d, photos: (d.photos || []).map((x) => x.id === p.id ? { ...x, up: true, u: Date.now() } : x) }));
        } catch { /* try again next time */ }
      }
    })();
  }, [code, photos.length]);

  useEffect(() => {
    const ids = view === "compare" ? [photos[photos.length - 1]?.id, photos[0]?.id] : view ? [view] : [];
    ids.filter(Boolean).forEach((id) => loadPhoto(id).then((src) => setBig((b) => ({ ...b, [id]: src }))));
  }, [view]);

  const add = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setBusy(true); setErr("");
    try {
      const img = await shrinkPhoto(f);
      const id = crypto.randomUUID();
      await photoDb.put(id, img);
      let up = false;
      if (code) { try { await api("/api/photos", { op: "put", code, id, image: img }); up = true; } catch { /* backfilled later */ } }
      const w = data.days[dayKey()]?.weight;
      setData((d) => ({ ...d, photos: [...(d.photos || []), { id, date: dayKey(), weight: w ? +w : null, up, u: Date.now() }] }));
    } catch { setErr("Couldn't save that photo."); }
    setBusy(false);
  };

  const remove = async (id) => {
    await photoDb.del(id).catch(() => {});
    if (code) api("/api/photos", { op: "delete", code, id }).catch(() => {});
    setData((d) => ({ ...d, deleted: tombstone(d, "photo:" + id), photos: (d.photos || []).filter((x) => x.id !== id) }));
    setView(null);
  };

  const label = (p) => `${prettyDay(p.date)}${p.weight ? ` · ${p.weight} lb` : ""}`;
  const firstP = photos[photos.length - 1], lastP = photos[0];

  return (
    <div className="glass pad stack">
      <div className="row"><h2>Progress photos</h2>
        {photos.length > 1 && <button className="chip" onClick={() => setView("compare")}>Compare first → latest</button>}</div>
      <p className="dim tiny">Same spot, same light, same time of day — every week or two. {code ? "Synced to your devices under your sync code." : "Stored only on this device. Turn on sync to keep them if you switch phones."}</p>
      {photos.length > 0 && <div className="thumbs">{photos.map((p) => <Thumb key={p.id} id={p.id} onClick={() => setView(p.id)} />)}</div>}
      <label className="dropzone">{busy ? "Saving…" : "Take a progress photo"}
        <input type="file" accept="image/*" capture="user" onChange={add} style={{ display: "none" }} disabled={busy} /></label>
      {err && <p className="alert">{err}</p>}

      {view && (
        <div className="viewer" onClick={() => setView(null)}>
          <div className="viewerInner" onClick={(e) => e.stopPropagation()}>
            {view === "compare" ? (
              <div className="compare">
                {[firstP, lastP].map((p) => (
                  <div key={p.id}><img src={big[p.id] || ""} alt="" /><p className="dim tiny center">{label(p)}</p></div>))}
              </div>
            ) : (
              <>
                <img src={big[view] || ""} alt="" className="full" />
                <p className="dim tiny center">{label(photos.find((p) => p.id === view) || { date: dayKey() })}</p>
                <button className="btn ghost wide" onClick={() => remove(view)}>Delete this photo</button>
              </>
            )}
            <button className="btn solid wide" onClick={() => setView(null)}>Close</button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------- workouts: what you did, which part of the body, how long, how hard ---------- */
function WorkoutLog({ day, dayId, updateDay, setData, weight, recovering, proteinBonus }) {
  const sessions = day.sessions || [];
  const [open, setOpen] = useState(null);
  const setSessions = (fn) => updateDay(dayId, (d) => {
    const next = fn(d.sessions || []);
    return { ...d, sessions: next, tags: [...new Set([...(d.tags || []).filter((t) => !WK[t]), ...kindsOf(next)])] };
  });
  const add = (kind) => { const s = newSession(kind); setSessions((l) => [...l, s]); setOpen(s.id); };
  const edit = (id, patch) => setSessions((l) => l.map((x) => (x.id === id ? { ...x, ...patch, u: Date.now() } : x)));
  const remove = (id) => { setData((d) => { const left = (d.days[dayId]?.sessions || []).filter((x) => x.id !== id); return { ...d, deleted: tombstone(d, "sess:" + id), days: { ...d.days, [dayId]: { ...(d.days[dayId] || blankDay()), sessions: left, tags: [...new Set([...(d.days[dayId]?.tags || []).filter((t) => !WK[t]), ...kindsOf(left)])], u: Date.now() } } }; }); setOpen(null); };
  const ex = sessionExtra(sessions, weight, recovering);
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="small" style={{ fontWeight: 600 }}>What did you do today?</div>
      <div className="dim tiny" style={{ marginTop: -4 }}>Tap a workout to add it, then say which part of the body, how long and how hard.</div>
      <div className="chips">{Object.entries(WK).map(([k, v]) => <button key={k} className="chip" onClick={() => add(k)}>+ {v.label}</button>)}</div>
      {(day.tags || []).filter((t) => WK[t] && !sessions.some((x) => x.kind === t)).map((t) => (
        <div key={t} className="sess row"><div><div className="sessname">{WK[t].label}</div><div className="dim tiny">Quick tag, no details yet</div></div>
          <button className="chip" onClick={() => add(t)}>Add details</button></div>))}
      {sessions.map((s) => {
        const k = WK[s.kind]; const isOpen = open === s.id;
        return (
          <div key={s.id} className="sess">
            <div className="row sesshead" role="button" tabIndex={0} aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : s.id)}>
              <div><div className="sessname">{describeSession(s)}{s.src === "watch" && <span className="tagpill" style={{ marginLeft: 6 }}>Watch</span>}</div>
                <div className="dim tiny">About {netCal(s, weight)} calories above resting{+s.dist ? ` · ${s.dist} mi` : ""} · tap to {isOpen ? "close" : "edit"}</div></div>
              <button className="icon" aria-label="Remove workout" onClick={(e) => { e.stopPropagation(); remove(s.id); }}><X size={15} /></button>
            </div>
            {isOpen && (
              <div className="stack fadein" style={{ gap: 10, marginTop: 8 }}>
                {k.focus.length > 1 && <div><label>Which part of the body</label>
                  <div className="chips">{k.focus.map((f) => <button key={f} className={s.focus === f ? "chip on" : "chip"} onClick={() => edit(s.id, { focus: f })}>{WFOCUS[f]}</button>)}</div></div>}
                <div><label>How long (minutes)</label>
                  <div className="chips">{WDUR.map((m) => <button key={m} className={+s.min === m ? "chip on" : "chip"} onClick={() => edit(s.id, { min: m })}>{m}</button>)}
                    <input className="mini" type="number" inputMode="numeric" min="1" max="600" aria-label="Minutes" value={s.min} onChange={(e) => edit(s.id, { min: e.target.value === "" ? "" : Math.max(0, Math.min(600, +e.target.value)) })} style={{ width: 76 }} /></div></div>
                <div><label>How hard was it</label>
                  <div className="chips">{WEFFORT.map((e) => <button key={e.n} className={+s.effort === e.n ? "chip on" : "chip"} onClick={() => edit(s.id, { effort: e.n })}>{e.label}</button>)}</div>
                  <div className="dim tiny">{WEFFORT.find((e) => e.n === +s.effort)?.hint}</div></div>
                {(s.kind === "cardio" || s.kind === "walk" || s.kind === "ball") && <div className="row wideinput"><label style={{ margin: 0 }}>Distance (miles, optional)</label>
                  <input className="mini" type="number" step="0.1" inputMode="decimal" placeholder="—" value={s.dist} onChange={(e) => edit(s.id, { dist: e.target.value })} /></div>}
              </div>
            )}
          </div>
        );
      })}
      {ex && <p className="small">{recovering ? "Recovery mode is on, so no extra calories or protein are added today." : <>This adds <strong>+{ex.earned} calories</strong>{proteinBonus > 0 ? <> and <strong>+{proteinBonus}g protein</strong></> : null} to today. That's about half of what the workouts burned, capped at 500. Steps are already counted in your daily budget.</>}</p>}
    </div>
  );
}

/* ---------- meal prep: build a batch, split it into servings, count them down as you eat ---------- */
function PrepPanel({ data, setData, dayId, updateDay, onDone }) {
  const preps = data.preps || [];
  const [view, setView] = useState(preps.length ? "list" : "new");
  const [step, setStep] = useState(1);
  const [name, setName] = useState("");
  const [ings, setIngs] = useState([]);
  const [n, setN] = useState(6);
  const [round, setRound] = useState(0);
  const [slot, setSlot] = useState(guessMeal());
  const [justMade, setJustMade] = useState(null);
  const tot = prepTotals(ings), per = perServing(ings, n);
  const reset = () => { setStep(1); setName(""); setIngs([]); setN(6); setRound((r) => r + 1); };
  const startFrom = (r) => { if (r) { const f = fromRecipe(r); setName(f.name); setIngs(f.ingredients); setN(f.servings); } setStep(2); };
  const save = () => {
    const id = crypto.randomUUID();
    const prep = { id, name: name.trim() || "Meal prep", servings: Math.max(1, Math.round(+n) || 1), eaten: 0, made: dayKey(), ingredients: ings.map((i) => ({ ...i })), u: Date.now() };
    setData((d) => ({ ...d, preps: [...(d.preps || []), prep] }));
    setJustMade(id); setView("list"); reset();
  };
  const eatOne = (pr) => {
    if (servingsLeft(pr) < 1) return;
    const it = servingItem(pr);
    updateDay(dayId, (d) => ({ ...d, foods: [...d.foods, { id: crypto.randomUUID(), meal: slot, at: stampFor(dayId), u: Date.now(), ...it }] }));
    setData((d) => ({ ...d, preps: countEaten(d.preps || [], [{ prepId: pr.id }]) }));
    pop({ calories: it.calories, protein: it.protein });
  };
  const remove = (pr) => setData((d) => ({ ...d, preps: (d.preps || []).filter((x) => x.id !== pr.id), deleted: tombstone(d, "prep:" + pr.id) }));
  if (view === "list") return (
    <div className="steps fadein">
      <div className="stepbox">
        <div className="steptitle">Your meal prep</div>
        {preps.length === 0 && <p className="dim small">No batches yet.</p>}
        {preps.length > 0 && <p className="dim small">{preps.length} batch{preps.length === 1 ? "" : "es"} planned, {madeCount(preps)} servings in all.</p>}
        {preps.length > 0 && <><div className="dim tiny">Log a serving as</div><div className="chips">{MEALS.map((m) => <button key={m} className={slot === m ? "chip on" : "chip"} onClick={() => setSlot(m)}>{m}</button>)}</div></>}
        {preps.map((pr) => { const left = servingsLeft(pr), ps = perServing(pr.ingredients, pr.servings), tt = prepTotals(pr.ingredients); return (
          <div key={pr.id} className="dish" style={pr.id === justMade ? { outline: "2px solid rgba(255,255,255,.4)" } : undefined}>
            <div className="row"><div className="dishname">{pr.name}</div><span className="mono">{left} of {pr.servings} left</span></div>
            <div className="histmacros"><strong>{ps.calories} cal each</strong><span className="mP">P {Math.round(ps.protein)}g</span><span className="mC">C {Math.round(ps.carbs)}g</span><span className="mF">F {Math.round(ps.fat)}g</span></div>
            <div className="dim tiny">Whole batch: {tt.calories.toLocaleString()} cal · {Math.round(tt.protein)}g protein · {pr.ingredients.length} ingredient{pr.ingredients.length === 1 ? "" : "s"}</div>
            <div className="rowbtns">
              <button className="btn solid wide" disabled={left < 1} onClick={() => eatOne(pr)}>{left < 1 ? "All eaten" : "Eat one serving"}</button>
              <button className="btn ghost" onClick={() => remove(pr)}>Remove</button>
            </div>
          </div>); })}
        <button className="btn accent wide" onClick={() => { setView("new"); reset(); }}>+ Make a new batch</button>
        <button className="btn ghost wide" onClick={onDone}>Done</button>
      </div>
    </div>);
  return (
    <div className="steps fadein">
      {step === 1 && <div className="stepbox">
        <div className="steptitle"><span className="stepnum">1</span>What are you prepping?</div>
        <input placeholder="Name it, like Chicken and rice bowls" value={name} onChange={(e) => setName(e.target.value)} />
        <div className="optlist">
          <button className="bigopt" disabled={!name.trim()} onClick={() => startFrom(null)}>Build it from ingredients<small>Add each thing that goes in</small></button>
          {(data.recipes || []).map((r) => <button key={r.id} className="bigopt" onClick={() => startFrom(r)}>Start from my recipe: {r.name}<small>{(r.items || []).length} ingredient{(r.items || []).length === 1 ? "" : "s"} saved</small></button>)}
        </div>
        {preps.length > 0 ? <button className="btn ghost wide" onClick={() => setView("list")}>Back to my meal prep</button> : <button className="btn ghost wide" onClick={onDone}>Cancel</button>}
      </div>}
      {step === 2 && <div className="stepbox">
        <div className="steptitle"><span className="stepnum">2</span>What goes into {name.trim() || "it"}?</div>
        {ings.length > 0 && <div className="ingredients">
          {ings.map((i, k) => (
            <div key={i.id || k} className="row small ingrow"><span style={{ flex: 1 }}>{i.name}</span><span className="mono dim">{Math.round(i.calories)} cal · {Math.round(i.protein)}p</span>
              <button className="icon" aria-label={`Remove ${i.name}`} onClick={() => setIngs((x) => x.filter((_, j) => j !== k))}><X size={13} /></button></div>))}
          <div className="row small" style={{ paddingTop: 8 }}><strong>Batch so far</strong><span className="mono">{tot.calories.toLocaleString()} cal · {Math.round(tot.protein)}p · {Math.round(tot.carbs)}c · {Math.round(tot.fat)}f</span></div>
        </div>}
        <AddFood key={round} bare mode0={null} meal="Lunch" setMeal={() => {}} onCancel={() => {}} calib={data.calib || []} recipes={[]} setData={setData}
          onCalib={(c) => setData((d) => ({ ...d, calib: [c, ...(d.calib || [])].slice(0, 12) }))}
          onAdd={(items) => { setIngs((x) => [...x, ...items.map((i) => ({ ...i, id: crypto.randomUUID() }))]); setRound((r) => r + 1); }} />
        <div className="rowbtns">
          <GoBack onClick={() => setStep(1)} to="name and recipe" />
          <button className="btn solid wide" disabled={!ings.length} onClick={() => setStep(3)}>Next: how many servings</button>
        </div>
      </div>}
      {step === 3 && <div className="stepbox">
        <div className="steptitle"><span className="stepnum">3</span>How many servings are you making?</div>
        <div className="chips">{[2, 3, 4, 5, 6, 8, 10, 12].map((v) => <button key={v} className={+n === v ? "chip on" : "chip"} onClick={() => setN(v)}>{v}</button>)}</div>
        <div className="row"><label style={{ margin: 0 }}>Other number</label><input className="mini" type="number" inputMode="numeric" min="1" max="60" aria-label="Servings" value={n} onChange={(e) => setN(e.target.value === "" ? "" : Math.max(0, Math.min(60, +e.target.value)))} style={{ width: 90 }} /></div>
        <div className="quad">
          {[["calories", per.calories], ["protein", per.protein], ["carbs", per.carbs], ["fat", per.fat]].map(([l, v], i) => (
            <div key={l}><div className="midnum" style={{ color: [C.cal, C.protein, C.carbs, C.fat][i] }}>{Math.round(v)}</div><div className="dim tiny">{l} each</div></div>))}
        </div>
        <p className="dim small">Whole batch: {tot.calories.toLocaleString()} calories ÷ {Math.max(1, Math.round(+n) || 1)} servings = <strong>{per.calories} calories each</strong>.</p>
        <div className="rowbtns">
          <GoBack onClick={() => setStep(2)} to="ingredients" />
          <button className="btn solid wide" disabled={!(+n >= 1)} onClick={() => setStep(4)}>Next</button>
        </div>
      </div>}
      {step === 4 && <div className="stepbox">
        <div className="steptitle"><span className="stepnum">4</span>Ready to save</div>
        <p className="small"><strong>{name.trim() || "Meal prep"}</strong>: {Math.round(+n)} servings, {per.calories} calories and {Math.round(per.protein)}g protein each.</p>
        <p className="dim tiny">When you eat one, tap "Eat one serving" here, or pick it under Eat a meal. I'll count them down for you.</p>
        <div className="rowbtns">
          <GoBack onClick={() => setStep(3)} to="servings" />
          <button className="btn solid wide" onClick={save}>Save batch</button>
        </div>
      </div>}
    </div>
  );
}

/* ---------- your agent: macros, a check on the numbers, what it knows about you, what to eat next ---------- */
function AgentPanel({ data, setData, day, dayId, targets, left, onDone, removeFood, updateDay }) {
  const [step, setStep] = useState(1);
  const [kept, setKept] = useState({});     // findings you said are fine
  const [w, setW] = useState("");
  const m = macrosLeft(day.foods, targets);
  const wi = weightInfo(data.days, data.profile, dayKey());
  const found = checkDay(day.foods, { weightAgeDays: wi.ageDays, weight: wi.weight }).filter((x) => !kept[(x.id || x.type) + x.type]);
  const know = knowledge(data.profile, data.labs, wi);
  const fix = (x) => { if (x.fix === "remove") removeFood(x.id); setKept((k) => ({ ...k, [(x.id || x.type) + x.type]: true })); };
  const saveWeight = () => { if (!(+w > 0)) return; updateDay(dayKey(), (d) => ({ ...d, weight: String(+w) })); setW(""); };
  const proteinLeft = m.left.protein;
  const top = useMemo(() => topFoods(data.days, { todayKey: dayKey() }), [data.days]);
  const tv = taste(data.profile, top);
  const [newLike, setNewLike] = useState("");
  const saveTaste = (patch) => setData((d) => ({ ...d, profile: { ...d.profile, ...patch } }));
  const addLike = () => { const v = newLike.trim(); if (!v) return; saveTaste({ likes: [...(data.profile.likes || []), v], avoidFoods: (data.profile.avoidFoods || []).filter((x) => x.toLowerCase() !== v.toLowerCase()) }); setNewLike(""); };
  const addAvoid = () => { const v = newLike.trim(); if (!v) return; saveTaste({ avoidFoods: [...(data.profile.avoidFoods || []), v], likes: (data.profile.likes || []).filter((x) => x.toLowerCase() !== v.toLowerCase()) }); setNewLike(""); };
  const dropLike = (name) => saveTaste({ likes: (data.profile.likes || []).filter((x) => x !== name), avoidFoods: [...(data.profile.avoidFoods || []), name] });
  const undoAvoid = (name) => saveTaste({ avoidFoods: (data.profile.avoidFoods || []).filter((x) => x !== name) });
  // step 5: a recipe from your tastes, sized to what's left
  const [rslot, setRslot] = useState(guessMeal());
  const [share, setShare] = useState(m.left.calories > 700 ? "half" : "all");
  const [rbusy, setRbusy] = useState(false);
  const [rerr, setRerr] = useState("");
  const [rec, setRec] = useState(null);
  const [tried, setTried] = useState([]);
  const [rlogged, setRlogged] = useState(false);
  const makeRecipe = async () => {
    setRbusy(true); setRerr(""); setRlogged(false);
    const f = share === "half" ? 0.5 : 1;
    try {
      const p = await askClaude([{ type: "text", text: recipePrompt({ meal: rslot, calories: Math.max(200, m.left.calories * f), protein: Math.max(20, m.left.protein * f), carbs: m.left.carbs * f, fat: m.left.fat * f, likes: tv.likes.map((x) => x.name), avoid: tv.avoid, already: tried }) }], 2500);
      if (!p.name || !(+p.calories > 0)) throw new Error("No recipe came back. Try again.");
      setRec(p); setTried((t) => [...t, p.name].slice(-6));
    } catch (e) { setRerr(String(e.message || e).slice(0, 200)); }
    setRbusy(false);
  };
  const logRecipe = () => {
    updateDay(dayId, (d) => ({ ...d, foods: [...d.foods, { id: crypto.randomUUID(), meal: rslot, at: stampFor(dayId), u: Date.now(), name: rec.name, calories: Math.round(+rec.calories), protein: Math.round(+rec.protein || 0), carbs: Math.round(+rec.carbs || 0), fat: Math.round(+rec.fat || 0) }] }));
    pop({ calories: +rec.calories, protein: +rec.protein || 0 }); setRlogged(true);
  };
  return (
    <div className="steps fadein">
      {step === 1 && <div className="stepbox">
        <div className="steptitle"><span className="stepnum">1</span>Your macros today</div>
        <p className="small">{m.left.calories >= 0 ? <>You have <strong>{m.left.calories.toLocaleString()} calories</strong> and <strong>{Math.max(0, proteinLeft)}g protein</strong> left.</> : <>You're <strong>{Math.abs(m.left.calories).toLocaleString()} calories</strong> over today.</>}{proteinLeft > 0 && m.left.calories > 0 ? ` To hit protein, aim for about ${Math.round(proteinLeft / Math.max(1, (day.foods.length < 3 ? 3 - day.foods.length : 1)))}g in each of your next meals.` : ""}</p>
        <div className="bars">
          <Bar label="Calories" have={m.have.calories} want={m.want.calories} color={C.cal} />
          <Bar label="Protein" have={m.have.protein} want={m.want.protein} color={C.protein} />
          {data.profile?.trackMacros !== false && <><Bar label="Carbs" have={m.have.carbs} want={m.want.carbs} color={C.carbs} />
          <Bar label="Fat" have={m.have.fat} want={m.want.fat} color={C.fat} /></>}
        </div>
        <button className="btn solid wide" onClick={() => setStep(2)}>Next: check my numbers</button>
        <button className="btn ghost wide" onClick={onDone}>Close</button>
      </div>}
      {step === 2 && <div className="stepbox">
        <div className="steptitle"><span className="stepnum">2</span>Are your numbers right?</div>
        {found.length === 0 && <p className="small"><strong>Looks good ✓</strong> Nothing in today's log looks off.</p>}
        {found.map((x) => (
          <div key={(x.id || x.type) + x.type} className="dish">
            <p className="small">{x.text}</p>
            {x.type === "weight" ? (
              <div className="row"><input className="mini" type="number" inputMode="decimal" placeholder="Weight (lb)" value={w} onChange={(e) => setW(e.target.value)} style={{ width: 120 }} />
                <button className="btn solid" disabled={!(+w > 0)} onClick={saveWeight}>Save weight</button></div>
            ) : (
              <div className="rowbtns">
                {x.fix === "remove" && <button className="btn solid wide" onClick={() => fix(x)}>Remove it</button>}
                <button className="btn ghost wide" onClick={() => setKept((k) => ({ ...k, [(x.id || x.type) + x.type]: true }))}>It's right, keep it</button>
              </div>)}
          </div>))}
        <div className="rowbtns">
          <GoBack onClick={() => setStep(1)} to="macros left" />
          <button className="btn solid wide" onClick={() => setStep(3)}>Next</button>
        </div>
      </div>}
      {step === 3 && <div className="stepbox">
        <div className="steptitle"><span className="stepnum">3</span>What I know about you</div>
        <p className="dim small">I use this to set your calories and macros. If something is missing or old, fix it in Settings.</p>
        {know.map((r) => <div key={r.label} className="row small"><span>{r.label}</span><span className={r.missing ? "dim" : "mono"}>{r.value || "Not set"}</span></div>)}
        <div className="small" style={{ fontWeight: 600, marginTop: 6 }}>Foods you like</div>
        <p className="dim tiny">I add the foods you log most. Tap one to say you don't want it.</p>
        <div className="chips">{tv.likes.length === 0 && <span className="dim small">Log a few meals and I'll learn these, or add some below.</span>}
          {tv.likes.map((x) => <button key={x.name} className="chip" aria-label={`Remove ${x.name}`} onClick={() => dropLike(x.name)}>{x.name}{x.auto ? " · logged a lot" : ""} ✕</button>)}</div>
        {tv.avoid.length > 0 && <><div className="dim tiny">Foods you avoid (tap to allow again)</div>
          <div className="chips">{tv.avoid.map((x) => <button key={x} className="chip" onClick={() => undoAvoid(x)}>{x} ↺</button>)}</div></>}
        <input placeholder="Type a food, like salmon or sweet potato" value={newLike} onChange={(e) => setNewLike(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") addLike(); }} />
        <div className="rowbtns">
          <button className="btn ghost wide" disabled={!newLike.trim()} onClick={addLike}>I like it</button>
          <button className="btn ghost wide" disabled={!newLike.trim()} onClick={addAvoid}>I avoid it</button>
        </div>
        <div className="rowbtns">
          <GoBack onClick={() => setStep(2)} to="the number check" />
          <button className="btn solid wide" onClick={() => setStep(4)}>Next: what to eat</button>
        </div>
      </div>}
      {step === 4 && <>
        <NextUp data={data} left={left} proteinLeft={targets.protein - m.have.protein} dayId={dayId} updateDay={updateDay} />
        <div className="rowbtns">
          <GoBack onClick={() => setStep(3)} to="what I know about you" />
          <button className="btn solid wide" onClick={() => setStep(5)}>Next: make me a recipe</button>
        </div>
      </>}
      {step === 5 && <div className="stepbox">
        <div className="steptitle"><span className="stepnum">5</span>Make me a recipe</div>
        <p className="small">I'll write one from foods you like that fits what you have left: <strong>{Math.max(0, m.left.calories).toLocaleString()} calories</strong> and <strong>{Math.max(0, m.left.protein)}g protein</strong>.</p>
        <div className="dim tiny">Which meal</div>
        <div className="chips">{MEALS.map((x) => <button key={x} className={rslot === x ? "chip on" : "chip"} onClick={() => setRslot(x)}>{x}</button>)}</div>
        <div className="dim tiny">How much of what's left</div>
        <div className="chips"><button className={share === "half" ? "chip on" : "chip"} onClick={() => setShare("half")}>About half</button><button className={share === "all" ? "chip on" : "chip"} onClick={() => setShare("all")}>All of it</button></div>
        {tv.likes.length > 0 && <p className="dim tiny">Using: {tv.likes.slice(0, 8).map((x) => x.name).join(", ")}</p>}
        {!rec && <button className="btn accent wide" disabled={rbusy} onClick={makeRecipe}>{rbusy ? "Writing your recipe…" : "Make my recipe"}</button>}
        {rerr && <p className="alert">{rerr}</p>}
        {rec && <div className="dish">
          <div className="dishname">{rec.name}</div>
          {rec.why && <p className="dim small">{rec.why}</p>}
          <div className="histmacros"><strong>{Math.round(+rec.calories)} cal</strong><span className="mP">P {Math.round(+rec.protein || 0)}g</span><span className="mC">C {Math.round(+rec.carbs || 0)}g</span><span className="mF">F {Math.round(+rec.fat || 0)}g</span>{rec.time && <span className="dim tiny">{rec.time}</span>}</div>
          <div className="dim tiny" style={{ marginTop: 8 }}>Ingredients</div>
          <ul className="tweaks">{(rec.ingredients || []).map((x, i) => <li key={i}>{typeof x === "string" ? x : `${x.amount || ""} ${x.item || ""}`}</li>)}</ul>
          <div className="dim tiny">Steps</div>
          <ol className="tweaks">{(rec.steps || []).map((x, i) => <li key={i}>{x}</li>)}</ol>
          <p className="dim tiny">Calories and macros are the AI's estimate. Weigh your food for exact numbers.</p>
          {rlogged ? <p className="small"><strong>Logged ✓</strong> It's on your {rslot.toLowerCase()}.</p>
            : <button className="btn solid wide" onClick={logRecipe}>I ate this, log it</button>}
          <button className="btn ghost wide" disabled={rbusy} onClick={() => { setRec(null); makeRecipe(); }}>{rbusy ? "Writing…" : "Make a different one"}</button>
        </div>}
        <div className="rowbtns">
          <GoBack onClick={() => setStep(4)} to="what to eat next" />
          <button className="btn solid wide" onClick={onDone}>Done</button>
        </div>
      </div>}
    </div>
  );
}

/* ---------- quick workout: tap what you trained, sets / reps / weight are all optional ---------- */
const QUICK_PARTS = ["Upper body", "Lower body", "Arms", "Legs", "Core", "Cardio", "Other"];
const quickStats = (l) => {
  const ss = (l.sets || []).filter((x) => +x.reps > 0);
  const wt = Math.max(+l.wtQuick || 0, ...ss.map((x) => +x.wt || 0));
  const reps = Math.max(0, ...ss.map((x) => +x.reps || 0));
  return { sets: l.setCount || (l.sets || []).length || 0, reps, wt };
};
const quickSummary = (l) => {
  const q = quickStats(l), bits = [];
  if (q.sets) bits.push(`${q.sets} set${q.sets === 1 ? "" : "s"}`);
  if (q.reps) bits.push(`${q.reps} reps`);
  if (q.wt) bits.push(`${q.wt} lb`);
  return bits.join(" · ");
};
// Most recent earlier entry with the same name that has any numbers on it.
function lastQuick(days, name, dayId, skipId) {
  const keys = Object.keys(days || {}).filter((k) => k <= dayId).sort().reverse();
  for (const k of keys) {
    const hit = [...(days[k]?.lifts || [])].reverse().find((l) => l.name === name && l.id !== skipId && (quickStats(l).reps || quickStats(l).wt));
    if (hit) return hit;
  }
  return null;
}
function QuickWorkout({ day, dayId, updateDay, setData, onDone, days }) {
  const [kind, setKind] = useState(null);
  const [sets, setSets] = useState("");
  const [reps, setReps] = useState("");
  const [wt, setWt] = useState("");
  const [saved, setSaved] = useState(null);   // { id, prev, now }
  const [ans, setAns] = useState(null);       // answer to "did you add weight?"
  const lifts = day.lifts || [];
  const num = (v, max) => { const n = Math.round(+v); return v !== "" && n > 0 ? Math.min(max, n) : 0; };
  const prev = kind ? lastQuick(days, kind, dayId, null) : null;
  const pq = prev ? quickStats(prev) : null;
  const save = () => {
    const n = num(sets, 50), r = num(reps, 200), w = wt !== "" && +wt >= 0 ? Math.min(2000, +wt) : 0;
    const lift = { id: crypto.randomUUID(), name: kind, setCount: n || undefined, wtQuick: w || undefined, sets: r ? Array.from({ length: n || 1 }, () => ({ reps: r, wt: w })) : [], u: Date.now() };
    updateDay(dayId, (d) => ({ ...d, lifts: [...(d.lifts || []), lift] }));
    setSaved({ id: lift.id, prev: pq, now: quickStats(lift) }); setAns(null);
  };
  const fixWeight = (v) => {
    const w = Math.min(2000, Math.max(0, +v || 0));
    updateDay(dayId, (d) => ({ ...d, lifts: (d.lifts || []).map((l) => (l.id === saved.id ? { ...l, wtQuick: w || undefined, sets: (l.sets || []).map((x) => ({ ...x, wt: w })), u: Date.now() } : l)) }));
    setSaved((x) => ({ ...x, now: { ...x.now, wt: w } }));
  };
  const remove = (l) => { setData((d) => ({ ...d, deleted: tombstone(d, "lift:" + l.id) })); updateDay(dayId, (d) => ({ ...d, lifts: (d.lifts || []).filter((x) => x.id !== l.id) })); };
  const again = () => { setKind(null); setSets(""); setReps(""); setWt(""); setSaved(null); setAns(null); };
  const useLast = () => { setSets(pq.sets ? String(pq.sets) : ""); setReps(pq.reps ? String(pq.reps) : ""); setWt(pq.wt ? String(pq.wt) : ""); };
  if (saved) {
    const { prev: p, now: n } = saved;
    let note = null, ask = false;
    if (!p) note = n.reps || n.wt ? "First one logged. Next time I'll compare it to this." : "Logged.";
    else if (n.wt > p.wt) note = `Weight is up ${Math.round((n.wt - p.wt) * 10) / 10} lb from last time (${p.wt} to ${n.wt}). That's progress.`;
    else if (n.wt && n.wt === p.wt && n.reps > p.reps) ask = true;
    else if (n.wt && n.wt === p.wt && n.reps === p.reps) note = "Same as last time. Next time, try one more rep or a little more weight.";
    else if (n.wt && n.wt < p.wt) note = `Lighter than last time (${p.wt} lb). That's fine for an easier day.`;
    else if (!n.wt && n.reps > p.reps) note = `More reps than last time (${p.reps} to ${n.reps}).`;
    else note = "Logged.";
    return (
      <div className="stepbox fadein">
        <div className="steptitle"><span className="stepnum">✓</span>{kind} logged</div>
        {ask && ans == null && (<>
          <p className="small">You did more reps than last time ({p.reps} to {n.reps}) at the same weight. <strong>Did you increase the weight too?</strong></p>
          <div className="rowbtns"><button className="btn solid" onClick={() => setAns("yes")}>Yes</button><button className="btn ghost" onClick={() => setAns("no")}>No, same weight</button></div>
        </>)}
        {ask && ans === "yes" && (<>
          <label>What weight did you use now? (lb)</label>
          <input type="number" inputMode="decimal" min="0" aria-label="New weight" defaultValue={n.wt} onBlur={(e) => { if (e.target.value !== "") { fixWeight(e.target.value); setAns("done"); } }} />
          <button className="btn solid wide" onClick={(e) => { const v = e.currentTarget.parentElement.querySelector("input").value; if (v !== "") { fixWeight(v); setAns("done"); } }}>Save new weight</button>
        </>)}
        {ask && ans === "no" && <p className="small">More reps at the same weight is good. When you can do that comfortably, add a little weight.</p>}
        {ask && ans === "done" && <p className="small">Weight is now {saved.now.wt} lb{saved.now.wt > p.wt ? `, up ${Math.round((saved.now.wt - p.wt) * 10) / 10} lb from last time. That's progress.` : "."}</p>}
        {note && <p className="small">{note}</p>}
        <button className="btn ghost wide" onClick={again}>Log another workout</button>
        <button className="btn solid wide" onClick={onDone}>Done</button>
      </div>);
  }
  return (
    <div className="stepbox fadein">
      {!kind ? (
        <>
          <div className="steptitle">What workout did you do?</div>
          <div className="optlist">{QUICK_PARTS.map((p) => <button key={p} className="bigopt" onClick={() => setKind(p)}>{p}</button>)}</div>
          {lifts.length > 0 && (
            <div className="stack">
              <p className="dim small">Logged today</p>
              {lifts.map((l) => (
                <div key={l.id} className="row"><span><b>{l.name}</b>{quickSummary(l) ? <span className="dim"> · {quickSummary(l)}</span> : null}</span>
                  <button className="icon" aria-label={`Remove ${l.name}`} onClick={() => remove(l)}><X size={18} /></button></div>))}
            </div>)}
        </>
      ) : (
        <>
          <GoBack onClick={() => setKind(null)} to="the workout choices" />
          <div className="steptitle">{kind}</div>
          {prev && <div className="row"><span className="small">Last time: <b>{quickSummary(prev)}</b></span><button className="chip" onClick={useLast}>Use these</button></div>}
          <p className="dim small">All of these are optional. Leave them blank if you just want to log it.</p>
          <div className="row gap">
            <div style={{ flex: 1 }}><label>Sets</label><input type="number" inputMode="numeric" min="0" placeholder="Sets" aria-label="Sets" value={sets} onChange={(e) => setSets(e.target.value)} /></div>
            <div style={{ flex: 1 }}><label>Reps</label><input type="number" inputMode="numeric" min="0" placeholder="Reps" aria-label="Reps" value={reps} onChange={(e) => setReps(e.target.value)} /></div>
            <div style={{ flex: 1 }}><label>Weight (lb)</label><input type="number" inputMode="decimal" min="0" placeholder="Weight" aria-label="Weight" value={wt} onChange={(e) => setWt(e.target.value)} /></div>
          </div>
          <button className="btn solid big wide" onClick={save}>Save workout</button>
        </>
      )}
    </div>
  );
}

/* ---------- workout wizard: one question at a time (what, which part, how long, how hard) ---------- */
function WorkoutWizard({ day, dayId, updateDay, weight, recovering, proteinBonus, onDone, data, setData }) {
  const [step, setStep] = useState(1);
  const [kind, setKind] = useState(null);
  const [focus, setFocus] = useState("");
  const [min, setMin] = useState(45);
  const [effort, setEffort] = useState(2);
  const [lifting, setLifting] = useState(false);
  const sessions = day.sessions || [];
  const save = () => {
    const sess = newSession(kind, { focus, min, effort });
    updateDay(dayId, (d) => { const next = [...(d.sessions || []), sess]; return { ...d, sessions: next, tags: [...new Set([...(d.tags || []).filter((t) => !WK[t]), ...kindsOf(next)])] }; });
    setStep(5);
  };
  const again = () => { setKind(null); setFocus(""); setMin(45); setEffort(2); setStep(1); };
  const k = kind ? WK[kind] : null;
  const ex = sessionExtra(day.sessions || [], weight, recovering);
  if (lifting) return (
    <div className="stack fadein">
      <GoBack onClick={() => setLifting(false)} to="the workout choices" />
      <LiftLog {...{ data, setData, dayId, day, updateDay }} />
    </div>);
  return (
    <div className="steps fadein">
      {step === 1 && <div className="stepbox">
        <div className="steptitle"><span className="stepnum">1</span>What did you do?</div>
        <div className="optlist">
          {Object.entries(WK).map(([key, v]) => <button key={key} className="bigopt" onClick={() => { setKind(key); setFocus(v.defaultFocus || (v.focus || [])[0] || ""); setStep((v.focus || []).length > 1 ? 2 : 3); }}>{v.label}</button>)}
          <button className="bigopt" onClick={() => setLifting(true)}>Lifting with sets and reps<small>Log each exercise</small></button>
        </div>
        {sessions.length > 0 && <p className="dim small">Logged today: {sessions.map((x) => describeSession(x)).join(", ")}</p>}
        <button className="btn ghost wide" onClick={onDone}>Cancel</button>
      </div>}
      {step === 2 && k && <div className="stepbox">
        <div className="steptitle"><span className="stepnum">2</span>Which part of the body?</div>
        <div className="optlist">{k.focus.map((f) => <button key={f} className={focus === f ? "bigopt on" : "bigopt"} onClick={() => { setFocus(f); setStep(3); }}>{WFOCUS[f]}</button>)}</div>
        <GoBack onClick={() => setStep(1)} to="what you did" />
      </div>}
      {step === 3 && k && <div className="stepbox">
        <div className="steptitle"><span className="stepnum">3</span>How long?</div>
        <div className="optlist">{WDUR.map((m) => <button key={m} className={+min === m ? "bigopt on" : "bigopt"} onClick={() => { setMin(m); setStep(4); }}>{m} minutes</button>)}</div>
        <div className="row"><label style={{ margin: 0 }}>Other (minutes)</label>
          <input className="mini" type="number" inputMode="numeric" min="1" max="600" aria-label="Minutes" value={min} onChange={(e) => setMin(e.target.value === "" ? "" : Math.max(0, Math.min(600, +e.target.value)))} style={{ width: 90 }} /></div>
        <div className="rowbtns">
          <GoBack onClick={() => setStep(k.focus.length > 1 ? 2 : 1)} to={k.focus.length > 1 ? "which part of the body" : "what you did"} />
          <button className="btn solid wide" disabled={!+min} onClick={() => setStep(4)}>Next</button>
        </div>
      </div>}
      {step === 4 && k && <div className="stepbox">
        <div className="steptitle"><span className="stepnum">4</span>How hard was it?</div>
        <div className="optlist">{WEFFORT.map((e) => <button key={e.n} className={+effort === e.n ? "bigopt on" : "bigopt"} onClick={() => { setEffort(e.n); }}>{e.label}<small>{e.hint}</small></button>)}</div>
        <div className="rowbtns">
          <GoBack onClick={() => setStep(3)} to="how long" />
          <button className="btn solid wide" onClick={save}>Log workout</button>
        </div>
      </div>}
      {step === 5 && <div className="stepbox">
        <div className="steptitle"><span className="stepnum">✓</span>Workout logged</div>
        <p className="small">{recovering ? "Recovery mode is on, so no extra calories or protein are added today." : ex ? <>That adds <strong>+{ex.earned} calories</strong>{proteinBonus > 0 ? <> and <strong>+{proteinBonus}g protein</strong></> : null} to today.</> : "Nice work."}</p>
        <button className="btn ghost wide" onClick={again}>Log another workout</button>
        <button className="btn solid wide" onClick={onDone}>Done</button>
      </div>}
    </div>
  );
}

/* ---------- Stat Book: a box score of what you've done over 7, 15, 30, 60 days or all time ---------- */
function StatBook({ data }) {
  const [range, setRange] = useState(() => { try { return localStorage.getItem("cutlog:statrange") || "30"; } catch { return "30"; } });
  const pick = (id) => { setRange(id); try { localStorage.setItem("cutlog:statrange", id); } catch { /* fine */ } };
  const r = RANGES.find((x) => x.id === range) || RANGES[2];
  const prof = { ...data.profile, recovering: !!data.recovery?.on };
  const sb = useMemo(() => buildStatBook({
    days: data.days, endKey: dayKey(), n: r.n, fasts: data.fasts || [], waterGoal: data.profile?.waterOz || 100,
    targetsFor: (day) => computeTargets(data.profile, day?.tags || [], null, false, sessionExtra(day?.sessions, data.profile.weight)),
    scoreFn: (day, t) => dayScore(day, t, prof),
    onTrack: ON_TRACK,
    gradeMeals: (day) => MEALS.map((m) => { const g = gradeItems((day.foods || []).filter((f) => f.meal === m), m === "Snack" ? 0.15 : 0.4); return g ? { score: g.score, letter: g.letter } : null; }).filter(Boolean),
  }), [data.days, data.fasts, data.profile, range]);
  const n0 = (v, d = 0) => (v == null ? "—" : Math.round(v * 10 ** d) / 10 ** d).toLocaleString();
  const sign = (v, d = 1) => (v == null ? "—" : `${v > 0 ? "+" : ""}${v.toFixed(d)}`);
  const of = (a, b) => `${a} of ${b}`;
  const L = (v) => (v == null ? "—" : `${letterFor(Math.round(v))} · ${Math.round(v)}`);
  const rows = [
    ["Games played", null],
    ["Days logged", of(sb.logged, sb.span), "", "A day counts when you logged any food."],
    ["Per day, average", null],
    ["Calories", n0(sb.nutrition.cal), "", "Average on days you logged food."],
    ["Protein (g)", n0(sb.nutrition.protein), n0(sb.nutrition.bestProtein)],
    ["Carbs (g)", n0(sb.nutrition.carbs)],
    ["Fat (g)", n0(sb.nutrition.fat)],
    ["Hitting your targets", null],
    ["Protein goal days", of(sb.nutrition.proteinDays, sb.logged), "", "Days you reached 90% of your protein target."],
    ["Calorie range days", of(sb.nutrition.calDays, sb.logged), "", "Days within 10% of your calorie budget (two or more meals logged)."],
    ["Health", null],
    ["Daily score", sb.score.avg == null ? "—" : `${n0(sb.score.avg)} / 100`, n0(sb.score.best)],
    ["On-track days (70+)", of(sb.score.onTrack, sb.logged)],
    ["Meal grade", L(sb.grades.avg), L(sb.grades.best), "Each meal (breakfast, lunch, dinner, snack) gets a grade. This is the average."],
    ["Tier 1 meals (A)", sb.grades.count ? `${sb.grades.tier1} of ${sb.grades.count} (${Math.round(100 * sb.grades.tier1 / sb.grades.count)}%)` : "—", "", "Whole, healthy meals."],
    ["Body", null],
    ["Weight", sb.body.weightNow == null ? "—" : `${n0(sb.body.weightNow, 1)} lb`, "", sb.body.weightChange == null ? "Weigh in at least twice in this range to see the change." : `${sign(sb.body.weightChange)} lb since the start of this range (${sb.body.weighIns} weigh-ins).`],
    ["Waist", sb.body.waistNow == null ? "—" : `${n0(sb.body.waistNow, 1)} in`, "", sb.body.waistChange == null ? "" : `${sign(sb.body.waistChange)} in over this range.`],
    ["Habits", null],
    ["Water (oz)", n0(sb.habits.waterAvg), n0(sb.habits.waterBest), sb.habits.waterAvg == null ? "" : `Reached your water goal on ${sb.habits.waterDays} days.`],
    ["Steps", n0(sb.habits.stepsAvg), n0(sb.habits.stepsBest)],
    ["Sleep (h)", n0(sb.habits.sleepAvg, 1), n0(sb.habits.sleepBest, 1)],
    ["Workouts", String(sb.habits.workouts), sb.habits.workoutMin ? `${Math.round(sb.habits.workoutMin / 60 * 10) / 10} h` : "", sb.habits.workouts ? `Total time ${sb.habits.workoutMin} min. ${["upper", "lower", "full", "core", "cardio", "sport"].filter((k) => sb.habits.focus[k]).map((k) => `${WFOCUS[k]} ${sb.habits.focus[k]}`).join(", ") || "Add a body part to each workout to see the split"}.`: ""],
    ["Active days", String(sb.habits.activeDays), "", "Days with a workout, a tag like Lifted or Job site, or a logged lift."],
    ["Rest days", String(sb.habits.restDays)],
    ["Fasts finished", String(sb.habits.fasts), sb.habits.fastLongest == null ? "" : `${n0(sb.habits.fastLongest, 1)} h`, sb.habits.fastAvg == null ? "" : `Average ${n0(sb.habits.fastAvg, 1)} hours.`],
  ];
  return (
    <>
      <SectionBar title="Box score" sub="Your season so far. Pick a range." />
      <div className="chips" role="tablist" aria-label="Time range">
        {RANGES.map((x) => <button key={x.id} role="tab" aria-selected={range === x.id} className={range === x.id ? "chip on" : "chip"} onClick={() => pick(x.id)}>{x.label}</button>)}
      </div>
      <div className="glass pad">
        {sb.active === 0 ? <p className="dim center pad">Nothing here yet. Log a meal on Today and your numbers show up here.</p> : (
          <table className="boxscore">
            <thead><tr><th>STAT</th><th>AVG / TOTAL</th><th>BEST</th></tr></thead>
            <tbody>
              {rows.map((row, i) => row[1] === null
                ? <tr key={i} className="bs-head"><th colSpan={3}>{row[0]}</th></tr>
                : <tr key={i}><td>{row[0]}{row[3] && <div className="dim tiny">{row[3]}</div>}{!row[3] && row[2] && null}</td><td className="mono">{row[1]}</td><td className="mono dim">{row[2] || ""}</td></tr>)}
            </tbody>
          </table>
        )}
      </div>
      {sb.top.length > 0 && (
        <div className="glass pad">
          <div className="small" style={{ fontWeight: 700, marginBottom: 6 }}>Most eaten</div>
          {sb.top.map((f, i) => <div key={f.name} className="row small"><span>{i + 1}. {f.name}</span><span className="mono dim">{f.count}×</span></div>)}
        </div>
      )}
      {sb.grades.count > 0 && (
        <div className="glass pad">
          <div className="small" style={{ fontWeight: 700, marginBottom: 6 }}>Meal grades handed out</div>
          {[["A", "A (Tier 1)"], ["B", "B (Tier 2)"], ["C", "C (Tier 3)"], ["D", "D"], ["F", "F (off plan)"]].map(([k, l]) => (
            <div key={k} className="row small"><span>{l}</span><span className="mono dim">{sb.grades.dist[k] || 0}</span></div>))}
        </div>
      )}
      <SectionBar title="Weight and goal" sub="Weigh in, waist, photos and your challenge" />
    </>
  );
}

function Weight({ data, setData, targets, updateDay }) {
  const today = dayKey();
  const cur = data.days[today]?.weight ?? "";
  const entries = Object.entries(data.days).filter(([, d]) => d.weight !== "" && d.weight != null)
    .map(([k, d]) => ({ k, w: +d.weight })).sort((a, b) => a.k.localeCompare(b.k));
  const series = entries.map((e, i) => {
    const win = entries.slice(Math.max(0, i - 6), i + 1);
    return { day: e.k, weight: e.w, avg: +(win.reduce((a, x) => a + x.w, 0) / win.length).toFixed(1) };
  });
  const { weight: start, goalWeight: goal } = data.profile;
  const latest = entries.length ? entries[entries.length - 1].w : start;
  const gaining = goal > start;                       // a bulk: the goal is above the starting weight
  const lost = gaining ? latest - start : start - latest;
  const shown = useCountUp(latest);
  const toGo = gaining ? goal - latest : latest - goal;
  const pace = gaining ? -targets.actualPace : targets.actualPace;
  const wks = pace > 0 && toGo > 0 ? Math.ceil(toGo / pace) : null;
  const eta = wks ? new Date(Date.now() + wks * 7 * 864e5).toLocaleDateString(undefined, { month: "long", year: "numeric" }) : null;

  return (
    <Accordion>
      {eta && <div className="glass pad"><p className="small">At {Math.abs(targets.actualPace).toFixed(1)} lb a week you reach {goal} around <strong>{eta}</strong>. After three weeks of real data, check that against what the scale actually did. The formula runs about 10% off either way.</p></div>}
      <div className="actq">What do you want to look at?</div>
      <Fold id="wt-stats" title="My stats" sub="Your season so far, by date range" defaultOpen={false}><StatBook data={data} /></Fold>
      <Fold id="wt-body" title="Weigh in" sub="Weight and waist" defaultOpen={false}>
      <div className="glass hero">
        <Ring pct={start !== goal ? Math.max(0, lost) / Math.abs(start - goal) : 0} color={C.protein} size={220}>
          <div className="huge">{shown.toFixed(1)}<span className="unit">lb</span></div>
          <div className="dim tiny">{lost > 0 ? `${lost.toFixed(1)} ${gaining ? "up" : "down"}` : "no change yet"}</div>
          <div className="dim tiny">{Math.max(0, toGo).toFixed(1)} to go</div>
        </Ring>
        <div className="row wideinput">
          <label>Weigh in</label>
          <input className="mini" type="number" step="0.1" inputMode="decimal" placeholder="—" value={cur}
            onChange={(e) => updateDay(today, (d) => ({ ...d, weight: e.target.value }))} />
        </div>
        <div className="row wideinput">
          <label>Waist (in)</label>
          <input className="mini" type="number" step="0.25" inputMode="decimal" placeholder="—" value={data.days[today]?.waist ?? ""}
            onChange={(e) => updateDay(today, (d) => ({ ...d, waist: e.target.value }))} />
        </div>
        <p className="dim tiny">Weigh the same time each morning, before you eat. Measure your waist at the navel, relaxed, once a week — it keeps dropping on weeks the scale stalls.</p>
      </div>
      <WaistCard days={data.days} />
      </Fold>
      <Fold id="wt-photos" title="Progress photos" sub="Private. They stay on your phone" defaultOpen={false}>
      <Progress data={data} setData={setData} />
      </Fold>
      <Fold id="wt-trend" title="Weight trend" sub="Your 7-day average" defaultOpen={false}>
      {series.length > 1 ? (
        <div className="glass pad">
          <ResponsiveContainer width="100%" height={210}>
            <LineChart data={series} margin={{ top: 8, right: 8, left: -22, bottom: 0 }}>
              <CartesianGrid stroke={C.grid} vertical={false} />
              <XAxis dataKey="day" tick={{ fontSize: 10, fill: C.axis }} tickFormatter={(k) => k.slice(5)} axisLine={false} tickLine={false} />
              <YAxis domain={["dataMin - 2", "dataMax + 2"]} tick={{ fontSize: 10, fill: C.axis }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={C.tip} />
              <ReferenceLine y={goal} stroke={C.protein} strokeDasharray="4 4" />
              <Line type="monotone" dataKey="weight" stroke={C.faint} strokeWidth={1.5} dot={{ r: 2 }} />
              <Line type="monotone" dataKey="avg" stroke={C.cal} strokeWidth={2.5} dot={false} name="7-day avg" />
            </LineChart>
          </ResponsiveContainer>
          <p className="dim tiny">The bright line is your 7-day average. That's the one that tells the truth.</p>
        </div>
      ) : <div className="glass pad center"><p className="dim">Log a few days and the trend appears here.</p></div>}

      </Fold>
      <Fold id="wt-goals" title="Challenge and strength" sub="Your 30-day challenge and lifting trends" defaultOpen={false}>
      <ChallengePanel data={data} setData={setData} />
      <StrengthPanel data={data} />
      </Fold>


    </Accordion>
  );
}

/* ---------- us ---------- */
/* ---------- log tab: your history, plus the group view ---------- */
function LogTab({ data, setData, onPick, view, setView }) {
  return (
    <>
      <div className="chips">
        <button className={view === "mine" ? "chip on" : "chip"} onClick={() => setView("mine")}>My history</button>
        <button className={view === "group" ? "chip on" : "chip"} onClick={() => setView("group")}>{H("Crew", "Friends")}</button>
      </div>
      {view === "mine" ? <><History data={data} onPick={onPick} />{fastingEnabled(data) && <PastFasts data={data} setData={setData} />}</> : <GroupsView data={data} setData={setData} />}
    </>
  );
}

/* ---------- coach: a chat that already knows your log ---------- */
function coachContext(data, targets, adaptive) {
  const today = dayKey();
  const d = { ...blankDay(), ...(data.days[today] || {}) };
  const sum = (foods) => foods.reduce((a, f) => ({ c: a.c + (+f.calories || 0), p: a.p + (+f.protein || 0) }), { c: 0, p: 0 });
  const t = sum(d.foods);
  const week = [...Array(7)].map((_, i) => shiftDay(today, -(i + 1))).map((k) => {
    const x = data.days[k] || {}; const s = sum(x.foods || []);
    return `${k}: ${s.c ? `${Math.round(s.c)} cal, ${Math.round(s.p)}g protein` : "nothing logged"}${x.weight ? `, weighed ${x.weight}` : ""}`;
  });
  const fastH = data.fast ? ((Date.now() - data.fast.start) / 36e5).toFixed(1) : null;
  const p = data.profile;
  return [
    p.age < 18
      ? `Person: ${p.sex}, ${p.age} (UNDER 18), ${Math.floor(p.heightIn / 12)}'${p.heightIn % 12}", ${p.weight} lb. IMPORTANT: this is a young athlete. Never suggest cutting calories, fasting, skipping meals or losing weight. Talk about fueling growth and sports, sleep, water and real food. For any weight question, tell them to talk with a parent, a doctor and their coach. Use short, simple words.`
      : `Person: ${p.sex}, ${p.age}, ${Math.floor(p.heightIn / 12)}'${p.heightIn % 12}", started ${p.weight} lb, goal ${p.goalWeight} lb, ${goalPhrase(p)}.`,
    lifestyleNote(p),
    avoidNote(p),
    `Today's budget: ${targets.calories} cal, ${targets.protein}g protein (${targets.carbs}g carbs, ${targets.fat}g fat).${targets.earned ? ` Includes ${targets.earned} earned from activity.` : ""}`,
    adaptive?.ready ? `Measured maintenance from their own data: ${adaptive.tdee} cal (formula said ${adaptive.formula}); trending ${adaptive.lbPerWeek} lb/week.` : `Maintenance is still a formula estimate.`,
    `Eaten today: ${Math.round(t.c)} cal, ${Math.round(t.p)}g protein — ${Math.round(targets.calories - t.c)} cal and ${Math.max(0, Math.round(targets.protein - t.p))}g protein left.`,
    d.foods.length ? `Today's food: ${d.foods.map((f) => `${f.name} (${f.calories} cal, ${Math.round(f.protein)}p${f.at ? ", " + prettyTime(f.at) : ""})`).join("; ")}.` : "Nothing logged yet today.",
    fastH ? `Currently fasting: ${fastH} hours in.` : fastingEnabled(data) ? "Not fasting right now." : "They don't use fasting. Don't suggest it.",
    (() => {
      const tiers = Object.values(d.grades || {}).map((g) => TIER_INFO[g.tier]?.label).filter(Boolean);
      const sc = dayScore(d, targets, { ...p, recovering: !!data.recovery?.on });
      const missing = sc.parts.filter((x) => !x.done && x.key !== "checkin").map((x) => x.label.toLowerCase());
      return `Meal tiers rated today: ${tiers.length ? tiers.join(", ") : "none yet"}. Habit score so far ${sc.total}/100${missing.length ? `; still open: ${missing.join(", ")}` : ""}.`;
    })(),
    data.recovery?.on ? "RECOVERY MODE is on (injury or recovery). Keep advice gentle, protein high, no pushing training or fasting." : d.rest ? "Today is logged as a rest day." : "",
    (() => { const st = strengthSummary(data.days, shiftDay(today, -42)).slice(0, 4); return st.length ? `Strength (est. 1RM, last 6 weeks): ${st.map((x) => `${x.name} ${x.last} lb${x.change != null ? ` (${x.change >= 0 ? "+" : ""}${x.change}%)` : ""}`).join("; ")}.` : ""; })(),
    `Water today: ${+d.water || 0} of ${p.waterOz || 100} oz. ${d.tags?.length ? `Activity today: ${d.tags.map((x) => TAGS[x]?.label).join(", ")}.` : ""}`,
    `Previous 7 days:\n${week.join("\n")}`,
    (data.recipes || []).length ? `Their saved recipes: ${data.recipes.map((r) => r.name).join(", ")}.` : "",
    (data.favorites || []).length ? `Foods they eat often: ${data.favorites.slice(0, 12).map((f) => f.name).join(", ")}.` : "",
    `Current time: ${new Date().toLocaleString([], { weekday: "long", hour: "numeric", minute: "2-digit" })}.`,
  ].filter(Boolean).join("\n");
}

const COACH_RULES = `You are the diet coach inside this person's food-logging app. Talk like a good coach and a good nutritionist: warm, plain words, no jargon, no sports slang. Never shame anyone. A bad day is just a bad day, and the next meal is what matters. You can see their numbers below — use them. Answer like a sharp, practical coach texting back: short, specific, grounded in their actual remaining calories and protein. Name real foods and portions. No lectures, no generic advice they could get anywhere.

Hard lines:
- You are not a doctor. Don't diagnose, interpret symptoms, or advise on medications or medical conditions — tell them to ask their doctor.
- Never suggest eating below their budget floor, skipping meals to "make up" for a big day, or anything extreme. If they overshot, the answer is to get back on plan at the next meal.
- If they describe feeling faint, dizzy, or unwell while fasting, tell them to break the fast and eat. If anything suggests an unhealthy relationship with food, encourage them kindly to talk to a professional.
- If you don't know something about their data, say so rather than inventing it.
- Meal tiers: Tier 1 whole foods, Tier 2 mixed, Tier 3 processed, Off-plan outside budget. Tiers describe a whole meal and its portion, never a single food, so never call any food bad or forbidden. When asked how to make a meal Tier 1, suggest swaps and portion tweaks that keep it satisfying, not eating less overall.
- The score rewards habits only (logging, calorie range, protein, veggies, movement or recovery, water). Never suggest eating less or fasting longer to raise it.
- In recovery mode, or on a rest day, support rest and protein. Don't push training.`;

function Coach({ data, setData, targets, adaptive }) {
  const msgs = data.coach || [];
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const endRef = useRef(null);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [msgs.length, busy]);

  const [sure, setSure] = useState(false);
  const newChat = () => {
    if (!sure) { setSure(true); setTimeout(() => setSure(false), 3000); return; }
    setData((d) => ({ ...d, coach: [] })); setText(""); setErr(""); setSure(false);
  };
  const send = async (raw) => {
    const q = String(raw ?? text).trim();
    if (!q || busy) return;
    setText(""); setErr(""); setBusy(true);
    const mine = { role: "user", text: q, at: Date.now() };
    setData((d) => ({ ...d, coach: [...(d.coach || []), mine].slice(-40) }));
    try {
      let history = [...msgs, mine].slice(-12);
      while (history.length && history[0].role !== "user") history = history.slice(1);
      const turns = history.slice(0, -1).map((m) => ({ role: m.role, content: m.text }));
      turns.push({ role: "user", content: `${COACH_RULES}\n\n--- Their data right now ---\n${coachContext(data, targets, adaptive)}\n---\n\nThey say: ${q}` });
      const res = await api("/api/claude", { json: false, max_tokens: 1200, messages: turns });
      const reply = res.content?.[0]?.text?.trim() || "I didn't get an answer back. Try again.";
      setData((d) => ({ ...d, coach: [...(d.coach || []), { role: "assistant", text: reply, at: Date.now() }].slice(-40) }));
    } catch (e) {
      setErr(/too long|cut off/i.test(String(e.message)) ? "That answer ran long and got cut off — try a narrower question." : "Couldn't reach the coach. Check your connection and try again.");
    }
    setBusy(false);
  };

  const quick = ["How's my day going?", "What should I eat tonight?", "How do I make this Tier 1?", "What should I eat next?", "I'm at a gas station — what do I grab?", "How's my week going?", "I'm starving and have 400 cal left", "I blew my budget today. Now what?"];

  const composer = (
    <div className="glass pad row gap composer">
      <textarea rows={2} placeholder="Ask anything about your food today…" value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }} />
      <button className="btn accent" onClick={() => send()} disabled={busy || !text.trim()}>Send</button>
    </div>
  );
  return (
    <>
      {msgs.length === 0 ? (
        <Accordion>
          <div className="actq">What do you want to do?</div>
          <Fold id="ask" title="Ask the coach anything" sub="Type your own question" icon={MessageCircle} defaultOpen={false}>{composer}</Fold>
          <Fold id="quick" title="Quick questions" sub="Tap one and the coach answers" defaultOpen={false}>
            <div className="chips">{quick.map((q) => <button key={q} className="chip" onClick={() => send(q)}>{q}</button>)}</div>
          </Fold>
          <Fold id="about" title="What the coach can see" sub="Your log, fast, water and recipes" defaultOpen={false}>
            <p className="dim small">Sees today's log, your fast, water, the last 7 days and your recipes. It never sees your lab values.</p>
          </Fold>
          {err && <p className="alert">{err}</p>}
        </Accordion>
      ) : (
        <>
          <div className="chat">
            {msgs.map((m, i) => <div key={i} className={m.role === "user" ? "bubble me" : "bubble"}>{m.text}</div>)}
            {busy && <div className="bubble dim">Thinking…</div>}
            <div ref={endRef} />
          </div>
          {err && <p className="alert">{err}</p>}
          <button className="btn ghost wide" onClick={newChat}>{sure ? "Tap again to clear the whole chat" : "Clear chat and start over"}</button>
          {composer}
        </>
      )}
    </>
  );
}

/* ---------- history ---------- */
function History({ data, onPick }) {
  const rows = Object.entries(data.days).map(([k, raw]) => ({ k, ...(() => { const d = { ...blankDay(), ...raw }; return {
    cal: d.foods.reduce((a, f) => a + f.calories, 0), p: d.foods.reduce((a, f) => a + f.protein, 0),
    weight: d.weight, tags: d.tags, sleep: d.sleep, steps: d.steps }; })() }))
    .filter((r) => r.cal > 0 || r.weight || r.sleep || r.steps).sort((a, b) => b.k.localeCompare(a.k));
  const fasts = (data.fasts || []).slice(0, 7);
  if (!rows.length && !fasts.length) return <div className="glass pad center"><p className="dim">No days yet. Log your first meal on Today and it shows up here.</p></div>;
  const logged = rows.filter((r) => r.cal > 0);
  const avgCal = logged.length ? Math.round(logged.reduce((a, r) => a + r.cal, 0) / logged.length) : 0;
  const avgP = logged.length ? Math.round(logged.reduce((a, r) => a + r.p, 0) / logged.length) : 0;
  const avgF = fasts.length ? (fasts.reduce((a, f) => a + f.hours, 0) / fasts.length).toFixed(1) : null;

  return (
    <>
      <div className="glass pad quad">
        <div><div className="midnum" style={{ color: C.cal }}>{avgCal.toLocaleString()}</div><div className="dim tiny">avg cal</div></div>
        <div><div className="midnum" style={{ color: C.protein }}>{avgP}g</div><div className="dim tiny">avg protein</div></div>
        {avgF && <div><div className="midnum" style={{ color: C.fat }}>{avgF}h</div><div className="dim tiny">avg fast</div></div>}
      </div>
      <div className="glass">
        {rows.map((r) => (
          <button key={r.k} className="histrow" onClick={() => onPick(r.k)}>
            <span>{prettyDay(r.k)}</span>
            <span className="dim tiny">{[r.weight && `${r.weight} lb`, r.sleep && `${r.sleep}h`,
              r.steps && `${(+r.steps).toLocaleString()} steps`, r.tags.length && r.tags.map((t) => TAGS[t]?.label).join(", ")].filter(Boolean).join(" · ")}</span>
            <span className="mono">{r.cal ? r.cal.toLocaleString() : "—"}</span>
          </button>
        ))}
      </div>
    </>
  );
}

/* ---------- import + settings ---------- */
function splitLine(line, delim) {
  const out = []; let cur = "", q = false;
  for (const ch of line) {
    if (ch === '"') q = !q;
    else if (ch === delim && !q) { out.push(cur); cur = ""; }
    else cur += ch;
  }
  out.push(cur); return out;
}
function toDayKey(v, fmt) {
  const s = String(v).trim();
  if (fmt === "epoch_ms" || /^\d{12,}$/.test(s)) { const n = +s; return n ? dayKey(new Date(n)) : null; }
  const iso = s.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const us = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (us) return `${us[3]}-${us[1].padStart(2, "0")}-${us[2].padStart(2, "0")}`;
  const d = new Date(s); return isNaN(d.getTime()) ? null : dayKey(d);
}
const toMs = (v) => {
  const s = String(v).trim();
  if (/^\d{12,}$/.test(s)) return +s;
  const d = new Date(s); return isNaN(d.getTime()) ? null : d.getTime();
};
const KINDS = { steps: "Steps", sleep: "Sleep", workouts: "Workouts" };

function Importer({ setData }) {
  const [kind, setKind] = useState("steps");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [parsed, setParsed] = useState(null);
  const [err, setErr] = useState("");

  const read = async () => {
    setBusy(true); setErr(""); setParsed(null);
    try {
      const lines = text.split(/\r?\n/).filter((l) => l.trim());
      if (lines.length < 2) throw new Error();
      const map = await askClaude([{ type: "text", text: `Below is the start of an exported health data file. The user wants the ${kind} data.

${lines.slice(0, 40).join("\n")}

Respond with ONLY JSON:
{"headerLine": 0-based index of the header row, "delimiter": "," or ";" or "tab", "dateCol": index of the date or start-time column, "dateFormat": "iso" or "us" or "epoch_ms", "valueCol": index of the ${kind === "steps" ? "step count" : kind === "sleep" ? "sleep duration, or end time if only start and end exist" : "exercise duration"} column, "valueUnit": "steps" or "ms" or "seconds" or "minutes" or "hours" or "endtime", "nameCol": index of an exercise name column, or null}` }]);
      const delim = map.delimiter === "tab" ? "\t" : map.delimiter;
      const out = {};
      for (const line of lines.slice(map.headerLine + 1)) {
        const c = splitLine(line, delim);
        const dk = toDayKey(c[map.dateCol], map.dateFormat);
        if (!dk) continue;
        const raw = c[map.valueCol];
        if (raw == null || raw === "") continue;
        if (kind === "steps") {
          const n = Math.round(+String(raw).replace(/[^\d.]/g, ""));
          if (!n) continue;
          out[dk] = { steps: String(Math.max(+(out[dk]?.steps || 0), n)) };
        } else {
          let mins;
          if (map.valueUnit === "endtime") {
            const a = toMs(c[map.dateCol]), b = toMs(raw);
            mins = a && b && b > a ? (b - a) / 60000 : null;
          } else {
            const n = +String(raw).replace(/[^\d.]/g, "");
            mins = map.valueUnit === "ms" ? n / 60000 : map.valueUnit === "seconds" ? n / 60 : map.valueUnit === "hours" ? n * 60 : n;
          }
          if (!mins || mins <= 0 || mins > 1440) continue;
          if (kind === "sleep") out[dk] = { sleep: (Math.round((+(out[dk]?.sleep || 0) + mins / 60) * 10) / 10).toFixed(1) };
          else out[dk] = { workouts: [...(out[dk]?.workouts || []), { name: map.nameCol != null && c[map.nameCol] ? String(c[map.nameCol]).trim() : "Workout", minutes: Math.round(mins) }] };
        }
      }
      if (!Object.keys(out).length) throw new Error();
      setParsed(out);
    } catch { setErr("Couldn't make sense of that. Paste the header row plus a few data rows, or enter it by hand."); }
    setBusy(false);
  };

  const preview = parsed ? Object.entries(parsed).sort((a, b) => b[0].localeCompare(a[0])) : [];
  return (
    <div className="glass pad stack">
      <h2>Import from your watch</h2>
      <p className="dim tiny">Samsung Health → Settings → Download personal data. Paste a file below, header row included.</p>
      <div className="chips">{Object.entries(KINDS).map(([k, l]) => (
        <button key={k} className={kind === k ? "chip on" : "chip"} onClick={() => { setKind(k); setParsed(null); setErr(""); }}>{l}</button>))}</div>
      <textarea rows={4} value={text} onChange={(e) => { setText(e.target.value); setParsed(null); }} placeholder="Paste file contents" />
      <button className="btn accent wide" onClick={read} disabled={busy || !text.trim()}>{busy ? "Reading…" : `Read the ${KINDS[kind].toLowerCase()}`}</button>
      {err && <p className="alert">{err}</p>}
      {parsed && (
        <div className="fadein stack">
          <p className="dim tiny">Found {preview.length} day{preview.length === 1 ? "" : "s"}:</p>
          {preview.slice(0, 6).map(([k, v]) => (
            <div key={k} className="row tiny"><span>{prettyDay(k)}</span>
              <span className="dim">{v.steps ? `${(+v.steps).toLocaleString()} steps` : v.sleep ? `${v.sleep}h` : v.workouts.map((w) => `${w.name} ${w.minutes}m`).join(", ")}</span></div>))}
          {preview.length > 6 && <p className="dim tiny">…and {preview.length - 6} more.</p>}
          <button className="btn solid wide" onClick={() => {
            setData((d) => {
              const days = { ...d.days };
              for (const [k, v] of Object.entries(parsed)) days[k] = { ...(days[k] || blankDay()), ...v };
              return { ...d, days };
            });
            setParsed(null); setText("");
          }}>Import {preview.length} days</button>
        </div>
      )}
    </div>
  );
}

function AdaptivePanel({ adaptive, on, onToggle }) {
  if (!adaptive) return null;
  const a = adaptive;
  return (
    <div className="glass pad stack">
      <div className="row"><h2>How many calories you really burn</h2>
        {a.ready && <button className={on ? "chip on" : "chip"} onClick={() => onToggle(!on)}>{on ? "In use" : "Off"}</button>}</div>
      {!a.ready ? (
        <>
          <p className="dim small">Your budget comes from a formula that's typically 10% off either way. After about three weeks of weigh-ins and logged days, the app measures what you actually burn and replaces it.</p>
          <p className="cue">{a.need}</p>
          <p className="dim tiny">So far: {a.loggedDays} fully logged days, {a.weighIns} weigh-ins in the last 4 weeks.</p>
        </>
      ) : (
        <>
          <div className="quad">
            <div><div className="midnum" style={{ color: C.cal }}>{a.tdee.toLocaleString()}</div><div className="dim tiny">measured</div></div>
            <div><div className="midnum dim">{a.formula.toLocaleString()}</div><div className="dim tiny">formula said</div></div>
            <div><div className="midnum" style={{ color: C.protein }}>{a.lbPerWeek > 0 ? "+" : ""}{a.lbPerWeek}</div><div className="dim tiny">lb / week</div></div>
          </div>
          <p className="dim small">From {a.loggedDays} logged days averaging {a.avgIntake.toLocaleString()} cal and {a.weighIns} weigh-ins over the last 4 weeks{a.trust < 100 ? ` — ${a.trust}% measured, the rest still formula until there's more data` : ""}.</p>
          <p className="dim tiny">This only works if you log everything. Skip foods and it'll decide your metabolism is slower than it is and lower your budget. Your minimum budget still applies either way — it can't be pushed below a safe floor.</p>
        </>
      )}
    </div>
  );
}

/* ---------- setup panels: sync, install, alerts ---------- */
/* ---------- optional cycle notes (off by default): general tips from where she is in her cycle ---------- */
function CycleCard({ cycle, dayId }) {
  const [open, setOpen] = useState(false);
  const ph = cyclePhase(cycle?.start, dayId, cycle?.len);
  if (!ph) return null;
  return (
    <div className="glass pad stack">
      <div className="row" role="button" tabIndex={0} aria-expanded={open} onClick={() => setOpen(!open)} style={{ cursor: "pointer" }}>
        <h2>Cycle notes</h2>
        <span className="dim tiny">Day {ph.day} of about {ph.len} · {ph.name} {open ? "▴" : "▾"}</span>
      </div>
      {open && (
        <div className="fadein stack" style={{ gap: 6 }}>
          <ul className="small" style={{ paddingLeft: 18, margin: 0 }}>{ph.tips.map((t, i) => <li key={i}>{t}</li>)}</ul>
          {ph.late && <p className="small">Your last period date is a few cycles old. Update it in Settings to keep this accurate.</p>}
          <p className="dim tiny">General guidance and estimates only, every body is different. It never changes your calorie or protein targets. See a doctor if your cycle is very irregular or painful.</p>
        </div>
      )}
    </div>
  );
}

function CyclePanel({ data, setData }) {
  const c = data.cycle || { on: false, start: "", len: 28 };
  const set = (patch) => setData((d) => ({ ...d, cycle: { ...(d.cycle || { on: false, start: "", len: 28 }), ...patch, u: Date.now() } }));
  return (
    <div className="glass pad stack">
      <h2>Cycle notes</h2>
      <p className="dim small">Optional. Adds a small card on Today with general food and training tips for where you are in your cycle. It stays in your own log, it is never shared with a group, and it never changes your calorie or protein targets.</p>
      <div className="chips">
        <button className={c.on ? "chip on" : "chip"} onClick={() => set({ on: true })}>On</button>
        <button className={!c.on ? "chip on" : "chip"} onClick={() => set({ on: false })}>Off</button>
      </div>
      {c.on && (
        <>
          <div><label>First day of your last period</label>
            <input type="date" max={dayKey()} value={c.start || ""} onChange={(e) => set({ start: e.target.value })} /></div>
          <div><label>Usual cycle length (days)</label>
            <div className="chips">{[26, 28, 30, 32].map((n) => <button key={n} className={+c.len === n ? "chip on" : "chip"} onClick={() => set({ len: n })}>{n}</button>)}
              <input className="mini" type="number" inputMode="numeric" min="21" max="40" aria-label="Cycle length" value={c.len} onChange={(e) => set({ len: e.target.value === "" ? "" : Math.max(0, Math.min(60, +e.target.value)) })} style={{ width: 76 }} /></div></div>
          {!c.start && <p className="small">Pick the date to see your notes on Today.</p>}
        </>
      )}
    </div>
  );
}

/* ---------- watch and phone sync: set up once, then steps, sleep and workouts show up on their own ---------- */
function WatchPanel({ pullWatch }) {
  const code = localStorage.getItem("cutlog:sync");
  // The code rides in the address itself (?code=), so a watch app only needs one paste. Header setups failed in practice.
  const url = `${location.origin}/api/health?code=${String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "")}`;
  const [phone, setPhone] = useState(() => (/iPhone|iPad|Macintosh/.test(navigator.userAgent) ? "ios" : "android"));
  const [info, setInfo] = useState(() => { try { return JSON.parse(localStorage.getItem("cutlog:watch")) || null; } catch { return null; } });
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState("");
  useEffect(() => { const on = (e) => setInfo(e.detail); window.addEventListener("cutlog:watch", on); return () => window.removeEventListener("cutlog:watch", on); }, []);
  const copy = async (k, v) => { try { await navigator.clipboard.writeText(v); setCopied(k); setTimeout(() => setCopied(""), 1500); } catch { setMsg("Couldn't copy. Press and hold the text to copy it."); } };
  const check = async () => { setBusy(true); setMsg(""); const r = await pullWatch(); setMsg(r.ok ? (r.n ? `Got ${r.n} records from your watch or phone. Look at Steps and Sleep on Today.` : "Connected, but nothing has arrived yet. Run your phone's sync and try again.") : r.why); setBusy(false); };
  const sample = '{\n  "date": "' + dayKey() + '",\n  "steps": 8200,\n  "sleep_hours": 7.4,\n  "workouts": [{ "type": "Basketball", "minutes": 50 }]\n}';
  const Row = ({ k, label, value }) => (
    <div className="stack" style={{ gap: 4 }}>
      <label style={{ margin: 0 }}>{label}</label>
      <div className="row gap"><input readOnly value={value} onFocus={(e) => e.target.select()} aria-label={label} /><button className="btn ghost" onClick={() => copy(k, value)}>{copied === k ? "Copied" : "Copy"}</button></div>
    </div>
  );
  return (
    <div className="glass pad stack">
      <h2>Watch and phone sync</h2>
      <p className="dim small">Send your steps, sleep and workouts from your watch to this app. Set it up once. After that they show up on Today by themselves, and workouts come in with the length filled in so you can add the body part and how hard it was.</p>
      {!code ? <p className="alert">Turn on sync above first. Your sync code is what keeps your watch data private and tied to you.</p> : (
        <>
          <div className="chips">
            <button className={phone === "android" ? "chip on" : "chip"} onClick={() => setPhone("android")}>Android (Samsung, Pixel, Garmin, Fitbit)</button>
            <button className={phone === "ios" ? "chip on" : "chip"} onClick={() => setPhone("ios")}>iPhone and Apple Watch</button>
          </div>
          <Row k="url" label="Web address to send to (it has your sync code in it, keep it private)" value={url} />
          {phone === "android" ? (
            <ol className="small" style={{ paddingLeft: 18 }}>
              <li>Make sure your watch app writes to <strong>Health Connect</strong>. Samsung Health, Fitbit and Garmin Connect can. In Samsung Health: Settings, then Health Connect, then allow steps, sleep and exercise.</li>
              <li>On your phone, install a free app that posts Health Connect data to a web address. One that works this way is <strong>Health Connect Webhook</strong> (search for it in the Play Store).</li>
              <li>In that app, allow it to read steps, sleep, exercise and distance.</li>
              <li>Tap <strong>Webhooks</strong> and add one. Paste the web address above. That's all it needs, no headers.</li>
              <li>Turn on automatic sync in that app, then come back here and press <strong>Check now</strong>.</li>
            </ol>
          ) : (
            <>
              <p className="small">Apple only lets an app read Health data while your phone is unlocked, so this runs from the Shortcuts app and works best a couple of times a day.</p>
              <ol className="small" style={{ paddingLeft: 18 }}>
                <li>Open the <strong>Shortcuts</strong> app and make a new shortcut called "Send to D1 Reload".</li>
                <li>Add <strong>Find Health Samples</strong> for Steps today, then <strong>Calculate Statistics</strong> (Sum) on them. Do the same for Sleep if you want it.</li>
                <li>Add <strong>Get Contents of URL</strong>. Set the URL to the web address above, Method to POST, and set the Request Body to JSON with the fields below (date as yyyy-MM-dd, steps from your sum).</li>
                <li>Under <strong>Automation</strong>, run it at 12 pm and 8 pm. It may ask you to tap Run when your phone is unlocked.</li>
                <li>Press Check now below. For workouts on iPhone, the quickest way is still to add them in the app.</li>
              </ol>
              <label style={{ margin: 0 }}>The JSON the Shortcut sends</label>
              <textarea readOnly rows={6} value={sample} onFocus={(e) => e.target.select()} />
            </>
          )}
          <button className="btn accent wide" disabled={busy} onClick={check}>{busy ? "Checking…" : "Check now"}</button>
          {msg && <p className="small">{msg}</p>}
          <p className="dim tiny">{info ? `Last checked ${new Date(info.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}. ${info.n} records on file from the last 10 days.` : "Not checked yet."} The app checks when you open it and every few minutes.</p>
          <p className="dim tiny">Your steps are added to the day, never lowered. Sleep only fills an empty box. A workout you delete stays deleted. Steps are already part of your daily calorie budget, so they don't add calories.</p>
        </>
      )}
    </div>
  );
}

function SyncPanel({ sync, syncNow, startSync, joinSync, leaveSync }) {
  const code = localStorage.getItem("cutlog:sync");
  const [joinCode, setJoinCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState(false);
  const run = async (fn) => { setBusy(true); setErr(""); try { await fn(); } catch (e) { setErr(String(e.message || e)); } setBusy(false); };

  if (!code) return (
    <div className="glass pad stack">
      <h2>Sync across devices</h2>
      <p className="dim small">Right now your log lives only in this browser. Turn on sync and it follows you between phone and laptop — and survives a cleared browser.</p>
      <button className="btn accent wide" disabled={busy} onClick={() => run(startSync)}>{busy ? "Setting up…" : "Turn on sync"}</button>
      <div className="row gap">
        <input placeholder="Or a code from another device" value={joinCode} autoCapitalize="characters" onChange={(e) => setJoinCode(e.target.value)} />
        <button className="btn ghost" disabled={busy || !joinCode.trim()} onClick={() => run(() => joinSync(joinCode))}>Connect</button>
      </div>
      {err && <p className="alert">{err}</p>}
    </div>
  );

  const when = sync.at ? new Date(sync.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "";
  const status = sync.state === "syncing" ? "Syncing…" : sync.state === "ok" ? `Synced at ${when}`
    : sync.state === "error" ? `Last sync failed at ${when}: ${sync.err}` : "Waiting to sync…";
  return (
    <div className="glass pad stack">
      <h2>Sync is on</h2>
      <p className="dim small">Enter this code on your other devices. Keep it private — anyone with it can read and change your log.</p>
      <div className="codebox" onClick={() => { navigator.clipboard?.writeText(code); setCopied(true); }}>{code}</div>
      <p className="dim tiny center">{copied ? "Copied" : "Tap to copy"}</p>
      <p className={sync.state === "error" ? "alert" : "dim tiny"}>{status}</p>
      <div className="rowbtns">
        <button className="btn ghost wide" onClick={syncNow}>Sync now</button>
        <button className="btn ghost wide" onClick={leaveSync}>Stop on this device</button>
      </div>
      {err && <p className="alert">{err}</p>}
    </div>
  );
}

function InstallPanel() {
  const [prompt, setPrompt] = useState(() => window.__installPrompt || null);
  const standalone = window.matchMedia?.("(display-mode: standalone)").matches || window.navigator.standalone;
  useEffect(() => {
    const f = () => setPrompt(window.__installPrompt || null);
    window.addEventListener("cutlog:installable", f);
    return () => window.removeEventListener("cutlog:installable", f);
  }, []);
  if (standalone) return null;
  return (
    <div className="glass pad stack">
      <h2>Put it on your home screen</h2>
      {prompt
        ? <button className="btn solid wide" onClick={async () => { prompt.prompt(); await prompt.userChoice; window.__installPrompt = null; setPrompt(null); }}>Install D1 Reload</button>
        : <p className="dim small">In Chrome, tap ⋮ → <strong>Add to Home screen</strong> (or <strong>Install app</strong>). On iPhone, Share → Add to Home Screen.</p>}
      <p className="dim tiny">Installed, it opens full-screen like any other app, and fasting alerts are more reliable.</p>
    </div>
  );
}

function Reminders() {
  const saved = (() => { try { return JSON.parse(localStorage.getItem("cutlog:reminders")) || null; } catch { return null; } })();
  const [on, setOn] = useState(!!saved?.on);
  const [times, setTimes] = useState(saved?.times || ["12:30", "18:30"]);
  const [msg, setMsg] = useState("");
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;

  const save = async (nextOn, nextTimes) => {
    setMsg("");
    try {
      await pushApi({ op: "reminders", deviceId: deviceId(), times: nextOn ? nextTimes : [], tz });
      localStorage.setItem("cutlog:reminders", JSON.stringify({ on: nextOn, times: nextTimes }));
      setOn(nextOn); setTimes(nextTimes);
      setMsg(nextOn ? `Saved. Reminders at ${nextTimes.join(" and ")}, ${tz.replace(/_/g, " ")} time.` : "Reminders off.");
    } catch (e) { setMsg(String(e.message || e)); }
  };

  return (
    <div className="subpanel stack" style={{ marginTop: 4 }}>
      <button className={on ? "listbtn on" : "listbtn"} onClick={() => save(!on, times)}>{on ? "✓ " : ""}Remind me to log</button>
      {on && (
        <>
          {times.map((t, i) => (
            <div key={i} className="row gap">
              <input type="time" value={t} onChange={(e) => setTimes((x) => x.map((y, j) => (j === i ? e.target.value : y)))} />
              {times.length > 1 && <button className="icon" onClick={() => setTimes((x) => x.filter((_, j) => j !== i))}><X size={14} /></button>}
            </div>
          ))}
          <div className="rowbtns">
            {times.length < 4 && <button className="btn ghost wide" onClick={() => setTimes((x) => [...x, "20:00"])}>+ Add a time</button>}
            <button className="btn solid wide" onClick={() => save(true, times)}>Save times</button>
          </div>
          <p className="dim tiny">Skipped if you've logged in the last 4 hours, or while a fast is running.</p>
        </>
      )}
      {msg && <p className={/unknown|first|fail/i.test(msg) ? "alert" : "dim tiny"}>{msg}</p>}
    </div>
  );
}

const ALERT_KEYS = [
  ["team", "Game start and final score for my team", "Uses the team you picked under Look."],
  ["spc", "South Plains Texans game start", "Fires when a posted game time arrives."],
  ["fastCheck", "My fast check-in", "At 24h, then every 12h while you're fasting."],
  ["nudges", "Nudges from friends", "When someone taps Check on them or Cheer."],
  ["water", "Water reminders", "11:00 and 16:00, your time."],
  ["review", "Weekly film session", "Sunday at 6 PM."],
];
const loadAlertPrefs = () => { try { return JSON.parse(localStorage.getItem("cutlog:alertprefs")) || {}; } catch { return {}; } };
// Tells the server which alerts this device wants. Group logins are sent only so the server
// can confirm you're really that member before it will push you that group's nudges.
const syncAlerts = (prefs, data) => pushApi({
  op: "alerts", deviceId: deviceId(), tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
  alerts: { ...prefs, team: prefs.team ? (data.team || "Lakers") : null },
  links: (data.groups || []).filter((g) => !g.lost).map((g) => ({ groupId: g.id, memberId: g.memberId, token: g.token })),
});

function AlertsPanel({ data, setData }) {
  const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const [on, setOn] = useState(localStorage.getItem("cutlog:alerts") === "1");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [prefs, setPrefs] = useState(loadAlertPrefs);
  const groupSig = (data.groups || []).filter((g) => !g.lost).map((g) => g.id).join();
  const pushPrefs = (next) => {
    setPrefs(next);
    try { localStorage.setItem("cutlog:alertprefs", JSON.stringify(next)); } catch { /* fine */ }
    return syncAlerts(next, data).catch((e) => setMsg(String(e.message || e)));
  };
  // Joining a group, or changing the team, has to reach the server too.
  useEffect(() => { if (on) syncAlerts(loadAlertPrefs(), data).catch(() => {}); }, [on, groupSig, data.team]);
  // serviceWorker.ready never settles if the worker failed to register, so don't wait forever.
  const worker = () => Promise.race([navigator.serviceWorker.ready,
    new Promise((_, rej) => setTimeout(() => rej(new Error("The app's background worker isn't running. Reload the page and try again.")), 8000))]);

  const enable = async () => {
    setBusy(true); setMsg("");
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") throw new Error("Notifications are blocked for this site. Allow them in your browser's site settings, then try again.");
      const reg = await worker();
      const { key } = await pushApi({ op: "key" });
      const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
      await pushApi({ op: "subscribe", deviceId: deviceId(), sub: sub.toJSON(), start: data.fast?.start || null });
      localStorage.setItem("cutlog:alerts", "1");
      syncAlerts(loadAlertPrefs(), data).catch(() => {});
      setOn(true);
      setMsg("On. You'll get a notification each time a fast reaches a new stage — checked every 10 minutes.");
    } catch (e) { setMsg(String(e.message || e)); }
    setBusy(false);
  };
  const disable = async () => {
    setBusy(true);
    try {
      const reg = await worker();
      await (await reg.pushManager.getSubscription())?.unsubscribe();
      await pushApi({ op: "unsubscribe", deviceId: deviceId() });
    } catch { /* turning off locally is what matters */ }
    localStorage.removeItem("cutlog:alerts");
    setOn(false); setMsg(""); setBusy(false);
  };
  const test = async () => {
    setMsg("");
    try { await pushApi({ op: "test", deviceId: deviceId() }); setMsg("Sent — it should land in a few seconds."); }
    catch (e) { setMsg(String(e.message || e)); }
  };

  return (
    <div className="glass pad stack">
      <h2>Fasting alerts</h2>
      {!supported ? <p className="dim small">This browser can't receive notifications. On iPhone, add the app to your home screen first, then open it from there.</p>
        : on ? (
          <>
            <p className="dim small">On for this device. You'll hear from it when a fast crosses into Fat burning, Ketosis, and each stage after.</p>
            <div className="rowbtns">
              <button className="btn ghost wide" onClick={test}>Send a test</button>
              <button className="btn ghost wide" disabled={busy} onClick={disable}>Turn off</button>
            </div>
            <Reminders />
            <div className="subpanel stack" style={{ marginTop: 4 }}>
              {ALERT_KEYS.map(([k, label, hint]) => (
                <button key={k} className={prefs[k] ? "listbtn on" : "listbtn"} onClick={() => pushPrefs({ ...prefs, [k]: !prefs[k] })}>
                  {prefs[k] ? "✓ " : ""}{label}<span className="dim tiny" style={{ display: "block" }}>{hint}</span>
                </button>))}
              {prefs.team && (
                <select value={data.team || "Lakers"} onChange={(e) => setData((d) => ({ ...d, team: e.target.value }))} className="teampick" aria-label="My team">
                  {NBA_TEAMS.map(([name]) => <option key={name} value={name}>{name}</option>)}
                </select>)}
              <p className="dim tiny">Friends' fasts never send you alerts. Checked every 10 minutes, so a game-start alert can land a few minutes late.</p>
            </div>
          </>
        ) : (
          <>
            <p className="dim small">Get a notification as each fasting stage begins, even with the app closed.</p>
            <button className="btn accent wide" disabled={busy} onClick={enable}>{busy ? "Setting up…" : "Turn on fasting alerts"}</button>
          </>
        )}
      {msg && <p className={/blocked|isn't|fail|error/i.test(msg) ? "alert" : "dim tiny"}>{msg}</p>}
    </div>
  );
}

function FastingPanel({ data, setData }) {
  const on = fastingEnabled(data);
  const gate = fastGate(data.profile);
  const [ack, setAck] = useState(false);
  const [open, setOpen] = useState(false);
  return (
    <div className="glass pad stack" id="fasting-panel">
      <div className="row">
        <h2 style={{ margin: 0 }}>Fasting tracker</h2>
        <button className={on ? "chip on" : "chip"} onClick={() => {
          if (on) setData((d) => ({ ...d, fastingOn: false, fast: null }));
          else setOpen(!open);
        }}>{on ? "On" : "Off"}</button>
      </div>
      <p className="small">Planning to fast? Press <strong>Off</strong> to turn it on. Then go back to Today and press Start fasting.</p>
      <p className="dim tiny">Optional. It only tracks the clock and what your body is doing. It never earns points, and a longer fast scores the same as a shorter one.</p>
      {!on && open && (gate.ok ? (
        <>
          <p className="tiny">Before you start: skip fasting if you are pregnant or nursing, have a history of disordered eating, take diabetes or blood-pressure medication, or have any condition where skipping meals is risky, unless your doctor says it's fine. Stop if you feel dizzy, faint, or unwell. Eating on a regular schedule is always a valid choice.</p>
          <label className="row small" style={{ gap: 8, justifyContent: "flex-start" }}>
            <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} /> I've read this and fasting is okay for me
          </label>
          <button className="btn solid wide" disabled={!ack} onClick={() => { setData((d) => ({ ...d, fastingOn: true, fastAck: Date.now() })); setOpen(false); setAck(false); }}>Turn on fasting tracker</button>
        </>
      ) : <p className="alert">{gate.reason}</p>)}
    </div>
  );
}

function Settings({ data, setData, onSave, sync, syncNow, startSync, joinSync, leaveSync, pullWatch, adaptive, useAdaptive, acct, setAcct, createAccount, signOut, tempDevice, keepDevice }) {
  const [copied, setCopied] = useState(false);
  const [paste, setPaste] = useState("");
  const [msg, setMsg] = useState("");
  const t = computeTargets(data.profile, [], useAdaptive ? adaptive.tdee : null);
  const [sec, setSec] = useState(() => { try { return localStorage.getItem("cutlog:setsec") || null; } catch { return null; } });   // one section open at a time
  const [editing, setEditing] = useState(false);
  useEffect(() => { try { localStorage.removeItem("cutlog:setsec"); } catch { /* fine */ } }, []);
  const SECS = [["plan", "My plan and numbers", "Calories, protein, my answers, the look"], ["account", "Account and sync", "My name and code, other devices, watch"],
    ["health", "Health and fasting", "Lab results, fasting tracker, reminders"], ["app", "App and backup", "Install, back up, import"]];
  return (
    <>
      {!sec && <div className="optlist" style={{ marginTop: 8 }}>
        {SECS.map(([k, l, d]) => <button key={k} className="bigopt" onClick={() => setSec(k)}>{l}<small>{d}</small></button>)}
      </div>}
      {sec && <GoBack onClick={() => { setSec(null); setEditing(false); }} to="Settings" />}
      {sec === "plan" && <>
      {editing && <ProfileForm wizard initial={data.profile} title="Change my answers" cta="Save changes" onSave={(p) => { onSave(p); setEditing(false); }} />}
      {!editing && <>
      <div className="glass pad stack">
        <h2>Count macros</h2>
        <p className="dim small" style={{ margin: 0 }}>Macros are protein, carbs and fat. When this is on, Today shows a goal for each one.</p>
        <div className="optlist" style={{ flexDirection: "row" }}>
          {[[true, "Yes, count them"], [false, "No, keep it simple"]].map(([v, l]) => (
            <button key={String(v)} className={(data.profile?.trackMacros === true) === v ? "bigopt on" : "bigopt"} style={{ flex: 1, textAlign: "center" }} onClick={() => onSave({ ...data.profile, trackMacros: v })}>{l}</button>))}
        </div>
      </div>
      <div className="glass pad stack">
        <h2>How you measure food</h2>
        <p className="dim small" style={{ margin: 0 }}>Weighing is the most exact. Servings use typical sizes, like a cup of rice or a palm of chicken.</p>
        <div className="optlist" style={{ flexDirection: "row" }}>
          {[["weigh", "I weigh it"], ["serving", "I go by servings"]].map(([v, l]) => (
            <button key={v} className={measureOf(data.profile) === v ? "bigopt on" : "bigopt"} style={{ flex: 1, textAlign: "center" }} onClick={() => onSave({ ...data.profile, measure: v })}>{l}</button>))}
        </div>
      </div>
      <div className="glass pad stack">
        <h2>Look</h2>
        <div className="chips">
          {[["pro", "Pro"], ["bloom", "Lavender"], ["court", "Hardwood"], ["modern", "Modern"], ["arena", "Scoreboard"], ["glass", "Glass"]].map(([k, l]) => (
            <button key={k} className={(data.theme === "retro" ? "court" : data.theme || "pro") === k ? "chip on" : "chip"} onClick={() => setData((d) => ({ ...d, theme: k }))}>{l}</button>))}
        </div>
        <p className="dim tiny">Switches the whole app. Nothing about your data changes.</p>
        {THEME === "arena" && (
          <>
            <label style={{ marginTop: 4 }}>Team colors</label>
            <select value={data.team || "Lakers"} onChange={(e) => setData((d) => ({ ...d, team: e.target.value }))} className="teampick">
              {NBA_TEAMS.map(([name]) => <option key={name} value={name}>{name}</option>)}
            </select>
          </>
        )}
      </div>
      <AdaptivePanel adaptive={adaptive} on={data.useAdaptive !== false} onToggle={(v) => setData((d) => ({ ...d, useAdaptive: v }))} />
      <div className="glass pad">
        <div className="row"><span className="dim">Calories to stay the same weight {useAdaptive ? "(measured)" : "(estimate)"}</span><strong className="mono">{t.tdee.toLocaleString()}</strong></div>
        <div className="row"><span className="dim">Calories on a rest day</span><strong className="mono">{t.base.toLocaleString()}</strong></div>
        <div className="row"><span className="dim">Protein on a rest day</span><strong className="mono">{t.protein}g</strong></div>
        {t.clamped && <p className="alert">Budget is held at the floor. Add movement instead of cutting lower.</p>}
      </div>
      <button className="btn solid wide big" onClick={() => setEditing(true)}>Change my answers</button>
      </>}
      </>}
      {sec === "account" && <>
      <AccountPanel acct={acct} setAcct={setAcct} createAccount={createAccount} signOut={signOut} tempDevice={tempDevice} keepDevice={keepDevice} />
      <SyncPanel {...{ sync, syncNow, startSync, joinSync, leaveSync }} />
      <WatchPanel pullWatch={pullWatch} />
      {data.profile?.sex === "female" && <CyclePanel data={data} setData={setData} />}
      </>}
      {sec === "health" && <>
      <Labs data={data} setData={setData} />
      <FastingPanel data={data} setData={setData} />
      <AlertsPanel data={data} setData={setData} />
      </>}
      {sec === "app" && <>
      <InstallPanel />
      <div className="glass pad stack">
        <h2>Backup</h2>
        <p className="dim tiny">This lives in one browser. Copy it somewhere safe now and again.</p>
        <button className="btn ghost wide" onClick={() => { navigator.clipboard.writeText(backupJson(data)); setCopied(true); }}>{copied ? "Copied" : "Copy my whole log"}</button>
        <p className="dim tiny">Group logins stay out of backups, so a pasted backup can't be used to act as you in a group.</p>
        <input placeholder="Paste a backup to restore" value={paste} onChange={(e) => setPaste(e.target.value)} />
        <button className="btn ghost wide" disabled={!paste.trim()} onClick={() => {
          try { const d = JSON.parse(paste); if (!d.profile || !d.days) throw new Error();
            setData((cur) => ({ favorites: [], fasts: [], calib: [], list: [], labs: [], menus: {}, fast: null, ...d, groups: cur.groups || [] }));
            setMsg("Restored."); setPaste(""); }
          catch { setMsg("That isn't a valid backup."); }
        }}>Restore</button>
        {msg && <p className="dim tiny">{msg}</p>}
      </div>
      <Importer setData={setData} />
      </>}

    </>
  );
}

const BLANK_PROFILE = { name: "", sex: "male", age: "", heightIn: 69, weight: "", goalWeight: "", activity: "light", pace: 1, goal: "lose",
  health: [], allergies: [], allergyOther: "", diet: "", dislikes: "", meals: 3, cooking: "", budget: "", workouts: "", sleep: "", waterOz: 100, waterCustom: false, calAdjust: 0, proteinAdjust: 0 };
// A daily water goal that fits the person: about half an ounce per pound of body weight, plus extra
// for an active job, for workouts, and for pregnancy or nursing. General guidance, not medical advice.
function waterPlan(p) {
  const w = +p.weight >= 80 && +p.weight <= 600 ? +p.weight : 170;
  const parts = [{ label: `Your size (${Math.round(w)} lb)`, oz: w * 0.5 }];
  const act = { sedentary: 0, light: 6, moderate: 12, high: 20 }[p.activity] || 0;
  if (act) parts.push({ label: "Active job or days", oz: act });
  const wk = p.workouts === "" || p.workouts == null ? 0 : Math.min(7, Math.max(0, +p.workouts || 0));
  if (wk) parts.push({ label: `Workouts (${wk} a week)`, oz: (wk * 16) / 7 });
  const h = p.health || [];
  if (h.includes("pregnant")) parts.push({ label: "Pregnant or nursing", oz: 16 });
  const raw = parts.reduce((a, x) => a + x.oz, 0);
  const oz = Math.min(160, Math.max(48, Math.round(raw / 4) * 4));
  const note = h.includes("heart") || h.includes("other")
    ? "Your doctor may have given you a limit on fluids. If so, follow your doctor's number instead of this one."
    : h.includes("sugar") ? "Water is a good choice with blood sugar worries. Pick it over sweet drinks." : "";
  return { oz, cups: Math.round((oz / 8) * 10) / 10, parts: parts.map((x) => ({ label: x.label, oz: Math.round(x.oz) })), note };
}
const goalOf = (p) => p.goal || (+p.goalWeight > +p.weight ? "gain" : +p.goalWeight === +p.weight ? "maintain" : "lose");
const goalPhrase = (p) => (goalOf(p) === "gain" ? `gaining ~${Math.abs(p.pace || 0.5)} lb/week` : goalOf(p) === "maintain" ? "keeping their weight steady" : `losing ~${p.pace} lb/week`);
const HEALTH = { pregnant: "Pregnant or nursing", sugar: "Diabetes or blood sugar", heart: "Heart or blood pressure", other: "Something else my doctor watches" };
const COOKING = { none: "I don't cook", basic: "Simple stuff", good: "I cook well" };
const BUDGET = { tight: "Tight", ok: "Normal", free: "Flexible" };
const SLEEP = { under6: "Under 6 hours", s6: "6 to 7 hours", s7: "7 to 8 hours", s8: "8 or more hours" };
const lifestyleNote = (p) => {
  const bits = [];
  if (p.workouts !== "" && p.workouts != null) bits.push(`works out ${p.workouts} day${+p.workouts === 1 ? "" : "s"} a week`);
  if (p.sleep) bits.push(`sleeps ${SLEEP[p.sleep] || p.sleep + " hours"} a night`);
  if (p.meals) bits.push(`prefers ${p.meals} meals a day`);
  if (p.cooking) bits.push(`cooking: ${COOKING[p.cooking]}`);
  if (p.budget) bits.push(`food budget: ${BUDGET[p.budget]}`);
  const h = (p.health || []).length ? " They have told us a doctor watches something (pregnancy, blood sugar, heart or similar). Keep advice gentle and tell them to follow their doctor." : "";
  return bits.length || h ? `About their life: ${bits.join(", ")}.${h}` : "";
};

function ProfileForm({ initial, title, cta, intro, onSave, wizard, look, onLook }) {
  const [p, setP] = useState(() => ({ ...BLANK_PROFILE, ...initial, waterCustom: initial?.waterCustom ?? (!wizard && initial?.waterOz != null) }));
  const [step, setStep] = useState(0);
  const set = (k, v) => setP((x) => ({ ...x, [k]: v }));
  const toggle = (k, v) => setP((x) => ({ ...x, [k]: (x[k] || []).includes(v) ? x[k].filter((y) => y !== v) : [...(x[k] || []), v] }));
  const goal = goalOf(p);
  const wp = waterPlan(p);
  const waterNow = p.waterCustom ? (+p.waterOz || wp.oz) : wp.oz;
  const setGoal = (g) => setP((x) => ({ ...x, goal: g, pace: g === "maintain" ? 0 : g === "gain" ? -0.5 : (x.pace > 0 ? x.pace : 1) }));
  const ageOk = +p.age >= 13 && +p.age <= 100;
  const bodyOk = +p.weight >= 80 && +p.weight <= 600 && +p.heightIn >= 48 && +p.heightIn <= 90;
  const goalOk = goal === "maintain" || (+p.goalWeight >= 80 && +p.goalWeight <= 600);
  const numsOk = ageOk && bodyOk && goalOk;
  const eff = { ...p, goalWeight: goal === "maintain" ? p.weight : p.goalWeight };
  const pv = computeTargets({ ...eff, weight: numsOk ? +eff.weight : 180, goalWeight: numsOk ? +eff.goalWeight : 160, age: numsOk ? +p.age : 30, heightIn: +p.heightIn || 69 }, []);
  const rec = computeTargets({ ...eff, weight: numsOk ? +eff.weight : 180, goalWeight: numsOk ? +eff.goalWeight : 160, age: numsOk ? +p.age : 30, heightIn: +p.heightIn || 69, calAdjust: 0, proteinAdjust: 0 }, []);
  const ft = Math.floor(p.heightIn / 12), inch = p.heightIn % 12;
  const bump = (k, d) => setP((x) => ({ ...x, [k]: (+x[k] || 0) + d }));
  const adjusted = !pv.minor && (+p.calAdjust || +p.proteinAdjust);
  const targetsBox = numsOk ? (
    <div className="stack">
      <div className="quad">
        <div className="center">
          <div className="row gap" style={{ justifyContent: "center" }}>
            {!pv.minor && <button className="btn ghost" aria-label="Fewer calories" onClick={() => bump("calAdjust", -50)}>−</button>}
            <div><div className="midnum" style={{ color: C.cal }}>{pv.base.toLocaleString()}</div><div className="dim tiny">calories a day</div></div>
            {!pv.minor && <button className="btn ghost" aria-label="More calories" onClick={() => bump("calAdjust", 50)}>+</button>}
          </div>
        </div>
        <div className="center">
          <div className="row gap" style={{ justifyContent: "center" }}>
            {!pv.minor && <button className="btn ghost" aria-label="Less protein" onClick={() => bump("proteinAdjust", -5)}>−</button>}
            <div><div className="midnum" style={{ color: C.protein }}>{pv.protein}g</div><div className="dim tiny">protein a day</div></div>
            {!pv.minor && <button className="btn ghost" aria-label="More protein" onClick={() => bump("proteinAdjust", 5)}>+</button>}
          </div>
        </div>
      </div>
      {!pv.minor && (adjusted
        ? <button className="chip" onClick={() => setP((x) => ({ ...x, calAdjust: 0, proteinAdjust: 0 }))}>Use the recommended {rec.base.toLocaleString()} cal and {rec.protein}g</button>
        : <p className="dim tiny center">Our best recommendation. Tap − or + to change it to fit you.</p>)}
      {!pv.minor && pv.base < pv.floor && <p className="alert">That's below the usual minimum of {pv.floor.toLocaleString()} calories. Going this low for long can cost you muscle and energy. Only do it if your doctor says so.</p>}
      {!pv.minor && pv.base > rec.base + 300 && goal === "lose" && <p className="dim tiny center">That's well above the recommendation, so you'll lose weight slower than planned.</p>}
    </div>
  ) : null;
  const save = () => onSave({ ...p, goal, age: +p.age, heightIn: +p.heightIn, weight: +p.weight, goalWeight: goal === "maintain" ? +p.weight : +p.goalWeight,
    waterOz: Math.max(16, Math.min(300, waterNow)), waterCustom: !!p.waterCustom, calAdjust: pv.minor ? 0 : Math.round(+p.calAdjust || 0), proteinAdjust: pv.minor ? 0 : Math.round(+p.proteinAdjust || 0), meals: +p.meals || 3, workouts: p.workouts === "" ? "" : +p.workouts });
  const q = (text, hint) => <div><label>{text}</label>{hint && <p className="dim tiny" style={{ margin: "2px 0 6px" }}>{hint}</p>}</div>;
  const pick = (map, k) => <div className="chips">{Object.entries(map).map(([v, l]) => (
    <button key={v} className={String(p[k]) === v ? "chip on" : "chip"} onClick={() => set(k, String(p[k]) === v ? "" : v)}>{l}</button>))}</div>;

  const S = {
    you: { title: "About you", need: () => ageOk, body: (
      <>
        <div><label>What should we call you?</label><input placeholder="First name is fine" value={p.name || ""} onChange={(e) => set("name", e.target.value)} /></div>
        {q("Are you male or female?", "Your body burns calories a little differently, so this sets your starting number.")}
        <div className="chips">{["male", "female"].map((x) => (
          <button key={x} className={p.sex === x ? "chip on" : "chip"} onClick={() => set("sex", x)}>{x === "male" ? "Male" : "Female"}</button>))}</div>
        <div><label>How old are you?</label><input type="number" inputMode="numeric" value={p.age} onChange={(e) => set("age", e.target.value)} /></div>
        {p.age !== "" && !ageOk && <p className="alert">Enter an age from 13 to 100.</p>}
        {onLook && <>
          {q("Pick a look", "Changes the colors of the whole app. You can switch any time in Settings.")}
          <div className="chips">{[["pro", "Classic"], ["bloom", "Lavender"]].map(([k, l]) => <button key={k} className={(look || "pro") === k ? "chip on" : "chip"} onClick={() => onLook(k)}>{l}</button>)}</div>
        </>}
      </>) },
    body: { title: "Your body", need: () => bodyOk, body: (
      <>
        <div><label>How tall are you?</label><div className="row gap">
          <input aria-label="Feet" type="number" inputMode="numeric" value={ft} onChange={(e) => set("heightIn", (+e.target.value) * 12 + inch)} /><span className="dim">ft</span>
          <input aria-label="Inches" type="number" inputMode="numeric" value={inch} onChange={(e) => set("heightIn", ft * 12 + (+e.target.value))} /><span className="dim">in</span></div></div>
        <div><label>What do you weigh right now? (lb)</label><input type="number" inputMode="decimal" value={p.weight} onChange={(e) => set("weight", e.target.value)} /></div>
        {p.weight !== "" && !bodyOk && <p className="alert">Check your height and weight. Weight should be 80 to 600 lb.</p>}
      </>) },
    goal: { title: "Your goal", need: () => goalOk, body: (
      <>
        {q("What do you want to do?")}
        <div className="stack">{[["lose", "Lose weight"], ["maintain", "Stay where I am"], ["gain", "Gain weight or build muscle"]].map(([k, l]) => (
          <button key={k} className={goal === k ? "listbtn on" : "listbtn"} onClick={() => setGoal(k)}>{l}</button>))}</div>
        {goal !== "maintain" && <div><label>What weight do you want to reach? (lb)</label>
          <input type="number" inputMode="decimal" value={p.goalWeight} onChange={(e) => set("goalWeight", e.target.value)} /></div>}
        {numsOk && pv.minor ? (
          <p className="cue">You're under 18, so we don't set a calorie cut. Your numbers are the fuel your body needs to grow. If you want to change your weight, talk with a parent, a doctor and your coach first.</p>
        ) : goal !== "maintain" && (
          <>
            {q(goal === "gain" ? "How fast?" : "How fast do you want to lose?", "Slower is easier to stick with. Most people do well at 1 lb a week.")}
            <div className="chips">{(goal === "gain" ? [0.5, 1] : [0.5, 1, 1.5, 2]).map((v) => {
              const val = goal === "gain" ? -v : v;
              return <button key={v} className={p.pace === val ? "chip on" : "chip"} onClick={() => set("pace", val)}>{v} lb a week</button>; })}</div>
          </>)}
      </>) },
    health: { title: "Your health", skip: true, body: (
      <>
        {q("Does a doctor watch anything for you?", "Pick any that fit. This only makes the advice gentler and reminds you to follow your doctor. Skip it if none.")}
        <div className="stack">
          <button className={p.healthNone && !(p.health || []).length ? "listbtn on" : "listbtn"} onClick={() => setP((x) => ({ ...x, health: [], healthNone: true }))}>{p.healthNone && !(p.health || []).length ? "✓ " : ""}None of these</button>
          {Object.entries(HEALTH).map(([k, l]) => (
            <button key={k} className={(p.health || []).includes(k) ? "listbtn on" : "listbtn"} onClick={() => setP((x) => ({ ...x, healthNone: false, health: (x.health || []).includes(k) ? x.health.filter((y) => y !== k) : [...(x.health || []), k] }))}>{(p.health || []).includes(k) ? "✓ " : ""}{l}</button>))}</div>
        {(p.health || []).length > 0 && <p className="cue">Please check this plan with your doctor before you start. We give general guidance, not medical advice.</p>}
      </>) },
    allergy: { title: "Allergies", skip: true, body: (
      <>
        {q("Are you allergic to any foods?", "Tap all that apply. Meal ideas and the coach will stay away from them.")}
        <div className="chips">
          <button className={p.allergyNone && !(p.allergies || []).length && !(p.allergyOther || "").trim() ? "chip on" : "chip"} onClick={() => setP((x) => ({ ...x, allergies: [], allergyOther: "", allergyNone: true }))}>None</button>
          {Object.entries(ALLERGENS).map(([k, a]) => (
            <button key={k} className={(p.allergies || []).includes(k) ? "chip on" : "chip"} onClick={() => setP((x) => ({ ...x, allergyNone: false, allergies: (x.allergies || []).includes(k) ? x.allergies.filter((y) => y !== k) : [...(x.allergies || []), k] }))}>{a.label}</button>))}</div>
        <div><label>Anything else?</label><input placeholder="Like mustard, corn, kiwi" value={p.allergyOther || ""} onChange={(e) => setP((x) => ({ ...x, allergyOther: e.target.value, allergyNone: e.target.value.trim() ? false : x.allergyNone }))} /></div>
        <p className="dim tiny">Always read the label. This is a helper, not a safety guarantee.</p>
      </>) },
    eating: { title: "How you eat", skip: true, body: (
      <>
        {q("Do you follow a special way of eating?")}
        <div className="chips">
          <button className={p.diet === "none" ? "chip on" : "chip"} onClick={() => set("diet", p.diet === "none" ? "" : "none")}>None, I eat everything</button>
          {Object.entries(DIETS).map(([k, d]) => (
            <button key={k} className={p.diet === k ? "chip on" : "chip"} onClick={() => set("diet", p.diet === k ? "" : k)}>{d.label}</button>))}</div>
        <div><label>Foods you won't eat</label>
          <div className="chips" style={{ marginBottom: 6 }}><button className={p.dislikesNone && !(p.dislikes || "").trim() ? "chip on" : "chip"} onClick={() => setP((x) => ({ ...x, dislikes: "", dislikesNone: true }))}>None</button></div>
          <input placeholder="Like mushrooms, liver, olives" value={p.dislikes || ""} onChange={(e) => setP((x) => ({ ...x, dislikes: e.target.value, dislikesNone: e.target.value.trim() ? false : x.dislikesNone }))} /></div>
        {q("How many meals do you like to eat a day?")}
        <div className="chips">{[2, 3, 4, 5].map((n) => <button key={n} className={+p.meals === n ? "chip on" : "chip"} onClick={() => set("meals", n)}>{n}</button>)}</div>
        {q("How's your cooking?")}
        {pick(COOKING, "cooking")}
        {q("What's your food budget?")}
        {pick(BUDGET, "budget")}
      </>) },
    days: { title: "Your days", skip: true, body: (
      <>
        {q("How do your days usually go?")}
        <div className="stack">{Object.entries(ACTIVITY).map(([k, v]) => (
          <button key={k} className={p.activity === k ? "listbtn on" : "listbtn"} onClick={() => set("activity", k)}>{v.label}</button>))}</div>
        {q("How many days a week do you work out?")}
        <div className="chips">{[0, 1, 2, 3, 4, 5, 6, 7].map((n) => <button key={n} className={p.workouts !== "" && +p.workouts === n && p.workouts != null ? "chip on" : "chip"} onClick={() => set("workouts", n)}>{n}</button>)}</div>
        {q("How much do you sleep a night?")}
        {pick(SLEEP, "sleep")}
        <div className="stack water-plan">
          <label>Your daily water goal</label>
          <div className="row gap" style={{ justifyContent: "center", alignItems: "center" }}>
            <button className="btn ghost" aria-label="Less water" onClick={() => setP((x) => ({ ...x, waterCustom: true, waterOz: Math.max(32, waterNow - 4) }))}>−</button>
            <div className="center"><div className="midnum" style={{ color: C.water }}>{waterNow} oz</div><div className="dim tiny">about {Math.round((waterNow / 8) * 10) / 10} cups</div></div>
            <button className="btn ghost" aria-label="More water" onClick={() => setP((x) => ({ ...x, waterCustom: true, waterOz: Math.min(200, waterNow + 4) }))}>+</button>
          </div>
          <div className="row gap" style={{ justifyContent: "center", alignItems: "center" }}><span className="dim small">Or type your own</span>
            <input aria-label="Water goal in ounces" type="number" inputMode="numeric" style={{ width: 90 }} value={p.waterCustom ? p.waterOz : ""} placeholder={String(wp.oz)}
              onChange={(e) => setP((x) => ({ ...x, waterCustom: e.target.value !== "", waterOz: e.target.value }))} /><span className="dim small">oz</span></div>
          {p.waterCustom
            ? <button className="chip" onClick={() => set("waterCustom", false)}>Use the recommended {wp.oz} oz</button>
            : <p className="dim tiny center">Recommended for you. Tap − or + to change it.</p>}
          <div className="cue">
            <strong>How we figured it out</strong>
            {wp.parts.map((x, i) => <div key={i} className="row small"><span>{x.label}</span><span className="mono">{i ? "+" : ""}{x.oz} oz</span></div>)}
            <div className="dim tiny" style={{ marginTop: 4 }}>This is general guidance, about half an ounce per pound plus extra for activity. It's not medical advice. It changes as you answer the questions above.</div>
          </div>
          {wp.note && <p className="alert">{wp.note}</p>}
        </div>
      </>) },
    plan: { title: "Your plan", body: (
      numsOk ? (
        <>
          {targetsBox}
          {pv.clamped && <p className="alert">That pace goes under a safe minimum, so your calories stop here.</p>}
          <p className="small">{goal === "maintain" ? "These numbers keep your weight steady." : goal === "gain" ? "These numbers add a small surplus so you gain slowly." : "These numbers put you in a steady, safe deficit."}</p>
          {(() => { const skip = [...(p.allergies || []).map((k) => ALLERGENS[k]?.label), (p.allergyOther || "").trim(), DIETS[p.diet]?.label].filter(Boolean); return skip.length ? <p className="small">Meals will skip: {skip.join(", ")}.</p> : null; })()}
          <p className="small">Water goal: {waterNow} oz a day.</p>
          <p className="dim tiny">You can change any answer later in Settings.</p>
        </>
      ) : <p className="dim small">Go back and fill in your age, height and weight to see your numbers.</p>) },
  };
  const order = ["you", "body", "goal", "health", "allergy", "eating", "days", "plan"];

  if (!wizard) {
    // Settings: every question on one page.
    return (
      <div className="glass pad stack">
        <h2>{title}</h2>
        {intro && <p className="dim small">{intro}</p>}
        {order.filter((k) => k !== "plan").map((k) => (
          <div key={k} className="stack"><h3 style={{ margin: "10px 0 0" }}>{S[k].title}</h3>{S[k].body}</div>))}
        {numsOk ? targetsBox : <p className="dim small">Fill in your age, weight and goal to see your daily numbers.</p>}
        <button className="btn solid wide" disabled={!numsOk} onClick={save}>{cta}</button>
      </div>
    );
  }
  const key = order[step], cur = S[key], last = step === order.length - 1;
  const canNext = cur.need ? cur.need() : true;
  return (
    <div className="glass pad stack">
      <div className="row"><span className="dim tiny">Step {step + 1} of {order.length}</span>{cur.skip && !last && <button className="chip" onClick={() => setStep(step + 1)}>Skip</button>}</div>
      <div className="track"><div style={{ width: `${((step + 1) / order.length) * 100}%`, background: C.water }} /></div>
      <h2>{step === 0 ? title : cur.title}</h2>
      {step === 0 && <p className="dim small">A few quick questions, like a nutritionist would ask, so your plan fits you. Tap an answer or type. Takes about 2 minutes.</p>}
      {cur.body}
      <div className="row gap">
        {step > 0 && <GoBack onClick={() => setStep(step - 1)} to="the last question" />}
        {last
          ? <button className="btn solid wide" disabled={!numsOk} onClick={save}>{cta}</button>
          : <button className="btn solid wide" disabled={!canNext} onClick={() => setStep(step + 1)}>Next</button>}
      </div>
    </div>
  );
}

/* ---------- shell ---------- */
function Shell({ children, theme, top }) {
  const cls = theme === "bloom" ? "app pro bloom" : theme === "pro" ? "app pro" : theme === "modern" ? "app modern" : theme === "arena" ? (COURT ? "app arena court" : "app arena") : "app";
  const cue = theme === "arena" ? teamCue(TEAM) : null;
  const style = cue ? { "--pri": cue.primary, "--sec": cue.secondary, "--pri-btn": cue.button, "--pri-ink": cue.ink,
    "--sec-btn": cue.chipBg, "--sec-ink": cue.chipInk } : undefined;
  return (
    <div className={cls} style={style}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap');
        .app { position:relative; min-height:100vh; font-family:'Inter',ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;
          color:#F1F5F9; font-size:15px; line-height:1.5; overflow-x:hidden;
          background:#0A0E1F; padding:16px 14px 106px; max-width:560px; margin:0 auto;
          font-variant-numeric:tabular-nums; }
        .app::before, .app::after, .orb { content:''; position:fixed; border-radius:50%; filter:blur(70px); z-index:0; pointer-events:none; }
        .app::before { width:340px; height:340px; background:radial-gradient(circle,#6D28D9,transparent 70%); top:-90px; left:-90px; opacity:.75; animation:drift1 26s ease-in-out infinite; }
        .app::after { width:300px; height:300px; background:radial-gradient(circle,#0E7490,transparent 70%); bottom:40px; right:-90px; opacity:.7; animation:drift2 32s ease-in-out infinite; }
        @keyframes drift1 { 0%,100%{transform:translate(0,0) scale(1)} 50%{transform:translate(70px,110px) scale(1.18)} }
        @keyframes drift2 { 0%,100%{transform:translate(0,0) scale(1)} 50%{transform:translate(-80px,-90px) scale(1.22)} }
        .app > * { position:relative; z-index:1; }
        h2 { font-size:19px; font-weight:600; margin:0; letter-spacing:-.01em; }
        p { margin:0; }
        .dim { color:rgba(241,245,249,.55); } .tiny { font-size:11.5px; } .small { font-size:13px; }
        .center { text-align:center; } .right { text-align:right; } .mono { font-family:'Inter',ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;font-variant-numeric:tabular-nums; }
        .row { display:flex; justify-content:space-between; align-items:center; gap:10px; }
        .gap { gap:8px; } .stack { display:flex; flex-direction:column; gap:11px; }
        .fadein { animation:rise .5s cubic-bezier(.22,1,.36,1) both; }
        @keyframes rise { from{opacity:0; transform:translateY(14px)} to{opacity:1; transform:none} }
        .glass { background:rgba(255,255,255,.055); border:1px solid rgba(255,255,255,.12); border-radius:22px;
          backdrop-filter:blur(22px); -webkit-backdrop-filter:blur(22px); margin-bottom:12px; overflow:hidden;
          box-shadow:0 8px 32px rgba(0,0,0,.32), inset 0 1px 0 rgba(255,255,255,.14); animation:rise .55s cubic-bezier(.22,1,.36,1) both; }
        .pad { padding:16px; } .glass.hero { padding:22px 16px 18px; display:flex; flex-direction:column; align-items:center; gap:14px; }
        .ringwrap { position:relative; display:grid; place-items:center; }
        .ring { position:absolute; inset:0; }
        .ringinner { text-align:center; z-index:1; display:flex; flex-direction:column; gap:3px; }
        .huge { font-size:33px; font-weight:300; letter-spacing:-.02em; line-height:1.1; }
        .unit { font-size:16px; opacity:.5; margin-left:3px; }
        .stagename { font-size:13px; font-weight:600; letter-spacing:.02em; }
        .stagebody { text-align:center; max-width:340px; font-size:14px; line-height:1.55; color:rgba(241,245,249,.85); }
        .bignum { font-size:40px; font-weight:300; letter-spacing:-.03em; line-height:1; }
        .midnum { font-size:23px; font-weight:400; }
        .hr { font-size:12px; min-width:32px; opacity:.6; }
        .dials { display:flex; justify-content:space-around; gap:8px; margin-bottom:6px; }
        .dial { display:flex; flex-direction:column; align-items:center; gap:6px; min-width:0; }
        .dialnum { font-size:34px !important; }
        .dialsub { text-align:center; max-width:170px; }
        .fuelhead { display:flex; justify-content:space-between; align-items:flex-end; }
        .fuel { display:flex; height:11px; background:rgba(255,255,255,.09); border-radius:99px; overflow:hidden; margin:14px 0 4px; position:relative; }
        .fuel > div { transition:width .7s cubic-bezier(.22,1,.36,1); }
        .overtick { position:absolute; top:0; bottom:0; width:2px; background:#fff; opacity:.8; }
        .bars { display:flex; flex-direction:column; gap:9px; margin-top:12px; }
        .track { height:5px; background:rgba(255,255,255,.09); border-radius:99px; overflow:hidden; margin-top:5px; }
        .track > div { height:100%; border-radius:99px; transition:width .7s cubic-bezier(.22,1,.36,1); }
        .cue { font-size:12.5px; color:#7DD3FC; border-left:2px solid #7DD3FC55; padding-left:9px; margin-top:9px; }
        .alert { color:#FB7185; font-size:12.5px; }
        .chips { display:flex; flex-wrap:wrap; gap:6px; margin-bottom:8px; }
        .chips.center { justify-content:center; }
        .chip { background:rgba(255,255,255,.07); border:1px solid rgba(255,255,255,.14); color:#F1F5F9;
          padding:7px 13px; border-radius:99px; font:inherit; font-size:12.5px; cursor:pointer; transition:transform .15s, background .2s; }
        .chip:active { transform:scale(.94); }
        .chip.on { background:#F1F5F9; color:#0A0E1F; border-color:#F1F5F9; font-weight:600; }
        .btn { border-radius:99px; font:inherit; font-size:14px; cursor:pointer; padding:12px 18px; border:1px solid transparent;
          display:inline-flex; align-items:center; justify-content:center; gap:7px; transition:transform .15s, opacity .2s; }
        .btn:active { transform:scale(.97); } .btn:disabled { opacity:.35; }
        .btn.solid { background:#F1F5F9; color:#0A0E1F; font-weight:600; }
        .btn.accent { background:linear-gradient(120deg,#6EE7F9,#A78BFA); color:#0A0E1F; font-weight:600; }
        .btn.ghost { background:rgba(255,255,255,.06); border-color:rgba(255,255,255,.16); color:#F1F5F9; }
        .btn.wide { width:100%; } .btn.big { padding:15px; font-size:15px; margin-bottom:12px; }
        .rowbtns { display:flex; gap:8px; width:100%; }
        .icon { background:none; border:none; color:rgba(241,245,249,.6); cursor:pointer; padding:5px; display:inline-flex; }
        .icon:disabled { opacity:.25; }
        .linkbtn { background:none; border:none; color:rgba(241,245,249,.6); font:inherit; font-size:12.5px; cursor:pointer; padding:10px 16px; text-align:left; }
        .linkbtn.full { width:100%; border-top:1px solid rgba(255,255,255,.09); text-align:center; }
        .listbtn { display:block; width:100%; box-sizing:border-box; text-align:left; background:rgba(255,255,255,.05);
          border:1px solid rgba(255,255,255,.12); color:#F1F5F9; border-radius:14px; padding:11px 13px; font:inherit; font-size:13.5px; cursor:pointer; }
        .listbtn.on { background:#F1F5F9; color:#0A0E1F; font-weight:600; }
        .daynav { display:flex; justify-content:center; align-items:center; gap:14px; font-size:13px; color:rgba(241,245,249,.6); margin:4px 0 10px; }
        .mealhead { display:flex; align-items:center; gap:8px; padding:11px 16px; font-size:12.5px; background:rgba(255,255,255,.04); }
        .mealhead .right { margin-left:auto; }
        .dot { width:7px; height:7px; border-radius:50%; }
        .fooditem { display:flex; justify-content:space-between; align-items:center; gap:10px; padding:12px 16px; border-top:1px solid rgba(255,255,255,.06); font-size:14px; }
        .fright { display:flex; align-items:center; gap:6px; }
        .boxscore { width:100%; border-collapse:collapse; font-size:14px; }
        .boxscore th { text-align:left; font-size:11px; letter-spacing:.08em; color:inherit; opacity:.6; padding:4px 0; font-weight:700; }
        .boxscore th:nth-child(n+2), .boxscore td:nth-child(n+2) { text-align:right; white-space:nowrap; padding-left:10px; }
        .boxscore td { padding:8px 0; border-top:1px solid rgba(255,255,255,.07); vertical-align:top; }
        .boxscore td:first-child { padding-right:10px; }
        .boxscore tr.bs-head th { padding:14px 0 4px; font-size:12px; opacity:1; color:${C.cal}; text-align:left; border-top:none; }
        .boxscore tr.bs-head:first-child th { padding-top:4px; }
        .sess { padding:10px 12px; border-radius:12px; background:rgba(255,255,255,.05); border:1px solid rgba(255,255,255,.08); }
        .sesshead { cursor:pointer; align-items:flex-start; }
        .sessname { font-weight:700; font-size:15px; }
        .histcard { display:flex; align-items:center; gap:10px; padding:12px 14px; border-radius:14px; background:rgba(255,255,255,.05); border:1px solid rgba(255,255,255,.08); }
        .histwhen { font-size:12px; opacity:.65; }
        .histcard .histname { font-size:15px; font-weight:700; white-space:normal; margin:2px 0 6px; }
        .histmacros { display:flex; flex-wrap:wrap; gap:4px 12px; font-size:13px; align-items:center; }
        .histmacros .mP { color:#F87171; } .histmacros .mC { color:#22D3EE; } .histmacros .mF { color:#FBBF24; }
        .histcard .grade { margin-right:0; }
        .plusbtn { flex:none; width:40px; height:40px; border-radius:50%; border:0; background:#2F8CFF; color:#fff; font-size:26px; line-height:1; font-weight:500; cursor:pointer; }
        .plusbtn:active { transform:scale(.92); }
        .histrow { display:grid; grid-template-columns:1fr auto auto; gap:10px; align-items:center; width:100%; text-align:left;
          background:none; border:none; border-top:1px solid rgba(255,255,255,.07); padding:13px 16px; font:inherit; font-size:13.5px; color:#F1F5F9; cursor:pointer; }
        .histrow:first-child { border-top:none; }
        .quad { display:flex; gap:16px; flex-wrap:wrap; } .quad.small { display:grid; grid-template-columns:repeat(4,1fr); gap:7px; }
        .grid2 { display:grid; grid-template-columns:1fr 1fr; gap:10px; }
        label { display:block; font-size:11.5px; color:rgba(241,245,249,.55); margin-bottom:4px; }
        input, textarea { width:100%; box-sizing:border-box; background:rgba(255,255,255,.07); border:1px solid rgba(255,255,255,.14);
          color:#F1F5F9; border-radius:13px; padding:11px 13px; font:inherit; font-size:15px; outline:none; transition:border-color .2s, background .2s; }
        input:focus, textarea:focus { border-color:#6EE7F9; background:rgba(110,231,249,.08); }
        input::placeholder, textarea::placeholder { color:rgba(241,245,249,.32); }
        input.mini { max-width:110px; text-align:right; } .wideinput { width:100%; }
        textarea { font-size:12px; resize:vertical; font-family:'Inter',ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;font-variant-numeric:tabular-nums; }
        .dropzone { display:block; text-align:center; padding:26px; border:1px dashed rgba(255,255,255,.24); border-radius:18px;
          color:#F1F5F9; font-size:14px; cursor:pointer; background:rgba(255,255,255,.03); margin:0; }
        .shot { width:100%; max-height:230px; object-fit:cover; border-radius:16px; display:block; }
        .qbox { border:1px solid rgba(110,231,249,.3); background:rgba(110,231,249,.07); border-radius:16px; padding:14px; display:flex; flex-direction:column; gap:10px; }
        .scanwrap { position:relative; border-radius:12px; overflow:hidden; background:#000; }
        .scanwrap .shot { width:100%; display:block; max-height:300px; object-fit:cover; }
        .scanline { position:absolute; left:8%; right:8%; top:50%; height:2px; background:#EF4444; box-shadow:0 0 10px #EF4444; animation:scanpulse 1.4s ease-in-out infinite; }
        @keyframes scanpulse { 0%,100% { opacity:.35; } 50% { opacity:1; } }
        .secbar { display:flex; align-items:center; justify-content:space-between; gap:12px; margin:34px 0 12px; padding:12px 14px 12px 16px; border-left:5px solid #E11D48; border-radius:4px 12px 12px 4px; background:linear-gradient(90deg, rgba(225,29,72,.18), rgba(255,255,255,.03)); }
        .secbar:first-child { margin-top:8px; }
        .sectitle { font-size:20px; font-weight:800; letter-spacing:.06em; text-transform:uppercase; line-height:1.1; }
        .secsub { font-size:12.5px; opacity:.7; margin-top:3px; }
        .secright { font-size:15px; font-weight:700; white-space:nowrap; }
        .editparts { display:flex; flex-direction:column; gap:6px; padding:10px; border-radius:12px; background:rgba(255,255,255,.05); }
        .partrow { display:flex; justify-content:space-between; align-items:center; gap:10px; width:100%; padding:11px 12px; border-radius:10px; border:1px solid rgba(255,255,255,.14); background:rgba(255,255,255,.04); color:inherit; font:inherit; font-size:14.5px; cursor:pointer; text-align:left; }
        .partrow.off { opacity:.6; text-decoration:line-through; border-style:dashed; }
        .partrow.on { border-color:#22C55E; background:rgba(34,197,94,.14); }
        .stageinside { margin-top:8px; padding:8px 10px; border-radius:10px; background:rgba(255,255,255,.05); line-height:1.45; }
        .fold { margin:0; }
        .foldhead { width:100%; color:inherit; font:inherit; cursor:pointer; border-right:0; border-bottom:0; border-left:0; box-sizing:border-box; margin-top:26px; }
        .fold:first-child .foldhead { margin-top:8px; }
        .foldhead .chev { display:inline-block; transition:transform .15s; }
        .foldhead[aria-expanded="false"] .chev { transform:rotate(-90deg); }
        .tabblurb { font-size:14px; opacity:.8; margin-top:3px; }
        .foldhint { font-size:11px; font-weight:500; opacity:.65; }
        .nextstep { border:1px solid rgba(255,255,255,.18); }
        .sheetask { font-size:18px; font-weight:800; text-align:center; margin-top:4px; }
        .app .mealsheet .btn.sheetdone, .app .mealsheet .btn.sheetmore { width:100%; min-height:68px; flex-direction:column; gap:2px; border:0; color:#fff; }
        .app .mealsheet .btn.sheetdone { background:#1F9D55; }
        .app .mealsheet .btn.sheetmore { background:#2F6FE4; }
        .sheetbig { font-size:19px; font-weight:800; }
        .sheetsm { font-size:14px; opacity:.9; font-weight:500; }
        .mealsheet-wrap { position:fixed; inset:0; z-index:130; background:rgba(0,0,0,.6); display:flex; align-items:center; justify-content:center; padding:20px; }
        .mealsheet { width:100%; max-width:560px; box-sizing:border-box; padding:20px 18px; border-radius:20px; max-height:86vh; overflow:auto; background:#15171C; color:#F3F4F6; border:1px solid #2E313A; display:flex; flex-direction:column; gap:12px; animation:fadein .2s ease; }
        .sheetitems { max-height:28vh; overflow-y:auto; display:flex; flex-direction:column; gap:6px; }
        .dropdown { border:1px solid rgba(255,255,255,.14); border-radius:12px; background:rgba(255,255,255,.04); overflow:hidden; max-height:290px; overflow-y:auto; }
        .dd-head { font-size:11.5px; letter-spacing:.08em; text-transform:uppercase; opacity:.6; padding:8px 12px 4px; }
        .dd-row { display:flex; justify-content:space-between; align-items:center; gap:10px; width:100%; text-align:left; padding:11px 12px; background:none; border:0; border-top:1px solid rgba(255,255,255,.07); color:inherit; font:inherit; font-size:14.5px; cursor:pointer; }
        .dd-row:active, .dd-row:hover { background:rgba(255,255,255,.08); }
        .dd-note { padding:8px 12px; }
        .stepper { display:flex; align-items:center; gap:10px; }
        .stepper input { text-align:center; font-size:20px; font-weight:700; flex:1; min-width:0; }
        .stepbtn { flex:none; width:46px; height:46px; border-radius:12px; border:1px solid rgba(255,255,255,.18); background:rgba(255,255,255,.06); color:inherit; font-size:26px; cursor:pointer; }
        .stepbtn:active { transform:scale(.94); }
        .slide { width:100%; accent-color:#E11D48; height:32px; }
        .steps { display:flex; flex-direction:column; gap:12px; }
        .actq { font-size:15px; font-weight:700; margin:18px 2px 8px; letter-spacing:.2px; }
        .actgrid { display:grid; grid-template-columns:1fr 1fr; gap:12px; margin-bottom:14px; }
        .acttile { display:flex; flex-direction:column; align-items:flex-start; gap:6px; text-align:left; min-height:104px; padding:16px; border-radius:18px; border:1px solid rgba(255,255,255,.14); background:rgba(255,255,255,.05); color:inherit; font:inherit; cursor:pointer; }
        .acttile b { font-size:18px; font-weight:700; }
        .acttile small { font-size:13px; opacity:.7; }
        .acttile.on { background:rgba(255,255,255,.14); border-color:rgba(255,255,255,.5); }
        .foldt { display:flex; align-items:center; gap:12px; text-align:left; }
        .fold { margin:0 0 10px; }
        .fold .foldhead { width:100%; min-height:64px; border-radius:16px; margin-top:0; }
        .fold .foldhead .chev { transform:none !important; font-size:18px; }
        .app .fold > .foldhead.secbar { display:flex; flex-direction:row; align-items:center; justify-content:space-between; gap:10px; text-align:left; flex-wrap:nowrap; padding:16px 16px;
          background:rgba(255,255,255,.055); border:1px solid rgba(255,255,255,.11); border-top:1px solid rgba(255,255,255,.11); border-radius:16px; box-shadow:none; color:inherit; }
        .app .fold.open > .foldhead.secbar { background:rgba(79,139,242,.16); border-color:#4F8BF2; }
        .app .fold .foldhead .sectitle { text-transform:none; letter-spacing:0; font-size:18px; font-weight:800; }
        .app .fold .foldhead .secsub { font-size:14.5px; opacity:.75; margin-top:2px; }
        .app .fold .foldhead .secright { flex:none; display:flex; align-items:center; gap:8px; font-size:15px; width:max-content; min-width:0; }
        .app .fold .foldhead .chev { font-size:20px; }
        .app .fold .foldhint { display:none; }
        .app .chip { min-height:44px; padding-top:9px; padding-bottom:9px; }
        .app .btn { min-height:48px; }
        .app .btn.ghost { min-width:48px; }
        .app .timeinput { min-height:40px; font-size:14px; }
        .app .dockbtn { min-height:56px; }
        .app .gearfloat { min-width:44px; min-height:44px; }
        .app .fold .foldt { flex:1; min-width:0; }
        .app .fold .foldt > div { flex:1; min-width:0; }
        .fold.open > .foldhead { border-color:#4F8BF2; background:rgba(79,139,242,.16); }
        .fold .foldbody { padding-top:10px; }
        .fastclock { display:flex; align-items:center; justify-content:center; gap:8px; width:100%; margin:0 0 12px; padding:14px; border-radius:14px; border:1px solid rgba(255,255,255,.14); background:rgba(79,139,242,.14); color:inherit; font-size:17px; font-weight:700; cursor:pointer; }
        .goback { display:flex; align-items:center; justify-content:center; gap:6px; width:100%; margin:10px 0; padding:14px 16px; border-radius:14px; border:2px solid #F5B83D; background:rgba(245,184,61,.16); color:#FFD27A; font-size:16.5px; font-weight:800; cursor:pointer; }
        .goback.small { width:auto; margin:0; padding:10px 14px; font-size:15px; }
        .goback:active { background:rgba(245,184,61,.3); }
        .backtoday { display:inline-flex; align-items:center; gap:4px; margin:6px 0 12px; padding:10px 14px; border-radius:999px; border:1px solid rgba(255,255,255,.18); background:rgba(255,255,255,.05); color:inherit; font:inherit; font-size:14px; cursor:pointer; }
        .optlist { display:flex; flex-direction:column; gap:12px; }
        .frq { font-size:26px; line-height:1.2; font-weight:800; margin:6px 0 2px; letter-spacing:-.2px; }
        .frin { font-size:22px; padding:14px; text-align:center; }
        .firstrun, .firsthero { gap:16px; padding:22px 18px; }
        .firsthero { margin-top:18px; }
        .app .btn.big { font-size:19px; padding:18px; border-radius:16px; }
        .app .chip.big { font-size:17px; padding:12px 16px; }
        .app .bigopt { font-size:19px; padding:18px; }
        .app .firstrun p, .app .firsthero p { font-size:16.5px; }
        .bigopt { padding:16px; border-radius:16px; border:1px solid rgba(255,255,255,.16); background:rgba(255,255,255,.05); color:inherit; font:inherit; font-size:17px; font-weight:600; text-align:left; cursor:pointer; }
        .bigopt small { display:block; margin-top:3px; font-size:13px; font-weight:400; opacity:.7; }
        .bigopt.on { background:rgba(255,255,255,.16); border-color:rgba(255,255,255,.5); }
        .morelinks { display:flex; flex-direction:column; gap:10px; margin-bottom:14px; }
        .morebtn { display:flex; flex-direction:column; align-items:flex-start; gap:3px; padding:14px 16px; border-radius:16px; border:1px solid rgba(255,255,255,.14); background:rgba(255,255,255,.05); color:inherit; font:inherit; text-align:left; cursor:pointer; }
        .morebtn b { font-size:16px; }
        .morebtn small { font-size:13px; opacity:.7; }
        .stepbox { background:rgba(255,255,255,.035); border:1px solid rgba(255,255,255,.12); border-radius:14px; padding:14px; display:flex; flex-direction:column; gap:10px; }
        .steptitle { display:flex; align-items:center; gap:10px; font-weight:700; font-size:16px; }
        .stepnum { display:inline-flex; align-items:center; justify-content:center; width:26px; height:26px; border-radius:50%; background:#E11D48; color:#fff; font-size:14px; font-weight:800; flex:none; }
        .substep { border-top:1px solid rgba(255,255,255,.1); padding-top:10px; display:flex; flex-direction:column; gap:8px; }
        .subhead { font-weight:700; font-size:13px; letter-spacing:.04em; text-transform:uppercase; opacity:.85; }
        .histrow { display:flex; align-items:center; gap:8px; padding:8px 0; border-bottom:1px solid rgba(255,255,255,.07); }
        .histinfo { flex:1; min-width:0; }
        .histname { font-size:14.5px; font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        .histrow .grade { margin-right:0; }
        .btn.mini { padding:7px 12px; font-size:13px; flex:none; }
        .trayrow { padding:4px 0; }
        .stepbox .mealpick { display:none; }
        .gradewrap { position:relative; display:inline-block; flex:none; }
        .gradewrap .grade { margin-right:8px; }
        .grade .gcaret { font-size:9px; margin-left:3px; opacity:.8; }
        .grade.open { background:color-mix(in srgb, var(--g) 30%, transparent); }
        .gradedrop { position:fixed; z-index:200; color:#F3F4F6; font-family:'Inter',ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif; line-height:1.3; box-sizing:border-box; max-height:70vh; overflow-y:auto; padding:12px 14px; border-radius:12px; background:#15171C; border:1px solid color-mix(in srgb, var(--g) 60%, #333); box-shadow:0 10px 30px rgba(0,0,0,.55); text-align:left; font-weight:400; white-space:normal; cursor:default; }
        .gd-head { display:flex; align-items:baseline; justify-content:space-between; margin-bottom:8px; }
        .gd-tier { font-size:12.5px; font-weight:700; color:var(--g); margin:-4px 0 8px; }
        .gd-head strong { font-size:26px; color:var(--g); }
        .gd-row { margin-bottom:9px; }
        .gd-line { display:flex; justify-content:space-between; font-size:13px; font-weight:600; }
        .gd-bar { height:5px; border-radius:99px; background:rgba(255,255,255,.1); margin:4px 0; overflow:hidden; }
        .gd-bar > div { height:100%; border-radius:99px; }
        .gd-note { font-size:12.5px; opacity:.78; line-height:1.35; }
        .gd-tip { font-size:13px; padding:8px 10px; border-radius:8px; background:color-mix(in srgb, var(--g) 14%, transparent); margin-top:4px; }
        .gd-foot { font-size:11px; opacity:.5; margin-top:8px; }
        .grade { font:700 12px/1 'Inter',ui-sans-serif,system-ui,sans-serif; min-width:30px; padding:5px 6px; margin-right:8px; border-radius:7px; color:var(--g); background:color-mix(in srgb, var(--g) 14%, transparent); border:1px solid color-mix(in srgb, var(--g) 55%, transparent); cursor:pointer; text-align:center; }
        .mealhead .grade { margin-right:4px; }
        .gradebox { margin:8px 16px 12px; padding:11px 14px; border-radius:12px; background:rgba(163,230,53,.08); border:1px solid rgba(163,230,53,.3); }
        .gradebox strong { font-size:13.5px; }
        .tierbox { border-color:var(--tier); background:color-mix(in srgb, var(--tier) 10%, transparent); }
        .tierpill { display:inline-block; padding:1px 8px; border-radius:99px; background:var(--tier); color:#000; font-size:11.5px; font-weight:800; margin-right:4px; }
        .itemcard { border:1px solid rgba(255,255,255,.1); border-radius:16px; padding:12px; display:flex; flex-direction:column; gap:8px; background:rgba(255,255,255,.03); }
        .badge { font-size:10px; padding:3px 8px; border-radius:99px; letter-spacing:0; white-space:nowrap;
          background:rgba(255,255,255,.1); color:rgba(241,245,249,.7); }
        .badge.good { background:rgba(163,230,53,.18); color:#A3E635; }
        .badge.low { background:rgba(251,113,133,.18); color:#FB7185; }
        .stagerow { display:flex; gap:12px; padding:12px 16px; border-top:1px solid rgba(255,255,255,.06); align-items:flex-start; }
        .stagerow.on { background:rgba(255,255,255,.06); }
        .sname { font-size:13.5px; }
        .dock { position:fixed; bottom:10px; left:8px; right:8px; display:flex; gap:2px; z-index:50;
          background:rgba(18,22,42,.72); border:1px solid rgba(255,255,255,.14); border-radius:22px; padding:7px 4px;
          backdrop-filter:blur(24px); -webkit-backdrop-filter:blur(24px); box-shadow:0 10px 36px rgba(0,0,0,.5); }
        .timerow { display:flex; align-items:center; gap:8px; margin-top:2px; }
        .timeinput { width:auto; padding:2px 6px; font-size:11px; border-radius:7px; background:rgba(255,255,255,.06);
          border:1px solid rgba(255,255,255,.1); color:rgba(241,245,249,.75); font-family:'Inter',ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;font-variant-numeric:tabular-nums; }
        .tapable { cursor:pointer; flex:1; min-width:0; }
        .menuthumb { width:84px; height:84px; object-fit:cover; border-radius:12px; }
        .tweaks { margin:0; padding-left:18px; font-size:12.5px; color:rgba(241,245,249,.7); display:flex; flex-direction:column; gap:3px; }
        .chat { display:flex; flex-direction:column; gap:8px; margin-bottom:12px; }
        .bubble { max-width:86%; padding:11px 14px; border-radius:18px 18px 18px 6px; background:rgba(255,255,255,.07);
          border:1px solid rgba(255,255,255,.1); font-size:14px; line-height:1.5; white-space:pre-wrap; align-self:flex-start; }
        .bubble.me { align-self:flex-end; border-radius:18px 18px 6px 18px; background:rgba(110,231,249,.14); border-color:rgba(110,231,249,.3); }
        .composer textarea { font-family:inherit; font-size:14px; }
        .thumbs { display:grid; grid-template-columns:repeat(3,1fr); gap:6px; }
        .thumb { aspect-ratio:3/4; border-radius:12px; overflow:hidden; border:1px solid rgba(255,255,255,.12); background:rgba(255,255,255,.04);
          padding:0; cursor:pointer; display:grid; place-items:center; }
        .thumb img, .compare img { width:100%; height:100%; object-fit:cover; display:block; }
        .viewer { position:fixed; inset:0; z-index:100; background:rgba(5,7,16,.92); display:grid; place-items:center; padding:16px; }
        .viewerInner { width:100%; max-width:520px; display:flex; flex-direction:column; gap:10px; max-height:100%; overflow:auto; }
        .viewer .full { width:100%; max-height:70vh; object-fit:contain; border-radius:16px; }
        .compare { display:grid; grid-template-columns:1fr 1fr; gap:8px; }
        .compare > div > img { aspect-ratio:3/4; border-radius:14px; }
        .editbox { margin:0 12px 12px; padding:14px; border-radius:16px; background:rgba(255,255,255,.05);
          border:1px solid rgba(110,231,249,.25); display:flex; flex-direction:column; gap:10px; }
        .subpanel { padding:12px; border-radius:16px; background:rgba(255,255,255,.035); border:1px solid rgba(255,255,255,.08); }
        .ingredients { border:1px solid rgba(255,255,255,.08); border-radius:14px; padding:6px 12px 10px; }
        .ingrow { padding:7px 0; border-bottom:1px solid rgba(255,255,255,.06); }
        .recipeRow { display:flex; align-items:center; gap:4px; }
        .codebox { font-family:'Inter',ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;font-variant-numeric:tabular-nums; font-size:19px; letter-spacing:0; text-align:center; padding:14px;
          border-radius:14px; background:rgba(110,231,249,.08); border:1px dashed rgba(110,231,249,.4); user-select:all; }
        .listitem { display:flex; align-items:center; gap:10px; width:100%; text-align:left; background:none; border:none;
          border-top:1px solid rgba(255,255,255,.06); padding:11px 16px; font:inherit; font-size:14px; color:#F1F5F9; cursor:pointer; }
        .tick { width:19px; height:19px; border-radius:6px; border:1px solid rgba(255,255,255,.25); display:grid; place-items:center;
          font-size:12px; flex-shrink:0; color:#0A0E1F; }
        .tick.on { background:#A3E635; border-color:#A3E635; }
        .dish { padding:14px 16px; border-top:1px solid rgba(255,255,255,.06); display:flex; flex-direction:column; gap:9px; }
        .dishname { font-size:15px; }
        .dishmacros { display:flex; align-items:baseline; gap:10px; }
        .recipe { border-top:1px solid rgba(255,255,255,.08); padding-top:10px; font-size:13px; }
        .recipe ul, .recipe ol { margin:8px 0 0; padding-left:18px; display:flex; flex-direction:column; gap:5px; }
        .recipe ul { color:rgba(241,245,249,.7); }
        .welcomehead { font-size:30px; line-height:1.15; font-weight:800; letter-spacing:-.4px; margin:0; }
        .stepnum { flex:none; width:26px; height:26px; border-radius:50%; background:var(--nbared, var(--pri, #6EE7F9)); color:#fff; font-weight:800; display:inline-flex; align-items:center; justify-content:center; font-size:13px; }
        .tophead { position:sticky; top:0; z-index:45; margin:0 -14px 12px; padding:8px 14px; background:rgba(18,21,27,.94); -webkit-backdrop-filter:blur(10px); backdrop-filter:blur(10px); }
        .dayrow { display:grid; grid-template-columns:auto 1fr auto; gap:8px; align-items:center; }
        .daycenter { position:relative; text-align:center; cursor:pointer; min-width:0; }
        .tabtitle2 span { display:inline-block; font-size:28px; font-weight:800; letter-spacing:-.4px; line-height:1.1; padding-bottom:4px; border-bottom:4px solid var(--nbared, var(--pri, #6EE7F9)); }
        .datehit { position:absolute; inset:0; width:100%; height:100%; opacity:0; cursor:pointer; border:0; padding:0; }
        .gearfloat { position:absolute; right:14px; top:8px; background:none; border:0; color:inherit; opacity:.7; cursor:pointer; padding:6px; }
        .progear { background:none; border:0; color:#8A8F9C; cursor:pointer; padding:6px; display:inline-flex; }
        .progear.on { color:#fff; }
        .pastcue { margin:0 0 12px; }
        .macrostrip .track { margin:4px 0 0; }
        .gamebar { width:100%; display:flex; align-items:center; gap:8px; background:none; border:0; color:inherit; font:inherit; cursor:pointer; padding:8px 4px; text-align:left; }
        .gamebar .gamesum { flex:1; text-align:right; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
        .logpop { position:fixed; left:50%; bottom:104px; transform:translateX(-50%); z-index:90; background:#16A34A; color:#fff; font-weight:700; font-size:14px; padding:10px 16px; border-radius:999px; box-shadow:0 8px 28px rgba(0,0,0,.45); animation:popfloat 1.7s ease forwards; white-space:nowrap; pointer-events:none; }
        .logcheck { display:inline-block; margin-right:4px; }
        @keyframes popfloat { 0%{opacity:0;transform:translate(-50%,12px) scale(.9)} 14%{opacity:1;transform:translate(-50%,0) scale(1)} 80%{opacity:1;transform:translate(-50%,0)} 100%{opacity:0;transform:translate(-50%,-22px)} }
        @media (prefers-reduced-motion: reduce) { .logpop { animation:none; } }
        .tagrow { display:flex; flex-wrap:wrap; gap:5px; margin:6px 0 2px; }
        .tagpill { font-size:10.5px; padding:2px 8px; border-radius:999px; border:1px solid rgba(255,255,255,.18); opacity:.85; }
        .daybig { font-size:22px; font-weight:800; }
        .daybar .btn { padding:10px 12px; display:inline-flex; align-items:center; gap:4px; }
        .tabtitle { text-align:center; margin:6px 0 14px; }
        .tabtitle span { display:inline-block; font-size:34px; font-weight:800; letter-spacing:-.5px; line-height:1.1; padding-bottom:6px; border-bottom:4px solid var(--nbared, var(--pri, #6EE7F9)); }
        .tabtitle small { display:block; margin-top:8px; font-size:13.5px; opacity:.7; }
        .dockbtn { flex:1; min-width:0; background:none; border:none; color:rgba(241,245,249,.55); font:inherit; font-size:11px; cursor:pointer;
          display:flex; flex-direction:column; align-items:center; gap:4px; padding:10px 2px; border-radius:16px; transition:all .2s; }
        .dockbtn.on { color:#0A0E1F; background:#F1F5F9; font-weight:700; }
        .dockbtn span { max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        .app *:focus-visible { outline:2px solid #6EE7F9; outline-offset:2px; }

        .tray { display:none; }

        /* ================= Arena Scoreboard theme ================= */
        .app.arena {
          background:
            radial-gradient(1100px 500px at 50% -180px, color-mix(in srgb, var(--pri) 22%, transparent), transparent 70%),
            repeating-linear-gradient(90deg, #0B0D12 0 3px, #0A0C11 3px 6px),
            #05060A;
          color:#E7EAF0; font-family:'Inter',ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif; font-size:14.5px; --pri:#552583; --sec:#FDB927;
        }
        .app.arena::before, .app.arena::after { display:none; }
        .app.arena h2 { font-family:'Inter',ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif; font-weight:700; letter-spacing:0; font-size:15px; }
        .app.arena .dim { color:#8B93A1; } .app.arena .alert { color:#EF4444; font-weight:600; }
        .app.arena *:focus-visible { outline:2px solid var(--sec); outline-offset:2px; }

        .app.arena .glass { background:linear-gradient(180deg,#14161C,#0D0F14); border:1px solid #22262f; border-radius:6px;
          box-shadow:0 0 0 1px #05060A, 0 10px 26px rgba(0,0,0,.55), inset 0 1px 0 rgba(255,255,255,.04); backdrop-filter:none; -webkit-backdrop-filter:none; }
        .app.arena .glass.hero, .app.arena .glass.pad { border-top:3px solid var(--pri); }
        .app.arena .glass::-webkit-scrollbar { display:none; }

        /* the scoreboard digits */
        .app.arena .huge, .app.arena .bignum, .app.arena .midnum, .app.arena .mono, .app.arena .codebox {
          font-family:'Inter',ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif; letter-spacing:.02em; }
        .app.arena .huge, .app.arena .bignum { font-weight:900; text-shadow:0 0 14px currentColor, 0 0 3px currentColor; }
        .app.arena .midnum { font-weight:700; }
        .app.arena .unit { opacity:.65; font-family:'Inter',ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif; font-size:13px; }
        .app.arena .stagename { font-family:'Inter',ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif; font-weight:700; letter-spacing:0; }

        .app.arena .btn, .app.arena .chip { background:linear-gradient(180deg,#2A303C,#171A21); color:#E7EAF0; border:1px solid #2c313d; border-radius:5px;
          font-family:'Inter',ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif; letter-spacing:0; font-weight:600; font-size:12.5px; }
        .app.arena .btn:active, .app.arena .chip:active { transform:scale(.97); }
        .app.arena .btn.solid, .app.arena .btn.accent { background:var(--pri-btn,var(--pri)); border-color:var(--pri-btn,var(--pri)); color:var(--pri-ink,#fff); box-shadow:0 0 16px color-mix(in srgb, var(--pri) 50%, transparent); }
        .app.arena .btn.ghost { background:transparent; }
        .app.arena .chip.on { background:var(--sec-btn,var(--sec)); border-color:var(--sec-btn,var(--sec)); color:var(--sec-ink,#0A0C11); font-weight:700; }
        .app.arena .btn:disabled, .app.arena .chip:disabled { opacity:.4; }
        .app.arena .icon, .app.arena .linkbtn { color:#8B93A1; }

        .app.arena .listbtn { background:#0D0F14; border:1px solid #22262f; border-radius:5px; color:#E7EAF0; }
        .app.arena .listbtn.on { background:var(--pri-btn,var(--pri)); border-color:var(--pri-btn,var(--pri)); color:var(--pri-ink,#fff); font-weight:700; }
        .app.arena input, .app.arena textarea { background:#0B0D12; border:1px solid #262b36; border-radius:5px; color:#E7EAF0; font-family:'Inter',ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif; }
        .app.arena input:focus, .app.arena textarea:focus { border-color:var(--sec); background:#0B0D12; box-shadow:0 0 0 2px color-mix(in srgb, var(--sec) 35%, transparent); }
        .app.arena label { color:#8B93A1; font-size:10.5px; letter-spacing:0; }
        .app.arena .teampick { width:100%; box-sizing:border-box; background:#0B0D12; border:1px solid #262b36; border-radius:5px; color:#E7EAF0; padding:11px 13px; font:inherit; font-family:'Inter',ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif; }
        .app.arena .timeinput { background:#0B0D12; color:#E7EAF0; border:1px solid #262b36; border-radius:4px; font-family:'Inter',ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;font-variant-numeric:tabular-nums; }

        .app.arena .track, .app.arena .fuel { background:#111318; border-radius:3px; box-shadow:inset 0 0 0 1px #22262f; }
        .app.arena .track > div, .app.arena .fuel > div { border-radius:2px; box-shadow:0 0 8px currentColor; }
        .app.arena .overtick { background:#fff; }
        .app.arena .dot { box-shadow:0 0 6px currentColor; }

        .app.arena .mealhead { background:linear-gradient(90deg, color-mix(in srgb, var(--pri) 30%, #0D0F14), #0D0F14); font-weight:700; font-size:11.5px; letter-spacing:0; }
        .app.arena .fooditem, .app.arena .dish, .app.arena .listitem, .app.arena .histrow { background:transparent; border-top:1px solid #1c2029; }
        .app.arena .stagerow { border-top:1px solid #1c2029; } .app.arena .stagerow.on { background:color-mix(in srgb, var(--pri) 18%, transparent); }
        .app.arena .tick { border-radius:3px; border-color:#2c313d; }
        .app.arena .tick.on { background:var(--sec-btn,var(--sec)); border-color:var(--sec-btn,var(--sec)); color:var(--sec-ink,#0A0C11); }

        .app.arena .editbox, .app.arena .subpanel, .app.arena .ingredients, .app.arena .qbox, .app.arena .itemcard, .app.arena .recipe {
          background:#0B0D12; border:1px solid #1c2029; border-radius:5px; }
        .app.arena .cue { color:var(--sec); border-left-color:var(--sec); }
        .app.arena .gradebox { background:#0B0D12; border:1px solid #22C55E; border-radius:5px; }
        .app.arena .tierbox { border-color:var(--tier); }
        .app.arena .tierbox strong { color:inherit; }
        .app.arena .gradebox strong { color:#22C55E; letter-spacing:0; font-family:'Inter',ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif; }
        .app.arena .badge { background:#1c2029; color:#8B93A1; border-radius:3px; }
        .app.arena .badge.good { background:color-mix(in srgb, #22C55E 22%, transparent); color:#22C55E; }
        .app.arena .badge.low { background:color-mix(in srgb, #EF4444 22%, transparent); color:#EF4444; }
        .app.arena .codebox { background:#0B0D12; color:var(--sec); border:1px dashed var(--sec); border-radius:5px; }
        .app.arena .dropzone { background:#0B0D12; border:1px dashed #2c313d; border-radius:5px; }
        .app.arena .shot, .app.arena .thumb, .app.arena .menuthumb, .app.arena .compare > div > img, .app.arena .viewer .full { border-radius:5px; border:1px solid #22262f; }
        .app.arena .viewer { background:rgba(5,6,10,.92); } .app.arena .viewerInner { background:#14161C; border:1px solid #22262f; padding:12px; border-radius:6px; }
        .app.arena .bubble { background:#0D0F14; border:1px solid #22262f; border-radius:6px; } .app.arena .bubble.me { background:color-mix(in srgb, var(--pri) 22%, #0D0F14); border-color:var(--pri); }

        .app.arena .dock { background:#0B0D12; border:1px solid #22262f; border-top:3px solid var(--pri); border-radius:14px; box-shadow:0 -6px 24px rgba(0,0,0,.5); backdrop-filter:none; -webkit-backdrop-filter:none; }
        .app.arena .dockbtn { color:#6B7280; font-family:'Inter',ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif; font-size:10.5px; letter-spacing:0; }
        .app.arena .dockbtn.on { color:var(--pri-ink,#fff); background:var(--pri-btn,var(--pri)); font-weight:700; box-shadow:0 0 14px color-mix(in srgb, var(--pri) 55%, transparent); }
        .app.arena .tray { display:flex; align-items:center; padding:0 8px; font-family:'Inter',ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif; font-size:11px; color:var(--sec); }
        @media (max-width:430px) { .app.arena .tray { display:none; } }

        /* ================= Modern 2026 theme ================= */
        .app.modern { background:#08090D; color:#ECEDF2; font-size:15px; }
        .app.modern::before { width:560px; height:560px; top:-260px; left:50%; margin-left:-280px; background:radial-gradient(circle, rgba(99,102,241,.30), transparent 66%); filter:blur(30px); opacity:1; animation:none; }
        .app.modern::after { width:420px; height:420px; right:-160px; bottom:-120px; background:radial-gradient(circle, rgba(34,211,238,.14), transparent 68%); filter:blur(40px); opacity:1; animation:none; }
        .app.modern h2 { font-size:17px; font-weight:600; letter-spacing:-.015em; }
        .app.modern .dim { color:#8D93A5; }
        .app.modern .glass { background:#11131A; border:1px solid #1E2230; border-radius:24px; box-shadow:inset 0 1px 0 rgba(255,255,255,.04), 0 10px 34px rgba(0,0,0,.4); backdrop-filter:none; -webkit-backdrop-filter:none; }
        .app.modern .huge, .app.modern .bignum, .app.modern .midnum { font-weight:300; letter-spacing:-.03em; text-shadow:none; }
        .app.modern .btn, .app.modern .chip { background:#191C27; color:#ECEDF2; border:1px solid #232739; border-radius:999px; }
        .app.modern .btn.ghost { background:transparent; }
        .app.modern .btn.solid, .app.modern .btn.accent { background:linear-gradient(135deg,#5B5BF0,#7C5CF5); border-color:transparent; color:#fff; box-shadow:0 8px 24px rgba(91,91,240,.35); }
        .app.modern .chip.on { background:#ECEDF2; color:#0B0C10; border-color:#ECEDF2; font-weight:600; }
        .app.modern .btn:disabled, .app.modern .chip:disabled { opacity:.4; }
        .app.modern input, .app.modern textarea, .app.modern select { background:#0C0E14; border:1px solid #1E2230; border-radius:16px; color:#ECEDF2; }
        .app.modern input:focus, .app.modern textarea:focus { border-color:#6366F1; box-shadow:0 0 0 3px rgba(99,102,241,.25); }
        .app.modern .track, .app.modern .fuel { background:#1A1D29; border-radius:999px; }
        .app.modern .track > div, .app.modern .fuel > div { border-radius:999px; }
        .app.modern .mealhead { background:transparent; border-bottom:1px solid #1E2230; }
        .app.modern .fooditem, .app.modern .histrow, .app.modern .stagerow { border-top:1px solid #1B1E2A; }
        .app.modern .gradebox { background:#0C0E14; border:1px solid #232739; border-radius:16px; }
        .app.modern .tierbox { border-color:var(--tier); }
        .app.modern .bubble { background:#171A24; border-radius:20px; } .app.modern .bubble.me { background:#26285F; }
        .app.modern .dock { background:rgba(17,19,26,.92); border:1px solid #23273A; border-radius:30px; box-shadow:0 14px 40px rgba(0,0,0,.55); backdrop-filter:blur(16px); -webkit-backdrop-filter:blur(16px); }
        .app.modern .dockbtn { color:#7A8095; border-radius:22px; }
        .app.modern .dockbtn.on { background:#ECEDF2; color:#0B0C10; }

        /* ================= Hardwood court theme (builds on Arena) ================= */
        .app.arena.court {
          background:
            radial-gradient(900px 520px at 50% -140px, color-mix(in srgb, var(--pri) 38%, transparent), transparent 72%),
            linear-gradient(180deg, rgba(8,4,0,.62), rgba(8,4,0,.38) 45%, rgba(8,4,0,.7)),
            repeating-linear-gradient(90deg, #7A4E27 0 46px, #5A3818 46px 48px, #74492A 48px 94px, #5A3818 94px 96px),
            #6B4423;
        }
        .app.arena.court::before {
          display:block; content:''; position:fixed; inset:0; width:auto; height:auto; border-radius:0; filter:none; animation:none; opacity:.2; z-index:0; pointer-events:none;
          background:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 400 800'><g fill='none' stroke='white' stroke-width='4'><rect x='6' y='6' width='388' height='788'/><line x1='6' y1='400' x2='394' y2='400'/><circle cx='200' cy='400' r='60'/><rect x='130' y='6' width='140' height='190'/><circle cx='200' cy='196' r='60'/><path d='M40 6 V120 A170 170 0 0 0 360 120 V6'/><rect x='130' y='604' width='140' height='190'/><circle cx='200' cy='604' r='60'/><path d='M40 794 V680 A170 170 0 0 1 360 680 V794'/></g></svg>") center / auto 100% no-repeat;
        }
        .app.arena.court .dim { color:#CDBBA3; }
        .app.arena.court .glass { background:linear-gradient(180deg,rgba(24,17,12,.96),rgba(14,10,7,.97)); border-color:#4a3320; }
        .app.arena.court .huge { font-family:'Inter',ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif; letter-spacing:0; }
        .app.court .ringwrap { position:relative; }
        .app.court .ballseams { position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); color:#E8892B; opacity:.2; pointer-events:none; }
        .app.court .ringinner { position:relative; z-index:1; }
        .app.court .wlstrip { display:flex; align-items:center; flex-wrap:wrap; gap:4px; }
        .app.court .wl { width:24px; height:24px; border-radius:50%; display:inline-flex; align-items:center; justify-content:center; font-size:12px; font-weight:700; }
        .app.court .wl.w { background:#22C55E; color:#04210f; } .app.court .wl.l { background:#3a2a22; color:#E8892B; border:1px solid #E8892B; } .app.court .wl.n { background:transparent; color:#8B7A68; border:1px dashed #5a4636; }
        .wlstrip { display:flex; align-items:center; flex-wrap:wrap; gap:4px; }
        .chalgrid { display:grid; grid-template-columns:repeat(10,1fr); gap:5px; }
        .chalcell { aspect-ratio:1; border-radius:50%; background:rgba(255,255,255,.07); border:1px solid rgba(255,255,255,.14); }
        .chalcell.hit { background:#22C55E; border-color:#22C55E; } .chalcell.miss { background:transparent; border:1px solid #E8892B; } .chalcell.open { border:1px dashed #94A3B8; }
        .wl { width:24px; height:24px; border-radius:50%; display:inline-flex; align-items:center; justify-content:center; font-size:12px; font-weight:700; }
        .wl.w { background:#22C55E; color:#04210f; } .wl.l { background:transparent; color:#F59E0B; border:1px solid #F59E0B; } .wl.n { background:transparent; color:#8B93A1; border:1px dashed #5b6270; }
        .gamespanel { margin-bottom:12px; }
        .gamespanel .gamehead { margin-bottom:6px; padding:0 2px; }
        .gamespanel .gamestrip { display:flex; gap:8px; overflow-x:auto; scroll-snap-type:x proximity; -webkit-overflow-scrolling:touch; padding:2px 2px 8px; scrollbar-width:thin; }
        .gamespanel .gcard { flex:0 0 148px; scroll-snap-align:start; box-sizing:border-box; display:flex; flex-direction:column; gap:3px; padding:9px 11px; border-radius:12px;
          background:rgba(20,16,12,.92); border:1px solid rgba(255,255,255,.14); font-size:14px; line-height:1.25; }
        .gamespanel .gcard.livecard { border-color:#EF4444; }
        .gamespanel .gcard.spccard { border-color:#E8892B; }
        .gamespanel .gl { font-size:11.5px; opacity:.8; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
        .gamespanel .grow { display:flex; justify-content:space-between; gap:6px; font-weight:600; font-size:15px; }
        .gamespanel .grow > span { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
        .gamespanel .gscore { min-width:26px; text-align:right; font-variant-numeric:tabular-nums; }
        .gamespanel .glogo { width:18px; height:18px; max-width:18px; max-height:18px; object-fit:contain; margin-right:6px; vertical-align:-4px; flex:none; }
        .gamespanel .gf { font-size:12px; opacity:.75; margin-top:2px; }
        .gamespanel .gamefoot { padding:0 2px; overflow:hidden; text-overflow:ellipsis; }
        .gamespanel .live { color:#EF4444; font-weight:700; font-size:12px; }
        .gamespanel a { color:var(--sec,#60A5FA); }
        .app.arena.court .dock { border-top-color:#E8892B; }

        /* ================= Readability pass: plain sans-serif, bigger small text, no thin numerals ================= */
        .app, .app * { -webkit-font-smoothing:antialiased; }
        .app { font-size:17px; line-height:1.5; }
        .app .tiny { font-size:14px; } .app .small { font-size:15.5px; }
        .app label { font-size:14.5px; font-weight:600; letter-spacing:0; }
        .app h2 { font-size:17px; font-weight:700; letter-spacing:0; }
        .app .huge, .app .bignum, .app .midnum { font-weight:600; }
        .app .btn, .app .chip, .app .listbtn { font-size:16.5px; font-weight:600; letter-spacing:0; }
        .app .btn { min-height:50px; } .app .chip { min-height:42px; }
        .app .glass { background:rgba(255,255,255,.045); border-color:rgba(255,255,255,.09); }
        .app .dockbtn { font-size:12.5px; font-weight:600; letter-spacing:0; }
        .app input, .app textarea, .app select { font-size:16px; }
        .app .dim { color:rgba(241,245,249,.74); }
        .app.arena .dim, .app.modern .dim { color:#B4BAC8; }
        .app.arena.court .dim { color:#E0D2BD; }
        .app.arena.court, .app.arena.court .glass { color:#F6EFE4; }

        /* ================= Pro: ESPN layout, NBA colors (default) ================= */
        .app.pro { background:#12151B; color:#E9ECF1; --nbablue:#4F8BF2; --nbadeep:#2B4F8F; --nbared:#B5485A; padding-bottom:84px; }
        .app.pro::before, .app.pro::after { display:none; }
        .app.pro .glass { background:#15161A; border:1px solid #26282F; border-radius:10px; box-shadow:none; backdrop-filter:none; -webkit-backdrop-filter:none; animation:none; margin-bottom:10px; }
        .app.pro .fadein { animation:none; }
        .app.pro h2 { font-size:18px; font-weight:800; letter-spacing:-.01em; padding-left:10px; border-left:4px solid var(--nbared); line-height:1.1; }
        .app.pro .mealhead { background:#1B1D23; border-bottom:1px solid #26282F; font-weight:700; }
        .app.pro .dim { color:#A3A7B3; }
        .app.pro .huge, .app.pro .bignum, .app.pro .midnum { font-weight:800; letter-spacing:-.02em; text-shadow:none; }
        .app.pro .btn, .app.pro .chip, .app.pro .listbtn { background:#1E2026; color:#F4F5F7; border:1px solid #2E313A; border-radius:8px; }
        .app.pro .chip { border-radius:999px; }
        .app.pro .btn.ghost { background:transparent; }
        .app.pro .btn.solid, .app.pro .btn.accent { background:var(--nbablue); border-color:var(--nbablue); color:#fff; box-shadow:none; }
        .app.pro .chip.on, .app.pro .listbtn.on { background:var(--nbared); border-color:var(--nbared); color:#fff; font-weight:700; }
        .app.pro .btn:disabled, .app.pro .chip:disabled { opacity:.45; }
        .app.pro input, .app.pro textarea, .app.pro select { background:#0F1013; border:1px solid #2E313A; border-radius:8px; color:#F4F5F7; }
        .app.pro input:focus, .app.pro textarea:focus { border-color:var(--nbablue); box-shadow:0 0 0 2px rgba(29,99,237,.35); outline:none; }
        .app.pro .track, .app.pro .fuel { background:#23252C; border-radius:3px; }
        .app.pro .track > div, .app.pro .fuel > div { border-radius:3px; }
        .app.pro .fooditem, .app.pro .histrow, .app.pro .stagerow { border-top:1px solid #23252C; }
        .app.pro .gradebox, .app.pro .subpanel { background:#0F1013; border:1px solid #26282F; border-radius:8px; }
        .app.pro .tierbox { border-color:var(--tier); }
        .app.pro .bubble { background:#1B1D23; border-radius:12px; } .app.pro .bubble.me { background:var(--nbadeep); }
        .app.pro .alert { color:#FF6B7F; }
        .app.pro .wl.w { background:#22C55E; color:#04210f; } .app.pro .wl.l { background:transparent; color:#FF6B7F; border:1px solid #FF6B7F; }
        .app.pro .tray { display:none; }
        .app.pro .btn.ghost { border-color:#3A3D47; }
        .app.pro .daynav, .app.pro .daylabel { font-weight:700; }
        /* top bar and scores strip */
        .app.pro .probar { position:sticky; top:0; z-index:40; display:flex; justify-content:space-between; align-items:center; height:46px; padding:0 14px; background:#12151B; border-bottom:2px solid var(--nbared); }
        .app.pro .prologo { font-weight:900; font-size:19px; letter-spacing:.02em; color:#fff; } .app.pro .prologo b { color:var(--nbablue); font-weight:900; }
        .app.pro .tophead { top:46px; background:rgba(18,21,27,.94); }
        .app.pro .prodate { font-size:13px; color:#A3A7B3; font-weight:600; }
        .app.pro .proscores { padding:10px 10px 2px; background:#12151B; }
        .app.pro .gamespanel { margin:0; }
        .app.pro .gamehead strong { font-size:14px; font-weight:800; }
        .app.pro .gamespanel .gcard { background:#15161A; border:1px solid #26282F; border-radius:8px; flex-basis:158px; }
        .app.pro .gamespanel .gcard.livecard { border-color:var(--nbared); box-shadow:inset 3px 0 0 var(--nbared); }
        .app.pro .gamespanel .gcard.spccard { border-color:#2E313A; box-shadow:inset 3px 0 0 var(--nbablue); }
        .app.pro .glogo { width:18px; height:18px; object-fit:contain; margin-right:6px; vertical-align:-4px; }
        /* bottom tab bar */
        .app.pro .dock { left:0; right:0; bottom:0; gap:0; border-radius:0; background:#12151B; border:0; border-top:1px solid #26282F; box-shadow:none; backdrop-filter:none; -webkit-backdrop-filter:none; padding:4px 4px calc(6px + env(safe-area-inset-bottom)); }
        .app.pro .dockbtn { color:#8A8F9C; border-radius:0; background:none; font-size:12px; letter-spacing:-.1px; padding:8px 0; border-top:3px solid transparent; }
        .app.pro .dockbtn.on { color:#fff; background:none; border-top-color:var(--nbared); box-shadow:none; }
        .app.pro .dockbtn.on svg { color:var(--nbablue); }

        @media (prefers-reduced-motion:reduce) { *, .app::before, .app::after { animation:none !important; transition:none !important; } }
      
        /* Centered layout: banners, card headings and button rows */
        .secbar { flex-direction:column; justify-content:center; text-align:center; gap:6px; border-left:none; border-top:4px solid #E11D48; border-radius:12px; padding:12px 14px; }
        .secbar > div { width:100%; }
        .secright { font-size:14px; opacity:.95; }
        .app h2, .app.pro h2, .app.modern h2, .app.arena h2 { text-align:center; border-left:none; padding-left:0; }
        .row:has(> h2) { flex-direction:column; align-items:center; justify-content:center; text-align:center; gap:4px; }
        .chips { justify-content:center; }
        .rowbtns { justify-content:center; }
        .steptitle { justify-content:center; text-align:center; }

        /* Lavender look: the same layout in plum and lavender, softer and rounder */
        .app.bloom { background:#140F1E; color:#F5F0FF; --nbablue:#B388FF; --nbadeep:#4B2E83; --nbared:#9B5DE5; }
        .app.bloom .glass { background:#1E1730; border:1px solid #34294D; border-radius:16px; }
        .app.bloom .mealhead { background:#251C3B; border-bottom:1px solid #34294D; }
        .app.bloom .dim { color:#B5A9D1; }
        .app.bloom .btn, .app.bloom .chip, .app.bloom .listbtn { background:#261D3D; color:#F5F0FF; border:1px solid #3B2E5C; border-radius:14px; }
        .app.bloom .chip { border-radius:999px; }
        .app.bloom .btn.ghost { border-color:#4A3A73; }
        .app.bloom .btn.solid, .app.bloom .btn.accent { background:#7B3FC4; border-color:#7B3FC4; color:#fff; }
        .app.bloom .chip.on, .app.bloom .listbtn.on { background:#9B5DE5; border-color:#9B5DE5; color:#fff; }
        .app.bloom input, .app.bloom textarea, .app.bloom select { background:#160F25; border:1px solid #3B2E5C; border-radius:12px; color:#F5F0FF; }
        .app.bloom input:focus, .app.bloom textarea:focus { border-color:#B388FF; box-shadow:0 0 0 2px rgba(179,136,255,.35); }
        .app.bloom .track, .app.bloom .fuel { background:#2A2140; }
        .app.bloom .fooditem, .app.bloom .histrow, .app.bloom .stagerow, .app.bloom .boxscore td { border-top-color:#2A2140; }
        .app.bloom .gradebox, .app.bloom .subpanel { background:#160F25; border-color:#34294D; border-radius:12px; }
        .app.bloom .bubble { background:#251C3B; } .app.bloom .bubble.me { background:#4B2E83; }
        .app.bloom .probar { background:#140F1E; border-bottom:2px solid #9B5DE5; }
        .app.bloom .prologo b { color:#C4A1FF; }
        .app.bloom .tophead { background:rgba(20,15,30,.94); }
        .app.bloom .proscores { background:#140F1E; }
        .app.bloom .gamespanel .gcard { background:#1E1730; border-color:#34294D; border-radius:12px; }
        .app.bloom .dock { background:#140F1E; border-top:1px solid #34294D; }
        .app.bloom .dockbtn { color:#9A8DBA; }
        .app.bloom .dockbtn.on { color:#fff; border-top-color:#C4A1FF; }
        .app.bloom .dockbtn.on svg { color:#C4A1FF; }
        .app.bloom .secbar { background:linear-gradient(180deg, rgba(155,93,229,.22), rgba(155,93,229,.05)); border-top-color:#B388FF; }
        .app.bloom .sess, .app.bloom .histcard { background:#251C3B; border-color:#34294D; }
        .app.bloom .progear { color:#9A8DBA; }
`}</style>
      {top}
      {children}
    </div>
  );
}

// ESPN-style top: a slim wordmark bar, then the scores strip, on every tab.
function TabHeader({ tab, title, sub, dayId, setDayId, onSettings }) {
  const dayTab = tab === "now" || tab === "plan" || tab === "out" || tab === "more";
  const isToday = dayId === dayKey();
  return (
    <>
      <div className="tophead">
        {dayTab ? (
          <div className="dayrow">
            <button className="btn ghost" aria-label="Previous day" onClick={() => setDayId(shiftDay(dayId, -1))}><ChevronLeft size={18} /></button>
            <div className="daycenter">
              <div className="tabtitle2" role="heading" aria-level="1"><span>{tab === "now" && !isToday ? prettyDay(dayId) : title}</span></div>
              <div className="dim tiny">{tab === "now" ? (isToday ? `${prettyDay(dayId)} · ` : "Past day · ") : (isToday ? "Today · " : `${prettyDay(dayId)} · `)}tap to pick a date</div>
              {tab !== "now" && sub && <div className="tabblurb">{sub}</div>}
              <input className="datehit" type="date" aria-label="Jump to a date" max={dayKey()} value={dayId}
                onChange={(e) => { const v = e.target.value; if (/^\d{4}-\d{2}-\d{2}$/.test(v) && v <= dayKey()) setDayId(v); }} />
            </div>
            <button className="btn ghost" aria-label="Next day" disabled={isToday} onClick={() => setDayId(shiftDay(dayId, 1))}><ChevronRight size={18} /></button>
          </div>
        ) : (
          <div className="tabtitle" role="heading" aria-level="1"><span>{title}</span><small>{sub}</small></div>
        )}
        {!PRO && <button className="gearfloat" aria-label="Settings" onClick={onSettings}><Cog size={20} /></button>}
      </div>
      {dayTab && !isToday && (
        <div className="cue pastcue">
          You're viewing <strong>{prettyDay(dayId)}</strong>. Anything you add or change goes on that day.
          <button className="chip" style={{ marginLeft: 8 }} onClick={() => setDayId(dayKey())}>Back to today</button>
        </div>)}
    </>
  );
}
function ProgressSwitch({ tab, setTab }) {
  return (
    <div className="chips" style={{ marginBottom: 10 }}>
      <button className={tab === "weight" ? "chip on" : "chip"} onClick={() => setTab("weight")}>Stat Book</button>
      <button className={tab === "log" ? "chip on" : "chip"} onClick={() => setTab("log")}>History and friends</button>
    </div>
  );
}
function ProTop({ onSettings, settingsOn }) {
  return (
    <>
      <header className="probar"><span className="prologo">D1<b>RELOAD</b></span><button className={settingsOn ? "progear on" : "progear"} aria-label="Settings" onClick={onSettings}><Cog size={20} /></button></header>
      <div className="proscores"><GamesPanel /></div>
    </>
  );
}
