import { escapeHTML, qs } from "../utils/dom.js";
import { formatBRL } from "../utils/money.js";

export function renderTableCard(table) {
  const busy = Boolean(table.openOrderId);
  const quantity = Number(table.openItems || 0);
  return `
    <article class="table-card ${busy ? "busy" : "free"}">
      <button class="table-open" data-table-id="${escapeHTML(table.id)}" aria-label="Abrir Mesa ${table.number}">
        <span class="table-number">Mesa ${table.number}${table.label ? " · " + escapeHTML(table.label) : ""}</span>
        <span class="status-badge ${busy ? "busy" : "free"}">${busy ? "Em consumo" : "Livre"}</span>
        <span class="table-meta">${busy ? `${quantity} ${quantity === 1 ? "item" : "itens"} · aberta` : "Pronta para receber"}</span>
        <strong>${formatBRL(table.openTotal || 0)}</strong>
        <span class="card-action">${busy ? "Ver comanda ↗" : "Abrir mesa ↗"}</span>
      </button>
      <button class="icon-btn table-delete" data-delete-table="${escapeHTML(table.id)}" data-table-number="${table.number}" aria-label="Remover Mesa ${table.number}">Remover</button>
    </article>`;
}

export function renderCategoryChips(categories, selected) {
  return categories.map(category => `
    <button class="${selected === category ? "active" : ""}" data-category="${escapeHTML(category)}">
      ${escapeHTML(category)}
    </button>`).join("");
}

export function renderCatalogItem(product) {
  const iconMap = {
    "Bebidas": "🍺", "Doses": "🍸", "Porções": "🍟", "Lanches": "🍔",
    "Sobremesas": "🍰", "Outros": "📦"
  };
  const icon = iconMap[product.categoryName] || "📦";
  return `
    <button class="catalog-item" data-add-product="${escapeHTML(product.id)}">
      <span class="mini-art">${icon}</span>
      <strong>${escapeHTML(product.name)}</strong>
      <small>${escapeHTML(product.categoryName || "")}</small>
      <span>${formatBRL(product.price)}</span>
    </button>`;
}

export function renderBillItem(item) {
  return `
    <div class="bill-item" data-bill-product="${escapeHTML(item.productName)}" data-price="${item.unitPrice}">
      <div>
        <strong>${escapeHTML(item.productName)}</strong>
        <small>${formatBRL(item.unitPrice)} cada</small>
      </div>
      <div class="qty">
        <button data-delta="-1" aria-label="Diminuir ${escapeHTML(item.productName)}">−</button>
        <span>${item.quantity}</span>
        <button data-delta="1" aria-label="Aumentar ${escapeHTML(item.productName)}">+</button>
      </div>
      <strong>${formatBRL(item.lineTotal)}</strong>
    </div>`;
}

export function createMesasView({ api, state, refreshAll, showToast, printOrder }) {
  const tablesEl = qs("#tables");
  const overlay = qs("#order-overlay");
  const todayLabel = qs("#today-label");
  const heroKicker = document.querySelector(".hero-kicker");
  const heroCopy = document.querySelector(".hero-copy");
  const billItems = qs("#bill-items");
  const billTotal = qs("#bill-total");

  function updateTodayLabel() {
    const now = new Date();
    const opts = { weekday: "long", day: "numeric", month: "long" };
    if (todayLabel) todayLabel.textContent = now.toLocaleDateString("pt-BR", opts).toUpperCase();
    if (heroKicker) heroKicker.textContent = now.toLocaleDateString("pt-BR", { weekday: "long" }).toUpperCase();
  }

  function renderTables() {
    const tablesEl = qs("#tables");
    tablesEl.innerHTML = state.tables.length
      ? state.tables.map(renderTableCard).join("")
      : '<div class="empty">Nenhuma mesa cadastrada. Use "Nova mesa".</div>';
    const freeEl = qs("#stat-free");
    const busyEl = qs("#stat-busy");
    if (freeEl) freeEl.textContent = state.tables.filter(t => !t.openOrderId).length;
    if (busyEl) busyEl.textContent = state.tables.filter(t => t.openOrderId).length;
  }

  function updatePaymentUI() {
    const paymentSelect = qs("#payment");
    const cashGroup = qs("#cash-change-group");
    const cashReceived = qs("#cash-received");
    const changePreview = qs("#change-preview");
    const billTotal = qs("#bill-total");
    const billSurcharge = qs("#bill-surcharge");
    if (!paymentSelect) return;

    const method = paymentSelect.value;
    const subtotal = Number(state.order?.total || 0);

    // Taxas de cartao
    const CARD_RATES = { "Cartão de crédito": 0.06, "Cartão de débito": 0.02 };
    const rate = CARD_RATES[method] || 0;
    const fee = Math.round(subtotal * rate * 100) / 100; // acresscimo com centavos
    const totalWithFee = subtotal + fee;

    // Troco (apenas Dinheiro)
    if (cashGroup) cashGroup.hidden = method !== "Dinheiro";

    // Valor grande: total COM acrescimo quando cartao, subtotal caso contrario
    if (billTotal) {
      billTotal.textContent = formatBRL(rate > 0 ? totalWithFee : subtotal);
    }

    // Abaixo do valor grande: mostra o acrescimo quando cartao
    if (billSurcharge) {
      if (rate > 0) {
        billSurcharge.hidden = false;
        const label = method === "Cartão de crédito" ? "Crédito" : "Débito";
        billSurcharge.textContent = `Acréscimo ${label}: ${formatBRL(fee)}`;
      } else {
        billSurcharge.hidden = true;
        billSurcharge.textContent = "";
      }
    }

    // Preview do troco
    if (changePreview && cashReceived) {
      const received = Number(cashReceived.value) || 0;
      if (method === "Dinheiro" && received > 0) {
        const change = received - subtotal;
        if (change >= 0) {
          changePreview.textContent = `Troco: ${formatBRL(change)}`;
          changePreview.classList.remove("negative");
        } else {
          changePreview.textContent = `Faltam ${formatBRL(Math.abs(change))}`;
          changePreview.classList.add("negative");
        }
      } else {
        changePreview.textContent = "";
        changePreview.classList.remove("negative");
      }
    }
  }

  function initPaymentUI() {
    const paymentSelect = qs("#payment");
    const cashReceived = qs("#cash-received");
    if (paymentSelect) {
      paymentSelect.addEventListener("change", updatePaymentUI);
    }
    if (cashReceived) {
      cashReceived.addEventListener("input", updatePaymentUI);
    }
    updatePaymentUI();
  }

  function renderOrder() {
    const order = state.order;
    if (!order) return;
    const title = qs("#order-title");
    if (title) title.textContent = `Mesa ${order.tableNumber}${order.customerName ? " · " + order.customerName : ""}`;
    const opened = qs("#order-opened");
    if (opened && order.openedAt) {
      const diff = Math.round((Date.now() - new Date(order.openedAt).getTime()) / 60000);
      opened.textContent = `Aberta há ${diff} min`;
    }
    const billItemsEl = qs("#bill-items");
    const billTotalEl = qs("#bill-total");
    if (billItemsEl) billItemsEl.innerHTML = order.items.length
      ? order.items.map(renderBillItem).join("")
      : '<div class="empty">Nenhum item adicionado.<br>Selecione um produto ao lado.</div>';
    if (billTotalEl) billTotalEl.textContent = formatBRL(order.total);
    initPaymentUI();
    renderCatalog();
  }

  function categoryName(product) {
    return state.categories.find(c => c.id === product.categoryId)?.name || "Sem categoria";
  }

  function renderCatalog() {
    const activeProducts = state.products.filter(p => p.active);
    const categoryNames = [...new Set(activeProducts.map(categoryName))].sort((a,b) => a.localeCompare(b,"pt-BR"));
    const chips = ["Todos", ...categoryNames];
    if (!chips.includes(state.selectedCategory)) state.selectedCategory = "Todos";
    const catsEl = qs("#categories");
    if (catsEl) catsEl.innerHTML = renderCategoryChips(chips, state.selectedCategory);
    const search = state.catalogSearch.trim().toLocaleLowerCase("pt-BR");
    const filtered = activeProducts.filter(product => {
      const matchesCategory = state.selectedCategory === "Todos" || categoryName(product) === state.selectedCategory;
      return matchesCategory && product.name.toLocaleLowerCase("pt-BR").includes(search);
    });
    const catEl = qs("#catalog");
    if (catEl) catEl.innerHTML = filtered.length
      ? filtered.map(p => renderCatalogItem({ ...p, categoryName: categoryName(p) })).join("")
      : '<div class="empty">Nenhum produto encontrado.</div>';
  }

  async function openTable(tableId) {
    try {
      const table = state.tables.find(t => t.id === tableId);
      if (!table) return;
      state.order = table.openOrderId ? await api.getOrder(table.openOrderId) : await api.openOrder(tableId);
      state.selectedCategory = "Todos";
      state.catalogSearch = "";
      const searchInput = qs("#catalog-search");
      if (searchInput) searchInput.value = "";
      const overlay = qs("#order-overlay");
      if (overlay) overlay.hidden = false;
      document.body.classList.add("modal-open");
      renderOrder();
      await refreshAll({ preserveOrder: true });
    } catch (error) { showToast(error.message, true); }
  }

  async function mutate(operation) {
    try {
      const result = await operation();
      state.order = result;
      renderOrder();
      return refreshAll({ preserveOrder: true });
    } catch (error) { showToast(error.message, true); }
  }

  function close() {
    const overlay = qs("#order-overlay");
    if (overlay) overlay.hidden = true;
    document.body.classList.remove("modal-open");
    state.order = null;
    clearInterval(clockTimer);
  }

  tablesEl.addEventListener("click", async event => {
    const openButton = event.target.closest("[data-table-id]");
    const deleteButton = event.target.closest("[data-delete-table]");
    if (openButton) await openTable(openButton.dataset.tableId);
    if (deleteButton) {
      const number = deleteButton.dataset.tableNumber;
      if (!confirm(`Remover a Mesa ${number}? O histórico de vendas será preservado.`)) return;
      try {
        await api.deleteTable(deleteButton.dataset.deleteTable);
        showToast("Mesa removida.");
        await refreshAll();
      } catch (error) { showToast(error.message, true); }
    }
  });

  const tableOverlay = qs("#table-overlay");
  const tableForm = qs("#table-form");
  const closeTableOverlay = () => { tableOverlay.hidden = true; document.body.classList.remove("modal-open"); };
  qs("#btn-add-table").addEventListener("click", () => {
    const highest = state.tables.reduce((max,t) => Math.max(max, Number(t.number) || 0), 0);
    qs("#table-number").value = String(highest + 1);
    qs("#table-label").value = "";
    tableOverlay.hidden = false;
    document.body.classList.add("modal-open");
    qs("#table-number").focus();
  });
  qs("#table-close").addEventListener("click", closeTableOverlay);
  tableOverlay.addEventListener("click", event => { if (event.target === tableOverlay) closeTableOverlay(); });
  tableForm.addEventListener("submit", async event => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(tableForm));
    try {
      await api.createTable({ number: Number(data.number), label: data.label || undefined });
      showToast("Mesa criada.");
      closeTableOverlay();
      await refreshAll();
    } catch (error) { showToast(error.message, true); }
  });

  qs("#categories").addEventListener("click", event => {
    const button = event.target.closest("[data-category]");
    if (!button) return;
    state.selectedCategory = button.dataset.category;
    renderCatalog();
  });

  qs("#catalog-search").addEventListener("input", event => {
    state.catalogSearch = event.target.value;
    renderCatalog();
  });

  qs("#catalog").addEventListener("click", event => {
    const button = event.target.closest("[data-add-product]");
    if (!button || !state.order) return;
    mutate(() => api.addItem(state.order.id, button.dataset.addProduct));
  });

  qs("#bill-items").addEventListener("click", event => {
    const button = event.target.closest("[data-delta]");
    if (!button || !state.order) return;
    const itemEl = button.closest(".bill-item");
    const productName = itemEl?.dataset.billProduct;
    const item = state.order?.items.find(i => i.productName === productName);
    if (item) mutate(() => api.setItemQuantityById(state.order.id, item.itemId || item.id, item.quantity + Number(button.dataset.delta)));
  });

  qs("#order-close").addEventListener("click", () => {
    const overlay = qs("#order-overlay");
    if (overlay) overlay.hidden = true;
    document.body.classList.remove("modal-open");
    state.order = null;
  });
  qs("#order-overlay").addEventListener("click", event => { if (event.target === qs("#order-overlay")) close(); });
  document.addEventListener("keydown", event => { if (event.key === "Escape" && !overlay?.hidden) close(); });

  qs("#btn-cancel-order").addEventListener("click", async () => {
    if (!state.order || !confirm("Cancelar a comanda e liberar a mesa? Esta ação ficará registrada.")) return;
    try {
      await api.cancelOrder(state.order.id);
      close();
      showToast("Comanda cancelada e mesa liberada.");
      await refreshAll();
    } catch (error) { showToast(error.message, true); }
  });

  qs("#btn-close-order").addEventListener("click", async () => {
    if (!state.order) return;
    const payment = qs("#payment");
    const paymentMethod = payment?.value || "Pix";
    const cashReceived = qs("#cash-received");
    const received = Number(cashReceived?.value) || 0;

    // Se Dinheiro e valor informado menor que total, avisar via overlay confirm
    if (paymentMethod === "Dinheiro" && received > 0 && received < state.order.total) {
      const proceed = confirm(
        `⚠️ Valor recebido (${formatBRL(received)}) é menor que o total (${formatBRL(state.order.total)}).\n` +
        `Faltam ${formatBRL(state.order.total - received)}. Deseja prosseguir mesmo assim?`
      );
      if (!proceed) return;
    }

    if (!confirm(`Confirmar o fechamento da Mesa ${state.order.tableNumber} em ${formatBRL(state.order.total)}?`)) return;
    try {
      const closed = await api.closeOrder(state.order.id, paymentMethod);
      close();
      showToast(`Conta fechada: ${formatBRL(closed.total)}` + (closed.mesaRemovida ? " e mesa liberada" : ""));
      await refreshAll();
    } catch (error) { showToast(error.message, true); }
  });

  qs("#btn-print").addEventListener("click", () => {
    if (state.order) printOrder(state.order);
  });

  const tableFilter = qs("#table-filter");
  if (tableFilter) {
    tableFilter.addEventListener("click", event => {
      const button = event.target.closest("button[data-filter]");
      if (!button) return;
      tableFilter.querySelectorAll("button").forEach(b => b.classList.toggle("active", b === button));
      const filter = button.dataset.filter;
      const cards = qs("#tables")?.querySelectorAll(".table-card");
      cards?.forEach(card => {
        const busy = card.classList.contains("busy");
        const show = filter === "all" || (filter === "busy" && busy) || (filter === "free" && !busy);
        card.style.display = show ? "flex" : "none";
      });
    });
  }

  updateTodayLabel();
  const clockTimer = setInterval(updateTodayLabel, 60000);
  // node --test: interval não pode segurar o processo vivo (browser: number.unref = no-op).
  clockTimer.unref?.();

  return { renderTables, renderOrder, close };
}
