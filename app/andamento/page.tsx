import Link from "next/link";
import { daMostrare } from "@/lib/accoppiate";
import { confronto, doveVanno, fermi, risparmio, senzaCategoria } from "@/lib/andamento";
import { proteggi } from "@/lib/blocco";
import { fmtCents, fmtEur, monthLabel } from "@/lib/money";
import { getPortfolio } from "@/lib/portfolio";
import { applicaRicorrenze } from "@/lib/ricorrenze";
import { Empty, SectionTitle } from "@/components/ui";
import { IconChevron } from "@/components/icons";

export const dynamic = "force-dynamic";

/**
 * Quello che i tuoi dati dicono, senza consigliarti niente.
 *
 * Su cosa comprare serve un consulente iscritto all'albo: qui si misura
 * soltanto quello che hai già fatto. È il motivo per cui questa pagina esiste —
 * prima di chiedersi come far rendere di più i soldi conviene sapere quanti ne
 * entrano, quanti ne escono, quanti stanno fermi e come è andata finora.
 */
export default async function Andamento() {
  await proteggi();
  applicaRicorrenze();

  const p = await getPortfolio();
  const r = risparmio();
  const f = fermi(Math.round(p.marketValue * 100));
  const { voci, mesi } = doveVanno();
  const c = confronto(f.liquiditaCents, r.allAnno);
  const scoperte = senzaCategoria();

  const aperte = p.holdings.filter((h) => h.quantity > 0);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[26px] font-bold tracking-tight">Come vanno i tuoi soldi</h1>
        <p className="text-[13.5px] text-muted">
          Misure sui tuoi dati, non consigli: su cosa comprare serve un consulente abilitato
        </p>
      </div>

      {r.mesi.length === 0 ? (
        <div className="card">
          <Empty
            icon="📏"
            title="Non c'è ancora un mese chiuso"
            hint="Questa pagina guarda i mesi già finiti: il mese in corso è a metà e direbbe cose sbagliate."
          />
        </div>
      ) : (
        <>
          {/* ------------------------------------------------ quanto resta */}
          <section className="card overflow-hidden">
            <div className="bg-gradient-to-br from-[#0f766e] to-[#1d4ed8] px-5 py-6 text-white">
              <div className="text-[12px] font-semibold uppercase tracking-wide opacity-80">
                Quello che metti via, ogni mese
              </div>
              <div className="tabular mt-1 text-[34px] font-bold leading-none">
                {fmtCents(r.risparmioMedio)}
              </div>
              <p className="mt-2 max-w-lg text-[12.5px] leading-relaxed opacity-90">
                Media su {r.mesi.length} {r.mesi.length === 1 ? "mese chiuso" : "mesi chiusi"}:
                entrano {fmtCents(r.entrateMedie)}, ne escono {fmtCents(r.usciteMedie)}.
                {r.tassoPct !== null && (
                  <>
                    {" "}
                    Resta il <strong>{Math.round(r.tassoPct)}%</strong> di quello che entra.
                  </>
                )}
              </p>
            </div>

            <div className="grid grid-cols-3 divide-x">
              <Riquadro etichetta="Entrate" valore={`${fmtCents(r.entrateMedie)}`} nota="al mese" />
              <Riquadro etichetta="Uscite" valore={`${fmtCents(r.usciteMedie)}`} nota="al mese" />
              <Riquadro
                etichetta="In un anno"
                valore={fmtCents(r.allAnno)}
                nota="a questo ritmo"
              />
            </div>

            {r.provvisorio && (
              <p className="border-t bg-[color-mix(in_srgb,var(--down)_8%,transparent)] px-5 py-2.5 text-[12.5px] leading-relaxed">
                <strong>Ancora provvisorio.</strong> Con {r.mesi.length}{" "}
                {r.mesi.length === 1 ? "mese chiuso" : "mesi chiusi"} questa è una fotografia, non
                una media: serve qualche mese pieno perché voglia dire qualcosa.
              </p>
            )}
          </section>

          {/* ---------------------------------------------- mese per mese */}
          <section className="card p-4">
            <SectionTitle>Mese per mese</SectionTitle>
            <ul className="space-y-2">
              {[...r.mesi].reverse().map((m) => {
                const base = Math.max(m.entrate, m.uscite, 1);
                return (
                  <li key={m.ym}>
                    <div className="flex items-baseline justify-between gap-3 text-[13.5px]">
                      <span className="font-semibold first-letter:uppercase">
                        {monthLabel(m.ym)}
                      </span>
                      <span className={`tabular font-semibold ${m.risparmio >= 0 ? "up" : "down"}`}>
                        {fmtCents(m.risparmio, { sign: true })}
                      </span>
                    </div>
                    {/* Due barre sulla stessa scala: si vede a occhio quanto
                        dei soldi entrati è rimasto. */}
                    <div className="mt-1 space-y-0.5">
                      <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
                        <div
                          className="h-full rounded-full bg-[var(--up)]"
                          style={{ width: `${(m.entrate / base) * 100}%` }}
                        />
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
                        <div
                          className="h-full rounded-full bg-[var(--down)]"
                          style={{ width: `${(m.uscite / base) * 100}%` }}
                        />
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>

          {/* -------------------------------------------- dove vanno i soldi */}
          <section className="card overflow-hidden">
            <div className="border-b px-4 py-3">
              <h2 className="text-[15px] font-bold">Dove vanno, al netto</h2>
              <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted">
                Su {mesi} {mesi === 1 ? "mese chiuso" : "mesi chiusi"}. Le categorie abbinate
                contano la <strong>differenza</strong>, non il lordo: per i prestiti agli amici, quanto è
                uscito meno quanto è rientrato. Un numero negativo vuol dire che ci hai guadagnato.
              </p>
            </div>
            <ul className="divide-y">
              {daMostrare(voci).map((v) => (
                <li key={v.id ?? "none"} className="px-4 py-2.5">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 truncate text-[14px] font-semibold">
                      {v.icon} {v.nome}
                    </span>
                    <span className="tabular shrink-0 font-bold">{fmtCents(v.netto)}</span>
                  </div>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-[12px] text-muted">
                    <span>
                      {v.accoppiata
                        ? `${fmtCents(v.uscito)} usciti, ${fmtCents(v.rientrato)} rientrati da ${v.nomeOpposta}`
                        : `${v.movimenti} ${v.movimenti === 1 ? "movimento" : "movimenti"}`}
                    </span>
                    <span className="tabular shrink-0">
                      ~{fmtCents(Math.round((v.netto / mesi) * 12))} all&apos;anno
                    </span>
                  </div>
                </li>
              ))}
            </ul>
            {scoperte.n > 0 && (
              <p className="border-t px-4 py-2.5 text-[12px] leading-relaxed text-muted">
                {scoperte.n} {scoperte.n === 1 ? "movimento" : "movimenti"} senza categoria, per{" "}
                {fmtCents(scoperte.cents)}: finiscono in «Senza categoria» e sporcano il conto.
              </p>
            )}
          </section>

          {/* ------------------------------------------------ quanto sta fermo */}
          <section className="card p-4">
            <SectionTitle
              action={
                <Link
                  href="/investimenti"
                  className="flex items-center gap-0.5 text-[13px] font-semibold text-accent"
                >
                  Investimenti <IconChevron className="h-4 w-4" />
                </Link>
              }
            >
              Quanto sta fermo
            </SectionTitle>

            <div className="mb-3 flex h-3 overflow-hidden rounded-full bg-surface-2">
              <div
                className="bg-[#94a3b8]"
                style={{ width: `${f.quotaFermaPct}%` }}
                title="fermo sui conti"
              />
              <div className="bg-accent" style={{ width: `${100 - f.quotaFermaPct}%` }} title="investito" />
            </div>

            <ul className="space-y-1.5 text-[13.5px]">
              <Riga nome="Fermo sui conti" valore={fmtCents(f.liquiditaCents)} quota={f.quotaFermaPct} />
              <Riga
                nome="Investito, al valore di oggi"
                valore={fmtCents(f.investitoCents)}
                quota={100 - f.quotaFermaPct}
              />
              <li className="flex items-baseline justify-between gap-3 border-t pt-1.5 font-bold">
                <span>Totale</span>
                <span className="tabular">{fmtCents(f.totaleCents)}</span>
              </li>
            </ul>

            <p className="mt-3 text-[12.5px] leading-relaxed text-muted">
              Dove sta la leva, in ordine di grandezza: un punto di rendimento in più su tutta la
              liquidità farebbe <strong>{fmtCents(c.uno)}</strong> l&apos;anno, tre punti{" "}
              <strong>{fmtCents(c.tre)}</strong>. Quello che già metti da parte fa{" "}
              <strong>{fmtCents(c.risparmioAnnuo)}</strong>
              {c.volte !== null && c.volte > 1.5 && (
                <>
                  {" "}
                  — <strong>{Math.round(c.volte)} volte</strong> un ottimo tre per cento
                </>
              )}
              . Non è un consiglio su cosa fare: è solo l&apos;ordine in cui contano le cose.
            </p>
          </section>

          {/* ------------------------------------------- com'è andata finora */}
          <section className="card overflow-hidden">
            <div className="border-b px-4 py-3">
              <h2 className="text-[15px] font-bold">Com&apos;è andata, su quello che hai comprato</h2>
              <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted">
                Quanto hai messo, quanto vale oggi. Il guadagno sulla carta diventa vero solo
                quando vendi.
              </p>
            </div>
            {aperte.length === 0 ? (
              <p className="px-4 py-6 text-center text-[13px] text-muted">
                Non hai posizioni aperte.
              </p>
            ) : (
              <ul className="divide-y">
                {aperte.map((h) => (
                  <li key={h.asset.id} className="flex items-baseline justify-between gap-3 px-4 py-2.5">
                    <span className="min-w-0">
                      <span className="block truncate text-[14px] font-semibold">
                        {h.asset.symbol}
                      </span>
                      <span className="block text-[12px] text-muted">
                        messi {fmtEur(h.invested)}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="tabular block font-bold">{fmtEur(h.marketValue)}</span>
                      <span
                        className={`tabular block text-[12.5px] font-semibold ${
                          h.unrealized >= 0 ? "up" : "down"
                        }`}
                      >
                        {fmtEur(h.unrealized, { sign: true })}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <div className="space-y-1 border-t px-4 py-2.5 text-[12.5px] text-muted">
              <p>
                Sulla carta:{" "}
                <strong className={p.unrealized >= 0 ? "up" : "down"}>
                  {fmtEur(p.unrealized, { sign: true })}
                </strong>
                . Già realizzato con le vendite:{" "}
                <strong className={p.realized >= 0 ? "up" : "down"}>
                  {fmtEur(p.realized, { sign: true })}
                </strong>
                .
              </p>
            </div>
          </section>

          <p className="px-1 pb-2 text-[12.5px] leading-relaxed text-muted">
            Questa pagina misura e basta. Non dice cosa comprare, non propone percentuali e non
            prevede niente: per quello serve un consulente finanziario iscritto all&apos;albo,
            pagato da te.
          </p>
        </>
      )}
    </div>
  );
}

function Riquadro({ etichetta, valore, nota }: { etichetta: string; valore: string; nota?: string }) {
  return (
    <div className="min-w-0 px-3 py-3 sm:px-5">
      <div className="text-[11.5px] font-semibold uppercase tracking-wide text-muted">
        {etichetta}
      </div>
      <div className="tabular mt-0.5 text-[16px] font-bold">{valore}</div>
      {nota && <div className="text-[11.5px] leading-tight text-muted">{nota}</div>}
    </div>
  );
}

function Riga({ nome, valore, quota }: { nome: string; valore: string; quota: number }) {
  return (
    <li className="flex items-baseline justify-between gap-3">
      <span className="text-muted">{nome}</span>
      <span className="shrink-0">
        <span className="tabular font-semibold">{valore}</span>
        <span className="tabular ml-2 text-[12px] text-muted">{Math.round(quota)}%</span>
      </span>
    </li>
  );
}
