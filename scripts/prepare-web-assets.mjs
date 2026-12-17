// Re-encode the supplied posters and city photographs, leaving source files intact.
import { mkdir, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const dir = fileURLToPath(new URL('../public/', import.meta.url));
const images = dir + 'wp-content/themes/posloker-premium/assets/images/';
const output = dir + 'assets/web/';
await mkdir(output + 'cities', { recursive: true });
for (const file of await readdir(images + 'cities')) {
  if (!/\.(jpg|png)$/.test(file)) continue;
  const slug = file.split('.')[0];
  for (const width of [560, 1280]) {
    await sharp(images + 'cities/' + file).rotate().resize({ width, withoutEnlargement: true })
      .webp({ quality: 79 }).toFile(output + 'cities/' + slug + '-' + width + '.webp');
  }
}
for (const id of ['les-privat', 'story-6k', '5k', 'qris', 'guru', 'media-sosial']) {
  const widths = id === 'les-privat' || id === 'story-6k' ? [640, 720, 896] : [896];
  for (const width of widths) {
    const suffix = width === 896 ? '' : '-' + width;
    await sharp(dir + 'assets/promo/posloker-promo-' + id + '-1122x1402.png')
      .resize({ width }).webp({ quality: 86 }).toFile(output + 'promo-' + id + suffix + '.webp');
  }
}
await sharp(images + 'logo-posloker.png').resize(320, 320, { fit: 'contain', background: '#ffffff' })
  .png().toFile(output + 'posloker.png');
