/* Tema claro / escuro
   - O tema inicial é aplicado por um pequeno script no <head> do index.html
     (antes da página aparecer), evitando o "piscar" de cores.
   - Aqui ficam o botão de alternância e a sincronização com o store.json.
   - Padrão (painel): "system" segue o aparelho; "dark"/"light" fixam o tema
     inicial. O visitante sempre pode trocar; a escolha dele fica salva. */
import { CONFIG } from './config.js';
import { storage, icon } from './utils.js';

const root = document.documentElement;

export function currentTheme() {
  return root.dataset.theme === 'light' ? 'light' : 'dark';
}

function systemTheme() {
  if (!window.matchMedia) return null;
  if (matchMedia('(prefers-color-scheme: light)').matches) return 'light';
  if (matchMedia('(prefers-color-scheme: dark)').matches) return 'dark';
  return null;
}

export function applyTheme(theme, { persist = true } = {}) {
  root.dataset.theme = theme === 'light' ? 'light' : 'dark';
  if (persist) storage.setRaw(CONFIG.storage.theme, root.dataset.theme);
  updateToggle();
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#FAF7F1' : '#0D0C0A');
}

/** Aplica o tema padrão definido no painel (settings.themeMode) — somente
 *  enquanto o visitante não tiver escolhido um tema pelo botão do topo. */
let systemWatch = null;
export function syncThemeSettings(settings) {
  const mode = settings.themeMode || 'system';
  storage.setRaw(CONFIG.storage.themeMode, mode);
  const chosen = () => ['light', 'dark'].includes(storage.getRaw(CONFIG.storage.theme));
  if (chosen()) return;
  applyTheme(mode === 'system' ? (systemTheme() || 'dark') : mode, { persist: false });
  // no modo "sistema", acompanha a troca de tema do aparelho em tempo real
  if (mode === 'system' && window.matchMedia && !systemWatch) {
    systemWatch = matchMedia('(prefers-color-scheme: light)');
    systemWatch.addEventListener?.('change', () => { if (!chosen()) applyTheme(systemTheme() || 'dark', { persist: false }); });
  }
}

let toggleBtn;
function updateToggle() {
  if (!toggleBtn) return;
  const isDark = currentTheme() === 'dark';
  toggleBtn.replaceChildren(icon(isDark ? 'moon' : 'sun'));
  toggleBtn.setAttribute('aria-label', isDark ? 'Tema escuro ativo. Mudar para tema claro' : 'Tema claro ativo. Mudar para tema escuro');
  toggleBtn.setAttribute('title', isDark ? 'Tema escuro — clique para o claro' : 'Tema claro — clique para o escuro');
  toggleBtn.setAttribute('aria-pressed', String(isDark));
}

export function initThemeToggle(button) {
  toggleBtn = button;
  updateToggle();
  button.addEventListener('click', () => applyTheme(currentTheme() === 'dark' ? 'light' : 'dark'));
}
