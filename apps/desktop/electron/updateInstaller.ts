import { createUpdateProgressWindow } from './setupWindow.ts';
import { setTimeout as delay } from 'node:timers/promises';
import { windowsUpdateScript } from './windowsUpdateScript.ts';
import { app } from 'electron';
import { promises as fs } from 'node:fs';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { detectUpdateFormat, selectUpdateAsset, validateUpdateDownload, type InstallFormat } from './updatePolicy.ts';

const run = promisify(execFile);
export { createUpdateProgressWindow, selectUpdateAsset };

export function installedUpdateFormat(): InstallFormat | null {
  // Test package ownership rather than guessing from the distro or installed tools.
  return detectUpdateFormat(process.platform, process.execPath, process.env.APPIMAGE, (command, args) => {
    try {
      execFileSync(command, args, { stdio: 'ignore', timeout: 5000 });
      return true;
    } catch { return false; }
  });
}

export async function downloadUpdate(downloadUrl: string, assetName: string, directory: string,
  progress?: (received: number, total: number) => void): Promise<string> {
  validateUpdateDownload(downloadUrl, assetName);
  const response = await fetch(downloadUrl, { redirect: 'follow', headers: { 'User-Agent': 'mira-updater' } });
  if (!response.ok || !response.body) throw new Error(`Failed to download update (HTTP ${response.status}).`);
  const total = Number(response.headers.get('content-length')) || 0;
  const target = path.join(directory, assetName);
  const partial = `${target}.partial`;
  const file = await fs.open(partial, 'wx');
  let received = 0;
  try {
    for await (const chunk of response.body) {
      await file.writeFile(chunk);
      received += chunk.length;
      progress?.(received, total);
    }
    if (!received || (total > 0 && received !== total)) throw new Error('The update download is incomplete. Try again.');
    await file.close();
    await fs.rename(partial, target);
    return target;
  } catch (error) {
    await file.close();
    await fs.rm(partial, { force: true });
    throw error;
  }
}

// Apple's Developer ID Application certificate chain, pinned to Mira's team
// and signing identifier. Certificate renewal within the team remains valid.
const macUpdateRequirement = [
  'anchor apple generic',
  'identifier "com.fatalmistake02.mira"',
  'certificate 1[field.1.2.840.113635.100.6.2.6] exists',
  'certificate leaf[field.1.2.840.113635.100.6.1.13] exists',
  'certificate leaf[subject.OU] = "D8B8F52C2C"',
].join(' and ');

export async function verifyMacUpdate(bundle: string): Promise<void> {
  try {
    await run('/usr/bin/codesign', [
      '--verify', '--deep', '--strict', '--all-architectures',
      '--test-requirement', '=' + macUpdateRequirement, bundle,
    ]);
  } catch (cause) {
    throw new Error('Mira could not verify the update signature. Your installed app is unchanged.', { cause });
  }
}

let updating = false;
export function updateInProgress() { return updating; }

export async function installUpdate(options: {
  downloadUrl: string; assetName: string; profileId: string;
  beforeInstall: () => Promise<void>; quit: () => Promise<void>;
}): Promise<void> {
  if (updating) throw new Error('An update is already in progress.');
  if (!app.isPackaged) throw new Error('Updates can only be installed in a packaged Mira build.');
  const format = installedUpdateFormat();
  if (!selectUpdateAsset([{ name: options.assetName }], process.platform, process.arch, format))
    throw new Error('This update does not match the installed Mira format and architecture.');
  updating = true;
  let directory: string;
  let ui: ReturnType<typeof createUpdateProgressWindow>;
  try {
    directory = await fs.mkdtemp(path.join(app.getPath('temp'), 'mira-update-'));
    ui = createUpdateProgressWindow();
  } catch (error) { updating = false; throw error; }
  let keepFiles = false;
  try {
    let lastProgress = 0;
    const downloaded = await downloadUpdate(options.downloadUrl, options.assetName, directory, (received, total) => {
      if (Date.now() - lastProgress < 200) return;
      lastProgress = Date.now();
      void ui.status(total ? `Downloading update… ${Math.floor(received / total * 100)}%` : `Downloading update… ${Math.floor(received / 1048576)} MB`, total ? received / total * 100 : undefined).catch(() => {});
    });
    await ui.status('Preparing to close Mira…');
    await options.beforeInstall();
    await ui.status('Installing update…');
    const profileArg = `--mira-profile=${options.profileId}`;
    if (format === 'nsis') {
      const script = path.join(directory, 'update.ps1');
      const readyFile = path.join(directory, 'ready');
      await fs.writeFile(script, '\uFEFF' + windowsUpdateScript(downloaded, process.execPath, profileArg, process.pid, readyFile));
      const child = spawn('powershell.exe', ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', script], {
        detached: true, stdio: 'ignore', windowsHide: true,
      });
      await new Promise<void>((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject); });
      try {
        const deadline = Date.now() + 15_000;
        while (!await fs.stat(readyFile).then(() => true, () => false)) {
          if (child.exitCode !== null || Date.now() > deadline)
            throw new Error('The Windows update window could not start. Please try again.');
          await delay(100);
        }
      } catch (error) { child.kill(); throw error; }
      child.unref();
      keepFiles = true;
    } else if (format === 'deb' || format === 'rpm') {
      await ui.status('Approve the installation if prompted by your system.');
      await run('pkexec', format === 'deb' ? ['dpkg', '-i', downloaded] : ['rpm', '-U', downloaded]);
    } else if (format === 'appimage') {
      await installImage(downloaded, process.env.APPIMAGE!);
    } else if (format === 'mac-zip') {
      const bundle = process.execPath.slice(0, process.execPath.lastIndexOf('.app/Contents/') + 4);
      if (!bundle.endsWith('.app') || bundle.startsWith('/Volumes/') || bundle.includes('/AppTranslocation/'))
        throw new Error('Move Mira to Applications and launch it there before updating.');
      const unpacked = path.join(directory, 'unpacked');
      await run('/usr/bin/ditto', ['-x', '-k', downloaded, unpacked]);
      const bundles = (await fs.readdir(unpacked)).filter(name => name.endsWith('.app'));
      if (bundles.length !== 1) throw new Error('The update archive must contain exactly one application.');
      const source = path.join(unpacked, bundles[0]);
      if (!(await fs.lstat(source)).isDirectory()) throw new Error('Invalid application bundle.');
      const currentId = (await run('/usr/libexec/PlistBuddy', ['-c', 'Print :CFBundleIdentifier', path.join(bundle, 'Contents/Info.plist')])).stdout.trim();
      const updateId = (await run('/usr/libexec/PlistBuddy', ['-c', 'Print :CFBundleIdentifier', path.join(source, 'Contents/Info.plist')])).stdout.trim();
      if (!currentId || currentId !== updateId) throw new Error('The archive does not contain a Mira application.');
      await fs.access(path.join(source, 'Contents/MacOS', path.basename(process.execPath)));
      await installBundle(source, bundle, true, ui);
    }
    if (format !== 'nsis') await ui.status('Update installed. Reopening Mira…', 100);
    if (format !== 'nsis') app.relaunch({ execPath: process.env.APPIMAGE || process.execPath, args: [profileArg] });
    ui.close();
    await options.quit();
  } catch (error) {
    await ui.status(error instanceof Error ? error.message : 'The update failed. Please try again.');
    await ui.done();
    throw error;
  } finally {
    updating = false;
    if (!keepFiles) await fs.rm(directory, { recursive: true, force: true });
  }
}

export async function installImage(source: string, target: string) {
  const staging = await fs.mkdtemp(`${target}.update-`);
  const staged = path.join(staging, 'Mira.AppImage');
  try {
    await fs.copyFile(source, staged);
    await fs.chmod(staged, 0o755);
    await fs.rename(staged, target);
  } finally { await fs.rm(staging, { recursive: true, force: true }); }
}

export async function installBundle(source: string, bundle: string, replace: boolean,
  ui: Pick<ReturnType<typeof createUpdateProgressWindow>, 'status'>) {
  // Stage on the installation volume so both renames stay on one filesystem.
  const staging = await fs.mkdtemp(`${bundle}.update-`);
  const staged = path.join(staging, 'Mira.app');
  const backup = path.join(staging, 'previous.app');
  let keepBackup = false;
  try {
    await run('/usr/bin/ditto', [source, staged]);
    await ui.status('Verifying Mira’s signature…');
    await verifyMacUpdate(staged);
    if (!replace) {
      await fs.rename(staged, bundle);
      return;
    }
    await fs.rename(bundle, backup);
    keepBackup = true;
    try { await fs.rename(staged, bundle); }
    catch (error) {
      await fs.rename(backup, bundle);
      keepBackup = false;
      throw error;
    }
    keepBackup = false;
  } finally { if (!keepBackup) await fs.rm(staging, { recursive: true, force: true }); }
}
