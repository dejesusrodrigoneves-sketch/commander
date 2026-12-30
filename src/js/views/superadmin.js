// Painel do superadmin (spec sdd/2026-12-14-superadmin/spec.md v2).
// Abas: Aprovações / Empresas / Auditoria. Ações privilegiadas auditadas no backend.
import { escapeHTML } from "../utils/dom.js";
import { formatBRL } from "../utils/money.js";

// ===== Aba Assinaturas (plano 2026-12-28-superadmin-assinaturas) =====
// Helpers puros + config dos 4 cards. Predicados cravados no plano:
// total = todas · trial = status trial · inadimplentes = status inadimplente
// · pagando em dia = ativa || isento_cobranca.
const ROTULOS_BILLING = {
  trial: "Trial", ativa: "Pagando em dia", isenta: "Isenta",
  aguardando_pagamento: "Aguardando pgto", inadimplente: "Inadimplente", cancelada: "Cancelada"
};

function diasRestantesTrial(iso, agoraMs) {
  if (!iso) return "—";
  const n = Math.ceil((new Date(iso).getTime() - agoraMs) / 86400000);
  return n <= 0 ? "expirado" : n + " dia(s)";
}

function diasDesde(iso, agoraMs) {
  if (!iso) return "—";
  return "há " + Math.max(0, Math.floor((agoraMs - new Date(iso).getTime()) / 86400000)) + " dia(s)";
}

function desdeData(iso) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("pt-BR");
}

function fmtMensalidade(empresa) {
  if (empresa.isento_cobranca || empresa.billing_status === "isenta") return "Isento";
  return empresa.cobranca_valor == null ? "—" : formatBRL(empresa.cobranca_valor);
}

function badgeBilling(status) {
  const rotulo = ROTULOS_BILLING[status];
  if (!rotulo) return "—";
  return '<span class="sup-bill-badge sup-bill-badge--' + escapeHTML(status) + '">' + rotulo + "</span>";
}

const CARDS_ASSINATURAS = [
  { icone: "🏢", label: "Empresas cadastradas", caption: "no total na plataforma", acao: "Ver todas", modificador: "", ov: "sup-ov-total", conta: () => true },
  { icone: "⏳", label: "Em trial", caption: "teste grátis · 14 dias", acao: "Ver trials", modificador: "sup-card--trial", ov: "sup-ov-trial", conta: (e) => e.billing_status === "trial" },
  { icone: "🔴", label: "Inadimplentes", caption: "fora da tolerância (3 dias)", acao: "Ver detalhes", modificador: "sup-card--inadimplente", ov: "sup-ov-inadimplentes", conta: (e) => e.billing_status === "inadimplente" },
  { icone: "🟢", label: "Pagando em dia", caption: "ativas + isentas", acao: "Ver lista", modificador: "sup-card--pagando", ov: "sup-ov-pagando", conta: (e) => e.billing_status === "ativa" || e.isento_cobranca === true }
];

export function createSuperadminView({ api, showToast }) {
  let alvoAtual = null;

  async function refresh() {
    try {
      const [pend, emp, aud] = await Promise.all([
        api.listPendentes(),
        api.listEmpresasGlobal(),
        api.listAuditoria()
      ]);
      renderPendentes(pend.pendentes || []);
      renderEmpresas(emp);
      renderAssinaturas(emp);
      renderAuditoria(aud.auditoria || []);
    } catch (error) {
      showToast(error.message, true);
    }
  }

  function renderPendentes(lista) {
    const el = document.querySelector("#sup-pend-list");
    el.innerHTML = "";
    for (const p of lista) {
      const row = document.createElement("div");
      row.className = "sup-row";
      row.innerHTML = '<div class="sup-who"><b>' + escapeHTML(p.email) + '</b><small>' +
        escapeHTML(p.nome ?? "") + ' · ' + new Date(p.created_at).toLocaleString("pt-BR") + '</small></div>' +
        '<span class="sup-badge">PENDENTE</span>';
      const ok = document.createElement("button");
      ok.className = "btn btn-primary"; ok.textContent = "Aprovar";
      ok.onclick = async () => {
        try { await api.aprovarConta(p.id); showToast("Conta aprovada: " + p.email); await refresh(); }
        catch (e) { showToast(e.message, true); }
      };
      const no = document.createElement("button");
      no.className = "btn btn-outline"; no.textContent = "Rejeitar";
      no.onclick = async () => {
        try { await api.rejeitarConta(p.id); showToast("Conta rejeitada: " + p.email, true); await refresh(); }
        catch (e) { showToast(e.message, true); }
      };
      row.append(ok, no);
      el.appendChild(row);
    }
    document.querySelector("#sup-pend-empty").hidden = lista.length > 0;
  }

  function renderEmpresas(data) {
    document.querySelector("#sup-emp-count").textContent = data.total ?? 0;
    const el = document.querySelector("#sup-emp-list");
    el.innerHTML = "";
    for (const e of data.empresas || []) {
      const row = document.createElement("div");
      row.className = "sup-row";
      row.innerHTML = '<div class="sup-who"><b>' + escapeHTML(e.nome) + '</b><small>criada em ' +
        new Date(e.created_at).toLocaleDateString("pt-BR") + ' · ' + (e.usuarios ?? 0) +
        ' usuário(s) · ' + (e.comandas_fechadas ?? 0) + ' comanda(s) fechada(s)</small>' +
        '<small class="sup-billing">Situação: ' + escapeHTML(e.billing_status ?? "—") +
        (e.isento_cobranca ? " · isenta" : "") +
        (e.cpfCnpjMascarado ? " · CPF/CNPJ " + escapeHTML(e.cpfCnpjMascarado) : "") + "</small></div>";
      const b = document.createElement("button");
      b.className = "btn btn-outline"; b.textContent = "Redefinir senha";
      b.onclick = () => abrirModal(e);
      row.appendChild(b);
      // Ações de cobrança (spec v2 §9.7): idempotentes no backend, auditadas.
      const acoes = document.createElement("span");
      acoes.className = "sup-acoes";
      const mkAcao = (label, fn) => {
        const btn = document.createElement("button");
        btn.className = "btn btn-outline"; btn.textContent = label;
        btn.onclick = async () => {
          try { await fn(); showToast("Ação registrada — auditoria no backend."); await refresh(); }
          catch (err) { showToast(err.message, true); }
        };
        return btn;
      };
      acoes.appendChild(mkAcao("Isentar", () => api.superadminIsentar(e.id)));
      acoes.appendChild(mkAcao("Retomar cobrança", () => api.superadminRetomar(e.id)));
      acoes.appendChild(mkAcao("Cancelar cobrança", () => api.superadminCancelar(e.id)));
      row.appendChild(acoes);
      el.appendChild(row);
    }
  }

  function renderAuditoria(lista) {
    const tb = document.querySelector("#sup-audit-body");
    tb.innerHTML = "";
    for (const a of lista) {
      const tr = document.createElement("tr");
      tr.innerHTML = '<td>' + new Date(a.created_at).toLocaleString("pt-BR") + '</td>' +
        '<td class="log">' + escapeHTML(a.actor_usuario_id ?? "—") + '</td>' +
        '<td class="log">' + escapeHTML(a.action) + '</td>' +
        '<td class="log">' + escapeHTML(a.target_email ?? "—") + '</td>' +
        '<td class="log">' + escapeHTML(a.resultado ?? "—") + '</td>' +
        '<td class="log">' + escapeHTML(a.ip ?? "—") + '</td>' +
        '<td class="log">' + escapeHTML(a.sistema ?? "—") + '</td>';
      tb.appendChild(tr);
    }
  }

  // ----- Aba Assinaturas: render dos 4 cards + 4 overlays -----
  function renderAssinaturas(data) {
    const empresas = (data && data.empresas) || [];
    const agora = Date.now();

    document.querySelector("#sup-assin-cards").innerHTML = CARDS_ASSINATURAS.map((c) => {
      const n = empresas.filter(c.conta).length;
      return '<div class="sup-card ' + c.modificador + '">' +
        '<div class="sup-card-top"><span class="sup-card-label">' + c.label + '</span><span class="sup-card-icon">' + c.icone + '</span></div>' +
        '<div class="sup-card-value">' + n + '</div>' +
        '<div class="sup-card-caption">' + c.caption + '</div>' +
        '<button class="sup-card-action" type="button" data-sup-ov="' + c.ov + '">' + c.acao + ' →</button></div>';
    }).join("");

    const trials = empresas.filter((e) => e.billing_status === "trial");
    const inad = empresas.filter((e) => e.billing_status === "inadimplente");
    const pagando = empresas.filter((e) => e.billing_status === "ativa" || e.isento_cobranca === true);

    document.querySelector("#sup-ov-total-body").innerHTML = empresas.length
      ? empresas.map((e) => '<tr><td class="emp"><b>' + escapeHTML(e.nome) + '</b></td><td>' + badgeBilling(e.billing_status) + '</td><td class="num">' + desdeData(e.created_at) + '</td><td class="num">' + (e.usuarios ?? 0) + '</td></tr>').join("")
      : '<tr><td colspan="4" class="sup-ov-empty">Nenhuma empresa cadastrada</td></tr>';

    document.querySelector("#sup-ov-trial-body").innerHTML = trials.length
      ? trials.map((e) => '<tr><td class="emp"><b>' + escapeHTML(e.nome) + '</b><small>cadastro ' + desdeData(e.created_at) + '</small></td><td class="num">' + desdeData(e.trial_ends_at) + '</td><td>' + diasRestantesTrial(e.trial_ends_at, agora) + '</td><td class="num">' + fmtMensalidade(e) + '</td></tr>').join("")
      : '<tr><td colspan="4" class="sup-ov-empty">Nenhuma empresa em trial 🎉</td></tr>';

    document.querySelector("#sup-ov-inadimplentes-body").innerHTML = inad.length
      ? inad.map((e) => '<tr><td class="emp"><b>' + escapeHTML(e.nome) + '</b><small>' + (e.usuarios ?? 0) + ' usuário(s)</small></td><td class="num">' + escapeHTML(e.cpfCnpjMascarado ?? "***") + '</td><td class="num">' + fmtMensalidade(e) + '</td><td class="num">desde ' + desdeData(e.billing_updated_at) + '</td><td class="sup-atraso">' + diasDesde(e.billing_updated_at, agora) + '</td></tr>').join("")
      : '<tr><td colspan="5" class="sup-ov-empty">Nenhuma inadimplência ✅</td></tr>';

    document.querySelector("#sup-ov-pagando-body").innerHTML = pagando.length
      ? pagando.map((e) => '<tr><td class="emp"><b>' + escapeHTML(e.nome) + '</b></td><td>' + badgeBilling(e.billing_status) + '</td><td class="num">' + fmtMensalidade(e) + '</td><td class="num">' + (e.usuarios ?? 0) + '</td></tr>').join("")
      : '<tr><td colspan="4" class="sup-ov-empty">Nenhuma empresa pagando em dia</td></tr>';
  }

  // Wiring dos overlays: abrir por card, fechar por ×/backdrop/ESC, travar scroll.
  const OV_ASSIN = ["sup-ov-total", "sup-ov-trial", "sup-ov-inadimplentes", "sup-ov-pagando"];
  function abrirOvAssin(id) {
    const ov = document.querySelector("#" + id);
    if (!ov) return;
    ov.hidden = false;
    document.body.style.overflow = "hidden";
  }
  function fecharOvAssin(ov) {
    ov.hidden = true;
    document.body.style.overflow = "";
  }
  document.querySelector("#sup-assin-cards").addEventListener("click", (ev) => {
    const btn = ev.target.closest("[data-sup-ov]");
    if (btn) abrirOvAssin(btn.dataset.supOv);
  });
  for (const id of OV_ASSIN) {
    const ov = document.querySelector("#" + id);
    ov.addEventListener("click", (ev) => {
      if (ev.target === ov || ev.target.closest(".sup-ov-fechar")) fecharOvAssin(ov);
    });
  }
  document.addEventListener("keydown", (ev) => {
    if (ev.key !== "Escape") return;
    for (const id of OV_ASSIN) {
      const ov = document.querySelector("#" + id);
      if (ov && !ov.hidden) fecharOvAssin(ov);
    }
  });
  document.querySelector("#sup-ov-inad-gerenciar").addEventListener("click", () => {
    fecharOvAssin(document.querySelector("#sup-ov-inadimplentes"));
    const navEmp = document.querySelector("#nav-superadmin-empresas");
    if (navEmp) navEmp.click(); // listener do main.js troca a aba
  });
  document.querySelector("#sup-assin-refresh").addEventListener("click", () => { refresh(); });

  function abrirModal(empresa) {
    alvoAtual = empresa;
    document.querySelector("#sup-senha-emp").textContent = empresa.nome;
    const sel = document.querySelector("#sup-senha-alvo");
    sel.innerHTML = "";
    for (const u of empresa.usuariosList || []) {
      const opt = document.createElement("option");
      opt.value = u.id;
      opt.textContent = u.email + " (" + u.role + ")";
      sel.appendChild(opt);
    }
    document.querySelector("#sup-senha-input").value = "";
    document.querySelector("#sup-senha-overlay").hidden = false;
  }

  // Modal de senha: gerar sugestão, cancelar e submit (D-D + auditoria no backend)
  const senhaForm = document.querySelector("#sup-senha-form");
  senhaForm.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    if (!alvoAtual) return;
    const alvoId = document.querySelector("#sup-senha-alvo").value;
    const novaSenha = document.querySelector("#sup-senha-input").value;
    if (novaSenha.length < 6) { showToast("Senha mínima de 6 caracteres", true); return; }
    try {
      const res = await api.resetSenha(alvoId, novaSenha);
      showToast(res.resultado === "sucesso" ? "Senha redefinida — auditoria registrada" : "Resultado: " + res.resultado, res.resultado !== "sucesso");
      document.querySelector("#sup-senha-overlay").hidden = true;
      await refresh();
    } catch (e) { showToast(e.message, true); }
  });
  document.querySelector("#sup-senha-gerar").addEventListener("click", () => {
    const c = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#";
    let s = ""; for (let i = 0; i < 12; i++) s += c[Math.floor(Math.random() * c.length)];
    document.querySelector("#sup-senha-input").value = s;
  });
  const fecharModal = () => { document.querySelector("#sup-senha-overlay").hidden = true; };
  document.querySelector("#sup-senha-cancel").addEventListener("click", fecharModal);
  document.querySelector("#sup-senha-close").addEventListener("click", fecharModal);

  return { refresh };
}
