// 构建 Android APK：前端构建 → Capacitor 同步 → Gradle assembleRelease → 复制到 release/
// 环境要求：Node 24+、JDK 21（JAVA_HOME）、Android SDK（platforms;android-37、build-tools;37.0.0）
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const isWin = process.platform === 'win32';

function run(cmd, args, cwd = root) {
  console.log(`> ${cmd} ${args.join(' ')}`);
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit', shell: isWin, env: process.env });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

run('npx', ['vite', 'build']);
run('npx', ['cap', 'sync', 'android']);
run(isWin ? 'gradlew.bat' : './gradlew', ['assembleRelease', '--no-daemon'], path.join(root, 'android'));

const src = path.join(root, 'android', 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk');
const outDir = path.join(root, 'release');
fs.mkdirSync(outDir, { recursive: true });
const dst = path.join(outDir, `QuizDeck-Android-v${pkg.version}.apk`);
fs.copyFileSync(src, dst);
console.log(`APK -> ${dst} (${(fs.statSync(dst).size / 1024 / 1024).toFixed(1)} MB)`);

// 同步到 build/，供桌面端打包内置（手机 App 内自更新从电脑主机下载）
const bundleDst = path.join(root, 'build', 'quizdeck-android.apk');
fs.mkdirSync(path.dirname(bundleDst), { recursive: true });
fs.copyFileSync(src, bundleDst);
console.log(`APK bundled for desktop -> ${bundleDst}`);
