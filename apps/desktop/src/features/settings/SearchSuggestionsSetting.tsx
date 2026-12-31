import { useSidebarSettings } from '../sidebar/useSidebarSettings';
import { saveBrowserSettings } from './browserSettings';

export default function SearchSuggestionsSetting() {
  const { searchSuggestions } = useSidebarSettings();
  return (
    <label htmlFor="search-suggestions" className="settings-setting-row">
      <span className="settings-setting-meta">
        <span className="settings-setting-label">Show search suggestions</span>
        <span className="settings-setting-description">Sends what you type in the address bar to your search engine as you type. Addresses are not sent, and private windows never send anything.</span>
      </span>
      <input id="search-suggestions" type="checkbox" className="settings-toggle settings-setting-control" checked={searchSuggestions}
        onChange={(event) => saveBrowserSettings({ searchSuggestions: event.currentTarget.checked })} />
    </label>
  );
}
