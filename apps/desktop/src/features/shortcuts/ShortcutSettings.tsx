import { useState, type KeyboardEvent } from 'react';
import { RotateCcw } from 'lucide-react';
import { electron } from '../../electronBridge';
import {
  actionUsing, activeShortcuts, SHORTCUT_GROUPS, shortcutFromKeyPress, shortcutLabel, shortcutProblem,
} from '../../../electron/shortcutPolicy';
import { isMac, saveShortcutChoices, useShortcutChoices } from './shortcuts';

type Clash = { id: string; shortcut: string; other: { id: string; label: string } };

export default function ShortcutSettings() {
  const choices = useShortcutChoices();
  const [open, setOpen] = useState(false);
  const [recording, setRecording] = useState<string | null>(null);
  const [clash, setClash] = useState<Clash | null>(null);
  const [problem, setProblem] = useState<{ id: string; text: string } | null>(null);
  if (!electron) return null;

  const record = (id: string | null) => {
    setRecording(id);
    void electron?.ipcRenderer.invoke('shortcuts-record', id !== null).catch(() => undefined);
  };
  const save = async (id: string, next: typeof choices) => {
    setClash(null);
    setProblem(null);
    try { await saveShortcutChoices(next); } catch { setProblem({ id, text: 'The shortcut could not be saved.' }); }
  };
  const without = (id: string) => Object.fromEntries(Object.entries(choices).filter(([key]) => key !== id));
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>, id: string) => {
    const plain = !event.metaKey && !event.ctrlKey && !event.altKey;
    if (plain && event.key === 'Tab') return; // Keep the list usable with the keyboard.
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;
    const field = event.currentTarget;
    const stop = () => { record(null); field.blur(); };
    if (plain && event.key === 'Escape') { stop(); return; }
    if (plain && (event.key === 'Backspace' || event.key === 'Delete')) { stop(); void save(id, { ...choices, [id]: null }); return; }
    const shortcut = shortcutFromKeyPress({
      key: event.key, code: event.code, control: event.ctrlKey, meta: event.metaKey, alt: event.altKey, shift: event.shiftKey,
    }, isMac);
    if (!shortcut) return;
    setClash(null);
    const text = shortcutProblem(shortcut, isMac);
    setProblem(text ? { id, text } : null);
    if (text) return;
    const other = actionUsing(shortcut, choices, isMac);
    stop();
    if (other && other.id !== id) setClash({ id, shortcut, other });
    else if (!other) void save(id, { ...choices, [id]: shortcut });
  };
  const replace = ({ id, shortcut, other }: Clash) =>
    // An action that keeps another default only loses this one.
    void save(id, { ...choices, ...(Object.hasOwn(choices, other.id) ? { [other.id]: null } : {}), [id]: shortcut });

  return (
    <section className="settings-group">
      <div className="settings-card-header"><h3 className="settings-card-title">Keyboard shortcuts</h3></div>
      <div className="settings-card">
        <div className="settings-setting-row">
          <span className="settings-setting-meta">
            <span className="settings-setting-label">Change shortcuts</span>
            <span className="settings-setting-description">Select a shortcut and press the new keys. Press Backspace to turn it off, or Escape to keep it.</span>
          </span>
          <div className="settings-inline-controls settings-setting-control settings-setting-control-right">
            {open && Object.keys(choices).length > 0 && (
              <button type="button" id="shortcuts-reset" className="theme-btn theme-btn-nav settings-btn-pad" onClick={() => { void save('', {}); }}>Reset all</button>
            )}
            <button type="button" id="shortcuts-open" className="theme-btn theme-btn-nav settings-btn-pad" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide' : 'Show'}</button>
          </div>
        </div>
        {open && SHORTCUT_GROUPS.map((group) => (
          <div key={group.title} role="group" aria-label={group.title}>
            <h4 className="settings-setting-label" style={{ margin: '18px 0 4px' }}>{group.title}</h4>
            {group.actions.map(({ id, label }) => {
              const shortcuts = activeShortcuts(id, choices, isMac).map((shortcut) => shortcutLabel(shortcut, isMac));
              return (
                <div key={id} className="settings-setting-row" data-shortcut={id}>
                  <span className="settings-setting-meta">
                    <span className="settings-setting-label" style={{ fontWeight: 400 }}>{label}</span>
                    {clash?.id === id && (
                      <span className="settings-setting-description" role="alert">
                        {shortcutLabel(clash.shortcut, isMac)} is used for “{clash.other.label}”.{' '}
                        <button type="button" className="theme-btn theme-btn-nav settings-btn-pad" onClick={() => replace(clash)}>Use it here instead</button>
                      </span>
                    )}
                    {problem?.id === id && <span className="settings-setting-description" role="alert">{problem.text}</span>}
                  </span>
                  <div className="settings-inline-controls settings-setting-control settings-setting-control-right" style={{ flexWrap: 'nowrap' }}>
                    {Object.hasOwn(choices, id) && (
                      <button type="button" className="theme-btn theme-btn-nav" aria-label={`Reset ${label}`} title="Reset" style={{ padding: 6, display: 'flex' }}
                        onClick={() => { void save(id, without(id)); }}><RotateCcw size={14} aria-hidden="true" /></button>
                    )}
                    <input readOnly className="theme-input settings-select-input" aria-label={`Shortcut for ${label}`} style={{ width: 190, cursor: 'pointer' }}
                      value={recording === id ? 'Press the new keys' : shortcuts.join(' or ') || 'None'}
                      onFocus={() => { setProblem(null); setClash(null); record(id); }} onBlur={() => record(null)}
                      onKeyDown={(event) => onKeyDown(event, id)} />
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </section>
  );
}
