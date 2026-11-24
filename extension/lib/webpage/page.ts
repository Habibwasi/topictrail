// The only code that reads a web page's metadata (BAC-49 R-20). It reads `document.title`
// and four elements in `<head>`, nothing else: no body text, no form values (R-16).

const MAX_TITLE = 1000;
const MAX_DESCRIPTION = 5000;

export interface ReadOptions {
  /** True after an in-page navigation: the meta tags may still describe the first page. */
  afterNavigation: boolean;
}

function metaContent(doc: Document, selector: string): string {
  return doc.head?.querySelector<HTMLMetaElement>(selector)?.content?.trim() ?? '';
}

/** `og:title`, else `document.title`, whitespace collapsed; only `document.title` after navigation (R-14). */
export function readTitle({ afterNavigation }: ReadOptions, doc: Document = document): string | null {
  const og = afterNavigation ? '' : metaContent(doc, 'meta[property="og:title"]');
  const title = (og || doc.title).replace(/\s+/g, ' ').trim();
  return title ? title.slice(0, MAX_TITLE) : null;
}

/** `og:description`, else `meta[name="description"]`; omitted when empty or after navigation (R-15). */
export function readDescription({ afterNavigation }: ReadOptions, doc: Document = document): string | undefined {
  if (afterNavigation) return undefined;
  const text = metaContent(doc, 'meta[property="og:description"]') || metaContent(doc, 'meta[name="description"]');
  return text ? text.slice(0, MAX_DESCRIPTION) : undefined;
}

/** The raw `href` of `link[rel="canonical"]`; `articleSourceUrl` decides whether to use it (R-13). */
export function readCanonical(doc: Document = document): string | null {
  return doc.head?.querySelector('link[rel="canonical"]')?.getAttribute('href')?.trim() || null;
}
