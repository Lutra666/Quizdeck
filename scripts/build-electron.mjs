import { build } from 'esbuild';

await build({
  entryPoints: ['electron/main.ts'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  outfile: 'electron/main.cjs',
  packages: 'external',
  sourcemap: false,
  logLevel: 'info',
});
console.log('electron main built -> electron/main.cjs');
