export interface SavedHost {
  url: string;
  name: string;
  token: string;
  lastConnectedAt?: number;
}

const KEY = 'quizdeck_saved_hosts_v1';

export function normalizeOrigin(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

/** 规范化用户输入的电脑地址：192.168.1.5:47800 → http://192.168.1.5:47800；无法识别返回空串 */
export function normalizeHostInput(text: string): string {
  let t = String(text || '').trim();
  if (!t) return '';
  if (!/^https?:\/\//i.test(t)) t = `http://${t}`;
  try {
    return new URL(t).origin;
  } catch {
    return '';
  }
}

/** 解析电脑端复制的直达链接：http://IP:port/?token=xxx → { url, token } */
export function parseDirectLink(text: string): { url: string; token: string } | null {
  try {
    const u = new URL(String(text || '').trim());
    const token = (u.searchParams.get('token') || '').trim();
    if (!token) return null;
    return { url: u.origin, token };
  } catch {
    return null;
  }
}

export function loadHosts(): SavedHost[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr
      .filter((h) => h && typeof h.url === 'string' && typeof h.token === 'string' && h.url && h.token)
      .map((h) => ({ url: normalizeOrigin(h.url), name: String(h.name || h.url), token: String(h.token), lastConnectedAt: typeof h.lastConnectedAt === 'number' ? h.lastConnectedAt : undefined }))
      .filter((h) => !!h.url);
  } catch {
    return [];
  }
}

function persist(list: SavedHost[]): void {
  try {
    if (list.length) localStorage.setItem(KEY, JSON.stringify(list));
    else localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

/** 新增/更新已配对主机（同一地址去重），最近连接的排最前 */
export function saveHost(host: SavedHost): SavedHost[] {
  const url = normalizeOrigin(host.url);
  if (!url || !host.token) return loadHosts();
  const rest = loadHosts().filter((h) => h.url !== url);
  const merged: SavedHost = {
    url,
    name: host.name || url,
    token: host.token,
    lastConnectedAt: host.lastConnectedAt,
  };
  const list = [merged, ...rest].sort((a, b) => (b.lastConnectedAt || 0) - (a.lastConnectedAt || 0));
  persist(list);
  return list;
}

export function removeHost(url: string): SavedHost[] {
  const target = normalizeOrigin(url);
  const list = loadHosts().filter((h) => h.url !== target);
  persist(list);
  return list;
}

export function touchHost(url: string, name?: string): SavedHost[] {
  const target = normalizeOrigin(url);
  const cur = loadHosts().find((h) => h.url === target);
  if (!cur) return loadHosts();
  return saveHost({ ...cur, name: name || cur.name, lastConnectedAt: Date.now() });
}

export type HostStatus = 'checking' | 'online' | 'offline' | 'invalid';

/** 探测已保存主机是否在线 / 凭据是否仍有效（依赖服务端 CORS） */
export async function probeHost(host: SavedHost): Promise<{ status: HostStatus; serverName?: string }> {
  try {
    const res = await fetch(`${host.url}/api/me`, {
      headers: { 'X-Device-Token': host.token },
      signal: AbortSignal.timeout(4000),
    });
    if (res.status === 401) return { status: 'invalid' };
    if (!res.ok) return { status: 'offline' };
    const data = (await res.json()) as { deviceId?: string; serverName?: string };
    if (data && data.deviceId) return { status: 'online', serverName: data.serverName };
    return { status: 'invalid' };
  } catch {
    return { status: 'offline' };
  }
}
