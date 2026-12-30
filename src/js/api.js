export function createApiClient(baseUrl, fetchImpl) {
  const doFetch = fetchImpl || ((...args) => fetch(...args));
  let lastUnauthDispatch = 0; // guard: 1 disparo de sessão expirada por janela de 5s
  let lastBillingDispatch = 0; // guard: 1 disparo de conta pausada por janela de 5s

  async function request(path, opts) {
    opts = opts || {};
    const init = { method: opts.method || "GET", headers: {}, credentials: "include" }; // envia o cookie de sessão cross-site (workers.dev → railway.app)
    if (opts.formData) {
      init.body = opts.formData;
    } else if (opts.body !== undefined) {
      init.headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(opts.body);
    }
    const res = await doFetch(baseUrl + path, init);
    let data = null;
    try { data = await res.json(); } catch (e) { /* resposta sem corpo */ }
    if (!res.ok) {
      const err = new Error((data && data.error && data.error.message) || "Erro HTTP " + res.status);
      err.status = res.status;
      err.code = (data && data.error && data.error.code) || "request_failed";
      // Sessão morta (TTL expirado ou sem cookie): dispara o logout amigável global
      // UMA vez por rajada (guard 5s) — main.js limpa o estado e volta ao login.
      if (res.status === 401 && (err.code === "session_expired" || err.code === "unauthenticated")) {
        const now = Date.now();
        if (now - lastUnauthDispatch > 5000) {
          lastUnauthDispatch = now;
          try { window.dispatchEvent(new CustomEvent("commander:unauthenticated")); } catch (e) { /* sem window */ }
        }
      }
      // Conta pausada (gate 402): abre a view de assinatura e avisa o usuário (spec §10.3).
      if (res.status === 402 && err.code === "billing_inativo") {
        const now = Date.now();
        if (now - lastBillingDispatch > 5000) {
          lastBillingDispatch = now;
          try { window.dispatchEvent(new CustomEvent("commander:billing-paused", { detail: { status: (data && data.error && data.error.status) || null } })); } catch (e) { /* sem window */ }
        }
      }
      throw err;
    }
    return data;
  }

  return {
    listPendentes: () => request("/api/superadmin/pendentes"),
    aprovarConta: (id) => request("/api/superadmin/pendentes/" + id + "/aprovar", { method: "POST" }),
    rejeitarConta: (id) => request("/api/superadmin/pendentes/" + id + "/rejeitar", { method: "POST" }),
    listEmpresasGlobal: () => request("/api/superadmin/empresas"),
    resetSenha: (id, novaSenha) => request("/api/superadmin/usuarios/" + id + "/senha", { method: "POST", body: { novaSenha } }),
    listAuditoria: () => request("/api/superadmin/auditoria"),
    health: () => request("/api/health"),
    listTables: () => request("/api/tables"),
    createTable: (body) => request("/api/tables", { method: "POST", body }),
    deleteTable: (id) => request("/api/tables/" + id, { method: "DELETE" }),
    openOrder: (tableId) => request("/api/tables/" + tableId + "/orders", { method: "POST" }),
    getOrder: (id) => request("/api/orders/" + id),
    getReceipt: (id) => request("/api/orders/" + id + "/receipt"),
    addItem: (orderId, productId) => request("/api/orders/" + orderId + "/items", { method: "POST", body: { productId } }),
    setItemQuantity: (orderId, productId, quantity) => request("/api/orders/" + orderId + "/items/" + productId, { method: "PATCH", body: { quantity } }),
    removeItem: (orderId, productId) => request("/api/orders/" + orderId + "/items/" + productId, { method: "DELETE" }),
    setItemQuantityById: (orderId, itemId, quantity) => request("/api/orders/" + orderId + "/order-items/" + itemId, { method: "PATCH", body: { quantity } }),
    removeItemById: (orderId, itemId) => request("/api/orders/" + orderId + "/order-items/" + itemId, { method: "DELETE" }),
    cancelOrder: (orderId) => request("/api/orders/" + orderId + "/cancel", { method: "POST" }),
    closeOrder: (orderId, paymentMethod) => request("/api/orders/" + orderId + "/close", { method: "POST", body: { paymentMethod } }),
    listCategories: () => request("/api/categories"),
    createCategory: (body) => request("/api/categories", { method: "POST", body }),
    updateCategory: (id, body) => request("/api/categories/" + id, { method: "PATCH", body }),
    deleteCategory: (id) => request("/api/categories/" + id, { method: "DELETE" }),
    listProducts: (activeOnly) => request("/api/products" + (activeOnly ? "?active=true" : "")),
    getProduct: (id) => request("/api/products/" + id),
    createProduct: (body) => request("/api/products", { method: "POST", body }),
    updateProduct: (id, body) => request("/api/products/" + id, { method: "PATCH", body }),
    deleteProduct: (id) => request("/api/products/" + id, { method: "DELETE" }),
    uploadProductImage: (id, formData) => request("/api/products/" + id + "/image", { method: "POST", formData }),
    deleteProductImage: (id) => request("/api/products/" + id + "/image", { method: "DELETE" }),
    cashCurrent: () => request("/api/cash/current"),
    cashOpen: (body) => request("/api/cash/open", { method: "POST", body }),
    addCashMovement: (body) => request("/api/cash/movements", { method: "POST", body }),
    cashClose: (body) => request("/api/cash/close", { method: "POST", body }),
    cashHistory: (query) => request("/api/cash/history?" + new URLSearchParams(query || {})),
    cashReport: (id) => request("/api/cash/" + id + "/report"),
    todaySales: () => request("/api/stats/today"),
    billingPreco: () => request("/api/billing/preco"),
    billingStatus: () => request("/api/billing/status"),
    billingAssinar: (metodo, cpfCnpj) => request("/api/billing/assinatura", { method: "POST", body: { metodo, cpfCnpj } }),
    billingCobrancas: () => request("/api/billing/cobrancas"),
    billingPixQrCode: (paymentId) => request("/api/billing/pix-qrcode/" + encodeURIComponent(paymentId)),
    superadminIsentar: (id) => request("/api/superadmin/empresas/" + id + "/isentar", { method: "POST" }),
    superadminRetomar: (id) => request("/api/superadmin/empresas/" + id + "/retomar-cobranca", { method: "POST" }),
    superadminCancelar: (id) => request("/api/superadmin/empresas/" + id + "/cancelar-cobranca", { method: "POST" }),
    // 2FA/segurança (spec v2 §5/§7 — Task 10). Token NUNCA vai no body das rotas de auth
    // (cookies httpOnly); tokens de incidente vão no corpo POST (uso único, D14/D28).
    mfaSetup: () => request("/api/auth/mfa/enable", { method: "POST" }),
    mfaSetupConfirm: (code) => request("/api/auth/mfa/confirm", { method: "POST", body: { code } }),
    mfaRecoveryRegenerate: () => request("/api/auth/mfa/regenerate", { method: "POST" }),
    mfaDisable: () => request("/api/auth/mfa/disable", { method: "POST" }),
    securityStatus: () => request("/api/security/status"),
    securityDevices: () => request("/api/security/devices"),
    renameDevice: (id, nome) => request("/api/security/devices/" + encodeURIComponent(id) + "/rename", { method: "POST", body: { nome } }),
    revokeDevice: (id) => request("/api/security/devices/" + encodeURIComponent(id) + "/revoke", { method: "POST" }),
    revokeAllDevices: () => request("/api/security/devices/revoke-all", { method: "POST" }),
    accessEvents: (query) => request("/api/security/access-events" + (query && Object.keys(query).length ? "?" + new URLSearchParams(query) : "")),
    incidentInfo: (token) => request("/api/security/incident?token=" + encodeURIComponent(token)),
    incidentAction: (acao, token, extra) => request("/api/security/incident/" + acao, { method: "POST", body: Object.assign({ token }, extra || {}) }),
    importPreview: (payload) => request("/api/imports/legacy/preview", { method: "POST", body: payload }),
    importConfirm: (payload) => request("/api/imports/legacy/confirm", { method: "POST", body: payload })
  };
}
