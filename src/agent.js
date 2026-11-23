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

// ---- what you like to eat ----
// "Chicken bowl (Chipotle)" and "chicken bowl" count as the same food.
const baseName = (s) => norm(String(s || "").replace(/\(.*?\)/g, "").replace(/\b\d+(\.\d+)?\s*(g|oz|cup|cups|tbsp|tsp|lb|ml)\b/gi, ""));

// The foods you log most, newest 60 days by default.
export function topFoods(days = {}, { n = 12, daysBack = 60, todayKey } = {}) {
  const cutoff = todayKey ? Date.parse(todayKey + "T12:00:00") - daysBack * 864e5 : 0;
  const counts = new Map();
  for (const [k, d] of Object.entries(days)) {
    if (cutoff && Date.parse(k + "T12:00:00") < cutoff) continue;
    for (const f of d?.foods || []) {
      const b = baseName(f.name);
      if (!b || b.length < 3) continue;
      const c = counts.get(b) || { name: String(f.name).replace(/\s*\(.*?\)\s*/g, " ").trim(), key: b, count: 0 };
      c.count++; counts.set(b, c);
    }
  }
  return [...counts.values()].filter((c) => c.count >= 2).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, n);
}

// Likes you typed + foods you eat a lot, minus anything you said you avoid.
export function taste(profile = {}, top = []) {
  const avoid = (profile.avoidFoods || []).map((x) => String(x).trim()).filter(Boolean);
  const avoidKeys = new Set(avoid.map(baseName));
  const typed = (profile.likes || []).map((x) => String(x).trim()).filter(Boolean);
  const seen = new Set(); const likes = [];
  for (const name of [...typed, ...top.map((t) => t.name)]) {
    const k = baseName(name);
    if (!k || seen.has(k) || avoidKeys.has(k)) continue;
    seen.add(k); likes.push({ name, auto: !typed.some((t) => baseName(t) === k) });
  }
  return { likes, avoid };
}

// What the AI is asked when you want a recipe that fits your day.
export function recipePrompt({ meal, calories, protein, carbs, fat, likes = [], avoid = [], already = [], minutes }) {
  const cal = Math.max(150, Math.round(calories)), pro = Math.max(10, Math.round(protein));
  return `Write ONE ${String(meal || "meal").toLowerCase()} recipe for one person that fits what they have left today: about ${cal} calories (stay at or under ${cal + 50}) and at least ${pro}g protein.${carbs > 0 ? ` Carbs ideally under ${Math.round(carbs)}g.` : ""}${fat > 0 ? ` Fat ideally under ${Math.round(fat)}g.` : ""}
Build it from foods they actually like and eat often: ${likes.length ? likes.slice(0, 12).join(", ") : "ordinary whole foods (chicken, eggs, rice, potatoes, vegetables, Greek yogurt, beans)"}.
${avoid.length ? `Never use: ${avoid.join(", ")}.` : ""}${already.length ? ` Make it different from: ${already.join(", ")}.` : ""}${minutes ? ` It should take no more than ${minutes} minutes.` : ""}
Use everyday grocery-store ingredients. Count the oil, sauce and cheese honestly in the macros and lean high rather than low.

Respond with ONLY JSON:
{"name":"recipe name","why":"one short line on why it fits their day","time":"e.g. 20 minutes","calories":number,"protein":number,"carbs":number,"fat":number,"ingredients":["amount and item"],"steps":["short step"]}`;
}
