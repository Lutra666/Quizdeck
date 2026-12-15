import fs from 'node:fs';
import JSZip from 'jszip';

export interface ApkMeta {
  versionName: string;
  versionCode: number;
}

const RES_STRING_POOL_TYPE = 0x0001;
const RES_XML_TYPE = 0x0003;
const RES_XML_RESOURCE_MAP_TYPE = 0x0180;
const RES_XML_START_ELEMENT_TYPE = 0x0102;
const TYPE_STRING = 0x03;
const TYPE_INT_DEC = 0x10;
const TYPE_INT_HEX = 0x11;
const ATTR_VERSION_CODE = 0x0101021b;
const ATTR_VERSION_NAME = 0x0101021c;

function readStringPool(buf: Buffer, start: number): string[] {
  const headerSize = buf.readUInt16LE(start + 2);
  const stringCount = buf.readUInt32LE(start + 8);
  const flags = buf.readUInt32LE(start + 16);
  const stringsStart = buf.readUInt32LE(start + 20);
  const utf8 = (flags & 0x100) !== 0;
  const base = start + stringsStart;
  const out: string[] = [];
  for (let i = 0; i < stringCount; i++) {
    const off = buf.readUInt32LE(start + headerSize + i * 4);
    let p = base + off;
    if (utf8) {
      let u16Len = buf[p++];
      if (u16Len & 0x80) p++;
      let byteLen = buf[p++];
      if (byteLen & 0x80) {
        byteLen = ((byteLen & 0x7f) << 8) | buf[p];
        p++;
      }
      out.push(buf.toString('utf8', p, p + byteLen));
    } else {
      let len = buf.readUInt16LE(p);
      p += 2;
      if (len & 0x8000) {
        len = ((len & 0x7fff) << 16) | buf.readUInt16LE(p);
        p += 2;
      }
      out.push(buf.toString('utf16le', p, p + len * 2));
    }
  }
  return out;
}

/**
 * 解析 APK 内二进制 AndroidManifest.xml（AXML），读取真实的 versionName / versionCode。
 * 这样电脑端内置的 APK 即使版本号落后于桌面端（纯前端改动不重打 APK），App 自更新接口也会如实上报安装包版本。
 */
export function parseManifestVersion(axml: Buffer): ApkMeta | null {
  try {
    if (axml.length < 8) return null;
    const xmlType = axml.readUInt16LE(0);
    const xmlHeaderSize = axml.readUInt16LE(2);
    const xmlSize = Math.min(axml.length, axml.readUInt32LE(4));
    if (xmlType !== RES_XML_TYPE) return null;
    let strings: string[] | null = null;
    let resIds: number[] = [];
    let off = xmlHeaderSize;
    while (off + 8 <= xmlSize) {
      const type = axml.readUInt16LE(off);
      const headerSize = axml.readUInt16LE(off + 2);
      const size = axml.readUInt32LE(off + 4);
      if (size < 8) break;
      if (type === RES_STRING_POOL_TYPE && !strings) {
        strings = readStringPool(axml, off);
      } else if (type === RES_XML_RESOURCE_MAP_TYPE) {
        const n = Math.max(0, Math.floor((size - headerSize) / 4));
        resIds = [];
        for (let i = 0; i < n; i++) resIds.push(axml.readUInt32LE(off + headerSize + i * 4));
      } else if (type === RES_XML_START_ELEMENT_TYPE && strings) {
        const ext = off + headerSize;
        const tagName = strings[axml.readUInt32LE(ext + 4)] || '';
        if (tagName === 'manifest') {
          const attributeStart = axml.readUInt16LE(ext + 8);
          const attributeSize = axml.readUInt16LE(ext + 10);
          const attributeCount = axml.readUInt16LE(ext + 12);
          let versionName = '';
          let versionCode = 0;
          for (let i = 0; i < attributeCount; i++) {
            const a = ext + attributeStart + i * (attributeSize || 20);
            if (a + 20 > axml.length) break;
            const attrNameIdx = axml.readUInt32LE(a + 4);
            const rawValue = axml.readUInt32LE(a + 8);
            const dataType = axml.readUInt8(a + 15);
            const data = axml.readUInt32LE(a + 16);
            const attrName = strings[attrNameIdx] || '';
            const resId = attrNameIdx < resIds.length ? resIds[attrNameIdx] : 0;
            if (attrName === 'versionName' || resId === ATTR_VERSION_NAME) {
              if (dataType === TYPE_STRING) versionName = strings[data] || '';
              else if (rawValue !== 0xffffffff) versionName = strings[rawValue] || '';
            } else if (attrName === 'versionCode' || resId === ATTR_VERSION_CODE) {
              if (dataType === TYPE_INT_DEC || dataType === TYPE_INT_HEX) versionCode = data >>> 0;
              else if (rawValue !== 0xffffffff) versionCode = parseInt(strings[rawValue] || '', 10) || 0;
            }
          }
          if (versionName) return { versionName, versionCode };
        }
      }
      off += size;
    }
    return null;
  } catch {
    return null;
  }
}

/** 从 APK 文件读取真实安装包版本；非合法 APK 或解析失败返回 null（调用方回退为桌面端版本号） */
export async function readApkMeta(apkPath: string): Promise<ApkMeta | null> {
  try {
    const zip = await JSZip.loadAsync(fs.readFileSync(apkPath));
    const entry = zip.file('AndroidManifest.xml');
    if (!entry) return null;
    const buf = await entry.async('nodebuffer');
    return parseManifestVersion(Buffer.isBuffer(buf) ? buf : Buffer.from(buf as ArrayBuffer));
  } catch {
    return null;
  }
}
