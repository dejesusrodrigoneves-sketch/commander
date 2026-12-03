import { escapeHTML, qs } from "../utils/dom.js";
import { formatBRL } from "../utils/money.js";
import { compressProductImage } from "../utils/image.js";

export function renderCategoryAdmin(category) {
  return `<div class="category-admin-row">
    <div><strong>${escapeHTML(category.name)}</strong><small>${category.active ? "Ativa" : "Inativa"} · ${category.productCount || 0} produto(s)</small></div>
    <div class="product-actions">
      <button class="icon-btn" data-category-action="edit" data-id="${category.id}">Editar</button>
      <button class="icon-btn" data-category-action="toggle" data-id="${category.id}">${category.active ? "Desativar" : "Ativar"}</button>
      <button class="icon-btn" data-category-action="delete" data-id="${category.id}">Excluir</button>
    </div>
  </div>`;
}

export function renderProductRow(product, categoryName) {
  return `<div class="product-row">
    <div class="product-identity">
      ${product.imageUrl ? `<img class="product-thumb" src="${escapeHTML(product.imageUrl)}" alt="${escapeHTML(product.name)}" loading="lazy">` : '<span class="product-thumb product-thumb-empty">Sem foto</span>'}
      <div><strong>${escapeHTML(product.name)}</strong><small>${product.active ? "Disponível" : "Indisponível"}</small></div>
    </div>
    <span>${escapeHTML(categoryName)}</span>
    <strong>${formatBRL(product.price)}</strong>
    <div class="product-actions">
      <button class="icon-btn" data-product-action="toggle" data-id="${product.id}">${product.active ? "Desativar" : "Ativar"}</button>
      <button class="icon-btn" data-product-action="edit" data-id="${product.id}">Editar</button>
      <button class="icon-btn" data-product-action="delete" data-id="${product.id}">Excluir</button>
    </div>
  </div>`;
}

export function createProdutosView({ api, state, refreshAll, showToast }) {
  const overlay = qs("#product-overlay");
  let search = "";

  function categoryName(product) {
    return state.categories.find(c => c.id === product.categoryId)?.name || "Sem categoria";
  }

  function renderCategories() {
    qs("#categories-admin").innerHTML = state.categories.length
      ? state.categories.map(category => `<div class="category-admin-row">
        <div><strong>${escapeHTML(category.name)}</strong><small>${category.active ? "Ativa" : "Inativa"} · ${category.productCount || 0} produto(s)</small></div>
        <div class="product-actions">
          <button class="icon-btn" data-category-action="edit" data-id="${category.id}">Editar</button>
          <button class="icon-btn" data-category-action="toggle" data-id="${category.id}">${category.active ? "Desativar" : "Ativar"}</button>
          <button class="icon-btn" data-category-action="delete" data-id="${category.id}">Excluir</button>
        </div>
      </div>`).join("")
      : '<div class="empty">Nenhuma categoria cadastrada.</div>';
  }

  function renderProducts() {
    const term = search.trim().toLocaleLowerCase("pt-BR");
    const filtered = state.products.filter(product =>
      product.name.toLocaleLowerCase("pt-BR").includes(term) || categoryName(product).toLocaleLowerCase("pt-BR").includes(term)
    );
    qs("#products-list").innerHTML = filtered.length
      ? filtered.map(p => `<div class="product-row">
        <div class="product-identity">
          ${p.imageUrl ? `<img class="product-thumb" src="${escapeHTML(p.imageUrl)}" alt="${escapeHTML(p.name)}" loading="lazy">` : '<span class="product-thumb product-thumb-empty">Sem foto</span>'}
          <div><strong>${escapeHTML(p.name)}</strong><small>${p.active ? "Disponível" : "Indisponível"}</small></div>
        </div>
        <span>${escapeHTML(categoryName(p))}</span>
        <strong>${formatBRL(p.price)}</strong>
        <div class="product-actions">
          <button class="icon-btn" data-product-action="toggle" data-id="${p.id}">${p.active ? "Desativar" : "Ativar"}</button>
          <button class="icon-btn" data-product-action="edit" data-id="${p.id}">Editar</button>
          <button class="icon-btn" data-product-action="delete" data-id="${p.id}">Excluir</button>
        </div>
      </div>`).join("")
      : '<div class="empty">Nenhum produto encontrado.</div>';
  }

  function categoryName(product) {
    return state.categories.find(c => c.id === product.categoryId)?.name || "Sem categoria";
  }

  function fillCategoryOptions(selectedId) {
    const select = qs("#product-category");
    select.innerHTML = state.categories.map(c => `<option value="${c.id}">${escapeHTML(c.name)}</option>`).join("");
    if (selectedId) select.value = selectedId;
  }

  function openForm(product = null) {
    if (!state.categories.length) {
      showToast("Crie uma categoria antes de cadastrar produtos.", true);
      return;
    }
    qs("#product-form").reset();
    qs("#product-id").value = product?.id || "";
    qs("#product-form-title").textContent = product ? "Editar produto" : "Novo produto";
    qs("#product-name").value = product?.name || "";
    qs("#product-price").value = product?.price ?? "";
    qs("#product-active").checked = product?.active ?? true;
    qs("#product-image").value = "";
    fillCategoryOptions(product?.categoryId || state.categories[0].id);
    overlay.hidden = false;
    document.body.classList.add("modal-open");
    qs("#product-name").focus();
  }

  function closeForm() {
    overlay.hidden = true;
    document.body.classList.remove("modal-open");
  }

  async function refresh() { await refreshAll(); renderCategories(); renderProducts(); }

  qs("#product-search").addEventListener("input", event => { search = event.target.value; renderProducts(); });
  qs("#btn-new-product").addEventListener("click", () => openForm());
  qs("#btn-new-category").addEventListener("click", async () => {
    const name = prompt("Nome da nova categoria:");
    if (name === null) return;
    try { await api.createCategory({ name }); showToast("Categoria criada."); await refresh(); }
    catch (error) { showToast(error.message, true); }
  });
  qs("#product-close").addEventListener("click", () => { overlay.hidden = true; document.body.classList.remove("modal-open"); });
  qs("#product-cancel").addEventListener("click", () => { overlay.hidden = true; document.body.classList.remove("modal-open"); });
  overlay.addEventListener("click", event => { if (event.target === overlay) { overlay.hidden = true; document.body.classList.remove("modal-open"); } });
  document.addEventListener("keydown", event => { if (event.key === "Escape" && !overlay.hidden) { overlay.hidden = true; document.body.classList.remove("modal-open"); } });

  qs("#categories-admin").addEventListener("click", async event => {
    const button = event.target.closest("[data-category-action]");
    if (!button) return;
    const category = state.categories.find(c => c.id === button.dataset.id);
    if (!category) return;
    try {
      if (button.dataset.categoryAction === "edit") {
        const name = prompt("Novo nome da categoria:", category.name);
        if (name === null) return;
        await api.updateCategory(category.id, { name });
      } else if (button.dataset.categoryAction === "toggle") {
        await api.updateCategory(category.id, { active: !category.active });
      } else if (button.dataset.categoryAction === "delete") {
        if (!confirm(`Excluir a categoria ${category.name}?`)) return;
        await api.deleteCategory(category.id);
      }
      showToast("Categoria atualizada."); await refresh();
    } catch (error) { showToast(error.message, true); }
  });

  qs("#products-list").addEventListener("click", async event => {
    const button = event.target.closest("[data-product-action]");
    if (!button) return;
    const product = state.products.find(p => p.id === button.dataset.id);
    if (!product) return;
    if (button.dataset.productAction === "edit") { openForm(product); return; }
    try {
      if (button.dataset.productAction === "toggle") {
        await api.updateProduct(product.id, { active: !product.active });
      } else if (button.dataset.productAction === "delete") {
        if (!confirm(`Excluir o produto ${product.name}? O histórico de vendas será preservado.`)) return;
        await api.deleteProduct(product.id);
      }
      showToast("Produto atualizado."); await refresh();
    } catch (error) { showToast(error.message, true); }
  });

  qs("#product-form").addEventListener("submit", async event => {
    event.preventDefault();
    const id = qs("#product-id").value;
    const file = qs("#product-image").files[0];
    const submit = event.submitter;
    submit.disabled = true;
    try {
      const body = {
        categoryId: qs("#product-category").value,
        name: qs("#product-name").value.trim(),
        price: Number(qs("#product-price").value),
        active: qs("#product-active").checked
      };
      const product = id ? await api.updateProduct(id, body) : await api.createProduct(body);
      if (file) {
        submit.textContent = "Comprimindo imagem...";
        const compressed = await compressProductImage(file);
        const formData = new FormData();
        formData.append("file", compressed, "produto.webp");
        await api.uploadProductImage(product.id, formData);
      }
      closeForm();
      showToast("Produto salvo com sucesso.");
      await refresh();
    } catch (error) { showToast(error.message, true); }
    finally { submit.disabled = false; submit.textContent = "Salvar produto"; }
  });

  return { renderCategories, renderProducts, closeForm };
}
