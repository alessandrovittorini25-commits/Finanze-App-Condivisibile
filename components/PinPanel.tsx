"use client";

import { useRef, useState, useTransition } from "react";
import { attivaPin, disattivaPin } from "@/lib/actions";
import { SectionTitle, FormError } from "./ui";

/** Attiva o toglie il blocco con PIN. */
export default function PinPanel({ attivo }: { attivo: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);

  function submit(fd: FormData) {
    setError(null);
    setMessage(null);
    start(async () => {
      const res = attivo ? await disattivaPin(fd) : await attivaPin(fd);
      if (!res.ok) {
        setError(res.error ?? "Non ha funzionato.");
        return;
      }
      formRef.current?.reset();
      setMessage(attivo ? "Blocco disattivato." : "Blocco attivo: da ora l'app chiede il PIN.");
    });
  }

  return (
    <div>
      <SectionTitle>Blocco con PIN</SectionTitle>
      <form ref={formRef} action={submit} className="card space-y-3 p-4">
        <p className="text-[12.5px] leading-relaxed text-muted">
          {attivo
            ? "L'app chiede il PIN a chi la apre. Resta sbloccata per trenta giorni su ogni dispositivo dove lo inserisci."
            : "Chiunque sia sulla tua Wi-Fi può aprire l'app digitando l'indirizzo. Con un PIN, no. Non protegge il file dei dati sul Mac: serve a tenere fuori chi passa di lì."}
        </p>

        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-[120px] flex-1">
            <span className="mb-1.5 block text-[13px] font-semibold text-muted">
              {attivo ? "PIN attuale" : "Nuovo PIN (4-8 cifre)"}
            </span>
            <input
              name="pin"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={8}
              required
              className="field tabular"
            />
          </label>

          {!attivo && (
            <label className="min-w-[120px] flex-1">
              <span className="mb-1.5 block text-[13px] font-semibold text-muted">Ripetilo</span>
              <input
                name="pin2"
                type="password"
                inputMode="numeric"
                autoComplete="off"
                maxLength={8}
                required
                className="field tabular"
              />
            </label>
          )}

          <button
            type="submit"
            disabled={pending}
            className={`btn ${attivo ? "btn-danger" : "btn-primary"}`}
          >
            {pending ? "..." : attivo ? "Togli il blocco" : "Attiva"}
          </button>
        </div>

        {message && (
          <p className="rounded-lg bg-[color-mix(in_srgb,var(--up)_12%,transparent)] px-3 py-2 text-[13px] font-medium up">
            {message}
          </p>
        )}
        <FormError>{error}</FormError>
      </form>
    </div>
  );
}
