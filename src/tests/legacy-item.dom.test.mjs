import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { JSDOM } from "jsdom";
import { createMesasView } from "../js/views/mesas.js";

test("item legado sem productId tem quantidade ajustável pelo itemId",async()=>{
 const dom=new JSDOM(fs.readFileSync("index.html","utf8"),{url:"http://localhost/"});
 globalThis.window=dom.window;globalThis.document=dom.window.document;
 const order={id:"o1",tableId:"t1",tableNumber:1,status:"open",total:10,items:[{itemId:"i-legacy",productId:null,productName:"Antigo",unitPrice:5,quantity:2,lineTotal:10}]};
 const state={tables:[{id:"t1",number:1,openOrderId:"o1",openTotal:10,openItems:2}],products:[],categories:[],order:null,selectedCategory:"Todos",catalogSearch:""};
 let received;
 const api={getOrder:async()=>structuredClone(order),setItemQuantityById:async(...args)=>{received=args;order.items[0].quantity=3;order.items[0].lineTotal=15;order.total=15;return structuredClone(order);}};
 const view=createMesasView({api,state,refreshAll:async()=>{},showToast:()=>{},printOrder:()=>{}});
 view.renderTables();
 document.querySelector("[data-table-id=t1]").click();await new Promise(r=>setTimeout(r,0));
 const btn = document.querySelector('.bill-item[data-bill-product="Antigo"] button[data-delta="1"]');
 btn.click();
 await new Promise(r=>setTimeout(r,0));
 assert.deepEqual(received,["o1","i-legacy",3]);
 assert.ok(document.querySelector("#bill-total").textContent.includes("15"));
 dom.window.close();
});
