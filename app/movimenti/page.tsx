import Link from "next/link";
import { Suspense } from "react";
import AddTransaction from "@/components/AddTransaction";
import MovimentiFilters from "@/components/MovimentiFilters";
import MovimentiDallaBanca, { ControlloBanche } from "@/components/MovimentiDallaBanca";
import PendingIncomes from "@/components/PendingIncomes";
import Ricorrenti from "@/components/Ricorrenti";
import { dorme } from "@/lib/dormienti";
import SpeseDaTelegram from "@/components/SpeseDaTelegram";
import TransactionList from "@/components/TransactionList";
import { proteggi } from "@/lib/blocco";
import { currentMonth, fmtCents } from "@/lib/money";
import {
  getAccounts,
  getCategories,
  getMovimentiDallaBanca,
  getPendingIncomes,
  getReceivedIncomes,
  getSpeseDaTelegram,
  getTotaliMovimenti,
  getTransactions,
} from "@/lib/queries";
import { applicaRicorrenze, getRicorrenze } from "@/lib/ricorrenze";

export const dynamic = "force-dynamic";

type Search = {
  mese?: string;
  tipo?: string;
  categoria?: string;
  cerca?: string;
  conto?: string;
};

export default async function Movimenti({
  searchParams,
}: {
  searchParams: Promise<Search>;
}) {
  await proteggi();

  const sp = await searchParams;
  const mese = sp.mese === "tutti" ? "" : (sp.mese ?? currentMonth());
  const tipo = sp.tipo === "income" || sp.tipo === "expense" ? sp.tipo : "";
  const categoria = sp.categoria ? Number(sp.categoria) : null;
  const conto = sp.conto ? Number(sp.conto) : null;

  // Prima di contare qualsiasi cosa: le scadenze arrivate diventano movimenti.
  // È solo database, nel giro di un millisecondo.
  applicaRicorrenze();

  // Qui **non** si chiama Telegram. Prima sì, e il risultato era che ogni
  // cambio di mese — che è una navigazione vera — restava fermo ad aspettare
  // un giro fino ai server di Telegram prima di disegnare qualsiasi cosa. Con
  // la rete lenta o capricciosa la pagina sembrava bloccata.
  // Adesso ai messaggi ci pensa il motore di sottofondo, ogni cinque minuti.

  const categories = getCategories();
  const accounts = getAccounts();
  const ricorrenti = getRicorrenze();
  const inAttesa = getPendingIncomes();
  const ricevuti = getReceivedIncomes(10);
  const daTelegram = getSpeseDaTelegram();
  const dallaBanca = getMovimentiDallaBanca();
  const filtri = {
    month: mese,
    kind: tipo,
    categoryId: Number.isInteger(categoria) ? categoria : null,
    accountId: Number.isInteger(conto) ? conto : null,
    search: sp.cerca ?? "",
  } as const;
  const transactions = getTransactions({ ...filtri, limit: 1000 });

  // Dal database e non sommando l'elenco qui sotto: è la stessa regola del
  // Riepilogo — resi compresi, giroconti e investimenti esclusi — e non si
  // ferma alle prime mille righe.
  const { entrate, uscite, resi } = getTotaliMovimenti(filtri);

  return (
    <div className="space-y-5">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-bold tracking-tight">Movimenti</h1>
          <p className="text-[13.5px] text-muted">
            {transactions.length} {transactions.length === 1 ? "movimento" : "movimenti"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/importa" className="btn btn-ghost">
            Importa dalla banca
          </Link>
          <div className="hidden md:block">
            <AddTransaction categories={categories} accounts={accounts} label="Nuovo movimento" />
          </div>
        </div>
      </div>

      {/* In cima perché è la cosa da sbrigare: sono spese già fatte, non ancora
          registrate. I componenti si nascondono da soli quando non c'è niente. */}
      <ControlloBanche />

      <MovimentiDallaBanca
        movimenti={dallaBanca}
        categorie={categories.map((c) => ({ id: c.id, name: c.name, kind: c.kind }))}
      />

      <SpeseDaTelegram
        spese={daTelegram}
        categorie={categories.map((c) => ({ id: c.id, name: c.name, kind: c.kind }))}
        conti={accounts.map((a) => ({ id: a.id, name: a.name }))}
        contoPredefinito={accounts[0]?.id ?? null}
      />

      {/* Stanno fuori dai filtri: né le attese né le regole appartengono a un mese. */}
      {!dorme("ricorrenze") && (
        <Ricorrenti regole={ricorrenti} categories={categories} accounts={accounts} />
      )}

      <PendingIncomes
        pending={inAttesa}
        received={ricevuti}
        categories={categories}
        accounts={accounts}
      />

      <Suspense fallback={<div className="h-32" />}>
        <MovimentiFilters categories={categories} accounts={accounts} />
      </Suspense>

      <div className="grid grid-cols-3 gap-3">
        <div className="card px-3 py-2.5">
          <div className="text-[11.5px] font-semibold uppercase tracking-wide text-muted">
            Entrate
          </div>
          <div className="tabular mt-0.5 text-[16px] font-bold up">{fmtCents(entrate)}</div>
        </div>
        <div className="card px-3 py-2.5">
          <div className="text-[11.5px] font-semibold uppercase tracking-wide text-muted">
            Uscite
          </div>
          <div className="tabular mt-0.5 text-[16px] font-bold down">{fmtCents(uscite)}</div>
          {/* Le righe dell'elenco mostrano gli acquisti interi: senza questo,
              chi le somma a occhio non capisce perché il totale è più basso. */}
          {resi > 0 && (
            <div className="mt-0.5 text-[11px] leading-tight text-muted">
              già tolti {fmtCents(resi)} di resi
            </div>
          )}
        </div>
        <div className="card px-3 py-2.5">
          <div className="text-[11.5px] font-semibold uppercase tracking-wide text-muted">
            Saldo
          </div>
          <div
            className={`tabular mt-0.5 text-[16px] font-bold ${
              entrate - uscite >= 0 ? "up" : "down"
            }`}
          >
            {fmtCents(entrate - uscite, { sign: true })}
          </div>
        </div>
      </div>

      <TransactionList
        transactions={transactions}
        categories={categories}
        accounts={accounts}
        emptyHint="Nessun movimento con questi filtri. Prova a cambiare mese o categoria."
      />

      <AddTransaction categories={categories} accounts={accounts} variant="fab" />
    </div>
  );
}
