"use client";

import { useState, useTransition } from "react";
import { impostaClasseTitolo } from "@/lib/actions";
import { CLASSI, type Classe, NOMI, classeDi } from "@/lib/allocazione";

/**
 * In quale fetta contare questo titolo nel riparto del portafoglio.
 *
 * Quasi sempre non si tocca: crypto è crypto e il resto sono azioni. Esiste
 * per le obbligazioni, che nel database sono titoli come tutti gli altri — un
 * BTP lasciato fra le azioni farebbe dire al riparto una cosa non vera.
 */
export default function ClasseTitolo({
  assetId,
  kind,
  classe,
}: {
  assetId: number;
  kind: string;
  classe: string;
}) {
  const [scelta, setScelta] = useState<Classe>(classeDi({ kind, classe }));
  const [pending, start] = useTransition();

  function cambia(nuova: Classe) {
    if (nuova === scelta) return;
    const prima = scelta;
    setScelta(nuova);
    start(async () => {
      const res = await impostaClasseTitolo(assetId, nuova);
      // Se il salvataggio non passa, il pulsante non deve restare acceso su
      // una scelta che il database non ha mai visto.
      if (!res.ok) setScelta(prima);
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-[13px] font-semibold text-muted">Conta come</span>
      <div className="flex rounded-lg border p-0.5" role="group" aria-label="Classe del titolo">
        {CLASSI.map((c) => (
          <button
            key={c}
            onClick={() => cambia(c)}
            disabled={pending}
            aria-pressed={scelta === c}
            className={`rounded-md px-2.5 py-1 text-[12.5px] font-semibold transition-colors ${
              scelta === c ? "bg-accent text-white" : "text-muted hover:bg-surface-2 hover:text-ink"
            }`}
          >
            {NOMI[c]}
          </button>
        ))}
      </div>
    </div>
  );
}
