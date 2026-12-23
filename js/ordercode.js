/* Código de verificação do pedido
   -------------------------------------------------------------------------
   Gera um código (ex.: EW-q3J9…) que vai junto na mensagem do WhatsApp.
   Ele guarda, criptografados, os itens do pedido e o valor calculado pelo
   site. Na página verificar.html o atendente cola o código e vê:
     • os itens do pedido;
     • o valor registrado no momento do pedido;
     • o valor recalculado agora, com os preços atuais do catálogo.
   Se o cliente mudar o valor no texto da mensagem, ele não bate com o código.
   Se o código for alterado, a verificação falha (AES-GCM detecta adulteração).

   Limite honesto: o site é estático, então a chave fica no código público.
   Por isso a página também RECALCULA o valor pelo catálogo — mesmo um código
   forjado por alguém técnico não consegue mostrar um preço falso para os
   itens que contém. */
import { CONFIG, EXTRAS } from './config.js';

const PREFIX = 'EW-';
const enc = new TextEncoder();
const dec = new TextDecoder();

export const codeSupported = () => !!(globalThis.crypto && crypto.subtle);

async function key() {
  const raw = await crypto.subtle.digest('SHA-256', enc.encode(CONFIG.orderCodeKey));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

async function pipe(bytes, Stream) {
  const stream = new Blob([bytes]).stream().pipeThrough(new Stream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
const canCompress = () => typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';

function toB64url(bytes) {
  let s = '';
  bytes.forEach((b) => { s += String.fromCharCode(b); });
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromB64url(str) {
  const s = atob(str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

/* Formato compacto: cada item = [id, 'u'|'p', qtd, acabamento, [[aro, gravação, largura, opcionais?]…], gravaçãoÚnica, entrega 'r'|'e'] */
/* opcionais = soma de bits na ordem de EXTRAS (1 = Forro Inox, 2 = Pedra brilhante); omitido se nenhum */
const packExtras = (list = []) => EXTRAS.reduce((bits, x, i) => bits | (list.includes(x.id) ? 1 << i : 0), 0);
const unpackExtras = (bits = 0) => EXTRAS.filter((_, i) => bits & (1 << i)).map((x) => x.id);

function pack(items, total, customerName) {
  return {
    v: 1,
    t: Math.floor(Date.now() / 1000),
    s: total === null || total === undefined ? null : Math.round(total * 100),
    n: (customerName || '').trim().slice(0, 40) || undefined,
    c: items.map((it) => [
      it.productId,
      it.type === 'pair' ? 'p' : 'u',
      it.quantity,
      it.finish || '',
      it.pieces.map((pc) => {
        const extras = packExtras(pc.extras);
        return [pc.size, pc.engrave && pc.engraving ? pc.engraving : '', pc.width || '', ...(extras ? [extras] : [])];
      }),
      it.engravingShared ? 1 : 0,
      it.delivery === 'pickup' ? 'r' : it.delivery === 'ship' ? 'e' : '',
    ]),
  };
}

function unpack(p) {
  return {
    createdAt: new Date(p.t * 1000),
    total: typeof p.s === 'number' ? p.s / 100 : null,
    customerName: p.n || '',
    items: (p.c || []).map(([productId, type, quantity, finish, pieces, shared, delivery]) => ({
      productId,
      type: type === 'p' ? 'pair' : 'unit',
      quantity,
      finish,
      pieces: pieces.map(([size, engraving, width, extras]) => ({ size, width: width || '', engrave: !!engraving, engraving, extras: unpackExtras(extras) })),
      engravingShared: !!shared,
      delivery: delivery === 'r' ? 'pickup' : delivery === 'e' ? 'ship' : '',
    })),
  };
}

/** Gera o código. Retorna '' se o navegador não tiver criptografia disponível. */
export async function createOrderCode(items, total, customerName) {
  if (!codeSupported()) return '';
  let body = enc.encode(JSON.stringify(pack(items, total, customerName)));
  let flag = 0;
  if (canCompress()) {
    const z = await pipe(body, CompressionStream);
    if (z.length < body.length) { body = z; flag = 1; }
  }
  const plain = new Uint8Array(body.length + 1);
  plain[0] = flag;
  plain.set(body, 1);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(), plain));
  const out = new Uint8Array(iv.length + cipher.length);
  out.set(iv);
  out.set(cipher, iv.length);
  return PREFIX + toB64url(out);
}

/** Extrai o código de um texto colado (aceita o código, a mensagem inteira ou o link). */
export function findCode(text) {
  // o código termina no primeiro espaço/quebra de linha (não junta com a linha seguinte)
  const m = String(text || '').match(/EW-[A-Za-z0-9_-]{30,}/);
  return m ? m[0] : '';
}

/** Lê o código. Lança erro se for inválido ou tiver sido alterado. */
export async function readOrderCode(code) {
  const clean = findCode(code);
  if (!clean) throw new Error('Nenhum código de verificação encontrado. Ele começa com “EW-”.');
  let bytes;
  try { bytes = fromB64url(clean.slice(PREFIX.length)); } catch { throw new Error('Código inválido.'); }
  let plain;
  try {
    plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, await key(), bytes.slice(12)));
  } catch {
    throw new Error('Código inválido ou alterado. Ele não foi gerado por este site ou foi modificado depois de gerado.');
  }
  let body = plain.slice(1);
  if (plain[0] === 1) body = await pipe(body, DecompressionStream);
  return unpack(JSON.parse(dec.decode(body)));
}
