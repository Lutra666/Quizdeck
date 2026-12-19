import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import http from 'node:http';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import JSZip from 'jszip';
import type { AddressInfo } from 'node:net';
import { Store } from './store';
import type { StoredDevice } from './store';
import { parseUploadedFile, parseTextContent } from './parseFile';
import { readApkMeta } from './apkMeta';
import { aiListModels, aiTestConnection } from './ai';
import { APP_VERSION, DEFAULT_SERVER_PORT, LIVE_UPDATE_MIN_SHELL } from '../../shared/constants';
import { buildBankSharePackage, parseBankSharePackage, uniqueBankName } from '../../shared/share';
import type { NetworkInfo, NetworkUrl, PublicSettings } from '../../shared/types';

export interface ServerOptions {
  dataDir: string;
  rendererDir?: string;
  apkPath?: string;
  port?: number;
  host?: string;
}

export interface StartedServer {
  port: number;
  store: Store;
  app: express.Express;
  server: http.Server;
  close: () => Promise<void>;
}

interface AuthedRequest extends Request {
  isLocal?: boolean;
  device?: StoredDevice;
}

function sha256(s: string): string {
  return crypto.createHash('sha256').update(s).digest('hex');
}

function isLoopback(addr: string | undefined): boolean {
  if (!addr) return false;
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1' || addr.startsWith('127.');
}

const PAIR_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function genPairCode(): string {
  let s = '';
  const bytes = crypto.randomBytes(6);
  for (let i = 0; i < 6; i++) s += PAIR_ALPHABET[bytes[i] % PAIR_ALPHABET.length];
  return s;
}

function scoreIp(ip: string, adapter: string): number {
  let score = 0;
  if (ip.startsWith('192.168.')) score += 30;
  else if (ip.startsWith('10.')) score += 22;
  else if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) score += 22;
  else score += 5;
  if (/(loopback|virtual|vmware|vbox|virtualbox|docker|wsl|hyper-v|vethernet|tailscale|zerotier|clash|mihomo|sing-box|tun\d|tap\d)/i.test(adapter)) score -= 50;
  if (/(wi-?fi|wlan|wireless|无线|以太网|ethernet|eth\d|en\d)/i.test(adapter)) score += 8;
  return score;
}

function lanUrls(port: number): NetworkUrl[] {
  const candidates: (NetworkUrl & { score: number })[] = [];
  const ifaces = os.networkInterfaces();
  for (const [adapter, addrs] of Object.entries(ifaces)) {
    for (const a of addrs || []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      if (a.address.startsWith('169.254.')) continue;
      candidates.push({
        ip: a.address,
        adapter,
        url: `http://${a.address}:${port}/`,
        recommended: false,
        score: scoreIp(a.address, adapter),
      });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  return candidates.map((c, i) => ({ ip: c.ip, adapter: c.adapter, url: c.url, recommended: i === 0 }));
}

function deviceNameFromUA(ua: string, ip: string): string {
  let name = '移动设备';
  if (/iPhone/i.test(ua)) name = 'iPhone';
  else if (/iPad/i.test(ua)) name = 'iPad';
  else if (/Android/i.test(ua)) name = 'Android 手机';
  else if (/Macintosh/i.test(ua)) name = 'Mac';
  else if (/Windows/i.test(ua)) name = 'Windows 设备';
  if (/MicroMessenger/i.test(ua)) name += '（微信）';
  const tail = ip.split('.').pop() || '';
  return tail ? `${name} · ${tail}` : name;
}

export async function startServer(opts: ServerOptions): Promise<StartedServer> {
  const store = new Store(opts.dataDir);
  const app = express();
  app.disable('x-powered-by');

  // 局域网移动端可能从任意源访问（连接中心探测多台主机 / 独立手机端页面），
  // 鉴权仍依赖 X-Device-Token；仅放行 API 所需的头与方法。
  app.use('/api', (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Device-Token, X-Filename, X-Engine');
    res.setHeader('Access-Control-Max-Age', '600');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  let pairingCode = genPairCode();
  let actualPort = opts.port ?? DEFAULT_SERVER_PORT;
  const sseClients = new Set<{ res: Response }>();
  const pairAttempts = new Map<string, { count: number; resetAt: number }>();

  app.use((req, res, next) => {
    if (req.path === '/api/parse') return next();
    express.json({ limit: '50mb' })(req, res, next);
  });

  const auth = (req: Request, res: Response, next: NextFunction) => {
    const r = req as unknown as AuthedRequest;
    if (isLoopback(req.socket.remoteAddress)) {
      r.isLocal = true;
      return next();
    }
    const token = String(req.headers['x-device-token'] || req.query.token || '');
    if (token) {
      const dev = store.findDeviceByTokenHash(sha256(token));
      if (dev) {
        r.isLocal = false;
        r.device = dev;
        store.touchDevice(dev.id);
        return next();
      }
    }
    res.status(401).json({ error: 'unauthorized', message: '未配对或授权已失效，请重新扫码/输入配对码' });
  };
  const localOnly = (req: Request, res: Response, next: NextFunction) => {
    if ((req as unknown as AuthedRequest).isLocal) return next();
    res.status(403).json({ error: 'forbidden', message: '该操作仅限电脑端本机执行' });
  };

  const publicSettings = (): PublicSettings => {
    const s = store.data.settings;
    return {
      serverName: s.serverName,
      dailyGoal: s.dailyGoal || 20,
      ai: { enabled: s.ai.enabled, baseUrl: s.ai.baseUrl, model: s.ai.model, hasKey: !!s.ai.apiKey },
    };
  };

  /* ---------- public endpoints ---------- */

  app.get('/api/me', (req, res) => {
    const local = isLoopback(req.socket.remoteAddress);
    let device: StoredDevice | undefined;
    if (!local) {
      const token = String(req.headers['x-device-token'] || req.query.token || '');
      if (token) device = store.findDeviceByTokenHash(sha256(token));
    }
    res.json({
      isLocal: local,
      deviceId: device?.id,
      deviceName: device?.name,
      serverName: store.data.settings.serverName,
      version: APP_VERSION,
      port: actualPort,
    });
  });

  app.post('/api/pair', (req, res) => {
    const ip = String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
    const now = Date.now();
    const rec = pairAttempts.get(ip);
    if (rec && now < rec.resetAt && rec.count >= 8) {
      return res.status(429).json({ error: 'too_many_attempts', message: '尝试次数过多，请稍后再试' });
    }
    if (!rec || now >= rec.resetAt) pairAttempts.set(ip, { count: 0, resetAt: now + 60000 });
    const code = String(req.body?.code || '')
      .toUpperCase()
      .replace(/[\s-]/g, '');
    if (!code || code !== pairingCode) {
      const cur = pairAttempts.get(ip)!;
      cur.count += 1;
      return res.status(401).json({ error: 'invalid_code', message: '配对码不正确，请查看电脑端显示的最新配对码' });
    }
    pairAttempts.delete(ip);
    const token = crypto.randomBytes(24).toString('hex');
    const deviceId = `dev_${crypto.randomBytes(4).toString('hex')}`;
    const ua = String(req.headers['user-agent'] || '');
    const name = String(req.body?.name || '').trim().slice(0, 24) || deviceNameFromUA(ua, ip);
    store.addDevice({
      id: deviceId,
      name,
      ip,
      token,
      tokenHash: sha256(token),
      createdAt: now,
      lastSeenAt: now,
    });
    res.json({ token, deviceId, deviceName: name });
  });

  app.use('/api', auth);

  /* ---------- network / pairing / devices (local) ---------- */

  app.get('/api/network', localOnly, (_req, res) => {
    const info: NetworkInfo = { port: actualPort, urls: lanUrls(actualPort), pairingCode };
    res.json(info);
  });

  app.post('/api/pairing/refresh', localOnly, (_req, res) => {
    pairingCode = genPairCode();
    res.json({ pairingCode });
  });

  app.get('/api/devices', localOnly, (_req, res) => {
    res.json({ devices: store.listDevices() });
  });

  app.delete('/api/devices/:id', localOnly, (req, res) => {
    const ok = store.removeDevice(req.params.id);
    if (!ok) return res.status(404).json({ error: 'not_found' });
    res.json({ ok: true });
  });

  /* ---------- banks ---------- */

  app.get('/api/banks', (_req, res) => {
    res.json({ banks: store.listBankMetas() });
  });

  app.post('/api/banks', (req, res) => {
    const { name, questions, source } = req.body || {};
    const bank = store.createBank({ name, questions, source });
    res.status(201).json(bank);
  });

  // 一键导入好友分享的题库包（单题库，不含做题记录；重名自动追加「（导入）」）
  app.post('/api/banks/import', (req, res) => {
    const parsed = parseBankSharePackage(req.body);
    if (!parsed.ok) return res.status(400).json({ error: 'invalid_package', message: parsed.error });
    const name = uniqueBankName(
      parsed.name,
      store.listBankMetas().map((b) => b.name)
    );
    const bank = store.createBank({ name, source: parsed.source, questions: parsed.questions });
    if (!bank.questions.length) {
      store.deleteBank(bank.id);
      return res.status(400).json({ error: 'no_valid_questions', message: '分享文件中没有可导入的有效题目' });
    }
    res.status(201).json({ bank });
  });

  // 一键分享：导出单题库分享包（只含题库名称、出处与题目，不含任何做题记录/设备信息）
  app.get('/api/banks/:id/share', (req, res) => {
    const bank = store.getBank(req.params.id);
    if (!bank) return res.status(404).json({ error: 'not_found', message: '题库不存在' });
    res.json(buildBankSharePackage(bank));
  });

  app.get('/api/banks/:id', (req, res) => {
    const bank = store.getBank(req.params.id);
    if (!bank) return res.status(404).json({ error: 'not_found', message: '题库不存在' });
    res.json(bank);
  });

  app.put('/api/banks/:id', localOnly, (req, res) => {
    const { name, questions, source } = req.body || {};
    const bank = store.updateBank(req.params.id, { name, questions, source });
    if (!bank) return res.status(404).json({ error: 'not_found', message: '题库不存在' });
    res.json(bank);
  });

  app.delete('/api/banks/:id', localOnly, (req, res) => {
    const r = store.deleteBank(req.params.id);
    if (!r.ok) return res.status(400).json({ error: 'forbidden', message: r.error });
    res.json({ ok: true });
  });

  app.post('/api/banks/:id/questions', (req, res) => {
    const bank = store.appendQuestions(req.params.id, req.body?.questions);
    if (!bank) return res.status(404).json({ error: 'not_found', message: '题库不存在' });
    res.json(bank);
  });

  /* ---------- progress ---------- */

  app.get('/api/progress/:bankId', (req, res) => {
    if (!store.getBank(req.params.bankId)) return res.status(404).json({ error: 'not_found' });
    res.json(store.getProgress(req.params.bankId));
  });

  app.post('/api/progress/:bankId/answers', (req, res) => {
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    const r = store.submitAnswers(req.params.bankId, items);
    if (!r) return res.status(404).json({ error: 'not_found', message: '题库不存在' });
    res.json(r);
  });

  app.post('/api/progress/:bankId/fav', (req, res) => {
    const favIds = store.toggleFav(req.params.bankId, String(req.body?.questionId || ''));
    if (!favIds) return res.status(404).json({ error: 'not_found', message: '题目或题库不存在' });
    res.json({ favIds });
  });

  app.post('/api/progress/:bankId/pos', (req, res) => {
    const ok = store.setLastPos(req.params.bankId, req.body || {});
    if (!ok) return res.status(404).json({ error: 'not_found' });
    res.json({ ok: true });
  });

  app.delete('/api/progress/:bankId', localOnly, (req, res) => {
    const ok = store.clearProgress(req.params.bankId);
    if (!ok) return res.status(404).json({ error: 'not_found' });
    res.json({ ok: true });
  });

  app.post('/api/progress/:bankId/reset', (req, res) => {
    const scope = req.body?.scope === 'wrong' ? 'wrong' : 'all';
    const r = store.resetProgress(req.params.bankId, scope);
    if (!r) return res.status(404).json({ error: 'not_found', message: '题库不存在' });
    res.json({ ok: true, scope, removed: r.removed });
  });

  app.post('/api/progress/:bankId/wrong-mark', (req, res) => {
    const raw = req.body?.mark;
    const mark = raw === 'in' || raw === 'out' ? (raw as 'in' | 'out') : null;
    const r = store.setWrongMark(req.params.bankId, String(req.body?.questionId || ''), mark);
    if (r === 'not_found') return res.status(404).json({ error: 'not_found', message: '题目或题库不存在' });
    if (r === 'no_record') return res.status(400).json({ error: 'no_record', message: '该题还没有作答记录，无法移入/移出错题本' });
    res.json({ ok: true, mark });
  });

  /* ---------- parsing ---------- */

  app.post('/api/parse', express.raw({ type: () => true, limit: '100mb' }), async (req, res) => {
    try {
      let fileName = 'upload.txt';
      try {
        fileName = decodeURIComponent(String(req.headers['x-filename'] || 'upload.txt'));
      } catch {
        /* keep default */
      }
      const engine = String(req.headers['x-engine'] || 'local') === 'ai' ? 'ai' : 'local';
      const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (!buf.length) return res.status(400).json({ error: '文件内容为空' });
      const result = await parseUploadedFile(fileName, buf, engine, store.data.settings.ai);
      res.json(result);
    } catch (e) {
      res.status(400).json({ error: e instanceof Error ? e.message : String(e) });
    }
  });

  app.post('/api/parse-text', async (req, res) => {
    try {
      const text = String(req.body?.text || '');
      if (!text.trim()) return res.status(400).json({ error: '文本内容为空' });
      const engine = String(req.body?.engine || 'local') === 'ai' ? 'ai' : 'local';
      const fileName = String(req.body?.fileName || '粘贴文本');
      const result = await parseTextContent(text, fileName, engine, store.data.settings.ai);
      res.json(result);
    } catch (e) {
      res.status(400).json({ error: e instanceof Error ? e.message : String(e) });
    }
  });

  /* ---------- settings / AI ---------- */

  app.get('/api/settings', (_req, res) => {
    res.json(publicSettings());
  });

  app.put('/api/settings', localOnly, (req, res) => {
    const body = req.body || {};
    store.updateSettings({ serverName: body.serverName, dailyGoal: body.dailyGoal, ai: body.ai });
    res.json(publicSettings());
  });

  app.get('/api/today', (_req, res) => {
    res.json(store.todayStats());
  });

  app.post('/api/ai/test', localOnly, async (req, res) => {
    const body = req.body || {};
    const stored = store.data.settings.ai;
    const cfg = {
      enabled: true,
      baseUrl: String(body.baseUrl || stored.baseUrl),
      apiKey: String(body.apiKey || stored.apiKey),
      model: String(body.model || stored.model),
    };
    const r = await aiTestConnection(cfg);
    res.json(r);
  });

  app.post('/api/ai/models', localOnly, async (req, res) => {
    const body = req.body || {};
    const stored = store.data.settings.ai;
    const r = await aiListModels({
      baseUrl: String(body.baseUrl || stored.baseUrl),
      apiKey: String(body.apiKey || stored.apiKey),
    });
    res.json(r);
  });

  /* ---------- backup ---------- */

  app.get('/api/export/backup', localOnly, (_req, res) => {
    const d = new Date();
    const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    res.setHeader('Content-Disposition', `attachment; filename="quizdeck-backup-${stamp}.json"`);
    res.json(store.exportBackup());
  });

  app.post('/api/import/backup', localOnly, (req, res) => {
    const r = store.importBackup(req.body);
    if (!r.ok) return res.status(400).json({ error: 'invalid_backup', message: r.error });
    res.json({ ok: true });
  });

  app.post('/api/restore-builtin', localOnly, (_req, res) => {
    const bank = store.restoreBuiltin();
    res.json({ ok: true, id: bank.id, questionCount: bank.questions.length });
  });

  /* ---------- 前端热更新包（Android 壳从电脑主机同步最新 Web 资源） ---------- */

  interface RendererBundle {
    version: string;
    bundleId: string;
    checksum: string;
    size: number;
    minShell: string;
    zip: Buffer;
  }
  const bundleDir = opts.rendererDir;
  let bundleCache: Promise<RendererBundle> | null = null;

  const listBundleFiles = (root: string): string[] => {
    const out: string[] = [];
    const walk = (dir: string, rel: string) => {
      const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
      for (const ent of entries) {
        const full = path.join(dir, ent.name);
        const r = rel ? `${rel}/${ent.name}` : ent.name;
        if (ent.isDirectory()) walk(full, r);
        else if (ent.isFile()) out.push(r);
      }
    };
    walk(root, '');
    return out;
  };

  const getRendererBundle = (): Promise<RendererBundle> => {
    if (!bundleCache) {
      bundleCache = (async () => {
        if (!bundleDir || !fs.existsSync(path.join(bundleDir, 'index.html'))) {
          throw new Error('renderer_missing');
        }
        const zip = new JSZip();
        for (const rel of listBundleFiles(bundleDir)) {
          zip.file(rel, fs.readFileSync(path.join(bundleDir, rel)));
        }
        const buf = await zip.generateAsync({
          type: 'nodebuffer',
          compression: 'DEFLATE',
          compressionOptions: { level: 6 },
        });
        const checksum = crypto.createHash('sha256').update(buf).digest('hex');
        return {
          version: APP_VERSION,
          bundleId: `${APP_VERSION}-${checksum.slice(0, 10)}`,
          checksum,
          size: buf.length,
          minShell: LIVE_UPDATE_MIN_SHELL,
          zip: buf,
        };
      })();
      bundleCache.catch(() => {
        bundleCache = null;
      });
    }
    return bundleCache;
  };

  app.get('/api/app/bundle', async (_req, res) => {
    try {
      const b = await getRendererBundle();
      res.setHeader('Cache-Control', 'no-store');
      res.json({ version: b.version, bundleId: b.bundleId, checksum: b.checksum, size: b.size, minShell: b.minShell });
    } catch {
      res.status(503).json({ error: 'bundle_unavailable', message: '主机未找到前端构建产物，无法提供界面热更新' });
    }
  });

  app.get('/api/app/bundle.zip', async (_req, res) => {
    try {
      const b = await getRendererBundle();
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Length', String(b.zip.length));
      res.setHeader('Content-Disposition', `attachment; filename="quizdeck-bundle-${b.bundleId}.zip"`);
      res.setHeader('Cache-Control', 'no-store');
      res.end(b.zip);
    } catch {
      res.status(503).json({ error: 'bundle_unavailable', message: '主机未找到前端构建产物，无法提供界面热更新' });
    }
  });

  /* ---------- Android 安装包（App 内自更新：手机从电脑主机下载同版本 APK） ---------- */

  const apkFile = opts.apkPath || '';
  const apkExists = () => !!apkFile && fs.existsSync(apkFile);
  let apkInfoCache: { key: string; sha256: string; size: number; versionName: string } | null = null;

  const getApkInfo = async (): Promise<{ available: boolean; version: string; size?: number; sha256?: string; filename?: string }> => {
    if (!apkExists()) return { available: false, version: APP_VERSION };
    try {
      const st = fs.statSync(apkFile);
      const key = `${st.size}:${st.mtimeMs}`;
      if (!apkInfoCache || apkInfoCache.key !== key) {
        const hash = crypto.createHash('sha256');
        hash.update(fs.readFileSync(apkFile));
        // 安装包版本以 APK 内 AndroidManifest 的实际 versionName 为准；纯前端更新不重打 APK 时不会误报新版本
        const meta = await readApkMeta(apkFile);
        apkInfoCache = { key, sha256: hash.digest('hex'), size: st.size, versionName: meta?.versionName || APP_VERSION };
      }
      const version = apkInfoCache.versionName;
      return {
        available: true,
        version,
        size: apkInfoCache.size,
        sha256: apkInfoCache.sha256,
        filename: `QuizDeck-Android-v${version}.apk`,
      };
    } catch {
      return { available: false, version: APP_VERSION };
    }
  };

  app.get('/api/app/apk/info', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(await getApkInfo());
  });

  app.get('/api/app/apk', async (_req, res) => {
    if (!apkExists()) {
      res.status(404).json({ error: 'apk_unavailable', message: '电脑主机未内置安卓安装包，请从 GitHub Release 手动下载新版 APK' });
      return;
    }
    try {
      const info = await getApkInfo();
      const st = fs.statSync(apkFile);
      res.setHeader('Content-Type', 'application/vnd.android.package-archive');
      res.setHeader('Content-Length', String(st.size));
      res.setHeader('Content-Disposition', `attachment; filename="QuizDeck-Android-v${info.version}.apk"`);
      res.setHeader('Cache-Control', 'no-store');
      const stream = fs.createReadStream(apkFile);
      stream.on('error', () => {
        if (!res.headersSent) res.status(500).json({ error: 'apk_read_failed' });
        else res.end();
      });
      stream.pipe(res);
    } catch {
      res.status(500).json({ error: 'apk_read_failed' });
    }
  });

  /* ---------- SSE ---------- */

  app.get('/api/events', (req, res) => {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write('retry: 3000\n\n');
    res.write('event: hello\ndata: {}\n\n');
    const client = { res };
    sseClients.add(client);
    const hb = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        /* ignore */
      }
    }, 25000);
    req.on('close', () => {
      clearInterval(hb);
      sseClients.delete(client);
    });
  });

  store.onEvent((evt) => {
    const payload = `event: ${evt.type}\ndata: ${JSON.stringify({ bankId: evt.bankId ?? null })}\n\n`;
    for (const c of sseClients) {
      try {
        c.res.write(payload);
      } catch {
        /* ignore */
      }
    }
  });

  /* ---------- static renderer ---------- */

  const rendererDir = opts.rendererDir;
  if (rendererDir && fs.existsSync(path.join(rendererDir, 'index.html'))) {
    app.use(express.static(rendererDir, { index: 'index.html' }));
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/')) return next();
      res.sendFile(path.join(rendererDir, 'index.html'));
    });
  } else {
    app.get('/', (_req, res) => {
      res.type('html').send('<meta charset="utf-8"><h3>QuizDeck 刷题舱 服务运行中</h3><p>未找到前端构建产物（dist/renderer）。</p>');
    });
  }

  app.use((req, res) => {
    if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'not_found' });
    res.status(404).send('Not Found');
  });

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const message = err instanceof Error ? err.message : String(err);
    if (!res.headersSent) res.status(500).json({ error: 'server_error', message });
  });

  /* ---------- listen ---------- */

  const host = opts.host || '0.0.0.0';
  const basePort = opts.port ?? DEFAULT_SERVER_PORT;
  let server: http.Server | null = null;
  for (let i = 0; i < 21; i++) {
    const tryPort = i < 20 ? basePort + i : 0;
    try {
      server = await new Promise<http.Server>((resolve, reject) => {
        const s = http.createServer(app);
        s.once('error', reject);
        s.listen(tryPort, host, () => {
          s.removeListener('error', reject);
          resolve(s);
        });
      });
      actualPort = (server.address() as AddressInfo).port;
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException)?.code !== 'EADDRINUSE') throw e;
    }
  }
  if (!server) throw new Error('无法找到可用端口');

  const finalServer = server;
  return {
    port: actualPort,
    store,
    app,
    server: finalServer,
    close: () =>
      new Promise<void>((resolve) => {
        for (const c of sseClients) {
          try {
            c.res.end();
          } catch {
            /* ignore */
          }
        }
        sseClients.clear();
        let done = false;
        const finish = () => {
          if (!done) {
            done = true;
            resolve();
          }
        };
        finalServer.close(() => finish());
        setTimeout(finish, 1500);
      }),
  };
}
