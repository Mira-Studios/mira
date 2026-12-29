import { useCallback, useEffect, useState } from 'react';
import { Copy, Eye, EyeOff, KeyRound, Search, Trash2 } from 'lucide-react';
import { confirmDialog } from '../../components/appDialogs';
import { electron } from '../../electronBridge';

interface PasswordList { enabled: boolean; available: boolean; never: string[]; logins: { id: string; origin: string; username: string }[] }
const siteName = (origin: string) => origin.replace(/^https:\/\//, '');

/** Settings page for saved passwords. A password is only requested when it is shown or copied. */
export default function SavedPasswords() {
  const [data, setData] = useState<PasswordList | null>(null);
  const [status, setStatus] = useState('');
  const [filter, setFilter] = useState('');
  const [shown, setShown] = useState<{ id: string; password: string } | null>(null);
  const load = useCallback(async () => {
    try {
      setData(await electron?.ipcRenderer.invoke<PasswordList>('passwords-list') ?? null);
    } catch {
      setStatus('Saved passwords could not be read. The file was left unchanged.');
    }
  }, []);
  useEffect(() => {
    void load();
    const onChanged = () => { void load(); };
    electron?.ipcRenderer.on('passwords-changed', onChanged);
    return () => electron?.ipcRenderer.off('passwords-changed', onChanged);
  }, [load]);
  // A shown password hides itself again.
  useEffect(() => {
    if (!shown) return;
    const timer = window.setTimeout(() => setShown(null), 30_000);
    return () => window.clearTimeout(timer);
  }, [shown]);

  const run = async (channel: string, value: unknown) => {
    setStatus('');
    try { return await electron?.ipcRenderer.invoke<unknown>(channel, value); } catch { setStatus('That did not work. Try again.'); return null; }
  };
  const show = async (id: string) => {
    if (shown?.id === id) { setShown(null); return; }
    const password = await run('passwords-reveal', { id });
    if (typeof password === 'string') setShown({ id, password });
  };
  const copy = async (id: string) => {
    if (await run('passwords-reveal', { id, copy: true }) === '') setStatus('Password copied. It leaves the clipboard after a minute.');
  };
  const remove = async (login: PasswordList['logins'][number]) => {
    if (await confirmDialog({ title: 'Delete this password?', message: `${login.username || 'No username'} on ${siteName(login.origin)}`, confirmLabel: 'Delete' })) await run('passwords-delete', login.id);
  };
  const logins = (data?.logins ?? []).filter((login) => `${login.origin} ${login.username}`.toLowerCase().includes(filter.trim().toLowerCase()));

  return <>
    <section className="settings-group">
      <div className="settings-card-header"><h3 className="settings-card-title">Passwords</h3></div>
      <div className="settings-card">
      <label htmlFor="passwords-enabled" className="settings-setting-row">
        <span className="settings-setting-meta">
          <span className="settings-setting-label">Offer to save passwords</span>
          <span className="settings-setting-description">{data?.available === false
            ? 'Mira needs a system keyring, such as GNOME Keyring or KWallet, to protect saved passwords.'
            : 'Passwords are encrypted on this computer and stay in this profile. Private windows never save them.'}</span>
        </span>
        <input id="passwords-enabled" type="checkbox" className="settings-toggle settings-setting-control" disabled={!data?.available}
          checked={!!data?.enabled && data.available} onChange={(event) => { void run('passwords-set-enabled', event.currentTarget.checked); }} />
      </label>
    </div></section>
    <section className="settings-group">
      <div className="settings-card-header"><h3 className="settings-card-title">Saved passwords</h3></div>
      <div className="settings-card">
      {(!!data?.logins.length || filter) && <div className="privacy-search"><Search size={15} aria-hidden="true" /><input type="search" aria-label="Search saved passwords" placeholder="Search passwords" value={filter} onChange={(event) => setFilter(event.target.value)} /></div>}
      {data && !logins.length && <p className="privacy-empty">{filter ? 'No matching passwords.' : 'No saved passwords.'}</p>}
      <div className="privacy-site-list">
        {logins.map((login) => {
          const site = siteName(login.origin);
          const visible = shown?.id === login.id;
          return <div className="privacy-site-row" key={login.id} data-password-row={login.id}>
            <KeyRound size={18} className="privacy-site-icon" aria-hidden="true" />
            <span className="privacy-site-name">{site}</span>
            <span className="privacy-site-count">{visible ? <code>{shown.password}</code> : login.username || 'No username'}</span>
            <button type="button" className="theme-btn theme-btn-nav privacy-action" aria-label={`${visible ? 'Hide' : 'Show'} password for ${site}`} title={visible ? 'Hide password' : 'Show password'} onClick={() => { void show(login.id); }}>{visible ? <EyeOff size={15} /> : <Eye size={15} />}</button>
            <button type="button" className="theme-btn theme-btn-nav privacy-action" aria-label={`Copy password for ${site}`} title="Copy password" onClick={() => { void copy(login.id); }}><Copy size={15} /></button>
            <button type="button" className="theme-btn theme-btn-nav privacy-action" aria-label={`Delete password for ${site}`} title="Delete password" onClick={() => { void remove(login); }}><Trash2 size={15} /></button>
          </div>;
        })}
      </div>
      {status && <p className="privacy-notice" role="status">{status}</p>}
    </div></section>
    {!!data?.never.length && <section className="settings-group">
      <div className="settings-card-header"><h3 className="settings-card-title">Never saved</h3></div>
      <div className="settings-card">
      <div className="privacy-site-list">
        {data.never.map((origin) => <div className="privacy-site-row" key={origin}>
          <span className="privacy-site-name">{siteName(origin)}</span>
          <button type="button" className="theme-btn theme-btn-nav privacy-action" onClick={() => { void run('passwords-allow-site', origin); }}>Ask again</button>
        </div>)}
      </div>
    </div></section>}
  </>;
}
