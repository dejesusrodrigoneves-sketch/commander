import test from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../src/config.js";
import { createApp } from "../src/app.js";
import { sessionFor, cookie } from "./helpers/sessions.mjs";

const env = { DATABASE_URL: "postgres://u:p@localhost:5432/db", SUPABASE_URL: "https://xyz.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "k" };

function httpError(status, code, message) {
  const e = new Error(message);
  e.statusCode = status;
  e.code = code;
  return e;
}

const fakeCatalog = {
  listCategories: async () => [{ id: "c1", name: "Bebidas", active: true, productCount: 2 }],
  createCategory: async ({ name }) => {
    if (name === "Bebidas") throw httpError(409, "category_name_taken", "Ja existe categoria com esse nome");
    return { id: "c2", name, active: true };
  },
  updateCategory: async () => ({ id: "c1", name: "Bebidas geladas" }),
  removeCategory: async () => { throw httpError(409, "category_in_use", "Categoria possui produtos"); },
  listProducts: async () => [{ id: "p1", name: "Cerveja", price: 12, active: true }],
  getProduct: async () => ({ id: "p1", name: "Cerveja", price: 12 }),
  createProduct: async (body) => ({ id: "p2", ...body }),
  updateProduct: async () => ({ id: "p1", name: "Cerveja 600ml" }),
  removeProduct: async () => ({ ok: true }),
  setProductImage: async () => ({ imagePath: "products/p1/x.webp", publicUrl: "https://x/y.webp" }),
  removeProductImage: async () => ({ ok: true })
};

async function makeApp() {
  return createApp({ config: loadConfig(env), pool: null, storage: null, services: { catalog: fakeCatalog } });
}

test("GET /api/categories lista categorias", async () => {
  const app = await makeApp();
  const sess = await sessionFor({ userId: "r-catalog.routes" });
  const res = await app.inject({ headers: { cookie: "session=" + sess }, method: "GET", url: "/api/categories" });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json()[0].name, "Bebidas");
  await app.close();
});

test("POST /api/categories cria e mapeia nome duplicado 409", async () => {
  const app = await makeApp();
  const sess = await sessionFor({ userId: "r-catalog.routes" });
  const ok = await app.inject({ headers: { cookie: "session=" + sess }, method: "POST", url: "/api/categories", payload: { name: "Doses" } });
  assert.equal(ok.statusCode, 201);
  const dup = await app.inject({ headers: { cookie: "session=" + sess }, method: "POST", url: "/api/categories", payload: { name: "Bebidas" } });
  assert.equal(dup.statusCode, 409);
  assert.equal(dup.json().error.code, "category_name_taken");
  await app.close();
});

test("DELETE /api/categories/:id com produtos devolve 409 category_in_use", async () => {
  const app = await makeApp();
  const sess = await sessionFor({ userId: "r-catalog.routes" });
  const res = await app.inject({ headers: { cookie: "session=" + sess }, method: "DELETE", url: "/api/categories/c1" });
  assert.equal(res.statusCode, 409);
  assert.equal(res.json().error.code, "category_in_use");
  await app.close();
});

test("POST /api/products valida preco positivo", async () => {
  const app = await makeApp();
  const sess = await sessionFor({ userId: "r-catalog.routes" });
  const ok = await app.inject({ headers: { cookie: "session=" + sess }, method: "POST", url: "/api/products", payload: { categoryId: "c1", name: "Suco", price: 10 } });
  assert.equal(ok.statusCode, 201);
  const bad = await app.inject({ headers: { cookie: "session=" + sess }, method: "POST", url: "/api/products", payload: { categoryId: "c1", name: "Suco", price: -5 } });
  assert.equal(bad.statusCode, 400);
  await app.close();
});

test("DELETE /api/products/:id remove produto preservando historico", async () => {
  const app = await makeApp();
  const sess = await sessionFor({ userId: "r-catalog.routes" });
  const res = await app.inject({ headers: { cookie: "session=" + sess }, method: "DELETE", url: "/api/products/p1" });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().ok, true);
  await app.close();
});

test("POST /api/products/:id/image sem arquivo devolve 400", async () => {
  const app = await makeApp();
  const sess = await sessionFor({ userId: "r-catalog.routes" });
  const res = await app.inject({ headers: { cookie: "session=" + sess }, method: "POST", url: "/api/products/p1/image" });
  assert.equal(res.statusCode, 400);
  assert.equal(res.json().error.code, "image_required");
  await app.close();
});
