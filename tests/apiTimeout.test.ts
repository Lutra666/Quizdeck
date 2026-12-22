import { describe, it, expect, vi, afterEach } from 'vitest';
import { api, ApiError } from '../src/api';

describe('API 客户端请求超时与网络错误', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('请求超过 15 秒未响应时主动中止并抛出「请求超时」ApiError', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn((_url: unknown, init?: RequestInit) => {
      return new Promise((_resolve, reject) => {
        const sig = init?.signal;
        if (sig) {
          sig.addEventListener('abort', () => {
            reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
          });
        }
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const promise = api.me();
    const check = expect(promise).rejects.toBeInstanceOf(ApiError);
    await vi.advanceTimersByTimeAsync(14999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await check;
    await expect(promise).rejects.toMatchObject({
      status: 0,
      message: expect.stringContaining('请求超时'),
    });
  });

  it('网络连接失败时抛出「网络连接失败」ApiError', async () => {
    const fetchMock = vi.fn(() => Promise.reject(new Error('ECONNREFUSED')));
    vi.stubGlobal('fetch', fetchMock);
    await expect(api.banks()).rejects.toMatchObject({ status: 0, message: expect.stringContaining('网络连接失败') });
  });
});
