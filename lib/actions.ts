"use server";

import crypto from "node:crypto";
import { refresh } from "next/cache";
import { proponiAbbinamento } from "./abbina";
import {
  avviaAutorizzazione,
  type Banca,
  collegamentoConfigurato,
  creaSessione,
  datiApplicazione,
  elencoBanche,
  ErroreBanca,
  movimentiConto,
  saldoConto,
} from "./banca";
import {
  attesaPin,
  dimenticaSblocco,
  impostaPin,
  pinCorretto,
  ricordaSblocco,
  tentativoRiuscito,
  tentativoSbagliato,
  togliPin,
} from "./blocco";
import { CHIAVE_ALLOCAZIONE, CLASSI, normalizzaBersaglio } from "./allocazione";
import { rivisto, separa, stessoMovimento } from "./autoconferma";
import { aggiungiPeriodi } from "./cadenze";
import { all, getDb, getSetting, one, run, setSetting } from "./db";
import {
  chiaveDescrizione,
  indovinaCategoria,
  indovinaConFonte,
  type RegolaImparata,
} from "./importa";
import {
  eliminaOperazioneInvestimento,
  eliminaTitoloConMovimenti,
  salvaOperazioneInvestimento,
} from "./investimenti-conti";
import { leggiPiano, rimandaAvviso, salvaPiano } from "./liquidita";
import { fmtCents, parseAmount, todayIso, toCents } from "./money";
import { normalizzaPiano } from "./obbligazioni";
import { getAccounts, getCategories } from "./queries";
import { impostaRete } from "./rete";
import {
  collega,
  ErroreTelegram,
  leggiConfig,
  leggiMessaggi,
  scrivi,
  spegniTelegram,
} from "./telegram";
import type { Asset, Trade } from "./types";
import { indirizzoValido } from "./wallet";

export type ActionResult = { ok: boolean; error?: string };

const OK: ActionResult = { ok: true };
const fail = (error: string): ActionResult => ({ ok: false, error });

/**
 * Ridisegna le pagine aperte dopo una modifica.
 *
 * Serve solo dentro una richiesta del browser. Il motore di sottofondo chiama
 * le stesse funzioni senza che nessuno stia guardando, e lì non c'è niente da
 * ridisegnare: se fallisse, si porterebbe dietro un lavoro già fatto e scritto
 * nel database.
 */
function aggiorna() {
  try {
    refresh();
  } catch {
    /* fuori da una richiesta non c'è nessuna pagina da aggiornare */
  }
}

function str(fd: FormData, key: string) {
  const v = fd.get(key);
  return typeof v === "string" ? v.trim() : "";
}

function num(fd: FormData, key: string) {
  return parseAmount(str(fd, key));
}

function intOrNull(fd: FormData, key: string) {
  const v = str(fd, key);
  if (!v) return null;
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function dateOr(fd: FormData, key: string) {
  const v = str(fd, key);
  return ISO_DATE.test(v) ? v : todayIso();
}

/** Come `dateOr`, ma una data mancante resta vuota invece di diventare oggi. */
function dateOrEmpty(fd: FormData, key: string) {
  const v = str(fd, key);
  return ISO_DATE.test(v) ? v : "";
}

/* ------------------------------------------------------------- movimenti */

export async function createTransaction(fd: FormData): Promise<ActionResult> {
  const kind = str(fd, "kind") === "income" ? "income" : "expense";
  const amount = num(fd, "amount");
  if (!Number.isFinite(amount) || amount <= 0) return fail("Inserisci un importo valido.");

  run(
    `INSERT INTO transactions (kind, amount_cents, date, category_id, account_id, note)
     VALUES (?, ?, ?, ?, ?, ?)`,
    kind,
    toCents(Math.abs(amount)),
    dateOr(fd, "date"),
    intOrNull(fd, "category_id"),
    intOrNull(fd, "account_id"),
    str(fd, "note").slice(0, 300),
  );
  aggiorna();
  return OK;
}

export async function updateTransaction(fd: FormData): Promise<ActionResult> {
  const id = intOrNull(fd, "id");
  if (!id) return fail("Movimento non trovato.");
  const investimento = one<{ investment_trade_id: number | null }>(
    "SELECT investment_trade_id FROM transactions WHERE id = ?",
    id,
  );
  if (investimento?.investment_trade_id) {
    return fail("Questo movimento si modifica dalla relativa operazione in Investimenti.");
  }
  const amount = num(fd, "amount");
  if (!Number.isFinite(amount) || amount <= 0) return fail("Inserisci un importo valido.");

  run(
    `UPDATE transactions
        SET kind = ?, amount_cents = ?, date = ?, category_id = ?, account_id = ?, note = ?
      WHERE id = ?`,
    str(fd, "kind") === "income" ? "income" : "expense",
    toCents(Math.abs(amount)),
    dateOr(fd, "date"),
    intOrNull(fd, "category_id"),
    intOrNull(fd, "account_id"),
    str(fd, "note").slice(0, 300),
    id,
  );
  aggiorna();
  return OK;
}

export async function deleteTransaction(id: number): Promise<ActionResult> {
  if (!Number.isInteger(id)) return fail("Movimento non trovato.");
  const investimento = one<{ investment_trade_id: number | null }>(
    "SELECT investment_trade_id FROM transactions WHERE id = ?",
    id,
  );
  if (investimento?.investment_trade_id) {
    return fail("Questo movimento si modifica dalla relativa operazione in Investimenti.");
  }
  run("DELETE FROM transactions WHERE id = ?", id);
  aggiorna();
  return OK;
}

/* ------------------------------------------------ import estratti conto */

export type RigaDaImportare = {
  data: string;
  descrizione: string;
  centesimi: number;
  categoriaId: number | null;
};

/**
 * Registra i movimenti letti da un estratto conto e impara le categorie che
 * hai scelto, così il prossimo file arriva già quasi tutto categorizzato.
 */
export async function importaMovimenti(
  righe: RigaDaImportare[],
  accountId: number | null,
): Promise<ActionResult & { inseriti?: number }> {
  if (!Array.isArray(righe) || righe.length === 0) return fail("Nessun movimento da importare.");
  if (righe.length > 5000) return fail("Troppi movimenti in una volta (massimo 5.000).");

  const db = getDb();
  let inseriti = 0;

  try {
    db.exec("BEGIN");
    const ins = db.prepare(
      `INSERT INTO transactions (kind, amount_cents, date, category_id, account_id, note)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    const impara = db.prepare(
      `INSERT INTO import_rules (parola, category_id, usata_il) VALUES (?, ?, datetime('now'))
       ON CONFLICT(parola) DO UPDATE SET category_id = excluded.category_id, usata_il = excluded.usata_il`,
    );

    for (const r of righe) {
      if (!ISO_DATE.test(r.data)) continue;
      const cent = Math.round(Number(r.centesimi));
      if (!Number.isFinite(cent) || cent === 0) continue;

      ins.run(
        cent > 0 ? "income" : "expense",
        Math.abs(cent),
        r.data,
        r.categoriaId ?? null,
        accountId,
        String(r.descrizione ?? "").slice(0, 300),
      );
      inseriti++;

      if (r.categoriaId) {
        const chiave = chiaveDescrizione(String(r.descrizione ?? ""));
        if (chiave) impara.run(chiave, r.categoriaId);
      }
    }
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    return fail(`Importazione fallita: ${e instanceof Error ? e.message : "errore sconosciuto"}`);
  }

  aggiorna();
  return { ok: true, inseriti };
}

/** Le regole imparate finora, per indovinare le categorie del prossimo file. */
export async function regoleImparate(): Promise<RegolaImparata[]> {
  return all<{ parola: string; category_id: number }>(
    "SELECT parola, category_id FROM import_rules WHERE category_id IS NOT NULL",
  ).map((r) => ({ parola: r.parola, categoryId: r.category_id }));
}

/**
 * Quali di questi movimenti risultano già registrati: stessa data, stesso
 * importo, stesso verso. Serve a non raddoppiare tutto se reimporti un file
 * che copre un periodo già caricato.
 */
export async function trovaDuplicati(
  righe: Array<{ data: string; centesimi: number }>,
): Promise<boolean[]> {
  const cerca = getDb().prepare(
    "SELECT COUNT(*) AS n FROM transactions WHERE date = ? AND amount_cents = ? AND kind = ?",
  );
  return righe.map((r) => {
    if (!ISO_DATE.test(r.data)) return false;
    const cent = Math.round(Number(r.centesimi));
    if (!Number.isFinite(cent) || cent === 0) return false;
    const res = cerca.get(r.data, Math.abs(cent), cent > 0 ? "income" : "expense") as { n: number };
    return res.n > 0;
  });
}

/* ------------------------------------------------------ wallet bitcoin */

/**
 * Aggiunge un indirizzo da tenere d'occhio. Si accetta **solo** l'indirizzo:
 * è la parte pubblica, permette di leggere e basta. Le parole di recupero non
 * vanno mai inserite da nessuna parte — chi le ha può spendere i tuoi bitcoin.
 */
export async function addWallet(fd: FormData): Promise<ActionResult> {
  const address = str(fd, "address").trim();
  if (!address) return fail("Incolla l'indirizzo del wallet.");
  if (/\s/.test(address) && address.split(/\s+/).length > 3) {
    return fail(
      "Questa sembra una frase di recupero, non un indirizzo. Non inserirla qui né altrove: serve solo l'indirizzo pubblico.",
    );
  }
  if (!indirizzoValido(address)) {
    return fail("Non sembra un indirizzo bitcoin valido (iniziano con bc1, 1 o 3).");
  }
  if (one<{ id: number }>("SELECT id FROM wallets WHERE address = ?", address)) {
    return fail("Questo indirizzo c'è già.");
  }

  run(
    "INSERT INTO wallets (label, address) VALUES (?, ?)",
    str(fd, "label").slice(0, 60) || "Wallet",
    address,
  );
  aggiorna();
  return OK;
}

export async function deleteWallet(id: number): Promise<ActionResult> {
  if (!Number.isInteger(id)) return fail("Wallet non trovato.");
  run("DELETE FROM wallets WHERE id = ?", id);
  aggiorna();
  return OK;
}

/* ------------------------------------------------------ banche (PSD2) */

/**
 * Come sta il collegamento: se manca la chiave lo diciamo subito, così la
 * sezione può spiegare cosa fare invece di mostrare un errore.
 */
export async function statoBanca(): Promise<{
  configurato: boolean;
  attiva?: boolean;
  ritorno?: string;
  errore?: string;
  /** Com'è andato l'ultimo controllo automatico, che nessuno ha visto. */
  ultimoControllo?: string;
  erroriUltimoControllo?: string;
}> {
  if (!collegamentoConfigurato()) return { configurato: false };

  const comune = {
    ultimoControllo: getSetting("banca_controllo", ""),
    erroriUltimoControllo:
      getSetting("banca_esito", "ok") === "errore" ? getSetting("banca_errori", "") : "",
  };

  try {
    const app = await datiApplicazione();
    return { configurato: true, attiva: app.attiva, ritorno: app.ritorni[0] ?? "", ...comune };
  } catch (e) {
    return { configurato: true, errore: messaggioBanca(e), ...comune };
  }
}

export async function bancheDisponibili(paese = "IT"): Promise<Banca[]> {
  try {
    return await elencoBanche(paese);
  } catch {
    return [];
  }
}

const messaggioBanca = (e: unknown) =>
  e instanceof ErroreBanca ? e.message : e instanceof Error ? e.message : "Errore sconosciuto.";

/**
 * Primo passo del collegamento: prepara la richiesta e restituisce l'indirizzo
 * della banca dove fare l'accesso. L'indirizzo di ritorno lo sa già Enable
 * Banking, è quello registrato nel pannello.
 */
export async function collegaBanca(fd: FormData): Promise<ActionResult & { url?: string }> {
  const nome = str(fd, "banca");
  const paese = str(fd, "paese") || "IT";
  const giorni = Math.min(180, Math.max(1, Number(str(fd, "giorni")) || 90));
  if (!nome) return fail("Scegli una banca.");

  try {
    const app = await datiApplicazione();
    const ritorno = app.ritorni[0];
    if (!ritorno) {
      return fail(
        "Nel pannello Enable Banking non risulta nessun indirizzo di ritorno: aggiungine uno all'applicazione.",
      );
    }

    const stato = crypto.randomUUID();
    const { url } = await avviaAutorizzazione({ nome, paese, redirect: ritorno, stato, giorni });

    // La riga nasce in sospeso: diventa un collegamento vero solo quando torni
    // dalla banca con il codice. Le vecchie incompiute si buttano.
    run("DELETE FROM bank_links WHERE session_id = '' AND created_at < datetime('now', '-1 hour')");
    run("INSERT INTO bank_links (banca, paese, stato) VALUES (?, ?, ?)", nome, paese, stato);

    return { ok: true, url };
  } catch (e) {
    return fail(messaggioBanca(e));
  }
}

/**
 * Secondo passo: dall'indirizzo che la banca ti ha rimandato si estrae il
 * codice, che diventa una sessione e l'elenco dei conti autorizzati.
 */
export async function completaCollegamento(
  fd: FormData,
): Promise<ActionResult & { conti?: number }> {
  const incollato = str(fd, "url");
  if (!incollato) return fail("Incolla l'indirizzo che vedi nella barra del browser.");

  let code = "";
  let stato = "";
  try {
    const u = new URL(incollato);
    code = u.searchParams.get("code") ?? "";
    stato = u.searchParams.get("state") ?? "";
  } catch {
    return fail("Quello non sembra un indirizzo. Copialo tutto, da «https://» fino alla fine.");
  }

  if (!code) {
    return fail(
      "In quell'indirizzo non c'è nessun codice: forse l'accesso alla banca non è andato a buon fine. Riprova dall'inizio.",
    );
  }

  try {
    const s = await creaSessione(code);
    if (s.conti.length === 0) {
      return fail(
        "La banca non ha restituito nessun conto. Se l'applicazione è in modalità ristretta, quel conto va prima collegato dal pannello Enable Banking con «Activate by linking accounts».",
      );
    }

    const db = getDb();
    db.exec("BEGIN");
    try {
      const inSospeso = stato
        ? one<{ id: number }>("SELECT id FROM bank_links WHERE stato = ? AND session_id = ''", stato)
        : one<{ id: number }>(
            "SELECT id FROM bank_links WHERE session_id = '' ORDER BY id DESC LIMIT 1",
          );

      let linkId: number;
      if (inSospeso) {
        linkId = inSospeso.id;
        run(
          "UPDATE bank_links SET banca = ?, paese = ?, session_id = ?, valido_fino = ? WHERE id = ?",
          s.bancaNome || "Banca",
          s.bancaPaese,
          s.sessionId,
          s.validoFino,
          linkId,
        );
      } else {
        const r = run(
          "INSERT INTO bank_links (banca, paese, session_id, valido_fino) VALUES (?, ?, ?, ?)",
          s.bancaNome || "Banca",
          s.bancaPaese,
          s.sessionId,
          s.validoFino,
        );
        linkId = Number(r.lastInsertRowid);
      }

      // Ricollegare la stessa banca aggiorna i conti che c'erano già, così
      // l'abbinamento ai conti dell'app e la data dell'ultimo scarico restano.
      const ins = db.prepare(
        `INSERT INTO bank_accounts (link_id, uid, iban, nome, valuta) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(uid) DO UPDATE SET
           link_id = excluded.link_id, iban = excluded.iban,
           nome = excluded.nome, valuta = excluded.valuta`,
      );
      for (const c of s.conti) ins.run(linkId, c.uid, c.iban, c.nome, c.valuta);

      // I tentativi lasciati a metà (chiuso il browser, codice scaduto) non
      // servono più a niente: se ne restano in giro li buttiamo adesso.
      run("DELETE FROM bank_links WHERE session_id = '' AND id <> ?", linkId);

      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }

    // Se il nome parla da sé («FinecoBank» → «Fineco») l'abbinamento lo
    // facciamo subito: è un passaggio in meno da spiegare.
    await abbinaAutomaticamente();

    aggiorna();
    return { ok: true, conti: s.conti.length };
  } catch (e) {
    return fail(messaggioBanca(e));
  }
}

/**
 * Abbina da sé i conti bancari a quelli dell'app quando la risposta è ovvia
 * («FinecoBank» → «Fineco»). Non tocca quelli già abbinati e si ferma davanti
 * a ogni ambiguità: sbagliare conto sposta soldi che poi non tornano.
 */
export async function abbinaAutomaticamente(): Promise<ActionResult & { fatti?: number }> {
  const daFare = all<{ id: number; banca: string; valuta: string }>(
    `SELECT ba.id, bl.banca, ba.valuta
       FROM bank_accounts ba JOIN bank_links bl ON bl.id = ba.link_id
      WHERE ba.account_id IS NULL AND bl.session_id <> ''
      ORDER BY ba.id`,
  );
  if (daFare.length === 0) return { ok: true, fatti: 0 };

  const contiApp = getAccounts().map((a) => ({ id: a.id, name: a.name }));
  const presi = new Set(
    all<{ account_id: number }>(
      "SELECT account_id FROM bank_accounts WHERE account_id IS NOT NULL",
    ).map((r) => r.account_id),
  );

  const scrivi = getDb().prepare("UPDATE bank_accounts SET account_id = ? WHERE id = ?");
  let fatti = 0;
  for (const c of daFare) {
    const scelto = proponiAbbinamento(c.banca, c.valuta, contiApp, presi);
    if (scelto === null) continue;
    scrivi.run(scelto, c.id);
    presi.add(scelto);
    fatti++;
  }

  if (fatti > 0) aggiorna();
  return { ok: true, fatti };
}

/**
 * Sposta il punto di partenza di un conto, **in tutte e due le direzioni**.
 * Riabbassarlo fa tornare i movimenti che avevi tagliato: la banca li ha
 * ancora, eravamo noi ad aver smesso di guardarli.
 */
export async function impostaDal(bankAccountId: number, data: string): Promise<ActionResult> {
  if (!Number.isInteger(bankAccountId)) return fail("Conto non trovato.");
  if (data !== "" && !ISO_DATE.test(data)) return fail("Data non valida.");

  // Con `ultimo_sync` a oggi la finestra ripartirebbe comunque da una settimana
  // fa: azzerandolo si torna a guardare fin dove dice la data scelta.
  run("UPDATE bank_accounts SET dal = ?, ultimo_sync = '' WHERE id = ?", data, bankAccountId);
  setSetting("banca_controllo", "");
  aggiorna();
  return OK;
}

/** Dice a quale conto dell'app appartengono i movimenti di un conto bancario. */
export async function abbinaContoBanca(id: number, accountId: number | null): Promise<ActionResult> {
  if (!Number.isInteger(id)) return fail("Conto non trovato.");
  run("UPDATE bank_accounts SET account_id = ? WHERE id = ?", accountId, id);
  aggiorna();
  return OK;
}

export async function scollegaBanca(linkId: number): Promise<ActionResult> {
  if (!Number.isInteger(linkId)) return fail("Collegamento non trovato.");
  run("DELETE FROM bank_links WHERE id = ?", linkId);
  aggiorna();
  return OK;
}

/** Il riferimento della banca, o uno costruito da noi se la banca non lo manda. */
function riferimento(m: { riferimento: string; data: string; centesimi: number; descrizione: string }) {
  return m.riferimento || `${m.data}|${m.centesimi}|${m.descrizione.slice(0, 60)}`;
}

/** Ogni quante ore l'app va a bussare alla banca da sola. */
const ORE_FRA_I_CONTROLLI = 6;

/** Dopo un tentativo andato male non si aspettano sei ore: si riprova prima. */
const MINUTI_DOPO_UN_ERRORE = 20;

/**
 * Va a prendere i movimenti nuovi di tutti i conti abbinati e li mette in
 * attesa di conferma. Lo chiama la pagina Movimenti da sola; `forzato` serve
 * al pulsante «Controlla adesso», che non deve aspettare il turno.
 *
 * Non registra niente: un movimento diventa vero solo quando lo confermi, così
 * una categoria indovinata male non entra nei conti di nascosto.
 */
export async function sincronizzaBanche(
  forzato = false,
): Promise<
  ActionResult & { nuovi?: number; errori?: string[]; corretti?: string[]; abbinati?: number }
> {
  if (!collegamentoConfigurato()) return { ok: true, nuovi: 0 };

  if (!forzato) {
    const ultimo = Date.parse(getSetting("banca_controllo", ""));
    // Se il tentativo precedente è andato male si riprova molto prima:
    // aspettare sei ore dopo un errore vuol dire restare fermi mezza giornata.
    const attesa =
      getSetting("banca_esito", "ok") === "errore"
        ? MINUTI_DOPO_UN_ERRORE * 60_000
        : ORE_FRA_I_CONTROLLI * 3_600_000;
    if (Number.isFinite(ultimo) && Date.now() - ultimo < attesa) {
      return { ok: true, nuovi: 0 };
    }
  }
  // Si segna subito: se la banca ci mette dieci secondi, due pagine aperte
  // insieme non devono partire tutt'e due.
  setSetting("banca_controllo", new Date().toISOString());

  // I conti in valuta diversa dall'euro restano fuori: l'app tiene tutto in
  // euro, e un movimento di 100 dollari ci entrerebbe come 100 euro senza che
  // nessuno se ne accorga. Meglio non scaricarlo affatto.
  const conti = all<{
    id: number;
    uid: string;
    banca: string;
    ultimo_sync: string;
    dal: string;
    account_id: number;
  }>(
    `SELECT ba.id, ba.uid, bl.banca, ba.ultimo_sync, ba.dal, ba.account_id
       FROM bank_accounts ba JOIN bank_links bl ON bl.id = ba.link_id
      WHERE ba.account_id IS NOT NULL AND bl.session_id <> '' AND ba.valuta = 'EUR'`,
  );
  if (conti.length === 0) return { ok: true, nuovi: 0 };

  const categorie = getCategories();
  const imparate = await regoleImparate();
  const db = getDb();
  // Non basta sapere **se** un movimento è già registrato: serve anche con che
  // importo. Una spesa con carta nasce spesso come preautorizzazione e si
  // chiude a una cifra diversa, tenendo lo stesso riferimento — un carrello da
  // 238,98 € che poi si spezza in tre addebiti. Guardando solo il riferimento
  // l'app saltava la versione corretta e si teneva quella vecchia per sempre.
  const gia = new Map(
    all<{ id: number; bank_ref: string; kind: string; amount_cents: number; date: string }>(
      "SELECT id, bank_ref, kind, amount_cents, date FROM transactions WHERE bank_ref <> ''",
    ).map((r) => [r.bank_ref, r]),
  );
  const cerca = db.prepare(
    "SELECT COUNT(*) AS n FROM transactions WHERE date = ? AND amount_cents = ? AND kind = ?",
  );
  const ins = db.prepare(
    `INSERT OR IGNORE INTO bank_inbox
       (riferimento, bank_account_id, data, descrizione, centesimi, categoria_id, sospeso, duplicato)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  // I movimenti scritti a mano, senza riferimento della banca: sono i candidati
  // per l'abbinamento quando la banca pubblica in ritardo quello che tu avevi
  // già segnato. Si guarda solo il conto giusto: importi uguali su conti
  // diversi sono spese diverse.
  const aMano = db.prepare(
    "SELECT id, kind, amount_cents, date FROM transactions WHERE account_id = ? AND bank_ref = ''",
  );
  // Attacca il riferimento della banca a un movimento che avevi scritto tu.
  // La data si allinea a quella della banca di proposito: lasciando la tua,
  // il controllo delle revisioni vedrebbe una differenza a ogni singolo giro.
  const abbina = db.prepare("UPDATE transactions SET bank_ref = ?, date = ? WHERE id = ?");

  // Aggiorna importo, verso e data di un movimento che la banca ha rivisto.
  // Categoria e nota restano quelle che hai messo tu: la banca è la fonte
  // di quanto è stato addebitato, non di come lo chiami.
  const rivedi = db.prepare(
    "UPDATE transactions SET kind = ?, amount_cents = ?, date = ? WHERE id = ?",
  );

  let nuovi = 0;
  let abbinati = 0;
  const errori: string[] = [];
  const corretti: string[] = [];

  for (const c of conti) {
    // La prima volta si guarda indietro 90 giorni; poi si riparte da qualche
    // giorno prima dell'ultimo controllo, perché le banche registrano in
    // ritardo. In nessun caso si scende sotto il punto di partenza scelto.
    const naturale = c.ultimo_sync
      ? new Date(Date.parse(c.ultimo_sync) - 7 * 86_400_000).toISOString().slice(0, 10)
      : new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10);
    const dal = c.dal && c.dal > naturale ? c.dal : naturale;

    // Il saldo si chiede per primo e per conto suo: è quello che alimenta la
    // quadratura, e non deve dipendere dal fatto che i movimenti arrivino.
    try {
      const saldo = await saldoConto(c.uid);
      if (saldo !== null) {
        db.prepare("UPDATE bank_accounts SET saldo_cents = ?, saldo_il = ? WHERE id = ?").run(
          saldo,
          todayIso(),
          c.id,
        );
      }
    } catch {
      // Il saldo è un di più: se non arriva, i movimenti valgono lo stesso.
    }

    let movimenti;
    try {
      movimenti = await movimentiConto(c.uid, dal);
    } catch (e) {
      // Una banca che non risponde non deve fermare le altre.
      errori.push(`${c.banca}: ${messaggioBanca(e)}`);
      continue;
    }

    for (const m of movimenti) {
      const rif = riferimento(m);

      const nostro = gia.get(rif);
      if (nostro) {
        // Già registrato: resta da controllare che dica ancora la stessa cosa.
        const verso = m.centesimi > 0 ? "income" : "expense";
        const importo = Math.abs(m.centesimi);
        if (rivisto(nostro, m)) {
          rivedi.run(verso, importo, m.data, nostro.id);
          gia.set(rif, { ...nostro, kind: verso, amount_cents: importo, date: m.data });
          corretti.push(
            `${m.descrizione.slice(0, 30)}: ${fmtCents(
              nostro.kind === "income" ? nostro.amount_cents : -nostro.amount_cents,
            )} → ${fmtCents(m.centesimi)}`,
          );
        }
        continue;
      }

      // Prima di proporlo: è la stessa spesa che avevi già segnato tu, in
      // attesa che la banca la pubblicasse? Allora non è roba nuova — è quella,
      // che finalmente ha un riferimento. Da qui in poi la segue la banca.
      if (c.account_id) {
        const suo = stessoMovimento(
          m,
          aMano.all(c.account_id) as Array<{
            id: number;
            kind: string;
            amount_cents: number;
            date: string;
          }>,
        );
        if (suo !== null) {
          abbina.run(rif, m.data, suo);
          gia.set(rif, {
            id: suo,
            bank_ref: rif,
            kind: m.centesimi > 0 ? "income" : "expense",
            amount_cents: Math.abs(m.centesimi),
            date: m.data,
          });
          abbinati++;
          continue;
        }
      }

      const doppio = cerca.get(
        m.data,
        Math.abs(m.centesimi),
        m.centesimi > 0 ? "income" : "expense",
      ) as { n: number };

      const esito = ins.run(
        rif,
        c.id,
        m.data,
        m.descrizione,
        m.centesimi,
        indovinaCategoria(m.descrizione, m.centesimi > 0, categorie, imparate),
        m.sospeso ? 1 : 0,
        doppio.n > 0 ? 1 : 0,
      );
      if (esito.changes > 0) nuovi++;
    }

    db.prepare("UPDATE bank_accounts SET ultimo_sync = ? WHERE id = ?").run(todayIso(), c.id);
  }

  // L'esito va conservato: un controllo automatico fallito non ha nessuno a cui
  // dirlo sul momento, e senza questo resterebbe un guasto invisibile.
  setSetting("banca_esito", errori.length > 0 ? "errore" : "ok");
  setSetting("banca_errori", errori.join(" · ").slice(0, 500));

  // Le correzioni vanno dette: sono soldi che cambiano da soli in un movimento
  // che avevi già confermato. Le legge l'avviso su Telegram e poi si azzerano.
  if (corretti.length > 0) {
    setSetting("banca_corretti", corretti.join("\n").slice(0, 800));
  }

  if (nuovi > 0 || corretti.length > 0 || abbinati > 0) aggiorna();
  return { ok: true, nuovi, errori, corretti, abbinati };
}

export type MovimentoDaConfermare = {
  riferimento: string;
  data: string;
  descrizione: string;
  centesimi: number;
  categoriaId: number | null;
};

/** I movimenti confermati diventano veri, e imparano la categoria che hai scelto. */
/**
 * Registra da solo i movimenti su cui non c'è niente da decidere.
 *
 * «Da decidere» vuol dire una cosa precisa: le regole stanno in
 * `lib/autoconferma.ts` e si provano una per una. Qui c'è solo il giro nel
 * database. Quello che non passa il vaglio resta in attesa, come prima.
 */
export async function registraSicuri(): Promise<{ registrati: number; restano: number }> {
  const righe = all<{
    riferimento: string;
    descrizione: string;
    centesimi: number;
    data: string;
    sospeso: number;
    duplicato: number;
    account_id: number | null;
  }>(
    `SELECT bi.riferimento, bi.descrizione, bi.centesimi, bi.data, bi.sospeso, bi.duplicato,
            ba.account_id
       FROM bank_inbox bi
       JOIN bank_accounts ba ON ba.id = bi.bank_account_id`,
  );
  if (righe.length === 0) return { registrati: 0, restano: 0 };

  const categorie = getCategories();
  const imparate = await regoleImparate();

  const candidati = righe.map((r) => {
    const g = indovinaConFonte(r.descrizione, r.centesimi > 0, categorie, imparate);
    return {
      ...r,
      riferimento: r.riferimento,
      descrizione: r.descrizione,
      centesimi: r.centesimi,
      categoriaId: g.categoryId,
      fonte: g.fonte,
      prova: g.prova,
      sospeso: r.sospeso === 1,
      duplicato: r.duplicato === 1,
      contoAbbinato: r.account_id !== null,
    };
  });

  const { automatici, daVedere } = separa(candidati);
  if (automatici.length === 0) return { registrati: 0, restano: daVedere.length };

  const db = getDb();
  let registrati = 0;
  try {
    db.exec("BEGIN");
    const ins = db.prepare(
      `INSERT INTO transactions (kind, amount_cents, date, category_id, account_id, note, bank_ref)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    const togli = db.prepare("DELETE FROM bank_inbox WHERE riferimento = ?");

    for (const r of automatici) {
      ins.run(
        r.centesimi > 0 ? "income" : "expense",
        Math.abs(r.centesimi),
        r.data,
        r.categoriaId,
        r.account_id,
        r.descrizione.slice(0, 300),
        r.riferimento.slice(0, 200),
      );
      togli.run(r.riferimento);
      registrati++;
    }
    db.exec("COMMIT");
  } catch {
    db.exec("ROLLBACK");
    return { registrati: 0, restano: candidati.length };
  }

  // Niente `impara`: qui non hai corretto niente, quindi non c'è niente da
  // imparare. Scrivere una regola su un indizio la trasformerebbe in una tua
  // decisione, e la prossima volta passerebbe come «imparata» senza esserlo.
  if (registrati > 0) aggiorna();
  return { registrati, restano: daVedere.length };
}

export async function registraDaBanca(
  righe: MovimentoDaConfermare[],
): Promise<ActionResult & { inseriti?: number }> {
  if (!Array.isArray(righe) || righe.length === 0) return fail("Non hai confermato niente.");

  const db = getDb();
  let inseriti = 0;

  try {
    db.exec("BEGIN");
    const conto = db.prepare(
      `SELECT ba.account_id FROM bank_inbox bi
         JOIN bank_accounts ba ON ba.id = bi.bank_account_id
        WHERE bi.riferimento = ?`,
    );
    const ins = db.prepare(
      `INSERT INTO transactions (kind, amount_cents, date, category_id, account_id, note, bank_ref)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    const togli = db.prepare("DELETE FROM bank_inbox WHERE riferimento = ?");
    const impara = db.prepare(
      `INSERT INTO import_rules (parola, category_id, usata_il) VALUES (?, ?, datetime('now'))
       ON CONFLICT(parola) DO UPDATE SET category_id = excluded.category_id, usata_il = excluded.usata_il`,
    );

    for (const r of righe) {
      if (!ISO_DATE.test(r.data)) continue;
      const cent = Math.round(Number(r.centesimi));
      if (!Number.isFinite(cent) || cent === 0) continue;

      const dove = conto.get(r.riferimento) as { account_id: number | null } | undefined;
      if (!dove?.account_id) continue;

      ins.run(
        cent > 0 ? "income" : "expense",
        Math.abs(cent),
        r.data,
        r.categoriaId ?? null,
        dove.account_id,
        String(r.descrizione ?? "").slice(0, 300),
        String(r.riferimento ?? "").slice(0, 200),
      );
      togli.run(r.riferimento);
      inseriti++;

      if (r.categoriaId) {
        const chiave = chiaveDescrizione(String(r.descrizione ?? ""));
        if (chiave) impara.run(chiave, r.categoriaId);
      }
    }
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    return fail(`Non sono riuscito a registrarli: ${e instanceof Error ? e.message : "errore"}`);
  }

  aggiorna();
  return { ok: true, inseriti };
}

export async function scartaDaBanca(riferimento: string): Promise<ActionResult> {
  run("DELETE FROM bank_inbox WHERE riferimento = ?", String(riferimento));
  aggiorna();
  return OK;
}

/**
 * Butta via i movimenti più vecchi di una data e **sposta il punto di
 * partenza**: senza quest'ultima parte tornerebbero al controllo successivo,
 * ed è esattamente la seccatura che si vuole togliere.
 */
export async function scartaPrimaDi(data: string): Promise<ActionResult & { scartati?: number }> {
  if (!ISO_DATE.test(data)) return fail("Data non valida.");

  const db = getDb();
  const via = db.prepare("DELETE FROM bank_inbox WHERE data < ?").run(data);
  db.prepare("UPDATE bank_accounts SET dal = ? WHERE dal < ?").run(data, data);

  aggiorna();
  return { ok: true, scartati: Number(via.changes) };
}

/* -------------------------------------------------------------- telegram */

export async function statoTelegram(): Promise<{ acceso: boolean; nome: string; pronto: boolean }> {
  const c = leggiConfig();
  return { acceso: c !== null, nome: c?.nome ?? "", pronto: c?.chatId != null };
}

/** Accende il bot. Il token viene provato subito, così un errore si vede ora. */
export async function collegaTelegram(fd: FormData): Promise<ActionResult> {
  const token = str(fd, "token");
  if (!token) return fail("Incolla il token che ti ha dato @BotFather.");
  try {
    await collega(token);
  } catch (e) {
    return fail(e instanceof ErroreTelegram ? e.message : "Non ha funzionato.");
  }
  aggiorna();
  return OK;
}

export async function staccaTelegram(): Promise<ActionResult> {
  spegniTelegram();
  run("DELETE FROM telegram_inbox WHERE registrato = 0");
  aggiorna();
  return OK;
}

/**
 * Va a prendere i messaggi arrivati e li mette in attesa di conferma.
 *
 * Si salvano subito: Telegram consegna ogni messaggio una volta sola, quindi
 * limitarsi a mostrarli significherebbe perderli se chiudi la pagina.
 */
export async function sincronizzaTelegram(): Promise<number> {
  if (!leggiConfig()) return 0;

  let spese;
  try {
    // I nomi dei conti servono a capire «35 benzina revolut».
    spese = await leggiMessaggi(getAccounts().map((a) => ({ id: a.id, name: a.name })));
  } catch {
    return 0; // senza internet la pagina deve aprirsi lo stesso
  }
  if (spese.length === 0) return 0;

  const ins = getDb().prepare(
    `INSERT OR IGNORE INTO telegram_inbox (id, data, testo, centesimi, descrizione, account_id)
     VALUES (?, ?, ?, ?, ?, ?)`,
  );
  for (const s of spese)
    ins.run(s.id, s.quando, s.testo, s.centesimi, s.descrizione, s.contoId);

  aggiorna();
  return spese.length;
}

export async function scartaDaTelegram(id: number): Promise<ActionResult> {
  if (!Number.isInteger(id)) return fail("Messaggio non trovato.");
  run("DELETE FROM telegram_inbox WHERE id = ?", id);
  aggiorna();
  return OK;
}

export type SpesaDaConfermare = {
  id: number;
  data: string;
  centesimi: number;
  descrizione: string;
  categoriaId: number | null;
  accountId: number | null;
};

/** Trasforma in movimenti veri le spese confermate, e lo conferma su Telegram. */
export async function registraDaTelegram(
  righe: SpesaDaConfermare[],
): Promise<ActionResult & { inseriti?: number }> {
  if (!Array.isArray(righe) || righe.length === 0) return fail("Non hai confermato niente.");

  const db = getDb();
  let inseriti = 0;
  let totale = 0;

  try {
    db.exec("BEGIN");
    const ins = db.prepare(
      `INSERT INTO transactions (kind, amount_cents, date, category_id, account_id, note)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    const fatto = db.prepare("UPDATE telegram_inbox SET registrato = 1 WHERE id = ?");

    for (const r of righe) {
      const cent = Math.round(Number(r.centesimi));
      if (!Number.isFinite(cent) || cent === 0) continue;
      if (!ISO_DATE.test(r.data)) continue;

      ins.run(
        cent > 0 ? "income" : "expense",
        Math.abs(cent),
        r.data,
        r.categoriaId ?? null,
        r.accountId ?? null,
        String(r.descrizione ?? "").slice(0, 300),
      );
      fatto.run(r.id);
      inseriti++;
      totale += cent;
    }
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    return fail(`Non sono riuscito a registrarle: ${e instanceof Error ? e.message : "errore"}`);
  }

  if (inseriti > 0) {
    const euro = (Math.abs(totale) / 100).toFixed(2).replace(".", ",");
    await scrivi(
      `✅ Registrate ${inseriti} ${inseriti === 1 ? "voce" : "voci"} · ${totale < 0 ? "−" : "+"}${euro} €`,
    );
  }

  aggiorna();
  return { ok: true, inseriti };
}

/* ------------------------------------------------------------ rete */

/**
 * Decide se l'app si fa trovare in rete o solo su questo Mac. Ha effetto al
 * prossimo avvio: l'indirizzo di ascolto si sceglie quando il server parte.
 */
export async function impostaVisibilita(soloLocale: boolean): Promise<ActionResult> {
  impostaRete(soloLocale === true);
  aggiorna();
  return OK;
}

/* ---------------------------------------------------------- blocco */

export async function sbloccaConPin(fd: FormData): Promise<ActionResult> {
  const pin = str(fd, "pin");
  if (!pin) return fail("Scrivi il PIN.");

  const attesa = attesaPin();
  if (attesa > 0) {
    const quanto =
      attesa >= 60 ? `${Math.ceil(attesa / 60)} minuti` : `${attesa} second${attesa === 1 ? "o" : "i"}`;
    return fail(`Troppi tentativi sbagliati. Riprova fra ${quanto}.`);
  }

  if (!pinCorretto(pin)) {
    tentativoSbagliato();
    return fail("PIN sbagliato.");
  }

  tentativoRiuscito();
  await ricordaSblocco();
  aggiorna();
  return OK;
}

export async function attivaPin(fd: FormData): Promise<ActionResult> {
  const pin = str(fd, "pin");
  if (!/^\d{4,8}$/.test(pin)) return fail("Il PIN deve essere di 4-8 cifre.");
  if (pin !== str(fd, "pin2")) return fail("I due PIN non coincidono.");
  impostaPin(pin);
  await ricordaSblocco();
  aggiorna();
  return OK;
}

export async function disattivaPin(fd: FormData): Promise<ActionResult> {
  // Il PIN serve anche per toglierlo: altrimenti basterebbe essere già dentro.
  if (!pinCorretto(str(fd, "pin"))) return fail("PIN sbagliato.");
  togliPin();
  await dimenticaSblocco();
  aggiorna();
  return OK;
}

/* ------------------------------------------------------ giroconti */

/**
 * Sposta soldi da un tuo conto a un altro. Nascono due righe collegate — una
 * in uscita e una in entrata — così i saldi dei singoli conti restano veri,
 * ma il giroconto non compare fra le entrate e le uscite del mese: quei soldi
 * non li hai né guadagnati né spesi.
 */
export async function createTransfer(fd: FormData): Promise<ActionResult> {
  const da = intOrNull(fd, "from_account_id");
  const a = intOrNull(fd, "to_account_id");
  if (!da || !a) return fail("Scegli il conto di partenza e quello di arrivo.");
  if (da === a) return fail("I due conti sono lo stesso: scegline uno diverso.");

  const amount = num(fd, "amount");
  if (!Number.isFinite(amount) || amount <= 0) return fail("Inserisci un importo valido.");

  const date = dateOr(fd, "date");
  const nota = str(fd, "note").slice(0, 300);
  const nomi = all<{ id: number; name: string }>(
    "SELECT id, name FROM accounts WHERE id IN (?, ?)",
    da,
    a,
  );
  const nome = (id: number) => nomi.find((n) => n.id === id)?.name ?? "conto";
  const descrizione = nota || `Da ${nome(da)} a ${nome(a)}`;

  const db = getDb();
  try {
    db.exec("BEGIN");
    // Il numero del giroconto è quello della prima riga: basta per legarle.
    const uscita = run(
      `INSERT INTO transactions (kind, amount_cents, date, account_id, note)
       VALUES ('expense', ?, ?, ?, ?)`,
      toCents(amount),
      date,
      da,
      descrizione,
    );
    const gruppo = Number(uscita.lastInsertRowid);
    run("UPDATE transactions SET transfer_id = ? WHERE id = ?", gruppo, gruppo);
    run(
      `INSERT INTO transactions (kind, amount_cents, date, account_id, note, transfer_id)
       VALUES ('income', ?, ?, ?, ?, ?)`,
      toCents(amount),
      date,
      a,
      descrizione,
      gruppo,
    );
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    return fail(`Giroconto non riuscito: ${e instanceof Error ? e.message : "errore"}`);
  }

  aggiorna();
  return OK;
}

/** Cancella entrambe le righe: mezzo giroconto non ha senso. */
export async function deleteTransfer(transferId: number): Promise<ActionResult> {
  if (!Number.isInteger(transferId)) return fail("Giroconto non trovato.");
  run("DELETE FROM transactions WHERE transfer_id = ?", transferId);
  aggiorna();
  return OK;
}

/* ------------------------------------------------- pagamenti ricorrenti */

export async function saveRecurring(fd: FormData): Promise<ActionResult> {
  const id = intOrNull(fd, "id");
  const name = str(fd, "name").slice(0, 80);
  if (!name) return fail("Dai un nome al pagamento, es. «Assicurazione auto».");
  const amount = num(fd, "amount");
  if (!Number.isFinite(amount) || amount <= 0) return fail("Inserisci un importo valido.");

  const unitRaw = str(fd, "unit");
  const unit = unitRaw === "week" || unitRaw === "year" ? unitRaw : "month";
  const everyRaw = Number(str(fd, "every"));
  const every = Number.isInteger(everyRaw) && everyRaw > 0 && everyRaw <= 60 ? everyRaw : 1;
  const start = dateOr(fd, "start_date");
  const end = dateOrEmpty(fd, "end_date");
  if (end && end < start) return fail("La data di fine viene prima della prima scadenza.");

  const campi = [
    str(fd, "kind") === "income" ? "income" : "expense",
    name,
    toCents(Math.abs(amount)),
    every,
    unit,
    start,
    end,
    intOrNull(fd, "category_id"),
    intOrNull(fd, "account_id"),
    str(fd, "note").slice(0, 300),
  ];

  if (id) {
    // Cambiando la prima scadenza si riparte da capo con il conteggio: la
    // nuova data diventa la prossima, senza recuperare arretrati inventati.
    const prima = one<{ start_date: string }>("SELECT start_date FROM recurring WHERE id = ?", id);
    const azzera = prima?.start_date !== start;
    run(
      `UPDATE recurring
          SET kind = ?, name = ?, amount_cents = ?, every = ?, unit = ?, start_date = ?,
              end_date = ?, category_id = ?, account_id = ?, note = ?
              ${azzera ? ", count = 0" : ""}
        WHERE id = ?`,
      ...campi,
      id,
    );
  } else {
    run(
      `INSERT INTO recurring (kind, name, amount_cents, every, unit, start_date, end_date,
                              category_id, account_id, note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ...campi,
    );
  }
  aggiorna();
  return OK;
}

/** Mette in pausa (o riattiva) senza perdere la regola. */
export async function toggleRecurring(id: number): Promise<ActionResult> {
  if (!Number.isInteger(id)) return fail("Pagamento non trovato.");
  run("UPDATE recurring SET active = CASE active WHEN 1 THEN 0 ELSE 1 END WHERE id = ?", id);
  aggiorna();
  return OK;
}

/** Salta una volta: il mese che hai pagato in un altro modo, o non hai pagato. */
export async function skipRecurring(id: number): Promise<ActionResult> {
  if (!Number.isInteger(id)) return fail("Pagamento non trovato.");
  run("UPDATE recurring SET count = count + 1 WHERE id = ?", id);
  aggiorna();
  return OK;
}

/**
 * Toglie la regola. I movimenti già registrati restano: quei soldi sono usciti
 * davvero, cancellarli falserebbe i saldi dei conti.
 */
export async function deleteRecurring(id: number): Promise<ActionResult> {
  if (!Number.isInteger(id)) return fail("Pagamento non trovato.");
  run("DELETE FROM recurring WHERE id = ?", id);
  aggiorna();
  return OK;
}

/* ---------------------------------------------------- soldi che aspetti */

export async function savePendingIncome(fd: FormData): Promise<ActionResult> {
  const id = intOrNull(fd, "id");
  const amount = num(fd, "amount");
  if (!Number.isFinite(amount) || amount <= 0) return fail("Inserisci un importo valido.");
  const who = str(fd, "who").slice(0, 80);
  if (!who) return fail("Scrivi da chi aspetti i soldi.");

  const campi = [
    who,
    toCents(Math.abs(amount)),
    dateOrEmpty(fd, "due_date"),
    str(fd, "note").slice(0, 300),
    intOrNull(fd, "category_id"),
    intOrNull(fd, "account_id"),
  ];

  if (id) {
    run(
      `UPDATE pending_income
          SET who = ?, amount_cents = ?, due_date = ?, note = ?, category_id = ?, account_id = ?
        WHERE id = ? AND received_at IS NULL`,
      ...campi,
      id,
    );
  } else {
    run(
      `INSERT INTO pending_income (who, amount_cents, due_date, note, category_id, account_id)
       VALUES (?, ?, ?, ?, ?, ?)`,
      ...campi,
    );
  }
  aggiorna();
  return OK;
}

/**
 * Spunta un pagamento come arrivato: nasce il movimento di entrata vero e
 * proprio, e da quel momento i soldi contano nella liquidità e nei conti.
 */
export async function markPendingReceived(id: number, date?: string): Promise<ActionResult> {
  if (!Number.isInteger(id)) return fail("Pagamento non trovato.");
  const p = one<{
    who: string;
    amount_cents: number;
    note: string;
    category_id: number | null;
    account_id: number | null;
    received_at: string | null;
  }>("SELECT * FROM pending_income WHERE id = ?", id);
  if (!p) return fail("Pagamento non trovato.");
  if (p.received_at) return fail("Questo pagamento risulta già ricevuto.");

  const quando = date && ISO_DATE.test(date) ? date : todayIso();
  const nota = [`Da ${p.who}`, p.note].filter(Boolean).join(" — ").slice(0, 300);

  const db = getDb();
  try {
    db.exec("BEGIN");
    const res = run(
      `INSERT INTO transactions (kind, amount_cents, date, category_id, account_id, note)
       VALUES ('income', ?, ?, ?, ?, ?)`,
      p.amount_cents,
      quando,
      p.category_id,
      p.account_id,
      nota,
    );
    run(
      "UPDATE pending_income SET received_at = ?, transaction_id = ? WHERE id = ?",
      quando,
      Number(res.lastInsertRowid),
      id,
    );
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    return fail(`Non sono riuscito a registrarlo: ${e instanceof Error ? e.message : "errore"}`);
  }

  aggiorna();
  return OK;
}

/** Torna indietro: rimette il pagamento in attesa e cancella il movimento creato. */
export async function unmarkPendingReceived(id: number): Promise<ActionResult> {
  if (!Number.isInteger(id)) return fail("Pagamento non trovato.");
  const p = one<{ transaction_id: number | null }>(
    "SELECT transaction_id FROM pending_income WHERE id = ?",
    id,
  );
  if (!p) return fail("Pagamento non trovato.");

  const db = getDb();
  try {
    db.exec("BEGIN");
    if (p.transaction_id) run("DELETE FROM transactions WHERE id = ?", p.transaction_id);
    run("UPDATE pending_income SET received_at = NULL, transaction_id = NULL WHERE id = ?", id);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    return fail(`Non sono riuscito ad annullare: ${e instanceof Error ? e.message : "errore"}`);
  }

  aggiorna();
  return OK;
}

/**
 * Toglie il promemoria. Se i soldi erano già arrivati il movimento resta:
 * quell'entrata è successa davvero, sparisce solo la riga dell'attesa.
 */
export async function deletePendingIncome(id: number): Promise<ActionResult> {
  if (!Number.isInteger(id)) return fail("Pagamento non trovato.");
  run("DELETE FROM pending_income WHERE id = ?", id);
  aggiorna();
  return OK;
}

/* ----------------------------------------------------- soldi fermi sul conto */

/**
 * Salva il piano della scala di obbligazioni. Sono tutte ipotesi tue — il
 * cuscinetto, il rendimento che ti aspetti, le commissioni del tuo broker — e
 * si salvano solo perché ritrovarle scritte la prossima volta è comodo.
 */
export async function salvaPianoObbligazioni(fd: FormData): Promise<ActionResult> {
  const manuale = str(fd, "cuscinetto_manuale") === "1";
  const cuscinetto = num(fd, "cuscinetto");
  const daParte = num(fd, "da_parte");

  if (manuale && !(Number.isFinite(cuscinetto) && cuscinetto >= 0)) {
    return fail("Il cuscinetto non è un importo valido.");
  }

  // Un campo percentuale lasciato vuoto vale zero: «non so quanto rende» è una
  // risposta, e non deve diventare di nascosto il valore predefinito.
  const percentuale = (key: string) => (str(fd, key) === "" ? 0 : num(fd, key));

  salvaPiano(
    normalizzaPiano({
      mesiCuscinetto: Number(str(fd, "mesi_cuscinetto")),
      cuscinettoCents: manuale ? toCents(cuscinetto) : null,
      daParteCents: Number.isFinite(daParte) && daParte > 0 ? toCents(daParte) : 0,
      escludiConti: str(fd, "escludi_conti")
        .split(",")
        .map((v) => Number(v.trim()))
        .filter((n) => Number.isInteger(n) && n > 0),
      gradini: Number(str(fd, "gradini")),
      passoMesi: Number(str(fd, "passo_mesi")),
      rendimentoPct: percentuale("rendimento"),
      commissioniPct: percentuale("commissioni"),
      contoPct: percentuale("conto"),
    }),
  );
  aggiorna();
  return OK;
}

/**
 * Le percentuali obiettivo e il versamento mensile.
 *
 * I mesi del fondo emergenze finiscono nel **piano delle obbligazioni**, non
 * qui: è lo stesso numero, e tenerne due copie significa ritrovarsi due
 * schermate che chiamano «fondo emergenze» due cifre diverse.
 */
export async function salvaAllocazione(fd: FormData): Promise<ActionResult> {
  const versamento = num(fd, "versamento");
  if (str(fd, "versamento") !== "" && !(Number.isFinite(versamento) && versamento >= 0)) {
    return fail("Il versamento mensile non è un importo valido.");
  }

  setSetting(
    CHIAVE_ALLOCAZIONE,
    JSON.stringify(
      normalizzaBersaglio({
        quote: {
          azioni: Number(str(fd, "azioni")),
          obbligazioni: Number(str(fd, "obbligazioni")),
          crypto: Number(str(fd, "crypto")),
        },
        versamentoCents: Number.isFinite(versamento) && versamento > 0 ? toCents(versamento) : 0,
        modo: str(fd, "modo"),
      }),
    ),
  );

  const mesi = Number(str(fd, "mesi_fondo"));
  if (Number.isFinite(mesi) && mesi > 0) {
    // Si riscrive solo il campo toccato: il resto del piano (rendimenti,
    // gradini, conti esclusi) è roba dell'altra schermata e resta com'è.
    salvaPiano(normalizzaPiano({ ...leggiPiano(), mesiCuscinetto: mesi }));
  }

  aggiorna();
  return OK;
}

/**
 * Imposta più budget in un colpo solo.
 *
 * Il campo per il budget è sempre esistito, ma nascosto dentro la modifica di
 * una categoria: se non ci passi non sai nemmeno che c'è. Questa serve al
 * riquadro che li propone tutti insieme partendo da quanto spendi davvero.
 */
export async function impostaBudget(
  righe: Array<{ categoryId: number; cents: number }>,
): Promise<ActionResult & { impostati?: number }> {
  if (!Array.isArray(righe)) return fail("Non ho ricevuto niente da impostare.");

  const db = getDb();
  let impostati = 0;
  try {
    db.exec("BEGIN");
    const agg = db.prepare("UPDATE categories SET budget_cents = ? WHERE id = ?");
    for (const r of righe) {
      if (!Number.isInteger(r.categoryId) || r.categoryId <= 0) continue;
      const cents = Math.round(Number(r.cents));
      if (!Number.isFinite(cents)) continue;
      // Zero significa «niente tetto qui»: si scrive null, che è quello che
      // `getBudgets` usa per saltare la categoria.
      agg.run(cents > 0 ? cents : null, r.categoryId);
      impostati++;
    }
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    return fail(`Non sono riuscito a salvarli: ${e instanceof Error ? e.message : "errore"}`);
  }

  aggiorna();
  return { ...OK, impostati };
}

/** «Non adesso»: l'avviso nel Riepilogo sparisce e torna fra un mese. */
export async function rimandaAvvisoSoldiFermi(): Promise<ActionResult> {
  rimandaAvviso(aggiungiPeriodi(todayIso(), 1, "month"));
  aggiorna();
  return OK;
}

/* ------------------------------------------------------------- categorie */

export async function saveCategory(fd: FormData): Promise<ActionResult> {
  const id = intOrNull(fd, "id");
  const name = str(fd, "name").slice(0, 60);
  if (!name) return fail("Serve un nome per la categoria.");
  const kind = str(fd, "kind") === "income" ? "income" : "expense";
  const icon = str(fd, "icon").slice(0, 8) || (kind === "income" ? "💰" : "💸");
  const color = /^#[0-9a-fA-F]{6}$/.test(str(fd, "color")) ? str(fd, "color") : "#64748b";
  const budget = num(fd, "budget");
  const budgetCents = Number.isFinite(budget) && budget > 0 ? toCents(budget) : null;

  if (id) {
    run(
      "UPDATE categories SET name = ?, kind = ?, icon = ?, color = ?, budget_cents = ? WHERE id = ?",
      name,
      kind,
      icon,
      color,
      budgetCents,
      id,
    );
  } else {
    run(
      "INSERT INTO categories (name, kind, icon, color, budget_cents) VALUES (?, ?, ?, ?, ?)",
      name,
      kind,
      icon,
      color,
      budgetCents,
    );
  }
  aggiorna();
  return OK;
}

export async function deleteCategory(id: number): Promise<ActionResult> {
  if (!Number.isInteger(id)) return fail("Categoria non trovata.");
  const used = one<{ n: number }>(
    "SELECT COUNT(*) AS n FROM transactions WHERE category_id = ?",
    id,
  );
  if ((used?.n ?? 0) > 0) {
    // Non cancelliamo categorie già usate: le archiviamo, così lo storico resta leggibile.
    run("UPDATE categories SET archived = 1 WHERE id = ?", id);
  } else {
    run("DELETE FROM categories WHERE id = ?", id);
  }
  aggiorna();
  return OK;
}

export async function restoreCategory(id: number): Promise<ActionResult> {
  run("UPDATE categories SET archived = 0 WHERE id = ?", id);
  aggiorna();
  return OK;
}

/* ----------------------------------------------------------------- conti */

export async function saveAccount(fd: FormData): Promise<ActionResult> {
  const id = intOrNull(fd, "id");
  const name = str(fd, "name").slice(0, 60);
  if (!name) return fail("Serve un nome per il conto.");
  const type = ["bank", "cash", "card", "savings"].includes(str(fd, "type"))
    ? str(fd, "type")
    : "bank";
  const color = /^#[0-9a-fA-F]{6}$/.test(str(fd, "color")) ? str(fd, "color") : "#6366f1";
  const opening = num(fd, "opening");
  const openingCents = Number.isFinite(opening) ? toCents(opening) : 0;

  if (id) {
    run(
      "UPDATE accounts SET name = ?, type = ?, color = ?, opening_cents = ? WHERE id = ?",
      name,
      type,
      color,
      openingCents,
      id,
    );
  } else {
    run(
      "INSERT INTO accounts (name, type, color, opening_cents) VALUES (?, ?, ?, ?)",
      name,
      type,
      color,
      openingCents,
    );
  }
  aggiorna();
  return OK;
}

export async function deleteAccount(id: number): Promise<ActionResult> {
  if (!Number.isInteger(id)) return fail("Conto non trovato.");
  const used = one<{ n: number }>("SELECT COUNT(*) AS n FROM transactions WHERE account_id = ?", id);
  if ((used?.n ?? 0) > 0) run("UPDATE accounts SET archived = 1 WHERE id = ?", id);
  else run("DELETE FROM accounts WHERE id = ?", id);
  aggiorna();
  return OK;
}

/* --------------------------------------------------------- investimenti */

export async function addAsset(fd: FormData): Promise<ActionResult> {
  const kind = str(fd, "kind") === "crypto" ? "crypto" : "stock";
  const providerId = str(fd, "provider_id").slice(0, 80);
  const symbol = str(fd, "symbol").slice(0, 20).toUpperCase();
  const name = str(fd, "name").slice(0, 120) || symbol;
  // L'ISIN sono 12 caratteri: due lettere di paese e dieci alfanumerici.
  const isinGrezzo = str(fd, "isin").toUpperCase().replace(/\s/g, "");
  const isin = /^[A-Z]{2}[A-Z0-9]{10}$/.test(isinGrezzo) ? isinGrezzo : "";
  if (!providerId || !symbol) return fail("Seleziona un titolo dall'elenco dei risultati.");

  const existing = one<Asset>(
    "SELECT * FROM assets WHERE kind = ? AND provider_id = ?",
    kind,
    providerId,
  );
  if (existing) return fail(`${existing.name} è già nel portafoglio.`);

  run(
    "INSERT INTO assets (kind, provider_id, symbol, name, isin) VALUES (?, ?, ?, ?, ?)",
    kind,
    providerId,
    symbol,
    name,
    isin,
  );
  aggiorna();
  return OK;
}

export async function deleteAsset(id: number): Promise<ActionResult> {
  if (!Number.isInteger(id)) return fail("Titolo non trovato.");
  try {
    eliminaTitoloConMovimenti(getDb(), id);
  } catch (error) {
    return fail(error instanceof Error ? error.message : "Non è stato possibile eliminare il titolo.");
  }
  aggiorna();
  return OK;
}

/**
 * In quale fetta del portafoglio contare questo titolo.
 *
 * Serve alle obbligazioni: un BTP nel database è un titolo come gli altri e
 * senza questo finirebbe fra le azioni, falsando il riparto. Stringa vuota =
 * torna a ricavarla dal tipo.
 */
export async function impostaClasseTitolo(id: number, classe: string): Promise<ActionResult> {
  if (!Number.isInteger(id)) return fail("Titolo non trovato.");
  const valida = (CLASSI as readonly string[]).includes(classe) ? classe : "";
  run("UPDATE assets SET classe = ? WHERE id = ?", valida, id);
  aggiorna();
  return OK;
}

export async function saveTrade(fd: FormData): Promise<ActionResult> {
  const id = intOrNull(fd, "id");
  const assetId = intOrNull(fd, "asset_id");
  if (!assetId) return fail("Seleziona un titolo.");

  const side = str(fd, "side") === "sell" ? "sell" : "buy";
  const quantity = num(fd, "quantity");
  if (!Number.isFinite(quantity) || quantity <= 0) return fail("Inserisci una quantità valida.");

  const unitPrice = num(fd, "unit_price");
  if (!Number.isFinite(unitPrice) || unitPrice < 0) return fail("Inserisci un prezzo valido.");

  const feeText = str(fd, "fee");
  const fee = feeText ? parseAmount(feeText) : 0;
  if (!Number.isFinite(fee) || fee < 0) return fail("Inserisci commissioni valide.");
  const date = dateOr(fd, "date");
  const note = str(fd, "note").slice(0, 200);

  if (side === "sell") {
    const others = all<Trade>(
      "SELECT * FROM trades WHERE asset_id = ? AND id != ?",
      assetId,
      id ?? -1,
    );
    const owned = others.reduce(
      (q, t) => q + (t.side === "buy" ? Math.abs(t.quantity) : -Math.abs(t.quantity)),
      0,
    );
    if (quantity > owned + 1e-9) {
      return fail(`Non puoi vendere più di quanto possiedi (disponibili: ${owned}).`);
    }
  }

  try {
    salvaOperazioneInvestimento(getDb(), {
      id,
      assetId,
      side,
      quantity,
      unitPrice,
      fee,
      date,
      note,
      accountId: intOrNull(fd, "account_id"),
    });
  } catch (error) {
    return fail(
      error instanceof Error
        ? error.message
        : "Non è stato possibile salvare l'operazione.",
    );
  }
  aggiorna();
  return OK;
}

export async function deleteTrade(id: number): Promise<ActionResult> {
  if (!Number.isInteger(id)) return fail("Operazione non trovata.");
  try {
    eliminaOperazioneInvestimento(getDb(), id);
  } catch (error) {
    return fail(
      error instanceof Error ? error.message : "Non è stato possibile eliminare l'operazione.",
    );
  }
  aggiorna();
  return OK;
}

/* -------------------------------------------------------------- backup */

type BackupShape = {
  accounts?: unknown[];
  categories?: unknown[];
  transactions?: unknown[];
  pending_income?: unknown[];
  recurring?: unknown[];
  assets?: unknown[];
  trades?: unknown[];
};

/** Sostituisce tutti i dati con quelli di un file di backup. */
export async function importBackup(json: string): Promise<ActionResult> {
  let data: BackupShape;
  try {
    data = JSON.parse(json);
  } catch {
    return fail("Il file non è un backup valido (JSON non leggibile).");
  }
  if (!data || typeof data !== "object" || !Array.isArray(data.transactions)) {
    return fail("Il file non sembra un backup di questa app.");
  }

  const db = getDb();
  try {
    db.exec("BEGIN");
    // `pending_income` per prima: rimanda a transactions e categorie.
    db.exec(
      "DELETE FROM pending_income; DELETE FROM recurring; DELETE FROM trades; DELETE FROM assets; DELETE FROM transactions; DELETE FROM categories; DELETE FROM accounts; DELETE FROM snapshots;",
    );

    const insAcc = db.prepare(
      "INSERT INTO accounts (id, name, type, opening_cents, color, archived) VALUES (?, ?, ?, ?, ?, ?)",
    );
    for (const a of (data.accounts ?? []) as Record<string, never>[]) {
      insAcc.run(
        Number(a.id),
        String(a.name ?? "Conto"),
        String(a.type ?? "bank"),
        Number(a.opening_cents ?? 0),
        String(a.color ?? "#6366f1"),
        Number(a.archived ?? 0),
      );
    }

    const insCat = db.prepare(
      "INSERT INTO categories (id, name, kind, icon, color, budget_cents, archived) VALUES (?, ?, ?, ?, ?, ?, ?)",
    );
    for (const c of (data.categories ?? []) as Record<string, never>[]) {
      insCat.run(
        Number(c.id),
        String(c.name ?? "Categoria"),
        c.kind === "income" ? "income" : "expense",
        String(c.icon ?? "💸"),
        String(c.color ?? "#64748b"),
        c.budget_cents == null ? null : Number(c.budget_cents),
        Number(c.archived ?? 0),
      );
    }

    // I riferimenti vanno riportati tutti: senza `transfer_id` i giroconti
    // tornerebbero a contare come spese, senza `bank_ref` la banca
    // riproporrebbe come nuovi movimenti già importati e senza il collegamento
    // all'investimento il saldo verrebbe nuovamente contato come consumo.
    const insTx = db.prepare(
      `INSERT INTO transactions (id, kind, amount_cents, date, category_id, account_id, note,
                                 recurring_id, transfer_id, bank_ref, investment_trade_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const t of (data.transactions ?? []) as Record<string, never>[]) {
      insTx.run(
        Number(t.id),
        t.kind === "income" ? "income" : "expense",
        Number(t.amount_cents ?? 0),
        String(t.date ?? todayIso()),
        t.category_id == null ? null : Number(t.category_id),
        t.account_id == null ? null : Number(t.account_id),
        String(t.note ?? ""),
        t.recurring_id == null ? null : Number(t.recurring_id),
        t.transfer_id == null ? null : Number(t.transfer_id),
        String(t.bank_ref ?? ""),
        t.investment_trade_id == null ? null : Number(t.investment_trade_id),
      );
    }

    const insRic = db.prepare(
      `INSERT INTO recurring (id, kind, name, amount_cents, every, unit, start_date, count,
                              end_date, category_id, account_id, note, active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const r of (data.recurring ?? []) as Record<string, never>[]) {
      insRic.run(
        Number(r.id),
        r.kind === "income" ? "income" : "expense",
        String(r.name ?? ""),
        Number(r.amount_cents ?? 0),
        Number(r.every ?? 1),
        ["week", "month", "year"].includes(String(r.unit)) ? String(r.unit) : "month",
        String(r.start_date ?? todayIso()),
        Number(r.count ?? 0),
        String(r.end_date ?? ""),
        r.category_id == null ? null : Number(r.category_id),
        r.account_id == null ? null : Number(r.account_id),
        String(r.note ?? ""),
        Number(r.active ?? 1),
      );
    }

    // I backup fatti prima di questa funzione non hanno la chiave: nessun problema.
    const insPending = db.prepare(
      `INSERT INTO pending_income
         (id, who, amount_cents, due_date, note, category_id, account_id, received_at, transaction_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const p of (data.pending_income ?? []) as Record<string, never>[]) {
      insPending.run(
        Number(p.id),
        String(p.who ?? ""),
        Number(p.amount_cents ?? 0),
        String(p.due_date ?? ""),
        String(p.note ?? ""),
        p.category_id == null ? null : Number(p.category_id),
        p.account_id == null ? null : Number(p.account_id),
        p.received_at == null ? null : String(p.received_at),
        p.transaction_id == null ? null : Number(p.transaction_id),
      );
    }

    const insAsset = db.prepare(
      "INSERT INTO assets (id, kind, provider_id, symbol, name, currency) VALUES (?, ?, ?, ?, ?, ?)",
    );
    for (const a of (data.assets ?? []) as Record<string, never>[]) {
      insAsset.run(
        Number(a.id),
        a.kind === "crypto" ? "crypto" : "stock",
        String(a.provider_id ?? ""),
        String(a.symbol ?? ""),
        String(a.name ?? ""),
        String(a.currency ?? "EUR"),
      );
    }

    const insTrade = db.prepare(
      "INSERT INTO trades (id, asset_id, side, quantity, unit_price, fee, date, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    );
    for (const t of (data.trades ?? []) as Record<string, never>[]) {
      insTrade.run(
        Number(t.id),
        Number(t.asset_id),
        t.side === "sell" ? "sell" : "buy",
        Number(t.quantity ?? 0),
        Number(t.unit_price ?? 0),
        Number(t.fee ?? 0),
        String(t.date ?? todayIso()),
        String(t.note ?? ""),
      );
    }

    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    return fail(`Importazione fallita: ${e instanceof Error ? e.message : "errore sconosciuto"}`);
  }

  setSetting("last_import", new Date().toISOString());
  aggiorna();
  return OK;
}

/** Cancella tutti i movimenti e gli investimenti, tenendo categorie e conti. */
export async function wipeData(): Promise<ActionResult> {
  const db = getDb();
  db.exec(
    "DELETE FROM pending_income; DELETE FROM recurring; DELETE FROM trades; DELETE FROM assets; DELETE FROM transactions; DELETE FROM snapshots;",
  );
  // Senza i movimenti non c'è più niente di scaricato: se restasse la data
  // dell'ultimo scarico, la banca ripartirebbe da lì e il periodo prima
  // resterebbe vuoto per sempre.
  db.exec("UPDATE bank_accounts SET ultimo_sync = ''");
  aggiorna();
  return OK;
}
