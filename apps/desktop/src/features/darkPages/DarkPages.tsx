import { useEffect } from 'react';
import { X } from 'lucide-react';
import { darkPageHost, findLightSite } from '../../../electron/darkPagesPolicy';
import { electron } from '../../electronBridge';
import { saveBrowserSettings } from '../settings/browserSettings';
import { useSidebarSettings } from '../sidebar/useSidebarSettings';

/** Tells the main process which websites this window darkens. */
export function DarkPagesSync() {
  const { darkPages, lightSites } = useSidebarSettings();
  const sites = lightSites.join();
  useEffect(() => {
    void electron?.ipcRenderer.invoke('dark-pages-update', darkPages, sites.split(',')).catch(() => undefined);
  }, [darkPages, sites]);
  return null;
}

/** Switch for the current site, shown in its site panel while dark mode is on. */
export function DarkSiteSwitch({ url }: { url: string }) {
  const { darkPages, lightSites } = useSidebarSettings();
  const host = darkPageHost(url);
  if (!darkPages || !host) return null;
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
  const { darkPages, lightSites } = useSidebarSettings();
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
