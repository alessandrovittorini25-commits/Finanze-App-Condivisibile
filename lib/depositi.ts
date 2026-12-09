/**
 * Quale bonifico ha mandato un deposito arrivato su Kraken.
 *
 * Stessa cifra al centesimo, entro qualche giorno: Buddybank pubblica un
 * bonifico partito il 5 con la data del 7, quindi la finestra va in tutte e
 * due le direzioni. Nel dubbio non si sceglie: due bonifici uguali in quei
 * giorni e il deposito resta da guardare a te, come prima.
 *
 * Niente database, così si prova con `node --test`.
 */

export const GIORNI_DI_MARGINE = 4;

export type Candidato = { chiave: string; data: string; centesimi: number };

function giorni(da: string, a: string): number {
  return Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${da}T00:00:00Z`)) / 86_400_000);
}

export function vicino(a: string, b: string): boolean {
  const d = giorni(a, b);
  return Number.isFinite(d) && Math.abs(d) <= GIORNI_DI_MARGINE;
}

/** La chiave dell'unico candidato che corrisponde, o null. */
export function bonificoDelDeposito(
  deposito: { data: string; centesimi: number },
  candidati: Candidato[],
): string | null {
  const buoni = candidati.filter(
    (c) => c.centesimi === deposito.centesimi && vicino(c.data, deposito.data),
  );
  return buoni.length === 1 ? buoni[0].chiave : null;
}
