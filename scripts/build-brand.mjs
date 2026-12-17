// All variants share the same outlined wordmark and mortarboard in posloker.svg.
import { readFile, writeFile } from 'node:fs/promises';
import sharp from 'sharp';

const dir = new URL('../public/assets/brand/', import.meta.url);
const logo = await readFile(new URL('posloker.svg', dir), 'utf8');
const light = logo.replaceAll('#073681', '#fff').replaceAll('#092755', '#fff')
  .replaceAll('#0765dc', '#ffda28').replaceAll('#ffbd00', '#ffda28');
await writeFile(new URL('posloker-light.svg', dir), light);

const mark = light.match(/<g id="mark">[\s\S]*?<\/g>/)[0];
const render = (size, rounded = false) => sharp(Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="-5 -6 58 58">
    <rect x="-5" y="-6" width="58" height="58" rx="${rounded ? 12 : 0}" fill="#064bc0"/>
    ${mark}
  </svg>`
), { density: 288 }).resize(size).png({ palette: true }).toBuffer();

for (const size of [32, 180, 192, 512]) {
  const file = size === 180 ? 'apple-touch-icon.png' : 'icon-' + size + '.png';
  await writeFile(new URL(file, dir), await render(size, size === 32 || size === 192));
}

// ICO directory followed by three PNG frames for legacy /favicon.ico requests.
const sizes = [16, 32, 48];
const frames = await Promise.all(sizes.map(size => render(size, true)));
const directory = Buffer.alloc(6 + 16 * sizes.length);
directory.writeUInt16LE(1, 2);
directory.writeUInt16LE(sizes.length, 4);
let offset = directory.length;
frames.forEach((frame, i) => {
  const at = 6 + 16 * i;
  directory[at] = directory[at + 1] = sizes[i];
  directory.writeUInt16LE(1, at + 4);
  directory.writeUInt16LE(32, at + 6);
  directory.writeUInt32LE(frame.length, at + 8);
  directory.writeUInt32LE(offset, at + 12);
  offset += frame.length;
});
await writeFile(new URL('../../favicon.ico', dir), Buffer.concat([directory, ...frames]));
