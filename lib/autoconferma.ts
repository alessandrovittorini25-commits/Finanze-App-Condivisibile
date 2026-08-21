import type { Fonte } from "./importa.ts";

/**
 * Quali movimenti della banca l'app può registrare **da sola**.
 *
 * Il criterio è uno solo: registrare in automatico soltanto quello su cui non
 * c'è niente da decidere. Tutto il resto resta in attesa — meglio due movimenti
 * da confermare a mano che uno finito nella categoria sbagliata, perché quello
 * poi non lo ritrovi più: i totali continuano a sembrare giusti.
 *
 * Niente database qui dentro, così le regole si possono provare una per una.
 */

/**
 * Quanto dev'essere lungo il pezzo di testo riconosciuto per fidarsene.
 *
 * L'elenco degli indizi contiene sia nomi inequivocabili («esselunga»,
 * «betsson», «lottomatica») sia sigle corte («bar», «md», «atm», «ip») che
 * capitano dentro descrizioni di tutt'altro. Cinque caratteri separano le due
 * famiglie meglio di qualsiasi elenco di eccezioni scritto a mano.
 */
export const PROVA_MINIMA = 5;

export type Candidato = {
  riferimento: string;
  descrizione: string;
  centesimi: number;
  categoriaId: number | null;
  fonte: Fonte;
  prova: string;
  /** Movimento ancora provvisorio per la banca: importo e data possono cambiare. */
  sospeso: boolean;
  /** Somiglia a un movimento già registrato a mano. */
  duplicato: boolean;
  /** Il conto della banca è collegato a un conto dell'app. */
  contoAbbinato: boolean;
};

export type Motivo =
  | "sospeso"
  | "duplicato"
  | "senza-conto"
  | "senza-categoria"
  | "indizio-debole";

export type Giudizio = { sicuro: boolean; motivo: Motivo | null };

/** Perché questo movimento **non** si registra da solo (null = si registra). */
export function giudica(c: Candidato): Giudizio {
  // Un movimento in sospeso la banca lo può ancora cambiare o togliere:
  // registrarlo adesso vorrebbe dire inseguirlo dopo.
  if (c.sospeso) return { sicuro: false, motivo: "sospeso" };

  // Somiglia a qualcosa che hai già scritto tu: decidere se è lo stesso
  // movimento o due spese uguali nello stesso giorno tocca a te.
  if (c.duplicato) return { sicuro: false, motivo: "duplicato" };

  // Senza conto abbinato non si sa da dove escono i soldi.
  if (!c.contoAbbinato) return { sicuro: false, motivo: "senza-conto" };

  // Senza categoria non è «sicuro»: è solo un movimento di cui non si sa nulla.
  if (!c.categoriaId || !c.fonte) return { sicuro: false, motivo: "senza-categoria" };

  // Una correzione tua su quel negozio vale più di qualsiasi indizio.
  if (c.fonte === "imparata") return { sicuro: true, motivo: null };

  if (c.prova.length >= PROVA_MINIMA) return { sicuro: true, motivo: null };
  return { sicuro: false, motivo: "indizio-debole" };
}

export function sicuro(c: Candidato): boolean {
  return giudica(c).sicuro;
}

/* ------------------------------------------- quando la banca cambia idea */

export type Registrato = { kind: string; amount_cents: number; date: string };

/**
 * La banca ha **rivisto** un movimento che avevamo già registrato?
 *
 * Succede sempre con le carte: al momento del pagamento la banca blocca una
 * cifra (la preautorizzazione), e giorni dopo la chiude a un importo diverso —
 * tenendo lo stesso riferimento. Un carrello da 238,98 € può chiudersi a 29,99
 * con il resto addebitato a parte.
 *
 * Confrontando solo il riferimento, la versione corretta veniva scartata come
 * «già vista» e quella vecchia restava lì per sempre: il conto non quadrava più
 * e non c'era modo di capire perché.
 */
export function rivisto(nostro: Registrato, banca: { centesimi: number; data: string }): boolean {
  const verso = banca.centesimi > 0 ? "income" : "expense";
  return (
    nostro.kind !== verso ||
    nostro.amount_cents !== Math.abs(banca.centesimi) ||
    nostro.date !== banca.data
  );
}

/* ------------------------------------- quando la banca arriva in ritardo */

/**
 * Quanti giorni di scarto si accettano fra quando hai segnato la spesa e quando
 * la banca la registra. Buddybank ci mette giorni: segnare la spesa il giorno
 * in cui la fai e vederla comparire una settimana dopo è la normalità.
 */
export const GIORNI_TOLLERANZA = 5;

export type Candidata = { id: number; kind: string; amount_cents: number; date: string };

/** Tutte le corrispondenze plausibili, così chi scrive può rifiutare le ambiguità. */
export function movimentiCompatibili(
  banca: { centesimi: number; data: string },
  aMano: Candidata[],
): Candidata[] {
  const verso = banca.centesimi > 0 ? "income" : "expense";
  const importo = Math.abs(banca.centesimi);
  const quando = Date.parse(`${banca.data}T00:00:00Z`);
  if (!Number.isFinite(quando)) return [];

  return aMano.filter((c) => {
    if (c.kind !== verso || c.amount_cents !== importo) return false;
    const suo = Date.parse(`${c.date}T00:00:00Z`);
    if (!Number.isFinite(suo)) return false;
    return Math.abs(suo - quando) <= GIORNI_TOLLERANZA * 86_400_000;
  });
}

/**
 * Fra i movimenti che hai scritto **a mano**, quello che è lo stesso di questo
 * movimento appena arrivato dalla banca. `null` se non c'è una risposta unica.
 *
 * Serve al caso più comune con una banca lenta: la spesa l'hai fatta, il saldo
 * l'ha già scalata, ma nell'elenco dei movimenti non c'è ancora. Se la segni tu
 * e poi la banca la pubblica, senza questo ti ritroveresti la stessa spesa due
 * volte — o un doppione da scartare a mano ogni volta.
 *
 * Nel dubbio **non si sceglie**: due Betsson da 20 € nella stessa settimana
 * sono due scommesse diverse, e abbinare quella sbagliata è peggio che non
 * abbinare niente.
 */
export function stessoMovimento(
  banca: { centesimi: number; data: string },
  aMano: Candidata[],
): number | null {
  const possibili = movimentiCompatibili(banca, aMano);

  return possibili.length === 1 ? possibili[0].id : null;
}

/** Divide il mucchio in «li registro io» e «li guardi tu». */
export function separa<T extends Candidato>(righe: T[]): { automatici: T[]; daVedere: T[] } {
  const automatici: T[] = [];
  const daVedere: T[] = [];
  for (const r of righe) (sicuro(r) ? automatici : daVedere).push(r);
  return { automatici, daVedere };
}
