export type PendingOpInput =
  | { kind: 'answers'; bankId: string; items: { questionId: string; answer: unknown }[] }
  | { kind: 'fav'; bankId: string; questionId: string };

export type PendingOp = PendingOpInput & { id: string; ts: number };

const KEY = 'quizdeck_pending_ops_v1';

export function loadQueue(): PendingOp[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? (arr as PendingOp[]) : [];
  } catch {
    return [];
  }
}

function saveQueue(q: PendingOp[]): void {
  try {
    if (q.length) localStorage.setItem(KEY, JSON.stringify(q));
    else localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

export function queueSize(): number {
  return loadQueue().length;
}

export function enqueueOp(op: PendingOpInput): number {
  const q = loadQueue();
  const full: PendingOp = { ...op, id: `op_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`, ts: Date.now() };
  q.push(full);
  saveQueue(q);
  return q.length;
}

export async function flushOps(send: (op: PendingOp) => Promise<boolean>): Promise<number> {
  const q = loadQueue();
  if (!q.length) return 0;
  let idx = 0;
  for (; idx < q.length; idx++) {
    let ok = false;
    try {
      ok = await send(q[idx]);
    } catch {
      ok = false;
    }
    if (!ok) break;
  }
  const remaining = q.slice(idx);
  saveQueue(remaining);
  return remaining.length;
}

export function countPending(): number {
  return queueSize();
}
