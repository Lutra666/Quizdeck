import React from 'react';

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const re = /`([^`\n]+)`|\*\*(?=\S)([^\n]*?\S)\*\*/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) nodes.push(text.slice(last, m.index));
    if (m[1] !== undefined) {
      nodes.push(
        <code key={`${keyPrefix}c${k++}`} className="rich-code-inline">
          {m[1]}
        </code>
      );
    } else if (m[2] !== undefined) {
      nodes.push(<strong key={`${keyPrefix}b${k++}`}>{renderInline(m[2], `${keyPrefix}b${k}_`)}</strong>);
    }
    last = re.lastIndex;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

/**
 * 安全富文本：先作为纯文本切分，再生成 DOM 节点（不使用 innerHTML）。
 * 支持 ``` 代码块、`行内代码`、**加粗**。
 */
export function RichText({
  text,
  className,
  inline,
}: {
  text: string;
  className?: string;
  inline?: boolean;
}) {
  const src = String(text ?? '');
  if (!/```|`|\*\*/.test(src)) {
    if (inline) return <span className={className}>{src}</span>;
    return <div className={`whitespace-pre-wrap break-words ${className || ''}`}>{src}</div>;
  }
  const lines = src.split('\n');
  const blocks: React.ReactNode[] = [];
  let buf: string[] = [];
  let key = 0;
  let inFence = false;
  let fenceLang = '';
  let codeLines: string[] = [];

  const flushText = () => {
    if (!buf.length) return;
    blocks.push(<React.Fragment key={`t${key++}`}>{renderInline(buf.join('\n'), `t${key}_`)}</React.Fragment>);
    buf = [];
  };
  const flushCode = () => {
    blocks.push(
      <pre key={`p${key++}`} className="rich-pre" data-lang={fenceLang || undefined}>
        <code>{codeLines.join('\n')}</code>
      </pre>
    );
    codeLines = [];
    fenceLang = '';
  };

  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      if (inFence) {
        flushCode();
        inFence = false;
      } else {
        flushText();
        inFence = true;
        fenceLang = line.trim().slice(3).trim();
      }
      continue;
    }
    if (inFence) codeLines.push(line);
    else buf.push(line);
  }
  if (inFence) {
    // 未闭合代码块按普通文本处理
    buf.push('```' + fenceLang);
    buf.push(...codeLines);
    flushText();
  } else {
    flushText();
  }

  if (inline) return <span className={className}>{blocks}</span>;
  return <div className={`whitespace-pre-wrap break-words ${className || ''}`}>{blocks}</div>;
}
