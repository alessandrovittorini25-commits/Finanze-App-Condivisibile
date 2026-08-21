import type { Cadenza, Recurring } from "./types";

/**
 * Il calendario dei pagamenti ricorrenti: solo calcoli su date e importi.
 *
 * Sta in un file a parte perché serve anche ai componenti che girano nel
 * browser, e quelli non possono importare niente che apra il database.
 */

/** Aggiunge `n` periodi a una data ISO, accorciando al giorno valido più vicino. */
export function aggiungiPeriodi(iso: string, n: number, unita: Cadenza): string {
  const [y, m, d] = iso.split("-").map(Number);

  if (unita === "week") {
    const t = Date.UTC(y, m - 1, d) + n * 7 * 86_400_000;
    return new Date(t).toISOString().slice(0, 10);
  }

  const mesi = unita === "year" ? n * 12 : n;
  const anno = y + Math.floor((m - 1 + mesi) / 12);
  const mese = ((((m - 1 + mesi) % 12) + 12) % 12) + 1;
  // Il 31 non esiste ovunque: in quei mesi si scala all'ultimo giorno.
  const ultimo = new Date(Date.UTC(anno, mese, 0)).getUTCDate();
  const giorno = Math.min(d, ultimo);
  return `${anno}-${String(mese).padStart(2, "0")}-${String(giorno).padStart(2, "0")}`;
}

/**
 * Quando tocca la prossima volta. Si conta sempre dalla data di partenza, mai
 * sommando un periodo a quello precedente: una rata del 31 gennaio diventerebbe
 * il 28 febbraio e da lì resterebbe il 28 per sempre.
 */
export function prossimaScadenza(r: Pick<Recurring, "start_date" | "count" | "every" | "unit">) {
  return aggiungiPeriodi(r.start_date, r.count * Math.max(1, r.every), r.unit);
}

/** Quanto pesa al mese, per confrontare un abbonamento con una rata annuale. */
export function alMese(r: Pick<Recurring, "amount_cents" | "every" | "unit">): number {
  const ogni = Math.max(1, r.every);
  if (r.unit === "week") return Math.round((r.amount_cents * 52) / 12 / ogni);
  if (r.unit === "year") return Math.round(r.amount_cents / (12 * ogni));
  return Math.round(r.amount_cents / ogni);
}

export function descriviCadenza(every: number, unit: Cadenza): string {
  const ogni = Math.max(1, every);
  if (unit === "week") return ogni === 1 ? "ogni settimana" : `ogni ${ogni} settimane`;
  if (unit === "year") return ogni === 1 ? "ogni anno" : `ogni ${ogni} anni`;
  if (ogni === 1) return "ogni mese";
  if (ogni === 12) return "ogni anno";
  return `ogni ${ogni} mesi`;
}
