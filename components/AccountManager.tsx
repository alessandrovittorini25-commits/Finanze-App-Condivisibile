"use client";

import { useState, useTransition } from "react";
import { deleteAccount, saveAccount } from "@/lib/actions";
import { fmtCents } from "@/lib/money";
import type { AccountBalance } from "@/lib/queries";
import { IconPencil, IconPlus } from "./icons";
import { DeleteButton, Field, FormError, Modal, SectionTitle } from "./ui";

const TIPI = [
  ["bank", "Conto corrente"],
  ["cash", "Contanti"],
  ["card", "Carta / prepagata"],
  ["savings", "Risparmio"],
] as const;

export default function AccountManager({ accounts }: { accounts: AccountBalance[] }) {
  const [editing, setEditing] = useState<AccountBalance | null>(null);
  const [creating, setCreating] = useState(false);

  return (
    <div>
      <SectionTitle
        action={
          <button
            onClick={() => setCreating(true)}
            className="-mr-1 flex items-center gap-1 rounded-lg px-2.5 py-2.5 text-[13px] font-semibold text-accent hover:bg-surface-2"
          >
            <IconPlus className="h-4 w-4" /> Nuovo
          </button>
        }
      >
        Conti
      </SectionTitle>

      <ul className="card divide-y overflow-hidden">
        {accounts.length === 0 && (
          <li className="px-4 py-6 text-center text-[13px] text-muted">Nessun conto.</li>
        )}
        {accounts.map((a) => (
          <li key={a.id} className="flex items-center gap-3 px-4 py-3">
            <span
              className="h-9 w-1.5 shrink-0 rounded-full"
              style={{ background: a.color }}
              aria-hidden
            />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14.5px] font-semibold">{a.name}</span>
              <span className="block text-[12px] text-muted">
                {TIPI.find(([v]) => v === a.type)?.[1] ?? a.type} · {a.tx_count}{" "}
                {a.tx_count === 1 ? "movimento" : "movimenti"}
              </span>
            </span>
            <span
              className={`tabular shrink-0 text-[15px] font-bold ${
                a.balance_cents < 0 ? "down" : ""
              }`}
            >
              {fmtCents(a.balance_cents)}
            </span>
            <button
              onClick={() => setEditing(a)}
              aria-label={`Modifica ${a.name}`}
              className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink"
            >
              <IconPencil className="h-[17px] w-[17px]" />
            </button>
            <DeleteButton iconOnly label={`Elimina ${a.name}`} onConfirm={() => deleteAccount(a.id)} />
          </li>
        ))}
      </ul>

      <p className="mt-2 px-1 text-[12.5px] leading-relaxed text-muted">
        Crea un conto per ogni posto dove tieni i soldi (conto corrente, carta, contanti,
        libretto) e scrivi quanto c&apos;è sopra: la somma di tutti è la tua{" "}
        <strong>liquidità</strong>. Da lì in poi non devi più toccarli: ogni spesa che registri
        abbassa il conto che le assegni, ogni entrata lo alza.
      </p>

      <Modal
        open={!!editing || creating}
        onClose={() => {
          setEditing(null);
          setCreating(false);
        }}
        title={editing ? "Modifica conto" : "Nuovo conto"}
      >
        <AccountForm
          initial={editing}
          onDone={() => {
            setEditing(null);
            setCreating(false);
          }}
        />
      </Modal>
    </div>
  );
}

function AccountForm({
  initial,
  onDone,
}: {
  initial: AccountBalance | null;
  onDone: () => void;
}) {
  const [color, setColor] = useState(initial?.color ?? "#6366f1");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function submit(fd: FormData) {
    setError(null);
    fd.set("color", color);
    start(async () => {
      const res = await saveAccount(fd);
      if (!res.ok) {
        setError(res.error ?? "Non è stato possibile salvare.");
        return;
      }
      onDone();
    });
  }

  return (
    <form action={submit} className="space-y-4">
      {initial && <input type="hidden" name="id" value={initial.id} />}

      <Field label="Nome">
        <input
          name="name"
          defaultValue={initial?.name ?? ""}
          placeholder="es. Intesa, Revolut, Contanti"
          required
          autoFocus
          className="field"
        />
      </Field>

      <Field label="Tipo">
        <select name="type" defaultValue={initial?.type ?? "bank"} className="field">
          {TIPI.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </Field>

      <Field
        label="Quanto c'è su questo conto (€)"
        hint={
          initial && initial.tx_count > 0
            ? `È il punto di partenza, non il saldo di oggi: su questo conto ci sono ${fmtCents(initial.balance_cents)} dopo ${initial.tx_count} movimenti.`
            : "Il saldo di partenza. Se stai iniziando adesso, scrivi quanto c'è in questo momento."
        }
      >
        <input
          name="opening"
          defaultValue={
            initial ? (initial.opening_cents / 100).toFixed(2).replace(".", ",") : "0,00"
          }
          inputMode="decimal"
          className="field tabular !py-3 !text-[20px] !font-bold"
        />
      </Field>

      <div>
        <span className="mb-1.5 block text-[13px] font-semibold text-muted">Colore</span>
        <div className="flex flex-wrap gap-1.5">
          {["#6366f1", "#0ea5e9", "#10b981", "#f59e0b", "#f43f5e", "#8b5cf6", "#64748b"].map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setColor(c)}
              aria-label={`Colore ${c}`}
              className="h-8 w-8 rounded-lg"
              style={{ background: c, ...(color === c ? { boxShadow: `0 0 0 3px ${c}55` } : {}) }}
            />
          ))}
        </div>
      </div>

      {/* Chiuso di partenza: serve a pochi conti, e a quelli serve tanto. Aperto
          da solo se è già compilato, così chi l'ha configurato lo ritrova. */}
      <details open={Boolean(initial?.iban || initial?.riconosci)} className="group rounded-xl border">
        <summary className="cursor-pointer list-none px-3.5 py-3 text-[13px] font-semibold">
          I bonifici verso questo conto
          <span className="block text-[12px] font-normal leading-relaxed text-muted">
            Per conti come Kraken: i soldi ci arrivano con un bonifico intestato a te, e senza
            questo l&apos;app li prende per una spesa.
          </span>
        </summary>
        <div className="space-y-3 px-3.5 pb-3.5">
          <Field
            label="IBAN su cui ricevi i bonifici"
            hint="Quello che il conto ti dà per depositare. Le banche che lo dichiarano (Revolut sì) vengono riconosciute da sole."
          >
            <input
              name="iban"
              defaultValue={initial?.iban ?? ""}
              placeholder="es. DE10 2022 0800 …"
              autoComplete="off"
              spellCheck={false}
              className="field font-mono !text-[13px] uppercase"
            />
          </Field>
          <Field
            label="Parola da scrivere nella causale"
            hint="Per le banche che l'IBAN del destinatario non lo dicono (Buddybank). Scrivila nella causale di ogni bonifico, e quel bonifico diventa un giroconto da solo."
          >
            <input
              name="riconosci"
              defaultValue={initial?.riconosci ?? ""}
              placeholder="es. kraken"
              autoComplete="off"
              spellCheck={false}
              className="field"
            />
          </Field>
        </div>
      </details>

      <FormError>{error}</FormError>

      <button type="submit" disabled={pending} className="btn btn-primary w-full">
        {pending ? "Salvataggio…" : "Salva"}
      </button>
    </form>
  );
}
