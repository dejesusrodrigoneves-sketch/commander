import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { buildReceiptHtml } from "../js/utils/receipt.js";

const order={tableNumber:8,status:"open",openedAt:"2026-11-24T22:45:00Z",items:[{productName:"Cerveja <script>",unitPrice:12,quantity:2,lineTotal:24},{productName:"Batata",unitPrice:35,quantity:1,lineTotal:35}],total:59};
test("cupom contém mesa, itens, quantidades, subtotais e total",()=>{
 const html=buildReceiptHtml(order,{barName:"Meu Bar"});
 for(const expected of ["Meu Bar","MESA 08","Cerveja","2 x","R$ 24,00","R$ 59,00","Comanda não fiscal","CONTA PARCIAL"]) assert.ok(html.includes(expected),expected);
 assert.ok(!html.includes("<script>"));
});
test("CSS de impressão configura 80 mm e isola o cupom",()=>{
 const css=fs.readFileSync(new URL("../styles/print.css",import.meta.url),"utf8");
 assert.match(css,/@page/);assert.match(css,/80mm/);assert.match(css,/@media print/);assert.match(css,/print-receipt/);
});

test("recibo mostra o nome do cliente quando presente", async () => {
  const { buildReceiptHtml } = await import("../js/utils/receipt.js");
  const html = buildReceiptHtml({ tableNumber: 8, status: "closed", total: 24, customerName: "Ana", items: [], closedAt: "2026-12-03T12:00:00Z" }, { barName: "Meu Bar" });
  assert.ok(html.includes("Ana"), "nome do cliente ausente no recibo");
  const sem = buildReceiptHtml({ tableNumber: 8, status: "open", total: 0, items: [] }, { barName: "Meu Bar" });
  assert.ok(!sem.includes("Cliente:"), "recibo sem cliente não deve mostrar a linha");
});
