"use client";

import { useState, useTransition } from "react";
import { salvaPianoObbligazioni } from "@/lib/actions";
import { fmtCents, fmtDate, parseAmount, toCents } from "@/lib/money";
import {
  BOLLO_TITOLI,
  IMPOSTA_TITOLI_STATO,
  LOTTO_MINIMO_CENTS,
  calcolaDisponibilita,
  costruisciScala,
  descriviCuscinetto,
  descriviMesi,
  normalizzaPiano,
  tono,
  type Piano,
} from "@/lib/obbligazioni";
import type { ContoLiquido } from "@/lib/liquidita";
import { Field, FormError, SectionTitle } from "./ui";

/**
 * Il piano: quanto lasciare sul conto, quanto mettere a rendere e su quante
 * scadenze dividerlo. I numeri si ricalcolano mentre scrivi, così si vede
 * subito che effetto ha spostare il cuscinetto di un mese; il pulsante serve
 * solo a ritrovare le stesse impostazioni la prossima volta.
 */
export default function PianoObbligazioni({
  liquiditaCents,
  spesaMediaCents,
  mesiUsati,
  storicoCorto,
  conti,
  piano,
  oggi,
}: {
  liquiditaCents: number;
  spesaMediaCents: number;
  mesiUsati: number;
  storicoCorto: boolean;
  conti: ContoLiquido[];
  piano: Piano;
  oggi: string;
}) {
  const [esclusi, setEsclusi] = useState<number[]>(piano.escludiConti);
  const [mesiCuscinetto, setMesiCuscinetto] = useState(String(piano.mesiCuscinetto));
  const [modo, setModo] = useState<"mesi" | "importo">(
    piano.cuscinettoCents === null ? "mesi" : "importo",
  );
  const [cuscinettoTxt, setCuscinettoTxt] = useState(euro(piano.cuscinettoCents));
  const [daParteTxt, setDaParteTxt] = useState(piano.daParteCents > 0 ? euro(piano.daParteCents) : "");
  const [gradini, setGradini] = useState(String(piano.gradini));
  const [passo, setPasso] = useState(String(piano.passoMesi));
  const [rendimentoTxt, setRendimentoTxt] = useState(numero(piano.rendimentoPct));
  const [commissioniTxt, setCommissioniTxt] = useState(numero(piano.commissioniPct));
  const [contoTxt, setContoTxt] = useState(numero(piano.contoPct));

  const [salvato, setSalvato] = useState(true);
  const [errore, setErrore] = useState<string | null>(null);
  const [pending, start] = useTransition();

  // Sono quattro moltiplicazioni: si rifanno a ogni tasto premuto, senza memoria.
  const cuscinettoScritto = toCents(parseAmount(cuscinettoTxt));
  const pianoLocale = normalizzaPiano({
    mesiCuscinetto: Number(mesiCuscinetto),
    // Campo ancora vuoto: si continua a usare il cuscinetto in mesi, altrimenti
    // per un attimo l'app direbbe che puoi investire anche i soldi di scorta.
    cuscinettoCents:
      modo === "importo" && Number.isFinite(cuscinettoScritto) ? cuscinettoScritto : null,
    daParteCents: toCents(parseAmount(daParteTxt)),
    escludiConti: esclusi,
    gradini: Number(gradini),
    passoMesi: Number(passo),
    rendimentoPct: percentualeScritta(rendimentoTxt),
    commissioniPct: percentualeScritta(commissioniTxt),
    contoPct: percentualeScritta(contoTxt),
  });

  // I conti esclusi non sono soldi fermi: là dentro sono già impegnati.
  const esclusiCents = conti
    .filter((c) => esclusi.includes(c.id))
    .reduce((s, c) => s + c.balanceCents, 0);

  const { cuscinettoCents, investibileCents } = calcolaDisponibilita(
    liquiditaCents - esclusiCents,
    spesaMediaCents,
    pianoLocale,
  );
  const scala = costruisciScala(investibileCents, pianoLocale, oggi);

  function cambia<T>(set: (v: T) => void) {
    return (v: T) => {
      set(v);
      setSalvato(false);
    };
  }

  function salva() {
    setErrore(null);
    const fd = new FormData();
    fd.set("mesi_cuscinetto", mesiCuscinetto);
    fd.set("cuscinetto_manuale", modo === "importo" ? "1" : "");
    fd.set("cuscinetto", cuscinettoTxt);
    fd.set("da_parte", daParteTxt);
    fd.set("escludi_conti", esclusi.join(","));
    fd.set("gradini", gradini);
    fd.set("passo_mesi", passo);
    fd.set("rendimento", rendimentoTxt);
    fd.set("commissioni", commissioniTxt);
    fd.set("conto", contoTxt);
    start(async () => {
      const res = await salvaPianoObbligazioni(fd);
      if (!res.ok) {
        setErrore(res.error ?? "Non sono riuscito a salvare il piano.");
        return;
      }
      setSalvato(true);
    });
  }

  const abbastanza = scala.gradini.length > 0;

  return (
    <div className="space-y-5">
      {/* ------------------------------------------------------------ quanti */}
      <section className="card overflow-hidden">
        <div className="bg-gradient-to-br from-[#1d4ed8] to-[#0e7490] px-5 py-6 text-white">
          <div className="text-[12px] font-semibold uppercase tracking-wide opacity-80">
            Soldi fermi che puoi mettere a rendere
          </div>
          <div className="tabular mt-1 text-[34px] font-bold leading-none">
            {fmtCents(investibileCents)}
          </div>
          <p className="mt-2 max-w-lg text-[12.5px] leading-relaxed opacity-90">
            Hai {fmtCents(liquiditaCents)} sui conti
            {esclusiCents > 0 && `, di cui ${fmtCents(esclusiCents)} già impegnati`}. Togliendo il
            cuscinetto per i mesi difficili e quello che vuoi lasciare da parte, questo è quanto può
            stare fermo qualche mese senza metterti in difficoltà.
          </p>
        </div>

        <div className="grid grid-cols-3 divide-x">
          <Riquadro
            etichetta="Liquidità"
            valore={fmtCents(liquiditaCents - esclusiCents)}
            nota={esclusiCents > 0 ? "conti esclusi a parte" : undefined}
          />
          <Riquadro
            etichetta="Cuscinetto"
            valore={fmtCents(cuscinettoCents)}
            nota={descriviCuscinetto(pianoLocale)}
          />
          <Riquadro etichetta="Da parte" valore={fmtCents(pianoLocale.daParteCents)} />
        </div>

        <p className="border-t px-5 py-2.5 text-[12.5px] leading-relaxed text-muted">
          {spesaMediaCents > 0 ? (
            <>
              Spendi in media <strong>{fmtCents(spesaMediaCents)}</strong> al mese
              {mesiUsati > 0 && ` (media su ${mesiUsati} ${mesiUsati === 1 ? "mese" : "mesi"})`}.
              {storicoCorto &&
                " Con così pochi mesi registrati la media è ancora provvisoria: se sai già che spendi di più, metti il cuscinetto a mano."}
            </>
          ) : (
            <>
              Non ho ancora spese registrate, quindi non so quanto ti serve al mese: scegli tu
              l&apos;importo del cuscinetto qui sotto, invece dei mesi.
            </>
          )}
        </p>
      </section>

      {/* -------------------------------------------------------- il piano */}
      {/*
        Le impostazioni si toccano una volta e poi restano lì: tenerle sempre
        aperte voleva dire scorrere due schermate di campi per arrivare alla
        scala, che è la parte che si guarda ogni volta. Restano aperte finché
        c'è qualcosa da salvare, così non si nasconde una modifica a metà.
      */}
      <details className="card group overflow-hidden" open={!salvato}>
        <summary className="flex cursor-pointer list-none items-center gap-3 p-4 hover:bg-surface-2">
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-bold">Il piano</span>
            <span className="mt-0.5 block text-[12.5px] leading-snug text-muted">
              Cuscinetto {descriviCuscinetto(pianoLocale)} · {pianoLocale.gradini} gradini ogni{" "}
              {descriviMesi(pianoLocale.passoMesi)} · {percento(pianoLocale.rendimentoPct)} lordo
            </span>
          </span>
          <span className="shrink-0 text-[12.5px] font-semibold text-muted">
            {salvato ? "Salvato" : "Da salvare"}
          </span>
        </summary>

        <div className="border-t p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="text-[13px] font-semibold text-muted">Cuscinetto</span>
              <div className="flex gap-1">
                {(
                  [
                    ["mesi", "Mesi di spese"],
                    ["importo", "Importo fisso"],
                  ] as const
                ).map(([valore, testo]) => (
                  <button
                    key={valore}
                    type="button"
                    onClick={() => cambia(setModo)(valore)}
                    className="chip !py-1 !text-[12px]"
                    data-active={modo === valore}
                  >
                    {testo}
                  </button>
                ))}
              </div>
            </div>
            {modo === "mesi" ? (
              <select
                value={mesiCuscinetto}
                onChange={(e) => cambia(setMesiCuscinetto)(e.target.value)}
                className="field"
              >
                {[0, 3, 4, 5, 6, 8, 9, 12, 18, 24].map((m) => (
                  <option key={m} value={m}>
                    {m === 0 ? "Niente cuscinetto" : `${m} mesi di spese`}
                    {m > 0 && spesaMediaCents > 0 ? ` — ${fmtCents(spesaMediaCents * m)}` : ""}
                  </option>
                ))}
              </select>
            ) : (
              <input
                value={cuscinettoTxt}
                onChange={(e) => cambia(setCuscinettoTxt)(e.target.value)}
                inputMode="decimal"
                placeholder="es. 10.000,00"
                className="field tabular"
              />
            )}
            <span className="mt-1 block text-[12px] text-muted">
              Quello che deve restare sul conto per le emergenze: si tocca solo se serve davvero.
            </span>
          </div>

          <Field
            label="Tieni da parte"
            hint="Spese grosse già in programma: macchina, dentista, vacanza"
          >
            <input
              value={daParteTxt}
              onChange={(e) => cambia(setDaParteTxt)(e.target.value)}
              inputMode="decimal"
              placeholder="0"
              className="field tabular"
            />
          </Field>

          <Field label="Quanti gradini" hint="Su quante scadenze diverse dividere i soldi">
            <select
              value={gradini}
              onChange={(e) => cambia(setGradini)(e.target.value)}
              className="field"
            >
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <option key={n} value={n}>
                  {n === 1 ? "Uno solo" : `${n} gradini`}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Uno ogni" hint="Ogni quanto ti torna disponibile un pezzo">
            <select
              value={passo}
              onChange={(e) => cambia(setPasso)(e.target.value)}
              className="field"
            >
              {[3, 6, 12].map((m) => (
                <option key={m} value={m}>
                  {m} mesi
                </option>
              ))}
            </select>
          </Field>

          <Field label="Rendimento lordo annuo" hint="Quello a 12 mesi, come lo vedi dal broker">
            <div className="relative">
              <input
                value={rendimentoTxt}
                onChange={(e) => cambia(setRendimentoTxt)(e.target.value)}
                inputMode="decimal"
                className="field tabular !pr-8"
              />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-semibold text-muted">
                %
              </span>
            </div>
          </Field>

          <Field label="Commissioni d'acquisto" hint="Quanto ti prende il broker, una volta sola">
            <div className="relative">
              <input
                value={commissioniTxt}
                onChange={(e) => cambia(setCommissioniTxt)(e.target.value)}
                inputMode="decimal"
                className="field tabular !pr-8"
              />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-semibold text-muted">
                %
              </span>
            </div>
          </Field>

          <Field label="Il conto ti rende" hint="Quasi sempre zero: è il termine di paragone">
            <div className="relative">
              <input
                value={contoTxt}
                onChange={(e) => cambia(setContoTxt)(e.target.value)}
                inputMode="decimal"
                className="field tabular !pr-8"
              />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-semibold text-muted">
                %
              </span>
            </div>
          </Field>
        </div>

        {conti.length > 1 && (
          <div className="mt-3">
            <span className="mb-1.5 block text-[13px] font-semibold text-muted">
              Conti da non contare
            </span>
            <div className="flex flex-wrap gap-1.5">
              {conti.map((c) => {
                const fuori = esclusi.includes(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() =>
                      cambia(setEsclusi)(
                        fuori ? esclusi.filter((id) => id !== c.id) : [...esclusi, c.id],
                      )
                    }
                    className="chip"
                    data-active={fuori}
                  >
                    {c.name} · {fmtCents(c.balanceCents)}
                  </button>
                );
              })}
            </div>
            <span className="mt-1 block text-[12px] text-muted">
              Segna il deposito titoli, o qualsiasi conto dove i soldi sono già impegnati: quelli
              non sono soldi fermi e non devono ricomparire nel piano.
            </span>
          </div>
        )}

        <FormError>{errore}</FormError>

        <button
          onClick={salva}
          disabled={pending || salvato}
          className="btn btn-primary mt-3 w-full sm:w-auto"
        >
          {pending ? "Salvo…" : salvato ? "Piano salvato" : "Salva il piano"}
        </button>
        </div>
      </details>

      {/* --------------------------------------------------------- la scala */}
      <section>
        <SectionTitle>La scala</SectionTitle>

        {!abbastanza ? (
          <div className="card p-4 text-[13.5px] leading-relaxed text-muted">
            Con {fmtCents(investibileCents)} non si compra: BOT e BTP si prendono a multipli di{" "}
            <strong>{fmtCents(LOTTO_MINIMO_CENTS)}</strong>. Puoi aspettare di metterne da parte
            abbastanza, abbassare il cuscinetto se ti sembra troppo largo, oppure guardare le
            alternative qui sotto — un conto deposito o un fondo monetario partono da cifre più
            piccole.
          </div>
        ) : (
          <>
            <ul className="card divide-y overflow-hidden">
              {scala.gradini.map((g) => (
                <li key={g.mesi} className="flex items-center gap-3 px-4 py-3">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-[12px] font-bold text-accent">
                    {g.mesi}m
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14.5px] font-semibold">
                      {descriviMesi(g.mesi)}
                    </span>
                    <span className="block truncate text-[12.5px] text-muted">
                      rientra il {fmtDate(g.scadenza, true)} · {percento(g.rendimentoPct)} lordo
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="tabular block text-[15px] font-bold">
                      {fmtCents(g.capitaleCents)}
                    </span>
                    <span
                      className={`tabular block text-[12.5px] font-semibold ${tono(g.nettoCents)}`}
                    >
                      {fmtCents(g.nettoCents, { sign: true })} netti
                    </span>
                  </span>
                </li>
              ))}
              <li className="flex items-center justify-between gap-3 bg-surface-2 px-4 py-2.5">
                <span className="text-[13px] font-semibold text-muted">
                  In tutto, portata a scadenza
                </span>
                <span className="text-right">
                  <span className="tabular block text-[15px] font-bold">
                    {fmtCents(scala.investitoCents)}
                  </span>
                  <span
                    className={`tabular block text-[12.5px] font-semibold ${tono(scala.nettoCents)}`}
                  >
                    {fmtCents(scala.nettoCents, { sign: true })} netti
                  </span>
                </span>
              </li>
            </ul>

            {scala.restoCents > 0 && (
              <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
                Avanzano {fmtCents(scala.restoCents)}: sono sotto il taglio minimo di{" "}
                {fmtCents(LOTTO_MINIMO_CENTS)} e restano sul conto.
              </p>
            )}
          </>
        )}
      </section>

      {/* ------------------------------------------------------- il confronto */}
      {abbastanza && (
        <section className="card p-4">
          <SectionTitle>Rispetto a lasciarli fermi</SectionTitle>
          <ul className="space-y-2 text-[13.5px]">
            <Confronto
              testo="Fermi sul conto, come adesso"
              valore={fmtCents(scala.nettoContoCents)}
            />
            <Confronto
              testo="Con la scala, tutto a scadenza"
              valore={fmtCents(scala.nettoCents)}
              forte
            />
            <Confronto
              testo="Differenza in tasca"
              valore={fmtCents(scala.differenzaCents, { sign: true })}
              colore={tono(scala.differenzaCents)}
              forte
            />
          </ul>
          <p className="mt-3 text-[13px] leading-relaxed text-muted">
            Sono circa <strong>{fmtCents(scala.nettoAnnuoCents)} all&apos;anno</strong>, cioè{" "}
            {fmtCents(Math.round(scala.nettoAnnuoCents / 12))} al mese che oggi non prendi. Nel
            conto ci sono già l&apos;imposta del {percento(IMPOSTA_TITOLI_STATO, 1)} sugli
            interessi dei titoli di Stato, il bollo del {percento(BOLLO_TITOLI, 2)} annuo sul
            deposito titoli e le commissioni che hai scritto sopra.
          </p>
        </section>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ pezzetti */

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
    <div className="px-3 py-3 sm:px-5">
      <div className="text-[11.5px] font-semibold uppercase tracking-wide text-muted">
        {etichetta}
      </div>
      <div className="tabular mt-0.5 text-[16px] font-bold">{valore}</div>
      {nota && <div className="truncate text-[11.5px] text-muted">{nota}</div>}
    </div>
  );
}

function Confronto({
  testo,
  valore,
  colore = "",
  forte = false,
}: {
  testo: string;
  valore: string;
  colore?: "up" | "down" | "";
  forte?: boolean;
}) {
  return (
    <li className="flex items-baseline justify-between gap-3 border-b pb-2 last:border-0 last:pb-0">
      <span className={forte ? "font-semibold" : "text-muted"}>{testo}</span>
      <span
        className={`tabular shrink-0 ${forte ? "text-[16px] font-bold" : "font-semibold"} ${colore}`}
      >
        {valore}
      </span>
    </li>
  );
}

/* ------------------------------------------------------------------ formato */

/** Centesimi → "1234,56", come li scriverebbe un italiano in un campo. */
function euro(cents: number | null) {
  if (cents === null) return "";
  return (cents / 100).toFixed(2).replace(".", ",");
}

function numero(n: number) {
  return String(n).replace(".", ",");
}

/** Campo vuoto = zero. Lasciarlo in bianco è una risposta, non «tieni il default». */
function percentualeScritta(txt: string) {
  return txt.trim() === "" ? 0 : parseAmount(txt);
}

function percento(n: number, decimali = 2) {
  return `${n.toLocaleString("it-IT", {
    minimumFractionDigits: decimali,
    maximumFractionDigits: decimali,
  })}%`;
}
