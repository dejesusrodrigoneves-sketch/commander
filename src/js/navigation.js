export const VIEWS = ["mesas", "produtos", "caixa"];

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
