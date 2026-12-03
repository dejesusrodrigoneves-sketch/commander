const TZ = "America/Sao_Paulo";

export function dayKeySaoPaulo(date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" })
    .format(date || new Date());
}

export function formatDateTimeSaoPaulo(iso) {
  return new Intl.DateTimeFormat("pt-BR", { timeZone: TZ, dateStyle: "short", timeStyle: "short" }).format(new Date(iso));
}
