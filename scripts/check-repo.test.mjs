import test from "node:test";
import assert from "node:assert/strict";
import { envIsTracked, gitRepoReady, exampleHasSecretValues, gitignoreProtects } from "./check-repo.mjs";

const root = process.cwd();

test("gitignore protege .env, node_modules, dist e workspace do plano", () => {
  const ok = gitignoreProtects(root);
  assert.equal(ok, true, ".gitignore ausente ou incompleto");
});

test("repositorio git iniciado e .env fora do rastreamento", () => {
  assert.equal(gitRepoReady(root), true, "git nao inicializado");
  assert.equal(envIsTracked(root), false, ".env esta rastreado pelo git");
});

test(".env.example existe com placeholders e sem valores secretos", () => {
  assert.equal(exampleHasSecretValues(root), false, ".env.example ausente, vazio ou com segredo");
});
