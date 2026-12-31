import { useEffect } from 'react';
import { X } from 'lucide-react';
import { hiddenOnSite } from '../../../electron/hiddenElementsPolicy';
import { electron } from '../../electronBridge';
import { getBrowserSettings, saveBrowserSettings } from '../settings/browserSettings';
import { useSidebarSettings } from '../sidebar/useSidebarSettings';

/** Lets the user point at something on a page and hides it there from now on. */
export async function hideElement(webContentsId: number) {
  const rule = await electron?.ipcRenderer.invoke<string | null>('hidden-elements-pick', webContentsId).catch(() => null);
  if (rule) saveBrowserSettings({ hiddenElements: [...getBrowserSettings().hiddenElements, rule] });
}

/** Tells the main process what this window hides. */
export function HiddenElementsSync() {
  const rules = JSON.stringify(useSidebarSettings().hiddenElements);
  useEffect(() => {
    void electron?.ipcRenderer.invoke('hidden-elements-update', JSON.parse(rules)).catch(() => undefined);
  }, [rules]);
  return null;
}

function showAgain(removed: readonly string[]) {
  saveBrowserSettings({ hiddenElements: getBrowserSettings().hiddenElements.filter((rule) => !removed.includes(rule)) });
}

/** Shown in the site panel when something is hidden there. */
export function HiddenOnSite({ url }: { url: string }) {
  const rules = hiddenOnSite(url, useSidebarSettings().hiddenElements);
  if (!rules.length) return null;
  return (
    <div className="settings-setting-row">
      <span className="settings-setting-label">{rules.length === 1 ? '1 hidden element' : `${rules.length} hidden elements`}</span>
      <span className="settings-setting-control" style={{ display: 'flex', gap: 6 }}>
        {rules.length > 1 && <button type="button" id="show-last-hidden" className="theme-btn theme-btn-nav settings-btn-pad" onClick={() => showAgain(rules.slice(-1))}>Show last</button>}
        <button type="button" id="show-hidden" className="theme-btn theme-btn-nav settings-btn-pad" onClick={() => showAgain(rules)}>{rules.length === 1 ? 'Show again' : 'Show all'}</button>
      </span>
    </div>
  );
}

/** Sites with something hidden, so they can be shown again from Settings. */
export function HiddenElementsSetting() {
  const { hiddenElements } = useSidebarSettings();
  const sites = [...new Set(hiddenElements.map((rule) => rule.slice(0, rule.indexOf('##'))))].sort();
  return sites.map((site) => {
    const rules = hiddenElements.filter((rule) => rule.startsWith(`${site}##`));
    return (
      <div className="settings-setting-row" key={site} data-hidden-site={site}>
        <span className="settings-setting-meta">
          <span className="settings-setting-label">{site}</span>
          <span className="settings-setting-description">{rules.length === 1 ? '1 hidden element' : `${rules.length} hidden elements`}</span>
        </span>
        <button type="button" className="theme-btn theme-btn-nav settings-setting-control" aria-label={`Show everything on ${site} again`} title="Show again"
          onClick={() => showAgain(rules)}><X size={15} aria-hidden="true" /></button>
      </div>
    );
  });
}
