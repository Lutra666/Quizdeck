export type ThemeMode = 'light' | 'dark' | 'auto';
export type ResolvedMode = 'light' | 'dark';

export interface PaletteDef {
  id: string;
  name: string;
  desc: string;
  /** [背景, 表面, 墨色, 主色] —— 配色卡预览用 */
  light: [string, string, string, string];
  dark: [string, string, string, string];
}

/**
 * 9 套配色（取自用户提供的配色参考），每套都有独立的浅色模式与深色模式：
 * 薄荷冰青/柔空蓝/深海夜蓝、克莱因蓝/凯丽黄、冷银灰/曜石黑/警戒红、青/高级黑/天蓝、
 * 马尔斯绿/杏色、机甲灰/电光蓝、石墨黑/深靛蓝/电光青、暗金/勃艮第红/岩石灰、纸墨经典。
 */
export const PALETTES: PaletteDef[] = [
  {
    id: 'qingkong',
    name: '青空',
    desc: '薄荷冰青 · 柔空蓝 · 深海夜蓝',
    light: ['#eefaf8', '#ffffff', '#28314e', '#4e77e0'],
    dark: ['#0f1526', '#1a2340', '#e9f2f4', '#7d9cf2'],
  },
  {
    id: 'klein',
    name: '克莱因蓝',
    desc: '克莱因蓝 · 凯丽黄',
    light: ['#f2f1ea', '#ffffff', '#0c1733', '#002fa7'],
    dark: ['#0a1024', '#131c3d', '#eef1f8', '#ffcf14'],
  },
  {
    id: 'obsidian',
    name: '曜石警戒',
    desc: '冷银灰 · 曜石黑 · 警戒红',
    light: ['#ecedef', '#ffffff', '#181617', '#c51e2a'],
    dark: ['#101011', '#1b1b1d', '#ededee', '#e03943'],
  },
  {
    id: 'sky',
    name: '天蓝',
    desc: '青 · 高级黑 · 天蓝',
    light: ['#eaf6fc', '#ffffff', '#0d1216', '#0095d9'],
    dark: ['#081420', '#0f2133', '#e8f4fa', '#2aa9e8'],
  },
  {
    id: 'mars',
    name: '马尔斯绿',
    desc: '马尔斯绿 · 杏色',
    light: ['#f4f1e9', '#fffdf9', '#10302e', '#01847f'],
    dark: ['#0c1918', '#132625', '#e9f2ee', '#3db4ae'],
  },
  {
    id: 'electric',
    name: '电光蓝',
    desc: '机甲灰 · 电光蓝',
    light: ['#f0f4f8', '#ffffff', '#0f171e', '#0090c8'],
    dark: ['#15161b', '#24252b', '#eef3f7', '#00d4ff'],
  },
  {
    id: 'cyan',
    name: '电光青',
    desc: '石墨黑 · 深靛蓝 · 电光青',
    light: ['#edf4f4', '#ffffff', '#13262b', '#0b9a98'],
    dark: ['#101418', '#1f2326', '#e9f1f2', '#26cdcb'],
  },
  {
    id: 'burgundy',
    name: '暗金勃艮第',
    desc: '暗金 · 勃艮第红 · 岩石灰',
    light: ['#f6f0e6', '#fffcf6', '#2c1b1d', '#8a6522'],
    dark: ['#1c0f12', '#2d171b', '#f1e5d2', '#d2a84e'],
  },
  {
    id: 'paper',
    name: '纸墨经典',
    desc: '暖纸 · 墨色 · 松绿',
    light: ['#f3eee3', '#fbf8f1', '#26221c', '#2f5d50'],
    dark: ['#1a1612', '#251f19', '#ebe3d2', '#7fb7a2'],
  },
];

export const PALETTE_IDS = PALETTES.map((p) => p.id);

export const THEME_MODES: { id: ThemeMode; label: string }[] = [
  { id: 'light', label: '浅色' },
  { id: 'dark', label: '深色' },
  { id: 'auto', label: '跟随系统' },
];

export const DEFAULT_PALETTE = 'qingkong';
export const DEFAULT_MODE: ThemeMode = 'light';

export function getPalette(id: string | undefined | null): PaletteDef {
  return PALETTES.find((p) => p.id === id) || PALETTES[0];
}

export function normalizePaletteId(id: string | undefined | null): string {
  return id && PALETTE_IDS.includes(id) ? id : DEFAULT_PALETTE;
}

export function resolveMode(mode: ThemeMode, systemDark: boolean): ResolvedMode {
  if (mode === 'auto') return systemDark ? 'dark' : 'light';
  return mode === 'dark' ? 'dark' : 'light';
}

export interface UiPrefs {
  palette: string;
  mode: ThemeMode;
  fontScale: 0 | 1 | 2;
  /** 答对后自动进入下一题（延迟 0.6s）；答错停留查看解析 */
  autoNext: boolean;
}

/** 旧版 theme id（配色与明暗耦合）→ { palette, mode } */
const LEGACY_THEME_MAP: Record<string, { palette: string; mode: ThemeMode }> = {
  qingkong: { palette: 'qingkong', mode: 'light' },
  klein: { palette: 'klein', mode: 'light' },
  obsidian: { palette: 'obsidian', mode: 'light' },
  sky: { palette: 'sky', mode: 'light' },
  mars: { palette: 'mars', mode: 'light' },
  paper: { palette: 'paper', mode: 'light' },
  electric: { palette: 'electric', mode: 'dark' },
  cyan: { palette: 'cyan', mode: 'dark' },
  burgundy: { palette: 'burgundy', mode: 'dark' },
  // v1.1 及更早
  mist: { palette: 'mars', mode: 'light' },
  indigo: { palette: 'klein', mode: 'light' },
  mint: { palette: 'qingkong', mode: 'light' },
  dusk: { palette: 'burgundy', mode: 'dark' },
  graphite: { palette: 'electric', mode: 'dark' },
  light: { palette: 'qingkong', mode: 'light' },
  dark: { palette: 'electric', mode: 'dark' },
  auto: { palette: 'qingkong', mode: 'auto' },
};

/** 读取/迁移本地外观设置：新格式 { palette, mode, fontScale }，兼容旧 { theme, fontScale } */
export function migrateUiPrefs(raw: unknown): UiPrefs {
  const out: UiPrefs = { palette: DEFAULT_PALETTE, mode: DEFAULT_MODE, fontScale: 1, autoNext: false };
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as Record<string, unknown>;
  if (r.fontScale === 0 || r.fontScale === 2) out.fontScale = r.fontScale;
  if (r.autoNext === true) out.autoNext = true;
  if (typeof r.palette === 'string' && PALETTE_IDS.includes(r.palette)) {
    out.palette = r.palette;
    out.mode = r.mode === 'dark' || r.mode === 'auto' || r.mode === 'light' ? r.mode : 'light';
    return out;
  }
  if (typeof r.theme === 'string' && LEGACY_THEME_MAP[r.theme]) {
    out.palette = LEGACY_THEME_MAP[r.theme].palette;
    out.mode = LEGACY_THEME_MAP[r.theme].mode;
  }
  return out;
}
