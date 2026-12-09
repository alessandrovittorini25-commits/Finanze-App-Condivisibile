import { fmtCents, fmtDate } from "@/lib/money";
import { IconChevron } from "./icons";

type Scostamento = {
  conto: string;
  banca: string;
  calcolato: number;
  vero: number;
  differenza: number;
  inAttesa: number;
  nonSpiegato: number;
  letto: string;
};

/**
 * Quando l'app e la banca non dicono la stessa cifra.
 *
 * È il controllo che mancava: senza, un movimento mai registrato non si nota,
 * perché il totale continua a sembrare giusto. Lo stesso ragionamento del
 * riquadro dei bitcoin, applicato ai conti.
 */
export default function Quadratura({ scostamenti }: { scostamenti: Scostamento[] }) {
  if (scostamenti.length === 0) return null;

  return (
    <section className="card overflow-hidden border-[color-mix(in_srgb,var(--down)_35%,transparent)]">
      <div className="border-b bg-[color-mix(in_srgb,var(--down)_10%,transparent)] px-4 py-3">
        <h2 className="text-[15px] font-bold down">
          {scostamenti.length === 1
            ? "Un conto non quadra con la banca"
            : `${scostamenti.length} conti non quadrano con la banca`}
        </h2>
        <p className="text-[12.5px] leading-relaxed text-muted">
          Il saldo che risulta all&apos;app non è quello che dice la banca. Finché non torna, i
          totali che vedi in giro per l&apos;app sono <strong>più alti del vero</strong>: sulle
          carte ci sono meno soldi di quanti ne risultino qui.
        </p>
      </div>

      <ul className="divide-y">
        {scostamenti.map((s) => (
          <li key={s.conto} className="px-4 py-3">
            <div className="flex items-baseline justify-between gap-3">
              <span className="truncate text-[14.5px] font-semibold">{s.conto}</span>
              <span className="tabular shrink-0 text-[15px] font-bold down">
                {fmtCents(s.differenza, { sign: true })}
              </span>
            </div>
            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-[12px] text-muted">
              <span>
                l&apos;app dice <strong className="tabular">{fmtCents(s.calcolato)}</strong>
              </span>
              <span>
                {s.banca} dice <strong className="tabular">{fmtCents(s.vero)}</strong>
              </span>
              {s.inAttesa !== 0 && (
                <span>
                  di cui <strong className="tabular">{fmtCents(s.inAttesa, { sign: true })}</strong>{" "}
                  {Math.abs(s.nonSpiegato) < 1
                    ? "— è tutto lì — da confermare"
                    : "da confermare"}
                </span>
              )}
              {Math.abs(s.nonSpiegato) >= 1 && s.inAttesa !== 0 && (
                <span>
                  senza spiegazione{" "}
                  <strong className="tabular">{fmtCents(s.nonSpiegato, { sign: true })}</strong>
                </span>
              )}
              {s.letto && <span>letto il {fmtDate(s.letto)}</span>}
            </div>
          </li>
        ))}
      </ul>

      {/* Il rimedio si legge una volta sola: sul telefono, sempre aperto,
          spingeva giù mezza pagina ogni volta per una cosa già saputa. */}
      <details className="group border-t">
        <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-2.5 text-[12.5px] font-semibold text-muted hover:text-ink">
          Cosa fare
          <IconChevron className="h-4 w-4 transition-transform group-open:rotate-90" />
        </summary>
        <div className="space-y-1.5 px-4 pb-2.5 text-[12px] leading-relaxed text-muted">
          <p>
            <strong>Prima di tutto: i movimenti in attesa.</strong> Se qui sopra c&apos;è scritto
            «da confermare», quelli sono la spiegazione: la banca li ha già scalati dalla carta, ma
            nell&apos;app non sono ancora movimenti. Li trovi in cima a <strong>Movimenti</strong>,
            e confermandoli il conto torna da solo.
          </p>
          <p>
            <strong>Il caso più comune: la banca è lenta.</strong> Il pagamento l&apos;ha già
            scalato dal saldo ma non l&apos;ha ancora pubblicato fra i movimenti — a volte per
            giorni. Se sai qual è, <strong>scrivilo tu</strong>: quando la banca lo pubblicherà
            l&apos;app riconoscerà che è lo stesso e ci attaccherà il riferimento, senza contarlo
            due volte.
          </p>
          <p>
            Se invece è storia più vecchia della data da cui l&apos;app scarica, in{" "}
            <strong>Impostazioni → Banche</strong> sposta indietro «Prendi i movimenti dal» e premi
            «Controlla adesso». Se il conto partiva da un saldo iniziale sbagliato, correggi quello
            nella scheda del conto.
          </p>
        </div>
      </details>
    </section>
  );
}
