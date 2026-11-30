# Plano de implementação — Commander (mesas, caixa, catálogo e comanda 80 mm)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax (- [ ]) for tracking.

**Goal:** evoluir o gerenciador de mesas de um único index.html para um sistema persistente single-tenant: frontend estático separado (HTML/CSS/JS) no Cloudflare Pages, API Node na Railway com todas as credenciais, banco Supabase Postgres, imagens no Supabase Storage com compressão, caixa com troco/retiradas/reforços e histórico, e comanda impressa em 80 mm sem fechar a conta.

**Architecture:** navegador chama somente a API pública (VITE_API_URL) publicada no Cloudflare Pages; a API Fastify na Railway faz validação, regras de negócio e transações no Postgres, e usa service_role apenas no servidor para o Storage. Dados legados migram por arquivo JSON exportado no navegador antigo e importado no novo.

**Tech Stack:** Node.js LTS; frontend JavaScript vanilla + Vite + Vitest; backend Fastify + pg + zod + @fastify/helmet, @fastify/cors, @fastify/rate-limit, @fastify/multipart + sharp + @supabase/supabase-js (somente servidor); PostgreSQL via migrações SQL em supabase/migrations; testes com node:test (backend unitário) e Vitest (frontend); testes de integração de banco ativados por TEST_DATABASE_URL e ignorados quando ausente.

**Spec:** docs/superpowers/specs/2026-11-24-commander-design.md — este plano argumenta a partir da spec; o executor deve ler as duas.

## Global Constraints

- Sem autenticação, multiempresa, descontos, taxa de serviço, divisão de pagamento ou nota fiscal nesta versão; qualquer um desses itens interrompe a implementação e volta ao responsável.
- Single-tenant: nenhuma coluna de empresa e nenhum filtro por tenant.
- Nenhuma credencial do Supabase ou DATABASE_URL no frontend, no dist ou no Git; somente variáveis da Railway no backend.
- Valores monetários em numeric(12,2), arredondamento half-up em 2 casas; quantidades inteiras positivas na API.
- Datas gravadas em UTC; dia operacional calculado em America/Sao_Paulo.
- Formas de pagamento: Pix, Dinheiro, Cartao de crédito, Cartao de débito.
- UI em pt-BR; nome do bar na via: Meu Bar.
- Impressão via navegador em papel térmico de 80 mm; imprimir nunca fecha conta nem libera mesa.
- Um caixa aberto por vez; uma comanda aberta por mesa; fechar conta exige caixa aberto e associa a venda ao caixa em transação única.
- Commits frequentes ao final de cada tarefa; nada de segredos em commits.

## Review Focus

1. Pagamento concorrente com fechamento de caixa — a ordem de locks (caixa antes da comanda) e a revalidação de status deve ser testada com duas transações concorrentes (Task 6).
2. Importação legada duplicada ou concorrente — hash SHA-256 + lock transacional; mesmo arquivo devolve o mesmo resultado e arquivo diferente devolve 409 (Task 8).
3. Integridade histórica de preço — editar ou excluir produto não pode alterar order_items de comandas fechadas (Task 5).
4. Arredondamento monetário e fronteira de dia em America/Sao_Paulo — testes de centavos e de meia-noite (Tasks 5, 6 e 9).
5. Segredo vazando no build público — script que escaneia dist atrás de nomes de variáveis secretas (Tasks 9 e 12).

---

## Task 1: Higiene do repositório e scaffolding

**Files:**
- Create: .gitignore, .env.example, package.json, vite.config.js, server/package.json, scripts/check-repo.mjs
- Modify: .env (mantido local, nunca commitado)
- Test: scripts/check-repo.test.mjs

**Interfaces:**
- Produces: scripts npm padrão (dev, build, preview, test, test:server) no package.json raiz; server/package.json com start e test; VITE_API_URL lido de import.meta.env no frontend (Task 9).

- [ ] Passo 1: escrever teste que falha em scripts/check-repo.test.mjs: falha se .env estiver rastreado pelo git ou se .env.example contiver valores reais.
- [ ] Passo 2: rodar node --test scripts/check-repo.test.mjs e confirmar falha.
- [ ] Passo 3: git init; .gitignore com .env, node_modules, dist, legacy/index-original.html; .env.example apenas com nomes (VITE_API_URL e a lista das variáveis do servidor comentadas); package.json raiz com vite/vitest; vite.config.js com build.outDir dist; server/package.json com fastify, pg, zod, sharp, @supabase/supabase-js e plugins.
- [ ] Passo 4: npm install na raiz e em server; rodar o teste e confirmar PASS; npm run build deve passar mesmo com o index.html atual.
- [ ] Passo 5: commit.

## Task 2: Ponte de exportação do legado (antes de reorganizar o index.html)

**Files:**
- Create: legacy/export-legacy.js, legacy/export-legacy.test.mjs, legacy/index-original.html (backup, ignorado pelo git)
- Modify: index.html (apenas acrescentar botão temporário de exportação)
- Test: legacy/export-legacy.test.mjs

**Interfaces:**
- Produces: buildLegacyExport(rawStorageValue) puro em legacy/export-legacy.js, retornando { formatVersion: 1, exportedAt, data: { products, tables, history } }; o botão do index.html chama downloadLegacyExport() e gera commander-legacy-export.json.

- [ ] Passo 1: teste que falha: dado um payload gestao-bar-v1 de exemplo, buildLegacyExport devolve formatVersion 1 e preserva products/tables/history; dado null, inclui o bootstrap de 12 produtos e 12 mesas.
- [ ] Passo 2: rodar node --test legacy/export-legacy.test.mjs e confirmar falha.
- [ ] Passo 3: copiar index.html atual para legacy/index-original.html; implementar legacy/export-legacy.js e o botão mínimo no index.html chamando a função de exportação.
- [ ] Passo 4: rodar os testes (PASS) e abrir o arquivo local no navegador para conferir que o botão gera o JSON.
- [ ] Passo 5: commit.

## Task 3: Migrações do banco e runner

**Files:**
- Create: supabase/migrations/0001_init.sql, server/scripts/migrate.js
- Test: server/tests/migrations.test.mjs

**Interfaces:**
- Produces: esquema completo (categories, products, dining_tables, cash_registers, cash_movements, orders, order_items, import_locks) com: unicidade de número de mesa; unicidade case-insensitive de nome de categoria; índice parcial unique de uma comanda open por mesa; índice parcial unique de um caixa open; orders.table_id ON DELETE SET NULL com table_number histórico; tipos numeric(12,2) e integer de quantidade; runMigrations(pool) em server/scripts/migrate.js.

- [ ] Passo 1: teste que falha: runMigrations contra TEST_DATABASE_URL cria as tabelas e o banco rejeita uma segunda comanda open na mesma mesa; sem TEST_DATABASE_URL o teste faz skip.
- [ ] Passo 2: rodar node --test server/tests/migrations.test.mjs e confirmar falha/skip.
- [ ] Passo 3: escrever 0001_init.sql e migrate.js (transação por migração, tabela schema_migrations).
- [ ] Passo 4: rodar o teste com TEST_DATABASE_URL (PASS) e sem a variável (skip limpo).
- [ ] Passo 5: commit.

## Task 4: Esqueleto do backend

**Files:**
- Create: server/src/config.js, server/src/db.js, server/src/storage.js, server/src/app.js, server/src/index.js, server/src/routes/health.js
- Test: server/tests/app.test.mjs, server/tests/config.test.mjs

**Interfaces:**
- Consumes: variáveis de ambiente validadas por loadConfig() (zod): DATABASE_URL, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_STORAGE_BUCKET, ALLOWED_ORIGINS, PORT.
- Produces: createApp({ config, pool, storage }) retornando Fastify com helmet, CORS por origem, rate-limit e handler de erro no formato { error: { code, message } }; createPool(config); createStorage(config) com uploadProductImage(buffer, mime), deleteObject(path), publicUrl(path); index.js faz listen em 0.0.0.0:PORT.

- [ ] Passo 1: testes que falham: loadConfig rejeita sem DATABASE_URL; GET /api/health responde 200 { status: "ok" } via app.inject; rota inexistente responde JSON com error.code.
- [ ] Passo 2: rodar os testes e confirmar falha.
- [ ] Passo 3: implementar os módulos acima.
- [ ] Passo 4: rodar os testes (PASS) e subir o servidor local com variáveis dummy conferindo o health.
- [ ] Passo 5: commit.

## Task 5: Mesas e comandas (domínio, repositórios, rotas)

**Files:**
- Create: server/src/domain/money.js, server/src/domain/orders.js, server/src/repositories/*.js, server/src/services/tables.js, server/src/services/orders.js, server/src/routes/tables.js, server/src/routes/orders.js, server/tests/money.test.mjs, server/tests/orders.integration.test.mjs
- Test: os arquivos de teste acima

**Interfaces:**
- Consumes: createApp da Task 4; esquema da Task 3.
- Produces: money.js exporta toCents, fromCents, round2, lineTotal(unitPrice, qty) = round2(unit*qty), orderTotal(items) = soma das linhas; serviços: createTable(number), listTablesWithStatus(), deleteTable(id) (409 se houver comanda open), openOrder(tableId), getOrder(orderId), addItem(orderId, productId) (fotografia de nome/preço no item), setItemQuantity(orderId, productId, qty) (qty 0 remove; só inteiros positivos), removeItem, cancelOrder(orderId), closeOrder(orderId, paymentMethod) em transação com lock da comanda e do caixa aberto, gravando cash_register_id e total; rotas REST correspondentes sob /api.

- [ ] Passo 1: testes que falham: round2(0.005) arredonda para 0.01; lineTotal(12, 3) = 36.00; integração: abrir duas comandas na mesma mesa devolve 409; fechar conta associa cash_register e libera a mesa; editar produto não altera item de venda fechada; cancelamento não entra em vendas.
- [ ] Passo 2: rodar os testes e confirmar falha.
- [ ] Passo 3: implementar money, repositórios, serviços transacionais e rotas.
- [ ] Passo 4: rodar unitários (PASS) e integração com TEST_DATABASE_URL (PASS ou skip).
- [ ] Passo 5: commit.

## Task 6: Caixa, movimentações e relatórios

**Files:**
- Create: server/src/domain/cash.js, server/src/services/cash.js, server/src/routes/cash.js, server/tests/cash.test.mjs, server/tests/cash.integration.test.mjs
- Test: os arquivos acima

**Interfaces:**
- Consumes: Task 5 (vendas e trava de concorrência).
- Produces: cash.js exporta expectedCash({ openingAmount, cashSales, additions, withdrawals }) = opening + cashSales + additions - withdrawals e cashDifference(informed, expected) = informed - expected; serviço: openRegister(openingAmount) (409 se já existe open), getCurrentRegister(), addMovement(registerId, { type: withdrawal|addition, amount, description }), closeRegister(registerId, informedCash) (bloqueia se houver comandas open; trava primeiro o caixa, depois as comandas, e recalcula vendas em dinheiro dentro da transação), listHistory(filter), getRegisterReport(id) com totais por pagamento e movimentações; rotas /api/cash/*.

- [ ] Passo 1: testes que falham: expectedCash({ openingAmount: 100, cashSales: 250, additions: 50, withdrawals: 30 }) = 370; cashDifference(365, 370) = -5; fechar caixa com comanda open devolve 409; teste de concorrência: closeOrder e closeRegister simultâneos não permitem venda em caixa fechado (ordem de locks caixa depois comanda... na verdade caixa primeiro, comanda depois).
- [ ] Passo 2: rodar e confirmar falha.
- [ ] Passo 3: implementar domínio, serviço e rotas.
- [ ] Passo 4: rodar testes (PASS/skip).
- [ ] Passo 5: commit.

## Task 7: Catálogo (categorias/produtos) e imagens no Storage

**Files:**
- Create: server/src/services/catalog.js, server/src/routes/categories.js, server/src/routes/products.js, server/src/routes/product-images.js, server/tests/catalog.test.mjs, server/tests/images.test.mjs
- Test: os arquivos acima

**Interfaces:**
- Consumes: createStorage da Task 4 (injetável para testes).
- Produces: CRUD de categorias (nome único ci; exclusão devolve 409 quando há produtos; desativar não apaga) e produtos (category_id obrigatório, price > 0; excluir preserva histórico porque order_items guarda fotografia); POST /api/products/:id/image recebe multipart (limite de tamanho, tipo real verificado), normaliza com sharp para WebP (maior lado 1200 px, alvo até 256 KB), gera nome no servidor, faz upload no bucket, atualiza products.image_path, e só depois do commit apaga o objeto antigo; se o banco falhar após upload, remove o objeto novo por compensação; leitura devolve publicUrl.

- [ ] Passo 1: testes que falham: categoria duplicada (mesmo nome com caixa diferente) devolve 409; excluir categoria com produtos devolve 409; upload com tipo inválido devolve 415; pipeline com storage falso confirma que objeto antigo só é apagado após commit e que objeto novo é removido se o commit falhar.
- [ ] Passo 2: rodar e confirmar falha.
- [ ] Passo 3: implementar serviços e rotas.
- [ ] Passo 4: rodar testes (PASS).
- [ ] Passo 5: commit.

## Task 8: Importação do JSON legado

**Files:**
- Create: server/src/domain/legacy-import.js, server/src/services/import-legacy.js, server/src/routes/imports.js, server/tests/legacy-import.test.mjs, server/tests/legacy-import.integration.test.mjs
- Test: os arquivos acima

**Interfaces:**
- Consumes: esquema da Task 3 (import_locks) e hash SHA-256 do conteúdo canônico do JSON.
- Produces: POST /api/imports/legacy/preview devolve contagens (categorias, produtos, mesas, comandas abertas, vendas); POST /api/imports/legacy/confirm valida com zod, exige predicado de banco vazio (nenhuma categoria/produto/mesa/comanda/caixa e nenhuma importação anterior), trava com pg_advisory_xact_lock mais linha em import_locks com o hash, mapeia ids antigos para UUIDs, grava source = legacy_localstorage, opened_at nulo nas vendas fechadas do legado, e desfaz tudo em caso de erro; mesmo hash devolve o resultado anterior (idempotente), hash diferente após importação devolve 409.

- [ ] Passo 1: testes que falham: preview conta 12 produtos/12 mesas no bootstrap; confirm com o mesmo arquivo duas vezes não duplica; arquivo diferente devolve 409; banco com dados reais devolve 409; payload com linha inválida faz rollback e deixa o banco vazio.
- [ ] Passo 2: rodar e confirmar falha.
- [ ] Passo 3: implementar domínio, serviço transacional e rotas.
- [ ] Passo 4: rodar testes (PASS/skip de integração).
- [ ] Passo 5: commit.

## Task 9: Reestruturação do frontend em arquivos separados

**Files:**
- Modify: index.html (fica magro: referencia /src/styles/style.css e /src/js/main.js)
- Create: src/styles/style.css, src/js/main.js, src/js/config.js, src/js/api.js, src/js/state.js, src/js/utils/money.js, src/js/utils/dates.js, src/js/utils/dom.js, src/js/views/mesas.js, src/js/views/produtos.js, src/js/views/caixa.js, src/js/components/modal.js, src/tests/*.test.js, scripts/check-dist.mjs
- Test: src/tests/*.test.js e scripts/check-dist.mjs

**Interfaces:**
- Consumes: API das Tasks 4-8.
- Produces: config.js expõe API_BASE_URL de import.meta.env.VITE_API_URL; api.js expõe createApiClient(baseUrl, fetchImpl) com métodos espelhando as rotas (getBootstrap, listTables, createTable, deleteTable, openOrder, getOrder, addItem, setItemQuantity, cancelOrder, closeOrder, getReceipt, CRUD de categorias/produtos, uploadProductImage, endpoints de caixa, previewLegacyImport, confirmLegacyImport) e mapeia erros para { code, message }; utils/dates.js expõe dayKeySaoPaulo(date) para bucket de dia; main.js registra as views.

- [ ] Passo 1: testes que falham: formatBRL(12.5) = "R$ 12,50"; dayKeySaoPaulo de 2026-11-24T02:30:00Z (23:30 em SP do dia anterior) devolve o dia anterior; api client com fetch mockado mapeia 409 para error.code; check-dist falha se dist contiver SUPABASE_SERVICE_ROLE_KEY.
- [ ] Passo 2: rodar vitest e confirmar falha.
- [ ] Passo 3: separar CSS e JS do index.html atual para os arquivos acima, preservando o visual; implementar cliente e utils.
- [ ] Passo 4: npm run build PASS; vitest PASS; node scripts/check-dist.mjs PASS sobre dist.
- [ ] Passo 5: commit.

## Task 10: Telas operacionais de mesas, produtos e caixa

**Files:**
- Modify: src/js/views/mesas.js, src/js/views/produtos.js, src/js/views/caixa.js, src/js/state.js, src/js/components/modal.js
- Test: src/tests/views.test.js

**Interfaces:**
- Consumes: createApiClient da Task 9.
- Produces: view de mesas com cards livre/ocupada e botão adicionar/remover mesa; modal de comanda com catálogo por categoria, busca, botões de quantidade, total parcial ao vivo, cancelar e fechar conta com forma de pagamento; view de produtos com CRUD e gerenciador de categorias; view de caixa com abrir, retirada/reforço, fechar informando dinheiro contado e histórico com filtros.

- [ ] Passo 1: testes que falham: renderTableCard com comanda de 2 itens mostra total parcial correto; renderOrderModal lista itens com preço fotografado; renderCashSummary calcula esperado/diferença.
- [ ] Passo 2: rodar vitest e confirmar falha.
- [ ] Passo 3: implementar as views e a ligação com a API (estados de loading/erro, confirmações destrutivas).
- [ ] Passo 4: vitest PASS; conferência manual no navegador local contra API local.
- [ ] Passo 5: commit.

## Task 11: Comanda impressa de 80 mm

**Files:**
- Create: src/styles/print.css, src/js/utils/receipt.js
- Modify: src/js/views/mesas.js (botão imprimir), src/js/views/caixa.js (reimprimir do histórico)
- Test: src/tests/receipt.test.mjs

**Interfaces:**
- Produces: buildReceiptHtml(order, { barName }) puro, gerando cupom com nome do bar, mesa, data/hora local, itens com quantidade, preço unitário, subtotal, total e a menção "Comanda não fiscal"; print.css com @page de 80 mm e @media print que isola o cupom; imprimir chama window.print() sem alterar status da comanda.

- [ ] Passo 1: teste que falha: buildReceiptHtml com pedido de exemplo contém cada item, quantidade, subtotais, total e o texto não fiscal; teste de arquivo confirma print.css com 80mm e @media print.
- [ ] Passo 2: rodar e confirmar falha.
- [ ] Passo 3: implementar receipt.js, print.css e os botões de impressão/reimpressão.
- [ ] Passo 4: vitest PASS; teste manual de pré-visualização de impressão no navegador.
- [ ] Passo 5: commit.

## Task 12: Responsividade, deploy e verificação final

**Files:**
- Modify: src/styles/style.css (breakpoints 360/768/1280, alvos de toque, sem rolagem horizontal)
- Create: docs/deploy.md (comandos Railway do serviço server com contexto do repo, variáveis de ambiente, build/start; configuração do Cloudflare Pages com npm run build e dist; checklist de aceite manual da spec)
- Test: scripts/check-dist.mjs (criado na Task 9, usado no build final) + checklist manual

**Interfaces:**
- Consumes: tudo acima.
- Produces: build final sem segredos; docs/deploy.md com os passos exatos; verificação em 360 px, 768 px e 1280 px e impressão real na térmica de 80 mm.

- [ ] Passo 1: rodar npm run build e node scripts/check-dist.mjs; confirmar que o script falha se houver vazamento (teste com string dummy em arquivo temporário de dist).
- [ ] Passo 2: ajustar CSS responsivo até passar a conferência manual nos três tamanhos.
- [ ] Passo 3: escrever docs/deploy.md e executar o checklist da spec (fluxo completo de mesa, CRUD, caixa, migração, persistência entre aparelhos, impressão real, deploys reais).
- [ ] Passo 4: build + check-dist PASS; checklist marcado.
- [ ] Passo 5: commit final.

---

## Auto-revisão do plano

- Cobertura da spec: cada objetivo tem tarefa (Tasks 1-2 bootstrap/exportação, 3 banco, 4 API base, 5 mesas/comandas, 6 caixa, 7 catálogo/imagens, 8 migração, 9-11 frontend/impressão, 12 deploy/aceite).
- Cada passo permite escrever exatamente uma coisa; as interfaces entre tarefas estão nomeadas nas seções Interfaces.
- Tipos e nomes consistentes entre tarefas (money.js, cash.js, createApiClient, createApp).
- Review Focus: cada um dos cinco itens tem teste pino na tarefa dona.
