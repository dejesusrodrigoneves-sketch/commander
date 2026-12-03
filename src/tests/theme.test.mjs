import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.join(__dirname, "..", "..");
const html = fs.readFileSync(path.join(projectRoot, "index.html"), "utf8");
const themePath = path.join(projectRoot, "src", "styles", "theme.css");

test("tema define tokens aprovados", () => {
  assert.ok(fs.existsSync(themePath));
  const css = fs.readFileSync(themePath, "utf8");
  for (const token of ["--forest: #163300", "--lime: #9fe870", "--linen: #e2f6d5", "--fog: #e8ebe6", "--paper: #ffffff", "--charcoal: #454745", "--obsidian: #0e0f0c"]) assert.ok(css.includes(token), token);
  assert.ok(css.includes("--radius-pill: 9999px"));
});

test("index referencia Inter, theme.css e mantém ids usados pelo JS", () => {
  assert.match(html, /fonts.googleapis.com[^"]*Inter/);
  assert.ok(html.indexOf("style.css") < html.indexOf("theme.css"));
  for (const id of ["nav-mesas","nav-produtos","nav-caixa","view-mesas","view-produtos","view-caixa","tables","btn-add-table","order-overlay","order-title","catalog-search","categories","catalog","bill-items","bill-total","payment","btn-print","btn-cancel-order","btn-close-order","order-close","product-overlay","product-form","product-id","product-name","product-category","product-price","product-image","product-active","categories-admin","btn-new-category","products-list","cash-panel","cash-history","import-file","import-panel","report-overlay","report-content","toast"]) assert.ok(html.includes('id="'+id+'"'), id);
});
