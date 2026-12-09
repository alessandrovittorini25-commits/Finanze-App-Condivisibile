import type { DatabaseSync } from "node:sqlite";

/**
 * Backup e ripristino di **tutto** il database.
 *
 * Il backup di prima elencava le tabelle a mano: sette, scritte quando l'app ne
 * aveva sette. Poi ne sono arrivate altre tredici e nessuno le ha aggiunte, e
 * il ripristino ha cominciato a fare danni invece che a riparare: svuotava lo
 * storico del patrimonio senza rimetterlo, perdeva il segno «escluso dal Fisco»
 * sulle commissioni di rete, e dimenticava da dove venivano gli acquisti di
 * Kraken — che al giro dopo sarebbero stati importati una seconda volta.
 *
 * Qui l'elenco lo dà il database stesso, e il ripristino rimette tutte le
 * colonne che trova: una tabella o una colonna nuova entra nel backup senza
 * che nessuno debba ricordarselo.
 *
 * Il modulo riceve il database da fuori, così si prova con `node --test` su un
 * database in memoria.
 */

export const VERSIONE = 2;

/**
 * Le tabelle che non si salvano: sono copie di dati che stanno altrove e che
 * l'app si rifà da sola (i prezzi del momento li richiede alla prima pagina).
 */
const NON_SI_SALVANO = new Set(["quote_cache"]);

/**
 * Le impostazioni del PIN non escono dall'app e non ci rientrano da un file.
 * Con impronta, sale e sessione in mano, chi trova un backup potrebbe fabbricarsi
 * il cookie di sblocco o provare tutti i PIN in un attimo sul proprio computer;
 * e ripristinando un backup vecchio il PIN cambierebbe, o sparirebbe, senza
 * che tu lo decida.
 */
function eDelPin(tabella: string, riga: Record<string, unknown>): boolean {
  return tabella === "settings" && typeof riga.key === "string" && riga.key.startsWith("pin_");
}

/** Le sette tabelle del backup di prima, che le aveva in cima al file. */
const TABELLE_VERSIONE_1 = [
  "accounts",
  "categories",
  "transactions",
  "pending_income",
  "recurring",
  "assets",
  "trades",
];

type Valore = string | number | bigint | null;
export type Backup = {
  app: "finanze";
  versione: number;
  esportato_il: string;
  tabelle: Record<string, Array<Record<string, Valore>>>;
};

function tabelleDelDatabase(db: DatabaseSync): string[] {
  return (
    db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
      )
      .all() as Array<{ name: string }>
  )
    .map((r) => r.name)
    .filter((n) => !NON_SI_SALVANO.has(n));
}

function colonne(db: DatabaseSync, tabella: string): Set<string> {
  return new Set(
    (db.prepare(`PRAGMA table_info("${tabella}")`).all() as Array<{ name: string }>).map(
      (c) => c.name,
    ),
  );
}

/** Tutto il database in un oggetto, una chiave per tabella. */
export function esportaTutto(db: DatabaseSync): Backup {
  const tabelle: Backup["tabelle"] = {};
  for (const t of tabelleDelDatabase(db)) {
    tabelle[t] = (db.prepare(`SELECT * FROM "${t}"`).all() as Array<Record<string, Valore>>)
      .filter((r) => !eDelPin(t, r))
      .map((r) => ({ ...r }));
  }
  return { app: "finanze", versione: VERSIONE, esportato_il: new Date().toISOString(), tabelle };
}

/**
 * Le tabelle di un backup, che sia di quelli nuovi o di quelli di prima: i
 * backup vecchi avevano le sette tabelle direttamente in cima al file.
 */
export function tabelleDelBackup(dati: unknown): Record<string, unknown[]> | null {
  if (!dati || typeof dati !== "object") return null;
  const d = dati as Record<string, unknown>;
  if (d.tabelle && typeof d.tabelle === "object") {
    const t = d.tabelle as Record<string, unknown>;
    return Array.isArray(t.transactions) ? (t as Record<string, unknown[]>) : null;
  }
  if (!Array.isArray(d.transactions)) return null;
  const vecchie: Record<string, unknown[]> = {};
  for (const nome of TABELLE_VERSIONE_1) if (Array.isArray(d[nome])) vecchie[nome] = d[nome] as unknown[];
  return vecchie;
}

/** Solo valori che SQLite sa mettere in una cella: il resto diventa vuoto. */
function cella(v: unknown): Valore {
  if (v === null || v === undefined) return null;
  if (typeof v === "number" || typeof v === "string" || typeof v === "bigint") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  return null;
}

export type EsitoRipristino = { tabelle: number; righe: number };

/**
 * Sostituisce il contenuto delle tabelle presenti nel backup.
 *
 * Le tabelle che il backup non ha restano come sono: un backup di prima non
 * sa niente dei resi o dei wallet, e svuotarli per non rimettere niente
 * sarebbe solo perdere dati. Delle colonne si rimettono quelle che esistono
 * sia nel backup sia nel database di oggi; le altre prendono il valore di
 * partenza.
 *
 * Tutto in una transazione, con i controlli dei collegamenti rimandati alla
 * fine: se il backup è incoerente non entra niente, e i dati di prima restano.
 */
export function ripristinaTutto(db: DatabaseSync, dati: unknown): EsitoRipristino {
  const tabelle = tabelleDelBackup(dati);
  if (!tabelle) throw new Error("Il file non sembra un backup di questa app.");

  const esistenti = new Set(tabelleDelDatabase(db));
  const daRimettere = Object.keys(tabelle).filter((t) => esistenti.has(t));

  let righe = 0;
  db.exec("BEGIN");
  try {
    // Un movimento rimanda a un conto, un reso a due movimenti: rimettendo le
    // tabelle una alla volta, a metà strada i collegamenti non tornano. Si
    // controllano tutti insieme alla fine, al COMMIT.
    db.exec("PRAGMA defer_foreign_keys = ON");

    for (const t of daRimettere) {
      db.exec(t === "settings" ? `DELETE FROM settings WHERE key NOT LIKE 'pin\\_%' ESCAPE '\\'` : `DELETE FROM "${t}"`);
    }

    for (const t of daRimettere) {
      const valide = colonne(db, t);
      for (const grezza of tabelle[t]) {
        if (!grezza || typeof grezza !== "object") continue;
        const riga = grezza as Record<string, unknown>;
        if (eDelPin(t, riga)) continue;
        const nomi = Object.keys(riga).filter((c) => valide.has(c));
        if (nomi.length === 0) continue;
        db.prepare(
          `INSERT INTO "${t}" (${nomi.map((c) => `"${c}"`).join(", ")})
           VALUES (${nomi.map(() => "?").join(", ")})`,
        ).run(...nomi.map((c) => cella(riga[c])));
        righe++;
      }
    }
    db.exec("COMMIT");
  } catch (e) {
    try {
      db.exec("ROLLBACK");
    } catch {
      /* già chiusa */
    }
    throw e;
  }
  return { tabelle: daRimettere.length, righe };
}
