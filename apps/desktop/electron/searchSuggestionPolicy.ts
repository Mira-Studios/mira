/** Every engine answers in the OpenSearch format: `["typed text", ["suggestion", ...]]`. */
const SOURCES: Record<string, string> = {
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
const MAX_QUERY_LENGTH = 100;

/** Addresses, paths, emails and long pasted text are nobody else's business. */
export function isSuggestibleQuery(query: string): boolean {
  if (query.length < 2 || query.length > MAX_QUERY_LENGTH) return false;
  if (/\s/.test(query)) return !query.includes('://');
  return !/[/\\@:]|^[\d.]+$/.test(query);
}

export function searchSuggestionUrl(engine: unknown, query: unknown): string | null {
  if (typeof engine !== 'string' || !Object.hasOwn(SOURCES, engine) || typeof query !== 'string') return null;
  const text = query.trim();
  return isSuggestibleQuery(text) ? SOURCES[engine] + encodeURIComponent(text) : null;
}

export function parseSearchSuggestions(response: string): string[] {
  let list: unknown;
  try { list = JSON.parse(response)?.[1]; } catch { return []; }
  if (!Array.isArray(list)) return [];
  const suggestions = list.filter((item): item is string => typeof item === 'string')
    .map((item) => item.replace(/\s+/g, ' ').trim()).filter((item) => item && item.length <= MAX_QUERY_LENGTH);
  return [...new Set(suggestions)].slice(0, 8);
}
