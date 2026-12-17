// Re-encode the supplied posters and city photographs, leaving source files intact.
import { mkdir, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const dir = fileURLToPath(new URL('../public/', import.meta.url));
const images = dir + 'wp-content/themes/posloker-premium/assets/images/';
const output = dir + 'assets/web/';
const promos = ['diskon-harian', 'les-privat', 'story-6k', '5k', 'qris', 'guru', 'media-sosial'];
const promoOnly = process.argv[2] === '--promo';
if (promoOnly && !promos.includes(process.argv[3])) throw new Error('Pilih promo: ' + promos.join(', '));
if (!promoOnly) {
  await import('./build-brand.mjs');
  await mkdir(output + 'cities', { recursive: true });
  for (const file of await readdir(images + 'cities')) {
    if (!/\.(jpg|png)$/.test(file)) continue;
    const slug = file.split('.')[0];
    for (const width of [560, 1280]) {
      await sharp(images + 'cities/' + file).rotate().resize({ width, withoutEnlargement: true })
        .webp({ quality: 79 }).toFile(output + 'cities/' + slug + '-' + width + '.webp');
    }
  }
}
await mkdir(output, { recursive: true });
for (const id of promoOnly ? [process.argv[3]] : promos) {
  const widths = ['diskon-harian', 'les-privat', 'story-6k'].includes(id) ? [640, 720, 896] : [896];
  for (const width of widths) {
    const suffix = width === 896 ? '' : '-' + width;
    await sharp(dir + 'assets/promo/posloker-promo-' + id + '-1122x1402.png')
      .resize({ width }).webp(id === 'diskon-harian' ? { quality: 80, effort: 6 } : { quality: 86 })
      .toFile(output + 'promo-' + id + suffix + '.webp');
  }
}
