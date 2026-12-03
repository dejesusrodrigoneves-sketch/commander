import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { JSDOM } from "jsdom";
import { createCaixaView } from "../js/views/caixa.js";

test("formulário de abertura chama API com o troco informado",async()=>{
 const dom=new JSDOM(fs.readFileSync("index.html","utf8"),{url:"http://localhost/"});
 globalThis.window=dom.window;globalThis.document=dom.window.document;globalThis.FormData=dom.window.FormData;
 const state={cash:null};let received=null;
 const api={cashCurrent:async()=>null,cashHistory:async()=>[],cashOpen:async body=>{received=body;return {id:"r1"};}};
 const view=createCaixaView({api,state,refreshAll:async()=>{},showToast:()=>{},printOrder:()=>{}});
 await view.refresh();
 const form=document.querySelector("#cash-open-form");
 form.elements.openingAmount.value="125.50";
 form.dispatchEvent(new dom.window.Event("submit",{bubbles:true,cancelable:true}));
 await new Promise(r=>setTimeout(r,0));
 assert.deepEqual(received,{openingAmount:125.5});dom.window.close();
});
