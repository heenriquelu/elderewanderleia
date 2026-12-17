/* =========================================================================
   PUBLICAÇÃO DIRETA NO GITHUB (sem backend)
   -------------------------------------------------------------------------
   O painel grava os arquivos no repositório usando a API oficial do GitHub
   (api.github.com) com um TOKEN PESSOAL de quem administra o site.
   - O token NUNCA vai para o repositório: fica só no navegador de quem
     administra (localStorage ou sessionStorage).
   - Use um token "fine-grained" com acesso SOMENTE a este repositório e
     permissão "Contents: Read and write".
   - Cada publicação vira um commit; o GitHub Pages republica o site
     automaticamente em 1–2 minutos.
   ========================================================================= */
import { storage } from './utils.js';

const API = 'https://api.github.com';
const CONFIG_KEY = 'ew.admin.github';
const TOKEN_KEY = 'ew.admin.github.token';

export class GithubError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

/* ------------------------------------------------------------ configuração */
export function guessRepo() {
  const host = location.hostname;
  if (host.endsWith('.github.io')) {
    const owner = host.split('.')[0];
    const first = location.pathname.split('/').filter(Boolean)[0];
    return { owner, repo: first || `${owner}.github.io` };
  }
  return { owner: '', repo: '' };
}

export function getConfig() {
  const saved = storage.get(CONFIG_KEY, {}) || {};
  const guess = guessRepo();
  let token = '';
  try { token = sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem(TOKEN_KEY) || ''; } catch { token = ''; }
  return {
    owner: saved.owner || guess.owner,
    repo: saved.repo || guess.repo,
    branch: saved.branch || 'main',
    remember: saved.remember !== false,
    token,
  };
}

export function saveConfig({ owner, repo, branch, token, remember }) {
  storage.set(CONFIG_KEY, { owner: owner.trim(), repo: repo.trim(), branch: (branch || 'main').trim(), remember: !!remember });
  try {
    localStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(TOKEN_KEY);
    if (token) (remember ? localStorage : sessionStorage).setItem(TOKEN_KEY, token.trim());
  } catch { /* ignora */ }
}

export function forgetToken() {
  try { localStorage.removeItem(TOKEN_KEY); sessionStorage.removeItem(TOKEN_KEY); } catch { /* ignora */ }
}

export function isConfigured(cfg = getConfig()) {
  return !!(cfg.owner && cfg.repo && cfg.branch && cfg.token);
}

/* ------------------------------------------------------------ chamadas */
async function api(path, { method = 'GET', body, accept, cfg = getConfig() } = {}) {
  let res;
  try {
    res = await fetch(`${API}${path}`, {
      method,
      headers: {
        Accept: accept || 'application/vnd.github+json',
        Authorization: `Bearer ${cfg.token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
  } catch {
    throw new GithubError('Sem conexão com o GitHub. Verifique a internet e tente novamente.', 0);
  }
  if (!res.ok) {
    let detail = '';
    try { detail = (await res.json()).message || ''; } catch { /* ignora */ }
    const messages = {
      401: 'Token inválido ou expirado. Gere um novo token no GitHub e salve novamente.',
      403: /rate limit/i.test(detail) ? 'Limite de uso da API do GitHub atingido. Aguarde alguns minutos.' : 'O token não tem permissão de escrita neste repositório (precisa de “Contents: Read and write”).',
      404: 'Repositório, branch ou arquivo não encontrado — ou o token não tem acesso a este repositório.',
      409: 'O repositório está vazio ou em conflito. Faça o primeiro envio dos arquivos do site antes.',
      422: 'O GitHub recusou a alteração (conflito com outra publicação). Tente publicar novamente.',
    };
    throw new GithubError(messages[res.status] || `Erro do GitHub (${res.status}) ${detail}`.trim(), res.status);
  }
  if (res.status === 204) return null;
  const type = res.headers.get('content-type') || '';
  return type.includes('json') && !(accept || '').includes('raw') ? res.json() : res.text();
}

const repoPath = (cfg) => `/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}`;

/** Testa a conexão e a permissão de escrita. */
export async function testConnection(cfg = getConfig()) {
  const repo = await api(repoPath(cfg), { cfg });
  if (repo.permissions && repo.permissions.push === false) {
    throw new GithubError('O token só tem permissão de leitura. Ative “Contents: Read and write”.', 403);
  }
  await api(`${repoPath(cfg)}/git/ref/heads/${encodeURIComponent(cfg.branch)}`, { cfg });
  return { fullName: repo.full_name, private: repo.private, htmlUrl: repo.html_url, pagesUrl: repo.has_pages ? pagesUrl(cfg) : null };
}

export function pagesUrl(cfg = getConfig()) {
  return cfg.repo.toLowerCase() === `${cfg.owner.toLowerCase()}.github.io`
    ? `https://${cfg.owner.toLowerCase()}.github.io/`
    : `https://${cfg.owner.toLowerCase()}.github.io/${cfg.repo}/`;
}

/** Lê um arquivo de texto do repositório (versão mais recente, sem cache). */
export async function readText(path, cfg = getConfig()) {
  const url = `${repoPath(cfg)}/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(cfg.branch)}`;
  return api(url, { accept: 'application/vnd.github.raw+json', cfg });
}

/* ------------------------------------------------------------ commit */
function utf8ToBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
    reader.onerror = () => reject(new GithubError('Não foi possível ler a imagem.', 0));
    reader.readAsDataURL(blob);
  });
}

/**
 * Publica vários arquivos em UM único commit.
 * files: [{ path: 'data/products.json', content: 'texto' | Blob }]
 * onProgress(texto) recebe mensagens de andamento.
 */
export async function commitFiles(files, message, onProgress = () => {}, cfg = getConfig()) {
  const base = repoPath(cfg);
  const branch = encodeURIComponent(cfg.branch);

  onProgress('Enviando arquivos…');
  const tree = [];
  let n = 0;
  for (const f of files) {
    n += 1;
    onProgress(`Enviando ${n} de ${files.length}: ${f.path}`);
    const content = typeof f.content === 'string' ? utf8ToBase64(f.content) : await blobToBase64(f.content);
    const blob = await api(`${base}/git/blobs`, { method: 'POST', body: { content, encoding: 'base64' }, cfg });
    tree.push({ path: f.path, mode: '100644', type: 'blob', sha: blob.sha });
  }

  for (let attempt = 0; attempt < 2; attempt++) {
    onProgress('Criando a nova versão do site…');
    const ref = await api(`${base}/git/ref/heads/${branch}`, { cfg });
    const parent = await api(`${base}/git/commits/${ref.object.sha}`, { cfg });
    const newTree = await api(`${base}/git/trees`, { method: 'POST', body: { base_tree: parent.tree.sha, tree }, cfg });
    const commit = await api(`${base}/git/commits`, { method: 'POST', body: { message, tree: newTree.sha, parents: [ref.object.sha] }, cfg });
    try {
      await api(`${base}/git/refs/heads/${branch}`, { method: 'PATCH', body: { sha: commit.sha, force: false }, cfg });
      return { sha: commit.sha, url: commit.html_url || `https://github.com/${cfg.owner}/${cfg.repo}/commit/${commit.sha}` };
    } catch (err) {
      if (err.status !== 422 || attempt === 1) throw err; // outra publicação no meio: tenta de novo
    }
  }
  throw new GithubError('Não foi possível publicar.', 0);
}
