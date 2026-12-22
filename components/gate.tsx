export function Gate({ title, text, children }: { title: string; text: string; children: React.ReactNode }) {
  return <main className="gate"><div className="lamps huge" aria-hidden><i className="white" /><i className="white" /><i className="white" /></div><h1>{title}</h1><p>{text}</p>{children}</main>;
}
export function Credentials({ isNew }: { isNew?: boolean }) {
  return <>
    <label className="field">Dein Name<input name="name" required maxLength={24} autoComplete="username" autoCapitalize="words" /></label>
    <label className="field">Passwort<input type="password" name="pass" required minLength={isNew ? 8 : undefined} autoComplete={isNew ? "new-password" : "current-password"} />{isNew && <small>Mindestens 8 Zeichen</small>}</label>
  </>;
}
