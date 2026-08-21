import { all } from "./db";
import { assetKey, getPriceOn, getQuotes } from "./prices";
import type { Asset, Trade } from "./types";

/**
 * Conti per la dichiarazione dei redditi.
 *
 * ATTENZIONE — questo file NON è una consulenza fiscale. Mette in ordine i tuoi
 * dati e fa i conti in modo trasparente e verificabile, così che tu (o il tuo
 * commercialista) possiate controllarli riga per riga. Le scelte fatte sono
 * documentate qui sotto e vanno confermate da un professionista.
 *
 * Criterio adottato: **LIFO** (last in, first out). Nel regime dichiarativo
 * — quello di chi tiene le cripto su exchange esteri o in autocustodia, senza
 * un intermediario italiano che faccia da sostituto d'imposta — l'art. 67
 * co. 1-bis del TUIR prevede che si considerino cedute per prime le
 * cripto-attività acquistate più di recente. Il costo medio ponderato, che
 * l'app usa nella pagina Investimenti per misurare l'andamento, vale invece
 * nel regime amministrato.
 */

/** Aliquota dell'imposta sostitutiva per anno d'imposta. */
export function aliquota(anno: number): number {
  // Legge di Bilancio 2025: soglia di esenzione di 2.000 € abolita dal 2025,
  // aliquota portata dal 26% al 33% sulle plusvalenze realizzate dal 2026.
  return anno >= 2026 ? 33 : 26;
}

export type LottoConsumato = {
  dataAcquisto: string;
  quantita: number;
  costoUnitario: number;
};

export type Cessione = {
  data: string;
  simbolo: string;
  nome: string;
  quantita: number;
  /** Valore di realizzo: quanto hai incassato (o quanto valeva ciò che hai pagato). */
  corrispettivo: number;
  /** Costo delle quote cedute, calcolato in LIFO. */
  costo: number;
  plusvalenza: number;
  motivo: string;
  lotti: LottoConsumato[];
};

export type Giacenza = {
  simbolo: string;
  nome: string;
  quantita: number;
  prezzoFine: number | null;
  valoreFine: number | null;
};

export type RiepilogoFiscale = {
  anno: number;
  aliquota: number;
  cessioni: Cessione[];
  plusvalenzeLorde: number;
  minusvalenze: number;
  saldoNetto: number;
  impostaStimata: number;
  giacenze: Giacenza[];
  valoreFineAnno: number;
  /** Uscite non considerate cessioni (spostamenti fra portafogli propri). */
  escluse: Array<{ data: string; simbolo: string; quantita: number; motivo: string }>;
  /** Righe che meritano un occhio: costo zero, prezzo mancante… */
  daControllare: string[];
  anniDisponibili: number[];
};

type Lotto = { data: string; quantita: number; costoUnitario: number };

const fmtNum = (n: number) =>
  n.toLocaleString("it-IT", { maximumFractionDigits: 8 });

/**
 * Ricostruisce le cessioni di un anno con il criterio LIFO.
 * Scorre tutta la storia dall'inizio, perché il costo delle quote vendute
 * quest'anno dipende da come si sono accumulati gli acquisti negli anni prima.
 */
export async function calcolaFisco(anno: number): Promise<RiepilogoFiscale> {
  // Solo cripto-attività: azioni ed ETF comprati tramite un broker italiano
  // sono in regime amministrato, dove è la banca a fare da sostituto d'imposta
  // e a dichiarare tutto per conto tuo.
  const assets = all<Asset>("SELECT * FROM assets WHERE kind = 'crypto' ORDER BY symbol");
  const trades = all<Trade>("SELECT * FROM trades ORDER BY date, id");

  const cessioni: Cessione[] = [];
  const escluse: RiepilogoFiscale["escluse"] = [];
  const daControllare: string[] = [];
  const giacenzeFine = new Map<number, number>();
  const anni = new Set<number>();

  for (const asset of assets) {
    const suoi = trades.filter((t) => t.asset_id === asset.id);
    // Pila dei lotti ancora posseduti: in LIFO si preleva dalla cima.
    const pila: Lotto[] = [];

    for (const t of suoi) {
      const annoOp = Number(t.date.slice(0, 4));
      anni.add(annoOp);

      if (t.side === "buy") {
        pila.push({ data: t.date, quantita: t.quantity, costoUnitario: t.unit_price });
        if (t.unit_price === 0 && annoOp === anno) {
          daControllare.push(
            `${t.date} — ${asset.symbol}: ${fmtNum(t.quantity)} ricevuti a costo zero (${t.note || "senza nota"}). Il costo fiscale di cripto ricevute gratuitamente va confermato dal commercialista.`,
          );
        }
        continue;
      }

      // È un'uscita: consuma i lotti più recenti (LIFO)
      let daCedere = t.quantity;
      const consumati: LottoConsumato[] = [];
      let costo = 0;

      while (daCedere > 1e-12 && pila.length > 0) {
        const ultimo = pila[pila.length - 1];
        const preso = Math.min(daCedere, ultimo.quantita);
        costo += preso * ultimo.costoUnitario;
        consumati.push({
          dataAcquisto: ultimo.data,
          quantita: preso,
          costoUnitario: ultimo.costoUnitario,
        });
        ultimo.quantita -= preso;
        daCedere -= preso;
        if (ultimo.quantita <= 1e-12) pila.pop();
      }

      if (t.escluso_fisco) {
        if (annoOp === anno) {
          escluse.push({
            data: t.date,
            simbolo: asset.symbol,
            quantita: t.quantity,
            motivo: t.note || "spostamento",
          });
        }
        continue;
      }

      if (annoOp !== anno) continue;

      const corrispettivo = t.quantity * t.unit_price - t.fee;
      if (t.unit_price === 0) {
        daControllare.push(
          `${t.date} — ${asset.symbol}: cessione senza valore di realizzo indicato. Va inserito il controvalore in euro del giorno.`,
        );
      }
      // Se LIFO ha consumato lotti a costo zero, la plusvalenza risulta piena:
      // va segnalato, perché dipende dall'ordine delle operazioni nella giornata
      // e dal criterio scelto per le cripto ricevute gratuitamente.
      const daGratis = consumati.filter((l) => l.costoUnitario === 0);
      if (daGratis.length > 0) {
        const q = daGratis.reduce((s, l) => s + l.quantita, 0);
        daControllare.push(
          `${t.date} — ${asset.symbol}: ${fmtNum(q)} delle ${fmtNum(t.quantity)} cedute provengono, secondo il LIFO, da cripto ricevute a costo zero: la cessione risulta quindi interamente in plusvalenza. Da rivedere se l'ordine delle operazioni nella giornata fosse diverso.`,
        );
      }

      cessioni.push({
        data: t.date,
        simbolo: asset.symbol,
        nome: asset.name,
        quantita: t.quantity,
        corrispettivo,
        costo,
        plusvalenza: corrispettivo - costo,
        motivo: t.note || "cessione",
        lotti: consumati,
      });
    }

    // Quanto resta in mano alla fine dell'anno considerato
    const restanti = suoi
      .filter((t) => Number(t.date.slice(0, 4)) <= anno)
      .reduce((q, t) => q + (t.side === "buy" ? t.quantity : -t.quantity), 0);
    if (restanti > 1e-12) giacenzeFine.set(asset.id, restanti);
  }

  cessioni.sort((a, b) => a.data.localeCompare(b.data));

  const plusvalenzeLorde = cessioni.filter((c) => c.plusvalenza > 0).reduce((s, c) => s + c.plusvalenza, 0);
  const minusvalenze = cessioni.filter((c) => c.plusvalenza < 0).reduce((s, c) => s + c.plusvalenza, 0);
  const saldoNetto = plusvalenzeLorde + minusvalenze;

  // Valore di fine anno. Per l'anno in corso non esiste ancora un 31 dicembre:
  // usiamo il prezzo di adesso. Per gli anni già chiusi va preso il prezzo di
  // quel 31 dicembre, altrimenti il quadro RW di un anno vecchio verrebbe
  // valorizzato a quanto vale la cripto oggi.
  const conGiacenza = assets.filter((a) => giacenzeFine.has(a.id));
  const annoCorrente = new Date().getFullYear();
  const quotes = conGiacenza.length && anno >= annoCorrente ? await getQuotes(conGiacenza) : {};

  const prezziFine = new Map<number, number | null>();
  if (anno < annoCorrente) {
    for (const a of conGiacenza) {
      prezziFine.set(a.id, await getPriceOn(a.kind, a.provider_id, `${anno}-12-31`, a.isin));
    }
  }

  const giacenze: Giacenza[] = conGiacenza.map((a) => {
    const quantita = giacenzeFine.get(a.id)!;
    const prezzo =
      anno < annoCorrente
        ? (prezziFine.get(a.id) ?? null)
        : (quotes[assetKey(a.kind, a.provider_id)]?.priceEur ?? null);
    return {
      simbolo: a.symbol,
      nome: a.name,
      quantita,
      prezzoFine: prezzo,
      valoreFine: prezzo === null ? null : quantita * prezzo,
    };
  });

  const aliq = aliquota(anno);

  return {
    anno,
    aliquota: aliq,
    cessioni,
    plusvalenzeLorde,
    minusvalenze,
    saldoNetto,
    impostaStimata: saldoNetto > 0 ? (saldoNetto * aliq) / 100 : 0,
    giacenze,
    valoreFineAnno: giacenze.reduce((s, g) => s + (g.valoreFine ?? 0), 0),
    escluse,
    daControllare,
    anniDisponibili: [...anni].sort((a, b) => b - a),
  };
}
