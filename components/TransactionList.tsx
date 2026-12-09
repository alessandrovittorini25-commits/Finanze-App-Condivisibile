"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { deleteTransaction, deleteTransfer } from "@/lib/actions";
import { fmtCents, fmtDate } from "@/lib/money";
import type { Account, Category, TransactionRow } from "@/lib/types";
import RimborsoDi from "./RimborsoDi";
import TransactionForm from "./TransactionForm";
import { DeleteButton, Empty, Modal } from "./ui";

export default function TransactionList({
  transactions,
  categories,
  accounts,
  emptyHint,
}: {
  transactions: TransactionRow[];
  categories: Category[];
  accounts: Account[];
  emptyHint?: string;
}) {
  const [editing, setEditing] = useState<TransactionRow | null>(null);

  // Raggruppiamo per giorno, così la lista si legge come un estratto conto.
  const groups = useMemo(() => {
    const map = new Map<string, TransactionRow[]>();
    for (const t of transactions) {
      const list = map.get(t.date);
      if (list) list.push(t);
      else map.set(t.date, [t]);
    }
    return [...map.entries()];
  }, [transactions]);

  if (transactions.length === 0) {
    return (
      <div className="card">
        <Empty
          icon="🧾"
          title="Nessun movimento"
          hint={emptyHint ?? "Aggiungi la tua prima spesa o entrata con il pulsante ＋."}
        />
      </div>
    );
  }

  return (
    <>
      <div className="space-y-4">
        {groups.map(([date, rows]) => {
          // Solo quello che è entrato o uscito davvero: un giroconto o un
          // investimento non sono spese, e sommati qui facevano sembrare un
          // giorno con un acquisto di bitcoin un giorno di spese.
          const dayTotal = rows
            .filter((t) => !t.transfer_id && !t.investment_trade_id)
            .reduce((s, t) => s + (t.kind === "income" ? t.amount_cents : -t.amount_cents), 0);
          return (
            <div key={date}>
              <div className="mb-1.5 flex items-baseline justify-between px-1">
                <span className="text-[13px] font-bold text-muted">{fmtDate(date, true)}</span>
                <span
                  className={`tabular text-[12px] font-semibold ${
                    dayTotal > 0 ? "up" : dayTotal < 0 ? "text-muted" : "text-muted"
                  }`}
                >
                  {fmtCents(dayTotal, { sign: true })}
                </span>
              </div>

              <ul className="card divide-y overflow-hidden">
                {rows.map((t) => (
                  <li key={t.id}>
                    <button
                      onClick={() => setEditing(t)}
                      className="flex w-full items-center gap-3 px-3 py-3 text-left transition-colors hover:bg-surface-2"
                    >
                      <span
                        className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-[17px]"
                        style={{
                          background: `color-mix(in srgb, ${
                            t.investment_trade_id
                              ? "#0f766e"
                              : t.transfer_id
                                ? "#6366f1"
                                : (t.category_color ?? "#94a3b8")
                          } 16%, transparent)`,
                        }}
                        aria-hidden
                      >
                        {t.investment_trade_id
                          ? "📈"
                          : t.transfer_id
                            ? "⇄"
                            : (t.category_icon ?? "❔")}
                      </span>

                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-semibold">
                          {t.note || t.category_name || "Movimento"}
                        </span>
                        <span className="block truncate text-[12.5px] text-muted">
                          {/* «Non è una spesa» in testa: è la cosa da sapere, e
                              in coda sul telefono verrebbe tagliata. */}
                          {t.investment_trade_id
                            ? t.investment_ricompensa
                              ? `(fuori dai totali) la ricompensa è diventata ${t.investment_symbol ?? "crypto"}`
                              : `(fuori dai totali) investimento da ${t.account_name ?? "un conto"}`
                            : t.transfer_id
                            ? `(fuori dai totali) giroconto, ${t.kind === "income" ? "arrivati su" : "usciti da"} ${
                                t.account_name ?? "un conto"
                              }`
                            : [
                                // Un reso si vede da tutte e due le parti, e
                                // **in testa**: in coda, sul telefono, la riga
                                // viene tagliata proprio lì e non si legge.
                                t.rimborsato_cents > 0
                                  ? t.rimborsato_cents >= t.amount_cents
                                    ? "↩ reso"
                                    : `↩ resi ${fmtCents(t.rimborsato_cents)}`
                                  : null,
                                t.rimborso_collegato ? "↩ reso: toglie la spesa nel mese dell'acquisto" : null,
                                // Si vede a occhio quali movimenti hai messo al
                                // riparo: senza, «la banca non lo tocca» sarebbe
                                // una cosa decisa una volta e poi invisibile.
                                t.bloccato ? "🔒 tuo" : null,
                                t.note ? t.category_name : null,
                                t.account_name,
                              ]
                                .filter(Boolean)
                                .join(" · ") || "Senza categoria"}
                        </span>
                      </span>

                      <span
                        className={`tabular shrink-0 text-[15px] font-bold ${
                          // Grigio quello che non è né spesa né guadagno: soldi
                          // che restano tuoi, solo spostati o diventati titoli.
                          t.transfer_id || t.investment_trade_id
                            ? "text-muted"
                            : t.kind === "income"
                              ? "up"
                              : ""
                        }`}
                      >
                        {fmtCents(t.kind === "income" ? t.amount_cents : -t.amount_cents, {
                          sign: true,
                        })}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>

      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title={
          editing?.investment_trade_id
            ? "Investimento"
            : editing?.transfer_id
              ? "Giroconto"
              : "Modifica movimento"
        }
      >
        {editing &&
          (editing.investment_trade_id ? (
            <div className="space-y-4">
              <p className="text-[13.5px] leading-relaxed text-muted">
                Questo movimento è collegato all&apos;acquisto di <strong className="text-ink">{editing.investment_symbol ?? "un titolo"}</strong>. Per mantenere coerenti conto e portafoglio, si modifica dalla relativa operazione in Investimenti.
              </p>
              {editing.investment_asset_id && (
                <Link
                  href={`/investimenti/${editing.investment_asset_id}`}
                  className="btn btn-primary w-full"
                >
                  Apri l&apos;investimento
                </Link>
              )}
            </div>
          ) : editing.transfer_id ? (
            // Un giroconto sono due righe legate: modificarne una sola le
            // scollegherebbe, quindi qui si può solo cancellarlo tutto e rifarlo.
            <div className="space-y-4">
              <p className="text-[13.5px] leading-relaxed text-muted">
                <strong className="text-ink">{editing.note || "Spostamento fra conti"}</strong>
                <br />
                {fmtCents(editing.amount_cents)} · {fmtDate(editing.date, true)}
              </p>
              <p className="text-[12.5px] leading-relaxed text-muted">
                Un giroconto è fatto di due movimenti collegati, uno per ogni conto: non si modifica
                a metà. Se hai sbagliato qualcosa, cancellalo e rifallo.
              </p>
              <div className="flex justify-end border-t pt-3">
                <DeleteButton
                  label="Elimina giroconto"
                  confirmLabel="Tocca di nuovo per eliminare"
                  onConfirm={async () => {
                    await deleteTransfer(editing.transfer_id!);
                    setEditing(null);
                  }}
                />
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <TransactionForm
                categories={categories}
                accounts={accounts}
                initial={editing}
                onDone={() => setEditing(null)}
              />
              {/* Solo per le entrate: è lì che arriva un reso. La chiave
                  rifà il riquadro se apri un altro movimento. */}
              {editing.kind === "income" && (
                <RimborsoDi key={editing.id} id={editing.id} importo={editing.amount_cents} />
              )}
              <div className="flex justify-end border-t pt-3">
                <DeleteButton
                  label="Elimina movimento"
                  confirmLabel="Tocca di nuovo per eliminare"
                  onConfirm={async () => {
                    await deleteTransaction(editing.id);
                    setEditing(null);
                  }}
                />
              </div>
            </div>
          ))}
      </Modal>
    </>
  );
}
