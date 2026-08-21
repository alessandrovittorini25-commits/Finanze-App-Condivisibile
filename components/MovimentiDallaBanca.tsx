"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { registraDaBanca, scartaDaBanca, scartaPrimaDi, sincronizzaBanche } from "@/lib/actions";
import { fmtCents, fmtDate } from "@/lib/money";
import { DeleteButton, FormError } from "./ui";

type InArrivo = {
  riferimento: string;
  banca: string;
  contoApp: string;
  data: string;
  descrizione: string;
  centesimi: number;
  categoriaId: number | null;
  sospeso: boolean;
  duplicato: boolean;
};

type Riga = InArrivo & { includi: boolean };

/**
 * I movimenti che la banca ha mandato da sola, in attesa di un tocco.
 *
 * Qui arriva solo quello su cui c'è **davvero qualcosa da decidere**: i
 * movimenti riconosciuti senza margine di dubbio li registra da solo il motore
 * di sottofondo (le regole stanno in `lib/autoconferma.ts`). Restano questi —
 * quelli senza categoria, ancora in sospeso in banca, o che somigliano a
 * qualcosa che hai già scritto tu.
 */
export default function MovimentiDallaBanca({
  movimenti,
  categorie,
}: {
  movimenti: InArrivo[];
  categorie: Array<{ id: number; name: string; kind: string }>;
}) {
  const [righe, setRighe] = useState<Riga[]>(() =>
    movimenti.map((m) => ({ ...m, includi: !m.sospeso && !m.duplicato })),
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  // Le righe arrivano dal server: quando ne compaiono di nuove va rifatto lo
  // stato, altrimenti resterebbe fermo a quelle di prima.
  const visti = useRef("");
  useEffect(() => {
    const firma = movimenti.map((m) => m.riferimento).join("|");
    if (firma === visti.current) return;
    visti.current = firma;
    setRighe(movimenti.map((m) => ({ ...m, includi: !m.sospeso && !m.duplicato })));
  }, [movimenti]);

  if (righe.length === 0) return null;

  const scelte = righe.filter((r) => r.includi);
  const sospesi = righe.filter((r) => r.sospeso).length;
  const doppi = righe.filter((r) => r.duplicato).length;

  function aggiorna(rif: string, patch: Partial<Riga>) {
    setRighe((r) => r.map((x) => (x.riferimento === rif ? { ...x, ...patch } : x)));
  }

  function conferma() {
    setError(null);
    start(async () => {
      const res = await registraDaBanca(
        scelte.map((r) => ({
          riferimento: r.riferimento,
          data: r.data,
          descrizione: r.descrizione,
          centesimi: r.centesimi,
          categoriaId: r.categoriaId,
        })),
      );
      if (!res.ok) {
        setError(res.error ?? "Non ha funzionato.");
        return;
      }
      setRighe((r) => r.filter((x) => !x.includi));
    });
  }

  return (
    <section className="card overflow-hidden border-accent/40">
      <div className="border-b bg-accent-soft px-4 py-3">
        <h2 className="text-[15px] font-bold text-accent">
          {righe.length} {righe.length === 1 ? "movimento arrivato" : "movimenti arrivati"} dalla
          banca
        </h2>
        <p className="text-[12.5px] leading-relaxed text-muted">
          Categorie già indovinate: correggi quelle sbagliate e conferma.
          {doppi > 0 &&
            ` ${doppi === 1 ? "Uno somiglia" : `${doppi} somigliano`} a movimenti già inseriti a mano: ${doppi === 1 ? "l'ho lasciato" : "li ho lasciati"} fuori.`}
          {sospesi > 0 &&
            ` ${sospesi === 1 ? "Uno è ancora in sospeso" : `${sospesi} sono ancora in sospeso`}: l'importo può ancora cambiare.`}
        </p>
      </div>

      {/* Alla prima connessione la banca manda mesi di storia che quasi
          sempre non interessa. Un taglio solo, e non torna più. */}
      <TaglioStorico
        piuVecchio={righe[righe.length - 1]?.data ?? ""}
        piuRecente={righe[0]?.data ?? ""}
        quanti={righe.length}
      />

      <ul className="max-h-[60vh] divide-y overflow-y-auto">
        {righe.map((r) => (
          <li
            key={r.riferimento}
            className={`px-4 py-2.5 ${r.includi ? "" : "bg-surface-2 opacity-60"}`}
          >
            <div className="flex items-start gap-2.5">
              <input
                type="checkbox"
                checked={r.includi}
                onChange={(e) => aggiorna(r.riferimento, { includi: e.target.checked })}
                className="mt-1 h-4 w-4 shrink-0"
                aria-label={`Includi ${r.descrizione}`}
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-[13px] font-medium">{r.descrizione}</span>
                  <span
                    className={`tabular shrink-0 text-[13px] font-bold ${r.centesimi > 0 ? "up" : ""}`}
                  >
                    {fmtCents(r.centesimi, { sign: true })}
                  </span>
                </div>

                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <span className="text-[11.5px] text-muted">
                    {fmtDate(r.data)} · {r.contoApp || r.banca}
                  </span>
                  <select
                    value={r.categoriaId ?? ""}
                    onChange={(e) =>
                      aggiorna(r.riferimento, {
                        categoriaId: e.target.value ? Number(e.target.value) : null,
                      })
                    }
                    className="field !w-auto !py-0.5 !text-[11.5px]"
                  >
                    <option value="">senza categoria</option>
                    {categorie
                      .filter((c) => c.kind === (r.centesimi > 0 ? "income" : "expense"))
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                  </select>
                  {r.duplicato && (
                    <span className="text-[11.5px] text-accent">forse già inserito</span>
                  )}
                  {r.sospeso && <span className="text-[11.5px] text-accent">in sospeso</span>}
                  <DeleteButton
                    iconOnly
                    label="Scarta"
                    onConfirm={async () => {
                      await scartaDaBanca(r.riferimento);
                      setRighe((x) => x.filter((y) => y.riferimento !== r.riferimento));
                    }}
                  />
                </div>
              </div>
            </div>
          </li>
        ))}
      </ul>

      <div className="border-t px-4 py-3">
        <FormError>{error}</FormError>
        <button
          onClick={conferma}
          disabled={pending || scelte.length === 0}
          className="btn btn-primary w-full"
        >
          {pending
            ? "Registro…"
            : scelte.length === 0
              ? "Non hai selezionato niente"
              : `Registra ${scelte.length} ${scelte.length === 1 ? "movimento" : "movimenti"}`}
        </button>
        <p className="mt-2 text-[12px] leading-relaxed text-muted">
          Le categorie che correggi qui l&apos;app se le ricorda: col tempo ne sbaglia sempre meno.
        </p>
      </div>
    </section>
  );
}

/**
 * «Prendi solo da qui in poi». Non si limita a nascondere le righe vecchie:
 * sposta il punto di partenza dei conti, così al controllo successivo la banca
 * non le ripropone.
 */
function TaglioStorico({
  piuVecchio,
  piuRecente,
  quanti,
}: {
  piuVecchio: string;
  piuRecente: string;
  quanti: number;
}) {
  const [aperto, setAperto] = useState(false);
  // Il primo giorno del mese più recente, non oggi: proporre oggi vuol dire
  // proporre di buttare via tutto, ed è la scelta che fa più danni.
  const [data, setData] = useState(() => `${(piuRecente || piuVecchio).slice(0, 7)}-01`);
  const [pending, start] = useTransition();

  // Con pochi movimenti recenti non c'è niente da tagliare: sarebbe rumore.
  if (quanti < 15 || !piuVecchio) return null;

  return (
    <div className="border-b bg-surface-2 px-4 py-2.5">
      {!aperto ? (
        <button onClick={() => setAperto(true)} className="btn btn-ghost w-full text-[13px]">
          Sono {quanti}: prendi solo da una certa data in poi →
        </button>
      ) : (
        <div className="space-y-2">
          <p className="text-[12.5px] leading-relaxed text-muted">
            Il più vecchio è del <strong>{fmtDate(piuVecchio)}</strong>, il più recente del{" "}
            <strong>{fmtDate(piuRecente)}</strong>. Quelli precedenti alla data che scegli
            spariscono da qui e la banca smette di riproporli.
          </p>
          <p className="text-[12.5px] leading-relaxed text-muted">
            Non è definitivo: da <strong>Impostazioni → Banche</strong> puoi rimettere indietro la
            data e tornano.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              value={data}
              onChange={(e) => setData(e.target.value)}
              className="field !w-auto !py-1 !text-[12.5px]"
              aria-label="Prendi i movimenti da"
            />
            <button
              onClick={() =>
                start(async () => {
                  await scartaPrimaDi(data);
                  setAperto(false);
                })
              }
              disabled={pending}
              className="btn btn-primary px-3 py-1 text-[12.5px]"
            >
              {pending ? "Tolgo…" : "Prendi solo da qui"}
            </button>
            <button
              onClick={() => setAperto(false)}
              className="btn btn-ghost px-3 py-1 text-[12.5px]"
            >
              Annulla
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Va a bussare alle banche dopo che la pagina è comparsa, non prima: bloccare
 * il caricamento per dieci secondi in attesa della banca sarebbe insopportabile.
 * La chiamata si autolimita da sola, quindi non parte a ogni visita.
 */
export function ControlloBanche() {
  const fatto = useRef(false);
  useEffect(() => {
    if (fatto.current) return;
    fatto.current = true;
    sincronizzaBanche().catch(() => {});
  }, []);
  return null;
}
