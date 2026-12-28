import { LGPD_POLICY_VERSION } from "../domain/lgpd.js";

// Página pública GET /privacidade — Política de Privacidade (LGPD).
// Rascunho fiel à spec §10/§11; revisão jurídica pendente (spec §16).
function policyHtml() {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Política de Privacidade — Commander</title>
<style>
  :root { --forest:#163300; --lime:#9fe870; --fog:#e8ebe6; --charcoal:#454745; --slate:#6a6c6a; }
  * { box-sizing:border-box; }
  body { margin:0; background:var(--fog); color:var(--charcoal); font-family:"Inter",ui-sans-serif,system-ui,sans-serif; font-size:15px; line-height:1.6; }
  main { max-width:820px; margin:0 auto; padding:40px 24px 80px; }
  .card { background:#fff; border-radius:16px; padding:32px; box-shadow:0 4px 12px rgba(14,15,12,0.08); }
  h1 { color:var(--forest); font-size:32px; font-weight:900; letter-spacing:-0.03em; margin:0 0 8px; }
  .meta { color:var(--slate); font-size:13px; margin-bottom:28px; }
  h2 { color:var(--forest); font-size:18px; font-weight:800; margin:26px 0 8px; }
  p, li { margin:6px 0; }
  ul { padding-left:22px; }
  a { color:var(--forest); }
  .badge { display:inline-block; background:var(--lime); color:var(--forest); border-radius:6px; padding:2px 8px; font-size:12px; font-weight:700; }
</style>
</head>
<body>
<main><div class="card">
<h1>Política de Privacidade</h1>
<p class="meta">Commander · Versão <span class="badge">${LGPD_POLICY_VERSION}</span> · Encarregado: <a href="mailto:dejesusrodrigoneves@gmail.com">dejesusrodrigoneves@gmail.com</a></p>
<p>Esta Política descreve como o <b>Commander</b> trata dados pessoais, em conformidade com a Lei Geral de Proteção de Dados (LGPD, Lei 13.709/2018).</p>
<h2>1. Controlador e Operador</h2>
<p>O <b>Commander</b> é o <b>Controlador</b> dos dados da plataforma (usuários, empresas, telemetria e referências de cobrança). Para os <b>clientes dos bares</b> (nome na comanda e rótulo da mesa), o <b>bar é o Controlador</b> e o Commander atua como <b>Operador</b>, tratando os dados conforme a instrução do bar.</p>
<h2>2. Dados coletados</h2>
<ul>
<li><b>Identificação:</b> nome, e-mail e CPF/CNPJ.</li>
<li><b>Contato:</b> e-mail e número de WhatsApp.</li>
<li><b>Autenticação:</b> senha (armazenada como hash), cookie de sessão e MFA opcional.</li>
<li><b>Financeiro:</b> cobranças da assinatura processadas via Asaas (valores, vencimentos e status).</li>
<li><b>Telemetria e segurança:</b> IP, user-agent e registros de auditoria.</li>
<li><b>Imagens:</b> fotos de produtos enviadas pelo usuário.</li>
</ul>
<h2>3. Finalidades e bases legais</h2>
<ul>
<li><b>Prestar o serviço</b> (mesas, comanda, caixa, cardápio): execução de contrato.</li>
<li><b>Cobrança da assinatura:</b> execução de contrato e obrigação legal (fiscal).</li>
<li><b>Contato e atualizações da conta via WhatsApp:</b> execução de contrato e legítimo interesse (comunicação de serviço).</li>
<li><b>Marketing via WhatsApp:</b> somente mediante <b>opt-in</b> (consentimento), revogável a qualquer momento.</li>
<li><b>Segurança e auditoria:</b> legítimo interesse.</li>
</ul>
<h2>4. Compartilhamento e transferência internacional</h2>
<p>Compartilhamos dados com: <b>Asaas</b> (pagamentos, Brasil), <b>Supabase</b> (banco de dados e autenticação), <b>Railway</b> (hosting) e <b>Redis</b> (sessões). Supabase e Railway ficam nos Estados Unidos — há <b>transferência internacional</b> de dados, com salvaguardas compatíveis com a LGPD (art. 33).</p>
<h2>5. Retenção</h2>
<p>Dados financeiros/fiscais: até ~5 anos (prazo fiscal) ou até a exclusão da conta somada a obrigações legais. Pedidos e logs: enquanto a conta for ativa mais obrigações legais. Sessões: tempo limitado. Consentimentos: registrados como prova de opt-in.</p>
<h2>6. Direitos do titular (arts. 17 a 22)</h2>
<p>Você pode solicitar: confirmação de tratamento, acesso, correção, anonimização/exclusão, portabilidade, informação sobre compartilhamento e <b>revogação de consentimento</b>. Exercidos pelo e-mail do encarregado abaixo.</p>
<h2>7. Encarregado (DPO)</h2>
<p>Canal do titular e encarregado: <a href="mailto:dejesusrodrigoneves@gmail.com">dejesusrodrigoneves@gmail.com</a>.</p>
<h2>8. Cookies</h2>
<p>Utilizamos cookie de sessão opaco (httpOnly/secure). Não usamos cookies de rastreamento ou analytics.</p>
<h2>9. Segurança</h2>
<p>Hash de senha, cookie httpOnly/secure, MFA opcional, isolamento por tenant (empresa), rate-limit, trilha de auditoria e HTTPS.</p>
<h2>10. WhatsApp e marketing</h2>
<p>O número de WhatsApp é usado para <b>contato e atualizações da conta</b> (serviço). <b>Marketing</b> (ofertas e promoções) <b>somente com opt-in</b> — você pode recusar no cadastro e <b>revogar</b> a qualquer momento. Quem não dá opt-in <b>não é contatado</b> para marketing.</p>
<h2>11. Menores</h2>
<p>O Commander é um serviço B2B (bares e restaurantes); não é direcionado a menores de idade.</p>
<h2>12. Alterações</h2>
<p>Esta política pode ser atualizada. A versão aceita fica registrada no seu consentimento (versão ${LGPD_POLICY_VERSION}).</p>
</div></main>
</body>
</html>`;
}

export async function privacidadeRoutes(app) {
  app.get("/privacidade", async (_req, reply) => {
    reply.type("text/html; charset=utf-8").send(policyHtml());
  });
}
