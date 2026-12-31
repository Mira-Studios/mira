// Build the renderer before running this isolated Electron flow test.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import path from 'node:path';
import { startMira } from './miraApp.ts';

let port = 0;
let attempts: string[] = [];
const server = createServer((request, response) => {
  const target = new URL(request.url ?? '/', `http://${request.headers.host}`);
  response.setHeader('content-type', 'text/html');
  if (target.pathname === '/embeds') {
    response.end(`<h1>Open page</h1><img src="http://other.localhost:${port}/private.png">`);
    return;
  }
  const sent = Buffer.from((request.headers.authorization ?? '').replace('Basic ', ''), 'base64').toString();
  if (target.pathname !== '/favicon.ico') attempts.push(`${target.pathname} ${sent}`);
  if (sent !== 'ada:päss') {
    response.writeHead(401, { 'www-authenticate': 'Basic realm="Router", charset="UTF-8"' });
    response.end('<h1>Refused</h1>');
    return;
  }
  response.end('<h1>Welcome</h1>');
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
port = (server.address() as { port: number }).port;
const url = `http://site.localhost:${port}`;
const mira = await startMira('sign-in');
const { until, evaluate, invoke, inPage } = mira;
const prompt = () => evaluate<string | null>(`document.querySelector('.site-interaction')?.innerText ?? null`);
const heading = () => inPage<string>(`document.querySelector('h1')?.textContent ?? ''`);
const answer = (name: string, password: string) => evaluate(`(() => {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  const inputs = document.querySelectorAll('.site-interaction-fields input');
  [${JSON.stringify(name)}, ${JSON.stringify(password)}].forEach((value, index) => {
    set.call(inputs[index], value);
    inputs[index].dispatchEvent(new Event('input', { bubbles: true }));
  });
  setTimeout(() => document.querySelector('.site-interaction-primary').click(), 50);
  return true;
})()`);

try {
  await mira.open(`${url}/embeds`);
  await until(() => attempts.length > 0, 'The embedded image is requested');
  assert.equal(await prompt(), null, 'An image from another site cannot ask for a password');

  attempts = [];
  await invoke('tab-open-url-in-new-tab', [`${url}/admin`]);
  await until(async () => !!(await prompt()), 'The prompt opens');
  assert.match((await prompt())!, /Sign in to site\.localhost/);
  if (process.env.MIRA_TEST_SCREENSHOTS) await mira.command('screenshot', { file: path.join(process.env.MIRA_TEST_SCREENSHOTS, 'sign-in.png') });
  await answer('ada', 'wrong');
  await until(async () => /didn’t work/.test(await prompt() ?? ''), 'A wrong password is explained');
  await answer('ada', 'päss');
  await until(async () => await heading() === 'Welcome', 'The right password opens the page');
  assert.deepEqual(attempts, ['/admin ', '/admin ada:wrong', '/admin ada:päss']);
  await until(async () => await prompt() === null, 'The prompt closes');
  await mira.open(`${url}/again`);
  assert.equal(await prompt(), null, 'It asks once per site until Mira closes');
  console.log('PASS: signing in');

  await invoke('tab-open-url-in-new-tab', [`http://second.localhost:${port}/admin`]);
  await until(async () => /second\.localhost/.test(await prompt() ?? ''), 'Another site asks for itself');
  await evaluate(`document.querySelector('.site-interaction-close').click(); true`);
  await until(async () => await heading() === 'Refused', 'Canceling shows the page the site sends');
  console.log('PASS: canceling');
} finally {
  await mira.quit();
  server.closeAllConnections();
  server.close();
}
