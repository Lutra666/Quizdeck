import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { aiListModels, aiParseText, aiTestConnection, mapAiQuestion } from '../electron/server/ai';
import type { AiConfig } from '../electron/server/ai';
import { parseUploadedFile } from '../electron/server/parseFile';
import { startServer } from '../electron/server/app';
import type { StartedServer } from '../electron/server/app';

type MockMode = 'ok' | 'fail' | '401' | 'no-models';

interface MockAi {
  url: string;
  calls: { userContent: string; payload: Record<string, any> }[];
  setMode: (m: MockMode) => void;
  close: () => Promise<void>;
}

function startMockAi(): Promise<MockAi> {
  let mode: MockMode = 'ok';
  const calls: { userContent: string; payload: Record<string, any> }[] = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const url = req.url || '';
      if (url.endsWith('/models')) {
        if (mode === 'no-models') {
          res.writeHead(404);
          return res.end('not found');
        }
        if (mode === '401' || req.headers.authorization !== 'Bearer sk-test') {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          return res.end('{"error":"bad key"}');
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ data: [{ id: 'mock-model' }, { id: 'mock-model-mini' }, { id: 'mock-embedding' }] }));
      }
      if (url.endsWith('/chat/completions')) {
        let payload: Record<string, any> = {};
        try {
          payload = JSON.parse(body || '{}');
        } catch {
          /* ignore */
        }
        const userContent = String(payload.messages?.find((m: any) => m.role === 'user')?.content ?? '');
        calls.push({ userContent, payload });
        if (mode === '401') {
          res.writeHead(401);
          return res.end('unauthorized');
        }
        if (mode === 'fail') {
          res.writeHead(500);
          return res.end('mock server error');
        }
        let questions: unknown[];
        if (userContent.includes('CHUNK_TWO')) {
          questions = [
            { type: 'judge', stem: '第二段判断题：天空是蓝色的。', answer: '对', explanation: '', tag: '' },
            { type: 'fill', stem: '第二段填空题：Python 空值是 ____。', answer: 'None | null', explanation: '空值字面量', tag: 'Python' },
          ];
        } else {
          questions = [
            { type: 'single', stem: 'AI 单选题：下列哪个是 Python 关键字？', options: ['A. foo', 'B. def', 'C. bar', 'D. baz'], answer: 'B', explanation: '解析1', tag: 'AI标签' },
            { type: 'multi', stem: 'AI 多选题：以下属于可变类型的有？', options: ['list', 'tuple', 'dict'], answer: 'A,C', explanation: '', tag: '' },
            { type: 'judge', stem: 'AI 无答案题：这题模型没给答案。', answer: '', explanation: '', tag: '' },
          ];
        }
        const content = '好的，解析结果如下：\n```json\n' + JSON.stringify({ questions }) + '\n```';
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ choices: [{ message: { content } }] }));
      }
      res.writeHead(404);
      res.end('not found');
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const port = (server.address() as AddressInfo).port;
      resolve({
        url: `http://127.0.0.1:${port}/v1`,
        calls,
        setMode: (m) => {
          mode = m;
        },
        close: () => new Promise((r) => server.close(() => r())),
      });
    });
  });
}

let mock: MockAi;
const cfg = (): AiConfig => ({ enabled: true, baseUrl: mock.url, apiKey: 'sk-test', model: 'mock-model' });

beforeAll(async () => {
  mock = await startMockAi();
});

afterAll(async () => {
  await mock.close();
});

describe('mapAiQuestion', () => {
  it('剥离选项前缀、识别多选与判断、缺答案打 issue', () => {
    const q1 = mapAiQuestion({ type: 'single', stem: '题1', options: ['A. 甲', 'B. 乙', 'C. 丙'], answer: 'C', explanation: 'e', tag: 'T' }, 0)!;
    expect(q1).toMatchObject({ type: 'single', answer: 2, options: ['甲', '乙', '丙'], tag: 'T' });
    const q2 = mapAiQuestion({ type: 'multi', stem: '题2', options: ['a', 'b', 'c'], answer: 'A,C' }, 1)!;
    expect(q2).toMatchObject({ type: 'multi', answer: [0, 2] });
    expect(q2.tag).toBe('AI解析');
    const q3 = mapAiQuestion({ type: 'judge', stem: '题3', answer: '' }, 2)!;
    expect(q3.type).toBe('judge');
    expect(q3.answer).toBeNull();
    expect(q3.issues.map((i) => i.code)).toContain('no-answer');
    const q4 = mapAiQuestion({ type: 'fill', stem: '题4', answer: 'len | len()' }, 3)!;
    expect(q4).toMatchObject({ type: 'fill', options: [], answer: ['len', 'len()'] });
    expect(mapAiQuestion({ type: 'single', stem: '', answer: 'A' }, 4)).toBeNull();
  });
});

describe('aiTestConnection', () => {
  it('/models 可用时返回成功', async () => {
    mock.setMode('ok');
    const r = await aiTestConnection(cfg());
    expect(r.ok).toBe(true);
    expect(r.message).toContain('连接成功');
  });
  it('401 时提示认证失败', async () => {
    mock.setMode('401');
    const r = await aiTestConnection(cfg());
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/认证失败|401/);
  });
  it('/models 不存在时回退 chat/completions 验证', async () => {
    mock.setMode('no-models');
    const r = await aiTestConnection(cfg());
    expect(r.ok).toBe(true);
    expect(r.message).toContain('chat/completions');
  });
  it('缺少配置时给出明确提示', async () => {
    expect((await aiTestConnection({ enabled: true, baseUrl: '', apiKey: '', model: '' })).ok).toBe(false);
    mock.setMode('ok');
    expect((await aiTestConnection({ enabled: true, baseUrl: mock.url, apiKey: '', model: '' })).ok).toBe(false);
  });
});

describe('aiListModels（从 Base URL 反向获取模型列表）', () => {
  it('/models 返回模型列表：去重并排序', async () => {
    mock.setMode('ok');
    const r = await aiListModels({ baseUrl: mock.url, apiKey: 'sk-test' });
    expect(r.ok).toBe(true);
    expect(r.models).toEqual(['mock-embedding', 'mock-model', 'mock-model-mini']);
    expect(r.message).toContain('3 个模型');
  });
  it('兼容 { models: [{ name }] } 与字符串数组格式', async () => {
    const http = await import('node:http');
    const srv = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ models: [{ name: 'qwen-plus' }, { name: 'qwen-turbo' }] }));
    });
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
    const port = (srv.address() as { port: number }).port;
    try {
      const r = await aiListModels({ baseUrl: `http://127.0.0.1:${port}/v1`, apiKey: '' });
      expect(r.ok).toBe(true);
      expect(r.models).toEqual(['qwen-plus', 'qwen-turbo']);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  });
  it('认证失败（401）给出提示', async () => {
    mock.setMode('401');
    const r = await aiListModels({ baseUrl: mock.url, apiKey: 'sk-test' });
    expect(r.ok).toBe(false);
    expect(r.models).toEqual([]);
    expect(r.message).toMatch(/认证失败/);
  });
  it('服务商不支持 /models（404）时提示可手动填写', async () => {
    mock.setMode('no-models');
    const r = await aiListModels({ baseUrl: mock.url, apiKey: 'sk-test' });
    expect(r.ok).toBe(false);
    expect(r.message).toContain('手动填写');
  });
  it('Base URL 为空时提示', async () => {
    const r = await aiListModels({ baseUrl: '  ', apiKey: 'sk-test' });
    expect(r.ok).toBe(false);
    expect(r.message).toContain('Base URL');
  });
});

describe('aiParseText', () => {
  it('解析 ```json 围栏与前后说明文字', async () => {
    mock.setMode('ok');
    mock.calls.length = 0;
    const r = await aiParseText('1. 一些题目文本', cfg());
    expect(r.questions).toHaveLength(3);
    expect(r.questions[0]).toMatchObject({ type: 'single', answer: 1, tag: 'AI标签' });
    expect(r.questions[0].options).toEqual(['foo', 'def', 'bar', 'baz']);
    expect(r.questions[1]).toMatchObject({ type: 'multi', answer: [0, 2] });
    expect(r.questions[2].issues.map((i) => i.code)).toContain('no-answer');
    // 请求格式：OpenAI 兼容 chat/completions + system/user 消息
    expect(mock.calls).toHaveLength(1);
    expect(mock.calls[0].payload.model).toBe('mock-model');
    expect(mock.calls[0].payload.messages[0].role).toBe('system');
    expect(mock.calls[0].userContent).toBe('1. 一些题目文本');
  });

  it('长文本按 ~6000 字符分块并合并结果', async () => {
    mock.setMode('ok');
    mock.calls.length = 0;
    const filler = Array.from(
      { length: 200 },
      (_, i) => `第 ${i} 行：这是一些用于填充长度的题目文本内容，用来验证长文本会被切分成多个请求。`
    ).join('\n');
    const text = filler + '\nCHUNK_TWO\n';
    expect(text.length).toBeGreaterThan(6000);
    const r = await aiParseText(text, cfg());
    expect(mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(mock.calls.some((c) => c.userContent.includes('CHUNK_TWO'))).toBe(true);
    expect(r.questions).toHaveLength(3 + 2);
    expect(r.questions[3]).toMatchObject({ type: 'judge', answer: 0 });
    expect(r.questions[4]).toMatchObject({ type: 'fill', answer: ['None', 'null'] });
  });

  it('HTTP 500 抛出带状态码的错误', async () => {
    mock.setMode('fail');
    await expect(aiParseText('x', cfg())).rejects.toThrow(/HTTP 500/);
  });

  it('未配置 Base URL 抛出明确错误', async () => {
    await expect(aiParseText('x', { enabled: true, baseUrl: '', apiKey: 'sk-test', model: '' })).rejects.toThrow(/Base URL/);
  });
  it('无 API Key（如本地 Ollama）也能正常解析', async () => {
    mock.setMode('ok');
    const r = await aiParseText('1. 题目', { enabled: true, baseUrl: mock.url, apiKey: '', model: 'mock-model' });
    expect(r.questions).toHaveLength(3);
  });
});

describe('parseUploadedFile 与 AI 引擎联动', () => {
  it('engine=ai 时使用 AI 结果', async () => {
    mock.setMode('ok');
    const r = await parseUploadedFile('x.txt', Buffer.from('1. 任意文本', 'utf8'), 'ai', cfg());
    expect(r.engine).toBe('ai');
    expect(r.questions).toHaveLength(3);
    expect(r.questions[0].stem).toContain('AI 单选题');
  });

  it('AI 失败时回退本地规则并写入警告', async () => {
    mock.setMode('fail');
    const r = await parseUploadedFile(
      'x.txt',
      Buffer.from('1. 以下哪个是 Python 关键字？\nA. foo\nB. def\n答案：B\n解析：def 是关键字。\n', 'utf8'),
      'ai',
      cfg()
    );
    expect(r.engine).toBe('local');
    expect(r.questions).toHaveLength(1);
    expect(r.questions[0].answer).toBe(1);
    expect(r.warnings.join('')).toContain('AI 解析失败');
    expect(r.warnings.join('')).toContain('回退本地规则');
  });

  it('AI 未启用时直接走本地规则并提示', async () => {
    const r = await parseUploadedFile('x.txt', Buffer.from('1. 题\nA. 甲\nB. 乙\n答案：A\n', 'utf8'), 'ai', {
      enabled: false,
      baseUrl: mock.url,
      apiKey: 'sk-test',
      model: 'mock-model',
    });
    expect(r.engine).toBe('local');
    expect(r.warnings.join('')).toContain('未启用');
  });
});

describe('服务端集成：AI 设置 + /api/parse-text + /api/today + 每日目标', () => {
  let srv: StartedServer;
  let base = '';
  let tmpDir = '';

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'quizdeck-ai-test-'));
    srv = await startServer({ dataDir: tmpDir, rendererDir: undefined, port: 47960 });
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

  it('保存 AI 配置后 parse-text 走 AI；AI 故障自动回退', async () => {
    mock.setMode('ok');
    const put = await fetch(`${base}/api/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ai: { enabled: true, baseUrl: mock.url, apiKey: 'sk-test', model: 'mock-model' } }),
    }).then((r) => r.json());
    expect(put.ai.hasKey).toBe(true);
    expect(JSON.stringify(put)).not.toContain('sk-test');

    // 模型列表反向获取接口：沿用已保存的 AI 配置
    const modelsRes = await fetch(`${base}/api/ai/models`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    }).then((r) => r.json());
    expect(modelsRes.ok).toBe(true);
    expect(modelsRes.models).toContain('mock-model');
    expect(modelsRes.models).toContain('mock-model-mini');

    const aiRes = await fetch(`${base}/api/parse-text`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: '1. 随便一段文字', engine: 'ai' }),
    }).then((r) => r.json());
    expect(aiRes.engine).toBe('ai');
    expect(aiRes.questions).toHaveLength(3);

    mock.setMode('fail');
    const fb = await fetch(`${base}/api/parse-text`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: '1. 以下哪个是 Python 关键字？\nA. foo\nB. def\n答案：B\n', engine: 'ai' }),
    }).then((r) => r.json());
    expect(fb.engine).toBe('local');
    expect(fb.questions).toHaveLength(1);
    expect(fb.warnings.join('')).toContain('回退本地规则');
    mock.setMode('ok');
  });

  it('/api/today 汇总今日答题，dailyGoal 可修改并随设置返回', async () => {
    // 内置题库答 2 题（1 对 1 错）
    await fetch(`${base}/api/progress/builtin/answers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: [{ questionId: '1', answer: 2 }, { questionId: '2', answer: 0 }] }),
    });
    const t1 = await fetch(`${base}/api/today`).then((r) => r.json());
    expect(t1.answered).toBe(2);
    expect(t1.correct).toBe(1);
    expect(t1.goal).toBe(20);
    expect(t1.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    const put = await fetch(`${base}/api/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dailyGoal: 7 }),
    }).then((r) => r.json());
    expect(put.dailyGoal).toBe(7);
    const t2 = await fetch(`${base}/api/today`).then((r) => r.json());
    expect(t2.goal).toBe(7);

    // 非法值被忽略，保留原值
    const put2 = await fetch(`${base}/api/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dailyGoal: -5 }),
    }).then((r) => r.json());
    expect(put2.dailyGoal).toBe(7);
    // 超过上限被钳制
    const put3 = await fetch(`${base}/api/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dailyGoal: 99999 }),
    }).then((r) => r.json());
    expect(put3.dailyGoal).toBe(1000);
  });
});
