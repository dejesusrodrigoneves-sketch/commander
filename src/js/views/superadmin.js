// Painel do superadmin (spec sdd/2026-12-14-superadmin/spec.md v2).
// Abas: Aprovações / Empresas / Auditoria. Ações privilegiadas auditadas no backend.
import { escapeHTML } from "../utils/dom.js";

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
