// Renders the extension icon (assets/icon.svg) to the PNG sizes browsers need.
// Run with `npm run icons` after editing the SVG; the PNGs are committed in public/icon.
import { Resvg } from '@resvg/resvg-js';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const svg = readFileSync('assets/icon.svg', 'utf8');
mkdirSync('public/icon', { recursive: true });
for (const size of [16, 32, 48, 128]) {
  const png = new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng();
  writeFileSync(`public/icon/${size}.png`, png);
}
console.log('Icons written to public/icon');
