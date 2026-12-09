import Link from "next/link";
import { Suspense } from "react";
import AddAsset from "@/components/AddAsset";
import Allocazione from "@/components/Allocazione";
import { dorme } from "@/lib/dormienti";
import WalletBitcoin from "@/components/WalletBitcoin";
import { statoKraken } from "@/lib/kraken";
import AddTrade from "@/components/AddTrade";
import AutoRefresh from "@/components/AutoRefresh";
import { GuadagnoChart } from "@/components/Charts";
import { puntiGuadagno, riassuntoGuadagno } from "@/lib/guadagno";
import { Empty, SectionTitle } from "@/components/ui";
import { IconChevron } from "@/components/icons";
import {
  CHIAVE_ALLOCAZIONE,
  CLASSI,
  classeDi,
  leggiBersaglio,
  type Posizioni,
} from "@/lib/allocazione";
import { proteggi } from "@/lib/blocco";
import { all, getDb, getSetting, one } from "@/lib/db";
import { contoFinecoUnivoco } from "@/lib/investimenti-conti";
import { getSoldiFermi } from "@/lib/liquidita";
import { fmtEur, fmtPct, fmtPrice, fmtQty, toCents, todayIso } from "@/lib/money";
import { getPortfolio } from "@/lib/portfolio";
import { getAccounts, getSnapshots } from "@/lib/queries";
import { movimentiWallet, saldiWallet } from "@/lib/wallet";

export const dynamic = "force-dynamic";

export default async function Investimenti() {
  await proteggi();

  const p = await getPortfolio();
  // Il giorno di oggi si prende dai numeri qui sopra, non dall'ultima foto:
  // la foto può essere di qualche ora fa, e il grafico direbbe una cifra e il
  // «Ci stai guadagnando» un'altra, a pochi centimetri di distanza.
  const oggi = todayIso();
  const puntiAndamento = puntiGuadagno([
    ...getSnapshots(400).filter((f) => f.date !== oggi),
    ...(p.invested > 0
      ? [{ date: oggi, invested: p.marketValue - p.unrealized, market_value: p.marketValue }]
      : []),
  ]);
  const andamento = riassuntoGuadagno(puntiAndamento);
  const accounts = getAccounts();
  const finecoAccountId = contoFinecoUnivoco(getDb());
  const assetOptions = p.holdings.map((h) => ({
    id: h.asset.id,
    symbol: h.asset.symbol,
    name: h.asset.name,
    kind: h.asset.kind,
    providerId: h.asset.provider_id,
    isin: h.asset.isin,
    price: h.quote?.priceEur ?? null,
    owned: h.quantity,
    defaultAccountId:
      h.asset.isin === "IE00B4L5Y983" ? (finecoAccountId ?? undefined) : undefined,
  }));

  const aperte = p.holdings.filter((h) => h.quantity > 0);
  const chiuse = p.holdings.filter((h) => h.quantity === 0);

  // Serve al riquadro del wallet, per confrontare la blockchain con l'archivio.
  const btc = p.holdings.find((h) => h.asset.provider_id === "bitcoin");
  const btcRegistrati = btc?.quantity ?? 0;
  const prezzoBtc = btc?.quote?.priceEur ?? null;

  // Quanto è uscito davvero dal portafoglio (vendite e pagamenti, non i
  // semplici spostamenti fra portafogli propri).
  const uscite = one<{ n: number; q: number; e: number }>(
    `SELECT COUNT(*) AS n, COALESCE(SUM(quantity), 0) AS q,
            COALESCE(SUM(quantity * unit_price), 0) AS e
       FROM trades WHERE side = 'sell' AND escluso_fisco = 0`,
  );
  const cedute = {
    operazioni: uscite?.n ?? 0,
    quantita: uscite?.q ?? 0,
    controvalore: uscite?.e ?? 0,
  };

  // Ripartizione fra crypto e mercato azionario: serve per capire a colpo
  // d'occhio quanto si è esposti all'una e all'altro.
  const gruppi = (
    [
      { chiave: "crypto", nome: "Crypto", colore: "#f59e0b" },
      { chiave: "stock", nome: "Azioni ed ETF", colore: "#6366f1" },
    ] as const
  )
    .map((g) => {
      const holdings = aperte.filter((h) => h.asset.kind === g.chiave);
      const valore = holdings.reduce((s, h) => s + h.marketValue, 0);
      const investito = holdings.reduce((s, h) => s + h.invested, 0);
      const guadagno = holdings.reduce((s, h) => s + (h.quote ? h.unrealized : 0), 0);
      // Il guadagno % si calcola solo sui titoli quotati, come nel totale.
      const investitoQuotato = holdings.reduce((s, h) => s + (h.quote ? h.invested : 0), 0);
      return {
        ...g,
        holdings,
        titoli: holdings.length,
        valore,
        investito,
        guadagno,
        guadagnoPct: investitoQuotato > 0 ? (guadagno / investitoQuotato) * 100 : 0,
        quota: p.marketValue > 0 ? (valore / p.marketValue) * 100 : 0,
      };
    })
    .filter((g) => g.titoli > 0)
    .sort((a, b) => b.valore - a.valore);

  // Quanto vale oggi ogni fetta, per il riparto. Le obbligazioni si contano
  // solo se un titolo è stato segnato come tale nella sua scheda: nel database
  // un BTP è un titolo come gli altri.
  const posizioni: Posizioni = Object.fromEntries(CLASSI.map((c) => [c, 0])) as Posizioni;
  for (const h of aperte) posizioni[classeDi(h.asset)] += toCents(h.marketValue);

  const soldi = getSoldiFermi();
  const bersaglio = leggiBersaglio(getSetting(CHIAVE_ALLOCAZIONE));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-bold tracking-tight">Investimenti</h1>
          <AutoRefresh seconds={60} />
        </div>
        <div className="flex gap-2">
          <AddAsset />
          {assetOptions.length > 0 && (
            <AddTrade assets={assetOptions} accounts={accounts} variant="ghost" />
          )}
        </div>
      </div>

      {p.holdings.length === 0 ? (
        <div className="card">
          <Empty
            icon="📈"
            title="Portafoglio vuoto"
            hint="Aggiungi le crypto o le azioni che possiedi: i prezzi si aggiornano da soli ogni minuto."
          />
        </div>
      ) : (
        <>
          {/* Riepilogo */}
          <section className="card overflow-hidden">
            <div className="bg-gradient-to-br from-[#0f766e] to-[#0e7490] px-5 py-6 text-white">
              <div className="text-[12px] font-semibold uppercase tracking-wide opacity-80">
                Valore del portafoglio
              </div>
              <div className="tabular mt-1 text-[34px] font-bold leading-none">
                {fmtEur(p.marketValue)}
              </div>
              <div className="mt-2 inline-flex rounded-full bg-white/15 px-2.5 py-1 text-[12.5px] font-semibold">
                {p.change24Eur >= 0 ? "▲" : "▼"} {fmtEur(Math.abs(p.change24Eur))} (
                {fmtPct(p.change24Pct)}) oggi
              </div>
            </div>

            {/* Due soli numeri, detti in italiano: quanto è costato e come va. */}
            <div className="grid grid-cols-2 divide-x">
              <div className="px-5 py-3.5">
                <div className="text-[12px] font-semibold uppercase tracking-wide text-muted">
                  Quanto ti è costato
                </div>
                <div className="tabular mt-0.5 text-[18px] font-bold">{fmtEur(p.invested)}</div>
                {/* Le ricompense contano nel costo — valgono quello che valevano
                    quando sono arrivate — ma non le hai pagate tu: va detto. */}
                {p.regalato >= 0.01 && (
                  <div className="mt-0.5 text-[11.5px] leading-snug text-muted">
                    (di cui {fmtEur(p.regalato)} regalati dalle ricompense)
                  </div>
                )}
              </div>
              <div className="px-5 py-3.5">
                <div className="text-[12px] font-semibold uppercase tracking-wide text-muted">
                  {p.unrealized >= 0 ? "Ci stai guadagnando" : "Ci stai perdendo"}
                </div>
                <div
                  className={`tabular mt-0.5 text-[18px] font-bold ${
                    p.unrealized >= 0 ? "up" : "down"
                  }`}
                >
                  {fmtEur(Math.abs(p.unrealized))}{" "}
                  <span className="text-[14px]">({fmtPct(p.unrealizedPct, 1)})</span>
                </div>
              </div>
            </div>

            <p className="border-t px-5 py-2.5 text-[12.5px] leading-relaxed text-muted">
              Quello che possiedi adesso è costato <strong>{fmtEur(p.invested)}</strong>
              {p.regalato >= 0.01 && (
                <>
                  {" "}
                  — di cui <strong>{fmtEur(p.invested - p.regalato)}</strong> di tasca tua e{" "}
                  {fmtEur(p.regalato)} ricevuti in regalo —
                </>
              )}{" "}
              e oggi vale <strong>{fmtEur(p.marketValue)}</strong>. La differenza è ancora solo sulla
              carta: diventa {p.unrealized >= 0 ? "un guadagno vero" : "una perdita vera"} solo
              quando vendi.
            </p>
            {p.degraded && (
              <p className="border-t px-5 py-2 text-[12px] leading-relaxed text-muted">
                {p.unpriced > 0
                  ? `${p.unpriced === 1 ? "Un titolo non ha" : `${p.unpriced} titoli non hanno`} un prezzo disponibile: ${
                      p.unpriced === 1 ? "non è compreso" : "non sono compresi"
                    } nel valore e nel guadagno qui sopra.`
                  : "Alcuni prezzi non si sono aggiornati: mostro l'ultimo valore conosciuto."}
              </p>
            )}
          </section>

          {/* La strada, non solo il punto d'arrivo: «oggi −128 €» vuol dire una
              cosa se un mese fa eri a −500 e un'altra se eri a +1.400. */}
          {andamento && (
            <section className="card p-4">
              <SectionTitle>Quanto stai guadagnando, giorno per giorno</SectionTitle>
              <div className="mb-3 grid grid-cols-2 gap-x-4 gap-y-2.5 md:grid-cols-4">
                {[
                  ["Oggi", andamento.oggi],
                  ["Un mese fa", andamento.unMeseFa],
                  ["Il punto più alto", andamento.massimo],
                  ["Il punto più basso", andamento.minimo],
                ].map(([etichetta, punto]) =>
                  punto && typeof punto === "object" ? (
                    <div key={String(etichetta)}>
                      <div className="text-[11.5px] font-semibold uppercase tracking-wide text-muted">
                        {String(etichetta)}
                      </div>
                      <div
                        className={`tabular text-[16px] font-bold ${punto.v >= 0 ? "up" : "down"}`}
                      >
                        {punto.v >= 0 ? "+" : "−"}
                        {fmtEur(Math.abs(punto.v))}
                      </div>
                      <div className="text-[11.5px] text-muted">
                        {new Date(punto.t).toLocaleDateString("it-IT", {
                          day: "numeric",
                          month: "long",
                        })}
                      </div>
                    </div>
                  ) : null,
                )}
              </div>
              <GuadagnoChart punti={puntiAndamento} />
              <p className="mt-2 text-[12px] leading-relaxed text-muted">
                È la differenza fra quanto valevano i tuoi titoli quel giorno e quanto ti erano
                costati. Comprarne altri non la sposta — sale il costo e sale il valore — la
                spostano solo i prezzi.
              </p>
            </section>
          )}

          {/* Come è diviso il portafoglio */}
          {gruppi.length > 0 && (
            <section className="card p-4">
              <SectionTitle>Come è diviso</SectionTitle>

              {/* Barra proporzionale: si legge a colpo d'occhio */}
              <div className="mb-3 flex h-3 overflow-hidden rounded-full bg-surface-2">
                {gruppi.map((g) => (
                  <div
                    key={g.chiave}
                    style={{ width: `${g.quota}%`, background: g.colore }}
                    title={`${g.nome} ${Math.round(g.quota)}%`}
                  />
                ))}
              </div>

              {/* Due righe per gruppo: sta comodo anche su uno schermo stretto. */}
              <ul className="space-y-3">
                {gruppi.map((g) => (
                  <li key={g.chiave}>
                    <div className="flex items-baseline gap-2">
                      <span
                        className="h-2.5 w-2.5 shrink-0 translate-y-[-1px] rounded-full"
                        style={{ background: g.colore }}
                        aria-hidden
                      />
                      <span className="flex-1 truncate text-[14.5px] font-semibold">{g.nome}</span>
                      <span className="tabular shrink-0 text-[15px] font-bold">
                        {Math.round(g.quota)}%
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-baseline justify-between gap-2 pl-[18px]">
                      <span className="truncate text-[12px] text-muted">
                        {g.titoli} {g.titoli === 1 ? "titolo" : "titoli"} · investiti{" "}
                        {fmtEur(g.investito)}
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="tabular text-[14px] font-bold">{fmtEur(g.valore)}</span>
                        <span
                          className={`tabular ml-2 text-[12.5px] font-semibold ${
                            g.guadagno >= 0 ? "up" : "down"
                          }`}
                        >
                          {fmtPct(g.guadagnoPct, 1)}
                        </span>
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* Posizioni aperte, raggruppate per tipo */}
          {aperte.length === 0 ? (
            <section>
              <SectionTitle>Le tue posizioni</SectionTitle>
              <div className="card">
                <Empty
                  icon="🧮"
                  title="Nessuna posizione aperta"
                  hint="Registra un acquisto per iniziare a seguire il valore."
                />
              </div>
            </section>
          ) : (
            gruppi.map((g) => (
              <section key={g.chiave}>
                <SectionTitle
                  action={
                    <span className="tabular text-[13px] font-semibold text-muted">
                      {fmtEur(g.valore)}
                    </span>
                  }
                >
                  <span className="flex items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ background: g.colore }}
                      aria-hidden
                    />
                    {g.nome}
                  </span>
                </SectionTitle>
                <ul className="card divide-y overflow-hidden">
                  {g.holdings.map((h) => (
                    <li key={h.asset.id}>
                      <Link
                        href={`/investimenti/${h.asset.id}`}
                        className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-surface-2"
                      >
                        {/* Titolo */}
                        <span className="min-w-0 flex-1">
                          <span className="flex items-baseline gap-1.5">
                            <span className="whitespace-nowrap text-[15px] font-bold">
                              {h.asset.symbol}
                            </span>
                            <span className="truncate text-[12.5px] text-muted">
                              {h.asset.name}
                            </span>
                          </span>
                          <span className="block truncate text-[12.5px] text-muted">
                            {fmtQty(h.quantity)} · carico {fmtPrice(h.avgCost)}
                          </span>
                        </span>

                        {/* Prezzo attuale (solo su schermi larghi) */}
                        <span className="hidden w-28 shrink-0 text-right lg:block">
                          <span className="tabular block text-[14px] font-semibold">
                            {h.quote ? fmtPrice(h.quote.priceEur) : "—"}
                          </span>
                          {h.quote?.change24 != null && (
                            <span
                              className={`tabular block text-[12px] font-semibold ${
                                h.quote.change24 >= 0 ? "up" : "down"
                              }`}
                            >
                              {fmtPct(h.quote.change24, 1)}
                            </span>
                          )}
                        </span>

                        {/* Valore e guadagno */}
                        <span className="w-[124px] shrink-0 text-right">
                          <span className="tabular block text-[15px] font-bold">
                            {h.quote ? fmtEur(h.marketValue) : "—"}
                          </span>
                          {h.quote ? (
                            <span
                              className={`tabular block text-[12.5px] font-semibold ${
                                h.unrealized >= 0 ? "up" : "down"
                              }`}
                            >
                              {fmtEur(h.unrealized, { sign: true })} ({fmtPct(h.unrealizedPct, 1)})
                            </span>
                          ) : (
                            <span className="block text-[12px] text-muted">
                              prezzo non disponibile
                            </span>
                          )}
                        </span>

                        <IconChevron className="hidden h-4 w-4 shrink-0 text-muted sm:block" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ))
          )}

          {/* Il wallet letto dalla blockchain: verifica, non fonte dei conti. */}
          <Suspense
            fallback={
              <div className="card px-4 py-6 text-center text-[13px] text-muted">
                Leggo la blockchain…
              </div>
            }
          >
            <SezioneWallet prezzoBtc={prezzoBtc} registrati={btcRegistrati} />
          </Suspense>

          {/* Crypto uscite dal portafoglio: qui solo il fatto, i conti sono in Fisco,
              che usa il criterio del fisco (LIFO) e non il prezzo medio. */}
          {cedute.quantita > 0 && (
            <section className="card p-4">
              <h2 className="mb-1 text-[15px] font-bold">Cosa è uscito dal portafoglio</h2>
              <p className="text-[13px] leading-relaxed text-muted">
                Nel tempo hai speso o venduto crypto per un controvalore di{" "}
                <strong>{fmtEur(cedute.controvalore)}</strong> in {cedute.operazioni}{" "}
                {cedute.operazioni === 1 ? "operazione" : "operazioni"}. Non compaiono più qui
                sopra, perché non le possiedi più.
              </p>
              <Link href="/fisco" className="btn btn-ghost mt-3">
                Vedi il conto delle plusvalenze
              </Link>
            </section>
          )}

          {/* Posizioni chiuse */}
          {chiuse.length > 0 && (
            <section>
              <SectionTitle>Titoli senza posizioni aperte</SectionTitle>
              <ul className="card divide-y overflow-hidden">
                {chiuse.map((h) => (
                  <li key={h.asset.id}>
                    <Link
                      href={`/investimenti/${h.asset.id}`}
                      className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-surface-2"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-bold">
                          {h.asset.symbol}
                        </span>
                        <span className="block truncate text-[12.5px] text-muted">
                          {h.asset.name}
                        </span>
                      </span>
                      <span className="text-right">
                        <span className="block text-[12px] text-muted">Risultato</span>
                        <span
                          className={`tabular block text-[14px] font-bold ${
                            h.realized > 0 ? "up" : h.realized < 0 ? "down" : ""
                          }`}
                        >
                          {h.trades > 0 ? fmtEur(h.realized, { sign: true }) : "—"}
                        </span>
                      </span>
                      <IconChevron className="h-4 w-4 shrink-0 text-muted" />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      {/*
        Fuori dal ramo qui sopra di proposito: il fondo emergenze serve anche —
        anzi soprattutto — a chi non ha ancora investito niente.
      */}
      {!dorme("allocazione") && (
        <Allocazione
          posizioni={posizioni}
          liquiditaCents={soldi.liquiditaCents - soldi.esclusiCents}
          spesaMediaCents={soldi.spesaMediaCents}
          mesiUsati={soldi.mesiUsati}
          piano={soldi.piano}
          bersaglio={bersaglio}
        />
      )}
    </div>
  );
}

/* --------------------------------------------------------- wallet bitcoin */

/**
 * Sta in un componente a parte perché interroga la blockchain: se la rete è
 * lenta, il resto della pagina è già lì.
 */
async function SezioneWallet({
  prezzoBtc,
  registrati,
}: {
  prezzoBtc: number | null;
  registrati: number;
}) {
  const saldi = await saldiWallet();
  // I bitcoin comprati su Kraken e non ancora spostati stanno lì, non sulla
  // blockchain dei tuoi indirizzi: senza contarli, ogni acquisto su Kraken
  // farebbe gridare il riquadro a un indirizzo mancante che non manca.
  const suKraken = statoKraken().saldi?.btc ?? 0;
  if (saldi.length === 0) {
    return (
      <WalletBitcoin
        wallets={[]}
        prezzoBtc={prezzoBtc}
        registrati={registrati}
        suExchange={suKraken}
        movimentiRegistrati={[]}
      />
    );
  }

  const conMovimenti = await Promise.all(
    saldi.map(async (w) => ({
      ...w,
      movimenti: w.btc === null ? [] : await movimentiWallet(w.address, 10).catch(() => []),
    })),
  );

  // Le operazioni BTC già inserite, per capire quali movimenti della catena
  // sono nuovi. `escluso_fisco` non c'entra: qui conta solo la quantità.
  const movimentiRegistrati = all<{ data: string; btc: number }>(
    `SELECT t.date AS data, (CASE WHEN t.side = 'buy' THEN t.quantity ELSE -t.quantity END) AS btc
       FROM trades t JOIN assets a ON a.id = t.asset_id
      WHERE a.provider_id = 'bitcoin'`,
  );

  return (
    <WalletBitcoin
      wallets={conMovimenti}
      prezzoBtc={prezzoBtc}
      registrati={registrati}
      suExchange={suKraken}
      movimentiRegistrati={movimentiRegistrati}
    />
  );
}
