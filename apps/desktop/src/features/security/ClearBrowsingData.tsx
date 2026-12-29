import { useEffect, useState } from 'react';
import { electron } from '../../electronBridge';
import { confirmDialog } from '../../components/appDialogs';
import { CLEARABLE_DATA, HISTORY_RANGES, type ClearableData } from '../../../electron/clearDataPolicy';

function DataChoices({ value, onChange, label }: { value: ClearableData[]; onChange: (next: ClearableData[]) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="settings-inline-controls" style={{ columnGap: 16 }}>
      {CLEARABLE_DATA.map(({ id, label: name }) => (
        <label key={id} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
          <input type="checkbox" value={id} checked={value.includes(id)}
            onChange={(event) => onChange(event.currentTarget.checked ? [...value, id] : value.filter((item) => item !== id))} />
          {name}
        </label>
      ))}
    </div>
  );
}

export default function ClearBrowsingData() {
  const [onExit, setOnExit] = useState<ClearableData[] | null>(null);
  const [types, setTypes] = useState<ClearableData[]>(['history', 'cache']);
  const [range, setRange] = useState('hour');
  const [clearing, setClearing] = useState(false);
  const [status, setStatus] = useState('');
  useEffect(() => {
    void electron?.ipcRenderer.invoke<ClearableData[] | null>('clear-data-get-on-exit').then(setOnExit).catch(() => undefined);
  }, []);
  if (!onExit) return null; // Private windows delete everything when they close.
  const clearNow = async () => {
    if (types.includes('sites') && !await confirmDialog({
      title: 'Clear cookies and site data?', message: 'You will be signed out of most sites. This cannot be undone.', confirmLabel: 'Clear data',
    })) return;
    setClearing(true);
    setStatus('');
    try {
      const cleared = await electron?.ipcRenderer.invoke<boolean>('clear-data-now', types, range);
      setStatus(cleared ? 'Browsing data cleared.' : 'Some browsing data could not be cleared.');
    } catch { setStatus('Some browsing data could not be cleared.'); }
    setClearing(false);
  };
  const saveOnExit = async (next: ClearableData[]) => {
    try {
      setOnExit(await electron?.ipcRenderer.invoke<ClearableData[] | null>('clear-data-set-on-exit', next) ?? onExit);
      setStatus('');
    } catch { setStatus('Your choice could not be saved.'); }
  };
  return (
    <section className="settings-group">
      <div className="settings-card-header"><h3 className="settings-card-title">Clear browsing data</h3></div>
      <div className="settings-card">
        <div className="settings-setting-row" id="clear-data-now">
          <span className="settings-setting-meta">
            <span className="settings-setting-label">Clear now</span>
            <span className="settings-setting-description">The time range applies to history. Cookies, site data and cached files are always cleared completely.</span>
          </span>
          <div className="settings-inline-controls settings-setting-control settings-setting-control-right">
            <DataChoices label="Data to clear now" value={types} onChange={setTypes} />
            <select aria-label="Clear history from" className="theme-input settings-select-input" value={range} disabled={!types.includes('history')}
              onChange={(event) => setRange(event.currentTarget.value)}>
              {HISTORY_RANGES.map(({ id, label }) => <option key={id} value={id}>From {label}</option>)}
            </select>
            <button type="button" className="theme-btn theme-btn-nav settings-btn-pad" disabled={!types.length || clearing} onClick={() => { void clearNow(); }}>
              {clearing ? 'Clearing…' : 'Clear'}
            </button>
          </div>
        </div>
        <div className="settings-setting-row" id="clear-data-on-exit">
          <span className="settings-setting-meta">
            <span className="settings-setting-label">Clear when Mira quits</span>
            <span className="settings-setting-description">Tabs that reopen at the next start are kept.</span>
          </span>
          <div className="settings-setting-control settings-setting-control-right">
            <DataChoices label="Data to clear when Mira quits" value={onExit} onChange={(next) => { void saveOnExit(next); }} />
          </div>
        </div>
        {status && <p className="privacy-notice" role="status">{status}</p>}
      </div>
    </section>
  );
}
