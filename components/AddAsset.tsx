"use client";

import { useRef, useState, useTransition } from "react";
import { addAsset } from "@/lib/actions";
import type { SearchResult } from "@/lib/prices";
import { IconPlus, IconSearch } from "./icons";
import { FormError, Modal } from "./ui";

export default function AddAsset({ label = "Aggiungi titolo" }: { label?: string }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Ogni ricerca ha un numero: così una risposta lenta non sovrascrive una più recente.
  const richiesta = useRef(0);

  function cerca(testo: string) {
    setQuery(testo);
    if (timer.current) clearTimeout(timer.current);

    const q = testo.trim();
    if (q.length < 2) {
      richiesta.current++;
      setResults([]);
      setLoading(false);
      setError(null);
      return;
    }

    setLoading(true);
    const mia = ++richiesta.current;
    timer.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/cerca?q=${encodeURIComponent(q)}`);
        const data = (await res.json()) as { results: SearchResult[]; error?: string };
        if (mia !== richiesta.current) return;
        setResults(data.results ?? []);
        setError(data.error ?? null);
      } catch {
        if (mia !== richiesta.current) return;
        setError("Ricerca non disponibile: controlla la connessione a internet.");
        setResults([]);
      } finally {
        if (mia === richiesta.current) setLoading(false);
      }
    }, 320);
  }

  function chiudi() {
    setOpen(false);
    if (timer.current) clearTimeout(timer.current);
  }

  function scegli(r: SearchResult) {
    setError(null);
    const fd = new FormData();
    fd.set("kind", r.kind);
    fd.set("provider_id", r.providerId);
    fd.set("symbol", r.symbol);
    fd.set("name", r.name);
    fd.set("isin", r.isin ?? "");
    start(async () => {
      const res = await addAsset(fd);
      if (!res.ok) {
        setError(res.error ?? "Non è stato possibile aggiungere il titolo.");
        return;
      }
      chiudi();
      setQuery("");
      setResults([]);
    });
  }

  return (
    <>
      <button onClick={() => setOpen(true)} className="btn btn-primary">
        <IconPlus className="h-[18px] w-[18px]" />
        {label}
      </button>

      <Modal open={open} onClose={chiudi} title="Aggiungi crypto o azione">
        <div className="space-y-3">
          <div className="relative">
            <IconSearch className="pointer-events-none absolute left-3 top-1/2 h-[17px] w-[17px] -translate-y-1/2 text-muted" />
            <input
              value={query}
              onChange={(e) => cerca(e.target.value)}
              placeholder="Bitcoin, Apple, VWCE…"
              autoFocus
              autoComplete="off"
              className="field !pl-9"
            />
          </div>

          <FormError>{error}</FormError>

          {loading && <p className="py-6 text-center text-[13px] text-muted">Cerco…</p>}

          {!loading && query.trim().length >= 2 && results.length === 0 && (
            <div className="space-y-3 py-4 text-center">
              <p className="text-[13px] leading-relaxed text-muted">
                Nessun risultato. Se conosci il simbolo esatto del titolo (quello che vedi sul tuo
                broker, es. <strong>SWDA.MI</strong> o <strong>AAPL</strong>) puoi aggiungerlo lo
                stesso.
              </p>
              <button
                disabled={pending}
                onClick={() =>
                  scegli({
                    kind: "stock",
                    providerId: query.trim().toUpperCase(),
                    symbol: query.trim().toUpperCase(),
                    name: query.trim().toUpperCase(),
                    hint: "Inserito a mano",
                  })
                }
                className="btn btn-ghost"
              >
                Aggiungi «{query.trim().toUpperCase()}» a mano
              </button>
            </div>
          )}

          {!loading && results.length > 0 && (
            <ul className="divide-y overflow-hidden rounded-xl border">
              {results.map((r) => (
                <li key={`${r.kind}-${r.providerId}`}>
                  <button
                    disabled={pending}
                    onClick={() => scegli(r)}
                    className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-surface-2 disabled:opacity-50"
                  >
                    <span
                      className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg text-[11px] font-bold ${
                        r.kind === "crypto"
                          ? "bg-[color-mix(in_srgb,#f59e0b_18%,transparent)] text-[#b45309] dark:text-[#fbbf24]"
                          : "bg-accent-soft text-accent"
                      }`}
                    >
                      {r.symbol.slice(0, 4)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate text-[14.5px] font-semibold">{r.name}</span>
                        {r.consigliato && (
                          <span className="shrink-0 rounded bg-accent-soft px-1 py-px text-[10px] font-bold uppercase text-accent">
                            consigliato
                          </span>
                        )}
                      </span>
                      <span className="block truncate text-[12.5px] text-muted">{r.hint}</span>
                    </span>
                    <IconPlus className="h-4 w-4 shrink-0 text-muted" />
                  </button>
                </li>
              ))}
            </ul>
          )}

          {query.trim().length < 2 && (
            <p className="px-1 py-4 text-[13px] leading-relaxed text-muted">
              Cerca una criptovaluta (Bitcoin, Ethereum, Solana…) oppure un&apos;azione o un ETF
              (Apple, Tesla, VWCE). Dopo averlo aggiunto potrai inserire i tuoi acquisti.
            </p>
          )}
        </div>
      </Modal>
    </>
  );
}
