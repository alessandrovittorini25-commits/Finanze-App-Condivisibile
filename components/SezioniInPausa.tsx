"use client";

import { useState, useTransition } from "react";
import { cambiaSonnoSezione } from "@/lib/actions";

type Riga = {
  nome: string;
  titolo: string;
  dove: string;
  aCosaServe: string;
  dorme: boolean;
};

/**
 * L'interruttore per le parti dell'app messe a dormire.
 *
 * Il punto di questa schermata è che la scelta non sia definitiva: qui si vede
 * cos'è spento, a cosa serviva e dove ricomparirebbe, e si riaccende con un
 * tocco. Niente si cancella, quindi risvegliare una sezione la ritrova come
 * l'avevi lasciata.
 */
export default function SezioniInPausa({ sezioni }: { sezioni: Riga[] }) {
  const [righe, setRighe] = useState(sezioni);
  const [pending, start] = useTransition();

  function cambia(nome: string, dormi: boolean) {
    // Si sposta subito l'interruttore e poi si salva: aspettare il giro del
    // server per vedere muovere una levetta la fa sembrare rotta.
    setRighe((r) => r.map((x) => (x.nome === nome ? { ...x, dorme: dormi } : x)));
    start(async () => {
      const res = await cambiaSonnoSezione(nome, dormi);
      if (!res.ok) setRighe((r) => r.map((x) => (x.nome === nome ? { ...x, dorme: !dormi } : x)));
    });
  }

  const inPausa = righe.filter((r) => r.dorme).length;

  return (
    <section className="card overflow-hidden">
      <div className="border-b px-4 py-3">
        <h2 className="text-[15px] font-bold">Sezioni in pausa</h2>
        <p className="text-[12.5px] leading-relaxed text-muted">
          Quello che non usi può sparire dalla vista senza essere cancellato: i dati restano dove
          sono, e riaccendendo una sezione la ritrovi come l&apos;avevi lasciata.
        </p>
      </div>

      <ul className="divide-y">
        {righe.map((r) => (
          <li key={r.nome} className="flex items-start gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="text-[14.5px] font-semibold">{r.titolo}</p>
              <p className="mt-0.5 text-[12px] leading-relaxed text-muted">{r.aCosaServe}</p>
              <p className="mt-0.5 text-[11.5px] text-muted">
                {r.dorme ? "In pausa: non vedi " : "Attiva: vedi "}
                {r.dove}.
              </p>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={!r.dorme}
              aria-label={`${r.dorme ? "Riaccendi" : "Metti in pausa"} ${r.titolo}`}
              disabled={pending}
              onClick={() => cambia(r.nome, !r.dorme)}
              className="mt-1 h-7 w-12 shrink-0 rounded-full border transition-colors disabled:opacity-50"
              style={r.dorme ? undefined : { background: "var(--accent)", borderColor: "var(--accent)" }}
            >
              <span
                className="block h-5 w-5 rounded-full bg-white shadow transition-transform"
                style={{ transform: r.dorme ? "translateX(3px)" : "translateX(23px)" }}
              />
            </button>
          </li>
        ))}
      </ul>

      <p className="border-t px-4 py-2.5 text-[12px] leading-relaxed text-muted">
        {inPausa === 0
          ? "Sono tutte attive."
          : `${inPausa === 1 ? "Una sezione è" : `${inPausa} sezioni sono`} in pausa. Riaccendendole, barra e pagine tornano come prima.`}
      </p>
    </section>
  );
}
