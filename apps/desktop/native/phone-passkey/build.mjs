import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const bin = join(homedir(), '.cargo/bin/cargo');
const cargo = (...args) =>
  execFileSync(existsSync(bin) ? bin : 'cargo', args, {
    cwd: root,
    stdio: ['ignore', 'pipe', 'inherit'],
    maxBuffer: 32 * 1024 * 1024,
  });
// The high-level adapter drops CTAP's user handle and registration ID. Expose
// the library's Token interface on a private copy of the locked crate so Mira
// can retain both. Leave discovery, Bluetooth and the secure tunnel unchanged.
const metadata = JSON.parse(cargo('metadata', '--locked', '--format-version=1'));
const dep = metadata.packages.find((p) => p.name === 'webauthn-authenticator-rs');
const copy = join(root, 'target', 'transport-' + dep.version);
const file = 'src/ctap2/ctap20.rs';
const original = dirname(dep.manifest_path);
const source = readFileSync(join(original, file), 'utf8');
const exposed = source.replace('pub(super) token: T,', 'pub token: T,');
if (source === exposed) throw new Error('Check the updated CTAP transport API');
if (!existsSync(join(copy, file)) || readFileSync(join(copy, file), 'utf8') !== exposed) {
  cpSync(original, copy, { recursive: true });
  writeFileSync(join(copy, file), exposed);
}
const args = ['build', '--locked', '--config', 'paths=' + JSON.stringify([copy])];
const target = process.argv[2];
if (target && !['aarch64-apple-darwin', 'x86_64-apple-darwin'].includes(target))
  throw new Error('Invalid target');
if (target) args.push('--release', '--target', target);
cargo(...args);
if (target) {
  const arch = target.startsWith('aarch64') ? 'arm64' : 'x64';
  mkdirSync(join(root, 'target', arch), { recursive: true });
  cpSync(
    join(root, 'target', target, 'release/mira-phone-passkey'),
    join(root, 'target', arch, 'mira-phone-passkey'),
  );
}
