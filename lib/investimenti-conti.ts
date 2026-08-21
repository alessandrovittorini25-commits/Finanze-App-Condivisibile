import type { DatabaseSync } from "node:sqlite";
import { movimentiCompatibili } from "./autoconferma.ts";
import { toCents } from "./money.ts";
import type { Side } from "./types.ts";

export type OperazioneInvestimentoInput = {
  id: number | null;
  assetId: number;
  side: Side;
  quantity: number;
  unitPrice: number;
  fee: number;
  date: string;
  note: string;
  accountId: number | null;
};

export function controvaloreAcquistoCents(
  quantity: number,
  unitPrice: number,
  fee: number,
): number {
  return toCents(quantity * unitPrice + Math.max(0, fee));
}

/** Il solo conto Fineco EUR abbinato, oppure nessun predefinito se è ambiguo. */
export function contoFinecoUnivoco(db: DatabaseSync): number | null {
  const rows = db
    .prepare(
      `SELECT DISTINCT ba.account_id
         FROM bank_accounts ba
         JOIN bank_links bl ON bl.id = ba.link_id
         JOIN accounts a ON a.id = ba.account_id
        WHERE ba.account_id IS NOT NULL
          AND ba.valuta = 'EUR'
          AND a.archived = 0
          AND lower(bl.banca) LIKE '%fineco%'`,
    )
    .all() as Array<{ account_id: number }>;
  return rows.length === 1 ? rows[0].account_id : null;
}

function atomica<T>(db: DatabaseSync, work: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // SQLite può aver già chiuso la transazione.
    }
    throw error;
  }
}

type AddebitoConfermato = {
  id: number;
  kind: string;
  amount_cents: number;
  date: string;
};

type AddebitoInbox = {
  riferimento: string;
  data: string;
  centesimi: number;
  descrizione: string;
  categoria_id: number | null;
};

function riconciliaAddebitoEsistente(
  db: DatabaseSync,
  tradeId: number,
  accountId: number,
  amountCents: number,
  tradeDate: string,
  note: string,
): boolean {
  const riferimentoAcquisto = { centesimi: -amountCents, data: tradeDate };
  const confermati = movimentiCompatibili(
    riferimentoAcquisto,
    db
      .prepare(
        `SELECT id, kind, amount_cents, date
           FROM transactions
          WHERE account_id = ?
            AND bank_ref <> ''
            AND investment_trade_id IS NULL
            AND transfer_id IS NULL
            AND recurring_id IS NULL`,
      )
      .all(accountId) as AddebitoConfermato[],
  );

  const inbox = db
    .prepare(
      `SELECT bi.riferimento, bi.data, bi.centesimi, bi.descrizione, bi.categoria_id
         FROM bank_inbox bi
         JOIN bank_accounts ba ON ba.id = bi.bank_account_id
        WHERE ba.account_id = ?
          AND bi.centesimi < 0
          AND bi.sospeso = 0`,
    )
    .all(accountId) as AddebitoInbox[];
  const inboxCompatibili = movimentiCompatibili(
    riferimentoAcquisto,
    inbox.map((riga, id) => ({
      id,
      kind: "expense",
      amount_cents: Math.abs(riga.centesimi),
      date: riga.data,
    })),
  ).map((riga) => inbox[riga.id]);

  if (confermati.length + inboxCompatibili.length !== 1) {
    // Dopo aver registrato il trade, queste righe somigliano a un doppione:
    // restano visibili, ma l'autoconferma non può trasformarle in una seconda uscita.
    const segnaDoppio = db.prepare("UPDATE bank_inbox SET duplicato = 1 WHERE riferimento = ?");
    for (const riga of inboxCompatibili) segnaDoppio.run(riga.riferimento);
    return false;
  }

  if (confermati.length === 1) {
    db.prepare(
      `UPDATE transactions
          SET investment_trade_id = ?
        WHERE id = ? AND investment_trade_id IS NULL`,
    ).run(tradeId, confermati[0].id);
    return true;
  }

  const candidato = inboxCompatibili[0];
  db.prepare(
    `INSERT INTO transactions
       (kind, amount_cents, date, category_id, account_id, note, recurring_id,
        transfer_id, bank_ref, investment_trade_id)
     VALUES ('expense', ?, ?, ?, ?, ?, NULL, NULL, ?, ?)`,
  ).run(
    Math.abs(candidato.centesimi),
    candidato.data,
    candidato.categoria_id,
    accountId,
    candidato.descrizione.slice(0, 300) || note,
    candidato.riferimento,
    tradeId,
  );
  db.prepare("DELETE FROM bank_inbox WHERE riferimento = ?").run(candidato.riferimento);
  return true;
}

function scollegaOEliminaMovimento(db: DatabaseSync, tradeId: number): void {
  db.prepare(
    `UPDATE transactions
        SET investment_trade_id = NULL
      WHERE investment_trade_id = ? AND bank_ref <> ''`,
  ).run(tradeId);
  db.prepare(
    `DELETE FROM transactions
      WHERE investment_trade_id = ? AND bank_ref = ''`,
  ).run(tradeId);
}

export function salvaOperazioneInvestimento(
  db: DatabaseSync,
  input: OperazioneInvestimentoInput,
): number {
  return atomica(db, () => {
    const asset = db.prepare("SELECT symbol FROM assets WHERE id = ?").get(input.assetId) as
      | { symbol: string }
      | undefined;
    if (!asset) throw new Error("Titolo non trovato.");

    if (input.accountId !== null) {
      const account = db
        .prepare("SELECT id FROM accounts WHERE id = ? AND archived = 0")
        .get(input.accountId);
      if (!account) throw new Error("Il conto scelto non è disponibile.");
    }

    let tradeId = input.id;
    if (tradeId === null) {
      const result = db
        .prepare(
          `INSERT INTO trades (asset_id, side, quantity, unit_price, fee, date, note)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.assetId,
          input.side,
          input.quantity,
          input.unitPrice,
          input.fee,
          input.date,
          input.note,
        );
      tradeId = Number(result.lastInsertRowid);
    } else {
      const result = db
        .prepare(
          `UPDATE trades
              SET asset_id = ?, side = ?, quantity = ?, unit_price = ?, fee = ?, date = ?, note = ?
            WHERE id = ?`,
        )
        .run(
          input.assetId,
          input.side,
          input.quantity,
          input.unitPrice,
          input.fee,
          input.date,
          input.note,
          tradeId,
        );
      if (result.changes !== 1) throw new Error("Operazione non trovata.");
    }

    if (input.side === "buy" && input.accountId !== null) {
      const amountCents = controvaloreAcquistoCents(input.quantity, input.unitPrice, input.fee);
      const note = `Acquisto ${asset.symbol}`;
      const movimentoEsistente = db
        .prepare("SELECT id FROM transactions WHERE investment_trade_id = ?")
        .get(tradeId);
      if (
        !movimentoEsistente &&
        riconciliaAddebitoEsistente(
          db,
          tradeId,
          input.accountId,
          amountCents,
          input.date,
          note,
        )
      ) {
        return tradeId;
      }

      db.prepare(
        `INSERT INTO transactions
           (kind, amount_cents, date, category_id, account_id, note, recurring_id,
            transfer_id, bank_ref, investment_trade_id)
         VALUES ('expense', ?, ?, NULL, ?, ?, NULL, NULL, '', ?)
         ON CONFLICT(investment_trade_id) DO UPDATE SET
           kind = 'expense',
           amount_cents = excluded.amount_cents,
           date = excluded.date,
           category_id = CASE
             WHEN transactions.bank_ref <> '' THEN transactions.category_id
             ELSE NULL
           END,
           account_id = excluded.account_id,
           note = CASE
             WHEN transactions.bank_ref <> '' THEN transactions.note
             ELSE excluded.note
           END,
           recurring_id = NULL,
           transfer_id = NULL`,
      ).run(
        amountCents,
        input.date,
        input.accountId,
        note,
        tradeId,
      );
    } else {
      scollegaOEliminaMovimento(db, tradeId);
    }

    return tradeId;
  });
}

export function eliminaOperazioneInvestimento(db: DatabaseSync, tradeId: number): void {
  atomica(db, () => {
    scollegaOEliminaMovimento(db, tradeId);
    const result = db.prepare("DELETE FROM trades WHERE id = ?").run(tradeId);
    if (result.changes !== 1) throw new Error("Operazione non trovata.");
  });
}

export function eliminaTitoloConMovimenti(db: DatabaseSync, assetId: number): void {
  atomica(db, () => {
    db.prepare(
      `UPDATE transactions
          SET investment_trade_id = NULL
        WHERE bank_ref <> ''
          AND investment_trade_id IN (SELECT id FROM trades WHERE asset_id = ?)`,
    ).run(assetId);
    db.prepare(
      `DELETE FROM transactions
        WHERE bank_ref = ''
          AND investment_trade_id IN (SELECT id FROM trades WHERE asset_id = ?)`,
    ).run(assetId);
    const result = db.prepare("DELETE FROM assets WHERE id = ?").run(assetId);
    if (result.changes !== 1) throw new Error("Titolo non trovato.");
  });
}
