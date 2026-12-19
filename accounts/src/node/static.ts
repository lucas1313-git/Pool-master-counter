// Node only: a small static file server for local testing, so the repo's pages and the API share
// one origin (cookies first-party, Origin checks pass). Resolves like Cloudflare's static assets:
// /x -> x, x.html, x/index.html. Never serves dotfiles (.git, .dev.vars, the .data folder),
// node_modules, or anything inside the accounts/ folder (its database lives there).
import { createReadStream, statSync, type Stats } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.xml': 'application/xml',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.pdf': 'application/pdf',
  '.bin': 'application/octet-stream',
};

function fileStat(path: string): Stats | null {
  try {
    return statSync(path);
  } catch {
    return null;
  }
}

export function createStaticHandler(rootDir: string, blockedDirs: string[] = []): (request: Request) => Response {
  const root = resolve(rootDir);
  const blocked = blockedDirs.map((d) => resolve(d));

  function allowed(path: string): boolean {
    if (path !== root && !path.startsWith(root + sep)) return false;
    const rel = path.slice(root.length + 1);
    if (rel.split(sep).some((part) => part.startsWith('.') || part === 'node_modules')) return false;
    return !blocked.some((b) => path === b || path.startsWith(b + sep));
  }

  function find(pathname: string): string | null {
    const base = join(root, pathname);
    const candidates = pathname.endsWith('/') ? [join(base, 'index.html')] : [base, `${base}.html`, join(base, 'index.html')];
    for (const candidate of candidates) {
      const full = resolve(candidate);
      if (!allowed(full)) continue;
      if (fileStat(full)?.isFile()) return full;
    }
    return null;
  }

  function send(path: string, status: number, method: string): Response {
    const type = TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream';
    const headers = { 'content-type': type, 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' };
    if (method === 'HEAD') return new Response(null, { status, headers });
    const body = Readable.toWeb(createReadStream(path)) as ReadableStream<Uint8Array>;
    return new Response(body, { status, headers });
  }

  return (request) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed', { status: 405, headers: { allow: 'GET, HEAD' } });
    }
    let pathname: string;
    try {
      pathname = decodeURIComponent(new URL(request.url).pathname);
    } catch {
      return new Response('Bad request', { status: 400 });
    }
    if (pathname.includes('\0')) return new Response('Bad request', { status: 400 });
    const file = find(pathname);
    if (file) return send(file, 200, request.method);
    const notFound = find('/404.html');
    if (notFound) return send(notFound, 404, request.method);
    return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  };
}
