import Link from "next/link";
import { Nudge } from "@/components/client";
import { Plate, WeekLamps } from "@/components/ui";
import { db } from "@/lib/db";
import { openDebts, potOf, standings, type Standing } from "@/lib/game";
import { pace } from "@/lib/rules";
import { requireUser } from "@/lib/session";
import { addDays, dayOf, weekLabel, weekOf } from "@/lib/time";

function state(s: Standing, left: number) {
  if (s.full) return "geschafft";
  if (s.paused) return "macht Pause";
  if (!s.target) return "kein Ziel";
  const p = s.warmup ? "ok" : pace(s.goals, left);
  return p === "lost" ? "nicht mehr zu schaffen" : p === "tight" ? "wird eng" : s.warmup ? "Einstiegswoche" : "im Plan";
}

export default async function Table({ searchParams }: { searchParams: Promise<{ von?: string }> }) {
  const me = await requireUser(), d = await db(), now = new Date();
  const all = (await searchParams).von === "gesamt";
  const list = await standings(d, now);
  const [debts, pot] = await Promise.all([openDebts(d), potOf(d)]);
  const paid = pot.reduce((s, p) => s + p.paid, 0), owed = pot.reduce((s, p) => s + p.open, 0);
  const today = dayOf(now), week = weekOf(today);
  const left = (Date.parse(addDays(week, 7)) - Date.parse(today)) / 864e5;
  const pts = (s: Standing) => (all ? s.total : s.week);
  const sorted = [...list].sort((a, b) => pts(b) - pts(a) || a.user.name.localeCompare(b.user.name));
  return (
    <>
      <header className="top"><h1>Tabelle</h1></header>
      <div className="tabs"><Link href="/tabelle" aria-current={!all ? "page" : undefined}>Diese Woche</Link><Link href="/tabelle?von=gesamt" aria-current={all ? "page" : undefined}>Gesamt</Link></div>
      <p className="lead">{all ? "Alle Punkte seit dem Start." : `${weekLabel(week)}, noch ${left === 1 ? "heute" : `${left} Tage`}.`}</p>
      <ol className="board">
        {sorted.map((s) => {
          const rank = sorted.findIndex((x) => pts(x) === pts(s)) + 1;
          return (
            <li key={s.user.id} className={`${rank === 1 && pts(s) > 0 ? "first" : ""} ${s.user.id === me.id ? "me" : ""}`}>
              <Link href={`/p/${s.user.id}`}>
                <span className={`rank ${pts(s) > 0 ? `r${rank}` : ""}`}>{rank}</span><Plate id={s.user.id} name={s.user.name} color={s.user.color} size={rank === 1 && pts(s) > 0 ? 60 : 44} />
                <span className="who"><b>{s.user.name}</b><small>{all ? `${s.streak} ${s.streak === 1 ? "Woche" : "Wochen"} in Folge` : state(s, left)}{s.open ? ", Vorwoche noch offen" : ""}</small>{!all && <WeekLamps s={s} />}</span>
                <span className="pts">{pts(s)}</span>
              </Link>
              {!all && s.user.id !== me.id && s.target > 0 && !s.full && !s.paused &&
                <Nudge user={s.user.id} name={s.user.name} />}
            </li>
          );
        })}
      </ol>
      <section className="platform text pot">
        <p>Griechenland-Pott</p>
        <b className="sum">{paid} €</b>
        <p>{owed > 0 ? `Noch ${owed} € offen` : pot.length ? "Alles bezahlt" : "Noch hat niemand etwas verpasst"}</p>
        {pot.length > 0 && <ul>{pot.map((p) => <li key={p.user_id}><Plate id={p.user_id} name={p.name} color={p.color} size={32} /><b>{p.name}</b><span>{p.paid} €{p.open > 0 && <small>{p.open} € offen</small>}</span></li>)}</ul>}
      </section>
      <section>
        <h2>Offene Einsätze</h2>
        {debts.length === 0 && <p>Niemand schuldet etwas.</p>}
        <ul className="rows">{debts.map((b) => <li key={b.id}><Plate id={b.user_id} name={b.name} color={b.color} size={32} /><span><b>{b.name}</b><small>{b.text}, {b.waiting ? "Beweis wird gerichtet" : `Woche ${weekLabel(b.week)}`}</small></span></li>)}</ul>
        <Link className="btn ghost" href="/einsaetze">Alle Einsätze</Link>
      </section>
    </>
  );
}
