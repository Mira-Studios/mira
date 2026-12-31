import { useEffect, useState } from 'react';
import { Pin, PinOff, X } from 'lucide-react';
import { electron } from '../electronBridge';
import { topSites, type TopSite } from '../../electron/topSites';
import { listHistoryEntries, subscribeHistoryChanges } from '../features/history/clientHistory';
import { saveBrowserSettings, type BrowserSettings } from '../features/settings/browserSettings';
import { useTabs } from '../features/tabs/TabsProvider';
import './QuickNavigate.css';

/** Sites opened often, worked out from the local history. Nothing is loaded from the sites. */
export default function MostVisited({ settings }: { settings: BrowserSettings }) {
  const { mostVisitedPinned: pinned, mostVisitedRemoved: removed } = settings;
  const { navigate } = useTabs();
  const [sites, setSites] = useState<TopSite[]>([]);

  useEffect(() => {
    let current = true;
    const refresh = async () => {
      // The main process picks the sites, so the whole history is not copied into this window.
      const next = electron?.ipcRenderer
        ? await electron.ipcRenderer.invoke<TopSite[]>('history-top-sites', pinned, removed)
        : topSites(await listHistoryEntries(), pinned, removed);
      if (current) setSites(next);
    };
    const update = () => void refresh().catch(() => undefined);
    update();
    const unsubscribe = subscribeHistoryChanges(update);
    return () => { current = false; unsubscribe(); };
  }, [pinned, removed]);

  if (!sites.length) return null;
  return (
    <section className="quick-navigate" aria-label="Most visited">
      <div className="quick-navigate-heading"><span>Most visited</span></div>
      <div className="quick-navigate-grid">
        {sites.map(({ host, url, pinned: isPinned }) => (
          <div className="quick-navigate-card" key={host} data-top-site={host}>
            <button className="quick-navigate-link" title={url} onClick={() => navigate(url)}>
              <span className="quick-navigate-icon most-visited-letter" aria-hidden="true">{host[0].toUpperCase()}</span>
              <span className="quick-navigate-name">{host}</span>
            </button>
            <button
              className={`theme-btn theme-btn-nav quick-navigate-more most-visited-pin${isPinned ? ' pinned' : ''}`}
              aria-label={`${isPinned ? 'Unpin' : 'Pin'} ${host}`}
              title={isPinned ? 'Unpin' : 'Pin'}
              onClick={() => saveBrowserSettings({ mostVisitedPinned: isPinned ? pinned.filter((item) => item !== url) : [...pinned, url] })}
            >
              {isPinned ? <PinOff size={14} /> : <Pin size={14} />}
            </button>
            <button
              className="theme-btn theme-btn-nav quick-navigate-more"
              aria-label={`Remove ${host}`}
              title="Remove"
              onClick={() => saveBrowserSettings({
                mostVisitedPinned: pinned.filter((item) => item !== url),
                mostVisitedRemoved: [...removed, host],
              })}
            >
              <X size={14} />
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
