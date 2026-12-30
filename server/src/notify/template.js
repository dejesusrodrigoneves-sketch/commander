// server/src/notify/template.js — template de alerta de acesso (spec v2 §7).
// HTML responsivo + text/plain, identidade Commander (--forest #1a2e1a / --lime #d4f925 / --paper #f4f6f2).
// Assunto fixo; bloco "NÃO FOI VOCÊ?" com botão PROTEGER MINHA CONTA → link em FRAGMENT (D28).
// Data/hora em APP_DEFAULT_TIMEZONE via Intl (storage UTC).

export const SUBJECT = "Commander — Novo acesso à sua conta";

function esc(s) {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export function formatDateTimeSaoPaulo(iso, timezone = "America/Sao_Paulo") {
  try {
    return new Intl.DateTimeFormat("pt-BR", { timeZone: timezone, dateStyle: "full", timeStyle: "short" }).format(new Date(iso));
  } catch {
    return String(iso ?? "");
  }
}

/**
 * Renderiza o alerta de novo acesso (spec v2 §7).
 * @param {{nome?:string, dataHoraIso:string, timezone?:string, acesso?:object, contaSem2FA?:boolean, incidentUrl?:string|null}} p
 * @returns {{subject: string, html: string, text: string}}
 */
export function renderSecurityAccessEmail(p) {
  const { nome = "", dataHoraIso, timezone = "America/Sao_Paulo", acesso = {}, contaSem2FA = false, incidentUrl = null } = p;
  const dataHora = formatDateTimeSaoPaulo(dataHoraIso, timezone);
  const disp = [acesso.dispositivo, acesso.sistema].filter((x) => x && x !== "desconhecido").join(" · ") || "desconhecido";
  const nav = acesso.navegador && acesso.navegador !== "desconhecido" ? acesso.navegador : null;
  const local = [acesso.cidade, acesso.estado, acesso.pais].filter(Boolean).join(", ") || "localização desconhecida";
  const ip = acesso.ip || "não registrado";

  const aviso2FA = contaSem2FA
    ? '<tr><td style="padding:0 24px 16px;"><p style="margin:0;background:#fff8e1;border:1px solid #f0d060;border-radius:8px;padding:12px;font-size:13px;color:#5c4a00;">Sua conta ainda <strong>não tem autenticação de dois fatores (2FA)</strong>. Ative-o em Segurança → 2FA para bloquear acessos que só usam senha.</p></td></tr>'
    : "";

  const proteger = incidentUrl
    ? "<tr><td style=\"padding:8px 24px 24px;\">"
      + '<p style="margin:0 0 12px;font-size:14px;color:#1a2e1a;"><strong>NÃO FOI VOCÊ?</strong> Proteja sua conta agora:</p>'
      + '<a href="' + esc(incidentUrl) + '" style="display:inline-block;background:#1a2e1a;color:#d4f925;text-decoration:none;padding:12px 24px;border-radius:8px;font-weight:700;font-size:14px;">PROTEGER MINHA CONTA</a>'
      + '<p style="margin:12px 0 0;font-size:12px;color:#5a6b5a;">Isso encerra suas sessões ativas, revoga dispositivos confiáveis e permite redefinir sua senha ou bloquear a conta.</p>'
      + "</td></tr>"
    : '<tr><td style="padding:8px 24px 24px;"><p style="margin:0;font-size:13px;color:#5a6b5a;"><strong>NÃO FOI VOCÊ?</strong> Abra o app Commander e acesse <strong>Segurança</strong> para proteger sua conta.</p></td></tr>';

  const html = [
    '<!DOCTYPE html>',
    '<html lang="pt-BR"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/></head>',
    '<body style="margin:0;padding:0;background:#f4f6f2;font-family:Inter,-apple-system,Segoe UI,Roboto,sans-serif;">',
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6f2;padding:24px 12px;"><tr><td align="center">',
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e2e8dc;">',
    '<tr><td style="background:#1a2e1a;padding:20px 24px;"><span style="color:#d4f925;font-size:20px;font-weight:800;">Commander</span></td></tr>',
    '<tr><td style="padding:24px 24px 8px;"><h1 style="margin:0;font-size:18px;color:#1a2e1a;">Novo acesso à sua conta</h1>',
    '<p style="margin:8px 0 0;font-size:14px;color:#3d4f3d;">Olá, <strong>' + esc(nome || "cliente") + '</strong>! Detectamos um acesso novo à sua conta Commander:</p></td></tr>',
    '<tr><td style="padding:16px 24px;">',
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6f2;border-radius:8px;font-size:13px;color:#1a2e1a;">',
    '<tr><td style="padding:12px 16px;"><strong>Data/hora:</strong> ' + esc(dataHora) + '</td></tr>',
    '<tr><td style="padding:0 16px 12px;"><strong>Dispositivo:</strong> ' + esc(disp) + (nav ? " · " + esc(nav) : "") + '</td></tr>',
    '<tr><td style="padding:0 16px 12px;"><strong>Localização:</strong> ' + esc(local) + '</td></tr>',
    '<tr><td style="padding:0 16px 12px;"><strong>IP:</strong> ' + esc(ip) + '</td></tr>',
    '</table></td></tr>',
    aviso2FA,
    '<tr><td style="padding:0 24px 16px;"><p style="margin:0;font-size:13px;color:#5a6b5a;">Se <strong>você reconhece este acesso</strong>, nenhuma ação é necessária — pode fechar este e-mail com segurança.</p></td></tr>',
    proteger,
    '<tr><td style="padding:0 24px 24px;border-top:1px solid #e2e8dc;"><p style="margin:12px 0 0;font-size:11px;color:#8a9a8a;">Você recebe este alerta porque há atividade de segurança na sua conta. Commander — gestão de bar simples.</p></td></tr>',
    '</table></td></tr></table></body></html>',
  ].join("");

  const text = [
    "Commander — Novo acesso à sua conta",
    "",
    "Olá, " + (nome || "cliente") + "!",
    "Detectamos um acesso novo à sua conta Commander:",
    "",
    "Data/hora: " + dataHora,
    "Dispositivo: " + disp + (nav ? " · " + nav : ""),
    "Localização: " + local,
    "IP: " + ip,
    ...(contaSem2FA ? ["", "ATENÇÃO: sua conta ainda NÃO tem 2FA. Ative em Segurança → 2FA."] : []),
    "",
    "Se você reconhece este acesso, nenhuma ação é necessária.",
    "",
    "NÃO FOI VOCÊ?",
    ...(incidentUrl ? ["Proteja sua conta: " + incidentUrl] : ["Abra o app Commander e acesse Segurança para proteger sua conta."]),
    "Isso encerra suas sessões ativas, revoga dispositivos confiáveis e permite redefinir a senha ou bloquear a conta.",
    "",
    "— Commander",
  ].join("\n");

  return { subject: SUBJECT, html, text };
}
