import { PAGE_DEFAULTS } from './public-content-defaults.mjs';

// This project serves PosLoker only. Never infer a canonical origin from Host.
export const PRIMARY_ORIGIN = 'https://posloker.my.id';
export const WWW_HOST = 'www.posloker.my.id';

export function parseMode(row) {
  const mode = row ? JSON.parse(row.value_json) : 'preview';
  if (!['preview', 'live'].includes(mode)) throw new Error('Invalid site mode.');
  return mode;
}

export function canIndex(url, mode) { return url.origin === PRIMARY_ORIGIN && mode === 'live'; }

// Deployment assets: only the canonical public manifest, never checkout data.
// Build once per isolate so an unavailable D1 cannot interrupt crawler requests.
const sitemap = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  PAGE_DEFAULTS.map(({ path }) => '  <url><loc>' + PRIMARY_ORIGIN + path + '</loc></url>').join('\n') + '\n</urlset>\n';
const robots = [
  'User-agent: *', 'Allow: /', 'Disallow: /admin', 'Disallow: /api/',
  'Disallow: /checkout/', 'Disallow: /pembayaran', 'Disallow: /konfirmasi-pembayaran',
  'Disallow: /wp-admin', 'Disallow: /wp-login.php', 'Sitemap: ' + PRIMARY_ORIGIN + '/sitemap.xml', ''
].join('\n');

async function publicMetadata(request, body, type) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body));
  const tag = '"' + Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('') + '"';
  const headers = {
    'Content-Type': type + '; charset=utf-8',
    'Cache-Control': 'public, max-age=0, must-revalidate',
    'X-Content-Type-Options': 'nosniff',
    'ETag': 'W/' + tag
  };
  const matches = (request.headers.get('If-None-Match') || '').split(',')
    .some(value => value.trim() === '*' || value.trim().replace(/^W\//, '') === tag);
  if (matches) return new Response(null, { status: 304, headers });
  return new Response(request.method === 'HEAD' ? null : body, { headers });
}

export async function handleSiteMetadata(request, env, url) {
  if (!['/robots.txt', '/sitemap.xml', '/wp-sitemap.xml'].includes(url.pathname)) return null;
  const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow' };
  if (!['GET', 'HEAD'].includes(request.method)) return new Response('Metode tidak diizinkan.', { status: 405, headers: { ...headers, Allow: 'GET, HEAD' } });
  const isRobots = url.pathname === '/robots.txt';
  if (url.origin === PRIMARY_ORIGIN && env.PUBLIC_CRAWL_ORIGIN === PRIMARY_ORIGIN) {
    return isRobots ? publicMetadata(request, robots, 'text/plain') : publicMetadata(request, sitemap, 'application/xml');
  }
  headers['Content-Type'] = 'text/plain; charset=utf-8';
  const body = isRobots ? 'User-agent: *\nDisallow: /\n' : 'Halaman tidak ditemukan.';
  return new Response(request.method === 'HEAD' ? null : body, { status: isRobots ? 200 : 404, headers });
}
