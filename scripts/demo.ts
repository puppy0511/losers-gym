// Füllt eine getrennte Demo-Datenbank (.data/demo). Eure echten Daten bleiben unberührt.
import { rmSync } from "node:fs";
import { createRequire } from "node:module";
import { openLocal } from "../lib/db.ts";
import * as g from "../lib/game.ts";
import { addDays, dayOf, weekOf } from "../lib/time.ts";

const sharp = createRequire(import.meta.url)("sharp");
rmSync(".data/demo", { recursive: true, force: true });
const d = await openLocal(".data/demo/pg");
const today = dayOf(new Date()), start = addDays(weekOf(today), -28);
const at = (day: string, h = 9) => new Date(Math.min(Date.now() - 60000, +new Date(`${day}T${String(h).padStart(2, "0")}:00:00Z`)));
let hue = 0;
const photo = async (label: string) => {
  hue += 47;
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="900"><rect width="800" height="900" fill="hsl(${hue % 360} 18% 38%)"/><text x="400" y="470" font-size="64" font-family="sans-serif" fill="#fff" text-anchor="middle">${label}</text></svg>`)).jpeg().toBuffer();
};
const PASS = "demo-demo";
const a = await g.createCrew(d, "LOSERS GYM", "Alex", PASS, at(start, 6));
const code = (await g.getCrew(d)).invite_code;
const [b, c, e] = [await g.joinCrew(d, code, "Mika", PASS, at(start, 6)), await g.joinCrew(d, code, "Robin", PASS, at(start, 6)), await g.joinCrew(d, code, "Toni", PASS, at(start, 6))];
const s = await g.stakes(d);
const plan = [{ u: a, kind: "gym", per: 3, days: [0, 2, 4] }, { u: b, kind: "weight", per: 2, days: [0, 3] }, { u: c, kind: "gym", per: 4, days: [0, 1, 3, 5] }, { u: e, kind: "custom", per: 3, days: [1, 3] }];
for (const [i, p] of plan.entries()) {
  await g.addGoal(d, p.u, { kind: p.kind, per_week: p.per, title: p.kind === "custom" ? "Laufen" : "", start_weight: 92, target_weight: 84 }, at(start, 7));
  await g.chooseStake(d, p.u, s[[0, 1, 0, 2][i]].id, at(start, 7));
}
let kilo = 92, last = 0, paid = false;
for (let day = start; day <= today; day = addDays(day, 1)) {
  const wd = (Date.parse(day) - Date.parse(weekOf(day))) / 864e5;
  for (const p of plan) if (p.days.includes(wd)) {
    const [goal] = await g.goalsOf(d, p.u.id);
    if (p.kind === "weight") kilo = Math.round((kilo - 0.3 - Math.random() * 0.5) * 10) / 10;
    last = await g.addProof(d, p.u, { goal: goal.id, day, photo: await photo(goal.title), weight: kilo }, at(day));
    if (day !== today) for (const j of [a, b, c, e].filter((x) => x.id !== p.u.id)) await g.vote(d, j, last, true, "", at(day, 12));
  }
  await g.settle(d, at(day, 20));
  const debt = (await g.openDebts(d)).find((x) => x.user_id === e.id);
  if (debt && !paid && day !== today) {
    paid = true;
    const id = await g.addProof(d, e, { debt: debt.id, day, photo: await photo("Überwiesen") }, at(day, 20));
    for (const j of [a, b, c]) await g.vote(d, j, id, true, "", at(day, 21));
  }
}
await g.comment(d, b, last, "Sauber.");
await g.react(d, b, last, "🔥");
await d.close();
console.log(`Demo bereit. Anmelden als Alex, Mika, Robin oder Toni, Passwort ${PASS}`);
