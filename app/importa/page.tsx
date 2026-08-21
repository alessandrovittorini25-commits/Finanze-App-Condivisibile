import Link from "next/link";
import ImportaEstratto from "@/components/ImportaEstratto";
import { IconChevron } from "@/components/icons";
import { proteggi } from "@/lib/blocco";
import { getAccounts, getCategories } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function Importa() {
  await proteggi();

  const categories = getCategories();
  const accounts = getAccounts();

  return (
    <div className="space-y-5">
      <Link
        href="/movimenti"
        className="inline-flex items-center gap-1 text-[13px] font-semibold text-muted hover:text-ink"
      >
        <IconChevron className="h-4 w-4 rotate-180" />
        Movimenti
      </Link>

      <div>
        <h1 className="text-[26px] font-bold tracking-tight">Importa dalla banca</h1>
        <p className="text-[13.5px] leading-relaxed text-muted">
          Invece di inserire le spese una per una, scarica l&apos;estratto conto e caricalo qui: il
          mese si riempie da solo.
        </p>
      </div>

      <ImportaEstratto categories={categories} accounts={accounts} />

      <section className="card p-4">
        <h2 className="text-[15px] font-bold">Come si scarica l&apos;estratto conto</h2>
        <ul className="mt-2 space-y-1.5 text-[13px] leading-relaxed text-muted">
          <li>
            • <strong>Revolut</strong>: app → conto → «Estratto conto» → scegli <em>Excel/CSV</em> e
            il periodo.
          </li>
          <li>
            • <strong>Fineco</strong>: sito → Saldo e movimenti → «Esporta» → <em>CSV</em>.
          </li>
          <li>
            • <strong>Buddybank</strong>: app → movimenti → condividi/esporta l&apos;elenco.
          </li>
        </ul>
        <p className="mt-2.5 text-[12.5px] leading-relaxed text-muted">
          Se la banca ti dà solo un file Excel (<code>.xlsx</code>), aprilo e salvalo come CSV: per
          ora leggo quel formato lì. Il file resta sul tuo Mac, non viene mandato da nessuna parte.
        </p>
      </section>
    </div>
  );
}
