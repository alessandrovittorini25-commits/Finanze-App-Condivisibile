"use client";

import { useRef, useState, useTransition } from "react";
import { createTransaction, updateTransaction } from "@/lib/actions";
import { todayIso } from "@/lib/money";
import type { Account, Category, Kind, TransactionRow } from "@/lib/types";
import { Field, FormError } from "./ui";

export default function TransactionForm({
  categories,
  accounts,
  initial,
  onDone,
  defaultKind = "expense",
}: {
  categories: Category[];
  accounts: Account[];
  initial?: TransactionRow | null;
  onDone?: () => void;
  defaultKind?: Kind;
}) {
  const [kind, setKind] = useState<Kind>(initial?.kind ?? defaultKind);
  const [categoryId, setCategoryId] = useState<number | null>(initial?.category_id ?? null);
  const [bloccato, setBloccato] = useState(initial?.bloccato === 1);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);

  const visible = categories.filter((c) => c.kind === kind);

  function submit(fd: FormData) {
    setError(null);
    fd.set("kind", kind);
    fd.set("category_id", categoryId ? String(categoryId) : "");
    fd.set("bloccato", bloccato ? "1" : "0");
    start(async () => {
      const res = initial ? await updateTransaction(fd) : await createTransaction(fd);
      if (!res.ok) {
        setError(res.error ?? "Qualcosa è andato storto.");
        return;
      }
      formRef.current?.reset();
      setCategoryId(null);
      onDone?.();
    });
  }

  return (
    <form ref={formRef} action={submit} className="space-y-4">
      {initial && <input type="hidden" name="id" value={initial.id} />}

      {/* Spesa o entrata */}
      <div className="grid grid-cols-2 gap-2 rounded-xl bg-surface-2 p-1">
        {(
          [
            ["expense", "Spesa", "var(--down)"],
            ["income", "Entrata", "var(--up)"],
          ] as const
        ).map(([value, label, color]) => (
          <button
            key={value}
            type="button"
            onClick={() => {
              setKind(value);
              setCategoryId(null);
            }}
            className="rounded-lg py-2 text-[14px] font-bold transition-colors"
            style={
              kind === value
                ? { background: color, color: "#fff" }
                : { color: "var(--muted)" }
            }
          >
            {label}
          </button>
        ))}
      </div>

      {/* Importo */}
      <div>
        <span className="mb-1.5 block text-[13px] font-semibold text-muted">Importo</span>
        <div className="relative">
          <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[22px] font-bold text-muted">
            €
          </span>
          <input
            name="amount"
            defaultValue={initial ? (initial.amount_cents / 100).toFixed(2).replace(".", ",") : ""}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0,00"
            required
            autoFocus={!initial}
            className="field tabular !pl-10 !py-3 !text-[26px] !font-bold"
          />
        </div>
      </div>

      {/* Categoria */}
      <div>
        <span className="mb-1.5 block text-[13px] font-semibold text-muted">Categoria</span>
        <div className="flex flex-wrap gap-1.5">
          {visible.map((c) => {
            const active = categoryId === c.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setCategoryId(active ? null : c.id)}
                className="chip"
                data-active={active}
                style={active ? { background: c.color, borderColor: c.color, color: "#fff" } : undefined}
              >
                <span aria-hidden>{c.icon}</span>
                {c.name}
              </button>
            );
          })}
          {visible.length === 0 && (
            <span className="text-[13px] text-muted">
              Nessuna categoria: creane una in Impostazioni.
            </span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Data">
          <input
            type="date"
            name="date"
            defaultValue={initial?.date ?? todayIso()}
            className="field tabular"
          />
        </Field>
        {/* Preselezioniamo il primo conto: così i saldi dei singoli conti
            restano veri anche se non ci si pensa a ogni movimento. */}
        <Field label="Da quale conto">
          <select
            name="account_id"
            defaultValue={initial?.account_id ?? accounts[0]?.id ?? ""}
            className="field"
          >
            <option value="">Non specificato</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <Field label="Nota">
        <input
          name="note"
          defaultValue={initial?.note ?? ""}
          placeholder="es. spesa Esselunga"
          autoComplete="off"
          className="field"
        />
      </Field>

      {/* Solo per i movimenti che vengono dalla banca: sugli altri non ci sarebbe
          nessuno da cui difenderli. */}
      {initial?.bank_ref ? (
        <button
          type="button"
          onClick={() => setBloccato(!bloccato)}
          aria-pressed={bloccato}
          className="w-full rounded-xl border px-3.5 py-3 text-left transition-colors"
          style={
            bloccato
              ? {
                  borderColor: "var(--accent)",
                  background: "color-mix(in srgb, var(--accent) 10%, transparent)",
                }
              : undefined
          }
        >
          <span className="flex items-start gap-2.5">
            <span className="mt-0.5 text-[15px]" aria-hidden>
              {bloccato ? "🔒" : "🔓"}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[13.5px] font-semibold">
                {bloccato
                  ? "Importo e data sono tuoi: la banca non li tocca"
                  : "Tieni importo e data come li scrivi tu"}
              </span>
              <span className="mt-0.5 block text-[12px] leading-relaxed text-muted">
                {bloccato
                  ? "Anche se la banca li rivede, qui resta quello che hai scritto. Tocca di nuovo per rimettere la banca al comando."
                  : "Di solito, se la banca rivede un addebito, l’app si allinea a lei — è così che un carrello da 238,98 € è diventato 29,99 € da solo. Accendilo quando sai tu come stanno le cose."}
              </span>
            </span>
          </span>
        </button>
      ) : null}

      <FormError>{error}</FormError>

      <button type="submit" disabled={pending} className="btn btn-primary w-full">
        {pending ? "Salvataggio…" : initial ? "Salva modifiche" : "Aggiungi movimento"}
      </button>
    </form>
  );
}
