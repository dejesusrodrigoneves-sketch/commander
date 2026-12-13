import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { sessionFor } from "./helpers/sessions.mjs";
const env={DATABASE_URL:"postgres://u:p@localhost/db",SUPABASE_URL:"https://xyz.supabase.co",SUPABASE_SERVICE_ROLE_KEY:"k"};
test("PATCH /api/orders/:id/order-items/:itemId usa itemId",async()=>{
 let received;
 const app=await createApp({config:loadConfig(env),services:{orders:{setItemQuantityById:async(...args)=>{received=args;return {id:"o1"};}}}});
 const sess=await sessionFor({userId:"r-oi"});
 const res=await app.inject({method:"PATCH",url:"/api/orders/o1/order-items/i1",payload:{quantity:3},headers:{cookie:"session="+sess}});
 assert.equal(res.statusCode,200);assert.deepEqual(received.slice(0,3),["o1","i1",3]);assert.equal(received[3],"eeeeeeee-0000-0000-0000-000000000001");await app.close();
});
