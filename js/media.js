/* Imagens do painel:
   - otimiza fotos no próprio navegador (redimensiona e converte para WebP/JPG);
   - gera os ícones do site (favicon);
   - guarda as fotos ainda não publicadas no IndexedDB, para não se perderem
     se a aba for fechada antes de publicar. */

/* ------------------------------------------------------------ otimização */
function loadImage(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const im = new Image();
    im.onload = () => resolve({ im, url });
    im.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Arquivo de imagem inválido ou não suportado.')); };
    im.src = url;
  });
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/**
 * Redimensiona para no máximo `maxSize` px no lado maior e converte para WebP
 * (ou JPG/PNG se o navegador não gerar WebP). SVG e GIF são mantidos como estão.
 */
export async function optimizeImage(file, { maxSize = 1600, quality = 0.82 } = {}) {
  const type = (file.type || '').toLowerCase();
  if (type === 'image/svg+xml' || type === 'image/gif') {
    const { im, url } = await loadImage(file);
    URL.revokeObjectURL(url);
    return { blob: file, ext: type === 'image/svg+xml' ? 'svg' : 'gif', width: im.naturalWidth || 800, height: im.naturalHeight || 800 };
  }
  const { im, url } = await loadImage(file);
  const scale = Math.min(1, maxSize / Math.max(im.naturalWidth, im.naturalHeight));
  const width = Math.max(1, Math.round(im.naturalWidth * scale));
  const height = Math.max(1, Math.round(im.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(im, 0, 0, width, height);
  URL.revokeObjectURL(url);

  let blob = await canvasToBlob(canvas, 'image/webp', quality);
  let ext = 'webp';
  if (!blob || blob.type !== 'image/webp') {
    const hasAlpha = type === 'image/png';
    blob = await canvasToBlob(canvas, hasAlpha ? 'image/png' : 'image/jpeg', quality);
    ext = hasAlpha ? 'png' : 'jpg';
  }
  // se a "otimização" ficou maior que o original e o original já é leve, mantém o original
  if (blob.size > file.size && scale === 1 && /image\/(jpeg|webp|png)/.test(type)) {
    return { blob: file, ext: type.split('/')[1].replace('jpeg', 'jpg'), width, height };
  }
  return { blob, ext, width, height };
}

/* ------------------------------------------------------------ vídeos curtos */
export const VIDEO_MAX_BYTES = 25 * 1024 * 1024;
const VIDEO_EXT = { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov', 'video/x-m4v': 'mp4' };

/**
 * Confere um vídeo curto escolhido no painel (formato, tamanho e se o navegador
 * consegue abri-lo) e gera a capa (primeiro quadro, em WebP/JPG).
 * O vídeo em si não é recomprimido: o navegador não faz isso de forma confiável.
 */
export async function prepareVideo(file, { maxBytes = VIDEO_MAX_BYTES, posterSize = 1200 } = {}) {
  const type = (file.type || '').toLowerCase();
  const nameExt = (file.name.split('.').pop() || '').toLowerCase();
  const ext = VIDEO_EXT[type] || (['mp4', 'm4v', 'webm', 'mov'].includes(nameExt) ? nameExt.replace('m4v', 'mp4') : '');
  if (!ext) throw new Error('Formato de vídeo não aceito. Use MP4 (recomendado), WebM ou MOV.');
  if (file.size > maxBytes) {
    const mb = (file.size / 1024 / 1024).toFixed(1);
    throw new Error(`O vídeo tem ${mb} MB e o limite é ${Math.round(maxBytes / 1024 / 1024)} MB. Diminua a duração ou exporte em 720p/1080p (ex.: CapCut, ou “Mais compatível” na câmera do iPhone) e tente de novo. Para vídeos longos, use um link do YouTube.`);
  }

  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  try {
    await new Promise((resolve, reject) => {
      video.onloadeddata = resolve;
      video.onerror = () => reject(new Error('Este navegador não conseguiu abrir o vídeo (provavelmente o formato HEVC do iPhone). Exporte em MP4 (H.264) — no iPhone: Ajustes → Câmera → Formatos → “Mais compatível”.'));
      video.src = url;
    });
    const duration = Number.isFinite(video.duration) ? video.duration : 0;
    const width = video.videoWidth || 0;
    const height = video.videoHeight || 0;

    let poster = null;
    try {
      await new Promise((resolve) => {
        const t = Math.min(0.5, duration / 3 || 0);
        if (t <= 0) { resolve(); return; }
        const timer = setTimeout(resolve, 3000);
        video.onseeked = () => { clearTimeout(timer); resolve(); };
        video.currentTime = t;
      });
      if (width && height) {
        const scale = Math.min(1, posterSize / Math.max(width, height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(width * scale);
        canvas.height = Math.round(height * scale);
        canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
        let blob = await canvasToBlob(canvas, 'image/webp', 0.8);
        let pext = 'webp';
        if (!blob || blob.type !== 'image/webp') { blob = await canvasToBlob(canvas, 'image/jpeg', 0.82); pext = 'jpg'; }
        if (blob) poster = { blob, ext: pext, width: canvas.width, height: canvas.height };
      }
    } catch { poster = null; /* a capa é opcional */ }

    return { blob: file, ext, width, height, duration, poster };
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}

/** Gera ícone quadrado PNG (recorte central) no tamanho pedido. */
export async function squareIcon(file, size, background = null) {
  const { im, url } = await loadImage(file);
  const side = Math.min(im.naturalWidth, im.naturalHeight);
  const sx = (im.naturalWidth - side) / 2;
  const sy = (im.naturalHeight - side) / 2;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (background) { ctx.fillStyle = background; ctx.fillRect(0, 0, size, size); }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(im, sx, sy, side, side, 0, 0, size, size);
  URL.revokeObjectURL(url);
  return canvasToBlob(canvas, 'image/png');
}

/* ------------------------------------------------------------ IndexedDB */
const DB_NAME = 'ew-admin';
const STORE = 'pending-images';
let dbPromise;

function db() {
  if (!('indexedDB' in window)) return Promise.reject(new Error('IndexedDB indisponível'));
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function tx(mode, fn) {
  return db().then((d) => new Promise((resolve, reject) => {
    const t = d.transaction(STORE, mode);
    const result = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(result?.result);
    t.onerror = () => reject(t.error);
  }));
}

export const pendingBlobs = {
  put: (path, blob) => tx('readwrite', (s) => s.put(blob, path)).catch(() => null),
  get: (path) => tx('readonly', (s) => s.get(path)).catch(() => null),
  delete: (path) => tx('readwrite', (s) => s.delete(path)).catch(() => null),
  clear: () => tx('readwrite', (s) => s.clear()).catch(() => null),
};
