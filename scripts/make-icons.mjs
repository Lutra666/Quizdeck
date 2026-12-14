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

function renderIcon(size, bleed = false) {
  const rgba = Buffer.alloc(size * size * 4);
  const s = size;
  const r = s * 0.22; // corner radius
  const cx = s / 2;
  const cy = s / 2;
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const i = (y * s + x) * 4;
      // rounded square mask（bleed=true 时铺满整块，用于 iOS 主屏幕图标与 maskable）
      const qx = Math.max(Math.abs(x + 0.5 - cx) - (s / 2 - r), 0);
      const qy = Math.max(Math.abs(y + 0.5 - cy) - (s / 2 - r), 0);
      const inside = bleed || Math.hypot(qx, qy) <= r;
      if (!inside) {
        rgba[i + 3] = 0;
        continue;
      }
      // vertical gradient indigo -> violet
      const g = (y + 0.5) / s;
      let R = Math.round(79 + (124 - 79) * g);
      let G = Math.round(70 + (58 - 70) * g);
      let B = Math.round(229 + (237 - 229) * g);
      // ring
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      const ring = Math.abs(d - s * 0.27) <= s * 0.045;
      // check mark inside
      const d1 = distToSegment(x + 0.5, y + 0.5, cx - s * 0.14, cy + s * 0.02, cx - s * 0.03, cy + s * 0.13);
      const d2 = distToSegment(x + 0.5, y + 0.5, cx - s * 0.03, cy + s * 0.13, cx + s * 0.17, cy - s * 0.11);
      const check = Math.min(d1, d2) <= s * 0.042;
      // accent dot bottom-right
      const dot = Math.hypot(x + 0.5 - s * 0.72, y + 0.5 - s * 0.28) <= s * 0.075;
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
  return encodePng(s, s, rgba);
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
console.log('icons written:', fs.readdirSync(outDir).join(', '), '| public:', fs.readdirSync(pubDir).join(', '));
