import Link from "next/link";
import { ProofForm, type Choice } from "@/components/client";
import { db } from "@/lib/db";
import { openDebts, proofsOf, signOf, standings } from "@/lib/game";
import { requireUser } from "@/lib/session";
import { SIGNS } from "@/lib/signs";
import { dayOf } from "@/lib/time";

export default async function NewProof() {
  const me = await requireUser(), d = await db(), now = new Date(), day = dayOf(now);
  const my = (await standings(d, now)).find((s) => s.user.id === me.id)!;
  const [sign, recent, debts] = await Promise.all([signOf(d, day), proofsOf(d, me.id, 30), openDebts(d)]);
  const s = SIGNS[sign];
  const choices: Choice[] = [
    ...my.goals.map(({ goal, valid }) => {
      const today = recent.some((p) => p.goal_id === goal.id && p.day === day && p.status !== "invalid" && !p.archived);
      return { value: `goal:${goal.id}`, label: goal.title, weight: goal.kind === "weight", disabled: today, sub: today ? "heute erledigt" : `${valid} von ${goal.per_week} diese Woche` };
    }),
    ...debts.filter((b) => b.user_id === me.id).map((b) => ({ value: `debt:${b.id}`, label: b.text, weight: false, disabled: b.waiting, sub: b.waiting ? "wird gerichtet" : "Einsatz einlösen" })),
  ];
  return (
    <>
      <header className="top"><h1>Beweis</h1></header>
      <section className="platform slim"><div className="sign"><span>{s.emoji}</span><p>Muss aufs Foto<b>{s.name}</b></p></div></section>
      {choices.length ? <ProofForm key={day} day={day} emoji={s.emoji} choices={choices} />
        : <section className="empty"><h2>Noch kein Ziel</h2><p>Ohne Ziel gibt es nichts zu beweisen.</p><Link className="btn" href="/ich#ziele">Ziel setzen</Link></section>}
    </>
  );
}
