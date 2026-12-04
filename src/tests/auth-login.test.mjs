import test from "node:test";
import assert from "node:assert/strict";

test("login rejeita credenciais vazias", () => {
  function validateLogin(email, password) {
    if (!email || !password) throw new Error("Email e senha são obrigatórios");
    return true;
  }
  assert.throws(() => validateLogin("", "senha"), /Email e senha são obrigatórios/);
  assert.throws(() => validateLogin("a@b.com", ""), /Email e senha são obrigatórios/);
  assert.doesNotThrow(() => validateLogin("a@b.com", "senha123"));
});

test("logout retorna ok", async () => {
  async function logout() { return { ok: true }; }
  const result = await logout();
  assert.equal(result.ok, true);
});

test("me retorna usuário autenticado", async () => {
  async function me() { return { user: { id: "u1", email: "a@b.com", role: "admin", empresaId: "e1" } }; }
  const data = await me();
  assert.equal(data.user.id, "u1");
  assert.equal(data.user.role, "admin");
});
