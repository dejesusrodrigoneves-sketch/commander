import test from "node:test";
import assert from "node:assert/strict";
import { renderTableCard, renderCategoryChips, renderCatalogItem, renderBillItem } from "../js/views/mesas.js";

test("renderTableCard mesa livre", () => {
  const html = renderTableCard({ id: "t1", number: 5, openOrderId: null, openTotal: 0, openItems: 0 });
  assert.ok(html.includes("Mesa 5"));
  assert.ok(html.includes("Livre"));
  assert.ok(html.includes("R$"));
});

test("renderTableCard mesa ocupada mostra itens e total", () => {
  const html = renderTableCard({ id: "t2", number: 8, openOrderId: "o1", openTotal: 80, openItems: 6 });
  assert.ok(html.includes("Ocupada"));
  assert.ok(html.includes("6"));
  assert.ok(html.includes("80"));
});

test("renderCatalogItem escapa HTML do nome", () => {
  const html = renderCatalogItem({ id: "p1", name: "<b>X</b>", categoryName: "Bebidas", price: 12 });
  assert.ok(!html.includes("<b>X</b>"));
  assert.ok(html.includes("&lt;b&gt;"));
  assert.ok(html.includes("Bebidas"));
});

test("renderBillItem mostra quantidade e preco", () => {
  const html = renderBillItem({ productId: "p1", productName: "Cerveja", unitPrice: 12, quantity: 2, lineTotal: 24 });
  assert.ok(html.includes("Cerveja"));
  assert.ok(html.includes(">2<"));
});

test("renderCategoryChips marca a categoria ativa", () => {
  const html = renderCategoryChips(["Todos", "Bebidas"], "Bebidas");
  assert.ok(html.includes("category active"));
  assert.ok(html.includes("Todos"));
});
