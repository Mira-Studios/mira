import { X } from 'lucide-react';
import { saveBrowserSettings } from '../settings/browserSettings';
import { useSidebarSettings } from '../sidebar/useSidebarSettings';

/** The sites whose tabs stay silent. Removing one lets its tabs play sound again. */
export function MutedSitesSetting() {
  const { mutedSites } = useSidebarSettings();
  return <>
    {mutedSites.map((site) => (
      <div className="settings-setting-row" key={site} data-muted-site={site}>
        <span className="settings-setting-meta">
          <span className="settings-setting-label">{site}</span>
          <span className="settings-setting-description">Muted</span>
        </span>
        <button type="button" className="theme-btn theme-btn-nav settings-setting-control" aria-label={`Unmute ${site}`} title="Remove"
          onClick={() => saveBrowserSettings({ mutedSites: mutedSites.filter((item) => item !== site) })}><X size={15} aria-hidden="true" /></button>
      </div>
    ))}
  </>;
}
