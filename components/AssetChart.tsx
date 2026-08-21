"use client";

import { useEffect, useState } from "react";
import type { AssetKind } from "@/lib/types";
import { LineArea } from "./Charts";

const RANGES = [
  ["1mo", "1 mese"],
  ["6mo", "6 mesi"],
  ["1y", "1 anno"],
  ["5y", "5 anni"],
] as const;

type Range = (typeof RANGES)[number][0];
type Caricato = { chiave: string; points: { t: number; v: number }[] };

export default function AssetChart({
  kind,
  providerId,
  isin,
  positive = true,
}: {
  kind: AssetKind;
  providerId: string;
  isin?: string;
  positive?: boolean;
}) {
  const [range, setRange] = useState<Range>("6mo");
  const [dati, setDati] = useState<Caricato | null>(null);
  // Cambiando questo numero rilanciamo la richiesta: serve al pulsante "Riprova".
  const [tentativo, setTentativo] = useState(0);

  const chiave = `${kind}:${providerId}:${range}:${tentativo}`;
  // Lo stato di caricamento si deduce dai dati: nessun setState in più.
  const loading = dati?.chiave !== chiave;

  useEffect(() => {
    let annullato = false;
    fetch(
      `/api/storico?tipo=${kind}&id=${encodeURIComponent(providerId)}&periodo=${range}` +
        (isin ? `&isin=${encodeURIComponent(isin)}` : ""),
    )
      .then((r) => r.json())
      .then((d: { points: { t: number; v: number }[] }) => {
        if (!annullato) setDati({ chiave, points: d.points ?? [] });
      })
      .catch(() => {
        if (!annullato) setDati({ chiave, points: [] });
      });
    return () => {
      annullato = true;
    };
  }, [kind, providerId, range, chiave, isin]);

  return (
    <div>
      <div className="mb-2 flex gap-1.5">
        {RANGES.map(([value, label]) => (
          <button
            key={value}
            onClick={() => setRange(value)}
            className="chip"
            data-active={range === value}
          >
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="grid h-[220px] place-items-center text-[13px] text-muted">
          Carico lo storico…
        </div>
      ) : dati && dati.points.length > 0 ? (
        <LineArea points={dati.points} color={positive ? "#10b981" : "#f43f5e"} />
      ) : (
        <div className="flex h-[220px] flex-col items-center justify-center gap-2 px-6 text-center">
          <p className="text-[13px] text-muted">
            Storico non disponibile in questo momento.
            <br />
            Può capitare se la fonte dei prezzi è momentaneamente occupata.
          </p>
          <button onClick={() => setTentativo((n) => n + 1)} className="btn btn-ghost px-3 py-1.5 text-[13px]">
            Riprova
          </button>
        </div>
      )}
    </div>
  );
}
