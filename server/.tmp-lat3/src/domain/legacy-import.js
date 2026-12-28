import { z } from "zod";
import crypto from "node:crypto";
import { round2 } from "./money.js?v=lat3";

const legacyItem = z.object({
  productId: z.string().optional(),
  name: z.string().min(1),
  price: z.number().nonnegative(),
  quantity: z.number().int().positive()
});

const legacyProduct = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  category: z.string().min(1),
  price: z.number().positive(),
  active: z.boolean().optional()
});

const legacyTable = z.object({
  id: z.union([z.number(), z.string()]),
  openedAt: z.string().nullable().optional(),
  items: z.array(legacyItem).default([])
});

const legacySale = z.object({
  id: z.string().optional(),
  table: z.union([z.number(), z.string()]),
  items: z.array(legacyItem),
  total: z.number().nonnegative(),
  payment: z.string().min(1),
  closedAt: z.string().min(1)
}).superRefine((sale, context) => {
  const linesTotal = sale.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  if (round2(linesTotal) !== round2(sale.total)) {
    context.addIssue({ code: "custom", message: "Total da venda nao reconcilia com os itens" });
  }
});

export const legacyPayloadSchema = z.object({
  formatVersion: z.literal(1),
  source: z.string().optional(),
  exportedAt: z.string().optional(),
  data: z.object({
    products: z.array(legacyProduct),
    tables: z.array(legacyTable),
    history: z.array(legacySale)
  })
});

function sortKeys(value) {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map(k => [k, sortKeys(value[k])]));
  }
  return value;
}

export function stableHash(payload) {
  return crypto.createHash("sha256").update(JSON.stringify(sortKeys(payload))).digest("hex");
}

export function summarizeLegacy(payload) {
  const parsed = legacyPayloadSchema.parse(payload);
  const categories = [...new Set(parsed.data.products.map(p => p.category.trim()).filter(Boolean))];
  const openTables = parsed.data.tables.filter(t => t.openedAt);
  return {
    categories: categories.length,
    products: parsed.data.products.length,
    tables: parsed.data.tables.length,
    openOrders: openTables.length,
    closedSales: parsed.data.history.length
  };
}
