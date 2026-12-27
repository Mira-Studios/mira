import path from 'node:path';

export function setupSource(platform: string, executable: string, image?: string) {
  if (platform === 'darwin') {
    const bundle = path.posix.resolve(executable, '../../..');
    if (/^Install Mira( \d+)?\.app$/.test(path.posix.basename(bundle))) return bundle;
  }
  if (platform === 'linux' && image && /-setup( \(\d+\))?\.AppImage$/i.test(image)) return image;
  return null;
}

export function linuxLauncher(target: string) {
  // Desktop Entry strings are unescaped once before Exec argument quoting.
  if (/[\r\n%]/.test(target)) throw new Error('Choose a folder without line breaks or % signs.');
  const quoted = target.replace(/["`$\\]/g, '\\$&').replaceAll('\\', '\\\\');
  return `[Desktop Entry]
Type=Application
Name=Mira
Exec="${quoted}" %U
Icon=mira-appimage
Terminal=false
Categories=Network;WebBrowser;
MimeType=text/html;x-scheme-handler/http;x-scheme-handler/https;x-scheme-handler/mira;
`;
}
