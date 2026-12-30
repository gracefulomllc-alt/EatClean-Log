// Packaged snacks, straight off the labels (Open Food Facts and store listings). m = [calories, protein, carbs, fat] per 100 g,
// s = what one serving on the package weighs. Only items checked against a label are listed here; the live search covers the rest.
const F = (n, per, s) => ({ n, m: per, s: { label: s[0], g: s[1] } });
const fromServing = (g, cal, p, c, f) => [cal, p, c, f].map((v) => Math.round((v * 1000) / g) / 10);

export const SNACKS = [
  F("Little Debbie Honey Bun, iced (4 oz pastry)", fromServing(114, 480, 5, 60, 24), ["pastry (114 g)", 114]),
  F("Little Debbie Oatmeal Creme Pie", fromServing(38, 170, 1, 26, 7), ["pie (38 g)", 38]),
  F("Little Debbie Swiss Rolls (2 cakes)", fromServing(63, 280, 1, 40, 12), ["2 cakes (63 g)", 63]),
  // Homemade miso soup (tofu, eggs, mushrooms, spinach, white miso), from the user's pot breakdown: a 400 g bowl is about
  // 152 cal, 15 g protein, 4.5 g carbs, 7.5 g fat. The whole pot (about 3,600 g) works out to the same per 100 g.
  F("Homemade miso soup, bowl (400 g)", fromServing(400, 152, 15, 4.5, 7.5), ["bowl (400 g)", 400]),
  F("Homemade miso soup, 1 cup (240 g)", fromServing(400, 152, 15, 4.5, 7.5), ["cup (240 g)", 240]),
  // Just Bare chicken from the user's bag (King Soopers listing): per 3 oz (84 g) serving, about 12 servings per bag.
  F("Just Bare chicken (3 oz serving)", fromServing(84, 150, 15, 9, 5), ["serving (3 oz, 84 g)", 84]),
  // Big Mozz Super Ranch giant mozzarella sticks, per stick (48 g), about 7 sticks per 13.44 oz box (retailer listings of the label).
  F("Big Mozz Ranch Mozzarella Sticks (1 stick)", fromServing(48, 150, 7, 7, 11), ["stick (48 g)", 48]),
];
