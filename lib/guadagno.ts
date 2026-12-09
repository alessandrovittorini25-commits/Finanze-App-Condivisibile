/**
 * Il guadagno (o la perdita) sugli investimenti, giorno per giorno.
 *
 * Il «Ci stai guadagnando» di Investimenti dice solo com'è oggi. Ma «oggi sono
 * a −128 €» si legge in due modi opposti: se un mese fa eri a −500 stai
 * risalendo, se eri a +1.400 hai perso quasi tutto il guadagno. Serve la
 * strada, non solo il punto d'arrivo.
 *
 * Il guadagno di un giorno è quanto valevano i tuoi titoli quel giorno meno
 * quanto ti erano costati: comprare altro non lo sposta (sale il costo e sale
 * il valore), lo spostano solo i prezzi. Niente database qui dentro: si prova
 * con `node --test`.
 */

export type Foto = { date: string; invested: number; market_value: number };
export type Punto = { t: number; data: string; v: number; costato: number; valeva: number };

export function puntiGuadagno(foto: Foto[]): Punto[] {
  return foto
    // Il primo giorno l'app era vuota: «0 costato, 0 valore» non è un guadagno
    // di zero, è l'assenza di investimenti, e schiaccerebbe la scala.
    .filter((f) => f.invested > 0 && Number.isFinite(f.market_value))
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((f) => ({
      t: Date.parse(`${f.date}T12:00:00Z`),
      data: f.date,
      v: Math.round((f.market_value - f.invested) * 100) / 100,
      costato: f.invested,
      valeva: f.market_value,
    }));
}

export type Riassunto = {
  oggi: Punto;
  /** Il giorno più vicino a un mese fa, se la storia arriva così indietro. */
  unMeseFa: Punto | null;
  massimo: Punto;
  minimo: Punto;
};

export function riassuntoGuadagno(punti: Punto[]): Riassunto | null {
  if (punti.length === 0) return null;
  const oggi = punti[punti.length - 1];
  const obiettivo = oggi.t - 30 * 86_400_000;
  // L'ultima foto non più recente di un mese fa: se manca proprio quel giorno
  // si prende il giorno prima, non uno a caso.
  const prima = punti.filter((p) => p.t <= obiettivo);
  const unMeseFa = prima.length > 0 ? prima[prima.length - 1] : null;
  let massimo = punti[0];
  let minimo = punti[0];
  for (const p of punti) {
    if (p.v > massimo.v) massimo = p;
    if (p.v < minimo.v) minimo = p;
  }
  return { oggi, unMeseFa, massimo, minimo };
}

/**
 * Dove cade lo zero nell'altezza del grafico, da 0 (in cima) a 1 (in fondo):
 * serve a far cambiare colore alla curva — verde sopra, rosso sotto — proprio
 * sulla linea dello zero.
 */
export function quotaZero(punti: Punto[]): number {
  if (punti.length === 0) return 0.5;
  const max = Math.max(...punti.map((p) => p.v));
  const min = Math.min(...punti.map((p) => p.v));
  if (max <= 0) return 0;
  if (min >= 0) return 1;
  return max / (max - min);
}
