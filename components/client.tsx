"use client";
import { Fragment, startTransition, useActionState, useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { addPost, addProof, dropPush, nudge, react, reactPost, savePush, setAvatar, testPush, vote, type Result } from "@/app/actions";

type Action = (prev: Result, f: FormData) => Promise<Result>;

/** Formular, das Eingaben bei einem Fehler behält. */
export function ActionForm({ action, children, submit, className, confirm: ask, tone = "" }: {
  action: Action; children?: ReactNode; submit: ReactNode; className?: string; confirm?: string; tone?: string;
}) {
  const [state, run, busy] = useActionState<Result, FormData>(action, {});
  // Nach Erfolg die Felder neu aufbauen, damit auch ihr innerer Zustand zurückgesetzt ist.
  const [round, setRound] = useState(0);
  useEffect(() => { if (state.ok !== undefined) setRound((r) => r + 1); }, [state]);
  return (
    // action={run}: schickt auch vor dem Laden des Skripts per POST, nie über die Adresszeile.
    <form action={run} className={className} onSubmit={(e) => {
      e.preventDefault();
      if (busy || (ask && !window.confirm(ask))) return;
      const data = new FormData(e.currentTarget);
      startTransition(() => run(data));
    }}>
      <Fragment key={round}>{children}</Fragment>
      <button className={`btn ${tone}`} disabled={busy}>{busy ? "Moment …" : submit}</button>
      {state.error && <p className="error" role="alert">{state.error}</p>}
      {state.ok && <p className="okay" role="status">{state.ok}</p>}
    </form>
  );
}

export function VoteForm({ id, mine }: { id: number; mine?: boolean }) {
  const [state, run, busy] = useActionState<Result, FormData>(vote, {});
  const [red, setRed] = useState(false);
  const [edit, setEdit] = useState(mine === undefined);
  const [reason, setReason] = useState("");
  const send = (ok: boolean) => {
    const f = new FormData();
    f.set("id", String(id)); f.set("ok", ok ? "1" : "0"); f.set("reason", reason);
    startTransition(() => run(f));
  };
  if (!edit) return (
    <div className="vote"><div className="done"><span>Dein Urteil: <b>{mine ? "Gültig" : "Ungültig"}</b></span><button onClick={() => setEdit(true)}>Ändern</button></div></div>
  );
  return (
    <div className="vote">
      {!red ? (
        <div className="vote-row">
          <button className="lampbtn white" disabled={busy} onClick={() => send(true)}><i />Gültig</button>
          <button className="lampbtn red" disabled={busy} onClick={() => setRed(true)}><i />Ungültig</button>
        </div>
      ) : (
        <form className="vote-why" method="post" onSubmit={(e) => { e.preventDefault(); send(false); }}>
          <label htmlFor={`why${id}`}>Was stimmt nicht?</label>
          <input id={`why${id}`} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} maxLength={120} placeholder="z. B. falsches Handzeichen" />
          <div className="vote-row">
            <button type="button" className="btn ghost onblack" onClick={() => setRed(false)}>Zurück</button>
            <button className="btn redbtn" disabled={busy}>Rot geben</button>
          </div>
        </form>
      )}
      {state.error && <p className="error" role="alert">{state.error}</p>}
    </div>
  );
}

export function Reactions({ id, all, me, emojis, post }: { post?: boolean; id: number; all: { emoji: string; user_id: number; name: string }[]; me: number; emojis: string[] }) {
  const [, run, busy] = useActionState<Result, FormData>(post ? reactPost : react, {});
  return (
    <div className="reactions">
      {emojis.map((e) => {
        const who = all.filter((r) => r.emoji === e);
        const on = who.some((r) => r.user_id === me);
        return (
          <button key={e} disabled={busy} aria-pressed={on} title={who.map((w) => w.name).join(", ")} aria-label={`Mit ${e} reagieren, bisher ${who.length}`}
            onClick={() => { const f = new FormData(); f.set("id", String(id)); f.set("emoji", e); startTransition(() => run(f)); }}>
            {e}{who.length > 0 && <b>{who.length}</b>}
          </button>
        );
      })}
    </div>
  );
}

/** Verkleinert das Foto auf dem Gerät. Dabei fallen auch Standortdaten weg. */
async function shrink(file: File, square = 0): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    // Bewusst onload statt decode(): decode() bleibt hängen, solange die Seite verdeckt ist.
    await new Promise<void>((ok, no) => { img.onload = () => ok(); img.onerror = () => no(new Error("Bild")); img.src = url; });
    const w = img.naturalWidth, h = img.naturalHeight;
    const c = document.createElement("canvas"), x = c.getContext("2d")!;
    if (square) { // mittiger Ausschnitt
      const s = Math.min(w, h);
      c.width = c.height = square;
      x.drawImage(img, (w - s) / 2, (h - s) / 2, s, s, 0, 0, square, square);
    } else {
      const k = Math.min(1, 1280 / Math.max(w, h));
      c.width = Math.round(w * k); c.height = Math.round(h * k);
      x.drawImage(img, 0, 0, c.width, c.height);
    }
    // Fünf Fotos müssen zusammen in einen Upload passen, große werden stärker verkleinert.
    let out: Blob | null = null;
    for (const quality of [0.8, 0.6, 0.4]) {
      out = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", quality));
      if (!out) throw new Error("toBlob");
      if (out.size < 650000) break;
    }
    return out!;
  } finally { URL.revokeObjectURL(url); }
}

export function AvatarForm({ has }: { has: boolean }) {
  const [state, run, sending] = useActionState<Result, FormData>(setAvatar, {});
  const [bad, setBad] = useState("");
  const [preparing, setPreparing] = useState(false);
  const busy = sending || preparing;
  const send = (blob?: Blob) => {
    const f = new FormData();
    if (blob) f.set("photo", new File([blob], "bild.jpg", { type: "image/jpeg" }));
    startTransition(() => run(f));
  };
  return (
    <div className="avatar-form">
      <label className="btn small">
        {busy ? "Moment …" : has ? "Bild ändern" : "Profilbild hochladen"}
        <input type="file" accept="image/*" disabled={busy} onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          setBad(""); setPreparing(true);
          try { send(await shrink(file, 400)); } catch { setBad("Dieses Bild lässt sich nicht öffnen. Versuch ein anderes."); }
          setPreparing(false);
        }} />
      </label>
      {has && <button className="btn ghost small" disabled={busy} onClick={() => send()}>Entfernen</button>}
      {(bad || state.error) && <p className="error" role="alert">{bad || state.error}</p>}
    </div>
  );
}

const MAX_SHOTS = 5;
interface Shot { blob: Blob; url: string; camera: boolean }
function usePhotos() {
  const [photos, setPhotos] = useState<Shot[]>([]);
  const [bad, setBad] = useState("");
  const [loading, setLoading] = useState(false);
  const urls = useRef<string[]>([]);
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);
  const add = async (files: File[], camera: boolean) => {
    const free = MAX_SHOTS - photos.length;
    setBad(files.length > free ? `Höchstens ${MAX_SHOTS} Fotos.` : ""); setLoading(true);
    const next: Shot[] = [];
    for (const file of files.slice(0, free)) {
      try { const blob = await shrink(file), url = URL.createObjectURL(blob); urls.current.push(url); next.push({ blob, url, camera }); }
      catch { setBad("Ein Bild lässt sich nicht öffnen. Versuch ein anderes."); }
    }
    setPhotos((old) => (camera ? [...next, ...old] : [...old, ...next]));
    setLoading(false);
  };
  return { photos, add, loading, bad, setBad, clear: () => setPhotos([]), remove: (p: Shot) => setPhotos((old) => old.filter((x) => x !== p)) };
}
const taken = (e: ChangeEvent<HTMLInputElement>) => { const l = [...(e.target.files ?? [])]; e.target.value = ""; return l; };
const attach = (f: FormData, photos: Shot[]) => photos.forEach((p, n) => f.append("photo", new File([p.blob], `foto${n}.jpg`, { type: "image/jpeg" })));

function Shots({ photos, add, remove, loading, more, emoji }: { photos: Shot[]; add: (f: File[], camera: boolean) => void; remove: (p: Shot) => void; loading: boolean; more: boolean; emoji?: string }) {
  if (!photos.length && !more) return null;
  return (
    <ul className="shots">
      {photos.map((p, n) => <li key={p.url}><img src={p.url} alt={`Foto ${n + 1}`} />{p.camera && emoji && <span>{emoji}</span>}
        <button type="button" aria-label={`Foto ${n + 1} entfernen`} onClick={() => remove(p)}>×</button></li>)}
      {more && photos.length < MAX_SHOTS && <li><label className="more-shots"><b>+</b><small>{loading ? "Moment …" : photos.length ? "Weitere" : "Fotos"}</small>
        <input type="file" accept="image/*" multiple disabled={loading} onChange={(e) => { const l = taken(e); if (l.length) add(l, false); }} /></label></li>}
    </ul>
  );
}

export function PostForm() {
  const [state, run, busy] = useActionState<Result, FormData>(addPost, {});
  const { photos, add, remove, loading, bad } = usePhotos();
  const [text, setText] = useState("");
  return (
    <form className="stack" method="post" onSubmit={(e) => {
      e.preventDefault();
      if (busy) return;
      const f = new FormData();
      f.set("text", text);
      attach(f, photos);
      startTransition(() => run(f));
    }}>
      <label className="field">Was gibt’s?<textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={500} rows={4} placeholder="Pizza nach dem Beintag zählt als Protein, oder?" /></label>
      <Shots photos={photos} add={add} remove={remove} loading={loading} more />
      <button className="btn big" disabled={busy || loading || (!text.trim() && !photos.length)}>{busy ? "Wird hochgeladen …" : "Posten"}</button>
      {(bad || state.error) && <p className="error" role="alert">{bad || state.error}</p>}
    </form>
  );
}

export interface Choice { value: string; label: string; sub: string; weight: boolean; disabled: boolean }
export function ProofForm({ day, emoji, choices }: { day: string; emoji: string; choices: Choice[] }) {
  const [state, run, busy] = useActionState<Result, FormData>(addProof, {});
  const [pick, setPick] = useState(choices.find((c) => !c.disabled)?.value ?? "");
  const { photos, add, remove, clear, loading, bad, setBad } = usePhotos();
  const router = useRouter();
  // Das Foto mit dem Handzeichen kommt aus der Kamera und steht immer vorn.
  const hasSign = photos.some((p) => p.camera);
  const choice = choices.find((c) => c.value === pick);
  return (
    <form className="stack" action={run} onSubmit={(e) => {
      e.preventDefault();
      if (!hasSign) { setBad("Mach zuerst das Foto mit dem Handzeichen."); return; }
      const f = new FormData(e.currentTarget);
      attach(f, photos);
      startTransition(() => run(f));
    }}>
      <input type="hidden" name="day" value={day} />
      <fieldset className="choices">
        <legend>Wofür?</legend>
        {choices.map((c) => (
          <label key={c.value} className={c.disabled ? "off" : ""}>
            <input type="radio" name="for" value={c.value} disabled={c.disabled} checked={pick === c.value} onChange={() => setPick(c.value)} />
            <span><b>{c.label}</b><small>{c.sub}</small></span>
          </label>
        ))}
      </fieldset>
      {!hasSign && photos.length < MAX_SHOTS && <label className="shot">
        <span className="shot-sign">{emoji}</span><b>Foto mit Handzeichen machen</b>
        <input type="file" accept="image/*" capture="environment" disabled={loading} onChange={(e) => { const l = taken(e); if (l.length) add(l, true); }} />
      </label>}
      <Shots photos={photos} add={add} remove={remove} loading={loading} more={hasSign} emoji={emoji} />
      <p className="hint">{hasSign ? `Bis zu ${MAX_SHOTS} Fotos, zum Beispiel deine Apple Watch oder ein Screenshot aus deiner Fitness-App.`
        : `Drauf sein müssen: das Handzeichen ${emoji} und ${choice?.weight ? "die Anzeige der Waage" : "woran man erkennt, dass du es getan hast"}. Danach kannst du weitere Fotos und Screenshots dazulegen.`}</p>
      {choice?.weight && <label className="field">Gewicht in kg<input name="weight" inputMode="decimal" required placeholder="82,5" autoComplete="off" /></label>}
      <label className="field">Kommentar (optional)<input name="note" maxLength={200} placeholder="Beintag. Beten für mich." /></label>
      <button className="btn big" disabled={busy || loading || !choice}>{busy ? "Wird hochgeladen …" : "Den Richtern vorlegen"}</button>
      {(bad || state.error) && <p className="error" role="alert">{bad || state.error}</p>}
      {state.error?.includes("Handzeichen") && <button type="button" className="btn ghost" onClick={() => { clear(); router.refresh(); }}>Neues Zeichen laden</button>}
    </form>
  );
}

export function GoalFields() {
  const [kind, setKind] = useState("gym");
  const [per, setPer] = useState(3);
  const pick = (k: string) => { setKind(k); setPer(k === "weight" ? 1 : 3); };
  return (
    <>
      <fieldset className="seg">
        <legend>Was willst du verfolgen?</legend>
        {[["gym", "Gym"], ["weight", "Gewicht"], ["custom", "Eigenes"]].map(([k, l]) => (
          <label key={k}><input type="radio" name="kind" value={k} checked={kind === k} onChange={() => pick(k)} /><span>{l}</span></label>
        ))}
      </fieldset>
      {kind === "custom" && <label className="field">Dein Ziel<input name="title" required maxLength={40} placeholder="z. B. Laufen, 10.000 Schritte" /></label>}
      {kind === "weight" && <div className="two">
        <label className="field">Jetzt (kg)<input name="start_weight" inputMode="decimal" required placeholder="92,0" autoComplete="off" /></label>
        <label className="field">Ziel (kg)<input name="target_weight" inputMode="decimal" required placeholder="84,0" autoComplete="off" /></label>
      </div>}
      <fieldset className="seg">
        <legend>{kind === "weight" ? "Wie oft wiegst du dich pro Woche?" : "Wie oft pro Woche?"}</legend>
        {(kind === "weight" ? [1, 2] : [1, 2, 3, 4, 5, 6, 7]).map((n) => (
          <label key={n}><input type="radio" name="per_week" value={n} checked={per === n} onChange={() => setPer(n)} /><span>{n}x</span></label>
        ))}
      </fieldset>
    </>
  );
}

export function InviteLink({ code, crew }: { code: string; crew: string }) {
  const [done, setDone] = useState("");
  return (
    <div>
      <button className="btn" onClick={async () => {
        const url = `${location.origin}/join/${code}`;
        try {
          if (navigator.share) { await navigator.share({ title: crew, text: `Komm in unsere Gruppe ${crew}:`, url }); return; }
          await navigator.clipboard.writeText(url); setDone("Link kopiert.");
        } catch (e) { if ((e as Error).name !== "AbortError") setDone(url); }
      }}>Freunde einladen</button>
      {done && <p className="okay breakall" role="status">{done}</p>}
    </div>
  );
}

/** Holt Neues, sobald die App wieder sichtbar wird, und sonst jede halbe Minute. */
export function AutoRefresh() {
  const router = useRouter();
  useEffect(() => {
    const go = () => { if (document.visibilityState === "visible") router.refresh(); };
    const t = setInterval(go, 30000);
    document.addEventListener("visibilitychange", go);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", go); };
  }, [router]);
  return null;
}

export function WeightChart({ points, target }: { points: { label: string; t: number; kg: number }[]; target?: number | null }) {
  const [at, setAt] = useState<number | null>(null);
  const W = 340, H = 170, L = 34, R = 12, T = 14, B = 24;
  const ys = [...points.map((p) => p.kg), ...(target ? [target] : [])];
  const lo = Math.floor(Math.min(...ys) - 1), top = Math.ceil(Math.max(...ys) + 1), hi = top + ((top - lo) % 2); // gerade Spanne, damit die Mittellinie mittig liegt
  const t0 = points[0].t, t1 = points[points.length - 1].t;
  const x = (t: number) => (t1 === t0 ? L : L + ((t - t0) / (t1 - t0)) * (W - L - R));
  const y = (v: number) => T + ((hi - v) / (hi - lo)) * (H - T - B);
  const f = (n: number) => n.toLocaleString("de-DE", { maximumFractionDigits: 1 });
  const sel = points[at ?? points.length - 1];
  return (
    <figure className="chart">
      <figcaption><b>{f(sel.kg)} kg</b> <span>{sel.label}</span></figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Gewichtsverlauf von ${f(points[0].kg)} auf ${f(points[points.length - 1].kg)} kg${target ? `, Ziel ${f(target)} kg` : ""}`}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect(), px = ((e.clientX - r.left) / r.width) * W;
          let best = 0; points.forEach((p, i) => { if (Math.abs(x(p.t) - px) < Math.abs(x(points[best].t) - px)) best = i; });
          setAt(best);
        }} onPointerLeave={() => setAt(null)}>
        {[lo, Math.round((lo + hi) / 2), hi].map((v) => <g key={v}><line className="grid" x1={L} x2={W - R} y1={y(v)} y2={y(v)} /><text x={L - 6} y={y(v) + 4} textAnchor="end">{v}</text></g>)}
        {!!target && <><line className="goal" x1={L} x2={W - R} y1={y(target)} y2={y(target)} />
          <text x={W - R} y={y(target) - 5} textAnchor="end">Ziel {f(target)}</text></>}
        <polyline points={points.map((p) => `${x(p.t)},${y(p.kg)}`).join(" ")} />
        {at !== null && <line className="cross" x1={x(sel.t)} x2={x(sel.t)} y1={T} y2={H - B} />}
        <circle cx={x(sel.t)} cy={y(sel.kg)} r="5" />
        <text x={L} y={H - 6}>{points[0].label}</text>
        {points.length > 1 && <text x={W - R} y={H - 6} textAnchor="end">{points[points.length - 1].label}</text>}
      </svg>
    </figure>
  );
}

async function store(sub: PushSubscription) {
  const j = sub.toJSON();
  return savePush({ endpoint: sub.endpoint, p256dh: j.keys?.p256dh ?? "", auth: j.keys?.auth ?? "" });
}
const canPush = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

/** Verknüpft ein schon erlaubtes Gerät nach einer neuen Anmeldung wieder. */
export function PushSync() {
  useEffect(() => {
    if (!canPush() || Notification.permission !== "granted") return;
    navigator.serviceWorker.getRegistration().then((r) => r?.pushManager.getSubscription()).then((s) => s && store(s)).catch(() => {});
  }, []);
  return null;
}

export function PushToggle({ publicKey }: { publicKey: string }) {
  const [state, setState] = useState<"load" | "on" | "off" | "denied" | "iphone" | "none">("load");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    if (!canPush()) { setState(ios ? "iphone" : "none"); return; }
    if (Notification.permission === "denied") { setState("denied"); return; }
    navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" })
      .then((r) => r.pushManager.getSubscription()).then((s) => setState(s ? "on" : "off")).catch(() => setState("none"));
  }, []);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setMsg("");
    try { await fn(); } catch { setMsg("Das hat nicht geklappt. Versuch es nochmal."); }
    setBusy(false);
  };
  const on = () => run(async () => {
    const p = await Notification.requestPermission();
    if (p !== "granted") { if (p === "denied") setState("denied"); return; }
    const reg = await navigator.serviceWorker.ready;
    const key = Uint8Array.from(atob(publicKey.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }));
    const r = await store(sub);
    if (r.error) { await sub.unsubscribe(); setMsg(r.error); return; }
    setState("on");
    await testPush();
    setMsg("Eingeschaltet. Gleich kommt eine Testnachricht.");
  });
  const off = () => run(async () => {
    const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (sub) { await dropPush(sub.endpoint); await sub.unsubscribe(); }
    setState("off");
  });
  return (
    <div className="push">
      {state === "off" && <><p>Du erfährst sofort, wenn deine Stimme fehlt, dich jemand anstupst oder über deinen Beweis entschieden wurde.</p><button className="btn" disabled={busy} onClick={on}>{busy ? "Moment …" : "Einschalten"}</button></>}
      {state === "on" && <><p>Auf diesem Gerät eingeschaltet.</p><div className="push-row">
        <button className="btn small" disabled={busy} onClick={() => run(async () => { const r = await testPush(); setMsg(r.error ?? "Test ist unterwegs."); })}>Test schicken</button>
        <button className="btn ghost small" disabled={busy} onClick={off}>Ausschalten</button></div></>}
      {state === "iphone" && <><p>Auf dem iPhone geht das nur mit der App auf dem Homescreen (ab iOS 16.4):</p>
        <ol><li>Diese Seite in Safari öffnen</li><li>Auf „Teilen“ tippen, dann „Zum Home-Bildschirm“</li><li>Die App von dort öffnen und hier einschalten</li></ol></>}
      {state === "denied" && <p>Benachrichtigungen sind für diese App blockiert. Erlaube sie in den Einstellungen deines Handys oder Browsers und öffne die Seite neu.</p>}
      {state === "none" && <p>Dieser Browser kann keine Benachrichtigungen. Auf Android klappt es mit Chrome.</p>}
      {msg && <p className="okay" role="status">{msg}</p>}
    </div>
  );
}

/** Anstupsen mit eigenem Text. Leer lassen schickt den Standardtext. */
export function Nudge({ user, proof, name }: { user?: number; proof?: number; name?: string }) {
  const [state, run, busy] = useActionState<Result, FormData>(nudge, {});
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const id = `nudge${user ?? ""}-${proof ?? ""}`;
  return (
    <>
      <button type="button" className={`btn ${name ? "nudgebtn" : "small"}`} aria-expanded={open} aria-controls={id} aria-label={name && `${name} anstupsen`} onClick={() => setOpen(!open)}>
        {name ? "👉" : "Fehlende anstupsen 👉"}</button>
      {open && <form id={id} className="nudgetext" method="post" onSubmit={(e) => {
        e.preventDefault();
        if (busy) return;
        const f = new FormData();
        if (user) f.set("user", String(user));
        if (proof) f.set("proof", String(proof));
        f.set("text", text);
        startTransition(() => run(f));
      }}>
        <input autoFocus value={text} onChange={(e) => setText(e.target.value)} maxLength={100} autoComplete="off" aria-label="Dein Text"
          placeholder={proof ? "Kurz ansehen und abstimmen." : "Dein Wochenziel wartet. Los geht’s!"} />
        <button className="btn" disabled={busy}>{busy ? "Moment …" : "Stupsen"}</button>
        {state.error && <p className="error" role="alert">{state.error}</p>}
        {state.ok && <p className="okay" role="status">{state.ok}</p>}
      </form>}
    </>
  );
}

/** Fotos eines Beweises oder Posts zum Durchwischen. */
export function Carousel({ src, href, count, alt }: { src: string; href: string; count: number; alt: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  if (count < 2) return <Link href={href}><img src={src} alt={alt} loading="lazy" /></Link>;
  const go = (n: number) => box.current?.scrollTo({ left: n * box.current.clientWidth, behavior: "smooth" });
  return (
    <div className="carousel">
      <div className="slides" ref={box} onScroll={(e) => setAt(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}>
        {Array.from({ length: count }, (_, n) => <Link key={n} href={href}><img src={`${src}?n=${n}`} alt={`${alt}, Foto ${n + 1} von ${count}`} loading="lazy" draggable={false} /></Link>)}
      </div>
      <span className="count" aria-hidden>{at + 1}/{count}</span>
      {at > 0 && <button type="button" className="arrow left" aria-label="Vorheriges Foto" onClick={() => go(at - 1)}>‹</button>}
      {at < count - 1 && <button type="button" className="arrow right" aria-label="Nächstes Foto" onClick={() => go(at + 1)}>›</button>}
      <span className="dots" aria-hidden>{Array.from({ length: count }, (_, n) => <i key={n} className={n === at ? "on" : ""} />)}</span>
    </div>
  );
}
