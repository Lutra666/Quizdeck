import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../electron/server/app';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const port = Number(process.env.PORT || 47800);
const dataDir = process.env.DATA_DIR || path.join(root, '.data');
const rendererDir = process.env.RENDERER_DIR || path.join(root, 'dist', 'renderer');
const apkPath = process.env.QUIZDECK_APK_PATH || path.join(root, 'build', 'quizdeck-android.apk');

startServer({ dataDir, rendererDir, apkPath, port })
  .then((s) => {
    console.log(`[quizdeck] server listening on http://127.0.0.1:${s.port}`);
    console.log(`[quizdeck] data dir: ${dataDir}`);
    console.log(`[quizdeck] renderer dir: ${rendererDir}`);
  })
  .catch((e) => {
    console.error('[quizdeck] failed to start', e);
    process.exit(1);
  });
