/* Vídeos externos (YouTube, Vimeo ou outro link)
   O player só é carregado quando o visitante clica em "assistir": a página
   fica leve e o YouTube/Vimeo não recebe dados de quem não assistiu. */
import { h, icon } from './utils.js';

/** Identifica o vídeo a partir do link colado no painel. */
export function parseVideo(url) {
  const raw = String(url || '').trim();
  if (!raw) return null;
  let u;
  try { u = new URL(raw.startsWith('http') ? raw : `https://${raw}`); } catch { return null; }
  const host = u.hostname.replace(/^www\.|^m\./, '');
  let id = null;
  let vertical = false;
  if (host === 'youtu.be') id = u.pathname.slice(1).split('/')[0];
  else if (host.endsWith('youtube.com') || host === 'youtube-nocookie.com') {
    const parts = u.pathname.split('/').filter(Boolean);
    if (u.searchParams.get('v')) id = u.searchParams.get('v');
    else if (['shorts', 'embed', 'live', 'v'].includes(parts[0])) { id = parts[1]; vertical = parts[0] === 'shorts'; }
  }
  if (id && /^[\w-]{6,20}$/.test(id)) {
    const start = parseInt(u.searchParams.get('t') || u.searchParams.get('start') || '0', 10) || 0;
    return {
      provider: 'youtube', label: 'YouTube', id, vertical, url: raw,
      embed: `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&playsinline=1${start ? `&start=${start}` : ''}`,
      thumb: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    };
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const vid = u.pathname.split('/').filter((p) => /^\d+$/.test(p))[0];
    if (vid) return { provider: 'vimeo', label: 'Vimeo', id: vid, url: raw, embed: `https://player.vimeo.com/video/${vid}?autoplay=1&dnt=1` };
  }
  return { provider: 'link', label: host, url: u.href };
}

/** Bloco de vídeo: capa clicável que troca pelo player (ou botão para links comuns). */
export function videoBlock(url, title = 'Vídeo') {
  const v = parseVideo(url);
  if (!v) return null;
  if (v.provider === 'link') {
    return h('a', { class: 'btn btn--ghost video-link', href: v.url, target: '_blank', rel: 'noopener' }, icon('video'), `Assistir ao vídeo: ${title}`);
  }
  const frame = h('div', { class: `video ${v.vertical ? 'video--vertical' : ''}` });
  const play = () => {
    frame.replaceChildren(h('iframe', {
      src: v.embed, title, loading: 'lazy', allowfullscreen: true,
      allow: 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen',
      referrerpolicy: 'strict-origin-when-cross-origin',
    }));
  };
  frame.append(h('button', { class: 'video__cover', type: 'button', onclick: play, 'aria-label': `Assistir: ${title} (${v.label})` },
    v.thumb ? h('img', { src: v.thumb, alt: '', loading: 'lazy', decoding: 'async', onerror: (e) => e.target.remove() }) : null,
    h('span', { class: 'video__play' }, icon('play')),
    h('span', { class: 'video__caption' }, title, h('small', {}, ` · ${v.label}`))));
  return frame;
}
