"use client";

import { useState, useTransition } from "react";
import { abbinaCategorie, deleteCategory, restoreCategory, saveCategory } from "@/lib/actions";
import { fmtCents } from "@/lib/money";
import type { Category, Kind } from "@/lib/types";
import { IconPencil, IconPlus } from "./icons";
import { DeleteButton, Field, FormError, Modal, SectionTitle } from "./ui";

const COLORI = [
  "#ef4444", "#f97316", "#f59e0b", "#eab308", "#84cc16", "#22c55e",
  "#10b981", "#14b8a6", "#06b6d4", "#3b82f6", "#6366f1", "#8b5cf6",
  "#a855f7", "#ec4899", "#f43f5e", "#64748b",
];

const ICONE = [
  "🛒", "🏠", "💡", "🚗", "🍕", "💊", "📱", "👕", "🎬", "🧾", "✈️", "🎓",
  "🐶", "🎁", "💼", "💰", "📈", "🏦", "⛽", "☕", "🍺", "📦",
];

export default function CategoryManager({ categories }: { categories: Category[] }) {
  const [editing, setEditing] = useState<Category | null>(null);
  const [creating, setCreating] = useState<Kind | null>(null);
  const [pending, start] = useTransition();

  const attive = categories.filter((c) => !c.archived);
  const archiviate = categories.filter((c) => c.archived);

  return (
    <div className="space-y-5">
      <Gruppo
        titolo="Categorie di spesa"
        list={attive.filter((c) => c.kind === "expense")}
        tutte={categories}
        onNew={() => setCreating("expense")}
        onEdit={setEditing}
      />
      <Gruppo
        titolo="Categorie di entrata"
        list={attive.filter((c) => c.kind === "income")}
        tutte={categories}
        onNew={() => setCreating("income")}
        onEdit={setEditing}
      />

      {archiviate.length > 0 && (
        <div>
          <SectionTitle>Categorie archiviate</SectionTitle>
          <p className="mb-2 text-[12.5px] text-muted">
            Non si possono eliminare del tutto perché sono usate da movimenti già registrati.
          </p>
          <ul className="card divide-y overflow-hidden">
            {archiviate.map((c) => (
              <li key={c.id} className="flex items-center gap-3 px-4 py-2.5">
                <span className="text-[16px]" aria-hidden>
                  {c.icon}
                </span>
                <span className="flex-1 truncate text-[14.5px] text-muted">{c.name}</span>
                <button
                  disabled={pending}
                  onClick={() => start(() => void restoreCategory(c.id))}
                  className="btn btn-ghost px-3 py-1.5 text-[13px]"
                >
                  Ripristina
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <Modal
        open={!!editing || !!creating}
        onClose={() => {
          setEditing(null);
          setCreating(null);
        }}
        title={editing ? "Modifica categoria" : "Nuova categoria"}
      >
        <CategoryForm
          initial={editing}
          kind={editing?.kind ?? creating ?? "expense"}
          categories={categories}
          onDone={() => {
            setEditing(null);
            setCreating(null);
          }}
        />
      </Modal>
    </div>
  );
}

function Gruppo({
  titolo,
  list,
  tutte,
  onNew,
  onEdit,
}: {
  titolo: string;
  list: Category[];
  tutte: Category[];
  onNew: () => void;
  onEdit: (c: Category) => void;
}) {
  return (
    <div>
      <SectionTitle
        action={
          <button
            onClick={onNew}
            className="-mr-1 flex items-center gap-1 rounded-lg px-2.5 py-2.5 text-[13px] font-semibold text-accent hover:bg-surface-2"
          >
            <IconPlus className="h-4 w-4" /> Nuova
          </button>
        }
      >
        {titolo}
      </SectionTitle>
      <ul className="card divide-y overflow-hidden">
        {list.length === 0 && (
          <li className="px-4 py-6 text-center text-[13px] text-muted">Nessuna categoria.</li>
        )}
        {list.map((c) => (
          <li key={c.id} className="flex items-center gap-3 px-4 py-2.5">
            <span
              className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-[16px]"
              style={{ background: `color-mix(in srgb, ${c.color} 18%, transparent)` }}
              aria-hidden
            >
              {c.icon}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14.5px] font-semibold">{c.name}</span>
              {c.budget_cents ? (
                <span className="block text-[12px] text-muted">
                  Budget mensile {fmtCents(c.budget_cents)}
                </span>
              ) : null}
              {c.opposta_id ? (
                <span className="block truncate text-[12px] text-muted">
                  ↔ al netto di {tutte.find((x) => x.id === c.opposta_id)?.name ?? "—"}
                </span>
              ) : null}
            </span>
            <button
              onClick={() => onEdit(c)}
              aria-label={`Modifica ${c.name}`}
              className="grid h-10 w-10 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-ink"
            >
              <IconPencil className="h-[17px] w-[17px]" />
            </button>
            <DeleteButton
              iconOnly
              label={`Elimina ${c.name}`}
              onConfirm={() => deleteCategory(c.id)}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

function CategoryForm({
  initial,
  kind,
  categories,
  onDone,
}: {
  initial: Category | null;
  kind: Kind;
  categories: Category[];
  onDone: () => void;
}) {
  const [icon, setIcon] = useState(initial?.icon ?? (kind === "income" ? "💰" : "🛒"));
  const [color, setColor] = useState(initial?.color ?? "#6366f1");
  const [opposta, setOpposta] = useState(initial?.opposta_id ? String(initial.opposta_id) : "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function submit(fd: FormData) {
    setError(null);
    fd.set("icon", icon);
    fd.set("color", color);
    fd.set("kind", kind);
    start(async () => {
      const res = await saveCategory(fd);
      if (!res.ok) {
        setError(res.error ?? "Non è stato possibile salvare.");
        return;
      }
      // L'abbinamento si salva a parte: tocca **due** categorie, e scriverlo
      // dentro il salvataggio della sola categoria modificata lascerebbe
      // l'altra a puntare nel vuoto.
      if (initial) {
        const scelta = opposta ? Number(opposta) : null;
        if (scelta !== (initial.opposta_id ?? null)) {
          const r2 = await abbinaCategorie(initial.id, scelta);
          if (!r2.ok) {
            setError(r2.error ?? "Categoria salvata, ma l'abbinamento no.");
            return;
          }
        }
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
          placeholder={kind === "income" ? "es. Stipendio" : "es. Palestra"}
          required
          autoFocus
          className="field"
        />
      </Field>

      <div>
        <span className="mb-1.5 block text-[13px] font-semibold text-muted">Icona</span>
        <div className="flex flex-wrap gap-1.5">
          {ICONE.map((i) => (
            <button
              key={i}
              type="button"
              onClick={() => setIcon(i)}
              className={`grid h-9 w-9 place-items-center rounded-lg border text-[17px] transition-colors ${
                icon === i ? "border-accent bg-accent-soft" : "hover:bg-surface-2"
              }`}
            >
              {i}
            </button>
          ))}
        </div>
      </div>

      <div>
        <span className="mb-1.5 block text-[13px] font-semibold text-muted">Colore</span>
        <div className="flex flex-wrap gap-1.5">
          {COLORI.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setColor(c)}
              aria-label={`Colore ${c}`}
              className={`h-8 w-8 rounded-lg transition-transform ${
                color === c ? "ring-2 ring-offset-2 ring-offset-[var(--surface)]" : ""
              }`}
              style={{ background: c, ...(color === c ? { boxShadow: `0 0 0 2px ${c}` } : {}) }}
            />
          ))}
        </div>
      </div>

      {kind === "expense" && (
        <Field label="Budget mensile (facoltativo)" hint="Ti serve per capire se stai sforando.">
          <input
            name="budget"
            defaultValue={initial?.budget_cents ? (initial.budget_cents / 100).toFixed(2).replace(".", ",") : ""}
            inputMode="decimal"
            placeholder="es. 300,00"
            className="field tabular"
          />
        </Field>
      )}

      {initial && (
        <Field
          label="Leggila al netto di (facoltativo)"
          hint="Per le attività che vanno e tornano: i soldi prestati agli amici con quelli che rientrano, le spese anticipate con i rimborsi. Nel Riepilogo vedrai il costo vero invece del lordo."
        >
          <select
            value={opposta}
            onChange={(e) => setOpposta(e.target.value)}
            className="field"
          >
            <option value="">nessuna</option>
            {categories
              .filter((x) => x.kind !== kind && !x.archived)
              .map((x) => (
                <option key={x.id} value={String(x.id)}>
                  {x.icon} {x.name}
                </option>
              ))}
          </select>
        </Field>
      )}

      <FormError>{error}</FormError>

      <button type="submit" disabled={pending} className="btn btn-primary w-full">
        {pending ? "Salvataggio…" : "Salva"}
      </button>
    </form>
  );
}
