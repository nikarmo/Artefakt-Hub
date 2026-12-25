// Small Markdown reader for release notes. It returns data, never HTML, so notes written by
// strangers cannot inject anything into the page.

export type Inline =
  { type: 'text' | 'bold' | 'code'; text: string } | { type: 'link'; text: string; url: string };

export type Block =
  | { type: 'heading' | 'paragraph'; content: Inline[] }
  | { type: 'item'; depth: number; content: Inline[] }
  | { type: 'code'; text: string };

/** Long GitHub addresses become "#12" or a short commit id. */
function linkLabel(url: string): string {
  const issue = url.match(/^https:\/\/github\.com\/[^/]+\/[^/]+\/(?:pull|issues)\/(\d+)$/);
  if (issue) return `#${issue[1]}`;
  const commit = url.match(/^https:\/\/github\.com\/[^/]+\/[^/]+\/commit\/([0-9a-f]{7})/);
  if (commit) return commit[1];
  const compare = url.match(/^https:\/\/github\.com\/[^/]+\/[^/]+\/compare\/(.+)$/);
  return compare ? compare[1] : url.replace(/^https:\/\//, '');
}

const INLINE_RE =
  /`([^`]+)`|\*\*(.+?)\*\*|__(.+?)__|\[([^\]]+)\]\((https:\/\/[^\s)]+)[^)]*\)|(https:\/\/[^\s<>)\]*]+)/g;

export function parseInline(source: string): Inline[] {
  const text = source
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/<(https:\/\/[^>\s]+)>/g, '$1')
    .replace(/<\/?[a-z][^>]*>/gi, '');
  const result: Inline[] = [];
  let last = 0;
  for (const match of text.matchAll(INLINE_RE)) {
    if (match.index > last) result.push({ type: 'text', text: text.slice(last, match.index) });
    last = match.index + match[0].length;
    const [, code, bold, boldAlt, label, url, bareUrl] = match;
    if (code) result.push({ type: 'code', text: code });
    else if (bold || boldAlt) {
      const inner = parseInline(bold || boldAlt);
      result.push(
        ...inner.map((part) => (part.type === 'text' ? { ...part, type: 'bold' as const } : part)),
      );
    } else if (url) result.push({ type: 'link', text: label.replace(/[*_`]/g, ''), url });
    else if (bareUrl) {
      const clean = bareUrl.replace(/[.,;:!?]+$/, '');
      last -= bareUrl.length - clean.length;
      result.push({ type: 'link', text: linkLabel(clean), url: clean });
    }
  }
  if (last < text.length) result.push({ type: 'text', text: text.slice(last) });
  return result;
}

export function parseMarkdown(source: string): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  let code: string[] | null = null;
  const add = (type: 'heading' | 'paragraph', text: string) => {
    const content = parseInline(text);
    if (content.some((part) => part.text.trim())) blocks.push({ type, content });
  };
  const flush = () => {
    if (paragraph.length > 0) add('paragraph', paragraph.join(' '));
    paragraph = [];
  };

  for (const line of source.replace(/<!--[\s\S]*?(-->|$)/g, '').split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) {
      if (code) {
        blocks.push({ type: 'code', text: code.join('\n') });
        code = null;
      } else {
        flush();
        code = [];
      }
      continue;
    }
    if (code) {
      code.push(line);
      continue;
    }
    const heading = line.match(/^\s{0,3}#{1,6}\s+(.*?)\s*#*$/);
    const item = line.match(/^(\s*)(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(.*)$/);
    if (!line.trim() || /^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      flush();
    } else if (heading) {
      flush();
      add('heading', heading[1]);
    } else if (item) {
      flush();
      const content = parseInline(item[2]);
      if (content.some((part) => part.text.trim())) {
        blocks.push({ type: 'item', depth: Math.min(2, Math.floor(item[1].length / 2)), content });
      }
    } else {
      paragraph.push(line.replace(/^\s*>\s?/, '').trim());
    }
  }
  if (code) blocks.push({ type: 'code', text: code.join('\n') });
  flush();
  return blocks;
}
