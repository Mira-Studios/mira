import { useEffect } from 'react';
import { X } from 'lucide-react';
import { findUnprotectedSite, fingerprintHost } from '../../../electron/fingerprintSites';
import { electron } from '../../electronBridge';
import { saveBrowserSettings } from '../settings/browserSettings';
import { useSidebarSettings } from '../sidebar/useSidebarSettings';

/** Tells the main process which websites this window protects. */
export function FingerprintSync() {
  const { fingerprintProtection, fingerprintOffSites } = useSidebarSettings();
  const sites = fingerprintOffSites.join();
  useEffect(() => {
    void electron?.ipcRenderer.invoke('fingerprint-update', fingerprintProtection, sites.split(',')).catch(() => undefined);
  }, [fingerprintProtection, sites]);
  return null;
}

/** Switch for the current site, shown in its site panel while the protection is on. */
export function FingerprintSiteSwitch({ url }: { url: string }) {
  const { fingerprintProtection, fingerprintOffSites } = useSidebarSettings();
  const host = fingerprintHost(url);
  if (!fingerprintProtection || !host) return null;
  const offSite = findUnprotectedSite(url, fingerprintOffSites);
  return (
    <label className="settings-setting-row" htmlFor="fingerprint-site">
      <span className="settings-setting-meta">
        <span className="settings-setting-label">Hide computer details</span>
        <span className="settings-setting-description">Reload the page after a change.</span>
      </span>
      <input id="fingerprint-site" type="checkbox" className="settings-toggle settings-setting-control" checked={!offSite}
        onChange={() => saveBrowserSettings({ fingerprintOffSites: offSite
          ? fingerprintOffSites.filter((site) => site !== offSite) : [...fingerprintOffSites, host] })} />
    </label>
  );
}

export function FingerprintSetting() {
  const { fingerprintProtection, fingerprintOffSites } = useSidebarSettings();
  return <>
    <label htmlFor="fingerprint-protection" className="settings-setting-row">
      <span className="settings-setting-meta">
        <span className="settings-setting-label">Harder to fingerprint</span>
        <span className="settings-setting-description">
          Gives sites less detail about your computer, such as its fonts and graphics, which can be used to recognize you. If a site breaks, turn it off there with the icon next to its address. Applies to pages you open or reload.
        </span>
      </span>
      <input id="fingerprint-protection" type="checkbox" className="settings-toggle settings-setting-control" checked={fingerprintProtection}
        onChange={(event) => saveBrowserSettings({ fingerprintProtection: event.currentTarget.checked })} />
    </label>
    {fingerprintProtection && fingerprintOffSites.map((site) => (
      <div className="settings-setting-row" key={site} data-fingerprint-site={site}>
        <span className="settings-setting-meta">
          <span className="settings-setting-label">{site}</span>
          <span className="settings-setting-description">Sees all details</span>
        </span>
        <button type="button" className="theme-btn theme-btn-nav settings-setting-control" aria-label={`Protect ${site} again`} title="Remove"
          onClick={() => saveBrowserSettings({ fingerprintOffSites: fingerprintOffSites.filter((item) => item !== site) })}><X size={15} aria-hidden="true" /></button>
      </div>
    ))}
  </>;
}
