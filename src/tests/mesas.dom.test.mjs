import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { JSDOM } from "jsdom";
import { createMesasView } from "../js/views/mesas.js";

const flush=()=>new Promise(resolve=>setTimeout(resolve,0));

test("tela abre mesa, adiciona item, atualiza total e imprime sem fechar",async()=>{
 const dom=new JSDOM(fs.readFileSync("index.html","utf8"),{url:"http://localhost/"});
 globalThis.window=dom.window;globalThis.document=dom.window.document;
 globalThis.confirm=()=>true;
 const order={id:"o1",tableId:"t2",tableNumber:8,status:"open",items:[{productId:"p1",productName:"Cerveja",unitPrice:12,quantity:2,lineTotal:24}],total:24};
 const state={tables:[{id:"t2",number:8,openOrderId:"o1",openTotal:24,openItems:2}],products:[{id:"p1",categoryId:"c1",name:"Cerveja",price:12,active:true},{id:"p2",categoryId:"c2",name:"Batata",price:35,active:true}],categories:[{id:"c1",name:"Bebidas"},{id:"c2",name:"Porções"}],order:null,selectedCategory:"Todos",catalogSearch:""};
 const api={
  getOrder:async()=>structuredClone(order),
  addItem:async()=>{order.items.push({productId:"p2",productName:"Batata",unitPrice:35,quantity:1,lineTotal:35});order.total=59;return structuredClone(order);},
  setItemQuantity:async()=>structuredClone(order)
 };
 let printed=0;const view=createMesasView({api,state,refreshAll:async()=>{},showToast:()=>{},printOrder:()=>{printed++;}});
 view.renderTables();
 document.querySelector("[data-table-id=t2]").click();await flush();await flush();
 assert.ok(document.querySelector("#bill-total").textContent.includes("24"));
 document.querySelector("[data-add-product=p2]").click();await flush();await flush();
 assert.ok(document.querySelector("#bill-total").textContent.includes("59"));
 document.querySelector("#btn-print").click();
 assert.equal(printed,1);assert.equal(order.status,"open");assert.equal(document.querySelector("#order-overlay").hidden,false);
 view.close();dom.window.close();
});
