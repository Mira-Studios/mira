const { execFileSync } = require('node:child_process');
const { join } = require('node:path');
const { Arch } = require('electron-builder');

module.exports = async ({ electronPlatformName, arch }) => {
  if (electronPlatformName !== 'darwin') return;
  const cpu = { [Arch.x64]: 'x86_64', [Arch.arm64]: 'aarch64' }[arch];
  if (!cpu) throw new Error('Unsupported Mac architecture');
  execFileSync(
    process.execPath,
    [join(__dirname, '../native/phone-passkey/build.mjs'), cpu + '-apple-darwin'],
    {
      stdio: 'inherit',
    },
  );
};
