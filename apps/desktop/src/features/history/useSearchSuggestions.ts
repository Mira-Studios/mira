import { useEffect, useMemo, useState } from 'react';
import { electron } from '../../electronBridge';
import { getBrowserSettings, parseSearchInput } from '../settings/browserSettings';
import { getAddressUrl } from './addressInput';
import type { AddressSuggestion } from './addressSuggestions';

const TYPING_PAUSE_MS = 120;
const MAX_SUGGESTIONS = 5;

/** Asks the chosen search engine what people search for, if turned on. Never in private windows. */
export function useSearchSuggestions(input: string, active: boolean): AddressSuggestion[] {
  const [result, setResult] = useState<{ query: string; prefix: string; suggestions: string[] } | null>(null);
  const text = input.trim();
  useEffect(() => {
    const ipc = electron?.ipcRenderer;
    if (!active) { setResult(null); return; }
    if (!ipc || electron?.isPrivate || !text || getAddressUrl(text)) return;
    const settings = getBrowserSettings();
    if (!settings.searchSuggestions) return;
    const { query, engine } = parseSearchInput(text, settings.searchEngine, settings.searchEngineShortcutsEnabled,
      settings.searchEngineShortcutPrefix, settings.searchEngineShortcutChars);
    // Keep an engine shortcut such as "!d", so the suggestion opens in the same engine.
    const prefix = text.endsWith(query) ? text.slice(0, text.length - query.length) : '';
    let canceled = false;
    const timer = window.setTimeout(() => {
      void ipc.invoke<string[]>('search-suggestions', engine, query)
        .then((suggestions) => { if (!canceled) setResult({ query, prefix, suggestions }); }).catch(() => undefined);
    }, TYPING_PAUSE_MS);
    return () => { canceled = true; window.clearTimeout(timer); };
  }, [text, active]);

  return useMemo(() => {
    if (!result || !text || getAddressUrl(text)) return [];
    // While new suggestions load, keep the ones that still fit, so the list does not flicker.
    const isCurrent = text === result.prefix + result.query;
    return result.suggestions
      .map((suggestion) => ({ title: suggestion, value: result.prefix + suggestion, kind: 'search' as const }))
      .filter(({ title, value }) => value.toLowerCase() !== text.toLowerCase() && !getAddressUrl(title)
        && (isCurrent || value.toLowerCase().startsWith(text.toLowerCase())))
      .slice(0, MAX_SUGGESTIONS);
  }, [result, text]);
}
