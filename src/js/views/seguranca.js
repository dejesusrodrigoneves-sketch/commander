// View de Segurança (spec v2 §5/§9 — Task 10): 2FA, dispositivos confiáveis, histórico.
// Padrão createBillingView: createSegurancaView({api, showToast}) → {render}.
// Segredo TOTP nunca vive no DOM além do fluxo de setup (QR data-URI + segredo de entrada manual).
import { escapeHTML } from "../utils/dom.js";

const $ = (sel) => document.querySelector(sel);

function fmtDateTime(iso) {
  try {
    return new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(iso));
  } catch { return String(iso || ""); }
}

export function createSegurancaView({ api, showToast }) {
  let wired = false;

  async function render() {
    await Promise.all([render2FA(), renderDevices(), renderAccessEvents()]);
    wire();
  }

  async function render2FA() {
    const statusEl = $("#seg-2fa-status");
    if (!statusEl) return;
    try {
      const st = await api.securityStatus();
      if (st.mfaEnabled) {
        statusEl.textContent = "2FA ATIVO — o código de 6 dígitos é exigido em logins de novos dispositivos.";
        $("#btn-seg-2fa-enable").hidden = true;
        $("#btn-seg-2fa-disable").hidden = false;
        $("#btn-seg-recovery-regen").hidden = false;
      } else {
        statusEl.textContent = "2FA DESATIVADO — ative para proteger acessos de novos dispositivos.";
        $("#btn-seg-2fa-enable").hidden = false;
        $("#btn-seg-2fa-disable").hidden = true;
        $("#btn-seg-recovery-regen").hidden = true;
      }
    } catch (e) {
      statusEl.textContent = "Não foi possível carregar o status de 2FA.";
    }
  }

  async function renderDevices() {
    const box = $("#seg-devices");
    if (!box) return;
    try {
      const res = await api.securityDevices();
      const devices = (res && res.devices) || [];
      if (!devices.length) {
        box.innerHTML = '<p class="pix-note">Nenhum dispositivo confiável no momento.</p>';
        return;
      }
      box.innerHTML = devices.map((d) => {
        const nome = escapeHTML(d.nome || "Dispositivo");
        const sis = escapeHTML(d.sistema || "?");
        const nav = escapeHTML(d.navegador || "?");
        const ip = escapeHTML(d.ip_ultimo || "?");
        const exp = escapeHTML(fmtDateTime(d.expira_em));
        return '<div class="seg-device" data-id="' + escapeHTML(d.id) + '">'
          + "<strong>" + nome + "</strong>"
          + " <span>" + sis + " · " + nav + "</span>"
          + " <span>IP " + ip + "</span>"
          + " <span>Confiança até " + exp + "</span>"
          + ' <button class="btn btn-outline btn-rename" type="button">Renomear</button>'
          + ' <button class="btn btn-outline btn-revoke" type="button">Revogar</button>'
          + "</div>";
      }).join("");
      box.querySelectorAll(".btn-rename").forEach((btn) => btn.addEventListener("click", (ev) => {
        const row = ev.target.closest(".seg-device");
        if (!row || row.querySelector("input")) return;
        const strong = row.querySelector("strong");
        const current = strong.textContent;
        const input = document.createElement("input");
        input.type = "text"; input.value = current; input.maxLength = 60;
        input.setAttribute("aria-label", "Nome do dispositivo");
        let committed = false;
        const commit = async () => {
          if (committed) return;
          committed = true;
          const nome = input.value.trim();
          if (!nome || nome === current) { await renderDevices(); return; }
          try { await api.renameDevice(row.dataset.id, nome); showToast("Dispositivo renomeado"); }
          catch (e) { showToast(e.message || "Falha ao renomear", true); }
          await renderDevices();
        };
        input.addEventListener("keydown", (ke) => {
          if (ke.key === "Enter") { ke.preventDefault(); commit(); }
          if (ke.key === "Escape") { committed = true; renderDevices(); }
        });
        input.addEventListener("blur", () => { if (!committed) renderDevices(); });
        strong.replaceWith(input);
        input.focus();
      }));
      box.querySelectorAll(".btn-revoke").forEach((btn) => btn.addEventListener("click", async (ev) => {
        const row = ev.target.closest(".seg-device");
        if (!row) return;
        try { await api.revokeDevice(row.dataset.id); showToast("Dispositivo revogado"); }
        catch (e) { showToast(e.message || "Falha ao revogar", true); }
        await renderDevices();
      }));
    } catch (e) {
      box.innerHTML = '<p class="pix-note">Falha ao carregar dispositivos.</p>';
    }
  }

  async function renderAccessEvents() {
    const box = $("#seg-access-events");
    if (!box) return;
    try {
      const res = await api.accessEvents({ limit: 20 });
      const events = (res && res.events) || [];
      if (!events.length) {
        box.innerHTML = '<p class="pix-note">Sem acessos registrados.</p>';
        return;
      }
      let html = '<table class="seg-table"><thead><tr><th>Data</th><th>Dispositivo</th><th>Local</th><th>Resultado</th></tr></thead><tbody>';
      for (const e of events) {
        const disp = [e.dispositivo, e.sistema, e.navegador].filter((x) => x && x !== "desconhecido").join(" · ") || "—";
        const local = [e.cidade, e.estado, e.pais].filter(Boolean).join(", ") || "—";
        const res2 = e.resultado === "sucesso" ? "Sucesso" : "Falha";
        const flags = (e.novo_dispositivo ? " · novo dispositivo" : "") + (e.requer_totp ? " · pediu 2FA" : "");
        html += "<tr><td>" + escapeHTML(fmtDateTime(e.created_at)) + "</td><td>" + escapeHTML(disp) + "</td><td>" + escapeHTML(local) + "</td><td>" + escapeHTML(res2 + flags) + "</td></tr>";
      }
      html += "</tbody></table>";
      box.innerHTML = html;
    } catch (e) {
      box.innerHTML = '<p class="pix-note">Falha ao carregar histórico.</p>';
    }
  }

  function wire() {
    if (wired) return;
    wired = true;
    $("#btn-seg-2fa-enable").addEventListener("click", async () => {
      try {
        const setup = await api.mfaSetup();
        $("#seg-2fa-setup").hidden = false;
        $("#btn-seg-2fa-enable").hidden = true;
        const qr = $("#seg-2fa-qr");
        if (setup.qrDataUri) { qr.src = setup.qrDataUri; qr.hidden = false; }
        else { $("#seg-2fa-manual-wrap").hidden = false; $("#seg-2fa-secret").textContent = setup.secret || ""; }
      } catch (e) { showToast(e.message || "Falha ao iniciar setup 2FA", true); }
    });
    $("#btn-seg-2fa-cancel").addEventListener("click", () => {
      $("#seg-2fa-setup").hidden = true;
      $("#btn-seg-2fa-enable").hidden = false;
    });
    $("#btn-seg-2fa-confirm").addEventListener("click", async () => {
      const code = $("#seg-2fa-confirm").value.trim();
      if (!code) { showToast("Informe o código do app", true); return; }
      try {
        const res = await api.mfaSetupConfirm(code);
        $("#seg-2fa-setup").hidden = true;
        $("#seg-2fa-confirm").value = "";
        if (res && res.recoveryCodes && res.recoveryCodes.length) {
          $("#seg-recovery").hidden = false;
          $("#seg-recovery-codes").textContent = res.recoveryCodes.join("\n");
        }
        showToast("2FA ativado — guarde os códigos de recuperação!");
        await render2FA();
      } catch (e) {
        showToast(e.code === "invalid_mfa" ? "Código inválido — confira o relógio do app" : (e.message || "Falha ao confirmar"), true);
      }
    });
    $("#btn-seg-2fa-disable").addEventListener("click", async () => {
      try {
        await api.mfaDisable();
        showToast("2FA desativado");
        await render2FA();
      } catch (e) {
        if (e.code === "mfa_disable_forbidden") showToast("MFA obrigatório para sua role — não é possível desativar", true);
        else showToast(e.message || "Falha ao desativar", true);
      }
    });
    $("#btn-seg-recovery-regen").addEventListener("click", async () => {
      try {
        const res = await api.mfaRecoveryRegenerate();
        $("#seg-recovery").hidden = false;
        $("#seg-recovery-codes").textContent = ((res && res.recoveryCodes) || []).join("\n");
        showToast("Novos códigos gerados — os anteriores foram invalidados");
      } catch (e) { showToast(e.message || "Falha ao regenerar", true); }
    });
    $("#btn-seg-revoke-all").addEventListener("click", async () => {
      try {
        await api.revokeAllDevices();
        showToast("Todos os dispositivos revogados");
        await renderDevices();
      } catch (e) { showToast(e.message || "Falha ao revogar", true); }
    });
  }

  return { render };
}
