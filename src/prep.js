// Meal prep: a batch of ingredients split into servings, with a count of how many are left.
const num = (v) => (Number.isFinite(+v) ? +v : 0);
const r1 = (v) => Math.round(v * 10) / 10;

export function totals(ingredients = []) {
  const s = (k) => ingredients.reduce((a, i) => a + num(i[k]), 0);
  return { calories: Math.round(s("calories")), protein: r1(s("protein")), carbs: r1(s("carbs")), fat: r1(s("fat")) };
}

export function perServing(ingredients = [], servings = 1) {
  const n = Math.max(1, Math.round(num(servings)) || 1), t = totals(ingredients);
  return { calories: Math.round(t.calories / n), protein: r1(t.protein / n), carbs: r1(t.carbs / n), fat: r1(t.fat / n) };
}

export const servingsLeft = (p) => Math.max(0, Math.round(num(p.servings)) - Math.round(num(p.eaten)));

// One serving as a food you can log. prepId lets the app count it down when the meal is logged.
export function servingItem(p) {
  const s = perServing(p.ingredients, p.servings);
  return { name: `${p.name} (1 serving)`, calories: s.calories, protein: s.protein, carbs: s.carbs, fat: s.fat, prepId: p.id };
}

// Count down servings for every logged food that came from a prep.
export function countEaten(preps = [], foods = [], now = Date.now()) {
  const used = {};
  for (const f of foods) if (f.prepId) used[f.prepId] = (used[f.prepId] || 0) + 1;
  if (!Object.keys(used).length) return preps;
  return preps.map((p) => used[p.id] ? { ...p, eaten: Math.min(Math.round(num(p.servings)), Math.round(num(p.eaten)) + used[p.id]), u: now } : p);
}

// A saved recipe becomes the starting ingredient list for a new batch.
export function fromRecipe(recipe) {
  return { name: recipe.name || "", servings: Math.max(1, Math.round(num(recipe.servings)) || 4), ingredients: (recipe.items || []).map((i) => ({ ...i })) };
}

// Servings made across all batches you've planned (a running count).
export const madeCount = (preps = []) => preps.reduce((a, p) => a + Math.round(num(p.servings)), 0);
