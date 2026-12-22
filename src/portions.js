// For people who don't weigh their food: a typical serving for a food, by its name.
// These are rough on purpose (a palm of chicken, a cup of rice). A scale is more exact, and the app says so.
const RULES = [
  [/bacon/, "slice", 8],
  [/chicken|turkey|beef|steak|pork|ham\b|lamb|salmon|tuna|cod|tilapia|fish|shrimp|sausage|meatball|burger|patty/, "palm-size serving (3 oz)", 85],
  [/\begg/, "egg", 50],
  [/cheese/, "slice or small handful (1 oz)", 28],
  [/yogurt|cottage/, "cup", 227],
  [/milk|juice|soda|cola|lemonade|smoothie|drink|coffee|tea\b/, "cup (8 oz)", 240],
  [/rice|pasta|noodle|quinoa|couscous|oat|cereal|grits|beans|lentil|chickpea/, "cup cooked", 150],
  [/bread|toast|bagel|bun\b|roll\b|tortilla|wrap|pita/, "slice or piece", 40],
  [/oil|butter|mayo|dressing|sauce|syrup|jam|jelly|honey|peanut butter/, "tablespoon", 15],
  [/chip|cracker|pretzel|popcorn|puffs|crisps/, "handful (1 oz)", 28],
  [/cookie|brownie|donut|doughnut|cake|muffin|pastry|pie\b|candy|chocolate|bar\b/, "piece", 50],
  [/ice cream|frozen yogurt|pudding/, "half cup", 100],
  [/pizza/, "slice", 110],
  [/fries|potato|sweet potato/, "medium serving", 120],
  [/broccoli|spinach|salad|greens|lettuce|carrot|pepper|onion|tomato|cucumber|cauliflower|beans, green|vegetable|veggie/, "cup", 90],
  [/apple|banana|orange|pear|peach|plum|fruit|berries|grapes|melon|mango|pineapple/, "cup or one piece", 150],
  [/nuts|almond|peanut|cashew|walnut|pecan|seeds/, "small handful (1 oz)", 28],
];

export function typicalServing(name) {
  const t = String(name || "").toLowerCase();
  for (const [re, label, g] of RULES) if (re.test(t)) return { label, g, general: true };
  return { label: "typical serving (about 3.5 oz)", g: 100, general: true };
}

export const measureOf = (profile) => (profile?.measure === "serving" ? "serving" : "weigh");
export const plural = (label) => (/[()]|\bor\b/.test(label) || /s$/.test(label) ? label : `${label}s`);
