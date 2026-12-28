# DEPLOY — Commander (API na Railway + Frontend no Cloudflare Pages)

Arquitetura aprovada: **1 serviço Railway = backend Fastify (`server/`)** e **Cloudflare Pages = frontend estático (`dist/`, build Vite)**. Deploy manual, **sem commits** (working tree local é a fonte; nada vai para o GitHub).

> Segredos (`DATABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, etc.) ficam **somente** nas variáveis de ambiente da Railway. O frontend recebe apenas `VITE_API_URL` (público por natureza).

---

## Fase 2 — Railway (backend) — MANUAL

1. No projeto Railway, crie um novo serviço a partir do repositório, com **Root Directory = `/`** (o `railway.json` na raiz define build/start/healthcheck):
   - Build command: `npm ci --prefix server`
   - Start command: `node server/src/index.js`
   - Healthcheck path: `/api/health`
   - **Node 22+**: garantido por `engines` nos `package.json` + `.nvmrc` na raiz. Se o log mostrar `Node.js v18`, o Nixpacks ignorou o engines — confira se o Root Directory está na raiz do repo. O `@supabase/supabase-js` 2.119+ crash-a no boot em Node < 22 (realtime-js exige WebSocket nativo).
2. Variáveis de ambiente do serviço (copie do seu `.env` local — nunca commite):
```bash
   DATABASE_URL=postgresql://postgres:SENHA@db.SEU-PROJETO.supabase.co:5432/postgres
   SUPABASE_URL=https://SEU-PROJETO.supabase.co
   SUPABASE_SERVICE_ROLE_KEY=sb_secret_...
   SUPABASE_STORAGE_BUCKET=product-images
   ALLOWED_ORIGINS=https://SEU-PROJETO.pages.dev,http://localhost:5173
   PORT=3000
```
   > Depois de publicar o Pages, garanta que o domínio final `https://SEU-PROJETO.pages.dev` esteja em `ALLOWED_ORIGINS` (CORS).
3. Networking → **Generate Domain** → anote a URL pública, ex.:
   `https://commander-api-production-xxxx.up.railway.app`
4. **DATABASE_URL deve ser a do TRANSACTION POOLER** (porta 6543): copie em Supabase → Project Settings → Database → Connection string → Transaction pooler. O host direto `db.<ref>.supabase.co` hoje só tem IPv6 e a VM da Railway dá ENETUNREACH. Com o pooler (IPv4) o boot aplica as migrações sozinho (idempotente, não derruba o app).
4b. Migrações manuais (opcional, local):
```bash
   DATABASE_URL="postgresql://..." node server/scripts/migrate.js
```
5. Validação (esperado JSON, não HTML):
   - `GET /` → 200 JSON com name=Commander API, status=ok, endpoints (a rota raiz fica no app, sem prefixo /api)
   - `GET /api/health` → {"status":"ok",...}
   - `GET /api/tables` → [] ou lista de mesas
   - Se `/api/health` devolver HTML, o serviço está servindo estático — revise o start command.

## Fase 3 — Cloudflare Pages (frontend) — MANUAL

1. Build local já com a URL da API (o `VITE_API_URL` entra no bundle em build time):
```powershell
   $env:VITE_API_URL="https://commander-api-production-xxxx.up.railway.app"
   npm run build
   node scripts/check-dist.mjs
```
   Confira no bundle: `dist/assets/*.js` deve conter `up.railway.app` e **não** `localhost:3000`.
2. Publique **sem commit** via Direct Upload:
   - Pages → Create a project → **Upload assets** (sem conectar Git) → selecione a pasta `dist/` → nome ex. `commander`.
   - Alternativa CLI: `npx wrangler pages deploy dist --project-name=commander`
3. Validação: abra `https://commander.pages.dev` — o aviso de API indisponível deve sumir e as mesas devem carregar.

## Fase 4 — Verificação end-to-end

Fluxo no Pages: abrir caixa → abrir comanda numa mesa → adicionar produto → fechar com **Cartão de débito (2%)** ou **crédito (6%)** → conferir acréscimo no recibo → imprimir.

## Segurança pós-deploy

- Rotacione a `SUPABASE_SERVICE_ROLE_KEY` no Supabase (Settings → API) se ela vazou em logs/sessões, e atualize a variável na Railway.
- Opcional: pause o serviço estático antigo na Railway (`natural-rejoicing-...`) que servia o frontend com build errado.
- O `check-dist.mjs` bloqueia o build se houver segredos no `dist/`.

## Dev local

```bash
npm run dev                   # frontend em http://localhost:5173 com proxy /api -> localhost:3000
npm run dev --prefix server   # backend em http://localhost:3000 (precisa do .env)
```
`VITE_API_URL` unset em dev → fallback `http://localhost:3000` (ver `src/js/config.js`).


## Variáveis de ambiente — Autenticação e Segurança

### Backend (Railway)

> [!CAUTION]
> **NUNCA use aspas nos valores das variáveis da Railway.** O painel da Railway injeta o valor **CRU** e **NÃO remove aspas** — diferente do `dotenv` local, que remove aspas simples/duplas do `.env`.
>
> - **Caso real observado:** `ENCRYPTION_KEY` com 64 caracteres hexadecimais **entre aspas** chega ao processo com **66 caracteres** e derruba o boot com `ENCRYPTION_KEY deve conter exatamente 64 caracteres hexadecimais`. Como o serviço usa `restartPolicyType = ON_FAILURE`, isso vira um **loop de redeploy**.
> - **O arquivo `.env` NÃO é lido na Railway** — o log mostra `injected env (0) from .env`, ou seja, zero variáveis vieram do arquivo; valem apenas as variáveis definidas no painel.
> - O deploy é **manual**, via `railway up` a partir da **working tree**, **sem commits** (nada vai para o GitHub).
> - `ENCRYPTION_KEY` = exatamente **64 caracteres hexadecimais** (`[0-9a-f]`), **sem aspas**.
> - `REDIS_URL` precisa ser a **URL completa** `rediss://default:<senha>@<host>:6379` — sem o `@host` o `ioredis` lança `Invalid URL` já na construção do cliente.

As **12** variáveis do serviço Railway (todas sem aspas):

```
DATABASE_URL=postgresql://postgres:SENHA@HOST:6543/postgres
SUPABASE_URL=https://SEU-PROJETO.supabase.co
SUPABASE_ANON_KEY=sb_publishable_...
SUPABASE_SERVICE_ROLE_KEY=sb_secret_...
SUPABASE_STORAGE_BUCKET=product-images
ALLOWED_ORIGINS=https://SEU-PROJETO.pages.dev,http://localhost:5173
PORT=3000
ENCRYPTION_KEY=0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef
SESSION_SECRET=chave-aleatoria-com-32-bytes-ou-mais
REDIS_URL=rediss://default:SENHA@HOST:6379
FRONTEND_URL=https://SEU-PROJETO.pages.dev
NODE_ENV=production
```

### Frontend (Cloudflare Pages)
```
VITE_API_URL=https://<api>.up.railway.app
```

### Passos para criar o primeiro admin-mestre
1. Após o deploy, acesse o Supabase Auth e crie o primeiro usuário com role "admin".
2. Vincule esse usuário a uma empresa (ou crie a empresa primeiro via endpoint /api/companies como admin-mestre).
3. O admin-mestre pode ver todas as empresas e cadastrar novas empresas via endpoint /api/companies.
```

## Billing / Asaas (spec v2)

### Variáveis (Railway)
Ver bloco "Billing / Asaas" no `.env.example`. Regras:
- `ASAAS_API_KEY` e `ASAAS_WEBHOOK_TOKEN` **nunca** vão para o frontend.
- `ASAAS_BASE_URL`: produção `https://api.asaas.com`; sandbox `https://api-sandbox.asaas.com`.
  O boot loga erro forte quando `NODE_ENV=production` aponta para sandbox (guard B1.6), sem derrubar o app.

### Webhook do Asaas (criar POR AMBIENTE)
1. No painel Asaas (ou `POST /v3/webhooks`), crie o webhook apontando para
   `https://SEU-API.exemplo.app/api/webhooks/asaas`.
2. `sendType: SEQUENTIALLY` (preserva ordem); `authToken` = `ASAAS_WEBHOOK_TOKEN` (32–255 chars, não é a API Key).
3. Eventos mínimos: `PAYMENT_CONFIRMED, PAYMENT_RECEIVED, PAYMENT_OVERDUE, PAYMENT_DELETED, PAYMENT_RESTORED,
   PAYMENT_REFUNDED, PAYMENT_CHARGEBACK_REQUESTED, PAYMENT_AWAITING_CHARGEBACK_REVERSAL, PAYMENT_CHARGEBACK_DISPUTE,
   SUBSCRIPTION_CREATED, SUBSCRIPTION_UPDATED, SUBSCRIPTION_INACTIVATED, SUBSCRIPTION_DELETED,
   CHECKOUT_CREATED, CHECKOUT_PAID, CHECKOUT_CANCELED, CHECKOUT_EXPIRED`.
4. O endpoint valida o header `asaas-access-token` (timing-safe) e persiste em `billing_eventos`
   **antes** do 200 (idempotência por `event_id`). Sem token configurado, responde 401 para tudo (fail-closed).
5. A fila do Asaas pausa após 15 falhas consecutivas e eventos param há 14 dias são excluídos —
   monitore o e-mail de alerta e o job de reconciliação (`server/src/billing/job.js`, advisory lock) é a rede de segurança.

### Migrações
`0012_billing_empresas.sql` (colunas de billing em `empresas` + CHECKs + índices únicos parciais) e
`0013_billing_eventos.sql` (`billing_eventos`). Aplicadas no boot via `migrateAtBoot` (idempotente).

### successUrl do checkout (cartão)
O Asaas exige **URL absoluta** em `callback.successUrl`. A rota usa `FRONTEND_URL` (produção); sem essa env (dev local), o backend cai no **Origin do request** (`http://localhost:5173` no Vite). Sem nenhuma das duas, responde `502 checkout_sem_callback_base` com mensagem clara — nunca URL relativa.

### Multa/juros de Pix
A API do Asaas rejeita `fine`/`interest` em subscriptions **PIX** (parse_error). Configure multa (2%) e juros (1%/mês) para Pix no **painel Asaas** (conta → configurações de cobrança por tipo). Cartão continua recebendo `fine`/`interest` via API (checkout recorrente).
