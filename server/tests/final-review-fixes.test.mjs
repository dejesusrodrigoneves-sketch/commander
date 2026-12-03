import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createOrdersService, serializeOrder } from "../src/services/orders.js";
import { createTablesService } from "../src/services/tables.js";
import { legacyPayloadSchema } from "../src/domain/legacy-import.js";

function txPool(){const client={query:async()=>({rows:[],rowCount:0}),release:()=>{}};return {connect:async()=>client};}
const orderRow={id:"o1",table_id:"t1",table_number:1,status:"open",total:0};

test("acréscimo reutiliza o preço da linha, não o preço atual do produto",async()=>{
 let update;
 const existing={id:"i1",product_id:"p1",product_name:"Cerveja",unit_price:12,quantity:1,line_total:12};
 const repos={
  products:{getById:async()=>({rows:[{id:"p1",name:"Cerveja",price:99,active:true}]})},
  orders:{
   lockById:async()=>({rows:[orderRow]}),getById:async()=>({rows:[orderRow]}),
   items:{findByProduct:async()=>({rows:[existing]}),updateQuantity:async(db,id,q,total)=>{update={id,q,total};return {rows:[]};},list:async()=>({rows:[existing]})}
  }
 };
 const svc=createOrdersService({pool:txPool(),repos});
 await svc.addItem("o1","p1");
 assert.deepEqual(update,{id:"i1",q:2,total:24});
});

test("remoção de mesa bloqueia a mesa antes de verificar comandas",async()=>{
 const calls=[];
 const repos={tables:{
  lockById:async()=>{calls.push("lock");return {rows:[{id:"t1",number:1}]};},
  hasOpenOrder:async()=>{calls.push("check");return {rowCount:0};},
  remove:async()=>{calls.push("delete");return {rowCount:1};}
 }};
 const svc=createTablesService({pool:txPool(),repos});
 await svc.remove({id:"t1"});
 assert.deepEqual(calls,["lock","check","delete"]);
 const sql=fs.readFileSync("supabase/migrations/0003_open_order_table_required.sql","utf8");
 assert.match(sql,/status\s*<>\s*'open'\s*or\s*table_id\s*is\s*not\s*null/i);
});

test("serialização inclui o ID da order_item para itens sem produto",()=>{
 const result=serializeOrder(orderRow,[{id:"i-legacy",product_id:null,product_name:"Antigo",unit_price:5,quantity:2,line_total:10}]);
 assert.equal(result.items[0].itemId,"i-legacy");
 assert.equal(result.items[0].productId,null);
});

test("alteração por itemId funciona mesmo com product_id nulo",async()=>{
 let update;
 const existing={id:"i-legacy",product_id:null,product_name:"Antigo",unit_price:5,quantity:2,line_total:10};
 const repos={orders:{
  lockById:async()=>({rows:[orderRow]}),getById:async()=>({rows:[orderRow]}),
  items:{getById:async()=>({rows:[existing]}),updateQuantity:async(db,id,q,total)=>{update={id,q,total};return {rows:[]};},list:async()=>({rows:[existing]})}
 }};
 const svc=createOrdersService({pool:txPool(),repos});
 await svc.setItemQuantityById("o1","i-legacy",3);
 assert.deepEqual(update,{id:"i-legacy",q:3,total:15});
});

test("importação rejeita quantidade fracionada e venda que não reconcilia",()=>{
 const base={formatVersion:1,data:{products:[],tables:[],history:[{table:1,payment:"Pix",closedAt:"2026-01-01",total:10,items:[{name:"X",price:5,quantity:2}]}]}};
 assert.equal(legacyPayloadSchema.safeParse(base).success,true);
 const fractional=structuredClone(base);fractional.data.history[0].items[0].quantity=1.5;
 assert.equal(legacyPayloadSchema.safeParse(fractional).success,false);
 const mismatch=structuredClone(base);mismatch.data.history[0].total=11;
 assert.equal(legacyPayloadSchema.safeParse(mismatch).success,false);
});
