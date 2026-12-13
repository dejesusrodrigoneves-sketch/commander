import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import fs from "node:fs";
import { sessionFor } from "./helpers/sessions.mjs";

const env={DATABASE_URL:"postgres://u:p@localhost/db",SUPABASE_URL:"https://xyz.supabase.co",SUPABASE_SERVICE_ROLE_KEY:"k"};
test("GET /api/stats/today devolve faturamento no dia de Sao Paulo",async()=>{
 const app=await createApp({config:loadConfig(env),services:{stats:{today:async()=>({date:"2026-11-24",total:123.45,sales:4})}}});
 const sess=await sessionFor({userId:"r-stats"});
 const res=await app.inject({method:"GET",url:"/api/stats/today",headers:{cookie:"session="+sess}});
 assert.equal(res.statusCode,200);assert.equal(res.json().total,123.45);await app.close();
});
test("indice de caixa aberto e unico POR EMPRESA (0009)",()=>{
 const dir=new URL("../../supabase/migrations/",import.meta.url);
 const sql=fs.readdirSync(dir).filter(f=>f.endsWith(".sql")).map(f=>fs.readFileSync(new URL(f,dir),"utf8")).join("\n");
 // 0009 derruba o índice global (era single-tenant) e cria o índice por empresa
 assert.match(sql,/drop index if exists one_open_cash_register/i);
 assert.match(sql,/one_open_cash_register_por_empresa[\s\S]*?on cash_registers\s*\(empresa_id\)/i);
});
