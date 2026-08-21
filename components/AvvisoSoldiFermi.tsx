"use client";

import Link from "next/link";
import { useTransition } from "react";
import { rimandaAvvisoSoldiFermi } from "@/lib/actions";
import { fmtCents } from "@/lib/money";

/**
 * L'avviso che tiene d'occhio i soldi fermi: compare da solo quando sul conto
 * resta molto più del cuscinetto, e sparisce per un mese se gli dici «non adesso».
 * Non fa niente al posto tuo — dice solo quanto ti sta costando aspettare.
 */
export default function AvvisoSoldiFermi({
  investibileCents,
  guadagnoAnnoCents,
  mesiCuscinetto,
  cuscinettoManuale,
}: {
  investibileCents: number;
  guadagnoAnnoCents: number;
  mesiCuscinetto: number;
  cuscinettoManuale: boolean;
}) {
  const [pending, start] = useTransition();

  return (
    <section className="card border-accent/40 bg-accent-soft p-5">
      <h2 className="text-[16px] font-bold">
        Hai {fmtCents(investibileCents)} fermi sul conto
      </h2>
      <p className="mt-1 text-[13.5px] leading-relaxed text-muted">
        {cuscinettoManuale
          ? "Sono quelli che restano oltre il cuscinetto che hai deciso tu."
          : `Sono quelli che restano oltre il cuscinetto di ${mesiCuscinetto} ${
              mesiCuscinetto === 1 ? "mese" : "mesi"
            } di spese.`}{" "}
        {guadagnoAnnoCents > 0 && (
          <>
            In titoli di Stato a breve scadenza, in un anno, farebbero circa{" "}
            <strong className="text-ink">{fmtCents(guadagnoAnnoCents)}</strong> netti invece di
            zero.
          </>
        )}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Link href="/obbligazioni" className="btn btn-primary">
          Vedi come metterli a rendere
        </Link>
        <button
          onClick={() => start(async () => void (await rimandaAvvisoSoldiFermi()))}
          disabled={pending}
          className="btn btn-ghost"
        >
          {pending ? "…" : "Non adesso"}
        </button>
      </div>
    </section>
  );
}
