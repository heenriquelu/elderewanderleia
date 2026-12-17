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
