import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { darkPageHost, findLightSite, isDarkTime, msUntilNextChange, type DarkPagesWhen } from '../../../electron/darkPagesPolicy';
import { electron } from '../../electronBridge';
import { saveBrowserSettings } from '../settings/browserSettings';
import { useSidebarSettings } from '../sidebar/useSidebarSettings';

/** Whether websites are darkened right now, which follows the schedule. */
export function useDarkPagesActive(): boolean {
  const { darkPages, darkPagesWhen, darkPagesFrom, darkPagesTo } = useSidebarSettings();
  const [scheduled, setScheduled] = useState(false);
  useEffect(() => {
    if (!darkPages || darkPagesWhen === 'always') return;
    if (darkPagesWhen === 'system') {
      const query = window.matchMedia('(prefers-color-scheme: dark)');
      const update = () => setScheduled(query.matches);
      update();
      query.addEventListener('change', update);
      return () => query.removeEventListener('change', update);
    }
    let timer = 0;
    const update = () => {
      const now = new Date();
      setScheduled(isDarkTime(now, darkPagesFrom, darkPagesTo));
      window.clearTimeout(timer);
      timer = window.setTimeout(update, msUntilNextChange(now, darkPagesFrom, darkPagesTo));
    };
    update();
    window.addEventListener('focus', update);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, [darkPages, darkPagesWhen, darkPagesFrom, darkPagesTo]);
  return darkPages && (darkPagesWhen === 'always' || scheduled);
}

/** Tells the main process which websites this window darkens. */
export function DarkPagesSync() {
  const { lightSites } = useSidebarSettings();
  const active = useDarkPagesActive();
  const sites = lightSites.join();
  useEffect(() => {
    void electron?.ipcRenderer.invoke('dark-pages-update', active, sites.split(',')).catch(() => undefined);
  }, [active, sites]);
  return null;
}

/** Switch for the current site, shown in its site panel while dark mode is on. */
export function DarkSiteSwitch({ url }: { url: string }) {
  const { lightSites } = useSidebarSettings();
  const active = useDarkPagesActive();
  const host = darkPageHost(url);
  if (!active || !host) return null;
  const lightSite = findLightSite(url, lightSites);
  return (
    <label className="settings-setting-row" htmlFor="dark-site">
      <span className="settings-setting-label">Dark mode on this site</span>
      <input id="dark-site" type="checkbox" className="settings-toggle settings-setting-control" checked={!lightSite}
        onChange={() => saveBrowserSettings({ lightSites: lightSite ? lightSites.filter((site) => site !== lightSite) : [...lightSites, host] })} />
    </label>
  );
}

export function DarkPagesSetting() {
  const { darkPages, darkPagesWhen, darkPagesFrom, darkPagesTo, lightSites } = useSidebarSettings();
  return <>
    <label htmlFor="dark-pages" className="settings-setting-row">
      <span className="settings-setting-meta">
        <span className="settings-setting-label">Dark mode for all sites</span>
        <span className="settings-setting-description">
          Darkens websites that have no dark theme. If one looks wrong, turn it off for that site with the icon next to its address.
        </span>
      </span>
      <input id="dark-pages" type="checkbox" className="settings-toggle settings-setting-control" checked={darkPages}
        onChange={(event) => saveBrowserSettings({ darkPages: event.currentTarget.checked })} />
    </label>
    {darkPages && <>
      <div className="settings-setting-row">
        <label htmlFor="dark-pages-when" className="settings-setting-meta">
          <span className="settings-setting-label">Turn on</span>
        </label>
        <select id="dark-pages-when" value={darkPagesWhen} className="theme-input settings-select-input settings-select-limit settings-setting-control"
          onChange={(event) => saveBrowserSettings({ darkPagesWhen: event.currentTarget.value as DarkPagesWhen })}>
          <option value="always">Always</option>
          <option value="evening">In the evening</option>
          <option value="system">When the system is dark</option>
        </select>
      </div>
      {darkPagesWhen === 'evening' && <>
        <div className="settings-setting-row">
          <label htmlFor="dark-pages-from" className="settings-setting-meta">
            <span className="settings-setting-label">From</span>
          </label>
          <input id="dark-pages-from" type="time" defaultValue={darkPagesFrom} className="theme-input settings-number-input settings-setting-control"
            onChange={(event) => { if (event.currentTarget.value) saveBrowserSettings({ darkPagesFrom: event.currentTarget.value }); }} />
        </div>
        <div className="settings-setting-row">
          <label htmlFor="dark-pages-to" className="settings-setting-meta">
            <span className="settings-setting-label">To</span>
          </label>
          <input id="dark-pages-to" type="time" defaultValue={darkPagesTo} className="theme-input settings-number-input settings-setting-control"
            onChange={(event) => { if (event.currentTarget.value) saveBrowserSettings({ darkPagesTo: event.currentTarget.value }); }} />
        </div>
      </>}
    </>}
    {darkPages && lightSites.map((site) => (
      <div className="settings-setting-row" key={site} data-light-site={site}>
        <span className="settings-setting-meta">
          <span className="settings-setting-label">{site}</span>
          <span className="settings-setting-description">Not darkened</span>
        </span>
        <button type="button" className="theme-btn theme-btn-nav settings-setting-control" aria-label={`Darken ${site} again`} title="Remove"
          onClick={() => saveBrowserSettings({ lightSites: lightSites.filter((item) => item !== site) })}><X size={15} aria-hidden="true" /></button>
      </div>
    ))}
  </>;
}
