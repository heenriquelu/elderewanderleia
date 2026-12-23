/* Carregamento, validação e normalização dos arquivos JSON */
import { CONFIG, DATA_KEYS, EXTRAS } from './config.js';
import { storage, clone, slugify } from './utils.js';
import { parseVideo } from './video.js';
import { pendingBlobs } from './media.js';

export class DataLoadError extends Error {}

/* Busca um JSON sem usar cache antigo (o GitHub Pages guarda cache ~10 min) */
async function fetchJSON(path) {
  let response;
  try {
    response = await fetch(path, { cache: 'no-cache' });
  } catch (err) {
    if (location.protocol === 'file:') {
      throw new DataLoadError('O site foi aberto direto do arquivo (file://). Para testar no computador, use um servidor local — veja o README (python3 -m http.server).');
    }
    throw new DataLoadError(`Não foi possível carregar ${path}. Verifique sua conexão.`);
  }
  if (!response.ok) throw new DataLoadError(`Arquivo ${path} não encontrado (erro ${response.status}).`);
  try {
    return await response.json();
  } catch {
    throw new DataLoadError(`O arquivo ${path} contém um erro de formatação (JSON inválido).`);
  }
}

/** Carrega os quatro arquivos publicados (sem rascunho). */
export async function loadPublishedData() {
  const entries = await Promise.all(DATA_KEYS.map(async (key) => [key, await fetchJSON(CONFIG.dataFiles[key])]));
  return Object.fromEntries(entries);
}

/** Modo prévia: ?preview=1 aplica o rascunho do painel salvo neste navegador. */
export function isPreviewMode() {
  return new URLSearchParams(location.search).get('preview') === '1';
}

export async function loadSiteData() {
  const raw = await loadPublishedData();
  let source = raw;
  let preview = false;
  if (isPreviewMode()) {
    const draft = storage.get(CONFIG.storage.draft);
    if (draft && draft.data) {
      source = { ...raw, ...clone(draft.data) };
      preview = true;
      // fotos e vídeos escolhidos no painel e ainda não publicados: usa a cópia guardada neste navegador
      if (Array.isArray(draft.pendingImages) && draft.pendingImages.length) {
        source = await usePendingFiles(source, draft.pendingImages.map((p) => p.target));
      }
    }
  }
  return { ...normalizeAll(source), preview };
}

async function usePendingFiles(source, paths) {
  const urls = new Map();
  for (const path of paths) {
    const blob = await pendingBlobs.get(path);
    if (blob) urls.set(path, URL.createObjectURL(blob));
  }
  if (!urls.size) return source;
  const swap = (v) => {
    if (typeof v === 'string') return urls.get(v) || v;
    if (Array.isArray(v)) return v.map(swap);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swap(x)]));
    return v;
  };
  return swap(source);
}

export function normalizeAll(raw) {
  return {
    store: normalizeStore(raw.store || {}),
    categories: normalizeCategories(raw.categories || {}),
    products: normalizeProducts(raw.products || {}, normalizeProductDefaults(raw.store?.productDefaults)),
    testimonials: normalizeTestimonials(raw.testimonials || {}),
  };
}

/* ---------------- Normalização (preenche padrões) ---------------- */
const arr = (v) => (Array.isArray(v) ? v : []);
const str = (v, d = '') => (typeof v === 'string' ? v : d);
const bool = (v, d) => (typeof v === 'boolean' ? v : d);

export function normalizeImage(img) {
  if (!img) return null;
  if (typeof img === 'string') return { src: img, alt: '' };
  if (!img.src) return null;
  return { src: str(img.src), alt: str(img.alt), width: Number(img.width) || undefined, height: Number(img.height) || undefined, credit: str(img.credit) };
}

/* Vídeo do produto:
   { type: 'file', src: 'assets/videos/...mp4', poster: {src,...}, title }  (vídeo curto hospedado no site)
   { type: 'youtube', url: 'https://youtu.be/...', title }                 (vídeo longo no YouTube/Vimeo) */
export function normalizeVideo(v) {
  if (!v || typeof v !== 'object') return null;
  const title = str(v.title);
  if (v.type === 'file') {
    if (!str(v.src).trim()) return null;
    return { type: 'file', src: str(v.src).trim(), poster: normalizeImage(v.poster), title, width: Number(v.width) || undefined, height: Number(v.height) || undefined };
  }
  const url = str(v.url).trim();
  const parsed = parseVideo(url);
  if (!parsed || !parsed.embed) return null;
  return { type: 'youtube', url, title, provider: parsed.provider, embed: parsed.embed, thumb: parsed.thumb || '', vertical: !!parsed.vertical };
}

export function normalizeStore(s) {
  const company = s.company || {};
  const contact = s.contact || {};
  const settings = s.settings || {};
  return {
    ...s,
    demo: bool(s.demo, false),
    company: {
      name: str(company.name, 'Loja'),
      tagline: str(company.tagline),
      logo: normalizeImage(company.logo),
      logoDark: normalizeImage(company.logoDark),
      commercialInfo: arr(company.commercialInfo).map(String),
    },
    contact: {
      whatsapp: str(contact.whatsapp),
      whatsappDisplay: str(contact.whatsappDisplay),
      whatsappDemo: bool(contact.whatsappDemo, false),
      instagram: str(contact.instagram),
      instagramUrl: str(contact.instagramUrl),
      email: str(contact.email),
    },
    address: { demo: false, ...(s.address || {}) },
    hours: arr(s.hours).filter((x) => x && (x.days || x.hours)),
    hero: s.hero || {},
    about: { paragraphs: [], process: [], differentials: [], ...(s.about || {}) },
    howTo: { steps: [], ...(s.howTo || {}) },
    paymentNotice: str(s.paymentNotice),
    physicalStore: { images: [], ...(s.physicalStore || {}) },
    ringSize: normalizeRingSize(s.ringSize),
    paymentInfo: {
      enabled: bool(s.paymentInfo?.enabled, true),
      eyebrow: str(s.paymentInfo?.eyebrow, 'Pagamento e entrega'),
      title: str(s.paymentInfo?.title, 'Nenhum pagamento é feito pelo site'),
      text: str(s.paymentInfo?.text),
      steps: arr(s.paymentInfo?.steps).filter((x) => x && (x.title || x.text)).map((x) => ({ title: str(x.title), text: str(x.text) })),
    },
    faq: normalizeFaq(s.faq),
    testimonialsSection: s.testimonialsSection || {},
    seo: s.seo || {},
    settings: {
      currency: str(settings.currency, 'BRL'),
      // tema padrão: system | dark | light (aceita o formato antigo defaultTheme + respectSystemTheme)
      themeMode: ['system', 'dark', 'light'].includes(settings.themeMode) ? settings.themeMode
        : settings.respectSystemTheme === false ? (settings.defaultTheme === 'light' ? 'light' : 'dark') : 'system',
      whatsappGreeting: str(settings.whatsappGreeting, 'Olá! Montei um pedido pelo site e gostaria de um orçamento:'),
      noPriceLabel: str(settings.noPriceLabel, 'Consulte pelo WhatsApp'),
      askCustomerName: bool(settings.askCustomerName, true),
      catalogView: settings.catalogView === 'list' ? 'list' : 'grid',
    },
    productDefaults: normalizeProductDefaults(s.productDefaults),
  };
}

/* ---------------- Seções: numeração e dúvidas ---------------- */
function normalizeRingSize(r) {
  r = r || {};
  const m = r.manual || {};
  return {
    enabled: bool(r.enabled, true),
    eyebrow: str(r.eyebrow, 'Numeração'),
    title: str(r.title, 'Como descobrir a numeração do seu dedo'),
    intro: str(r.intro),
    inStore: { title: str(r.inStore?.title, 'Na nossa loja'), text: str(r.inStore?.text) },
    jeweler: { title: str(r.jeweler?.title, 'Em uma joalheria de sua confiança'), text: str(r.jeweler?.text) },
    manual: {
      title: str(m.title, 'Medindo em casa'),
      intro: str(m.intro),
      steps: arr(m.steps).filter((x) => x && (x.title || x.text)).map((x) => ({ title: str(x.title), text: str(x.text), image: normalizeImage(x.image) })),
      note: str(m.note),
      video: { url: str(m.video?.url).trim(), title: str(m.video?.title, 'Como medir o dedo em casa') },
    },
  };
}
function normalizeFaq(f) {
  f = f || {};
  return {
    enabled: bool(f.enabled, true),
    demo: bool(f.demo, false),
    eyebrow: str(f.eyebrow, 'Dúvidas'),
    title: str(f.title, 'Perguntas frequentes'),
    intro: str(f.intro),
    items: arr(f.items).filter((x) => x && x.question && x.answer).map((x) => ({ question: str(x.question), answer: str(x.answer) })),
  };
}

/* ---------------- Padrões de produto ----------------
   store.productDefaults guarda numerações, acabamentos e gravação usados por
   todos os produtos que escolherem "padrão". Cada valor "add"/"price" é um
   acréscimo POR PEÇA em reais (vazio = sem acréscimo). */
const money = (v) => { const n = num(v); return n !== null && n > 0 ? n : 0; };
/* Como o acréscimo é cobrado: "unit" = por unidade (no par, 2×) ou "pair" = por par (1×) */
const per = (v) => (v === 'pair' ? 'pair' : 'unit');

function normalizeSizeList(list) {
  return arr(list)
    .map((x) => (typeof x === 'object' && x ? { size: str(String(x.size ?? '')).trim(), add: money(x.add) } : { size: String(x ?? '').trim(), add: 0 }))
    .filter((x) => x.size);
}
function normalizeWidthList(list) {
  return arr(list)
    .map((x) => (typeof x === 'object' && x ? { width: String(x.width ?? '').trim(), add: money(x.add) } : { width: String(x ?? '').trim(), add: 0 }))
    .filter((x) => x.width);
}
function normalizeFinishList(list) {
  return arr(list)
    .filter((f) => f && (f.id || f.label))
    .map((f) => ({ id: String(f.id || slugify(f.label)), label: str(f.label, f.id), description: str(f.description), add: money(f.add), per: per(f.per) }));
}
function normalizeEngraving(e = {}) {
  return {
    enabled: bool(e.enabled, false),
    maxLength: Math.max(1, Number(e.maxLength) || 20),
    perPiece: bool(e.perPiece, true),
    price: money(e.price),
    pricePer: per(e.pricePer),
  };
}

/* Opcionais (Forro Inox, Pedra brilhante): desligados até serem ativados no painel */
function normalizeExtra(e) {
  return {
    enabled: bool(e?.enabled, false),
    price: money(e?.price),
    pricePer: per(e?.pricePer),
    description: bool(e?.showDescription, true) ? str(e?.description).trim() : '',
  };
}

/* Formas de entrega (valem para todos os produtos) */
function normalizeDelivery(dl = {}) {
  dl = dl || {};
  const opt = (o, label, description) => ({ enabled: bool(o?.enabled, true), label: str(o?.label, label) || label, description: str(o?.description, description) });
  return [
    { id: 'pickup', ...opt(dl.pickup, 'Retirar na loja', 'Você retira a peça pronta na nossa loja.') },
    { id: 'ship', ...opt(dl.ship, 'Combinar envio pelo WhatsApp', 'Combinamos com você a forma e o valor do envio.') },
  ].filter((o) => o.enabled);
}

export function normalizeProductDefaults(d = {}) {
  d = d || {};
  return {
    sizes: normalizeSizeList(d.sizes),
    sizesAddPer: per(d.sizesAddPer),
    allowUnknownSize: bool(d.allowUnknownSize, true),
    widths: normalizeWidthList(d.widths),
    widthsAddPer: per(d.widthsAddPer),
    delivery: normalizeDelivery(d.delivery),
    finishes: normalizeFinishList(d.finishes),
    engraving: normalizeEngraving({ enabled: true, ...(d.engraving || {}) }),
    ...Object.fromEntries(EXTRAS.map(({ id }) => [id, normalizeExtra(d[id])])),
  };
}

/** Lê o modo de uma opção do produto: 'default' | 'custom' | 'none'.
 *  Aceita o formato antigo (lista/objeto direto = personalizado). */
export function optionMode(value, { allowNone = false } = {}) {
  if (value === 'default' || value?.mode === 'default') return 'default';
  if (allowNone && value?.mode === 'none') return 'none';
  return value === undefined || value === null ? 'default' : 'custom';
}

function resolveOptions(o, defs) {
  const sizesMode = optionMode(o.sizes);
  const finishMode = optionMode(o.finishes, { allowNone: true });
  const engMode = optionMode(o.engraving, { allowNone: true });
  // largura (mm): opcional — sem configuração = não exibe
  const widthMode = o.widths === undefined || o.widths === null ? 'none' : optionMode(o.widths, { allowNone: true });
  const sizesCustom = Array.isArray(o.sizes) ? { list: o.sizes, allowUnknownSize: o.allowUnknownSize } : (o.sizes || {});
  const finishCustom = Array.isArray(o.finishes) ? o.finishes : o.finishes?.list;
  return {
    allowUnit: bool(o.allowUnit, true),
    allowPair: bool(o.allowPair, false),
    sizes: sizesMode === 'default' ? defs.sizes : normalizeSizeList(sizesCustom.list),
    allowUnknownSize: sizesMode === 'default' ? defs.allowUnknownSize : bool(sizesCustom.allowUnknownSize, true),
    sizesAddPer: sizesMode === 'default' ? defs.sizesAddPer : per(sizesCustom.addPer),
    widths: widthMode === 'default' ? defs.widths : widthMode === 'none' ? [] : normalizeWidthList(o.widths?.list),
    widthsAddPer: widthMode === 'default' ? defs.widthsAddPer : per(o.widths?.addPer),
    finishes: finishMode === 'default' ? defs.finishes : finishMode === 'none' ? [] : normalizeFinishList(finishCustom),
    engraving: engMode === 'default' ? defs.engraving : engMode === 'none' ? normalizeEngraving({ enabled: false }) : normalizeEngraving(o.engraving),
    // opcionais oferecidos neste produto, já com nome, valor e descrição
    extras: EXTRAS.map(({ id, label }) => {
      const mode = optionMode(o[id], { allowNone: true });
      return { id, label, ...(mode === 'default' ? defs[id] : normalizeExtra(mode === 'none' ? null : o[id])) };
    }).filter((x) => x.enabled),
    notes: bool(o.notes, true),
    delivery: defs.delivery,
    modes: { sizes: sizesMode, widths: widthMode, finishes: finishMode, engraving: engMode },
  };
}

export function normalizeCategories(c) {
  return arr(c.categories)
    .filter((x) => x && x.id)
    .map((x, i) => ({
      id: String(x.id),
      name: str(x.name, x.id),
      description: str(x.description),
      image: normalizeImage(x.image),
      active: bool(x.active, true),
      order: Number.isFinite(Number(x.order)) ? Number(x.order) : i,
    }))
    .sort((a, b) => a.order - b.order);
}

export function normalizeProducts(p, defaults = normalizeProductDefaults()) {
  return arr(p.products)
    .filter((x) => x && x.id)
    .map((x, i) => {
      const o = x.options || {};
      return {
        ...x,
        id: String(x.id),
        demo: bool(x.demo, false),
        active: bool(x.active, true),
        featured: bool(x.featured, false),
        order: Number.isFinite(Number(x.order)) ? Number(x.order) : i,
        createdAt: str(x.createdAt),
        name: str(x.name, x.id),
        category: str(x.category),
        shortDescription: str(x.shortDescription),
        description: str(x.description),
        highlights: arr(x.highlights).map(String),
        availability: ['available', 'on-demand', 'unavailable'].includes(x.availability) ? x.availability : 'available',
        images: arr(x.images).map(normalizeImage).filter(Boolean),
        videos: arr(x.videos).map(normalizeVideo).filter(Boolean),
        specs: arr(x.specs).filter((s) => s && s.label),
        additionalInfo: str(x.additionalInfo),
        options: resolveOptions(o, defaults),
        pricing: normalizePricing(x.pricing),
      };
    })
    .sort((a, b) => a.order - b.order);
}

/* pricing.mode: "consult" (sem preço, mostra pricing.label ou o texto padrão)
   ou "price" (preço base por unidade/par + acréscimos das opções).
   Os modos antigos (none/info/fixed/variant/computed) são convertidos. */
export function normalizePricing(p) {
  const legacyPriced = ['fixed', 'variant', 'computed'].includes(p?.mode);
  const mode = p?.mode === 'price' || legacyPriced ? 'price' : 'consult';
  return {
    mode,
    label: str(p?.label),
    unit: num(p?.unit),
    pair: num(p?.pair),
  };
}
function num(v) {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function normalizeTestimonials(t) {
  return arr(t.testimonials)
    .filter((x) => x && x.id && x.image)
    .map((x, i) => ({
      id: String(x.id),
      image: normalizeImage(x.image),
      title: str(x.title),
      description: str(x.description),
      active: bool(x.active, true),
      demo: bool(x.demo, false),
      order: Number.isFinite(Number(x.order)) ? Number(x.order) : i,
    }))
    .filter((x) => x.image)
    .sort((a, b) => a.order - b.order);
}

/* ---------------- Validação (usada na importação do painel) ---------------- */
export function detectDataKey(json, filename = '') {
  const name = filename.toLowerCase();
  for (const key of DATA_KEYS) if (name.includes(key)) return key;
  if (Array.isArray(json?.products)) return 'products';
  if (Array.isArray(json?.categories)) return 'categories';
  if (Array.isArray(json?.testimonials)) return 'testimonials';
  if (json?.company) return 'store';
  return null;
}

export function validateData(key, json) {
  const errors = [];
  const warnings = [];
  if (!json || typeof json !== 'object' || Array.isArray(json)) {
    return { errors: ['O conteúdo não é um objeto JSON válido.'], warnings };
  }
  const checkIds = (list, label) => {
    const seen = new Set();
    list.forEach((item, i) => {
      if (!item || typeof item !== 'object') { errors.push(`${label} nº ${i + 1} está em formato inválido.`); return; }
      if (!item.id) errors.push(`${label} nº ${i + 1} está sem identificador (id).`);
      else if (seen.has(item.id)) errors.push(`Identificador repetido: "${item.id}".`);
      else seen.add(item.id);
    });
  };
  if (key === 'products') {
    if (!Array.isArray(json.products)) errors.push('Campo "products" (lista de produtos) não encontrado.');
    else {
      checkIds(json.products, 'Produto');
      json.products.forEach((p) => {
        if (p && !p.name) warnings.push(`Produto "${p.id}" está sem nome.`);
        if (p && (!Array.isArray(p.images) || !p.images.length)) warnings.push(`Produto "${p.id}" está sem fotos.`);
        if (p?.options && p.options.allowUnit === false && p.options.allowPair === false) errors.push(`Produto "${p.id}" não permite unidade nem par.`);
      });
    }
  } else if (key === 'categories') {
    if (!Array.isArray(json.categories)) errors.push('Campo "categories" (lista de categorias) não encontrado.');
    else checkIds(json.categories, 'Categoria');
  } else if (key === 'testimonials') {
    if (!Array.isArray(json.testimonials)) errors.push('Campo "testimonials" (lista de depoimentos) não encontrado.');
    else {
      checkIds(json.testimonials, 'Depoimento');
      json.testimonials.forEach((t) => { if (t && !t.image) errors.push(`Depoimento "${t.id}" está sem imagem.`); });
    }
  } else if (key === 'store') {
    if (!json.company || !json.company.name) errors.push('Nome da empresa (company.name) não encontrado.');
    if (!json.contact) warnings.push('Bloco de contato (contact) não encontrado.');
  } else {
    errors.push('Tipo de arquivo não reconhecido.');
  }
  return { errors, warnings };
}
