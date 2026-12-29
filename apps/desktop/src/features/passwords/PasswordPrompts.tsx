import { useEffect, useState } from 'react';
import { KeyRound, X } from 'lucide-react';
import { electron } from '../../electronBridge';
import { usePromptPresence } from '../../hooks/usePromptPresence';
import '../../components/SiteInteractionPrompts.css';
import './PasswordPrompts.css';

interface SaveRequest { requestId: string; webContentsId: number; site: string; username: string; known: string[] }
interface Suggestions { webContentsId: number; rect: [left: number, bottom: number, width: number]; index: number; logins: { id: string; username: string }[] }

function SavePrompt({ request, closing, animated }: { request: SaveRequest; closing: boolean; animated: boolean }) {
  const [username, setUsername] = useState(request.username);
  const [error, setError] = useState('');
  const updates = request.known.includes(username.trim());
  const respond = async (action: 'save' | 'never' | 'dismiss') => {
    if (closing) return;
    const saved = await electron?.ipcRenderer.invoke('password-save-respond', { requestId: request.requestId, action, username }).catch(() => false);
    if (saved) window.dispatchEvent(new CustomEvent('mira:password-answered', { detail: request.requestId }));
    else setError('The password could not be saved. Try again.');
  };
  return (
    <div className={`site-interaction-anchor ${animated ? (closing ? 'prompt-motion-out' : 'prompt-motion-in') : ''}`} inert={closing} aria-hidden={closing || undefined}>
      <section className="site-interaction theme-panel prompt-motion-panel" role="region" aria-labelledby="password-save-title"
        onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); void respond('dismiss'); } }}>
        <div className="site-interaction-heading">
          <div className="site-interaction-titles">
            <span className="site-interaction-site">{request.site}</span>
            <strong id="password-save-title">{updates ? 'Update password?' : 'Save password?'}</strong>
          </div>
          <button className="site-interaction-close" aria-label="Close" onClick={() => { void respond('dismiss'); }}><X size={16} aria-hidden="true" /></button>
        </div>
        <input className="theme-input" aria-label="Username" placeholder="Username" autoComplete="off" spellCheck={false} value={username}
          onChange={(event) => setUsername(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter') void respond('save'); }} />
        {error && <p role="alert">{error}</p>}
        <div className="site-interaction-actions">
          <button className="theme-btn theme-btn-nav" onClick={() => { void respond('never'); }}>Never for this site</button>
          <button className="theme-btn theme-btn-nav" onClick={() => { void respond('dismiss'); }}>Not now</button>
          <button className="theme-btn theme-btn-nav site-interaction-primary" onClick={() => { void respond('save'); }}>{updates ? 'Update' : 'Save'}</button>
        </div>
      </section>
    </div>
  );
}

function pageElement(webContentsId: number) {
  return [...document.querySelectorAll<HTMLElement & { getWebContentsId: () => number }>('webview')].find((view) => {
    try { return view.getWebContentsId() === webContentsId; } catch { return false; } // Still attaching.
  });
}

/** Offers saved logins below a field of the page, and asks to save new ones. */
export default function PasswordPrompts({ activeId, singlePage = false }: { activeId?: number; singlePage?: boolean }) {
  const [requests, setRequests] = useState<SaveRequest[]>([]);
  const [suggestions, setSuggestions] = useState<Suggestions | null>(null);

  useEffect(() => {
    const ipc = electron?.ipcRenderer;
    if (!ipc) return;
    const add = (request: SaveRequest) =>
      setRequests((current) => [...current.filter((item) => item.webContentsId !== request.webContentsId), request]);
    const remove = (id: string) => setRequests((current) => current.filter((item) => item.requestId !== id));
    const onRequest = (_event: unknown, request: unknown) => add(request as SaveRequest);
    const onCancel = (_event: unknown, id: unknown) => remove(id as string);
    const onAnswered = (event: Event) => remove((event as CustomEvent<string>).detail);
    const onSuggestions = (_event: unknown, value: unknown) => {
      const next = value as Suggestions;
      setSuggestions(next.logins.length ? next : null);
    };
    const onIndex = (_event: unknown, value: unknown) => {
      const next = value as { webContentsId: number; index: number };
      setSuggestions((current) => current?.webContentsId === next.webContentsId ? { ...current, index: next.index } : current);
    };
    ipc.on('password-save-request', onRequest);
    ipc.on('password-save-cancel', onCancel);
    ipc.on('password-suggestions', onSuggestions);
    ipc.on('password-suggestion-index', onIndex);
    window.addEventListener('mira:password-answered', onAnswered);
    void ipc.invoke<SaveRequest[] | null>('password-save-pending').then((pending) => pending?.forEach(add)).catch(() => undefined);
    return () => {
      ipc.off('password-save-request', onRequest);
      ipc.off('password-save-cancel', onCancel);
      ipc.off('password-suggestions', onSuggestions);
      ipc.off('password-suggestion-index', onIndex);
      window.removeEventListener('mira:password-answered', onAnswered);
    };
  }, []);

  const webContentsId = singlePage ? suggestions?.webContentsId ?? requests[0]?.webContentsId : activeId;
  const shown = suggestions?.webContentsId === webContentsId ? suggestions : null;
  const pick = (id?: string) => {
    if (!suggestions) return;
    setSuggestions(null);
    void electron?.ipcRenderer.invoke('password-suggest-pick', { webContentsId: suggestions.webContentsId, id }).catch(() => undefined);
    if (id) pageElement(suggestions.webContentsId)?.focus();
  };
  // Clicks in the page are reported by the page. This covers the rest of the window, and other tabs.
  useEffect(() => {
    if (!suggestions) return;
    const { webContentsId: source } = suggestions;
    const close = () => {
      setSuggestions(null);
      void electron?.ipcRenderer.invoke('password-suggest-pick', { webContentsId: source }).catch(() => undefined);
    };
    if (source !== webContentsId) { close(); return; }
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || !event.target.closest('.password-suggestions, webview')) close();
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => window.removeEventListener('pointerdown', onPointerDown, true);
  }, [suggestions, webContentsId]);

  const request = requests.find((item) => item.webContentsId === webContentsId) ?? null;
  const { displayed, closing, animated } = usePromptPresence(request, String(webContentsId));
  const page = shown && pageElement(shown.webContentsId)?.getBoundingClientRect();
  const width = shown ? Math.max(shown.rect[2], 220) : 0;
  return <>
    {displayed && <div className="tab-interaction-layer"><SavePrompt key={displayed.requestId} request={displayed} closing={closing} animated={animated} /></div>}
    {shown && page && (
      <div className="password-suggestions theme-panel" role="listbox" aria-label="Saved passwords" style={{
        left: Math.max(page.left, Math.min(page.left + shown.rect[0], page.right - width)),
        top: Math.min(page.top + shown.rect[1] + 4, page.bottom - 48), width, maxHeight: Math.max(48, page.bottom - page.top - shown.rect[1] - 12),
      }}>
        {shown.logins.map((login, index) => (
          <button type="button" role="option" tabIndex={-1} key={login.id} aria-selected={index === shown.index} className="password-suggestion" onClick={() => pick(login.id)}>
            <KeyRound size={15} aria-hidden="true" />
            <span><strong>{login.username || 'No username'}</strong><small>Saved password</small></span>
          </button>
        ))}
      </div>
    )}
  </>;
}
