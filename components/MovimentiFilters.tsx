"use client";

import { useRef, useState, useTransition } from "react";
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

  /**
   * Il mese da mostrare **subito**, prima che il server risponda.
   *
   * Cambiare mese è una navigazione vera: senza questo, premi la freccia e
   * l'intestazione non si muove finché la pagina nuova non è pronta. Sembra che
   * il pulsante non abbia funzionato, quindi lo premi di nuovo, e ogni pressione
   * accoda un'altra navigazione: da lì l'impressione che si sia bloccato tutto.
   */
  const [atteso, setAtteso] = useState<string | null>(null);

  // Arrivata la pagina nuova, la verità torna a essere quella dell'indirizzo.
  // Si sistema qui, durante il disegno, e non in un effetto: con l'effetto
  // ogni cambio di mese costava un ridisegno in più, prima col mese vecchio e
  // poi con quello giusto — proprio il pezzo che deve sembrare istantaneo.
  const [meseVisto, setMeseVisto] = useState(mese);
  if (meseVisto !== mese) {
    setMeseVisto(mese);
    setAtteso(null);
  }

  /**
   * Dove siamo arrivati a forza di frecce, anche se React non ha ancora
   * ridisegnato. Serve perché tre pressioni rapide devono tornare indietro di
   * **tre** mesi: leggendo lo stato — che dentro la stessa raffica di click è
   * ancora quello vecchio — si tornava indietro di uno solo.
   *
   * Si ricorda anche da quale mese era partita la raffica: arrivata la pagina
   * nuova, l'indirizzo cambia e una raffica vecchia non vale più.
   */
  const intenzione = useRef<{ da: string; a: string } | null>(null);

  const meseVisibile = atteso ?? mese;
  const tuttiIMesi = meseVisibile === "tutti";

  function spostaMese(passo: number) {
    // La regola sta in `prossimoMese`, in `lib/money.ts`, dove si può provare
    // senza un browser: è il pezzo dove è facile sbagliare.
    const finora = intenzione.current?.da === mese ? intenzione.current.a : null;
    const nuovo = prossimoMese(finora, meseVisibile, passo);
    intenzione.current = { da: mese, a: nuovo };
    update({ mese: nuovo });
  }

  function update(patch: Record<string, string | null>) {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === "") next.delete(k);
      else next.set(k, v);
    }
    if ("mese" in patch) setAtteso(patch.mese ?? currentMonth());
    const qs = next.toString();
    // Dentro una transizione: React tiene la pagina vecchia visibile e ci dà
    // `pending`, invece di lasciare l'interfaccia muta durante l'attesa.
    start(() => router.push(qs ? `/movimenti?${qs}` : "/movimenti", { scroll: false }));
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
          onClick={() => update({ mese: tuttiIMesi ? null : "tutti" })}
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
