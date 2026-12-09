export type MovimentoPatrimoniale = {
  transfer_id: number | null;
  investment_trade_id: number | null;
};

/** Giroconti e investimenti muovono patrimonio, ma non sono consumi. */
/**
 * Da dove si leggono le somme di entrate e uscite: i movimenti con i rimborsi
 * già tolti dagli acquisti a cui appartengono. Vedi la vista `consumi_netti`.
 */
export const CONSUMI = "consumi_netti";

export function condizioneConsumi(alias = ""): string {
  const prefix = alias ? `${alias}.` : "";
  return `${prefix}transfer_id IS NULL AND ${prefix}investment_trade_id IS NULL`;
}

export function eConsumo(movimento: MovimentoPatrimoniale): boolean {
  return movimento.transfer_id === null && movimento.investment_trade_id === null;
}
