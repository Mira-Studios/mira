import { useEffect, useState } from 'react';
import { electron } from '../../electronBridge';

interface DownloadFolder { ask: boolean; folder: string }

export default function DownloadFolderSettings() {
  const [settings, setSettings] = useState<DownloadFolder | null>(null);
  const [error, setError] = useState('');
  const run = async (channel: string, value?: unknown) => {
    try {
      const next = await electron?.ipcRenderer.invoke<DownloadFolder | null>(channel, value);
      if (next) setSettings(next);
      setError('');
    } catch { setError('The download setting could not be saved.'); }
  };
  useEffect(() => { void run('download-folder-get'); }, []);
  if (!settings) return null;
  return (
    <section className="settings-group">
      <div className="settings-card-header"><h3 className="settings-card-title">Downloads</h3></div>
      <div className="settings-card">
        <label htmlFor="download-ask" className="settings-setting-row">
          <span className="settings-setting-meta">
            <span className="settings-setting-label">Ask where to save each file</span>
            <span className="settings-setting-description">Turn off to save files straight to one folder.</span>
          </span>
          <input id="download-ask" type="checkbox" className="settings-toggle settings-setting-control" checked={settings.ask}
            onChange={(event) => { void run('download-folder-set-ask', event.currentTarget.checked); }} />
        </label>
        {!settings.ask && <div className="settings-setting-row">
          <div className="settings-setting-meta">
            <span className="settings-setting-label">Download folder</span>
            <span className="settings-setting-description" data-download-folder style={{ overflowWrap: 'anywhere' }}>{settings.folder}</span>
          </div>
          <button type="button" className="theme-btn theme-btn-nav settings-btn-pad" onClick={() => { void run('download-folder-choose'); }}>Change</button>
        </div>}
        {error && <p className="privacy-notice" role="alert">{error}</p>}
      </div>
    </section>
  );
}
