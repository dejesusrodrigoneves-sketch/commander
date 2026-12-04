import { escapeHTML } from "./dom.js";
import { formatBRL } from "./money.js";
import { formatDateTimeSaoPaulo } from "./dates.js";

const money = value => formatBRL(value).replace(/\u00a0/g, " ");

export function buildReceiptHtml(order, { barName = "Meu Bar" } = {}) {
  const date = order.closedAt || order.openedAt || new Date().toISOString();
  const status = order.status === "closed" ? "CONTA PAGA" : "CONTA PARCIAL";
  const items = order.items.map(item => `
    <div class="receipt-item">
      <div>${item.quantity} x ${escapeHTML(item.productName)}</div>
      <div class="receipt-line"><span>${money(item.unitPrice)} cada</span><strong>${money(item.lineTotal)}</strong></div>
    </div>`).join("");
  return `
    <article class="receipt">
      <h1>${escapeHTML(barName)}</h1>
      <p><strong>MESA ${String(order.tableNumber).padStart(2,"0")}</strong>${order.customerName ? " · " + escapeHTML(order.customerName) : ""}</p>
      ${order.customerName ? `<p>Cliente: ${escapeHTML(order.customerName)}</p>` : ""}
      <p>${formatDateTimeSaoPaulo(date)}</p>
      <p>${status}</p>
      <hr>
      ${items}
      <hr>
      <div class="receipt-total"><span>TOTAL</span><strong>${money(order.total)}</strong></div>
      ${order.paymentMethod ? `<p>Pagamento: ${escapeHTML(order.paymentMethod)}</p>` : ""}
      <p class="receipt-note">Comanda não fiscal</p>
      <p class="receipt-note">Obrigado pela preferência!</p>
    </article>`;
}

export function printOrder(order, { barName = "Meu Bar", targetWindow = window } = {}) {
  document.querySelector("#print-receipt")?.remove();
  const container = document.createElement("div");
  container.id = "print-receipt";
  container.innerHTML = buildReceiptHtml(order, { barName });
  document.body.appendChild(container);
  const cleanup = () => { container.remove(); targetWindow.removeEventListener("afterprint", cleanup); };
  targetWindow.addEventListener("afterprint", cleanup);
  targetWindow.print();
}
