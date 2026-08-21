"use client";

import { useState, useTransition } from "react";
import { impostaBudget } from "@/lib/actions";
import { fmtCents, parseAmount, toCents } from "@/lib/money";
import { FormError } from "./ui";

export type CategoriaSpesa = {
  id: number;
  name: string;
  icon: string;
  color: string;
  /** Quanto ci hai speso nel periodo guardato, in centesimi. */
  speso: number;
};

/**
 * Il riquadro che fa scoprire i budget.
 *
 * Il campo esiste da sempre, ma è nascosto dentro la modifica di una categoria:
 * per trovarlo bisogna già sapere che c'è. Qui si parte da **quanto spendi
 * davvero**, così non c'è da inventarsi cifre da zero — la parte che di solito
 * fa abbandonare l'idea dopo due minuti.
 */
export default function ProponiBudget({
  categorie,
  mesi,
}: {
  categorie: CategoriaSpesa[];
  mesi: number;
}) {
  const [aperto, setAperto] = useState(false);
  const [valori, setValori] = useState<Record<number, string>>(() =>
    Object.fromEntries(categorie.map((c) => [c.id, arrotonda(c.speso / Math.max(1, mesi))])),
  );
  const [errore, setErrore] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function salva() {
    setErrore(null);
    const righe = categorie
      .map((c) => ({ categoryId: c.id, cents: toCents(parseAmount(valori[c.id] ?? "")) }))
      .filter((r) => Number.isFinite(r.cents) && r.cents > 0);

    if (righe.length === 0) {
      setErrore("Scrivi almeno un tetto, altrimenti non c'è niente da salvare.");
      return;
    }

    start(async () => {
      const res = await impostaBudget(righe);
      if (!res.ok) setErrore(res.error ?? "Non sono riuscito a salvare i budget.");
    });
  }

  if (!aperto) {
    return (
      <section className="card p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-[15px] font-bold">Non hai nessun budget impostato</h2>
            <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
              Un tetto mensile per categoria e qui compare una barra che ti dice a che punto sei,
              prima che il mese sia finito. Te li propongo partendo da quanto spendi davvero.
            </p>
          </div>
          <button onClick={() => setAperto(true)} className="btn btn-primary shrink-0 px-3 py-1.5 text-[13px]">
            Guarda
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="card p-4">
      <div className="mb-1 flex items-center justify-between gap-3">
        <h2 className="text-[15px] font-bold">Quanto vuoi spenderci al mese</h2>
        <button onClick={() => setAperto(false)} className="text-[13px] font-semibold text-muted hover:text-ink">
          Chiudi
        </button>
      </div>

      <p className="mb-3 text-[12.5px] leading-relaxed text-muted">
        {mesi <= 1 ? (
          <>
            Le cifre proposte sono <strong>quello che hai speso finora</strong>, e c&apos;è di mezzo
            un mese solo: prendile come un punto di partenza, non come la tua media. Lascia vuoto
            quello che non vuoi tenere d&apos;occhio.
          </>
        ) : (
          <>
            Le cifre proposte sono la tua media su {mesi} mesi. Cambiale come vuoi, e lascia vuoto
            quello che non ti interessa seguire.
          </>
        )}
      </p>

      <ul className="space-y-2">
        {categorie.map((c) => (
          <li key={c.id} className="flex items-center gap-3">
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ background: c.color }}
              aria-hidden
            />
            <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{c.name}</span>
            <span className="tabular hidden shrink-0 text-[12px] text-muted sm:block">
              spesi {fmtCents(c.speso)}
            </span>
            <input
              inputMode="decimal"
              value={valori[c.id] ?? ""}
              onChange={(e) => setValori((v) => ({ ...v, [c.id]: e.target.value }))}
              aria-label={`Budget mensile per ${c.name}`}
              placeholder="—"
              className="input w-24 shrink-0 text-right"
            />
          </li>
        ))}
      </ul>

      <div className="mt-3 flex justify-end">
        <button onClick={salva} disabled={pending} className="btn btn-primary px-3 py-1.5 text-[13px]">
          {pending ? "..." : "Imposta i budget"}
        </button>
      </div>

      <FormError>{errore}</FormError>
    </section>
  );
}

/** Centesimi → "120" o "37,50": cifre tonde, che è come si ragiona su un tetto. */
function arrotonda(cents: number): string {
  if (!Number.isFinite(cents) || cents <= 0) return "";
  const euro = cents / 100;
  // Sopra i 50 € si arrotonda alla decina: un tetto di «127,43 €» non lo
  // sceglierebbe nessuno, e fa sembrare il numero più preciso di quello che è.
  if (euro >= 50) return String(Math.round(euro / 10) * 10);
  return String(Math.round(euro));
}
