/**
 * Quando un bonifico in uscita è in realtà **un giroconto verso un tuo conto**.
 *
 * Il caso che l'ha fatto nascere: i bonifici verso Kraken. Kraken ti dà un IBAN
 * intestato a te, quindi per la banca sono bonifici «a Mario Rossi» — e l'app, non sapendo altro, li prendeva per soldi dati a qualcuno:
 * 250 € finiti in «Amici e famiglia», come una spesa. Ma quei soldi non sono
 * usciti dal tuo patrimonio, si sono solo spostati.
 *
 * Due modi di riconoscerli, in quest'ordine:
 * - **l'IBAN del destinatario**, quando la banca lo manda (Revolut sì,
 *   Buddybank no): è una prova, non un indizio;
 * - **una parola nella descrizione** — «kraken» — per le banche che l'IBAN non
 *   lo mandano. Funziona solo se la parola c'è, quindi va scritta nella causale.
 *
 * Il nome sul bonifico **non** conta: è il tuo anche nei giroconti fra i tuoi
 * conti e nei bonifici veri a te stesso, quindi non distingue niente.
 *
 * Niente database qui dentro, così le regole si provano una per una.
 */

export type ContoProprio = {
  id: number;
  /** IBAN che, se la banca lo dichiara come destinatario, vuol dire «questo conto». */
  iban: string;
  /** Parola che, se compare in un bonifico, vuol dire «questo conto». */
  riconosci: string;
};

export type Uscita = {
  centesimi: number;
  descrizione: string;
  /** L'IBAN del destinatario come lo manda la banca, vuoto se non lo manda. */
  ibanDestinatario: string;
};

/** Una parola più corta di così si trova per caso dentro qualunque descrizione. */
export const PAROLA_MINIMA = 4;

export function normalizzaIban(s: string): string {
  return String(s ?? "").replace(/\s+/g, "").toUpperCase();
}

/** Un IBAN plausibile: due lettere di paese, due cifre di controllo, il resto. */
export function ibanValido(s: string): boolean {
  return /^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(normalizzaIban(s));
}

/** La parola come la si cerca: minuscola, senza spazi ai lati, vuota se troppo corta. */
export function normalizzaParola(s: string): string {
  const p = String(s ?? "").trim().toLowerCase();
  return p.length >= PAROLA_MINIMA ? p : "";
}

function contieneParola(testo: string, parola: string): boolean {
  if (!parola) return false;
  const sicura = parola.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Parola intera: «kraken» sì, ma non dentro un'altra parola qualunque.
  return new RegExp(`(^|[^\\p{L}\\p{N}])${sicura}($|[^\\p{L}\\p{N}])`, "iu").test(testo);
}

/**
 * A quale tuo conto sta andando questo bonifico, o `null` se non è un giroconto.
 *
 * Nel dubbio non si sceglie: se due conti rispondono allo stesso movimento, il
 * movimento resta da guardare a te. Un giroconto attaccato al conto sbagliato
 * sposta soldi fra due saldi senza che nessuno se ne accorga.
 */
export function contoDiDestinazione(
  uscita: Uscita,
  conti: ContoProprio[],
  contoDiPartenza: number | null,
): number | null {
  // Solo i soldi che escono: un'entrata da un tuo conto la segue il conto di
  // partenza, che la vede come uscita.
  if (!(uscita.centesimi < 0)) return null;

  // Un bonifico da un conto verso sé stesso non esiste: se succede è un errore
  // di configurazione, e non si deve trasformare in un giroconto a vuoto.
  const altri = conti.filter((c) => c.id !== contoDiPartenza);

  const iban = normalizzaIban(uscita.ibanDestinatario);
  if (iban) {
    const perIban = altri.filter((c) => c.iban && normalizzaIban(c.iban) === iban);
    if (perIban.length === 1) return perIban[0].id;
    if (perIban.length > 1) return null;
    // La banca ha detto chiaramente dove vanno i soldi, e non è un conto tuo:
    // una parola nella descrizione non può smentire un IBAN.
    return null;
  }

  const perParola = altri.filter((c) =>
    contieneParola(uscita.descrizione, normalizzaParola(c.riconosci)),
  );
  return perParola.length === 1 ? perParola[0].id : null;
}
