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
