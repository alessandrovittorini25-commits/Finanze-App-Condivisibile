"use client";

import { useState, useTransition } from "react";
import { collegaKraken, controllaKraken, scollegaKraken } from "@/lib/actions";
import { fmtCents, fmtDate } from "@/lib/money";
import { FormError } from "./ui";

type Stato = {
  collegato: boolean;
  contoId: number | null;
  ultimoControllo: string;
  errore: string;
  saltati: string[];
  saldi: { il: string; euroCents: number | null; btc: number; eth: number } | null;
  saldoApp: number | null;
};

/**
 * Il collegamento a Kraken: dove si incolla la chiave, e cosa ne è uscito.
 *
 * La chiave si scrive qui e va dritta nel file sul Mac: la pagina non la
 * rilegge mai, quindi una volta collegato non c'è modo di vederla — se serve
 * cambiarla, si scollega e se ne incolla una nuova.
 */
export default function KrakenPanel({
  stato,
  conti,
}: {
  stato: Stato;
  conti: Array<{ id: number; name: string }>;
}) {
  const [errore, setErrore] = useState<string | null>(null);
  const [esito, setEsito] = useState<string | null>(null);
  const [pending, start] = useTransition();

  // Il conto proposto è quello che si chiama Kraken: è quasi sempre quello.
  const predefinito = conti.find((c) => /kraken/i.test(c.name))?.id ?? conti[0]?.id ?? "";

  function collega(fd: FormData) {
    setErrore(null);
    setEsito(null);
    start(async () => {
      const res = await collegaKraken(fd);
      if (!res.ok) {
        setErrore(res.error ?? "Non ha funzionato.");
        return;
      }
      const n = res.importati ?? 0;
      setEsito(
        n === 0
          ? "Collegato. Nessun acquisto nuovo da importare."
          : `Collegato. ${n === 1 ? "Importato 1 acquisto" : `Importati ${n} acquisti`}: li trovi in Investimenti.`,
      );
    });
  }

  function controlla() {
    setErrore(null);
    setEsito(null);
    start(async () => {
      const res = await controllaKraken();
      if (!res.ok) {
        setErrore(res.error ?? "Non ha funzionato.");
        return;
      }
      const n = res.importati ?? 0;
      const k = res.commissioni ?? 0;
      const cose = [
        n > 0 ? (n === 1 ? "1 acquisto" : `${n} acquisti`) : "",
        k > 0 ? (k === 1 ? "1 commissione di prelievo" : `${k} commissioni di prelievo`) : "",
      ].filter(Boolean);
      setEsito(cose.length === 0 ? "Niente di nuovo: sei in pari." : `Registrati ${cose.join(" e ")}.`);
    });
  }

  if (!stato.collegato) {
    return (
      <section className="card overflow-hidden">
        <div className="border-b px-4 py-3">
          <h2 className="text-[15px] font-bold">Kraken</h2>
          <p className="text-[12.5px] leading-relaxed text-muted">
            Gli acquisti che fai su Kraken entrano nell&apos;app da soli, con quantità, prezzo e
            commissione.
          </p>
        </div>

        <form action={collega} className="space-y-3 px-4 py-3.5">
          <p className="rounded-xl bg-accent-soft px-3 py-2.5 text-[12.5px] leading-relaxed">
            Usa una chiave <strong>di sola lettura</strong>: su Kraken spunta solo «Query»,
            «Esegui query su ordini e trade chiusi» ed «Esegui query su voci ledger». Con questi
            permessi nessuno può comprare, vendere o prelevare, nemmeno l&apos;app.
          </p>

          <label className="block">
            <span className="mb-1 block text-[13px] font-semibold text-muted">Chiave API</span>
            <input
              name="chiave"
              autoComplete="off"
              spellCheck={false}
              required
              className="field font-mono !text-[12.5px]"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-[13px] font-semibold text-muted">Chiave privata</span>
            {/* Campo password: chi guarda lo schermo da dietro non la legge. */}
            <input
              name="segreto"
              type="password"
              autoComplete="off"
              spellCheck={false}
              required
              className="field font-mono !text-[12.5px]"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-[13px] font-semibold text-muted">
              Gli acquisti si pagano dal conto
            </span>
            <select name="conto_id" defaultValue={predefinito} className="field">
              {conti.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>

          <FormError>{errore}</FormError>

          <button type="submit" disabled={pending} className="btn btn-primary w-full">
            {pending ? "Provo la chiave…" : "Collega Kraken"}
          </button>

          <p className="text-[11.5px] leading-relaxed text-muted">
            La chiave resta in un file su questo Mac, leggibile solo da te: non entra nel database,
            nei backup né su GitHub. Prima di salvarla l&apos;app la prova, così se manca un
            permesso lo sai subito.
          </p>
        </form>
      </section>
    );
  }

  const s = stato.saldi;
  const scarto =
    s?.euroCents != null && stato.saldoApp != null ? s.euroCents - stato.saldoApp : null;
  const conto = conti.find((c) => c.id === stato.contoId)?.name ?? "il conto scelto";

  return (
    <section className="card overflow-hidden">
      <div className="border-b px-4 py-3">
        <h2 className="text-[15px] font-bold">Kraken</h2>
        <p className="text-[12.5px] text-muted">
          Collegato in sola lettura · gli acquisti escono da {conto}
        </p>
      </div>

      <div className="space-y-1.5 px-4 py-3 text-[13px]">
        {s ? (
          <>
            <p>
              Su Kraken adesso:{" "}
              <strong className="tabular">{s.euroCents != null ? fmtCents(s.euroCents) : "—"}</strong>
              {s.btc > 0 && (
                <>
                  {" · "}
                  <strong className="tabular">{s.btc.toLocaleString("it-IT", { maximumFractionDigits: 8 })} BTC</strong>
                </>
              )}
              {s.eth > 0 && (
                <>
                  {" · "}
                  <strong className="tabular">{s.eth.toLocaleString("it-IT", { maximumFractionDigits: 8 })} ETH</strong>
                </>
              )}
            </p>
            {/* Il controllo che conta: gli euro rimasti su Kraken devono essere
                quelli che risultano all'app sul conto. Se non tornano, manca
                qualcosa — un bonus, una commissione, un deposito. */}
            {scarto !== null && Math.abs(scarto) >= 1 ? (
              <p className="text-[12.5px] leading-relaxed down">
                Gli euro non tornano: per l&apos;app su {conto} ci sono{" "}
                {fmtCents(stato.saldoApp ?? 0)}, Kraken dice {fmtCents(s.euroCents ?? 0)} (
                {fmtCents(scarto, { sign: true })}).
              </p>
            ) : scarto !== null ? (
              <p className="text-[12.5px] text-muted">Gli euro tornano con quelli dell&apos;app.</p>
            ) : null}
          </>
        ) : (
          <p className="text-muted">Ancora nessun controllo.</p>
        )}

        {stato.ultimoControllo && (
          <p className="text-[11.5px] text-muted">
            Ultimo controllo {fmtDate(stato.ultimoControllo.slice(0, 10))} · l&apos;app ripassa da
            sola ogni mezz&apos;ora
          </p>
        )}
      </div>

      {stato.saltati.length > 0 && (
        <div className="border-t px-4 py-2.5 text-[12px] leading-relaxed">
          <p className="font-semibold">Non importati:</p>
          <ul className="mt-0.5 list-disc pl-4 text-muted">
            {stato.saltati.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
      )}

      {stato.errore && (
        <p className="border-t bg-[color-mix(in_srgb,var(--down)_10%,transparent)] px-4 py-2.5 text-[12.5px] leading-relaxed">
          <strong className="down">L&apos;ultimo controllo non è riuscito.</strong> {stato.errore}
        </p>
      )}

      {(esito || errore) && (
        <div className="border-t px-4 py-2.5">
          {esito && <p className="text-[12.5px] text-accent">{esito}</p>}
          <FormError>{errore}</FormError>
        </div>
      )}

      <div className="flex gap-2 border-t px-4 py-3">
        <button onClick={controlla} disabled={pending} className="btn btn-ghost flex-1 text-[13px]">
          {pending ? "Chiedo a Kraken…" : "Controlla adesso"}
        </button>
        <button
          onClick={() =>
            start(async () => {
              await scollegaKraken();
            })
          }
          disabled={pending}
          className="btn btn-ghost text-[13px]"
        >
          Scollega
        </button>
      </div>
    </section>
  );
}
