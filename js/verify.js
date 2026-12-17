/* Página de conferência do pedido (verificar.html)
   O atendente cola o código "EW-…" (ou lê o QR code do cliente) e vê o
   pedido por escrito, o valor registrado no momento do pedido e o valor
   recalculado com os preços atuais do catálogo. */
import { $, h, icon, formatCurrency, copyText, toast } from './utils.js';
import { loadSiteData } from './data.js';
import { initThemeToggle, syncThemeSettings } from './theme.js';
import { setLogo } from './sections.js';
import { describeItem, itemTotal, typeLabel, buildOrderMessage } from './order.js';
import { readOrderCode, findCode, codeSupported } from './ordercode.js';

const root = $('[data-render="verify"]');
let site = null;
let input;
let result;

initThemeToggle($('#theme-toggle'));
boot();

async function boot() {
  try {
    site = await loadSiteData();
    site.productsById = new Map(site.products.map((p) => [p.id, p]));
  } catch (err) {
    root.replaceChildren(h('p', { class: 'notice notice--warn' }, icon('alert'), h('span', {}, err.message)));
    return;
  }
  syncThemeSettings(site.store.settings);
  setLogo(site.store);
  document.documentElement.classList.add('is-ready');
  render();
  window.addEventListener('hashchange', fromHash);
  fromHash();
}

function render() {
  input = h('textarea', { id: 'verify-code', class: 'input verify__input', rows: '3', spellcheck: 'false', autocomplete: 'off',
    placeholder: 'Cole aqui o código (EW-…) ou a mensagem inteira do cliente' });
  result = h('div', { class: 'verify__result', 'aria-live': 'polite' });
  const formEl = h('form', { class: 'verify__form', onsubmit: (e) => { e.preventDefault(); check(input.value); } },
    h('label', { class: 'field__label', for: 'verify-code' }, 'Código de verificação'),
    input,
    h('div', { class: 'stack-actions' },
      h('button', { class: 'btn btn--primary', type: 'submit' }, icon('check'), 'Conferir'),
      navigator.clipboard?.readText ? h('button', { class: 'btn btn--ghost', type: 'button', onclick: pasteAndCheck }, icon('copy'), 'Colar e conferir') : null));
  root.replaceChildren(
    h('p', { class: 'eyebrow' }, 'Uso da loja'),
    h('h1', { class: 'section__title' }, 'Conferir pedido'),
    h('p', { class: 'section__intro' }, 'Cole o código de verificação que veio no fim da mensagem do WhatsApp — ou leia o QR code mostrado pelo cliente. O site mostra o pedido e o valor calculado por ele, para você comparar com o que está escrito na mensagem.'),
    codeSupported() ? formEl : h('p', { class: 'notice notice--warn' }, icon('alert'), h('span', {}, 'Este navegador não permite a verificação. Abra a página em um navegador atualizado.')),
    result,
    h('div', { class: 'notice verify__tip' }, icon('info'), h('p', {},
      h('strong', {}, 'Como usar: '), 'o valor do pedido é o valor mostrado aqui. Se a mensagem tiver outro valor, ela foi alterada. ',
      'Pedido sem código ou com código inválido: não confie no valor escrito — confira pelo catálogo.')));
}

async function pasteAndCheck() {
  try {
    input.value = await navigator.clipboard.readText();
    check(input.value);
  } catch {
    toast('Não foi possível colar automaticamente. Cole no campo (Ctrl+V).', 'error');
    input.focus();
  }
}

function fromHash() {
  const code = findCode(decodeURIComponent(location.hash.slice(1)));
  if (!code || !input) return;
  input.value = code;
  check(code);
}

async function check(text) {
  result.replaceChildren(h('p', { class: 'loading' }, 'Conferindo…'));
  let order;
  try {
    order = await readOrderCode(text);
  } catch (err) {
    result.replaceChildren(h('div', { class: 'verify__status is-bad' }, icon('alert'),
      h('div', {}, h('p', { class: 'verify__status-title' }, 'Código não confere'), h('p', {}, err.message))));
    result.focus?.();
    return;
  }
  showOrder(order);
}

function showOrder(order) {
  const { store, productsById } = site;
  const cur = store.settings.currency;
  const missing = order.items.filter((it) => !productsById.has(it.productId));
  const totals = order.items.map((it) => itemTotal(it, productsById.get(it.productId)));
  const current = missing.length || totals.some((t) => t === null) ? null : totals.reduce((a, b) => a + b, 0);
  const pieces = order.items.reduce((n, it) => n + it.quantity * (it.type === 'pair' ? 2 : 1), 0);
  const when = order.createdAt.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  const same = order.total !== null && current !== null && Math.abs(order.total - current) < 0.005;

  const valueCard = order.total === null
    ? h('div', { class: 'verify__value' },
      h('p', { class: 'verify__value-label' }, 'Valor do pedido'),
      h('p', { class: 'verify__value-amount is-muted' }, 'Sem valor calculado'),
      h('p', { class: 'small muted' }, 'Os itens estavam “sob consulta” no site. O valor é combinado no atendimento — a mensagem não deveria trazer um total.'))
    : h('div', { class: 'verify__value' },
      h('p', { class: 'verify__value-label' }, 'Valor calculado pelo site no pedido'),
      h('p', { class: 'verify__value-amount' }, formatCurrency(order.total, cur)),
      h('p', { class: 'small' }, 'Compare com o “Valor estimado” escrito na mensagem do cliente.'),
      current === null
        ? h('p', { class: 'small muted' }, 'Não foi possível recalcular pelo catálogo atual (produto removido ou agora sob consulta).')
        : same
          ? h('p', { class: 'verify__ok small' }, icon('check'), `Confere com os preços atuais do catálogo (${formatCurrency(current, cur)}).`)
          : h('p', { class: 'verify__warn small' }, icon('alert'), `Pelos preços atuais do catálogo o valor seria ${formatCurrency(current, cur)}. Os preços mudaram desde o pedido ou o código não foi gerado por este site.`));

  result.replaceChildren(
    h('div', { class: 'verify__status is-ok' }, icon('check'),
      h('div', {}, h('p', { class: 'verify__status-title' }, 'Código válido'),
        h('p', {}, `Gerado pelo site em ${when}. ${order.items.length} ${order.items.length === 1 ? 'item' : 'itens'} · ${pieces} ${pieces === 1 ? 'peça' : 'peças'}${order.customerName ? ` · Cliente: ${order.customerName}` : ''}`))),
    valueCard,
    h('h2', { class: 'verify__subtitle' }, 'Itens do pedido'),
    h('ol', { class: 'verify__items' }, order.items.map((it, i) => {
      const product = productsById.get(it.productId);
      return h('li', { class: 'verify__item' },
        h('p', { class: 'verify__item-name' }, product?.name || 'Produto não encontrado no catálogo atual'),
        h('p', { class: 'small muted' }, `Código: ${it.productId} · ${typeLabel(it.type)} · Quantidade: ${it.quantity}`),
        h('dl', { class: 'cart-item__details' }, describeItem(it, product).filter((l) => l.label !== 'Tipo').map((l) => [h('dt', {}, l.label), h('dd', {}, l.value)])),
        totals[i] !== null ? h('p', { class: 'verify__item-value' }, `Valor pelos preços atuais: ${formatCurrency(totals[i], cur)}`) : null);
    })),
    h('div', { class: 'stack-actions' },
      h('button', { class: 'btn btn--ghost', type: 'button', onclick: async () => {
        const text = buildOrderMessage({ items: order.items, productsById, store, customerName: order.customerName });
        const ok = await copyText(text);
        toast(ok ? 'Pedido copiado em texto.' : 'Não foi possível copiar.', ok ? 'success' : 'error');
      } }, icon('copy'), 'Copiar pedido em texto'),
      h('button', { class: 'btn btn--ghost', type: 'button', onclick: () => { input.value = ''; result.replaceChildren(); history.replaceState(null, '', location.pathname + location.search); input.focus(); } }, 'Conferir outro')));
  result.scrollIntoView({ block: 'start', behavior: 'smooth' });
}
