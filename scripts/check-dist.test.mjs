import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { scanDist } from "../scripts/check-dist.mjs";

test("scanDist detecta segredo em arquivo do build", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dist-"));
  fs.writeFileSync(path.join(dir, "index.html"), "ok");
  fs.writeFileSync(path.join(dir, "app.js"), "const k = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9abcdef'");
  const bad = scanDist(dir);
  assert.equal(bad.length, 1);
});

test("scanDist aprova build limpo", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dist-"));
  fs.writeFileSync(path.join(dir, "index.html"), "<html>ok</html>");
  assert.deepEqual(scanDist(dir), []);
});
