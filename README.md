# Commander

Sistema pessoal de gestão para bar — mesas, comandas, catálogo de produtos, caixa e pagamentos (Pix, dinheiro com cálculo de troco, cartão com acréscimo automático: débito 2%, crédito 6%).

> ⚠️ **Projeto pessoal** — desenvolvido e mantido por um único dev. Todo código, estrutura e decisões são de responsabilidade do desenvolvedor. Pull requests e sugestões são bem-vindas, mas serão revisadas e aprovadas caso a caso.

## 🧱 Stack

| Camada | Tecnologia |
|--------|-----------|
| Frontend | Vanilla JS + Vite (SPA estática) |
| Backend | Node.js + Fastify |
| Banco de dados | PostgreSQL (Supabase) com RLS multi-tenant |
| Sessões | Redis (Railway) + cookie HttpOnly |
| Auth | Supabase Auth (email/senha) |
| Storage | Supabase Storage (imagens de produtos) |
| Deploy | Railway (API) + Cloudflare Workers (frontend) |

## 📁 Estrutura

```
├── index.html              # Entrada do frontend
├── src/
│   ├── js/                 # Módulos JS (views, api, auth, state)
│   ├── styles/             # CSS (tema, layout, impressão 80mm)
│   └── tests/              # Testes do frontend (node --test)
├── server/
│   ├── src/
│   │   ├── routes/         # Rotas HTTP (auth, orders, tables, cash, catalog...)
│   │   ├── services/       # Regras de negócio
│   │   ├── repositories/   # Queries SQL (pg pool)
│   │   ├── auth/           # Sessões, Redis, middleware
│   │   └── domain/         # Erros, dinheiro, cash
│   └── tests/              # Testes do backend
├── supabase/migrations/    # 7 migrations SQL versionadas
├── scripts/                # Utilitários (check-repo, check-dist)
├── DEPLOY.md               # Guia de deploy (Railway + Cloudflare)
├── DESIGN.md               # Referência visual de design
└── railway.json            # Config do Railway
```

## 🚀 Como rodar localmente

### Pré-requisitos
- Node.js 20+
- Conta no Supabase (projeto criado, migrations aplicadas)
- Instância Redis (local ou Railway)

### Passos

```bash
# 1. Instalar dependências
npm install
npm install --prefix server

# 2. Configurar variáveis de ambiente
cp .env.example .env
# Editar .env com suas credenciais (ver tabela abaixo)

# 3. Aplicar migrations no Supabase
npm run migrate --prefix server

# 4. Rodar backend (porta 3000)
npm run dev --prefix server

# 5. Em outro terminal, rodar frontend (porta 5173)
npm run dev
```

Abra `http://localhost:5173` — o Vite faz proxy de `/api` para `localhost:3000`.

## 🔐 Variáveis de ambiente (`.env`)

| Variável | Descrição |
|----------|-----------|
| `DATABASE_URL` | Conexão Postgres (Supabase pooler) |
| `SUPABASE_URL` | URL do projeto Supabase |
| `SUPABASE_ANON_KEY` | Chave pública (só backend) |
| `SUPABASE_SERVICE_ROLE_KEY` | Chave admin (só backend, nunca no frontend) |
| `SUPABASE_STORAGE_BUCKET` | Bucket para imagens de produtos |
| `REDIS_URL` | Conexão Redis (Railway public URL) |
| `ENCRYPTION_KEY` | 64 hex chars — criptografa tokens no Redis |
| `SESSION_SECRET` | Segredo para cookies assinados |
| `ALLOWED_ORIGINS` | CORS — ex: `http://localhost:5173,https://seu-dominio.workers.dev` |
| `PORT` | Porta do backend (padrão 3000) |

## 🧪 Testes

```bash
npm test                 # frontend + scripts
npm run test:server      # backend
```

Testes de integração com Postgres são ignorados sem `TEST_DATABASE_URL`.

## 🚢 Deploy

Veja **[DEPLOY.md](DEPLOY.md)** para instruções completos de deploy no Railway (backend) e Cloudflare Workers (frontend).

## 📐 Design

Veja **[DESIGN.md](DESIGN.md)** para a referência visual (cores, tipografia, componentes).

## 🔒 Segurança

- Autenticação via Supabase Auth + sessão server-side no Redis (cookie HttpOnly, SameSite=None para cross-site)
- RLS habilitado em todas as tabelas multi-tenant — isolamento por `empresa_id`
- `SERVICE_ROLE_KEY` nunca exposta ao frontend
- Rate limit global (100 req/min) no backend
- Scripts `check-repo` e `check-dist` garantem que secrets não vazem para o build

## 🤝 Contribuindo

Este é um projeto pessoal mantido por um dev. Sugestões e PRs são bem-vindos, mas serão avaliados individualmente. Abra uma issue antes de grandes mudanças.
