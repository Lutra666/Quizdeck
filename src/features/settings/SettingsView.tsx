import React, { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  Palette,
  Wifi,
  Sparkles,
  Database,
  Info,
  RefreshCw,
  Copy,
  Trash2,
  Download,
  Upload,
  Smartphone,
  Eye,
  EyeOff,
  Unplug,
  CheckCircle2,
  Link2,
  Zap,
} from 'lucide-react';
import type { DeviceInfo, NetworkInfo } from '@shared/types';
import { useApp } from '@/store';
import { api, BACKUP_URL } from '@/api';
import { formatDateTime, formatRelative } from '@/lib/format';
import { PALETTES, THEME_MODES } from '@/lib/themes';
import { checkLiveUpdate } from '@/lib/liveUpdate';
import { isNativeApp } from '@/lib/platform';
import {
  checkApkUpdate,
  downloadApkUpdate,
  installApkUpdate,
  isApkUpdaterAvailable,
  loadPendingApk,
  pendingApkSizeMb,
} from '@/lib/apkUpdate';
import type { ApkUpdateCheck, PendingApkUpdate } from '@/lib/apkUpdate';
import { AI_PROVIDERS, matchProvider } from '@shared/aiProviders';
import { cx, Field, Toggle, Spinner } from '@/components/ui';

export function SettingsView() {
  const app = useApp();
  const {
    isLocal,
    me,
    settings,
    refreshSettings,
    refreshBanks,
    reloadActive,
    refreshProgress,
    toast,
    confirm,
    palette,
    setPalette,
    mode,
    setMode,
    resolvedMode,
    fontScale,
    setFontScale,
    autoNext,
    setAutoNext,
    activeBankId,
    bank,
    disconnect,
  } = app;

  /* ---------- LAN state ---------- */
  const [network, setNetwork] = useState<NetworkInfo | null>(null);
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [selectedUrl, setSelectedUrl] = useState('');
  const [qr, setQr] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [serverName, setServerName] = useState('');
  const [updatingUi, setUpdatingUi] = useState(false);
  const isNative = isNativeApp();
  const apkUpdaterAvailable = isApkUpdaterAvailable();
  const [apkBusy, setApkBusy] = useState(false);
  const [apkCheck, setApkCheck] = useState<ApkUpdateCheck | null>(null);
  const [apkPending, setApkPending] = useState<PendingApkUpdate | null>(() => loadPendingApk());
  const [savingName, setSavingName] = useState(false);

  const loadNet = useCallback(
    async (refreshCode = false) => {
      setRefreshing(true);
      try {
        if (refreshCode) await api.refreshPairing();
        const [info, devs] = await Promise.all([api.network(), api.devices()]);
        setNetwork(info);
        setDevices(devs.devices);
        setSelectedUrl((prev) => {
          if (prev && info.urls.some((u) => u.url === prev)) return prev;
          return (info.urls.find((u) => u.recommended) || info.urls[0])?.url || '';
        });
      } catch (e) {
        toast((e as Error).message || '获取网络信息失败', 'error');
      } finally {
        setRefreshing(false);
      }
    },
    [toast]
  );

  useEffect(() => {
    if (isLocal) void loadNet();
  }, [isLocal, loadNet]);

  useEffect(() => {
    if (!apkUpdaterAvailable) return;
    let cancelled = false;
    void checkApkUpdate().then((r) => {
      if (cancelled) return;
      setApkCheck(r);
      setApkPending(loadPendingApk());
    });
    return () => {
      cancelled = true;
    };
  }, [apkUpdaterAvailable]);

  const apkBtnLabel = apkBusy
    ? '处理中…'
    : apkPending
      ? `安装已下载的 v${apkPending.version}`
      : apkCheck?.status === 'available'
        ? `下载并安装 v${apkCheck.version}`
        : '检查 App 更新';

  useEffect(() => {
    if (!isLocal || !network || !selectedUrl) {
      setQr('');
      return;
    }
    const payload = `${selectedUrl}?pair=${network.pairingCode}`;
    QRCode.toDataURL(payload, { width: 420, margin: 1, color: { dark: '#0f172a', light: '#ffffff' } })
      .then(setQr)
      .catch(() => setQr(''));
  }, [isLocal, network, selectedUrl]);

  useEffect(() => {
    setServerName(settings?.serverName || '');
  }, [settings?.serverName]);

  const saveServerName = async () => {
    if (!serverName.trim()) {
      toast('主机名称不能为空', 'error');
      return;
    }
    setSavingName(true);
    try {
      await api.updateSettings({ serverName: serverName.trim() });
      await refreshSettings();
      toast('主机名称已保存', 'ok');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSavingName(false);
    }
  };

  const copyLink = async () => {
    if (!network || !selectedUrl) return;
    const payload = `${selectedUrl}?pair=${network.pairingCode}`;
    try {
      await navigator.clipboard.writeText(payload);
      toast('连接链接已复制', 'ok');
    } catch {
      toast('复制失败，请手动复制下方地址', 'error');
    }
  };

  const copyDirectLink = async (d: DeviceInfo) => {
    if (!d.token || !selectedUrl) return;
    const payload = `${selectedUrl.replace(/\/+$/, '')}/?token=${encodeURIComponent(d.token)}`;
    try {
      await navigator.clipboard.writeText(payload);
      toast(`已复制「${d.name}」的直达链接：发到这台手机的浏览器打开即可免扫码连接`, 'ok');
    } catch {
      toast('复制失败，请检查浏览器剪贴板权限', 'error');
    }
  };

  const checkUiUpdate = async () => {
    if (updatingUi) return;
    setUpdatingUi(true);
    const r = await checkLiveUpdate({
      manual: true,
      onUpdated: () => toast('已下载新界面，正在刷新…', 'ok'),
    });
    setUpdatingUi(false);
    if (r.status === 'up-to-date') toast(`当前界面已是最新版本（v${r.version || me?.version || ''}）`, 'ok');
    else if (r.status === 'blocked') toast('该更新包此前加载失败已被跳过，请更新 App 安装包', 'error');
    else if (r.status === 'need-shell') toast(`需要先安装新版 App 才能使用此界面更新（当前壳版本 ${r.shellVersion || '未知'}）`, 'info');
    else if (r.status === 'unsupported') toast('当前环境不支持界面热更新（浏览器端始终使用电脑端最新界面）', 'info');
    else if (r.status === 'error') toast(`检查更新失败：${r.message || '未知错误'}`, 'error');
  };

  /** App 本体（APK）更新：从电脑主机下载新版安装包 → 校验 SHA-256 → 调起系统安装界面 */
  const handleApkUpdate = async () => {
    if (apkBusy) return;
    if (apkPending) {
      setApkBusy(true);
      const r = await installApkUpdate(apkPending);
      setApkBusy(false);
      if (!r.ok) {
        setApkPending(loadPendingApk());
        toast(r.message || '无法启动安装', 'error');
      } else if (r.needPermission) {
        toast('安装包已下载：请在系统设置中允许 QuizDeck「安装未知应用」，返回后再次点击「安装已下载的更新」', 'info');
      } else {
        toast('已打开系统安装界面，请按提示完成安装', 'ok');
      }
      return;
    }
    setApkBusy(true);
    const r = await checkApkUpdate();
    setApkCheck(r);
    if (r.status === 'up-to-date') {
      setApkBusy(false);
      toast(`App 已是最新版本（v${r.shellVersion || r.version || ''}）`, 'ok');
      return;
    }
    if (r.status === 'unsupported') {
      setApkBusy(false);
      toast('当前 App 版本不支持应用内更新，请手动安装新版 APK', 'info');
      return;
    }
    if (r.status === 'unavailable') {
      setApkBusy(false);
      toast('电脑端未内置安装包，请从 GitHub Release 下载新版 APK', 'error');
      return;
    }
    if (r.status !== 'available') {
      setApkBusy(false);
      toast(`检查 App 更新失败：${r.message || '未知错误'}`, 'error');
      return;
    }
    const sizeText = pendingApkSizeMb(r.size);
    const ok = await confirm({
      title: `发现新版 App v${r.version}`,
      message: `当前 App 版本 v${r.shellVersion || '未知'}。是否从电脑端下载新版安装包${sizeText ? `（约 ${sizeText}）` : ''}并安装？首次安装需在系统设置中允许 QuizDeck「安装未知应用」。`,
      confirmText: '下载并安装',
    });
    if (!ok) {
      setApkBusy(false);
      return;
    }
    toast('正在从电脑端下载新版 App…', 'info');
    const d = await downloadApkUpdate({ version: r.version || '', filename: r.filename, sha256: r.sha256 });
    if (!d.ok || !d.pending) {
      setApkBusy(false);
      toast(d.message || '下载失败', 'error');
      return;
    }
    setApkPending(d.pending);
    const inst = await installApkUpdate(d.pending);
    setApkBusy(false);
    if (!inst.ok) {
      setApkPending(loadPendingApk());
      toast(inst.message || '无法启动安装', 'error');
    } else if (inst.needPermission) {
      toast('安装包已下载完成：请在系统设置中允许 QuizDeck「安装未知应用」，返回后再次点击「安装已下载的更新」', 'info');
    } else {
      toast('已打开系统安装界面，请按提示完成安装', 'ok');
    }
  };

  const removeDevice = async (d: DeviceInfo) => {
    const ok = await confirm({
      title: `移除设备「${d.name}」？`,
      message: '移除后该手机需要重新扫码或输入配对码才能连接。',
      confirmText: '移除',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.removeDevice(d.id);
      toast('设备已移除', 'ok');
      void loadNet();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  /* ---------- AI state ---------- */
  const [aiEnabled, setAiEnabled] = useState(false);
  const [aiBase, setAiBase] = useState('');
  const [aiModel, setAiModel] = useState('');
  const [aiKey, setAiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [savingAi, setSavingAi] = useState(false);
  const [models, setModels] = useState<string[]>([]);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [modelsMsg, setModelsMsg] = useState('');
  const activeProvider = matchProvider(aiBase);

  useEffect(() => {
    if (!settings) return;
    setAiEnabled(settings.ai.enabled);
    setAiBase(settings.ai.baseUrl);
    setAiModel(settings.ai.model);
  }, [settings]);

  const saveAi = async (clearKey = false) => {
    setSavingAi(true);
    try {
      await api.updateSettings({
        ai: {
          enabled: aiEnabled,
          baseUrl: aiBase.trim(),
          model: aiModel.trim(),
          ...(clearKey ? { clearKey: true } : aiKey.trim() ? { apiKey: aiKey.trim() } : {}),
        },
      });
      setAiKey('');
      setModels([]);
      setModelsMsg('');
      await refreshSettings();
      toast(clearKey ? '已清除 API Key' : 'AI 配置已保存', 'ok');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSavingAi(false);
    }
  };

  const loadModels = async () => {
    if (!aiBase.trim()) {
      toast('请先填写或选择 API Base URL', 'error');
      return;
    }
    setModelsLoading(true);
    setModelsMsg('');
    try {
      const r = await api.aiModels({ baseUrl: aiBase.trim(), apiKey: aiKey.trim() || undefined });
      if (r.ok) {
        setModels(r.models);
        setModelsMsg(r.message);
        toast(r.message, 'ok');
      } else {
        setModels([]);
        setModelsMsg(r.message);
        toast(r.message, 'error');
      }
    } catch (e) {
      const msg = (e as Error).message || '获取模型列表失败';
      setModels([]);
      setModelsMsg(msg);
      toast(msg, 'error');
    } finally {
      setModelsLoading(false);
    }
  };

  const testAi = async () => {
    setTesting(true);
    try {
      const r = await api.testAi({
        baseUrl: aiBase.trim(),
        model: aiModel.trim(),
        apiKey: aiKey.trim() || undefined,
      });
      toast(r.message, r.ok ? 'ok' : 'error');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setTesting(false);
    }
  };

  /* ---------- data / backup ---------- */

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);

  const handleImportBackup = async (file: File) => {
    setImporting(true);
    try {
      const text = await file.text();
      let data: unknown;
      try {
        data = JSON.parse(text);
      } catch {
        throw new Error('文件不是有效的 JSON');
      }
      const obj = data as { app?: string; banks?: unknown[] };
      if (obj?.app !== 'quizdeck' || !Array.isArray(obj.banks)) {
        throw new Error('不是有效的 QuizDeck 备份文件');
      }
      const ok = await confirm({
        title: '导入备份并覆盖当前数据？',
        message: `备份包含 ${obj.banks.length} 个题库。导入后会替换当前全部题库与做题记录（设备配对与 AI 配置保留）。`,
        confirmText: '导入并覆盖',
        danger: true,
      });
      if (!ok) return;
      await api.importBackup(data);
      await Promise.all([refreshBanks(), reloadActive(), refreshSettings()]);
      toast('备份已导入', 'ok');
    } catch (e) {
      toast((e as Error).message || '导入失败', 'error');
    } finally {
      setImporting(false);
    }
  };

  const restoreBuiltin = async () => {
    const ok = await confirm({
      title: '恢复内置 30 题题库？',
      message: '内置题库的题目将恢复为初始 30 题，其做题记录会被清空；自定义题库不受影响。',
      confirmText: '恢复',
    });
    if (!ok) return;
    try {
      await api.restoreBuiltin();
      await refreshBanks();
      if (activeBankId === 'builtin') await reloadActive();
      toast('内置题库已恢复', 'ok');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const clearCurrentProgress = async () => {
    if (!activeBankId) return;
    const ok = await confirm({
      title: `清空「${bank?.name || '当前题库'}」的做题记录？`,
      message: '将清空该题库的答题记录、错题本、收藏夹与每日统计，题目本身不受影响。',
      confirmText: '清空记录',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.clearProgress(activeBankId);
      await refreshProgress(activeBankId);
      toast('做题记录已清空', 'ok');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  /* ---------- render ---------- */

  const pairUrl = network && selectedUrl ? `${selectedUrl}?pair=${network.pairingCode}` : '';

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-display text-[1.45rem] font-extrabold tracking-tight">{isLocal ? '设置' : '我的'}</h1>
        <p className="text-sm text-muted mt-0.5">
          {isLocal ? '外观、局域网连接、AI 解析与数据备份' : '连接状态与外观偏好'}
        </p>
      </div>

      {/* 移动端连接信息 */}
      {!isLocal && (
        <div className="card p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Smartphone className="w-4 h-4 text-primary" /> 已连接到电脑端
          </div>
          <div className="rounded-xl bg-surface2 border border-line px-4 py-3 text-sm space-y-1.5">
            <div className="flex justify-between gap-3">
              <span className="text-muted">主机</span>
              <span className="font-medium">{me?.serverName || 'QuizDeck 主机'}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-muted">本机设备</span>
              <span className="font-medium">{me?.deviceName || '已配对设备'}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-muted">数据位置</span>
              <span className="font-medium">保存在电脑端，本机不存题目数据</span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-muted">界面更新</span>
              {isNative ? (
                <button className="btn btn-sm" onClick={() => void checkUiUpdate()} disabled={updatingUi}>
                  {updatingUi ? <Spinner className="w-3.5 h-3.5" /> : <RefreshCw className="w-3.5 h-3.5" />} 检查更新
                </button>
              ) : (
                <span className="font-medium">跟随电脑端实时更新</span>
              )}
            </div>
            {apkUpdaterAvailable && (
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted">
                  App 更新
                  {apkPending
                    ? `（待安装 v${apkPending.version}）`
                    : apkCheck?.shellVersion
                      ? `（当前 v${apkCheck.shellVersion}）`
                      : ''}
                </span>
                <button className="btn btn-sm" onClick={() => void handleApkUpdate()} disabled={apkBusy}>
                  {apkBusy ? <Spinner className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />} {apkBtnLabel}
                </button>
              </div>
            )}
          </div>
          <div className="text-xs text-muted leading-relaxed">
            当前为移动端瘦客户端：可以刷题、查看统计与题库、上传文档给电脑端解析入库；删除题库、修改题目、系统设置与备份请在电脑端操作。
            {isNative
              ? '连接电脑时会自动把界面同步为电脑端最新版（下载校验失败不生效，坏包下次启动自动回滚），也可点上方「检查更新」手动同步；App 本体（原生壳）更新可从电脑端下载并直接调起安装。'
              : '界面由电脑端实时提供，电脑端升级后刷新页面即最新。'}
          </div>
          <button
            className="btn btn-danger btn-sm"
            onClick={async () => {
              const ok = await confirm({
                title: '断开与电脑端的连接？',
                message: '已配对的电脑会保留在本机「连接中心」，之后打开页面或点「一键连接」即可重新连回，无需再扫码。',
                confirmText: '断开连接',
                danger: true,
              });
              if (ok) disconnect();
            }}
          >
            <Unplug className="w-3.5 h-3.5" /> 断开连接 / 切换设备
          </button>
        </div>
      )}

      {/* 外观 */}
      <div className="card p-4 sm:p-5 space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Palette className="w-4 h-4 text-primary" /> 外观
        </div>
        <div>
          <div className="text-xs text-muted mb-2">
            配色（{PALETTES.length} 套，每套都有独立的浅色 / 深色模式；预览左浅右深）
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {PALETTES.map((p) => {
              const active = palette === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPalette(p.id)}
                  aria-pressed={active}
                  className={cx(
                    'text-left rounded-xl border p-2.5 transition-colors cursor-pointer',
                    active ? 'border-primary bg-primarysoft' : 'border-line hover:border-primary/60 bg-surface'
                  )}
                >
                  <div className="flex h-10 rounded-lg overflow-hidden border border-black/10 mb-2">
                    <div className="flex-1 flex items-center px-2 gap-1.5" style={{ background: p.light[0] }} title="浅色模式">
                      <span className="h-1.5 flex-1 rounded-full" style={{ background: p.light[2], opacity: 0.8 }} />
                      <span className="w-3 h-3 rounded-full shrink-0" style={{ background: p.light[3] }} />
                    </div>
                    <div className="flex-1 flex items-center px-2 gap-1.5" style={{ background: p.dark[0] }} title="深色模式">
                      <span className="h-1.5 flex-1 rounded-full" style={{ background: p.dark[2], opacity: 0.85 }} />
                      <span className="w-3 h-3 rounded-full shrink-0" style={{ background: p.dark[3] }} />
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-sm font-semibold">{p.name}</span>
                    {active && <CheckCircle2 className="w-4 h-4 text-primary shrink-0" />}
                  </div>
                  <div className="text-[11px] text-muted mt-0.5">{p.desc}</div>
                </button>
              );
            })}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs text-muted w-14">模式</span>
          <div className="flex gap-1.5">
            {THEME_MODES.map((m) => (
              <button
                key={m.id}
                className={cx('btn btn-sm', mode === m.id && 'btn-primary')}
                onClick={() => setMode(m.id)}
                aria-pressed={mode === m.id}
              >
                {m.label}
              </button>
            ))}
          </div>
          <span className="text-xs text-muted ml-1">
            当前生效：{resolvedMode === 'dark' ? '深色' : '浅色'}
            {mode === 'auto' ? '（跟随系统）' : ''}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs text-muted w-14">字号</span>
          <div className="flex gap-1.5">
            {(
              [
                [0, '小'],
                [1, '标准'],
                [2, '大'],
              ] as const
            ).map(([val, label]) => (
              <button key={val} className={cx('btn btn-sm', fontScale === val && 'btn-primary')} onClick={() => setFontScale(val)}>
                {label}
              </button>
            ))}
          </div>
          <span className="text-xs text-muted ml-1">切换后全局立即生效</span>
        </div>
      </div>

      {/* 刷题偏好 */}
      <div className="card p-4 sm:p-5 space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Zap className="w-4 h-4 text-primary" /> 刷题偏好
        </div>
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-sm font-medium">答对后自动进入下一题</div>
            <div className="text-xs text-muted mt-0.5 leading-relaxed">
              答对约 0.6 秒后自动跳到下一题；答错会停留在本题，方便看完解析后再继续。
            </div>
          </div>
          <Toggle checked={autoNext} onChange={setAutoNext} />
        </div>
        <div className="text-[11px] text-muted leading-relaxed">
          刷题与模拟考试期间会自动保持屏幕常亮（支持的设备）；原生 App 中答对 / 答错会有轻震动反馈。
        </div>
      </div>

      {/* 局域网连接（仅电脑端） */}
      {isLocal && (
        <div className="card p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Wifi className="w-4 h-4 text-primary" /> 局域网连接（手机端）
            </div>
            <button className="btn btn-sm" onClick={() => void loadNet(true)} disabled={refreshing}>
              {refreshing ? <Spinner /> : <RefreshCw className="w-3.5 h-3.5" />} 刷新配对码
            </button>
          </div>

          {!network ? (
            <div className="text-sm text-muted flex items-center gap-2 py-4">
              <Spinner /> 正在获取局域网地址…
            </div>
          ) : (
            <>
              <div className="grid md:grid-cols-[auto_1fr] gap-5">
                {/* 二维码 */}
                <div className="flex flex-col items-center gap-3 mx-auto md:mx-0">
                  <div className="p-2.5 rounded-2xl bg-white border border-line shadow-card">
                    {qr ? (
                      <img src={qr} alt="配对二维码" className="w-44 h-44 block" />
                    ) : (
                      <div className="w-44 h-44 flex items-center justify-center text-muted text-xs">无可用局域网地址</div>
                    )}
                  </div>
                  <div className="text-center">
                    <div className="text-[11px] text-muted mb-1">或输入 6 位配对码</div>
                    <div className="font-mono text-2xl font-extrabold tracking-[0.35em] text-primary pl-[0.35em] select-all">
                      {network.pairingCode}
                    </div>
                  </div>
                </div>

                {/* 地址与设备 */}
                <div className="space-y-3 min-w-0">
                  <div>
                    <div className="text-xs font-semibold text-muted mb-1.5">局域网访问地址（选择电脑当前联网的网卡）</div>
                    {network.urls.length === 0 ? (
                      <div className="text-xs text-badink bg-badsoft border border-bad/30 rounded-xl px-3 py-2.5">
                        未检测到局域网 IP：请确认电脑已连接 Wi-Fi 或路由器（不是仅本机热点/离线状态）。
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        {network.urls.map((u) => (
                          <label
                            key={u.url}
                            className={cx(
                              'flex items-center gap-2.5 rounded-xl border px-3 py-2 text-sm cursor-pointer transition-colors',
                              selectedUrl === u.url ? 'border-primary bg-primarysoft' : 'border-line hover:border-primary/60'
                            )}
                          >
                            <input
                              type="radio"
                              name="lan-url"
                              className="accent-[var(--primary)]"
                              checked={selectedUrl === u.url}
                              onChange={() => setSelectedUrl(u.url)}
                            />
                            <span className="font-mono text-[13px] break-all">{u.url}</span>
                            <span className="text-[11px] text-muted ml-auto shrink-0 max-w-[40%] truncate">{u.adapter}</span>
                            {u.recommended && <span className="chip bg-oksoft text-okink shrink-0">推荐</span>}
                          </label>
                        ))}
                      </div>
                    )}
                    {pairUrl && (
                      <div className="flex items-center gap-2 mt-2">
                        <code className="text-[11px] bg-surface2 border border-line rounded-lg px-2.5 py-1.5 break-all flex-1 font-mono">
                          {pairUrl}
                        </code>
                        <button className="btn btn-sm shrink-0" onClick={() => void copyLink()}>
                          <Copy className="w-3.5 h-3.5" /> 复制
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="flex items-end gap-2">
                    <div className="flex-1">
                      <Field label="主机名称（手机配对后显示）">
                        <input className="input !py-2" value={serverName} onChange={(e) => setServerName(e.target.value)} placeholder="例如：书房电脑" />
                      </Field>
                    </div>
                    <button className="btn btn-sm" onClick={() => void saveServerName()} disabled={savingName}>
                      保存
                    </button>
                  </div>
                </div>
              </div>

              {/* 已配对设备 */}
              <div>
                <div className="text-xs font-semibold text-muted mb-1.5">已配对设备（{devices.length}）</div>
                {devices.length === 0 ? (
                  <div className="text-xs text-muted rounded-xl bg-surface2 border border-line px-3 py-2.5">
                    还没有手机配对。用手机相机 / 微信扫描上方二维码，或在手机浏览器打开地址后输入配对码。
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {devices.map((d) => (
                      <div key={d.id} className="flex items-center gap-3 rounded-xl border border-line px-3 py-2.5">
                        <Smartphone className="w-4 h-4 text-muted shrink-0" />
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium truncate">{d.name}</div>
                          <div className="text-[11px] text-muted">
                            IP {d.ip} · 配对 {formatDateTime(d.createdAt)} · 最近活跃 {formatRelative(d.lastSeenAt)}
                          </div>
                        </div>
                        <button className="btn btn-sm btn-danger shrink-0" onClick={() => void removeDevice(d)}>
                          <Unplug className="w-3.5 h-3.5" /> 移除
                        </button>
                        {d.token && (
                          <button
                            className="btn btn-sm shrink-0"
                            onClick={() => void copyDirectLink(d)}
                            disabled={!selectedUrl}
                            title="复制含该设备凭据的直达链接：在手机浏览器打开即自动连接，无需扫码"
                          >
                            <Link2 className="w-3.5 h-3.5" /> 直达链接
                          </button>
                        )}
                      </div>
                    ))}
                    {devices.some((d) => !d.token) && (
                      <div className="text-[11px] text-muted leading-relaxed">
                        部分早期配对的设备不支持直达链接：移除后在手机上重新配对一次即可。
                      </div>
                    )}
                    <div className="text-[11px] text-muted leading-relaxed">
                      「直达链接」包含该设备的专属凭据：在手机浏览器打开即自动连接并记住这台电脑，之后在手机端「连接中心」点「一键连接」即可，
                      也可以把链接发到手机，粘贴到手机端「用直达链接添加设备」保存。移除该设备后链接立即失效。
                    </div>
                  </div>
                )}
              </div>

              <div className="rounded-xl bg-surface2 border border-line px-4 py-3 text-xs text-muted leading-relaxed space-y-1">
                <div className="font-semibold text-ink flex items-center gap-1.5">
                  <Info className="w-3.5 h-3.5" /> 手机连不上？按顺序排查
                </div>
                <div>1. 手机和电脑连接同一个 Wi-Fi / 路由器（不要用访客网络）。</div>
                <div>2. 首次启动若弹出 Windows 防火墙提示，请勾选「专用网络」并允许访问。</div>
                <div>3. 路由器若开启了「AP 隔离 / 客户端隔离」，手机与电脑无法互访，需关闭。</div>
                <div>4. 电脑不要休眠；手机端遇到「主机离线」时重新打开页面即可。</div>
                <div>5. 微信内置浏览器扫码打不开时，点击右上角「在浏览器中打开」或手动输入上方地址。</div>
              </div>
            </>
          )}
        </div>
      )}

      {/* AI 解析（仅电脑端） */}
      {isLocal && (
        <div className="card p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Sparkles className="w-4 h-4 text-primary" /> AI 解析（可选）
            </div>
            <Toggle checked={aiEnabled} onChange={setAiEnabled} />
          </div>
          <div className="text-xs text-muted leading-relaxed">
            开启后可在「导入文档」中选择 AI 解析（兼容 OpenAI 接口）。先点选下方常见服务商自动填入 Base URL，
            填好 API Key 后点「获取模型」即可从该地址的 <code className="rich-code-inline">/models</code> 接口拉取模型列表并选择。
            本地 Ollama 无需 API Key；API Key 只保存在电脑端，不会发送到手机；未启用或调用失败时自动回退本地规则解析。
          </div>

          <div>
            <div className="text-xs font-semibold text-muted mb-1.5">常见服务商（点击填入 Base URL，可再手动修改）</div>
            <div className="flex flex-wrap gap-1.5">
              {AI_PROVIDERS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  title={p.note || p.baseUrl}
                  className={cx('btn btn-sm', activeProvider?.id === p.id && 'btn-primary')}
                  onClick={() => {
                    setAiBase(p.baseUrl);
                    setModels([]);
                    setModelsMsg('');
                  }}
                >
                  {p.name}
                </button>
              ))}
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="API Base URL">
              <input className="input font-mono" value={aiBase} onChange={(e) => setAiBase(e.target.value)} placeholder="https://api.openai.com/v1" />
            </Field>
            <Field
              label={
                <span className="inline-flex items-center gap-1.5">
                  模型
                  {models.length > 0 && <span className="chip bg-oksoft text-okink">已获取 {models.length} 个</span>}
                </span>
              }
            >
              <div className="flex gap-2">
                <input
                  className="input font-mono"
                  list="ai-model-list"
                  value={aiModel}
                  onChange={(e) => setAiModel(e.target.value)}
                  placeholder="点击右侧获取，或手动输入如 gpt-4o-mini"
                  autoComplete="off"
                />
                <button
                  type="button"
                  className="btn shrink-0"
                  onClick={() => void loadModels()}
                  disabled={modelsLoading || !aiBase.trim()}
                  title="从 API Base URL 的 /models 接口反向获取可用模型列表"
                >
                  {modelsLoading ? <Spinner /> : <RefreshCw className="w-4 h-4" />} 获取模型
                </button>
              </div>
              <datalist id="ai-model-list">
                {models.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
              {models.length > 0 && (
                <select
                  name="ai-model-select"
                  className="input mt-2 font-mono"
                  value={models.includes(aiModel) ? aiModel : ''}
                  onChange={(e) => {
                    if (e.target.value) setAiModel(e.target.value);
                  }}
                >
                  <option value="">— 从获取到的 {models.length} 个模型中选择 —</option>
                  {models.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              )}
              {modelsMsg ? (
                <div className={cx('text-[11px] mt-1 leading-relaxed', models.length ? 'text-muted' : 'text-badink')}>{modelsMsg}</div>
              ) : (
                <div className="text-[11px] text-muted mt-1 leading-relaxed">
                  可手动输入模型名；填好 Base URL 与 API Key 后点「获取模型」自动拉取列表（本地 Ollama 无需 Key）
                </div>
              )}
            </Field>
            <div className="sm:col-span-2">
              <Field
                label={
                  <span className="inline-flex items-center gap-1.5">
                    API Key {settings?.ai.hasKey && <span className="chip bg-oksoft text-okink">已保存</span>}
                  </span>
                }
                hint={settings?.ai.hasKey ? '已保存 Key；留空保持不变，输入新值可替换' : '仅保存在本机数据目录；本地 Ollama 等无鉴权服务可留空'}
              >
                <div className="flex gap-2">
                  <input
                    className="input font-mono"
                    type={showKey ? 'text' : 'password'}
                    value={aiKey}
                    onChange={(e) => setAiKey(e.target.value)}
                    placeholder={settings?.ai.hasKey ? '••••••••（留空保持不变）' : 'sk-...（本地 Ollama 可留空）'}
                    autoComplete="off"
                  />
                  <button className="btn shrink-0 !px-2.5" onClick={() => setShowKey((v) => !v)} title={showKey ? '隐藏' : '显示'}>
                    {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </Field>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 items-center">
            <button className="btn btn-primary btn-sm" onClick={() => void saveAi(false)} disabled={savingAi}>
              {savingAi ? <Spinner /> : <CheckCircle2 className="w-3.5 h-3.5" />} 保存 AI 配置
            </button>
            <button className="btn btn-sm" onClick={() => void testAi()} disabled={testing}>
              {testing ? <Spinner /> : <Sparkles className="w-3.5 h-3.5" />} 测试连接
            </button>
            {settings?.ai.hasKey && (
              <button className="btn btn-sm btn-danger" onClick={() => void saveAi(true)} disabled={savingAi}>
                清除已保存的 Key
              </button>
            )}
          </div>
        </div>
      )}

      {/* 数据（仅电脑端） */}
      {isLocal && (
        <div className="card p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Database className="w-4 h-4 text-primary" /> 数据备份与恢复
          </div>
          <div className="flex flex-wrap gap-2">
            <a className="btn btn-sm" href={BACKUP_URL} download>
              <Download className="w-3.5 h-3.5" /> 导出全量备份（JSON）
            </a>
            <button className="btn btn-sm" onClick={() => fileInputRef.current?.click()} disabled={importing}>
              {importing ? <Spinner /> : <Upload className="w-3.5 h-3.5" />} 导入备份
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void handleImportBackup(f);
              }}
            />
            <button className="btn btn-sm" onClick={() => void restoreBuiltin()}>
              <RefreshCw className="w-3.5 h-3.5" /> 恢复内置 30 题
            </button>
            <button className="btn btn-sm btn-danger" onClick={() => void clearCurrentProgress()} disabled={!bank}>
              <Trash2 className="w-3.5 h-3.5" /> 清空当前题库记录
            </button>
          </div>
          <div className="text-xs text-muted leading-relaxed">
            所有数据保存在本机数据目录（data.json + snapshots 自动快照，保留最近 10 份）。备份文件不包含 API Key。
            换电脑时把备份 JSON 导入新电脑即可恢复全部题库与做题记录。
          </div>
        </div>
      )}

      {/* 关于 */}
      <div className="card p-4 sm:p-5 space-y-2 text-xs text-muted leading-relaxed">
        <div className="flex items-center gap-2 text-sm font-semibold text-ink">
          <Info className="w-4 h-4 text-primary" /> 关于 QuizDeck 刷题舱
        </div>
        <div>版本 {me?.version || '1.0.0'} · 电脑端为主机（题库存储 / 文档解析 / 局域网服务），手机浏览器扫码即用。</div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 items-center">
          <span>
            <span className="kbd">1</span>–<span className="kbd">4</span> / <span className="kbd">A</span>–<span className="kbd">D</span> 选择选项
          </span>
          <span>
            <span className="kbd">←</span> <span className="kbd">→</span> 上一题 / 下一题
          </span>
          <span>
            <span className="kbd">Enter</span> 填空题提交
          </span>
          <span>
            <span className="kbd">Esc</span> 关闭弹窗
          </span>
        </div>
      </div>
    </div>
  );
}
