import { useSidebarSettings } from '../sidebar/useSidebarSettings';
import { saveBrowserSettings } from './browserSettings';

export default function LinkTrackingSetting() {
  const { removeLinkTracking } = useSidebarSettings();
  return (
    <label htmlFor="remove-link-tracking" className="settings-setting-row">
      <span className="settings-setting-meta">
        <span className="settings-setting-label">Remove tracking from links</span>
        <span className="settings-setting-description">Removes tracking codes from links you open and asks sites not to sell or share your data.</span>
      </span>
      <input id="remove-link-tracking" type="checkbox" className="settings-toggle settings-setting-control" checked={removeLinkTracking} onChange={(event) => saveBrowserSettings({ removeLinkTracking: event.currentTarget.checked })} />
    </label>
  );
}
