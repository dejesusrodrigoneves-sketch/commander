export function toCents(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) throw new Error("Valor monetario invalido: " + value);
  return Math.round(n * 100 + 1e-9);
}
export function fromCents(cents) {
  return cents / 100;
}
export function round2(value) {
  return fromCents(toCents(value));
}
export function lineTotal(unitPrice, quantity) {
  const q = Number(quantity);
  if (!Number.isInteger(q) || q <= 0) throw new Error("Quantidade deve ser inteiro positivo");
  return fromCents(toCents(unitPrice) * q);
}
export function orderTotal(items) {
  return fromCents(
    items.reduce((sum, item) => sum + toCents(item.line_total != null ? item.line_total : lineTotal(item.unit_price, item.quantity)), 0)
  );
}
