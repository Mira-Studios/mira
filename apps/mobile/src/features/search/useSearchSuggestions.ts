import { useEffect, useMemo, useState } from 'react';
import { isAddressInput } from '../tabs/TabsProvider';
import { getBrowserSettings, parseSearchInput } from '../settings/browserSettings';
import { fetchSearchSuggestions } from './searchSuggestions';

const TYPING_PAUSE_MS = 150;
const MAX_SUGGESTIONS = 5;

export type SearchSuggestionRow = { title: string; value: string };

/** Asks the chosen search engine what people search for, if turned on. Never in private tabs. */
export function useSearchSuggestions(text: string, active: boolean, isPrivate: boolean): SearchSuggestionRow[] {
  const [result, setResult] = useState<{ query: string; prefix: string; suggestions: string[] } | null>(null);
  const input = text.trim();
  useEffect(() => {
    if (!active) { setResult(null); return; }
    const settings = getBrowserSettings();
    if (!settings.searchSuggestions || isPrivate || !input || isAddressInput(input)) return;
    const { query, engine } = parseSearchInput(input, settings.searchEngine, settings.searchEngineShortcutsEnabled,
      settings.searchEngineShortcutPrefix, settings.searchEngineShortcutChars);
    // Keep an engine shortcut such as "!d", so the suggestion opens in the same engine.
    const prefix = input.endsWith(query) ? input.slice(0, input.length - query.length) : '';
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void fetchSearchSuggestions(engine, query, controller.signal).then((suggestions) => {
        if (!controller.signal.aborted) setResult({ query, prefix, suggestions });
      });
    }, TYPING_PAUSE_MS);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [input, active, isPrivate]);

  return useMemo(() => {
    if (!result || !active || !input || isPrivate || isAddressInput(input) || !getBrowserSettings().searchSuggestions) return [];
    // While new suggestions load, keep the ones that still fit, so the list does not flicker.
    const isCurrent = input === result.prefix + result.query;
    return result.suggestions
      .map((suggestion) => ({ title: suggestion, value: result.prefix + suggestion }))
      .filter(({ title, value }) => value.toLowerCase() !== input.toLowerCase() && !isAddressInput(title)
        && (isCurrent || value.toLowerCase().startsWith(input.toLowerCase())))
      .slice(0, MAX_SUGGESTIONS);
  }, [result, input, active, isPrivate]);
}
