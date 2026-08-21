"use client";

import { useRef, useState, useTransition } from "react";
import {
  deletePendingIncome,
  markPendingReceived,
  savePendingIncome,
  unmarkPendingReceived,
} from "@/lib/actions";
import { fmtCents, fmtDate, todayIso } from "@/lib/money";
import type { Account, Category, PendingIncomeRow } from "@/lib/types";
import { IconCheck, IconPencil, IconPlus } from "./icons";
import { DeleteButton, Field, FormError, Modal } from "./ui";

/**
 * I soldi che devi ancora ricevere: prestiti fatti a qualcuno, rimborsi,
 * lavori da farsi pagare. Restano fuori dai conti finché non li spunti:
 * solo allora diventano un'entrata vera e alzano la liquidità.
 */
export default function PendingIncomes({
  pending,
  received,
  categories,
  accounts,
}: {
  pending: PendingIncomeRow[];
  received: PendingIncomeRow[];
  categories: Category[];
  accounts: Account[];
}) {
  const [modale, setModale] = useState<null | "nuovo" | PendingIncomeRow>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [, start] = useTransition();

  const totale = pending.reduce((s, p) => s + p.amount_cents, 0);
  const oggi = todayIso();
  const inRitardo = pending.filter((p) => p.due_date && p.due_date < oggi).length;

  function azione(id: number, fn: () => Promise<unknown>) {
    setBusy(id);
    start(async () => {
      try {
        await fn();
      } finally {
        setBusy(null);
      }
    });
  }

  return (
    <section id="da-ricevere" className="card overflow-hidden">
      <div className="flex items-center gap-3 border-b px-4 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-bold">Da ricevere</h2>
          <p className="text-[12.5px] text-muted">
            {pending.length === 0
              ? "Soldi che qualcuno ti deve dare"
              : `${fmtCents(totale)} in ${pending.length} ${pending.length === 1 ? "voce" : "voci"}`}
            {inRitardo > 0 && (
              <span className="ml-1.5 font-semibold down">
                · {inRitardo} in ritardo
              </span>
            )}
          </p>
        </div>
        <button
          onClick={() => setModale("nuovo")}
          className="btn btn-primary px-3 py-1.5 text-[13px]"
        >
          <IconPlus className="h-4 w-4" />
          Aggiungi
        </button>
      </div>

      {pending.length === 0 ? (
        <p className="px-4 py-3.5 text-[13px] leading-relaxed text-muted">
          Segna qui i soldi che aspetti — un prestito a un amico, un rimborso, un lavoro da farti
          pagare. Quando arrivano li spunti, e solo allora entrano nei tuoi conti.
        </p>
      ) : (
        <ul className="divide-y">
          {pending.map((p) => {
            const ritardo = Boolean(p.due_date) && p.due_date < oggi;
            return (
              <li key={p.id} className="flex items-center gap-3 px-4 py-3">
                {/* La spunta: un clic e i soldi diventano un movimento di entrata */}
                <button
                  onClick={() => azione(p.id, () => markPendingReceived(p.id))}
                  disabled={busy === p.id}
                  title="Segna come ricevuto"
                  aria-label={`Segna come ricevuto: ${p.who}`}
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-full border-2 border-dashed text-muted transition-colors hover:border-solid hover:border-[var(--up)] hover:bg-[color-mix(in_srgb,var(--up)_14%,transparent)] hover:text-[var(--up)] disabled:opacity-40"
                >
                  <IconCheck className="h-[18px] w-[18px]" />
                </button>

                {/* Nome e importo sulla prima riga, dettagli e pulsanti sotto:
                    sul telefono su un'unica riga non ci starebbe niente. */}
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-[14.5px] font-semibold">{p.who}</span>
                    <span className="tabular shrink-0 text-[16px] font-bold">
                      {fmtCents(p.amount_cents)}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="min-w-0 flex-1 truncate text-[12.5px] text-muted">
                      {p.due_date ? (
                        <span className={ritardo ? "font-semibold down" : undefined}>
                          {ritardo ? "Doveva arrivare il" : "Attesi per il"}{" "}
                          {fmtDate(p.due_date, true)}
                        </span>
                      ) : (
                        "Senza data"
                      )}
                      {p.note && ` · ${p.note}`}
                    </span>
                    <button
                      onClick={() => setModale(p)}
                      aria-label={`Modifica ${p.who}`}
                      className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink"
                    >
                      <IconPencil className="h-[17px] w-[17px]" />
                    </button>
                    <DeleteButton
                      iconOnly
                      label={`Elimina ${p.who}`}
                      onConfirm={() => deletePendingIncome(p.id)}
                    />
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {received.length > 0 && (
        <details className="border-t">
          <summary className="cursor-pointer px-4 py-2.5 text-[13px] font-semibold text-accent">
            Già ricevuti ({received.length})
          </summary>
          <ul className="divide-y border-t">
            {received.map((p) => (
              <li key={p.id} className="flex items-center gap-3 px-4 py-2.5">
                <span
                  className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[color-mix(in_srgb,var(--up)_16%,transparent)] up"
                  aria-hidden
                >
                  <IconCheck className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px] font-semibold">{p.who}</span>
                  <span className="block text-[12px] text-muted">
                    Ricevuti il {fmtDate(p.received_at ?? "", true)}
                    {p.account_name && ` · ${p.account_name}`}
                  </span>
                </span>
                <span className="tabular shrink-0 text-[14px] font-semibold up">
                  {fmtCents(p.amount_cents)}
                </span>
                <button
                  onClick={() => azione(p.id, () => unmarkPendingReceived(p.id))}
                  disabled={busy === p.id}
                  className="shrink-0 text-[12.5px] font-semibold text-muted hover:text-ink disabled:opacity-40"
                >
                  Annulla
                </button>
              </li>
            ))}
          </ul>
          <p className="border-t px-4 py-2.5 text-[12px] leading-relaxed text-muted">
            Ognuno di questi è diventato un movimento di entrata nei tuoi conti. «Annulla» rimette
            il pagamento in attesa e toglie il movimento.
          </p>
        </details>
      )}

      <Modal
        open={modale !== null}
        onClose={() => setModale(null)}
        title={modale === "nuovo" ? "Nuovo pagamento in attesa" : "Modifica pagamento in attesa"}
      >
        <PendingForm
          categories={categories}
          accounts={accounts}
          initial={modale && modale !== "nuovo" ? modale : null}
          onDone={() => setModale(null)}
        />
      </Modal>
    </section>
  );
}

/* -------------------------------------------------------------------- form */

function PendingForm({
  categories,
  accounts,
  initial,
  onDone,
}: {
  categories: Category[];
  accounts: Account[];
  initial: PendingIncomeRow | null;
  onDone: () => void;
}) {
  const [categoryId, setCategoryId] = useState<number | null>(initial?.category_id ?? null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);

  // Solo categorie di entrata: questi soldi, quando arrivano, sono un'entrata.
  const visible = categories.filter((c) => c.kind === "income");

  function submit(fd: FormData) {
    setError(null);
    fd.set("category_id", categoryId ? String(categoryId) : "");
    start(async () => {
      const res = await savePendingIncome(fd);
      if (!res.ok) {
        setError(res.error ?? "Qualcosa è andato storto.");
        return;
      }
      formRef.current?.reset();
      setCategoryId(null);
      onDone();
    });
  }

  return (
    <form ref={formRef} action={submit} className="space-y-4">
      {initial && <input type="hidden" name="id" value={initial.id} />}

      <Field label="Chi ti deve dare i soldi">
        <input
          name="who"
          defaultValue={initial?.who ?? ""}
          placeholder="es. Luca, oppure Rimborso Trenitalia"
          autoComplete="off"
          required
          autoFocus={!initial}
          className="field"
        />
      </Field>

      <div>
        <span className="mb-1.5 block text-[13px] font-semibold text-muted">Quanto</span>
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
            className="field tabular !py-3 !pl-10 !text-[26px] !font-bold"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Quando li aspetti" hint="Puoi lasciarla vuota">
          <input
            type="date"
            name="due_date"
            defaultValue={initial?.due_date ?? ""}
            className="field tabular"
          />
        </Field>
        <Field label="Su quale conto arriveranno">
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

      <div>
        <span className="mb-1.5 block text-[13px] font-semibold text-muted">
          Categoria dell&apos;entrata
        </span>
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
                style={
                  active ? { background: c.color, borderColor: c.color, color: "#fff" } : undefined
                }
              >
                <span aria-hidden>{c.icon}</span>
                {c.name}
              </button>
            );
          })}
        </div>
      </div>

      <Field label="Nota">
        <input
          name="note"
          defaultValue={initial?.note ?? ""}
          placeholder="es. cena di sabato"
          autoComplete="off"
          className="field"
        />
      </Field>

      <FormError>{error}</FormError>

      <p className="text-[12.5px] leading-relaxed text-muted">
        Finché non lo spunti come ricevuto questo importo non tocca i tuoi conti: è solo un
        promemoria.
      </p>

      <button type="submit" disabled={pending} className="btn btn-primary w-full">
        {pending ? "Salvataggio…" : initial ? "Salva modifiche" : "Aggiungi"}
      </button>
    </form>
  );
}
