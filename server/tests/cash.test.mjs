import test from "node:test";
import assert from "node:assert/strict";
import { expectedCash, cashDifference } from "../src/domain/cash.js";

test("expectedCash = troco + vendas em dinheiro + reforcos - retiradas", () => {
  assert.equal(expectedCash({ openingAmount: 100, cashSales: 250, additions: 50, withdrawals: 30 }), 370);
  assert.equal(expectedCash({ openingAmount: 0, cashSales: 0, additions: 0, withdrawals: 0 }), 0);
});

test("expectedCash arredonda em centavos", () => {
  assert.equal(expectedCash({ openingAmount: 10.005, cashSales: 0, additions: 0, withdrawals: 0 }), 10.01);
});

test("cashDifference = informado - esperado (pode ser negativo)", () => {
  assert.equal(cashDifference(365, 370), -5);
  assert.equal(cashDifference(370, 370), 0);
  assert.equal(cashDifference(400.25, 370), 30.25);
});
