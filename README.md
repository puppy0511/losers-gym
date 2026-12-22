# LOSERS GYM

Web-App für eine Gruppe von Freunden: Ziele setzen, mit Foto und Handzeichen beweisen, von den anderen richten lassen.

## Was sie kann

- **Ziele** pro Woche: Gym, Gewicht oder etwas Eigenes
- **Beweise** mit bis zu 5 Fotos und dem zufälligen Handzeichen des Tages
- **Richten:** Alle anderen stimmen ab, die Mehrheit entscheidet
- **Punkte, Serien, Tabelle** und ein Joker pro Monat
- **Einsätze** für verpasste Wochen, inklusive Griechenland-Pott und Countdown
- **Feed** mit Reaktionen, Kommentaren und Spaß-Posts
- **Benachrichtigungen** und Anstupsen, Gewichtskurve, Profilbilder, Admin-Bereich

## Lokal starten

Voraussetzung: Node.js 24.

```bash
npm install
npm run dev
```

Dann http://localhost:3000 öffnen und eine Gruppe gründen. Eine eigene Datenbank ist nicht nötig: Ohne `DATABASE_URL` läuft ein eingebettetes Postgres in `.data/app`.

Demo mit Beispieldaten auf http://localhost:3100:

```bash
npm run demo:seed
npm run demo
```

Tests: `npm test`

## Technik

Next.js 16, React und TypeScript, gehostet auf Vercel. Daten und Fotos liegen in Postgres (Neon), abgefragt mit SQL ohne ORM. Login, Sitzungen und Web Push sind Teil der App.

## Selbst online stellen

1. Postgres-Datenbank anlegen, zum Beispiel bei Neon.
2. Projekt bei Vercel anlegen und die Verbindungsadresse als `DATABASE_URL` eintragen. Die Tabellen entstehen beim ersten Aufruf.
3. Seite sofort öffnen und die Gruppe gründen: Wer zuerst da ist, wird Admin.

## Aufbau

- `lib/rules.ts`: Punkte, Serien, Urteil (Zahlen hier ändern)
- `lib/game.ts`: Abläufe mit der Datenbank
- `lib/admin.ts`, `lib/posts.ts`, `lib/push.ts`: Admin, Spaß-Posts, Benachrichtigungen
- `lib/schema.ts`: Tabellen
- `lib/signs.ts`: Handzeichen
- `app/`, `components/`: Oberfläche
