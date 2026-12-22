import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { Bank, BankMeta, BankProgress, MeResponse, PublicSettings } from '@shared/types';
import { gradeAnswer } from '@shared/grade';
import { applyAnswer, localDateKey, totalAttempts } from '@shared/mastery';
import { api, ApiError, apiUrl, getApiBase, getToken, setApiBase, setToken } from './api';
import { enqueueOp, flushOps, queueSize } from './lib/offline';
import type { PendingOp } from './lib/offline';
import { getPalette, migrateUiPrefs, normalizePaletteId, resolveMode } from './lib/themes';
import { normalizeHostInput, saveHost } from './lib/hosts';
import type { SavedHost } from './lib/hosts';
import { isNativeApp } from './lib/platform';
import { autoCheckLiveUpdate, markAppReady } from './lib/liveUpdate';
import { checkApkUpdate } from './lib/apkUpdate';
import { ensureLocalNetworkPermission } from './lib/localNetwork';
import { syncSystemBars } from './lib/systemBars';
import type { ThemeMode, UiPrefs } from './lib/themes';

export type ViewName = 'practice' | 'banks' | 'bank' | 'import' | 'stats' | 'settings';
export type ToastKind = 'info' | 'ok' | 'error';
export interface ToastItem {
  id: number;
  text: string;
  kind: ToastKind;
}
export interface ConfirmOpts {
  title: string;
  message?: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
}
export interface ConfirmState {
  opts: ConfirmOpts;
  resolve: (v: boolean) => void;
}

interface AppContextValue {
  isLocal: boolean;
  me: MeResponse | null;
  pairError: string | null;
  needPair: boolean;
  pairWithCode: (code: string) => Promise<boolean>;
  pairWithHost: (address: string, code: string) => Promise<boolean>;
  connectSavedHost: (host: SavedHost) => Promise<boolean>;
  disconnect: () => void;

  banks: BankMeta[];
  activeBankId: string;
  bank: Bank | null;
  progress: BankProgress | null;
  settings: PublicSettings | null;
  loadingBank: boolean;

  view: ViewName;
  viewParam: string | null;
  navigate: (view: ViewName, param?: string | null) => void;

  setActiveBank: (id: string) => void;
  refreshBanks: () => Promise<void>;
  reloadActive: () => Promise<void>;
  refreshProgress: (bankId?: string) => Promise<void>;
  refreshSettings: () => Promise<void>;

  submitAnswers: (items: { questionId: string; answer: unknown; selfCorrect?: boolean }[]) => Promise<{ questionId: string; correct: boolean }[]>;
  toggleFav: (questionId: string) => Promise<void>;
  setWrongMark: (questionId: string, mark: 'in' | 'out' | null) => Promise<void>;

  palette: string;
  setPalette: (id: string) => void;
  mode: ThemeMode;
  setMode: (m: ThemeMode) => void;
  resolvedMode: 'light' | 'dark';
  fontScale: 0 | 1 | 2;
  setFontScale: (n: 0 | 1 | 2) => void;
  autoNext: boolean;
  setAutoNext: (v: boolean) => void;
  /** 当前进行中的刷题会话（模拟考试/智能复习/错题速记）说明，用于切题库前确认 */
  sessionBusyLabel: string | null;
  setSessionBusyLabel: (v: string | null) => void;

  toasts: ToastItem[];
  toast: (text: string, kind?: ToastKind) => void;
  dismissToast: (id: number) => void;
  confirmState: ConfirmState | null;
  confirm: (opts: ConfirmOpts) => Promise<boolean>;
  closeConfirm: (v: boolean) => void;

  pendingCount: number;
  flushPending: () => Promise<void>;
  sseConnected: boolean;
  booted: boolean;
  bootError: string | null;
}

const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}

const ACTIVE_BANK_KEY = 'quizdeck_active_bank_v1';
const UI_KEY = 'quizdeck_ui_v1';

function loadUi(): UiPrefs {
  try {
    const raw = localStorage.getItem(UI_KEY);
    if (raw) return migrateUiPrefs(JSON.parse(raw));
  } catch {
    /* ignore */
  }
  return migrateUiPrefs(null);
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const initialUi = loadUi();
  const [booted, setBooted] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);
  const [me, setMe] = useState<MeResponse | null>(null);
  const [needPair, setNeedPair] = useState(false);
  const [pairError, setPairError] = useState<string | null>(null);

  const [banks, setBanks] = useState<BankMeta[]>([]);
  const [activeBankId, setActiveBankId] = useState('');
  const [bank, setBank] = useState<Bank | null>(null);
  const [progress, setProgress] = useState<BankProgress | null>(null);
  const [settings, setSettings] = useState<PublicSettings | null>(null);
  const [loadingBank, setLoadingBank] = useState(false);

  const [view, setView] = useState<ViewName>('practice');
  const [viewParam, setViewParam] = useState<string | null>(null);

  const [palette, setPaletteState] = useState<string>(initialUi.palette);
  const [mode, setModeState] = useState<ThemeMode>(initialUi.mode);
  const [fontScale, setFontScaleState] = useState<0 | 1 | 2>(initialUi.fontScale);
  const [autoNext, setAutoNextState] = useState<boolean>(initialUi.autoNext);
  const [sessionBusyLabel, setSessionBusyLabel] = useState<string | null>(null);
  const [systemDark, setSystemDark] = useState<boolean>(
    () => typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
  );

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [pendingCount, setPendingCount] = useState(0);
  const [sseConnected, setSseConnected] = useState(false);

  const activeBankIdRef = useRef(activeBankId);
  activeBankIdRef.current = activeBankId;
  const bankRef = useRef(bank);
  bankRef.current = bank;
  const progressRef = useRef(progress);
  progressRef.current = progress;
  const meRef = useRef(me);
  meRef.current = me;

  const toast = useCallback((text: string, kind: ToastKind = 'info') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-3), { id, text, kind }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 2800);
  }, []);
  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const confirm = useCallback((opts: ConfirmOpts) => {
    return new Promise<boolean>((resolve) => {
      setConfirmState({ opts, resolve });
    });
  }, []);
  const closeConfirm = useCallback(
    (v: boolean) => {
      setConfirmState((cur) => {
        if (cur) cur.resolve(v);
        return null;
      });
    },
    []
  );

  const navigate = useCallback((next: ViewName, param: string | null = null) => {
    setView(next);
    setViewParam(param);
    window.scrollTo({ top: 0 });
  }, []);

  /* ---------- data loading ---------- */

  const loadBankSeqRef = useRef(0);
  const loadBank = useCallback(async (id: string) => {
    if (!id) return;
    const seq = ++loadBankSeqRef.current;
    setActiveBankId(id);
    try {
      localStorage.setItem(ACTIVE_BANK_KEY, id);
    } catch {
      /* ignore */
    }
    setLoadingBank(true);
    try {
      const [b, p] = await Promise.all([api.bank(id), api.progress(id)]);
      if (seq !== loadBankSeqRef.current || activeBankIdRef.current !== id) return;
      setBank(b);
      setProgress(p);
    } catch (e) {
      if (seq !== loadBankSeqRef.current) return;
      if (e instanceof ApiError && e.status === 404) {
        try {
          const r = await api.banks();
          if (seq !== loadBankSeqRef.current) return;
          setBanks(r.banks);
          const pick = r.banks.find((x) => x.id === 'builtin')?.id || r.banks[0]?.id || '';
          if (pick && pick !== id) {
            const [b2, p2] = await Promise.all([api.bank(pick), api.progress(pick)]);
            if (seq !== loadBankSeqRef.current) return;
            setActiveBankId(pick);
            setBank(b2);
            setProgress(p2);
            try {
              localStorage.setItem(ACTIVE_BANK_KEY, pick);
            } catch {
              /* ignore */
            }
          }
        } catch {
          /* ignore */
        }
      }
    } finally {
      if (seq === loadBankSeqRef.current) setLoadingBank(false);
    }
  }, []);

  const reloadActive = useCallback(async () => {
    const id = activeBankIdRef.current;
    if (!id) return;
    try {
      const [b, p] = await Promise.all([api.bank(id), api.progress(id)]);
      if (activeBankIdRef.current !== id) return;
      setBank(b);
      setProgress(p);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) {
        try {
          const r = await api.banks();
          setBanks(r.banks);
          const pick = r.banks.find((x) => x.id === 'builtin')?.id || r.banks[0]?.id || '';
          if (pick) loadBank(pick);
        } catch {
          /* ignore */
        }
      }
    }
  }, [loadBank]);

  const refreshBanks = useCallback(async () => {
    try {
      const r = await api.banks();
      setBanks(r.banks);
      const cur = activeBankIdRef.current;
      if (cur && !r.banks.some((b) => b.id === cur)) {
        const pick = r.banks.find((b) => b.id === 'builtin')?.id || r.banks[0]?.id || '';
        if (pick) loadBank(pick);
        return;
      }
      const meta = r.banks.find((b) => b.id === cur);
      const loaded = bankRef.current;
      if (meta && loaded && loaded.id === cur && (meta.updatedAt !== loaded.updatedAt || meta.questionCount !== loaded.questions.length)) {
        reloadActive();
      }
    } catch {
      /* offline: keep current state */
    }
  }, [loadBank, reloadActive]);

  const refreshProgress = useCallback(async (bankId?: string) => {
    const id = bankId || activeBankIdRef.current;
    if (!id) return;
    try {
      const p = await api.progress(id);
      if (id === activeBankIdRef.current) setProgress(p);
    } catch {
      /* ignore */
    }
  }, []);

  const refreshSettings = useCallback(async () => {
    try {
      const s = await api.settings();
      setSettings(s);
    } catch {
      /* ignore */
    }
  }, []);

  /* ---------- offline queue ---------- */

  const flushInFlight = useRef(false);
  const flushPending = useCallback(async () => {
    if (flushInFlight.current) return;
    const before = queueSize();
    if (!before) {
      setPendingCount(0);
      return;
    }
    flushInFlight.current = true;
    try {
      const remaining = await flushOps(async (op: PendingOp) => {
        try {
          if (op.kind === 'answers') await api.submitAnswers(op.bankId, op.items);
          else if (op.kind === 'fav') await api.toggleFav(op.bankId, op.questionId);
          return true;
        } catch (e) {
          if (e instanceof ApiError && (e.status === 0 || e.status >= 500)) return false;
          if (e instanceof ApiError && (e.status === 404 || e.status === 400)) return true;
          return false;
        }
      });
      setPendingCount(remaining);
      if (remaining === 0 && before > 0) {
        toast(`离线暂存的 ${before} 条记录已同步到电脑端`, 'ok');
        refreshProgress();
      }
    } finally {
      flushInFlight.current = false;
    }
  }, [toast, refreshProgress]);

  /* ---------- answering ---------- */

  const submitAnswers = useCallback(
    async (items: { questionId: string; answer: unknown; selfCorrect?: boolean }[]): Promise<{ questionId: string; correct: boolean }[]> => {
      const bid = activeBankIdRef.current;
      const b = bankRef.current;
      if (!bid || !b || !items.length) return [];
      const now = Date.now();
      const dateKey = localDateKey(now);
      const results = items.map((it) => {
        const q = b.questions.find((x) => x.id === it.questionId);
        return {
          questionId: it.questionId,
          correct: q ? it.selfCorrect === true || gradeAnswer(q, it.answer) : false,
          answer: it.answer,
        };
      });
      setProgress((prev) => {
        const base: BankProgress = prev
          ? { ...prev, records: { ...prev.records }, favIds: [...prev.favIds], daily: { ...prev.daily } }
          : { records: {}, favIds: [], daily: {} };
        let cursor = totalAttempts(base.records);
        for (const r of results) {
          cursor += 1;
          base.records[r.questionId] = applyAnswer(base.records[r.questionId], r.correct, r.answer, now, cursor);
          const day = base.daily[dateKey] ?? { answered: 0, correct: 0 };
          day.answered += 1;
          if (r.correct) day.correct += 1;
          base.daily[dateKey] = { ...day };
        }
        return base;
      });
      try {
        const resp = await api.submitAnswers(bid, items);
        return resp.results;
      } catch (e) {
        if (e instanceof ApiError && (e.status === 0 || e.status >= 500)) {
          const n = enqueueOp({ kind: 'answers', bankId: bid, items });
          setPendingCount(n);
          toast(`与电脑端连接中断，已暂存 ${items.length} 条答题记录，重连后自动同步`, 'info');
        } else {
          toast((e as Error).message || '提交失败', 'error');
        }
        return results.map((r) => ({ questionId: r.questionId, correct: r.correct }));
      }
    },
    [toast]
  );

  const toggleFav = useCallback(
    async (questionId: string) => {
      const bid = activeBankIdRef.current;
      if (!bid) return;
      setProgress((prev) => {
        const base: BankProgress = prev
          ? { ...prev, favIds: [...prev.favIds] }
          : { records: {}, favIds: [], daily: {} };
        const i = base.favIds.indexOf(questionId);
        if (i >= 0) base.favIds.splice(i, 1);
        else base.favIds.push(questionId);
        return base;
      });
      try {
        const r = await api.toggleFav(bid, questionId);
        setProgress((prev) => (prev ? { ...prev, favIds: r.favIds } : prev));
      } catch (e) {
        if (e instanceof ApiError && (e.status === 0 || e.status >= 500)) {
          const n = enqueueOp({ kind: 'fav', bankId: bid, questionId });
          setPendingCount(n);
          toast('与电脑端连接中断，收藏操作已暂存', 'info');
        } else {
          toast((e as Error).message || '操作失败', 'error');
          refreshProgress(bid);
        }
      }
    },
    [toast, refreshProgress]
  );

  const setWrongMark = useCallback(
    async (questionId: string, mark: 'in' | 'out' | null) => {
      const bid = activeBankIdRef.current;
      if (!bid) return;
      setProgress((prev) => {
        const rec = prev?.records[questionId];
        if (!prev || !rec) return prev;
        const next = { ...rec };
        if (mark === 'in' || mark === 'out') next.wrongMark = mark;
        else delete next.wrongMark;
        return { ...prev, records: { ...prev.records, [questionId]: next } };
      });
      try {
        await api.setWrongMark(bid, questionId, mark);
      } catch (e) {
        toast((e as Error).message || '操作失败', 'error');
        refreshProgress(bid);
      }
    },
    [toast, refreshProgress]
  );

  /* ---------- boot ---------- */

  const bootData = useCallback(
    async (meRes: MeResponse) => {
      try {
        const [s, b] = await Promise.all([api.settings(), api.banks()]);
        setSettings(s);
        setBanks(b.banks);
        let stored = '';
        try {
          stored = localStorage.getItem(ACTIVE_BANK_KEY) || '';
        } catch {
          /* ignore */
        }
        const pick =
          b.banks.find((x) => x.id === stored)?.id ||
          b.banks.find((x) => x.id === 'builtin')?.id ||
          b.banks[0]?.id ||
          '';
        if (pick) await loadBank(pick);
        // APK 原生壳：连接成功后静默检查主机上的前端热更新包（浏览器/桌面端为空操作）
        void autoCheckLiveUpdate();
        // APK 原生壳：主机提供更新版 App 时提示可到设置中应用内更新
        if (isNativeApp()) {
          void checkApkUpdate().then((r) => {
            if (r.status === 'available') toast(`发现新版 App v${r.version}，可在「设置 → App 更新」中下载安装`, 'info');
          });
        }
        // 热更新 reload 后提示一次，让用户知道界面已更新
        try {
          const updatedTo = localStorage.getItem('quizdeck_live_updated_v1');
          if (updatedTo) {
            localStorage.removeItem('quizdeck_live_updated_v1');
            toast(`界面已热更新到 v${updatedTo}`, 'ok');
          }
        } catch {
          /* ignore */
        }
      } catch (e) {
        setBootError((e as Error).message || '加载数据失败');
      }
      void meRes;
    },
    [loadBank, toast]
  );

  const cbsRef = useRef({ refreshBanks, reloadActive, refreshProgress, refreshSettings, flushPending, bootData, loadBank });
  cbsRef.current = { refreshBanks, reloadActive, refreshProgress, refreshSettings, flushPending, bootData, loadBank };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const native = isNativeApp();
        // 浏览器 / 桌面端：支持扫码链接 ?pair= 与直达链接 ?token=（APK 内置前端不读取地址栏参数）
        const params = new URLSearchParams(native ? '' : window.location.search);
        const pairCode = params.get('pair');
        const tokenParam = params.get('token');
        if (pairCode) {
          try {
            const r = await api.pair(pairCode);
            setToken(r.token);
            setPairError(null);
          } catch (e) {
            setPairError((e as Error).message || '配对失败');
          }
          window.history.replaceState({}, '', window.location.pathname);
        } else if (tokenParam) {
          // 电脑端复制的「直达链接」：?token=<设备凭据>，免扫码直连
          setToken(tokenParam.trim());
          setPairError(null);
          window.history.replaceState({}, '', window.location.pathname);
        }
        if (native && !getApiBase()) {
          // APK 首次启动或尚未选择电脑：直接进入移动端连接中心
          setNeedPair(true);
          return;
        }
        if (native) {
          // Android 17 起访问局域网需要「本地网络 / 附近设备」运行时权限；未授权时回连接中心引导授权
          const permOk = await ensureLocalNetworkPermission({ request: true });
          if (cancelled) return;
          if (!permOk) {
            setPairError('需要「本地网络 / 附近设备」权限才能连接电脑端：请在连接中心点「授权本地网络」并在系统弹窗中允许');
            setNeedPair(true);
            return;
          }
        }
        const meRes = await api.me();
        if (cancelled) return;
        setMe(meRes);
        setPendingCount(queueSize());
        const hostUrl = native ? getApiBase() : window.location.origin;
        if (meRes.isLocal || meRes.deviceId) {
          if (!meRes.isLocal && getToken()) {
            saveHost({ url: hostUrl, name: meRes.serverName, token: getToken(), lastConnectedAt: Date.now() });
          }
          await cbsRef.current.bootData(meRes);
          if (getToken()) cbsRef.current.flushPending();
        } else {
          if (native) {
            // 已记住的连接失效（电脑端移除了该设备）：回到连接中心重新选择/配对
            setApiBase('');
            setToken('');
            setPairError('已保存的连接已失效（电脑端可能已移除该设备），请选择其他电脑或重新配对');
          } else if (tokenParam) {
            setToken('');
            setPairError('该设备的直达链接已失效（可能已在电脑端被移除），请重新扫码或输入配对码');
          }
          setNeedPair(true);
        }
      } catch (e) {
        setBootError((e as Error).message || '无法连接电脑端服务');
      } finally {
        if (!cancelled) {
          setBooted(true);
          // APK 原生壳：告知热更新插件本次界面已正常启动（未按时 ready 的坏包会在下次启动自动回滚）
          void markAppReady();
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  /* ---------- pairing / disconnect ---------- */

  const pairWithCode = useCallback(async (code: string): Promise<boolean> => {
    try {
      const r = await api.pair(code.trim().toUpperCase());
      setToken(r.token);
      setPairError(null);
      setNeedPair(false);
      const meRes = await api.me();
      setMe(meRes);
      if (!meRes.isLocal) {
        // 记住已配对的电脑，下次无需扫码即可一键连接
        saveHost({ url: window.location.origin, name: meRes.serverName, token: r.token, lastConnectedAt: Date.now() });
      }
      await cbsRef.current.bootData(meRes);
      return true;
    } catch (e) {
      setPairError((e as Error).message || '配对失败');
      return false;
    }
  }, []);

  /** APK 内置前端配对：先指定电脑地址，再用 6 位配对码换取设备凭据并记住该主机 */
  const pairWithHost = useCallback(async (address: string, code: string): Promise<boolean> => {
    const origin = normalizeHostInput(address);
    if (!origin) {
      setPairError('请输入正确的电脑地址，例如 192.168.1.5:47800（见电脑端「设置 → 局域网连接」）');
      return false;
    }
    const prevBase = getApiBase();
    const prevToken = getToken();
    setApiBase(origin);
    setToken('');
    try {
      const r = await api.pair(code.trim().toUpperCase());
      setToken(r.token);
      setPairError(null);
      setNeedPair(false);
      const meRes = await api.me();
      setMe(meRes);
      saveHost({ url: origin, name: meRes.serverName, token: r.token, lastConnectedAt: Date.now() });
      await cbsRef.current.bootData(meRes);
      return true;
    } catch (e) {
      setApiBase(prevBase);
      setToken(prevToken);
      setPairError((e as Error).message || '配对失败，请确认电脑地址与配对码是否正确');
      return false;
    }
  }, []);

  /** 已保存设备一键连接（用于打开连接中心里当前源已保存过的主机） */
  const connectSavedHost = useCallback(async (host: SavedHost): Promise<boolean> => {
    const native = isNativeApp();
    const prevBase = getApiBase();
    const prevToken = getToken();
    if (native) setApiBase(host.url);
    setToken(host.token);
    try {
      const meRes = await api.me();
      if (!meRes.isLocal && !meRes.deviceId) {
        if (native) setApiBase(prevBase);
        setToken(prevToken);
        setPairError('保存的连接已失效（电脑端可能已移除该设备），请在下方重新输入配对码或扫码');
        return false;
      }
      setMe(meRes);
      setPairError(null);
      setNeedPair(false);
      saveHost({
        url: native ? host.url : window.location.origin,
        name: meRes.serverName || host.name,
        token: host.token,
        lastConnectedAt: Date.now(),
      });
      await cbsRef.current.bootData(meRes);
      cbsRef.current.flushPending();
      return true;
    } catch (e) {
      if (native) setApiBase(prevBase);
      setToken(prevToken);
      setPairError((e as Error).message || '连接失败，请确认电脑端已开机并在同一局域网');
      return false;
    }
  }, []);

  const disconnect = useCallback(() => {
    setToken('');
    if (isNativeApp()) setApiBase('');
    setSseConnected(false);
    setMe((prev) => (prev ? { ...prev, deviceId: undefined, deviceName: undefined } : prev));
    setBootError('');
    setPairError(null);
    setNeedPair(true);
    setBanks([]);
    setBank(null);
    setProgress(null);
  }, []);

  /* ---------- SSE ---------- */

  useEffect(() => {
    if (!booted || !me) return;
    if (!me.isLocal && !me.deviceId) return;
    if (typeof EventSource === 'undefined') return;
    const token = getToken();
    const url = apiUrl('/api/events') + (token ? `?token=${encodeURIComponent(token)}` : '');
    let es: EventSource;
    try {
      es = new EventSource(url);
    } catch {
      return;
    }
    const onHello = () => {
      setSseConnected(true);
      cbsRef.current.flushPending();
    };
    const onBanks = () => {
      cbsRef.current.refreshBanks();
    };
    const onProgress = (ev: MessageEvent) => {
      try {
        const d = JSON.parse(ev.data || '{}') as { bankId?: string | null };
        if (d.bankId && d.bankId === activeBankIdRef.current) cbsRef.current.refreshProgress(d.bankId);
      } catch {
        /* ignore */
      }
    };
    const onSettings = () => {
      cbsRef.current.refreshSettings();
    };
    es.addEventListener('hello', onHello);
    es.addEventListener('banks', onBanks);
    es.addEventListener('progress', onProgress as EventListener);
    es.addEventListener('settings', onSettings);
    es.onerror = () => setSseConnected(false);
    return () => {
      es.removeEventListener('hello', onHello);
      es.removeEventListener('banks', onBanks);
      es.removeEventListener('progress', onProgress as EventListener);
      es.removeEventListener('settings', onSettings);
      es.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [booted, me?.isLocal, me?.deviceId]);

  // 定时重试离线队列
  useEffect(() => {
    if (!pendingCount) return;
    const t = setInterval(() => {
      if (pendingCount > 0) cbsRef.current.flushPending();
    }, 6000);
    return () => clearInterval(t);
  }, [pendingCount]);

  // 401 未授权处理（移动端 token 被撤销/失效）
  useEffect(() => {
    const onUnauth = () => {
      const m = meRef.current;
      if (m && !m.isLocal) {
        setToken('');
        setSseConnected(false);
        setMe({ ...m, deviceId: undefined, deviceName: undefined });
        setNeedPair(true);
        setBanks([]);
        setBank(null);
        setProgress(null);
      }
    };
    window.addEventListener('quizdeck-unauthorized', onUnauth);
    return () => window.removeEventListener('quizdeck-unauthorized', onUnauth);
  }, []);

  /* ---------- palette / mode / font ---------- */

  const resolvedMode = resolveMode(mode, systemDark);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setSystemDark(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const pal = getPalette(palette);
    const root = document.documentElement;
    root.setAttribute('data-palette', pal.id);
    root.setAttribute('data-mode', resolvedMode);
    root.classList.toggle('dark', resolvedMode === 'dark');
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', resolvedMode === 'dark' ? pal.dark[0] : pal.light[0]);
    // 原生壳：状态栏/导航栏图标颜色跟随主题（浅色主题深色图标，深色主题浅色图标）
    void syncSystemBars(resolvedMode);
  }, [palette, resolvedMode]);

  useEffect(() => {
    document.documentElement.setAttribute('data-fs', String(fontScale));
  }, [fontScale]);

  const uiRef = useRef({ palette, mode, fontScale, autoNext });
  uiRef.current = { palette, mode, fontScale, autoNext };
  const persistUi = useCallback((patch: Partial<UiPrefs>) => {
    try {
      localStorage.setItem(UI_KEY, JSON.stringify({ ...uiRef.current, ...patch }));
    } catch {
      /* ignore */
    }
  }, []);
  const setPalette = useCallback(
    (id: string) => {
      const pid = normalizePaletteId(id);
      setPaletteState(pid);
      persistUi({ palette: pid });
    },
    [persistUi]
  );
  const setMode = useCallback(
    (m: ThemeMode) => {
      const mm: ThemeMode = m === 'dark' || m === 'auto' ? m : 'light';
      setModeState(mm);
      persistUi({ mode: mm });
    },
    [persistUi]
  );
  const setFontScale = useCallback(
    (n: 0 | 1 | 2) => {
      setFontScaleState(n);
      persistUi({ fontScale: n });
    },
    [persistUi]
  );
  const setAutoNext = useCallback(
    (v: boolean) => {
      setAutoNextState(!!v);
      persistUi({ autoNext: !!v });
    },
    [persistUi]
  );

  const setActiveBank = useCallback(
    (id: string) => {
      if (!id) return;
      cbsRef.current.loadBank(id);
    },
    []
  );

  const value: AppContextValue = {
    isLocal: !!me?.isLocal,
    me,
    pairError,
    needPair,
    pairWithCode,
    pairWithHost,
    connectSavedHost,
    disconnect,
    banks,
    activeBankId,
    bank,
    progress,
    settings,
    loadingBank,
    view,
    viewParam,
    navigate,
    setActiveBank,
    refreshBanks,
    reloadActive,
    refreshProgress,
    refreshSettings,
    submitAnswers,
    toggleFav,
    setWrongMark,
    palette,
    setPalette,
    mode,
    setMode,
    resolvedMode,
    fontScale,
    setFontScale,
    autoNext,
    setAutoNext,
    sessionBusyLabel,
    setSessionBusyLabel,
    toasts,
    toast,
    dismissToast,
    confirmState,
    confirm,
    closeConfirm,
    pendingCount,
    flushPending,
    sseConnected,
    booted,
    bootError,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
