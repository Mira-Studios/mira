const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

function macSetup(archive, temp, output) {
  const ditto = (...args) => execFileSync('/usr/bin/ditto', args);
  ditto('-x', '-k', archive, temp);
  // Only rename the outer bundle. Keep the signed contents and stapled ticket intact.
  const installer = path.join(temp, 'Install Mira.app');
  fs.renameSync(path.join(temp, 'Mira.app'), installer);
  ditto('-c', '-k', '--sequesterRsrc', '--keepParent', installer, output);
}

function windowsSetup(payload, temp, output) {
  const framework = path.join(process.env.WINDIR, 'Microsoft.NET', 'Framework64', 'v4.0.30319');
  const asset = name => path.resolve(__dirname, '../assets', name);
  const version = require('../package.json').version;
  fs.writeFileSync(path.join(temp, 'version.txt'), version);
  execFileSync(path.join(framework, 'csc.exe'), [
    '/nologo', '/target:winexe', '/platform:anycpu', '/optimize+',
    '/reference:System.Xaml.dll', '/reference:System.Windows.Forms.dll',
    ...['WindowsBase', 'PresentationCore', 'PresentationFramework'].map(name =>
      '/reference:' + path.join(framework, 'WPF', name + '.dll')),
    '/win32icon:' + asset('app_icons/app_icons.ico'),
    '/resource:' + payload + ',package',
    '/resource:' + path.join(temp, 'version.txt') + ',version',
    '/resource:' + asset('mira_icon.png') + ',logo',
    '/resource:' + path.resolve(__dirname, '../electron/setup.xaml') + ',view',
    '/out:' + output, path.join(__dirname, 'Setup.cs'),
  ], { stdio: 'inherit' });
}

// Both release workflows upload the finished artifacts by filename.
module.exports = async ({ artifactPaths }) => {
  for (const file of artifactPaths) {
    const build = /-mac-[\w-]+\.zip$/i.test(file) ? macSetup
      : /-win-(?:[\w-]+-)?setup\.exe$/i.test(file) ? windowsSetup : null;
    if (!build) continue;
    const temp = fs.mkdtempSync(path.join(path.dirname(file), '.setup-'));
    try {
      const output = path.join(temp, path.basename(file));
      build(file, temp, output);
      fs.renameSync(output, file);
      // Mira downloads complete GitHub assets. Drop the pre-wrap differential map.
      fs.rmSync(file + '.blockmap', { force: true });
    } finally { fs.rmSync(temp, { recursive: true, force: true }); }
  }
  return [];
};
