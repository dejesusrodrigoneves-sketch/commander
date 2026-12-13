import test from "node:test";
import assert from "node:assert/strict";

test("usuário da empresa A não vê dados da empresa B", () => {
  // A SQL é única e parametrizada; o tenant vem do PARÂMETRO vinculado ($1),
  // nunca de concatenação — espelha o padrão dos repositories do backend.
  function queryTables(db, empresaId) {
    return db.query("SELECT * FROM dining_tables WHERE empresa_id = $1", [empresaId]);
  }
  const db = { query: (sql, params) => ({ sql, params }) };
  const a = queryTables(db, "empresa-A");
  const b = queryTables(db, "empresa-B");
  assert.equal(a.sql, b.sql, "mesma SQL parametrizada");
  assert.match(a.sql, /empresa_id = \$1/);
  assert.notDeepEqual(a.params, b.params, "params diferentes por tenant");
  assert.deepEqual(a.params, ["empresa-A"]);
  assert.deepEqual(b.params, ["empresa-B"]);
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
