import crypto from "node:crypto";
import { httpError } from "../domain/errors.js?v=lat3";
import { round2 } from "../domain/money.js?v=lat3";
import { sniffImageType, processImage, MAX_IMAGE_BYTES } from "./image.js?v=lat3";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertUuid(id, code, message) {
  if (!UUID_RE.test(String(id))) throw httpError(400, code, message);
}

function serializeCategory(row) {
  return {
    id: row.id, name: row.name, active: row.active,
    position: row.position, productCount: row.product_count != null ? Number(row.product_count) : 0
  };
}

function serializeProduct(row, storage) {
  return {
    id: row.id,
    categoryId: row.category_id,
    name: row.name,
    description: row.description,
    price: Number(row.price),
    active: row.active,
    imageUrl: row.image_path ? storage.publicUrl(row.image_path) : null
  };
}

export function createCatalogService({ pool, repos, storage }) {
  function mapPgError(e) {
    if (e.code === "23505") {
      if (String(e.constraint || "").includes("categories")) return httpError(409, "category_name_taken", "Ja existe uma categoria com esse nome nesta empresa");
      return httpError(409, "duplicate", "Registro duplicado");
    }
    if (e.code === "23503") return httpError(409, "category_in_use", "Categoria possui produtos associados");
    if (e.code === "22P02") return httpError(400, "invalid_id", "Identificador invalido");
    return e;
  }

  return {
    async listCategories({ empresaId } = {}) {
      const { rows } = await repos.categories.list(pool, empresaId);
      return rows.map(serializeCategory);
    },
    async createCategory({ name, position = 0, empresaId }) {
      const clean = String(name || "").trim().slice(0, 60);
      if (!clean) throw httpError(400, "invalid_name", "Nome da categoria e obrigatorio");
      try {
        const { rows } = await repos.categories.create(pool, { name: clean, position: Number(position) || 0 }, empresaId);
        return serializeCategory({ ...rows[0], product_count: 0 });
      } catch (e) { throw mapPgError(e); }
    },
    async updateCategory({ id, name, active, position, empresaId }) {
      assertUuid(id, "invalid_id", "Categoria invalida");
      const clean = name != null ? String(name).trim().slice(0, 60) : undefined;
      if (clean !== undefined && !clean) throw httpError(400, "invalid_name", "Nome nao pode ser vazio");
      try {
        const { rows } = await repos.categories.update(pool, id, {
          name: clean,
          active: active === undefined ? undefined : Boolean(active),
          position: position === undefined ? undefined : Number(position)
        }, empresaId);
        if (!rows[0]) throw httpError(404, "category_not_found", "Categoria nao encontrada");
        return serializeCategory(rows[0]);
      } catch (e) { throw mapPgError(e); }
    },
    async removeCategory({ id, empresaId }) {
      assertUuid(id, "invalid_id", "Categoria invalida");
      try {
        const del = await repos.categories.remove(pool, id, empresaId);
        if (!del.rowCount) throw httpError(404, "category_not_found", "Categoria nao encontrada");
        return { ok: true };
      } catch (e) { throw mapPgError(e); }
    },
    async listProducts({ activeOnly, empresaId } = {}) {
      const { rows } = await repos.products.list(pool, { activeOnly: activeOnly === "true" || activeOnly === true }, empresaId);
      return rows.map(r => serializeProduct(r, storage));
    },
    async getProduct({ id, empresaId }) {
      assertUuid(id, "invalid_id", "Produto invalido");
      const { rows } = await repos.products.getById(pool, id, empresaId);
      if (!rows[0]) throw httpError(404, "product_not_found", "Produto nao encontrado");
      return serializeProduct(rows[0], storage);
    },
    async createProduct({ categoryId, name, description, price, active = true, empresaId }) {
      assertUuid(categoryId, "invalid_category", "Categoria invalida");
      const clean = String(name || "").trim().slice(0, 100);
      if (!clean) throw httpError(400, "invalid_name", "Nome do produto e obrigatorio");
      const p = Number(price);
      if (!Number.isFinite(p) || p <= 0) throw httpError(400, "invalid_price", "Preco deve ser maior que zero");
      try {
        const { rows } = await repos.products.create(pool, {
          categoryId, name: clean,
          description: description ? String(description).slice(0, 500) : null,
          price: round2(p), active: Boolean(active)
        }, empresaId);
        return serializeProduct(rows[0], storage);
      } catch (e) { throw mapPgError(e); }
    },
    async updateProduct({ id, categoryId, name, description, price, active, empresaId }) {
      assertUuid(id, "invalid_id", "Produto invalido");
      const clean = name != null ? String(name).trim().slice(0, 100) : undefined;
      if (clean !== undefined && !clean) throw httpError(400, "invalid_name", "Nome nao pode ser vazio");
      const p = price != null ? Number(price) : undefined;
      if (p !== undefined && (!Number.isFinite(p) || p <= 0)) throw httpError(400, "invalid_price", "Preco deve ser maior que zero");
      try {
        const { rows } = await repos.products.update(pool, id, {
          categoryId: categoryId ?? undefined,
          name: clean,
          description: description === undefined ? undefined : (description ? String(description).slice(0, 500) : null),
          price: p === undefined ? undefined : round2(p),
          active: active === undefined ? undefined : Boolean(active)
        }, empresaId);
        if (!rows[0]) throw httpError(404, "product_not_found", "Produto nao encontrado");
        return serializeProduct(rows[0], storage);
      } catch (e) { throw mapPgError(e); }
    },
    async removeProduct({ id, empresaId }) {
      assertUuid(id, "invalid_id", "Produto invalido");
      const inUse = await repos.products.isInOpenOrder(pool, id, empresaId);
      if (inUse.rowCount > 0) throw httpError(409, "product_in_open_order", "Produto esta em uma comanda aberta; desative-o ou feche/cancele a comanda antes de excluir");
      const del = await repos.products.remove(pool, id, empresaId);
      if (!del.rowCount) throw httpError(404, "product_not_found", "Produto nao encontrado");
      return { ok: true };
    },
    async setProductImage({ productId, empresaId, buffer, mimeType }) {
      assertUuid(productId, "invalid_id", "Produto invalido");
      if (!buffer || !buffer.length) throw httpError(400, "image_required", "Envie um arquivo de imagem");
      if (buffer.length > MAX_IMAGE_BYTES) throw httpError(413, "image_too_large", "Imagem acima de 10 MB");
      const kind = sniffImageType(buffer);
      if (!kind) throw httpError(415, "unsupported_image_type", "Tipo de imagem nao suportado (use PNG, JPEG, WebP ou GIF)");
      const processed = await processImage(buffer);
      const product = (await repos.products.getById(pool, productId, empresaId)).rows[0];
      if (!product) throw httpError(404, "product_not_found", "Produto nao encontrado");
      const objectName = "products/" + productId + "/" + crypto.randomUUID() + ".webp";
      const newPath = await storage.uploadProductImage(processed, "image/webp", objectName);
      try {
        await repos.products.setImagePath(pool, productId, newPath, empresaId);
      } catch (e) {
        await storage.deleteObject(newPath).catch(() => {});
        throw e;
      }
      if (product.image_path) {
        await storage.deleteObject(product.image_path).catch(err => {
          console.error("[storage] falha ao remover imagem antiga (objeto orfao):", err.message);
        });
      }
      return { imagePath: newPath, publicUrl: storage.publicUrl(newPath) };
    },
    async removeProductImage({ id, empresaId }) {
      assertUuid(id, "invalid_id", "Produto invalido");
      const product = (await repos.products.getById(pool, id, empresaId)).rows[0];
      if (!product) throw httpError(404, "product_not_found", "Produto nao encontrado");
      await repos.products.setImagePath(pool, id, null, empresaId);
      if (product.image_path) {
        await storage.deleteObject(product.image_path).catch(() => {});
      }
      return { ok: true };
    }
  };
}
