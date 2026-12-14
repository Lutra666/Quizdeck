export interface ThemeDef {
  id: string;
  name: string;
  desc: string;
  dark: boolean;
  swatch: [string, string, string, string];
}

/**
 * 主题取自用户提供的配色参考：
 * 薄荷冰青/柔空蓝/深海夜蓝、克莱因蓝/凯丽黄、冷银灰/曜石黑/警戒红、青/高级黑/天蓝、
 * 马尔斯绿/杏色、机甲灰/电光蓝、石墨黑/深靛蓝/电光青、暗金/勃艮第红/岩石灰，另保留纸墨经典。
 */
export const THEMES: ThemeDef[] = [
  {
    id: 'qingkong',
    name: '青空',
    desc: '薄荷冰青 · 柔空蓝 · 深海夜蓝',
    dark: false,
    swatch: ['#eefaf8', '#ffffff', '#28314e', '#4e77e0'],
  },
  {
    id: 'klein',
    name: '克莱因蓝',
    desc: '克莱因蓝 · 凯丽黄',
    dark: false,
    swatch: ['#f2f1ea', '#ffffff', '#0c1733', '#002fa7'],
  },
  {
    id: 'obsidian',
    name: '曜石警戒',
    desc: '冷银灰 · 曜石黑 · 警戒红',
    dark: false,
    swatch: ['#ecedef', '#ffffff', '#181617', '#c51e2a'],
  },
  {
    id: 'sky',
    name: '天蓝',
    desc: '青 · 高级黑 · 天蓝',
    dark: false,
    swatch: ['#eaf6fc', '#ffffff', '#0d1216', '#0095d9'],
  },
  {
    id: 'mars',
    name: '马尔斯绿',
    desc: '马尔斯绿 · 杏色',
    dark: false,
    swatch: ['#f4f1e9', '#fffdf9', '#10302e', '#01847f'],
  },
  {
    id: 'electric',
    name: '电光蓝',
    desc: '机甲灰 · 电光蓝（深色）',
    dark: true,
    swatch: ['#15161b', '#24252b', '#eef3f7', '#00d4ff'],
  },
  {
    id: 'cyan',
    name: '电光青',
    desc: '石墨黑 · 深靛蓝 · 电光青（深色）',
    dark: true,
    swatch: ['#101418', '#1f2326', '#e9f1f2', '#26cdcb'],
  },
  {
    id: 'burgundy',
    name: '暗金勃艮第',
    desc: '暗金 · 勃艮第红 · 岩石灰（深色）',
    dark: true,
    swatch: ['#1c0f12', '#2d171b', '#f1e5d2', '#d2a84e'],
  },
  {
    id: 'paper',
    name: '纸墨经典',
    desc: '暖纸 · 墨色 · 松绿',
    dark: false,
    swatch: ['#f3eee3', '#fbf8f1', '#26221c', '#2f5d50'],
  },
];

export const THEME_IDS = THEMES.map((t) => t.id);
export const DEFAULT_THEME = 'qingkong';

export function getTheme(id: string | undefined | null): ThemeDef {
  return THEMES.find((t) => t.id === id) || THEMES[0];
}

/** 旧版主题 id 迁移到新色板 */
const LEGACY_MAP: Record<string, string> = {
  paper: 'paper',
  mist: 'mars',
  indigo: 'klein',
  mint: 'qingkong',
  dusk: 'burgundy',
  graphite: 'electric',
  light: 'qingkong',
  auto: 'qingkong',
  dark: 'electric',
};

export function migrateThemeId(id: string | undefined | null): string {
  if (id && THEME_IDS.includes(id)) return id;
  if (id && LEGACY_MAP[id]) return LEGACY_MAP[id];
  return DEFAULT_THEME;
}
