import { app } from 'electron';
import path from 'node:path';
import { setupSource } from './setupPolicy.ts';

const source = app.isPackaged && setupSource(process.platform, process.execPath, process.env.APPIMAGE);
if (source) {
  const profiles = app.getPath('userData');
  const setup = path.join(app.getPath('appData'), 'Mira Setup');
  app.setName('Mira Setup');
  app.setPath('userData', setup);
  app.setPath('sessionData', setup);
  if (!app.requestSingleInstanceLock()) app.quit();
  else {
    const { startSetup } = await import('./setup.ts');
    startSetup(source, profiles);
  }
} else {
  await import('./main.ts');
}
