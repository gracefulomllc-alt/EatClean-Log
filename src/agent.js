// The in-app agent: reads what you logged and keeps the numbers honest.
// Pure functions only, so they can be tested without the app.

const num = (v) => (Number.isFinite(+v) ? +v : 0);
const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const kcal = (f) => 4 * num(f.protein) + 4 * num(f.carbs) + 9 * num(f.fat);

// What's left of today's targets.
export function macrosLeft(foods, targets) {
  const sum = (k) => (foods || []).reduce((a, f) => a + num(f[k]), 0);
  const have = { calories: sum("calories"), protein: sum("protein"), carbs: sum("carbs"), fat: sum("fat") };
  const want = { calories: num(targets.calories), protein: num(targets.protein), carbs: num(targets.carbs), fat: num(targets.fat) };
  const left = {}; for (const k of Object.keys(have)) left[k] = Math.round(want[k] - have[k]);
  return { have, want, left };
}

// Things in today's log that look wrong. Each finding says what to do about it.
export function checkDay(foods = [], opts = {}) {
  const out = [];
  const seen = new Map();
  for (const f of foods) {
    const cal = num(f.calories);
    const name = f.name || "A food";
    const key = `${f.meal}|${norm(f.name)}|${Math.round(cal)}`;
    if (seen.has(key)) {
      const first = seen.get(key);
      const gap = Math.abs(num(f.u) - num(first.u));
      if (!f.u || !first.u || gap < 20 * 60 * 1000) out.push({ type: "duplicate", id: f.id, name, text: `${name} is in your ${String(f.meal || "").toLowerCase() || "log"} twice with the same numbers.`, fix: "remove" });
    } else seen.set(key, f);
    if (cal <= 0 && (num(f.protein) || num(f.carbs) || num(f.fat))) out.push({ type: "zero", id: f.id, name, text: `${name} has macros but no calories.`, fix: "none" });
    else if (cal > 2000) out.push({ type: "huge", id: f.id, name, text: `${name} is ${Math.round(cal).toLocaleString()} calories in one entry. Is that right?`, fix: "remove" });
    else if (cal >= 150 && kcal(f) > 0 && Math.abs(kcal(f) - cal) / cal > 0.4) out.push({ type: "mismatch", id: f.id, name, text: `${name}: the protein, carbs and fat add up to about ${Math.round(kcal(f))} calories, but it's logged as ${Math.round(cal)}.`, fix: "none" });
    else if (cal >= 250 && !num(f.protein) && !num(f.carbs) && !num(f.fat)) out.push({ type: "nomacros", id: f.id, name, text: `${name} has calories but no protein, carbs or fat, so your macros are undercounted.`, fix: "none" });
  }
  if (opts.weightAgeDays != null && opts.weightAgeDays > 10) out.push({ type: "weight", text: `Your last weigh-in was ${opts.weightAgeDays} days ago. Your targets use ${opts.weight || "your"} lb.`, fix: "weigh" });
  return out;
}

// Days since the newest weigh-in (or null).
export function weightInfo(days = {}, profile = {}, todayKey) {
  const keys = Object.keys(days).filter((k) => num(days[k]?.weight) > 0).sort();
  if (!keys.length) return { weight: num(profile.weight) || null, ageDays: null, date: null };
  const k = keys[keys.length - 1];
  const age = Math.max(0, Math.round((Date.parse(todayKey + "T12:00:00") - Date.parse(k + "T12:00:00")) / 864e5));
  return { weight: num(days[k].weight), ageDays: age, date: k };
}

// What the agent knows about you, in plain lines. Missing items come back as questions.
export function knowledge(profile = {}, labs = [], winfo = {}) {
  const p = profile || {};
  const rows = [];
  rows.push(["Weight", winfo.weight ? `${winfo.weight} lb${winfo.ageDays != null ? ` (${winfo.ageDays === 0 ? "today" : `${winfo.ageDays} days ago`})` : ""}` : null]);
  rows.push(["Goal weight", p.goalWeight ? `${p.goalWeight} lb` : null]);
  rows.push(["Height", p.heightIn ? `${Math.floor(p.heightIn / 12)}'${Math.round(p.heightIn % 12)}"` : null]);
  rows.push(["Age", p.age ? String(p.age) : null]);
  rows.push(["Activity level", p.activity || null]);
  rows.push(["Water goal", p.waterOz ? `${p.waterOz} oz` : null]);
  rows.push(["Lab results", (labs || []).length ? `${labs.length} on file` : null]);
  return rows.map(([label, value]) => ({ label, value, missing: !value }));
}
