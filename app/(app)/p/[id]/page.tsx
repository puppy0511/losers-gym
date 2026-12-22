import Link from "next/link";
import { notFound } from "next/navigation";
import { Plate, WeekLamps } from "@/components/ui";
import { WeightLog } from "@/components/weight";
import { db } from "@/lib/db";
import { historyOf, proofsOf, stakeOf, standings, weightLog } from "@/lib/game";
import { requireUser } from "@/lib/session";
import { dayLabel, kg, weekLabel } from "@/lib/time";

const WEEK = { done: "geschafft", joker: "Joker", pause: "Pause", missed: "verpasst", warmup: "Einstieg", none: "kein Ziel" };

export default async function Profile({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const id = Number((await params).id), d = await db();
  const s = (await standings(d)).find((x) => x.user.id === id);
  if (!s) notFound();
  const goals = s.goals.map((g) => g.goal);
  const [history, proofs, stake, weights] = await Promise.all([historyOf(d, id), proofsOf(d, id, 30), stakeOf(d, id), weightLog(d, id)]);
  return (
    <>
      <header className="profile"><Plate id={s.user.id} name={s.user.name} color={s.user.color} size={112} /><div><h1>{s.user.name}</h1>
        <p><b>{s.total}</b> Punkte, <b>{s.streak}</b> {s.streak === 1 ? "Woche" : "Wochen"} in Folge</p></div></header>
      <section className="platform text"><p>{s.paused ? "Macht diese Woche Pause" : s.target ? `Diese Woche ${s.done} von ${s.target}` : "Hat noch kein Ziel"}</p><WeekLamps s={s} />
        {goals.map((g) => <p key={g.id}><b>{g.title}</b>, {g.per_week}x pro Woche{g.target_weight != null && `, Ziel ${kg(g.target_weight)}`}</p>)}
        <p>Einsatz: {stake.current?.text ?? "noch keiner"}</p></section>
      {weights.length > 0 && <section><h2>Gewicht</h2><WeightLog rows={weights} target={goals.find((g) => g.kind === "weight")?.target_weight} /></section>}
      {history.length > 0 && <section><h2>Letzte Wochen</h2><table><tbody>{history.map((h) => <tr key={h.week}><td>{weekLabel(h.week)}</td><td>{WEEK[h.status]}{h.total > 0 && `, ${h.done}/${h.total}`}</td><td className="num">{h.points}</td></tr>)}</tbody></table></section>}
      <section><h2>Beweise</h2>{proofs.length === 0 && <p>Noch keine.</p>}
        <div className="gallery">{proofs.map((p) => <Link key={p.id} href={`/b/${p.id}`} className={p.status}><img src={`/foto/${p.id}`} alt={`${p.title}, ${dayLabel(p.day)}`} loading="lazy" /></Link>)}</div></section>
    </>
  );
}
