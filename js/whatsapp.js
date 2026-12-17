/* Integração com o WhatsApp (wa.me)
   Formato: https://wa.me/55DDDNUMERO?text=MENSAGEM_CODIFICADA
   O número é configurado no data/store.json (contact.whatsapp) ou pelo painel. */
import { onlyDigits } from './utils.js';

/** Número limpo (só dígitos). Vazio ou em modo demonstração → sem destinatário. */
export function whatsappNumber(store) {
  if (store.contact.whatsappDemo) return '';
  let digits = onlyDigits(store.contact.whatsapp);
  // número brasileiro digitado sem o 55 (DDD + número): completa o código do país
  if (digits.length === 10 || digits.length === 11) digits = `55${digits}`;
  return digits.length >= 12 ? digits : '';
}

/** No modo demonstração o link fica sem número: o WhatsApp abre com a
 *  mensagem pronta e pede para escolher o contato, evitando enviar pedidos
 *  para números de terceiros. */
export function isWhatsappDemo(store) {
  return whatsappNumber(store) === '';
}

export function whatsappLink(store, text = '') {
  const number = whatsappNumber(store);
  const query = text ? `?text=${encodeURIComponent(text)}` : '';
  return `https://wa.me/${number}${query}`;
}

/** Abre o WhatsApp a partir de um clique do usuário (evita bloqueio de pop-up). */
export function openWhatsapp(store, text) {
  const url = whatsappLink(store, text);
  const win = window.open(url, '_blank');
  if (win) {
    try { win.opener = null; } catch { /* ignora */ }
  } else {
    // Pop-up bloqueado: tenta por um link comum
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener';
    document.body.append(a);
    a.click();
    a.remove();
  }
  return url;
}
