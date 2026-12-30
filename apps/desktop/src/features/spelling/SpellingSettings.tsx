import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { electron } from '../../electronBridge';

type Languages = { available: string[]; selected: string[] };

const names = new Intl.DisplayNames(undefined, { type: 'language' });
function languageName(code: string) {
  try {
    return names.of(code) ?? code;
  } catch {
    return code;
  }
}

/** The languages to check. Left out on macOS, which picks them by itself. */
export default function SpellingSettings() {
  const [languages, setLanguages] = useState<Languages | null>(null);
  useEffect(() => {
    let current = true;
    void electron?.ipcRenderer.invoke<Languages | null>('spelling-languages')
      .then((value) => { if (current) setLanguages(value); }).catch(() => undefined);
    return () => { current = false; };
  }, []);
  if (!languages) return null;
  const { available, selected } = languages;
  const save = (next: string[]) => void electron?.ipcRenderer.invoke<Languages | null>('spelling-languages-set', next)
    .then(setLanguages).catch(() => undefined);
  return <>
    <label htmlFor="spelling-language" className="settings-setting-row">
      <span className="settings-setting-meta">
        <span className="settings-setting-label">Check spelling in</span>
        <span className="settings-setting-description">Mira downloads a dictionary for each language you add.</span>
      </span>
      <select id="spelling-language" className="theme-input settings-select-input settings-setting-control" value=""
        onChange={(event) => save([...selected, event.currentTarget.value])}>
        <option value="" disabled>Add a language</option>
        {available.filter((code) => !selected.includes(code)).map((code) => <option key={code} value={code}>{languageName(code)}</option>)}
      </select>
    </label>
    {selected.map((code) => (
      <div className="settings-setting-row" key={code} data-spelling-language={code}>
        <span className="settings-setting-label">{languageName(code)}</span>
        <button type="button" className="theme-btn theme-btn-nav settings-setting-control" aria-label={`Stop checking ${languageName(code)}`} title="Remove"
          onClick={() => save(selected.filter((item) => item !== code))}><X size={15} aria-hidden="true" /></button>
      </div>
    ))}
  </>;
}
