# Commander

Sistema single-tenant de mesas, comandas, catálogo e caixa para bar.

## Estrutura

- index.html: entrada do frontend.
- src/styles: estilos da tela e da impressão térmica de 80 mm.
- src/js: módulos JavaScript das telas e integração com a API.
- server: API Fastify/Node, regras de negócio, Postgres e Storage.
- supabase/migrations: migrações SQL versionadas.
- legacy: backup e utilitário de exportação do sistema anterior.
- docs/superpowers: spec e plano de implementação.

## Comandos

~~~bash
npm install
npm install --prefix server
npm run dev                 # frontend Vite
npm run dev --prefix server # backend, porta 3000
npm run build               # gera dist
npm test                    # frontend e scripts
npm run test:server         # backend
node --test "scripts/**/*.test.mjs" "server/tests/**/*.test.mjs" "src/tests/**/*.test.mjs" "legacy/**/*.test.mjs"
~~~

Os testes de integração com Postgres são ignorados sem TEST_DATABASE_URL. Para executá-los, use um banco exclusivo de testes e defina essa variável.

Consulte docs/deploy.md para backup, importação, configuração de Supabase/Railway/Cloudflare e aceite em produção.

## Aviso de segurança

Esta versão não possui autenticação, conforme decisão aprovada. As chaves ficam somente no backend, mas a API continua pública. Não use service_role no navegador.
=======
# commander
