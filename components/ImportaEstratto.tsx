"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { importaMovimenti, regoleImparate, trovaDuplicati } from "@/lib/actions";
import {
  indovinaMappa,
  leggiTabella,
  preparaRighe,
  type Mappa,
  type RigaImport,
  type Tabella,
} from "@/lib/importa";
import { fmtCents, fmtDate } from "@/lib/money";
import type { Account, Category } from "@/lib/types";
import { FormError } from "./ui";

/**
 * Import di un estratto conto: si sceglie il file, l'app indovina il senso
 * delle colonne e propone una categoria per ogni riga, tu controlli e confermi.
 * Niente viene scritto finché non premi il pulsante in fondo.
 */
export default function ImportaEstratto({
  categories,
  accounts,
}: {
  categories: Category[];
  accounts: Account[];
}) {
  const router = useRouter();
  const [tabella, setTabella] = useState<Tabella | null>(null);
  const [mappa, setMappa] = useState<Mappa | null>(null);
  const [righe, setRighe] = useState<RigaImport[]>([]);
  const [nomeFile, setNomeFile] = useState("");
  const [accountId, setAccountId] = useState<number | null>(accounts[0]?.id ?? null);
  const [errore, setErrore] = useState<string | null>(null);
  const [fatto, setFatto] = useState<number | null>(null);
  const [pending, start] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);

  const spese = categories.filter((c) => c.kind === "expense");
  const entrate = categories.filter((c) => c.kind === "income");

  async function apriFile(file: File) {
    setErrore(null);
    setFatto(null);

    if (/\.xlsx?$/i.test(file.name)) {
      setErrore(
        "Per ora leggo solo i file CSV. Apri il file con Excel o Numbers e salvalo come CSV, oppure scarica dalla banca il formato CSV.",
      );
      return;
    }

    const testo = await file.text();
    const t = leggiTabella(testo);
    if (t.righe.length === 0) {
      setErrore("Non sono riuscito a leggere nessuna riga da questo file.");
      return;
    }

    const m = indovinaMappa(t);
    if (m.data < 0 || (m.importo < 0 && m.entrata < 0 && m.uscita < 0)) {
      setTabella(t);
      setMappa(m);
      setRighe([]);
      setNomeFile(file.name);
      setErrore(
        "Non ho capito quali colonne contengono la data e l'importo: scegliile tu qui sotto.",
      );
      return;
    }

    await costruisci(t, m, file.name);
  }

  async function costruisci(t: Tabella, m: Mappa, nome: string) {
    const imparate = await regoleImparate();
    const pronte = preparaRighe(t, m, categories, imparate);
    if (pronte.length === 0) {
      setErrore("Ho letto il file ma non ho trovato movimenti: controlla le colonne scelte.");
      setTabella(t);
      setMappa(m);
      setRighe([]);
      setNomeFile(nome);
      return;
    }

    const doppi = await trovaDuplicati(pronte.map((r) => ({ data: r.data, centesimi: r.centesimi })));
    setRighe(
      pronte.map((r, i) => ({ ...r, duplicato: doppi[i], includi: !doppi[i] })),
    );
    setTabella(t);
    setMappa(m);
    setNomeFile(nome);
    setErrore(null);
  }

  function cambiaColonna(ruolo: keyof Mappa, valore: number) {
    if (!tabella || !mappa) return;
    const nuova: Mappa = { ...mappa, [ruolo]: valore };
    // Le due modalità si escludono: o una colonna con il segno, o due separate.
    if (ruolo === "importo" && valore >= 0) {
      nuova.entrata = -1;
      nuova.uscita = -1;
    }
    if ((ruolo === "entrata" || ruolo === "uscita") && valore >= 0) nuova.importo = -1;
    setMappa(nuova);
    void costruisci(tabella, nuova, nomeFile);
  }

  function conferma() {
    const scelte = righe.filter((r) => r.includi);
    if (scelte.length === 0) {
      setErrore("Non hai selezionato nessun movimento.");
      return;
    }
    setErrore(null);
    start(async () => {
      const res = await importaMovimenti(
        scelte.map((r) => ({
          data: r.data,
          descrizione: r.descrizione,
          centesimi: r.centesimi,
          categoriaId: r.categoriaId,
        })),
        accountId,
      );
      if (!res.ok) {
        setErrore(res.error ?? "Importazione fallita.");
        return;
      }
      setFatto(res.inseriti ?? scelte.length);
      setTabella(null);
      setRighe([]);
      if (fileRef.current) fileRef.current.value = "";
      router.refresh();
    });
  }

  const selezionati = righe.filter((r) => r.includi);
  const totaleEntrate = selezionati.filter((r) => r.centesimi > 0).reduce((s, r) => s + r.centesimi, 0);
  const totaleUscite = selezionati.filter((r) => r.centesimi < 0).reduce((s, r) => s - r.centesimi, 0);
  const senzaCategoria = selezionati.filter((r) => !r.categoriaId).length;
  const doppioni = righe.filter((r) => r.duplicato).length;

  return (
    <div className="space-y-4">
      {/* Scelta del file */}
      <div className="card p-4">
        <p className="text-[13.5px] font-semibold">Scegli il file dell&apos;estratto conto</p>
        <p className="mb-2.5 text-[12.5px] leading-relaxed text-muted">
          Scaricalo dalla tua banca in formato <strong>CSV</strong> (Revolut, Fineco, Buddybank e
          quasi tutte lo offrono). Non serve sistemarlo: le colonne le riconosco da solo.
        </p>
        <input
          ref={fileRef}
          type="file"
          accept=".csv,text/csv,text/plain"
          disabled={pending}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void apriFile(f);
          }}
          className="block w-full text-[13px] text-muted file:mr-3 file:rounded-lg file:border-0 file:bg-surface-2 file:px-3 file:py-2 file:text-[13px] file:font-semibold file:text-ink"
        />
      </div>

      {fatto !== null && (
        <div className="card border-l-4 border-l-[var(--up)] p-4">
          <p className="text-[14px] font-bold up">
            Importati {fatto} {fatto === 1 ? "movimento" : "movimenti"}.
          </p>
          <p className="mt-1 text-[12.5px] text-muted">
            Li trovi in Movimenti. Le categorie che hai scelto me le sono segnate: al prossimo file
            le indovino da sola.
          </p>
        </div>
      )}

      <FormError>{errore}</FormError>

      {/* Colonne riconosciute, correggibili */}
      {tabella && mappa && (
        <div className="card p-4">
          <p className="text-[13.5px] font-semibold">Colonne riconosciute in «{nomeFile}»</p>
          <p className="mb-2.5 text-[12.5px] text-muted">
            Se ho sbagliato, cambia qui: l&apos;anteprima si aggiorna da sola.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Scelta
              etichetta="Data"
              valore={mappa.data}
              intestazioni={tabella.intestazioni}
              onChange={(v) => cambiaColonna("data", v)}
            />
            <Scelta
              etichetta="Descrizione"
              valore={mappa.descrizione}
              intestazioni={tabella.intestazioni}
              onChange={(v) => cambiaColonna("descrizione", v)}
            />
            <Scelta
              etichetta="Importo (con il segno)"
              valore={mappa.importo}
              intestazioni={tabella.intestazioni}
              onChange={(v) => cambiaColonna("importo", v)}
            />
            <div className="grid grid-cols-2 gap-2">
              <Scelta
                etichetta="Entrate"
                valore={mappa.entrata}
                intestazioni={tabella.intestazioni}
                onChange={(v) => cambiaColonna("entrata", v)}
              />
              <Scelta
                etichetta="Uscite"
                valore={mappa.uscita}
                intestazioni={tabella.intestazioni}
                onChange={(v) => cambiaColonna("uscita", v)}
              />
            </div>
          </div>
        </div>
      )}

      {/* Anteprima */}
      {righe.length > 0 && (
        <>
          <div className="card overflow-hidden">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b px-4 py-3">
              <span className="text-[14px] font-bold">
                {selezionati.length} di {righe.length} da importare
              </span>
              <span className="tabular text-[13px] up">+{fmtCents(totaleEntrate)}</span>
              <span className="tabular text-[13px] down">−{fmtCents(totaleUscite)}</span>
              {doppioni > 0 && (
                <span className="text-[12.5px] text-muted">
                  {doppioni} già in archivio, esclusi
                </span>
              )}
              {senzaCategoria > 0 && (
                <span className="text-[12.5px] text-muted">{senzaCategoria} senza categoria</span>
              )}
            </div>

            <div className="max-h-[60vh] overflow-y-auto">
              <ul className="divide-y">
                {righe.map((r, i) => (
                  <li
                    key={i}
                    className={`flex items-center gap-3 px-3 py-2.5 ${r.includi ? "" : "opacity-45"}`}
                  >
                    <input
                      type="checkbox"
                      checked={r.includi}
                      onChange={(e) => {
                        const v = e.target.checked;
                        setRighe((prec) =>
                          prec.map((x, j) => (j === i ? { ...x, includi: v } : x)),
                        );
                      }}
                      className="h-4 w-4 shrink-0 accent-[var(--accent)]"
                      aria-label={`Includi ${r.descrizione}`}
                    />

                    <span className="w-16 shrink-0 text-[12px] text-muted">{fmtDate(r.data)}</span>

                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-medium">
                        {r.descrizione || "(senza descrizione)"}
                      </span>
                      {r.duplicato && (
                        <span className="text-[11.5px] font-semibold text-muted">
                          già registrato
                        </span>
                      )}
                    </span>

                    <select
                      value={r.categoriaId ?? ""}
                      onChange={(e) => {
                        const v = e.target.value ? Number(e.target.value) : null;
                        setRighe((prec) =>
                          prec.map((x, j) => (j === i ? { ...x, categoriaId: v } : x)),
                        );
                      }}
                      className="field !w-auto shrink-0 !py-1 !text-[12.5px]"
                    >
                      <option value="">Senza categoria</option>
                      {(r.centesimi > 0 ? entrate : spese).map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.icon} {c.name}
                        </option>
                      ))}
                    </select>

                    <span
                      className={`tabular w-24 shrink-0 text-right text-[13.5px] font-bold ${
                        r.centesimi > 0 ? "up" : ""
                      }`}
                    >
                      {fmtCents(r.centesimi, { sign: true })}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="card flex flex-wrap items-end gap-3 p-4">
            <label className="min-w-[200px] flex-1">
              <span className="mb-1.5 block text-[13px] font-semibold text-muted">
                Su quale conto sono questi movimenti
              </span>
              <select
                value={accountId ?? ""}
                onChange={(e) => setAccountId(e.target.value ? Number(e.target.value) : null)}
                className="field"
              >
                <option value="">Non specificato</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            <button onClick={conferma} disabled={pending} className="btn btn-primary">
              {pending ? "Importo…" : `Importa ${selezionati.length} movimenti`}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function Scelta({
  etichetta,
  valore,
  intestazioni,
  onChange,
}: {
  etichetta: string;
  valore: number;
  intestazioni: string[];
  onChange: (v: number) => void;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[13px] font-semibold text-muted">{etichetta}</span>
      <select
        value={valore}
        onChange={(e) => onChange(Number(e.target.value))}
        className="field !text-[13px]"
      >
        <option value={-1}>— nessuna —</option>
        {intestazioni.map((h, i) => (
          <option key={i} value={i}>
            {h}
          </option>
        ))}
      </select>
    </label>
  );
}
