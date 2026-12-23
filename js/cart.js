/* Carrinho de pedidos (lista de solicitações — NÃO é checkout financeiro).
   Cada configuração é uma linha independente: duas alianças iguais com
   numerações diferentes nunca são agrupadas. */
import { CONFIG, EXTRAS } from './config.js';
import { $, h, icon, img, storage, uid, toast, copyText, lockScroll, unlockScroll, trapFocus, formatCurrency, prefersReducedMotion } from './utils.js';
import { describeItem, cartTotals, itemTotal, buildOrderMessage, typeLabel } from './order.js';
import { openProduct, stepper } from './product.js';
import { openWhatsapp, isWhatsappDemo, whatsappNumber } from './whatsapp.js';
import { createOrderCode } from './ordercode.js';
import { qrSvg } from './qrcode.js';

let ctx;
let items = [];
let meta = { notes: '', name: '' };
let bar;
let drawer;
let panel;
let step = 'list'; // list | review | qr | sent
let orderCode = null; // código de verificação da versão atual do pedido
let lastFocus = null;

/* ------------------------------------------------------------ persistência */
function sanitize(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const it of raw) {
    if (!it || typeof it !== 'object' || typeof it.productId !== 'string') continue;
    const type = it.type === 'pair' ? 'pair' : 'unit';
    const pieces = Array.isArray(it.pieces) ? it.pieces.slice(0, type === 'pair' ? 2 : 1) : [];
    if (pieces.length !== (type === 'pair' ? 2 : 1)) continue;
    out.push({
      uid: typeof it.uid === 'string' ? it.uid : uid('c'),
      productId: it.productId,
      type,
      quantity: Math.min(CONFIG.maxQuantity, Math.max(1, Math.round(Number(it.quantity) || 1))),
      finish: typeof it.finish === 'string' ? it.finish : '',
      pieces: pieces.map((p) => ({
        size: typeof p?.size === 'string' ? p.size : '',
        width: typeof p?.width === 'string' ? p.width : '',
        engrave: !!p?.engrave,
        engraving: typeof p?.engraving === 'string' ? p.engraving.slice(0, 200) : '',
        extras: EXTRAS.map((x) => x.id).filter((id) => Array.isArray(p?.extras) && p.extras.includes(id)),
      })),
      engravingShared: !!it.engravingShared,
      delivery: it.delivery === 'pickup' || it.delivery === 'ship' ? it.delivery : '',
      notes: typeof it.notes === 'string' ? it.notes.slice(0, 1000) : '',
      snapshot: it.snapshot && typeof it.snapshot === 'object' ? { name: String(it.snapshot.name || ''), image: String(it.snapshot.image || '') } : {},
      createdAt: Number(it.createdAt) || Date.now(),
    });
  }
  return out;
}

function load() {
  const raw = storage.get(CONFIG.storage.cart, []);
  items = sanitize(raw?.items ?? raw);
  const m = storage.get(CONFIG.storage.cartMeta, {});
  meta = { notes: typeof m?.notes === 'string' ? m.notes : '', name: typeof m?.name === 'string' ? m.name : '' };
}

function persist() {
  orderCode = null; // pedido mudou: gera um código novo na próxima revisão
  const ok = storage.set(CONFIG.storage.cart, { version: 1, items });
  storage.set(CONFIG.storage.cartMeta, meta);
  if (!ok) console.warn('Carrinho mantido apenas nesta aba (armazenamento indisponível).');
  renderBar();
}

function save() {
  persist();
  if (!drawer.hidden) renderPanel();
}

/* Atualiza só os valores (mantém o foco no campo de quantidade) */
function refreshTotals() {
  const totals = cartTotals(items, ctx.productsById);
  const el = $('.drawer__total', panel);
  if (el) el.replaceWith(totalLine(totals));
  for (const item of items) {
    const priceEl = panel.querySelector(`[data-price-for="${item.uid}"]`);
    const t = itemTotal(item, ctx.productsById.get(item.productId));
    if (priceEl && t !== null) priceEl.textContent = formatCurrency(t, ctx.store.settings.currency);
  }
}

function totalLine(totals) {
  return h('p', { class: 'drawer__total' },
    h('span', {}, `${totals.count} ${totals.count === 1 ? 'item' : 'itens'} · ${totals.pieces} ${totals.pieces === 1 ? 'peça' : 'peças'}`),
    h('strong', {}, totals.total !== null ? `${formatCurrency(totals.total, ctx.store.settings.currency)} (estimado)` : 'Valor a confirmar'));
}

/* ------------------------------------------------------------ API */
export function initCart(context) {
  ctx = context;
  load();
  buildBar();
  buildDrawer();
  renderBar();
  // mantém abas abertas sincronizadas
  window.addEventListener('storage', (e) => {
    if (e.key === CONFIG.storage.cart || e.key === CONFIG.storage.cartMeta) {
      load();
      renderBar();
      if (!drawer.hidden) renderPanel();
    }
  });
}

export function addItem(item) {
  items.push({ ...item, uid: uid('c'), createdAt: Date.now() });
  save();
  bar.classList.remove('is-bumped');
  void bar.offsetWidth;
  bar.classList.add('is-bumped');
}

export function updateItem(id, item) {
  const i = items.findIndex((x) => x.uid === id);
  if (i >= 0) items[i] = { ...items[i], ...item, uid: id };
  save();
}

function removeItem(id) {
  const removed = items.find((x) => x.uid === id);
  items = items.filter((x) => x.uid !== id);
  save();
  toast(`Item removido${removed?.snapshot?.name ? `: ${removed.snapshot.name}` : ''}.`, 'info');
}

function clearCart() {
  if (!window.confirm('Esvaziar o pedido? Todos os itens serão removidos.')) return;
  items = [];
  meta.notes = '';
  save();
  step = 'list';
  renderPanel();
}

function itemStatus(item) {
  const p = ctx.productsById.get(item.productId);
  if (!p || !p.active) return 'missing';
  if (p.availability === 'unavailable') return 'unavailable';
  return 'ok';
}

/* ------------------------------------------------------------ barra fixa */
function buildBar() {
  bar = h('div', { class: 'cartbar', role: 'region', 'aria-label': 'Resumo do pedido' });
  document.body.append(bar);
}

function renderBar() {
  const totals = cartTotals(items, ctx.productsById);
  const summary = items.length === 0
    ? 'Seu pedido está vazio'
    : `${totals.count} ${totals.count === 1 ? 'item' : 'itens'} · ${totals.total !== null ? formatCurrency(totals.total, ctx.store.settings.currency) + ' (estimado)' : 'Orçamento via WhatsApp'}`;
  bar.replaceChildren(
    h('div', { class: 'cartbar__inner container' },
      h('button', { class: 'cartbar__summary', type: 'button', onclick: () => openCart(), 'aria-label': `Abrir pedido. ${summary}` },
        h('span', { class: 'cartbar__icon' }, icon('bag'), items.length ? h('span', { class: 'cartbar__count' }, String(totals.count)) : null),
        h('span', { class: 'cartbar__text' },
          h('strong', {}, items.length ? 'Seu pedido' : 'Pedido'),
          h('span', {}, summary))),
      h('button', { class: 'btn btn--primary cartbar__btn', type: 'button', onclick: () => openCart() }, items.length ? 'Ver pedido' : 'Abrir pedido')));
  bar.classList.toggle('is-empty', items.length === 0);
}

/* ------------------------------------------------------------ gaveta */
function buildDrawer() {
  drawer = h('div', { class: 'drawer', hidden: true });
  panel = h('div', { class: 'drawer__panel', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'cart-title', tabindex: '-1' });
  drawer.append(h('div', { class: 'drawer__backdrop', onclick: closeCart }), panel);
  drawer.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); closeCart(); }
    trapFocus(panel, e);
  });
  document.body.append(drawer);
}

export function openCart(startStep = 'list') {
  step = startStep;
  if (drawer.hidden) {
    lastFocus = document.activeElement;
    drawer.hidden = false;
    lockScroll();
    requestAnimationFrame(() => drawer.classList.add('is-open'));
  }
  renderPanel();
  requestAnimationFrame(() => panel.focus({ preventScroll: true }));
}

export function closeCart() {
  if (drawer.hidden) return;
  drawer.classList.remove('is-open');
  const done = () => { drawer.hidden = true; };
  if (prefersReducedMotion()) done(); else setTimeout(done, 240);
  unlockScroll();
  if (location.hash === '#pedido') history.replaceState(null, '', '#catalogo');
  if (lastFocus && document.contains(lastFocus)) lastFocus.focus({ preventScroll: true });
}

export function isCartOpen() {
  return drawer && !drawer.hidden;
}

function header(title, back) {
  return h('header', { class: 'drawer__header' },
    back ? h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Voltar', onclick: back }, icon('left')) : null,
    h('h2', { id: 'cart-title', class: 'drawer__title' }, title),
    h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Fechar pedido', onclick: closeCart }, icon('close')));
}

function paymentNotice(compact = false) {
  return h('div', { class: `notice ${compact ? 'notice--compact' : ''}`, role: 'note' },
    icon('info'),
    h('p', {}, compact
      ? h('span', {}, h('strong', {}, 'Nenhum pagamento é feito pelo site. '), 'Depois que você enviar o pedido pelo WhatsApp, a loja confirma o valor e combina com você o pagamento e a entrega.')
      : ctx.store.paymentNotice));
}

function renderPanel() {
  if (step === 'review') return renderReview();
  if (step === 'qr') return renderQr();
  if (step === 'sent') return renderSent();
  const totals = cartTotals(items, ctx.productsById);
  const scroll = h('div', { class: 'drawer__body' });
  if (!items.length) {
    scroll.append(h('div', { class: 'empty' },
      icon('bag', 'empty__icon'),
      h('p', { class: 'empty__title' }, 'Seu pedido está vazio'),
      h('p', {}, 'Explore o catálogo, personalize as peças e adicione ao pedido.'),
      h('a', { class: 'btn btn--primary', href: '#catalogo', onclick: closeCart }, 'Ver catálogo')));
  } else {
    scroll.append(h('ul', { class: 'cart-list' }, items.map(cartItem)));
    if (ctx.store.settings.askCustomerName) {
      scroll.append(h('div', { class: 'field' },
        h('label', { class: 'field__label', for: 'cart-name' }, 'Seu nome ', h('span', { class: 'optional' }, '(opcional)')),
        h('input', { id: 'cart-name', class: 'input', type: 'text', maxlength: '80', autocomplete: 'name', value: meta.name, oninput: (e) => { meta.name = e.target.value; storage.set(CONFIG.storage.cartMeta, meta); } })));
    }
    scroll.append(h('div', { class: 'field' },
      h('label', { class: 'field__label', for: 'cart-notes' }, 'Observações gerais do pedido ', h('span', { class: 'optional' }, '(opcional)')),
      h('textarea', { id: 'cart-notes', class: 'input', rows: '3', maxlength: '1000', placeholder: 'Ex.: data do casamento, prazo desejado, dúvidas...', oninput: (e) => { meta.notes = e.target.value; storage.set(CONFIG.storage.cartMeta, meta); } }, meta.notes)),
    h('button', { class: 'link-btn link-btn--danger', type: 'button', onclick: clearCart }, icon('trash'), 'Esvaziar pedido'));
  }
  const footer = h('footer', { class: 'drawer__footer' },
    paymentNotice(true),
    items.length ? totalLine(totals) : null,
    h('div', { class: 'drawer__actions' },
      h('button', { class: 'btn btn--ghost', type: 'button', onclick: closeCart }, 'Continuar escolhendo'),
      items.length ? h('button', { class: 'btn btn--primary', type: 'button', onclick: goToReview }, 'Revisar pedido', icon('right')) : null));
  panel.replaceChildren(header('Seu pedido'), scroll, footer);
}

function cartItem(item) {
  const product = ctx.productsById.get(item.productId);
  const status = itemStatus(item);
  const name = product?.name || item.snapshot?.name || item.productId;
  const image = product?.images[0] || (item.snapshot?.image ? { src: item.snapshot.image, alt: name } : null);
  const total = itemTotal(item, product);
  const lines = describeItem(item, product);
  return h('li', { class: `cart-item ${status !== 'ok' ? 'is-unavailable' : ''}` },
    h('div', { class: 'cart-item__media' }, img(image ? { ...image, width: 160, height: 160 } : null, { cls: 'cart-item__img' })),
    h('div', { class: 'cart-item__body' },
      h('p', { class: 'cart-item__name' }, name),
      h('p', { class: 'cart-item__code' }, `Código: ${item.productId} · ${typeLabel(item.type)}`),
      status !== 'ok' ? h('p', { class: 'cart-item__warn' }, icon('alert'), status === 'missing' ? 'Este produto não está mais no catálogo. Remova-o para continuar.' : 'Produto indisponível no momento. Remova-o para continuar.') : null,
      h('dl', { class: 'cart-item__details' }, lines.filter((l) => l.label !== 'Tipo').map((l) => [h('dt', {}, l.label), h('dd', {}, l.value)])),
      total !== null ? h('p', { class: 'cart-item__price', 'data-price-for': item.uid }, formatCurrency(total, ctx.store.settings.currency)) : null,
      h('div', { class: 'cart-item__actions' },
        h('div', { class: 'cart-item__qty' },
          h('span', { class: 'sr-only' }, 'Quantidade'),
          stepper(`qty-${item.uid}`, item.quantity, (v) => { item.quantity = v; persist(); refreshTotals(); }, { label: `Quantidade de ${name}` })),
        status === 'ok' ? h('button', { class: 'link-btn', type: 'button', onclick: () => editItem(item) }, icon('edit'), 'Editar') : null,
        h('button', { class: 'link-btn link-btn--danger', type: 'button', onclick: () => removeItem(item.uid), 'aria-label': `Remover ${name}` }, icon('trash'), 'Remover'))));
}

function editItem(item) {
  closeCart();
  setTimeout(() => openProduct(item.productId, { editItem: item }), prefersReducedMotion() ? 0 : 120);
}

/* ------------------------------------------------------------ revisão e envio */
function validateCart() {
  if (!items.length) return 'Seu pedido está vazio.';
  if (items.some((it) => itemStatus(it) !== 'ok')) return 'Há itens indisponíveis no pedido. Remova-os antes de continuar.';
  for (const it of items) {
    const p = ctx.productsById.get(it.productId);
    if (it.pieces.some((pc) => !pc.size)) return `Falta a numeração em “${p.name}”. Use “Editar” para completar.`;
    if (p.options.widths.length && it.pieces.some((pc) => !p.options.widths.some((w) => w.width === pc.width))) return `Falta a largura em “${p.name}”. Use “Editar” para completar.`;
    if (p.options.delivery.length && !p.options.delivery.some((d) => d.id === it.delivery)) return `Falta escolher a entrega em “${p.name}”. Use “Editar” para completar.`;
    if (p.options.finishes.length && !it.finish) return `Falta o acabamento em “${p.name}”. Use “Editar” para completar.`;
  }
  return null;
}

async function goToReview() {
  const error = validateCart();
  if (error) { toast(error, 'error', 5000); return; }
  orderCode = null; // nome do cliente pode ter mudado
  await ensureCode();
  step = 'review';
  renderPanel();
  panel.focus({ preventScroll: true });
}

/* Endereço da página de conferência (funciona em subpasta do GitHub Pages) */
function verifyUrl(code = '') {
  const base = `${location.origin}${location.pathname.replace(/[^/]*$/, '')}${CONFIG.verifyPage}`;
  return code ? `${base}#${code}` : base;
}

async function ensureCode() {
  if (orderCode !== null) return orderCode;
  try {
    orderCode = await createOrderCode(items, cartTotals(items, ctx.productsById).total, meta.name);
  } catch (err) {
    console.warn('Não foi possível gerar o código de verificação.', err);
    orderCode = '';
  }
  return orderCode;
}

function currentMessage() {
  return buildOrderMessage({ items, productsById: ctx.productsById, store: ctx.store, generalNotes: meta.notes, customerName: meta.name,
    verifyCode: orderCode || '' });
}

function renderReview() {
  if (orderCode === null) { ensureCode().then(() => { if (step === 'review') renderReview(); }); }
  const message = currentMessage();
  const demo = isWhatsappDemo(ctx.store);
  const long = message.length > CONFIG.whatsappSafeLength;
  const body = h('div', { class: 'drawer__body' },
    paymentNotice(false),
    h('p', { class: 'review__lead' }, 'Confira abaixo a mensagem que será enviada. Ao clicar em “Enviar pelo WhatsApp”, o aplicativo abrirá com o texto pronto — basta confirmar o envio por lá.'),
    demo ? h('p', { class: 'notice notice--warn' }, icon('alert'), h('span', {}, h('strong', {}, 'Modo demonstração: '), 'o número da empresa ainda não foi configurado. O WhatsApp pedirá para você escolher o contato.')) : null,
    demo ? null : h('p', { class: 'review__to' }, icon('whatsapp'), h('span', {}, 'Será enviado para ', h('strong', {}, `${ctx.store.company.name} — ${ctx.store.contact.whatsappDisplay || `+${whatsappNumber(ctx.store)}`}`))),
    long ? h('p', { class: 'notice notice--warn' }, icon('alert'), h('span', {}, 'Seu pedido é extenso. Se a mensagem chegar incompleta, use “Copiar mensagem” e cole no WhatsApp.')) : null,
    h('pre', { class: 'review__message', tabindex: '0', 'aria-label': 'Prévia da mensagem' }, message));
  const footer = h('footer', { class: 'drawer__footer' },
    h('div', { class: 'drawer__actions drawer__actions--stack' },
      h('button', { class: 'btn btn--primary btn--block', type: 'button', onclick: send }, icon('whatsapp'), 'Enviar pelo WhatsApp'),
      h('button', { class: 'btn btn--ghost btn--block', type: 'button', onclick: copyMessage }, icon('copy'), 'Copiar mensagem'),
      orderCode ? h('button', { class: 'btn btn--ghost btn--block', type: 'button', onclick: () => { step = 'qr'; renderPanel(); panel.focus({ preventScroll: true }); } }, icon('grid'), 'Está na loja? Mostrar QR code') : null,
      h('button', { class: 'link-btn', type: 'button', onclick: () => { step = 'list'; renderPanel(); } }, icon('left'), 'Voltar e editar')));
  panel.replaceChildren(header('Revisar pedido', () => { step = 'list'; renderPanel(); }), body, footer);
}

/* QR code para mostrar ao atendente na loja (sem precisar de WhatsApp).
   Ao ler, o celular do atendente abre a página de conferência com o pedido
   por escrito e o valor verificado. */
function renderQr() {
  if (!orderCode) { step = 'review'; return renderReview(); }
  let qr;
  try {
    qr = qrSvg(verifyUrl(orderCode), { label: 'QR code do pedido' });
  } catch {
    qr = h('p', { class: 'notice notice--warn' }, icon('alert'), h('span', {}, 'O pedido é grande demais para um QR code. Use “Copiar mensagem”.'));
  }
  const body = h('div', { class: 'drawer__body' },
    h('p', { class: 'review__lead' }, 'Mostre este código ao atendente. Ao ler com a câmera do celular, ele vê o pedido completo por escrito e o valor conferido pelo site.'),
    h('div', { class: 'qrbox' }, qr),
    h('p', { class: 'muted center small' }, 'Se não der para ler, o atendente pode abrir ', h('strong', {}, verifyUrl().replace(/^https?:\/\//, '')), ' e digitar o código abaixo.'),
    h('p', { class: 'qrbox__code' }, orderCode));
  const footer = h('footer', { class: 'drawer__footer' },
    h('div', { class: 'drawer__actions' },
      h('button', { class: 'btn btn--ghost', type: 'button', onclick: () => { step = 'review'; renderPanel(); } }, icon('left'), 'Voltar'),
      h('button', { class: 'btn btn--ghost', type: 'button', onclick: closeCart }, 'Fechar')));
  panel.replaceChildren(header('QR code do pedido', () => { step = 'review'; renderPanel(); }), body, footer);
}

function send() {
  const error = validateCart();
  if (error) { toast(error, 'error', 5000); step = 'list'; renderPanel(); return; }
  openWhatsapp(ctx.store, currentMessage());
  step = 'sent';
  renderPanel();
}

async function copyMessage() {
  const ok = await copyText(currentMessage());
  toast(ok ? 'Mensagem copiada. Cole no WhatsApp da empresa.' : 'Não foi possível copiar automaticamente. Selecione o texto e copie manualmente.', ok ? 'success' : 'error', 5000);
  if (!ok) {
    const pre = $('.review__message', panel);
    if (pre) {
      const range = document.createRange();
      range.selectNodeContents(pre);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    }
  }
}

function renderSent() {
  const body = h('div', { class: 'drawer__body' },
    h('div', { class: 'empty' },
      icon('whatsapp', 'empty__icon'),
      h('p', { class: 'empty__title' }, 'Estamos abrindo o WhatsApp'),
      h('p', {}, 'Confirme o envio da mensagem dentro do WhatsApp. Seu pedido só chega à empresa depois que você enviar por lá.'),
      h('p', {}, 'Se o WhatsApp não abriu, copie a mensagem e cole na conversa.'),
      h('div', { class: 'stack-actions' },
        h('button', { class: 'btn btn--primary', type: 'button', onclick: () => openWhatsapp(ctx.store, currentMessage()) }, icon('whatsapp'), 'Abrir WhatsApp novamente'),
        h('button', { class: 'btn btn--ghost', type: 'button', onclick: copyMessage }, icon('copy'), 'Copiar mensagem'))),
    h('p', { class: 'muted center' }, 'Seu pedido continua salvo neste navegador para você revisar quando quiser.'));
  const footer = h('footer', { class: 'drawer__footer' },
    h('div', { class: 'drawer__actions' },
      h('button', { class: 'btn btn--ghost', type: 'button', onclick: () => { step = 'list'; renderPanel(); } }, 'Ver pedido'),
      h('button', { class: 'btn btn--ghost', type: 'button', onclick: closeCart }, 'Voltar ao site')));
  panel.replaceChildren(header('Pedido pronto'), body, footer);
}
