import { app, dialog } from 'electron';
import { execFile, spawn } from 'node:child_process';
import { existsSync, promises as fs } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { ProfileStore } from './profileStore.ts';
import { linuxLauncher } from './setupPolicy.ts';
import { createUpdateProgressWindow, installBundle, installImage, verifyMacUpdate } from './updateInstaller.ts';

async function addLauncher(launcher: string) {
  const data = process.env.XDG_DATA_HOME || path.join(app.getPath('home'), '.local/share');
  const apps = path.join(data, 'applications');
  const icons = path.join(data, 'icons');
  await fs.mkdir(apps, { recursive: true });
  await fs.mkdir(icons, { recursive: true });
  await fs.copyFile(path.join(import.meta.dirname, '../assets/mira_icon.png'), path.join(icons, 'mira-appimage.png'));
  await fs.writeFile(path.join(apps, 'mira-appimage.desktop'), launcher);
}

export function startSetup(source: string, profiles: string) {
  app.on('window-all-closed', () => app.quit());
  void app.whenReady().then(async () => {
    const mac = process.platform === 'darwin';
    const filename = mac ? 'Mira.app' : 'Mira.AppImage';
    const standard = path.join(app.getPath('home'), mac ? 'Applications' : '.local/opt/Mira', filename);
    const record = path.join(app.getPath('userData'), 'install-path');
    const previous = await fs.readFile(record, 'utf8').catch(() => '');
    const existing = [previous, standard, ...(mac ? ['/Applications/Mira.app'] : [])]
      .find(file => path.isAbsolute(file) && path.basename(file) === filename && existsSync(file));
    let target = existing || standard;
    let replace = !!existing;
    const ui = createUpdateProgressWindow(target, replace);
    app.on('second-instance', () => ui.win.focus());
    let working = false;
    ui.win.webContents.ipc.on('setup-action', async (_, action) => {
      if (working || !['change', 'install'].includes(action)) return;
      working = true;
      try {
        if (action === 'change') {
          const result = await dialog.showOpenDialog(ui.win, {
            title: 'Choose where to install Mira', properties: ['openDirectory', 'createDirectory'],
          });
          if (!result.canceled) {
            target = path.join(result.filePaths[0], filename);
            replace = existsSync(target);
            ui.setLocation(target, replace);
          }
          working = false;
          return;
        }
        await ui.status(replace ? 'Preparing update…' : 'Preparing installation…');
        const current = await fs.lstat(target).catch(error => {
          if (error.code !== 'ENOENT') throw error;
          return null;
        });
        if (current) {
          if (!replace || current.isSymbolicLink() || (mac ? !current.isDirectory() : !current.isFile() || target !== previous))
            throw new Error('That location is already in use. Choose another folder.');
          if (mac) await verifyMacUpdate(target);
          if (existsSync(path.join(profiles, 'profiles.json'))) {
            const store = new ProfileStore(profiles);
            if (store.read().profiles.some(p => store.isRunning(p.id)))
              throw new Error('Quit Mira in all profiles before running the installer again.');
          }
        }
        await ui.status(current ? 'Updating Mira…' : 'Installing Mira…');
        await fs.mkdir(path.dirname(target), { recursive: true });
        if (mac) await installBundle(source, target, !!current, ui);
        else {
          const launcher = linuxLauncher(target);
          await installImage(source, target);
          await addLauncher(launcher);
        }
        await fs.writeFile(record, target);
        await ui.status('Opening Mira…', 100);
        if (mac) await promisify(execFile)('/usr/bin/open', ['-n', target]);
        else {
          const env = { ...process.env };
          for (const name of ['APPIMAGE', 'APPDIR', 'ARGV0', 'OWD']) delete env[name];
          const child = spawn(target, [], { env, detached: true, stdio: 'ignore' });
          await new Promise<void>((resolve, reject) => {
            child.once('spawn', resolve);
            child.once('error', reject);
          });
          child.unref();
        }
        ui.close();
      } catch (error) {
        await ui.status(error instanceof Error ? error.message : 'Mira could not be installed.');
        await ui.done();
      }
    });
  });
}
