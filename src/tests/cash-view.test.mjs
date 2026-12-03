import test from "node:test";
import assert from "node:assert/strict";
import { calculateCashPreview, renderCashSummary } from "../js/views/caixa.js";

test("resumo do caixa calcula dinheiro esperado sem misturar faturamento",()=>{
 const register={openingAmount:100};
 const report={totalsByPayment:[{paymentMethod:"Dinheiro",total:250,count:2},{paymentMethod:"Pix",total:80,count:1}],movements:[{type:"addition",amount:50},{type:"withdrawal",amount:30}],salesTotal:330};
 const result=calculateCashPreview(register,report);
 assert.equal(result.expected,370);assert.equal(result.salesTotal,330);assert.equal(result.cashSales,250);
 const html=renderCashSummary(register,report);
 assert.ok(html.includes("370"));assert.ok(html.includes("330"));
});
