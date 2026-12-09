import fs from "node:fs";
import path from "node:path";
import { DATA_DIR, all, getDb, getSetting, one, run, setSetting } from "./db";
import { salvaOperazioneInvestimento } from "./investimenti-conti";
import { bonificoDelDeposito, vicino } from "./depositi";
import { type DepositoEuro, type VoceRegistro, daRegistro, depositiEuro, firma } from "./kraken-regole";

/**
 * Kraken, in sola lettura: gli acquisti fatti lì entrano nell'app da soli.
 *
 * La banca sa quanti euro sono partiti verso Kraken, non quanti bitcoin ci
 * hai comprato. Quel pezzo lo sa solo Kraken, e glielo si chiede con una chiave
 * che **può solo guardare**: niente ordini, niente prelievi.
 *
 * La chiave sta in `data/kraken.json`, leggibile solo da te, fuori dal
 * database: così non finisce nei backup e non passa mai per GitHub — `data/` è
 * escluso. Alla pagina non torna mai indietro: l'app sa che c'è, non cosa c'è.
 */

const FILE = path.join(DATA_DIR, "kraken.json");
const API = "https://api.kraken.com";

/** Ogni quanto il motore ripassa da solo: gli acquisti non hanno fretta. */
const MINUTI_FRA_I_CONTROLLI = 30;

export type ConfigKraken = {
  chiave: string;
  segreto: string;
  /** Il conto dell'app da cui escono i soldi degli acquisti. */
  contoId: number;
};

export class ErroreKraken extends Error {}

export function leggiConfigKraken(): ConfigKraken | null {
  try {
    const c = JSON.parse(fs.readFileSync(FILE, "utf8")) as Partial<ConfigKraken>;
    if (!c.chiave || !c.segreto || typeof c.contoId !== "number") return null;
    return { chiave: c.chiave, segreto: c.segreto, contoId: c.contoId };
  } catch {
    return null;
  }
}

function scriviConfigKraken(c: ConfigKraken) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  // Un segreto: leggibile solo dal tuo utente, come la chiave delle banche.
  fs.writeFileSync(FILE, JSON.stringify(c, null, 2), { mode: 0o600 });
}

export function scollegaKrakenFile() {
  try {
    fs.unlinkSync(FILE);
  } catch {
    /* non era collegato */
  }
}

/** Kraken vuole un numero che cresce sempre: i microsecondi bastano. */
let ultimoNonce = 0;
function nonce(): string {
  ultimoNonce = Math.max(ultimoNonce + 1, Date.now() * 1000);
  return String(ultimoNonce);
}

/** Traduce gli errori di Kraken in qualcosa che si capisce. */
function spiega(errori: string[]): string {
  const e = errori.join(" ");
  if (/Invalid key/i.test(e)) return "Kraken non riconosce la chiave: controlla di averla copiata intera.";
  if (/Invalid signature/i.test(e)) {
    return "La chiave privata non torna: copiala di nuovo, intera, senza spazi.";
  }
  if (/Permission denied/i.test(e)) {
    return "Alla chiave manca un permesso: servono «Query» ed «Esegui query su voci ledger».";
  }
  if (/Invalid nonce/i.test(e)) return "Kraken ha rifiutato la richiesta per un problema di tempo: riprova fra un minuto.";
  if (/Rate limit|Too many/i.test(e)) return "Troppe richieste a Kraken: riprova fra qualche minuto.";
  return `Kraken ha risposto: ${e}`;
}

async function privato<T>(
  c: Pick<ConfigKraken, "chiave" | "segreto">,
  percorso: string,
  parametri: Record<string, string> = {},
): Promise<T> {
  const n = nonce();
  const corpo = new URLSearchParams({ nonce: n, ...parametri }).toString();

  let r: Response;
  try {
    r = await fetch(API + percorso, {
      method: "POST",
      headers: {
        "API-Key": c.chiave,
        "API-Sign": firma(percorso, n, corpo, c.segreto),
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: corpo,
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new ErroreKraken("Kraken non risponde: controlla la connessione e riprova.");
  }

  const json = (await r.json().catch(() => null)) as { error?: string[]; result?: T } | null;
  if (!json) throw new ErroreKraken(`Kraken ha risposto in modo illeggibile (${r.status}).`);
  if (json.error?.length) throw new ErroreKraken(spiega(json.error));
  if (json.result === undefined) throw new ErroreKraken("Kraken non ha mandato dati.");
  return json.result;
}

/** I saldi su Kraken, come li chiama Kraken: ZEUR, XXBT, XETH… */
async function saldiKraken(c: Pick<ConfigKraken, "chiave" | "segreto">) {
  return privato<Record<string, string>>(c, "/0/private/Balance");
}

/**
 * Tutto il registro, pagina per pagina: Kraken ne dà 50 voci alla volta.
 *
 * Il registro e non lo storico degli scambi: è lì che si vede in che valuta
 * Kraken ha preso la commissione, e quindi quanto è arrivato davvero.
 */
async function registroKraken(c: ConfigKraken): Promise<VoceRegistro[]> {
  const fuori: VoceRegistro[] = [];
  for (let ofs = 0; ofs < 5_000; ofs += 50) {
    const r = await privato<{ ledger: Record<string, VoceRegistro>; count: number }>(
      c,
      "/0/private/Ledgers",
      { ofs: String(ofs) },
    );
    const pagina = Object.values(r.ledger ?? {});
    fuori.push(...pagina);
    if (pagina.length === 0 || fuori.length >= r.count) break;
  }
  return fuori;
}

/**
 * Collega Kraken: prova la chiave **prima** di salvarla.
 *
 * Una chiave sbagliata salvata non dà errori subito: semplicemente gli
 * acquisti non arrivano mai, e te ne accorgi dopo settimane. Meglio sapere ora.
 */
export async function collegaKrakenConChiave(c: ConfigKraken): Promise<void> {
  const conto = one<{ id: number }>("SELECT id FROM accounts WHERE id = ? AND archived = 0", c.contoId);
  if (!conto) throw new ErroreKraken("Il conto scelto non esiste più.");

  await saldiKraken(c);
  // Anche il permesso del registro: è quello che serve davvero, e se manca la
  // chiave sembra funzionare finché non c'è il primo acquisto da importare.
  await privato(c, "/0/private/Ledgers", { ofs: "0" });

  scriviConfigKraken(c);
  setSetting("kraken_errore", "");
}

export type EsitoKraken = {
  importati: number;
  /** Commissioni di rete dei prelievi verso i tuoi wallet. */
  commissioni: number;
  /** Bonifici riconosciuti come giroconti verso Kraken. */
  giroconti?: number;
  saltati: string[];
  saldoEuroKraken: number | null;
};

/** L'ultimo prezzo noto di un titolo, in euro: quello che l'app tiene aggiornato. */
function prezzoDelMomento(assetId: number): number | null {
  const r = one<{ price_eur: number }>(
    `SELECT q.price_eur FROM quote_cache q JOIN assets a ON q.key = a.kind || ':' || a.provider_id
      WHERE a.id = ?`,
    assetId,
  );
  return r && r.price_eur > 0 ? r.price_eur : null;
}

/**
 * L'entrata di una ricompensa, in «Extra / Bonus», sul conto Kraken. Una sola
 * per ricompensa: si riconosce dal riferimento nella nota.
 */
export function entrataRicompensa(
  contoId: number,
  rif: string,
  nota: string,
  data: string,
  euro: number,
): void {
  const refid = rif.replace(/^kraken:/, "");
  const c = Math.round(euro * 100);
  if (c <= 0) return;
  if (one("SELECT id FROM transactions WHERE kind = 'income' AND note LIKE ?", `%${refid}%`)) return;
  const categoria = one<{ id: number }>(
    "SELECT id FROM categories WHERE kind = 'income' AND lower(name) LIKE 'extra%' AND archived = 0",
  );
  run(
    `INSERT INTO transactions (kind, amount_cents, date, category_id, account_id, note)
     VALUES ('income', ?, ?, ?, ?, ?)`,
    c,
    data,
    categoria?.id ?? null,
    contoId,
    `${nota}, regalata · ${refid}`,
  );
}

/** Acquisti già importati: si riconoscono dal riferimento dello scambio. */
function giaImportato(rif: string): boolean {
  const txid = rif.replace(/^kraken:/, "");
  return Boolean(
    one<{ id: number }>(
      "SELECT id FROM trades WHERE rif_esterno = ? OR note LIKE ?",
      rif,
      `%${txid}%`,
    ),
  );
}

/**
 * Porta nell'app gli acquisti fatti su Kraken che non ci sono ancora.
 *
 * Ognuno diventa un acquisto in Investimenti «pagato da» il conto Kraken, cioè
 * esattamente quello che faresti a mano: i bitcoin entrano nel patrimonio e gli
 * euro escono dal conto Kraken, commissione compresa.
 */
export async function importaDaKraken(forzato = false): Promise<EsitoKraken | null> {
  const c = leggiConfigKraken();
  if (!c) return null;

  if (!forzato) {
    const ultimo = Date.parse(getSetting("kraken_controllo", ""));
    if (Number.isFinite(ultimo) && Date.now() - ultimo < MINUTI_FRA_I_CONTROLLI * 60_000) {
      return { importati: 0, commissioni: 0, saltati: [], saldoEuroKraken: null };
    }
  }
  setSetting("kraken_controllo", new Date().toISOString());

  let voci: VoceRegistro[];
  let saldi: Record<string, string>;
  try {
    saldi = await saldiKraken(c);
    voci = await registroKraken(c);
  } catch (e) {
    setSetting("kraken_errore", e instanceof Error ? e.message : "errore");
    throw e;
  }
  setSetting("kraken_errore", "");

  const titoli = new Map(
    all<{ id: number; symbol: string }>("SELECT id, symbol FROM assets WHERE kind = 'crypto'").map(
      (a) => [a.symbol.toUpperCase(), a.id],
    ),
  );

  const { acquisti, commissioni, saltati } = daRegistro(voci);
  let importati = 0;
  let commissioniRegistrate = 0;
  // Dal più vecchio: così, se qualcosa si ferma a metà, quello che è entrato
  // è un pezzo di storia continuo e non un buco in mezzo.
  for (const a of acquisti.sort((x, y) => x.data.localeCompare(y.data))) {
    if (giaImportato(a.rif)) continue;

    const assetId = titoli.get(a.simbolo);
    if (!assetId) {
      saltati.push(`${a.quantita} ${a.simbolo}: nell'app non c'è un titolo ${a.simbolo}`);
      continue;
    }

    // Una ricompensa vale quanto valevano le crypto quando sono arrivate: il
    // prezzo del momento, che l'app aggiorna ogni pochi minuti. Diventa
    // un'entrata (il regalo) e un acquisto a quel prezzo pagato dal conto
    // Kraken: le due righe si annullano sul conto, l'entrata resta nel mese,
    // i bitcoin restano negli investimenti con un costo vero invece che zero.
    let prezzo = a.prezzo;
    if (a.ricompensa) {
      prezzo = prezzoDelMomento(assetId) ?? 0;
      if (prezzo <= 0) {
        saltati.push(`${a.nota}: ${a.quantita} ${a.simbolo} senza un prezzo per dargli un valore`);
      }
    }

    const tradeId = salvaOperazioneInvestimento(getDb(), {
      id: null,
      assetId,
      side: "buy",
      quantity: a.quantita,
      unitPrice: prezzo,
      fee: a.commissione,
      date: a.data,
      // Il riferimento sta anche nella nota: se il salvataggio qui sotto non
      // arrivasse, il prossimo giro lo riconoscerebbe lo stesso.
      note: `${a.nota ?? "Kraken"} · ${a.rif.replace(/^kraken:/, "")}`,
      // Senza un valore non si scrive niente sul conto: una riga da 0,00 €
      // non dice niente e sporca l'elenco.
      accountId: a.ricompensa && prezzo <= 0 ? null : c.contoId,
    });
    run(
      "UPDATE trades SET rif_esterno = ?, ricompensa = ? WHERE id = ?",
      a.rif,
      a.ricompensa ? 1 : 0,
      tradeId,
    );
    if (a.ricompensa && prezzo > 0) {
      entrataRicompensa(c.contoId, a.rif, a.nota ?? "Ricompensa Kraken", a.data, a.quantita * prezzo);
    }
    importati++;
  }

  // Le commissioni dei prelievi verso i tuoi wallet, registrate come quelle che
  // avevi già: vendita a prezzo zero, esclusa dal Fisco. Dopo gli acquisti, così
  // non si «vende» mai un bitcoin che l'app non ha ancora visto arrivare.
  for (const k of commissioni.sort((x, y) => x.data.localeCompare(y.data))) {
    if (giaImportato(k.rif)) continue;
    const assetId = titoli.get(k.simbolo);
    if (!assetId) {
      saltati.push(`commissione di ${k.quantita} ${k.simbolo}: nell'app non c'è un titolo ${k.simbolo}`);
      continue;
    }
    const tradeId = salvaOperazioneInvestimento(getDb(), {
      id: null,
      assetId,
      side: "sell",
      quantity: k.quantita,
      unitPrice: 0,
      fee: 0,
      date: k.data,
      note: `Commissione di rete (Kraken → wallet) · ${k.rif.replace(/^kraken:/, "")}`,
      accountId: null,
    });
    run("UPDATE trades SET rif_esterno = ?, escluso_fisco = 1 WHERE id = ?", k.rif, tradeId);
    commissioniRegistrate++;
  }

  const giroconti = abbinaDepositi(depositiEuro(voci), c.contoId);

  const euro = Number(saldi.ZEUR ?? saldi.EUR ?? NaN);
  const saldoEuroKraken = Number.isFinite(euro) ? Math.round(euro * 100) : null;
  setSetting(
    "kraken_saldi",
    JSON.stringify({
      il: new Date().toISOString(),
      euroCents: saldoEuroKraken,
      btc: Number(saldi.XXBT ?? saldi.XBT ?? 0),
      eth: Number(saldi.XETH ?? saldi.ETH ?? 0),
    }),
  );
  if (saltati.length) setSetting("kraken_saltati", saltati.join("\n").slice(0, 800));
  else setSetting("kraken_saltati", "");

  return { importati, commissioni: commissioniRegistrate, giroconti, saltati, saldoEuroKraken };
}

/**
 * I bonifici che hanno portato euro su Kraken diventano giroconti.
 *
 * Il caso che l'ha fatto nascere: 1.500 € da Buddybank il 5 dicembre. Buddybank
 * non dice a chi va un bonifico, e la causale non diceva «kraken»: il bonifico
 * è finito fra le spese, in «Abbonamenti». Ma Kraken scrive nel registro ogni
 * euro che arriva, quindi il bonifico si riconosce dall'altra parte: stessa
 * cifra, pochi giorni di distanza. Che tu l'abbia già confermato come spesa o
 * che sia ancora in attesa, diventa un giroconto verso il conto Kraken.
 *
 * Un deposito che ha già il suo giroconto si salta: quelli di novembre, con la
 * parola nella causale, l'app li aveva riconosciuti allora.
 */
function abbinaDepositi(depositi: DepositoEuro[], contoKraken: number): number {
  if (depositi.length === 0) return 0;
  const db = getDb();
  const giaEntrati = all<{ date: string; amount_cents: number }>(
    `SELECT date, amount_cents FROM transactions
      WHERE account_id = ? AND kind = 'income' AND transfer_id IS NOT NULL`,
    contoKraken,
  );
  let fatti = 0;

  for (const d of depositi) {
    if (giaEntrati.some((g) => g.amount_cents === d.centesimi && vicino(g.date, d.data))) continue;

    // Le spese già registrate che potrebbero essere quel bonifico: non un
    // giroconto, non un investimento, non un acquisto con dei resi collegati,
    // non una che hai bloccato tu.
    const registrati = all<{ id: number; date: string; amount_cents: number }>(
      `SELECT id, date, amount_cents FROM transactions t
        WHERE kind = 'expense' AND amount_cents = ? AND account_id IS NOT NULL AND account_id <> ?
          AND transfer_id IS NULL AND investment_trade_id IS NULL AND bloccato = 0
          AND NOT EXISTS (SELECT 1 FROM rimborsi_collegati rc WHERE rc.acquisto_id = t.id)`,
      d.centesimi,
      contoKraken,
    );
    const inAttesa = all<{ riferimento: string; data: string; descrizione: string; account_id: number }>(
      `SELECT bi.riferimento, bi.data, bi.descrizione, ba.account_id
         FROM bank_inbox bi JOIN bank_accounts ba ON ba.id = bi.bank_account_id
        WHERE bi.centesimi = ? AND ba.account_id IS NOT NULL AND ba.account_id <> ?`,
      -d.centesimi,
      contoKraken,
    );
    const scelto = bonificoDelDeposito(d, [
      ...registrati.map((r) => ({ chiave: `t:${r.id}`, data: r.date, centesimi: r.amount_cents })),
      ...inAttesa.map((r) => ({ chiave: `b:${r.riferimento}`, data: r.data, centesimi: d.centesimi })),
    ]);
    if (!scelto) continue;

    const nota = `Deposito su Kraken · ${d.rif.replace(/^kraken:/, "")}`;
    db.exec("BEGIN");
    try {
      let uscita: number;
      if (scelto.startsWith("t:")) {
        uscita = Number(scelto.slice(2));
        // La categoria se ne va: un giroconto non è una spesa di niente.
        run("UPDATE transactions SET transfer_id = ?, category_id = NULL WHERE id = ?", uscita, uscita);
      } else {
        const r = inAttesa.find((x) => `b:${x.riferimento}` === scelto)!;
        uscita = Number(
          run(
            `INSERT INTO transactions (kind, amount_cents, date, account_id, note, bank_ref)
             VALUES ('expense', ?, ?, ?, ?, ?)`,
            d.centesimi,
            r.data,
            r.account_id,
            r.descrizione.slice(0, 300),
            r.riferimento,
          ).lastInsertRowid,
        );
        run("UPDATE transactions SET transfer_id = ? WHERE id = ?", uscita, uscita);
        run("DELETE FROM bank_inbox WHERE riferimento = ?", r.riferimento);
      }
      run(
        `INSERT INTO transactions (kind, amount_cents, date, account_id, note, transfer_id)
         VALUES ('income', ?, ?, ?, ?, ?)`,
        d.centesimi,
        d.data,
        contoKraken,
        nota,
        uscita,
      );
      db.exec("COMMIT");
      giaEntrati.push({ date: d.data, amount_cents: d.centesimi });
      fatti++;
    } catch {
      db.exec("ROLLBACK");
    }
  }
  return fatti;
}

export type StatoKraken = {
  collegato: boolean;
  contoId: number | null;
  ultimoControllo: string;
  errore: string;
  saltati: string[];
  saldi: { il: string; euroCents: number | null; btc: number; eth: number } | null;
  /** Il saldo del conto Kraken secondo l'app, per confrontarlo con quello vero. */
  saldoApp: number | null;
};

export function statoKraken(): StatoKraken {
  const c = leggiConfigKraken();
  let saldi: StatoKraken["saldi"] = null;
  try {
    saldi = JSON.parse(getSetting("kraken_saldi", "null"));
  } catch {
    saldi = null;
  }
  const saldoApp = c
    ? (one<{ s: number }>(
        `SELECT a.opening_cents + COALESCE((
           SELECT SUM(CASE WHEN t.kind = 'income' THEN t.amount_cents ELSE -t.amount_cents END)
             FROM transactions t WHERE t.account_id = a.id), 0) AS s
           FROM accounts a WHERE a.id = ?`,
        c.contoId,
      )?.s ?? null)
    : null;

  return {
    collegato: c !== null,
    contoId: c?.contoId ?? null,
    ultimoControllo: getSetting("kraken_controllo", ""),
    errore: getSetting("kraken_errore", ""),
    saltati: getSetting("kraken_saltati", "").split("\n").filter(Boolean),
    saldi,
    saldoApp,
  };
}
