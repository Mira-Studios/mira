// Build the renderer before running this isolated Electron flow test.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { startMira } from './miraApp.ts';

const requests: { url: string; signal: unknown }[] = [];
const server = createServer((request, response) => {
  if (request.url !== '/favicon.ico') requests.push({ url: request.url ?? '', signal: request.headers['sec-gpc'] });
  const redirect: Record<string, string> = {
    '/adds-tracking': '/adds-tracking/?utm_source=redirect', '/adds-tracking/': '/adds-tracking/?utm_source=again',
  };
  if (redirect[request.url ?? '']) response.writeHead(302, { location: redirect[request.url!] });
  else response.setHeader('content-type', 'text/html');
  response.end('<title>Page</title>');
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
const mira = await startMira('link-tracking');
const { until, evaluate, invoke, inPage } = mira;
const visit = async (from: string, to: string, message: string) => {
  await invoke('tab-open-url-in-new-tab', [url + from]);
  await until(async () => await inPage(`document.readyState === 'complete' ? location.pathname + location.search : ''`) === to, message);
};
const signal = () => inPage('String(navigator.globalPrivacyControl)');
const saved = () => mira.profileFile('app-state.json').removeLinkTracking;

try {
  await visit('/default?utm_source=mail', '/default?utm_source=mail', 'Links are untouched by default');
  assert.equal(requests.at(-1)?.signal, undefined);

  await invoke('onboarding-reset');
  await until(async () => (await mira.windowCount()) === 2, 'Setup opens');
  const next = (label: string) => until(() => evaluate<boolean>(`(() => {
    const button = document.querySelector('.onboarding-button-primary');
    if (button?.textContent !== ${JSON.stringify(label)} || button.disabled) return false;
    button.click();
    return true;
  })()`, 1), `Setup shows ${label}`);
  await next('Get started');
  await next('Continue');
  await next('Continue');
  await until(() => evaluate<boolean>(`!!document.querySelector('#onboarding-link-tracking')`, 1), 'Setup offers link tracking removal');
  assert.equal(await evaluate(`document.querySelector('#onboarding-link-tracking').checked`, 1), false, 'Setup leaves it off');
  await mira.click('#onboarding-link-tracking', 1);
  await next('Start browsing');
  await until(async () => (await mira.windowCount()) === 1, 'Setup closes');
  await until(() => saved() === true, 'The setup choice applies');
  console.log('PASS: off by default, offered during setup');

  requests.length = 0;
  await visit('/tracked?utm_source=mail&id=1&fbclid=abc', '/tracked?id=1', 'Tracking codes are removed from links');
  assert.deepEqual(requests, [{ url: '/tracked?id=1', signal: '1' }], 'The site never sees them, and receives the privacy signal');
  assert.equal(await signal(), 'true');
  await visit('/adds-tracking', '/adds-tracking/?utm_source=again', 'A site that insists still loads');
  await mira.saveSettings({ removeLinkTracking: false });
  await until(() => saved() === false, 'The choice is remembered');
  await visit('/kept?utm_source=mail', '/kept?utm_source=mail', 'Links are untouched when turned off');
  assert.equal(await signal(), 'undefined');
  assert.equal(requests.at(-1)?.signal, undefined);
  console.log('PASS: link tracking removal');
} finally {
  await mira.quit();
  server.closeAllConnections();
  server.close();
}
