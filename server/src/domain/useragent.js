// Classificação ampla de dispositivo/SO a partir do User-Agent (adendo E da spec).
// Metadado auxiliar: UA pode estar ausente ou falsificado — nunca prova de identidade.
export function deriveDispositivoSistema(userAgent) {
  if (!userAgent) return { dispositivo: 'desconhecido', sistema: 'desconhecido' };
  const s = String(userAgent);
  const mobile = /Mobile|Android|iPhone/i.test(s);
  const dispositivo = mobile ? 'mobile' : /Windows|Macintosh|Linux|X11/i.test(s) ? 'desktop' : 'desconhecido';
  let sistema = 'outro';
  if (/Windows/i.test(s)) sistema = 'windows';
  else if (/Android/i.test(s)) sistema = 'android';
  else if (/iPhone|iPad|iOS/i.test(s)) sistema = 'ios';
  else if (/Mac OS X/i.test(s)) sistema = 'macos';
  else if (/Linux|X11/i.test(s)) sistema = 'linux';
  return { dispositivo, sistema };
}

// spec v2 D13/D24: navegador + modelo (modelo só quando o padrão for confiável).
export function deriveDispositivoInfo(userAgent) {
  const base = deriveDispositivoSistema(userAgent);
  const s = String(userAgent || "");
  let navegador = "desconhecido";
  if (/EdgA?\/|Edg\/|EdgOS/i.test(s)) navegador = "edge";
  else if (/OPR\/|OPiOS/i.test(s)) navegador = "opera";
  else if (/Firefox|FxiOS/i.test(s)) navegador = "firefox";
  else if (/Chrome|Chromium|CriOS/i.test(s)) navegador = "chrome";
  else if (/Safari/i.test(s)) navegador = "safari";
  let modelo = null;
  const m = s.match(/\b(SM-[A-Z0-9]{3,6}|Pixel \d[a-z]?|Redmi \w+|M2\d{3}[A-Z]?|V2\d{3}[A-Z]?|CPH\d{3,4}|RMX\d{3,4}|iPhone)/i);
  if (m && !/^iPhone$/i.test(m[1])) modelo = m[1];
  return { ...base, navegador, modelo };
}