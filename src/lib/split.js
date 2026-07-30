/**
 * Verteilt einen Wert auf n Personen, ohne dass durch Rundung etwas verloren
 * geht oder dazukommt – die Summe der Teile ergibt exakt den Ausgangswert.
 *
 * Wird gebraucht, wenn ein Eintrag gemeinsam erzielt wurde ("wir haben zu dritt
 * 50 Dreier getroffen") und trotzdem jeder seinen Anteil bekommen soll.
 */
export function splitEvenly(total, n) {
  if (n <= 1) return [total];
  if (Number.isInteger(total)) {
    const base = Math.floor(total / n);
    const rest = total - base * n;
    return Array.from({ length: n }, (_, i) => base + (i < rest ? 1 : 0));
  }
  const each = Math.round((total / n) * 100) / 100;
  const parts = Array.from({ length: n }, () => each);
  parts[0] = Math.round((total - each * (n - 1)) * 100) / 100;
  return parts;
}
