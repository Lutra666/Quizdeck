import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  KeyRound,
  Wifi,
  ArrowRight,
  AlertCircle,
  Monitor,
  RefreshCw,
  Trash2,
  Link2,
  Plus,
  Smartphone,
  ScanLine,
  Images,
} from 'lucide-react';
import { useApp } from '@/store';
import { loadHosts, normalizeHostInput, parseDirectLink, probeHost, removeHost, saveHost } from '@/lib/hosts';
import type { HostStatus, SavedHost } from '@/lib/hosts';
import { isNativeApp } from '@/lib/platform';
import { isQrGalleryAvailable, isQrScannerAvailable, parseScannedQr, pickQrFromGallery, scanQrCode } from '@/lib/scan';
import { ensureLocalNetworkPermission } from '@/lib/localNetwork';
import { formatRelative } from '@/lib/format';
import { Spinner, cx } from '@/components/ui';

const LAST_HOST_KEY = 'quizdeck_last_host_v1';

function loadLastHost(): string {
  try {
    return localStorage.getItem(LAST_HOST_KEY) || '';
  } catch {
    return '';
  }
}

/** 移动端连接中心：保存已配对的主机 → 显示在线状态 → 一键连接（无需再次扫码）
 *  - 浏览器访问：连接中心由当前电脑主机托管，其他主机通过直达链接页面跳转
 *  - APK 内置前端（isNativeApp）：前端在本地，所有主机都通过 API 直连，首次需填写电脑地址 + 配对码或粘贴直达链接 */
export function PairScreen() {
  const { pairWithCode, pairWithHost, pairError, me, connectSavedHost, toast } = useApp();
  const isNative = isNativeApp();
  const [code, setCode] = useState('');
  const [address, setAddress] = useState(() => loadLastHost());
  const [busy, setBusy] = useState(false);
  const [hosts, setHosts] = useState<SavedHost[]>(() => loadHosts());
  const [status, setStatus] = useState<Record<string, HostStatus>>({});
  const [names, setNames] = useState<Record<string, string>>({});
  const [checking, setChecking] = useState(false);
  const [connectingUrl, setConnectingUrl] = useState('');
  const [linkInput, setLinkInput] = useState('');
  const [addingLink, setAddingLink] = useState(false);
  const [scanAvailable] = useState(() => isQrScannerAvailable());
  const [galleryAvailable] = useState(() => isQrGalleryAvailable());
  const [netPermNeeded, setNetPermNeeded] = useState(false);
  // 首次进入连接中心自动弹系统授权框；若启动时已因未授权被退回（pairError 带提示），改为只检查、由按钮触发
  const startPermRef = useRef(!(pairError || '').includes('本地网络'));
  const [scanning, setScanning] = useState(false);
  const [picking, setPicking] = useState(false);

  const currentOrigin = isNative ? '' : window.location.origin;

  const checkAll = useCallback(async (list: SavedHost[]) => {
    if (!list.length) {
      setStatus({});
      return;
    }
    setChecking(true);
    setStatus((prev) => {
      const next = { ...prev };
      for (const h of list) next[h.url] = 'checking';
      return next;
    });
    const results = await Promise.all(list.map(async (h) => ({ h, r: await probeHost(h) })));
    const st: Record<string, HostStatus> = {};
    const nm: Record<string, string> = {};
    for (const { h, r } of results) {
      st[h.url] = r.status;
      if (r.serverName) nm[h.url] = r.serverName;
      if (r.status === 'online' && r.serverName && r.serverName !== h.name) {
        saveHost({ ...h, name: r.serverName });
      }
    }
    setStatus(st);
    setNames((prev) => ({ ...prev, ...nm }));
    setChecking(false);
  }, []);

  useEffect(() => {
    void checkAll(loadHosts());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!isNative) return;
    let cancelled = false;
    void ensureLocalNetworkPermission({ request: startPermRef.current }).then((ok) => {
      if (!cancelled) setNetPermNeeded(!ok);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isNative]);

  const refreshHosts = () => {
    const list = loadHosts();
    setHosts(list);
    void checkAll(list);
  };

  const submitCode = async () => {
    const c = code.trim().toUpperCase();
    if (c.length < 6 || busy) return;
    if (isNative && !normalizeHostInput(address)) {
      toast('请先填写正确的电脑地址，例如 192.168.1.5:47800（见电脑端「设置 → 局域网连接」）', 'error');
      return;
    }
    if (isNative && !(await ensureNet())) return;
    setBusy(true);
    const ok = isNative ? await pairWithHost(address, c) : await pairWithCode(c);
    setBusy(false);
    if (ok) {
      if (isNative) {
        try {
          localStorage.setItem(LAST_HOST_KEY, normalizeHostInput(address));
        } catch {
          /* ignore */
        }
      }
      const list = loadHosts();
      setHosts(list);
      void checkAll(list);
    }
  };

  /** 连接前确保已获得「本地网络」权限（Android 17 起必需；低版本/浏览器直接返回 true） */
  const ensureNet = async (): Promise<boolean> => {
    if (!isNative) return true;
    const ok = await ensureLocalNetworkPermission({ request: true });
    setNetPermNeeded(!ok);
    if (!ok) toast('需要「本地网络 / 附近设备」权限才能连接电脑端，请在系统弹窗中允许（或到系统设置授予）', 'error');
    return ok;
  };

  const requestNetPerm = async () => {
    const ok = await ensureLocalNetworkPermission({ request: true });
    setNetPermNeeded(!ok);
    if (ok) toast('已获得本地网络权限，可以连接电脑了', 'ok');
    else toast('未获得「本地网络 / 附近设备」权限：请在系统设置 → 应用 → 刷题舱 → 权限中允许后重试', 'error');
  };

  /** 处理扫到的二维码文本：配对码 / 直达链接 / 纯地址 三种情况 */
  const applyScannedText = async (raw: string) => {
    const parsed = parseScannedQr(raw);
    if (parsed.kind === 'invalid') {
      toast('未识别到 QuizDeck 连接二维码，请选择电脑端「设置 → 局域网连接」页面的二维码', 'error');
      return;
    }
    if (parsed.kind === 'address') {
      setAddress(parsed.url);
      toast('已识别电脑地址，请输入电脑端显示的 6 位配对码（或在电脑端刷新二维码后重扫）', 'info');
      return;
    }
    if (parsed.kind === 'pair') {
      if (!(await ensureNet())) return;
      setAddress(parsed.url);
      setCode(parsed.code);
      setBusy(true);
      const ok = await pairWithHost(parsed.url, parsed.code);
      setBusy(false);
      if (ok) {
        try {
          localStorage.setItem(LAST_HOST_KEY, normalizeHostInput(parsed.url));
        } catch {
          /* ignore */
        }
        const list = loadHosts();
        setHosts(list);
        void checkAll(list);
      } else {
        toast('已识别二维码，但配对失败：配对码可能已过期，请在电脑端刷新二维码后重试', 'error');
      }
      return;
    }
    // 直达链接二维码（?token=…）：保存并直连
    if (!(await ensureNet())) return;
    setBusy(true);
    try {
      const probe = await probeHost({ url: parsed.url, token: parsed.token, name: parsed.url });
      const name = probe.serverName || parsed.url.replace(/^https?:\/\//, '');
      const saved: SavedHost = { url: parsed.url, name, token: parsed.token, lastConnectedAt: Date.now() };
      saveHost(saved);
      const list = loadHosts();
      setHosts(list);
      const ok = await connectSavedHost(saved);
      if (!ok) toast('已识别直达链接，但连接失败（请确认电脑端已开机并在同一局域网）', 'error');
      void checkAll(list);
    } finally {
      setBusy(false);
    }
  };

  /** 相机扫码：扫电脑端「设置 → 局域网连接」二维码（?pair=配对码）或直达链接二维码（?token=） */
  const handleScanConnect = async () => {
    if (scanning || picking || busy) return;
    setScanning(true);
    try {
      const res = await scanQrCode();
      if (res.status === 'cancelled') return;
      if (res.status !== 'ok' || !res.text) {
        toast(res.message || '扫码失败，请重试', 'error');
        return;
      }
      await applyScannedText(res.text);
    } finally {
      setScanning(false);
    }
  };

  /** 相册选码：从本地相册/文件选择二维码图片，离线识别后走同样的配对/直连流程 */
  const handlePickGallery = async () => {
    if (scanning || picking || busy) return;
    setPicking(true);
    try {
      const res = await pickQrFromGallery();
      if (res.status === 'cancelled') return;
      if (res.status !== 'ok' || !res.text) {
        toast(res.message || '未在图片中识别到二维码，请换一张更清晰的图片', 'error');
        return;
      }
      await applyScannedText(res.text);
    } finally {
      setPicking(false);
    }
  };

  const handleConnect = async (h: SavedHost) => {
    if (isNative) {
      if (!(await ensureNet())) return;
      setConnectingUrl(h.url);
      await connectSavedHost(h);
      setConnectingUrl('');
    } else if (h.url === currentOrigin) {
      setConnectingUrl(h.url);
      await connectSavedHost(h);
      setConnectingUrl('');
    } else {
      // 另一台电脑：用保存的凭据走直达链接登录（也会被那台电脑记住）
      window.location.href = `${h.url}/?token=${encodeURIComponent(h.token)}`;
    }
  };

  const handleRemove = (h: SavedHost) => {
    const list = removeHost(h.url);
    setHosts(list);
    setStatus((prev) => {
      const n = { ...prev };
      delete n[h.url];
      return n;
    });
    toast('已从本机列表移除该设备（不影响电脑端授权）', 'info');
  };

  const handleAddLink = async () => {
    const parsed = parseDirectLink(linkInput);
    if (!parsed) {
      toast('未识别到有效链接，请粘贴电脑端复制的「直达链接」（包含 ?token=…）', 'error');
      return;
    }
    setAddingLink(true);
    try {
      const probe = await probeHost({ url: parsed.url, token: parsed.token, name: parsed.url });
      const name = probe.serverName || parsed.url.replace(/^https?:\/\//, '');
      const list = saveHost({
        url: parsed.url,
        name,
        token: parsed.token,
        lastConnectedAt: probe.status === 'online' ? Date.now() : undefined,
      });
      setHosts(list);
      setLinkInput('');
      if (probe.status === 'invalid') toast('已添加，但该链接已失效（设备可能已被电脑端移除）', 'error');
      else if (probe.status === 'online') toast(`已添加并检测到主机在线：${name}`, 'ok');
      else toast('已保存设备，但当前未检测到在线（请确认电脑端已开机并在同一局域网）', 'info');
      void checkAll(list);
    } finally {
      setAddingLink(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-4 screen-safe-y">
      <div className="w-full max-w-sm">
        <div className="flex flex-col items-center text-center mb-6 animate-rise">
          <div className="seal w-14 h-14 text-2xl mb-3">题</div>
          <h1 className="font-display text-3xl font-extrabold tracking-tight">刷题舱</h1>
          <p className="text-[11px] text-muted mt-1.5 tracking-[0.18em] uppercase">QuizDeck · 移动端连接中心</p>
          <div className="flex items-center gap-1.5 mt-4">
            <span className="h-1.5 w-9 rounded-full bg-seal" />
            <span className="h-1.5 w-5 rounded-full bg-primary" />
            <span className="h-1.5 w-2.5 rounded-full bg-warn" />
          </div>
        </div>

        {netPermNeeded && (
          <div className="rounded-xl border border-warn/40 bg-warnsoft text-warnink px-3.5 py-3 text-xs leading-relaxed mb-3.5 space-y-2 animate-pop">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Android 17 起访问局域网需要「本地网络 / 附近设备」权限，未授权时无法连接电脑端。请点下方按钮并在系统弹窗中允许。
              </span>
            </div>
            <button className="btn btn-sm" onClick={() => void requestNetPerm()}>
              授权本地网络
            </button>
          </div>
        )}

        {/* 已保存的设备 */}
        <div className="card p-4 space-y-2.5 mb-3.5 animate-rise delay-1">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-semibold text-muted flex items-center gap-1.5">
              <Monitor className="w-3.5 h-3.5 text-primary" /> 已保存的设备（{hosts.length}）
            </div>
            <button className="btn btn-ghost btn-sm !py-1 text-muted" onClick={refreshHosts} disabled={checking}>
              {checking ? <Spinner className="w-3.5 h-3.5" /> : <RefreshCw className="w-3.5 h-3.5" />} 刷新状态
            </button>
          </div>
          {hosts.length === 0 ? (
            <div className="text-[11px] text-muted leading-relaxed rounded-lg bg-surface2 border border-line px-3 py-2.5">
              还没有保存的设备。首次使用请在下方
              {isNative
                ? scanAvailable || galleryAvailable
                  ? '点「扫码连接电脑」扫描电脑端二维码（或「相册选码」选择二维码图片），也可手动填写电脑地址与 6 位配对码'
                  : '填写电脑地址与 6 位配对码'
                : '输入电脑端显示的 6 位配对码'}
              完成配对；配对成功后会自动记住这台电脑，
              下次打开直接点「一键连接」即可，无需再扫码。
            </div>
          ) : (
            <div className="space-y-2">
              {hosts.map((h) => {
                const st: HostStatus = status[h.url] || 'checking';
                const isCurrent = !!currentOrigin && h.url === currentOrigin;
                const displayName = names[h.url] || h.name || h.url;
                return (
                  <div key={h.url} className="rounded-xl border border-line px-3 py-2.5">
                    <div className="flex items-start gap-2">
                      <Smartphone className="w-4 h-4 text-muted shrink-0 mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-sm font-semibold truncate">{displayName}</span>
                          <span
                            className={cx(
                              'chip',
                              st === 'online' && 'bg-oksoft text-okink',
                              st === 'offline' && 'bg-surface2 text-muted',
                              st === 'invalid' && 'bg-badsoft text-badink',
                              st === 'checking' && 'bg-surface2 text-muted'
                            )}
                          >
                            {st === 'online' && <span className="w-1.5 h-1.5 rounded-full bg-ok dot-live" />}
                            {st === 'online' ? '在线' : st === 'offline' ? '离线' : st === 'invalid' ? '配对已失效' : '检测中…'}
                          </span>
                          {isCurrent && <span className="chip bg-primarysoft text-primaryink">当前页面</span>}
                        </div>
                        <div className="text-[11px] text-muted font-mono truncate mt-0.5">{h.url}</div>
                        {h.lastConnectedAt && (
                          <div className="text-[10px] text-muted mt-0.5">上次连接：{formatRelative(h.lastConnectedAt)}</div>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 mt-2 justify-end">
                      {st === 'invalid' ? (
                        <span className="text-[11px] text-badink">请在下方重新输入配对码</span>
                      ) : (
                        <button
                          className="btn btn-primary btn-sm"
                          onClick={() => void handleConnect(h)}
                          disabled={connectingUrl === h.url || st === 'checking'}
                        >
                          {connectingUrl === h.url ? <Spinner className="w-3.5 h-3.5" /> : <ArrowRight className="w-3.5 h-3.5" />} 一键连接
                        </button>
                      )}
                      <button
                        className="btn btn-ghost btn-sm !px-2 text-muted"
                        onClick={() => handleRemove(h)}
                        title="从本机列表移除（不会撤销电脑端授权）"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 首次/重新配对 */}
        <div className="card p-4 space-y-3 mb-3.5 animate-rise delay-2">
          <div className="text-xs font-semibold text-muted flex items-center gap-1.5">
            <KeyRound className="w-3.5 h-3.5 text-primary" />{' '}
            {isNative
              ? scanAvailable || galleryAvailable
                ? '添加设备：扫码或输入电脑地址与配对码'
                : '添加设备：输入电脑地址与 6 位配对码'
              : '添加设备：输入电脑端显示的 6 位配对码'}
          </div>
          {(scanAvailable || galleryAvailable) && (
            <>
              <div className="flex gap-2">
                {scanAvailable && (
                  <button
                    className={cx('btn btn-primary flex-1 !py-3', scanning && 'opacity-80')}
                    onClick={() => void handleScanConnect()}
                    disabled={scanning || picking || busy}
                  >
                    {scanning ? <Spinner className="w-4 h-4" /> : <ScanLine className="w-4 h-4" />}
                    {scanning ? '正在扫码…' : '扫码连接电脑'}
                  </button>
                )}
                {galleryAvailable && (
                  <button
                    className={cx('btn !py-3 shrink-0', !scanAvailable && 'flex-1', picking && 'opacity-80')}
                    onClick={() => void handlePickGallery()}
                    disabled={scanning || picking || busy}
                    title="从相册选择保存的二维码图片"
                  >
                    {picking ? <Spinner className="w-4 h-4" /> : <Images className="w-4 h-4" />}
                    {picking ? '识别中…' : '相册选码'}
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2 text-[11px] text-muted">
                <span className="h-px flex-1 bg-line" /> 或手动填写 <span className="h-px flex-1 bg-line" />
              </div>
            </>
          )}
          {isNative && (
            <div>
              <div className="text-[11px] text-muted mb-1">电脑地址（见电脑端「设置 → 局域网连接 → 局域网访问地址」）</div>
              <input
                className="input !py-2.5 font-mono text-sm"
                name="host-address"
                placeholder="例如 192.168.1.5:47800"
                value={address}
                inputMode="url"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                onChange={(e) => setAddress(e.target.value)}
              />
            </div>
          )}
          <input
            className="input text-center font-mono text-2xl font-bold tracking-[0.45em] uppercase !py-3 pl-[0.45em]"
            name="pair-code"
            value={code}
            maxLength={6}
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            placeholder="······"
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void submitCode();
            }}
          />
          {pairError && (
            <div className="rounded-xl border border-bad/40 bg-badsoft text-badink px-3.5 py-2.5 text-xs flex items-start gap-2 leading-relaxed">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{pairError}</span>
            </div>
          )}
          <button
            className={cx('btn btn-primary w-full', busy && 'opacity-80')}
            onClick={() => void submitCode()}
            disabled={code.length < 6 || busy || (isNative && !address.trim())}
          >
            {busy ? <Spinner className="w-4 h-4" /> : <ArrowRight className="w-4 h-4" />}
            {busy ? '正在连接…' : '配对并连接'}
          </button>
        </div>

        {/* 直达链接添加 */}
        <div className="card p-4 space-y-2.5 mb-4 animate-rise delay-3">
          <div className="text-xs font-semibold text-muted flex items-center gap-1.5">
            <Link2 className="w-3.5 h-3.5 text-primary" /> 用直达链接添加设备（可选）
          </div>
          <div className="flex gap-2">
            <input
              className="input !py-2 text-[11px] font-mono"
              name="direct-link"
              placeholder="粘贴电脑端复制的直达链接 http://…/?token=…"
              value={linkInput}
              onChange={(e) => setLinkInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleAddLink();
              }}
            />
            <button className="btn btn-sm shrink-0" onClick={() => void handleAddLink()} disabled={addingLink || !linkInput.trim()}>
              {addingLink ? <Spinner className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />} 添加
            </button>
          </div>
          <div className="text-[11px] text-muted leading-relaxed">
            电脑端「设置 → 局域网连接 → 已配对设备」可复制某台设备的直达链接，发到手机粘贴到上方即可保存；之后也能一键连接。
          </div>
        </div>

        <div className="rounded-2xl border border-line bg-surface/80 px-4 py-3.5 text-xs text-muted leading-relaxed space-y-1.5 animate-rise delay-4">
          <div className="font-semibold text-ink flex items-center gap-1.5">
            <Wifi className="w-3.5 h-3.5 text-primary" /> 如何连接（首次配对一次即可）
          </div>
          {isNative ? (
            <>
              <div>1. 在电脑上打开 QuizDeck 刷题舱（保持运行）。</div>
              <div>
                2. 电脑端进入「设置 → 局域网连接」，
                {scanAvailable || galleryAvailable
                  ? '点上方「扫码连接电脑」扫描页面上的二维码，或点「相册选码」选择保存的二维码图片（也可手动填写「局域网访问地址」与 6 位配对码）。'
                  : '查看「局域网访问地址」（例如 192.168.1.5:47800）与 6 位配对码，在上方填写。'}
              </div>
              <div>3. 手机与电脑需连接同一个 Wi-Fi / 路由器。</div>
              <div>4. 配对成功后本机会记住这台电脑：以后打开 App 直接点「一键连接」；也可在电脑端复制「直达链接」发到手机粘贴添加。</div>
            </>
          ) : (
            <>
              <div>1. 在电脑上打开 QuizDeck 刷题舱（保持运行）。</div>
              <div>2. 电脑端进入「设置 → 局域网连接」，用手机相机 / 微信扫描二维码；或输入 6 位配对码。</div>
              <div>3. 手机与电脑需连接同一个 Wi-Fi / 路由器。</div>
              <div>4. 配对成功后本机会记住这台电脑：下次直接点「一键连接」；还可用浏览器菜单「添加到主屏幕」，以后点桌面图标自动连接，无需再扫码。</div>
            </>
          )}
          {!isNative && me?.serverName && <div className="pt-1 text-ink">当前页面主机：{me.serverName}</div>}
        </div>
      </div>
    </div>
  );
}
