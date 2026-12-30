import { ipcMain, session, type Session } from 'electron';
import { chooseSpellingLanguages } from './spellingPolicy.ts';

// macOS finds the language by itself, so there is nothing to choose.
const choosesLanguages = process.platform !== 'darwin';

/** Private windows check the same languages as the profile. */
export function copySpellingLanguages(target: Session) {
  if (choosesLanguages) target.setSpellCheckerLanguages(session.defaultSession.getSpellCheckerLanguages());
}

export function setupSpelling() {
  const languages = () => choosesLanguages ? {
    available: session.defaultSession.availableSpellCheckerLanguages,
    selected: session.defaultSession.getSpellCheckerLanguages(),
  } : null;
  ipcMain.handle('spelling-languages', languages);
  ipcMain.handle('spelling-languages-set', (_event, value: unknown) => {
    // Chromium remembers the choice in the profile.
    if (choosesLanguages) {
      session.defaultSession.setSpellCheckerLanguages(chooseSpellingLanguages(value, session.defaultSession.availableSpellCheckerLanguages));
    }
    return languages();
  });
}
