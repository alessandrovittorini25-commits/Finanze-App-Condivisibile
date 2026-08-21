export type MovimentoPatrimoniale = {
  transfer_id: number | null;
  investment_trade_id: number | null;
};

/** Giroconti e investimenti muovono patrimonio, ma non sono consumi. */
export function condizioneConsumi(alias = ""): string {
  const prefix = alias ? `${alias}.` : "";
  return `${prefix}transfer_id IS NULL AND ${prefix}investment_trade_id IS NULL`;
}

export function eConsumo(movimento: MovimentoPatrimoniale): boolean {
  return movimento.transfer_id === null && movimento.investment_trade_id === null;
}
