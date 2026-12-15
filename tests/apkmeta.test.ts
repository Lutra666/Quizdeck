import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { parseManifestVersion, readApkMeta } from '../electron/server/apkMeta';
import { startServer } from '../electron/server/app';

function buildAxml(versionName: string, versionCode: number, utf8 = true): Buffer {
  const strings = ['versionName', 'versionCode', 'manifest', versionName, 'com.quizdeck.app'];
  const encoded: Buffer[] = [];
  const offsets: number[] = [];
  let dataLen = 0;
  for (const s of strings) {
    offsets.push(dataLen);
    let b: Buffer;
    if (utf8) {
      const bytes = Buffer.from(s, 'utf8');
      b = Buffer.concat([Buffer.from([s.length & 0x7f, bytes.length & 0x7f]), bytes, Buffer.from([0])]);
    } else {
      const len = Buffer.alloc(2);
      len.writeUInt16LE(s.length, 0);
      b = Buffer.concat([len, Buffer.from(s, 'utf16le'), Buffer.alloc(2)]);
    }
    encoded.push(b);
    dataLen += b.length;
  }
  const pad = (4 - (dataLen % 4)) % 4;
  const poolHeaderSize = 28;
  const stringsStart = poolHeaderSize + strings.length * 4;
  const poolSize = stringsStart + dataLen + pad;
  const pool = Buffer.alloc(poolSize);
  pool.writeUInt16LE(0x0001, 0);
  pool.writeUInt16LE(poolHeaderSize, 2);
  pool.writeUInt32LE(poolSize, 4);
  pool.writeUInt32LE(strings.length, 8);
  pool.writeUInt32LE(0, 12);
  pool.writeUInt32LE(utf8 ? 0x100 : 0, 16);
  pool.writeUInt32LE(stringsStart, 20);
  pool.writeUInt32LE(0, 24);
  offsets.forEach((o, i) => pool.writeUInt32LE(o, 28 + i * 4));
  let p = stringsStart;
  for (const b of encoded) {
    b.copy(pool, p);
    p += b.length;
  }

  const attrCount = 2;
  const extSize = 20;
  const attrSize = 20;
  const elemHeaderSize = 16;
  const elemSize = elemHeaderSize + extSize + attrCount * attrSize;
  const elem = Buffer.alloc(elemSize);
  elem.writeUInt16LE(0x0102, 0);
  elem.writeUInt16LE(elemHeaderSize, 2);
  elem.writeUInt32LE(elemSize, 4);
  elem.writeUInt32LE(1, 8);
  elem.writeUInt32LE(0xffffffff, 12);
  const ext = elemHeaderSize;
  elem.writeUInt32LE(0xffffffff, ext);
  elem.writeUInt32LE(2, ext + 4); // name -> manifest
  elem.writeUInt16LE(extSize, ext + 8);
  elem.writeUInt16LE(attrSize, ext + 10);
  elem.writeUInt16LE(attrCount, ext + 12);
  const a1 = ext + extSize;
  elem.writeUInt32LE(0xffffffff, a1);
  elem.writeUInt32LE(1, a1 + 4); // versionCode
  elem.writeUInt32LE(0xffffffff, a1 + 8);
  elem.writeUInt16LE(8, a1 + 12);
  elem.writeUInt8(0, a1 + 14);
  elem.writeUInt8(0x10, a1 + 15); // INT_DEC
  elem.writeUInt32LE(versionCode, a1 + 16);
  const a2 = a1 + attrSize;
  elem.writeUInt32LE(0xffffffff, a2);
  elem.writeUInt32LE(0, a2 + 4); // versionName
  elem.writeUInt32LE(0xffffffff, a2 + 8);
  elem.writeUInt16LE(8, a2 + 12);
  elem.writeUInt8(0, a2 + 14);
  elem.writeUInt8(0x03, a2 + 15); // STRING
  elem.writeUInt32LE(3, a2 + 16); // 指向 versionName 值字符串

  const total = 8 + poolSize + elemSize;
  const head = Buffer.alloc(8);
  head.writeUInt16LE(0x0003, 0);
  head.writeUInt16LE(8, 2);
  head.writeUInt32LE(total, 4);
  return Buffer.concat([head, pool, elem]);
}

async function buildFakeApk(versionName: string, versionCode: number): Promise<Buffer> {
  const zip = new JSZip();
  zip.file('AndroidManifest.xml', buildAxml(versionName, versionCode));
  zip.file('classes.dex', Buffer.from('dex\n035\0', 'binary'));
  return zip.generateAsync({ type: 'nodebuffer' });
}

describe('APK 版本解析（AndroidManifest AXML）', () => {
  it('解析 UTF-8 字符串池的 versionName / versionCode', () => {
    expect(parseManifestVersion(buildAxml('1.13.3', 11303, true))).toEqual({ versionName: '1.13.3', versionCode: 11303 });
  });
  it('解析 UTF-16 字符串池的 versionName / versionCode', () => {
    expect(parseManifestVersion(buildAxml('1.9.5', 10905, false))).toEqual({ versionName: '1.9.5', versionCode: 10905 });
  });
  it('非法数据返回 null', () => {
    expect(parseManifestVersion(Buffer.from('not-axml'))).toBeNull();
    expect(parseManifestVersion(Buffer.alloc(0))).toBeNull();
  });
  it('readApkMeta 从 APK（zip）读取真实安装包版本；非 APK 文件返回 null', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'quizdeck-apkmeta-'));
    try {
      const apkPath = path.join(tmp, 'fake.apk');
      fs.writeFileSync(apkPath, await buildFakeApk('1.9.5', 10905));
      expect(await readApkMeta(apkPath)).toEqual({ versionName: '1.9.5', versionCode: 10905 });
      const badPath = path.join(tmp, 'bad.apk');
      fs.writeFileSync(badPath, 'not a zip');
      expect(await readApkMeta(badPath)).toBeNull();
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
  it('主机 /api/app/apk/info 上报 APK 实际 versionName，而不是桌面端版本号', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'quizdeck-apkinfo-'));
    const apkPath = path.join(tmp, 'quizdeck-android.apk');
    fs.writeFileSync(apkPath, await buildFakeApk('1.9.5', 10905));
    const srv = await startServer({ dataDir: path.join(tmp, 'data'), port: 0, apkPath });
    try {
      const info = (await (await fetch(`http://127.0.0.1:${srv.port}/api/app/apk/info`)).json()) as any;
      expect(info.available).toBe(true);
      // 模拟「桌面端版本 ≠ 内置 APK 版本」：上报 APK 实际版本而不是桌面端 APP_VERSION
      expect(info.version).toBe('1.9.5');
      expect(info.filename).toBe('QuizDeck-Android-v1.9.5.apk');
    } finally {
      await srv.close();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
