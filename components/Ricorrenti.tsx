"use client";

import { useRef, useState, useTransition } from "react";
import {
  deleteRecurring,
  saveRecurring,
  skipRecurring,
  toggleRecurring,
} from "@/lib/actions";
import { fmtCents, fmtDate, todayIso } from "@/lib/money";
import { descriviCadenza } from "@/lib/cadenze";
import type { Account, Cadenza, Category, Kind, RecurringRow } from "@/lib/types";
import { IconPencil, IconPlus } from "./icons";
import { DeleteButton, Field, FormError, Modal } from "./ui";

/**
 * Pagamenti che si ripetono: rate, abbonamenti, affitto, stipendio.
 * Il movimento si registra da solo il giorno della scadenza — questi soldi
 * escono comunque, che tu apra l'app o no.
 */
export default function Ricorrenti({
  regole,
  categories,
  accounts,
}: {
  regole: RecurringRow[];
  categories: Category[];
  accounts: Account[];
}) {
  const [modale, setModale] = useState<null | "nuovo" | RecurringRow>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [, start] = useTransition();

  const attive = regole.filter((r) => r.active);
  const usciteAlMese = attive
    .filter((r) => r.kind === "expense")
    .reduce((s, r) => s + r.al_mese_cents, 0);
  const oggi = todayIso();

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
    <section id="ricorrenti" className="card overflow-hidden">
      <div className="flex items-center gap-3 border-b px-4 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-bold">Pagamenti ricorrenti</h2>
          <p className="text-[12.5px] text-muted">
            {attive.length === 0
              ? "Rate, abbonamenti, affitto: si registrano da soli"
              : `${fmtCents(usciteAlMese)} al mese di spese fisse · ${attive.length} ${
                  attive.length === 1 ? "voce attiva" : "voci attive"
                }`}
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

      {regole.length === 0 ? (
        <p className="px-4 py-3.5 text-[13px] leading-relaxed text-muted">
          Inserisci qui quello che paghi (o incassi) sempre uguale: la rata dell&apos;assicurazione,
          gli abbonamenti, l&apos;affitto, lo stipendio. Il movimento comparirà da solo il giorno
          della scadenza, senza che tu debba ricordartene.
        </p>
      ) : (
        <ul className="divide-y">
          {regole.map((r) => {
            const scaduta = r.active === 1 && r.prossima <= oggi;
            // Una regola con una fine si spegne da sola all'ultima rata: non è
            // stata messa in pausa, è arrivata in fondo.
            const finita = Boolean(r.end_date) && r.prossima > r.end_date;
            return (
              <li key={r.id} className={`px-4 py-3 ${r.active ? "" : "opacity-55"}`}>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-[14.5px] font-semibold">
                    {r.category_icon && <span aria-hidden>{r.category_icon} </span>}
                    {r.name}
                  </span>
                  <span
                    className={`tabular shrink-0 text-[16px] font-bold ${
                      r.kind === "income" ? "up" : ""
                    }`}
                  >
                    {r.kind === "income" ? "+" : "−"}
                    {fmtCents(r.amount_cents)}
                  </span>
                </div>

                {/* Sul telefono i quattro pulsanti mangiano la riga: là la
                    descrizione se ne prende una tutta sua. */}
                <div className="flex flex-wrap items-center gap-1">
                  <span className="w-full min-w-0 truncate text-[12.5px] text-muted sm:w-auto sm:flex-1">
                    {descriviCadenza(r.every, r.unit)}
                    {r.active ? (
                      <>
                        {" · "}
                        {scaduta ? (
                          <span className="font-semibold text-accent">in registrazione…</span>
                        ) : (
                          <>prossima il {fmtDate(r.prossima, true)}</>
                        )}
                      </>
                    ) : finita ? (
                      ` · finita il ${fmtDate(r.end_date, true)}`
                    ) : (
                      " · in pausa"
                    )}
                    {r.account_name && ` · ${r.account_name}`}
                  </span>

                  {r.active === 1 && (
                    <button
                      onClick={() => azione(r.id, () => skipRecurring(r.id))}
                      disabled={busy === r.id}
                      title="Salta la prossima scadenza"
                      className="shrink-0 rounded-lg px-2 py-1 text-[12px] font-semibold text-muted hover:bg-surface-2 hover:text-ink disabled:opacity-40"
                    >
                      Salta
                    </button>
                  )}
                  {!finita && (
                    <button
                      onClick={() => azione(r.id, () => toggleRecurring(r.id))}
                      disabled={busy === r.id}
                      className="shrink-0 rounded-lg px-2 py-1 text-[12px] font-semibold text-muted hover:bg-surface-2 hover:text-ink disabled:opacity-40"
                    >
                      {r.active ? "Pausa" : "Riattiva"}
                    </button>
                  )}
                  <button
                    onClick={() => setModale(r)}
                    aria-label={`Modifica ${r.name}`}
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink"
                  >
                    <IconPencil className="h-[17px] w-[17px]" />
                  </button>
                  <DeleteButton
                    iconOnly
                    label={`Elimina ${r.name}`}
                    onConfirm={() => deleteRecurring(r.id)}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {regole.length > 0 && (
        <p className="border-t px-4 py-2.5 text-[12px] leading-relaxed text-muted">
          Eliminando una voce spariscono solo le scadenze future: i movimenti già registrati restano,
          perché quei soldi sono usciti davvero.
        </p>
      )}

      <Modal
        open={modale !== null}
        onClose={() => setModale(null)}
        title={modale === "nuovo" ? "Nuovo pagamento ricorrente" : "Modifica pagamento ricorrente"}
      >
        <FormRicorrente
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

const CADENZE: Array<{ value: Cadenza; every: number; label: string }> = [
  { value: "month", every: 1, label: "Ogni mese" },
  { value: "month", every: 2, label: "Ogni 2 mesi" },
  { value: "month", every: 3, label: "Ogni 3 mesi" },
  { value: "month", every: 6, label: "Ogni 6 mesi" },
  { value: "year", every: 1, label: "Ogni anno" },
  { value: "week", every: 1, label: "Ogni settimana" },
];

function FormRicorrente({
  categories,
  accounts,
  initial,
  onDone,
}: {
  categories: Category[];
  accounts: Account[];
  initial: RecurringRow | null;
  onDone: () => void;
}) {
  const [kind, setKind] = useState<Kind>(initial?.kind ?? "expense");
  const [categoryId, setCategoryId] = useState<number | null>(initial?.category_id ?? null);
  const [cadenza, setCadenza] = useState(
    initial ? `${initial.unit}:${Math.max(1, initial.every)}` : "month:1",
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);

  const visible = categories.filter((c) => c.kind === kind);

  function submit(fd: FormData) {
    setError(null);
    const [unit, every] = cadenza.split(":");
    fd.set("kind", kind);
    fd.set("unit", unit);
    fd.set("every", every);
    fd.set("category_id", categoryId ? String(categoryId) : "");
    start(async () => {
      const res = await saveRecurring(fd);
      if (!res.ok) {
        setError(res.error ?? "Qualcosa è andato storto.");
        return;
      }
      formRef.current?.reset();
      onDone();
    });
  }

  return (
    <form ref={formRef} action={submit} className="space-y-4">
      {initial && <input type="hidden" name="id" value={initial.id} />}

      <div className="grid grid-cols-2 gap-2 rounded-xl bg-surface-2 p-1">
        {(
          [
            ["expense", "Esce", "var(--down)"],
            ["income", "Entra", "var(--up)"],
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
            style={kind === value ? { background: color, color: "#fff" } : { color: "var(--muted)" }}
          >
            {label}
          </button>
        ))}
      </div>

      <Field label="Che cos'è">
        <input
          name="name"
          defaultValue={initial?.name ?? ""}
          placeholder="es. Assicurazione auto, Netflix, Affitto"
          autoComplete="off"
          required
          autoFocus={!initial}
          className="field"
        />
      </Field>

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
            className="field tabular !py-3 !pl-10 !text-[26px] !font-bold"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Ogni quanto">
          <select
            value={cadenza}
            onChange={(e) => setCadenza(e.target.value)}
            className="field"
          >
            {CADENZE.map((c) => (
              <option key={`${c.value}:${c.every}`} value={`${c.value}:${c.every}`}>
                {c.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Prossima scadenza" hint="Da qui in poi si registra da solo">
          <input
            type="date"
            name="start_date"
            defaultValue={initial?.prossima ?? todayIso()}
            className="field tabular"
          />
        </Field>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Su quale conto">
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
        <Field label="Fino a" hint="Vuoto = senza fine">
          <input
            type="date"
            name="end_date"
            defaultValue={initial?.end_date ?? ""}
            className="field tabular"
          />
        </Field>
      </div>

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

      <Field label="Nota" hint="Se la lasci vuota useremo il nome qui sopra">
        <input
          name="note"
          defaultValue={initial?.note ?? ""}
          placeholder="es. rata semestrale polizza"
          autoComplete="off"
          className="field"
        />
      </Field>

      <FormError>{error}</FormError>

      <button type="submit" disabled={pending} className="btn btn-primary w-full">
        {pending ? "Salvataggio…" : initial ? "Salva modifiche" : "Aggiungi"}
      </button>
    </form>
  );
}
