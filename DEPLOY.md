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
```
DATABASE_URL=postgresql://...
SUPABASE_URL=https://<projeto>.supabase.co
SUPABASE_ANON_KEY=<chave anon pública>
SUPABASE_SERVICE_ROLE_KEY=<chave service_role — NUNCA no frontend>
REDIS_URL=rediss://<usuario>:<senha>@<host>:<porta>
SESSION_SECRET=<chave aleatória 32+ bytes>
ENCRYPTION_KEY=<chave aleatória 32 bytes hex para AES-256-GCM>
ALLOWED_ORIGINS=https://commander.dejesusrodrigoneves.workers.dev,http://localhost:5173
NODE_ENV=production
PORT=3000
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
