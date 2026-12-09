import crypto from "node:crypto";

/**
 * Le regole per leggere Kraken, senza rete e senza database: come si firma una
 * richiesta e come uno scambio di Kraken diventa un acquisto nell'app. Così si
 * provano una per una con `node --test`; chiamate e salvataggi stanno in
 * `lib/kraken.ts`.
 */

/**
 * La firma che Kraken chiede su ogni richiesta privata.
 *
 * HMAC-SHA512, con la chiave privata decodificata da base64, di: percorso +
 * SHA-256(nonce + corpo della richiesta). Sbagliare un pezzo qualunque dà lo
 * stesso errore generico, quindi la formula è provata contro l'esempio della
 * documentazione di Kraken.
 */
export function firma(percorso: string, nonce: string, corpo: string, segreto: string): string {
  const impronta = crypto.createHash("sha256").update(nonce + corpo).digest();
  return crypto
    .createHmac("sha512", Buffer.from(segreto, "base64"))
    .update(Buffer.concat([Buffer.from(percorso), impronta]))
    .digest("base64");
}

/** Il giorno, in Italia, in cui è avvenuto uno scambio. */
export function giornoItaliano(secondi: number): string {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Rome",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(secondi * 1000));
}

/** Una voce del registro di Kraken (`Ledgers`). I numeri arrivano come testo. */
export type VoceRegistro = {
  refid: string;
  time: number;
  type: string;
  subtype?: string;
  asset: string;
  amount: string;
  fee: string;
};

export type Acquisto = {
  /** Il riferimento con cui non si importa due volte lo stesso scambio. */
  rif: string;
  simbolo: string;
  /** Quanto è arrivato **davvero**, commissione già tolta se presa in crypto. */
  quantita: number;
  prezzo: number;
  /** La commissione in euro, qualunque valuta Kraken abbia usato per prenderla. */
  commissione: number;
  data: string;
  /** Una nota diversa da quella di un acquisto normale, per i bonus. */
  nota?: string;
  /**
   * Una ricompensa: crypto regalate, non comprate. Il prezzo qui è zero perché
   * il registro non dice quanto valevano; il valore lo mette chi importa, con
   * il prezzo del momento, e ne fa anche un'entrata.
   */
  ricompensa?: boolean;
};

/**
 * La commissione di rete di un prelievo verso un tuo wallet.
 *
 * Spostare bitcoin da Kraken a Xverse non cambia quanti ne hai — tranne la
 * commissione, che se ne va. È l'unica cosa da registrare, e si registra come
 * le altre commissioni di rete che hai già: una «vendita» a prezzo zero,
 * esclusa dal Fisco, perché spostare monete tue non è una cessione.
 */
export type CommissioneRete = {
  rif: string;
  simbolo: string;
  quantita: number;
  data: string;
};

/** Dal codice di Kraken a quello dell'app: XXBT e XBT sono BTC, ZEUR è l'euro. */
export function simboloDaAsset(asset: string): string | null {
  let a = String(asset ?? "").toUpperCase();
  if (a === "ZEUR" || a === "EUR") return "EUR";
  if (a.length === 4 && (a.startsWith("X") || a.startsWith("Z"))) a = a.slice(1);
  if (a === "XBT") return "BTC";
  return a || null;
}

/** Quante voci recenti fuori dagli scambi si segnalano: le vecchie sono storia. */
const GIORNI_DA_SEGNALARE = 30;

/**
 * Dal registro di Kraken agli acquisti da registrare.
 *
 * Si legge il **registro** e non lo storico degli scambi perché è lì che si
 * vede cosa è entrato e uscito davvero. Lo storico dice «commissione 1,00 €»,
 * ma non dice che Kraken l'ha presa **in bitcoin**: importata come euro pagato
 * in più, aveva fatto spendere all'app 401,60 € su 400 depositati, e contato
 * 0,00002751 BTC che sul conto non sono mai arrivati.
 *
 * Ogni scambio sono due voci con lo stesso riferimento, una in euro e una in
 * crypto. Da lì: quantità = crypto arrivata meno la commissione in crypto;
 * prezzo = euro dati / crypto lorda; commissione = tutto quello che è costato
 * in più rispetto a quel prezzo, in euro. Così euro spesi e crypto tenute
 * tornano al centesimo e al satoshi con Kraken, in qualunque valuta abbia
 * preso la commissione.
 */
export function daRegistro(
  voci: VoceRegistro[],
  adesso = Date.now(),
): { acquisti: Acquisto[]; commissioni: CommissioneRete[]; saltati: string[] } {
  const acquisti: Acquisto[] = [];
  const commissioni: CommissioneRete[] = [];
  const saltati: string[] = [];

  const scambi = new Map<string, VoceRegistro[]>();
  for (const v of voci) {
    if (v.type === "trade") {
      const gruppo = scambi.get(v.refid);
      if (gruppo) gruppo.push(v);
      else scambi.set(v.refid, [v]);
      continue;
    }

    // Euro che entrano o escono: sono i bonifici, e quelli li segue la banca.
    const simbolo = simboloDaAsset(v.asset);
    if (simbolo === "EUR" && (v.type === "deposit" || v.type === "withdrawal")) continue;

    // Un prelievo di crypto: quello che si sposta resta tuo, la commissione no.
    // Viene prima del filtro sulle date: una commissione va registrata anche se
    // l'app la vede per la prima volta dopo mesi. Se invece i bitcoin non sono
    // andati a un tuo wallet ma a qualcun altro, qui non si può sapere: se ne
    // accorge il riquadro Wallet Bitcoin, perché su Xverse non arrivano.
    // Una ricompensa di Kraken — per aver invitato qualcuno, o regalata — sono
    // crypto che entrano senza averle pagate. Senza registrarle, il riquadro
    // dei bitcoin segnava una differenza proprio della loro cifra. Anche questo
    // è un fatto, non una cosa da guardare: niente filtro sulle date.
    if (v.type === "reward" && simbolo && simbolo !== "EUR") {
      const netto = Number(v.amount) - Number(v.fee || 0);
      if (Number.isFinite(netto) && netto > 0) {
        acquisti.push({
          rif: `kraken:${v.refid}`,
          simbolo,
          quantita: Math.round(netto * 1e8) / 1e8,
          prezzo: 0,
          commissione: 0,
          data: giornoItaliano(v.time),
          nota: `Ricompensa Kraken${v.subtype ? ` (${v.subtype})` : ""}`,
          ricompensa: true,
        });
      }
      continue;
    }

    if (v.type === "withdrawal" && simbolo && simbolo !== "EUR") {
      const comm = Number(v.fee);
      if (Number.isFinite(comm) && comm > 0) {
        commissioni.push({
          rif: `kraken:${v.refid}`,
          simbolo,
          quantita: Math.round(comm * 1e8) / 1e8,
          data: giornoItaliano(v.time),
        });
      }
      continue;
    }

    // Tutto il resto — un bonus, un deposito di crypto — non è un acquisto, ma
    // cambia quanto hai: va detto, finché è recente. Il bonus, quando
    // arriverà, comparirà qui.
    if ((adesso / 1000 - v.time) / 86_400 > GIORNI_DA_SEGNALARE) continue;
    const quanto = Number(v.amount);
    const cosa = `${v.type}${v.subtype ? ` (${v.subtype})` : ""} ${quanto > 0 ? "+" : ""}${quanto} ${simbolo}`;
    saltati.push(`${cosa} del ${giornoItaliano(v.time)}: da registrare a mano`);
  }

  for (const [refid, gruppo] of scambi) {
    const euro = gruppo.filter((v) => simboloDaAsset(v.asset) === "EUR");
    const crypto = gruppo.filter((v) => simboloDaAsset(v.asset) !== "EUR");
    if (euro.length !== 1 || crypto.length !== 1) {
      saltati.push(`scambio ${refid}: non è fra euro e una crypto, da registrare a mano`);
      continue;
    }
    const e = euro[0];
    const c = crypto[0];
    const simbolo = simboloDaAsset(c.asset);
    const lordo = Number(c.amount);
    const commCrypto = Number(c.fee);
    const euroDati = -Number(e.amount);
    const commEuro = Number(e.fee);
    if (
      !simbolo ||
      ![lordo, commCrypto, euroDati, commEuro].every(Number.isFinite) ||
      commCrypto < 0 ||
      commEuro < 0
    ) {
      saltati.push(`scambio ${refid}: numeri illeggibili`);
      continue;
    }

    if (lordo < 0 || euroDati < 0) {
      saltati.push(
        `vendita di ${-lordo} ${simbolo} del ${giornoItaliano(c.time)}: da registrare a mano`,
      );
      continue;
    }
    if (!(lordo > 0) || !(euroDati > 0)) {
      saltati.push(`scambio ${refid}: numeri illeggibili`);
      continue;
    }

    const quantita = lordo - commCrypto;
    const prezzo = euroDati / lordo;
    const spesi = euroDati + commEuro;
    // Quello che è costato oltre il prezzo, cioè la commissione in euro. Gli
    // arrotondamenti possono farla scendere di un soffio sotto zero.
    const commissione = Math.max(0, spesi - quantita * prezzo);

    acquisti.push({
      rif: `kraken:${refid}`,
      simbolo,
      quantita: Math.round(quantita * 1e8) / 1e8,
      prezzo,
      commissione,
      data: giornoItaliano(c.time),
    });
  }

  return { acquisti, commissioni, saltati };
}

/** Un bonifico in euro arrivato su Kraken, come lo scrive il registro. */
export type DepositoEuro = { rif: string; data: string; centesimi: number };

/**
 * I bonifici in euro arrivati su Kraken.
 *
 * Servono a riconoscere dall'altra parte il bonifico che li ha mandati. Una
 * banca che non dice a chi va il bonifico (Buddybank) e una causale senza la
 * parola «kraken» bastavano a far finire 1.500 € fra le spese: ma Kraken sa
 * benissimo quanti euro sono arrivati e quando, e questo basta.
 */
export function depositiEuro(voci: VoceRegistro[]): DepositoEuro[] {
  const fuori: DepositoEuro[] = [];
  for (const v of voci) {
    if (v.type !== "deposit" || simboloDaAsset(v.asset) !== "EUR") continue;
    const euro = Number(v.amount);
    if (!Number.isFinite(euro) || euro <= 0) continue;
    fuori.push({ rif: `kraken:${v.refid}`, data: giornoItaliano(v.time), centesimi: Math.round(euro * 100) });
  }
  return fuori;
}
