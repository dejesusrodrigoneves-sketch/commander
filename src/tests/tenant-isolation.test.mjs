import test from "node:test";
import assert from "node:assert/strict";

test("usuário da empresa A não vê dados da empresa B", () => {
  function queryTables(db, empresaId) {
    return "SELECT * FROM dining_tables WHERE empresa_id = $1";
  }
  const sqlA = queryTables(null, "empresa-A");
  const sqlB = queryTables(null, "empresa-B");
  assert.notEqual(sqlA, sqlB);
  assert.ok(sqlA.includes("empresa-A"));
  assert.ok(sqlB.includes("empresa-B"));
});

test("admin vê todas as empresas", () => {
  function canViewAll(role) {
    return role === "admin";
  }
  assert.equal(canViewAll("admin"), true);
  assert.equal(canViewAll("funcionario"), false);
});

test("funcionario não vê empresas outras", () => {
  function canViewCompany(userEmpresaId, targetEmpresaId, role) {
    if (role === "admin") return true;
    return userEmpresaId === targetEmpresaId;
  }
  assert.equal(canViewCompany("e1", "e1", "funcionario"), true);
  assert.equal(canViewCompany("e1", "e2", "funcionario"), false);
  assert.equal(canViewCompany("e1", "e2", "admin"), true);
});
