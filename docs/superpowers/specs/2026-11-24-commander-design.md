# Commander — evolução do sistema de mesas

**Data:** 2026-11-24  
**Status:** aguardando aprovação do design pelo responsável  
**Porte:** projeto completo, não uma alteração pontual

## 1. Intenção e motivo

Transformar o gerenciador de mesas atual em um sistema persistente para a operação diária de um bar. Cada mesa pode consumir ao longo de todo o atendimento e paga somente no final. O operador precisa acompanhar o consumo parcial a qualquer momento e, quando o cliente pedir a conta, imprimir uma comanda de 80 mm com os itens, quantidades, preços e total.

O sistema também deve administrar mesas, categorias e produtos e registrar o faturamento por caixa, incluindo troco inicial, retiradas, reforços e histórico.

## 2. Situação atual

O diretório contém apenas index.html, .env e .env.example.

- O index.html concentra HTML, CSS e JavaScript em 1.247 linhas.
- Há 12 mesas fixas, com abertura, inclusão/remoção de itens, alteração de quantidade, cancelamento e fechamento.
- Produtos já podem ser criados, editados, ativados/desativados e excluídos.
- As categorias são fixas no HTML.
- Mesas, produtos e vendas são persistidos somente no localStorage sob gestao-bar-v1.
- O faturamento do dia é calculado a partir das vendas fechadas, mas não há histórico nem caixa.
- Há CSS responsivo básico em 800 px e 480 px.
- Existem valores de configuração do Supabase no .env, mas nenhuma integração.
- Não há build, testes, migrações ou configuração de hospedagem.

## 3. Objetivos

1. Preservar o fluxo simples atual: abrir mesa, lançar consumo, visualizar total parcial, imprimir, receber e liberar a mesa.
2. Persistir os dados no Supabase Postgres, sem depender do navegador como banco principal.
3. Fazer toda comunicação de backend por uma API hospedada na Railway; nenhuma credencial do Supabase no frontend.
4. Publicar somente os arquivos estáticos do frontend no Cloudflare Pages.
5. Separar HTML, CSS, JavaScript, backend e SQL em arquivos próprios, usando index.html como entrada do frontend.
6. Permitir criar e remover mesas, sem apagar o histórico das contas já fechadas.
7. Permitir criar e editar categorias e produtos, inclusive os importados do sistema atual.
8. Adicionar imagens aos produtos com compressão antes do upload e armazenamento no Supabase Storage.
9. Implementar abertura e fechamento de caixa, troco inicial, retiradas, reforços, totais por pagamento e histórico.
10. Gerar via do cliente para impressora térmica de 80 mm e permitir reimpressão pelo histórico.
11. Adaptar toda a interface para celular, tablet e desktop.
12. Importar uma única vez os dados existentes no localStorage, evitando duplicidades.

## 4. Não objetivos desta versão

- Login, logout, recuperação de senha ou qualquer outro mecanismo de autenticação.
- Multiempresa, cargos, permissões, convites ou gestão de usuários.
- Divisão de conta entre clientes ou pagamento misto em mais de uma forma.
- Descontos, acréscimos, taxa de serviço, gorjeta, estoque ou custo de produtos.
- Emissão de nota/cupom fiscal ou integração com fisco.
- Integração direta ESC/POS com modelos específicos de impressora.
- Aplicativo nativo, funcionamento offline ou sincronização instantânea entre operadores.
- Administração de infraestrutura por dentro do sistema.

## 5. Antiobjetivos

Será considerado fracasso mesmo que as telas funcionem se:

- uma venda fechada mudar de valor quando um produto for editado ou excluído;
- uma mesa puder ter duas comandas abertas;
- houver mais de um caixa aberto ao mesmo tempo;
- o faturamento incluir comandas canceladas ou ainda abertas;
- retiradas e reforços forem tratados como faturamento;
- imprimir uma comanda fechar a conta ou liberar a mesa;
- qualquer chave secreta aparecer no código, no build do Cloudflare ou no navegador;
- a migração duplicar produtos, mesas ou vendas;
- a interface principal ou a impressão ficar inutilizável em celular ou papel de 80 mm.

## 6. Decisões e restrições do responsável

- Uma empresa e um usuário inicialmente; dados **single-tenant**.
- **Nenhuma autenticação agora.** Não preparar nesta etapa telas ou modelo de usuários/empresas.
- Frontend em JavaScript puro, aproveitando o fluxo e o visual existentes.
- HTML, CSS e JavaScript separados; index.html referencia o CSS e o módulo JavaScript principal.
- Backend separado do frontend e hospedado na Railway, sem código dependente de APIs proprietárias da Railway, para permitir futura migração a uma VPS Hostinger ou equivalente.
- Supabase para Postgres e Storage.
- Cloudflare Pages somente para o frontend estático.
- Variáveis e credenciais de produção somente na Railway. A URL pública da API não é segredo e poderá constar em um arquivo de configuração pública do frontend.
- Impressão via navegador em papel térmico de 80 mm.
- Comanda atualizada na tela durante todo o consumo e impressa como via do cliente.

## 7. Abordagens consideradas

### 7.1 Um único HTML

Adicionar as integrações e funcionalidades no index.html atual.

- **Vantagem:** menor quantidade inicial de arquivos.
- **Desvantagens:** arquivo já extenso, baixa testabilidade, mistura de responsabilidades e alto risco de regressões.
- **Resultado:** rejeitada; o responsável pediu separação explícita das tecnologias.

### 7.2 JavaScript puro modular com Vite — escolhida

Manter o frontend sem framework, separar os módulos e usar Vite apenas para desenvolvimento e build. Criar uma API Node.js independente na Railway.

- **Vantagens:** aproveita o sistema atual, organiza o crescimento, permite testes e mantém o deploy simples.
- **Custo:** exige estruturar o projeto e reescrever a camada de persistência, embora não exija trocar o paradigma do frontend.
- **Resultado:** aprovada com a separação de arquivos e o backend na Railway.

### 7.3 Reescrita em React e TypeScript

Reconstruir o frontend com um framework e tipagem.

- **Vantagens:** componentização e ferramentas para aplicações maiores.
- **Desvantagens:** reescreve o que já funciona e aumenta o escopo e o custo desta versão.
- **Resultado:** rejeitada por não ser necessária aos objetivos atuais.

## 8. Arquitetura escolhida

~~~text
Celular / desktop
       |
       | HTML + CSS + JavaScript
       v
Cloudflare Pages (somente arquivos estáticos)
       |
       | HTTPS /api, JSON e upload de imagem
       v
API Node.js + Fastify na Railway
       |                         |
       | SQL/transações           | upload e remoção de imagens
       v                         v
Supabase Postgres             Supabase Storage
~~~

### Frontend

- HTML5, CSS3 e JavaScript com módulos ES.
- Vite para servidor local e geração do diretório dist.
- Nenhum SDK ou chave do Supabase no frontend.
- O navegador conhece apenas a URL pública da API.
- Compressão inicial das imagens no navegador para reduzir o tráfego de upload.

### Backend

- Node.js em versão LTS e Fastify.
- API JSON separada em rotas, serviços, validação e acesso a dados.
- Validação de todas as entradas com esquemas; payloads e uploads com limites.
- Regras de negócio no backend, não escondidas somente no JavaScript da página.
- Conexão PostgreSQL por pool usando DATABASE_URL; transações para operações que alteram mais de um registro.
- SDK do Supabase no servidor apenas para Storage, usando credencial exclusiva do servidor.
- Helmet, limite de requisições, CORS com origens explícitas e tratamento uniforme de erros.
- Endpoint de saúde para a hospedagem.
- Nenhuma chamada a APIs de gestão da Railway: o mesmo processo Node poderá rodar em outra VPS.

### Banco e armazenamento

- Migrações SQL versionadas no repositório.
- Valores monetários em numeric(12,2) e quantidades em numeric(10,3) para não impedir futuramente itens fracionados; a interface atual usará inteiros.
- Datas UTC no banco e apresentação/cálculos de dia em America/Sao_Paulo.
- Bucket específico para imagens de produtos; apenas uploads/exclusões passam pela API. As imagens públicas podem ser servidas pela URL pública do Storage.

## 9. Organização proposta de arquivos

A estrutura exata poderá sofrer pequenos ajustes de implementação, mas as responsabilidades serão mantidas separadas.

~~~text
index.html
package.json
vite.config.js
src/
  styles/
    style.css
    print.css
  js/
    main.js
    config.js
    api.js
    state.js
    utils/
    views/
    components/
server/
  package.json
  src/
    index.js
    app.js
    config.js
    plugins/
    routes/
    services/
    repositories/
    validation/
  tests/
supabase/
  migrations/
tests/
public/
docs/
.env.example
.gitignore
~~~

- O index.html terá link para o CSS e script type=module para src/js/main.js; o Vite processará essas referências no build.
- O JavaScript será dividido por responsabilidade, sem retornar a um arquivo monolítico.
- O backend terá seu próprio manifesto e comando de inicialização.
- Nenhum arquivo .env real será versionado ou copiado para dist.

## 10. Modelo de dados

Nomes físicos poderão ser ajustados, mas os relacionamentos e invariantes serão preservados.

### categories

- id UUID, name, active, position, created_at, updated_at.
- Nome obrigatório e único, ignorando diferenças triviais de caixa/espaços.

### products

- id UUID, category_id, name, description opcional, price, image_path opcional, active, created_at, updated_at.
- Categoria obrigatória e preço maior que zero.
- A imagem antiga será removida somente depois que a substituição e a atualização do registro forem concluídas.

### dining_tables

- id UUID, number inteiro positivo único, active, position, created_at, updated_at.
- A remoção será física; orders.table_id usará ON DELETE SET NULL e table_number histórico será imutável. Assim, números poderão ser reutilizados sem alterar contas antigas.

### cash_registers

- id UUID, status (open/closed), opened_at, closed_at, opening_amount, expected_cash, informed_cash, difference, notes, created_at.
- Índice parcial garante no máximo um registro open.
- O fechamento é imutável pela interface; uma correção futura exigirá operação administrativa explícita, não edição silenciosa.

### cash_movements

- id UUID, cash_register_id, type (withdrawal/addition), amount positivo, description, created_at.
- Toda movimentação pertence a um caixa aberto.

### orders

- id UUID, table_id anulável, table_number histórico, cash_register_id anulável, status (open/closed/cancelled), payment_method anulável, total, opened_at, closed_at, cancelled_at, source, timestamps.
- Índice parcial garante no máximo uma comanda aberta por mesa.
- cash_register_id é preenchido no pagamento; vendas importadas podem ficar sem caixa.
- Pagamentos desta versão: Pix, Dinheiro, Cartão de crédito e Cartão de débito.

### order_items

- id UUID, order_id, product_id anulável, product_name, unit_price, quantity, line_total, timestamps.
- Nome e preço são fotografias feitas ao incluir o item, inclusive em comanda aberta; aumentar a quantidade reutiliza essa fotografia.
- line_total = round(unit_price × quantity, 2), e o total da comanda é a soma das linhas.
- Excluir um produto não apaga nem altera itens históricos.

## 11. Regras de negócio

### Mesas e comandas

1. O usuário poderá adicionar uma mesa informando um número livre e remover mesas pela própria gestão de mesas.
2. Não será possível remover mesa com comanda aberta.
3. A remoção de mesa com histórico preservará as contas por meio do número histórico e de table_id anulável.
4. Abrir uma mesa cria sua comanda; adicionar o primeiro item e abrir a mesa serão operações coerentes com o fluxo atual.
5. A tela mostrará sempre itens, quantidades, preço unitário, subtotais e total parcial.
6. Alterar quantidade para zero remove o item aberto; produto e preço histórico de contas fechadas não mudam.
7. Cancelar uma mesa exige confirmação, registra a comanda como cancelada e não entra no faturamento.
8. Fechar a conta exige itens, forma de pagamento e caixa aberto.
9. O fechamento calcula o total no backend, associa a comanda ao caixa aberto e libera a mesa em uma única transação.
10. O usuário poderá abrir/lançar consumo sem caixa aberto, mas não concluir um pagamento sem abrir o caixa.
11. A API aceitará somente quantidades inteiras positivas; alterar para zero remove o item aberto.
12. Uma comanda aberta, mesmo sem itens, bloqueia o fechamento do caixa.

### Impressão

1. “Imprimir comanda” poderá ser usado para conferência sem fechar a conta.
2. A impressão não altera status, pagamento, faturamento ou disponibilidade da mesa.
3. A via terá nome do bar, mesa, data/hora, itens, quantidades, preços unitários, subtotais e total.
4. O CSS de impressão isolará o cupom, removerá controles e configurará largura de 80 mm.
5. O navegador usará a impressora térmica instalada no sistema operacional; margens e escala dependerão também do driver.
6. Contas fechadas poderão ser reimpressas pelo histórico, com os dados originais.
7. O documento será identificado como comanda não fiscal.

### Caixa e faturamento

1. Abrir caixa exige troco inicial maior ou igual a zero.
2. Somente um caixa poderá estar aberto.
3. Retirada e reforço exigem valor positivo e descrição; ficam vinculados ao caixa aberto.
4. Faturamento é a soma das contas fechadas, separada por forma de pagamento. Troco, reforços e retiradas não são vendas.
5. Dinheiro esperado no fechamento:

   **troco inicial + vendas em dinheiro + reforços - retiradas**

6. No fechamento, o usuário informa o dinheiro contado. O sistema registra esperado, informado e diferença = informed_cash - expected_cash.
6.1 Pagamento e fechamento de caixa usarão a mesma ordem de locks: primeiro o caixa, depois a(s) comanda(s), sempre revalidando os status. Um pagamento concorrente não poderá ser incluído em caixa já fechado.
7. O caixa não poderá ser fechado enquanto houver comandas abertas; a tela indicará as mesas pendentes. Esta é uma decisão de implementação para evitar vendas do mesmo atendimento em dois caixas.
8. Mais de um caixa por data será permitido, mas nunca simultaneamente.
9. O histórico mostrará cada sessão e filtros por período, com totais por pagamento, movimentações e vendas.
10. “Faturamento de hoje” usará as vendas pagas na data local; o relatório de caixa usará as vendas vinculadas a cada sessão. Os dois números podem diferir quando um caixa atravessar a meia-noite.

### Categorias, produtos e imagens

1. Categorias poderão ser criadas, renomeadas, reordenadas e ativadas/desativadas.
2. Excluir categoria somente será permitido se não houver produtos associados; a interface explicará o impedimento.
3. Produtos novos e antigos poderão ter nome, categoria, preço, disponibilidade e imagem editados.
4. Excluir produto preservará as fotografias nos itens históricos. Desativar apenas o retira do catálogo de novas vendas.
5. Antes do upload, o navegador redimensionará e comprimirá a imagem, preferencialmente para WebP, mantendo legibilidade.
6. O backend verificará novamente tipo real, dimensões e tamanho, fará normalização com Sharp e só então enviará ao Storage.
7. Uploads terão limite de tamanho e tipos permitidos; nome do objeto será gerado no servidor.
8. Falha de upload não poderá apagar a imagem anterior nem salvar um produto com referência quebrada.
9. Se o banco falhar depois do upload, o objeto novo será removido por compensação. O objeto antigo só será excluído após o commit; falha nessa limpeza será registrada sem desfazer a venda de um produto já atualizado.

## 12. API

A API terá recursos para:

- estado inicial e consulta de mesas/comandas;
- criação, listagem e remoção de mesas;
- CRUD de categorias e produtos;
- upload e remoção de imagem de produto;
- abertura de comanda, inclusão/alteração/remoção de itens, cancelamento e fechamento;
- consulta de comanda e dados de impressão/reimpressão;
- abertura, consulta, movimentações e fechamento de caixa;
- histórico de caixas e vendas;
- importação transacional do formato gestao-bar-v1;
- verificação de saúde.

Os caminhos exatos ficam a cargo do builder. As operações de fechamento serão idempotentes ou rejeitarão repetições sem gerar vendas duplicadas. Respostas de erro terão código consistente e mensagem apresentável, sem vazar credenciais ou detalhes internos.

## 13. Interface e responsividade

- Navegação principal: **Mesas**, **Produtos** e **Caixa**.
- Gestão de categorias dentro da área de Produtos; histórico dentro de Caixa.
- Cards de mesa continuarão indicando livre/ocupada, quantidade de itens e total parcial.
- Em desktop, catálogo e itens da comanda ficarão lado a lado.
- Em celular, a comanda ficará em coluna única, com total e ações importantes facilmente alcançáveis e sem rolagem horizontal.
- Formulários terão rótulos, validação, estados de carregamento/erro e confirmação para ações destrutivas.
- Diálogos terão foco controlado, fechamento por Escape quando seguro e botões com nomes acessíveis.
- Imagens terão texto alternativo e espaço reservado para produto sem foto.
- Alvos de toque e espaçamentos serão adequados a dispositivos móveis.
- A responsividade será verificada pelo menos em 360 px, 768 px e 1280 px, além da impressão de 80 mm.

## 14. Migração do localStorage

1. O sistema atual preserva products, tables e history sob gestao-bar-v1 e é aberto pelo arquivo local index.html. O navegador/perfil usado hoje é a fonte autoritativa; não haverá mesclagem de vários navegadores nesta versão.
2. Como localStorage é isolado por origem, o Cloudflare Pages não lerá os dados do arquivo local. A ponte será um arquivo JSON exportado no sistema antigo e importado no sistema novo.
3. Antes de reorganizar ou renomear o index.html, será acrescentado temporariamente um controle de exportação. O usuário abrirá esse mesmo arquivo, no mesmo navegador/perfil atual, e baixará commander-legacy-export.json. Um backup do HTML original também será preservado fora do build e do Git.
4. A exportação conterá formatVersion, exportedAt e data com products, tables e history. Se ainda não houver pacote salvo, o bootstrap atual de 12 produtos e 12 mesas será incluído.
5. Na versão nova, o usuário escolherá o JSON e verá um preview com quantas categorias, produtos, mesas, comandas abertas e vendas serão importados antes de confirmar.
6. O backend validará todo o pacote e fará a importação em uma transação, criando mapas entre IDs antigos e UUIDs novos. Categorias serão derivadas dos produtos; mesas e comandas abertas serão preservadas.
7. Vendas antigas manterão closedAt, pagamento, itens e valores e terão source = legacy_localstorage. Como o legado não grava openedAt nas vendas fechadas, opened_at ficará nulo somente nesses registros; nenhuma data será inventada. Cancelamentos antigos não são recuperáveis porque o legado os apaga.
8. Vendas antigas não serão atribuídas a caixas e não alterarão o dinheiro esperado de caixas novos.
9. A elegibilidade será um único predicado: nenhuma categoria, produto, mesa, comanda ou caixa existente e nenhuma importação anterior. Nenhum seed será executado antes da importação.
10. Um lock transacional global e o hash SHA-256 estável do conteúdo impedirão importações concorrentes ou repetidas. O mesmo arquivo devolverá o resultado anterior sem duplicar; um arquivo diferente após a importação será rejeitado com conflito.
11. Se já existir operação real, a importação será bloqueada e exigirá decisão administrativa manual. Falha em qualquer registro desfaz toda a importação.
12. O localStorage e o arquivo JSON não serão apagados automaticamente. Depois da conferência, o usuário poderá removê-los manualmente.

## 15. Segurança e limitações aceitas

- SUPABASE_SERVICE_ROLE_KEY e DATABASE_URL existirão somente no backend; nunca no HTML, JavaScript público ou Cloudflare Pages.
- O frontend atual contém valores em .env que não são usados. Os exemplos serão substituídos por nomes sem segredos e arquivos reais serão ignorados pelo Git.
- Sem autenticação, esconder as credenciais **não** impede que terceiros chamem a API pública. Qualquer pessoa que a descubra poderá operar o sistema.
- CORS não é autenticação e não protege contra clientes fora do navegador.
- Rate limit, validação, limites de corpo/upload e logs sem segredos reduzirão abuso e erros, mas não substituem autenticação.
- Não haverá dados de outras empresas nesta fase; quando autenticação/multiempresa for solicitada, será necessário um novo design de autorização e isolamento.

## 16. Configuração e publicação

### Railway

Serviço com contexto completo do repositório para incluir supabase/migrations, comandos de build/start direcionados a server e inicialização do Fastify em 0.0.0.0 na porta fornecida pela plataforma. O runtime não dependerá do frontend.

Variáveis previstas, sem valores no repositório:

- DATABASE_URL;
- SUPABASE_URL;
- SUPABASE_SERVICE_ROLE_KEY;
- SUPABASE_STORAGE_BUCKET;
- ALLOWED_ORIGINS;
- PORT, fornecida pela plataforma;
- TZ não será usado como substituto para regras explícitas de data/fuso.

O serviço será verificado pelo endpoint de saúde e por um fluxo real de leitura/escrita após o deploy. A futura VPS usará o mesmo processo e as mesmas variáveis.

### Cloudflare Pages

- Build na raiz com npm run build e saída dist.
- Nenhuma credencial do Supabase ou banco.
- A URL pública da Railway ficará em configuração JavaScript pública, sem segredos.
- O deploy será verificado por recarregamento da URL publicada, inclusive em um celular.

### Supabase

- Aplicar migrações SQL antes de liberar a API em produção.
- Criar/configurar o bucket e suas regras de acesso público somente para leitura das imagens.
- Conferir índices e restrições de unicidade antes do fluxo de vendas.

## 17. Verificação e critérios de aceite

### Testes automatizados

- Cálculo de subtotais, total da comanda e arredondamento monetário.
- Impossibilidade de duas comandas abertas na mesma mesa e dois caixas abertos.
- Fechamento transacional de comanda e associação ao caixa.
- Faturamento por forma de pagamento.
- Dinheiro esperado com troco, reforços e retiradas.
- Cancelamentos e comandas abertas fora do faturamento.
- Validação da API e das operações repetidas.
- Migração com preservação de dados e sem duplicidade.
- Regras de exclusão de mesa, categoria e produto.

### Verificação de interface

- Fluxo completo de mesa: abrir, lançar, alterar, visualizar parcial, imprimir, pagar e reimprimir.
- Criação, listagem e remoção de mesas; CRUD de categorias e produtos; upload/substituição de imagem.
- Abertura, movimentações, fechamento e histórico de caixa.
- Persistência após recarregar e acesso pelos dados da API em outro aparelho.
- Layout em celular, tablet e desktop.
- Pré-visualização e impressão real em impressora térmica de 80 mm; ajuste do driver é parte da validação.
- Conferência do build para garantir ausência de segredos.
- Deploy da API e do frontend verificado nas URLs reais.

## 18. Decisões deixadas ao builder

Estas escolhas não alteram o que o responsável pediu:

- Nomes internos de arquivos, rotas e funções.
- Pequenos ajustes visuais necessários para responsividade e acessibilidade, mantendo a identidade atual.
- Biblioteca de compressão no navegador e limites técnicos finais de dimensão/peso, documentados no plano.
- Biblioteca de validação e cliente PostgreSQL compatíveis com Node LTS.
- Estratégia de índices adicionais a partir das consultas implementadas.
- Mensagens de erro específicas e estados vazios.
- Ferramentas de teste compatíveis com JavaScript e Vite.

Qualquer necessidade de autenticação, multiempresa, descontos, taxa de serviço, divisão de pagamentos ou emissão fiscal interrompe a implementação e volta ao responsável, pois muda o escopo aprovado.

## 19. Sequência macro para o plano

1. Estruturar frontend e backend separados e reproduzir o fluxo atual sem alterar seus dados originais.
2. Criar migrações, modelo transacional e API.
3. Conectar mesas/comandas e importar dados locais.
4. Implementar categorias, produtos, Storage e compressão.
5. Implementar caixa, faturamento e histórico.
6. Implementar impressão de 80 mm e responsividade completa.
7. Testar regras e fluxos, revisar segurança e publicar Railway/Cloudflare Pages.

O plano detalhado, com arquivos, tarefas e verificações, será escrito somente após a aprovação deste design.
