# Plano de correção — auth e rotas em dev + produção (Commander)

**Data:** 2026-12-09 · **Projeto:** Commander (comandas — bar/restaurante)
**Regra mestra:** SEM NENHUM COMMIT até aprovação explícita do usuário.
**Executor:** o usuário roda os comandos marcados como "USUÁRIO". O agente não executa ações externas.

---

## 1. Decisões aprovadas (turno 147)

| Questão | Opção escolhida |
|---|---|
| Q1 — Cookie de sessão (A1) | **SameSite=None com nome `session`** |
| Q2 — Redis dev (B2) | **Proxy público do Railway** (`autorack.proxy.rlwy.net:53109`) |
| Q3 — Deploy frontend (A3) | **Rebuild no terminal do usuário** (`npm run build`) |
| Q4 — Aprovação geral | **Aprovar tudo** (Partes A e B) |

---

## 2. Diagnóstico com provas

### 2.1 Produção — bloqueador real: cookie cross-domain

- [`server/src/routes/auth.js`](server/src/routes/auth.js) gravava o cookie como
  `__Host-session` com `sameSite: 'lax'`.
  - O prefixo `__Host-` é **host-bound**: o navegador só o envia de volta ao mesmo host.
  - `SameSite=Lax` não envia cookie em chamadas **cross-site**.
  - Front (`commander.dejesusrodrigoneves.workers.dev`) → API
    (`natural-rejoicing-production-42088d9e.up.railway.app`) é cross-site.
  - **Consequência:** o `POST /api/auth/login` responde 201 e seta o cookie, mas o
    navegador NÃO o envia nas chamadas seguintes → **TODAS as rotas autenticadas
    falham 401 "Sessão não encontrada"** (`/api/auth/me`, mesas, pedidos, caixa…).
- O `requireAuth`/`logout` já aceitam o nome `session` (leitura dupla em
  `req.cookies?.session || req.cookies?.['__Host-session']`) — só o SET precisava mudar.
- Provas de integridade em produção (lidas, não alteradas):
  - `GET /api/health` → 200 `{"status":"ok","db":"ok","auth":{"configured":true,...}`.
  - `POST /api/companies` com payload inválido → 400 `invalid_body` (rota existe em prod).
  - Variáveis Railway íntegras: `ENCRYPTION_KEY` hex64 válida,
    `ALLOWED_ORIGINS` = workers.dev, `SUPABASE_ANON_KEY` (`sb_publishable_…`) e
    `SUPABASE_SERVICE_ROLE_KEY` (`sb_secret_…`, formato novo — não truncada).
- O bundle do Cloudflare publicado (`assets/index-BDGDaQpW.js`, 87.917 bytes) **não**
  contém a regra same-origin de dev nem o diagnóstico `__CMD_DEBUG__` → precisa rebuild + redeploy.

### 2.2 Dev — 503 em `/api/auth/me` e `/api/companies`

1. Respostas 503 **same-origin** (localhost:5173) provam proxy Vite + backend local ativos;
   o 503 vem do `preHandler` de auth ([`server/src/routes/auth.js`](server/src/routes/auth.js))
   quando `auth.supabase && auth.redis` estão nulos (boot falhou → `auth_misconfigured`).
2. `loadConfig` com o `.env` real → `authConfigured: false`; **único** problema: ENCRYPTION_KEY.
3. `.env` tinha `ENCRYPTION_KEY` em **base64** (64 chars com `+/=`); [`server/src/auth/session.js`](server/src/auth/session.js)
   exige **hex64** (`/^[0-9a-fA-F]{64}$/`) → `createAuthClients` lança `auth_misconfigured`.
4. `REDIS_URL` do .env apontava para `redis.railway.internal:6379` (rede privada do Railway —
   inacessível do PC) com `rediss://` e usuário errado; porta 6379 local fechada.
5. [`server/package.json`](server/package.json) não carregava `.env` (`node --watch src/index.js`
   sem `--env-file`) — [`server/src/index.js`](server/src/index.js) não importa dotenv.

---

## 3. Parte A — Produção

### A1 — Cookie cross-domain (código) — **aplicado no workspace**

- [`server/src/routes/auth.js`](server/src/routes/auth.js):
  - Login grava `session` (sem prefixo) com `sameSite: 'none'` + `secure: true` + `httpOnly`.
  - `/logout` limpa `session`, `__Host-session` e `__Host_session` (legados).
- [`server/tests/companies.routes.test.mjs`](server/tests/companies.routes.test.mjs#L142):
  cookie de teste atualizado para `session`.

> ⚠️ `SameSite=None` é rejeitado pelo navegador sem `Secure` — as duas flags vão juntas.

### A2 — Deploy do backend — **USUÁRIO**

```bash
railway up --detach --service natural-rejoicing --environment production
```

- Leva os fixes de companies (upsert `ON CONFLICT` + auto-confirm pós-signup) **e** o A1.
- Verificar depois: `GET https://natural-rejoicing-production-42088d9e.up.railway.app/api/health`
  → `auth.configured: true` e `problems: []`.

### A3 — Rebuild + deploy do frontend — **USUÁRIO**

```bash
npm run build
```

- Publicar o `dist/` novo no Cloudflare (workers.dev).
- O build novo já inclui: `src/js/config.js` com regra same-origin de dev +
  diagnóstico `__CMD_DEBUG__` + `index.html` atualizado.
- Conferir que o bundle publicado é outro hash (≠ `index-BDGDaQpW.js`).

### A4 — Validação ponta a ponta em produção — **USUÁRIO (navegador)**

1. Criar empresa com **email novo** → esperar 201.
2. Login → DevTools → cookie `session` com `SameSite=None; Secure`.
3. `/api/auth/me` → 200 (antes: 401).
4. Criar mesa → criar pedido → adicionar itens → fechar no caixa.
5. Critério: **todas** as rotas autenticadas respondem 200.

---

## 4. Parte B — Dev local

### B1 — `.env` ENCRYPTION_KEY hex64 — **aplicado no workspace**

```
ENCRYPTION_KEY="c9cdc183dcbe0f402658f0938608e7a3412d7afd02c859cf1544649ae6b3bc8a"
```

### B2 — `.env` REDIS_URL via proxy público — **aplicado no workspace**

```
REDIS_URL="redis://djesustcpnevesrodrigo:gcabecaBelgoleitoxyWVzhuugVJWYQcSgelolSKcamisaodPbxbWdxe@autorack.proxy.rlwy.net:53109"
```

- URL lida diretamente de `REDIS_PUBLIC_URL` no Railway (usuário/senha/scheme corretos).

### B3 — Script dev carrega .env — **aplicado no workspace**

```json
"dev": "node --env-file=../.env --watch src/index.js"
```

- `start` **intocado**: produção usa as variáveis do Railway (não há `.env` no container).

### B4 — Subir o ambiente dev — **USUÁRIO**

```bash
# terminal 1
cd server && npm run dev
# terminal 2 (raiz)
npm run dev
```

- Esperado: log `[redis] pronto para operações`, boot sem `authProblems`,
  `/api/auth/me` → 401 (sem sessão), criação de empresa → 201.

---

## 5. Validação (após A2/A3/B4) — **USUÁRIO**

```bash
npm run test:server        # baseline anterior: ok=97 falhou=2 (2 falhas de rede do sandbox)
```

---

## 6. Rollback (se algo der errado)

| Item | Rollback |
|---|---|
| Cookie (A1) | Restaurar `setCookie('__Host-session', …, sameSite: 'lax')` em auth.js |
| `.env` (B1/B2) | Valores antigos documentados na seção 2.2 (base64 + redis.railway.internal) |
| Deploy (A2/A3) | `railway rollback` / republicar bundle anterior no Cloudflare |

## 7. Pendências secundárias (fora do escopo aprovado)

- Evolução futura: domínio próprio unificado (app/api mesmo registrável) → cookie volta a poder ser `__Host-`.
- `0003` pg_constraint conrelid; remoção de deps raiz (ioredis/redis/dotenv) na Phase 4;
  `app.config.frontendUrl` para redirectTo de reset de senha.
