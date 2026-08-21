"use client";

import { useOptimistic, useRef, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { currentMonth, monthLabel, prossimoMese } from "@/lib/money";
import type { Account, Category } from "@/lib/types";
import { IconChevron, IconSearch } from "./icons";

export default function MovimentiFilters({
  categories,
  accounts,
}: {
  categories: Category[];
  accounts: Account[];
}) {
  const router = useRouter();
  const params = useSearchParams();
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [pending, start] = useTransition();

  const mese = params.get("mese") ?? currentMonth();
  const tipo = params.get("tipo") ?? "";
  const categoria = params.get("categoria") ?? "";
  const conto = params.get("conto") ?? "";
  const cerca = params.get("cerca") ?? "";

  const [meseVisibile, mostraMese] = useOptimistic(
    mese,
    (_corrente: string, destinazione: string) => destinazione,
  );
  const intenzione = useRef<{ partenza: string; destinazione: string } | null>(null);
  const tuttiIMesi = meseVisibile === "tutti";

  function spostaMese(passo: number) {
    const precedente =
      intenzione.current?.partenza === mese ? intenzione.current.destinazione : null;
    const nuovo = prossimoMese(precedente, meseVisibile, passo);
    intenzione.current = { partenza: mese, destinazione: nuovo };
    update({ mese: nuovo });
  }

  function update(patch: Record<string, string | null>) {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === "") next.delete(k);
      else next.set(k, v);
    }
    const qs = next.toString();
    // Dentro una transizione: React tiene la pagina vecchia visibile e ci dà
    // `pending`, invece di lasciare l'interfaccia muta durante l'attesa.
    start(() => {
      if ("mese" in patch) mostraMese(patch.mese ?? currentMonth());
      router.push(qs ? `/movimenti?${qs}` : "/movimenti", { scroll: false });
    });
  }

  const visibili = categories.filter((c) => !tipo || c.kind === tipo);

  return (
    <div className="space-y-3">
      {/* Mese */}
      <div className="flex items-center gap-2" aria-busy={pending}>
        <button
          onClick={() => spostaMese(-1)}
          aria-label="Mese precedente"
          className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border bg-surface text-muted hover:text-ink"
        >
          <IconChevron className="h-4 w-4 rotate-180" />
        </button>

        {/* `first-letter` e non `capitalize`: quest'ultimo scriverebbe
            "Tutti I Movimenti", con la maiuscola a ogni parola.
            Mentre la pagina arriva il mese è già quello nuovo, appena
            smorzato: si vede che il tocco è stato preso. */}
        <div
          className={`flex-1 text-center text-[15px] font-bold transition-opacity first-letter:uppercase ${
            pending ? "opacity-50" : ""
          }`}
        >
          {tuttiIMesi ? "tutti i movimenti" : monthLabel(meseVisibile)}
        </div>

        <button
          onClick={() => spostaMese(1)}
          aria-label="Mese successivo"
          className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border bg-surface text-muted hover:text-ink"
        >
          <IconChevron className="h-4 w-4" />
        </button>

        <button
          onClick={() => {
            intenzione.current = null;
            update({ mese: tuttiIMesi ? null : "tutti" });
          }}
          className="chip"
          data-active={tuttiIMesi}
        >
          {tuttiIMesi ? "Per mese" : "Tutti"}
        </button>
      </div>

      {/* Ricerca */}
      <div className="relative">
        <IconSearch className="pointer-events-none absolute left-3 top-1/2 h-[17px] w-[17px] -translate-y-1/2 text-muted" />
        <input
          defaultValue={cerca}
          onChange={(e) => {
            const v = e.target.value;
            // Piccolo ritardo: così non ricarichiamo la lista a ogni lettera.
            if (searchTimer.current) clearTimeout(searchTimer.current);
            searchTimer.current = setTimeout(() => update({ cerca: v || null }), 350);
          }}
          placeholder="Cerca una parola o un importo (es. 49,98)"
          className="field !pl-9"
        />
      </div>

      {/* Conti: comodo quando ne hai più di uno e vuoi quadrarne uno solo. */}
      {accounts.length > 1 && (
        <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0">
          <button onClick={() => update({ conto: null })} className="chip" data-active={!conto}>
            Tutti i conti
          </button>
          {accounts.map((a) => (
            <button
              key={a.id}
              onClick={() => update({ conto: conto === String(a.id) ? null : String(a.id) })}
              className="chip"
              data-active={conto === String(a.id)}
              style={
                conto === String(a.id)
                  ? { background: a.color, borderColor: a.color, color: "#fff" }
                  : undefined
              }
            >
              {a.name}
            </button>
          ))}
        </div>
      )}

      {/* Tipo e categoria */}
      <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0">
        <button onClick={() => update({ tipo: null, categoria: null })} className="chip" data-active={!tipo}>
          Tutto
        </button>
        <button
          onClick={() => update({ tipo: "expense", categoria: null })}
          className="chip"
          data-active={tipo === "expense"}
        >
          Uscite
        </button>
        <button
          onClick={() => update({ tipo: "income", categoria: null })}
          className="chip"
          data-active={tipo === "income"}
        >
          Entrate
        </button>

        <span className="mx-1 w-px shrink-0 bg-[var(--line)]" />

        {visibili.map((c) => (
          <button
            key={c.id}
            onClick={() => update({ categoria: categoria === String(c.id) ? null : String(c.id) })}
            className="chip"
            data-active={categoria === String(c.id)}
            style={
              categoria === String(c.id)
                ? { background: c.color, borderColor: c.color, color: "#fff" }
                : undefined
            }
          >
            <span aria-hidden>{c.icon}</span>
            {c.name}
          </button>
        ))}
      </div>
    </div>
  );
}
