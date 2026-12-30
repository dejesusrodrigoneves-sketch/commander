// src/js/utils/loading.js — Spinner + Texto Dinamico para operacoes API
const LOADING_TEXTS = {
  login: [
    'Verificando credenciais...',
    'Autenticando...',
    'Carregando dashboard...'
  ],
  createCompany: [
    'Validando dados...',
    'Criando empresa...',
    'Autenticando...',
    'Entrando...'
  ],
  editProduct: [
    'Salvando alteracoes...',
    'Atualizando...',
    'Recarregando...'
  ],
  createProduct: [
    'Salvando alteracoes...',
    'Criando produto...',
    'Atualizando...'
  ],
  default: ['Processando...', 'Finalizando...']
};

let loadingOverlay = null;
let textCycleInterval = null;

function createLoadingOverlay() {
  const overlay = document.createElement('div');
  overlay.id = 'app-loading-overlay';
  overlay.className = 'loading-overlay';
  overlay.hidden = true;
  overlay.setAttribute('role', 'status');
  overlay.setAttribute('aria-live', 'polite');
  overlay.innerHTML = `
    <div class="loading-modal">
      <div class="spinner" aria-hidden="true"></div>
      <p id="loading-text" class="loading-text fade-in">Processando...</p>
    </div>
  `;
  return overlay;
}

export function showLoading(operation = 'default', customText = null) {
  // Guard de nó órfão: o cache de módulo pode apontar para um overlay de um documento
  // anterior (jsdom nos testes; SPA que recrie o body). ownerDocument divergente ou nó
  // desconectado ⇒ recria no documento atual em vez de estourar em null.
  if (loadingOverlay && (loadingOverlay.ownerDocument !== document || !loadingOverlay.isConnected)) {
    loadingOverlay = null;
  }
  if (!loadingOverlay) {
    loadingOverlay = document.getElementById('app-loading-overlay');
    if (!loadingOverlay) {
      loadingOverlay = createLoadingOverlay();
      document.body.appendChild(loadingOverlay);
    }
  }

  const texts = LOADING_TEXTS[operation] || LOADING_TEXTS.default;
  const textEl = document.getElementById('loading-text');
  let idx = 0;

  // Texto inicial
  if (textEl) {
    textEl.textContent = customText || texts[0];
    textEl.classList.remove('fade-out');
    textEl.classList.add('fade-in');
  }

  loadingOverlay.hidden = false;

  // Ciclo de textos a cada 1.2s
  if (textCycleInterval) clearInterval(textCycleInterval);
  if (texts.length > 1) {
    textCycleInterval = setInterval(() => {
      idx = (idx + 1) % texts.length;
      if (!textEl) return; // documento pode ter sido descartado no meio do ciclo
      textEl.classList.remove('fade-in');
      textEl.classList.add('fade-out');
      setTimeout(() => {
        if (!textEl) return;
        textEl.textContent = texts[idx];
        textEl.classList.remove('fade-out');
        textEl.classList.add('fade-in');
      }, 200);
    }, 1200);
    // node --test: texto-cycle não segura o processo vivo (browser: no-op).
    if (textCycleInterval && textCycleInterval.unref) textCycleInterval.unref();
  }
}

export function hideLoading() {
  if (textCycleInterval) {
    clearInterval(textCycleInterval);
    textCycleInterval = null;
  }
  if (loadingOverlay) {
    loadingOverlay.hidden = true;
  }
}

// Helper para operacoes com loading automatico
export async function withLoading(operation, fn, customText) {
  showLoading(operation, customText);
  try {
    return await fn();
  } finally {
    hideLoading();
  }
}

export { LOADING_TEXTS };
