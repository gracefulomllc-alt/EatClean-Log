import { typicalServing, measureOf, plural } from "../src/portions.js";
import { SNACKS } from "../src/snacks.js";
let ok = 0, bad = 0; const t = (c, m) => { c ? ok++ : (bad++, console.log("FAIL", m)); };
t(typicalServing("Chicken breast, cooked").g === 85 && /palm/.test(typicalServing("Chicken breast, cooked").label), "chicken is a palm-size 3 oz");
t(typicalServing("White rice, cooked").g === 150, "rice by the cup");
t(typicalServing("Mystery food").g === 100 && typicalServing("Mystery food").general, "unknown food gets a plain default");
t(typicalServing("Bacon, cooked").g === 8, "bacon is a slice, not the meat rule");
t(measureOf({ measure: "serving" }) === "serving" && measureOf({}) === "weigh" && measureOf(null) === "weigh", "measure defaults to weighing");
t(plural("cup") === "cups" && plural("pastry (114 g)") === "pastry (114 g)" && plural("slice or piece") === "slice or piece", "plural labels");
const hb = SNACKS[0];
t(Math.round(hb.m[0] * 1.14) === 480 && Math.round(hb.m[1] * 1.14) === 5 && Math.round(hb.m[2] * 1.14) === 60 && Math.round(hb.m[3] * 1.14) === 24, "honey bun is 480 / 5p / 60c / 24f per pastry");
const oc = SNACKS[1]; t(Math.round(oc.m[0] * 0.38) === 170 && Math.round(oc.m[3] * 0.38) === 7, "oatmeal creme pie is 170 cal, 7 fat");
const sw = SNACKS[2]; t(Math.round(sw.m[0] * 0.63) === 280 && Math.round(sw.m[2] * 0.63) === 40, "swiss rolls 2 cakes are 280 cal, 40 carbs");
console.log(`${ok} ok ${bad} bad`); process.exit(bad ? 1 : 0);

// Homemade miso soup matches the pot breakdown: a 400 g bowl is about 152 cal and 15 g protein
{
  const { SNACKS } = await import("../src/snacks.js");
  const bowl = SNACKS.find((f) => f.n === "Homemade miso soup, bowl (400 g)");
  const cup = SNACKS.find((f) => f.n.startsWith("Homemade miso soup, 1 cup"));
  const cal = (f) => Math.round((f.m[0] * f.s.g) / 100);
  const pro = (f) => Math.round((f.m[1] * f.s.g) / 100);
  if (!bowl || !cup || cal(bowl) !== 152 || pro(bowl) !== 15 || cal(cup) !== 91) throw new Error("miso soup entries wrong");
  console.log("ok miso soup");
}

{
  const { SNACKS } = await import("../src/snacks.js");
  const c = SNACKS.find((f) => f.n.startsWith("Just Bare chicken"));
  if (!c || Math.round((c.m[0] * c.s.g) / 100) !== 150 || Math.round((c.m[1] * c.s.g) / 100) !== 15) throw new Error("Just Bare entry wrong");
  console.log("ok just bare");
}

{
  const { SNACKS } = await import("../src/snacks.js");
  const c = SNACKS.find((f) => f.n.startsWith("Big Mozz Ranch"));
  if (!c || Math.round((c.m[0] * c.s.g * 3) / 100) !== 450 || Math.round((c.m[1] * c.s.g * 3) / 100) !== 21) throw new Error("Big Mozz entry wrong");
  console.log("ok big mozz");
}
