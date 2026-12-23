import { PAGE_DEFAULTS, DATA_DEFAULTS, PAYMENT_DEFAULTS, SITE_DEFAULTS } from './public-content-defaults.mjs';
import { readPublicPage } from './admin-business.mjs';
import { PRIMARY_ORIGIN, parseMode, canIndex } from './site-policy.mjs';
import { tutoring, serviceNavigation } from './posting-services.mjs';
import { campaignActive, promoEnd } from './daily-discount.mjs';

const visitorLinks = '<div class="container pl-visitor"><a href="/privasi/">Kebijakan Privasi</a><a href="/privasi/#penafian">Penafian</a><a href="/privasi/#kuki">Pengaturan Kuki</a></div>';
const pages = new Map(PAGE_DEFAULTS.map(page => [page.path, page]));
const escape = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const scriptJson = value => JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
const currency = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 });

export function pageDefault(pathname) { return pages.get(pathname) || null; }
export function effectivePublicContent(page, overrides = {}) {
  const content = { ...page };
  for (const field of ['title', 'description', 'heading', 'intro']) {
    if (overrides[field] !== null && overrides[field] !== undefined) {
      if (typeof overrides[field] !== 'string') throw new Error('Invalid public content.');
      content[field] = overrides[field];
    }
  }
  return content;
}
export function publicPackages(catalog, cityName) {
  const city = catalog.cities.find(city => city.name === cityName);
  return city ? catalog.pricing[city.pricingKey] || catalog.pricing.default || [] : [];
}
export function paymentPricing(catalog) {
  const result = { default: catalog.pricing.default || [] };
  for (const city of catalog.cities) {
    const slug = city.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    result[slug] = publicPackages(catalog, city.name);
  }
  return result;
}
export function packageCards(city, packages, isTutoring = false) {
  return packages.map(item => '<article class="city-package-card" data-package-id="' + escape(item.id) + '" data-unit-price="' + escape(item.price) + '">' +
    (item.badge ? '<small>' + escape(item.badge) + '</small>' : '') +
    '<h3>' + escape(item.name) + '</h3><strong>' + escape(currency.format(item.price)) + '</strong><ul>' +
    item.features.map(feature => '<li>' + escape(feature) + '</li>').join('') + '</ul>' +
    '<a class="button button--full" href="/pembayaran/?' + escape(new URLSearchParams({ city, package: item.id, ...(isTutoring ? { service: tutoring.id } : {}) }).toString()) + '">Order Sekarang →</a></article>').join('');
}
const logo = PRIMARY_ORIGIN + '/assets/brand/icon-512.png';
const brandImage = file => ({ element(el) {
  el.setAttribute('src', '/assets/brand/' + file);
  el.setAttribute('width', '252');
  el.setAttribute('height', '48');
  el.setAttribute('alt', 'PosLoker.my.id');
} });
const hero = '/wp-content/uploads/2026/10/posloker-hero-rekrutmen-web.webp';
const cityImage = /\/images\/cities\/([a-z-]+)\.(?:jpg|png)$/;

function cityImagePath(path, size) {
  const slug = cityImage.exec(path)?.[1];
  if (slug) return '/assets/web/cities/' + slug + '-' + size + '.webp';
  if (path.endsWith('/city-placeholder.svg')) return size === 560 ? '/assets/web/hero-480.webp' : hero;
  return path;
}

function contactList(site) {
  return (site.contactEmail ? '<li><a href="mailto:' + escape(site.contactEmail) + '">' + escape(site.contactEmail) + '</a></li>' : '') +
    (site.instagramUrl ? '<li><a href="' + escape(site.instagramUrl) + '" target="_blank" rel="noopener noreferrer">Instagram</a></li>' : '') +
    (site.facebookUrl ? '<li><a href="' + escape(site.facebookUrl) + '" target="_blank" rel="noopener noreferrer">Facebook</a></li>' : '');
}
export function publicStructuredData(page, content, settings, packages = publicPackages(settings.catalog, page.label), offerPath = page.path) {
  const data = structuredClone(page.structuredData);
  function visit(value) {
    if (!value || typeof value !== 'object') return;
    if (value['@type'] === 'Organization') {
      value.telephone = '+' + settings.payout.whatsapp;
      value.logo = { '@type': 'ImageObject', url: logo, width: 512, height: 512 };
    }
    if (value['@type'] === 'Service') {
      value.name = content.heading; value.description = content.description;
      value.offers = packages.map(item => ({ '@type': 'Offer', name: item.name, price: String(item.price), priceCurrency: 'IDR', availability: 'https://schema.org/InStock', url: PRIMARY_ORIGIN + offerPath }));
    }
    for (const child of Object.values(value)) if (child && typeof child === 'object') Array.isArray(child) ? child.forEach(visit) : visit(child);
  }
  visit(data);
  return data;
}
export function rewritePublicHtml(asset, page, content, settings, { index = false, live = false, isTutoring = false } = {}) {
  const site = { ...SITE_DEFAULTS, ...settings.site };
  const isCity = page.path.startsWith('/area/') && page.path !== '/area/';
  const daily = campaignActive();
  const promoNote = daily ? '<p class="pl-daily-note" data-until="' + promoEnd + '"><strong>Diskon kejutan setiap hari!</strong> Harga yang tertera belum termasuk potongan otomatis saat checkout. Berlaku hingga 31 Desember 2026.</p>' : '';
  const service = isTutoring ? tutoring.id : 'loker';
  const paymentUrl = isTutoring ? '/pembayaran/?service=' + tutoring.id : '/pembayaran/';
  // The home picker can switch in place. Keep its base rates immutable, just
  // like the checkout catalog. City cards also work without JavaScript.
  const data = { ...DATA_DEFAULTS, pricing: settings.catalog.pricing, whatsapp: settings.payout.whatsapp, paymentUrl, service, tutoring };
  // The home selector already reads the group rates in poslokerData and builds
  // its own links. Don't duplicate all 49 city tariffs and a second link handler.
  const payment = { ...PAYMENT_DEFAULTS, pricing: page.path === '/' ? {} : paymentPricing(settings.catalog), currentCity: isCity ? page.label : '', checkoutUrl: paymentUrl, confirmationUrl: paymentUrl, service, autoWhatsapp: false };
  const basePackages = isCity ? publicPackages(settings.catalog, page.label) : [];
  const packages = isTutoring ? basePackages.map(item => ({ ...item, price: item.price + tutoring.surcharge })) : basePackages;
  const start = packages.length ? currency.format(Math.min(...packages.map(item => item.price))).replace(/\s/g, '') : '';
  if (isCity && isTutoring) {
    const heading = tutoring.name + ' di ' + page.label;
    const intro = 'Jangkau calon murid dan orang tua di ' + page.label + '. Pilih paket promosi mulai ' + start + '.';
    content = { ...content, heading, intro, title: heading + ' | PosLoker', description: intro };
  } else if (start && content.description === page.description) {
    content = { ...content, description: 'Pasang lowongan kerja di ' + page.label + ' mulai ' + start + '. Bandingkan ' + packages.length + ' paket posting Instagram dan Facebook di PosLoker. Bayar lewat QRIS.' };
  }
  let socialImage = false;
  const rewriter = new HTMLRewriter()
    .on('.brand img', brandImage('posloker.svg'))
    .on('.footer-brand img', brandImage('posloker-light.svg'))
    .on('link#posloker-style-css', { element: el => el.setAttribute('href', '/wp-content/themes/posloker-premium/assets/css/main.css?v=mobile-2') })
    .on('link[rel="icon"][sizes="32x32"]', { element: el => el.setAttribute('href', '/assets/brand/icon-32.png') })
    .on('link[rel="icon"][sizes="192x192"]', { element: el => el.setAttribute('href', '/assets/brand/icon-192.png') })
    .on('link[rel="apple-touch-icon"]', { element: el => el.setAttribute('href', '/assets/brand/apple-touch-icon.png') })
    .on('meta[name="msapplication-TileImage"]', { element: el => el.setAttribute('content', logo) })
    .on('meta[property="og:image"]', { element() { socialImage = true; } })
    .on('head', { element(el) {
      // Verify the primary homepage only, never a preview or workers.dev host.
      if (index && page.path === '/') {
        el.prepend('<meta name="google-site-verification" content="uWDmzG5UezDohWeFwT6JQOF-2ekKNGo9L3MFqKwVPIY" />', { html: true });
      }
      el.onEndTag(end => {
        if (!socialImage) end.before('<meta property="og:image" content="' + logo + '"><meta property="og:image:alt" content="PosLoker"><meta name="twitter:image" content="' + logo + '">', { html: true });
      });
      el.append('<link rel="stylesheet" href="/assets/visitor.css"><script defer src="/assets/preferences.js"></script>', { html: true });
      if (isCity || page.path === '/') el.append('<link rel="stylesheet" href="/assets/story-picker.css?v=daily-1">', { html: true });
    } })
    .on('script[src="/checkout/preview-links.js"],script#posloker-payment-js', { element(el) {
      const src = el.getAttribute('src');
      // Keep navigation before payment setup without blocking the initial HTML.
      el.setAttribute('defer', '');
      if (src && !src.includes('?')) el.setAttribute('src', src + '?v=services-1');
    } })
    .on('script#posloker-main-js', { element(el) {
      if (isCity || page.path === '/') el.before('<script defer src="/assets/story-picker.js?v=daily-1"></script>', { html: true });
      el.setAttribute('defer', '');
    } })
    .on('img', { element(el) {
      const src = el.getAttribute('src') || '';
      const next = cityImagePath(src, 560);
      if (src !== next) {
        el.setAttribute('src', next);
        el.setAttribute('width', '560');
        el.setAttribute('height', '350');
      }
    } })
    .on('.location-hero', { element(el) {
      const style = el.getAttribute('style') || '';
      el.setAttribute('style', style.replace(/--location-image:url\('([^']+)'\)/, (_, src) =>
        "--location-image:url('" + cityImagePath(src, 1280) + "');--location-mobile:url('" + cityImagePath(src, 560) + "')"));
    } })
    .on('.site-footer', { element: el => el.append(visitorLinks, { html: true }) })
    .on('meta[name="robots"]', { element: el => el.setAttribute('content', index ? 'index, follow' : 'noindex, nofollow') })
    .on('link[rel="canonical"]', { element: el => el.setAttribute('href', PRIMARY_ORIGIN + page.path) })
    .on('meta[property="og:url"]', { element: el => el.setAttribute('content', PRIMARY_ORIGIN + page.path) })
    .on('title', { element: el => el.setInnerContent(content.title) })
    .on('meta[name="description"],meta[property="og:description"],meta[name="twitter:description"]', { element: el => el.setAttribute('content', content.description) })
    .on('meta[property="og:title"],meta[name="twitter:title"]', { element: el => el.setAttribute('content', content.title) })
    .on('script[data-posloker-config="poslokerData"]', { element: el => el.setInnerContent('var poslokerData = ' + scriptJson(data) + ';', { html: true }) })
    .on('script[data-posloker-config="poslokerPayment"]', { element: el => el.setInnerContent('var poslokerPayment = ' + scriptJson(payment) + ';', { html: true }) })
    .on('script[type="application/ld+json"]', { element: el => el.setInnerContent(scriptJson(publicStructuredData(page, content, settings, packages, page.path + (isTutoring ? '?service=' + tutoring.id : ''))), { html: true }) })
    .on('option[data-rule]', { element(el) {
      const city = settings.catalog.cities.find(city => city.name === el.getAttribute('value'));
      if (city) el.setAttribute('data-rule', city.pricingKey);
    } })
    .on('[data-site-contact-list]', { element: el => el.setInnerContent(contactList(site), { html: true }) })
    .on('a[href^="https://wa.me/"],a[href^="https://api.whatsapp.com/"]', { element(el) {
      const previous = new URL(el.getAttribute('href'));
      const target = new URL('https://wa.me/' + settings.payout.whatsapp);
      if (previous.searchParams.has('text')) target.searchParams.set('text', previous.searchParams.get('text'));
      el.setAttribute('href', target.href);
    } });
  // The service mode is shared by both origins; live receipts remain usable
  // on workers.dev without falsely describing real transactions as simulation.
  if (live) rewriter
    .on('.migration-preview', { element: el => el.remove() })
    .on('link[href="/assets/preview.css"]', { element: el => el.remove() });
  // Preserve source emphasis while fields have their original values.
  if (content.heading !== page.heading) rewriter.on(page.selectors.heading, { element: el => el.setInnerContent(content.heading) });
  if (content.intro !== page.intro) rewriter.on(page.selectors.intro, { element: el => el.setInnerContent(content.intro) });
  if (page.path === '/') {
    rewriter.on('script#posloker-payment-js', { element: el => el.remove() });
    rewriter.on('.calculator-top', { element: el => el.after(serviceNavigation('/', isTutoring) + promoNote, { html: true }) });
    if (daily) {
      rewriter.on('script#pl-promo-early', { element: el => el.setAttribute('data-daily-until', String(promoEnd)) })
        .on('.pl-promo-stage,.pl-promo-cta', { element(el) {
          el.setAttribute('href', '/?pilih-layanan#pilih-paket');
          el.removeAttribute('data-order-service');
        } })
        .on('.pl-promo-cta', { element: el => el.setInnerContent('Lihat Paket Kota →') })
        .on('.pl-promo-status', { element: el => el.setInnerContent('1 / 7') })
        .on('.pl-promo-stage img[data-service="les-privat"]', { element(el) {
          el.before('<img data-src="/assets/web/promo-diskon-harian.webp" data-daily-promo fetchpriority="high" width="896" height="1120" alt="Kejutan diskon setiap hari untuk semua kota dan paket. Order di PosLoker hingga 31 Desember 2026." draggable="false">', { html: true });
          el.setAttribute('hidden', '');
          el.removeAttribute('fetchpriority');
        } });
    }
  }
  if (isTutoring) {
    rewriter.on('a[href^="/area/"]', { element(el) {
      const href = el.getAttribute('href');
      if (pages.has(href)) el.setAttribute('href', href + '?service=' + tutoring.id);
    } });
    if (page.path === '/area/') {
      rewriter.on('a[href="/#pilih-paket"]', { element: el => el.setAttribute('href', '/?service=les-privat#pilih-paket') })
        .on('.header-cta', { element: el => el.setInnerContent('Pasang Iklan') });
    }
  }
  if (isCity) {
    rewriter.on('.city-pricing', { element(el) {
      el.setAttribute('id', 'paket-kota');
      el.setAttribute('tabindex', '-1');
    } })
      .on('.order-aside a.button,.location-hero__copy a.button,.site-header a[href="/#pilih-paket"]', {
        element: el => el.setAttribute('href', '#paket-kota')
      })
      .on('.city-package-grid', { element(el) {
        el.before(serviceNavigation(page.path, isTutoring) + promoNote, { html: true });
        el.setInnerContent(packageCards(page.label, packages, isTutoring), { html: true });
      } });
    if (isTutoring) {
      rewriter.on('.location-content article > h2', { element: el => el.setInnerContent('Kenalkan jasa les privat Anda.') })
        .on('.location-content .entry-content', { element: el => el.setInnerContent('Pilih paket sesuai kebutuhan, lalu unggah poster les privat Anda saat konfirmasi pembayaran.') })
        .on('.order-aside h2', { element: el => el.setInnerContent('Promosikan les privat di ' + page.label) })
        .on('.order-aside p', { element: el => el.setInnerContent('Periksa total pembayaran, lalu kirim poster promosi Anda.') })
        .on('.header-cta', { element: el => el.setInnerContent('Pasang Iklan') });
    } else if (start && content.intro === page.intro) {
      rewriter.on(page.selectors.intro, { element: el => el.setInnerContent('Pasang lowongan di ' + page.label + ' mulai ' + start + '. Pilih dari ' + packages.length + ' paket sesuai kebutuhan rekrutmen Anda.') });
    }
  }
  return rewriter.transform(asset);
}
export async function handlePublicSite(request, env, url) {
  const page = pageDefault(url.pathname);
  if (!page) return null;
  if (!['GET', 'HEAD'].includes(request.method)) return new Response('Metode tidak diizinkan.', { status: 405, headers: { Allow: 'GET, HEAD' } });
  const assetHeaders = new Headers(request.headers);
  assetHeaders.delete('If-None-Match'); assetHeaders.delete('If-Modified-Since');
  try {
    const asset = await env.ASSETS.fetch(new Request(request.url, { method: 'GET', headers: assetHeaders }));
    if (asset.status !== 200 || !asset.headers.get('content-type')?.includes('text/html')) return asset;
    const { settings, modeRow, saved } = await readPublicPage(env.CUSTOMER_DB, page.path);
    const mode = parseMode(modeRow), index = canIndex(url, mode);
    const content = effectivePublicContent(page, saved ? JSON.parse(saved.data_json) : {});
    const isTutoring = url.searchParams.get('service') === tutoring.id;
    const response = rewritePublicHtml(asset, page, content, settings, { index, live: mode === 'live', isTutoring });
    const headers = new Headers(response.headers);
    headers.delete('Content-Length'); headers.delete('ETag'); headers.delete('Last-Modified');
    headers.set('Cache-Control', 'no-store');
    headers.set('X-Content-Type-Options', 'nosniff');
    // Override the static asset's fail-closed preview header only for known
    // public pages on the HTTPS primary origin after live mode is enabled.
    headers.set('X-Robots-Tag', index ? 'index, follow' : 'noindex, nofollow');
    return new Response(request.method === 'HEAD' ? null : response.body, { status: response.status, headers });
  } catch {
    // Never silently display stale prices when operational settings cannot load.
    return new Response('Layanan sedang diperbarui. Silakan coba beberapa saat lagi.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '30', 'X-Robots-Tag': 'noindex, nofollow' } });
  }
}
