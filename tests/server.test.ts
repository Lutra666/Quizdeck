import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import * as httpRequest from 'node:http';
import JSZip from 'jszip';
import { startServer } from '../electron/server/app';
import type { StartedServer } from '../electron/server/app';
import { APP_VERSION, LIVE_UPDATE_MIN_SHELL } from '../shared/constants';

const FIX = path.resolve(__dirname, '..', 'fixtures');
let srv: StartedServer;
let base = '';
let tmpDir = '';

beforeAll(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'quizdeck-test-'));
  srv = await startServer({ dataDir: tmpDir, rendererDir: undefined, port: 47950 });
  base = `http://127.0.0.1:${srv.port}`;
});

afterAll(async () => {
  await srv.close();
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
});

async function j(method: string, url: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(base + url, {
    method,
    headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    /* ignore */
  }
  return { status: res.status, data: data as Record<string, any> };
}

function lanRequest(port: number, opts: { method?: string; path: string; headers?: Record<string, string>; body?: string }): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    // 通过本机非回环地址访问，模拟远程设备
    const ips = Object.values(os.networkInterfaces())
      .flat()
      .filter((a): a is os.NetworkInterfaceInfo => !!a && a.family === 'IPv4' && !a.internal)
      .map((a) => a.address);
    const ip = ips[0] || '127.0.0.1';
    const req = httpRequest.request(
      { host: ip, port, method: opts.method || 'GET', path: opts.path, headers: opts.headers || {} },
      (res) => {
        let text = '';
        res.on('data', (c) => (text += c));
        res.on('end', () => resolve({ status: res.statusCode || 0, text }));
      }
    );
    req.on('error', reject);
    if (opts.body) req.write(opts.body);
    req.end();
  });
}

describe('服务端 API 集成', () => {
  let token = '';
  let bankId = '';

  it('CORS：API 响应带 Access-Control-Allow-Origin，OPTIONS 预检返回 204', async () => {
    const res = await fetch(`${base}/api/me`);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    const pre = await fetch(`${base}/api/banks`, { method: 'OPTIONS' });
    expect(pre.status).toBe(204);
    expect(pre.headers.get('access-control-allow-origin')).toBe('*');
    expect(String(pre.headers.get('access-control-allow-headers'))).toContain('X-Device-Token');
  });

  it('本机免 token，/api/me 返回 isLocal=true 且已有内置题库', async () => {
    const me = await j('GET', '/api/me');
    expect(me.status).toBe(200);
    expect(me.data.isLocal).toBe(true);
    const banks = await j('GET', '/api/banks');
    expect(banks.data.banks.some((b: any) => b.id === 'builtin' && b.questionCount === 30)).toBe(true);
  });

  it('远程设备：无 token 401；错误配对码 401；正确配对码发 token', async () => {
    const net = await j('GET', '/api/network');
    expect(net.status).toBe(200);
    expect(net.data.pairingCode).toMatch(/^[A-Z2-9]{6}$/);
    expect(net.data.urls.length).toBeGreaterThanOrEqual(0);

    const r1 = await lanRequest(srv.port, { path: '/api/banks' });
    expect(r1.status).toBe(401);

    const r2 = await lanRequest(srv.port, {
      method: 'POST',
      path: '/api/pair',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'WRONG1' }),
    });
    expect(r2.status).toBe(401);

    const r3 = await lanRequest(srv.port, {
      method: 'POST',
      path: '/api/pair',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: net.data.pairingCode.toLowerCase(), name: '测试手机' }),
    });
    expect(r3.status).toBe(200);
    const parsed = JSON.parse(r3.text);
    token = parsed.token;
    expect(token.length).toBeGreaterThan(20);

    const r4 = await lanRequest(srv.port, { path: '/api/banks', headers: { 'X-Device-Token': token } });
    expect(r4.status).toBe(200);

    const me = await lanRequest(srv.port, { path: '/api/me', headers: { 'X-Device-Token': token } });
    const meData = JSON.parse(me.text);
    expect(meData.isLocal).toBe(false);
    expect(meData.deviceName).toBe('测试手机');
  });

  it('权限：远程可读/答题，但删除题库、清空进度、改设置、设备管理、备份均 403', async () => {
    const h = { 'X-Device-Token': token, 'Content-Type': 'application/json' };
    for (const [method, p] of [
      ['DELETE', '/api/banks/nonexistent'],
      ['PUT', '/api/banks/nonexistent'],
      ['DELETE', '/api/progress/builtin'],
      ['PUT', '/api/settings'],
      ['GET', '/api/devices'],
      ['GET', '/api/network'],
      ['GET', '/api/export/backup'],
      ['POST', '/api/import/backup'],
    ] as const) {
      const r = await lanRequest(srv.port, { method, path: p, headers: h, body: method === 'GET' || method === 'DELETE' ? undefined : '{}' });
      expect(r.status, `${method} ${p}`).toBe(403);
    }
    const r = await lanRequest(srv.port, { path: '/api/banks', headers: { 'X-Device-Token': token } });
    expect(r.status).toBe(200);
  });

  it('答题判分写入 progress 与 daily；fav 切换；错题/连对推进', async () => {
    const r = await j('POST', '/api/progress/builtin/answers', {
      items: [
        { questionId: '1', answer: 2 }, // 正确
        { questionId: '2', answer: 0 }, // 错误（正确为 1）
        { questionId: '4', answer: 1 }, // 正确
      ],
    });
    expect(r.status).toBe(200);
    expect(r.data.results).toEqual([
      { questionId: '1', correct: true },
      { questionId: '2', correct: false },
      { questionId: '4', correct: true },
    ]);
    const p = await j('GET', '/api/progress/builtin');
    expect(p.data.records['1']).toMatchObject({ attempts: 1, correct: 1, streak: 1, lastCorrect: true, lastAnswer: 2 });
    expect(p.data.records['2']).toMatchObject({ attempts: 1, correct: 0, wrongCount: 1, lastCorrect: false });
    const today = Object.keys(p.data.daily)[0];
    expect(p.data.daily[today]).toEqual({ answered: 3, correct: 2 });

    // 再答对第 2 题 → 移出错题
    await j('POST', '/api/progress/builtin/answers', { items: [{ questionId: '2', answer: 1 }] });
    const p2 = await j('GET', '/api/progress/builtin');
    expect(p2.data.records['2']).toMatchObject({ attempts: 2, correct: 1, streak: 1, lastCorrect: true });

    const fav = await j('POST', '/api/progress/builtin/fav', { questionId: '1' });
    expect(fav.data.favIds).toEqual(['1']);
    const fav2 = await j('POST', '/api/progress/builtin/fav', { questionId: '1' });
    expect(fav2.data.favIds).toEqual([]);
  });

  it('重置题库进度：wrong 仅清错题，all 清空全部；远程设备也可触发', async () => {
    // 制造错题：第 2 题答错，第 1 题答对并收藏
    await j('POST', '/api/progress/builtin/answers', {
      items: [
        { questionId: '2', answer: 0 },
        { questionId: '1', answer: 2 },
      ],
    });
    await j('POST', '/api/progress/builtin/fav', { questionId: '1' });
    const before = await j('GET', '/api/progress/builtin');
    expect(before.data.records['2'].lastCorrect).toBe(false);
    expect(before.data.records['1'].lastCorrect).toBe(true);
    expect(before.data.favIds).toEqual(['1']);
    const today = Object.keys(before.data.daily)[0];
    expect(before.data.daily[today].answered).toBeGreaterThan(0);

    // 远程设备（手机端）重置错题
    const r1 = await lanRequest(srv.port, {
      method: 'POST',
      path: '/api/progress/builtin/reset',
      headers: { 'X-Device-Token': token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: 'wrong' }),
    });
    expect(r1.status).toBe(200);
    const d1 = JSON.parse(r1.text);
    expect(d1).toMatchObject({ ok: true, scope: 'wrong', removed: 1 });

    const afterWrong = await j('GET', '/api/progress/builtin');
    expect(afterWrong.data.records['2']).toBeUndefined();
    expect(afterWrong.data.records['1']).toMatchObject({ lastCorrect: true });
    expect(afterWrong.data.records['4']).toBeDefined();
    expect(afterWrong.data.favIds).toEqual(['1']);
    expect(afterWrong.data.daily[today].answered).toBeGreaterThan(0);

    // 再次重置错题：已无错题 → removed=0
    const r1b = await j('POST', '/api/progress/builtin/reset', { scope: 'wrong' });
    expect(r1b.status).toBe(200);
    expect(r1b.data.removed).toBe(0);

    // 本机清空全部做题进度
    const r2 = await j('POST', '/api/progress/builtin/reset', { scope: 'all' });
    expect(r2.status).toBe(200);
    expect(r2.data).toMatchObject({ ok: true, scope: 'all' });
    expect(r2.data.removed).toBeGreaterThan(0);
    const afterAll = await j('GET', '/api/progress/builtin');
    expect(afterAll.data.records).toEqual({});
    expect(afterAll.data.favIds).toEqual([]);
    expect(afterAll.data.daily).toEqual({});
    const metas = await j('GET', '/api/banks');
    const builtinMeta = metas.data.banks.find((b: any) => b.id === 'builtin');
    expect(builtinMeta.answeredCount).toBe(0);
    expect(builtinMeta.accuracy).toBe(0);

    // 未指定 scope 默认清空全部；不存在的题库 404
    await j('POST', '/api/progress/builtin/answers', { items: [{ questionId: '3', answer: 0 }] });
    const r3 = await j('POST', '/api/progress/builtin/reset', {});
    expect(r3.data.scope).toBe('all');
    expect((await j('GET', '/api/progress/builtin')).data.records).toEqual({});
    const r4 = await j('POST', '/api/progress/no-such-bank/reset', { scope: 'all' });
    expect(r4.status).toBe(404);
  });

  it('错题本手动移出/移入（wrong-mark），以及今日统计的连续学习天数 streak', async () => {
    // 第 2 题答错 → 进入当前错题
    await j('POST', '/api/progress/builtin/answers', { items: [{ questionId: '2', answer: 0 }] });
    const r1 = await j('POST', '/api/progress/builtin/wrong-mark', { questionId: '2', mark: 'out' });
    expect(r1.status).toBe(200);
    expect(r1.data).toMatchObject({ ok: true, mark: 'out' });
    let p = await j('GET', '/api/progress/builtin');
    expect(p.data.records['2']).toMatchObject({ lastCorrect: false, wrongMark: 'out' });

    // 已配对手机端也可操作：重新加入当前错题
    const r2 = await lanRequest(srv.port, {
      method: 'POST',
      path: '/api/progress/builtin/wrong-mark',
      headers: { 'X-Device-Token': token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ questionId: '2', mark: 'in' }),
    });
    expect(r2.status).toBe(200);
    p = await j('GET', '/api/progress/builtin');
    expect(p.data.records['2'].wrongMark).toBe('in');

    // 再次作答后手动标记清除
    await j('POST', '/api/progress/builtin/answers', { items: [{ questionId: '2', answer: 0 }] });
    p = await j('GET', '/api/progress/builtin');
    expect(p.data.records['2'].wrongMark).toBeUndefined();

    // 未作答的题不能标记（400）；不存在的题库 404
    const r3 = await j('POST', '/api/progress/builtin/wrong-mark', { questionId: '30', mark: 'out' });
    expect(r3.status).toBe(400);
    const r4 = await j('POST', '/api/progress/no-such-bank/wrong-mark', { questionId: '2', mark: 'out' });
    expect(r4.status).toBe(404);

    // 今日统计包含连续学习天数（今日有作答 → ≥ 1）
    const today = await j('GET', '/api/today');
    expect(today.data.answered).toBeGreaterThan(0);
    expect(today.data.streak).toBeGreaterThanOrEqual(1);
    // 清理：清空本测试产生的记录，避免影响后续用例
    await j('POST', '/api/progress/builtin/reset', { scope: 'all' });
  });

  it('一键分享 / 导入题库包：分享不含记录；导入为重名自动改名的副本；远程设备可用', async () => {
    const share = await j('GET', '/api/banks/builtin/share');
    expect(share.status).toBe(200);
    expect(share.data.app).toBe('quizdeck-bank');
    expect(share.data.version).toBe(1);
    expect(share.data.bank.name).toContain('内置 30 题');
    expect(share.data.bank.questions).toHaveLength(30);
    const shareText = JSON.stringify(share.data);
    expect(shareText).not.toContain('"records"');
    expect(shareText).not.toContain('favIds');
    expect(shareText).not.toContain('token');

    // 远程设备也可分享
    const remoteShare = await lanRequest(srv.port, { path: '/api/banks/builtin/share', headers: { 'X-Device-Token': token } });
    expect(remoteShare.status).toBe(200);

    // 本机导入 → 与内置题库重名，自动追加「（导入）」
    const imp1 = await j('POST', '/api/banks/import', share.data);
    expect(imp1.status).toBe(201);
    expect(imp1.data.bank.name).toBe(`${share.data.bank.name}（导入）`);
    expect(imp1.data.bank.questions).toHaveLength(30);
    expect(imp1.data.bank.id).not.toBe('builtin');

    // 远程设备导入 → 重名继续递增为「（导入 2）」
    const r2 = await lanRequest(srv.port, {
      method: 'POST',
      path: '/api/banks/import',
      headers: { 'X-Device-Token': token, 'Content-Type': 'application/json' },
      body: JSON.stringify(share.data),
    });
    expect(r2.status).toBe(201);
    const imp2 = JSON.parse(r2.text);
    expect(imp2.bank.name).toBe(`${share.data.bank.name}（导入 2）`);

    // 非法分享包 400；不存在的题库分享 404
    expect((await j('POST', '/api/banks/import', { app: 'other' })).status).toBe(400);
    expect((await j('POST', '/api/banks/import', { app: 'quizdeck-bank', version: 1, bank: { name: 'x', questions: [] } })).status).toBe(400);
    expect((await j('GET', '/api/banks/nope/share')).status).toBe(404);

    // 清理导入副本
    await j('DELETE', `/api/banks/${imp1.data.bank.id}`);
    await j('DELETE', `/api/banks/${imp2.bank.id}`);
  });

  it('上传 PDF/DOCX/PPTX/CSV 解析 → 新建题库 → 追加题目', async () => {
    const buf = fs.readFileSync(path.join(FIX, 'sample.pdf'));
    const res = await fetch(`${base}/api/parse`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'x-filename': encodeURIComponent('sample.pdf'),
        'x-engine': 'local',
      },
      body: buf,
    });
    const parsed = (await res.json()) as any;
    expect(res.status).toBe(200);
    expect(parsed.questions.length).toBe(5);

    const created = await j('POST', '/api/banks', { name: 'PDF 样张题库', source: 'sample.pdf', questions: parsed.questions });
    expect(created.status).toBe(201);
    bankId = created.data.id;
    expect(created.data.questions.length).toBe(5);

    const docx = fs.readFileSync(path.join(FIX, 'sample.docx'));
    const res2 = await fetch(`${base}/api/parse`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream', 'x-filename': encodeURIComponent('sample.docx') },
      body: docx,
    });
    const parsed2 = (await res2.json()) as any;
    expect(parsed2.questions.length).toBe(4);
    const appended = await j('POST', `/api/banks/${bankId}/questions`, { questions: parsed2.questions });
    expect(appended.status).toBe(200);
    expect(appended.data.questions.length).toBe(9);

    const csv = fs.readFileSync(path.join(FIX, 'custom.csv'));
    const res3 = await fetch(`${base}/api/parse`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream', 'x-filename': encodeURIComponent('custom.csv') },
      body: csv,
    });
    const parsed3 = (await res3.json()) as any;
    expect(parsed3.questions.map((q: any) => q.type)).toEqual(['multi', 'judge', 'fill', 'single']);
  });

  it('解析文本（粘贴）接口', async () => {
    const r = await j('POST', '/api/parse-text', { text: '1. 1+1=?\nA. 1\nB. 2\n答案：B\n', fileName: '粘贴文本' });
    expect(r.status).toBe(200);
    expect(r.data.questions.length).toBe(1);
    expect(r.data.questions[0].answer).toBe(1);
  });

  it('PUT 题库编辑 / 重命名 / 删除（本机）；内置题库不可删除', async () => {
    const put = await j('PUT', `/api/banks/${bankId}`, { name: '重命名题库', questions: [{ type: 'single', stem: '唯一题', options: ['a', 'b'], answer: 1, explanation: '', tag: 'T' }] });
    expect(put.status).toBe(200);
    expect(put.data.name).toBe('重命名题库');
    expect(put.data.questions).toHaveLength(1);

    const delBuiltin = await j('DELETE', '/api/banks/builtin');
    expect(delBuiltin.status).toBe(400);

    const del = await j('DELETE', `/api/banks/${bankId}`);
    expect(del.status).toBe(200);
    expect((await j('GET', `/api/banks/${bankId}`)).status).toBe(404);
    expect((await j('DELETE', `/api/banks/${bankId}`)).status).toBe(400);
  });

  it('设置：AI key 不回传；备份不含 API Key；恢复内置', async () => {
    const put = await j('PUT', '/api/settings', { serverName: '书房主机', ai: { enabled: true, apiKey: 'sk-secret-123', model: 'gpt-4o-mini', baseUrl: 'https://example.com/v1' } });
    expect(put.status).toBe(200);
    expect(put.data.serverName).toBe('书房主机');
    expect(put.data.ai.hasKey).toBe(true);
    expect(JSON.stringify(put.data)).not.toContain('sk-secret-123');

    const backup = await fetch(`${base}/api/export/backup`).then((r) => r.text());
    expect(backup).toContain('"app":"quizdeck"');
    expect(backup).not.toContain('sk-secret-123');

    // 清空 key
    const cleared = await j('PUT', '/api/settings', { ai: { clearKey: true } });
    expect(cleared.data.ai.hasKey).toBe(false);

    const restored = await j('POST', '/api/restore-builtin');
    expect(restored.data.questionCount).toBe(30);
  });

  it('设备管理：列出已配对设备并可撤销（撤销后 token 失效）', async () => {
    const devs = await j('GET', '/api/devices');
    expect(devs.data.devices.length).toBe(1);
    expect(devs.data.devices[0].name).toBe('测试手机');
    expect(devs.data.devices[0].tokenHash).toBeUndefined();
    // 直达凭据：仅电脑端本机可见，用于生成免扫码「直达链接」
    expect(devs.data.devices[0].token).toBe(token);
    const devId = devs.data.devices[0].id;
    const del = await j('DELETE', `/api/devices/${devId}`);
    expect(del.data.ok).toBe(true);
    const r = await lanRequest(srv.port, { path: '/api/banks', headers: { 'X-Device-Token': token } });
    expect(r.status).toBe(401);
  });

  it('SSE：连接可收到事件流（本机）', async () => {
    const ctrl = new AbortController();
    const res = await fetch(`${base}/api/events`, { signal: ctrl.signal });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const reader = res.body!.getReader();
    const dec = new TextDecoder();
    const first = await reader.read();
    const txt = dec.decode(first.value);
    expect(txt).toContain('event: hello');
    // 触发一个事件
    await j('POST', '/api/pairing/refresh');
    ctrl.abort();
  });

  it('备份恢复：导入后题库被替换', async () => {
    const backup = {
      app: 'quizdeck',
      version: 1,
      exportedAt: Date.now(),
      banks: [
        { id: 'builtin', name: '内置', builtin: true, createdAt: 1, updatedAt: 1, questions: [{ id: 'x1', type: 'judge', stem: '恢复测试', options: ['正确', '错误'], answer: 0, explanation: '', tag: 'T' }] },
      ],
      progress: {},
    };
    const r = await j('POST', '/api/import/backup', backup);
    expect(r.status).toBe(200);
    const banks = await j('GET', '/api/banks');
    expect(banks.data.banks.find((b: any) => b.id === 'builtin').questionCount).toBe(1);
    const bad = await j('POST', '/api/import/backup', { app: 'other' });
    expect(bad.status).toBe(400);
  });
});

describe('前端热更新包 API（APK 热更新）', () => {
  let srv2: StartedServer;
  let tmp2 = '';
  let rendererDir = '';
  const b2 = () => `http://127.0.0.1:${srv2.port}`;
  const lanIp = () => {
    const ips = Object.values(os.networkInterfaces())
      .flat()
      .filter((a): a is os.NetworkInterfaceInfo => !!a && a.family === 'IPv4' && !a.internal)
      .map((a) => a.address);
    return ips[0] || '127.0.0.1';
  };

  beforeAll(async () => {
    tmp2 = fs.mkdtempSync(path.join(os.tmpdir(), 'quizdeck-bundle-'));
    rendererDir = path.join(tmp2, 'renderer');
    fs.mkdirSync(path.join(rendererDir, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(rendererDir, 'index.html'), '<!doctype html><title>QuizDeck 刷题舱</title><div id="root"></div>');
    fs.writeFileSync(path.join(rendererDir, 'assets', 'app.js'), 'console.log("bundle-v1");');
    fs.writeFileSync(path.join(rendererDir, 'assets', 'app.css'), 'body{color:red}');
    srv2 = await startServer({ dataDir: path.join(tmp2, 'data'), rendererDir, port: 0 });
  });

  afterAll(async () => {
    await srv2.close();
    try {
      fs.rmSync(tmp2, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  });

  it('清单：返回版本、bundleId、sha256 校验和、大小与最低壳版本', async () => {
    const res = await fetch(`${b2()}/api/app/bundle`);
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    const m = (await res.json()) as any;
    expect(m.version).toBe(APP_VERSION);
    expect(m.checksum).toMatch(/^[0-9a-f]{64}$/);
    expect(m.bundleId).toBe(`${APP_VERSION}-${String(m.checksum).slice(0, 10)}`);
    expect(m.size).toBeGreaterThan(0);
    expect(m.minShell).toBe(LIVE_UPDATE_MIN_SHELL);
    const m2 = (await (await fetch(`${b2()}/api/app/bundle`)).json()) as any;
    expect(m2.bundleId).toBe(m.bundleId);
  });

  it('zip：sha256 与清单一致，需设备凭据，可用 ?token= 下载并解出前端文件', async () => {
    const m = (await (await fetch(`${b2()}/api/app/bundle`)).json()) as any;
    const noAuth = await lanRequest(srv2.port, { path: '/api/app/bundle.zip' });
    expect(noAuth.status).toBe(401);

    const net = (await (await fetch(`${b2()}/api/network`)).json()) as any;
    const pairRes = await fetch(`${b2()}/api/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: net.pairingCode }),
    });
    const { token } = (await pairRes.json()) as any;
    expect(token).toBeTruthy();

    const dl = await fetch(`http://${lanIp()}:${srv2.port}/api/app/bundle.zip?token=${token}`);
    expect(dl.status).toBe(200);
    expect(String(dl.headers.get('content-type'))).toContain('application/zip');
    const buf = Buffer.from(await dl.arrayBuffer());
    expect(buf.length).toBe(m.size);
    expect(crypto.createHash('sha256').update(buf).digest('hex')).toBe(m.checksum);
    const zip = await JSZip.loadAsync(buf);
    const names = Object.keys(zip.files)
      .filter((n) => !zip.files[n].dir)
      .sort();
    expect(names).toEqual(['assets/app.css', 'assets/app.js', 'index.html']);
    expect(await zip.file('assets/app.js')!.async('string')).toBe('console.log("bundle-v1");');

    const man = await lanRequest(srv2.port, { path: '/api/app/bundle', headers: { 'X-Device-Token': token } });
    expect(man.status).toBe(200);
  });

  it('主机未配置前端构建目录时返回 503', async () => {
    const r = await fetch(`${base}/api/app/bundle`);
    expect(r.status).toBe(503);
  });
});

describe('Android 安装包 API（App 内自更新）', () => {
  let srv3: StartedServer;
  let tmp3 = '';
  let apkFile = '';
  const apkBytes = Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 31 + 7) % 256));
  const b3 = () => `http://127.0.0.1:${srv3.port}`;

  beforeAll(async () => {
    tmp3 = fs.mkdtempSync(path.join(os.tmpdir(), 'quizdeck-apk-'));
    apkFile = path.join(tmp3, 'quizdeck-android.apk');
    fs.writeFileSync(apkFile, apkBytes);
    srv3 = await startServer({ dataDir: path.join(tmp3, 'data'), port: 0, apkPath: apkFile });
  });

  afterAll(async () => {
    await srv3.close();
    try {
      fs.rmSync(tmp3, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  });

  it('info：返回主机版本、大小与 sha256；主测试服务未配置安装包时 available=false', async () => {
    const res = await fetch(`${b3()}/api/app/apk/info`);
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    const info = (await res.json()) as any;
    expect(info).toMatchObject({
      available: true,
      version: APP_VERSION,
      size: apkBytes.length,
      filename: `QuizDeck-Android-v${APP_VERSION}.apk`,
    });
    expect(info.sha256).toBe(crypto.createHash('sha256').update(apkBytes).digest('hex'));

    const none = await fetch(`${base}/api/app/apk/info`);
    expect(none.status).toBe(200);
    expect(((await none.json()) as any).available).toBe(false);
    const r404 = await fetch(`${base}/api/app/apk`);
    expect(r404.status).toBe(404);
  });

  it('下载：需设备凭据，可用 ?token= 拉取完整安装包字节', async () => {
    const noAuth = await lanRequest(srv3.port, { path: '/api/app/apk' });
    expect(noAuth.status).toBe(401);

    const net = (await (await fetch(`${b3()}/api/network`)).json()) as any;
    const pairRes = await fetch(`${b3()}/api/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: net.pairingCode }),
    });
    const { token } = (await pairRes.json()) as any;

    const ips = Object.values(os.networkInterfaces())
      .flat()
      .filter((a): a is os.NetworkInterfaceInfo => !!a && a.family === 'IPv4' && !a.internal)
      .map((a) => a.address);
    const ip = ips[0] || '127.0.0.1';
    const dl = await fetch(`http://${ip}:${srv3.port}/api/app/apk?token=${token}`);
    expect(dl.status).toBe(200);
    expect(String(dl.headers.get('content-type'))).toContain('application/vnd.android.package-archive');
    expect(Number(dl.headers.get('content-length'))).toBe(apkBytes.length);
    const buf = Buffer.from(await dl.arrayBuffer());
    expect(buf.equals(apkBytes)).toBe(true);

    // X-Device-Token 同样可访问 info
    const infoRes = await lanRequest(srv3.port, { path: '/api/app/apk/info', headers: { 'X-Device-Token': token } });
    expect(infoRes.status).toBe(200);
    expect(JSON.parse(infoRes.text).available).toBe(true);
  });
});
