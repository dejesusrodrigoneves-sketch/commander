import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { sniffImageType, processImage } from "../src/services/image.js";
import { createCatalogService } from "../src/services/catalog.js";
import { httpError } from "../src/domain/errors.js";

test("sniffImageType reconhece png/jpeg/webp e rejeita texto", () => {
  assert.equal(sniffImageType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), "png");
  assert.equal(sniffImageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46])), "jpeg");
  const webp = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBP")]);
  assert.equal(sniffImageType(webp), "webp");
  assert.equal(sniffImageType(Buffer.from("texto puro aqui")), null);
});

test("processImage gera webp com maior lado <= 1200", async () => {
  const big = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: { r: 200, g: 100, b: 50 } } }).png().toBuffer();
  const out = await processImage(big);
  const meta = await sharp(out).metadata();
  assert.equal(meta.format, "webp");
  assert.ok(meta.width <= 1200 && meta.height <= 1200);
  assert.ok(out.length <= 512 * 1024);
});

function fakeStorage() {
  const calls = { uploads: [], deletes: [] };
  return {
    calls,
    async uploadProductImage(buffer, mime, name) { calls.uploads.push({ mime, name, size: buffer.length }); return name; },
    async deleteObject(p) { calls.deletes.push(p); },
    publicUrl(p) { return "https://cdn exemplo/" + p; }
  };
}

function fakeRepos({ failOnSetImage = false } = {}) {
  return {
    products: {
      getById: async () => ({ rows: [{ id: "11111111-1111-1111-1111-111111111111", name: "Cerveja", image_path: "products/p1/old.webp" }] }),
      setImagePath: async () => {
        if (failOnSetImage) throw new Error("db down");
        return { rows: [] };
      }
    },
    categories: {}
  };
}

const pngBuffer = await sharp({ create: { width: 100, height: 100, channels: 3, background: { r: 1, g: 2, b: 3 } } }).png().toBuffer();

test("setProductImage faz upload, salva caminho e apaga objeto antigo depois do commit", async () => {
  const storage = fakeStorage();
  const svc = createCatalogService({ pool: {}, repos: fakeRepos(), storage });
  const res = await svc.setProductImage({ productId: "11111111-1111-1111-1111-111111111111", buffer: pngBuffer, mimeType: "image/png" });
  assert.equal(storage.calls.uploads.length, 1);
  assert.equal(storage.calls.uploads[0].mime, "image/webp");
  assert.deepEqual(storage.calls.deletes, ["products/p1/old.webp"]);
  assert.ok(res.publicUrl.includes(res.imagePath));
});

test("setProductImage com falha no banco remove o objeto novo (compensacao)", async () => {
  const storage = fakeStorage();
  const svc = createCatalogService({ pool: {}, repos: fakeRepos({ failOnSetImage: true }), storage });
  await assert.rejects(() => svc.setProductImage({ productId: "11111111-1111-1111-1111-111111111111", buffer: pngBuffer, mimeType: "image/png" }), /db down/);
  assert.equal(storage.calls.deletes.length, 1);
  assert.ok(!storage.calls.deletes[0].includes("old.webp"));
});

test("setProductImage rejeita tipo nao suportado com 415", async () => {
  const storage = fakeStorage();
  const svc = createCatalogService({ pool: {}, repos: fakeRepos(), storage });
  await assert.rejects(
    () => svc.setProductImage({ productId: "11111111-1111-1111-1111-111111111111", buffer: Buffer.from("nao e imagem"), mimeType: "text/plain" }),
    (e) => e.statusCode === 415 && e.code === "unsupported_image_type"
  );
  assert.equal(storage.calls.uploads.length, 0);
});
