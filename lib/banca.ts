import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DATA_DIR } from "./db";

/**
 * Collegamento alle banche tramite Enable Banking (PSD2).
 *
 * L'app non vede mai le credenziali della banca: l'accesso lo fai sul sito
 * della banca, che restituisce a Enable Banking il permesso di **leggere** i
 * movimenti. Qui restano solo un identificativo di sessione e la chiave privata
 * dell'applicazione, che sta in `data/` e non esce dal computer.
 */

const BASE = "https://api.enablebanking.com";

/** Il file della chiave si chiama come l'identificativo dell'applicazione. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type Configurazione = { appId: string; chiave: string };

/** Errore già scritto in italiano, pronto da mostrare. */
export class ErroreBanca extends Error {}

/**
 * Cerca la chiave dentro `data/`. Non c'è niente da configurare a mano: basta
 * che il file `.pem` scaricato da Enable Banking sia lì dentro.
 */
export function configurazione(): Configurazione | null {
  let file: string[];
  try {
    file = fs.readdirSync(DATA_DIR);
  } catch {
    return null;
  }
  const pem = file.find((f) => f.endsWith(".pem") && UUID.test(path.basename(f, ".pem")));
  if (!pem) return null;
  return { appId: path.basename(pem, ".pem"), chiave: path.join(DATA_DIR, pem) };
}

export function collegamentoConfigurato(): boolean {
  return configurazione() !== null;
}

/* ------------------------------------------------------------------- gettone */

const b64 = (v: string) => Buffer.from(v).toString("base64url");

// Il gettone vale un'ora: lo teniamo da parte invece di rifirmarlo a ogni
// chiamata, che vuol dire rileggere la chiave dal disco ogni volta.
let cache: { appId: string; jwt: string; scade: number } | null = null;

function gettone(c: Configurazione): string {
  const adesso = Math.floor(Date.now() / 1000);
  if (cache && cache.appId === c.appId && cache.scade > adesso + 60) return cache.jwt;

  const testa = b64(JSON.stringify({ typ: "JWT", alg: "RS256", kid: c.appId }));
  const corpo = b64(
    JSON.stringify({
      iss: "enablebanking.com",
      aud: "api.enablebanking.com",
      iat: adesso,
      exp: adesso + 3600,
    }),
  );

  let firma: string;
  try {
    firma = crypto
      .createSign("RSA-SHA256")
      .update(`${testa}.${corpo}`)
      .sign(fs.readFileSync(c.chiave), "base64url");
  } catch {
    throw new ErroreBanca(
      "La chiave dentro data/ non è leggibile. Riscarica il file .pem da Enable Banking.",
    );
  }

  const jwt = `${testa}.${corpo}.${firma}`;
  cache = { appId: c.appId, jwt, scade: adesso + 3600 };
  return jwt;
}

/* ------------------------------------------------------------ intestazioni */

/** Ogni quanto tornare a chiedere qual è il nostro indirizzo pubblico. */
const ORE_VALIDITA_IP = 6;

let ipCache: { valore: string; scade: number } | null = null;

/** L'indirizzo del Mac dentro casa: serve solo come ripiego. */
function ipDiRete(): string {
  for (const schede of Object.values(os.networkInterfaces())) {
    for (const s of schede ?? []) {
      if (s.family === "IPv4" && !s.internal) return s.address;
    }
  }
  return "127.0.0.1";
}

/**
 * L'indirizzo IP con cui esci su internet.
 *
 * La direttiva PSD2 obbliga a inoltrare alla banca l'IP di chi sta davanti
 * allo schermo. Qui c'era un errore: mandavamo l'indirizzo del Mac **dentro
 * casa** (192.168.x.x), che per la banca non vuol dire niente. Fineco e
 * Revolut lo accettavano lo stesso, buddybank no — e rispondeva soltanto
 * «Unknown error», quindi non c'era modo di indovinarlo dal codice.
 *
 * Va chiesto a un servizio esterno: dall'interno della rete di casa non c'è
 * modo di saperlo. Quel servizio vede il nostro indirizzo, che vedrebbe
 * comunque per il solo fatto di ricevere la richiesta, e nient'altro.
 */
async function ipPubblico(): Promise<string> {
  if (ipCache && ipCache.scade > Date.now()) return ipCache.valore;

  const VALIDO = /^\d{1,3}(\.\d{1,3}){3}$/;
  for (const fonte of ["https://api.ipify.org", "https://icanhazip.com", "https://ifconfig.me/ip"]) {
    try {
      const res = await fetch(fonte, { signal: AbortSignal.timeout(4000), cache: "no-store" });
      if (!res.ok) continue;
      const valore = (await res.text()).trim();
      if (!VALIDO.test(valore)) continue;
      ipCache = { valore, scade: Date.now() + ORE_VALIDITA_IP * 3_600_000 };
      return valore;
    } catch {
      // Fonte non raggiungibile: si prova la prossima.
    }
  }

  // Senza internet resta l'indirizzo di casa: meglio di niente per le banche
  // che non lo controllano, e comunque la chiamata fallirebbe lo stesso.
  return ipDiRete();
}

/* -------------------------------------------------------------------- chiamate */

/** Tira fuori il messaggio d'errore dal corpo della risposta, comunque sia fatto. */
function messaggioErrore(corpo: unknown): string {
  if (typeof corpo === "string") return corpo.slice(0, 300);
  if (corpo && typeof corpo === "object") {
    const o = corpo as Record<string, unknown>;

    // «ASPSP_ERROR / Unknown error» vuol dire che l'errore arriva dalla banca e
    // non da noi: nessun parametro lo cambia, e detto così non aiuta nessuno.
    if (o.error === "ASPSP_ERROR") {
      return (
        "La banca non ha risposto correttamente. Non dipende dall'app: succede con le banche " +
        "ancora in prova. Riprova più tardi, e nel frattempo per quel conto puoi usare " +
        "l'importazione dell'estratto conto."
      );
    }

    for (const k of ["message", "detail", "error", "error_description"]) {
      if (typeof o[k] === "string" && o[k]) return (o[k] as string).slice(0, 300);
    }
  }
  return "";
}

async function api<T>(
  percorso: string,
  opzioni: { metodo?: string; corpo?: unknown } = {},
): Promise<T> {
  const c = configurazione();
  if (!c) {
    throw new ErroreBanca(
      "Manca la chiave dell'applicazione: metti il file .pem di Enable Banking dentro la cartella data/.",
    );
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${gettone(c)}`,
    "psu-ip-address": await ipPubblico(),
    "psu-user-agent": "Finanze (app personale)",
  };
  if (opzioni.corpo !== undefined) headers["Content-Type"] = "application/json";

  let res: Response;
  try {
    res = await fetch(`${BASE}${percorso}`, {
      method: opzioni.metodo ?? (opzioni.corpo !== undefined ? "POST" : "GET"),
      headers,
      body: opzioni.corpo !== undefined ? JSON.stringify(opzioni.corpo) : undefined,
      cache: "no-store",
      // Le banche dietro Enable Banking a volte non rispondono affatto. Senza un
      // limite, «Controlla adesso» resta a girare a vuoto per minuti e sembra
      // che sia l'app a essersi piantata. Trenta secondi sono larghi: le
      // richieste di movimenti su più pagine sono lente per natura.
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new ErroreBanca("Enable Banking non risponde. Controlla la connessione e riprova.");
  }

  const testo = await res.text();
  let dati: unknown = null;
  try {
    dati = testo ? JSON.parse(testo) : null;
  } catch {
    dati = testo;
  }

  if (!res.ok) {
    const dettaglio = messaggioErrore(dati);
    if (res.status === 401) {
      throw new ErroreBanca(
        `La chiave non viene accettata: controlla che il file .pem in data/ sia quello dell'applicazione ${c.appId}.${dettaglio ? ` (${dettaglio})` : ""}`,
      );
    }
    if (res.status === 403) {
      throw new ErroreBanca(
        `Accesso negato. Di solito vuol dire che l'applicazione è ancora «Inactive»: nel pannello Enable Banking usa «Activate by linking accounts».${dettaglio ? ` (${dettaglio})` : ""}`,
      );
    }
    throw new ErroreBanca(dettaglio || `Enable Banking ha risposto con un errore (${res.status}).`);
  }

  return dati as T;
}

/* ----------------------------------------------------------- applicazione */

export type DatiApplicazione = {
  nome: string;
  attiva: boolean;
  /** Gli indirizzi di ritorno registrati sul pannello Enable Banking. */
  ritorni: string[];
  produzione: boolean;
};

/**
 * Chi siamo, secondo Enable Banking. Serve soprattutto per l'indirizzo di
 * ritorno: è già registrato là, non ha senso farlo riscrivere a mano.
 */
export async function datiApplicazione(): Promise<DatiApplicazione> {
  const r = await api<{
    name?: string;
    active?: boolean;
    redirect_urls?: string[];
    environment?: string;
  }>("/application");
  return {
    nome: r.name ?? "",
    attiva: r.active === true,
    ritorni: r.redirect_urls ?? [],
    produzione: (r.environment ?? "").toUpperCase() === "PRODUCTION",
  };
}

/* ---------------------------------------------------------------------- banche */

export type Banca = {
  nome: string;
  paese: string;
  logo: string;
  /** Per quanti giorni al massimo la banca lascia valido il permesso. */
  giorniMax: number;
  beta: boolean;
};

type AspspApi = {
  name?: string;
  country?: string;
  logo?: string;
  maximum_consent_validity?: number;
  beta?: boolean;
  psu_types?: string[];
};

/** L'elenco delle banche di un paese che si possono collegare. */
export async function elencoBanche(paese = "IT"): Promise<Banca[]> {
  const r = await api<{ aspsps?: AspspApi[] }>(
    `/aspsps?country=${encodeURIComponent(paese)}&psu_type=personal`,
  );
  return (r.aspsps ?? [])
    .filter((a) => a.name)
    .map((a) => ({
      nome: a.name as string,
      paese: a.country ?? paese,
      logo: a.logo ?? "",
      // L'API dà i secondi; la regola europea si ferma comunque a 180 giorni.
      giorniMax: Math.min(180, Math.floor((a.maximum_consent_validity ?? 0) / 86_400) || 90),
      beta: a.beta === true,
    }))
    .sort((a, b) => a.nome.localeCompare(b.nome, "it"));
}

/* ------------------------------------------------------------- autorizzazione */

/**
 * Primo passo: chiede a Enable Banking l'indirizzo del sito della banca dove
 * fare l'accesso. Il permesso è di sola lettura e scade da solo.
 */
export async function avviaAutorizzazione(opz: {
  nome: string;
  paese: string;
  redirect: string;
  stato: string;
  giorni: number;
}): Promise<{ url: string }> {
  const scadenza = new Date(Date.now() + opz.giorni * 86_400_000);
  const r = await api<{ url?: string }>("/auth", {
    corpo: {
      access: { valid_until: scadenza.toISOString().replace(/\.\d{3}Z$/, ".000+00:00") },
      aspsp: { name: opz.nome, country: opz.paese },
      state: opz.stato,
      redirect_url: opz.redirect,
      psu_type: "personal",
    },
  });
  if (!r.url) throw new ErroreBanca("Enable Banking non ha restituito l'indirizzo della banca.");
  return { url: r.url };
}

export type ContoBanca = {
  uid: string;
  iban: string;
  nome: string;
  valuta: string;
};

export type Sessione = {
  sessionId: string;
  bancaNome: string;
  bancaPaese: string;
  validoFino: string;
  conti: ContoBanca[];
};

type ContoApi = {
  uid?: string;
  name?: string;
  product?: string;
  details?: string;
  currency?: string;
  account_id?: { iban?: string; other?: { identification?: string } };
};

/**
 * Secondo passo: il codice che la banca rimanda diventa una sessione, e con
 * essa l'elenco dei conti che hai autorizzato.
 */
export async function creaSessione(code: string): Promise<Sessione> {
  const r = await api<{
    session_id?: string;
    accounts?: Array<ContoApi | string>;
    aspsp?: { name?: string; country?: string };
    access?: { valid_until?: string };
  }>("/sessions", { corpo: { code } });

  if (!r.session_id) throw new ErroreBanca("Enable Banking non ha restituito la sessione.");

  const conti: ContoBanca[] = (r.accounts ?? []).map((a) => {
    if (typeof a === "string") return { uid: a, iban: "", nome: "", valuta: "EUR" };
    return {
      uid: a.uid ?? "",
      iban: a.account_id?.iban ?? a.account_id?.other?.identification ?? "",
      nome: a.name ?? a.product ?? a.details ?? "",
      valuta: a.currency ?? "EUR",
    };
  });

  return {
    sessionId: r.session_id,
    bancaNome: r.aspsp?.name ?? "",
    bancaPaese: r.aspsp?.country ?? "IT",
    validoFino: (r.access?.valid_until ?? "").slice(0, 10),
    conti: conti.filter((c) => c.uid),
  };
}

/* ------------------------------------------------------------------ movimenti */

export type MovimentoBanca = {
  /** Riferimento della banca: serve a non reimportare due volte la stessa riga. */
  riferimento: string;
  data: string;
  descrizione: string;
  /** Positivo = entrata, negativo = uscita. */
  centesimi: number;
  /**
   * Autorizzato ma non ancora contabilizzato. I soldi sono usciti, ma
   * l'importo può ancora cambiare — cambio valuta, mance, cauzioni — e in
   * rari casi l'operazione viene annullata.
   */
  sospeso: boolean;
  /** L'IBAN a cui sono andati i soldi, se la banca lo dice. Vuoto altrimenti. */
  ibanDestinatario: string;
};

type MovimentoApi = {
  entry_reference?: string;
  transaction_amount?: { amount?: string; currency?: string };
  credit_debit_indicator?: string;
  status?: string;
  booking_date?: string;
  value_date?: string;
  transaction_date?: string;
  creditor?: { name?: string };
  creditor_account?: { iban?: string | null } | null;
  debtor?: { name?: string };
  remittance_information?: string[];
  note?: string;
};

/** Mette insieme la descrizione più leggibile fra quelle che manda la banca. */
function descrizione(m: MovimentoApi): string {
  const pezzi = [
    ...(m.remittance_information ?? []),
    m.creditor?.name ?? "",
    m.debtor?.name ?? "",
    m.note ?? "",
  ]
    .map((p) => String(p).replace(/\s+/g, " ").trim())
    .filter(Boolean);

  // Le banche ripetono spesso lo stesso testo in più campi.
  const viste = new Set<string>();
  const unici = pezzi.filter((p) => {
    const k = p.toLowerCase();
    if (viste.has(k)) return false;
    viste.add(k);
    return true;
  });

  return unici.join(" · ").slice(0, 200) || "Movimento";
}

function centesimi(m: MovimentoApi): number | null {
  const grezzo = Number(m.transaction_amount?.amount);
  if (!Number.isFinite(grezzo) || grezzo === 0) return null;
  const valore = Math.round(Math.abs(grezzo) * 100);
  // Alcune banche mandano già il segno, altre solo l'indicatore: fidiamoci di
  // quest'ultimo quando c'è, altrimenti del segno.
  const uscita = m.credit_debit_indicator
    ? m.credit_debit_indicator.toUpperCase() === "DBIT"
    : grezzo < 0;
  return uscita ? -valore : valore;
}

const ISO = /^\d{4}-\d{2}-\d{2}/;

/**
 * Scarica i movimenti di un conto a partire da una data. L'API risponde a
 * pagine: si va avanti finché restituisce una chiave di continuazione.
 */
export async function movimentiConto(uid: string, dal: string): Promise<MovimentoBanca[]> {
  const out: MovimentoBanca[] = [];
  let chiave = "";

  for (let pagina = 0; pagina < 20; pagina++) {
    const q = new URLSearchParams({ date_from: dal });
    if (chiave) q.set("continuation_key", chiave);

    const r = await api<{ transactions?: MovimentoApi[]; continuation_key?: string }>(
      `/accounts/${encodeURIComponent(uid)}/transactions?${q}`,
    );

    for (const m of r.transactions ?? []) {
      // Quelli in sospeso passano, ma segnati: sono soldi già usciti, e
      // aspettare due giorni per vederli non aiuta nessuno. Sta a chi guarda
      // decidere se registrarli subito.
      const sospeso = !!m.status && m.status.toUpperCase() !== "BOOK";

      const cent = centesimi(m);
      // Una spesa in sospeso spesso non ha ancora la data di contabilizzazione.
      const data = m.booking_date ?? m.value_date ?? m.transaction_date ?? "";
      if (cent === null || !ISO.test(data)) continue;

      out.push({
        riferimento: m.entry_reference ?? "",
        data: data.slice(0, 10),
        descrizione: descrizione(m),
        centesimi: cent,
        sospeso,
        // Non tutte le banche lo mandano (Buddybank no), ma quando c'è è
        // l'unico modo sicuro di sapere dove sono andati i soldi.
        ibanDestinatario: m.creditor_account?.iban ?? "",
      });
    }

    chiave = r.continuation_key ?? "";
    if (!chiave) break;
  }

  return out.sort((a, b) => a.data.localeCompare(b.data));
}

/** Il saldo che la banca dichiara adesso, in centesimi. */
export async function saldoConto(uid: string): Promise<number | null> {
  const r = await api<{
    balances?: Array<{ balance_amount?: { amount?: string }; balance_type?: string }>;
  }>(`/accounts/${encodeURIComponent(uid)}/balances`);

  const lista = r.balances ?? [];
  // «CLBD» è il saldo contabile di fine giornata: è quello che vedi in app.
  const scelto =
    lista.find((b) => (b.balance_type ?? "").toUpperCase() === "CLBD") ??
    lista.find((b) => (b.balance_type ?? "").toUpperCase() === "ITAV") ??
    lista[0];

  const v = Number(scelto?.balance_amount?.amount);
  return Number.isFinite(v) ? Math.round(v * 100) : null;
}
