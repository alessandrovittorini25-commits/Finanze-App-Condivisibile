import type { DatabaseSync } from "node:sqlite";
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
      db.prepare(
        `INSERT INTO transactions
           (kind, amount_cents, date, category_id, account_id, note, recurring_id,
            transfer_id, bank_ref, investment_trade_id)
         VALUES ('expense', ?, ?, NULL, ?, ?, NULL, NULL, '', ?)
         ON CONFLICT(investment_trade_id) DO UPDATE SET
           kind = 'expense',
           amount_cents = excluded.amount_cents,
           date = excluded.date,
           category_id = NULL,
           account_id = excluded.account_id,
           note = excluded.note,
           recurring_id = NULL,
           transfer_id = NULL`,
      ).run(
        controvaloreAcquistoCents(input.quantity, input.unitPrice, input.fee),
        input.date,
        input.accountId,
        `Acquisto ${asset.symbol}`,
        tradeId,
      );
    } else {
      db.prepare("DELETE FROM transactions WHERE investment_trade_id = ?").run(tradeId);
    }

    return tradeId;
  });
}

export function eliminaOperazioneInvestimento(db: DatabaseSync, tradeId: number): void {
  atomica(db, () => {
    db.prepare("DELETE FROM transactions WHERE investment_trade_id = ?").run(tradeId);
    const result = db.prepare("DELETE FROM trades WHERE id = ?").run(tradeId);
    if (result.changes !== 1) throw new Error("Operazione non trovata.");
  });
}

export function eliminaTitoloConMovimenti(db: DatabaseSync, assetId: number): void {
  atomica(db, () => {
    db.prepare(
      `DELETE FROM transactions
        WHERE investment_trade_id IN (SELECT id FROM trades WHERE asset_id = ?)`,
    ).run(assetId);
    const result = db.prepare("DELETE FROM assets WHERE id = ?").run(assetId);
    if (result.changes !== 1) throw new Error("Titolo non trovato.");
  });
}
