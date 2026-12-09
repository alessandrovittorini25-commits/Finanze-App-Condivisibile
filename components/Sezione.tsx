import type { ReactNode } from "react";
import { IconChevron } from "./icons";

/**
 * Una sezione delle Impostazioni che si apre solo se la vuoi.
 *
 * La pagina era una pila di otto pannelli, sei schermate di roba che si tocca
 * una volta l'anno: per cambiare il PIN si scorreva oltre conti, banche,
 * Telegram e tutte le categorie. Ora ogni sezione dice **com'è messa adesso**
 * già da chiusa, e si apre solo quella che serve.
 *
 * È un `<details>` vero: funziona senza JavaScript, si apre da tastiera e la
 * ricerca nella pagina ci entra dentro anche da chiusa.
 */
export default function Sezione({
  titolo,
  stato,
  aperta = false,
  children,
}: {
  titolo: string;
  /** Com'è messa adesso: è la riga che si legge senza aprire. */
  stato: ReactNode;
  aperta?: boolean;
  children: ReactNode;
}) {
  return (
    <details className="card group overflow-hidden" open={aperta}>
      <summary className="flex cursor-pointer list-none items-center gap-3 p-4 hover:bg-surface-2">
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-bold">{titolo}</span>
          <span className="mt-0.5 block truncate text-[12.5px] text-muted">{stato}</span>
        </span>
        <IconChevron className="h-5 w-5 shrink-0 text-muted transition-transform group-open:rotate-90" />
      </summary>
      <div className="border-t p-4">{children}</div>
    </details>
  );
}
