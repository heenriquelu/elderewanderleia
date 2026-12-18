/* Ponto de entrada: carrega os dados, monta as seções e controla as rotas por hash.
   Rotas:
     #inicio, #sobre, #catalogo ...  → rolagem até a seção
     #produto-<id>                   → abre os detalhes do produto
     #pedido                         → abre o carrinho
     #admin                          → painel administrativo (se ADMIN_ENABLED) */
import { ADMIN_ENABLED, CONFIG } from './config.js';
import { $, h, icon } from './utils.js';
import { loadSiteData } from './data.js';
import { initThemeToggle, syncThemeSettings } from './theme.js';
import { initCatalog } from './catalog.js';
import { initProduct, openProduct, closeProduct, isProductOpen, currentProductId } from './product.js';
import { initCart, openCart, isCartOpen, closeCart } from './cart.js';
import { renderHero, renderAbout, renderHowTo, renderStore, renderTestimonials, renderContact, renderFooter, setLogo, renderSizing, renderFaq, renderPayment } from './sections.js';

const ctx = {};
let adminModule = null;

initThemeToggle($('#theme-toggle'));
boot();

async function boot() {
  try {
    const data = await loadSiteData();
    Object.assign(ctx, data);
    ctx.productsById = new Map(data.products.map((p) => [p.id, p]));
    ctx.categoriesById = new Map(data.categories.map((c) => [c.id, c]));
  } catch (err) {
    console.error(err);
    showFatal(err.message || 'Não foi possível carregar o site.');
    if (location.hash === '#admin') route();
    return;
  }

  syncThemeSettings(ctx.store.settings);
  setLogo(ctx.store);
  renderHero($('[data-render="hero"]'), ctx.store);
  renderPayment($('[data-render="payment"]'), ctx.store);
  renderAbout($('[data-render="about"]'), ctx.store);
  renderHowTo($('[data-render="howto"]'), ctx.store);
  renderSizing($('[data-render="sizing"]'), ctx.store);
  renderStore($('[data-render="store"]'), ctx.store);
  renderTestimonials($('[data-render="testimonials"]'), ctx.store, ctx.testimonials);
  renderFaq($('[data-render="faq"]'), ctx.store);
  renderContact($('[data-render="contact"]'), ctx.store);
  renderFooter($('[data-render="footer"]'), ctx.store, ctx.products);
  initProduct(ctx);
  initCart(ctx);
  initCatalog(ctx, $('[data-render="catalog"]'));
  if (ctx.store.seo.title) document.title = ctx.store.seo.title;
  if (ctx.preview) showPreviewBanner();

  document.documentElement.classList.add('is-ready');
  window.addEventListener('hashchange', route);
  route({ initial: true });
  observeReveal();
  watchHeader();
}

/* ---------------------------------------------------------------- rotas */
function route(opts = {}) {
  const hash = decodeURIComponent(location.hash.slice(1));

  if (hash === 'admin') {
    openAdmin();
    return;
  }
  if (adminModule?.isOpen?.()) adminModule.close();

  if (hash.startsWith(CONFIG.productHashPrefix)) {
    const id = hash.slice(CONFIG.productHashPrefix.length);
    if (isCartOpen()) closeCart();
    if (currentProductId() === id) return;
    // acesso direto ao link: posiciona o catálogo por trás do modal (antes de travar a rolagem)
    if (opts.initial) $('#catalogo')?.scrollIntoView({ behavior: 'instant' });
    if (!openProduct(id, { viaRoute: true })) {
      history.replaceState(null, '', '#catalogo');
      $('#catalogo')?.scrollIntoView();
      showRouteNotice('Produto não encontrado ou indisponível. Veja os demais produtos do catálogo.');
    }
    return;
  }

  if (isProductOpen()) closeProduct({ fromRoute: true });

  if (hash === 'pedido') {
    openCart();
    return;
  }
  if (opts.initial && hash) {
    // garante o deslocamento correto após o conteúdo dinâmico ser montado
    requestAnimationFrame(() => document.getElementById(hash)?.scrollIntoView());
  }
}

async function openAdmin() {
  if (isProductOpen()) closeProduct({ fromRoute: true });
  if (isCartOpen()) closeCart();
  if (!ADMIN_ENABLED) {
    showAdminDisabled();
    return;
  }
  try {
    if (!adminModule) {
      const link = h('link', { rel: 'stylesheet', href: 'css/admin.css' });
      document.head.append(link);
      adminModule = await import('./admin.js');
    }
    adminModule.open();
  } catch (err) {
    console.error(err);
    showRouteNotice('Não foi possível abrir o painel administrativo.');
  }
}

function showAdminDisabled() {
  const box = h('div', { class: 'modal is-open', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'admin-off-title' },
    h('div', { class: 'modal__backdrop' }),
    h('div', { class: 'modal__dialog modal__dialog--small' },
      icon('alert', 'empty__icon'),
      h('h2', { id: 'admin-off-title' }, 'Acesso indisponível'),
      h('p', {}, 'Esta área não está disponível.'),
      h('a', { class: 'btn btn--primary', href: '#inicio', onclick: () => box.remove() }, 'Voltar ao site')));
  document.body.append(box);
  $('a', box).focus();
}

/* ---------------------------------------------------------------- avisos */
function showRouteNotice(message) {
  import('./utils.js').then(({ toast }) => toast(message, 'info', 5000));
}

function showFatal(message) {
  const main = $('#main');
  main.replaceChildren(h('section', { class: 'section fatal' },
    h('div', { class: 'container center' },
      icon('alert', 'empty__icon'),
      h('h1', {}, 'Não foi possível carregar o conteúdo'),
      h('p', {}, message),
      h('button', { class: 'btn btn--primary', type: 'button', onclick: () => location.reload() }, 'Tentar novamente'))));
  document.documentElement.classList.add('is-ready');
}

function showPreviewBanner() {
  document.body.classList.add('has-preview');
  document.body.prepend(h('div', { class: 'preview-banner', role: 'status' },
    icon('eye'),
    h('span', {}, h('strong', {}, 'PRÉVIA LOCAL — não publicada. '), 'Você está vendo o rascunho salvo neste navegador. Visitantes ainda veem a versão publicada.'),
    h('a', { href: location.pathname }, 'Sair da prévia')));
}

/* ---------------------------------------------------------------- efeitos */
function observeReveal() {
  const els = document.querySelectorAll('.reveal');
  if (!('IntersectionObserver' in window)) { els.forEach((el) => el.classList.add('is-visible')); return; }
  const io = new IntersectionObserver((entries) => {
    entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('is-visible'); io.unobserve(e.target); } });
  }, { rootMargin: '0px 0px -8% 0px' });
  els.forEach((el) => io.observe(el));
}

function watchHeader() {
  const header = $('.site-header');
  const update = () => header.classList.toggle('is-scrolled', window.scrollY > 8);
  update();
  window.addEventListener('scroll', update, { passive: true });
}
