import test from "node:test";
import assert from "node:assert/strict";
import { createCatalogService } from "../src/services/catalog.js";

test("produto usado em comanda aberta não pode ser excluído",async()=>{
 const repos={products:{isInOpenOrder:async()=>({rowCount:1}),remove:async()=>{throw new Error("não deveria excluir");}}};
 const svc=createCatalogService({pool:{},repos,storage:{}});
 await assert.rejects(()=>svc.removeProduct({id:"11111111-1111-1111-1111-111111111111"}),e=>e.statusCode===409&&e.code==="product_in_open_order");
});
