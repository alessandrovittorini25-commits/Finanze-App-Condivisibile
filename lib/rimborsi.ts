/**
 * Quale acquisto ha rimborsato un rimborso.
 *
 * Un reso registrato come «Rimborsi» non cancellava l'acquisto: le uscite del
 * mese restavano gonfiate di quella cifra e le entrate gonfiate della stessa,
 * quindi il risparmio tornava ma la spesa era falsa. Chi rende spesso — Zara,
 * Adidas, Mediaworld, Amazon — si ritrovava categorie piene di acquisti che non
 * ha mai tenuto. L'unico modo per vederlo giusto era scartare acquisto e
 * rimborso tutti e due, cioè perderne la traccia.
 *
 * Collegati, invece, il rimborso non conta come entrata ma come spesa in meno,
 * nel mese dell'acquisto e nella sua categoria (la regola sta nella
 * vista `consumi_netti`). Le forme sono tre, e capitano tutte:
 * - uno a uno: un paio di scarpe, rese;
 * - un rimborso per più addebiti: un ordine che la banca ha spezzato in sei
 *   addebiti, rimborsato in un colpo solo;
 * - più rimborsi per un acquisto: un ordine da tre articoli, resi uno per uno.
 *
 * Niente database qui dentro, così le regole si provano una per una.
 */

/** Un movimento come lo guarda questa regola: entrata o uscita, non importa. */
export type Movimento = {
  id: number;
  conto: number | null;
  data: string;
  centesimi: number;
  /** Il negozio, come lo restituisce `chiaveNegozio`. Vuoto se non si capisce. */
  chiave: string;
};

export type Collegamento = { rimborso: number; acquisti: number[] };

/** Fin dove si guarda indietro: un reso dopo tre mesi è raro, dopo quattro non si cerca. */
export const GIORNI_PER_UN_RESO = 90;

/** Gli addebiti di un ordine spezzato arrivano vicini: oltre una settimana sono acquisti diversi. */
const GIORNI_FRA_I_PEZZI = 7;

const PEZZI_ACQUISTI = 6;
const PEZZI_RIMBORSI = 4;
const CANDIDATI_MASSIMI = 12;

/** Parole che compaiono in qualunque pagamento e non dicono niente del negozio. */
const GENERICHE = new Set([
  "www",
  "pagamento",
  "mastercard",
  "visa",
  "e-commerce",
  "ecommerce",
  "commerce",
  "carta",
  "bonifico",
  "pos",
  "acquisto",
  "the",
  "del",
  "di",
  "da",
  "com",
  "it",
]);

/**
 * Il nome del negozio, tirato fuori dalla descrizione della banca.
 *
 * Lo stesso negozio si legge in modi molto diversi: «Adidasit Www.adidas.it ·
 * MARIO…» su Revolut, «Refund from Adidasit…» nel rimborso, e su Buddybank
 * «PAGAMENTO MASTERCARD E-Commerce del 24/08/2026 CARTA *1234 DI EUR 106,50
 * ADIDASIT WWW.ADIDAS.IT MONZA». Tutti e tre devono dare «adidasit».
 */
export function chiaveNegozio(descrizione: string): string {
  let d = String(descrizione ?? "");

  // Buddybank: il negozio sta dopo l'importo. Prima di quello è tutto uguale
  // per tutti i pagamenti, e la prima parola sarebbe sempre «pagamento».
  const buddy = d.match(/DI EUR\s+[\d.,]+\s+(.+)$/i);
  if (buddy) d = buddy[1];

  // Revolut aggiunge « · NOME COGNOME» in coda: è il titolare, non il negozio.
  d = d.split(" · ")[0].toLowerCase().trim();
  d = d.replace(/^(refund from|rimborso( da)?|storno( di)?|reso( di)?)\s+/, "");
  d = d.replace(/^paypal\s*\*\s*/, "");
  d = d.replace(/^www\./, "");

  for (const parola of d.split(/[\s.*/\-_,]+/)) {
    if (parola.length >= 3 && !GENERICHE.has(parola) && !/^\d+$/.test(parola)) return parola;
  }
  return "";
}

function giorni(da: string, a: string): number {
  return (Date.parse(`${a}T00:00:00Z`) - Date.parse(`${da}T00:00:00Z`)) / 86_400_000;
}

/** Tutti i gruppi da `min` a `max` elementi, nell'ordine in cui arrivano. */
function gruppi<T>(elementi: T[], min: number, max: number): T[][] {
  const esito: T[][] = [];
  const dentro: T[] = [];
  const scendi = (da: number) => {
    if (dentro.length >= min) esito.push([...dentro]);
    if (dentro.length === max) return;
    for (let i = da; i < elementi.length; i++) {
      dentro.push(elementi[i]);
      scendi(i + 1);
      dentro.pop();
    }
  };
  scendi(0);
  return esito;
}

/** Stesso conto, stesso negozio, e prima del rimborso ma non troppo. */
function compatibili(rimborso: Movimento, acquisto: Movimento): boolean {
  if (!rimborso.chiave || rimborso.chiave !== acquisto.chiave) return false;
  if (rimborso.conto !== acquisto.conto) return false;
  const distanza = giorni(acquisto.data, rimborso.data);
  return distanza >= 0 && distanza <= GIORNI_PER_UN_RESO;
}

function vicini(pezzi: Movimento[]): boolean {
  const date = pezzi.map((p) => p.data).sort();
  return giorni(date[0], date[date.length - 1]) <= GIORNI_FRA_I_PEZZI;
}

function somma(pezzi: Movimento[]): number {
  return pezzi.reduce((s, p) => s + p.centesimi, 0);
}

/**
 * Quali rimborsi vanno con quali acquisti. Nel dubbio non si sceglie.
 *
 * Due rimborsi uguali per un solo acquisto, due acquisti uguali per un solo
 * rimborso, due modi di arrivare alla stessa cifra: in tutti questi casi il
 * collegamento resta da fare a mano. Collegare il reso all'acquisto sbagliato
 * sposterebbe una spesa da un mese all'altro senza che si veda.
 */
export function abbinaRimborsi(rimborsi: Movimento[], acquisti: Movimento[]): Collegamento[] {
  const fuori: Collegamento[] = [];
  const rimborsiUsati = new Set<number>();
  const acquistiUsati = new Set<number>();
  const perData = (a: Movimento, b: Movimento) => a.data.localeCompare(b.data) || a.id - b.id;
  const ordinatiR = [...rimborsi].sort(perData);
  const ordinatiA = [...acquisti].sort(perData);

  /* 1. uno a uno: stessa cifra, e nessun altro che la pretenda */
  const pretese = new Map<number, number[]>();
  const candidatiDi = new Map<number, Movimento[]>();
  for (const r of ordinatiR) {
    const c = ordinatiA.filter((a) => compatibili(r, a) && a.centesimi === r.centesimi);
    candidatiDi.set(r.id, c);
    for (const a of c) pretese.set(a.id, [...(pretese.get(a.id) ?? []), r.id]);
  }
  for (const r of ordinatiR) {
    const c = candidatiDi.get(r.id) ?? [];
    if (c.length !== 1 || (pretese.get(c[0].id) ?? []).length !== 1) continue;
    fuori.push({ rimborso: r.id, acquisti: [c[0].id] });
    rimborsiUsati.add(r.id);
    acquistiUsati.add(c[0].id);
  }

  /* 2. un rimborso per più addebiti dello stesso ordine */
  for (const r of ordinatiR) {
    if (rimborsiUsati.has(r.id)) continue;
    const c = ordinatiA.filter((a) => !acquistiUsati.has(a.id) && compatibili(r, a));
    if (c.length < 2 || c.length > CANDIDATI_MASSIMI) continue;
    const giusti = gruppi(c, 2, PEZZI_ACQUISTI).filter(
      (g) => somma(g) === r.centesimi && vicini(g),
    );
    if (giusti.length !== 1) continue;
    fuori.push({ rimborso: r.id, acquisti: giusti[0].map((a) => a.id) });
    rimborsiUsati.add(r.id);
    for (const a of giusti[0]) acquistiUsati.add(a.id);
  }

  /* 3. più rimborsi per un acquisto: un ordine reso un pezzo alla volta */
  for (const a of ordinatiA) {
    if (acquistiUsati.has(a.id)) continue;
    const c = ordinatiR.filter((r) => !rimborsiUsati.has(r.id) && compatibili(r, a));
    if (c.length < 2 || c.length > CANDIDATI_MASSIMI) continue;
    const giusti = gruppi(c, 2, PEZZI_RIMBORSI).filter(
      (g) => somma(g) === a.centesimi && vicini(g),
    );
    if (giusti.length !== 1) continue;
    for (const r of giusti[0]) {
      fuori.push({ rimborso: r.id, acquisti: [a.id] });
      rimborsiUsati.add(r.id);
    }
    acquistiUsati.add(a.id);
  }

  return fuori;
}
