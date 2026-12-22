import Link from "next/link";
import { InviteLink } from "@/components/client";
import { Plate, PostCard, ProofCard, WeekLamps } from "@/components/ui";
import { db } from "@/lib/db";
import { getCrew, nudgedBy, nudgeTexts, openDebts, queueFor, recentEvents, recentProofs, signOf, stakeOf, standings } from "@/lib/game";
import { recentPosts } from "@/lib/posts";
import { requireUser } from "@/lib/session";
import { SIGNS } from "@/lib/signs";
import { ago, dayOf } from "@/lib/time";

export default async function Feed({ searchParams }: { searchParams: Promise<{ n?: string; f?: string }> }) {
  const me = await requireUser(), d = await db(), now = new Date();
  const search = await searchParams;
  const n = Math.min(500, Math.max(20, Number(search.n) || 20));
  const only = search.f === "beweise" || search.f === "spass" ? search.f : "";
  const all = await standings(d, now);
  const [crew, sign, proofs, events, queue, stake, debts, nudgers, texts, posts] = await Promise.all([
    getCrew(d), signOf(d, dayOf(now)), only === "spass" ? [] : recentProofs(d, n + 1), only ? [] : recentEvents(d, n + 1), queueFor(d, me.id), stakeOf(d, me.id, now), openDebts(d), nudgedBy(d, me.id, now), nudgeTexts(d, me.id, now), only === "beweise" ? [] : recentPosts(d, n + 1)]);
  const my = all.find((s) => s.user.id === me.id)!;
  const s = SIGNS[sign];
  const feed = [...proofs.map((p) => ({ at: p.created_at, p, e: null, f: null })), ...events.map((e) => ({ at: new Date(e.created_at), p: null, e, f: null })),
    ...posts.map((f) => ({ at: f.created_at, p: null, e: null, f }))]
    .sort((a, b) => +b.at - +a.at);
  const myDebts = debts.filter((b) => b.user_id === me.id && !b.waiting);
  const waiting = queue.length;
  return (
    <>
      <header className="top"><h1>{crew.name}</h1><Link href="/regeln">Regeln</Link></header>

      <section className="platform">
        <div className="sign"><span>{s.emoji}</span><p>Zeichen des Tages<b>{s.name}</b></p></div>
        {my.goals.length > 0 ? <div className="mine">
          <WeekLamps s={my} />
          <p>{my.full ? "Woche geschafft." : `${my.done} von ${my.target} diese Woche${my.pending ? `, ${my.pending} beim Richten` : ""}`}</p>
        </div> : <p className="mine">Setz dir ein Ziel, dann leuchten hier deine Lampen.</p>}
        <Link className="btn big inverse" href={my.goals.length ? "/beweis" : "/ich#ziele"}>{my.goals.length ? "Beweis liefern" : "Ziel setzen"}</Link>
      </section>

      {nudgers && !my.full && <Link className="call nudge" href="/beweis"><b>👉 {nudgers} {nudgers.includes(" und ") ? "stupsen" : "stupst"} dich an</b></Link>}
      {texts.filter((t) => (t.kind === "vote" ? waiting > 0 : !my.full)).map((t, i) => <p key={i} className="bubble"><b>{t.name}</b> {t.text}</p>)}
      {waiting > 0 && <Link className="call" href="/richten"><span className="lamps"><i /><i /><i /></span><b>{waiting === 1 ? "1 Beweis wartet" : `${waiting} Beweise warten`} auf dein Urteil</b></Link>}
      {myDebts.map((b) => <Link key={b.id} className="call debt" href="/beweis"><b>Du schuldest: {b.text}</b><span>Einlösen</span></Link>)}
      {!stake.current && <Link className="call" href="/einsaetze"><b>Wähle deinen Einsatz für verpasste Wochen</b><span>Zur Liste</span></Link>}
      {all.length === 1 && <section className="card"><p>Noch richtet hier niemand. Hol deine Freunde dazu.</p><InviteLink code={crew.invite_code} crew={crew.name} /></section>}

      {all.length > 1 && <section className="crewstrip" aria-label="Diese Woche">
        {all.map((x) => <Link key={x.user.id} href={`/p/${x.user.id}`}><Plate id={x.user.id} name={x.user.name} color={x.user.color} size={52} /><b>{x.user.name}</b><small>{x.paused ? "Pause" : x.target ? `${x.done}/${x.target}` : "kein Ziel"}</small></Link>)}
      </section>}

      <section className="feed" aria-label="Feed">
        <div className="feedbar">
          <div className="tabs three">{([["", "Alles"], ["beweise", "Beweise"], ["spass", "Spaß"]] as const).map(([k, label]) =>
            <Link key={k} href={k ? `/?f=${k}` : "/"} scroll={false} aria-current={only === k ? "page" : undefined}>{label}</Link>)}</div>
          <Link className="btn small postbtn" href="/posten">Posten</Link>
        </div>
        {feed.length === 0 && <p className="hint">{only === "spass" ? "Noch keine Spaß-Posts. Mach den Anfang." : "Noch keine Beweise."}</p>}
        {feed.slice(0, n).map(({ p, e, f }) => f ? <PostCard key={`f${f.id}`} p={f} me={me} /> : p
          ? <ProofCard key={`p${p.id}`} p={p} me={me.id} />
          : <p key={`e${e!.id}`} className={`event ${e!.kind}`}><Plate id={e!.user_id} name={e!.name} color={e!.color} size={26} /><span><b>{e!.name}</b> {e!.text} <small>{ago(new Date(e!.created_at))}</small></span></p>)}
        {feed.length > n && n < 500 && <Link className="btn ghost" scroll={false} href={`/?n=${n + 30}${only && `&f=${only}`}`}>Ältere zeigen</Link>}
      </section>
    </>
  );
}
