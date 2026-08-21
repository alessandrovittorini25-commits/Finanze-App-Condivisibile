"use client";

import { useState, useTransition } from "react";
import { registraDaTelegram, scartaDaTelegram } from "@/lib/actions";
import { fmtCents, fmtDate } from "@/lib/money";
import { DeleteButton, FormError } from "./ui";

type InArrivo = {
  id: number;
  data: string;
  testo: string;
  centesimi: number | null;
  descrizione: string;
  accountId: number | null;
};

type Riga = InArrivo & { euro: string; categoriaId: number | null; accountId: number | null };

/**
 * Le spese scritte al bot, in attesa di un tocco per diventare movimenti veri.
 * Si confermano tutte insieme: è il senso della cosa, segnarsele al volo e
 * sistemarle una volta sola a fine giornata.
 */
export default function SpeseDaTelegram({
  spese,
  categorie,
  conti,
  contoPredefinito,
}: {
  spese: InArrivo[];
  categorie: Array<{ id: number; name: string; kind: string }>;
  conti: Array<{ id: number; name: string }>;
  contoPredefinito: number | null;
}) {
  const [righe, setRighe] = useState<Riga[]>(() =>
    spese.map((s) => ({
      ...s,
      euro: s.centesimi === null ? "" : (Math.abs(s.centesimi) / 100).toFixed(2).replace(".", ","),
      categoriaId: null,
      // Se nel messaggio hai nominato un conto vince quello, altrimenti il primo.
      accountId: s.accountId ?? contoPredefinito,
    })),
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (righe.length === 0) return null;

  function aggiorna(i: number, patch: Partial<Riga>) {
    setRighe((r) => r.map((x, n) => (n === i ? { ...x, ...patch } : x)));
  }

  /** L'importo lo può correggere a mano: il verso resta quello letto. */
  function centesimiDi(r: Riga): number | null {
    const v = Number(r.euro.replace(",", "."));
    if (!Number.isFinite(v) || v <= 0) return null;
    const uscita = r.centesimi === null ? true : r.centesimi < 0;
    return Math.round(v * 100) * (uscita ? -1 : 1);
  }

  const pronte = righe.filter((r) => centesimiDi(r) !== null);

  function conferma() {
    setError(null);
    start(async () => {
      const res = await registraDaTelegram(
        pronte.map((r) => ({
          id: r.id,
          data: r.data,
          centesimi: centesimiDi(r) as number,
          descrizione: r.descrizione,
          categoriaId: r.categoriaId,
          accountId: r.accountId,
        })),
      );
      if (!res.ok) {
        setError(res.error ?? "Non ha funzionato.");
        return;
      }
      setRighe((r) => r.filter((x) => centesimiDi(x) === null));
    });
  }

  return (
    <section className="card overflow-hidden border-accent/40">
      <div className="border-b bg-accent-soft px-4 py-3">
        <h2 className="text-[15px] font-bold text-accent">
          {righe.length} {righe.length === 1 ? "spesa arrivata" : "spese arrivate"} da Telegram
        </h2>
        <p className="text-[12.5px] text-muted">
          Controlla importo e categoria, poi confermale tutte insieme.
        </p>
      </div>

      <ul className="divide-y">
        {righe.map((r, i) => {
          const cent = centesimiDi(r);
          const entrata = (r.centesimi ?? -1) > 0;
          return (
            <li key={r.id} className="space-y-1.5 px-4 py-2.5">
              {/* La descrizione sta su una riga sua: stretta com'è la finestra
                  del telefono, in fila con gli altri campi sparirebbe. */}
              <input
                value={r.descrizione}
                onChange={(e) => aggiorna(i, { descrizione: e.target.value })}
                className="field w-full !py-1 !text-[13px]"
                aria-label="Descrizione"
              />

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11.5px] text-muted">{fmtDate(r.data)}</span>

                <div className="flex items-center gap-1">
                  <span className={`text-[13px] font-bold ${entrata ? "up" : ""}`}>
                    {entrata ? "+" : "−"}
                  </span>
                  <input
                    value={r.euro}
                    onChange={(e) => aggiorna(i, { euro: e.target.value })}
                    inputMode="decimal"
                    placeholder="0,00"
                    className="field tabular !w-20 !py-1 text-right !text-[13px]"
                    aria-label="Importo in euro"
                  />
                </div>

                <select
                  value={r.categoriaId ?? ""}
                  onChange={(e) =>
                    aggiorna(i, { categoriaId: e.target.value ? Number(e.target.value) : null })
                  }
                  className="field !w-auto !py-0.5 !text-[11.5px]"
                >
                  <option value="">senza categoria</option>
                  {categorie
                    .filter((c) => c.kind === (entrata ? "income" : "expense"))
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>

                <select
                  value={r.accountId ?? ""}
                  onChange={(e) =>
                    aggiorna(i, { accountId: e.target.value ? Number(e.target.value) : null })
                  }
                  className="field !w-auto !py-0.5 !text-[11.5px]"
                >
                  <option value="">nessun conto</option>
                  {conti.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>

                <span className="flex-1" />
                <DeleteButton
                  iconOnly
                  label="Scarta"
                  onConfirm={async () => {
                    await scartaDaTelegram(r.id);
                    setRighe((x) => x.filter((y) => y.id !== r.id));
                  }}
                />
              </div>

              <p className="truncate text-[11.5px] text-muted">
                {cent === null ? (
                  <span className="down">manca l&apos;importo · </span>
                ) : (
                  <span className="tabular">{fmtCents(cent, { sign: true })} · </span>
                )}
                hai scritto «{r.testo}»
              </p>
            </li>
          );
        })}
      </ul>

      <div className="border-t px-4 py-3">
        <FormError>{error}</FormError>
        <button
          onClick={conferma}
          disabled={pending || pronte.length === 0}
          className="btn btn-primary w-full"
        >
          {pending
            ? "Registro…"
            : pronte.length === 0
              ? "Scrivi gli importi mancanti"
              : `Registra ${pronte.length} ${pronte.length === 1 ? "voce" : "voci"}`}
        </button>
      </div>
    </section>
  );
}
