import { clip } from './urls';

export interface PageRef {
  id: string;
  url: string;
  title: string;
}

/**
 * Short ids ("p1", "p2", …) for pages shown to the AI during one conversation.
 * The AI sees and cites ids instead of full URLs, which saves tokens, keeps
 * query strings (session tokens, search state) off the wire, and means the
 * AI cannot invent a link: the app turns ids back into URLs.
 */
export class PageRefs {
  private pagesByUrl = new Map<string, PageRef>();
  private byId = new Map<string, PageRef>();
  private shown = new Set<string>();

  ref(url: string, title: string): PageRef {
    let r = this.pagesByUrl.get(url);
    if (!r) {
      r = { id: `p${this.byId.size + 1}`, url, title };
      this.pagesByUrl.set(url, r);
      this.byId.set(r.id, r);
    } else if (title) {
      r.title = title;
    }
    return r;
  }

  get(id: string): PageRef | undefined {
    return this.byId.get(id.trim().toLowerCase());
  }

  /** The page with exactly this URL, if the model has been shown it. */
  byUrl(url: string): PageRef | undefined {
    return this.pagesByUrl.get(url);
  }

  /** True the first time a page's details are sent; later results can just repeat the id. */
  markShown(id: string): boolean {
    if (this.shown.has(id)) return false;
    this.shown.add(id);
    return true;
  }

  /**
   * Call before a run; call the returned function if the run fails. Results
   * from a failed run never reach the saved conversation, so the AI must not
   * be told later that those pages were "listed earlier".
   */
  checkpoint(): () => void {
    const before = new Set(this.shown);
    return () => {
      this.shown = before;
    };
  }
}

/** "https://www.example.com/a/b?x=1#y" -> "example.com/a/b". Never includes the query string. */
export function shortUrl(url: string, max = 48): string {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, '');
    const path = u.pathname === '/' ? '/' : u.pathname.replace(/\/$/, '');
    return clip(host + path, max);
  } catch {
    return clip(url, max);
  }
}
