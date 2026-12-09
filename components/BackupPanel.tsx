"use client";

import { useRef, useState, useTransition } from "react";
import { importBackup, wipeData } from "@/lib/actions";
import { DeleteButton, FormError, SectionTitle } from "./ui";

export default function BackupPanel({ dbPath }: { dbPath: string }) {
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);

  async function onFile(file: File) {
    setError(null);
    setMessage(null);
    const testo = await file.text();
    start(async () => {
      const res = await importBackup(testo);
      if (!res.ok) {
        setError(res.error ?? "Importazione fallita.");
        return;
      }
      setMessage(
        `Backup ripristinato: ${(res.righe ?? 0).toLocaleString("it-IT")} righe rimesse al loro posto.`,
      );
      if (fileRef.current) fileRef.current.value = "";
    });
  }

  return (
    <div>
      <SectionTitle>Backup e dati</SectionTitle>

      <div className="card space-y-4 p-4">
        <div>
          <p className="text-[13.5px] font-semibold">Scarica una copia</p>
          <p className="mb-2.5 text-[12.5px] text-muted">
            Il backup JSON contiene tutto il database — movimenti, investimenti, resi collegati,
            regole imparate, wallet, impostazioni — e serve per ripristinare. Le chiavi di
            Kraken, di Telegram e della banca non ci sono: restano nei loro file su questo Mac.
            Il CSV serve per aprire i movimenti con Excel o Numbers.
          </p>
          <div className="flex flex-wrap gap-2">
            <a href="/api/backup" download className="btn btn-ghost">
              Backup completo (JSON)
            </a>
            <a href="/api/esporta-csv" download className="btn btn-ghost">
              Movimenti (CSV)
            </a>
          </div>
        </div>

        <div className="border-t pt-4">
          <p className="text-[13.5px] font-semibold">Ripristina da un backup</p>
          <p className="mb-2.5 text-[12.5px] text-muted">
            Attenzione: sostituisce completamente i dati attuali con quelli del file.
          </p>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            disabled={pending}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void onFile(f);
            }}
            className="block w-full text-[13px] text-muted file:mr-3 file:rounded-lg file:border-0 file:bg-surface-2 file:px-3 file:py-2 file:text-[13px] file:font-semibold file:text-ink"
          />
        </div>

        {message && (
          <p className="rounded-lg bg-[color-mix(in_srgb,var(--up)_12%,transparent)] px-3 py-2 text-[13px] font-medium up">
            {message}
          </p>
        )}
        <FormError>{error}</FormError>

        <div className="border-t pt-4">
          <p className="text-[13.5px] font-semibold">Dove sono i tuoi dati</p>
          <p className="mt-1 break-all rounded-lg bg-surface-2 px-3 py-2 font-mono text-[12px] text-muted">
            {dbPath}
          </p>
          <p className="mt-1.5 text-[12.5px] text-muted">
            È un singolo file sul tuo Mac: non esce da qui e nessuno lo vede tranne te. Se copi
            questo file, hai copiato tutto.
          </p>
        </div>

        <div className="border-t pt-4">
          <p className="text-[13.5px] font-semibold down">Cancella tutto</p>
          <p className="mb-2.5 text-[12.5px] text-muted">
            Elimina movimenti e investimenti, tenendo categorie e conti. Non si torna indietro:
            scarica prima un backup.
          </p>
          <DeleteButton
            label="Cancella movimenti e investimenti"
            confirmLabel="Sicuro? Tocca di nuovo"
            onConfirm={() => wipeData()}
          />
        </div>
      </div>
    </div>
  );
}
