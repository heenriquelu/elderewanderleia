/* Catálogo: categorias geradas a partir dos dados, busca, ordenação e cards */
import { $, $$, h, icon, img, debounce, normalizeSearch, storage } from './utils.js';
import { CONFIG } from './config.js';
import { AVAILABILITY_LABEL, priceDisplay } from './order.js';
import { navigateToProduct, productHash } from './product.js';

let ctx;
const state = { category: 'all', query: '', sort: 'featured', view: 'grid' };
let grid;
let countEl;
let chipsEl;

const SORTS = [
  { id: 'featured', label: 'Destaques' },
  { id: 'name-asc', label: 'Nome (A–Z)' },
  { id: 'name-desc', label: 'Nome (Z–A)' },
  { id: 'newest', label: 'Mais recentes' },
  { id: 'available', label: 'Disponíveis primeiro' },
];

export function initCatalog(context, root) {
  ctx = context;
  // visualização: escolha salva do visitante > padrão do painel > grade
  const saved = storage.getRaw(CONFIG.storage.catalogView);
  state.view = saved === 'grid' || saved === 'list' ? saved : ctx.store.settings.catalogView;
  const searchId = 'catalog-search';
  const search = h('div', { class: 'search' },
    icon('search'),
    h('label', { class: 'sr-only', for: searchId }, 'Pesquisar produtos pelo nome'),
    h('input', { id: searchId, class: 'input search__input', type: 'search', placeholder: 'Pesquisar pelo nome', autocomplete: 'off',
      oninput: debounce((e) => { state.query = e.target.value; renderGrid(); }, 180) }));
  const sort = h('div', { class: 'sort' },
    h('label', { class: 'sr-only', for: 'catalog-sort' }, 'Ordenar produtos'),
    h('select', { id: 'catalog-sort', class: 'input', onchange: (e) => { state.sort = e.target.value; renderGrid(); } },
      SORTS.map((s) => h('option', { value: s.id }, s.label))));
  const viewBtn = (id, iconName, label) => h('button', {
    class: 'viewtoggle__btn', type: 'button', 'data-view': id, 'aria-pressed': String(state.view === id), 'aria-label': label, title: label,
    onclick: () => setView(id),
  }, icon(iconName));
  const viewToggle = h('div', { class: 'viewtoggle', role: 'group', 'aria-label': 'Modo de visualização' },
    viewBtn('grid', 'grid', 'Ver em grade (mais produtos por vez)'),
    viewBtn('list', 'list', 'Ver em lista (detalhes e botões)'));
  chipsEl = h('div', { class: 'chips chips--scroll', role: 'group', 'aria-label': 'Filtrar por categoria' });
  countEl = h('p', { class: 'catalog__count', 'aria-live': 'polite' });
  grid = h('div', { class: 'catalog__grid' });
  root.replaceChildren(
    h('div', { class: 'catalog__toolbar' }, chipsEl, h('div', { class: 'catalog__tools' }, search, sort, viewToggle)),
    countEl,
    grid);
  renderChips();
  renderGrid();
}

function setView(view) {
  state.view = view;
  storage.setRaw(CONFIG.storage.catalogView, view);
  $$('.viewtoggle__btn').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === view)));
  renderGrid();
}

function visibleProducts() {
  return ctx.products.filter((p) => p.active && (!p.category || ctx.categoriesById.get(p.category)?.active !== false));
}

function renderChips() {
  const products = visibleProducts();
  const cats = ctx.categories.filter((c) => c.active && products.some((p) => p.category === c.id));
  const chip = (id, label, count) => h('button', {
    class: 'chip chip--btn', type: 'button', 'aria-pressed': String(state.category === id),
    onclick: () => { state.category = id; renderChips(); renderGrid(); },
  }, label, h('span', { class: 'chip__count' }, String(count)));
  chipsEl.replaceChildren(
    chip('all', 'Todos', products.length),
    ...cats.map((c) => chip(c.id, c.name, products.filter((p) => p.category === c.id).length)));
}

function sorted(list) {
  const byName = (a, b) => a.name.localeCompare(b.name, 'pt-BR');
  const avail = { available: 0, 'on-demand': 1, unavailable: 2 };
  const copy = [...list];
  switch (state.sort) {
    case 'name-asc': return copy.sort(byName);
    case 'name-desc': return copy.sort((a, b) => byName(b, a));
    case 'newest': return copy.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '') || a.order - b.order);
    case 'available': return copy.sort((a, b) => avail[a.availability] - avail[b.availability] || a.order - b.order);
    default: return copy.sort((a, b) => Number(b.featured) - Number(a.featured) || a.order - b.order);
  }
}

function renderGrid() {
  const q = normalizeSearch(state.query.trim());
  let list = visibleProducts();
  if (state.category !== 'all') list = list.filter((p) => p.category === state.category);
  if (q) list = list.filter((p) => normalizeSearch(`${p.name} ${p.id}`).includes(q));
  list = sorted(list);
  countEl.textContent = list.length === 1 ? '1 produto encontrado' : `${list.length} produtos encontrados`;
  if (!list.length) {
    grid.replaceChildren(h('div', { class: 'empty empty--grid' },
      icon('search', 'empty__icon'),
      h('p', { class: 'empty__title' }, 'Nenhum produto encontrado'),
      h('p', {}, q ? `Não encontramos resultados para “${state.query.trim()}”.` : 'Não há produtos nesta categoria no momento.'),
      h('button', { class: 'btn btn--ghost', type: 'button', onclick: resetFilters }, 'Limpar filtros')));
    return;
  }
  grid.classList.toggle('catalog__grid--compact', state.view === 'grid');
  grid.replaceChildren(...list.map(state.view === 'grid' ? compactCard : card));
}

function resetFilters() {
  state.category = 'all';
  state.query = '';
  const input = $('#catalog-search');
  if (input) input.value = '';
  renderChips();
  renderGrid();
}

/* Grade: só foto, nome e descrição curta; toque abre os detalhes */
function compactCard(product) {
  const titleId = `card-title-${product.id}`;
  return h('article', { class: 'card card--compact', 'aria-labelledby': titleId },
    h('a', { class: 'card__link', href: productHash(product.id), onclick: (e) => { e.preventDefault(); navigateToProduct(product.id); } },
      h('span', { class: 'card__media' },
        img(product.images[0] ? { ...product.images[0] } : null, { cls: 'card__img', sizes: '(min-width: 900px) 20vw, 50vw' }),
        product.availability !== 'available' ? h('span', { class: `badge badge--${product.availability} card__badge` }, AVAILABILITY_LABEL[product.availability]) : null),
      h('span', { class: 'card__body' },
        h('span', { class: 'card__title', id: titleId }, product.name),
        product.shortDescription ? h('span', { class: 'card__desc' }, product.shortDescription) : null)));
}

function card(product) {
  const category = ctx.categoriesById.get(product.category);
  const price = priceDisplay(product, ctx.store.settings);
  const titleId = `card-title-${product.id}`;
  return h('article', { class: 'card', 'aria-labelledby': titleId },
    h('a', { class: 'card__media', href: productHash(product.id), tabindex: '-1', 'aria-hidden': 'true',
      onclick: (e) => { e.preventDefault(); navigateToProduct(product.id); } },
      img(product.images[0] ? { ...product.images[0] } : null, { cls: 'card__img', sizes: '(min-width: 1200px) 25vw, (min-width: 600px) 45vw, 100vw' }),
      h('span', { class: `badge badge--${product.availability} card__badge` }, AVAILABILITY_LABEL[product.availability]),
      product.demo ? h('span', { class: 'badge badge--demo card__demo' }, 'Demonstração') : null),
    h('div', { class: 'card__body' },
      h('p', { class: 'eyebrow' }, category?.name || ''),
      h('h3', { class: 'card__title', id: titleId },
        h('a', { href: productHash(product.id), onclick: (e) => { e.preventDefault(); navigateToProduct(product.id); } }, product.name)),
      product.shortDescription ? h('p', { class: 'card__desc' }, product.shortDescription) : null,
      product.highlights.length ? h('p', { class: 'card__highlights' }, product.highlights.slice(0, 3).join(' · ')) : null,
      h('p', { class: `card__price ${price.value ? 'has-value' : ''}` }, price.text),
      h('div', { class: 'card__actions' },
        h('button', { class: 'btn btn--ghost btn--sm', type: 'button', onclick: () => navigateToProduct(product.id), 'aria-label': `Ver detalhes de ${product.name}` }, 'Detalhes'),
        h('button', { class: 'btn btn--primary btn--sm', type: 'button', disabled: product.availability === 'unavailable',
          onclick: () => navigateToProduct(product.id, { configure: true }), 'aria-label': `Personalizar e adicionar ${product.name} ao pedido` }, icon('plus'), 'Adicionar'))));
}
