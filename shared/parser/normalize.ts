const PAGE_NOISE =
  /^\s*(第\s*\d+\s*页(\s*[,，/／]?\s*共\s*\d+\s*页)?|共\s*\d+\s*页|[-—–]\s*\d+\s*[-—–]|\d+\s*\/\s*\d+|page\s*\d+(\s*(of|\/)\s*\d+)?)\s*$/i;

export function isPageNoise(line: string): boolean {
  return PAGE_NOISE.test(line);
}

export function normalizeText(raw: string): string {
  let t = String(raw ?? '').replace(/\r\n?/g, '\n');
  t = t.replace(/[\u200b-\u200d\ufeff]/g, '');
  t = t.replace(/[\uff10-\uff19\uff21-\uff3a\uff41-\uff5a]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0xfee0)
  );
  t = t.replace(/[\u3000\u00a0]/g, ' ');
  t = t.replace(/[ \t]+$/gm, '');
  return t;
}

export function normalizeLines(raw: string): string[] {
  return normalizeText(raw)
    .split('\n')
    .map((l) => l.replace(/[ \t]+$/g, ''))
    .filter((l) => !isPageNoise(l));
}

const CJK_RE = /[\u3000-\u303f\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]/;

export function isCjkEdge(s: string): boolean {
  return CJK_RE.test(s.slice(0, 1)) || CJK_RE.test(s.slice(-1));
}

/** Merge soft-wrapped lines: blank lines become paragraph breaks; CJK boundaries join without space; code fences keep newlines. */
export function smartJoinLines(lines: string[]): string {
  const out: string[] = [];
  let inFence = false;
  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+$/, '');
    const trimmed = line.trim();
    if (/^```/.test(trimmed)) {
      inFence = !inFence;
      out.push('\n' + trimmed + '\n');
      continue;
    }
    if (inFence) {
      out.push(line + '\n');
      continue;
    }
    if (trimmed === '') {
      if (out.length && out[out.length - 1] !== '\n') out.push('\n');
      continue;
    }
    if (out.length === 0) {
      out.push(trimmed);
      continue;
    }
    const prev = out[out.length - 1];
    if (prev === '\n') {
      out.push(trimmed);
      continue;
    }
    if (prev.endsWith('\n')) {
      out.push(trimmed);
      continue;
    }
    const prevTail = prev.slice(-1);
    const nextHead = trimmed.slice(0, 1);
    if (/[。？！?!；;：:]$/.test(prev) && !/^[a-zA-Z0-9]/.test(nextHead)) {
      out.push('\n' + trimmed);
    } else if (CJK_RE.test(prevTail) || CJK_RE.test(nextHead)) {
      out.push(trimmed);
    } else {
      out.push(' ' + trimmed);
    }
  }
  return out
    .join('')
    .replace(/\n{2,}/g, '\n')
    .trim();
}
