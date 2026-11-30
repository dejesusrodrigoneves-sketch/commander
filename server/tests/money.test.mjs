import test from "node:test";
import assert from "node:assert/strict";
import { toCents, fromCents, round2, lineTotal, orderTotal } from "../src/domain/money.js";

test("round2 arredonda half-up em centavos", () => {
  assert.equal(round2(0.005), 0.01);
  assert.equal(round2(12.345), 12.35);
  assert.equal(round2(12.344), 12.34);
  assert.equal(toCents(12.5), 1250);
  assert.equal(fromCents(1250), 12.5);
});

test("lineTotal = preco em centavos x quantidade inteira", () => {
  assert.equal(lineTotal(12, 3), 36);
  assert.equal(lineTotal(0.01, 7), 0.07);
  assert.throws(() => lineTotal(10, 1.5), /inteiro positivo/);
  assert.throws(() => lineTotal(10, 0), /inteiro positivo/);
});

test("orderTotal soma as linhas em centavos sem erro de float", () => {
  const items = [
    { unit_price: 0.1, quantity: 1, line_total: 0.1 },
    { unit_price: 0.2, quantity: 1, line_total: 0.2 }
  ];
  assert.equal(orderTotal(items), 0.3);
});
