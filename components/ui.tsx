import { cache } from "react";
import Link from "next/link";
import { db } from "@/lib/db";
import { avatarVersions, REACTIONS, type Proof, type Standing, type User } from "@/lib/game";
import type { Post } from "@/lib/posts";
import { SIGNS } from "@/lib/signs";
import { ago, kg } from "@/lib/time";
import { comment, commentPost, removePost, removeProof } from "@/app/actions";
import { ActionForm, Carousel, Nudge, Reactions, VoteForm } from "./client";

const versions = cache(async () => avatarVersions(await db()));

/** Jede Person ist eine Hantelscheibe in ihrer Farbe, auf Wunsch mit eigenem Bild. */
export async function Plate({ id, name, color, size = 40 }: { id: number; name: string; color: number; size?: number }) {
  const v = (await versions()).get(id);
  const box = { width: size, height: size };
  if (v) return <span className={`plate pic c${color}`} style={{ ...box, padding: Math.max(2, Math.round(size / 18)) }} aria-hidden><img src={`/bild/${id}?v=${v}`} alt="" /></span>;
  return <span className={`plate c${color}`} style={{ ...box, fontSize: size * 0.36 }} aria-hidden>{[...name].slice(0, 2).join("")}</span>;
}

/** Eine Lampe pro geplantem Beweis dieser Woche. */
export function WeekLamps({ s }: { s: Standing }) {
  return (
    <span className="weeklamps">
      {s.goals.filter((g) => g.counts).map(({ goal, valid, pending }) => (
        <span key={goal.id} role="img" aria-label={`${goal.title}: ${valid} von ${goal.per_week} gültig, ${pending} offen`}>
          {Array.from({ length: goal.per_week }, (_, i) => <i key={i} className={i < valid ? "on" : i < valid + pending ? "wait" : ""} />)}
        </span>
      ))}
    </span>
  );
}

export const verdictText = (p: Proof) => p.status === "valid" ? "Gültig" : p.status === "invalid" ? "Ungültig"
  : p.missing.length ? `Noch ${p.missing.length} ${p.missing.length === 1 ? "Stimme" : "Stimmen"}` : "Noch offen";
/** Eine Lampe pro Person, die abstimmen muss. */
export function Lamps({ p }: { p: Proof }) {
  return <span className="lamps" aria-hidden>{p.votes.map((v) => <i key={v.user_id} className={v.ok ? "white" : "red"} />)}{p.missing.map((m) => <i key={m} />)}</span>;
}
export function Verdict({ p }: { p: Proof }) {
  return (
    <div className={`verdict ${p.status}`}>
      <Lamps p={p} />
      <b>{verdictText(p)}</b>
      {p.missing.length > 0 && <p>Es {p.missing.length === 1 ? "fehlt" : "fehlen"}: {p.missing.join(", ")}</p>}
    </div>
  );
}

export function ProofCard({ p, me, full }: { p: Proof; me: number; full?: boolean }) {
  const mine = p.votes.find((v) => v.user_id === me);
  const shown = full ? p.comments : p.comments.slice(-2);
  const sign = SIGNS[p.sign];
  return (
    <article className="proof">
      <header>
        <Link href={`/p/${p.user_id}`}><Plate id={p.user_id} name={p.name} color={p.color} /></Link>
        <div>
          <Link href={`/p/${p.user_id}`}><b>{p.name}</b></Link>
          <small>{p.debt ? "Einsatz: " : ""}{p.title}, {ago(p.created_at)}</small>
        </div>
        {p.weight != null && <div className="weight"><b>{kg(p.weight)}</b>{p.delta != null && <small>{p.delta > 0 ? "+" : ""}{kg(p.delta)}</small>}</div>}
      </header>
      <div className="stage">
        <Carousel src={`/foto/${p.id}`} href={`/b/${p.id}`} count={p.photos} alt={`Beweisfoto von ${p.name}: ${p.title}`} />
        <span className="want" title={sign.name}>Gefragt: {sign.emoji}</span>
        <Verdict p={p} />
        {p.status === "pending" && p.user_id !== me && <VoteForm key={`${p.id}-${mine?.ok}`} id={p.id} mine={mine?.ok} />}
      </div>
      {p.user_id === me && p.missing.length > 0 && <div className="nudge-missing"><Nudge proof={p.id} /></div>}
      <div className="under">
        {p.note && <p className="note">{p.note}</p>}
        {p.votes.filter((v) => !v.ok).map((v) => <p key={v.user_id} className="reason"><b>Rot von {v.name}:</b> {v.reason}</p>)}
        <Reactions id={p.id} all={p.reactions} me={me} emojis={REACTIONS} />
        {!full && p.comments.length > 2 && <Link className="more" href={`/b/${p.id}`}>Alle {p.comments.length} Kommentare</Link>}
        {shown.map((c) => <p key={c.id} className="comment"><b>{c.name}</b> {c.text}</p>)}
        <ActionForm action={comment} submit="Senden" className="inline" tone="ghost">
          <input type="hidden" name="id" value={p.id} />
          <input name="text" required maxLength={300} placeholder="Kommentieren" aria-label="Kommentar" autoComplete="off" />
        </ActionForm>
        {full && p.user_id === me && p.status === "pending" &&
          <ActionForm action={removeProof} submit="Beweis zurückziehen" tone="ghost" confirm="Beweis und Foto endgültig löschen?"><input type="hidden" name="id" value={p.id} /></ActionForm>}
      </div>
    </article>
  );
}

export function PostCard({ p, me, full }: { p: Post; me: User; full?: boolean }) {
  const shown = full ? p.comments : p.comments.slice(-2);
  const own = p.user_id === me.id;
  return (
    <article className="proof post">
      <header>
        <Link href={`/p/${p.user_id}`}><Plate id={p.user_id} name={p.name} color={p.color} /></Link>
        <div>
          <Link href={`/p/${p.user_id}`}><b>{p.name}</b></Link>
          <small><Link href={`/post/${p.id}`}>Nur zum Spaß, {ago(p.created_at)}</Link></small>
        </div>
        {(own || me.is_admin) && <ActionForm action={removePost} submit="Löschen" tone="ghost small" confirm={own ? "Deinen Post endgültig löschen?" : `Den Post von ${p.name} endgültig löschen? Das steht dann im Feed.`}><input type="hidden" name="id" value={p.id} /></ActionForm>}
      </header>
      {p.text && <p className="post-text">{p.text}</p>}
      {p.photos > 0 && <div className="stage"><Carousel src={`/postfoto/${p.id}`} href={`/post/${p.id}`} count={p.photos} alt={`Foto von ${p.name}`} /></div>}
      <div className="under">
        <Reactions post id={p.id} all={p.reactions} me={me.id} emojis={REACTIONS} />
        {!full && p.comments.length > 2 && <Link className="more" href={`/post/${p.id}`}>Alle {p.comments.length} Kommentare</Link>}
        {shown.map((c) => <p key={c.id} className="comment"><b>{c.name}</b> {c.text}</p>)}
        <ActionForm action={commentPost} submit="Senden" className="inline" tone="ghost">
          <input type="hidden" name="id" value={p.id} />
          <input name="text" required maxLength={300} placeholder="Kommentieren" aria-label="Kommentar" autoComplete="off" />
        </ActionForm>
      </div>
    </article>
  );
}
