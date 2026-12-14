import zlib from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';

// 极简 PNG 编码器：生成品牌图标（靛蓝圆角方块 + 白色圆环 + 对勾）
function crc32(buf) {
  let c;
  const table = [];
  for (let n = 0; n < 256; n++) {
    c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) crc = table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy)));
  const cx = x1 + t * dx;
  const cy = y1 + t * dy;
  return Math.hypot(px - cx, py - cy);
}

function buildIconRgba(size, opts = {}) {
  const { bleed = false, circle = false, fgOnly = false } = opts;
  const rgba = Buffer.alloc(size * size * 4);
  const s = size;
  const r = s * 0.22; // corner radius
  const cx = s / 2;
  const cy = s / 2;
  const gs = fgOnly ? s * 0.62 : s; // 自适应图标前景：仅绘制中心徽标（落在 66dp 安全区内）
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const i = (y * s + x) * 4;
      const px = x + 0.5;
      const py = y + 0.5;
      if (!fgOnly) {
        // 圆角方块 / 圆形掩码（bleed=true 铺满整块，用于 iOS 主屏幕图标与 maskable）
        const qx = Math.max(Math.abs(px - cx) - (s / 2 - r), 0);
        const qy = Math.max(Math.abs(py - cy) - (s / 2 - r), 0);
        const inside = bleed || (circle ? Math.hypot(px - cx, py - cy) <= s / 2 : Math.hypot(qx, qy) <= r);
        if (!inside) {
          rgba[i + 3] = 0;
          continue;
        }
      }
      // ring
      const d = Math.hypot(px - cx, py - cy);
      const ring = Math.abs(d - gs * 0.27) <= gs * 0.045;
      // check mark inside
      const d1 = distToSegment(px, py, cx - gs * 0.14, cy + gs * 0.02, cx - gs * 0.03, cy + gs * 0.13);
      const d2 = distToSegment(px, py, cx - gs * 0.03, cy + gs * 0.13, cx + gs * 0.17, cy - gs * 0.11);
      const check = Math.min(d1, d2) <= gs * 0.042;
      // accent dot bottom-right
      const dot = Math.hypot(px - (cx + gs * 0.22), py - (cy - gs * 0.22)) <= gs * 0.075;
      const glyph = ring || check || dot;
      if (fgOnly && !glyph) {
        rgba[i + 3] = 0;
        continue;
      }
      // vertical gradient indigo -> violet
      const g = py / s;
      let R = Math.round(79 + (124 - 79) * g);
      let G = Math.round(70 + (58 - 70) * g);
      let B = Math.round(229 + (237 - 229) * g);
      if (ring || check) {
        R = 255;
        G = 255;
        B = 255;
      } else if (dot) {
        R = 250;
        G = 204;
        B = 21;
      }
      rgba[i] = R;
      rgba[i + 1] = G;
      rgba[i + 2] = B;
      rgba[i + 3] = 255;
    }
  }
  return rgba;
}

function renderIcon(size, opts = {}) {
  if (typeof opts === 'boolean') opts = { bleed: opts };
  return encodePng(size, size, buildIconRgba(size, opts));
}

function renderSplash(w, h) {
  const rgba = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    rgba[i * 4] = 238; // #eefaf8 与默认「青空」浅色主题背景一致
    rgba[i * 4 + 1] = 250;
    rgba[i * 4 + 2] = 248;
    rgba[i * 4 + 3] = 255;
  }
  const badge = Math.round(Math.min(w, h) * 0.24);
  const icon = buildIconRgba(badge, {});
  const ox = Math.round((w - badge) / 2);
  const oy = Math.round((h - badge) / 2);
  for (let y = 0; y < badge; y++) {
    for (let x = 0; x < badge; x++) {
      const si = (y * badge + x) * 4;
      if (icon[si + 3] === 0) continue;
      const di = ((oy + y) * w + ox + x) * 4;
      rgba[di] = icon[si];
      rgba[di + 1] = icon[si + 1];
      rgba[di + 2] = icon[si + 2];
      rgba[di + 3] = 255;
    }
  }
  return encodePng(w, h, rgba);
}

function buildIco(pngBuffers) {
  // ICO with embedded PNG images
  const count = pngBuffers.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(count, 4);
  const entries = [];
  let offset = 6 + 16 * count;
  for (const { size, buf } of pngBuffers) {
    const e = Buffer.alloc(16);
    e[0] = size >= 256 ? 0 : size;
    e[1] = size >= 256 ? 0 : size;
    e[2] = 0;
    e[3] = 0;
    e.writeUInt16LE(1, 4);
    e.writeUInt16LE(32, 6);
    e.writeUInt32LE(buf.length, 8);
    e.writeUInt32LE(offset, 12);
    entries.push(e);
    offset += buf.length;
  }
  return Buffer.concat([header, ...entries, ...pngBuffers.map((p) => p.buf)]);
}

const outDir = path.resolve('build');
fs.mkdirSync(outDir, { recursive: true });
const png256 = renderIcon(256);
fs.writeFileSync(path.join(outDir, 'icon.png'), png256);
const ico = buildIco([
  { size: 16, buf: renderIcon(16) },
  { size: 32, buf: renderIcon(32) },
  { size: 48, buf: renderIcon(48) },
  { size: 64, buf: renderIcon(64) },
  { size: 128, buf: renderIcon(128) },
  { size: 256, buf: png256 },
]);
fs.writeFileSync(path.join(outDir, 'icon.ico'), ico);

// PWA / 主屏幕图标（Vite public 目录，随渲染层一起发布）
const pubDir = path.resolve('public');
fs.mkdirSync(pubDir, { recursive: true });
fs.writeFileSync(path.join(pubDir, 'icon-192.png'), renderIcon(192));
fs.writeFileSync(path.join(pubDir, 'icon-512.png'), renderIcon(512));
fs.writeFileSync(path.join(pubDir, 'icon-maskable-512.png'), renderIcon(512, true));
fs.writeFileSync(path.join(pubDir, 'apple-touch-icon.png'), renderIcon(180, true));

// Android（Capacitor）启动器图标、自适应前景与启动图
const androidRes = path.resolve('android/app/src/main/res');
if (fs.existsSync(androidRes)) {
  const launcher = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
  const foreground = { mdpi: 108, hdpi: 162, xhdpi: 216, xxhdpi: 324, xxxhdpi: 432 };
  for (const [d, size] of Object.entries(launcher)) {
    const dir = path.join(androidRes, `mipmap-${d}`);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'ic_launcher.png'), renderIcon(size));
    fs.writeFileSync(path.join(dir, 'ic_launcher_round.png'), renderIcon(size, { circle: true }));
    fs.writeFileSync(path.join(dir, 'ic_launcher_foreground.png'), renderIcon(foreground[d], { fgOnly: true }));
  }
  fs.mkdirSync(path.join(androidRes, 'values'), { recursive: true });
  fs.writeFileSync(
    path.join(androidRes, 'values', 'ic_launcher_background.xml'),
    '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#4F46E5</color>\n</resources>\n'
  );
  const splashes = [
    ['drawable/splash.png', 480, 320],
    ['drawable-port-mdpi/splash.png', 320, 480],
    ['drawable-port-hdpi/splash.png', 480, 800],
    ['drawable-port-xhdpi/splash.png', 720, 1280],
    ['drawable-port-xxhdpi/splash.png', 960, 1600],
    ['drawable-port-xxxhdpi/splash.png', 1280, 1920],
    ['drawable-land-mdpi/splash.png', 480, 320],
    ['drawable-land-hdpi/splash.png', 800, 480],
    ['drawable-land-xhdpi/splash.png', 1280, 720],
    ['drawable-land-xxhdpi/splash.png', 1600, 960],
    ['drawable-land-xxxhdpi/splash.png', 1920, 1280],
  ];
  for (const [rel, w, h] of splashes) {
    const full = path.join(androidRes, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, renderSplash(w, h));
  }
  console.log('android icons & splash written');
}
console.log('icons written:', fs.readdirSync(outDir).join(', '), '| public:', fs.readdirSync(pubDir).join(', '));
