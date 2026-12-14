export interface ThemeDef {
  id: string;
  name: string;
  desc: string;
  dark: boolean;
  swatch: [string, string, string, string];
}

export const THEMES: ThemeDef[] = [
  {
    id: 'paper',
    name: '宣纸墨韵',
    desc: '暖纸 · 墨色 · 松绿',
    dark: false,
    swatch: ['#f3eee3', '#fbf8f1', '#26221c', '#2f5d50'],
  },
  {
    id: 'mist',
    name: '远山青',
    desc: '雾青纸 · 黛绿',
    dark: false,
    swatch: ['#edf3f1', '#fafdfc', '#1b2a28', '#2f6f6a'],
  },
  {
    id: 'indigo',
    name: '靛蓝书卷',
    desc: '冷白纸 · 海军蓝',
    dark: false,
    swatch: ['#eff2f8', '#fcfdff', '#1a2233', '#2c4a7c'],
  },
  {
    id: 'mint',
    name: '豆沙护眼',
    desc: '豆绿纸 · 深松绿',
    dark: false,
    swatch: ['#e1eee2', '#f3f9f3', '#1c2b20', '#2f6b45'],
  },
  {
    id: 'dusk',
    name: '夜读墨蓝',
    desc: '墨蓝底 · 暖琥珀',
    dark: true,
    swatch: ['#10161f', '#18202c', '#e6e0d2', '#d9a441'],
  },
  {
    id: 'graphite',
    name: '石墨夜',
    desc: '炭灰底 · 沙色',
    dark: true,
    swatch: ['#151514', '#1f1f1d', '#e9e6df', '#d9d2c3'],
  },
];

export const THEME_IDS = THEMES.map((t) => t.id);
export const DEFAULT_THEME = 'paper';

export function getTheme(id: string | undefined | null): ThemeDef {
  return THEMES.find((t) => t.id === id) || THEMES[0];
}

/** 兼容旧版设置：'light' / 'auto' → paper，'dark' → dusk */
export function migrateThemeId(id: string | undefined | null): string {
  if (id && THEME_IDS.includes(id)) return id;
  if (id === 'dark') return 'dusk';
  return DEFAULT_THEME;
}
