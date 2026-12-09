import PianoObbligazioni from "@/components/PianoObbligazioni";
import SezioneDormiente from "@/components/SezioneDormiente";
import Spiegazione from "@/components/Spiegazione";
import { proteggi } from "@/lib/blocco";
import { getSoldiFermi } from "@/lib/liquidita";
import { fmtCents, todayIso } from "@/lib/money";
import { BOLLO_CONTO_EUR, LOTTO_MINIMO_CENTS } from "@/lib/obbligazioni";
import { applicaRicorrenze } from "@/lib/ricorrenze";
import { dorme } from "@/lib/dormienti";
import { sezioneDi } from "@/lib/sezioni";

export const dynamic = "force-dynamic";

export default async function Obbligazioni() {
  await proteggi();

  if (dorme("obbligazioni")) {
    const s = sezioneDi("obbligazioni");
    if (s) return <SezioneDormiente nome={s.nome} titolo={s.titolo} aCosaServe={s.aCosaServe} />;
  }

  // Le scadenze arrivate diventano movimenti prima di guardare la liquidità:
  // se l'affitto di oggi non è ancora uscito, i soldi fermi sembrano di più.
  applicaRicorrenze();

  const soldi = getSoldiFermi();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[26px] font-bold tracking-tight">Obbligazioni</h1>
        <p className="text-[13.5px] text-muted">
          I soldi fermi sul conto, messi a rendere senza rischiare il capitale
        </p>
      </div>

      <PianoObbligazioni
        liquiditaCents={soldi.liquiditaCents}
        spesaMediaCents={soldi.spesaMediaCents}
        mesiUsati={soldi.mesiUsati}
        storicoCorto={soldi.storicoCorto}
        conti={soldi.conti}
        piano={soldi.piano}
        oggi={todayIso()}
      />

      {/* --------------------------------------------------------- che cosa è */}
      <Spiegazione titolo="Che cosa stai comprando" riassunto="Presti soldi, te li ridanno con gli interessi a una data che sai già. BOT, BTP e le versioni per i risparmiatori.">
        <div className="space-y-3 text-[13.5px] leading-relaxed text-muted">
          <p>
            Un&apos;obbligazione è un prestito che fai tu. Presti dei soldi allo Stato (o a
            un&apos;azienda) per un tempo deciso in partenza; alla scadenza te li ridà tutti, più gli
            interessi. Non è come un&apos;azione: il guadagno non dipende da come va il mercato,
            <strong> lo sai già il giorno in cui compri</strong>.
          </p>
          <ul className="space-y-2">
            <li>
              <strong className="text-ink">BOT</strong> — Buoni Ordinari del Tesoro, durata da 3 a
              12 mesi. Non pagano cedole: li compri sotto i 100 e alla scadenza ti tornano 100. La
              differenza è il guadagno.
            </li>
            <li>
              <strong className="text-ink">BTP</strong> — durano da 2 anni in su e ogni sei mesi ti
              pagano una cedola. Per la parte lunga della scala.
            </li>
            <li>
              <strong className="text-ink">BTP Italia e BTP Valore</strong> — pensati per i
              risparmiatori: si comprano solo nei giorni del collocamento, senza commissioni, e
              spesso danno un premio se li tieni fino alla fine.
            </li>
          </ul>
          <p>
            Si comprano a multipli di <strong>{fmtCents(LOTTO_MINIMO_CENTS)}</strong>: sotto quella
            cifra non si entra.
          </p>
        </div>
      </Spiegazione>

      {/* ------------------------------------------------------------ come si fa */}
      <Spiegazione titolo="Come si compra, in pratica" riassunto="I passaggi veri, dall'apertura del deposito titoli al giroconto da registrare qui.">
        <ol className="space-y-2.5 text-[13.5px] leading-relaxed text-muted">
          <Passo n={1}>
            Serve un <strong className="text-ink">deposito titoli</strong>: lo apri dalla tua banca,
            da Poste o da un broker online. Spesso è gratis; controlla il canone annuo, perché su
            cifre piccole si mangia il rendimento.
          </Passo>
          <Passo n={2}>
            Cerchi il titolo per <strong className="text-ink">ISIN</strong> (il codice che comincia
            per <span className="tabular">IT000…</span>) e guardi la data di scadenza: dev&apos;essere
            quella del gradino che stai comprando.
          </Passo>
          <Passo n={3}>
            Puoi prenotarlo <strong className="text-ink">in asta</strong> — di solito qualche giorno
            prima dell&apos;emissione, con commissioni calmierate per legge — oppure comprarlo{" "}
            <strong className="text-ink">sul MOT</strong> in qualsiasi momento, al prezzo di
            mercato.
          </Passo>
          <Passo n={4}>
            Alla scadenza non devi fare niente: i soldi tornano sul conto da soli, tasse già
            trattenute. Quel giorno decidi se ricomprare (rifacendo il gradino più lungo) o
            tenerteli.
          </Passo>
        </ol>
        <p className="mt-3 text-[13px] leading-relaxed text-muted">
          Quando compri, registra qui in app il bonifico verso il deposito titoli come{" "}
          <strong>giroconto</strong>: i saldi restano veri e questa pagina smette di contare quei
          soldi fra quelli fermi.
        </p>
      </Spiegazione>

      {/* ---------------------------------------------------------- tasse e costi */}
      <Spiegazione titolo="Tasse e costi, senza sorprese" riassunto="12,5% sui titoli di Stato invece del 26%, più bollo e commissioni.">
        <ul className="space-y-2 text-[13.5px] leading-relaxed text-muted">
          <li>
            <strong className="text-ink">12,5% sugli interessi</strong> dei titoli di Stato italiani
            (e di quelli dei paesi in white list). È meno della metà del 26% che paghi su conti
            deposito e obbligazioni di banche e aziende: a parità di rendimento lordo, in tasca ti
            resta di più.
          </li>
          <li>
            <strong className="text-ink">0,20% l&apos;anno di bollo</strong> sul deposito titoli,
            calcolato su quanto ci tieni dentro. Sul conto corrente invece paghi{" "}
            {BOLLO_CONTO_EUR.toLocaleString("it-IT", { minimumFractionDigits: 2 })} € l&apos;anno se
            la giacenza media supera i 5.000 €.
          </li>
          <li>
            <strong className="text-ink">Commissioni</strong> del broker sull&apos;acquisto. In asta
            hanno un tetto fissato per decreto e crescono con la durata del titolo; sul mercato le
            decide il tuo intermediario. Alla scadenza, invece, non paghi niente.
          </li>
          <li>
            Le tasse le trattiene la banca: i titoli di Stato non vanno messi in dichiarazione.
          </li>
        </ul>
      </Spiegazione>

      {/* ------------------------------------------------------------- i rischi */}
      <Spiegazione titolo="Cosa può andare storto" riassunto="Vendere prima della scadenza, l'inflazione, chi non restituisce.">
        <ul className="space-y-2 text-[13.5px] leading-relaxed text-muted">
          <li>
            <strong className="text-ink">Se vendi prima della scadenza</strong> incassi il prezzo di
            quel giorno, che può essere sotto quello che hai pagato: quando i tassi salgono, i
            titoli già emessi scendono. Portandolo a scadenza il problema non esiste — per questo il
            cuscinetto va lasciato sul conto.
          </li>
          <li>
            <strong className="text-ink">L&apos;inflazione</strong>. Se i prezzi salgono più del
            rendimento, i soldi tornano indietro tutti ma comprano meno di prima. Vale anche, e
            peggio, per i soldi fermi sul conto.
          </li>
          <li>
            <strong className="text-ink">Chi ha preso in prestito</strong> deve restituire. Per lo
            Stato italiano è un rischio remoto ma non zero; per un&apos;azienda è molto più
            concreto, ed è il motivo per cui rende di più.
          </li>
          <li>
            <strong className="text-ink">Fermare tutto sulla stessa data</strong> è la cosa che la
            scala evita: se fra sei mesi i tassi sono migliori, una parte dei soldi è già libera per
            approfittarne.
          </li>
        </ul>
      </Spiegazione>

      {/* -------------------------------------------------------- le alternative */}
      <Spiegazione titolo="Le alternative, per confronto" riassunto="Conto deposito, fondo monetario, ETF obbligazionario: cosa cambia.">
        <ul className="space-y-2 text-[13.5px] leading-relaxed text-muted">
          <li>
            <strong className="text-ink">Conto deposito vincolato</strong> — semplicissimo, parte da
            poche centinaia di euro, ma gli interessi sono tassati al 26% e i soldi sono bloccati
            fino alla fine del vincolo.
          </li>
          <li>
            <strong className="text-ink">Fondo o ETF monetario</strong> — si vende quando vuoi, non
            ha scadenza e quindi neanche un rendimento garantito; il costo del fondo si somma alle
            tasse.
          </li>
          <li>
            <strong className="text-ink">ETF obbligazionario</strong> — comodo per importi piccoli,
            ma il prezzo oscilla ogni giorno: qui il capitale non è protetto come in un titolo
            portato a scadenza.
          </li>
        </ul>
      </Spiegazione>

      <p className="px-1 pb-2 text-[12.5px] leading-relaxed text-muted">
        Questa pagina fa i conti, non dà consigli: i rendimenti sono le ipotesi che hai scritto tu e
        il risultato vero dipende dai prezzi del giorno in cui compri. Le percentuali di imposta e
        bollo sono quelle in vigore per le persone fisiche; per una scelta importante parlane con
        chi ti segue.
      </p>
    </div>
  );
}

function Passo({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-accent-soft text-[12px] font-bold text-accent">
        {n}
      </span>
      <span className="min-w-0 flex-1">{children}</span>
    </li>
  );
}
