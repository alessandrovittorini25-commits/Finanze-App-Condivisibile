"use client";

import { useEffect, useState, useTransition } from "react";
import { leggiRimborso, liberaRimborso, salvaRimborso } from "@/lib/actions";
import { fmtCents, fmtDate } from "@/lib/money";
import { FormError } from "./ui";

type Candidato = {
  id: number;
  date: string;
  amount_cents: number;
  note: string;
  category_name: string | null;
  stessoNegozio: boolean;
  collegato: boolean;
};

type Stato = {
  candidati: Candidato[];
  automatico: boolean;
  libero: boolean;
};

/**
 * «È il rimborso di un acquisto?», sotto la modifica di un'entrata.
 *
 * Collegato, il rimborso smette di essere un'entrata e diventa una spesa in
 * meno, nel mese dell'acquisto e nella sua categoria. È il caso
 * dei resi: non hai guadagnato niente, ti sono tornati i tuoi soldi. Un rimborso vero — soldi che
 * ti restituisce una persona — invece resta un'entrata, e qui lo si dice
 * scollegandolo: l'app non ci riproverà.
 */
export default function RimborsoDi({ id, importo }: { id: number; importo: number }) {
  const [stato, setStato] = useState<Stato | null>(null);
  const [scelti, setScelti] = useState<Set<number>>(new Set());
  const [tutti, setTutti] = useState(false);
  const [errore, setErrore] = useState<string | null>(null);
  const [esito, setEsito] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    let vivo = true;
    leggiRimborso(id).then((s) => {
      if (!vivo || !s) return;
      setStato(s);
      setScelti(new Set(s.candidati.filter((c) => c.collegato).map((c) => c.id)));
    });
    return () => {
      vivo = false;
    };
  }, [id]);

  if (!stato) return null;

  const collegati = stato.candidati.filter((c) => c.collegato);
  // Prima quelli dello stesso negozio: quasi sempre la risposta è lì. Gli
  // altri si aprono a richiesta, altrimenti sono tre mesi di spese da scorrere.
  const visibili = tutti
    ? stato.candidati
    : stato.candidati.filter((c) => c.collegato || c.stessoNegozio || scelti.has(c.id));
  const nascosti = stato.candidati.length - visibili.length;
  const totaleScelti = stato.candidati
    .filter((c) => scelti.has(c.id))
    .reduce((s, c) => s + c.amount_cents, 0);

  function cambia(c: Candidato) {
    setScelti((prima) => {
      const ora = new Set(prima);
      if (ora.has(c.id)) ora.delete(c.id);
      else ora.add(c.id);
      return ora;
    });
    setEsito(null);
    setErrore(null);
  }

  function salva() {
    setErrore(null);
    start(async () => {
      const res = await salvaRimborso(id, [...scelti]);
      if (!res.ok) {
        setErrore(res.error ?? "Non ha funzionato.");
        return;
      }
      setEsito("Collegato: non è più un'entrata, abbassa le uscite di questo mese.");
      setStato((s) => s && { ...s, libero: false, automatico: false,
        candidati: s.candidati.map((c) => ({ ...c, collegato: scelti.has(c.id) })) });
    });
  }

  function libera() {
    setErrore(null);
    start(async () => {
      await liberaRimborso(id);
      setScelti(new Set());
      setStato((s) => s && { ...s, libero: true, automatico: false,
        candidati: s.candidati.map((c) => ({ ...c, collegato: false })) });
      setEsito("Scollegato: resta un'entrata, e l'app non lo ricollegherà da sola.");
    });
  }

  return (
    <section className="rounded-xl border">
      <div className="px-3.5 py-3">
        <p className="text-[13.5px] font-semibold">È il rimborso di un acquisto?</p>
        <p className="mt-0.5 text-[12px] leading-relaxed text-muted">
          {collegati.length > 0
            ? stato.automatico
              ? "L'ho collegato da solo: stesso negozio, stessa cifra. Se è sbagliato, cambialo o scollegalo."
              : "Collegato da te."
            : stato.libero
              ? "Segnato come rimborso vero: conta come entrata."
              : "Se è un reso, scegli l'acquisto: invece di un'entrata toglie la spesa, nel mese in cui avevi comprato."}
        </p>
      </div>

      {visibili.length === 0 ? (
        <p className="border-t px-3.5 py-2.5 text-[12px] text-muted">
          Nessun acquisto di questo negozio sullo stesso conto nei tre mesi prima.
        </p>
      ) : (
        <ul className="max-h-[40vh] divide-y overflow-y-auto border-t">
          {visibili.map((c) => (
            <li key={c.id}>
              <label className="flex cursor-pointer items-center gap-3 px-3.5 py-2 hover:bg-surface-2">
                <input
                  type="checkbox"
                  checked={scelti.has(c.id)}
                  onChange={() => cambia(c)}
                  className="h-4 w-4 shrink-0"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium">{c.note || c.category_name || "Acquisto"}</span>
                  <span className="block text-[11.5px] text-muted">
                    {fmtDate(c.date)}
                    {c.category_name ? ` · ${c.category_name}` : ""}
                  </span>
                </span>
                <span className="tabular shrink-0 text-[13px] font-semibold">
                  {fmtCents(-c.amount_cents, { sign: true })}
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}

      {nascosti > 0 && (
        <button
          type="button"
          onClick={() => setTutti(true)}
          className="w-full border-t px-3.5 py-2 text-left text-[12px] text-accent hover:underline"
        >
          Mostra anche gli altri {nascosti} acquisti sullo stesso conto
        </button>
      )}

      <div className="space-y-2 border-t px-3.5 py-3">
        {scelti.size > 0 && (
          <p className="text-[12px] text-muted">
            Scelti {fmtCents(totaleScelti)} · rimborsati {fmtCents(importo)}
            {importo < totaleScelti
              ? ` · restano spesi ${fmtCents(totaleScelti - importo)}`
              : importo > totaleScelti
                ? " · il rimborso è più grande: ne manca qualcuno"
                : " · tornano tutti"}
          </p>
        )}
        <FormError>{errore}</FormError>
        {esito && <p className="text-[12px] text-accent">{esito}</p>}
        <div className="flex gap-2">
          <button
            type="button"
            onClick={salva}
            disabled={pending || scelti.size === 0}
            className="btn btn-primary flex-1 text-[13px]"
          >
            {pending ? "Salvo…" : "Collega"}
          </button>
          {(collegati.length > 0 || !stato.libero) && (
            <button
              type="button"
              onClick={libera}
              disabled={pending}
              className="btn btn-ghost text-[13px]"
            >
              Non è un reso
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
