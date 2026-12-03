import test from "node:test";
import assert from "node:assert/strict";
import { serializeOrder } from "../src/services/orders.js";

test("comanda aberta calcula total parcial pelas linhas",()=>{
 const result=serializeOrder({id:"o1",table_id:"t1",table_number:8,cash_register_id:null,status:"open",payment_method:null,total:0,opened_at:null,closed_at:null,cancelled_at:null},[
  {product_id:"p1",product_name:"Cerveja",unit_price:12,quantity:2,line_total:24},
  {product_id:"p2",product_name:"Batata",unit_price:35,quantity:1,line_total:35}
 ]);
 assert.equal(result.total,59);
});
test("comanda fechada preserva o total registrado no pagamento",()=>{
 const result=serializeOrder({id:"o1",table_id:"t1",table_number:8,cash_register_id:"c1",status:"closed",payment_method:"Pix",total:58.5},[]);
 assert.equal(result.total,58.5);
});
