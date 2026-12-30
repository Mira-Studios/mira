import { saveBrowserSettings } from '../settings/browserSettings';
import { useSidebarSettings } from '../sidebar/useSidebarSettings';

export default function TabPreviewSetting() {
  const { tabPreviews } = useSidebarSettings();
  return (
    <label htmlFor="tab-previews" className="settings-setting-row">
      <span className="settings-setting-meta">
        <span className="settings-setting-label">Preview tabs</span>
        <span className="settings-setting-description">Point at a tab to see its title, address and a small picture.</span>
      </span>
      <input id="tab-previews" type="checkbox" className="settings-toggle settings-setting-control" checked={tabPreviews}
        onChange={(event) => saveBrowserSettings({ tabPreviews: event.currentTarget.checked })} />
    </label>
  );
}
