import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { apiUrl, getApiBase, setApiBase } from '../src/api';
import { isNativeApp } from '../src/lib/platform';

const mem = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
  key: () => null,
  length: 0,
} as Storage;

describe('API 主机基址（APK 内置前端 / 浏览器同源）', () => {
  beforeEach(() => mem.clear());
  afterEach(() => {
    delete (globalThis as { window?: unknown }).window;
  });

  it('默认无基址：走同源相对路径', () => {
    expect(getApiBase()).toBe('');
    expect(apiUrl('/api/me')).toBe('/api/me');
  });

  it('setApiBase 规范化为主机源并拼接绝对地址', () => {
    setApiBase('http://192.168.1.5:47800/?x=1');
    expect(getApiBase()).toBe('http://192.168.1.5:47800');
    expect(apiUrl('/api/me')).toBe('http://192.168.1.5:47800/api/me');
    setApiBase('');
    expect(getApiBase()).toBe('');
    expect(apiUrl('/api/banks')).toBe('/api/banks');
  });

  it('isNativeApp 仅在 Capacitor 原生壳内返回 true', () => {
    expect(isNativeApp()).toBe(false);
    (globalThis as { window?: unknown }).window = {};
    expect(isNativeApp()).toBe(false);
    (globalThis as { window?: unknown }).window = { Capacitor: { isNativePlatform: () => false } };
    expect(isNativeApp()).toBe(false);
    (globalThis as { window?: unknown }).window = { Capacitor: { isNativePlatform: () => true } };
    expect(isNativeApp()).toBe(true);
  });
});
