"use client";

import { useEffect, useState, useTransition } from "react";
import {
  abbinaAutomaticamente,
  abbinaContoBanca,
  bancheDisponibili,
  collegaBanca,
  completaCollegamento,
  impostaDal,
  ripescaScartato,
  scollegaBanca,
  sincronizzaBanche,
} from "@/lib/actions";
import { fmtCents, fmtDate, todayIso } from "@/lib/money";
import { permessiInScadenza } from "@/lib/scadenze";
import type { MovimentoRifiutato } from "@/lib/queries";
import { IconPlus, IconRefresh } from "./icons";
import { DeleteButton, Empty, FormError, Modal } from "./ui";

type BancaScelta = { nome: string; paese: string; logo: string; giorniMax: number; beta: boolean };

type ContoCollegato = {
  id: number;
  linkId: number;
  banca: string;
  iban: string;
  nome: string;
  valuta: string;
  accountId: number | null;
  accountName: string | null;
  ultimoSync: string;
  validoFino: string;
  dal: string;
};

type Props = {
  conti: ContoCollegato[];
  contiApp: Array<{ id: number; name: string }>;
  scartati: MovimentoRifiutato[];
  stato: {
    configurato: boolean;
    attiva?: boolean;
    ritorno?: string;
    errore?: string;
    ultimoControllo?: string;
    erroriUltimoControllo?: string;
  };
};

/**
 * Collegamento diretto alle banche. L'app legge i movimenti e basta: il
 * permesso è di sola lettura, l'accesso lo fai sul sito della banca e scade
 * da solo dopo qualche mese.
 */
export default function Banche({ conti, contiApp, scartati, stato }: Props) {
  const [collega, setCollega] = useState(false);
  const [errore, setErrore] = useState<string | null>(null);
  const [esito, setEsito] = useState<string | null>(null);
  const [caricando, setCaricando] = useState(false);

  const abbinati = conti.filter((c) => c.accountId !== null).length;
  // Le valute secondarie di un conto multivaluta non contano: nessuno si
  // aspetta di abbinare i dollari se non ci tiene dei dollari.
  const daAbbinare = conti.filter((c) => c.accountId === null && c.valuta === "EUR").length;

  async function abbinaTutti() {
    setErrore(null);
    setEsito(null);
    setCaricando(true);
    const res = await abbinaAutomaticamente();
    setCaricando(false);
    if (!res.ok) {
      setErrore(res.error ?? "Non ha funzionato.");
      return;
    }
    const n = res.fatti ?? 0;
    setEsito(
      n === 0
        ? "Nessun nome abbastanza chiaro: scegli tu dai menù qui sopra."
        : `Abbinati ${n} cont${n === 1 ? "o" : "i"}. Controlla che sia giusto — puoi sempre cambiarlo.`,
    );
  }

  /** Il controllo avviene da solo ogni sei ore: questo serve a non aspettare. */
  async function controllaAdesso() {
    setErrore(null);
    setEsito(null);
    setCaricando(true);
    const res = await sincronizzaBanche(true);
    setCaricando(false);
    if (!res.ok) {
      setErrore(res.error ?? "Non ha funzionato.");
      return;
    }
    const n = res.nuovi ?? 0;
    setEsito(
      n === 0
        ? "Niente di nuovo: sei già in pari."
        : `${n} ${n === 1 ? "movimento nuovo" : "movimenti nuovi"} — li trovi in cima a Movimenti.`,
    );
    if (res.errori?.length) setErrore(res.errori.join(" · "));
  }

  return (
    <section className="card overflow-hidden">
      <div className="flex items-center gap-3 border-b px-4 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-bold">Banche</h2>
          <p className="text-[12.5px] text-muted">
            {conti.length === 0
              ? "Scarica i movimenti direttamente dal conto"
              : `${conti.length} cont${conti.length === 1 ? "o" : "i"} collegat${conti.length === 1 ? "o" : "i"}`}
          </p>
        </div>
        {stato.configurato && !stato.errore && (
          <button
            onClick={() => setCollega(true)}
            className="btn btn-primary px-3 py-1.5 text-[13px]"
          >
            <IconPlus className="h-4 w-4" />
            Collega
          </button>
        )}
      </div>

      {!stato.configurato ? (
        <ComeSiAttiva />
      ) : stato.errore ? (
        <p className="px-4 py-3.5 text-[13px] leading-relaxed down">{stato.errore}</p>
      ) : (
        <>
          {conti.length === 0 ? (
            <div className="px-4 py-3.5">
              <p className="text-[13px] leading-relaxed text-muted">
                Colleghi il conto una volta e da lì in poi i movimenti arrivano da soli, con data,
                importo e descrizione già a posto. Il permesso è di{" "}
                <strong>sola lettura</strong>: nessuno può disporre pagamenti, nemmeno l&apos;app.
              </p>
            </div>
          ) : (
            <ul className="divide-y">
              {conti.map((c) => (
                <li key={c.id} className="px-4 py-3">
                  <span className="truncate text-[14.5px] font-semibold">
                    {c.banca}
                    {/* Alcune banche danno lo stesso IBAN una volta per valuta:
                        senza questo si vedrebbero righe identiche. */}
                    <span className="ml-1.5 text-[12px] font-normal text-muted">{c.valuta}</span>
                  </span>

                  <p className="truncate font-mono text-[11.5px] text-muted">
                    {c.iban || c.nome || "—"}
                  </p>

                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {c.valuta === "EUR" && (
                      <>
                        <label className="text-[12px] text-muted">Registra sul conto</label>
                        <SceltaConto conto={c} contiApp={contiApp} />
                      </>
                    )}
                    <DeleteButton
                      iconOnly
                      label={`Scollega ${c.banca}`}
                      onConfirm={() => scollegaBanca(c.linkId)}
                    />
                  </div>

                  {c.valuta !== "EUR" ? (
                    <p className="mt-1 text-[11.5px] text-accent">
                      Conto in {c.valuta}: non viene scaricato. L&apos;app tiene tutto in euro, e
                      un movimento in {c.valuta} ci finirebbe dentro col numero sbagliato.
                    </p>
                  ) : c.accountId === null ? (
                    <p className="mt-1 text-[11.5px] text-accent">
                      Finché non scegli il conto, questo resta fuori dai controlli.
                    </p>
                  ) : (
                    <>
                      <DataDiPartenza conto={c} />
                      <p className="mt-1 text-[11.5px] text-muted">
                        {c.ultimoSync
                          ? `Ultimo controllo ${fmtDate(c.ultimoSync)}`
                          : "Mai controllato finora"}
                        {c.validoFino && ` · permesso valido fino al ${fmtDate(c.validoFino)}`}
                      </p>
                      <AvvisoScadenza banca={c.banca} validoFino={c.validoFino} />
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}

          {daAbbinare > 0 && (
            <div className="border-t bg-accent-soft px-4 py-3">
              <p className="text-[13px] leading-relaxed">
                <strong>
                  {daAbbinare === 1
                    ? "Un conto non è ancora abbinato"
                    : `${daAbbinare} conti non sono ancora abbinati`}
                  .
                </strong>{" "}
                La banca dice «esiste il conto IT77…»; quale dei tuoi sia, lo sai solo tu. Posso
                provare a indovinare dai nomi.
              </p>
              <button
                onClick={abbinaTutti}
                disabled={caricando}
                className="btn btn-primary mt-2 w-full text-[13px]"
              >
                Abbina automaticamente
              </button>
            </div>
          )}

          {abbinati > 0 && (
            <div className="border-t px-4 py-3">
              <button
                onClick={controllaAdesso}
                disabled={caricando}
                className="btn btn-ghost w-full text-[13px]"
              >
                <IconRefresh className="h-4 w-4" />
                {caricando ? "Chiedo alle banche…" : "Controlla adesso"}
              </button>
            </div>
          )}

          {(esito || errore) && (
            <div className="border-t px-4 py-3">
              {esito && <p className="text-[12.5px] text-accent">{esito}</p>}
              <FormError>{errore}</FormError>
            </div>
          )}

          {/* Un controllo automatico fallito non ha nessuno a cui dirlo sul
              momento: se non comparisse qui, resterebbe un guasto invisibile. */}
          {stato.erroriUltimoControllo && (
            <p className="border-t bg-[color-mix(in_srgb,var(--down)_10%,transparent)] px-4 py-2.5 text-[12.5px] leading-relaxed">
              <strong className="down">L&apos;ultimo controllo non è riuscito.</strong>{" "}
              {stato.erroriUltimoControllo} Riprova con «Controlla adesso»; l&apos;app ritenta
              comunque da sola entro venti minuti.
            </p>
          )}

          <p className="border-t px-4 py-2.5 text-[12px] leading-relaxed text-muted">
            L&apos;app controlla le banche <strong>ogni sei ore</strong>, quando apri Movimenti — è
            l&apos;apertura della pagina a far scattare il controllo, non un orologio. Se un
            tentativo va male, riprova dopo venti minuti invece che dopo sei ore. Il pulsante qui
            sopra serve a non aspettare il turno.
          </p>

          <Rifiutati righe={scartati} />

          <p className="border-t px-4 py-2.5 text-[12px] leading-relaxed text-muted">
            Il collegamento passa da Enable Banking, l&apos;intermediario autorizzato che parla con
            le banche. Le credenziali della banca non passano mai dall&apos;app: le digiti sul sito
            della banca. Ogni sei mesi circa la banca chiede di riautorizzare — è una regola
            europea, non un limite dell&apos;app.
          </p>
        </>
      )}

      <Modal open={collega} onClose={() => setCollega(false)} title="Collega una banca">
        <FormCollega onDone={() => setCollega(false)} />
      </Modal>

    </section>
  );
}

/* --------------------------------------------------------------- rifiutati */

/**
 * I movimenti della banca che hai buttato via, e il modo per tornare indietro.
 *
 * Prima cancellare un movimento arrivato dalla banca non bastava: al controllo
 * dopo tornava, perché l'app riconosceva i già visti solo guardando i
 * movimenti registrati — cancellato quello, per lei era nuovo. Adesso resta
 * fuori per sempre, e proprio per questo deve esserci un elenco: una scelta
 * definitiva fatta con un tocco va poter essere disfatta.
 */
function Rifiutati({ righe }: { righe: MovimentoRifiutato[] }) {
  const [pending, start] = useTransition();
  if (righe.length === 0) return null;

  return (
    <details className="group border-t">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-2.5 text-[12.5px] font-semibold text-muted hover:text-ink">
        <span>
          {righe.length === 1
            ? "Un movimento rifiutato"
            : `${righe.length} movimenti rifiutati`}
        </span>
        <span className="text-[11.5px] font-normal">apri</span>
      </summary>

      <div className="px-4 pb-3">
        <p className="text-[12px] leading-relaxed text-muted">
          Questi la banca li ha mandati e non entrano nei conti: o li hai tolti tu, o sono i
          pezzi di un acquisto che avevi già registrato — un acquisto di titoli da 520 € che la
          banca pubblica come 130 + 390, e che registrandoli conteresti due volte. Non te li
          riproporrà più, nemmeno registrandoli da sola. Se è uno che invece ti serve, rimettilo
          in attesa: torna al prossimo controllo.
        </p>

        <ul className="mt-2 divide-y rounded-xl border">
          {righe.map((r) => (
            <li key={r.riferimento} className="flex items-center gap-3 px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium">
                  {r.descrizione || "senza descrizione"}
                </p>
                <p className="text-[11.5px] text-muted">
                  {fmtDate(r.data)} ·{" "}
                  {r.motivo === "già contato"
                    ? "pezzo di un acquisto che avevi già registrato tu"
                    : r.motivo === "scartato"
                      ? "scartato dall’elenco"
                      : "cancellato da Movimenti"}
                </p>
              </div>
              <span className="tabular shrink-0 text-[13px] font-semibold">
                {fmtCents(r.centesimi, { sign: true })}
              </span>
              <button
                onClick={() => start(async () => void (await ripescaScartato(r.riferimento)))}
                disabled={pending}
                className="btn btn-ghost shrink-0 px-2.5 py-1 text-[12px]"
              >
                Rimetti in attesa
              </button>
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}

/* ------------------------------------------------------------ prima volta */

function ComeSiAttiva() {
  return (
    <div className="px-4 py-3.5 text-[13px] leading-relaxed text-muted">
      <p>
        Per collegare i conti serve una chiave gratuita di{" "}
        <strong className="text-ink">Enable Banking</strong>, l&apos;intermediario autorizzato che
        parla con le banche.
      </p>
      <ol className="mt-2 list-decimal space-y-1 pl-5">
        <li>
          Iscriviti su enablebanking.com e registra un&apos;applicazione in <em>Production</em>
        </li>
        <li>Attivala con «Activate by linking accounts», collegando i tuoi conti</li>
        <li>
          Metti il file <code>.pem</code> che ti scarica dentro la cartella <code>data/</code>
        </li>
      </ol>
      <p className="mt-2">
        Il file <code>.pem</code> è una chiave: va tenuto lì e basta, non va mai condiviso.
      </p>
    </div>
  );
}

/* ------------------------------------------------------- data di partenza */

/**
 * Da quando in poi guardare. Si può **anche riabbassare**: se hai tagliato
 * troppo, i movimenti tornano — la banca li ha sempre avuti, eravamo noi ad
 * aver smesso di chiederli.
 */
function DataDiPartenza({ conto }: { conto: ContoCollegato }) {
  const [pending, start] = useTransition();

  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-2">
      <label className="text-[11.5px] text-muted">Prendi i movimenti dal</label>
      <input
        type="date"
        key={conto.dal || "vuoto"}
        defaultValue={conto.dal}
        disabled={pending}
        onChange={(e) =>
          start(async () => {
            await impostaDal(conto.id, e.target.value);
          })
        }
        className="field !w-auto !py-0.5 !text-[11.5px]"
      />
      {!conto.dal && <span className="text-[11.5px] text-muted">(ultimi 90 giorni)</span>}
      {conto.dal && (
        <button
          onClick={() => start(async () => void (await impostaDal(conto.id, "")))}
          disabled={pending}
          className="text-[11.5px] text-accent hover:underline"
        >
          togli il limite
        </button>
      )}
    </div>
  );
}

/* ---------------------------------------------------------- scelta conto */

function SceltaConto({
  conto,
  contiApp,
}: {
  conto: ContoCollegato;
  contiApp: Array<{ id: number; name: string }>;
}) {
  const [pending, start] = useTransition();

  return (
    <select
      // La chiave contiene l'abbinamento: quando cambia da fuori — è quello
      // che fa l'abbinamento automatico — React rifà il menù invece di
      // lasciarlo su «scegli» pur essendo già abbinato.
      key={conto.accountId ?? "nessuno"}
      defaultValue={conto.accountId ?? ""}
      disabled={pending}
      onChange={(e) => {
        const v = e.target.value;
        start(async () => {
          await abbinaContoBanca(conto.id, v ? Number(v) : null);
        });
      }}
      className="field !w-auto !py-1 !text-[12.5px]"
    >
      <option value="">— scegli —</option>
      {contiApp.map((a) => (
        <option key={a.id} value={a.id}>
          {a.name}
        </option>
      ))}
    </select>
  );
}

/* ------------------------------------------------------------- collegamento */

function FormCollega({ onDone }: { onDone: () => void }) {
  const [banche, setBanche] = useState<BancaScelta[] | null>(null);
  const [cerca, setCerca] = useState("");
  const [scelta, setScelta] = useState<BancaScelta | null>(null);
  const [url, setUrl] = useState("");
  const [errore, setErrore] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    bancheDisponibili("IT").then(setBanche);
  }, []);

  function vai(b: BancaScelta) {
    setErrore(null);
    const fd = new FormData();
    fd.set("banca", b.nome);
    fd.set("paese", b.paese);
    fd.set("giorni", String(b.giorniMax));
    start(async () => {
      const res = await collegaBanca(fd);
      if (!res.ok || !res.url) {
        setErrore(res.error ?? "Non ha funzionato.");
        return;
      }
      setScelta(b);
      setUrl(res.url);
    });
  }

  function completa(fd: FormData) {
    setErrore(null);
    start(async () => {
      const res = await completaCollegamento(fd);
      if (!res.ok) {
        setErrore(res.error ?? "Non ha funzionato.");
        return;
      }
      onDone();
    });
  }

  /* passo 2: si torna dalla banca con l'indirizzo da incollare */
  if (scelta) {
    return (
      <div className="space-y-4">
        <ol className="space-y-3 text-[13px] leading-relaxed">
          <li>
            <a
              href={url}
              target="_blank"
              rel="noreferrer"
              className="btn btn-primary w-full justify-center"
            >
              Apri {scelta.nome} e autorizza
            </a>
          </li>
          <li className="text-muted">
            Fai l&apos;accesso come al solito e conferma la lettura dei movimenti. Alcune banche
            (buddybank, Postepay) chiedono invece di confermare dalla <strong>loro app</strong>, con
            un codice mostrato a schermo.
          </li>
          <li className="text-muted">
            Alla fine ti ritrovi su una pagina di GitHub: <strong>copia tutto l&apos;indirizzo</strong>{" "}
            dalla barra del browser e incollalo qui sotto.
          </li>
        </ol>

        <form action={completa} className="space-y-3">
          <input
            name="url"
            placeholder="https://gist.github.com/…?code=…"
            autoComplete="off"
            spellCheck={false}
            required
            autoFocus
            className="field font-mono !text-[12.5px]"
          />
          <FormError>{errore}</FormError>
          <button type="submit" disabled={pending} className="btn btn-primary w-full">
            {pending ? "Collego…" : "Completa il collegamento"}
          </button>
        </form>

        <button
          onClick={() => {
            setScelta(null);
            setUrl("");
          }}
          className="btn btn-ghost w-full text-[13px]"
        >
          Scegli un&apos;altra banca
        </button>
      </div>
    );
  }

  /* passo 1: quale banca */
  const filtrate = (banche ?? []).filter((b) =>
    b.nome.toLowerCase().includes(cerca.trim().toLowerCase()),
  );

  return (
    <div className="space-y-3">
      <input
        value={cerca}
        onChange={(e) => setCerca(e.target.value)}
        placeholder="Cerca la tua banca…"
        autoFocus
        className="field"
      />

      <FormError>{errore}</FormError>

      {banche === null ? (
        <p className="py-6 text-center text-[13px] text-muted">Carico l&apos;elenco…</p>
      ) : filtrate.length === 0 ? (
        <Empty
          icon="🏦"
          title="Nessuna banca con questo nome"
          hint="Prova con una parola sola, per esempio «intesa» o «poste»."
        />
      ) : (
        <ul className="max-h-[46vh] divide-y overflow-y-auto rounded-xl border">
          {filtrate.map((b) => (
            <li key={`${b.nome}-${b.paese}`}>
              <button
                onClick={() => vai(b)}
                disabled={pending}
                className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left hover:bg-surface-2 disabled:opacity-50"
              >
                {b.logo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={b.logo} alt="" className="h-6 w-6 shrink-0 rounded object-contain" />
                ) : (
                  <span className="h-6 w-6 shrink-0" />
                )}
                <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium">{b.nome}</span>
                {b.beta && <span className="shrink-0 text-[11px] text-muted">in prova</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** In rosso quando il permesso della banca scade fra poco o è già scaduto. */
function AvvisoScadenza({ banca, validoFino }: { banca: string; validoFino: string }) {
  const s = permessiInScadenza([{ banca, validoFino }], todayIso())[0];
  if (!s) return null;
  return (
    <p className="mt-1 text-[11.5px] font-medium text-accent">
      {s.giorni < 0
        ? "Permesso scaduto: i movimenti di questo conto non arrivano più."
        : s.giorni === 0
          ? "Il permesso scade oggi."
          : `Il permesso scade fra ${s.giorni} ${s.giorni === 1 ? "giorno" : "giorni"}.`}{" "}
      Rinnovalo collegando di nuovo {banca} qui sopra: i movimenti già registrati restano dove
      sono.
    </p>
  );
}
