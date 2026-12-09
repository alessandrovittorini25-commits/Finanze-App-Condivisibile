"use client";

import Link from "next/link";
import { useTransition } from "react";
import { cambiaSonnoSezione } from "@/lib/actions";

/**
 * Cosa si trova chi apre una pagina messa in pausa.
 *
 * Non un errore e non una pagina vuota: una pagina in pausa è una scelta che
 * hai fatto tu, quindi qui si dice che c'è e come riaccenderla. Serve perché
 * l'indirizzo può restare in un segnalibro o nella cronologia del telefono, e
 * trovarsi davanti un «404» per una cosa che funziona benissimo è il modo più
 * rapido per credere che l'app si sia rotta.
 */
export default function SezioneDormiente({
  nome,
  titolo,
  aCosaServe,
}: {
  nome: string;
  titolo: string;
  aCosaServe: string;
}) {
  const [pending, start] = useTransition();

  return (
    <div className="card mx-auto max-w-md px-5 py-7 text-center">
      <span className="text-[30px]" aria-hidden>
        😴
      </span>
      <h1 className="mt-2 text-[19px] font-bold">{titolo} è in pausa</h1>
      <p className="mt-1.5 text-[13px] leading-relaxed text-muted">{aCosaServe}</p>
      <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
        L&apos;hai messa da parte perché non la usavi. Non è stato cancellato niente: riaccendendola
        la ritrovi come l&apos;avevi lasciata.
      </p>

      <button
        onClick={() => start(async () => void (await cambiaSonnoSezione(nome, false)))}
        disabled={pending}
        className="btn btn-primary mt-4 w-full"
      >
        {pending ? "Riaccendo…" : `Riaccendi ${titolo}`}
      </button>

      <Link href="/" className="btn btn-ghost mt-2 w-full text-[13px]">
        Torna al Riepilogo
      </Link>
    </div>
  );
}
