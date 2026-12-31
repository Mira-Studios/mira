// Build the renderer before running this isolated Electron flow test.
import { createServer } from 'node:http';
import { startMira } from './miraApp.ts';

const server = createServer((_request, response) => {
  response.setHeader('content-type', 'text/html');
  response.end(`<title>Escape</title><script>
    addEventListener('keydown', event => { if (event.key === 'Escape') window.escaped = true; });
  </script>`);
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const mira = await startMira('escape');

try {
  await mira.open(`http://127.0.0.1:${(server.address() as { port: number }).port}/`);
  await mira.evaluate(`window.shortcuts = [];
    window.electron.ipcRenderer.on('app-shortcut', (_event, action) => window.shortcuts.push(action)); true`);
  // Keys sent while the page is still getting ready can be lost.
  const pressEscape = () => mira.evaluate(`(() => {
    const view = [...document.querySelectorAll('webview')].find(item => getComputedStyle(item).visibility === 'visible');
    view.focus();
    view.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
    view.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
    return true;
  })()`);
  await mira.until(async () => { await pressEscape(); return await mira.inPage('window.escaped === true') === true; }, 'The page receives Escape');
  await mira.until(() => mira.evaluate<boolean>(`window.shortcuts.includes('stop-loading')`), 'Mira still sees Escape');
  console.log('PASS: Escape reaches the page');
} finally {
  await mira.quit();
  server.closeAllConnections();
  server.close();
}
