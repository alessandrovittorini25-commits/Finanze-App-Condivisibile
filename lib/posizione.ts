import type { Trade } from "./types.ts";

/**
 * Calcolo delle posizioni con il metodo del **costo medio ponderato**:
 * a ogni acquisto il prezzo di carico si media, a ogni vendita si realizza
 * l'utile o la perdita sulla quota venduta. È il criterio usato anche dal
 * fisco italiano per i titoli in regime dichiarativo.
 *
 * Accanto al costo si tiene **quanto di quel costo è un regalo**: le
 * ricompense di Kraken entrano con il valore che avevano quando sono
 * arrivate, quindi fanno parte di «quanto ti è costato», ma non le hai
 * pagate tu. Il regalo segue il costo medio come tutto il resto: vendendo
 * metà dei bitcoin, se ne va anche metà della parte regalata.
 *
 * Niente database qui dentro, così si prova con `node --test`.
 */
export function buildPosition(trades: Trade[]) {
  const ordered = [...trades].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);

  let quantity = 0;
  let costBasis = 0; // costo totale, commissioni incluse
  let regalato = 0; // la parte del costo che viene da ricompense
  let realized = 0;

  for (const t of ordered) {
    const qty = Math.abs(t.quantity);
    if (qty <= 0) continue;
    if (t.side === "buy") {
      const costo = qty * t.unit_price + t.fee;
      quantity += qty;
      costBasis += costo;
      if (t.ricompensa) regalato += costo;
    } else {
      const sold = Math.min(qty, quantity);
      if (sold <= 0) continue;
      const quota = quantity > 0 ? sold / quantity : 0;
      const costRemoved = costBasis * quota;
      realized += sold * t.unit_price - t.fee - costRemoved;
      quantity -= sold;
      costBasis -= costRemoved;
      regalato -= regalato * quota;
    }
  }

  // Sotto una soglia minima consideriamo la posizione chiusa (errori di virgola mobile).
  if (quantity < 1e-12) {
    quantity = 0;
    costBasis = 0;
    regalato = 0;
  }

  return {
    quantity,
    invested: costBasis,
    regalato,
    avgCost: quantity > 0 ? costBasis / quantity : 0,
    realized,
  };
}
