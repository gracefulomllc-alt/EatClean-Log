import { macrosLeft, checkDay, weightInfo, knowledge, topFoods, taste, recipePrompt } from "../src/agent.js";
let bad = 0; const t = (c, m) => { if (!c) { bad++; console.log("FAIL", m); } };
const foods = [
  { id: "a", meal: "Lunch", name: "Chicken bowl", calories: 600, protein: 50, carbs: 50, fat: 20, u: 1000 },
  { id: "b", meal: "Lunch", name: "Chicken  Bowl", calories: 600, protein: 50, carbs: 50, fat: 20, u: 2000 },
  { id: "c", meal: "Dinner", name: "Mystery", calories: 500, protein: 5, carbs: 5, fat: 5, u: 3000 },
  { id: "d", meal: "Snack", name: "Bar", calories: 300, protein: 0, carbs: 0, fat: 0, u: 4000 },
  { id: "e", meal: "Snack", name: "Huge", calories: 2500, protein: 100, carbs: 100, fat: 100, u: 5000 },
  { id: "f", meal: "Dinner", name: "Chicken bowl", calories: 600, protein: 50, carbs: 50, fat: 20, u: 6000 },
];
const r = checkDay(foods);
t(r.some((x) => x.type === "duplicate" && x.id === "b"), "flags duplicate");
t(!r.some((x) => x.type === "duplicate" && x.id === "f"), "same food at another meal is fine");
t(r.some((x) => x.type === "mismatch" && x.id === "c"), "flags macros that don't add up");
t(!r.some((x) => x.id === "a"), "good entry is not flagged");
t(r.some((x) => x.type === "huge" && x.id === "e"), "flags huge entry");
t(r.some((x) => x.type === "nomacros" && x.id === "d"), "flags calories without macros");
t(checkDay([{ id: "x", meal: "Lunch", name: "Same", calories: 300, protein: 20, carbs: 30, fat: 10, u: 1 }, { id: "y", meal: "Lunch", name: "Same", calories: 300, protein: 20, carbs: 30, fat: 10, u: 1 + 3 * 3600e3 }]).length === 0, "same item hours apart is not a duplicate");
t(checkDay([], { weightAgeDays: 14, weight: 200 }).some((x) => x.type === "weight"), "stale weight");
t(checkDay([], { weightAgeDays: 3 }).length === 0, "fresh weight ok");
const m = macrosLeft(foods.slice(0, 1), { calories: 2000, protein: 180, carbs: 200, fat: 60 });
t(m.left.calories === 1400 && m.left.protein === 130 && m.left.fat === 40, "macros left");
const w = weightInfo({ "2026-11-10": { weight: "201" }, "2026-11-20": { weight: "199.5" }, "2026-11-21": { weight: "" } }, { weight: 205 }, "2026-11-23");
t(w.weight === 199.5 && w.ageDays === 3, "newest weigh-in");
t(weightInfo({}, { weight: 205 }, "2026-11-23").weight === 205, "falls back to profile weight");
const k = knowledge({ weight: 200, age: 30, heightIn: 70 }, [], w);
t(k.find((x) => x.label === "Goal weight").missing && !k.find((x) => x.label === "Age").missing, "knowledge flags missing items");
t(k.find((x) => x.label === "Height").value === "5'10\"", "height format");
const days = {
  "2026-11-20": { foods: [{ name: "Chicken bowl (Chipotle)" }, { name: "Greek yogurt" }, { name: "Protein shake" }] },
  "2026-11-21": { foods: [{ name: "chicken bowl" }, { name: "Greek yogurt" }, { name: "Oatmeal" }] },
  "2026-11-22": { foods: [{ name: "Chicken Bowl" }, { name: "Greek yogurt 200g" }] },
  "2026-08-01": { foods: [{ name: "Old pizza" }, { name: "Old pizza" }, { name: "Old pizza" }, { name: "Old pizza" }] },
};
const top = topFoods(days, { todayKey: "2026-11-23" });
t(top[0].key === "chicken bowl" && top[0].count === 3, "counts the same food across spellings");
t(top.some((x) => x.key === "greek yogurt" && x.count === 3), "amounts and brackets ignored");
t(!top.some((x) => x.key === "oatmeal"), "one-off foods are not a favourite");
t(!top.some((x) => /pizza/.test(x.key)), "old history is ignored");
const tt = taste({ likes: ["Salmon"], avoidFoods: ["Greek yogurt"] }, top);
t(tt.likes[0].name === "Salmon" && !tt.likes[0].auto, "typed likes come first");
t(tt.likes.some((x) => /chicken/i.test(x.name) && x.auto), "logged favourites are included");
t(!tt.likes.some((x) => /yogurt/i.test(x.name)), "avoided foods are removed");
const pr = recipePrompt({ meal: "Dinner", calories: 700, protein: 55, likes: ["Chicken bowl", "Salmon"], avoid: ["Greek yogurt"], already: ["Salmon rice"] });
t(/700 calories/.test(pr) && /55g protein/.test(pr) && /Chicken bowl, Salmon/.test(pr) && /Never use: Greek yogurt/.test(pr) && /different from: Salmon rice/.test(pr), "recipe prompt carries the goals and tastes");
t(/ONLY JSON/.test(pr), "asks for JSON");
console.log(bad ? `${bad} failed` : "agent: all passed"); process.exit(bad ? 1 : 0);
