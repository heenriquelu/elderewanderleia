/* Seções institucionais geradas a partir do data/store.json e do testimonials.json */
import { $, h, icon, img } from './utils.js';
import { whatsappLink } from './whatsapp.js';
import { openLightbox } from './product.js';
import { videoBlock } from './video.js';

const NAV = [
  { href: '#inicio', label: 'Início' },
  { href: '#sobre', label: 'Sobre' },
  { href: '#pagamento', label: 'Pagamento e entrega', when: (s) => s.paymentInfo.enabled },
  { href: '#como-funciona', label: 'Como funciona' },
  { href: '#catalogo', label: 'Catálogo' },
  { href: '#medidas', label: 'Descobrir minha numeração', when: (s) => s.ringSize.enabled },
  { href: '#loja', label: 'Loja física' },
  { href: '#depoimentos', label: 'Depoimentos' },
  { href: '#duvidas', label: 'Dúvidas frequentes', when: (s) => s.faq.enabled && s.faq.items.length },
  { href: '#contato', label: 'Contato' },
];

const contactMessage = (store) => `Olá! Vim pelo site da ${store.company.name} e gostaria de mais informações.`;

export function logoEl(store, { cls = '', eager = false } = {}) {
  const light = store.company.logo;
  const dark = store.company.logoDark || light;
  if (!light) return h('span', { class: `logo-text ${cls}` }, store.company.name);
  const wrap = h('span', { class: `logo ${cls}` });
  const a = img({ ...light, alt: store.company.name }, { cls: 'logo__img logo__img--light', eager });
  wrap.append(a);
  if (dark && dark.src !== light.src) {
    wrap.append(img({ ...dark, alt: store.company.name }, { cls: 'logo__img logo__img--dark', eager }));
    wrap.classList.add('logo--dual');
  }
  return wrap;
}

function sectionHead(eyebrow, title, intro, id) {
  return h('header', { class: 'section__head' },
    eyebrow ? h('p', { class: 'eyebrow' }, eyebrow) : null,
    h('h2', { class: 'section__title', id }, title),
    intro ? h('p', { class: 'section__intro' }, intro) : null);
}

export function addressLines(address) {
  const line1 = [address.street, address.complement].filter(Boolean).join(', ');
  const line2 = [address.district, [address.city, address.state].filter(Boolean).join(' – '), address.zip].filter(Boolean).join(' · ');
  return [line1, line2].filter(Boolean);
}

function hoursList(hours) {
  return h('dl', { class: 'hours' }, hours.map((x) => [h('dt', {}, x.days), h('dd', {}, x.hours)]));
}

/* ---------------------------------------------------------------- Hero */
export function renderHero(root, store) {
  const hero = store.hero;
  root.replaceChildren(
    h('div', { class: 'hero__media' },
      img(hero.image, { cls: 'hero__img', eager: true, sizes: '(min-width: 900px) 50vw, 100vw' }),
      hero.image?.credit ? h('p', { class: 'hero__credit' }, hero.image.credit) : null),
    h('div', { class: 'hero__content' },
      store.demo ? h('p', { class: 'badge badge--demo' }, 'Site em demonstração — dados provisórios') : null,
      h('p', { class: 'eyebrow' }, hero.eyebrow || store.company.tagline),
      h('h1', { class: 'hero__title' }, hero.title || store.company.name),
      hero.subtitle ? h('p', { class: 'hero__subtitle' }, hero.subtitle) : null,
      h('div', { class: 'hero__actions' },
        h('a', { class: 'btn btn--primary btn--lg', href: '#catalogo' }, hero.ctaCatalog || 'Ver catálogo', icon('right')),
        h('a', { class: 'btn btn--ghost btn--lg', href: whatsappLink(store, contactMessage(store)), target: '_blank', rel: 'noopener' }, icon('whatsapp'), hero.ctaWhatsApp || 'Falar no WhatsApp')),
      h('a', { class: 'link-arrow', href: '#loja' }, hero.ctaStore || 'Conheça nossa loja', icon('right'))));
}

/* ---------------------------------------------------------------- Sobre */
export function renderAbout(root, store) {
  const a = store.about;
  root.replaceChildren(...[
    h('div', { class: 'about' },
      h('div', { class: 'about__text' },
        sectionHead(a.eyebrow || 'Sobre nós', a.title || store.company.name, null, 'sobre-title'),
        ...a.paragraphs.map((p) => h('p', {}, p)),
        a.differentials.length ? h('ul', { class: 'differentials' }, a.differentials.map((d) => h('li', {}, icon('check'), h('span', {}, d)))) : null),
      h('figure', { class: 'about__media' },
        img(a.image, { cls: 'about__img', sizes: '(min-width: 900px) 45vw, 100vw' }),
        a.image?.credit ? h('figcaption', {}, a.image.credit) : null)),
    a.process.length ? h('div', { class: 'process' },
      h('h3', { class: 'process__title' }, 'Processo artesanal'),
      h('div', { class: 'process__layout' },
        a.processImage ? h('figure', { class: 'process__media' }, img(a.processImage, { cls: 'process__img' }), a.processImage.credit ? h('figcaption', {}, a.processImage.credit) : null) : null,
        h('ol', { class: 'process__steps' }, a.process.map((s, i) => h('li', { class: 'process__step' },
          h('span', { class: 'process__num', 'aria-hidden': 'true' }, toRoman(i + 1)),
          h('div', {}, h('h4', {}, s.title), h('p', {}, s.text))))))) : null].filter(Boolean));
}

function toRoman(n) {
  return ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'][n - 1] || String(n);
}

/* ---------------------------------------------------------------- Como funciona */
export function renderHowTo(root, store) {
  const ht = store.howTo;
  const icons = ['grid', 'sparkle', 'bag', 'list', 'whatsapp'];
  root.replaceChildren(
    sectionHead(ht.eyebrow || 'Como funciona', ht.title || 'Como utilizar o site', null, 'como-title'),
    h('ol', { class: 'steps' }, ht.steps.map((s, i) => h('li', { class: 'step' },
      h('span', { class: 'step__num', 'aria-hidden': 'true' }, String(i + 1).padStart(2, '0')),
      icon(icons[i] || 'check', 'step__icon'),
      h('h3', { class: 'step__title' }, h('span', { class: 'sr-only' }, `Etapa ${i + 1}: `), s.title),
      h('p', { class: 'step__text' }, s.text)))),
    paymentNoticeBlock(store),
    h('div', { class: 'center' }, h('a', { class: 'btn btn--primary', href: '#catalogo' }, 'Começar pelo catálogo', icon('right'))));
}

export function paymentNoticeBlock(store) {
  return h('aside', { class: 'payment-notice', 'aria-label': 'Aviso importante sobre pagamento' },
    icon('info', 'payment-notice__icon'),
    h('p', {}, h('strong', {}, 'IMPORTANTE: '), store.paymentNotice.replace(/^IMPORTANTE:\s*/i, '')));
}

/* ---------------------------------------------------------------- Pagamento e entrega */
export function renderPayment(root, store) {
  const pi = store.paymentInfo;
  const section = root.closest('section');
  if (!pi.enabled) { section.hidden = true; return; }
  section.hidden = false;
  const icons = ['bag', 'whatsapp', 'check'];
  root.replaceChildren(
    h('div', { class: 'paystrip__head' },
      h('span', { class: 'paystrip__badge', 'aria-hidden': 'true' }, icon('info')),
      h('div', {},
        pi.eyebrow ? h('p', { class: 'eyebrow' }, pi.eyebrow) : null,
        h('h2', { class: 'paystrip__title', id: 'pagamento-title' }, pi.title),
        pi.text ? h('p', { class: 'paystrip__text' }, pi.text) : null)),
    pi.steps.length ? h('ol', { class: 'paystrip__steps' }, pi.steps.map((st, i) => h('li', { class: 'paystrip__step' },
      h('span', { class: 'paystrip__num', 'aria-hidden': 'true' }, String(i + 1)),
      icon(icons[i] || 'check', 'paystrip__icon'),
      h('div', {},
        h('h3', {}, h('span', { class: 'sr-only' }, `Passo ${i + 1}: `), st.title),
        st.text ? h('p', {}, st.text) : null)))) : null);
}

/* ---------------------------------------------------------------- Numeração do dedo */
export function renderSizing(root, store) {
  const r = store.ringSize;
  const section = root.closest('section');
  if (!r.enabled) { section.hidden = true; return; }
  section.hidden = false;
  const m = r.manual;
  const card = (iconName, block, extra) => h('article', { class: 'sizing__card' },
    icon(iconName, 'sizing__icon'),
    h('h3', { class: 'sizing__card-title' }, block.title),
    block.text ? h('p', {}, block.text) : null,
    extra || null);
  root.replaceChildren(
    sectionHead(r.eyebrow, r.title, r.intro, 'medidas-title'),
    h('div', { class: 'sizing__options' },
      card('store', r.inStore, h('a', { class: 'link-btn', href: '#loja' }, icon('pin'), 'Ver endereço e horários')),
      card('ring', r.jeweler)),
    m.steps.length || m.video.url ? h('div', { class: 'sizing__manual' },
      h('h3', { class: 'sizing__manual-title' }, m.title),
      m.intro ? h('p', { class: 'muted' }, m.intro) : null,
      m.video.url ? h('div', { class: 'sizing__video' }, videoBlock(m.video.url, m.video.title)) : null,
      h('ol', { class: 'sizing__steps' }, m.steps.map((s, i) => h('li', { class: 'sizing__step' },
        h('span', { class: 'sizing__num', 'aria-hidden': 'true' }, String(i + 1)),
        h('div', { class: 'sizing__step-body' },
          s.title ? h('h4', {}, h('span', { class: 'sr-only' }, `Passo ${i + 1}: `), s.title) : null,
          s.text ? h('p', {}, s.text) : null,
          s.image ? img(s.image, { cls: 'sizing__img' }) : null)))),
      m.note ? h('p', { class: 'sizing__note' }, icon('info'), h('span', {}, m.note)) : null) : null);
}

/* ---------------------------------------------------------------- Dúvidas frequentes */
export function renderFaq(root, store) {
  const f = store.faq;
  const section = root.closest('section');
  if (!f.enabled || !f.items.length) { section.hidden = true; return; }
  section.hidden = false;
  root.replaceChildren(
    sectionHead(f.eyebrow, f.title, f.intro, 'duvidas-title'),
    f.demo ? h('p', { class: 'faq__demo' }, h('span', { class: 'badge badge--demo' }, 'Respostas provisórias'), ' Conteúdo de exemplo, ainda em revisão pela empresa.') : null,
    h('div', { class: 'faq' }, f.items.map((it) => h('details', { class: 'faq__item' },
      h('summary', { class: 'faq__q' }, h('span', {}, it.question), icon('down', 'faq__chev')),
      h('div', { class: 'faq__a' }, ...it.answer.split(/\n+/).map((p) => h('p', {}, p)))))),
    h('div', { class: 'center' }, h('a', { class: 'btn btn--ghost', href: whatsappLink(store, 'Olá! Tenho uma dúvida sobre as alianças.'), target: '_blank', rel: 'noopener' }, icon('whatsapp'), 'Outra dúvida? Fale com a gente')));
}

/* ---------------------------------------------------------------- Loja física */
export function renderStore(root, store) {
  const ps = store.physicalStore;
  const images = ps.images.filter((x) => x && x.src);
  root.replaceChildren(
    sectionHead(ps.eyebrow || 'Loja física', ps.title || 'Nossa loja', null, 'loja-title'),
    h('div', { class: 'store' },
      h('div', { class: `store__gallery store__gallery--${Math.min(images.length, 3)}` },
        images.slice(0, 3).map((image, i) => h('button', { class: 'store__photo', type: 'button', 'aria-label': `Ampliar foto da loja ${i + 1}`, onclick: () => openLightbox(images, i) },
          img(image, { cls: 'store__img' })))),
      h('div', { class: 'store__card' },
        h('h3', { class: 'store__name' }, store.company.name),
        ps.description ? h('p', {}, ps.description) : null,
        store.address.demo ? h('p', { class: 'badge badge--demo' }, 'Endereço fictício — demonstração') : null,
        h('div', { class: 'store__row' }, icon('pin'), h('address', {}, addressLines(store.address).map((l) => h('span', {}, l)))),
        store.address.note ? h('p', { class: 'muted small' }, store.address.note) : null,
        store.hours.length ? h('div', { class: 'store__row' }, icon('clock'), hoursList(store.hours)) : null,
        h('div', { class: 'store__actions' },
          store.address.mapsUrl ? h('a', { class: 'btn btn--primary', href: store.address.mapsUrl, target: '_blank', rel: 'noopener' }, icon('pin'), 'Abrir no Google Maps') : null,
          h('a', { class: 'btn btn--ghost', href: whatsappLink(store, contactMessage(store)), target: '_blank', rel: 'noopener' }, icon('whatsapp'), 'Falar no WhatsApp')))));
}

/* ---------------------------------------------------------------- Depoimentos */
export function renderTestimonials(root, store, testimonials) {
  const list = testimonials.filter((t) => t.active);
  const ts = store.testimonialsSection;
  const images = list.map((t) => t.image);
  const caption = (i) => [list[i].title, list[i].description].filter(Boolean).join(' — ');
  root.replaceChildren(
    sectionHead(ts.eyebrow || 'Depoimentos', ts.title || 'Depoimentos', ts.intro, 'depoimentos-title'),
    list.length
      ? h('ul', { class: 'testimonials' }, list.map((t, i) => h('li', { class: 'testimonial' },
        h('button', { class: 'testimonial__btn', type: 'button', 'aria-label': `Ampliar depoimento ${i + 1}${t.title ? `: ${t.title}` : ''}`, onclick: () => openLightbox(images, i, { caption }) },
          img(t.image, { cls: 'testimonial__img' }),
          t.demo ? h('span', { class: 'badge badge--demo testimonial__badge' }, 'Exemplo — não real') : null),
        (t.title || t.description) ? h('div', { class: 'testimonial__body' },
          t.title ? h('p', { class: 'testimonial__title' }, t.title) : null,
          t.description ? h('p', { class: 'testimonial__desc' }, t.description) : null) : null)))
      : h('p', { class: 'empty' }, 'Em breve, depoimentos de nossos clientes.'));
}

/* ---------------------------------------------------------------- Contato */
export function renderContact(root, store) {
  const c = store.contact;
  root.replaceChildren(
    sectionHead('Contato', 'Fale com a gente', 'Tire dúvidas, peça um orçamento ou agende uma visita.', 'contato-title'),
    h('div', { class: 'contact' },
      h('a', { class: 'contact__card', href: whatsappLink(store, contactMessage(store)), target: '_blank', rel: 'noopener' },
        icon('whatsapp', 'contact__icon'),
        h('h3', {}, 'WhatsApp'),
        h('p', {}, c.whatsappDisplay || 'Atendimento pelo WhatsApp'),
        h('span', { class: 'link-arrow' }, 'Iniciar conversa', icon('right'))),
      c.instagramUrl ? h('a', { class: 'contact__card', href: c.instagramUrl, target: '_blank', rel: 'noopener' },
        icon('instagram', 'contact__icon'),
        h('h3', {}, 'Instagram'),
        h('p', {}, c.instagram || 'Siga-nos'),
        h('span', { class: 'link-arrow' }, 'Ver perfil', icon('right'))) : null,
      h('div', { class: 'contact__card contact__card--static' },
        icon('pin', 'contact__icon'),
        h('h3', {}, 'Endereço e horários'),
        h('address', {}, addressLines(store.address).map((l) => h('span', {}, l))),
        store.hours.length ? hoursList(store.hours) : null,
        store.address.mapsUrl ? h('a', { class: 'link-arrow', href: store.address.mapsUrl, target: '_blank', rel: 'noopener' }, 'Ver localização', icon('right')) : null)));
}

/* ---------------------------------------------------------------- Rodapé */
export function renderFooter(root, store, products) {
  const credits = new Set();
  [store.hero.image, store.about.image, store.about.processImage, ...products.flatMap((p) => p.images)]
    .forEach((i) => { if (i?.credit) credits.add(i.credit.replace(/^Foto ilustrativa:\s*/i, '')); });
  root.replaceChildren(
    h('div', { class: 'container footer__grid' },
      h('div', { class: 'footer__brand' },
        h('a', { href: '#inicio', class: 'footer__logo', 'aria-label': `${store.company.name} — voltar ao início` }, logoEl(store)),
        store.company.tagline ? h('p', {}, store.company.tagline) : null,
        store.company.commercialInfo.length ? h('ul', { class: 'footer__info' }, store.company.commercialInfo.map((t) => h('li', {}, t))) : null),
      h('nav', { class: 'footer__nav', 'aria-label': 'Navegação do rodapé' },
        h('h2', { class: 'footer__heading' }, 'Navegue'),
        h('ul', {}, NAV.filter((n) => !n.when || n.when(store)).map((n) => h('li', {}, h('a', { href: n.href }, n.label)))),
        h('a', { class: 'btn btn--ghost btn--sm footer__verify', href: 'verificar.html' }, icon('check'), 'Conferir pedido (uso da loja)')),
      h('div', { class: 'footer__contact' },
        h('h2', { class: 'footer__heading' }, 'Contato'),
        h('ul', {},
          h('li', {}, h('a', { href: whatsappLink(store, contactMessage(store)), target: '_blank', rel: 'noopener' }, icon('whatsapp'), c(store.contact.whatsappDisplay, 'WhatsApp'))),
          store.contact.instagramUrl ? h('li', {}, h('a', { href: store.contact.instagramUrl, target: '_blank', rel: 'noopener' }, icon('instagram'), c(store.contact.instagram, 'Instagram'))) : null,
          h('li', {}, icon('pin'), h('address', {}, addressLines(store.address).map((l) => h('span', {}, l))))))),
    h('div', { class: 'container footer__bottom' },
      h('p', {}, `© ${new Date().getFullYear()} ${store.company.name}. Nenhum pagamento é realizado neste site.`),
      credits.size ? h('p', { class: 'footer__credits' }, 'Fotos ilustrativas de demonstração: ', [...credits].join(' · ')) : null));
}
const c = (v, d) => v || d;

export function setLogo(store) {
  const link = $('.site-header__logo');
  link.replaceChildren(logoEl(store, { eager: true }));
  link.setAttribute('aria-label', `${store.company.name} — voltar ao início`);
}
