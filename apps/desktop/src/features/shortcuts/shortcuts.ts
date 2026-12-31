import { useCallback, useSyncExternalStore } from 'react';
import { electron } from '../../electronBridge';
import { activeShortcuts, defaultShortcuts, shortcutLabel, type ShortcutChoices } from '../../../electron/shortcutPolicy';

export const isMac = electron?.isMacOS ?? false;
let choices: ShortcutChoices = {};
let loading = false;
const listeners = new Set<() => void>();
const update = (next: ShortcutChoices) => { choices = next; for (const listener of listeners) listener(); };

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!loading && electron) {
    loading = true;
    electron.ipcRenderer.on('shortcuts-changed', (_event: unknown, next: ShortcutChoices) => update(next));
    void electron.ipcRenderer.invoke<ShortcutChoices | null>('shortcuts-get').then((next) => update(next ?? {})).catch(() => { loading = false; });
  }
  return () => { listeners.delete(listener); };
}

export function useShortcutChoices(): ShortcutChoices {
  return useSyncExternalStore(subscribe, () => choices);
}

export async function saveShortcutChoices(next: ShortcutChoices): Promise<void> {
  if (electron) update(await electron.ipcRenderer.invoke<ShortcutChoices>('shortcuts-set', next));
}

/** Returns the shortcut to show next to an action: the usual label, unless people chose another one. */
export function useShortcutHint(): (action: string, usual: string) => string | undefined {
  const current = useShortcutChoices();
  return useCallback((action, usual) => {
    const [active] = activeShortcuts(action, current, isMac);
    return active === defaultShortcuts(action, isMac)[0] ? usual : active && shortcutLabel(active, isMac);
  }, [current]);
}
