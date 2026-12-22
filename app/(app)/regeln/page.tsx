import { DECIDE_HOURS, JUDGE_MAX, JUDGE_POINTS, STREAK_MAX, STREAK_STEP, WEEK_POINTS } from "@/lib/rules";

export default function Rules() {
  return (
    <>
      <header className="top"><h1>Regeln</h1></header>
      <dl className="rules">
        <dt>Beweis</dt><dd>Foto mit dem Handzeichen des Tages. Pro Ziel zählt ein Beweis am Tag. Um Mitternacht wechselt das Zeichen.</dd>
        <dt>Urteil</dt><dd>Alle anderen müssen abstimmen, dann entscheidet die Mehrheit. Bei Gleichstand gilt der Beweis. Rot braucht eine Begründung. Ist der Beweis ungültig, darfst du es am selben Tag nochmal versuchen.</dd>
        <dt>Jemand stimmt nicht ab</dt><dd>Nach {DECIDE_HOURS} Stunden zählen die Stimmen, die da sind. Hat niemand abgestimmt, gilt der Beweis.</dd>
        <dt>Punkte</dt><dd>Eine volle Woche bringt allen {WEEK_POINTS} Punkte, egal ob du 1x wiegst oder 5x trainierst. Halb geschafft bringt die Hälfte. Kilos zählen nie.</dd>
        <dt>Serie</dt><dd>Ab der zweiten vollen Woche in Folge gibt es je {STREAK_STEP} Punkte extra, höchstens {STREAK_MAX}.</dd>
        <dt>Richterpunkte</dt><dd>{JUDGE_POINTS} Punkte pro Urteil, höchstens {JUDGE_MAX} pro Woche.</dd>
        <dt>Joker</dt><dd>Einer pro Monat. Er rettet automatisch die erste verpasste Woche vor dem Einsatz.</dd>
        <dt>Einsatz</dt><dd>Jede weitere verpasste Woche kostet deinen Einsatz. Einlösen geht mit Foto, das die anderen richten.</dd>
        <dt>Griechenland-Pott</dt><dd>Wer den Pott als Einsatz wählt, schuldet pro verpasster Woche den festen Betrag. Er zählt als eingezahlt, sobald die anderen deinen Zahlungsbeweis gültig geben. Den Stand seht ihr in der Tabelle.</dd>
        <dt>Spaß-Posts</dt><dd>Über „Posten“ im Feed teilst du alles, was kein Beweis ist. Dafür gibt es keine Abstimmung, keine Punkte und keine Benachrichtigungen.</dd>
        <dt>Einstieg</dt><dd>Fängst du mitten in der Woche an, sammelst du schon Punkte, aber Verpassen kostet noch nichts. Zusätzliche Ziele zählen ab Montag.</dd>
      </dl>
    </>
  );
}
