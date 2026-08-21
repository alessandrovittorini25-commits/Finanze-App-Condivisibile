"use client";

import { useState } from "react";
import type { Account, Category, Kind } from "@/lib/types";
import TransactionForm from "./TransactionForm";
import TransferForm from "./TransferForm";
import { IconPlus } from "./icons";
import { Modal } from "./ui";

export default function AddTransaction({
  categories,
  accounts,
  variant = "button",
  defaultKind = "expense",
  label = "Aggiungi",
}: {
  categories: Category[];
  accounts: Account[];
  variant?: "button" | "fab";
  defaultKind?: Kind;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [modo, setModo] = useState<"movimento" | "giroconto">("movimento");

  return (
    <>
      {variant === "fab" ? (
        <button
          onClick={() => setOpen(true)}
          aria-label="Aggiungi movimento"
          className="md:hidden fixed bottom-[76px] right-4 z-40 grid h-14 w-14 place-items-center rounded-full bg-accent text-white shadow-lg shadow-black/25 active:scale-95"
        >
          <IconPlus className="h-6 w-6" />
        </button>
      ) : (
        <button onClick={() => setOpen(true)} className="btn btn-primary">
          <IconPlus className="h-[18px] w-[18px]" />
          {label}
        </button>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title="Nuovo movimento">
        {/* Il giroconto sta qui e non altrove: è la stessa domanda («ho mosso
            dei soldi»), ma la risposta cambia i conti in modo diverso. */}
        <div className="mb-4 flex gap-4 border-b">
          {(
            [
              ["movimento", "Spesa o entrata"],
              ["giroconto", "Sposta fra conti"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              onClick={() => setModo(value)}
              className={`-mb-px border-b-2 pb-2 text-[13.5px] font-semibold transition-colors ${
                modo === value
                  ? "border-b-[var(--accent)] text-accent"
                  : "border-b-transparent text-muted hover:text-ink"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {modo === "movimento" ? (
          <TransactionForm
            categories={categories}
            accounts={accounts}
            defaultKind={defaultKind}
            onDone={() => setOpen(false)}
          />
        ) : (
          <TransferForm accounts={accounts} onDone={() => setOpen(false)} />
        )}
      </Modal>
    </>
  );
}
