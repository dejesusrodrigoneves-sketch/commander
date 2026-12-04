// Controller de overlay: abrir/fechar, bloquear envio duplicado e restaurar o foco.
export function createOverlayController({ overlay, form, input, errorEl, submitBtn, titleEl, onSubmit, onClose }) {
  let opener = null;
  let submitting = false;
  let mode = null;

  function showError(message) {
    if (!errorEl) return;
    errorEl.textContent = message || "";
    errorEl.hidden = !message;
  }

  function open(nextMode, { title, value = "", id = null } = {}) {
    mode = nextMode;
    opener = document.activeElement;
    if (titleEl) titleEl.textContent = title;
    if (input) { input.value = value; input.setAttribute("maxlength", "60"); }
    if (id !== null) form.dataset.categoryId = id; else delete form.dataset.categoryId;
    showError("");
    overlay.hidden = false;
    document.body.classList.add("modal-open");
    if (input) input.focus();
  }

  function close() {
    if (overlay.hidden) return;
    overlay.hidden = true;
    document.body.classList.remove("modal-open");
    showError("");
    if (submitBtn) submitBtn.disabled = false;
    submitting = false;
    if (opener && typeof opener.focus === "function") opener.focus();
    opener = null;
    if (onClose) onClose();
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting) return; // bloqueia submissões duplicadas
    const name = String((input && input.value) || "").trim();
    if (!name) { showError("Informe o nome da categoria."); if (input) input.focus(); return; }
    if (name.length > 60) { showError("O nome deve ter no máximo 60 caracteres."); if (input) input.focus(); return; }
    submitting = true;
    if (submitBtn) submitBtn.disabled = true;
    showError("");
    try {
      await onSubmit({ name, id: form.dataset.categoryId || null, mode });
      close();
    } catch (err) {
      // erro da API: overlay permanece aberto, com mensagem e foco no campo
      showError(err && err.message ? err.message : "Não foi possível salvar a categoria.");
      submitting = false;
      if (submitBtn) submitBtn.disabled = false;
      if (input) input.focus();
    }
  }

  if (form) form.addEventListener("submit", handleSubmit);
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !overlay.hidden) { event.preventDefault(); close(); }
  });
  overlay.addEventListener("click", event => { if (event.target === overlay) close(); });

  return { open, close, showError, get mode() { return mode; } };
}
