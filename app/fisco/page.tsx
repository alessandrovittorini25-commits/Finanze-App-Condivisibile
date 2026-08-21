import Link from "next/link";
import { proteggi } from "@/lib/blocco";
import { fmtDate, fmtEur, fmtPrice, fmtQty } from "@/lib/money";
import { calcolaFisco } from "@/lib/fisco";
import { SectionTitle } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function Fisco({
  searchParams,
}: {
  searchParams: Promise<{ anno?: string }>;
}) {
  await proteggi();

  const sp = await searchParams;
  const annoScelto = Number(sp.anno) || new Date().getFullYear();
  const r = await calcolaFisco(annoScelto);
  const anni = r.anniDisponibili.length ? r.anniDisponibili : [annoScelto];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[26px] font-bold tracking-tight">Fisco</h1>
        <p className="text-[13.5px] text-muted">
          I conti delle tue cripto per la dichiarazione dei redditi.
        </p>
      </div>

      {/* Anno d'imposta */}
      <div className="flex flex-wrap gap-1.5">
        {anni.map((a) => (
          <Link
            key={a}
            href={`/fisco?anno=${a}`}
            className="chip"
            data-active={a === r.anno}
            scroll={false}
          >
            {a}
          </Link>
        ))}
      </div>

      {/* Riepilogo */}
      <section className="card overflow-hidden">
        <div className="bg-gradient-to-br from-[#7c3aed] to-[#9333ea] px-5 py-6 text-white">
          <div className="text-[12px] font-semibold uppercase tracking-wide opacity-80">
            Plusvalenza netta {r.anno}
          </div>
          <div className="tabular mt-1 text-[34px] font-bold leading-none">
            {fmtEur(r.saldoNetto, { sign: true })}
          </div>
          <div className="mt-2 inline-flex rounded-full bg-white/15 px-2.5 py-1 text-[12.5px] font-semibold">
            {r.saldoNetto > 0
              ? `Imposta stimata al ${r.aliquota}%: ${fmtEur(r.impostaStimata)}`
              : "Nessuna imposta: il saldo dell'anno non è positivo"}
          </div>
        </div>
        <div className="grid grid-cols-2 divide-x md:grid-cols-3">
          <Cella titolo="Plusvalenze" valore={fmtEur(r.plusvalenzeLorde)} tono="up" />
          <Cella titolo="Minusvalenze" valore={fmtEur(r.minusvalenze)} tono="down" />
          <Cella
            titolo="Cessioni nell'anno"
            valore={String(r.cessioni.length)}
            className="col-span-2 border-t md:col-span-1 md:border-t-0"
          />
        </div>
      </section>

      {/* Quando scattano le tasse: è la domanda che si fanno tutti */}
      <section className="card p-4">
        <h2 className="text-[15px] font-bold">Quando si pagano le tasse</h2>
        <p className="mt-1.5 text-[13px] leading-relaxed text-muted">
          Non si paga su quello che possiedi, per quanto sia salito di valore. Si paga solo su
          quello che <strong>esce</strong> dal portafoglio, e solo sulla differenza fra quanto vale
          nel momento in cui esce e quanto ti era costato.
        </p>

        <div className="mt-3 grid gap-3 md:grid-cols-2">
          <div className="rounded-xl bg-[color-mix(in_srgb,var(--down)_10%,transparent)] p-3">
            <div className="text-[13px] font-bold down">Fa scattare le tasse</div>
            <ul className="mt-1.5 space-y-1 text-[12.5px] leading-relaxed text-muted">
              <li>• Vendere crypto in cambio di euro</li>
              <li>
                • <strong>Pagare qualcosa in crypto</strong> — per il fisco è come venderle
              </li>
              <li>• Comprare un NFT usando crypto</li>
            </ul>
          </div>
          <div className="rounded-xl bg-[color-mix(in_srgb,var(--up)_10%,transparent)] p-3">
            <div className="text-[13px] font-bold up">Non fa scattare le tasse</div>
            <ul className="mt-1.5 space-y-1 text-[12.5px] leading-relaxed text-muted">
              <li>• Tenerle ferme, anche se raddoppiano di valore</li>
              <li>• Spostarle fra portafogli o exchange tuoi</li>
              <li>
                • <strong>Regalarle</strong> — chi dona non incassa niente
              </li>
              <li>• Scambiare crypto con altre crypto simili (bitcoin ↔ ether)</li>
            </ul>
          </div>
        </div>

        <p className="mt-3 text-[12.5px] leading-relaxed text-muted">
          È per questo che qui sopra compaiono i pagamenti fatti dal wallet: non li hai «venduti»,
          ma li hai usati per comprare qualcosa, e per l&apos;Agenzia delle Entrate è la stessa
          cosa. Tutto il resto di quello che possiedi non è tassato finché resta dov&apos;è.
        </p>
      </section>

      {/* Avvertenza: è il punto più importante della pagina */}
      <section className="card border-l-4 border-l-[var(--accent)] p-4">
        <h2 className="text-[15px] font-bold">Come sono calcolati questi numeri</h2>
        <div className="mt-2 space-y-2 text-[13px] leading-relaxed text-muted">
          <p>
            Con il metodo <strong>LIFO</strong>: si considerano cedute per prime le cripto comprate
            più di recente, come prevede l&apos;art. 67 co. 1-bis del TUIR per il{" "}
            <strong>regime dichiarativo</strong>, quello di chi tiene le cripto su exchange esteri o
            in autocustodia. È un criterio diverso dal prezzo medio di carico che vedi in
            Investimenti: quello misura l&apos;andamento del tuo investimento, questo serve al fisco.
          </p>
          <p>
            Gli spostamenti fra portafogli tuoi non sono cessioni e non compaiono qui.{" "}
            <strong>Azioni ed ETF sono esclusi</strong>: comprati con un broker italiano sono in
            regime amministrato, se ne occupa la banca.
          </p>
          <p className="font-semibold text-ink">
            Questa pagina mette in ordine i tuoi dati, non sostituisce un commercialista. Portagli
            questo riepilogo e i file originali: i conti sono verificabili riga per riga.
          </p>
        </div>
      </section>

      {/* Punti da verificare */}
      {r.daControllare.length > 0 && (
        <section className="card border-l-4 border-l-[var(--down)] p-4">
          <h2 className="text-[15px] font-bold">Da far controllare</h2>
          <ul className="mt-2 space-y-1.5 text-[13px] leading-relaxed text-muted">
            {r.daControllare.map((d, i) => (
              <li key={i}>• {d}</li>
            ))}
          </ul>
        </section>
      )}

      {/* Cessioni */}
      <section>
        <SectionTitle
          action={
            r.cessioni.length > 0 ? (
              <a
                href={`/api/fisco-csv?anno=${r.anno}`}
                download
                className="text-[13px] font-semibold text-accent"
              >
                Scarica CSV
              </a>
            ) : undefined
          }
        >
          Cosa hai venduto o speso nel {r.anno} · quadro RT
        </SectionTitle>

        {r.cessioni.length === 0 ? (
          <div className="card px-4 py-8 text-center text-[13.5px] text-muted">
            Nel {r.anno} non è uscito nulla dal portafoglio: niente da dichiarare nel quadro RT.
          </div>
        ) : (
          <ul className="card divide-y overflow-hidden">
            {r.cessioni.map((c, i) => (
              <li key={i} className="px-4 py-3">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <span className="text-[14.5px] font-semibold">
                    {fmtDate(c.data, true)} · {c.simbolo}
                  </span>
                  <span
                    className={`tabular text-[15px] font-bold ${
                      c.plusvalenza >= 0 ? "up" : "down"
                    }`}
                  >
                    {fmtEur(c.plusvalenza, { sign: true })}
                  </span>
                </div>
                <div className="tabular mt-0.5 text-[12.5px] text-muted">
                  {fmtQty(c.quantita)} {c.simbolo} · incassato {fmtEur(c.corrispettivo)} · costo{" "}
                  {fmtEur(c.costo)}
                  {c.motivo && ` · ${c.motivo}`}
                </div>
                {/* Il dettaglio LIFO: quali lotti sono stati consumati */}
                <details className="mt-1.5">
                  <summary className="cursor-pointer text-[12px] font-semibold text-accent">
                    Da quali acquisti provengono
                  </summary>
                  <ul className="mt-1 space-y-0.5 pl-3 text-[12px] text-muted">
                    {c.lotti.map((l, j) => (
                      <li key={j} className="tabular">
                        {fmtQty(l.quantita)} comprati il {fmtDate(l.dataAcquisto, true)} a{" "}
                        {fmtPrice(l.costoUnitario)}
                      </li>
                    ))}
                    {c.lotti.length === 0 && <li>Nessun lotto: acquisti non registrati.</li>}
                  </ul>
                </details>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Giacenze per il quadro RW */}
      <section>
        <SectionTitle>Giacenze a fine {r.anno} · quadro RW</SectionTitle>
        <ul className="card divide-y overflow-hidden">
          {r.giacenze.map((g) => (
            <li key={g.simbolo} className="flex items-center gap-3 px-4 py-3">
              <span className="min-w-0 flex-1">
                <span className="block text-[14.5px] font-semibold">{g.simbolo}</span>
                <span className="tabular block text-[12.5px] text-muted">
                  {fmtQty(g.quantita)} · {g.prezzoFine ? fmtPrice(g.prezzoFine) : "prezzo non disponibile"}
                </span>
              </span>
              <span className="tabular shrink-0 text-[15px] font-bold">
                {g.valoreFine !== null ? fmtEur(g.valoreFine) : "—"}
              </span>
            </li>
          ))}
          {r.giacenze.length === 0 && (
            <li className="px-4 py-8 text-center text-[13.5px] text-muted">
              Nessuna cripto in giacenza a fine anno.
            </li>
          )}
          {r.giacenze.length > 0 && (
            <li className="flex items-center justify-between bg-surface-2 px-4 py-2.5">
              <span className="text-[13px] font-semibold text-muted">Totale</span>
              <span className="tabular text-[15px] font-bold">{fmtEur(r.valoreFineAnno)}</span>
            </li>
          )}
        </ul>
        <p className="mt-2 px-1 text-[12.5px] leading-relaxed text-muted">
          Le cripto vanno indicate nel quadro RW anche quando non hai venduto nulla: il quadro serve
          al monitoraggio, e sono considerate detenute all&apos;estero a prescindere da dove le
          tieni. Su questo valore si paga anche l&apos;imposta di bollo del 2‰
          {r.valoreFineAnno > 0 && `, che su ${fmtEur(r.valoreFineAnno)} fa circa ${fmtEur(r.valoreFineAnno * 0.002)}`}
          . Ricordati di elencare <strong>tutti</strong> i portafogli, exchange compresi.
        </p>
      </section>

      {/* Movimenti esclusi */}
      {r.escluse.length > 0 && (
        <section>
          <SectionTitle>Uscite non tassabili {r.anno}</SectionTitle>
          <ul className="card divide-y overflow-hidden">
            {r.escluse.map((e, i) => (
              <li key={i} className="flex items-center gap-3 px-4 py-2.5 text-[13px]">
                <span className="w-24 shrink-0 text-muted">{fmtDate(e.data, true)}</span>
                <span className="tabular w-32 shrink-0">
                  {fmtQty(e.quantita)} {e.simbolo}
                </span>
                <span className="truncate text-muted">{e.motivo}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 px-1 text-[12.5px] leading-relaxed text-muted">
            Uscite che non sono cessioni <em>a titolo oneroso</em>, quindi non generano plusvalenza:
            spostamenti fra portafogli tuoi, le commissioni di rete che ti costano, e i regali —
            chi dona non incassa nulla, e il costo d&apos;acquisto passa a chi riceve. Restano
            elencate qui apposta, perché il commercialista possa vederle e confermare.
          </p>
        </section>
      )}
    </div>
  );
}

function Cella({
  titolo,
  valore,
  tono,
  className = "",
}: {
  titolo: string;
  valore: string;
  tono?: "up" | "down";
  className?: string;
}) {
  return (
    <div className={`px-5 py-3.5 ${className}`}>
      <div className="text-[12px] font-semibold uppercase tracking-wide text-muted">{titolo}</div>
      <div className={`tabular mt-0.5 text-[18px] font-bold ${tono ?? ""}`}>{valore}</div>
    </div>
  );
}
