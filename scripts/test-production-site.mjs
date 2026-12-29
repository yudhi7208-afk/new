import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Script } from 'node:vm';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { PAGE_DEFAULTS } from '../src/public-content-defaults.mjs';
import { promoStart, promoEnd } from '../src/daily-discount.mjs';

// A fresh, fully local Workers runtime with synthetic D1 settings only. No
// command arguments, credentials, remote bindings, DNS or existing databases.
assert.equal(process.argv.length, 2, 'This isolated test accepts no target or database arguments.');
const root = fileURLToPath(new URL('../', import.meta.url));
const bundled = await build({ absWorkingDir: root, entryPoints: ['src/worker.mjs'], bundle: true, write: false, format: 'esm', platform: 'browser', logLevel: 'silent', define: { 'Date.now': 'syntheticTestTime' } });
// Only this isolated test bundle has a controllable clock; there is no production override.
const runtime = (at, bindings = {}) => new Miniflare(convertV4MiniflareOptions({
  bindings,
  modules: true, script: 'const syntheticTestTime = () => ' + at + ';\n' + bundled.outputFiles[0].text, compatibilityDate: '2026-10-30',
  d1Databases: ['CUSTOMER_DB'], r2Buckets: ['CUSTOMER_FILES'],
  assets: { directory: fileURLToPath(new URL('../public/', import.meta.url)), binding: 'ASSETS', run_worker_first: true, routerConfig: { has_user_worker: true } },
}));
const primary = 'https://posloker.my.id', preview = 'https://new.yudhi7208.workers.dev';
const brand = '/assets/brand/';
const brandIcon = primary + brand + 'icon-512.png';
const icons = ['icon-32.png', 'icon-192.png', 'apple-touch-icon.png'];
const catalog = { cities: PAGE_DEFAULTS.filter(page => page.path.startsWith('/area/') && page.path !== '/area/').map(page => ({ name: page.label, pricingKey: 'default' })), pricing: { default: [{ id: 'contoh', name: 'Paket Contoh', price: 10000, features: ['Contoh sintetis'] }] } };
const payout = { bankName: 'BANK SINTETIS', bankAccount: 'TEST-ONLY', bankHolder: 'Contoh Sintetis', whatsapp: '6280000000000', maxUploadMb: 1 };
const checkNoIndex = response => assert.match(response.headers.get('X-Robots-Tag') || '', /noindex/);

// Exercise the actual inline hint emitted by the Worker, without loading an image.
function checkPromoPreload(html, firstPoster, daily = false) {
  const early = html.match(/<script\b[^>]*id="pl-promo-early"[^>]*>(.*?)<\/script>/s);
  assert.ok(early && early.index < html.search(/rel=['"]stylesheet['"]/), 'Discover the first poster before CSS.');
  const script = new Script(early[1]);
  const dailyUntil = early[0].match(/\bdata-daily-until="(\d+)"/)?.[1];
  assert.equal(dailyUntil, daily ? String(promoEnd) : undefined);
  function hints(time, url = '/', session = {}, local = {}, device = {}) {
    const links = [];
    class HTMLDialogElement { showModal() {} }
    script.runInNewContext({
      window: { HTMLDialogElement, ...device }, HTMLDialogElement, location: new URL(url, primary), URLSearchParams,
      Date: { now: () => Date.parse((daily ? '2026-12-20T' : '2027-01-01T') + time + ':00+07:00') },
      sessionStorage: { getItem: key => session[key] ?? null }, localStorage: { getItem: key => local[key] ?? null },
      document: { currentScript: { dataset: { dailyUntil } }, createElement: tag => ({ tag }), head: { appendChild: link => links.push(link) } },
    });
    return links;
  }
  const links = hints('07:00');
  assert.equal(links.length, 1);
  const hint = links[0];
  assert.deepEqual([hint.tag, hint.rel, hint.as, hint.fetchPriority, hint.href], ['link', 'preload', 'image', 'high', firstPoster]);
  assert.ok(hint.imageSizes);
  for (const device of [
    { matchMedia: query => ({ matches: query === '(max-width: 767px)' }) },
    { navigator: { connection: { downlink: 2 } } },
    { navigator: { connection: { effectiveType: '3g' } } },
    { navigator: { connection: { saveData: true } } },
  ]) {
    const compact = hints('12:00', '/', {}, {}, device);
    assert.equal(compact.length, 1);
    assert.equal(compact[0].href, firstPoster.replace('.webp', '-640.webp'));
    assert.ok(!compact[0].imageSrcset);
  }
  assert.deepEqual(hint.imageSrcset.split(',').map(item => item.trim().split(/\s+/)[0]),
    [firstPoster.replace('.webp', '-640.webp'), firstPoster.replace('.webp', '-720.webp'), firstPoster]);
  assert.equal(hints('20:57').length, 1);
  assert.equal(hints('20:58').length, 0);
  assert.equal(hints('06:59').length, 0);
  assert.equal(hints('21:00', '/', { 'posloker-posting-hours-seen-v1': '1' }).length, 1);
  for (const url of ['/#pilih-paket', '/#faq', '/?kota=Medan', '/?service=les-privat']) assert.equal(hints('12:00', url).length, 0, url);
  assert.equal(hints('12:00', '/', { 'posloker-homepage-promo-seen-v2': '1' }).length, 0);
  assert.equal(hints('12:00', '/', {}, { 'pl-preferences-v1': 'allow', 'pl-promo-until': '2000000000000' }).length, 0);
}

async function seed(mf) {
  const db = await mf.getD1Database('CUSTOMER_DB');
  for (const name of ['0001_customer_data.sql', '0002_order_files.sql', '0003_admin.sql', '0004_order_admin.sql', '0005_checkout.sql', '0006_business_admin.sql', '0007_order_archive.sql', '0008_receipt_access.sql']) {
    const sql = (await readFile(new URL('../migrations/' + name, import.meta.url), 'utf8')).replace(/^--.*$/gm, '');
    for (const statement of sql.split(';').map(value => value.trim()).filter(Boolean)) await db.prepare(statement).run();
  }
  await db.batch([
    db.prepare('INSERT INTO admin_setup(id,token_hash,expires_at,consumed_at) VALUES(1,?,?,?)').bind('c'.repeat(64), 1, 1),
    db.prepare('INSERT INTO commerce_settings VALUES(?,?)').bind('catalog_json', JSON.stringify(catalog)),
    db.prepare('INSERT INTO commerce_settings VALUES(?,?)').bind('payout_json', JSON.stringify(payout)),
  ]);
  return mode => db.prepare("UPDATE commerce_settings SET value_json=? WHERE key='mode'").bind(JSON.stringify(mode)).run();
}

const promoSlides = ['les-privat', 'story-6k', '5k', 'qris', 'guru', 'media-sosial'].map(id => '/assets/web/promo-' + id + '.webp');
const dailySlide = '/assets/web/promo-diskon-harian.webp';
for (const [at, active] of [[promoStart - 1, false], [promoStart, true], [promoEnd - 1, true]]) {
  const fixture = runtime(at);
  try {
    const mode = await seed(fixture);
    await mode('live');
    const response = await fixture.dispatchFetch(primary + '/');
    assert.equal(response.status, 200);
    const html = await response.text();
    checkPromoPreload(html, active ? dailySlide : promoSlides[0], active);
    const promo = html.match(/<dialog id="pl-homepage-promo"[^>]*>(.*?)<\/dialog>/s)[1];
    const posters = [...promo.matchAll(/<img\b[^>]*data-src="([^"]+)"[^>]*>/g)];
    assert.deepEqual(posters.map(([, path]) => path), active ? [dailySlide, ...promoSlides] : promoSlides);
    assert.equal(posters.filter(([tag]) => !/\shidden\b/.test(tag)).length, 1);
    assert.doesNotMatch(posters[0][0], /\shidden\b/);
    assert.match(posters[0][0], /fetchpriority="high"/);
    assert.ok(posters.slice(1).every(([tag]) => !tag.includes('fetchpriority="high"')));
    if (active) {
      assert.match(posters[0][0], /data-daily-promo/);
      assert.match(posters[0][0], /31 Desember 2026/);
      assert.match(promo, />1 \/ 7<\/span>/);
      assert.equal((promo.match(/href="\/\?pilih-layanan#pilih-paket"/g) || []).length, 2);
      assert.doesNotMatch(promo, /data-order-service/);
      assert.match(html, /Harga sebelum diskon\. Potongan otomatis saat checkout\./);
    }
  } finally { await fixture.dispose(); }
}

const staging = runtime(promoEnd);
try {
  await seed(staging);
  const fetch = (origin, path) => staging.dispatchFetch(origin + path, { redirect: 'manual' });
  for (const origin of [primary, preview]) {
    const response = await fetch(origin, '/');
    assert.equal(response.status, 200, 'Preview home must render: ' + await response.clone().text());
    checkNoIndex(response);
    const html = await response.text();
    assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
    assert.doesNotMatch(html, /google-site-verification/);
    assert.match(html, /<aside class="migration-preview"/);
    assert.ok(html.includes('/assets/preview.css'));
    assert.match(await (await fetch(origin, '/robots.txt')).text(), /^User-agent: \*\nDisallow: \/\n$/);
    for (const path of ['/sitemap.xml', '/wp-sitemap.xml']) {
      const hidden = await fetch(origin, path);
      assert.equal(hidden.status, 404);
      checkNoIndex(hidden);
    }
  }
} finally { await staging.dispose(); }

const { PUBLIC_CRAWL_ORIGIN } = JSON.parse(await readFile(root + 'wrangler.jsonc', 'utf8')).vars;
assert.equal(PUBLIC_CRAWL_ORIGIN, primary);
const mf = runtime(promoEnd, { PUBLIC_CRAWL_ORIGIN });
const fetch = (origin, path, init = {}) => mf.dispatchFetch(origin + path, { redirect: 'manual', ...init });
try {
  // Before any database tables exist, only the public manifest is needed.
  const staticBodies = new Map();
  for (const path of ['/robots.txt', '/sitemap.xml', '/wp-sitemap.xml']) {
    const response = await fetch(primary, path);
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.has('X-Robots-Tag'), false);
    assert.equal(response.headers.has('Set-Cookie'), false);
    assert.match(response.headers.get('Cache-Control'), /^public, max-age=0, must-revalidate$/);
    const etag = response.headers.get('ETag');
    assert.match(etag, /^W\/"[a-f0-9]{64}"$/);
    staticBodies.set(path, await response.text());
    for (const method of ['GET', 'HEAD']) {
      const fresh = await fetch(primary, path, { method, headers: { 'If-None-Match': '"old", ' + etag } });
      assert.equal(fresh.status, 304);
      assert.equal(fresh.headers.get('ETag'), etag);
      assert.equal(await fresh.text(), '');
      const stale = await fetch(primary, path, { method, headers: { 'If-None-Match': '"old"' } });
      assert.equal(stale.status, 200);
      assert.equal(await stale.text(), method === 'HEAD' ? '' : staticBodies.get(path));
    }
    const hidden = await fetch(preview, path, { headers: { 'If-None-Match': etag } });
    assert.equal(hidden.status, path === '/robots.txt' ? 200 : 404);
    checkNoIndex(hidden);
    assert.doesNotMatch(await hidden.text(), /<loc>|Sitemap:/);
  }
  assert.equal(staticBodies.get('/sitemap.xml'), staticBodies.get('/wp-sitemap.xml'));
  const setMode = await seed(mf);
  await setMode('live');
  for (const page of PAGE_DEFAULTS) {
    const response = await fetch(primary, page.path);
    assert.equal(response.status, 200, 'Every primary public page is available.');
    assert.equal(response.headers.get('X-Robots-Tag'), 'index, follow');
    assert.ok(!response.headers.has('ETag') && response.headers.get('Cache-Control')?.includes('no-store'));
    const html = await response.text();
    assert.match(html, /<meta name="robots" content="index, follow">/);
    assert.equal((html.match(/google-site-verification/g) || []).length, page.path === '/' ? 1 : 0, page.path);
    assert.ok(html.includes('<link rel="canonical" href="' + primary + page.path + '"'));
    if (html.includes('property="og:url"')) assert.ok(html.includes('property="og:url" content="' + primary + page.path + '"'));
    assert.ok(!html.includes('<aside class="migration-preview"') && !html.includes('Checkout Cloudflare hanya simulasi.'));
    assert.ok(!html.includes('/assets/preview.css'), page.path);
    assert.ok(!html.includes("item.id !== 'komplit-plus'"), 'The package popup must not hide an offered Plus package.');
    assert.equal((html.match(/property="og:image"/g) || []).length, 1, page.path);
    const head = html.split('</head>')[0];
    const links = head.match(/<link\b[^>]*>/g) || [];
    for (const file of icons) {
      const rel = file === 'apple-touch-icon.png' ? 'apple-touch-icon' : 'icon';
      assert.ok(links.some(tag =>
        tag.includes('rel="' + rel + '"') && tag.includes('href="' + brand + file + '"')), page.path + ' ' + file);
    }
    assert.doesNotMatch(head, /cropped-favicon/, page.path);
    assert.match(html.match(/<header\b.*?<\/header>/s)?.[0] || '', /<img\b[^>]*\ssrc="\/assets\/brand\/posloker\.svg"/, page.path);
    assert.match(html.match(/<footer\b.*?<\/footer>/s)?.[0] || '', /<img\b[^>]*\ssrc="\/assets\/brand\/posloker-light\.svg"/, page.path);
    if (page.path === '/' || page.path === '/area/') {
      assert.ok(head.includes('property="og:image" content="' + brandIcon + '"'), page.path);
      assert.ok(head.includes('name="twitter:image" content="' + brandIcon + '"'), page.path);
    }
    assert.ok(html.includes('href="/privasi/"'));
    assert.match(head, /<script\b(?=[^>]*\sdefer\b)[^>]*\ssrc="\/checkout\/preview-links\.js\?v=services-1"/, page.path);
    for (const [tag] of html.matchAll(/<script\b[^>]*\sid="posloker-payment-js"[^>]*>/g)) {
      assert.match(tag, /\sdefer\b/, page.path + ' must keep payment setup after link handling');
    }
    if (page.path !== '/area/') {
      assert.ok(html.includes('href="/assets/story-picker.css?v=daily-1"'), page.path);
      assert.match(html, /data-posting="loker"[^>]*aria-current="true">Posting Loker Guru/);
      assert.match(html, /data-posting="les-privat"[^>]*>Promosi Les Privat/);
      const picker = html.indexOf('src="/assets/story-picker.js?v=daily-1"');
      assert.ok(picker > 0 && picker < html.indexOf('id="posloker-main-js"'), page.path);
    }
    if (page.path === '/') {
      assert.match(html.split('</head>')[0], /<meta name="google-site-verification" content="[\w-]+"/);
      checkPromoPreload(html, promoSlides[0]);
      assert.ok(html.includes('pl-w-title pl-w-service'));
      assert.ok(!html.includes('serviceNav.cloneNode'), 'Do not duplicate the service switch inside the order dialog.');
      assert.ok(!html.includes('/posloker-payment/assets/frontend.css'));
      assert.ok(!html.includes('/posloker-payment/assets/frontend.js'));
      assert.match(html, /id="posloker-main-js"[^>]*defer/);
      assert.match(html, /var poslokerData = .*"pricing":\{"default":\[\{"id":"contoh"/);
      assert.match(html, /var poslokerPayment = .*"pricing":\{\}/);
      assert.ok(html.includes('<source media="(max-width: 480px)" srcset="/assets/web/hero-480.webp">'));
      assert.ok(html.includes('<source media="(max-width: 767px)" srcset="/assets/web/hero-800.webp">'));
      assert.match(html, /<img\b[^>]*srcset="[^"]*hero-480\.webp 480w[^"]*hero-800\.webp 800w/);
      const posters = [...html.matchAll(/<img\b[^>]*data-src="(\/assets\/web\/promo-[^"]+)"[^>]*>/g)];
      assert.deepEqual(posters.map(match => match[1]), promoSlides);
      assert.deepEqual(posters.filter(match => !/\shidden\b/.test(match[0])).map(match => match[1]), [promoSlides[0]]);
      assert.match(posters[0][0], /alt="[^"]*promosi jasa les privat/i);
      assert.match(posters[0][0], /data-service="les-privat"/);
      assert.match(posters[1][0], /alt="[^"]*Instagram Story[^"]*Rp6\.000[^"]*24 jam/);
      assert.match(posters[0][0], /fetchpriority="high"/);
      assert.ok(posters.slice(1).every(([tag]) => !tag.includes('fetchpriority="high"')));
      const promo = html.match(/<dialog id="pl-homepage-promo"[^>]*>(.*?)<\/dialog>/s)[1];
      assert.equal((promo.match(/href="\/\?service=les-privat#pilih-paket" data-order-service="les-privat"/g) || []).length, 2);
      assert.ok(posters.every(([tag]) => !/\s(?:src|srcset)=/.test(tag)), 'Do not force posters on ineligible views.');
      assert.ok(html.includes('>1 / ' + promoSlides.length + '</span>'));
    }
    assert.doesNotMatch(html, /<img [^>]*city-placeholder|--location-image:url\('[^']*\/cities\/[^']*\.(?:jpg|png)'/);
    for (const ld of html.matchAll(/<script type="application\/ld\+json">(.+?)<\/script>/gs)) {
      for (const item of JSON.parse(ld[1])['@graph'] || []) {
        if (item['@type'] === 'Organization') {
          assert.deepEqual([item.logo.url, item.logo.width, item.logo.height], [brandIcon, 512, 512], page.path);
        }
      }
    }
    if (page.path.startsWith('/area/') && page.path !== '/area/') {
      const mobileCover = html.match(/--location-mobile:url\('([^']+)'\)/)?.[1];
      assert.match(mobileCover || '', /^\/assets\/web\/(?:cities\/[\w-]+-560|hero-480)\.webp$/, page.path);
      assert.equal((await fetch(primary, mobileCover, { method: 'HEAD' })).status, 200, mobileCover);
      assert.match(html, /<section class="city-pricing" id="paket-kota"/);
      assert.ok(html.includes('data-package-id="contoh" data-unit-price="10000"'), page.path);
      assert.deepEqual([...html.matchAll(/data-package-id="(story-\d+x)"/g)].map(m => m[1]),
        ['story-1x', 'story-3x', 'story-7x', 'story-10x'], page.path);
      assert.deepEqual([...html.matchAll(/&amp;package=(story-\d+x)"/g)].map(m => m[1]),
        ['story-1x', 'story-3x', 'story-7x', 'story-10x'], page.path);
      assert.match(html, /<li>Info Instagram: [^<]*24 jam/);
      assert.ok((html.match(/href="#paket-kota"/g) || []).length >= 2);
      assert.doesNotMatch(html, /href="\/pembayaran\/\?city=[^"&]+"/);
      assert.match(html, /href="\/pembayaran\/\?city=[^"]+&amp;package=contoh"/);
      assert.match(html, /name="description" content="[^"]+Bayar lewat QRIS\."/);
      const tutoring = await (await fetch(primary, page.path + '?service=les-privat')).text();
      assert.match(tutoring, /data-posting="les-privat"[^>]*aria-current="true">Promosi Les Privat/);
      assert.match(tutoring, /data-package-id="contoh" data-unit-price="12500"/);
      assert.match(tutoring, /data-package-id="story-7x" data-unit-price="42500"/);
      assert.match(tutoring, /<h1>Promosi Les Privat di /);
      const links = [...tutoring.matchAll(/href="(\/pembayaran\/\?[^"]+)"/g)];
      assert.equal(links.length, 5, page.path);
      for (const [, href] of links) {
        const link = new URL(href.replaceAll('&amp;', '&'), primary);
        assert.equal(link.searchParams.get('city'), page.label);
        assert.equal(link.searchParams.get('service'), 'les-privat');
        assert.ok(link.searchParams.has('package'));
      }
    }
    assert.ok(!html.includes(payout.bankAccount) && !html.includes(payout.bankHolder), 'Private bank data does not enter the public page.');
  }
  const robots = await fetch(primary, '/robots.txt');
  const robotsText = await robots.text();
  const recovered = await fetch(primary, '/pembayaran/?city=Tangerang+Selatan');
  assert.equal(recovered.status, 302);
  assert.equal(recovered.headers.get('Location'), primary + '/area/tangerang-selatan/#paket-kota');
  const tutorRedirect = await fetch(primary, '/pembayaran/?city=Tangerang+Selatan&service=les-privat');
  assert.equal(tutorRedirect.headers.get('Location'), primary + '/area/tangerang-selatan/?service=les-privat#paket-kota');
  const tutorHome = await (await fetch(primary, '/?service=les-privat&kota=Medan')).text();
  assert.match(tutorHome, /data-posting="les-privat"[^>]*aria-current="true"/);
  assert.match(tutorHome, /"paymentUrl":"\/pembayaran\/\?service=les-privat"/);
  assert.match(tutorHome, /"checkoutUrl":"\/pembayaran\/\?service=les-privat"/);
  assert.match(tutorHome, /"surcharge":2500/);
  assert.ok(tutorHome.includes('href="/area/medan/?service=les-privat"'));
  const tutorDirectory = await (await fetch(primary, '/area/?service=les-privat')).text();
  assert.ok(tutorDirectory.includes('href="/area/medan/?service=les-privat"'));
  assert.equal((await fetch(primary, '/pembayaran/?city=Medan&package=contoh')).status, 200);
  const css = await (await fetch(primary, '/wp-content/themes/posloker-premium/assets/css/main.css')).text();
  const fonts = [...css.matchAll(/url\(['"]?(\/assets\/fonts\/[^)'"]+\.woff2)/g)].map(match => match[1]);
  assert.ok(fonts.length, 'Theme must reference the compressed local fonts.');
  for (const path of fonts.concat(['hero-480', 'hero-800', 'promo-diskon-harian-640', 'promo-diskon-harian-720', 'promo-les-privat-640', 'promo-les-privat-720', 'promo-story-6k-640', 'promo-story-6k-720'].map(name => '/assets/web/' + name + '.webp'))) {
    const response = await fetch(primary, path);
    assert.equal(response.status, 200, path);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (path.endsWith('.woff2')) assert.equal(bytes.toString('ascii', 0, 4), 'wOF2', path);
    else assert.equal(bytes.toString('ascii', 8, 12), 'WEBP', path);
  }
  const brandPaths = [...icons, 'posloker.svg', 'posloker-light.svg', 'icon-512.png'].map(file => brand + file);
  for (const path of [...brandPaths, '/favicon.ico']) {
    const response = await fetch(primary, path, { method: 'HEAD' });
    assert.equal(response.status, 200, path);
    assert.match(response.headers.get('Content-Type') || '', /^image\//, path);
    assert.equal(await response.text(), '', path);
  }
  for (const path of ['/privasi/', dailySlide, ...promoSlides, '/assets/visitor.css', '/assets/preferences.js', '/assets/story-picker.js', '/assets/story-picker.css']) {
    assert.equal((await fetch(primary, path)).status, 200, path);
  }
  assert.match(robotsText, /^User-agent: \*\nAllow: \/\n/);
  for (const path of ['/admin', '/api/', '/checkout/', '/pembayaran', '/konfirmasi-pembayaran', '/wp-admin', '/wp-login.php']) assert.ok(robotsText.includes('Disallow: ' + path + '\n'));
  assert.ok(robotsText.endsWith('Sitemap: ' + primary + '/sitemap.xml\n'));
  for (const path of ['/sitemap.xml', '/wp-sitemap.xml']) {
    const response = await fetch(primary, path); assert.equal(response.status, 200);
    assert.match(response.headers.get('Content-Type'), /application\/xml/);
    const locations = [...(await response.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]);
    assert.deepEqual(locations, PAGE_DEFAULTS.map(page => primary + page.path));
    assert.equal(locations.length, 51);
  }
  const previewHome = await fetch(preview, '/'); checkNoIndex(previewHome);
  const previewHtml = await previewHome.text(); assert.match(previewHtml, /content="noindex, nofollow"/);
  assert.doesNotMatch(previewHtml, /google-site-verification/);
  assert.ok(!previewHtml.includes('Checkout Cloudflare hanya simulasi.'));
  assert.match(await (await fetch(preview, '/robots.txt')).text(), /^User-agent: \*\nDisallow: \/\n$/);
  assert.equal((await fetch(preview, '/sitemap.xml')).status, 404);
  const httpRedirect = await fetch('http://posloker.my.id', '/area/jakarta/?example=1');
  assert.equal(httpRedirect.status, 301); assert.equal(httpRedirect.headers.get('Location'), primary + '/area/jakarta/?example=1'); checkNoIndex(httpRedirect);
  checkNoIndex(await fetch('https://posloker.my.id.evil.test', '/'));
  for (const origin of [primary, preview]) {
    const sessionResponse = await fetch(origin, '/api/checkout/session'); checkNoIndex(sessionResponse);
    assert.equal(sessionResponse.status, 200);
    const session = await sessionResponse.json();
    assert.equal(session.payment.tutoringSurcharge, 2500);
    assert.equal(session.preview, false); assert.equal(session.canSubmit, true);
    assert.match(session.csrfToken, /^[a-f0-9]{64}$/); assert.ok(sessionResponse.headers.has('Set-Cookie'));
    assert.ok(!['bankName', 'bankAccount', 'bankHolder'].some(key => Object.hasOwn(session.payment, key)));
    const checkoutHtml = await (await fetch(origin, '/pembayaran/?city=Medan&package=contoh')).text();
    assert.match(checkoutHtml, /Bayar dengan QRIS/);
    assert.match(checkoutHtml, /id="receiptStep"[^>]*hidden>[\s\S]*?<button id="invoiceButton"[^>]*type="button">[\s\S]*?Unduh Invoice PDF[\s\S]*?<a id="whatsappButton"/);
    assert.doesNotMatch(checkoutHtml, /copyBankButton|bankAccount|Nomor rekening/);
    const qrisPath = '/checkout/qris-nusa-digital-20261124.jpg';
    const qrResponse = await fetch(origin, qrisPath);
    assert.equal(qrResponse.status, 200); checkNoIndex(qrResponse);
    assert.match(qrResponse.headers.get('Content-Type') || '', /^image\/jpeg\b/);
    assert.deepEqual(Buffer.from(await qrResponse.arrayBuffer()), await readFile(new URL('../public' + qrisPath, import.meta.url)));
    for (const path of ['/admin/', '/pembayaran/?order=cf_' + 'a'.repeat(32), '/konfirmasi-pembayaran/?order=999', '/checkout/checkout.js']) checkNoIndex(await fetch(origin, path));
    const anonymous = await fetch(origin, '/api/admin/orders'); assert.equal(anonymous.status, 401); checkNoIndex(anonymous);
    const receipt = await fetch(origin, '/api/checkout/receipt', { method: 'POST', headers: { Origin: origin, 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' }, body: JSON.stringify({ orderId: 'cf_' + 'a'.repeat(32), key: 'b'.repeat(64) }) });
    assert.equal(receipt.status, 404, 'A live receipt endpoint remains reachable on both origins.'); checkNoIndex(receipt);
  }
  for (const path of ['/', '/area/jakarta/?example=1', '/pembayaran/?order=cf_' + 'a'.repeat(32), '/konfirmasi-pembayaran/?order=999&key=synthetic-key', '//evil.test/path', '/assets/preview.css']) {
    const response = await fetch('https://www.posloker.my.id', path); assert.equal(response.status, 301);
    const location = new URL(response.headers.get('Location'));
    assert.equal(location.origin, primary); assert.equal(location.pathname, new URL('https://www.posloker.my.id' + path).pathname);
    assert.equal(location.search, new URL('https://www.posloker.my.id' + path).search);
    assert.equal(location.hash, '', 'An absent Location fragment permits browser receipt-fragment inheritance.');
    assert.equal(response.headers.get('Referrer-Policy'), 'no-referrer'); checkNoIndex(response);
    assert.equal((await fetch('https://www.posloker.my.id', path, { method: 'HEAD' })).status, 301);
    for (const method of ['POST', 'PUT']) {
      const rejected = await fetch('https://www.posloker.my.id', path, { method, body: 'synthetic-never-forward' });
      assert.equal(rejected.status, 405); assert.ok(!rejected.headers.has('Location')); checkNoIndex(rejected);
      assert.ok(!(await rejected.text()).includes('synthetic-never-forward'));
    }
  }
  for (const path of staticBodies.keys()) {
    const head = await fetch(primary, path, { method: 'HEAD' }); assert.equal(head.status, 200); assert.equal(await head.text(), '');
    const post = await fetch(primary, path, { method: 'POST' }); assert.equal(post.status, 405); assert.ok(!post.headers.has('Location'));
  }
  // Run the ordinary anonymous HTTP smoke against this fresh local runtime,
  // proving its live branch without accepting any remote test target.
  const localOrigin = (await mf.ready).origin;
  const smoke = await promisify(execFile)(process.execPath, [fileURLToPath(new URL('./test-readiness-http.mjs', import.meta.url)), '--origin', localOrigin, '--expect-mode', 'live'], { cwd: root, timeout: 60000, maxBuffer: 10000 });
  assert.match(smoke.stdout, /Readiness HTTP checks passed: 51\/51/);
  await setMode('invalid');
  const failed = await fetch(primary, '/');
  assert.equal(failed.status, 503); checkNoIndex(failed);
  for (const [path, body] of staticBodies) {
    const response = await fetch(primary, path);
    assert.equal(response.status, 200);
    assert.equal(await response.text(), body);
  }
  console.log('Isolated production-site checks passed: 51 live primary pages, canonical/robots/sitemap, preview noindex, private routes, both-origin live checkout, safe www redirects/mutation rejection and fail-closed mode.');
} finally { await mf.dispose(); }
