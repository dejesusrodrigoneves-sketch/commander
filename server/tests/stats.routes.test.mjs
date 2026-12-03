import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import fs from "node:fs";

const env={DATABASE_URL:"postgres://u:p@localhost/db",SUPABASE_URL:"https://xyz.supabase.co",SUPABASE_SERVICE_ROLE_KEY:"k"};
test("GET /api/stats/today devolve faturamento no dia de Sao Paulo",async()=>{
 const app=await createApp({config:loadConfig(env),services:{stats:{today:async()=>({date:"2026-11-24",total:123.45,sales:4})}}});
 const res=await app.inject({method:"GET",url:"/api/stats/today"});
 assert.equal(res.statusCode,200);assert.equal(res.json().total,123.45);await app.close();
});
test("indice de caixa aberto e realmente global",()=>{
 const dir=new URL("../../supabase/migrations/",import.meta.url);
 const sql=fs.readdirSync(dir).filter(f=>f.endsWith(".sql")).map(f=>fs.readFileSync(new URL(f,dir),"utf8")).join("\n");
 assert.match(sql,/one_open_cash_register[\s\S]*?on cash_registers\s*\(\(status = 'open'\)\)/i);
});
