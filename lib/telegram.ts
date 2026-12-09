import fs from "node:fs";
import path from "node:path";
import { DATA_DIR } from "./db";
import { MESSAGGIO_AIUTO, interpretaComando, messaggioApri } from "./comandi";
import { type ContoNominabile, interpreta } from "./frasi";
import { indirizziPerIlTelefono } from "./rete";

/**
 * Il bot di Telegram a cui scrivere le spese al volo.
 *
 * Telegram tiene i messaggi in coda per 24 ore: puoi scrivere durante il
 * giorno anche col Mac spento, e quando l'app riparte se li prende tutti
 * insieme. Niente server esposti su internet: è l'app che va a chiedere.
 *
 * Il file di configurazione sta in `data/`, non nel database, così il token
 * non finisce dentro i backup.
 */

const FILE = path.join(DATA_DIR, "telegram.json");
const API = "https://api.telegram.org";

export type ConfigTelegram = {
  token: string;
  /** La conversazione autorizzata: gli altri vengono ignorati. */
  chatId: number | null;
  /** L'ultimo messaggio già letto, per non rileggerlo. */
  offset: number;
  nome: string;
};

export class ErroreTelegram extends Error {}

export function leggiConfig(): ConfigTelegram | null {
  try {
    const c = JSON.parse(fs.readFileSync(FILE, "utf8")) as Partial<ConfigTelegram>;
    if (!c.token) return null;
    return {
      token: c.token,
      chatId: typeof c.chatId === "number" ? c.chatId : null,
      offset: typeof c.offset === "number" ? c.offset : 0,
      nome: c.nome ?? "",
    };
  } catch {
    return null;
  }
}

function scriviConfig(c: ConfigTelegram) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  // Il token è un segreto: leggibile solo dall'utente, come la chiave delle banche.
  fs.writeFileSync(FILE, JSON.stringify(c, null, 2), { mode: 0o600 });
}

export function spegniTelegram() {
  try {
    fs.unlinkSync(FILE);
  } catch {
    /* non era acceso */
  }
}

/* ------------------------------------------------------------------ chiamate */

/**
 * Oltre questo non si aspetta più.
 *
 * Senza un limite, `fetch` resta appeso finché non ci rinuncia il sistema
 * operativo — minuti, con una rete che perde pacchetti o un wifi con portale di
 * accesso. Telegram non è mai indispensabile: meglio rinunciare al giro e
 * riprovare fra cinque minuti che restare fermi ad aspettarlo.
 */
const ATTESA_MASSIMA = 8000;

async function api<T>(
  token: string,
  metodo: string,
  corpo?: unknown,
  attesaMs = ATTESA_MASSIMA,
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API}/bot${token}/${metodo}`, {
      method: corpo ? "POST" : "GET",
      headers: corpo ? { "Content-Type": "application/json" } : undefined,
      body: corpo ? JSON.stringify(corpo) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(attesaMs),
    });
  } catch {
    throw new ErroreTelegram("Telegram non risponde. Controlla la connessione.");
  }

  const dati = (await res.json().catch(() => null)) as {
    ok?: boolean;
    result?: T;
    description?: string;
  } | null;

  if (!dati?.ok) {
    const d = dati?.description ?? "";
    if (res.status === 401 || /unauthorized/i.test(d)) {
      throw new ErroreTelegram("Il token non è valido: ricontrollalo su @BotFather.");
    }
    throw new ErroreTelegram(d || `Telegram ha risposto con un errore (${res.status}).`);
  }
  return dati.result as T;
}

/** Controlla che il token funzioni e restituisce il nome del bot. */
export async function provaToken(token: string): Promise<string> {
  const me = await api<{ username?: string; first_name?: string }>(token, "getMe");
  return me.username ? `@${me.username}` : (me.first_name ?? "bot");
}

export async function collega(token: string): Promise<ConfigTelegram> {
  const nome = await provaToken(token.trim());
  const c: ConfigTelegram = { token: token.trim(), chatId: null, offset: 0, nome };
  scriviConfig(c);
  return c;
}

export async function scrivi(testo: string): Promise<void> {
  const c = leggiConfig();
  if (!c?.chatId) return;
  try {
    await api(c.token, "sendMessage", { chat_id: c.chatId, text: testo });
  } catch {
    /* la conferma è un di più: se non parte, pazienza */
  }
}

/* ---------------------------------------------------------------- lettura */

export type SpesaScritta = {
  /** Identificativo del messaggio: serve a non registrarlo due volte. */
  id: number;
  quando: string;
  testo: string;
  /** Positivo = entrata, negativo = uscita. Null se non si è capito l'importo. */
  centesimi: number | null;
  descrizione: string;
  /** Il conto nominato nel messaggio, se c'era. */
  contoId: number | null;
};

type Aggiornamento = {
  update_id: number;
  message?: {
    message_id: number;
    date: number;
    text?: string;
    chat?: { id: number; first_name?: string };
  };
};

const ISTRUZIONI =
  "Ciao! Scrivimi le spese come ti vengono:\n\n" +
  "  12 spesa\n" +
  "  caffè 1,20\n" +
  "  +200 rimborso\n\n" +
  "Puoi anche dire da quale conto escono, basta nominarlo:\n\n" +
  "  35 benzina revolut\n" +
  "  20 pizza buddybank\n\n" +
  "Le trovi in Finanze la prossima volta che accendi il Mac.";

/**
 * Prende i messaggi arrivati da quando abbiamo controllato l'ultima volta.
 * Ignora chiunque non sia la conversazione autorizzata: il bot ha un nome
 * pubblico e chiunque potrebbe scrivergli.
 */
/**
 * `attesaSec` è l'**attesa lunga** di Telegram: con 0 la richiesta torna
 * subito, con 25 resta aperta fino a venticinque secondi e si chiude
 * nell'istante in cui arriva un messaggio.
 *
 * Serve ai comandi. Con il solo giro del motore ogni cinque minuti, scrivere
 * `/apri` e aspettare fino a cinque minuti la risposta è indistinguibile da un
 * bot rotto. Con l'attesa lunga la risposta arriva subito e le richieste
 * verso Telegram sono **meno**, non di più.
 */
export async function leggiMessaggi(
  conti: ContoNominabile[] = [],
  attesaSec = 0,
): Promise<SpesaScritta[]> {
  const c = leggiConfig();
  if (!c) return [];

  const aggiornamenti = await api<Aggiornamento[]>(
    c.token,
    `getUpdates?offset=${c.offset}&timeout=${attesaSec}&allowed_updates=["message"]`,
    undefined,
    // Il client deve aspettare più a lungo del server, altrimenti taglia la
    // richiesta proprio mentre Telegram la sta ancora tenendo aperta.
    attesaSec > 0 ? attesaSec * 1000 + 10_000 : ATTESA_MASSIMA,
  );
  if (aggiornamenti.length === 0) return [];

  let chatId = c.chatId;
  const fuori: number[] = [];
  const spese: SpesaScritta[] = [];
  const risposte: string[] = [];

  for (const a of aggiornamenti) {
    const m = a.message;
    if (!m?.text || !m.chat) continue;

    // La prima persona che scrive diventa la proprietaria della conversazione.
    if (chatId === null) chatId = m.chat.id;
    if (m.chat.id !== chatId) {
      fuori.push(m.chat.id);
      continue;
    }

    const testo = m.text.trim();

    // I comandi non sono spese: si risponde e si passa oltre. Quelli che non
    // conosciamo restano ignorati come prima — meglio zitti che registrare
    // «/boh» come se fosse un movimento.
    const comando = interpretaComando(testo);
    if (comando === "apri") {
      risposte.push(messaggioApri(indirizziPerIlTelefono()));
      continue;
    }
    if (comando === "aiuto") {
      risposte.push(MESSAGGIO_AIUTO);
      continue;
    }
    if (testo.startsWith("/")) continue;

    const letto = interpreta(testo, conti);
    spese.push({
      id: m.message_id,
      quando: new Date(m.date * 1000).toISOString().slice(0, 10),
      testo,
      centesimi: letto.centesimi,
      descrizione: letto.descrizione,
      contoId: letto.contoId,
    });
  }

  // L'offset va spostato comunque, anche sui messaggi scartati, altrimenti
  // li rileggeremmo per sempre.
  scriviConfig({
    ...c,
    chatId,
    offset: aggiornamenti[aggiornamenti.length - 1].update_id + 1,
  });

  if (fuori.length > 0) {
    console.warn(`Telegram: ignorati ${fuori.length} messaggi da conversazioni non autorizzate.`);
  }

  // Le risposte partono **dopo** aver salvato l'offset: se l'invio fallisce si
  // perde la risposta, non il messaggio, e non si finisce a rispondere in
  // eterno allo stesso comando.
  for (const r of risposte) {
    try {
      await scrivi(r);
    } catch {
      /* rete giù: pazienza, il comando si può ridare */
    }
  }

  // Se è il primo contatto, spieghiamo come si usa.
  if (c.chatId === null && chatId !== null) await scrivi(ISTRUZIONI);

  return spese;
}

