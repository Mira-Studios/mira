import { useEffect, useState } from 'react';
import { electron } from '../../electronBridge';
import { normalizeDnsServer, SECURE_DNS_PROVIDERS, type SecureDnsSettings as Settings } from '../../../electron/secureDnsPolicy';

export default function SecureDnsSettings() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    void electron?.ipcRenderer.invoke<Settings | null>('secure-dns-get').then(setSettings).catch(() => undefined);
  }, []);
  if (!settings) return null;
  const save = async (next: Settings) => {
    try {
      setSettings(await electron?.ipcRenderer.invoke<Settings | null>('secure-dns-set', next) ?? settings);
      setDraft(null);
      setError('');
    } catch { setError('Secure DNS could not be saved.'); }
  };
  const saveCustom = () => {
    const custom = normalizeDnsServer(draft);
    if (custom) void save({ provider: 'custom', custom });
    else setError('Enter an address that starts with https://.');
  };
  const custom = draft !== null || settings.provider === 'custom';
  return (
    <section className="settings-group">
      <div className="settings-card-header"><h3 className="settings-card-title">Secure DNS</h3></div>
      <div className="settings-card">
        <label htmlFor="secure-dns" className="settings-setting-row">
          <span className="settings-setting-meta">
            <span className="settings-setting-label">Encrypt site lookups</span>
            <span className="settings-setting-description">
              {custom || !['automatic', 'off'].includes(settings.provider)
                ? 'Your network cannot see which sites you look up, but the provider can. Sites do not open while the provider is unreachable, and names that only exist on your own network stop working.'
                : settings.provider === 'off' ? 'Your network can see which sites you look up.'
                  : 'Uses encryption when your current DNS provider supports it.'}
            </span>
          </span>
          <select id="secure-dns" className="theme-input settings-select-input settings-select-limit settings-setting-control" value={custom ? 'custom' : settings.provider}
            onChange={(event) => {
              const provider = event.currentTarget.value;
              setError('');
              if (provider === 'custom') setDraft(settings.custom);
              else void save({ ...settings, provider });
            }}>
            <option value="automatic">Automatic</option>
            {SECURE_DNS_PROVIDERS.map((provider) => <option key={provider.id} value={provider.id}>{provider.label}</option>)}
            <option value="custom">Another provider</option>
            <option value="off">Off</option>
          </select>
        </label>
        {custom && <form className="settings-setting-row" onSubmit={(event) => { event.preventDefault(); saveCustom(); }}>
          <label htmlFor="secure-dns-server" className="settings-setting-meta"><span className="settings-setting-label">Provider address</span></label>
          <div className="settings-inline-controls settings-setting-control settings-setting-control-grow settings-setting-control-right">
            <input id="secure-dns-server" type="text" className="theme-input settings-select-input" placeholder="https://dns.example/dns-query" autoComplete="off" spellCheck={false}
              value={draft ?? settings.custom} onChange={(event) => { setDraft(event.target.value); setError(''); }} />
            <button type="submit" className="theme-btn theme-btn-nav settings-btn-pad" disabled={!draft?.trim()}>Save</button>
          </div>
        </form>}
        {error && <p className="privacy-notice" role="alert">{error}</p>}
      </div>
    </section>
  );
}
