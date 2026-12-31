// Runs the Electron suites without taking focus: node tests/runElectron.ts [name ...]
// Build the renderer first. Set MIRA_TEST_FOREGROUND=1 to watch a run.
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const desktop = fileURLToPath(new URL('../', import.meta.url));
const names = process.argv.slice(2);
// tabDrag enters real fullscreen and needs the dev server, so it only runs when named.
const suites = ['tests', 'electron'].flatMap((directory) => fs.readdirSync(path.join(desktop, directory))
  .filter((file) => /\.(integration|electron|smoke)\.ts$/.test(file) && !/^(backgroundWindows|profileWorker)\./.test(file))
  .map((file) => path.join(directory, file)))
  .filter((file) => names.length ? names.some((name) => path.basename(file).startsWith(`${name}.`)) : !file.includes('tabDrag'));

const environment: NodeJS.ProcessEnv = { ...process.env };
delete environment.ELECTRON_RUN_AS_NODE;
if (process.platform === 'darwin' && environment.MIRA_TEST_FOREGROUND !== '1') {
  // macOS activates ordinary apps as they launch. A copy marked as an agent app never is.
  const source = path.join(path.dirname(createRequire(import.meta.url).resolve('electron/package.json')), 'dist');
  const { version } = JSON.parse(fs.readFileSync(path.join(source, '../package.json'), 'utf8'));
  const copy = path.resolve(desktop, `../../.tmp/electron-background-${version}`);
  if (!fs.existsSync(copy)) {
    fs.mkdirSync(path.dirname(copy), { recursive: true });
    execFileSync('cp', ['-cR', source, `${copy}.partial`]);
    execFileSync('plutil', ['-replace', 'LSUIElement', '-bool', 'true',
      `${copy}.partial/Electron.app/Contents/Info.plist`]);
    fs.renameSync(`${copy}.partial`, copy);
  }
  environment.ELECTRON_OVERRIDE_DIST_PATH = copy;
}
const electron = execFileSync(process.execPath, ['-p', "require('electron')"], { cwd: desktop, env: environment, encoding: 'utf8' }).trim();

let failed = 0;
const run = (file: string) => new Promise<void>((resolve) => {
  const started = Date.now();
  const child = spawn(file.endsWith('.integration.ts') ? process.execPath : electron, [file],
    { cwd: desktop, env: environment, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  child.stdout.on('data', (value) => { output += value; });
  child.stderr.on('data', (value) => { output += value; });
  const timer = setTimeout(() => { output += '\nTimed out.'; child.kill(); }, 180_000);
  child.on('close', (code) => {
    clearTimeout(timer);
    console.log(`${code === 0 ? 'ok  ' : 'FAIL'} ${path.basename(file, '.ts')} (${Math.round((Date.now() - started) / 1000)}s)`);
    if (code !== 0) { failed++; console.log(output.slice(-4000)); }
    resolve();
  });
});
const queue = [...suites];
await Promise.all(Array.from({ length: 4 }, async () => { for (let file; (file = queue.shift());) await run(file); }));
console.log(`${suites.length - failed} of ${suites.length} suites passed`);
process.exitCode = failed || !suites.length ? 1 : 0;
