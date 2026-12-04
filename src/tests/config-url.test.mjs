import test from "node:test";
import assert from "node:assert/strict";
import { normalizeApiBaseUrl } from "../js/config.js";

test("normalizeApiBaseUrl adiciona https:// quando falta o protocolo", () => {
  assert.equal(normalizeApiBaseUrl("natural-rejoicing-production-42088d9e.up.railway.app"), "https://natural-rejoicing-production-42088d9e.up.railway.app");
  assert.equal(normalizeApiBaseUrl("https://api.exemplo.com"), "https://api.exemplo.com");
  assert.equal(normalizeApiBaseUrl("http://localhost:3000"), "http://localhost:3000");
  assert.equal(normalizeApiBaseUrl(""), "");
  assert.equal(normalizeApiBaseUrl(undefined), "");
});
