/* Detalhes do produto: modal com galeria, visualização ampliada (lightbox)
   e configurador de personalização. */
import { CONFIG } from './config.js';
import { $, $$, h, icon, img, assetUrl, lockScroll, unlockScroll, trapFocus, focusFirst, toast, copyText, clone, prefersReducedMotion, formatCurrency } from './utils.js';
import { AVAILABILITY_LABEL, UNKNOWN_SIZE, priceDisplay, sizeLabel, addLabel, itemUnitPrice, isPriced, hasExtra } from './order.js';
import { addItem, updateItem, openCart } from './cart.js';
import { whatsappLink } from './whatsapp.js';

let ctx;
let modal;
let dialog;
let current = null; // { product, editItem, openedByClick }
let lastFocus = null;
let pendingFocusConfig = false;
let pendingClickOpen = false;

export function initProduct(context) {
  ctx = context;
  modal = h('div', { class: 'modal', id: 'product-modal', hidden: true });
  const backdrop = h('div', { class: 'modal__backdrop', onclick: () => closeProduct() });
  dialog = h('div', { class: 'modal__dialog modal__dialog--product', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'product-title', tabindex: '-1' });
  modal.append(backdrop, dialog);
  modal.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !lightboxOpen()) { e.stopPropagation(); closeProduct(); }
    trapFocus(dialog, e);
  });
  document.body.append(modal);
}

export const productHash = (id) => `#${CONFIG.productHashPrefix}${id}`;

/** Chamado pelos botões do catálogo: muda a hash (link compartilhável). */
export function navigateToProduct(id, { configure = false } = {}) {
  pendingFocusConfig = configure;
  pendingClickOpen = true;
  lastFocus = document.activeElement;
  if (location.hash === productHash(id)) openProduct(id, { viaRoute: true });
  else location.hash = productHash(id);
}

export function isProductOpen() {
  return !!current;
}
export function currentProductId() {
  return current?.product.id || null;
}

export function openProduct(id, { viaRoute = false, editItem = null } = {}) {
  const product = ctx.productsById.get(id);
  if (!product || !product.active) {
    pendingClickOpen = false;
    return false;
  }
  if (!lastFocus) lastFocus = document.activeElement;
  const openedByClick = viaRoute ? pendingClickOpen : false;
  const focusConfig = pendingFocusConfig || !!editItem;
  pendingClickOpen = false;
  pendingFocusConfig = false;
  const wasOpen = !!current;
  current = { product, editItem, openedByClick, viaRoute };
  render(product, editItem);
  if (!wasOpen) {
    modal.hidden = false;
    lockScroll();
    requestAnimationFrame(() => modal.classList.add('is-open'));
  }
  const body = $('.product__scroll', dialog);
  if (focusConfig) {
    requestAnimationFrame(() => {
      const form = $('.configurator', dialog);
      if (form && window.matchMedia('(max-width: 899px)').matches) body.scrollTop = form.offsetTop - 12;
      $('input, select, button', form)?.focus({ preventScroll: true });
    });
  } else {
    body.scrollTop = 0;
    requestAnimationFrame(() => dialog.focus({ preventScroll: true }));
  }
  document.title = `${product.name} — ${ctx.store.company.name}`;
  return true;
}

/** Fecha o modal. Se ele foi aberto por um clique no site, volta no histórico
 *  (o botão "voltar" do celular continua funcionando como esperado). */
export function closeProduct({ fromRoute = false } = {}) {
  if (!current) return;
  const state = current;
  if (!fromRoute && state.viaRoute && location.hash.startsWith(`#${CONFIG.productHashPrefix}`)) {
    if (state.openedByClick) { history.back(); return; }
    history.replaceState(null, '', '#catalogo');
  }
  current = null;
  modal.classList.remove('is-open');
  const done = () => {
    modal.hidden = true;
    dialog.replaceChildren();
  };
  if (prefersReducedMotion()) done(); else setTimeout(done, 220);
  unlockScroll();
  document.title = ctx.store.seo.title || ctx.store.company.name;
  const target = lastFocus;
  lastFocus = null;
  if (target && document.contains(target)) target.focus({ preventScroll: true });
}

/* ---------------------------------------------------------------- render */
function render(product, editItem) {
  const { store } = ctx;
  const category = ctx.categoriesById.get(product.category);
  const price = priceDisplay(product, store.settings);

  const closeBtn = h('button', { class: 'icon-btn modal__close', type: 'button', 'aria-label': 'Fechar detalhes do produto', onclick: () => closeProduct() }, icon('close'));

  const info = h('div', { class: 'product__info' },
    h('p', { class: 'eyebrow' }, category?.name || 'Produto', product.demo ? h('span', { class: 'badge badge--demo' }, 'Demonstração') : null),
    h('h2', { class: 'product__title', id: 'product-title' }, product.name),
    h('div', { class: 'product__meta' },
      h('span', { class: `badge badge--${product.availability}` }, AVAILABILITY_LABEL[product.availability]),
      h('span', { class: 'product__code' }, `Código: ${product.id}`)),
    h('p', { class: `product__price ${price.value ? 'has-value' : ''}` }, price.text),
    product.description ? h('div', { class: 'product__desc' }, ...product.description.split(/\n+/).map((p) => h('p', {}, p))) : null,
    product.highlights.length ? h('ul', { class: 'highlights' }, product.highlights.map((t) => h('li', {}, icon('sparkle'), t))) : null,
    product.specs.length ? h('dl', { class: 'specs' }, product.specs.map((s) => [h('dt', {}, s.label), h('dd', {}, s.value)])) : null,
    optionsSummary(product),
    product.additionalInfo ? h('p', { class: 'product__additional' }, icon('info'), h('span', {}, product.additionalInfo)) : null,
    h('div', { class: 'product__share' },
      h('a', { class: 'btn btn--ghost btn--sm', href: whatsappLink(store, `Olá! Tenho uma dúvida sobre o produto "${product.name}" (código ${product.id}).`), target: '_blank', rel: 'noopener' }, icon('whatsapp'), 'Tirar dúvidas'),
      h('button', { class: 'btn btn--ghost btn--sm', type: 'button', onclick: () => shareProduct(product) }, icon('copy'), 'Copiar link do produto')),
    configurator(product, editItem));

  dialog.replaceChildren(
    closeBtn,
    h('div', { class: 'product__scroll' },
      h('div', { class: 'product' }, gallery(product), info)));
}

function optionsSummary(product) {
  const o = product.options;
  const items = [];
  items.push(h('li', {}, h('strong', {}, 'Pedido: '), [o.allowUnit && 'unidade', o.allowPair && 'par de alianças'].filter(Boolean).join(' ou ')));
  const st = ctx.store.settings;
  if (o.sizes.length) {
    const big = o.sizes.filter((s) => s.add > 0);
    const extra = big.length && isPriced(product) ? ` (aros ${big[0].size}+ com acréscimo)` : '';
    items.push(h('li', {}, h('strong', {}, 'Numeração: '), `aros ${o.sizes[0].size} a ${o.sizes[o.sizes.length - 1].size}${extra}`));
  }
  const perTxt = (mode) => (o.allowPair ? (mode === 'pair' ? ' por par' : ' por aliança') : '');
  if (o.widths.length) items.push(h('li', {}, h('strong', {}, 'Largura: '), o.widths.length === 1 ? `${o.widths[0].width} mm` : `${o.widths.map((w) => w.width).join(', ')} mm`));
  if (o.finishes.length) items.push(h('li', {}, h('strong', {}, 'Acabamentos: '), o.finishes.map((f) => f.label + (addLabel(f.add, product, st) ? ` (${addLabel(f.add, product, st)}${perTxt(f.per)})` : '')).join(', ')));
  const engPrice = addLabel(o.engraving.price, product, st);
  items.push(h('li', {}, h('strong', {}, 'Gravação: '), o.engraving.enabled ? `disponível (até ${o.engraving.maxLength} caracteres${o.allowPair && o.engraving.perPiece ? ', individual por peça' : ''}${engPrice ? `; ${engPrice}${perTxt(o.engraving.pricePer)}` : ''})` : 'não disponível'));
  o.extras.forEach((x) => {
    const price = addLabel(x.price, product, st);
    items.push(h('li', {}, h('strong', {}, `${x.label}: `), `opcional${price ? ` (${price}${perTxt(x.pricePer)})` : ''}`));
  });
  return h('div', { class: 'options-summary' }, h('h3', {}, 'Opções deste produto'), h('ul', {}, items));
}

async function shareProduct(product) {
  const url = `${location.origin}${location.pathname}${productHash(product.id)}`;
  if (navigator.share && window.matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ title: product.name, url }); return; } catch { /* cancelado */ }
  }
  const ok = await copyText(url);
  toast(ok ? 'Link do produto copiado.' : 'Não foi possível copiar. Link: ' + url, ok ? 'success' : 'info', 5000);
}

/* ---------------------------------------------------------------- galeria
   Itens da galeria: fotos (product.images) seguidas dos vídeos (product.videos).
   - vídeo curto ("file"): toca sozinho, sem som e em loop quando aparece na tela;
   - YouTube/Vimeo ("youtube"): capa com ▶; o player só carrega ao abrir. */
export function galleryItems(product) {
  return [
    ...product.images.map((image) => ({ ...image, kind: 'image' })),
    ...(product.videos || []).map((v) => (v.type === 'file'
      ? { kind: 'video', src: v.src, poster: v.poster, title: v.title, width: v.width, height: v.height }
      : { kind: 'embed', embed: v.embed, url: v.url, thumb: v.thumb, title: v.title, provider: v.provider, vertical: v.vertical })),
  ];
}

const itemLabel = (it) => (it.kind === 'image' ? 'foto' : 'vídeo');

function videoThumb(it, cls) {
  if (it.kind === 'video') {
    return it.poster?.src
      ? img({ ...it.poster, alt: '' }, { cls })
      : Object.assign(h('video', { class: cls, src: `${assetUrl(it.src)}#t=0.5`, muted: true, playsinline: true, preload: 'metadata', 'aria-hidden': 'true' }), { muted: true });
  }
  // a capa "hqdefault" do YouTube vem com faixas pretas (4:3): o recorte esconde as faixas
  return it.thumb ? img({ src: it.thumb, alt: '' }, { cls: `${cls} ${it.vertical ? '' : 'is-letterboxed'}` }) : h('div', { class: `img-placeholder ${cls}` }, icon('video'));
}

function slideContent(it, i) {
  if (it.kind === 'image') return [img(it, { cls: 'gallery__img', eager: i === 0 }), h('span', { class: 'gallery__zoom' }, icon('zoom'))];
  if (it.kind === 'video') {
    const v = h('video', {
      class: 'gallery__img gallery__video', src: assetUrl(it.src), poster: it.poster?.src ? assetUrl(it.poster.src) : null,
      muted: true, loop: true, playsinline: true, preload: 'none', 'aria-hidden': 'true', disablepictureinpicture: true,
    });
    v.muted = true; // garante o autoplay no iOS
    return [v, h('span', { class: 'gallery__zoom' }, icon('play'))];
  }
  return [
    videoThumb(it, 'gallery__img'),
    h('span', { class: 'gallery__playbig' }, icon('play')),
  ];
}

function gallery(product) {
  const items = galleryItems(product);
  const wrap = h('div', { class: 'gallery' });
  if (!items.length) {
    wrap.append(h('div', { class: 'gallery__main' }, img(null, { cls: 'gallery__img' })));
    return wrap;
  }
  const many = items.length > 1;
  const reduce = prefersReducedMotion();
  const track = h('div', { class: 'gallery__track', tabindex: '0', 'aria-label': 'Fotos e vídeos do produto. Use as setas para navegar.' });
  items.forEach((it, i) => {
    const verb = it.kind === 'image' ? 'Ampliar' : 'Assistir';
    track.append(h('button', { class: `gallery__slide gallery__slide--${it.kind}`, type: 'button', 'aria-label': `${verb} ${itemLabel(it)} ${i + 1} de ${items.length}${it.title ? `: ${it.title}` : ''}`, onclick: () => openLightbox(items, i) },
      ...slideContent(it, i)));
  });

  // vídeos curtos: tocam só enquanto estão visíveis (economiza dados e bateria)
  const videos = [...track.querySelectorAll('video.gallery__video')];
  if (videos.length && !reduce && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (!e.target.isConnected) { io.unobserve(e.target); return; }
        if (e.isIntersecting && !lightboxOpen()) e.target.play().catch(() => {});
        else e.target.pause();
      });
    }, { threshold: 0.6 });
    videos.forEach((v) => io.observe(v));
  }

  const credit = h('p', { class: 'gallery__credit' });
  const thumbs = h('div', { class: 'gallery__thumbs', role: 'tablist', 'aria-label': 'Miniaturas' });
  const dots = h('div', { class: 'gallery__dots', 'aria-hidden': 'true' });
  let active = 0;
  const setActive = (i) => {
    active = i;
    $$('.gallery__thumb', thumbs).forEach((t, k) => t.setAttribute('aria-selected', String(k === i)));
    $$('span', dots).forEach((d, k) => d.classList.toggle('is-active', k === i));
    const it = items[i];
    credit.textContent = (it?.kind === 'image' ? it.credit : it?.title) || '';
  };
  const goTo = (i) => {
    const n = (i + items.length) % items.length;
    track.scrollTo({ left: track.clientWidth * n, behavior: reduce ? 'auto' : 'smooth' });
    setActive(n);
  };
  if (many) {
    items.forEach((it, i) => {
      thumbs.append(h('button', { class: `gallery__thumb ${it.kind !== 'image' ? 'gallery__thumb--video' : ''}`, type: 'button', role: 'tab', 'aria-label': `${it.kind === 'image' ? 'Foto' : 'Vídeo'} ${i + 1}`, onclick: () => goTo(i) },
        it.kind === 'image' ? img(it, { cls: 'gallery__thumb-img' }) : videoThumb(it, 'gallery__thumb-img'),
        it.kind !== 'image' ? h('span', { class: 'gallery__thumb-play', 'aria-hidden': 'true' }, icon('play')) : null));
      dots.append(h('span', { class: it.kind !== 'image' ? 'is-video' : null }));
    });
  }
  track.addEventListener('scroll', () => {
    const i = Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
    if (i !== active) setActive(i);
  }, { passive: true });
  track.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') { goTo(active + 1); e.preventDefault(); }
    if (e.key === 'ArrowLeft') { goTo(active - 1); e.preventDefault(); }
  });
  const main = h('div', { class: 'gallery__main' }, track);
  if (many) {
    main.append(
      h('button', { class: 'icon-btn gallery__nav gallery__nav--prev', type: 'button', 'aria-label': 'Anterior', onclick: () => goTo(active - 1) }, icon('left')),
      h('button', { class: 'icon-btn gallery__nav gallery__nav--next', type: 'button', 'aria-label': 'Próximo', onclick: () => goTo(active + 1) }, icon('right')),
      dots);
  }
  wrap.append(main, thumbs, credit);
  setActive(0);
  return wrap;
}

/* ---------------------------------------------------------------- lightbox
   Aceita fotos ({ src, alt }) e itens de vídeo da galeria ({ kind: 'video' | 'embed' }). */
let lb;
function lightboxOpen() {
  return lb && !lb.root.hidden;
}

function lightboxMedia(it) {
  if (it.kind === 'video') {
    const v = h('video', {
      class: 'lightbox__img lightbox__video', src: assetUrl(it.src), poster: it.poster?.src ? assetUrl(it.poster.src) : null,
      controls: true, loop: true, playsinline: true, preload: 'auto', 'aria-label': it.title || 'Vídeo do produto',
    });
    // tenta com som (o clique do visitante permite); se o navegador bloquear, toca sem som
    requestAnimationFrame(() => v.play().catch(() => { v.muted = true; v.play().catch(() => {}); }));
    return v;
  }
  if (it.kind === 'embed') {
    return h('div', { class: `lightbox__embed ${it.vertical ? 'lightbox__embed--vertical' : ''}` },
      h('iframe', {
        src: it.embed, title: it.title || 'Vídeo do produto', allowfullscreen: true,
        allow: 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen',
        referrerpolicy: 'strict-origin-when-cross-origin',
      }));
  }
  return img(it, { cls: 'lightbox__img', eager: true });
}

export function openLightbox(images, start = 0, { caption = null } = {}) {
  if (!images.length) return;
  if (!lb) {
    const root = h('div', { class: 'lightbox', hidden: true, role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Visualização ampliada' });
    const figure = h('figure', { class: 'lightbox__figure' });
    const counter = h('p', { class: 'lightbox__counter', 'aria-live': 'polite' });
    const prev = h('button', { class: 'icon-btn lightbox__nav lightbox__nav--prev', type: 'button', 'aria-label': 'Anterior' }, icon('left'));
    const next = h('button', { class: 'icon-btn lightbox__nav lightbox__nav--next', type: 'button', 'aria-label': 'Próximo' }, icon('right'));
    const close = h('button', { class: 'icon-btn lightbox__close', type: 'button', 'aria-label': 'Fechar visualização ampliada' }, icon('close'));
    root.append(figure, counter, prev, next, close);
    document.body.append(root);
    lb = { root, figure, counter, prev, next, close, images: [], index: 0, caption: null, lastFocus: null };
    const show = (i) => {
      lb.index = (i + lb.images.length) % lb.images.length;
      const item = lb.images[lb.index];
      const cap = lb.caption ? lb.caption(lb.index) : (item.kind && item.kind !== 'image' ? item.title : (item.credit || item.alt)) || '';
      lb.figure.replaceChildren(lightboxMedia(item), cap ? h('figcaption', {}, cap) : '');
      lb.counter.textContent = lb.images.length > 1 ? `${lb.index + 1} / ${lb.images.length}` : '';
      lb.prev.hidden = lb.next.hidden = lb.images.length < 2;
    };
    lb.show = show;
    prev.addEventListener('click', () => show(lb.index - 1));
    next.addEventListener('click', () => show(lb.index + 1));
    close.addEventListener('click', closeLightbox);
    root.addEventListener('click', (e) => { if (e.target === root || e.target === figure) closeLightbox(); });
    root.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); closeLightbox(); }
      else if (e.key === 'ArrowRight' && e.target.tagName !== 'VIDEO') show(lb.index + 1);
      else if (e.key === 'ArrowLeft' && e.target.tagName !== 'VIDEO') show(lb.index - 1);
      trapFocus(root, e);
    });
    // gesto de arrastar (celular) — ignorado sobre os controles do vídeo
    let startX = null;
    root.addEventListener('pointerdown', (e) => { startX = e.target.closest('video, iframe') ? null : e.clientX; });
    root.addEventListener('pointerup', (e) => {
      if (startX === null) return;
      const dx = e.clientX - startX;
      startX = null;
      if (Math.abs(dx) > 50 && lb.images.length > 1) show(lb.index + (dx < 0 ? 1 : -1));
    });
  }
  lb.images = images;
  lb.caption = caption;
  lb.lastFocus = document.activeElement;
  lb.root.hidden = false;
  lockScroll();
  // pausa os vídeos da galeria e lembra quais estavam tocando, para retomar ao fechar
  lb.resume = [...document.querySelectorAll('video.gallery__video')].filter((v) => !v.paused);
  lb.resume.forEach((v) => v.pause());
  lb.show(start);
  requestAnimationFrame(() => { lb.root.classList.add('is-open'); lb.close.focus(); });
}
function closeLightbox() {
  if (!lightboxOpen()) return;
  lb.root.classList.remove('is-open');
  lb.root.hidden = true;
  lb.figure.replaceChildren(); // para vídeo/YouTube que estiver tocando
  (lb.resume || []).forEach((v) => { if (v.isConnected) v.play().catch(() => {}); });
  lb.resume = [];
  unlockScroll();
  lb.lastFocus?.focus({ preventScroll: true });
}

/* ---------------------------------------------------------------- configurador */
function emptyPiece(product) {
  const w = product?.options.widths || [];
  return { size: '', width: w.length === 1 ? w[0].width : '', engrave: false, engraving: '', extras: [] };
}

function initialState(product, editItem) {
  const o = product.options;
  if (editItem) {
    const s = clone(editItem);
    s.pieces = s.pieces.map((p) => ({ ...emptyPiece(product), ...p }));
    s.sharedEngrave = !!s.pieces[0]?.engrave;
    s.sharedEngraving = s.pieces[0]?.engraving || '';
    return s;
  }
  const type = o.allowUnit ? 'unit' : 'pair';
  return {
    type,
    quantity: 1,
    finish: o.finishes.length === 1 ? o.finishes[0].id : '',
    delivery: o.delivery.length === 1 ? o.delivery[0].id : '',
    pieces: type === 'pair' ? [emptyPiece(product), emptyPiece(product)] : [emptyPiece(product)],
    sharedEngrave: false,
    sharedEngraving: '',
    notes: '',
  };
}

function configurator(product, editItem) {
  const o = product.options;
  const state = initialState(product, editItem);
  const unavailable = product.availability === 'unavailable';
  const form = h('form', { class: 'configurator', novalidate: true, 'aria-labelledby': 'config-title' });
  const errorBox = h('div', { class: 'form-errors', role: 'alert', hidden: true });
  const perPiece = () => o.engraving.enabled && o.engraving.perPiece && state.type === 'pair';
  const st = ctx.store.settings;
  const plus = (v, mode) => addLabel(v, product, st, mode, state.type);
  const priceEl = h('p', { class: 'configurator__price', 'aria-live': 'polite' });

  /* Valor estimado do item conforme as escolhas (só para produtos com preço) */
  const updatePrice = () => {
    if (!isPriced(product)) { priceEl.hidden = true; return; }
    const pieces = currentPieces();
    const unit = itemUnitPrice({ type: state.type, finish: state.finish, pieces }, product);
    const incomplete = (o.finishes.length && !state.finish) || pieces.some((pc) => !pc.size || (o.widths.length && !pc.width));
    priceEl.hidden = false;
    priceEl.replaceChildren(...[
      h('span', { class: 'configurator__price-label' }, incomplete ? 'Valor estimado (complete as opções)' : 'Valor estimado deste item'),
      h('strong', {}, unit === null ? 'A confirmar' : formatCurrency(unit * state.quantity, st.currency)),
      state.quantity > 1 && unit !== null ? h('span', { class: 'small muted' }, ` (${state.quantity} × ${formatCurrency(unit, st.currency)})`) : null].filter(Boolean));
  };

  const draw = () => {
    const parts = [];
    parts.push(h('h3', { class: 'configurator__title', id: 'config-title' }, editItem ? 'Editar personalização' : 'Personalize sua peça'));

    // Tipo de pedido
    if (o.allowUnit && o.allowPair) {
      parts.push(h('fieldset', { class: 'field' },
        h('legend', { class: 'field__label' }, 'Tipo de pedido ', h('span', { class: 'req' }, '*')),
        h('div', { class: 'segmented' },
          ['unit', 'pair'].map((t) => h('label', { class: 'segmented__opt' },
            h('input', { type: 'radio', name: 'type', value: t, checked: state.type === t, onchange: () => setType(t) }),
            h('span', {}, t === 'unit' ? 'Uma unidade' : 'Par de alianças'))))));
    } else {
      parts.push(h('p', { class: 'field__static' }, h('strong', {}, 'Tipo de pedido: '), o.allowPair ? 'Par de alianças' : 'Uma unidade'));
    }

    // Acabamento
    if (o.finishes.length) {
      parts.push(h('fieldset', { class: 'field', 'data-field': 'finish' },
        h('legend', { class: 'field__label' }, 'Acabamento ', h('span', { class: 'req' }, '*')),
        h('div', { class: 'chips' },
          o.finishes.map((f) => h('label', { class: 'chip', title: f.description || null },
            h('input', { type: 'radio', name: 'finish', value: f.id, checked: state.finish === f.id, onchange: () => { state.finish = f.id; clearError('finish'); updatePrice(); } }),
            h('span', {}, f.label, plus(f.add, f.per) ? h('small', { class: 'chip__add' }, ` ${plus(f.add, f.per)}`) : null)))),
        h('p', { class: 'field__error', id: 'err-finish' })));
    }

    // Peças: numeração (+ gravação individual)
    const piecesWrap = h('div', { class: `pieces ${state.pieces.length > 1 ? 'pieces--pair' : ''}` });
    state.pieces.forEach((piece, i) => {
      const id = `size-${i}`;
      const title = state.pieces.length > 1 ? `Aliança ${i + 1}` : null;
      const select = h('select', { id, class: 'input', 'aria-describedby': `err-size-${i}`, onchange: (e) => { piece.size = e.target.value; clearError(`size-${i}`); updatePrice(); } },
        h('option', { value: '' }, 'Selecione'),
        o.allowUnknownSize ? h('option', { value: UNKNOWN_SIZE, selected: piece.size === UNKNOWN_SIZE }, 'Não sei minha numeração') : null,
        o.sizes.map((s) => h('option', { value: s.size, selected: piece.size === s.size }, `Aro ${s.size}${plus(s.add, o.sizesAddPer) ? ` (${plus(s.add, o.sizesAddPer)})` : ''}`)));
      const card = h('div', { class: 'piece', 'data-field': `size-${i}` },
        title ? h('p', { class: 'piece__title' }, title) : null,
        h('div', { class: 'field' },
          h('label', { class: 'field__label', for: id }, title ? `Numeração da aliança ${i + 1} ` : 'Numeração ', h('span', { class: 'req' }, '*')),
          select,
          h('p', { class: 'field__error', id: `err-size-${i}` })));
      if (o.widths.length) {
        const wid = `width-${i}`;
        card.append(h('div', { class: 'field', 'data-field': wid },
          h('label', { class: 'field__label', for: wid }, title ? `Largura da aliança ${i + 1} ` : 'Largura ', h('span', { class: 'req' }, '*')),
          h('select', { id: wid, class: 'input', 'aria-describedby': `err-${wid}`, onchange: (e) => { piece.width = e.target.value; clearError(wid); updatePrice(); } },
            h('option', { value: '' }, 'Selecione'),
            o.widths.map((w) => h('option', { value: w.width, selected: piece.width === w.width }, `${w.width} mm${plus(w.add, o.widthsAddPer) ? ` (${plus(w.add, o.widthsAddPer)})` : ''}`))),
          h('p', { class: 'field__error', id: `err-${wid}` })));
      }
      o.extras.forEach((x) => card.append(extraField(x, piece, i)));
      if (perPiece()) card.append(engravingFields(`eng-${i}`, piece, 'engrave', 'engraving', `Gravar a aliança ${i + 1}${plus(o.engraving.price, o.engraving.pricePer) ? ` (${plus(o.engraving.price, o.engraving.pricePer)})` : ''}`));
      piecesWrap.append(card);
    });
    parts.push(piecesWrap);
    if (o.sizes.length && o.allowUnknownSize) {
      parts.push(h('p', { class: 'field__hint' }, icon('info'), h('span', {}, 'Não sabe a numeração? Escolha “Não sei minha numeração” e ajudamos você pelo WhatsApp, ou ',
        h('a', { href: '#medidas', onclick: (e) => { e.preventDefault(); closeProduct(); setTimeout(() => document.getElementById('medidas')?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth' }), 260); } }, 'veja como medir'), '.')));
    }

    // Gravação única (unidade ou mesma gravação nas duas peças)
    if (o.engraving.enabled && !perPiece()) {
      const label = (state.type === 'pair' ? 'Desejo gravação (mesmo texto nas duas alianças)' : 'Desejo gravação') + (plus(o.engraving.price, o.engraving.pricePer) ? ` · ${plus(o.engraving.price, o.engraving.pricePer)}` : '');
      parts.push(h('div', { class: 'piece piece--plain' }, engravingFields('eng-shared', state, 'sharedEngrave', 'sharedEngraving', label)));
    }

    // Entrega
    if (o.delivery.length) {
      const addr = ctx.store.address || {};
      const pickupInfo = !addr.demo && addr.street ? `${addr.street}${addr.district ? ` – ${addr.district}` : ''}${addr.city ? `, ${addr.city}` : ''}${addr.state ? `/${addr.state}` : ''}` : '';
      parts.push(h('fieldset', { class: 'field', 'data-field': 'delivery' },
        h('legend', { class: 'field__label' }, 'Entrega ', h('span', { class: 'req' }, '*')),
        h('div', { class: 'delivery-opts' }, o.delivery.map((d) => h('label', { class: 'delivery-opt' },
          h('input', { type: 'radio', name: 'delivery', value: d.id, checked: state.delivery === d.id, onchange: () => { state.delivery = d.id; clearError('delivery'); } }),
          h('span', { class: 'delivery-opt__body' },
            icon(d.id === 'pickup' ? 'store' : 'whatsapp'),
            h('span', {}, h('strong', {}, d.label),
              d.description ? h('small', {}, d.description) : null,
              d.id === 'pickup' && pickupInfo ? h('small', {}, icon('pin'), pickupInfo) : null))))),
        h('p', { class: 'field__error', id: 'err-delivery' })));
    }

    // Quantidade
    parts.push(h('div', { class: 'field field--inline' },
      h('label', { class: 'field__label', for: 'qty' }, state.type === 'pair' ? 'Quantidade de pares' : 'Quantidade'),
      stepper('qty', state.quantity, (v) => { state.quantity = v; updatePrice(); })));

    // Observações
    if (o.notes) {
      parts.push(h('div', { class: 'field' },
        h('label', { class: 'field__label', for: 'notes' }, 'Observações ', h('span', { class: 'optional' }, '(opcional)')),
        h('textarea', { id: 'notes', class: 'input', rows: '3', maxlength: '500', placeholder: 'Algum detalhe que devemos saber?', oninput: (e) => { state.notes = e.target.value; } }, state.notes)));
    }

    parts.push(priceEl);
    parts.push(errorBox);

    if (unavailable) {
      parts.push(h('p', { class: 'notice notice--soft' }, icon('info'), h('span', {}, 'Este produto está indisponível no momento. Fale conosco pelo WhatsApp para verificar alternativas.')));
    }
    parts.push(h('div', { class: 'configurator__actions' },
      h('div', { class: 'pay-note', role: 'note' }, icon('info'),
        h('p', {}, h('strong', {}, 'Nenhum pagamento é feito pelo site.'), ' O pagamento e a entrega são combinados pelo WhatsApp, depois que você enviar o pedido.')),
      h('button', { class: 'btn btn--primary btn--block', type: 'submit', disabled: unavailable }, icon(editItem ? 'check' : 'plus'), editItem ? 'Salvar alterações' : 'Adicionar ao pedido')));
    form.replaceChildren(...parts);
    updatePrice();
  };

  /* Opcional sim/não (Forro Inox, Pedra brilhante), com a descrição embaixo */
  function extraField(x, piece, i) {
    const hintId = `extra-${x.id}-${i}-desc`;
    const price = plus(x.price, x.pricePer);
    return h('div', { class: 'extra' },
      h('label', { class: 'switch' },
        h('input', { type: 'checkbox', role: 'switch', checked: hasExtra(piece, x.id), 'aria-describedby': x.description ? hintId : null, onchange: (e) => {
          piece.extras = (piece.extras || []).filter((id) => id !== x.id);
          if (e.target.checked) piece.extras.push(x.id);
          updatePrice();
        } }),
        h('span', { class: 'switch__track', 'aria-hidden': 'true' }),
        h('span', { class: 'switch__label' }, x.label, price ? ` (${price})` : '',
          state.pieces.length > 1 ? h('span', { class: 'sr-only' }, ` na aliança ${i + 1}`) : null)),
      x.description ? h('p', { class: 'extra__desc', id: hintId }, x.description) : null);
  }

  function engravingFields(id, target, flagKey, textKey, label) {
    const max = o.engraving.maxLength;
    const counter = h('span', { class: 'counter', 'aria-live': 'polite' }, `${(target[textKey] || '').length}/${max}`);
    const input = h('input', { id: `${id}-text`, class: 'input', type: 'text', maxlength: String(max), value: target[textKey] || '', placeholder: 'Ex.: nome e data', autocomplete: 'off', 'aria-describedby': `err-${id} ${id}-count`,
      oninput: (e) => { target[textKey] = e.target.value; counter.textContent = `${e.target.value.length}/${max}`; clearError(id); updatePrice(); } });
    counter.id = `${id}-count`;
    const textField = h('div', { class: 'field engraving__text', hidden: !target[flagKey] },
      h('label', { class: 'field__label', for: `${id}-text` }, 'Texto da gravação ', h('span', { class: 'req' }, '*'), ' ', counter),
      input,
      h('p', { class: 'field__error', id: `err-${id}` }));
    const toggle = h('label', { class: 'switch' },
      h('input', { type: 'checkbox', role: 'switch', checked: !!target[flagKey], onchange: (e) => {
        target[flagKey] = e.target.checked;
        textField.hidden = !e.target.checked;
        updatePrice();
        clearError(id);
        if (e.target.checked) input.focus();
      } }),
      h('span', { class: 'switch__track', 'aria-hidden': 'true' }),
      h('span', { class: 'switch__label' }, label));
    return h('div', { class: 'engraving', 'data-field': id }, toggle, textField);
  }

  function currentPieces() {
    return state.pieces.map((pc) => {
      const width = o.widths.length ? pc.width || '' : '';
      const extras = o.extras.filter((x) => hasExtra(pc, x.id)).map((x) => x.id);
      if (!o.engraving.enabled) return { size: pc.size, width, extras, engrave: false, engraving: '' };
      if (perPiece()) return { size: pc.size, width, extras, engrave: pc.engrave && !!pc.engraving.trim(), engraving: pc.engrave ? pc.engraving.trim() : '' };
      return { size: pc.size, width, extras, engrave: state.sharedEngrave, engraving: state.sharedEngrave ? state.sharedEngraving.trim() : '' };
    });
  }

  function setType(t) {
    state.type = t;
    const prev = state.pieces;
    state.pieces = t === 'pair' ? [prev[0] || emptyPiece(product), prev[1] || emptyPiece(product)] : [prev[0] || emptyPiece(product)];
    draw();
    $(`input[name="type"][value="${t}"]`, form)?.focus();
  }

  function setError(key, msg) {
    const p = $(`#err-${key}`, form);
    if (p) p.textContent = msg;
    $(`[data-field="${key}"]`, form)?.classList.add('has-error');
  }
  function clearError(key) {
    const p = $(`#err-${key}`, form);
    if (p) p.textContent = '';
    $(`[data-field="${key}"]`, form)?.classList.remove('has-error');
    if (!$('.has-error', form)) errorBox.hidden = true;
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    $$('.has-error', form).forEach((el) => el.classList.remove('has-error'));
    $$('.field__error', form).forEach((el) => { el.textContent = ''; });
    const messages = [];
    if (o.finishes.length && !state.finish) { setError('finish', 'Escolha um acabamento.'); messages.push('Escolha o acabamento.'); }
    if (o.delivery.length && !o.delivery.some((d) => d.id === state.delivery)) { setError('delivery', 'Escolha como prefere receber.'); messages.push('Escolha a forma de entrega.'); }
    state.pieces.forEach((pc, i) => {
      if (!pc.size) { setError(`size-${i}`, 'Selecione a numeração.'); messages.push(state.pieces.length > 1 ? `Informe a numeração da aliança ${i + 1}.` : 'Informe a numeração.'); }
      if (o.widths.length && !o.widths.some((w) => w.width === pc.width)) { setError(`width-${i}`, 'Selecione a largura.'); messages.push(state.pieces.length > 1 ? `Informe a largura da aliança ${i + 1}.` : 'Informe a largura.'); }
      if (perPiece() && pc.engrave && !pc.engraving.trim()) { setError(`eng-${i}`, 'Digite o texto da gravação ou desmarque a opção.'); messages.push(`Digite a gravação da aliança ${i + 1}.`); }
    });
    if (o.engraving.enabled && !perPiece() && state.sharedEngrave && !state.sharedEngraving.trim()) {
      setError('eng-shared', 'Digite o texto da gravação ou desmarque a opção.');
      messages.push('Digite o texto da gravação.');
    }
    if (messages.length) {
      errorBox.hidden = false;
      errorBox.replaceChildren(h('p', {}, h('strong', {}, 'Falta pouco! Complete os campos abaixo:')), h('ul', {}, messages.map((m) => h('li', {}, m))));
      const first = $('.has-error', form);
      first?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'center' });
      $('input, select', first)?.focus({ preventScroll: true });
      return;
    }

    const pieces = currentPieces();
    const item = {
      productId: product.id,
      type: state.type,
      quantity: state.quantity,
      finish: state.finish || '',
      pieces,
      engravingShared: o.engraving.enabled && !perPiece() && state.type === 'pair',
      delivery: state.delivery || '',
      notes: (state.notes || '').trim(),
      snapshot: { name: product.name, image: product.images[0]?.src || '' },
    };
    if (editItem) {
      updateItem(editItem.uid, item);
      closeProduct();
      toast('Item atualizado.');
      openCart();
    } else {
      addItem(item);
      closeProduct();
      toast(`“${product.name}” adicionado ao pedido.`);
    }
  });

  draw();
  return form;
}

/* Campo de quantidade com botões − e + */
export function stepper(id, value, onChange, { min = 1, max = CONFIG.maxQuantity, label = 'Quantidade' } = {}) {
  const input = h('input', { id, class: 'stepper__input', type: 'number', inputmode: 'numeric', min: String(min), max: String(max), value: String(value), 'aria-label': label });
  const set = (v) => {
    const n = Math.min(max, Math.max(min, Math.round(Number(v) || min)));
    input.value = String(n);
    onChange(n);
  };
  input.addEventListener('change', () => set(input.value));
  return h('div', { class: 'stepper' },
    h('button', { class: 'stepper__btn', type: 'button', 'aria-label': 'Diminuir', onclick: () => set(Number(input.value) - 1) }, icon('minus')),
    input,
    h('button', { class: 'stepper__btn', type: 'button', 'aria-label': 'Aumentar', onclick: () => set(Number(input.value) + 1) }, icon('plus')));
}

export { sizeLabel };
