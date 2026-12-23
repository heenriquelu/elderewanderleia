/* =========================================================================
   PAINEL ADMINISTRATIVO (#admin)
   -------------------------------------------------------------------------
   Funciona 100% no navegador, sem servidor:
   1. Carrega os JSON (direto do repositório quando o GitHub está conectado).
   2. As edições ficam em um RASCUNHO salvo no localStorage deste navegador.
   3. "Publicar" grava os arquivos no repositório pela API do GitHub, usando
      o token guardado só neste navegador (veja js/github.js).
   4. "Backup" exporta/importa os .json (ou um .zip com todos).
   ========================================================================= */
import { CONFIG, DATA_KEYS, EXTRAS } from './config.js';
import { $, h, icon, storage, clone, slugify, toast, debounce, assetUrl, formatDateTime, normalizeSearch, lockScroll, unlockScroll, formatCurrency } from './utils.js';
import { loadPublishedData, validateData, detectDataKey, optionMode } from './data.js';
import { createZip, readZip } from './zip.js';
import { applyTheme, currentTheme } from './theme.js';
import * as gh from './github.js';
import { optimizeImage, squareIcon, pendingBlobs, prepareVideo, VIDEO_MAX_BYTES } from './media.js';
import { parseVideo } from './video.js';

/* ------------------------------------------------------------------ estado */
let root;
let main;
let statusEl;
let navEl;
let opened = false;
let base = null; // dados publicados
let data = null; // rascunho em edição
let meta = { savedAt: null, baseHash: '', exported: {}, pendingImages: [] };
let conflict = false;
let section = 'overview';
const objectUrls = new Map(); // caminho → prévia local (não é salvo)
const pendingFiles = new Map(); // caminho → arquivo otimizado aguardando publicação
let baseSource = 'site'; // 'github' quando os dados vieram direto do repositório
let deploy = null; // acompanhamento da última publicação

const FILE_LABEL = {
  store: 'data/store.json',
  products: 'data/products.json',
  categories: 'data/categories.json',
  testimonials: 'data/testimonials.json',
};

const SECTIONS = [
  { id: 'overview', label: 'Visão geral', icon: 'grid' },
  { id: 'company', label: 'Informações da empresa', icon: 'building' },
  { id: 'identity', label: 'Identidade visual', icon: 'palette' },
  { id: 'products', label: 'Produtos', icon: 'ring' },
  { id: 'defaults', label: 'Padrões dos produtos', icon: 'list' },
  { id: 'categories', label: 'Categorias', icon: 'tag' },
  { id: 'testimonials', label: 'Depoimentos', icon: 'quote' },
  { id: 'store', label: 'Loja física', icon: 'store' },
  { id: 'sizing', label: 'Medidas do dedo', icon: 'ring' },
  { id: 'faq', label: 'Dúvidas frequentes', icon: 'info' },
  { id: 'settings', label: 'Configurações gerais', icon: 'settings' },
  { id: 'publish', label: 'Publicar no site', icon: 'upload' },
  { id: 'export', label: 'Backup (exportar/importar)', icon: 'download' },
];

const hash = (v) => {
  const s = JSON.stringify(v ?? null);
  let x = 5381;
  for (let i = 0; i < s.length; i++) x = ((x << 5) + x + s.charCodeAt(i)) | 0;
  return (x >>> 0).toString(36) + s.length.toString(36);
};

/* ------------------------------------------------------------------ abrir/fechar */
export function isOpen() {
  return opened;
}

export async function open() {
  if (opened) return;
  opened = true;
  build();
  root.hidden = false;
  document.body.classList.add('is-admin');
  lockScroll();
  document.title = 'Painel administrativo';
  window.addEventListener('beforeunload', beforeUnload);
  main.replaceChildren(h('p', { class: 'loading' }, h('span', { class: 'spinner' }), 'Carregando dados publicados…'));
  try {
    base = await loadBase();
  } catch (err) {
    main.replaceChildren(h('div', { class: 'notice notice--warn' }, icon('alert'), h('p', {}, err.message)));
    return;
  }
  const draft = storage.get(CONFIG.storage.draft);
  const baseHash = hash(base);
  if (draft && draft.data && typeof draft.data === 'object') {
    data = { ...clone(base), ...draft.data };
    meta = { savedAt: draft.savedAt || null, baseHash: draft.baseHash || '', exported: draft.exported || {}, pendingImages: Array.isArray(draft.pendingImages) ? draft.pendingImages : [] };
    conflict = Boolean(meta.baseHash && meta.baseHash !== baseHash && changedKeys().length > 0);
  } else {
    data = clone(base);
    meta = { savedAt: null, baseHash, exported: {}, pendingImages: [] };
  }
  await restorePendingImages();
  renderNav();
  go(section);
}

/* Lê os dados direto do repositório quando o GitHub está conectado (sempre a
   versão mais recente); caso contrário, lê os arquivos publicados no site. */
async function loadBase() {
  if (gh.isConfigured()) {
    try {
      const entries = await Promise.all(DATA_KEYS.map(async (k) => [k, JSON.parse(await gh.readText(CONFIG.dataFiles[k]))]));
      baseSource = 'github';
      return Object.fromEntries(entries);
    } catch (err) {
      toast(`Não foi possível ler os dados do GitHub (${err.message}). Usando a versão do site.`, 'error', 7000);
    }
  }
  baseSource = 'site';
  return loadPublishedData();
}

async function restorePendingImages() {
  for (const p of meta.pendingImages) {
    if (pendingFiles.has(p.target)) continue;
    const blob = await pendingBlobs.get(p.target);
    if (blob) {
      pendingFiles.set(p.target, blob);
      objectUrls.set(p.target, URL.createObjectURL(blob));
    }
  }
}

function addPendingImage(path, blob, fileName, force = false) {
  const old = objectUrls.get(path);
  if (old) URL.revokeObjectURL(old);
  objectUrls.set(path, URL.createObjectURL(blob));
  pendingFiles.set(path, blob);
  pendingBlobs.put(path, blob);
  meta.pendingImages = meta.pendingImages.filter((p) => p.target !== path).concat({ file: fileName, target: path, size: blob.size, force });
}

export function close() {
  if (!opened) return;
  opened = false;
  root.hidden = true;
  document.body.classList.remove('is-admin');
  unlockScroll();
  window.removeEventListener('beforeunload', beforeUnload);
  document.title = document.querySelector('meta[property="og:title"]')?.content || document.title;
}

function beforeUnload(e) {
  if (unexportedKeys().length || meta.pendingImages.length) {
    e.preventDefault();
    e.returnValue = '';
  }
}

/* ------------------------------------------------------------------ rascunho */
function changedKeys() {
  if (!data || !base) return [];
  return DATA_KEYS.filter((k) => JSON.stringify(data[k]) !== JSON.stringify(base[k]));
}
function unexportedKeys() {
  return changedKeys().filter((k) => meta.exported[k] !== hash(data[k]));
}

function persistDraft() {
  if (!changedKeys().length && !meta.pendingImages.length) {
    storage.remove(CONFIG.storage.draft);
    meta.savedAt = null;
  } else {
    meta.savedAt = Date.now();
    if (!meta.baseHash || !conflict) meta.baseHash = hash(base);
    const ok = storage.set(CONFIG.storage.draft, { version: 1, savedAt: meta.savedAt, baseHash: meta.baseHash, exported: meta.exported, pendingImages: meta.pendingImages, data });
    if (!ok) toast('Não foi possível salvar o rascunho neste navegador (armazenamento cheio ou bloqueado). Publique ou exporte para não perder as alterações.', 'error', 7000);
  }
  renderStatus();
}
const autosave = debounce(persistDraft, 500);

function changed() {
  renderStatus(true);
  autosave();
}

/* ------------------------------------------------------------------ estrutura */
function build() {
  if (root) return;
  statusEl = h('div', { class: 'admin-status', 'aria-live': 'polite' });
  navEl = h('nav', { class: 'admin-nav', 'aria-label': 'Áreas do painel' });
  main = h('div', { class: 'admin-main', role: 'main', tabindex: '-1' });
  const themeBtn = h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Alternar tema', onclick: () => { applyTheme(currentTheme() === 'dark' ? 'light' : 'dark'); themeBtn.replaceChildren(icon(currentTheme() === 'dark' ? 'moon' : 'sun')); } }, icon(currentTheme() === 'dark' ? 'moon' : 'sun'));
  root = h('div', { class: 'admin', id: 'admin', hidden: true },
    h('header', { class: 'admin-top' },
      h('div', { class: 'admin-top__brand' },
        h('img', { src: 'assets/logo/logo-horizontal.webp', alt: '', width: '700', height: '163', class: 'admin-top__logo' }),
        h('span', { class: 'admin-top__title' }, 'Painel administrativo')),
      statusEl,
      h('div', { class: 'admin-top__actions' },
        h('button', { class: 'btn btn--ghost btn--sm', type: 'button', 'aria-label': 'Salvar rascunho', onclick: () => { persistDraft(); toast('Rascunho salvo neste navegador. Para o site mudar, clique em “Publicar”.', 'info'); } }, icon('check'), h('span', { class: 'hide-sm' }, 'Salvar rascunho')),
        h('button', { class: 'btn btn--ghost btn--sm', type: 'button', 'aria-label': 'Abrir prévia do site com o rascunho', onclick: openPreview }, icon('eye'), h('span', { class: 'hide-sm' }, 'Prévia')),
        h('button', { class: 'btn btn--primary btn--sm', type: 'button', 'aria-label': 'Publicar no site', onclick: () => go('publish') }, icon('upload'), h('span', { class: 'hide-sm' }, 'Publicar')),
        themeBtn,
        h('a', { class: 'icon-btn', href: '#inicio', 'aria-label': 'Sair do painel e voltar ao site', title: 'Voltar ao site' }, icon('close')))),
    h('div', { class: 'admin-body' }, navEl, main));
  document.body.append(root);
}

function renderNav() {
  const select = h('select', { class: 'input admin-nav__select', 'aria-label': 'Escolher área do painel', onchange: (e) => go(e.target.value) },
    SECTIONS.map((s) => h('option', { value: s.id, selected: s.id === section }, s.label)));
  navEl.replaceChildren(
    select,
    h('ul', { class: 'admin-nav__list' }, SECTIONS.map((s) => h('li', {},
      h('button', { class: 'admin-nav__btn', type: 'button', 'aria-current': s.id === section ? 'page' : null, onclick: () => go(s.id) }, icon(s.icon), s.label)))));
}

function renderStatus(saving = false) {
  const count = changedKeys().length + meta.pendingImages.length;
  statusEl.replaceChildren(
    count
      ? h('button', { class: 'pill pill--warn pill--btn', type: 'button', onclick: () => go('publish') }, h('span', { class: 'dot' }), `${count} ${count === 1 ? 'alteração não publicada' : 'alterações não publicadas'}`)
      : deploy && deploy.state === 'waiting'
        ? h('span', { class: 'pill pill--ok' }, h('span', { class: 'dot' }), 'Publicado — site atualizando…')
        : h('span', { class: 'pill' }, h('span', { class: 'dot' }), 'Tudo publicado'),
    h('span', { class: 'admin-status__saved' }, saving ? 'Salvando rascunho…' : meta.savedAt ? `Rascunho salvo ${formatDateTime(meta.savedAt)}` : ''));
}

function go(id) {
  section = id;
  renderNav();
  renderStatus();
  const s = SECTIONS.find((x) => x.id === id) || SECTIONS[0];
  const views = { overview, company, identity, products, defaults: defaultsView, categories, testimonials, store: physicalStore, sizing: sizingView, faq: faqView, settings, publish: publishView, export: exportView };
  const content = views[s.id]();
  main.replaceChildren(...[
    conflict ? conflictBanner() : null,
    h('header', { class: 'admin-head' }, h('h1', {}, s.label)),
    content].filter(Boolean));
  main.scrollTop = 0;
  main.focus({ preventScroll: true });
}

function conflictBanner() {
  return h('div', { class: 'notice notice--warn admin-conflict' }, icon('alert'),
    h('div', {},
      h('p', {}, h('strong', {}, 'Os arquivos publicados mudaram depois que este rascunho foi criado. '), 'Se você publicar este rascunho, as alterações publicadas mais recentes serão substituídas.'),
      h('div', { class: 'admin-actions' },
        h('button', { class: 'btn btn--ghost btn--sm', type: 'button', onclick: () => { conflict = false; meta.baseHash = hash(base); persistDraft(); go(section); } }, 'Manter meu rascunho'),
        h('button', { class: 'btn btn--danger btn--sm', type: 'button', onclick: discardDraft }, 'Descartar rascunho e usar o publicado'))));
}

function discardDraft() {
  if (!window.confirm('Descartar todas as alterações do rascunho e voltar aos dados publicados? Esta ação não pode ser desfeita.')) return;
  data = clone(base);
  meta = { savedAt: null, baseHash: hash(base), exported: {}, pendingImages: [] };
  conflict = false;
  storage.remove(CONFIG.storage.draft);
  pendingFiles.clear();
  pendingBlobs.clear();
  toast('Rascunho descartado. Dados publicados recarregados.', 'info');
  go(section);
}

function openPreview() {
  persistDraft();
  window.open(`${location.pathname}?preview=1#inicio`, '_blank');
}

/* ================================================================== FORM BUILDER
   Campos: { type, path, label, hint, required, placeholder, options, fields, ... }
   type: text | textarea | number | checkbox | select | list | image | repeater | heading | custom */
const getPath = (obj, path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
function setPath(obj, path, value) {
  const keys = path.split('.');
  let o = obj;
  keys.slice(0, -1).forEach((k) => {
    if (o[k] == null || typeof o[k] !== 'object') o[k] = {};
    o = o[k];
  });
  o[keys[keys.length - 1]] = value;
}

let fieldSeq = 0;
function form(target, fields, onChange) {
  return h('div', { class: 'aform' }, fields.map((f) => field(target, f, onChange)));
}

function field(target, f, onChange) {
  const id = `af-${++fieldSeq}`;
  const value = f.path ? getPath(target, f.path) : undefined;
  const label = (txt = f.label) => h('label', { class: 'field__label', for: id }, txt, f.required ? h('span', { class: 'req' }, ' *') : null);
  const hint = f.hint ? h('p', { class: 'afield__hint' }, f.hint) : null;
  const set = (v) => { setPath(target, f.path, v); onChange?.(f.path, v); };
  const wrap = (...children) => h('div', { class: `field afield ${f.wide ? 'afield--wide' : ''}`, 'data-path': f.path || null }, ...children);

  switch (f.type) {
    case 'heading':
      return h('div', { class: 'afield--wide aform__heading' }, h('h3', {}, f.label), f.hint ? h('p', { class: 'afield__hint' }, f.hint) : null);
    case 'custom':
      return h('div', { class: 'afield--wide' }, f.render(target, onChange));
    case 'textarea':
      return wrap(label(), h('textarea', { id, class: 'input', rows: f.rows || 4, placeholder: f.placeholder || null, maxlength: f.maxlength || null, oninput: (e) => set(e.target.value) }, value ?? ''), hint);
    case 'number':
      return wrap(label(), h('input', { id, class: 'input', type: 'number', step: f.step || 'any', min: f.min ?? null, value: value ?? '', placeholder: f.placeholder || null,
        oninput: (e) => set(e.target.value === '' ? null : Number(e.target.value)) }), hint);
    case 'checkbox':
      return h('div', { class: `afield afield--check ${f.wide ? 'afield--wide' : ''}` },
        h('label', { class: 'switch' },
          h('input', { id, type: 'checkbox', role: 'switch', checked: !!value, onchange: (e) => { set(e.target.checked); f.onToggle?.(e.target.checked); } }),
          h('span', { class: 'switch__track', 'aria-hidden': 'true' }),
          h('span', { class: 'switch__label' }, f.label)),
        hint);
    case 'select':
      return wrap(label(), h('select', { id, class: 'input', onchange: (e) => { set(e.target.value); f.onSelect?.(e.target.value); } },
        f.options.map((o) => h('option', { value: o.value, selected: String(value ?? '') === String(o.value) }, o.label))), hint);
    case 'list':
      return wrap(label(), h('textarea', { id, class: 'input', rows: f.rows || 4, placeholder: f.placeholder || 'Um item por linha',
        oninput: (e) => set(e.target.value.split('\n').map((s) => s.trim()).filter(Boolean)) }, Array.isArray(value) ? value.join('\n') : ''), hint || h('p', { class: 'afield__hint' }, 'Um item por linha.'));
    case 'image':
      return imageField(target, f, onChange);
    case 'repeater':
      return repeater(target, f, onChange);
    default:
      return wrap(label(), h('input', { id, class: 'input', type: f.inputType || 'text', value: value ?? '', placeholder: f.placeholder || null, maxlength: f.maxlength || null, autocomplete: 'off',
        oninput: (e) => set(f.transform ? f.transform(e.target.value) : e.target.value), onblur: f.onBlur || null }), hint);
  }
}

/* Lista de objetos com adicionar / remover / reordenar */
function repeater(target, f, onChange) {
  if (!Array.isArray(getPath(target, f.path))) setPath(target, f.path, []);
  const list = getPath(target, f.path);
  const box = h('div', { class: 'afield--wide repeater' });
  const draw = () => {
    box.replaceChildren(
      h('div', { class: 'repeater__head' }, h('h4', {}, f.label), f.hint ? h('p', { class: 'afield__hint' }, f.hint) : null),
      ...(list.length ? [] : [h('p', { class: 'muted small' }, 'Nenhum item.')]),
      ...list.map((item, i) => h('div', { class: 'repeater__item' },
        h('div', { class: 'repeater__bar' },
          h('span', { class: 'repeater__num' }, `${f.itemLabel || 'Item'} ${i + 1}`),
          h('div', { class: 'repeater__tools' },
            h('button', { class: 'icon-btn icon-btn--sm', type: 'button', 'aria-label': 'Mover para cima', disabled: i === 0, onclick: () => { [list[i - 1], list[i]] = [list[i], list[i - 1]]; onChange?.(); draw(); } }, icon('up')),
            h('button', { class: 'icon-btn icon-btn--sm', type: 'button', 'aria-label': 'Mover para baixo', disabled: i === list.length - 1, onclick: () => { [list[i + 1], list[i]] = [list[i], list[i + 1]]; onChange?.(); draw(); } }, icon('down')),
            h('button', { class: 'icon-btn icon-btn--sm icon-btn--danger', type: 'button', 'aria-label': 'Remover item', onclick: () => { if (window.confirm('Remover este item?')) { list.splice(i, 1); onChange?.(); draw(); } } }, icon('trash')))),
        form(item, f.fields, onChange))),
      h('button', { class: 'btn btn--ghost btn--sm', type: 'button', onclick: () => { list.push(clone(f.newItem) || {}); onChange?.(); draw(); } }, icon('plus'), f.addLabel || 'Adicionar'));
  };
  draw();
  return box;
}

/* Imagem: caminho relativo, arquivo local (prévia) ou URL externa */
function imageField(target, f, onChange) {
  const folder = f.folder || 'assets/images';
  const box = h('div', { class: `afield--wide imagefield ${f.compact ? 'imagefield--compact' : ''}` });
  const draw = () => {
    const imgObj = getPath(target, f.path);
    const src = imgObj?.src || '';
    const set = (patch) => {
      const next = { ...(getPath(target, f.path) || {}), ...patch };
      if (!next.src) setPath(target, f.path, null);
      else setPath(target, f.path, next);
      onChange?.();
    };
    const preview = h('div', { class: 'imagefield__preview' });
    const showPreview = () => {
      preview.replaceChildren();
      const current = getPath(target, f.path)?.src;
      if (!current) { preview.append(h('span', { class: 'muted small' }, 'Sem imagem')); return; }
      const im = h('img', { src: objectUrls.get(current) || assetUrl(current), alt: '' });
      im.addEventListener('error', () => preview.replaceChildren(h('span', { class: 'imagefield__missing' }, icon('alert'), 'Imagem não encontrada. Escolha o arquivo novamente.')));
      preview.append(im);
    };
    const pathInput = h('input', { class: 'input', type: 'text', value: src, placeholder: `${folder}/nome-da-foto.webp ou https://...`, 'aria-label': `${f.label}: caminho ou URL`,
      onchange: (e) => { set({ src: e.target.value.trim() }); showPreview(); } });
    const file = h('input', { type: 'file', accept: 'image/*', class: 'sr-only', 'aria-label': `${f.label}: escolher arquivo`,
      onchange: async (e) => {
        const fl = e.target.files?.[0];
        e.target.value = '';
        if (!fl) return;
        let out;
        try {
          out = await optimizeImage(fl, { maxSize: f.maxSize || 1600 });
        } catch (err) {
          toast(err.message, 'error');
          return;
        }
        // sufixo curto evita sobrescrever outra foto com o mesmo nome
        const baseName = (slugify(fl.name.replace(/\.[^.]+$/, '')) || 'imagem').slice(0, 40);
        const path = `${folder}/${baseName}-${Math.random().toString(36).slice(2, 6)}.${out.ext}`;
        addPendingImage(path, out.blob, fl.name);
        set({ src: path, width: out.width, height: out.height });
        const kb = Math.round(out.blob.size / 1024);
        toast(`Foto otimizada (${out.width}×${out.height}, ${kb} KB). Ela será enviada ao publicar.`, 'success', 4000);
        changed();
        draw();
      } });
    const pending = meta.pendingImages.find((p) => p.target === src);
    const connected = gh.isConfigured();
    box.replaceChildren(
      h('div', { class: 'imagefield__head' }, h('span', { class: 'field__label' }, f.label, f.required ? h('span', { class: 'req' }, ' *') : null)),
      h('div', { class: 'imagefield__grid' },
        preview,
        h('div', { class: 'imagefield__inputs' },
          pathInput,
          h('div', { class: 'admin-actions' },
            h('label', { class: 'btn btn--ghost btn--sm' }, icon('upload'), 'Escolher do computador', file),
            src ? h('button', { class: 'link-btn link-btn--danger', type: 'button', onclick: () => { setPath(target, f.path, null); onChange?.(); draw(); } }, icon('trash'), 'Remover') : null),
          pending ? h('p', { class: 'afield__hint afield__hint--warn' }, icon('upload'), connected ? 'Foto nova: será enviada ao site quando você clicar em “Publicar”.' : `Foto nova: conecte o GitHub em “Publicar no site” (ou copie “${pending.file}” para ${pending.target}).`) : null,
          f.noAlt ? null : h('input', { class: 'input', type: 'text', value: imgObj?.alt || '', placeholder: 'Descrição da imagem (texto alternativo)', 'aria-label': `${f.label}: descrição`, oninput: (e) => set({ alt: e.target.value }) }),
          f.credit ? h('input', { class: 'input', type: 'text', value: imgObj?.credit || '', placeholder: 'Crédito/licença (opcional)', 'aria-label': `${f.label}: crédito`, oninput: (e) => set({ credit: e.target.value }) }) : null,
          h('p', { class: 'afield__hint' }, 'Escolha a foto do computador ou celular: ela é otimizada automaticamente (até 1600 px, WebP). Também aceita o caminho de um arquivo do site ou uma URL externa.'))));
    showPreview();
  };
  draw();
  return box;
}

/* Vídeo do produto: arquivo curto (enviado ao site) ou link do YouTube/Vimeo */
const formatSize = (bytes) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.round((bytes || 0) / 1024)} KB`);

function videoItemEditor(v, onChange, folder = 'assets/videos/products') {
  const box = h('div', { class: 'aform videofield' });
  const draw = () => {
    const type = v.type === 'youtube' ? 'youtube' : 'file';
    const typeSel = h('select', { class: 'input', 'aria-label': 'Tipo de vídeo', onchange: (e) => {
      v.type = e.target.value;
      if (v.type === 'youtube') { delete v.src; delete v.poster; delete v.width; delete v.height; v.url = v.url || ''; } else { delete v.url; v.src = v.src || ''; }
      onChange?.(); draw();
    } },
    h('option', { value: 'file', selected: type === 'file' }, `Vídeo curto (arquivo até ${Math.round(VIDEO_MAX_BYTES / 1024 / 1024)} MB)`),
    h('option', { value: 'youtube', selected: type === 'youtube' }, 'Link do YouTube / Vimeo (vídeo longo)'));
    const title = h('input', { class: 'input', type: 'text', value: v.title || '', placeholder: 'Ex.: Aliança girando na luz natural', 'aria-label': 'Título do vídeo (opcional)', oninput: (e) => { v.title = e.target.value; onChange?.(); } });
    const head = [
      h('div', { class: 'field afield' }, h('span', { class: 'field__label' }, 'Tipo'), typeSel),
      h('div', { class: 'field afield' }, h('span', { class: 'field__label' }, 'Título (opcional)'), title),
    ];
    box.replaceChildren(...head, type === 'youtube' ? linkPart() : filePart());
  };

  const linkPart = () => {
    const status = h('p', { class: 'afield__hint', 'aria-live': 'polite' });
    const thumb = h('div', { class: 'imagefield__preview' });
    const show = () => {
      const pv = parseVideo(v.url);
      const ok = pv && pv.embed;
      status.className = `afield__hint ${ok ? 'afield__hint--ok' : v.url ? 'afield__hint--warn' : ''}`;
      status.replaceChildren(!v.url ? 'Cole o link do vídeo (ex.: https://www.youtube.com/watch?v=… ou https://youtu.be/…).'
        : ok ? `✓ Vídeo do ${pv.label} reconhecido${pv.vertical ? ' (vertical/Shorts)' : ''}.`
          : 'Link não reconhecido. Use um link do YouTube ou do Vimeo.');
      thumb.replaceChildren(pv?.thumb ? h('img', { src: pv.thumb, alt: '' }) : h('span', { class: 'muted small' }, ok ? pv.label : 'Sem vídeo'));
    };
    const input = h('input', { class: 'input', type: 'url', inputmode: 'url', value: v.url || '', placeholder: 'https://www.youtube.com/watch?v=…', autocomplete: 'off', 'aria-label': 'Link do vídeo',
      oninput: (e) => { v.url = e.target.value.trim(); show(); onChange?.(); } });
    show();
    return h('div', { class: 'afield--wide imagefield' },
      h('div', { class: 'imagefield__grid' }, thumb, h('div', { class: 'imagefield__inputs' }, input, status)));
  };

  const filePart = () => {
    const src = v.src || '';
    const preview = h('div', { class: 'imagefield__preview videofield__preview' });
    if (src) {
      const vid = h('video', { src: objectUrls.get(src) || assetUrl(src), controls: true, playsinline: true, preload: 'metadata', poster: v.poster?.src ? (objectUrls.get(v.poster.src) || assetUrl(v.poster.src)) : null });
      vid.muted = true;
      vid.addEventListener('error', () => preview.replaceChildren(h('span', { class: 'imagefield__missing' }, icon('alert'), 'Vídeo não encontrado. Escolha o arquivo novamente.')));
      preview.append(vid);
    } else preview.append(h('span', { class: 'muted small' }, 'Sem vídeo'));
    const progress = h('p', { class: 'afield__hint', 'aria-live': 'polite' });
    const file = h('input', { type: 'file', accept: 'video/mp4,video/webm,video/quicktime,.mp4,.m4v,.webm,.mov', class: 'sr-only', 'aria-label': 'Escolher vídeo',
      onchange: async (e) => {
        const fl = e.target.files?.[0];
        e.target.value = '';
        if (!fl) return;
        progress.textContent = 'Verificando o vídeo…';
        let out;
        try {
          out = await prepareVideo(fl);
        } catch (err) {
          progress.textContent = '';
          toast(err.message, 'error', 9000);
          return;
        }
        const baseName = (slugify(fl.name.replace(/\.[^.]+$/, '')) || 'video').slice(0, 40);
        const stem = `${baseName}-${Math.random().toString(36).slice(2, 6)}`;
        const path = `${folder}/${stem}.${out.ext}`;
        addPendingImage(path, out.blob, fl.name);
        v.src = path;
        v.width = out.width || undefined;
        v.height = out.height || undefined;
        if (out.poster) {
          const posterPath = `assets/images/products/${stem}-capa.${out.poster.ext}`;
          addPendingImage(posterPath, out.poster.blob, `${stem}-capa.${out.poster.ext}`);
          v.poster = { src: posterPath, width: out.poster.width, height: out.poster.height, alt: '' };
        } else delete v.poster;
        const secs = out.duration ? `, ${Math.round(out.duration)} s` : '';
        toast(`Vídeo pronto (${out.width}×${out.height}${secs}, ${formatSize(out.blob.size)}). Ele será enviado ao publicar.`, 'success', 5000);
        if (out.duration > 60) toast('Este vídeo tem mais de 1 minuto. Para vídeos longos, prefira um link do YouTube: carrega mais rápido para o visitante.', 'info', 8000);
        if (out.ext === 'mov') toast('Vídeo .MOV: funciona no iPhone e no Chrome, mas alguns navegadores podem não tocar. Se possível, use MP4.', 'info', 8000);
        onChange?.();
        changed();
        draw();
      } });
    const pending = meta.pendingImages.find((x) => x.target === src);
    return h('div', { class: 'afield--wide imagefield' },
      h('div', { class: 'imagefield__grid' },
        preview,
        h('div', { class: 'imagefield__inputs' },
          h('input', { class: 'input', type: 'text', value: src, placeholder: `${folder}/nome-do-video.mp4`, 'aria-label': 'Caminho do vídeo',
            onchange: (e) => { v.src = e.target.value.trim(); delete v.poster; onChange?.(); draw(); } }),
          h('div', { class: 'admin-actions' },
            h('label', { class: 'btn btn--ghost btn--sm' }, icon('upload'), 'Escolher vídeo do computador', file),
            src ? h('button', { class: 'link-btn link-btn--danger', type: 'button', onclick: () => { v.src = ''; delete v.poster; delete v.width; delete v.height; onChange?.(); draw(); } }, icon('trash'), 'Remover') : null),
          progress,
          pending ? h('p', { class: 'afield__hint afield__hint--warn' }, icon('upload'), gh.isConfigured() ? `Vídeo novo (${formatSize(pending.size)}): será enviado ao site quando você clicar em “Publicar”.` : `Vídeo novo: conecte o GitHub em “Publicar no site” (ou copie “${pending.file}” para ${pending.target}).`) : null,
          h('p', { class: 'afield__hint' }, `MP4 de até ${Math.round(VIDEO_MAX_BYTES / 1024 / 1024)} MB. Dica: grave curto (5–30 s), em 720p ou 1080p; o som é desligado na galeria. A capa é gerada automaticamente a partir do vídeo.`))));
  };

  draw();
  return box;
}

/* ------------------------------------------------------------------ utilidades de UI */
const panel = (title, ...children) => h('section', { class: 'apanel' }, title ? h('h2', { class: 'apanel__title' }, title) : null, ...children);
const sectionForm = (target, fields) => form(target, fields, changed);

/* ================================================================== VIEWS */
function overview() {
  const p = data.products.products || [];
  const c = data.categories.categories || [];
  const t = data.testimonials.testimonials || [];
  const stat = (n, label, sec) => h('button', { class: 'stat', type: 'button', onclick: () => go(sec) }, h('strong', {}, String(n)), h('span', {}, label));
  const changedList = changedKeys();
  return h('div', { class: 'admin-stack' },
    h('div', { class: 'stats' },
      stat(p.filter((x) => x.active !== false).length, `produtos ativos (de ${p.length})`, 'products'),
      stat(c.filter((x) => x.active !== false).length, `categorias ativas (de ${c.length})`, 'categories'),
      stat(t.filter((x) => x.active !== false).length, `depoimentos ativos (de ${t.length})`, 'testimonials'),
      stat(changedList.length, 'arquivos alterados', 'export')),
    panel('Checklist para colocar o site no ar', checklist()),
    panel('Como funciona',
      h('ol', { class: 'howto-list' },
        h('li', {}, 'Edite as informações nas áreas do menu. Tudo fica salvo como rascunho ', h('strong', {}, 'neste navegador'), ' até você publicar.'),
        h('li', {}, 'Use ', h('strong', {}, 'Prévia'), ' para ver o site com as alterações (visitantes ainda não veem).'),
        h('li', {}, 'Clique em ', h('strong', {}, 'Publicar'), '. O painel grava os arquivos e as fotos direto no repositório do GitHub.'),
        h('li', {}, 'Em 1–2 minutos o GitHub Pages atualiza o site para todos os visitantes.'))),
    panel('Situação dos arquivos', fileStatusTable()),
    h('div', { class: 'notice' }, icon('info'), h('p', {}, h('strong', {}, 'Segurança: '), 'só consegue publicar quem tiver o token do GitHub configurado no próprio navegador. O token nunca é gravado no site nem no repositório.')));
}

function checklist() {
  const s = data.store;
  const prods = data.products.products || [];
  const tests = data.testimonials.testimonials || [];
  const digits = String(s.contact?.whatsapp || '').replace(/\D+/g, '');
  const items = [
    { ok: gh.isConfigured(), label: 'Repositório do GitHub conectado (publicação direta)', go: 'publish' },
    { ok: !s.contact?.whatsappDemo && digits.length >= 10, label: 'WhatsApp que recebe os pedidos configurado', go: 'company' },
    { ok: !!s.contact?.instagramUrl && !/instagram\.com\/?$/.test(s.contact.instagramUrl), label: 'Instagram configurado', go: 'company' },
    { ok: s.address && !s.address.demo, label: 'Endereço real da loja e link do Google Maps', go: 'store' },
    { ok: !prods.some((p) => p.demo && p.active !== false), label: 'Produtos de demonstração substituídos ou desativados', go: 'products' },
    { ok: !tests.some((t) => t.demo && t.active !== false), label: 'Depoimentos de exemplo substituídos ou desativados', go: 'testimonials' },
    { ok: !s.faq || s.faq.demo === false, label: 'Respostas das dúvidas frequentes revisadas', go: 'faq' },
    { ok: !s.demo, label: 'Selo “Site em demonstração” desligado', go: 'settings' },
  ];
  return h('ul', { class: 'checklist' }, items.map((it) => h('li', { class: it.ok ? 'is-ok' : '' },
    icon(it.ok ? 'check' : 'alert'),
    h('span', {}, it.label),
    it.ok ? null : h('button', { class: 'btn btn--ghost btn--sm', type: 'button', onclick: () => go(it.go) }, 'Resolver'))));
}

function fileStatusTable() {
  return h('table', { class: 'atable' },
    h('thead', {}, h('tr', {}, h('th', {}, 'Arquivo'), h('th', {}, 'Situação'))),
    h('tbody', {}, DATA_KEYS.map((k) => {
      const isChanged = changedKeys().includes(k);
      const isExported = isChanged && meta.exported[k] === hash(data[k]);
      return h('tr', {},
        h('td', {}, h('code', {}, FILE_LABEL[k])),
        h('td', {}, !isChanged ? h('span', { class: 'pill' }, 'Igual ao publicado')
          : isExported ? h('span', { class: 'pill pill--warn' }, 'Alterado — exportado, não publicado')
            : h('span', { class: 'pill pill--warn' }, 'Alterado — não publicado')));
    })));
}

/* -------------------------------------------------------------- Empresa */
function company() {
  const s = data.store;
  return h('div', { class: 'admin-stack' },
    panel('Dados da empresa', sectionForm(s, [
      { type: 'text', path: 'company.name', label: 'Nome da empresa', required: true },
      { type: 'text', path: 'company.tagline', label: 'Frase curta (slogan)', hint: 'Aparece no rodapé e como chamada do topo.' },
      { type: 'list', path: 'company.commercialInfo', label: 'Informações comerciais', hint: 'Ex.: “Atendimento mediante agendamento”. Um item por linha (aparece no rodapé).', wide: true },
    ])),
    panel('WhatsApp que recebe os pedidos', whatsappPanel()),
    panel('Redes sociais', sectionForm(s, [
      { type: 'text', path: 'contact.instagram', label: 'Instagram (como aparece)', placeholder: '@perfil' },
      { type: 'text', path: 'contact.instagramUrl', label: 'Link do Instagram', placeholder: 'https://www.instagram.com/perfil/', inputType: 'url' },
    ])),
    panel('Topo da página (Hero)', sectionForm(s, [
      { type: 'text', path: 'hero.eyebrow', label: 'Chamada pequena acima do título' },
      { type: 'textarea', path: 'hero.title', label: 'Frase de impacto (título principal)', rows: 2, wide: true },
      { type: 'textarea', path: 'hero.subtitle', label: 'Texto de apresentação', rows: 3, wide: true },
      { type: 'text', path: 'hero.ctaCatalog', label: 'Texto do botão do catálogo' },
      { type: 'text', path: 'hero.ctaWhatsApp', label: 'Texto do botão do WhatsApp' },
      { type: 'text', path: 'hero.ctaStore', label: 'Texto do link da loja física' },
    ])),
    panel('Sobre a empresa', sectionForm(s, [
      { type: 'text', path: 'about.eyebrow', label: 'Chamada pequena' },
      { type: 'text', path: 'about.title', label: 'Título da seção' },
      { type: 'list', path: 'about.paragraphs', label: 'História da empresa (um parágrafo por linha)', rows: 6, wide: true, hint: 'Cada linha vira um parágrafo.' },
      { type: 'list', path: 'about.differentials', label: 'Diferenciais (um por linha)', rows: 4, wide: true },
      { type: 'repeater', path: 'about.process', label: 'Etapas do processo artesanal', itemLabel: 'Etapa', addLabel: 'Adicionar etapa', newItem: { title: '', text: '' },
        fields: [{ type: 'text', path: 'title', label: 'Título' }, { type: 'textarea', path: 'text', label: 'Descrição', rows: 2 }] },
    ])),
    panel('Como funciona e aviso de pagamento', sectionForm(s, [
      { type: 'text', path: 'howTo.title', label: 'Título da seção “Como funciona”', wide: true },
      { type: 'repeater', path: 'howTo.steps', label: 'Etapas', itemLabel: 'Etapa', addLabel: 'Adicionar etapa', newItem: { title: '', text: '' },
        fields: [{ type: 'text', path: 'title', label: 'Título' }, { type: 'textarea', path: 'text', label: 'Texto', rows: 2 }] },
      { type: 'textarea', path: 'paymentNotice', label: 'Aviso de pagamento (obrigatório)', rows: 4, wide: true, hint: 'Aparece em destaque na seção “Como funciona” e na revisão do pedido.' },
    ])),
    panel('Faixa “Pagamento e entrega” (logo abaixo do topo)', sectionForm(s, [
      { type: 'checkbox', path: 'paymentInfo.enabled', label: 'Mostrar esta faixa no site', wide: true },
      { type: 'text', path: 'paymentInfo.eyebrow', label: 'Chamada pequena' },
      { type: 'text', path: 'paymentInfo.title', label: 'Título', placeholder: 'Nenhum pagamento é feito pelo site' },
      { type: 'textarea', path: 'paymentInfo.text', label: 'Texto', rows: 3, wide: true },
      { type: 'repeater', path: 'paymentInfo.steps', label: 'Passos', itemLabel: 'Passo', addLabel: 'Adicionar passo', newItem: { title: '', text: '' },
        fields: [{ type: 'text', path: 'title', label: 'Título' }, { type: 'textarea', path: 'text', label: 'Texto', rows: 2 }] },
    ]), h('p', { class: 'afield__hint' }, 'Além desta faixa, o aviso “Nenhum pagamento é feito pelo site” aparece sempre na tela de cada produto e no carrinho.')),
    panel('Prévia rápida', companyPreview()));
}

/* Número do WhatsApp: vale assim que for um número válido (sai do modo demonstração) */
const waDigits = (v) => {
  let d = String(v || '').replace(/\D+/g, '');
  if (d.length === 10 || d.length === 11) d = `55${d}`;
  return d;
};
const waValid = (v) => { const d = waDigits(v); return d.length >= 12 && d.length <= 13 && !/^550+$/.test(d); };
function waPretty(v) {
  const d = waDigits(v);
  if (!d.startsWith('55')) return `+${d}`;
  const n = d.slice(4);
  return `(${d.slice(2, 4)}) ${n.length === 9 ? `${n.slice(0, 5)}-${n.slice(5)}` : `${n.slice(0, 4)}-${n.slice(4)}`}`;
}

function whatsappPanel() {
  const c = data.store.contact || (data.store.contact = {});
  const status = h('div', { role: 'status', 'aria-live': 'polite' });
  const display = h('input', { class: 'input', id: 'wa-display', type: 'text', value: c.whatsappDisplay || '', placeholder: '(31) 99999-9999',
    oninput: (e) => { c.whatsappDisplay = e.target.value; changed(); } });
  const drawStatus = () => {
    const ok = waValid(c.whatsapp) && !c.whatsappDemo;
    status.replaceChildren(ok
      ? h('div', { class: 'notice notice--ok' }, icon('check'), h('div', {},
        h('p', {}, 'Os pedidos e os botões “Falar no WhatsApp” vão para ', h('strong', {}, `+${waDigits(c.whatsapp)}`), ` — ${waPretty(c.whatsapp)}.`),
        h('div', { class: 'admin-actions' },
          h('a', { class: 'btn btn--ghost btn--sm', href: `https://wa.me/${waDigits(c.whatsapp)}?text=${encodeURIComponent('Teste do site: este número recebe os pedidos.')}`, target: '_blank', rel: 'noopener' }, icon('whatsapp'), 'Testar este número'))))
      : h('div', { class: 'notice notice--warn' }, icon('alert'), h('p', {}, String(c.whatsapp || '').replace(/\D+/g, '').length && !/^550+$/.test(waDigits(c.whatsapp))
        ? 'Número incompleto. Digite DDD + número, ex.: 31 99999-9999.'
        : 'Nenhum número configurado: hoje o WhatsApp abre sem destinatário e o cliente precisa escolher o contato. Digite o número abaixo.')));
  };
  const number = h('input', { class: 'input', id: 'wa-number', type: 'tel', inputmode: 'tel', autocomplete: 'off', placeholder: '31 99999-9999',
    value: /^550+$/.test(String(c.whatsapp || '')) ? '' : (c.whatsapp || ''),
    oninput: (e) => {
      const raw = e.target.value;
      const valid = waValid(raw);
      c.whatsapp = valid ? waDigits(raw) : raw.replace(/\D+/g, '');
      c.whatsappDemo = !valid; // número válido = pedidos vão para ele
      // preenche o texto exibido se ainda estiver vazio ou com o texto de demonstração
      if (valid && (!c.whatsappDisplay || /demonstra|00000/i.test(c.whatsappDisplay))) { c.whatsappDisplay = waPretty(raw); display.value = c.whatsappDisplay; }
      changed(); drawStatus();
    } });
  drawStatus();
  return h('div', { class: 'admin-stack' },
    status,
    h('div', { class: 'aform' },
      h('div', { class: 'field afield' }, h('label', { class: 'field__label', for: 'wa-number' }, 'Número do WhatsApp ', h('span', { class: 'req' }, '*')), number,
        h('p', { class: 'afield__hint' }, 'DDD + número, com ou sem espaços e traços. O 55 do Brasil é colocado automaticamente.')),
      h('div', { class: 'field afield' }, h('label', { class: 'field__label', for: 'wa-display' }, 'Como o número aparece no site'), display,
        h('p', { class: 'afield__hint' }, 'Texto exibido no rodapé e no contato.'))),
    h('p', { class: 'afield__hint' }, 'Lembre-se de clicar em “Publicar” para o site passar a usar o número.'));
}

function companyPreview() {
  const s = data.store;
  const box = h('div', { class: 'preview-card' });
  const draw = () => box.replaceChildren(
    h('p', { class: 'eyebrow' }, s.hero?.eyebrow || ''),
    h('p', { class: 'preview-card__title' }, s.hero?.title || s.company?.name),
    h('p', { class: 'muted' }, s.hero?.subtitle || ''),
    h('p', { class: 'small' }, h('strong', {}, 'WhatsApp: '), s.contact?.whatsappDemo ? 'modo demonstração' : (s.contact?.whatsapp || '—'), ' · ', h('strong', {}, 'Instagram: '), s.contact?.instagram || '—'),
    h('button', { class: 'btn btn--ghost btn--sm', type: 'button', onclick: draw }, 'Atualizar prévia'),
    h('button', { class: 'btn btn--ghost btn--sm', type: 'button', onclick: openPreview }, icon('eye'), 'Ver o site com o rascunho'));
  draw();
  return box;
}

/* -------------------------------------------------------------- Identidade visual */
function identity() {
  const s = data.store;
  return h('div', { class: 'admin-stack' },
    panel('Logotipo', sectionForm(s, [
      { type: 'image', path: 'company.logo', label: 'Logo principal (tema claro)', folder: 'assets/logo', noAlt: true, maxSize: 1400 },
      { type: 'image', path: 'company.logoDark', label: 'Logo para fundo escuro (opcional — use a mesma se funcionar nos dois)', folder: 'assets/logo', noAlt: true, maxSize: 1400 },
    ]), h('p', { class: 'afield__hint' }, 'Use PNG ou WebP com fundo transparente. Não altere as proporções da logo oficial.')),
    panel('Ícone do site (favicon)', faviconField()),
    panel('Imagens institucionais', sectionForm(s, [
      { type: 'image', path: 'hero.image', label: 'Foto principal do topo (Hero)', folder: 'assets/images/hero', credit: true },
      { type: 'image', path: 'about.image', label: 'Foto da seção Sobre', folder: 'assets/images/about', credit: true },
      { type: 'image', path: 'about.processImage', label: 'Foto do processo artesanal', folder: 'assets/images/about', credit: true },
    ])),
    panel('Tema do site', themeModeField(s), h('p', { class: 'afield__hint' }, 'As cores (preto e dourado) ficam em css/themes.css.')));
}

/* Tema padrão: uma escolha só (substitui os antigos defaultTheme + respectSystemTheme) */
function currentThemeMode(st) {
  const se = st.settings || {};
  if (['system', 'dark', 'light'].includes(se.themeMode)) return se.themeMode;
  return se.respectSystemTheme === false ? (se.defaultTheme === 'light' ? 'light' : 'dark') : 'system';
}
function themeModeField(st) {
  const box = h('div', { class: 'admin-stack' });
  const draw = () => box.replaceChildren(
    segmented('Tema ao abrir o site', [
      { value: 'system', label: 'Sistema do visitante' },
      { value: 'dark', label: 'Escuro' },
      { value: 'light', label: 'Claro' },
    ], currentThemeMode(st), (v) => {
      st.settings = st.settings || {};
      st.settings.themeMode = v;
      delete st.settings.defaultTheme;
      delete st.settings.respectSystemTheme;
      changed();
      draw();
    }),
    h('p', { class: 'afield__hint' }, {
      system: 'O site abre claro ou escuro conforme a configuração do celular/computador do visitante (e acompanha se ele mudar).',
      dark: 'O site sempre abre no tema escuro (preto e dourado).',
      light: 'O site sempre abre no tema claro (off-white e dourado).',
    }[currentThemeMode(st)] + ' Em todos os casos o visitante pode trocar pelo botão ☀/☾ do topo — e a escolha dele fica salva no aparelho.'));
  draw();
  return box;
}

const FAVICONS = [
  { path: 'assets/icons/favicon-48.png', size: 48 },
  { path: 'assets/icons/apple-touch-icon.png', size: 180, bg: '#0d0c0a' },
  { path: 'assets/icons/icon-512.png', size: 512 },
];

function faviconField() {
  const box = h('div', { class: 'imagefield' });
  const draw = () => {
    const src = objectUrls.get(FAVICONS[2].path) || assetUrl(FAVICONS[2].path);
    const input = h('input', { type: 'file', accept: 'image/*', class: 'sr-only', 'aria-label': 'Escolher ícone do site',
      onchange: async (e) => {
        const fl = e.target.files?.[0];
        e.target.value = '';
        if (!fl) return;
        try {
          for (const ic of FAVICONS) addPendingImage(ic.path, await squareIcon(fl, ic.size, ic.bg || null), fl.name, true);
        } catch (err) { toast(err.message, 'error'); return; }
        changed();
        persistDraft();
        toast('Ícones gerados (48, 180 e 512 px). Serão enviados ao publicar.');
        draw();
      } });
    box.replaceChildren(h('div', { class: 'imagefield__grid' },
      h('div', { class: 'imagefield__preview imagefield__preview--icon' }, h('img', { src, alt: 'Ícone atual do site' })),
      h('div', { class: 'imagefield__inputs' },
        h('p', { class: 'afield__hint' }, 'Imagem quadrada (ou será recortada no centro), de preferência PNG com fundo transparente e pelo menos 512×512 px. Gera automaticamente o ícone da aba, do iPhone e do Android.'),
        h('div', { class: 'admin-actions' }, h('label', { class: 'btn btn--ghost btn--sm' }, icon('upload'), 'Escolher ícone', input)),
        meta.pendingImages.some((p) => p.target === FAVICONS[0].path) ? h('p', { class: 'afield__hint afield__hint--warn' }, icon('upload'), 'Novo ícone: será enviado ao publicar. O navegador pode demorar a mostrar o ícone novo (cache).') : null)));
  };
  draw();
  return box;
}

/* -------------------------------------------------------------- Medidas do dedo */
function sizingView() {
  const s = data.store;
  if (!s.ringSize) s.ringSize = { enabled: true, inStore: {}, jeweler: {}, manual: { steps: [] } };
  return h('div', { class: 'admin-stack' },
    panel('Seção “Como descobrir a numeração”', sectionForm(s, [
      { type: 'checkbox', path: 'ringSize.enabled', label: 'Mostrar esta seção no site', wide: true },
      { type: 'text', path: 'ringSize.eyebrow', label: 'Chamada pequena' },
      { type: 'text', path: 'ringSize.title', label: 'Título' },
      { type: 'textarea', path: 'ringSize.intro', label: 'Texto de introdução', rows: 2, wide: true },
    ])),
    panel('Medir na loja', sectionForm(s, [
      { type: 'text', path: 'ringSize.inStore.title', label: 'Título', wide: true },
      { type: 'textarea', path: 'ringSize.inStore.text', label: 'Texto', rows: 3, wide: true, hint: 'O card mostra também um link para o endereço e os horários da loja.' },
    ])),
    panel('Medir em uma joalheria', sectionForm(s, [
      { type: 'text', path: 'ringSize.jeweler.title', label: 'Título', wide: true },
      { type: 'textarea', path: 'ringSize.jeweler.text', label: 'Texto', rows: 3, wide: true },
    ])),
    panel('Passo a passo para medir em casa', sectionForm(s, [
      { type: 'text', path: 'ringSize.manual.title', label: 'Título', wide: true },
      { type: 'textarea', path: 'ringSize.manual.intro', label: 'Introdução', rows: 2, wide: true },
      { type: 'custom', render: () => videoField(s) },
      { type: 'repeater', path: 'ringSize.manual.steps', label: 'Passos', itemLabel: 'Passo', addLabel: 'Adicionar passo', newItem: { title: '', text: '', image: null },
        hint: 'Use as setas para mudar a ordem. A foto é opcional.',
        fields: [
          { type: 'text', path: 'title', label: 'Título do passo', placeholder: 'Envolva o dedo' },
          { type: 'textarea', path: 'text', label: 'Descrição', rows: 3 },
          { type: 'image', path: 'image', label: 'Foto ou ilustração (opcional)', folder: 'assets/images/medidas', maxSize: 1000 },
        ] },
      { type: 'textarea', path: 'ringSize.manual.note', label: 'Observação final (dica)', rows: 3, wide: true },
    ])));
}

/* Link de vídeo (YouTube, Vimeo ou outro) com reconhecimento na hora */
function videoField(st) {
  const m = st.ringSize.manual || (st.ringSize.manual = { steps: [] });
  if (!m.video) m.video = { url: '', title: '' };
  const status = h('p', { class: 'afield__hint', 'aria-live': 'polite' });
  const show = () => {
    const v = parseVideo(m.video.url);
    status.className = `afield__hint ${v && v.provider !== 'link' ? 'afield__hint--ok' : ''}`;
    status.replaceChildren(!m.video.url ? 'Opcional. Cole o link do vídeo (ex.: https://www.youtube.com/watch?v=… ou https://youtu.be/…). Vazio = sem vídeo.'
      : !v ? 'Link inválido.'
        : v.provider === 'link' ? `Link de ${v.label}: aparece como botão “Assistir ao vídeo” (abre em nova aba). Para o vídeo aparecer dentro do site, use YouTube ou Vimeo.`
          : `✓ Vídeo do ${v.label} reconhecido${v.vertical ? ' (formato vertical/Shorts)' : ''}: ele aparece dentro do site, logo abaixo da introdução.`);
  };
  show();
  return h('div', { class: 'aform afield--wide' },
    h('div', { class: 'field afield afield--wide' },
      h('label', { class: 'field__label', for: 'ap-video' }, 'Link do vídeo (YouTube, Vimeo…)'),
      h('input', { id: 'ap-video', class: 'input', type: 'url', inputmode: 'url', value: m.video.url || '', placeholder: 'https://www.youtube.com/watch?v=…', autocomplete: 'off',
        oninput: (e) => { m.video.url = e.target.value.trim(); show(); changed(); } }),
      status),
    h('div', { class: 'field afield afield--wide' },
      h('label', { class: 'field__label', for: 'ap-video-title' }, 'Título do vídeo'),
      h('input', { id: 'ap-video-title', class: 'input', type: 'text', value: m.video.title || '', placeholder: 'Como medir o dedo em casa',
        oninput: (e) => { m.video.title = e.target.value; changed(); } })));
}

/* -------------------------------------------------------------- Dúvidas frequentes */
function faqView() {
  const s = data.store;
  if (!s.faq) s.faq = { enabled: true, demo: false, items: [] };
  return h('div', { class: 'admin-stack' },
    s.faq.demo ? h('div', { class: 'notice notice--warn' }, icon('alert'), h('p', {}, 'As respostas atuais são provisórias. Revise cada uma com as informações reais (material, garantia, prazos) e depois desligue “Respostas provisórias”.')) : null,
    panel('Seção “Dúvidas frequentes”', sectionForm(s, [
      { type: 'checkbox', path: 'faq.enabled', label: 'Mostrar esta seção no site', wide: true },
      { type: 'checkbox', path: 'faq.demo', label: 'Respostas provisórias (mostra o selo “Respostas provisórias”)', wide: true },
      { type: 'text', path: 'faq.eyebrow', label: 'Chamada pequena' },
      { type: 'text', path: 'faq.title', label: 'Título' },
      { type: 'textarea', path: 'faq.intro', label: 'Texto de introdução', rows: 2, wide: true },
    ])),
    panel('Perguntas e respostas', sectionForm(s, [
      { type: 'repeater', path: 'faq.items', label: 'Perguntas', itemLabel: 'Pergunta', addLabel: 'Adicionar pergunta', newItem: { question: '', answer: '' },
        hint: 'Use as setas para mudar a ordem. Linhas em branco na resposta separam parágrafos.',
        fields: [
          { type: 'text', path: 'question', label: 'Pergunta', wide: true, placeholder: 'O anel escurece com o tempo?' },
          { type: 'textarea', path: 'answer', label: 'Resposta', rows: 4, wide: true },
        ] },
    ])));
}

/* -------------------------------------------------------------- Loja física */
function physicalStore() {
  const s = data.store;
  return h('div', { class: 'admin-stack' },
    panel('Apresentação da loja', sectionForm(s, [
      { type: 'text', path: 'physicalStore.title', label: 'Título da seção' },
      { type: 'textarea', path: 'physicalStore.description', label: 'Descrição do espaço', rows: 3, wide: true },
    ]), storeImages()),
    panel('Endereço', sectionForm(s, [
      { type: 'checkbox', path: 'address.demo', label: 'Endereço fictício (mostra o selo “demonstração”)', wide: true },
      { type: 'text', path: 'address.street', label: 'Rua e número', wide: true },
      { type: 'text', path: 'address.complement', label: 'Complemento' },
      { type: 'text', path: 'address.district', label: 'Bairro' },
      { type: 'text', path: 'address.city', label: 'Cidade' },
      { type: 'text', path: 'address.state', label: 'Estado (UF)', maxlength: 2 },
      { type: 'text', path: 'address.zip', label: 'CEP' },
      { type: 'text', path: 'address.mapsUrl', label: 'Link do Google Maps', inputType: 'url', wide: true, hint: 'No Google Maps, abra o endereço, toque em “Compartilhar” e copie o link.' },
      { type: 'text', path: 'address.note', label: 'Observação (ex.: atendimento mediante agendamento)', wide: true },
    ])),
    panel('Horário de funcionamento', sectionForm(s, [
      { type: 'repeater', path: 'hours', label: 'Horários', itemLabel: 'Linha', addLabel: 'Adicionar horário', newItem: { days: '', hours: '' },
        fields: [{ type: 'text', path: 'days', label: 'Dias', placeholder: 'Segunda a sexta' }, { type: 'text', path: 'hours', label: 'Horário', placeholder: '09h às 18h' }] },
    ])));
}

function storeImages() {
  const s = data.store;
  if (!s.physicalStore) s.physicalStore = {};
  if (!Array.isArray(s.physicalStore.images)) s.physicalStore.images = [];
  const holder = { list: s.physicalStore.images.map((src) => ({ img: src })) };
  const sync = () => { s.physicalStore.images = holder.list.map((x) => x.img).filter((x) => x && x.src); changed(); };
  return repeater(holder, { path: 'list', label: 'Fotos da loja (até 3 aparecem no site)', itemLabel: 'Foto', addLabel: 'Adicionar foto', newItem: { img: null },
    fields: [{ type: 'image', path: 'img', label: 'Foto', folder: 'assets/images/store' }] }, sync);
}

/* -------------------------------------------------------------- Configurações gerais */
function settings() {
  const s = data.store;
  return h('div', { class: 'admin-stack' },
    panel('Pedido e WhatsApp', sectionForm(s, [
      { type: 'textarea', path: 'settings.whatsappGreeting', label: 'Frase inicial da mensagem do pedido', rows: 2, wide: true },
      { type: 'text', path: 'settings.noPriceLabel', label: 'Texto quando não há preço', placeholder: 'Consulte pelo WhatsApp' },
      { type: 'select', path: 'settings.currency', label: 'Moeda', options: [{ value: 'BRL', label: 'Real (R$)' }] },
      { type: 'checkbox', path: 'settings.askCustomerName', label: 'Pedir o nome do cliente (opcional) no carrinho', wide: true },
    ])),
    panel('Catálogo', sectionForm(s, [
      { type: 'select', path: 'settings.catalogView', label: 'Visualização padrão do catálogo', options: [
        { value: 'grid', label: 'Grade — mais produtos por vez (foto, nome e descrição)' },
        { value: 'list', label: 'Lista — um produto por linha no celular, com detalhes e botões' },
      ], hint: 'O visitante pode trocar pelo botão ao lado da busca; a escolha dele fica salva no aparelho.' },
    ])),
    panel('Depoimentos — textos da seção', sectionForm(s, [
      { type: 'text', path: 'testimonialsSection.title', label: 'Título' },
      { type: 'textarea', path: 'testimonialsSection.intro', label: 'Texto de introdução', rows: 2, wide: true },
    ])),
    panel('Site e SEO', sectionForm(s, [
      { type: 'checkbox', path: 'demo', label: 'Site em demonstração (mostra o selo “dados provisórios” no topo)', wide: true },
      { type: 'text', path: 'seo.title', label: 'Título da aba do navegador', wide: true },
      { type: 'textarea', path: 'seo.description', label: 'Descrição para buscadores', rows: 2, wide: true },
      { type: 'text', path: 'seo.siteUrl', label: 'Endereço completo do site', inputType: 'url', wide: true, hint: 'Ex.: https://heenriquelu.github.io/elderewanderleia/ — usado nos links de compartilhamento.' },
      { type: 'image', path: 'seo.ogImage', label: 'Imagem de compartilhamento (WhatsApp, Facebook…) — ideal 1200×630', folder: 'assets/images', noAlt: true, maxSize: 1200 },
    ]), h('p', { class: 'afield__hint' }, 'Ao publicar, o título, a descrição e a imagem de compartilhamento também são atualizados no index.html.')),
    panel('Painel administrativo',
      h('p', {}, 'Para desativar este painel, abra ', h('code', {}, 'js/config.js'), ', troque ', h('code', {}, 'ADMIN_ENABLED = true'), ' por ', h('code', {}, 'false'), ' e publique. O endereço #admin passará a mostrar “acesso indisponível”.'),
      h('button', { class: 'btn btn--danger btn--sm', type: 'button', onclick: discardDraft }, icon('trash'), 'Descartar rascunho e voltar ao publicado')));
}

/* ================================================================== PRODUTOS */
function categoryOptions() {
  return (data.categories.categories || []).map((c) => ({ value: c.id, label: `${c.name}${c.active === false ? ' (inativa)' : ''}` }));
}

function products(filter = { q: '', cat: '' }) {
  const list = data.products.products || (data.products.products = []);
  const tableWrap = h('div');
  const draw = () => {
    const q = normalizeSearch(filter.q);
    const rows = list
      .map((p, i) => ({ p, i }))
      .filter(({ p }) => (!q || normalizeSearch(`${p.name} ${p.id}`).includes(q)) && (!filter.cat || p.category === filter.cat));
    tableWrap.replaceChildren(rows.length ? h('div', { class: 'alist' }, rows.map(({ p, i }) => {
      const cat = (data.categories.categories || []).find((c) => c.id === p.category);
      const image = p.images?.[0]?.src;
      return h('div', { class: `alist__row ${p.active === false ? 'is-off' : ''}` },
        h('div', { class: 'alist__thumb' }, image ? h('img', { src: objectUrls.get(image) || assetUrl(image), alt: '', loading: 'lazy' }) : icon('ring')),
        h('div', { class: 'alist__main' },
          h('p', { class: 'alist__name' }, p.name || '(sem nome)', p.demo ? h('span', { class: 'badge badge--demo' }, 'Demo') : null),
          h('p', { class: 'alist__meta' }, `${p.id} · ${cat?.name || 'sem categoria'}`)),
        h('div', { class: 'alist__toggles' },
          miniToggle('Ativo', p.active !== false, (v) => { p.active = v; changed(); draw(); }),
          miniToggle('Destaque', !!p.featured, (v) => { p.featured = v; changed(); })),
        h('div', { class: 'alist__tools' },
          h('button', { class: 'icon-btn icon-btn--sm', type: 'button', 'aria-label': `Mover ${p.name} para cima`, disabled: i === 0, onclick: () => { move(list, i, -1); draw(); } }, icon('up')),
          h('button', { class: 'icon-btn icon-btn--sm', type: 'button', 'aria-label': `Mover ${p.name} para baixo`, disabled: i === list.length - 1, onclick: () => { move(list, i, 1); draw(); } }, icon('down')),
          h('button', { class: 'btn btn--ghost btn--sm', type: 'button', onclick: () => editProduct(i) }, icon('edit'), 'Editar'),
          h('button', { class: 'icon-btn icon-btn--sm', type: 'button', 'aria-label': `Duplicar ${p.name}`, title: 'Duplicar', onclick: () => duplicateProduct(i) }, icon('copy')),
          h('button', { class: 'icon-btn icon-btn--sm icon-btn--danger', type: 'button', 'aria-label': `Excluir ${p.name}`, onclick: () => {
            if (!window.confirm(`Excluir o produto “${p.name}”? Esta ação não pode ser desfeita (a não ser descartando o rascunho).`)) return;
            list.splice(i, 1); changed(); draw(); toast('Produto excluído do rascunho.', 'info');
          } }, icon('trash'))));
    })) : h('p', { class: 'empty' }, 'Nenhum produto encontrado.'));
  };
  draw();
  return h('div', { class: 'admin-stack' },
    h('div', { class: 'admin-toolbar' },
      h('div', { class: 'search' }, icon('search'), h('input', { class: 'input search__input', type: 'search', placeholder: 'Pesquisar produto', 'aria-label': 'Pesquisar produto', value: filter.q, oninput: (e) => { filter.q = e.target.value; draw(); } })),
      h('select', { class: 'input', 'aria-label': 'Filtrar por categoria', onchange: (e) => { filter.cat = e.target.value; draw(); } },
        h('option', { value: '' }, 'Todas as categorias'), categoryOptions().map((o) => h('option', { value: o.value }, o.label))),
      h('button', { class: 'btn btn--primary', type: 'button', onclick: () => editProduct(-1) }, icon('plus'), 'Novo produto')),
    tableWrap,
    h('p', { class: 'afield__hint' }, 'A ordem desta lista é a ordem de exibição em “Destaques”. Produtos inativos não aparecem no site.'));
}

function move(list, i, dir) {
  const j = i + dir;
  if (j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  list.forEach((x, k) => { x.order = k + 1; });
  changed();
}

function miniToggle(label, checked, onChange) {
  return h('label', { class: 'switch switch--sm' },
    h('input', { type: 'checkbox', role: 'switch', checked, onchange: (e) => onChange(e.target.checked) }),
    h('span', { class: 'switch__track', 'aria-hidden': 'true' }),
    h('span', { class: 'switch__label' }, label));
}

function duplicateProduct(i) {
  const list = data.products.products;
  const copy = clone(list[i]);
  let n = 2;
  while (list.some((p) => p.id === `${list[i].id}-${n}`)) n++;
  copy.id = `${list[i].id}-${n}`;
  copy.name = `${copy.name} (cópia)`;
  copy.active = false;
  list.splice(i + 1, 0, copy);
  changed();
  toast('Produto duplicado (inativo). Edite e ative quando estiver pronto.', 'info');
  editProduct(i + 1);
}

const NEW_PRODUCT = () => ({
  id: '', name: '', category: (data.categories.categories || [])[0]?.id || '', active: true, featured: false, demo: false,
  createdAt: new Date().toISOString().slice(0, 10),
  shortDescription: '', description: '', highlights: [], availability: 'available',
  images: [], videos: [], specs: [], additionalInfo: '',
  options: { allowUnit: true, allowPair: false, sizes: 'default', finishes: 'default', engraving: 'default', notes: true },
  pricing: { mode: 'consult', label: '' },
});

function editProduct(index) {
  const list = data.products.products;
  const isNew = index < 0;
  const original = isNew ? null : list[index];
  const p = isNew ? NEW_PRODUCT() : clone(original);
  p.options = toEditableOptions(p.options || {});
  p.pricing = toEditablePricing(p.pricing);
  let idTouched = !isNew;
  let dirty = false;
  const markDirty = () => { dirty = true; };

  const imagesHolder = { list: (p.images || []).map((im) => ({ img: im })) };
  const syncImages = () => { p.images = imagesHolder.list.map((x) => x.img).filter((x) => x && x.src); markDirty(); };
  const videosHolder = { list: clone(p.videos || []) };
  const syncVideos = () => { p.videos = videosHolder.list.filter((v) => (v.type === 'file' ? v.src : v.url)).map(clone); markDirty(); };

  const pricingBox = h('div', { class: 'afield--wide' });
  const optionsBox = h('div', { class: 'admin-stack' });
  const drawOptions = () => optionsBox.replaceChildren(...productOptionBlocks(p, markDirty, drawOptions));
  const drawPricing = () => { pricingBox.replaceChildren(pricingEditor(p, markDirty, () => { drawPricing(); drawOptions(); }, drawOptions)); };
  drawPricing();
  drawOptions();

  const view = h('div', { class: 'admin-stack' },
    h('div', { class: 'admin-toolbar' },
      h('button', { class: 'btn btn--ghost btn--sm', type: 'button', onclick: () => { if (!dirty || window.confirm('Descartar as alterações deste produto?')) go('products'); } }, icon('left'), 'Voltar à lista'),
      h('span', { class: 'admin-toolbar__title' }, isNew ? 'Novo produto' : `Editando: ${original.name}`)),
    panel('Informações básicas', form(p, [
      { type: 'text', path: 'name', label: 'Nome do produto', required: true, onBlur: () => { if (!idTouched && p.name) { p.id = slugify(p.name); const el = $('#ap-id input', view); if (el) el.value = p.id; } } },
      { type: 'custom', render: () => h('div', { class: 'field afield', id: 'ap-id' },
        h('label', { class: 'field__label', for: 'ap-id-input' }, 'Identificador único (código) ', h('span', { class: 'req' }, '*')),
        h('input', { id: 'ap-id-input', class: 'input', type: 'text', value: p.id, placeholder: 'ex.: alianca-002', oninput: (e) => { idTouched = true; p.id = slugify(e.target.value); markDirty(); }, onblur: (e) => { e.target.value = p.id; } }),
        h('p', { class: 'afield__hint' }, `Usado no link do produto: #produto-${p.id || 'codigo'}. Só letras minúsculas, números e hífen.${isNew ? '' : ' Alterar o código quebra links já compartilhados.'}`)) },
      { type: 'select', path: 'category', label: 'Categoria', required: true, options: [{ value: '', label: 'Selecione' }, ...categoryOptions()] },
      { type: 'select', path: 'availability', label: 'Disponibilidade', options: [{ value: 'available', label: 'Disponível' }, { value: 'on-demand', label: 'Sob encomenda' }, { value: 'unavailable', label: 'Indisponível no momento' }] },
      { type: 'textarea', path: 'shortDescription', label: 'Descrição curta (card do catálogo)', rows: 2, maxlength: 180, wide: true },
      { type: 'textarea', path: 'description', label: 'Descrição completa', rows: 5, wide: true, hint: 'Linhas em branco separam parágrafos.' },
      { type: 'list', path: 'highlights', label: 'Destaques (um por linha, até 3 aparecem no card)', rows: 3 },
      { type: 'textarea', path: 'additionalInfo', label: 'Informações adicionais', rows: 3 },
      { type: 'repeater', path: 'specs', label: 'Características (tabela)', itemLabel: 'Característica', addLabel: 'Adicionar característica', newItem: { label: '', value: '' },
        fields: [{ type: 'text', path: 'label', label: 'Nome', placeholder: 'Largura' }, { type: 'text', path: 'value', label: 'Valor', placeholder: '6 mm' }] },
      { type: 'checkbox', path: 'active', label: 'Produto ativo (aparece no site)' },
      { type: 'checkbox', path: 'featured', label: 'Destaque (aparece primeiro no catálogo)' },
      { type: 'checkbox', path: 'demo', label: 'Produto de demonstração (mostra selo “Demonstração”)' },
    ], markDirty)),
    panel('Fotografias',
      h('p', { class: 'afield__hint' }, 'A primeira foto é a principal (card do catálogo). Use as setas para mudar a ordem.'),
      repeater(imagesHolder, { path: 'list', label: 'Galeria', itemLabel: 'Foto', addLabel: 'Adicionar foto', newItem: { img: null },
        fields: [{ type: 'image', path: 'img', label: 'Foto', folder: 'assets/images/products', credit: true }] }, syncImages)),
    panel('Vídeos',
      h('p', { class: 'afield__hint' }, `Aparecem na galeria do produto, depois das fotos. “Vídeo curto”: arquivo de até ${Math.round(VIDEO_MAX_BYTES / 1024 / 1024)} MB enviado ao site — toca sozinho, sem som e em loop (ideal: 5 a 30 segundos, MP4). “Link do YouTube”: para vídeos longos; o visitante clica para assistir.`),
      repeater(videosHolder, { path: 'list', label: 'Vídeos do produto', itemLabel: 'Vídeo', addLabel: 'Adicionar vídeo', newItem: { type: 'file', src: '', title: '' },
        fields: [{ type: 'custom', render: (item, onChange) => videoItemEditor(item, onChange) }] }, syncVideos)),
    panel('Tipo de pedido', form(p, [
      { type: 'checkbox', path: 'options.allowUnit', label: 'Permitir pedido de uma unidade' },
      { type: 'checkbox', path: 'options.allowPair', label: 'Permitir par de alianças' },
      { type: 'checkbox', path: 'options.notes', label: 'Mostrar campo de observações', wide: true },
    ], markDirty)),
    panel('Preço', pricingBox),
    panel('Numerações, largura, acabamentos, gravação e opcionais',
      h('p', { class: 'afield__hint' }, 'A forma de entrega vale para todos os produtos (configure em Padrões dos produtos → Entrega). Em cada item abaixo escolha “Usar padrão” (segue o que está em Padrões dos produtos — se o padrão mudar, este produto muda junto) ou “Personalizar” (cria uma cópia só deste produto, que você pode alterar à vontade).'),
      optionsBox),
    h('div', { class: 'admin-savebar' },
      h('button', { class: 'btn btn--ghost', type: 'button', onclick: () => { if (!dirty || window.confirm('Descartar as alterações deste produto?')) go('products'); } }, 'Cancelar'),
      h('button', { class: 'btn btn--primary', type: 'button', onclick: save }, icon('check'), 'Salvar produto')));

  function save() {
    syncImages();
    syncVideos();
    p.id = slugify(p.id);
    cleanOptions(p.options);
    const errors = [];
    if (!p.name.trim()) errors.push('Informe o nome do produto.');
    if (!p.id) errors.push('Informe o identificador (código).');
    else if (list.some((x, i) => x.id === p.id && i !== index)) errors.push(`Já existe um produto com o código “${p.id}”.`);
    if (!p.category) errors.push('Escolha a categoria.');
    if (!p.options.allowUnit && !p.options.allowPair) errors.push('Permita pelo menos “unidade” ou “par”.');
    const sizeList = p.options.sizes === 'default' ? defaults().sizes : p.options.sizes.list;
    if (!sizeList.length) errors.push('Informe ao menos uma numeração (ou use o padrão).');
    if (p.options.sizes !== 'default' && hasDup(sizeList.map((x) => x.size))) errors.push('Há numerações repetidas.');
    const widthList = p.options.widths === 'default' ? defaults().widths : p.options.widths.mode === 'custom' ? p.options.widths.list : null;
    if (widthList && !widthList.length) errors.push(p.options.widths === 'default' ? 'O padrão de larguras está vazio: cadastre em Padrões dos produtos ou personalize.' : 'Informe ao menos uma largura (ou desmarque “Exibir largura”).');
    if (widthList && hasDup(widthList.map((x) => x.width))) errors.push('Há larguras repetidas.');
    if (p.options.finishes.mode === 'custom' && hasDup(p.options.finishes.list.map((f) => f.id))) errors.push('Há acabamentos com nomes repetidos.');
    if (p.pricing.mode === 'price' && !(typeof p.pricing.unit === 'number' || typeof p.pricing.pair === 'number')) errors.push('Informe o preço base (unidade ou par) ou escolha “Sob consulta”.');
    if (errors.length) { errors.forEach((e) => toast(e, 'error', 5000)); return; }
    if (!p.images.length && !window.confirm('Este produto está sem fotos. Salvar mesmo assim?')) return;
    if (isNew) list.push(p); else list[index] = p;
    list.forEach((x, k) => { x.order = k + 1; });
    changed();
    toast(`Produto “${p.name}” salvo. Clique em “Publicar” para enviar ao site.`, 'success', 4500);
    go('products');
  }

  main.replaceChildren(h('header', { class: 'admin-head' }, h('h1', {}, isNew ? 'Novo produto' : 'Editar produto')), view);
  main.scrollTop = 0;
}

function pricingEditor(p, markDirty, redraw, refreshOptions) {
  const pr = p.pricing;
  const parts = [segmented('Como mostrar o preço', [
    { value: 'consult', label: 'Sob consulta' },
    { value: 'price', label: 'Com preço' },
  ], pr.mode, (v) => { pr.mode = v; markDirty(); redraw(); })];
  if (pr.mode === 'consult') {
    parts.push(field(pr, { type: 'text', path: 'label', label: 'Texto exibido no lugar do preço', placeholder: `Vazio = “${data.store.settings?.noPriceLabel || 'Consulte pelo WhatsApp'}”`, wide: true }, markDirty));
    parts.push(h('p', { class: 'afield__hint afield--wide' }, 'Sem preço, o site não mostra acréscimos nem total; o valor é combinado no WhatsApp.'));
  } else {
    parts.push(field(pr, { type: 'number', path: 'unit', label: 'Preço base da unidade (R$)', min: 0, step: '0.01', hint: 'Valor da peça sem acréscimos.' }, () => { markDirty(); refreshOptions(); }));
    parts.push(field(pr, { type: 'number', path: 'pair', label: 'Preço base do par (R$)', min: 0, step: '0.01', hint: 'Vazio = 2× o preço da unidade.' }, markDirty));
    parts.push(h('p', { class: 'afield__hint afield--wide' }, 'Total do item = preço base + acréscimos da numeração, da largura, do acabamento, da gravação e dos opcionais (cada um cobrado por unidade ou por par, como estiver configurado). Os acréscimos ficam logo abaixo.'));
  }
  return h('div', { class: 'aform' }, parts);
}

/* --------------------------------------------- padrões e opções do produto */
const hasDup = (list) => list.some((x, i) => list.indexOf(x) !== i);
const money = (v, cur = 'BRL') => formatCurrency(v, cur);
const PER_OPTIONS = [
  { value: 'unit', label: 'Por unidade — no par, cobra de cada aliança (2×)' },
  { value: 'pair', label: 'Por par — no par, cobra uma vez só' },
];
const perShort = (mode) => (mode === 'pair' ? 'por par' : 'por unidade');
const addText = (v, mode) => (v > 0 ? `+ ${money(v)} ${perShort(mode)}` : 'sem acréscimo');

function defaults() {
  const s = data.store;
  if (!s.productDefaults) s.productDefaults = {};
  const d = s.productDefaults;
  if (!Array.isArray(d.sizes)) d.sizes = [];
  if (typeof d.allowUnknownSize !== 'boolean') d.allowUnknownSize = true;
  if (!Array.isArray(d.finishes)) d.finishes = [];
  if (d.sizesAddPer !== 'pair') d.sizesAddPer = 'unit';
  if (!Array.isArray(d.widths)) d.widths = [];
  if (d.widthsAddPer !== 'pair') d.widthsAddPer = 'unit';
  d.engraving = { enabled: true, maxLength: 20, perPiece: true, price: null, pricePer: 'unit', ...(d.engraving || {}) };
  EXTRAS.forEach(({ id }) => { d[id] = editableExtra(d[id], false); });
  d.delivery = d.delivery || {};
  d.delivery.pickup = { enabled: true, label: 'Retirar na loja', description: 'Você retira a peça pronta na nossa loja.', ...(d.delivery.pickup || {}) };
  d.delivery.ship = { enabled: true, label: 'Combinar envio pelo WhatsApp', description: 'Combinamos com você a forma e o valor do envio.', ...(d.delivery.ship || {}) };
  d.finishes.forEach((f) => { if (f.per !== 'pair') f.per = 'unit'; });
  return d;
}

/* Opcionais (Forro Inox, Pedra brilhante) no formato do editor */
const editableExtra = (e, enabled) => ({
  enabled: e?.enabled ?? enabled, price: e?.price ?? null, pricePer: e?.pricePer === 'pair' ? 'pair' : 'unit',
  showDescription: e?.showDescription !== false, description: e?.description || '',
});

/* Converte o formato salvo (inclusive o antigo) para o formato do editor */
function toEditableOptions(o) {
  const out = { allowUnit: o.allowUnit !== false, allowPair: !!o.allowPair, notes: o.notes !== false };
  const sm = optionMode(o.sizes);
  out.sizes = sm === 'default' ? 'default' : {
    mode: 'custom',
    list: (Array.isArray(o.sizes) ? o.sizes : o.sizes.list || []).map((x) => (typeof x === 'object' ? { size: String(x.size), add: x.add ?? null } : { size: String(x), add: null })),
    allowUnknownSize: Array.isArray(o.sizes) ? o.allowUnknownSize !== false : o.sizes.allowUnknownSize !== false,
    addPer: o.sizes?.addPer === 'pair' ? 'pair' : 'unit',
  };
  // largura: ausente = não exibe neste produto
  const wm = o.widths === undefined || o.widths === null ? 'none' : optionMode(o.widths, { allowNone: true });
  out.widths = wm === 'default' ? 'default' : wm === 'none' ? { mode: 'none' }
    : { mode: 'custom', list: (o.widths.list || []).map((x) => ({ width: String(x.width), add: x.add ?? null })), addPer: o.widths.addPer === 'pair' ? 'pair' : 'unit' };
  const fm = optionMode(o.finishes, { allowNone: true });
  out.finishes = fm === 'default' ? 'default' : fm === 'none' ? { mode: 'none' } : { mode: 'custom', list: clone(Array.isArray(o.finishes) ? o.finishes : o.finishes.list || []) };
  const em = optionMode(o.engraving, { allowNone: true });
  out.engraving = em === 'default' ? 'default' : em === 'none' || o.engraving.enabled === false ? { mode: 'none' }
    : { mode: 'custom', enabled: true, maxLength: o.engraving.maxLength || 20, perPiece: o.engraving.perPiece !== false, price: o.engraving.price ?? null, pricePer: o.engraving.pricePer === 'pair' ? 'pair' : 'unit' };
  EXTRAS.forEach(({ id }) => {
    const m = optionMode(o[id], { allowNone: true });
    out[id] = m === 'default' ? 'default' : m === 'none' || o[id].enabled === false ? { mode: 'none' } : { mode: 'custom', ...editableExtra(o[id], true) };
  });
  return out;
}
function toEditablePricing(pr = {}) {
  const priced = ['price', 'fixed', 'variant', 'computed'].includes(pr.mode);
  return { mode: priced ? 'price' : 'consult', label: pr.label || '', unit: pr.unit ?? null, pair: pr.pair ?? null };
}
function cleanOptions(o) {
  if (o.sizes !== 'default') o.sizes.list = o.sizes.list.filter((x) => String(x.size).trim()).map((x) => ({ size: String(x.size).trim(), add: x.add || null }));
  if (o.finishes.mode === 'custom') o.finishes.list = cleanFinishes(o.finishes.list);
  if (o.widths.mode === 'custom') o.widths.list = o.widths.list.filter((x) => String(x.width).trim()).map((x) => ({ width: String(x.width).trim().replace('.', ','), add: x.add || null }));
}
function cleanFinishes(list) {
  return list.filter((f) => f.label && f.label.trim()).map((f) => ({ id: f.id || slugify(f.label), label: f.label.trim(), description: f.description || '', add: f.add || null, per: f.per === 'pair' ? 'pair' : 'unit' }));
}

/* Botões de escolha única (rádio) com aparência de segmentos */
let segSeq = 0;
function segmented(label, options, value, onChange) {
  const name = `seg-${++segSeq}`;
  return h('fieldset', { class: 'field afield afield--wide aseg' },
    h('legend', { class: 'field__label' }, label),
    h('div', { class: 'segmented' }, options.map((o) => h('label', { class: 'segmented__opt' },
      h('input', { type: 'radio', name, value: o.value, checked: value === o.value, onchange: () => onChange(o.value) }),
      h('span', {}, o.label)))));
}

/* Tabela de numerações: aro + acréscimo por peça (+ preço final, se houver base) */
const SIZE_TEXTS = { key: 'size', head: 'Aro', one: 'aro', noun: 'numeração', nouns: 'numerações', many: 'as numerações', addLabel: 'Adicionar numeração', perLabel: 'Como cobrar o acréscimo das numerações', example: '10 até 35' };
const WIDTH_TEXTS = { key: 'width', head: 'Largura (mm)', one: 'mm', noun: 'largura', nouns: 'larguras', many: 'as larguras', addLabel: 'Adicionar largura', perLabel: 'Como cobrar o acréscimo das larguras', example: '3 até 8' };

function sizeTable(holder, onChange, basePrice = null, perHolder = null, perKey = 'addPer', K = SIZE_TEXTS) {
  const box = h('div', { class: 'sizetable' });
  const list = holder.list;
  const from = h('input', { class: 'input', type: 'number', step: '0.5', placeholder: 'de', 'aria-label': 'Numeração inicial' });
  const to = h('input', { class: 'input', type: 'number', step: '0.5', placeholder: 'até', 'aria-label': 'Numeração final' });
  const extraFrom = h('input', { class: 'input', type: 'text', inputmode: 'decimal', placeholder: K.one, 'aria-label': `A partir de (${K.one})` });
  const extraValue = h('input', { class: 'input', type: 'number', step: '0.01', min: '0', placeholder: 'R$', 'aria-label': 'Acréscimo em reais' });
  const toNum = (v) => Number(String(v).replace(',', '.'));
  const rows = h('div', { class: 'sizetable__rows' });
  const drawRows = () => rows.replaceChildren(
    h('div', { class: 'sizetable__row sizetable__row--head', 'aria-hidden': 'true' },
      h('span', {}, K.head), h('span', {}, 'Acréscimo (R$)'), basePrice !== null ? h('span', {}, 'Preço da unidade') : h('span'), h('span')),
    ...(list.length ? [] : [h('p', { class: 'muted small' }, `Nenhum item. Use “Gerar” acima ou “${K.addLabel}”.`)]),
    ...list.map((row, i) => {
      const final = h('span', { class: 'sizetable__final' }, basePrice !== null ? money(basePrice + (Number(row.add) || 0)) : '');
      return h('div', { class: 'sizetable__row' },
        h('input', { class: 'input', type: 'text', value: row[K.key], 'aria-label': `${K.head} da linha ${i + 1}`, oninput: (e) => { row[K.key] = e.target.value.trim(); onChange(); } }),
        h('input', { class: 'input', type: 'number', min: '0', step: '0.01', value: row.add ?? '', placeholder: '0,00', 'aria-label': `Acréscimo de ${K.one} ${row[K.key]}`,
          oninput: (e) => { row.add = e.target.value === '' ? null : Number(e.target.value); if (basePrice !== null) final.textContent = money(basePrice + (Number(row.add) || 0)); onChange(); } }),
        final,
        h('button', { class: 'icon-btn icon-btn--sm icon-btn--danger', type: 'button', 'aria-label': `Remover ${K.one} ${row[K.key]}`, onclick: () => { list.splice(i, 1); onChange(); drawRows(); } }, icon('trash')));
    }),
    h('button', { class: 'btn btn--ghost btn--sm', type: 'button', onclick: () => { list.push({ [K.key]: '', add: null }); onChange(); drawRows(); rows.querySelector('.sizetable__row:last-of-type input')?.focus(); } }, icon('plus'), K.addLabel));
  box.append(...[
    perHolder ? form(perHolder, [{ type: 'select', path: perKey, label: K.perLabel, options: PER_OPTIONS, wide: true,
      hint: 'Por par: se as duas alianças tiverem acréscimo, cobra só o maior, uma vez.' }], onChange) : null,
    h('div', { class: 'sizetable__tools' },
      h('div', { class: 'range-fill' }, h('span', { class: 'small muted' }, 'Gerar sequência:'), from, to,
        h('button', { class: 'btn btn--ghost btn--sm', type: 'button', onclick: () => {
          const a = Number(from.value); const b = Number(to.value);
          if (!Number.isFinite(a) || !Number.isFinite(b) || b < a || b - a > 60) { toast(`Informe uma faixa válida (ex.: ${K.example}).`, 'error'); return; }
          if (list.length && !window.confirm(`Substituir ${K.many} atuais pela sequência? Os acréscimos já informados para os mesmos valores são mantidos.`)) return;
          const step = (a % 1 || b % 1) ? 0.5 : 1;
          const old = new Map(list.map((x) => [x[K.key], x.add]));
          const out = [];
          for (let x = a; x <= b + 1e-9; x += step) { const sz = String(Math.round(x * 10) / 10).replace('.', ','); out.push({ [K.key]: sz, add: old.get(sz) ?? null }); }
          list.splice(0, list.length, ...out); onChange(); drawRows();
        } }, 'Gerar')),
      h('div', { class: 'range-fill' }, h('span', { class: 'small muted' }, `Acréscimo a partir de (${K.one})`), extraFrom, extraValue,
        h('button', { class: 'btn btn--ghost btn--sm', type: 'button', onclick: () => {
          const a = toNum(extraFrom.value); const v = extraValue.value === '' ? null : Number(extraValue.value);
          if (!Number.isFinite(a)) { toast(`Informe o valor inicial (${K.one}).`, 'error'); return; }
          let n = 0;
          list.forEach((x) => { if (toNum(x[K.key]) >= a) { x.add = v; n++; } });
          onChange(); drawRows(); toast(n ? `Acréscimo aplicado em ${n} ${n === 1 ? K.noun : K.nouns}.` : `Nada a partir desse valor.`, n ? 'success' : 'info');
        } }, 'Aplicar'))),
    rows].filter(Boolean));
  drawRows();
  return box;
}

function finishRepeater(holder, onChange) {
  return repeater(holder, { path: 'list', label: 'Acabamentos', itemLabel: 'Acabamento', addLabel: 'Adicionar acabamento', newItem: { id: '', label: '', description: '', add: null, per: 'unit' },
    hint: 'Se houver só um, ele é selecionado automaticamente para o cliente.',
    fields: [
      { type: 'text', path: 'label', label: 'Nome', placeholder: 'Polido' },
      { type: 'number', path: 'add', label: 'Acréscimo (R$)', min: 0, step: '0.01', placeholder: 'vazio = sem acréscimo' },
      { type: 'select', path: 'per', label: 'Cobrança do acréscimo', options: PER_OPTIONS },
      { type: 'text', path: 'description', label: 'Descrição (opcional)' },
    ] }, onChange);
}

function engravingForm(target, onChange) {
  return form(target, [
    { type: 'number', path: 'price', label: 'Valor da gravação (R$)', min: 0, step: '0.01', placeholder: 'vazio = sem custo' },
    { type: 'select', path: 'pricePer', label: 'Cobrança da gravação', options: [
      { value: 'unit', label: 'Por unidade — no par, cobra cada aliança gravada' },
      { value: 'pair', label: 'Por par — cobra uma vez, mesmo gravando as duas' },
    ] },
    { type: 'number', path: 'maxLength', label: 'Limite de caracteres', min: 1, step: 1 },
    { type: 'checkbox', path: 'perPiece', label: 'No par, permitir gravação diferente em cada aliança', wide: true },
  ], onChange);
}

function extraForm(target, label, onChange) {
  return form(target, [
    { type: 'number', path: 'price', label: `Valor adicional — ${label} (R$)`, min: 0, step: '0.01', placeholder: 'vazio = sem custo' },
    { type: 'select', path: 'pricePer', label: 'Cobrança do valor adicional', options: [
      { value: 'unit', label: 'Por unidade — no par, cobra cada aliança escolhida' },
      { value: 'pair', label: 'Por par — cobra uma vez, mesmo escolhendo nas duas' },
    ] },
    { type: 'checkbox', path: 'showDescription', label: 'Exibir a descrição embaixo do campo', wide: true },
    { type: 'textarea', path: 'description', label: 'Descrição', rows: 2, maxlength: 300, wide: true, hint: 'Texto que o cliente vê embaixo do campo. Vazio = não aparece.' },
  ], onChange);
}

/* Resumos (somente leitura) do padrão, mostrados quando o produto usa o padrão */
function sizesSummary(list, allowUnknown, mode) {
  if (!list.length) return 'Nenhuma numeração cadastrada no padrão.';
  // agrupa aros vizinhos com o mesmo acréscimo: "aros 30 a 35: + R$ 20,00"
  const groups = [];
  list.forEach((x) => {
    const last = groups[groups.length - 1];
    if (last && (last.add || 0) === (x.add || 0)) last.to = x.size; else groups.push({ from: x.size, to: x.size, add: x.add || 0 });
  });
  const extras = groups.filter((g) => g.add > 0).map((g) => `${g.from === g.to ? `aro ${g.from}` : `aros ${g.from} a ${g.to}`}: + ${money(g.add)}`);
  return `Aros ${list[0].size} a ${list[list.length - 1].size} (${list.length} opções)` +
    (extras.length ? ` · acréscimo ${perShort(mode)} — ${extras.join('; ')}` : ' · sem acréscimos') +
    (allowUnknown ? ' · com “Não sei minha numeração”' : '');
}
function widthsSummary(list, mode) {
  if (!list.length) return 'Nenhuma largura cadastrada no padrão — cadastre em Padrões dos produtos.';
  const extras = list.filter((x) => x.add > 0).map((x) => `${x.width} mm: + ${money(x.add)}`);
  return `${list.map((x) => x.width).join(', ')} mm` + (extras.length ? ` · acréscimo ${perShort(mode)} — ${extras.join('; ')}` : ' · sem acréscimos');
}
const finishesSummary = (list) => (list.length ? list.map((f) => `${f.label} (${addText(f.add, f.per)})`).join(' · ') : 'Nenhum acabamento cadastrado no padrão.');
const engravingSummary = (e) => (e.enabled === false ? 'Sem gravação.' : `Até ${e.maxLength} caracteres · ${e.price > 0 ? `${money(e.price)} ${perShort(e.pricePer)}` : 'sem custo'}${e.perPiece ? ' · texto diferente em cada aliança' : ' · mesmo texto no par'}`);

const extraSummary = (e) => (!e.enabled ? 'Desativado no padrão: o campo não aparece neste produto.'
  : `Ativado · ${e.price > 0 ? `+ ${money(e.price)} ${perShort(e.pricePer)}` : 'sem custo'}${e.showDescription && e.description.trim() ? ` · “${e.description.trim()}”` : ' · sem descrição'}`);

function optionBlock({ title, mode, choices, summary, editor, onMode }) {
  return h('section', { class: `optblock ${mode === 'custom' ? 'is-custom' : ''}` },
    h('div', { class: 'optblock__head' }, h('h3', {}, title),
      h('span', { class: `pill ${mode === 'custom' ? 'pill--warn' : mode === 'default' ? 'pill--ok' : ''}` }, mode === 'custom' ? 'Personalizado' : mode === 'default' ? 'Padrão' : 'Desativado')),
    segmented(`${title}: origem`, choices, mode, onMode),
    mode === 'default' ? h('div', { class: 'optblock__summary' }, icon('info'), h('p', {}, summary, ' ', h('button', { class: 'link-btn', type: 'button', onclick: () => go('defaults') }, 'Editar padrão'))) : null,
    mode === 'custom' ? editor() : null);
}

function productOptionBlocks(p, markDirty, redraw) {
  const o = p.options;
  const d = defaults();
  const base = p.pricing.mode === 'price' && typeof p.pricing.unit === 'number' ? p.pricing.unit : null;
  const leaveCustom = (what) => window.confirm(`Voltar a usar o padrão? A personalização de ${what} deste produto será descartada.`);
  const sizesMode = o.sizes === 'default' ? 'default' : 'custom';
  const finMode = o.finishes === 'default' ? 'default' : o.finishes.mode;
  const widthMode = o.widths === 'default' ? 'default' : o.widths.mode;
  const widthOn = widthMode !== 'none';
  const widthBlock = h('section', { class: `optblock ${widthMode === 'custom' ? 'is-custom' : ''}` },
    h('div', { class: 'optblock__head' }, h('h3', {}, 'Largura (mm)'),
      h('span', { class: `pill ${widthMode === 'custom' ? 'pill--warn' : widthMode === 'default' ? 'pill--ok' : ''}` }, widthMode === 'custom' ? 'Personalizado' : widthMode === 'default' ? 'Padrão' : 'Não exibido')),
    h('label', { class: 'switch' },
      h('input', { type: 'checkbox', role: 'switch', checked: widthOn, onchange: (e) => {
        if (!e.target.checked && widthMode === 'custom' && !leaveCustom('larguras')) { e.target.checked = true; return; }
        o.widths = e.target.checked ? 'default' : { mode: 'none' };
        markDirty(); redraw();
      } }),
      h('span', { class: 'switch__track', 'aria-hidden': 'true' }),
      h('span', { class: 'switch__label' }, 'Exibir o campo “Largura” neste produto')),
    widthOn ? segmented('Largura: origem', [{ value: 'default', label: 'Usar padrão' }, { value: 'custom', label: 'Personalizar' }], widthMode, (m) => {
      if (m === widthMode) return;
      if (m === 'default') { if (!leaveCustom('larguras')) return redraw(); o.widths = 'default'; } else o.widths = { mode: 'custom', list: clone(d.widths), addPer: d.widthsAddPer };
      markDirty(); redraw();
    }) : h('p', { class: 'afield__hint' }, 'Desligado: o cliente não escolhe largura para este produto.'),
    widthMode === 'default' ? h('div', { class: 'optblock__summary' }, icon('info'), h('p', {}, widthsSummary(d.widths, d.widthsAddPer), ' ', h('button', { class: 'link-btn', type: 'button', onclick: () => go('defaults') }, 'Editar padrão'))) : null,
    widthMode === 'custom' ? h('div', { class: 'admin-stack' },
      h('p', { class: 'afield__hint' }, 'Cópia do padrão — altere à vontade. Informe a largura em milímetros (ex.: 4 ou 4,5). Deixe o acréscimo vazio para cobrar só o preço base.'),
      sizeTable(o.widths, markDirty, base, o.widths, 'addPer', WIDTH_TEXTS)) : null);
  const engMode = o.engraving === 'default' ? 'default' : o.engraving.mode;
  return [
    optionBlock({
      title: 'Numerações', mode: sizesMode,
      choices: [{ value: 'default', label: 'Usar padrão' }, { value: 'custom', label: 'Personalizar' }],
      summary: sizesSummary(d.sizes, d.allowUnknownSize, d.sizesAddPer),
      onMode: (m) => {
        if (m === sizesMode) return;
        if (m === 'default') { if (!leaveCustom('numerações')) return redraw(); o.sizes = 'default'; } else o.sizes = { mode: 'custom', list: clone(d.sizes), allowUnknownSize: d.allowUnknownSize, addPer: d.sizesAddPer };
        markDirty(); redraw();
      },
      editor: () => h('div', { class: 'admin-stack' },
        h('p', { class: 'afield__hint' }, 'Cópia do padrão — altere à vontade. Deixe o acréscimo vazio para cobrar só o preço base; informe um valor para aros que custam mais.'),
        sizeTable(o.sizes, markDirty, base, o.sizes, 'addPer'),
        form(o.sizes, [{ type: 'checkbox', path: 'allowUnknownSize', label: 'Mostrar opção “Não sei minha numeração”', wide: true }], markDirty)),
    }),
    widthBlock,
    optionBlock({
      title: 'Acabamentos', mode: finMode,
      choices: [{ value: 'default', label: 'Usar padrão' }, { value: 'custom', label: 'Personalizar' }, { value: 'none', label: 'Sem escolha de acabamento' }],
      summary: finishesSummary(d.finishes),
      onMode: (m) => {
        if (m === finMode) return;
        if (finMode === 'custom' && !leaveCustom('acabamentos')) return redraw();
        o.finishes = m === 'default' ? 'default' : m === 'none' ? { mode: 'none' } : { mode: 'custom', list: clone(d.finishes) };
        markDirty(); redraw();
      },
      editor: () => h('div', { class: 'admin-stack' },
        h('p', { class: 'afield__hint' }, 'Cópia do padrão — renomeie, remova, adicione ou mude os acréscimos só para este produto.'),
        finishRepeater(o.finishes, markDirty)),
    }),
    optionBlock({
      title: 'Gravação', mode: engMode,
      choices: [{ value: 'default', label: 'Usar padrão' }, { value: 'custom', label: 'Personalizar' }, { value: 'none', label: 'Sem gravação' }],
      summary: engravingSummary(d.engraving),
      onMode: (m) => {
        if (m === engMode) return;
        if (engMode === 'custom' && !leaveCustom('gravação')) return redraw();
        o.engraving = m === 'default' ? 'default' : m === 'none' ? { mode: 'none' } : { mode: 'custom', ...clone(d.engraving), enabled: true };
        markDirty(); redraw();
      },
      editor: () => h('div', { class: 'admin-stack' },
        h('p', { class: 'afield__hint' }, 'Cópia do padrão — o valor e o limite valem só para este produto.'),
        engravingForm(o.engraving, markDirty)),
    }),
    ...EXTRAS.map(({ id, label }) => {
      const mode = o[id] === 'default' ? 'default' : o[id].mode;
      return optionBlock({
        title: label, mode,
        choices: [{ value: 'default', label: 'Usar padrão' }, { value: 'custom', label: 'Personalizar' }, { value: 'none', label: 'Desativar' }],
        summary: extraSummary(d[id]),
        onMode: (m) => {
          if (m === mode) return;
          if (mode === 'custom' && !leaveCustom(label)) return redraw();
          o[id] = m === 'default' ? 'default' : m === 'none' ? { mode: 'none' } : { mode: 'custom', ...clone(d[id]), enabled: true };
          markDirty(); redraw();
        },
        editor: () => h('div', { class: 'admin-stack' },
          h('p', { class: 'afield__hint' }, 'Campo ativado neste produto. O valor e a descrição abaixo valem só para ele.'),
          extraForm(o[id], label, markDirty)),
      });
    }),
  ];
}

/* ================================================================== PADRÕES */
function defaultsView() {
  const d = defaults();
  const prods = data.products.products || [];
  const using = (key) => prods.filter((p) => optionMode(p.options?.[key], { allowNone: true }) === 'default').length;
  const count = (key) => h('p', { class: 'afield__hint' }, `${using(key)} de ${prods.length} produtos usam este padrão. Alterar aqui muda todos eles; produtos personalizados não mudam.`);
  const finHolder = { list: d.finishes };
  const onFin = () => { d.finishes = finHolder.list; changed(); };
  return h('div', { class: 'admin-stack' },
    h('div', { class: 'notice' }, icon('info'), h('p', {}, 'Estes são os valores usados por todos os produtos marcados como “Usar padrão”. Em cada acréscimo, escolha se ele é cobrado ', h('strong', {}, 'por unidade'), ' (no par, cobra das duas alianças) ou ', h('strong', {}, 'por par'), ' (cobra uma vez). Os acréscimos só aparecem para o cliente em produtos “Com preço”.')),
    panel('Numerações padrão', count('sizes'),
      sizeTable({ list: d.sizes }, changed, null, d, 'sizesAddPer'),
      form(d, [{ type: 'checkbox', path: 'allowUnknownSize', label: 'Mostrar opção “Não sei minha numeração”', wide: true }], changed)),
    panel('Larguras padrão (mm)',
      h('p', { class: 'afield__hint' }, `${prods.filter((p) => optionMode(p.options?.widths, { allowNone: true }) === 'default' && p.options?.widths !== undefined).length} de ${prods.length} produtos usam este padrão. A largura só aparece nos produtos em que o campo “Largura” estiver ligado.`),
      sizeTable({ list: d.widths }, changed, null, d, 'widthsAddPer', WIDTH_TEXTS)),
    panel('Acabamentos padrão', count('finishes'), finishRepeater(finHolder, onFin)),
    panel('Entrega (todos os produtos)',
      h('p', { class: 'afield__hint' }, 'O cliente escolhe a forma de entrega em cada item do pedido. Desligue uma opção para ela não aparecer; se só uma estiver ligada, ela é selecionada automaticamente.'),
      form(d, [
        { type: 'heading', label: 'Retirada na loja' },
        { type: 'checkbox', path: 'delivery.pickup.enabled', label: 'Oferecer esta opção', wide: true },
        { type: 'text', path: 'delivery.pickup.label', label: 'Nome da opção', placeholder: 'Retirar na loja' },
        { type: 'text', path: 'delivery.pickup.description', label: 'Explicação curta', placeholder: 'Você retira a peça pronta na nossa loja.' },
        { type: 'heading', label: 'Envio' },
        { type: 'checkbox', path: 'delivery.ship.enabled', label: 'Oferecer esta opção', wide: true },
        { type: 'text', path: 'delivery.ship.label', label: 'Nome da opção', placeholder: 'Combinar envio pelo WhatsApp' },
        { type: 'text', path: 'delivery.ship.description', label: 'Explicação curta', placeholder: 'Combinamos com você a forma e o valor do envio.' },
      ], changed)),
    panel('Gravação padrão', count('engraving'), engravingForm(d.engraving, changed)),
    ...EXTRAS.map(({ id, label }) => panel(`${label} padrão`, count(id),
      form(d[id], [{ type: 'checkbox', path: 'enabled', label: `Ativar o campo “${label}” nos produtos que usam o padrão`, wide: true }], changed),
      extraForm(d[id], label, changed))));
}

/* ================================================================== CATEGORIAS */
function categories() {
  const list = data.categories.categories || (data.categories.categories = []);
  const box = h('div');
  const draw = () => box.replaceChildren(list.length ? h('div', { class: 'alist' }, list.map((c, i) => {
    const count = (data.products.products || []).filter((p) => p.category === c.id).length;
    return h('div', { class: `alist__row ${c.active === false ? 'is-off' : ''}` },
      h('div', { class: 'alist__thumb' }, c.image?.src ? h('img', { src: objectUrls.get(c.image.src) || assetUrl(c.image.src), alt: '' }) : icon('tag')),
      h('div', { class: 'alist__main' }, h('p', { class: 'alist__name' }, c.name || '(sem nome)'), h('p', { class: 'alist__meta' }, `${c.id} · ${count} ${count === 1 ? 'produto' : 'produtos'}`)),
      h('div', { class: 'alist__toggles' }, miniToggle('Ativa', c.active !== false, (v) => { c.active = v; changed(); draw(); })),
      h('div', { class: 'alist__tools' },
        h('button', { class: 'icon-btn icon-btn--sm', type: 'button', 'aria-label': 'Mover para cima', disabled: i === 0, onclick: () => { move(list, i, -1); draw(); } }, icon('up')),
        h('button', { class: 'icon-btn icon-btn--sm', type: 'button', 'aria-label': 'Mover para baixo', disabled: i === list.length - 1, onclick: () => { move(list, i, 1); draw(); } }, icon('down')),
        h('button', { class: 'btn btn--ghost btn--sm', type: 'button', onclick: () => editCategory(i) }, icon('edit'), 'Editar'),
        h('button', { class: 'icon-btn icon-btn--sm icon-btn--danger', type: 'button', 'aria-label': `Excluir ${c.name}`, onclick: () => {
          if (count) { toast(`Não é possível excluir: ${count} produto(s) usam esta categoria. Mude a categoria deles antes ou desative a categoria.`, 'error', 6000); return; }
          if (!window.confirm(`Excluir a categoria “${c.name}”?`)) return;
          list.splice(i, 1); changed(); draw();
        } }, icon('trash'))));
  })) : h('p', { class: 'empty' }, 'Nenhuma categoria.'));
  draw();
  return h('div', { class: 'admin-stack' },
    h('div', { class: 'admin-toolbar' }, h('button', { class: 'btn btn--primary', type: 'button', onclick: () => editCategory(-1) }, icon('plus'), 'Nova categoria')),
    box,
    h('p', { class: 'afield__hint' }, 'A ordem desta lista é a ordem dos filtros no catálogo. Categorias inativas e sem produtos ativos não aparecem.'));
}

function editCategory(index) {
  const list = data.categories.categories;
  const isNew = index < 0;
  const c = isNew ? { id: '', name: '', description: '', image: null, active: true, order: list.length + 1 } : clone(list[index]);
  const oldId = c.id;
  const view = h('div', { class: 'admin-stack' },
    panel(isNew ? 'Nova categoria' : `Editando: ${c.name}`, form(c, [
      { type: 'text', path: 'name', label: 'Nome', required: true, onBlur: () => { if (isNew && !c.id) { c.id = slugify(c.name); const el = $('#ac-id', view); if (el) el.value = c.id; } } },
      { type: 'custom', render: () => h('div', { class: 'field afield' },
        h('label', { class: 'field__label', for: 'ac-id' }, 'Identificador ', h('span', { class: 'req' }, '*')),
        h('input', { id: 'ac-id', class: 'input', value: c.id, oninput: (e) => { c.id = slugify(e.target.value); }, onblur: (e) => { e.target.value = c.id; } }),
        h('p', { class: 'afield__hint' }, 'Letras minúsculas, números e hífen. Se mudar, os produtos desta categoria são atualizados automaticamente.')) },
      { type: 'textarea', path: 'description', label: 'Descrição', rows: 2, wide: true },
      { type: 'image', path: 'image', label: 'Imagem de destaque (opcional)', folder: 'assets/images/products' },
      { type: 'checkbox', path: 'active', label: 'Categoria ativa' },
    ])),
    h('div', { class: 'admin-savebar' },
      h('button', { class: 'btn btn--ghost', type: 'button', onclick: () => go('categories') }, 'Cancelar'),
      h('button', { class: 'btn btn--primary', type: 'button', onclick: () => {
        c.id = slugify(c.id || c.name);
        if (!c.name.trim() || !c.id) { toast('Informe o nome e o identificador.', 'error'); return; }
        if (list.some((x, i) => x.id === c.id && i !== index)) { toast(`Já existe uma categoria com o identificador “${c.id}”.`, 'error'); return; }
        if (isNew) list.push(c); else list[index] = c;
        if (!isNew && oldId !== c.id) (data.products.products || []).forEach((p) => { if (p.category === oldId) p.category = c.id; });
        list.forEach((x, k) => { x.order = k + 1; });
        changed();
        toast('Categoria salva no rascunho.');
        go('categories');
      } }, icon('check'), 'Salvar categoria')));
  main.replaceChildren(h('header', { class: 'admin-head' }, h('h1', {}, 'Categoria')), view);
  main.scrollTop = 0;
}

/* ================================================================== DEPOIMENTOS */
function testimonials() {
  const list = data.testimonials.testimonials || (data.testimonials.testimonials = []);
  const box = h('div');
  const draw = () => box.replaceChildren(list.length ? h('div', { class: 'alist' }, list.map((t, i) => h('div', { class: `alist__row ${t.active === false ? 'is-off' : ''}` },
    h('div', { class: 'alist__thumb' }, t.image?.src ? h('img', { src: objectUrls.get(t.image.src) || assetUrl(t.image.src), alt: '' }) : icon('quote')),
    h('div', { class: 'alist__main' }, h('p', { class: 'alist__name' }, t.title || '(sem título)', t.demo ? h('span', { class: 'badge badge--demo' }, 'Exemplo') : null), h('p', { class: 'alist__meta' }, t.image?.src || 'sem imagem')),
    h('div', { class: 'alist__toggles' }, miniToggle('Ativo', t.active !== false, (v) => { t.active = v; changed(); draw(); })),
    h('div', { class: 'alist__tools' },
      h('button', { class: 'icon-btn icon-btn--sm', type: 'button', 'aria-label': 'Mover para cima', disabled: i === 0, onclick: () => { move(list, i, -1); draw(); } }, icon('up')),
      h('button', { class: 'icon-btn icon-btn--sm', type: 'button', 'aria-label': 'Mover para baixo', disabled: i === list.length - 1, onclick: () => { move(list, i, 1); draw(); } }, icon('down')),
      h('button', { class: 'btn btn--ghost btn--sm', type: 'button', onclick: () => editTestimonial(i) }, icon('edit'), 'Editar'),
      h('button', { class: 'icon-btn icon-btn--sm icon-btn--danger', type: 'button', 'aria-label': 'Excluir depoimento', onclick: () => {
        if (!window.confirm('Excluir este depoimento? (O arquivo de imagem não é apagado.)')) return;
        list.splice(i, 1); changed(); draw();
      } }, icon('trash')))))) : h('p', { class: 'empty' }, 'Nenhum depoimento.'));
  draw();
  return h('div', { class: 'admin-stack' },
    h('div', { class: 'admin-toolbar' }, h('button', { class: 'btn btn--primary', type: 'button', onclick: () => editTestimonial(-1) }, icon('plus'), 'Novo depoimento')),
    h('div', { class: 'notice' }, icon('alert'), h('p', {}, h('strong', {}, 'Antes de publicar prints: '), 'confira se não aparecem números de telefone, nomes completos, fotos de perfil ou outros dados pessoais sem autorização do cliente. Use os prints originais, sem alterar o conteúdo.')),
    box);
}

function editTestimonial(index) {
  const list = data.testimonials.testimonials;
  const isNew = index < 0;
  const t = isNew ? { id: `depoimento-${Date.now().toString(36)}`, image: null, title: '', description: '', active: true, demo: false, order: list.length + 1 } : clone(list[index]);
  const view = h('div', { class: 'admin-stack' },
    panel(isNew ? 'Novo depoimento' : 'Editar depoimento', form(t, [
      { type: 'image', path: 'image', label: 'Imagem (print da conversa ou avaliação)', folder: 'assets/images/testimonials', required: true },
      { type: 'text', path: 'title', label: 'Título (opcional)' },
      { type: 'textarea', path: 'description', label: 'Descrição (opcional)', rows: 2 },
      { type: 'checkbox', path: 'active', label: 'Ativo (aparece no site)' },
      { type: 'checkbox', path: 'demo', label: 'É um exemplo (mostra selo “Exemplo — não real”)' },
    ])),
    h('div', { class: 'admin-savebar' },
      h('button', { class: 'btn btn--ghost', type: 'button', onclick: () => go('testimonials') }, 'Cancelar'),
      h('button', { class: 'btn btn--primary', type: 'button', onclick: () => {
        if (!t.image?.src) { toast('Escolha a imagem do depoimento.', 'error'); return; }
        if (isNew) list.push(t); else list[index] = t;
        changed();
        toast('Depoimento salvo no rascunho.');
        go('testimonials');
      } }, icon('check'), 'Salvar depoimento')));
  main.replaceChildren(h('header', { class: 'admin-head' }, h('h1', {}, 'Depoimento')), view);
  main.scrollTop = 0;
}

/* ================================================================== PUBLICAR (GitHub) */
function publishView() {
  return h('div', { class: 'admin-stack' },
    panel('Publicar alterações', publishPanel()),
    panel('Conexão com o GitHub', connectionPanel()));
}

function publishItems() {
  const json = JSON.stringify(data);
  const files = changedKeys().map((k) => ({ path: CONFIG.dataFiles[k], label: FILE_LABEL[k], kind: 'data', key: k }));
  const images = meta.pendingImages.filter((p) => p.force || json.includes(`"${p.target}"`));
  return { files, images };
}

function publishPanel() {
  const connected = gh.isConfigured();
  const { files, images } = publishItems();
  const nothing = !files.length && !images.length;
  const progress = h('p', { class: 'publish-progress', role: 'status', 'aria-live': 'polite' });
  const msg = h('input', { class: 'input', type: 'text', maxlength: '120', value: defaultCommitMessage(files, images), 'aria-label': 'Descrição desta publicação' });
  const btn = h('button', { class: 'btn btn--primary btn--lg', type: 'button', disabled: !connected || nothing, onclick: () => publish(msg.value, progress, btn) }, icon('upload'), 'Publicar no site');
  return h('div', { class: 'admin-stack' },
    deploy ? deployStatus() : null,
    nothing
      ? h('p', { class: 'muted' }, 'Nenhuma alteração pendente. Tudo o que está no painel já está publicado.')
      : h('div', {},
        h('p', {}, 'Serão publicados:'),
        h('ul', { class: 'publish-list' },
          files.map((f) => h('li', {}, icon('list'), h('code', {}, f.label))),
          images.map((im) => h('li', {}, icon('upload'), h('code', {}, im.target), h('span', { class: 'muted small' }, ` (${formatSize(im.size)})`))))),
    !connected ? h('div', { class: 'notice notice--warn' }, icon('alert'), h('p', {}, 'Conecte o repositório do GitHub (logo abaixo) para publicar direto pelo painel.')) : null,
    nothing ? null : h('div', { class: 'field' }, h('label', { class: 'field__label' }, 'Descrição desta publicação'), msg),
    nothing ? null : h('div', { class: 'admin-actions' }, btn, h('button', { class: 'btn btn--ghost', type: 'button', onclick: openPreview }, icon('eye'), 'Ver prévia antes')),
    progress);
}

function defaultCommitMessage(files, images) {
  const names = { store: 'informações da empresa', products: 'produtos', categories: 'categorias', testimonials: 'depoimentos' };
  const parts = files.map((f) => names[f.key]);
  const vids = images.filter((im) => /^assets\/videos\//.test(im.target)).length;
  const pics = images.length - vids;
  if (pics) parts.push(`${pics} ${pics === 1 ? 'imagem' : 'imagens'}`);
  if (vids) parts.push(`${vids} ${vids === 1 ? 'vídeo' : 'vídeos'}`);
  return `Atualização pelo painel: ${parts.join(', ') || 'site'}`;
}

async function publish(message, progress, btn) {
  if (!gh.isConfigured()) { toast('Conecte o GitHub primeiro.', 'error'); return; }
  btn.disabled = true;
  const say = (t) => { progress.textContent = t; };
  try {
    persistDraft();
    const { files, images } = publishItems();

    say('Verificando a versão atual do site…');
    const conflicted = [];
    for (const f of files) {
      try {
        const remote = JSON.parse(await gh.readText(f.path));
        if (JSON.stringify(remote) !== JSON.stringify(base[f.key])) conflicted.push(f.label);
      } catch (err) {
        if (err.status !== 404) throw err;
      }
    }
    if (conflicted.length && !window.confirm(`Atenção: ${conflicted.join(', ')} foi alterado no GitHub depois que você abriu o painel (outra pessoa ou outro aparelho publicou). Publicar mesmo assim vai substituir essas alterações. Continuar?`)) {
      say('Publicação cancelada.');
      return;
    }

    const out = files.map((f) => ({ path: f.path, content: jsonText(f.key) }));
    const missing = [];
    for (const im of images) {
      const blob = pendingFiles.get(im.target) || await pendingBlobs.get(im.target);
      if (blob) out.push({ path: im.target, content: blob }); else missing.push(im.file);
    }
    if (missing.length) throw new Error(`Não encontrei estes arquivos (fotos/vídeos) neste navegador: ${missing.join(', ')}. Escolha-as novamente e publique.`);

    if (files.some((f) => f.key === 'store')) {
      say('Atualizando título, compartilhamento e tema (HTML)…');
      const mode = currentThemeMode(data.store);
      for (const page of ['index.html', 'verificar.html']) {
        try {
          const html = await gh.readText(page);
          let updated = applyThemeMode(html, mode);
          if (page === 'index.html') updated = applySeo(updated, data.store);
          if (updated !== html) out.push({ path: page, content: updated });
        } catch { /* página ausente: ignora */ }
      }
    }

    const result = await gh.commitFiles(out, message.trim() || defaultCommitMessage(files, images), say);

    const probe = files[0] ? { path: files[0].path, json: clone(data[files[0].key]) } : null;
    base = clone(data);
    meta = { savedAt: null, baseHash: hash(base), exported: {}, pendingImages: [] };
    conflict = false;
    storage.remove(CONFIG.storage.draft);
    pendingFiles.clear();
    await pendingBlobs.clear();
    deploy = { state: 'waiting', url: result.url, at: Date.now(), probe };
    say('');
    toast('Publicado! O site será atualizado em 1–2 minutos.', 'success', 6000);
    watchDeploy();
    go('publish');
  } catch (err) {
    say(`Erro: ${err.message}`);
    toast(err.message, 'error', 8000);
  } finally {
    btn.disabled = false;
  }
}

function siteBaseUrl() {
  if (location.hostname.endsWith('.github.io')) return location.href.split(/[?#]/)[0].replace(/[^/]*$/, '');
  return gh.pagesUrl();
}

/* Confere de 10 em 10 segundos se o GitHub Pages já está servindo a versão nova */
async function watchDeploy() {
  const current = deploy;
  if (!current?.probe) { if (current) current.state = 'unknown'; return; }
  const deadline = Date.now() + 6 * 60 * 1000;
  while (deploy === current && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 10000));
    try {
      const res = await fetch(`${siteBaseUrl()}${current.probe.path}?v=${Date.now()}`, { cache: 'no-store' });
      if (res.ok && JSON.stringify(await res.json()) === JSON.stringify(current.probe.json)) {
        current.state = 'live';
        break;
      }
    } catch { /* tenta de novo */ }
  }
  if (current.state === 'waiting') current.state = 'unknown';
  if (deploy === current && opened) {
    renderStatus();
    if (section === 'publish') go('publish');
    if (current.state === 'live') toast('O site já está atualizado para todos os visitantes.', 'success', 6000);
  }
}

function deployStatus() {
  const d = deploy;
  const text = {
    waiting: 'Publicado. Aguardando o GitHub Pages atualizar o site (normalmente 1–2 minutos)…',
    live: 'Site atualizado! Os visitantes já veem a nova versão.',
    unknown: 'Publicado no repositório. O site deve atualizar em instantes (se não aparecer, recarregue com Ctrl+Shift+R).',
  }[d.state];
  return h('div', { class: `notice ${d.state === 'live' ? 'notice--ok' : ''}` }, icon(d.state === 'live' ? 'check' : 'info'),
    h('div', {}, h('p', {}, text),
      h('div', { class: 'admin-actions' },
        h('a', { class: 'btn btn--ghost btn--sm', href: siteBaseUrl(), target: '_blank', rel: 'noopener' }, icon('external'), 'Abrir o site'),
        h('a', { class: 'link-btn', href: d.url, target: '_blank', rel: 'noopener' }, 'Ver alteração no GitHub'))));
}

/* Grava o tema padrão no script do <head> (evita "piscar" na primeira visita) */
function applyThemeMode(html, mode) {
  return html.replace(/var mode = '(?:system|dark|light)'; \/\* EW_THEME_MODE \*\//, `var mode = '${mode}'; /* EW_THEME_MODE */`);
}

/* Atualiza título, descrição e Open Graph do index.html a partir do store.json */
function applySeo(html, store) {
  const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const seo = store.seo || {};
  const site = (seo.siteUrl || '').trim().replace(/\/?$/, '/');
  const ogSrc = seo.ogImage?.src || '';
  const ogImage = !ogSrc ? '' : /^https?:/i.test(ogSrc) ? ogSrc : site ? site + ogSrc.replace(/^\.?\//, '') : '';
  const attr = (doc, re, value) => (value ? doc.replace(re, (m, a, b) => `${a}${esc(value)}${b}`) : doc);
  let out = html;
  if (seo.title) out = out.replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(seo.title)}</title>`);
  out = attr(out, /(<meta\s+name="description"\s+content=")[^"]*(")/, seo.description);
  out = attr(out, /(<meta\s+property="og:site_name"\s+content=")[^"]*(")/, store.company?.name);
  out = attr(out, /(<meta\s+property="og:title"\s+content=")[^"]*(")/, seo.title || store.company?.name);
  out = attr(out, /(<meta\s+property="og:description"\s+content=")[^"]*(")/, seo.description);
  if (site.length > 1) {
    out = attr(out, /(<meta\s+property="og:url"\s+content=")[^"]*(")/, site);
    out = attr(out, /(<link\s+rel="canonical"\s+href=")[^"]*(")/, site);
  }
  out = attr(out, /(<meta\s+property="og:image"\s+content=")[^"]*(")/, ogImage);
  if (ogImage && seo.ogImage?.width) out = attr(out, /(<meta\s+property="og:image:width"\s+content=")[^"]*(")/, String(seo.ogImage.width));
  if (ogImage && seo.ogImage?.height) out = attr(out, /(<meta\s+property="og:image:height"\s+content=")[^"]*(")/, String(seo.ogImage.height));
  return out;
}

function connectionPanel() {
  const cfg = gh.getConfig();
  const status = h('div', { role: 'status', 'aria-live': 'polite' });
  const fields = {
    owner: h('input', { class: 'input', id: 'gh-owner', value: cfg.owner, placeholder: 'heenriquelu', autocomplete: 'off' }),
    repo: h('input', { class: 'input', id: 'gh-repo', value: cfg.repo, placeholder: 'elderewanderleia', autocomplete: 'off' }),
    branch: h('input', { class: 'input', id: 'gh-branch', value: cfg.branch, placeholder: 'main', autocomplete: 'off' }),
    token: h('input', { class: 'input', id: 'gh-token', type: 'password', value: cfg.token, placeholder: 'github_pat_…', autocomplete: 'off', spellcheck: 'false' }),
    remember: h('input', { type: 'checkbox', role: 'switch', checked: cfg.remember }),
  };
  const row = (id, label, el, hintText) => h('div', { class: 'field afield' }, h('label', { class: 'field__label', for: id }, label), el, hintText ? h('p', { class: 'afield__hint' }, hintText) : null);
  const save = async () => {
    const next = { owner: fields.owner.value, repo: fields.repo.value, branch: fields.branch.value || 'main', token: fields.token.value, remember: fields.remember.checked };
    if (!next.owner || !next.repo || !next.token) { toast('Preencha usuário, repositório e token.', 'error'); return; }
    gh.saveConfig(next);
    status.replaceChildren(h('p', { class: 'muted' }, 'Testando conexão…'));
    try {
      const info = await gh.testConnection();
      status.replaceChildren(h('div', { class: 'notice notice--ok' }, icon('check'), h('p', {}, `Conectado a ${info.fullName} com permissão de escrita. Você já pode publicar.`)));
      // relê os dados direto do repositório (versão mais recente)
      const fresh = await loadBase();
      if (JSON.stringify(fresh) !== JSON.stringify(base)) {
        base = fresh;
        conflict = changedKeys().length > 0 && meta.baseHash !== hash(base);
        if (!changedKeys().length) data = clone(base);
      }
      renderStatus();
      setTimeout(() => go('publish'), 1200);
    } catch (err) {
      status.replaceChildren(h('div', { class: 'notice notice--warn' }, icon('alert'), h('p', {}, err.message)));
    }
  };
  return h('div', { class: 'admin-stack' },
    gh.isConfigured(cfg)
      ? h('p', {}, icon('check'), ` Conectado a `, h('strong', {}, `${cfg.owner}/${cfg.repo}`), ` (branch ${cfg.branch}). Dados lidos ${baseSource === 'github' ? 'direto do repositório' : 'do site publicado'}.`)
      : h('p', {}, 'Para o painel publicar sozinho, ele precisa de um ', h('strong', {}, 'token de acesso do GitHub'), '. Isso é feito uma vez em cada aparelho.'),
    h('details', { class: 'gh-help', open: !gh.isConfigured(cfg) },
      h('summary', {}, 'Como criar o token (passo a passo)'),
      h('ol', { class: 'howto-list' },
        h('li', {}, 'Entre no GitHub com a conta dona do site e abra ', h('a', { href: 'https://github.com/settings/personal-access-tokens/new', target: '_blank', rel: 'noopener' }, 'github.com/settings/personal-access-tokens/new'), '.'),
        h('li', {}, h('strong', {}, 'Token name: '), '“Painel do site”. ', h('strong', {}, 'Expiration: '), '90 dias ou 1 ano (depois é só gerar outro).'),
        h('li', {}, h('strong', {}, 'Repository access: '), '“Only select repositories” e escolha ', h('strong', {}, cfg.repo || 'o repositório do site'), '.'),
        h('li', {}, h('strong', {}, 'Permissions → Repository permissions → Contents: '), '“Read and write”. Não marque mais nada.'),
        h('li', {}, 'Clique em ', h('strong', {}, 'Generate token'), ', copie o código (começa com github_pat_) e cole abaixo.'))),
    h('div', { class: 'aform' },
      row('gh-owner', 'Usuário/organização do GitHub', fields.owner),
      row('gh-repo', 'Repositório', fields.repo),
      row('gh-branch', 'Branch', fields.branch, 'Normalmente “main”.'),
      row('gh-token', 'Token de acesso', fields.token, 'Fica salvo só neste navegador. Nunca é enviado para o site nem para o repositório.'),
      h('div', { class: 'afield afield--check afield--wide' },
        h('label', { class: 'switch' }, fields.remember, h('span', { class: 'switch__track', 'aria-hidden': 'true' }), h('span', { class: 'switch__label' }, 'Lembrar neste aparelho')),
        h('p', { class: 'afield__hint' }, 'Desligado: o token é esquecido ao fechar o navegador. Não marque em computadores compartilhados.'))),
    h('div', { class: 'admin-actions' },
      h('button', { class: 'btn btn--primary', type: 'button', onclick: save }, icon('check'), 'Salvar e testar conexão'),
      gh.isConfigured(cfg) ? h('button', { class: 'btn btn--ghost', type: 'button', onclick: () => { gh.forgetToken(); toast('Token removido deste navegador.', 'info'); go('publish'); } }, icon('trash'), 'Desconectar (esquecer token)') : null),
    status,
    h('div', { class: 'notice' }, icon('info'), h('p', {}, h('strong', {}, 'Segurança: '), 'quem tiver o token consegue alterar o site. Não compartilhe o token; se suspeitar de vazamento, apague-o em github.com/settings/personal-access-tokens e gere outro.')));
}

/* ================================================================== EXPORTAR / IMPORTAR */
function jsonText(key) {
  return `${JSON.stringify(data[key], null, 2)}\n`;
}

function download(name, blob) {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function markExported(keys) {
  keys.forEach((k) => { meta.exported[k] = hash(data[k]); });
  persistDraft();
}

function instructionsText() {
  const lines = [
    'ATUALIZAÇÃO DO SITE — gerado pelo painel administrativo',
    `Data: ${new Date().toLocaleString('pt-BR')}`,
    '',
    '1) Substitua no repositório os arquivos da pasta data/:',
    ...DATA_KEYS.map((k) => `   - ${FILE_LABEL[k]}${changedKeys().includes(k) ? '  (ALTERADO)' : ''}`),
  ];
  if (meta.pendingImages.length) {
    lines.push('', '2) Copie estas imagens/vídeos para o projeto (mesmo nome e pasta):');
    meta.pendingImages.forEach((p) => lines.push(`   - ${p.file}  →  ${p.target}`));
  }
  lines.push('', `${meta.pendingImages.length ? '3' : '2'}) Faça o commit no GitHub. Em 1–2 minutos o site é atualizado.`);
  return lines.join('\n');
}

function exportView() {
  const changedList = changedKeys();
  const importResult = h('div');
  return h('div', { class: 'admin-stack' },
    panel('Situação', fileStatusTable(),
      changedList.length ? null : h('p', { class: 'muted' }, 'Nenhuma alteração em relação ao site publicado.')),
    panel('Exportar',
      h('p', {}, 'Baixe os arquivos e substitua-os na pasta ', h('code', {}, 'data/'), ' do repositório. ', h('strong', {}, 'Exportar não publica o site'), ': a publicação acontece quando os arquivos são enviados ao GitHub.'),
      h('div', { class: 'admin-actions' },
        h('button', { class: 'btn btn--primary', type: 'button', onclick: () => {
          const files = DATA_KEYS.map((k) => ({ name: FILE_LABEL[k], content: jsonText(k) }));
          files.push({ name: 'LEIA-ME-ATUALIZACAO.txt', content: instructionsText() });
          download(`site-dados-${new Date().toISOString().slice(0, 10)}.zip`, createZip(files));
          markExported(DATA_KEYS);
          toast('Pacote .zip baixado. Agora substitua os arquivos no repositório.', 'success', 5000);
          go('export');
        } }, icon('download'), 'Baixar todos (.zip)')),
      h('div', { class: 'export-files' }, DATA_KEYS.map((k) => h('div', { class: 'export-file' },
        h('code', {}, FILE_LABEL[k]),
        changedList.includes(k) ? h('span', { class: 'pill pill--warn' }, 'alterado') : h('span', { class: 'pill' }, 'sem alterações'),
        h('button', { class: 'btn btn--ghost btn--sm', type: 'button', onclick: () => {
          download(`${k}.json`, new Blob([jsonText(k)], { type: 'application/json' }));
          markExported([k]);
          go('export');
        } }, icon('download'), `Baixar ${k}.json`)))),
      meta.pendingImages.length ? h('div', { class: 'notice notice--warn' }, icon('alert'),
        h('div', {}, h('p', {}, h('strong', {}, 'Imagens novas para copiar para o projeto:')),
          h('ul', { class: 'pending-images' }, meta.pendingImages.map((p) => h('li', {}, h('span', {}, p.file), ' → ', h('code', {}, p.target),
            h('button', { class: 'link-btn', type: 'button', onclick: () => { meta.pendingImages = meta.pendingImages.filter((x) => x !== p); persistDraft(); go('export'); } }, 'já copiei'))))))
        : null),
    panel('Importar',
      h('p', {}, 'Carregue arquivos .json exportados anteriormente (ou o .zip gerado pelo painel). Os dados são validados antes de serem aplicados ao rascunho.'),
      h('label', { class: 'btn btn--ghost' }, icon('upload'), 'Escolher arquivos',
        h('input', { type: 'file', accept: '.json,.zip,application/json,application/zip', multiple: true, class: 'sr-only', onchange: (e) => handleImport(e.target.files, importResult) })),
      importResult),
    panel('Descartar',
      h('p', { class: 'muted' }, 'Volta todas as áreas para os dados publicados atualmente no site.'),
      h('button', { class: 'btn btn--danger btn--sm', type: 'button', onclick: discardDraft }, icon('trash'), 'Descartar rascunho')));
}

async function handleImport(fileList, out) {
  const entries = [];
  for (const file of Array.from(fileList || [])) {
    try {
      if (/\.zip$/i.test(file.name)) {
        for (const z of await readZip(file)) if (/\.json$/i.test(z.name)) entries.push({ name: z.name, text: z.text });
      } else {
        entries.push({ name: file.name, text: await file.text() });
      }
    } catch (err) {
      entries.push({ name: file.name, error: err.message });
    }
  }
  const results = entries.map((e) => {
    if (e.error) return { ...e, errors: [e.error], warnings: [] };
    let json;
    try { json = JSON.parse(e.text); } catch { return { ...e, errors: ['Formato JSON inválido.'], warnings: [] }; }
    const key = detectDataKey(json, e.name);
    if (!key) return { ...e, errors: ['Não foi possível identificar o tipo de arquivo.'], warnings: [] };
    const { errors, warnings } = validateData(key, json);
    if (key === 'products' && !errors.length) {
      const catIds = new Set(((entries.find((x) => /categor/i.test(x.name)) && safeParse(entries.find((x) => /categor/i.test(x.name)).text)?.categories) || data.categories.categories || []).map((c) => c.id));
      json.products.forEach((p) => { if (p.category && !catIds.has(p.category)) warnings.push(`Produto “${p.id}” usa a categoria “${p.category}”, que não existe.`); });
    }
    return { ...e, key, json, errors, warnings };
  });
  const valid = results.filter((r) => !r.errors.length);
  out.replaceChildren(
    h('ul', { class: 'import-list' }, results.map((r) => h('li', { class: r.errors.length ? 'is-error' : 'is-ok' },
      h('p', {}, h('strong', {}, r.name), r.key ? ` → ${FILE_LABEL[r.key]}` : ''),
      r.errors.length ? h('ul', {}, r.errors.map((x) => h('li', {}, `Erro: ${x}`))) : h('p', { class: 'small' }, importSummary(r)),
      r.warnings.length ? h('ul', { class: 'warn' }, r.warnings.slice(0, 8).map((x) => h('li', {}, `Atenção: ${x}`))) : null))),
    valid.length ? h('div', { class: 'admin-actions' },
      h('button', { class: 'btn btn--primary', type: 'button', onclick: () => {
        if (!window.confirm(`Substituir no rascunho: ${valid.map((v) => FILE_LABEL[v.key]).join(', ')}?`)) return;
        valid.forEach((v) => { data[v.key] = v.json; });
        changed();
        persistDraft();
        toast('Arquivos importados para o rascunho. Revise e clique em “Publicar”.', 'success', 5000);
        go('overview');
      } }, icon('check'), `Aplicar ${valid.length} ${valid.length === 1 ? 'arquivo' : 'arquivos'} válidos`)) : null);
}

function safeParse(t) {
  try { return JSON.parse(t); } catch { return null; }
}

function importSummary(r) {
  if (r.key === 'products') return `${r.json.products.length} produtos (atual: ${(data.products.products || []).length}).`;
  if (r.key === 'categories') return `${r.json.categories.length} categorias (atual: ${(data.categories.categories || []).length}).`;
  if (r.key === 'testimonials') return `${r.json.testimonials.length} depoimentos (atual: ${(data.testimonials.testimonials || []).length}).`;
  return `Empresa: ${r.json.company?.name}.`;
}

/* atalho de teclado: Ctrl/Cmd+S salva o rascunho */
document.addEventListener('keydown', (e) => {
  if (!opened) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    persistDraft();
    toast('Rascunho salvo neste navegador.', 'info');
  }
});

