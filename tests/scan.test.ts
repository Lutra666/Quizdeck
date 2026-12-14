import { afterEach, describe, expect, it } from 'vitest';
import { isQrGalleryAvailable, isQrScannerAvailable, parseScannedQr, pickQrFromGallery, scanQrCode } from '../src/lib/scan';

describe('扫码二维码解析', () => {
  it('解析电脑端配对二维码：?pair=6 位配对码 + 地址', () => {
    expect(parseScannedQr('http://192.168.1.5:47800/?pair=U5M5EN')).toEqual({
      kind: 'pair',
      url: 'http://192.168.1.5:47800',
      code: 'U5M5EN',
    });
    // 带尾部斜杠、多余参数、小写配对码均可识别
    expect(parseScannedQr('  http://10.0.0.2:47800/?from=qr&pair=ab12cd ')).toEqual({
      kind: 'pair',
      url: 'http://10.0.0.2:47800',
      code: 'AB12CD',
    });
    // 没有协议头时按 http 补全
    expect(parseScannedQr('192.168.1.5:47800/?pair=K7M2QP')).toEqual({
      kind: 'pair',
      url: 'http://192.168.1.5:47800',
      code: 'K7M2QP',
    });
  });

  it('解析直达链接二维码：?token=…', () => {
    expect(parseScannedQr('http://192.168.1.5:47800/?token=abc123xyz')).toEqual({
      kind: 'direct',
      url: 'http://192.168.1.5:47800',
      token: 'abc123xyz',
    });
    // token 优先于 pair
    expect(parseScannedQr('http://192.168.1.5:47800/?pair=U5M5EN&token=tok')).toEqual({
      kind: 'direct',
      url: 'http://192.168.1.5:47800',
      token: 'tok',
    });
  });

  it('只有地址 / 非法内容', () => {
    expect(parseScannedQr('http://192.168.1.5:47800')).toEqual({ kind: 'address', url: 'http://192.168.1.5:47800' });
    expect(parseScannedQr('https://pc.local:47800/foo')).toEqual({ kind: 'address', url: 'https://pc.local:47800' });
    expect(parseScannedQr('')).toEqual({ kind: 'invalid', raw: '' });
    expect(parseScannedQr('随便一段文字')).toEqual({ kind: 'invalid', raw: '随便一段文字' });
    expect(parseScannedQr('http://192.168.1.5:47800/?pair=ABC').kind).toBe('invalid'); // 配对码不足 6 位
    expect(parseScannedQr('ftp://192.168.1.5/').kind).toBe('invalid');
    expect(parseScannedQr('javascript:alert(1)').kind).toBe('invalid');
  });
});

describe('扫码能力检测与调用', () => {
  afterEach(() => {
    delete (globalThis as { window?: unknown }).window;
  });

  function setWindow(w: unknown) {
    (globalThis as { window?: unknown }).window = w;
  }

  it('浏览器/桌面端不可用，调用返回错误', async () => {
    expect(isQrScannerAvailable()).toBe(false);
    const r = await scanQrCode();
    expect(r.status).toBe('error');
  });

  it('原生端：无扫码插件的旧壳不可用；带注入扫描器可用', () => {
    setWindow({ Capacitor: { isNativePlatform: () => true, isPluginAvailable: () => false } });
    expect(isQrScannerAvailable()).toBe(false);
    setWindow({ Capacitor: { isNativePlatform: () => true, isPluginAvailable: (n: string) => n === 'CapacitorBarcodeScanner' } });
    expect(isQrScannerAvailable()).toBe(true);
    setWindow({
      Capacitor: { isNativePlatform: () => true, isPluginAvailable: () => false },
      __quizdeckBridge: { barcodeScanner: async () => ({ ScanResult: 'http://192.168.1.5:47800/?pair=U5M5EN' }) },
    });
    expect(isQrScannerAvailable()).toBe(true);
  });

  it('scanQrCode：返回二维码文本；取消与失败分别归类', async () => {
    setWindow({
      Capacitor: { isNativePlatform: () => true },
      __quizdeckBridge: { barcodeScanner: async () => ({ ScanResult: '  http://192.168.1.5:47800/?pair=U5M5EN  ' }) },
    });
    expect(await scanQrCode()).toEqual({ status: 'ok', text: 'http://192.168.1.5:47800/?pair=U5M5EN' });

    setWindow({ Capacitor: { isNativePlatform: () => true }, __quizdeckBridge: { barcodeScanner: async () => ({ ScanResult: '' }) } });
    expect((await scanQrCode()).status).toBe('cancelled');

    setWindow({
      Capacitor: { isNativePlatform: () => true },
      __quizdeckBridge: {
        barcodeScanner: async () => {
          throw Object.assign(new Error('Scanning cancelled by user'), { code: 'OS-PLUG-BARC-0007' });
        },
      },
    });
    expect((await scanQrCode()).status).toBe('cancelled');

    setWindow({
      Capacitor: { isNativePlatform: () => true },
      __quizdeckBridge: {
        barcodeScanner: async () => {
          throw new Error('Camera permission denied');
        },
      },
    });
    const r = await scanQrCode();
    expect(r.status).toBe('error');
    expect(r.message).toContain('Camera permission');
  });
});

describe('相册选码（QrGallery）', () => {
  afterEach(() => {
    delete (globalThis as { window?: unknown }).window;
  });

  function setWindow(w: unknown) {
    (globalThis as { window?: unknown }).window = w;
  }

  it('浏览器/旧壳不可用；带 QrGallery 插件或注入可用', () => {
    expect(isQrGalleryAvailable()).toBe(false);
    setWindow({ Capacitor: { isNativePlatform: () => true, isPluginAvailable: () => false } });
    expect(isQrGalleryAvailable()).toBe(false);
    setWindow({ Capacitor: { isNativePlatform: () => true, isPluginAvailable: (n: string) => n === 'QrGallery' } });
    expect(isQrGalleryAvailable()).toBe(true);
    setWindow({ Capacitor: { isNativePlatform: () => true }, __quizdeckBridge: { qrGallery: async () => ({ text: 'x' }) } });
    expect(isQrGalleryAvailable()).toBe(true);
  });

  it('pickQrFromGallery：成功返回文本；取消与识别失败分别归类', async () => {
    setWindow({
      Capacitor: { isNativePlatform: () => true },
      __quizdeckBridge: { qrGallery: async () => ({ text: ' http://192.168.1.5:47800/?pair=U5M5EN ' }) },
    });
    expect(await pickQrFromGallery()).toEqual({ status: 'ok', text: 'http://192.168.1.5:47800/?pair=U5M5EN' });

    setWindow({
      Capacitor: { isNativePlatform: () => true },
      __quizdeckBridge: {
        qrGallery: async () => {
          throw new Error('已取消选择图片');
        },
      },
    });
    expect((await pickQrFromGallery()).status).toBe('cancelled');

    setWindow({
      Capacitor: { isNativePlatform: () => true },
      __quizdeckBridge: {
        qrGallery: async () => {
          throw new Error('未在图片中识别到二维码，请选择更清晰的图片或改用相机扫码');
        },
      },
    });
    const r = await pickQrFromGallery();
    expect(r.status).toBe('error');
    expect(r.message).toContain('未在图片中识别到二维码');

    setWindow({ Capacitor: { isNativePlatform: () => true } });
    expect((await pickQrFromGallery()).status).toBe('error');
  });
});
