/**
 * Render model output as safe DOM. Never uses innerHTML: model output can
 * echo text from web pages, so it is untrusted.
 *
 * Links are only made for pages the app itself gave the model: page ids like
 * `[p4]` / `[p4, p7]`, or a URL that exactly matches one of those pages.
 * Any other URL the model writes stays plain text, so a prompt-injected page
 * can't plant a link that carries history out in its query string.
 *
 * Supports paragraphs, `-` / `1.` lists, `**bold**` and `` `code` ``.
 */

export interface PageLink {
  url: string;
  title: string;
}

export interface RenderOptions {
  /** Page id ("p4") to page. */
  resolveRef: (id: string) => PageLink | undefined;
  /** Exact URL to page, for the rare answer that writes a URL anyway. */
  resolveUrl?: (url: string) => PageLink | undefined;
  /** Builds the link element for a page (favicon, click handling). */
  link: (page: PageLink) => HTMLElement;
}

const INLINE =
  /\[(p\d+(?:\s*,\s*p\d+)*)\](?!\()|\[([^\]\n]{1,300})\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>"'`]+)|\*\*([^*\n]{1,300})\*\*|`([^`\n]{1,200})`/g;
const TRAILING = /[.,;:!?)\]]+$/;
const BULLET = /^\s*(?:[-*•]|(\d+)[.)])\s+(.*)$/;

export function renderAnswer(parent: HTMLElement, text: string, opts: RenderOptions): void {
  const blocks = text.replace(/\r\n?/g, '\n').trim().split(/\n{2,}/);
  for (const block of blocks) {
    // A block can mix a lead-in line with list items ("Other candidates:" then "- …").
    let run: string[] = [];
    let listRun = false;
    const flush = () => {
      if (run.length) parent.append(listRun ? list(run, opts) : paragraph(run, opts));
      run = [];
    };
    for (const line of block.split('\n')) {
      const isItem = BULLET.test(line);
      if (isItem !== listRun) flush();
      listRun = isItem;
      run.push(line);
    }
    flush();
  }
}

function list(lines: string[], opts: RenderOptions): HTMLElement {
  const ordered = BULLET.exec(lines[0]!)![1] !== undefined;
  const el = document.createElement(ordered ? 'ol' : 'ul');
  for (const l of lines) {
    const li = document.createElement('li');
    appendInline(li, BULLET.exec(l)![2]!, opts);
    el.append(li);
  }
  return el;
}

function paragraph(lines: string[], opts: RenderOptions): HTMLElement {
  const p = document.createElement('p');
  lines.forEach((l, i) => {
    if (i > 0) p.append(document.createElement('br'));
    appendInline(p, l, opts);
  });
  return p;
}

function appendInline(parent: HTMLElement, text: string, opts: RenderOptions): void {
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    const at = m.index ?? 0;
    if (at > last) parent.append(text.slice(last, at));
    let consumed = m[0].length;

    if (m[1] !== undefined) {
      let lastPage: PageLink | undefined;
      m[1].split(/\s*,\s*/).forEach((id, i) => {
        if (i > 0) parent.append(' ');
        lastPage = opts.resolveRef(id);
        parent.append(lastPage ? opts.link(lastPage) : `[${id}]`);
      });
      // The link already shows the title; drop it if the model wrote it again ("[p4] Title — …").
      if (lastPage?.title) consumed += repeatedTitle(text.slice(at + consumed), lastPage.title);
    } else if (m[2] !== undefined && m[3] !== undefined) {
      const page = opts.resolveUrl?.(m[3]);
      parent.append(page ? opts.link({ url: page.url, title: m[2] }) : m[2]);
    } else if (m[4] !== undefined) {
      const trail = m[4].match(TRAILING)?.[0] ?? '';
      const url = trail ? m[4].slice(0, -trail.length) : m[4];
      const page = opts.resolveUrl?.(url);
      parent.append(page ? opts.link(page) : url);
      consumed -= trail.length;
    } else if (m[5] !== undefined) {
      const b = document.createElement('strong');
      b.textContent = m[5];
      parent.append(b);
    } else if (m[6] !== undefined) {
      const c = document.createElement('code');
      c.textContent = m[6];
      parent.append(c);
    }
    last = at + consumed;
  }
  if (last < text.length) parent.append(text.slice(last));
}

/** Length of `title` repeated at the start of `rest` (after spaces or a colon), or 0. */
export function repeatedTitle(rest: string, title: string): number {
  const lead = /^[\s:]*/.exec(rest)![0].length;
  const candidate = rest.slice(lead, lead + title.length);
  return title.length > 3 && candidate.toLowerCase() === title.toLowerCase() ? lead + title.length : 0;
}

/** Answer as plain text, with page ids written out as "Title (url)", for copying. */
export function answerAsText(text: string, resolveRef: (id: string) => PageLink | undefined): string {
  return text.replace(/\[(p\d+(?:\s*,\s*p\d+)*)\](?!\()/g, (_, ids: string) =>
    ids
      .split(/\s*,\s*/)
      .map((id) => {
        const p = resolveRef(id);
        return p ? `${p.title || p.url} (${p.url})` : `[${id}]`;
      })
      .join(', '),
  );
}

/** Only http(s) URLs become links. */
export function safeHref(href: string): string | null {
  try {
    const u = new URL(href);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}
