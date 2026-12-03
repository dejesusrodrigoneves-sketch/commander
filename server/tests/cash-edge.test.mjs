import test from "node:test";
import assert from "node:assert/strict";
import { createRepositories } from "../src/repositories/index.js";
import { createCashService } from "../src/services/cash.js";

test("histórico filtra datas pelo dia de America/Sao_Paulo",async()=>{
 const calls=[];const db={query:async(...args)=>{calls.push(args);return {rows:[]};}};
 await createRepositories().cash.list(db,{from:"2026-11-24",to:"2026-11-25"});
 assert.match(calls[0][0],/opened_at at time zone 'America\/Sao_Paulo'/i);
 assert.deepEqual(calls[0][1],["2026-11-24","2026-11-25"]);
});

test("corrida na abertura do caixa vira 409 e não erro 500",async()=>{
 const client={query:async()=>({rows:[],rowCount:0}),release:()=>{}};
 const repos={cash:{lockOpen:async()=>({rows:[]}),create:async()=>{const e=new Error("duplicate");e.code="23505";throw e;}}};
 const svc=createCashService({pool:{connect:async()=>client},repos});
 await assert.rejects(()=>svc.open({openingAmount:100}),e=>e.statusCode===409&&e.code==="cash_already_open");
});
