// Packaged snacks, straight off the labels (Open Food Facts and store listings). m = [calories, protein, carbs, fat] per 100 g,
// s = what one serving on the package weighs. Only items checked against a label are listed here; the live search covers the rest.
const F = (n, per, s) => ({ n, m: per, s: { label: s[0], g: s[1] } });
const fromServing = (g, cal, p, c, f) => [cal, p, c, f].map((v) => Math.round((v * 1000) / g) / 10);

export const SNACKS = [
  F("Little Debbie Honey Bun, iced (4 oz pastry)", fromServing(114, 480, 5, 60, 24), ["pastry (114 g)", 114]),
  F("Little Debbie Oatmeal Creme Pie", fromServing(38, 170, 1, 26, 7), ["pie (38 g)", 38]),
  F("Little Debbie Swiss Rolls (2 cakes)", fromServing(63, 280, 1, 40, 12), ["2 cakes (63 g)", 63]),
  // Homemade miso soup (tofu, eggs, spinach), from the user's own pot breakdown: about 102 cal and 10 g protein per cup (240 g).
  // Carbs and fat were not in the breakdown, so they are filled in to match the calories (about 4 g carbs, 5 g fat per cup).
  F("Homemade miso soup, 1 cup", fromServing(240, 102, 10, 4, 5), ["cup (240 g)", 240]),
  F("Homemade miso soup, full bowl (1/4 of the pot)", fromServing(816, 342, 34, 14, 17), ["bowl (816 g)", 816]),
];
