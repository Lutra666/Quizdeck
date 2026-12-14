import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  loadHosts,
  normalizeHostInput,
  normalizeOrigin,
  parseDirectLink,
  probeHost,
  removeHost,
  saveHost,
  touchHost,
} from '../src/lib/hosts';

const mem = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
  key: () => null,
  length: 0,
} as Storage;

describe('hosts 存储库', () => {
  beforeEach(() => mem.clear());

  it('normalizeOrigin 只保留源，非法地址返回空串', () => {
    expect(normalizeOrigin('http://192.168.1.8:47800/foo?x=1')).toBe('http://192.168.1.8:47800');
    expect(normalizeOrigin('not a url')).toBe('');
  });

  it('normalizeHostInput 补全协议并规范化电脑地址', () => {
    expect(normalizeHostInput('192.168.1.5:47800')).toBe('http://192.168.1.5:47800');
    expect(normalizeHostInput('  http://192.168.1.5:47800/  ')).toBe('http://192.168.1.5:47800');
    expect(normalizeHostInput('192.168.1.5:47800/?token=abc')).toBe('http://192.168.1.5:47800');
    expect(normalizeHostInput('https://pc.local:47800')).toBe('https://pc.local:47800');
    expect(normalizeHostInput('')).toBe('');
    expect(normalizeHostInput('   ')).toBe('');
    expect(normalizeHostInput('http://')).toBe('');
  });

  it('parseDirectLink 解析含 token 的直达链接', () => {
    expect(parseDirectLink('http://192.168.1.8:47800/?token=abc123')).toEqual({
      url: 'http://192.168.1.8:47800',
      token: 'abc123',
    });
    expect(parseDirectLink('  http://192.168.1.8:47800/?pair=K7M2QP&token=xyz ')).toEqual({
      url: 'http://192.168.1.8:47800',
      token: 'xyz',
    });
    expect(parseDirectLink('http://192.168.1.8:47800/')).toBeNull();
    expect(parseDirectLink('http://192.168.1.8:47800/?token=')).toBeNull();
    expect(parseDirectLink('garbage')).toBeNull();
  });

  it('saveHost 按地址去重并最近连接排前', () => {
    saveHost({ url: 'http://a:1', name: 'A', token: 't1', lastConnectedAt: 100 });
    saveHost({ url: 'http://b:2', name: 'B', token: 't2', lastConnectedAt: 200 });
    const list = saveHost({ url: 'http://a:1/?ignored=1', name: 'A2', token: 't3', lastConnectedAt: 300 });
    expect(list.map((h) => h.url)).toEqual(['http://a:1', 'http://b:2']);
    expect(list[0]).toMatchObject({ name: 'A2', token: 't3' });
    expect(loadHosts()).toHaveLength(2);
  });

  it('removeHost / touchHost', () => {
    saveHost({ url: 'http://a:1', name: 'A', token: 't1', lastConnectedAt: 100 });
    saveHost({ url: 'http://b:2', name: 'B', token: 't2', lastConnectedAt: 200 });
    const after = touchHost('http://a:1', 'A新名');
    expect(after[0]).toMatchObject({ url: 'http://a:1', name: 'A新名' });
    expect(after[0].lastConnectedAt).toBeGreaterThan(200);
    const removed = removeHost('http://b:2');
    expect(removed.map((h) => h.url)).toEqual(['http://a:1']);
    expect(touchHost('http://missing:9')).toHaveLength(1);
  });

  it('损坏的本地数据不会抛错', () => {
    mem.set('quizdeck_saved_hosts_v1', '{bad json');
    expect(loadHosts()).toEqual([]);
    mem.set('quizdeck_saved_hosts_v1', JSON.stringify([{ url: 'x' }, { url: 'http://ok:1', token: 't' }]));
    expect(loadHosts()).toEqual([{ url: 'http://ok:1', name: 'http://ok:1', token: 't', lastConnectedAt: undefined }]);
  });

  it('probeHost 区分 在线 / 离线 / 失效', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ deviceId: 'd1', serverName: '书房电脑' }), { status: 200 }));
    expect(await probeHost({ url: 'http://h:1', name: 'h', token: 't' })).toEqual({ status: 'online', serverName: '书房电脑' });

    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 401 }));
    expect((await probeHost({ url: 'http://h:1', name: 'h', token: 't' })).status).toBe('invalid');

    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ isLocal: false }), { status: 200 }));
    expect((await probeHost({ url: 'http://h:1', name: 'h', token: 't' })).status).toBe('invalid');

    fetchMock.mockRejectedValueOnce(new Error('network'));
    expect((await probeHost({ url: 'http://h:1', name: 'h', token: 't' })).status).toBe('offline');

    vi.unstubAllGlobals();
  });
});
