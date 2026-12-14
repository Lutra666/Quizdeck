import { registerPlugin } from '@capacitor/core';
import { isNativeApp } from './platform';

/** 原生相册选码插件（android/app/src/main/java/com/quizdeck/app/QrGalleryPlugin.java） */
export interface QrGalleryBridge {
  pickAndDecode(): Promise<{ text?: string }>;
}

const NativeQrGallery = registerPlugin('QrGallery') as unknown as QrGalleryBridge;

export type ScannedLink =
  | { kind: 'pair'; url: string; code: string }
  | { kind: 'direct'; url: string; token: string }
  | { kind: 'address'; url: string }
  | { kind: 'invalid'; raw: string };

/**
 * 解析二维码内容（电脑端「设置 → 局域网连接」的二维码为 http://IP:端口/?pair=6位配对码）：
 *  - ?pair=CODE      → 电脑地址 + 配对码，可直接配对
 *  - ?token=TOKEN    → 直达链接，可直接连接
 *  - 仅地址          → 识别电脑地址，仍需输入配对码
 */
export function parseScannedQr(raw: string): ScannedLink {
  const text = String(raw || '').trim();
  if (!text) return { kind: 'invalid', raw: text };
  let u: URL;
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `http://${text}`);
  } catch {
    return { kind: 'invalid', raw: text };
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { kind: 'invalid', raw: text };
  // 主机名需像局域网地址：IPv4 / 含点的域名 / localhost，避免把普通文本误判为地址
  const host = u.hostname;
  const looksLikeHost = /^(\d{1,3}\.){3}\d{1,3}$/.test(host) || host.includes('.') || host === 'localhost' || host.startsWith('[');
  if (!looksLikeHost) return { kind: 'invalid', raw: text };
  const token = (u.searchParams.get('token') || '').trim();
  if (token) return { kind: 'direct', url: u.origin, token };
  const code = (u.searchParams.get('pair') || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (code) {
    if (code.length !== 6) return { kind: 'invalid', raw: text };
    return { kind: 'pair', url: u.origin, code };
  }
  return { kind: 'address', url: u.origin };
}

export interface QrScanOutcome {
  status: 'ok' | 'cancelled' | 'error';
  text?: string;
  message?: string;
}

interface BridgeWindow {
  __quizdeckBridge?: {
    barcodeScanner?: (opts?: unknown) => Promise<{ ScanResult?: string }>;
    qrGallery?: () => Promise<{ text?: string }>;
  };
}

/** 当前环境是否支持扫码（仅带扫码插件的原生壳；提供测试注入点） */
export function isQrScannerAvailable(): boolean {
  if (!isNativeApp()) return false;
  try {
    const injected = (window as unknown as BridgeWindow).__quizdeckBridge?.barcodeScanner;
    if (typeof injected === 'function') return true;
    const cap = (window as unknown as { Capacitor?: { isPluginAvailable?: (name: string) => boolean } }).Capacitor;
    return !!(cap && typeof cap.isPluginAvailable === 'function' && cap.isPluginAvailable('CapacitorBarcodeScanner'));
  } catch {
    return false;
  }
}

function isCancelError(message: string, code: string): boolean {
  return /cancel|取消|dismiss|abort/i.test(message) || /cancel/i.test(code);
}

/** 当前环境是否支持「从相册选二维码」（仅带 QrGallery 插件的新壳；提供测试注入点） */
export function isQrGalleryAvailable(): boolean {
  if (!isNativeApp()) return false;
  try {
    const injected = (window as unknown as BridgeWindow).__quizdeckBridge?.qrGallery;
    if (typeof injected === 'function') return true;
    const cap = (window as unknown as { Capacitor?: { isPluginAvailable?: (name: string) => boolean } }).Capacitor;
    return !!(cap && typeof cap.isPluginAvailable === 'function' && cap.isPluginAvailable('QrGallery'));
  } catch {
    return false;
  }
}

/** 调起系统相册/文件选择器，识别所选图片中的二维码（纯本地离线解码） */
export async function pickQrFromGallery(): Promise<QrScanOutcome> {
  if (!isNativeApp()) return { status: 'error', message: '相册选码仅在手机 App 内可用' };
  try {
    const injected = (window as unknown as BridgeWindow).__quizdeckBridge?.qrGallery;
    const res = injected ? await injected() : await NativeQrGallery.pickAndDecode();
    const text = String(res?.text || '').trim();
    if (!text) return { status: 'error', message: '未在图片中识别到二维码，请选择更清晰的图片' };
    return { status: 'ok', text };
  } catch (e) {
    const err = e as { message?: string; code?: string };
    const msg = String(err?.message || e || '');
    if (isCancelError(msg, String(err?.code || ''))) return { status: 'cancelled' };
    return { status: 'error', message: msg || '未在图片中识别到二维码，请换一张更清晰的图片' };
  }
}

/** 调用原生相机扫描二维码（插件按需动态加载，不拖慢 Web 端首屏） */
export async function scanQrCode(): Promise<QrScanOutcome> {
  if (!isNativeApp()) return { status: 'error', message: '扫码连接仅在手机 App 内可用' };
  try {
    const injected = (window as unknown as BridgeWindow).__quizdeckBridge?.barcodeScanner;
    let res: { ScanResult?: string };
    if (injected) {
      res = await injected({ hint: 0 });
    } else {
      const mod = await import('@capacitor/barcode-scanner');
      res = await mod.CapacitorBarcodeScanner.scanBarcode({
        hint: mod.CapacitorBarcodeScannerTypeHint.QR_CODE,
        scanInstructions: '对准电脑端「设置 → 局域网连接」中的二维码',
        scanButton: false,
        cameraDirection: mod.CapacitorBarcodeScannerCameraDirection.BACK,
        scanOrientation: mod.CapacitorBarcodeScannerScanOrientation.ADAPTIVE,
        cancelButtonAccessibilityLabel: '取消扫码',
        torchButtonOnAccessibilityLabel: '关闭闪光灯',
        torchButtonOffAccessibilityLabel: '打开闪光灯',
        // ZXing 不依赖 Google Play 服务，国内无 GMS 手机也能扫码
        android: { scanningLibrary: mod.CapacitorBarcodeScannerAndroidScanningLibrary.ZXING },
      });
    }
    const text = String(res?.ScanResult || '').trim();
    if (!text) return { status: 'cancelled' };
    return { status: 'ok', text };
  } catch (e) {
    const err = e as { message?: string; code?: string };
    const msg = String(err?.message || e || '');
    const code = String(err?.code || '');
    if (isCancelError(msg, code)) return { status: 'cancelled' };
    return { status: 'error', message: msg || '无法打开相机扫码' };
  }
}
