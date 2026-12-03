import { escapeHTML, qs } from "../utils/dom.js";
import { formatBRL } from "../utils/money.js";
import { formatDateTimeSaoPaulo } from "../utils/dates.js";

export function calculateCashPreview(register, report) {
  const movements = report?.movements || [];
  const cashSales = report?.totalsByPayment?.find(t => t.paymentMethod === "Dinheiro")?.total || 0;
  const additions = movements.filter(m => m.type === "addition").reduce((sum,m) => sum + Number(m.amount), 0);
  const withdrawals = movements.filter(m => m.type === "withdrawal").reduce((sum,m) => sum + Number(m.amount), 0);
  const expected = Math.round((Number(register?.openingAmount || 0) + cashSales + additions - withdrawals) * 100) / 100;
  return { cashSales, additions, withdrawals, expected, salesTotal: report?.salesTotal || 0 };
}

export function renderCashSummary(register, report) {
  const summary = calculateCashPreview(register, report);
  return `<div class="cash-summary">
    <div><span>Faturamento do caixa</span><strong>${formatBRL(summary.salesTotal)}</strong></div>
    <div><span>Vendas em dinheiro</span><strong>${formatBRL(summary.cashSales)}</strong></div>
    <div><span>Reforços</span><strong>${formatBRL(summary.additions)}</strong></div>
    <div><span>Retiradas</span><strong>${formatBRL(summary.withdrawals)}</strong></div>
    <div class="cash-expected"><span>Dinheiro esperado</span><strong>${formatBRL(summary.expected)}</strong></div>
  </div>`;
}

function paymentLabel(method) {
  return ({ Pix: "Pix", Dinheiro: "Dinheiro", "Cartão de crédito": "Crédito", "Cartão de débito": "Débito" })[method] || method;
}

function renderReportDetail(report) {
  const movements = report.movements.length ? report.movements.map(m => `<li>${m.type === "addition" ? "Reforço" : "Retirada"}: ${formatBRL(m.amount)} — ${escapeHTML(m.description)}</li>`).join("") : "<li>Sem movimentações.</li>";
  const totals = report.totalsByPayment.map(t => `<li>${paymentLabel(t.paymentMethod)}: ${formatBRL(t.total)} (${t.count} venda(s))${t.surcharge ? ' <span class="surcharge-tag">+acréscimo</span>' : ''}</li>`).join("");
  const orders = report.orders.map(order => `<div class="history-order">
    <span>Mesa ${order.tableNumber} · ${formatDateTimeSaoPaulo(order.closedAt)} · ${paymentLabel(order.paymentMethod)}${order.surcharge ? ' <span class="surcharge-tag">+acréscimo</span>' : ''}</span>
    <strong>Subtotal: ${formatBRL(order.subtotal)} ${order.surcharge ? `<br><small class="surcharge">Acréscimo ${paymentLabel(order.paymentMethod)}: ${formatBRL(order.surcharge)}</small>` : ''} | Total: ${formatBRL(order.total)}</strong>
    <button class="icon-btn" data-print-history="${order.id}">Reimprimir</button>
  </div>`).join("") || '<div class="empty">Nenhuma venda neste caixa.</div>';
  return `<div class="modal-header"><h2>Caixa de ${formatDateTimeSaoPaulo(report.register.openedAt)}</h2><button class="close" id="report-close">×</button></div>
    <p>Troco inicial: <strong>${formatBRL(report.register.openingAmount)}</strong></p>
    ${report.register.status === "closed" ? `<p>Esperado: ${formatBRL(report.register.expectedCash)} · Informado: ${formatBRL(report.register.informedCash)} · Diferença: <strong>${formatBRL(report.register.difference)}</strong></p>` : ""}
    <h3>Totais por pagamento</h3><ul>${totals || "<li>Sem vendas.</li>"}</ul>
    <h3>Retiradas e reforços</h3><ul>${movements}</ul>
    <h3>Vendas</h3>${orders}`;
}

export function createCaixaView({ api, state, refreshAll, showToast, printOrder }) {
  let history = [];
  let report = null;
  let currentDetailReport = null;
  let importPayload = null;

  async function refresh() {
    state.cash = await api.cashCurrent();
    history = await api.cashHistory({});
    report = state.cash ? await api.cashReport(state.cash.id) : null;
    render();
  }

  function render() {
    const panel = qs("#cash-panel");
    if (!state.cash) {
      panel.innerHTML = `<div class="cash-card"><h3>Caixa fechado</h3><p>Abra o caixa para receber pagamentos.</p>
        <form id="cash-open-form" class="inline-form"><label>Troco inicial <input name="openingAmount" type="number" min="0" step="0.01" value="0" required></label><button class="btn btn-success">Abrir caixa</button></form></div>`;
    } else {
      panel.innerHTML = `<div class="cash-card"><h3>Caixa aberto desde ${formatDateTimeSaoPaulo(state.cash.openedAt)}</h3>
        <p>Troco inicial: ${formatBRL(state.cash.openingAmount)}</p>
        ${renderCashSummary(state.cash, report)}
        <div class="cash-forms">
          <form id="movement-form" class="inline-form"><h4>Retirada ou reforço</h4>
            <select name="type"><option value="withdrawal">Retirada</option><option value="addition">Reforço</option></select>
            <input name="amount" type="number" min="0.01" step="0.01" placeholder="Valor" required>
            <input name="description" maxlength="200" placeholder="Descrição" required>
            <button class="btn btn-primary">Registrar</button>
          </form>
          <form id="cash-close-form" class="inline-form"><h4>Fechar caixa</h4>
            <input name="informedCash" type="number" min="0" step="0.01" placeholder="Dinheiro contado" required>
            <input name="notes" maxlength="500" placeholder="Observações (opcional)">
            <button class="btn btn-danger">Fechar caixa</button>
          </form>
        </div></div>`;
    }
    renderHistory(history);
  }

  function renderHistory(rows) {
    qs("#cash-history").innerHTML = `<form id="history-filter" class="inline-form history-filter">
      <label>De <input name="from" type="date"></label><label>Até <input name="to" type="date"></label><button class="btn btn-outline">Filtrar</button>
      </form>` + (rows.length ? rows.map(row => `<div class="history-row">
        <div><strong>${formatDateTimeSaoPaulo(row.openedAt)}</strong><small>${row.status === "open" ? "Aberto" : "Fechado"}</small></div>
        <span>${row.status === "closed" ? `Diferença: ${formatBRL(row.difference)}` : "Em andamento"}</span>
        <button class="icon-btn" data-report-id="${row.id}">Ver relatório</button>
      </div>`).join("") : '<div class="empty">Nenhum caixa encontrado.</div>');
  }

  function closeReport() { qs("#report-overlay").hidden = true; document.body.classList.remove("modal-open"); }

  qs("#cash-panel").addEventListener("submit", async event => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.target));
    try {
      if (event.target.id === "cash-open-form") {
        await api.cashOpen({ openingAmount: Number(data.openingAmount) }); showToast("Caixa aberto.");
      } else if (event.target.id === "movement-form") {
        await api.addCashMovement({ type: data.type, amount: Number(data.amount), description: data.description }); showToast("Movimentação registrada.");
      } else if (event.target.id === "cash-close-form") {
        if (!confirm("Confirmar o fechamento do caixa?")) return;
        await api.cashClose({ informedCash: Number(data.informedCash), notes: data.notes }); showToast("Caixa fechado.");
      }
      await refreshAll();
    } catch (error) { showToast(error.message, true); }
  });

  qs("#cash-history").addEventListener("submit", async event => {
    if (event.target.id !== "history-filter") return;
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.target));
    const query = {};
    if (data.from) query.from = data.from;
    if (data.to) query.to = data.to;
    try { renderHistory(await api.cashHistory(query)); } catch (error) { showToast(error.message, true); }
  });

  qs("#cash-history").addEventListener("click", async event => {
    const button = event.target.closest("[data-report-id]");
    if (!button) return;
    try {
      currentDetailReport = await api.cashReport(button.dataset.reportId);
      qs("#report-content").innerHTML = renderReportDetail(currentDetailReport);
      qs("#report-overlay").hidden = false;
      document.body.classList.add("modal-open");
    } catch (error) { showToast(error.message, true); }
  });

  qs("#report-overlay").addEventListener("click", event => {
    if (event.target.id === "report-overlay" || event.target.closest("#report-close")) { closeReport(); return; }
    const button = event.target.closest("[data-print-history]");
    if (button && currentDetailReport) {
      const order = currentDetailReport.orders.find(o => o.id === button.dataset.printHistory);
      if (order) printOrder({ ...order, status: "closed" });
    }
  });

  qs("#import-file").addEventListener("change", async event => {
    const file = event.target.files[0];
    if (!file) return;
    try {
      importPayload = JSON.parse(await file.text());
      const preview = await api.importPreview(importPayload);
      qs("#import-panel").innerHTML = `<div class="cash-card"><p>Serão importados: <strong>${preview.categories} categorias, ${preview.products} produtos, ${preview.tables} mesas, ${preview.openOrders} comandas abertas e ${preview.closedSales} vendas.</strong></p><button class="btn btn-primary" id="confirm-import">Confirmar importação</button></div>`;
    } catch (error) {
      importPayload = null;
      qs("#import-panel").innerHTML = "";
      showToast("Arquivo inválido: " + error.message, true);
    }
  });

  qs("#import-panel").addEventListener("click", async event => {
    if (event.target.id !== "confirm-import" || !importPayload) return;
    event.target.disabled = true;
    try {
      const result = await api.importConfirm(importPayload);
      showToast(result.idempotent ? "Este arquivo já havia sido importado." : "Dados importados com sucesso.");
      importPayload = null;
      qs("#import-file").value = "";
      qs("#import-panel").innerHTML = "";
      await refreshAll();
    } catch (error) { showToast(error.message, true); event.target.disabled = false; }
  });

  return { refresh, render, closeReport };
}
