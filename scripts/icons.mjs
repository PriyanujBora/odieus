// Renders the odieus mark to every icon the extension and odieus.com use.
// Run with `npm run icons` after editing assets/icon.svg or assets/icon-small.svg;
// the outputs are committed.
//
//   assets/icon.svg        the mark, for 48 px and up
//   assets/icon-small.svg  the same mark with heavier strokes, for 16 and 32 px
import { Resvg } from '@resvg/resvg-js';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const mark = readFileSync('assets/icon.svg', 'utf8');
const small = readFileSync('assets/icon-small.svg', 'utf8');

const png = (svg, size) => new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng();

// The store shows the 128 px icon with 16 px of clear space on each side, so the
// tile is drawn at 96 px in the middle of the canvas.
// https://developer.chrome.com/docs/webstore/images#icons
const padded = mark.replace(/(<svg[^>]*>)([\s\S]*)(<\/svg>)/, '$1<g transform="translate(12.8 12.8) scale(.8)">$2</g>$3');

// iOS rounds home-screen icons itself and wants an opaque square, so the tile
// becomes a full square with no corner radius.
const square = mark
  .replace(/<rect x="4" y="4"[^>]*\/>/, '<rect width="128" height="128" fill="#0a0a0a"/>')
  .replace(/<rect x="4.5"[^>]*\/>/, '');

mkdirSync('public/icon', { recursive: true });
writeFileSync('public/icon/16.png', png(small, 16));
writeFileSync('public/icon/32.png', png(small, 32));
writeFileSync('public/icon/48.png', png(mark, 48));
writeFileSync('public/icon/128.png', png(padded, 128));

copyFileSync('assets/icon.svg', 'site/icon.svg');
copyFileSync('assets/icon-small.svg', 'site/icon-small.svg');
writeFileSync('site/icon-32.png', png(small, 32));
writeFileSync('site/apple-touch-icon.png', png(square, 180));

console.log('Icons written to public/icon and site/');
