import type { ReactNode } from "react";
import { IconChevron } from "./icons";

/**
 * Una spiegazione che si apre solo se la vuoi.
 *
 * La pagina Obbligazioni aveva cinque schede di testo sempre aperte: roba
 * giusta, ma da leggere una volta sola. Dalla seconda visita in poi erano solo
 * cinque schermate da scorrere per arrivare ai numeri.
 *
 * È un `<details>` vero, non un finto pannello: funziona senza JavaScript, il
 * browser lo sa già aprire da tastiera e la ricerca nella pagina ci entra
 * dentro anche da chiuso.
 */
export default function Spiegazione({
  titolo,
  riassunto,
  children,
}: {
  titolo: string;
  /** Una riga che dice cosa c'è dentro: è quella che si legge da chiusa. */
  riassunto: string;
  children: ReactNode;
}) {
  return (
    <details className="card group overflow-hidden [&[open]_.freccia]:rotate-90">
      <summary className="flex cursor-pointer list-none items-center gap-3 p-4 hover:bg-surface-2">
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-bold">{titolo}</span>
          <span className="mt-0.5 block text-[12.5px] leading-snug text-muted">{riassunto}</span>
        </span>
        <IconChevron className="freccia h-5 w-5 shrink-0 text-muted transition-transform" />
      </summary>
      <div className="border-t px-4 py-3.5">{children}</div>
    </details>
  );
}
