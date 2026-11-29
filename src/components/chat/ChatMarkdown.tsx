import { cloneElement, isValidElement, type MouseEvent, type ReactElement, type ReactNode } from 'react';
import { isSafeHref } from './safeHref';

/**
 * Minimal, safe Markdown renderer for chat bubbles.
 *
 * - Builds React elements only (no innerHTML), so raw HTML in a message is shown as text, never rendered.
 * - Link targets are restricted to http(s), mailto, tel and relative paths (blocks `javascript:` etc.).
 * - Single newlines are kept as line breaks, which is what chat replies (and the "• " bullet style
 *   used by the local engine) expect.
 *
 * Supported: paragraphs, line breaks, "-", "*", "+" and "1." lists, headings, > quotes, ``` code
 * blocks, `inline code`, **bold**, __bold__, *italic*, _italic_, [label](url) and bare URLs.
 */

interface ChatMarkdownProps {
  text: string;
  /** Maps a raw URL to the href used on this site (e.g. strips our own domain). */
  normalizeUrl: (url: string) => string;
  onLinkClick: (e: MouseEvent<HTMLAnchorElement>, url: string) => void;
  /** Rendered inline at the end of the last paragraph (e.g. the streaming cursor). */
  trailing?: ReactNode;
}

const LINK_CHIP_CLASS =
  'inline-flex items-center gap-1 font-bold text-blue-700 hover:text-blue-900 bg-blue-50 hover:bg-blue-100 border border-blue-200 px-1.5 py-0.5 rounded transition-colors underline cursor-pointer text-[11px] my-0.5 break-all focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600';

// Order matters: earlier alternatives win at the same position.
const INLINE_PATTERN = new RegExp(
  [
    '`([^`\\n]+)`', // 1 inline code
    '\\[([^\\]\\n]+)\\]\\(([^)\\n]+)\\)', // 2 label, 3 url
    '\\*\\*([^*\\n]+?)\\*\\*', // 4 bold
    '__([^_\\n]+?)__', // 5 bold
    '\\*([^*\\s][^*\\n]*?)\\*', // 6 italic
    '\\b_([^_\\n]+?)_\\b', // 7 italic (not inside snake_case words)
    '((?:https?:\\/\\/|(?:www\\.)?maplewoodnj\\.gov\\/|(?:www\\.)?mapplewood-fictional-town\\.onrender\\.com\\/)[^\\s<>"{}|\\\\^`]+)', // 8 bare URL
  ].join('|'),
  'gi'
);

export default function ChatMarkdown({ text, normalizeUrl, onLinkClick, trailing }: ChatMarkdownProps) {
  const renderLink = (rawUrl: string, label: string, key: string, icon: string): ReactNode => {
    if (!isSafeHref(rawUrl)) return label;
    const href = normalizeUrl(rawUrl);
    if (!isSafeHref(href)) return label;
    return (
      <a key={key} href={href} onClick={(e) => onLinkClick(e, href)} className={LINK_CHIP_CLASS} title={`Open: ${label}`}>
        <span>
          {icon} {label}
        </span>
      </a>
    );
  };

  const renderInline = (source: string, keyPrefix: string): ReactNode[] => {
    const out: ReactNode[] = [];
    const pattern = new RegExp(INLINE_PATTERN.source, INLINE_PATTERN.flags);
    let last = 0;
    let match: RegExpExecArray | null;

    while ((match = pattern.exec(source)) !== null) {
      if (match.index > last) out.push(source.slice(last, match.index));
      const key = `${keyPrefix}-${match.index}`;

      if (match[1] !== undefined) {
        out.push(
          <code key={key} className="font-mono text-[11px] bg-slate-100 text-slate-800 px-1 rounded">
            {match[1]}
          </code>
        );
      } else if (match[2] !== undefined) {
        // [label](url "optional title") -> use the first token as the URL
        const url = match[3].trim().split(/\s+/)[0];
        out.push(renderLink(url, match[2], key, '📋'));
      } else if (match[4] !== undefined || match[5] !== undefined) {
        out.push(<strong key={key}>{renderInline(match[4] ?? match[5], key)}</strong>);
      } else if (match[6] !== undefined || match[7] !== undefined) {
        out.push(<em key={key}>{renderInline(match[6] ?? match[7], key)}</em>);
      } else if (match[8] !== undefined) {
        let url = match[8];
        const trailing = url.match(/[.,;:)!?]+$/)?.[0] ?? '';
        if (trailing) url = url.slice(0, -trailing.length);
        out.push(renderLink(url, url, key, '🔗'));
        if (trailing) out.push(trailing);
      }
      last = pattern.lastIndex;
    }
    if (last < source.length) out.push(source.slice(last));
    return out;
  };

  const renderLines = (lines: string[], keyPrefix: string): ReactNode[] =>
    lines.flatMap((line, i) => {
      const nodes = renderInline(line, `${keyPrefix}-l${i}`);
      return i < lines.length - 1 ? [...nodes, <br key={`${keyPrefix}-br${i}`} />] : nodes;
    });

  const blocks: ReactNode[] = [];
  const lines = (text || '').replace(/\r\n?/g, '\n').split('\n');
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const key = `b${i}`;

    if (!line.trim()) {
      i++;
      continue;
    }

    // ``` fenced code
    if (/^\s*```/.test(line)) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i++]);
      i++; // closing fence (or end of text while streaming)
      blocks.push(
        <pre key={key} className="font-mono text-[11px] bg-slate-100 text-slate-800 p-2 rounded-lg overflow-x-auto whitespace-pre">
          <code>{code.join('\n')}</code>
        </pre>
      );
      continue;
    }

    // Headings: rendered as a bold line (chat bubbles are too small for real heading sizes)
    const heading = line.match(/^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/);
    if (heading) {
      blocks.push(
        <p key={key} className="font-bold">
          {renderInline(heading[1], key)}
        </p>
      );
      i++;
      continue;
    }

    // Horizontal rule
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) {
      blocks.push(<hr key={key} className="border-slate-200" />);
      i++;
      continue;
    }

    // Lists
    const listItem = /^\s*([-*+]|\d{1,3}[.)])\s+(.*)$/;
    const first = line.match(listItem);
    if (first) {
      const ordered = /\d/.test(first[1]);
      const items: string[] = [];
      while (i < lines.length) {
        const m = lines[i].match(listItem);
        if (!m || /\d/.test(m[1]) !== ordered) break;
        items.push(m[2]);
        i++;
      }
      const ListTag = ordered ? 'ol' : 'ul';
      blocks.push(
        <ListTag key={key} className={`${ordered ? 'list-decimal' : 'list-disc'} pl-4 space-y-0.5`}>
          {items.map((item, idx) => (
            <li key={`${key}-${idx}`}>{renderInline(item, `${key}-${idx}`)}</li>
          ))}
        </ListTag>
      );
      continue;
    }

    // Block quote
    if (/^\s*>/.test(line)) {
      const quoted: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) quoted.push(lines[i++].replace(/^\s*>\s?/, ''));
      blocks.push(
        <blockquote key={key} className="border-l-2 border-slate-300 pl-2 text-slate-600">
          {renderLines(quoted, key)}
        </blockquote>
      );
      continue;
    }

    // Paragraph: consecutive non-blank lines that don't start another block
    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^\s*```/.test(lines[i]) &&
      !/^\s*>/.test(lines[i]) &&
      !listItem.test(lines[i]) &&
      !/^\s{0,3}#{1,6}\s+/.test(lines[i])
    ) {
      para.push(lines[i++]);
    }
    if (para.length === 0) para.push(lines[i++]); // defensive: always make progress
    blocks.push(<p key={key}>{renderLines(para, key)}</p>);
  }

  if (trailing) {
    const last = blocks[blocks.length - 1];
    if (isValidElement(last) && last.type === 'p') {
      const p = last as ReactElement<{ children?: ReactNode }>;
      blocks[blocks.length - 1] = cloneElement(p, undefined, p.props.children, trailing);
    } else {
      blocks.push(<span key="trailing">{trailing}</span>);
    }
  }

  return <div className="space-y-1.5 whitespace-normal">{blocks}</div>;
}
