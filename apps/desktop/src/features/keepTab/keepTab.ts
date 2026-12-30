import type { Tab } from '../tabs/types';

/**
 * Checks whether a URL points to the configured new-tab experience.
 */
export function isNewTabUrl(url: string, defaultTabUrl: string): boolean {
  const normalized = url.trim().toLowerCase();
  return normalized === 'mira://newtab' || normalized === defaultTabUrl.trim().toLowerCase();
}

/**
 * An empty new tab is on the New Tab page with no history to go back or forward to.
 */
export function isEmptyNewTab(tab: Pick<Tab, 'url' | 'history' | 'historyIndex'>, newTabPage: string): boolean {
  return isNewTabUrl(tab.url, newTabPage) && tab.historyIndex <= 0 && tab.history.length <= 1;
}
