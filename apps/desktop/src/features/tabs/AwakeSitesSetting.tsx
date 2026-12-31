import { useState } from 'react';
import { X } from 'lucide-react';
import { saveBrowserSettings } from '../settings/browserSettings';
import { useSidebarSettings } from '../sidebar/useSidebarSettings';
import { isAwakeSite, siteHost } from './awakeSites';
import { useTabs } from './TabsProvider';

/** Settings row for sites whose tabs never sleep. */
export default function AwakeSitesSetting() {
  const { awakeSites } = useSidebarSettings();
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const add = () => {
    const host = siteHost(draft);
    if (!host) { setError('Enter a site, such as example.com.'); return; }
    saveBrowserSettings({ awakeSites: [...awakeSites, host] });
    setDraft('');
    setError('');
  };
  return <>
    <form className="settings-setting-row" onSubmit={(event) => { event.preventDefault(); add(); }}>
      <label htmlFor="awake-site" className="settings-setting-meta">
        <span className="settings-setting-label">Never sleep these sites</span>
        <span className="settings-setting-description">Their tabs stay active in the background, such as chat or music. They keep using memory while open.</span>
        {error && <span className="settings-setting-description" role="alert">{error}</span>}
      </label>
      <div className="settings-inline-controls settings-setting-control settings-setting-control-right">
        <input id="awake-site" type="text" className="theme-input settings-select-input" placeholder="example.com" autoComplete="off" spellCheck={false}
          value={draft} onChange={(event) => { setDraft(event.target.value); setError(''); }} />
        <button type="submit" className="theme-btn theme-btn-nav settings-btn-pad" disabled={!draft.trim()}>Add</button>
      </div>
    </form>
    {awakeSites.map((site) => (
      <div className="settings-setting-row" key={site} data-awake-site={site}>
        <span className="settings-setting-label">{site}</span>
        <button type="button" className="theme-btn theme-btn-nav settings-setting-control" aria-label={`Let ${site} sleep`} title="Remove"
          onClick={() => saveBrowserSettings({ awakeSites: awakeSites.filter((item) => item !== site) })}><X size={15} aria-hidden="true" /></button>
      </div>
    ))}
  </>;
}

/** Keeps a minimized window loaded while it holds a tab that should stay awake. */
export function AwakeWindowMarker() {
  const { tabs } = useTabs();
  const { awakeSites } = useSidebarSettings();
  return tabs.some((tab) => isAwakeSite(tab.url, awakeSites)) ? <span hidden data-mira-prevent-suspension="true" /> : null;
}
