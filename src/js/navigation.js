export const VIEWS = ["mesas", "produtos", "caixa", "billing"];

// O CSS do tema usa .screen{display:none} / .screen.active{display:block}.
// Por isso a classe .active precisa ser alternada JUNTO com o atributo hidden:
// alternar só o hidden deixa a seção invisível (display:none) sem gerar erro.
export function applyViewVisibility(doc, view) {
  for (const name of VIEWS) {
    const section = doc.querySelector("#view-" + name);
    const nav = doc.querySelector("#nav-" + name);
    const isActive = name === view;
    if (section) {
      section.hidden = !isActive;
      section.classList.toggle("active", isActive);
    }
    if (nav) nav.classList.toggle("active", isActive);
  }
}

export const SUPERADMIN_ABAS = ["pendentes", "empresas", "logs"];

// Mesmo princípio do applyViewVisibility: o CSS do tema usa .screen{display:none} /
// .screen.active{display:block} — então hidden e .active são alternados JUNTOS.
// Usada pelo painel do superadmin (3 abas no menu do topo, uma seção por aba).
export function applySuperadminVisibility(doc, aba) {
  for (const nome of SUPERADMIN_ABAS) {
    const view = doc.querySelector("#view-superadmin-" + nome);
    const btn = doc.querySelector("#nav-superadmin-" + nome);
    const isActive = nome === aba;
    if (view) { view.hidden = !isActive; view.classList.toggle("active", isActive); }
    if (btn) { btn.hidden = false; btn.classList.toggle("active", isActive); }
  }
}
