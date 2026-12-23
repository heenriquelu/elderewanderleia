/* Regras do pedido: preços (quando configurados), descrição dos itens e
   montagem da mensagem enviada ao WhatsApp. */
import { formatCurrency } from './utils.js';

export const UNKNOWN_SIZE = '__unknown__';

export const AVAILABILITY_LABEL = {
  available: 'Disponível',
  'on-demand': 'Sob encomenda',
  unavailable: 'Indisponível no momento',
};

export function sizeLabel(size) {
  if (size === UNKNOWN_SIZE) return 'Não sei minha numeração (preciso de ajuda)';
  return size ? `Aro ${size}` : '—';
}

export function typeLabel(type) {
  return type === 'pair' ? 'Par de alianças' : 'Unidade';
}

export function widthLabel(width) {
  return width ? `${width} mm` : '—';
}

export function deliveryLabel(product, id) {
  if (!id) return '';
  return product?.options.delivery.find((d) => d.id === id)?.label || (id === 'pickup' ? 'Retirar na loja' : 'Combinar envio pelo WhatsApp');
}

export function finishLabel(product, finishId) {
  if (!finishId) return '';
  return product?.options.finishes.find((f) => f.id === finishId)?.label || finishId;
}

/* ---------------- Preços ----------------
   pricing.mode:
   - "consult" → sem preço (mostra pricing.label ou o texto padrão)
   - "price"   → preço base (pricing.unit por unidade; pricing.pair por par,
                 vazio = 2× unidade) + acréscimos: numeração (sizes[].add),
                 acabamento (finishes[].add), gravação (engraving.price) e
                 opcionais (extras[].price: Forro Inox, Pedra brilhante).
                 Cada acréscimo é cobrado "por unidade" (no par, 2×) ou
                 "por par" (1×): sizesAddPer, finishes[].per, engraving.pricePer,
                 extras[].pricePer.
   Retorna null sempre que o valor não puder ser calculado com segurança. */
function basePrice(pricing, type) {
  const unit = typeof pricing.unit === 'number' ? pricing.unit : null;
  const pair = typeof pricing.pair === 'number' ? pricing.pair : null;
  if (type === 'pair') return pair ?? (unit !== null ? unit * 2 : null);
  return unit;
}

export const isPriced = (product) => product?.pricing.mode === 'price' &&
  ((product.options.allowUnit && typeof product.pricing.unit === 'number') ||
   (product.options.allowPair && basePrice(product.pricing, 'pair') !== null));

export function sizeAdd(product, size) {
  return product.options.sizes.find((s) => s.size === size)?.add || 0;
}
export function widthAdd(product, width) {
  return product.options.widths.find((w) => w.width === width)?.add || 0;
}
export function findFinish(product, finishId) {
  return product.options.finishes.find((f) => f.id === finishId);
}
export const hasExtra = (piece, id) => !!piece.extras?.includes(id);
const anySizeAdd = (product) => product.options.sizes.some((s) => s.add > 0);

/* Acréscimo conforme a forma de cobrança:
   "unit" → soma o valor de cada peça (no par, as duas)
   "pair" → cobra uma vez por item (no par, o maior valor entre as peças) */
const charge = (values, mode) => (mode === 'pair' ? Math.max(0, ...values) : values.reduce((a, b) => a + b, 0));

export function itemUnitPrice(item, product) {
  if (!isPriced(product)) return null;
  const base = basePrice(product.pricing, item.type);
  if (base === null) return null;
  const o = product.options;
  if (item.pieces.some((pc) => pc.size === UNKNOWN_SIZE) && anySizeAdd(product)) return null; // depende da numeração
  const finish = findFinish(product, item.finish);
  const engraved = o.engraving.enabled ? item.pieces.filter((pc) => pc.engrave && pc.engraving).length : 0;
  return base
    + charge(item.pieces.map((pc) => sizeAdd(product, pc.size)), o.sizesAddPer)
    + (o.widths.length ? charge(item.pieces.map((pc) => widthAdd(product, pc.width)), o.widthsAddPer) : 0)
    + charge(item.pieces.map(() => finish?.add || 0), finish?.per)
    + charge(Array(engraved).fill(o.engraving.price), o.engraving.pricePer)
    + o.extras.reduce((sum, x) => sum + charge(item.pieces.map((pc) => (hasExtra(pc, x.id) ? x.price : 0)), x.pricePer), 0);
}

export function itemTotal(item, product) {
  const unit = itemUnitPrice(item, product);
  return unit === null ? null : unit * item.quantity;
}

/** Texto do acréscimo ao lado das opções. No par, deixa claro se é "cada" ou "o par". */
export function addLabel(value, product, settings, mode = 'unit', type = 'unit') {
  if (!(value > 0 && isPriced(product))) return '';
  const v = `+ ${formatCurrency(value, settings.currency)}`;
  if (type !== 'pair') return v;
  return mode === 'pair' ? `${v} o par` : `${v} cada`;
}

/** Texto de preço exibido no card e no detalhe do produto. */
export function priceDisplay(product, settings) {
  const p = product.pricing;
  const fallback = p.label || settings.noPriceLabel;
  const cur = settings.currency;
  if (!isPriced(product)) return { text: fallback, value: false };
  const o = product.options;
  const minSize = o.sizes.length ? Math.min(...o.sizes.map((x) => x.add || 0)) : 0;
  const minWidth = o.widths.length ? Math.min(...o.widths.map((x) => x.add || 0)) : 0;
  const finishCost = (pieces) => (o.finishes.length ? Math.min(...o.finishes.map((f) => (f.add || 0) * (f.per === 'pair' ? 1 : pieces))) : 0);
  const extras = (pieces) => minSize * (o.sizesAddPer === 'pair' ? 1 : pieces) + minWidth * (o.widthsAddPer === 'pair' ? 1 : pieces) + finishCost(pieces);
  const hasVariation = o.sizes.some((s) => s.add > 0) || o.widths.some((w) => w.add > 0) || o.finishes.some((f) => f.add > 0) || (o.engraving.enabled && o.engraving.price > 0) || o.extras.some((x) => x.price > 0);
  const options = [];
  if (o.allowUnit && typeof p.unit === 'number') options.push({ v: p.unit + extras(1), t: 'un.' });
  if (o.allowPair && basePrice(p, 'pair') !== null) options.push({ v: basePrice(p, 'pair') + extras(2), t: 'o par' });
  if (hasVariation) return { text: `A partir de ${formatCurrency(Math.min(...options.map((x) => x.v)), cur)}`, value: true };
  return { text: options.map((x) => `${formatCurrency(x.v, cur)} ${x.t}`).join(' · '), value: true };
}

/** Totais do carrinho. O total só é exibido se TODOS os itens tiverem preço. */
export function cartTotals(items, productsById) {
  let total = 0;
  let allPriced = items.length > 0;
  let pieces = 0;
  let units = 0;
  for (const item of items) {
    const t = itemTotal(item, productsById.get(item.productId));
    if (t === null) allPriced = false; else total += t;
    units += item.quantity;
    pieces += item.quantity * (item.type === 'pair' ? 2 : 1);
  }
  return { count: items.length, units, pieces, total: allPriced ? total : null };
}

/* ---------------- Descrição de um item ---------------- */
export function describeItem(item, product) {
  const lines = [];
  lines.push({ label: 'Tipo', value: typeLabel(item.type) });
  if (item.finish) lines.push({ label: 'Acabamento', value: finishLabel(product, item.finish) });
  const shared = item.engravingShared && item.pieces.length > 1;
  item.pieces.forEach((pc, i) => {
    const prefix = item.pieces.length > 1 ? `Peça ${i + 1}` : 'Numeração';
    lines.push({ label: prefix, value: sizeLabel(pc.size), piece: true });
    if (product?.options.widths.length || pc.width) {
      lines.push({ label: item.pieces.length > 1 ? `Largura peça ${i + 1}` : 'Largura', value: widthLabel(pc.width) });
    }
    (product?.options.extras || []).forEach((x) => {
      lines.push({ label: item.pieces.length > 1 ? `${x.label} peça ${i + 1}` : x.label, value: hasExtra(pc, x.id) ? 'Sim' : 'Não' });
    });
    if (product?.options.engraving.enabled && !(shared && i > 0)) {
      const label = item.pieces.length > 1 ? (shared ? 'Gravação (nas duas peças)' : `Gravação peça ${i + 1}`) : 'Gravação';
      lines.push({ label, value: pc.engrave && pc.engraving ? `“${pc.engraving}”` : 'Sem gravação' });
    }
  });
  if (item.delivery) lines.push({ label: 'Entrega', value: deliveryLabel(product, item.delivery) });
  if (item.notes) lines.push({ label: 'Observações', value: item.notes });
  return lines;
}

/* ---------------- Mensagem do WhatsApp ----------------
   Usa formatação do próprio WhatsApp: *negrito* e _itálico_. */
export function buildOrderMessage({ items, productsById, store, generalNotes = '', customerName = '', verifyCode = '', verifyUrl = '' }) {
  const cur = store.settings.currency;
  const out = [];
  out.push(`*${store.company.name}*`);
  out.push(store.settings.whatsappGreeting);
  if (customerName.trim()) out.push(`Meu nome: ${customerName.trim()}`);
  out.push('');

  items.forEach((item, index) => {
    const product = productsById.get(item.productId);
    const name = product?.name || item.snapshot?.name || item.productId;
    out.push(`*${index + 1}. ${name}*`);
    out.push(`Código: ${item.productId}`);
    out.push(`Quantidade: ${item.quantity}${item.type === 'pair' ? (item.quantity > 1 ? ' pares' : ' par') : (item.quantity > 1 ? ' unidades' : ' unidade')}`);
    for (const line of describeItem(item, product)) {
      out.push(`${line.label}: ${line.value}`);
    }
    const total = itemTotal(item, product);
    if (total !== null) out.push(`Valor estimado: ${formatCurrency(total, cur)}`);
    out.push('');
  });

  if (generalNotes.trim()) {
    out.push('*Observações gerais:*');
    out.push(generalNotes.trim());
    out.push('');
  }

  const totals = cartTotals(items, productsById);
  out.push('*Resumo*');
  out.push(`Itens: ${totals.count} · Peças: ${totals.pieces}`);
  out.push(totals.total !== null
    ? `Valor estimado: ${formatCurrency(totals.total, cur)} (a confirmar pela empresa)`
    : 'Valor: a confirmar no atendimento');
  if (verifyCode) {
    out.push('');
    out.push('*Código de verificação do pedido:*');
    out.push(verifyCode);
    if (verifyUrl) out.push(`_Conferência pela loja: ${verifyUrl}_`);
  }
  out.push('');
  out.push('_Pedido montado pelo site. Nenhum pagamento foi realizado._');
  return out.join('\n');
}
