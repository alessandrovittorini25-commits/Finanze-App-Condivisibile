"use client";

import { useState, useTransition } from "react";
import { collegaTelegram, staccaTelegram } from "@/lib/actions";
import { DeleteButton, Field, FormError } from "./ui";

/**
 * Il bot a cui scrivere le spese quando sei fuori. Telegram tiene i messaggi
 * in coda per 24 ore, quindi il Mac può anche essere spento: li ritrovi tutti
 * insieme la prossima volta che apri l'app.
 */
export default function TelegramPanel({
  acceso,
  nome,
  pronto,
}: {
  acceso: boolean;
  nome: string;
  /** true quando il bot sa già con chi parla. */
  pronto: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function submit(fd: FormData) {
    setError(null);
    start(async () => {
      const res = await collegaTelegram(fd);
      if (!res.ok) setError(res.error ?? "Non ha funzionato.");
    });
  }

  return (
    <section className="card overflow-hidden">
      <div className="flex items-center gap-3 border-b px-4 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-bold">Spese da Telegram</h2>
          <p className="text-[12.5px] text-muted">
            {acceso ? `Collegato a ${nome}` : "Scrivi le spese al volo, le registri poi"}
          </p>
        </div>
        {acceso && (
          <DeleteButton iconOnly label="Stacca il bot" onConfirm={() => staccaTelegram()} />
        )}
      </div>

      {acceso ? (
        <div className="px-4 py-3.5 text-[13px] leading-relaxed">
          {pronto ? (
            <>
              <p>
                Funziona. Scrivi a <strong>{nome}</strong> le spese come ti vengono:
              </p>
              <ul className="mt-1.5 space-y-0.5 font-mono text-[12.5px] text-muted">
                <li>12 spesa</li>
                <li>caffè 1,20</li>
                <li>+200 rimborso</li>
              </ul>
              <p className="mt-2 text-muted">
                Se nomini un conto, i soldi vengono scalati da lì:{" "}
                <span className="font-mono text-[12.5px]">35 benzina revolut</span>. Vale qualsiasi
                nome della tua lista conti, scritto come ti pare.
              </p>
              <p className="mt-2 text-muted">
                Le ritrovi in <strong>Movimenti</strong>, in cima, da confermare con un tocco. Se il
                Mac è spento non importa: Telegram le tiene da parte per 24 ore.
              </p>
            </>
          ) : (
            <p>
              Ora apri Telegram, cerca <strong>{nome}</strong> e mandagli un messaggio qualsiasi:
              serve a fargli capire che sei tu. Da quel momento ignorerà chiunque altro gli scriva.
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-4 px-4 py-3.5">
          <div className="text-[13px] leading-relaxed text-muted">
            <p>Serve un bot tutto tuo, si fa in un minuto e non costa niente:</p>
            <ol className="mt-1.5 list-decimal space-y-1 pl-5">
              <li>
                Su Telegram cerca <strong className="text-ink">@BotFather</strong> e scrivigli{" "}
                <code>/newbot</code>
              </li>
              <li>Scegli un nome (quello che vuoi) e un nome utente che finisca per «bot»</li>
              <li>Ti risponde con un token: una riga lunga con dentro i due punti</li>
            </ol>
          </div>

          <form action={submit} className="space-y-3">
            <Field label="Token" hint="Resta sul tuo Mac, fuori dai backup. Non finisce su GitHub.">
              <input
                name="token"
                placeholder="123456789:AAE…"
                autoComplete="off"
                spellCheck={false}
                required
                className="field font-mono !text-[12.5px]"
              />
            </Field>
            <FormError>{error}</FormError>
            <button type="submit" disabled={pending} className="btn btn-primary w-full">
              {pending ? "Controllo…" : "Accendi il bot"}
            </button>
          </form>

          <p className="text-[12px] leading-relaxed text-muted">
            Da sapere: i messaggi che scrivi passano dai server di Telegram, come qualsiasi altra
            chat. I soldi e i saldi restano qui — di là passano solo le righe che scrivi tu.
          </p>
        </div>
      )}
    </section>
  );
}
