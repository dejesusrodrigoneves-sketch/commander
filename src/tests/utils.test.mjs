import test from "node:test";
import assert from "node:assert/strict";
import { formatBRL } from "../js/utils/money.js";
import { dayKeySaoPaulo, formatDateTimeSaoPaulo } from "../js/utils/dates.js";

test("formatBRL formata em pt-BR", () => {
  assert.equal(formatBRL(12.5).replace(/\u00a0/g, " "), "R$ 12,50");
  assert.equal(formatBRL(0).replace(/\u00a0/g, " "), "R$ 0,00");
});

test("dayKeySaoPaulo respeita o fuso America/Sao_Paulo na virada do dia", () => {
  assert.equal(dayKeySaoPaulo(new Date("2026-11-24T02:30:00Z")), "2026-11-23");
  assert.equal(dayKeySaoPaulo(new Date("2026-11-24T03:00:00Z")), "2026-11-24");
});

test("formatDateTimeSaoPaulo converte UTC para horario de SP", () => {
  const s = formatDateTimeSaoPaulo("2026-11-24T15:00:00Z");
  assert.ok(s.includes("24/11/2026"));
  assert.ok(s.includes("12:00"));
});
