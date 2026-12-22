import Link from "next/link";
import { InviteLink } from "@/components/client";
import { Lamps, ProofCard, verdictText } from "@/components/ui";
import { db } from "@/lib/db";
import { expire, getCrew, judgedBy, members, queueFor } from "@/lib/game";
import { JUDGE_MAX, JUDGE_POINTS } from "@/lib/rules";
import { requireUser } from "@/lib/session";

export default async function Judge() {
  const me = await requireUser(), d = await db();
  await expire(d);
  const [queue, all, judged, crew] = await Promise.all([queueFor(d, me.id), members(d), judgedBy(d, me.id), getCrew(d)]);
  const alone = all.length === 1;
  return (
    <>
      <header className="top"><h1>Richten</h1>{queue.length > 0 && <span>noch {queue.length}</span>}</header>
      {queue[0]
        ? <><p className="lead">Stimmt das Handzeichen? Sieht man, was behauptet wird?</p><ProofCard key={queue[0].id} p={queue[0]} me={me.id} full /></>
        : <section className="empty">
          <h2>{alone ? "Noch niemand da" : judged.length ? "Alles gerichtet" : "Noch nichts zu richten"}</h2>
          <p>{alone ? "Hier prüfst du die Fotos deiner Freunde. Dafür müssen sie erst dabei sein."
            : `Sobald jemand ein Beweisfoto hochlädt, erscheint es hier. Jedes Urteil bringt dir ${JUDGE_POINTS} Punkte, höchstens ${JUDGE_MAX} pro Woche.`}</p>
          {alone ? <InviteLink code={crew.invite_code} crew={crew.name} /> : <Link className="btn" href="/">Zum Feed</Link>}</section>}
      {judged.length > 0 && <section><h2>Deine letzten Urteile</h2>
        <ul className="rows judged">{judged.map((p) => <li key={p.id}>
          <Link href={`/b/${p.id}`}><img src={`/foto/${p.id}`} alt={`Beweis von ${p.name}`} loading="lazy" /></Link>
          <span><b>{p.name}, {p.title}</b><small>Du: {p.votes.find((v) => v.user_id === me.id)?.ok ? "Gültig" : "Ungültig"}. {p.status === "pending" ? p.missing.length ? `Es ${p.missing.length === 1 ? "fehlt" : "fehlen"} noch ${p.missing.join(", ")}` : verdictText(p) : `Ergebnis: ${verdictText(p)}`}</small></span>
          <Lamps p={p} /></li>)}</ul></section>}
    </>
  );
}
