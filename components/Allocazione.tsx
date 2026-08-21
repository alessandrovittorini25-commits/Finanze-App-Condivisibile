"use client";

import { useState, useTransition } from "react";
import { salvaAllocazione } from "@/lib/actions";
import {
  CLASSI,
  type Bersaglio,
  calcolaFondo,
  calcolaRiparto,
  normalizzaBersaglio,
  type Posizioni,
} from "@/lib/allocazione";
import type { Modo } from "@/lib/allocazione";
import { descriviMesi, type Piano } from "@/lib/obbligazioni";
import { fmtCents, parseAmount, toCents } from "@/lib/money";
import { Field, FormError, SectionTitle } from "./ui";

/**
 * Fondo emergenze e riparto del portafoglio.
 *
 * **Le percentuali le decidi tu**: qui non c'è nessuna divisione consigliata e
 * non ce ne dev'essere mai una. L'app fa i conti su quello che scrivi — quanto
 * manca a ogni fetta, quanto comprare questo mese, fra quanti mesi ci arrivi —
 * e i numeri si rifanno mentre scrivi, così vedi subito l'effetto di ogni
 * modifica. Il pulsante serve solo a ritrovarli la prossima volta.
 */
export default function Allocazione({
  posizioni,
  liquiditaCents,
  spesaMediaCents,
  mesiUsati,
  piano,
  bersaglio,
}: {
  posizioni: Posizioni;
  liquiditaCents: number;
  spesaMediaCents: number;
  mesiUsati: number;
  piano: Piano;
  bersaglio: Bersaglio;
}) {
  const [quote, setQuote] = useState<Record<string, string>>({
    azioni: numero(bersaglio.quote.azioni),
    obbligazioni: numero(bersaglio.quote.obbligazioni),
    crypto: numero(bersaglio.quote.crypto),
  });
  const [versamentoTxt, setVersamentoTxt] = useState(
    bersaglio.versamentoCents > 0 ? euro(bersaglio.versamentoCents) : "",
  );
  const [mesiFondo, setMesiFondo] = useState(String(piano.mesiCuscinetto));
  const [modo, setModo] = useState<Modo>(bersaglio.modo);

  const [salvato, setSalvato] = useState(true);
  const [errore, setErrore] = useState<string | null>(null);
  const [pending, start] = useTransition();

  // Sono moltiplicazioni e sottrazioni: si rifanno a ogni tasto, senza memoria.
  const mesi = Number(mesiFondo);
  const fondo = calcolaFondo(liquiditaCents, spesaMediaCents, mesiUsati, {
    ...piano,
    mesiCuscinetto: Number.isFinite(mesi) && mesi > 0 ? mesi : piano.mesiCuscinetto,
  });

  const bersaglioLocale = normalizzaBersaglio({
    quote: {
      azioni: percentualeScritta(quote.azioni),
      obbligazioni: percentualeScritta(quote.obbligazioni),
      crypto: percentualeScritta(quote.crypto),
    },
    versamentoCents: toCents(percentualeScritta(versamentoTxt)),
    modo,
  });
  const riparto = calcolaRiparto(posizioni, fondo.investibileCents, bersaglioLocale);

  const sommaStorta = riparto.sommaQuote > 0 && Math.abs(riparto.sommaQuote - 100) > 0.05;
  const daComprare = riparto.fette.filter((f) => f.comprareCents > 0);

  function cambiaQuota(classe: string, valore: string) {
    setQuote((q) => ({ ...q, [classe]: valore }));
    setSalvato(false);
  }

  function salva() {
    setErrore(null);
    const fd = new FormData();
    for (const c of CLASSI) fd.set(c, String(percentualeScritta(quote[c])));
    fd.set("versamento", versamentoTxt);
    fd.set("mesi_fondo", mesiFondo);
    fd.set("modo", modo);
    start(async () => {
      const res = await salvaAllocazione(fd);
      if (!res.ok) {
        setErrore(res.error ?? "Non sono riuscito a salvare.");
        return;
      }
      setSalvato(true);
    });
  }

  return (
    <div className="space-y-5">
      {/* ------------------------------------------------------ fondo emergenze */}
      <section className="card overflow-hidden">
        <div className="bg-gradient-to-br from-[#047857] to-[#0e7490] px-5 py-6 text-white">
          <div className="text-[12px] font-semibold uppercase tracking-wide opacity-80">
            Fondo emergenze
          </div>
          <div className="tabular mt-1 text-[34px] font-bold leading-none">
            {fondo.obiettivoCents > 0 ? fmtCents(fondo.obiettivoCents) : "—"}
          </div>
          <p className="mt-2 max-w-lg text-[12.5px] leading-relaxed opacity-90">
            {fondo.obiettivoCents > 0 ? (
              <>
                {maiuscola(fondo.regola)}
                {piano.cuscinettoCents === null && `, a ${fmtCents(fondo.spesaMediaCents)} al mese`}.
                Questi soldi restano sul conto: non entrano nel riparto qui sotto.
              </>
            ) : (
              <>
                Non ho ancora spese registrate, quindi non posso dirti quanto ti serve: il fondo si
                misura in mesi di spesa vera, non a occhio.
              </>
            )}
          </p>

          {fondo.obiettivoCents > 0 && (
            <div className="mt-4">
              <div
                className="h-2 overflow-hidden rounded-full bg-white/25"
                role="img"
                aria-label={`Fondo coperto al ${Math.round(fondo.coperturaPct)}%`}
              >
                <div
                  className="h-full rounded-full bg-white transition-[width]"
                  style={{ width: `${Math.max(2, fondo.coperturaPct)}%` }}
                />
              </div>
              <div className="mt-1.5 text-[12px] font-semibold opacity-90">
                {fondo.mancaCents > 0
                  ? `Coperto al ${Math.round(fondo.coperturaPct)}% — mancano ${fmtCents(fondo.mancaCents)}`
                  : "Coperto per intero"}
              </div>
            </div>
          )}
        </div>

        <div className="grid grid-cols-3 divide-x">
          <Riquadro etichetta="Liquidità" valore={fmtCents(fondo.liquiditaCents)} />
          <Riquadro
            etichetta="Spesa media"
            valore={fondo.spesaMediaCents > 0 ? fmtCents(fondo.spesaMediaCents) : "—"}
            nota={
              mesiUsati > 0
                ? `al mese, su ${mesiUsati} ${mesiUsati === 1 ? "mese" : "mesi"}`
                : "al mese"
            }
          />
          <Riquadro
            etichetta="Copre"
            valore={fondo.mesiCoperti !== null ? mesiCorti(fondo.mesiCoperti) : "—"}
            nota="di spese"
          />
        </div>

        {fondo.provvisorio && (
          <p className="border-t bg-[color-mix(in_srgb,var(--down)_8%,transparent)] px-5 py-2.5 text-[12.5px] leading-relaxed">
            <strong>Numero ancora provvisorio.</strong>{" "}
            {mesiUsati === 0
              ? "Non c'è nemmeno un mese chiuso da cui calcolare la media."
              : `La media poggia su ${mesiUsati} ${mesiUsati === 1 ? "mese" : "mesi"} soltanto.`}{" "}
            Serve qualche mese pieno di movimenti perché diventi affidabile: fino ad allora tutto
            quello che sta sotto è una stima.
          </p>
        )}
      </section>

      {/* ------------------------------------------------------------ le quote */}
      <section className="card p-4">
        <SectionTitle
          action={
            <button
              onClick={salva}
              disabled={pending || salvato}
              className="btn btn-primary px-3 py-1.5 text-[13px]"
            >
              {pending ? "..." : salvato ? "Salvato" : "Salva"}
            </button>
          }
        >
          Come vuoi dividerlo
        </SectionTitle>

        {/*
          Le due domande sono diverse e la risposta giusta dipende da cosa vuoi
          sapere. Invece di farlo decidere in astratto, si cambia interruttore e
          si guarda cosa dice: sotto i numeri si rifanno all'istante.
        */}
        <div className="mb-3 flex rounded-lg border p-0.5" role="group" aria-label="A cosa applicare le percentuali">
          {(
            [
              ["mese", "Sui soldi del mese"],
              ["tutto", "Su tutto quello che ho"],
            ] as const
          ).map(([v, testo]) => (
            <button
              key={v}
              onClick={() => {
                setModo(v);
                setSalvato(false);
              }}
              aria-pressed={modo === v}
              className={`flex-1 rounded-md px-3 py-1.5 text-[13px] font-semibold transition-colors ${
                modo === v ? "bg-accent text-white" : "text-muted hover:bg-surface-2 hover:text-ink"
              }`}
            >
              {testo}
            </button>
          ))}
        </div>

        <p className="mb-3 text-[12.5px] leading-relaxed text-muted">
          Le percentuali sono <strong>tue</strong>: l&apos;app non ne suggerisce nessuna, si limita
          a fare i conti su quelle che scrivi.{" "}
          {modo === "mese" ? (
            <>
              Qui dividono <strong>solo il versamento del mese</strong>: versi una cifra e ti dico
              come spartirla, senza tirare in ballo quello che hai già.
            </>
          ) : (
            <>
              Qui si applicano ai <strong>{fmtCents(riparto.baseCents)}</strong> da ripartire —
              quello che hai già investito più la liquidità libera oltre il fondo emergenze — e ti
              dico quanto manca a ogni fetta.
            </>
          )}
        </p>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {CLASSI.map((c) => (
            <Field key={c} label={etichetta(c)}>
              <div className="relative">
                <input
                  inputMode="decimal"
                  value={quote[c]}
                  onChange={(e) => cambiaQuota(c, e.target.value)}
                  placeholder="0"
                  aria-label={`Percentuale obiettivo per ${etichetta(c)}`}
                  className="input w-full pr-7"
                />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[13px] text-muted">
                  %
                </span>
              </div>
            </Field>
          ))}
          <Field label="Versamento" hint="al mese">
            <input
              inputMode="decimal"
              value={versamentoTxt}
              onChange={(e) => {
                setVersamentoTxt(e.target.value);
                setSalvato(false);
              }}
              placeholder="0,00"
              aria-label="Quanto versi ogni mese"
              className="input w-full"
            />
          </Field>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12.5px]">
          <span className={sommaStorta ? "font-semibold down" : "text-muted"}>
            Somma: {percento(riparto.sommaQuote, 1)}
            {sommaStorta && " — di solito si fa 100"}
          </span>
          <label className="flex items-center gap-2 text-muted">
            Fondo emergenze:
            <input
              inputMode="numeric"
              value={mesiFondo}
              onChange={(e) => {
                setMesiFondo(e.target.value);
                setSalvato(false);
              }}
              aria-label="Mesi di spese da tenere come fondo emergenze"
              className="input w-16 py-1 text-center"
            />
            mesi di spese
          </label>
        </div>

        {sommaStorta && (
          <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
            Non è un errore bloccante: le percentuali vengono usate come proporzioni, quindi 6/3/1
            dà lo stesso riparto di 60/30/10. Il conto resta giusto.
          </p>
        )}

        <FormError>{errore}</FormError>
      </section>

      {/*
        Il confronto col bersaglio ha senso solo se il bersaglio è il patrimonio.
        A «solo questo mese» quei «mancano 28.419 €» direbbero una cosa che non
        c'entra con la domanda che hai fatto, e la renderebbero più confusa.
      */}
      {modo === "tutto" && (
      <section className="card overflow-hidden">
        <div className="border-b px-4 py-3">
          <h3 className="text-[15px] font-bold">Dove sei e dove vuoi arrivare</h3>
        </div>

        {riparto.sommaQuote <= 0 ? (
          <p className="px-4 py-6 text-center text-[13px] text-muted">
            Scrivi le tue percentuali qui sopra e qui compare il confronto.
          </p>
        ) : (
          <ul>
            {riparto.fette.map((f) => {
              const sopra = f.scartoCents < 0;
              return (
                <li key={f.classe} className="border-b px-4 py-3 last:border-0">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="flex items-center gap-2 font-semibold">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ background: f.colore }}
                        aria-hidden
                      />
                      {f.nome}
                    </span>
                    <span className="tabular shrink-0 text-[13px] text-muted">
                      {percento(f.quotaAttuale, 1)} → {percento(f.quotaObiettivo, 1)}
                    </span>
                  </div>

                  {/* Due barre sovrapposte: dove sei adesso e dove vuoi arrivare. */}
                  <div className="relative mt-2 h-2 overflow-hidden rounded-full bg-surface-2">
                    <div
                      className="absolute inset-y-0 left-0 rounded-full opacity-30"
                      style={{
                        width: `${Math.min(100, f.quotaObiettivo)}%`,
                        background: f.colore,
                      }}
                    />
                    <div
                      className="absolute inset-y-0 left-0 rounded-full"
                      style={{ width: `${Math.min(100, f.quotaAttuale)}%`, background: f.colore }}
                    />
                  </div>

                  <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-[12.5px]">
                    <span className="tabular text-muted">
                      {fmtCents(f.attualeCents)} su {fmtCents(f.obiettivoCents)}
                    </span>
                    <span className={`tabular font-semibold ${sopra ? "up" : ""}`}>
                      {sopra
                        ? `${fmtCents(-f.scartoCents)} sopra`
                        : f.scartoCents > 0
                          ? `mancano ${fmtCents(f.scartoCents)}`
                          : "a bersaglio"}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      )}

      {/* ------------------------------------------------------ questo mese */}
      {riparto.sommaQuote > 0 && (
        <section className="card overflow-hidden">
          <div className="border-b px-4 py-3">
            <h3 className="text-[15px] font-bold">Questo mese</h3>
          </div>

          {riparto.versamentoCents <= 0 ? (
            <p className="px-4 py-6 text-center text-[13px] text-muted">
              Scrivi quanto versi al mese e qui trovi come dividerlo.
            </p>
          ) : (
            <>
              <ul className="divide-y">
                {daComprare.map((f) => (
                  <li key={f.classe} className="flex items-center justify-between gap-3 px-4 py-3">
                    <span className="flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ background: f.colore }}
                        aria-hidden
                      />
                      {f.nome}
                    </span>
                    <span className="tabular text-[17px] font-bold">
                      {fmtCents(f.comprareCents)}
                    </span>
                  </li>
                ))}
                {daComprare.length === 0 && (
                  <li className="px-4 py-6 text-center text-[13px] text-muted">
                    Sei già a bersaglio dappertutto: non c&apos;è niente da comprare.
                  </li>
                )}
              </ul>

              <div className="space-y-1.5 border-t px-4 py-3 text-[12.5px] leading-relaxed text-muted">
                {riparto.mesiPerArrivare !== null && (
                  <p>
                    Di questo passo arrivi al bersaglio in{" "}
                    <strong>{descriviMesi(riparto.mesiPerArrivare)}</strong>, mancando in tutto{" "}
                    {fmtCents(riparto.mancanteCents)}. È un conto <strong>a prezzi fermi</strong>: i
                    mercati si muovono, quindi la cifra va riguardata ogni tanto.
                  </p>
                )}
                {riparto.mesiDiLiquidita !== null && riparto.mancanteCents > 0 && (
                  <p>
                    La liquidità libera ({fmtCents(riparto.daInvestireCents)}) copre{" "}
                    {descriviMesi(riparto.mesiDiLiquidita)} di versamenti
                    {riparto.mesiPerArrivare !== null &&
                      riparto.mesiDiLiquidita < riparto.mesiPerArrivare &&
                      ": da lì in poi servono soldi nuovi, non basta spostare quelli che hai"}
                    .
                  </p>
                )}
                {riparto.qualcunaSopra && (
                  <p>
                    Dove sei già sopra la tua percentuale non compro niente e{" "}
                    <strong>non ti dico di vendere</strong>: vendere realizza la plusvalenza e ci
                    paghi il 26% subito. Comprando solo il resto, quella fetta rientra da sola.
                  </p>
                )}
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------- pezzi */

function Riquadro({
  etichetta,
  valore,
  nota,
}: {
  etichetta: string;
  valore: string;
  nota?: string;
}) {
  return (
    // `min-w-0`: senza, la colonna della griglia non scende sotto la larghezza
    // del suo contenuto e su un telefono stretto i numeri si accavallano.
    <div className="min-w-0 px-3 py-3 sm:px-5">
      <div className="text-[11.5px] font-semibold uppercase tracking-wide text-muted">
        {etichetta}
      </div>
      <div className="tabular mt-0.5 text-[16px] font-bold">{valore}</div>
      {nota && <div className="text-[11.5px] leading-tight text-muted">{nota}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ formato */

const ETICHETTE: Record<string, string> = {
  azioni: "Azioni ed ETF",
  obbligazioni: "Obbligazioni",
  crypto: "Crypto",
};

function etichetta(classe: string) {
  return ETICHETTE[classe] ?? classe;
}

/** "9 anni", "8 mesi": nella striscia stretta non ci sta "9 anni e 1 mese". */
function mesiCorti(mesi: number): string {
  const m = Math.floor(mesi);
  if (m < 24) return `${m} ${m === 1 ? "mese" : "mesi"}`;
  return `${Math.floor(m / 12)} anni`;
}

function maiuscola(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Centesimi → "1234,56", come li scriverebbe un italiano in un campo. */
function euro(cents: number) {
  return (cents / 100).toFixed(2).replace(".", ",");
}

function numero(n: number) {
  return n > 0 ? String(n).replace(".", ",") : "";
}

/** Campo vuoto = zero. Lasciarlo in bianco è una risposta, non «tieni il default». */
function percentualeScritta(txt: string) {
  const v = parseAmount(txt);
  return txt.trim() === "" || !Number.isFinite(v) ? 0 : v;
}

function percento(n: number, decimali = 2) {
  return `${n.toLocaleString("it-IT", {
    minimumFractionDigits: decimali,
    maximumFractionDigits: decimali,
  })}%`;
}
