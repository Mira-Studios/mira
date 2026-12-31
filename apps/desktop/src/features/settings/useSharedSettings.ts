import { useCallback, useEffect, useRef } from 'react';
import { BROWSER_SETTINGS_CHANGED_EVENT, getBrowserSettings, saveBrowserSettings, type BrowserSettings } from './browserSettings';
import { changedEntries } from './changedEntries';

export type SettingSetters = { [Key in keyof BrowserSettings]?: (value: BrowserSettings[Key]) => void };

/**
 * Keeps a settings form up to date with changes made in other tabs and windows.
 * Returns a save function that stores only what was changed in this form.
 */
export function useSharedSettings(initial: BrowserSettings, setters: SettingSetters) {
  const settersRef = useRef(setters);
  const formRef = useRef(initial);
  const storedRef = useRef(initial);
  const isSavingRef = useRef(false);

  useEffect(() => {
    const sync = () => {
      if (isSavingRef.current) return;
      const stored = getBrowserSettings();
      const changes = changedEntries(storedRef.current, stored);
      storedRef.current = stored;
      formRef.current = { ...formRef.current, ...changes };
      for (const key of Object.keys(changes) as (keyof BrowserSettings)[]) {
        (settersRef.current[key] as ((value: unknown) => void) | undefined)?.(stored[key]);
      }
    };
    window.addEventListener('storage', sync);
    window.addEventListener(BROWSER_SETTINGS_CHANGED_EVENT, sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener(BROWSER_SETTINGS_CHANGED_EVENT, sync);
    };
  }, []);

  return useCallback((values: Partial<BrowserSettings>) => {
    const changes = changedEntries(formRef.current, values);
    if (Object.keys(changes).length === 0) return;
    formRef.current = { ...formRef.current, ...changes };
    isSavingRef.current = true;
    try {
      storedRef.current = saveBrowserSettings(changes);
    } finally {
      isSavingRef.current = false;
    }
  }, []);
}
