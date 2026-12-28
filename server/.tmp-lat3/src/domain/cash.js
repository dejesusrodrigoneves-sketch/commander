import { round2 } from "./money.js?v=lat3";

export function expectedCash({ openingAmount, cashSales, additions, withdrawals }) {
  return round2(Number(openingAmount) + Number(cashSales) + Number(additions) - Number(withdrawals));
}

export function cashDifference(informedCash, expected) {
  const a = Number(informedCash);
  const b = Number(expected);
  if (!Number.isFinite(a) || !Number.isFinite(b)) throw new Error("Valor invalido para diferenca de caixa");
  const diff = a - b;
  // diferenca pode ser negativa (falta no caixa): arredonda half-up em valor absoluto
  const cents = Math.round(diff * 100 + (diff >= 0 ? 1e-9 : -1e-9));
  return cents / 100;
}
