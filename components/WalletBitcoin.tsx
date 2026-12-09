"use client";

import { useRef, useState, useTransition } from "react";
import { addWallet, deleteWallet } from "@/lib/actions";
import { fmtDate, fmtEur, fmtQty } from "@/lib/money";
import type { MovimentoWallet, SaldoWallet } from "@/lib/wallet";
import { IconPlus } from "./icons";
import { DeleteButton, Field, FormError, Modal } from "./ui";

export type WalletConMovimenti = SaldoWallet & { movimenti: MovimentoWallet[] };

/**
 * Il wallet visto dalla blockchain, accanto a quello che l'app ha registrato.
 * Non tocca i calcoli: serve a verificare che i conti tornino e ad accorgersi
 * dei movimenti non ancora inseriti.
 */
export default function WalletBitcoin({
  wallets,
  prezzoBtc,
  registrati,
  suExchange = 0,
  movimentiRegistrati,
}: {
  wallets: WalletConMovimenti[];
  prezzoBtc: number | null;
  /** Quantità di BTC che risulta dalle operazioni inserite. */
  registrati: number;
  /** BTC che stanno ancora su Kraken: tuoi, ma non sulla blockchain dei tuoi indirizzi. */
  suExchange?: number;
  /** Data e quantità di ogni operazione BTC già in archivio. */
  movimentiRegistrati: Array<{ data: string; btc: number }>;
}) {
  const [aperto, setAperto] = useState(false);

  const leggibili = wallets.filter((w) => w.btc !== null);
  const suiTuoi = leggibili.reduce((s, w) => s + (w.btc ?? 0), 0);
  // Quello che si confronta con le operazioni è **tutto** quello che hai, anche
  // la parte ancora su Kraken: comprata davvero, solo non ancora spostata.
  const totale = suiTuoi + suExchange;
  const differenza = totale - registrati;
  const quadra = Math.abs(differenza) < 1e-8;

  /** Un movimento della blockchain lo consideriamo già inserito se in archivio
      ce n'è uno della stessa quantità a pochi giorni di distanza. */
  function giaRegistrato(m: MovimentoWallet): boolean {
    if (!m.data) return false;
    const giorno = new Date(m.data).getTime();
    return movimentiRegistrati.some(
      (r) =>
        Math.abs(Math.abs(r.btc) - Math.abs(m.btc)) < 1e-8 &&
        Math.abs(new Date(r.data).getTime() - giorno) <= 3 * 86_400_000,
    );
  }

  return (
    <section className="card overflow-hidden">
      <div className="flex items-center gap-3 border-b px-4 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-bold">Wallet Bitcoin</h2>
          <p className="text-[12.5px] text-muted">
            {wallets.length === 0
              ? "Leggi saldo e movimenti direttamente dalla blockchain"
              : `${fmtQty(totale)} BTC${prezzoBtc ? ` · ${fmtEur(totale * prezzoBtc)}` : ""}`}
          </p>
        </div>
        <button onClick={() => setAperto(true)} className="btn btn-primary px-3 py-1.5 text-[13px]">
          <IconPlus className="h-4 w-4" />
          Aggiungi
        </button>
      </div>

      {wallets.length === 0 ? (
        <p className="px-4 py-3.5 text-[13px] leading-relaxed text-muted">
          Incolla l&apos;indirizzo del tuo wallet e l&apos;app ne legge saldo e movimenti in tempo
          reale, gratis e senza registrazioni: la blockchain è pubblica. Serve solo
          l&apos;<strong>indirizzo</strong>, mai le parole di recupero.
        </p>
      ) : (
        <>
          {/* La quadratura: è il motivo per cui questa sezione esiste */}
          <div
            className={`border-b px-4 py-3 ${
              quadra
                ? "bg-[color-mix(in_srgb,var(--up)_10%,transparent)]"
                : "bg-[color-mix(in_srgb,var(--down)_10%,transparent)]"
            }`}
          >
            {quadra ? (
              <p className="text-[13px] leading-relaxed">
                <strong className="up">I conti tornano.</strong>{" "}
                {suExchange > 0 ? (
                  <>
                    Sui tuoi indirizzi ci sono {fmtQty(suiTuoi)} BTC e su Kraken{" "}
                    {fmtQty(suExchange)}: insieme fanno {fmtQty(totale)}, esattamente quelli che
                    risultano dalle operazioni che hai inserito.
                  </>
                ) : (
                  <>
                    Sulla blockchain ci sono {fmtQty(totale)} BTC, esattamente quelli che
                    risultano dalle operazioni che hai inserito.
                  </>
                )}
              </p>
            ) : (
              <>
                <p className="text-[13px] leading-relaxed">
                  <strong className="down">
                    Differenza di {fmtQty(Math.abs(differenza))} BTC.
                  </strong>{" "}
                  {suExchange > 0
                    ? `Gli indirizzi che hai aggiunto ne hanno ${fmtQty(suiTuoi)} e Kraken ${fmtQty(suExchange)}, in tutto ${fmtQty(totale)}; le operazioni inserite ne dicono ${fmtQty(registrati)}.`
                    : `Gli indirizzi che hai aggiunto ne hanno ${fmtQty(totale)}, le operazioni inserite ne dicono ${fmtQty(registrati)}.`}
                </p>
                {/* Il caso più frequente non è un errore nei dati: è che manchi
                    un indirizzo. I wallet ne usano più d'uno per lo stesso conto. */}
                <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted">
                  Prima di dare la colpa ai movimenti: un wallet usa <strong>più indirizzi</strong>{" "}
                  per lo stesso conto — Xverse ne ha uno per i pagamenti (<code>bc1q…</code>) e uno
                  per gli ordinals (<code>bc1p…</code>), e il resto di ogni spesa può finire su un
                  altro ancora. Se ne manca uno all&apos;appello, aggiungilo qui e il conto torna.
                </p>
              </>
            )}
          </div>

          <ul className="divide-y">
            {wallets.map((w) => (
              <li key={w.id} className="px-4 py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="truncate text-[14.5px] font-semibold">{w.label}</span>
                  <span className="tabular shrink-0 text-[15px] font-bold">
                    {w.btc === null ? "—" : `${fmtQty(w.btc)} BTC`}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-muted">
                    {w.address}
                  </span>
                  <DeleteButton
                    iconOnly
                    label={`Togli ${w.label}`}
                    onConfirm={() => deleteWallet(w.id)}
                  />
                </div>

                {w.errore && (
                  <p className="mt-1 text-[12px] down">
                    Non sono riuscito a leggerlo: {w.errore}
                  </p>
                )}
                {w.inArrivo !== 0 && (
                  <p className="mt-1 text-[12px] text-accent">
                    {fmtQty(Math.abs(w.inArrivo))} BTC in attesa di conferma
                  </p>
                )}

                {w.movimenti.length > 0 && (
                  <details className="mt-2">
                    <summary className="cursor-pointer text-[12px] font-semibold text-accent">
                      Ultimi movimenti ({w.operazioni} in tutto)
                    </summary>
                    <ul className="mt-1.5 space-y-1">
                      {w.movimenti.map((m) => {
                        const noto = giaRegistrato(m);
                        return (
                          <li key={m.txid} className="flex items-center gap-2 text-[12px]">
                            <span className="w-20 shrink-0 text-muted">
                              {m.data ? fmtDate(m.data) : "in attesa"}
                            </span>
                            <span
                              className={`tabular w-28 shrink-0 font-semibold ${
                                m.btc > 0 ? "up" : ""
                              }`}
                            >
                              {m.btc > 0 ? "+" : "−"}
                              {fmtQty(Math.abs(m.btc))}
                            </span>
                            <span className={noto ? "text-muted" : "font-semibold text-accent"}>
                              {noto ? "già registrato" : "da registrare"}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  </details>
                )}
              </li>
            ))}
          </ul>

          <p className="border-t px-4 py-2.5 text-[12px] leading-relaxed text-muted">
            Questi numeri li legge la blockchain, non li calcola l&apos;app: servono a controllare
            che le operazioni inserite siano complete. Il valore del portafoglio e i conti del fisco
            continuano a basarsi su quello che hai registrato, perché solo lì c&apos;è il prezzo di
            acquisto.
          </p>
        </>
      )}

      <Modal open={aperto} onClose={() => setAperto(false)} title="Aggiungi un wallet">
        <FormWallet onDone={() => setAperto(false)} />
      </Modal>
    </section>
  );
}

function FormWallet({ onDone }: { onDone: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);

  function submit(fd: FormData) {
    setError(null);
    start(async () => {
      const res = await addWallet(fd);
      if (!res.ok) {
        setError(res.error ?? "Non ha funzionato.");
        return;
      }
      formRef.current?.reset();
      onDone();
    });
  }

  return (
    <form ref={formRef} action={submit} className="space-y-4">
      <div className="rounded-xl bg-[color-mix(in_srgb,var(--down)_10%,transparent)] p-3">
        <p className="text-[12.5px] font-semibold leading-relaxed">
          Serve solo l&apos;indirizzo pubblico — quello che dai a chi ti deve pagare.
        </p>
        <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
          Le <strong>12 o 24 parole</strong> di recupero non vanno scritte qui, né in nessun altro
          sito o app: chi le conosce può portarti via tutto. Nemmeno io devo vederle.
        </p>
      </div>

      <Field
        label="Indirizzo"
        hint="In Xverse: Ricevi → copia l'indirizzo. Aggiungili tutti, uno alla volta: quello dei pagamenti (bc1q…) e quello degli ordinals (bc1p…)."
      >
        <input
          name="address"
          placeholder="bc1q…"
          autoComplete="off"
          spellCheck={false}
          required
          autoFocus
          className="field font-mono !text-[13px]"
        />
      </Field>

      <Field label="Come lo chiamiamo">
        <input name="label" placeholder="es. Xverse" autoComplete="off" className="field" />
      </Field>

      <FormError>{error}</FormError>

      <button type="submit" disabled={pending} className="btn btn-primary w-full">
        {pending ? "Controllo…" : "Aggiungi"}
      </button>
    </form>
  );
}
