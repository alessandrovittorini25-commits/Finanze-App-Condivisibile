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

/**
 * Fra i movimenti che hai scritto **a mano**, quello che è lo stesso di questo
 * movimento appena arrivato dalla banca. `null` se non c'è una risposta unica.
 *
 * Serve al caso più comune con una banca lenta: la spesa l'hai fatta, il saldo
 * l'ha già scalata, ma nell'elenco dei movimenti non c'è ancora. Se la segni tu
 * e poi la banca la pubblica, senza questo ti ritroveresti la stessa spesa due
 * volte — o un doppione da scartare a mano ogni volta.
 *
 * Nel dubbio **non si sceglie**: due spese da 20 € nello stesso negozio nella
 * stessa settimana sono due acquisti diversi, e abbinare quella sbagliata è
 * peggio che non abbinare niente.
 */
export function stessoMovimento(
  banca: { centesimi: number; data: string },
  aMano: Candidata[],
): number | null {
  const verso = banca.centesimi > 0 ? "income" : "expense";
  const importo = Math.abs(banca.centesimi);
  const quando = Date.parse(`${banca.data}T00:00:00Z`);
  if (!Number.isFinite(quando)) return null;

  const possibili = aMano.filter((c) => {
    if (c.kind !== verso || c.amount_cents !== importo) return false;
    const suo = Date.parse(`${c.date}T00:00:00Z`);
    if (!Number.isFinite(suo)) return false;
    return Math.abs(suo - quando) <= GIORNI_TOLLERANZA * 86_400_000;
  });

  return possibili.length === 1 ? possibili[0].id : null;
}

/* --------------------------------- quando la banca spezza un movimento */

/**
 * Quante righe della banca si provano a sommare al massimo.
 *
 * Tre: un acquisto spezzato in due o tre addebiti è quello che fa Fineco con i
 * titoli, oltre si entra nel territorio delle coincidenze — più righe si
 * prendono, più è facile che una somma torni per caso.
 */
export const PEZZI_MASSIMI = 3;

/** Oltre questo numero di righe vicine non si prova nemmeno: sarebbero troppe combinazioni. */
const VICINE_MASSIME = 15;

/**
 * Quanto devono avere in comune le descrizioni dei pezzi.
 *
 * I pezzi di uno stesso acquisto si somigliano all'inizio e cambiano in coda:
 * «Compravendita Titoli Ishs Cr Wd Usd-Ac Qta/Val.nom. 1,000000» e la stessa
 * riga con «3,000000». Dodici caratteri in comune bastano a distinguerli da
 * due spese diverse che per caso sommano a un tuo movimento — un Amazon da 20
 * e un bar da 30 non hanno niente in comune, e quelli non si devono toccare.
 */
export const PREFISSO_MINIMO = 12;

export type Pezzo = { riferimento: string; centesimi: number; data: string; descrizione: string };

/** Quanti caratteri iniziali hanno in comune tutte queste descrizioni. */
function prefissoComune(testi: string[]): number {
  const puliti = testi.map((t) => t.toLowerCase().replace(/\s+/g, " ").trim());
  let n = 0;
  while (n < puliti[0].length && puliti.every((t) => t[n] === puliti[0][n])) n++;
  return n;
}

export type Spezzato = { id: number; riferimenti: string[] };

/** Tutti i gruppi da `min` a `max` elementi. */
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

/**
 * Un tuo movimento che la banca ha pubblicato **spezzato in più righe**.
 *
 * `stessoMovimento` sa accoppiare una riga della banca a un tuo movimento, e
 * tanto basta per una spesa normale. Ma un acquisto di titoli da 520 € Fineco
 * lo manda come due addebiti, 130 e 390: nessuna riga da sola somiglia al tuo
 * movimento, quindi finivano entrambe fra quelle da confermare — e confermarle
 * avrebbe contato l'acquisto due volte, una dalla tua registrazione in
 * Investimenti e una dalla banca.
 *
 * Quali tuoi movimenti offrirle lo decide chi la chiama, e non è un dettaglio:
 * l'app le passa solo quelli nati da un acquisto in Investimenti, perché è lì
 * che la banca spezza. Darle tutti i movimenti scritti a mano la renderebbe
 * pericolosa — due spese da 20 € nello stesso giorno e una tua spesa da
 * 40 € lì accanto tornerebbero, pur essendo cose diverse.
 *
 * Si guardano solo le righe nuove, dello stesso verso, dello stesso giorno,
 * con descrizioni che si somigliano, e la somma deve tornare **esatta**. Nel dubbio non si scegli: se un tuo movimento
 * si potrebbe spiegare con due gruppi diversi, o se la stessa riga della banca
 * servirebbe a due movimenti, quell'abbinamento si butta e resta da guardare a
 * te. Meglio due righe da sistemare a mano che un acquisto attaccato al
 * movimento sbagliato.
 */
export function movimentiSpezzati(banca: Pezzo[], aMano: Candidata[]): Spezzato[] {
  const candidati: Spezzato[] = [];

  for (const nostro of aMano) {
    const suo = Date.parse(`${nostro.date}T00:00:00Z`);
    if (!Number.isFinite(suo)) continue;

    const vicine = banca.filter((b) => {
      const verso = b.centesimi > 0 ? "income" : "expense";
      if (verso !== nostro.kind) return false;
      const quando = Date.parse(`${b.data}T00:00:00Z`);
      if (!Number.isFinite(quando)) return false;
      return Math.abs(suo - quando) <= GIORNI_TOLLERANZA * 86_400_000;
    });
    if (vicine.length < 2 || vicine.length > VICINE_MASSIME) continue;

    for (const gruppo of gruppi(vicine, 2, PEZZI_MASSIMI)) {
      const somma = gruppo.reduce((s, b) => s + Math.abs(b.centesimi), 0);
      if (somma !== nostro.amount_cents) continue;

      // I pezzi di un unico movimento la banca li pubblica insieme: date
      // diverse vogliono dire due cose diverse che per caso fanno quella cifra.
      if (gruppo.some((b) => b.data !== gruppo[0].data)) continue;

      // E si somigliano: senza questo, un Amazon da 20 € e un bar da 30 €
      // diventerebbero «il tuo movimento da 50 €» solo perché la somma torna.
      if (prefissoComune(gruppo.map((b) => b.descrizione)) < PREFISSO_MINIMO) continue;

      candidati.push({ id: nostro.id, riferimenti: gruppo.map((b) => b.riferimento) });
    }
  }

  // Si tiene solo quello che ha una risposta sola: un movimento spiegabile in
  // due modi, o una riga della banca che servirebbe a due movimenti, non è un
  // abbinamento — è un dubbio.
  const quanteVolteIlMovimento = new Map<number, number>();
  const quanteVolteLaRiga = new Map<string, number>();
  for (const c of candidati) {
    quanteVolteIlMovimento.set(c.id, (quanteVolteIlMovimento.get(c.id) ?? 0) + 1);
    for (const r of c.riferimenti) quanteVolteLaRiga.set(r, (quanteVolteLaRiga.get(r) ?? 0) + 1);
  }

  return candidati.filter(
    (c) =>
      quanteVolteIlMovimento.get(c.id) === 1 &&
      c.riferimenti.every((r) => quanteVolteLaRiga.get(r) === 1),
  );
}

/** Divide il mucchio in «li registro io» e «li guardi tu». */
export function separa<T extends Candidato>(righe: T[]): { automatici: T[]; daVedere: T[] } {
  const automatici: T[] = [];
  const daVedere: T[] = [];
  for (const r of righe) (sicuro(r) ? automatici : daVedere).push(r);
  return { automatici, daVedere };
}
