// Domínio LGPD (spec docs/superpowers/specs/2026-12-27-privacidade-lgpd-consentimento-whatsapp-design.md).
// Versão da política de privacidade + validação/normalização de WhatsApp brasileiro.

export const LGPD_POLICY_VERSION = "1.0";

// Normaliza/valida WhatsApp. Aceita "+55 DDD número" (12-13 dígitos, começa com 55)
// ou "DDD número" (10-11 dígitos, prefixa +55). Retorna { ok: true, e164 } ou { ok: false }.
export function validarWhatsapp(v) {
  const digits = String(v == null ? "" : v).replace(/\D/g, "");
  if (!digits) return { ok: false };
  if (digits.length >= 12 && digits.length <= 13 && digits.startsWith("55")) return { ok: true, e164: "+" + digits };
  if (digits.length >= 10 && digits.length <= 11) return { ok: true, e164: "+55" + digits };
  return { ok: false };
}
