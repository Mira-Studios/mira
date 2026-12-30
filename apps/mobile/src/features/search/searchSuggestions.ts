import type { SearchEngine } from '../settings/browserSettings';

const TIMEOUT_MS = 3000;
const MAX_RESPONSE_LENGTH = 64 * 1024;
const MAX_QUERY_LENGTH = 100;

/** Every engine answers in the OpenSearch format: `["typed text", ["suggestion", ...]]`. */
const SOURCES: Record<SearchEngine, string> = {
  google: 'https://suggestqueries.google.com/complete/search?client=firefox&q=',
  duckduckgo: 'https://duckduckgo.com/ac/?type=list&q=',
  bing: 'https://www.bing.com/osjson.aspx?query=',
  yahoo: 'https://search.yahoo.com/sugg/ff?output=fxjson&command=',
  startpage: 'https://www.startpage.com/osuggestions?q=',
  qwant: 'https://api.qwant.com/v3/suggest?client=opensearch&q=',
  yandex: 'https://suggest.yandex.com/suggest-ff.cgi?part=',
  brave: 'https://search.brave.com/api/suggest?q=',
  ecosia: 'https://ac.ecosia.org/?type=list&q=',
};

/** Addresses, paths, emails and long pasted text are nobody else's business. */
export function isSuggestibleQuery(query: string): boolean {
  if (query.length < 2 || query.length > MAX_QUERY_LENGTH) return false;
  if (/\s/.test(query)) return !query.includes('://');
  return !/[/\\@:]|^[\d.]+$/.test(query);
}

export function parseSearchSuggestions(response: string): string[] {
  let list: unknown;
  try { list = JSON.parse(response)?.[1]; } catch { return []; }
  if (!Array.isArray(list)) return [];
  const suggestions = list.filter((item): item is string => typeof item === 'string')
    .map((item) => item.replace(/\s+/g, ' ').trim()).filter((item) => item && item.length <= MAX_QUERY_LENGTH);
  return [...new Set(suggestions)].slice(0, 8);
}

export async function fetchSearchSuggestions(
  engine: SearchEngine,
  query: string,
  signal?: AbortSignal,
): Promise<string[]> {
  const text = query.trim();
  if (!Object.hasOwn(SOURCES, engine) || !isSuggestibleQuery(text)) return [];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort);
  try {
    // Without cookies, the engine cannot tie half-typed searches to an account.
    const response = await fetch(SOURCES[engine] + encodeURIComponent(text), {
      credentials: 'omit',
      signal: controller.signal,
    });
    const body = response.ok ? await response.text() : '';
    return body.length <= MAX_RESPONSE_LENGTH ? parseSearchSuggestions(body) : [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}
