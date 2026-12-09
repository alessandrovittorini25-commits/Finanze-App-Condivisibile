import Link from "next/link";
import { Suspense } from "react";
import AddTransaction from "@/components/AddTransaction";
import AvvisoSoldiFermi from "@/components/AvvisoSoldiFermi";
import ProponiBudget from "@/components/ProponiBudget";
import { dorme } from "@/lib/dormienti";
import { CashflowChart, CategoryDonut, LineArea } from "@/components/Charts";
import Quadratura from "@/components/Quadratura";
import TransactionList from "@/components/TransactionList";
import { Empty, SectionTitle, Stat } from "@/components/ui";
import { IconChevron } from "@/components/icons";
import { uniscoAccoppiate } from "@/lib/accoppiate";
import { proteggi } from "@/lib/blocco";
import { avvisoDaMostrare, getSoldiFermi, spesaMediaMensile } from "@/lib/liquidita";
import { currentMonth, fmtCents, fmtEur, fmtPct, monthLabel, todayIso } from "@/lib/money";
import { LOTTO_MINIMO_CENTS, stimaAnnuale } from "@/lib/obbligazioni";
import { getPortfolio } from "@/lib/portfolio";
import {
  getAccountBalances,
  getAccounts,
  getBudgets,
  getCategories,
  getCategoryBreakdown,
  getLiquidityCents,
  getPatrimonioSerie,
  getMonthTotals,
  getMonthlySeries,
  getPendingTotalCents,
  getScostamenti,
  getTransactions,
  recordSnapshot,
} from "@/lib/queries";
import { applicaRicorrenze } from "@/lib/ricorrenze";

export const dynamic = "force-dynamic";

export default async function Dashboard() {
  await proteggi();

  // Le scadenze arrivate diventano movimenti prima che si faccia qualsiasi conto.
  applicaRicorrenze();

  const month = currentMonth();
  const liquidity = getLiquidityCents();
  const totals = getMonthTotals(month);
  const series = getMonthlySeries(6);
  // Le categorie abbinate si leggono al netto: un'uscita da sola mostrerebbe
  // il lordo, con quello che rientra parcheggiato in un'altra categoria.
  const usciteDelMese = getCategoryBreakdown(month, "expense");
  const { nette: spesePerCategoria } = uniscoAccoppiate(
    usciteDelMese,
    getCategoryBreakdown(month, "income"),
  );
  // Quanto è tornato dai resi, per categoria: è già tolto dal netto, ma va
  // detto, altrimenti un mese con un grosso reso sembra un mese senza spese.
  const resiPerCategoria = new Map(usciteDelMese.map((c) => [c.id, c.resi ?? 0]));
  const ultimi = getTransactions({ limit: 6 });
  const categories = getCategories();
  const accounts = getAccounts();
  const conti = getAccountBalances();
  const scostamenti = getScostamenti();
  const daRicevere = getPendingTotalCents();
  const budgets = getBudgets(month);

  // Le categorie su cui proporre un tetto: le più grosse fra le spese vere,
  // saltando quelle senza categoria (non si può mettere un budget al «boh»).
  const spesa = spesaMediaMensile();
  const mesiDiSpesa = Math.max(1, spesa.mesi);
  const daProporre =
    budgets.length > 0
      ? []
      : getCategoryBreakdown("", "expense")
          .filter((c) => c.id !== null && c.total > 0)
          .slice(0, 6)
          .map((c) => ({
            id: c.id as number,
            name: c.name,
            icon: c.icon,
            color: c.color,
            speso: c.total,
          }));
  const patrimonio = getPatrimonioSerie();
  // Primo avvio: nessun soldo dichiarato e nessun movimento. Prima di mostrare
  // grafici vuoti conviene spiegare da dove si comincia.
  const daConfigurare = liquidity === 0 && ultimi.length === 0;

  // I soldi che dormono sul conto: se ce n'è abbastanza per comprare almeno un
  // titolo, l'avviso lo fa notare. «Non adesso» lo zittisce per un mese.
  const soldiFermi = getSoldiFermi();
  const avvisaSoldiFermi =
    !daConfigurare &&
    soldiFermi.investibileCents >= LOTTO_MINIMO_CENTS &&
    avvisoDaMostrare();

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-bold tracking-tight">Riepilogo</h1>
          <p className="text-[13.5px] text-muted first-letter:uppercase">{monthLabel(month)}</p>
        </div>
        <div className="hidden md:block">
          <AddTransaction categories={categories} accounts={accounts} label="Nuovo movimento" />
        </div>
      </div>

      {daConfigurare && (
        <section className="card border-accent/40 bg-accent-soft p-5">
          <h2 className="text-[16px] font-bold">Comincia da qui</h2>
          <p className="mt-1 text-[13.5px] leading-relaxed text-muted">
            Inserisci quanto hai <strong>adesso</strong> su ogni conto: conto corrente, carta,
            contanti, libretto… Quello è il tuo punto di partenza. Da lì in poi ogni spesa che
            registri lo abbassa e ogni entrata lo alza, da sola.
          </p>
          <Link href="/impostazioni" className="btn btn-primary mt-3">
            Imposta i miei conti
          </Link>
        </section>
      )}

      <Suspense fallback={<HeroCard total={liquidity / 100} liquidity={liquidity / 100} invested={0} change={null} loading />}>
        <Patrimonio liquidityCents={liquidity} />
      </Suspense>

      <section>
        <SectionTitle
          action={
            <Link
              href="/impostazioni"
              className="flex items-center gap-0.5 text-[13px] font-semibold text-accent"
            >
              Gestisci <IconChevron className="h-4 w-4" />
            </Link>
          }
        >
          I tuoi conti
        </SectionTitle>

        {/* Prima dell'elenco: se un saldo non è quello vero, saperlo cambia
            come si guardano tutti gli altri numeri della pagina. */}
        <div className="mb-3">
          <Quadratura scostamenti={scostamenti} />
        </div>

        <ul className="card divide-y overflow-hidden">
          {conti.map((c) => (
            <li key={c.id} className="flex items-center gap-3 px-4 py-3">
              <span
                className="h-8 w-1.5 shrink-0 rounded-full"
                style={{ background: c.color }}
                aria-hidden
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14.5px] font-semibold">{c.name}</span>
                <span className="block text-[12px] text-muted">
                  {c.tx_count === 0
                    ? "Nessun movimento registrato"
                    : `${c.tx_count} ${c.tx_count === 1 ? "movimento" : "movimenti"} · partiva da ${fmtCents(c.opening_cents)}`}
                </span>
              </span>
              <span
                className={`tabular shrink-0 text-[16px] font-bold ${
                  c.balance_cents < 0 ? "down" : ""
                }`}
              >
                {fmtCents(c.balance_cents)}
              </span>
            </li>
          ))}
          <li className="flex items-center justify-between bg-surface-2 px-4 py-2.5">
            <span className="text-[13px] font-semibold text-muted">Totale liquidità</span>
            <span className="tabular text-[15px] font-bold">{fmtCents(liquidity)}</span>
          </li>
        </ul>

        {/* I soldi promessi non sono ancora tuoi: stanno fuori dal totale. */}
        {daRicevere > 0 && (
          <Link
            href="/movimenti#da-ricevere"
            className="card mt-3 flex items-center gap-3 px-4 py-3 transition-colors hover:bg-surface-2"
          >
            <span className="min-w-0 flex-1">
              <span className="block text-[14px] font-semibold">Da ricevere</span>
              <span className="block text-[12.5px] text-muted">
                Promessi ma non ancora arrivati: non sono contati qui sopra
              </span>
            </span>
            <span className="tabular shrink-0 text-[16px] font-bold">{fmtCents(daRicevere)}</span>
            <IconChevron className="h-4 w-4 shrink-0 text-muted" />
          </Link>
        )}
      </section>

      {/* È l'invito della sezione Obbligazioni: se l'hai messa in pausa, tace
          anche qui. Mandarti a una pagina che hai spento sarebbe solo rumore. */}
      {avvisaSoldiFermi && !dorme("obbligazioni") && (
        <AvvisoSoldiFermi
          investibileCents={soldiFermi.investibileCents}
          guadagnoAnnoCents={stimaAnnuale(soldiFermi.investibileCents, soldiFermi.piano)}
          mesiCuscinetto={soldiFermi.piano.mesiCuscinetto}
          cuscinettoManuale={soldiFermi.piano.cuscinettoCents !== null}
        />
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <Stat label="Entrate del mese" value={fmtCents(totals.income)} tone="up" />
        <Stat label="Uscite del mese" value={fmtCents(totals.expense)} tone="down" />
        <Stat
          label="Differenza"
          value={fmtCents(totals.net, { sign: true })}
          tone={totals.net >= 0 ? "up" : "down"}
          sub={
            totals.income > 0
              ? `Ti resta il ${Math.round((totals.net / totals.income) * 100)}% di quello che è entrato`
              : "Nessuna entrata registrata questo mese"
          }
        />
      </div>

      {/*
        I budget esistevano già ma stavano dentro la modifica di una categoria:
        per trovarli bisognava sapere che c'erano. Finché non ne hai nemmeno uno,
        il riquadro li propone partendo da quanto spendi davvero.
      */}
      {!dorme("budget") && budgets.length === 0 && daProporre.length > 0 && (
        <ProponiBudget categorie={daProporre} mesi={mesiDiSpesa} />
      )}

      {!dorme("budget") && budgets.length > 0 && (
        <section>
          <SectionTitle
            action={
              <Link
                href="/impostazioni"
                className="flex items-center gap-0.5 text-[13px] font-semibold text-accent"
              >
                Modifica <IconChevron className="h-4 w-4" />
              </Link>
            }
          >
            Budget del mese
          </SectionTitle>
          <ul className="card divide-y overflow-hidden">
            {budgets.map((b) => {
              const pct = Math.min((b.total / b.budget) * 100, 100);
              const sforato = b.total > b.budget;
              const resta = b.budget - b.total;
              return (
                <li key={b.id} className="px-4 py-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="truncate text-[14px] font-semibold">
                      <span aria-hidden>{b.icon}</span> {b.name}
                    </span>
                    <span className="tabular shrink-0 text-[13px] text-muted">
                      {fmtCents(b.total)} di {fmtCents(b.budget)}
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface-2">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${pct}%`,
                        background: sforato ? "var(--down)" : b.color,
                      }}
                    />
                  </div>
                  <div className="mt-1 text-[12px] text-muted">
                    {sforato ? (
                      <span className="font-semibold down">
                        Sforato di {fmtCents(-resta)}
                      </span>
                    ) : (
                      `Ti restano ${fmtCents(resta)}`
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="card p-4">
        <SectionTitle>Entrate e uscite · ultimi 6 mesi</SectionTitle>
        <CashflowChart data={series} />
      </section>

      <section className="card p-4">
        <SectionTitle>Come cresce il tuo patrimonio</SectionTitle>
        <LineArea points={patrimonio} height={200} />
        {patrimonio.length < 2 && (
          <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
            L&apos;app segna quanto vali ogni giorno in cui la apri: fra qualche giorno qui
            comparirà la curva.
          </p>
        )}
      </section>

      {/* `min-w-0`: senza, sul telefono le righe più lunghe allargano la
          colonna della griglia e tutta la pagina scorre in orizzontale. */}
      <div className="grid gap-4 md:grid-cols-2">
        <section className="card min-w-0 p-4">
          <SectionTitle>Dove vanno i soldi</SectionTitle>
          {spesePerCategoria.length === 0 ? (
            <Empty icon="📊" title="Nessuna spesa questo mese" />
          ) : (
            <>
              <CategoryDonut
                slices={spesePerCategoria.map((c) => ({
                  id: c.id,
                  name: c.nome,
                  icon: c.icon,
                  color: c.color,
                  oppostaId: null,
                  // Una fetta non può essere negativa: se in un mese è rientrato
                  // più di quanto è uscito, quella voce semplicemente non
                  // occupa spazio nella ciambella.
                  total: Math.max(0, c.netto),
                  count: c.movimenti,
                }))}
              />
              <ul className="mt-3 space-y-1.5">
                {/* Le cinque più grosse, più quelle andate sotto zero: un mese
                    in cui tornano tanti resi di acquisti vecchi ha una voce
                    negativa che, ordinata, finirebbe in fondo e non si vedrebbe. */}
                {[
                  ...spesePerCategoria.slice(0, 5),
                  ...spesePerCategoria.slice(5).filter((c) => c.netto < 0),
                ].map((c) => {
                  const pct = totals.expense > 0 ? (c.netto / totals.expense) * 100 : 0;
                  return (
                    <li key={c.id ?? "none"} className="text-[13.5px]">
                      <div className="flex items-center gap-2.5">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ background: c.color }}
                        />
                        <span className="truncate">
                          {c.icon} {c.nome}
                        </span>
                        {/* Una percentuale negativa non vuol dire niente: la
                            voce è sotto zero perché sono tornati dei resi. */}
                        <span className="ml-auto shrink-0 text-muted">
                          {c.netto > 0 ? `${Math.round(pct)}%` : ""}
                        </span>
                        <span className="tabular w-24 shrink-0 text-right font-semibold">
                          {fmtCents(c.netto)}
                        </span>
                      </div>
                      {c.accoppiata && (
                        <div className="pl-[22px] text-[11.5px] text-muted">
                          {fmtCents(c.uscito)} usciti, {fmtCents(c.rientrato)} rientrati da{" "}
                          {c.nomeOpposta}
                        </div>
                      )}
                      {(resiPerCategoria.get(c.id) ?? 0) > 0 && (
                        <div className="pl-[22px] text-[11.5px] text-muted">
                          {c.netto < 0
                            ? `sotto zero: ${fmtCents(
                                resiPerCategoria.get(c.id) ?? 0,
                              )} di resi, più di quanto hai speso qui`
                            : `già tolti ${fmtCents(resiPerCategoria.get(c.id) ?? 0)} di resi`}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </section>

        <section className="card min-w-0 p-4">
          <SectionTitle
            action={
              <Link
                href="/investimenti"
                className="flex items-center gap-0.5 text-[13px] font-semibold text-accent"
              >
                Apri <IconChevron className="h-4 w-4" />
              </Link>
            }
          >
            Investimenti
          </SectionTitle>
          <Suspense
            fallback={<div className="py-10 text-center text-[13px] text-muted">Carico i prezzi…</div>}
          >
            <PortafoglioMini />
          </Suspense>
        </section>
      </div>

      <section>
        <SectionTitle
          action={
            <Link
              href="/movimenti"
              className="flex items-center gap-0.5 text-[13px] font-semibold text-accent"
            >
              Vedi tutti <IconChevron className="h-4 w-4" />
            </Link>
          }
        >
          Ultimi movimenti
        </SectionTitle>
        <TransactionList transactions={ultimi} categories={categories} accounts={accounts} />
      </section>

      <AddTransaction categories={categories} accounts={accounts} variant="fab" />
    </div>
  );
}

/* ------------------------------------------------------------ patrimonio */

async function Patrimonio({ liquidityCents }: { liquidityCents: number }) {
  const p = await getPortfolio();
  recordSnapshot(todayIso(), p.invested, p.marketValue, liquidityCents);

  return (
    <HeroCard
      total={liquidityCents / 100 + p.marketValue}
      liquidity={liquidityCents / 100}
      invested={p.marketValue}
      change={p.marketValue > 0 ? { eur: p.change24Eur, pct: p.change24Pct } : null}
      degraded={p.degraded}
      unpriced={p.unpriced}
    />
  );
}

function HeroCard({
  total,
  liquidity,
  invested,
  change,
  loading = false,
  degraded = false,
  unpriced = 0,
}: {
  total: number;
  liquidity: number;
  invested: number;
  change: { eur: number; pct: number } | null;
  loading?: boolean;
  degraded?: boolean;
  unpriced?: number;
}) {
  return (
    <section className="card overflow-hidden">
      <div className="bg-gradient-to-br from-[#4f46e5] to-[#7c3aed] px-5 py-6 text-white">
        <div className="text-[12px] font-semibold uppercase tracking-wide opacity-80">
          Patrimonio totale
        </div>
        <div className="tabular mt-1 text-[34px] font-bold leading-none">{fmtEur(total)}</div>
        {change && (
          <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-[12.5px] font-semibold">
            <span aria-hidden>{change.eur >= 0 ? "▲" : "▼"}</span>
            {fmtEur(Math.abs(change.eur))} ({fmtPct(change.pct)}) oggi sugli investimenti
          </div>
        )}
      </div>
      <div className="grid grid-cols-2 divide-x">
        <div className="px-5 py-3.5">
          <div className="text-[12px] font-semibold uppercase tracking-wide text-muted">
            Liquidità
          </div>
          <div className="tabular mt-0.5 text-[19px] font-bold">{fmtEur(liquidity)}</div>
        </div>
        <div className="px-5 py-3.5">
          <div className="text-[12px] font-semibold uppercase tracking-wide text-muted">
            Investimenti
          </div>
          <div className="tabular mt-0.5 text-[19px] font-bold">
            {loading ? <span className="text-muted">…</span> : fmtEur(invested)}
          </div>
        </div>
      </div>
      {degraded && (
        <p className="border-t px-5 py-2 text-[12px] leading-relaxed text-muted">
          {unpriced > 0
            ? `${unpriced === 1 ? "Un titolo non ha" : `${unpriced} titoli non hanno`} un prezzo disponibile: il valore degli investimenti è incompleto.`
            : "Alcuni prezzi non si sono aggiornati: mostro l'ultimo valore conosciuto."}
        </p>
      )}
    </section>
  );
}

/* ------------------------------------------------------- mini portafoglio */

async function PortafoglioMini() {
  const p = await getPortfolio();
  const aperte = p.holdings.filter((h) => h.quantity > 0);

  if (aperte.length === 0) {
    return (
      <Empty
        icon="📈"
        title="Nessun investimento"
        hint="Aggiungi le tue crypto o azioni per seguirne il valore in tempo reale."
      />
    );
  }

  return (
    <div>
      <div className="flex items-baseline gap-2">
        <span className="tabular text-[24px] font-bold">{fmtEur(p.marketValue)}</span>
        <span className={`tabular text-[13.5px] font-semibold ${p.unrealized >= 0 ? "up" : "down"}`}>
          {fmtEur(p.unrealized, { sign: true })} ({fmtPct(p.unrealizedPct)})
        </span>
      </div>
      <p className="mt-0.5 text-[12.5px] text-muted">Investiti {fmtEur(p.invested)}</p>

      <ul className="mt-3 space-y-1.5">
        {aperte.slice(0, 5).map((h) => (
          <li key={h.asset.id} className="flex items-center gap-2.5 text-[13.5px]">
            <span className="w-14 shrink-0 truncate font-bold">{h.asset.symbol}</span>
            <span className="truncate text-muted">{h.asset.name}</span>
            <span className="tabular ml-auto shrink-0 font-semibold">{fmtEur(h.marketValue)}</span>
            <span
              className={`tabular w-16 shrink-0 text-right text-[12.5px] font-semibold ${
                h.unrealized >= 0 ? "up" : "down"
              }`}
            >
              {fmtPct(h.unrealizedPct, 1)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
