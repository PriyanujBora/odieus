// Bundles the hero light (site/src/beams.js and the parts of three.js it uses)
// into one file, site/beams.js, so the site itself needs no build step.
import { build } from 'vite';

await build({
  configFile: false,
  logLevel: 'warn',
  // Vite copies public/ into the output folder by default, which would put the
  // extension's 23 MB search model and icons into the website. The site needs neither.
  publicDir: false,
  build: {
    lib: { entry: 'site/src/beams.js', formats: ['es'], fileName: () => 'beams.js' },
    outDir: 'site',
    emptyOutDir: false,
    minify: true,
    target: 'es2022',
  },
});
console.log('Built site/beams.js');
