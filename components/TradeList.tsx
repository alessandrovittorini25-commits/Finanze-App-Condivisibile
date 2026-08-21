"use client";

import { useState } from "react";
import { deleteTrade } from "@/lib/actions";
import { fmtDate, fmtEur, fmtPrice, fmtQty } from "@/lib/money";
import type { TradeWithAccount } from "@/lib/types";
import TradeForm, { type AssetOption } from "./TradeForm";
import { DeleteButton, Empty, Modal } from "./ui";

export default function TradeList({
  trades,
  assets,
  accounts,
  symbol,
}: {
  trades: TradeWithAccount[];
  assets: AssetOption[];
  accounts: Array<{ id: number; name: string }>;
  symbol: string;
}) {
  const [editing, setEditing] = useState<TradeWithAccount | null>(null);

  if (trades.length === 0) {
    return (
      <div className="card">
        <Empty
          icon="🧾"
          title="Nessuna operazione"
          hint={`Registra il tuo primo acquisto di ${symbol} per vedere guadagni e perdite.`}
        />
      </div>
    );
  }

  return (
    <>
      <ul className="card divide-y overflow-hidden">
        {trades.map((t) => {
          const totale = t.quantity * t.unit_price + (t.side === "buy" ? t.fee : -t.fee);
          return (
            <li key={t.id}>
              <button
                onClick={() => setEditing(t)}
                className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-2"
              >
                <span
                  className={`rounded-md px-2 py-1 text-[11px] font-bold uppercase ${
                    t.side === "buy"
                      ? "bg-[color-mix(in_srgb,var(--up)_15%,transparent)] up"
                      : "bg-[color-mix(in_srgb,var(--down)_15%,transparent)] down"
                  }`}
                >
                  {t.side === "buy" ? "Acquisto" : "Vendita"}
                </span>

                <span className="min-w-0 flex-1">
                  <span className="tabular block text-[14.5px] font-semibold">
                    {fmtQty(t.quantity)} × {fmtPrice(t.unit_price)}
                  </span>
                  <span className="block truncate text-[12.5px] text-muted">
                    {fmtDate(t.date, true)}
                    {t.fee > 0 && ` · commissioni ${fmtEur(t.fee)}`}
                    {t.note && ` · ${t.note}`}
                  </span>
                </span>

                <span className="tabular shrink-0 text-[15px] font-bold">{fmtEur(totale)}</span>
              </button>
            </li>
          );
        })}
      </ul>

      <Modal open={!!editing} onClose={() => setEditing(null)} title="Modifica operazione">
        {editing && (
          <div className="space-y-4">
            <TradeForm
              assets={assets}
              accounts={accounts}
              initial={editing}
              onDone={() => setEditing(null)}
            />
            <div className="flex justify-end border-t pt-3">
              <DeleteButton
                label="Elimina operazione"
                confirmLabel="Tocca di nuovo per eliminare"
                onConfirm={async () => {
                  await deleteTrade(editing.id);
                  setEditing(null);
                }}
              />
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
