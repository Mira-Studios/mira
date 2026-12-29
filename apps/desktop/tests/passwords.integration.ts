// Build the renderer before running this isolated Electron flow test.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { startMira } from './miraApp.ts';

// Neutral addresses: Mira returns to the previous tab once a tab opened for signing in is done.
const form = `<form method="post" action="/send"><input name="email" type="email"><input name="pass" type="password"><button>Sign in</button></form>`;
const server = createServer(async (request, response) => {
  let body = '';
  for await (const chunk of request) body += chunk;
  if (request.url === '/send') {
    const right = new URLSearchParams(body).get('pass') !== 'wrong';
    response.writeHead(303, { location: right ? '/redirect' : '/form?failed' }).end();
    return;
  }
  if (request.url === '/redirect') { response.writeHead(302, { location: '/welcome' }).end(); return; }
  response.setHeader('content-type', 'text/html');
  const page = request.url?.split('?')[0];
  response.end(`<title>${page}</title>${
    page === '/form' ? form
    : page === '/embedded' ? `<iframe src="http://localhost:${port}/form"></iframe>`
    : page === '/app' ? `<div id="app"><input id="username"><input type="password"><button type="button" onclick="setTimeout(() => app.remove(), 300)">Sign in</button></div>`
    : page === '/change' ? `<form method="post" action="/send"><input type="password" autocomplete="current-password"><input type="password" autocomplete="new-password" name="pass"><input type="password" autocomplete="new-password"><button>Change</button></form>`
    : '<h1>Welcome</h1>'}`);
});
await new Promise<void>((resolve) => server.listen(0, resolve));
const { port } = server.address() as { port: number };
const site = `http://localhost:${port}`;
const mira = await startMira('passwords', { MIRA_TEST_PAGE_FOCUS: '1' });
const { until, evaluate, invoke, command, inPage } = mira;

const guest = (index = 0) => evaluate<{ id: number; left: number; top: number }>(`(() => {
  const view = [...document.querySelectorAll('webview')].find(item => getComputedStyle(item).visibility === 'visible');
  const box = view.getBoundingClientRect();
  return { id: view.getWebContentsId(), left: box.left, top: box.top };
})()`, index);
/** Clicks an element of the page the way a person would. */
async function clickPage(selector: string, index = 0) {
  const { left, top } = await guest(index);
  const point = await inPage<[number, number]>(`(() => { const box = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [box.left + box.width / 2, box.top + box.height / 2]; })()`, index);
  await command('click', { x: left + point![0], y: top + point![1], index });
}
async function type(selector: string, value: string, index = 0) {
  await clickPage(selector, index);
  await until(async () => await inPage(`document.activeElement === document.querySelector(${JSON.stringify(selector)})`, index) === true, `${selector} is focused`);
  await command('page-type', { webContentsId: (await guest(index)).id, value, index });
  await until(async () => await inPage(`document.querySelector(${JSON.stringify(selector)}).value`, index) === value, `${selector} is typed`);
}
const key = async (value: string) => command('page-key', { webContentsId: (await guest()).id, value });
const at = (address: string, index = 0) => until(async () => await inPage(`document.readyState === 'complete' && location.pathname + location.search`, index) === address, `${address} opens`);
const prompt = (index = 0) => evaluate<string | null>(`document.querySelector('[aria-labelledby="password-save-title"]')?.textContent ?? null`, index);
const answer = (label: string) => evaluate(`[...document.querySelectorAll('[aria-labelledby="password-save-title"] button')].find(item => item.textContent === ${JSON.stringify(label)}).click(); true`);
const suggestions = (index = 0) => evaluate<string[]>(`[...document.querySelectorAll('.password-suggestion strong')].map(item => item.textContent)`, index);
const values = () => inPage<string[]>(`[...document.querySelectorAll('input')].map(input => input.value)`);
const list = async () => (await invoke<{ logins: { id: string; origin: string; username: string }[]; never: string[] }>('passwords-list'));
const names = async () => (await list()).logins.map((login) => login.username);
const reveal = async (username: string) => invoke('passwords-reveal', [{ id: (await list()).logins.find((login) => login.username === username)!.id }]);

try {
  await mira.open(`${site}/form`);
  await type('[name=email]', 'ann@example.com');
  await type('[name=pass]', 'wrong');
  await clickPage('button');
  await at('/form?failed');
  await delay(1800);
  assert.equal(await prompt(), null, 'A rejected password is not offered');
  await type('[name=email]', 'ann@example.com');
  await type('[name=pass]', 'first secret');
  await key('Enter');
  await at('/welcome');
  await until(async () => (await prompt())?.includes('Save password?') === true, 'A login that worked is offered');
  assert.deepEqual(await names(), [], 'Nothing is saved without asking');
  await answer('Save');
  await until(async () => (await names()).join() === 'ann@example.com', 'The login is saved');
  await until(async () => await prompt() === null, 'The question closes');
  const file = path.join(mira.data, 'Profiles/default/passwords.v1.json');
  assert.ok(!fs.readFileSync(file, 'utf8').includes('first secret'), 'The password is not stored in plain text');
  assert.equal(await reveal('ann@example.com'), 'first secret');
  console.log('PASS: passwords are saved after signing in');

  await mira.open(`${site}/form`);
  await delay(500);
  assert.deepEqual(await values(), ['', ''], 'Pages get nothing until a login is chosen');
  await clickPage('[name=email]');
  await until(async () => (await suggestions()).join() === 'ann@example.com', 'The login is suggested');
  const [menuTop, fieldBottom] = [await evaluate<number>(`document.querySelector('.password-suggestions').getBoundingClientRect().top`),
    (await guest()).top + (await inPage<number>(`document.querySelector('[name=email]').getBoundingClientRect().bottom`))!];
  assert.ok(Math.abs(menuTop - fieldBottom) < 8, `The list is below the field: ${menuTop}, ${fieldBottom}`);
  assert.equal(await inPage(`document.documentElement.outerHTML.includes('ann@example.com')`), false, 'The page cannot see the suggestion');
  if (process.env.MIRA_TEST_SCREENSHOTS) await command('screenshot', { file: path.join(process.env.MIRA_TEST_SCREENSHOTS, 'password-suggestion.png') });
  const page = await guest();
  await command('click', { x: page.left + 300, y: page.top + 300 });
  await until(async () => !(await suggestions()).length, 'Clicking elsewhere closes the list');
  await clickPage('[name=pass]');
  await until(async () => (await suggestions()).length === 1, 'The password field suggests it too');
  await key('Down');
  await until(() => evaluate<boolean>(`!!document.querySelector('.password-suggestion[aria-selected=true]')`), 'Arrow keys choose a login');
  await key('Enter');
  await until(async () => (await values())?.join() === 'ann@example.com,first secret', 'The form is filled in');
  assert.equal(await inPage('location.pathname'), '/form', 'Choosing a login does not send the form');
  await clickPage('button');
  await at('/welcome');
  await delay(1500);
  assert.equal(await prompt(), null, 'A known password is not offered again');
  console.log('PASS: saved passwords are filled in on request');

  await mira.open(`${site}/change`);
  await type('[autocomplete=current-password]', 'first secret');
  await type('[name=pass]', 'second secret');
  await type('[autocomplete=new-password]:not([name])', 'second secret');
  await clickPage('button');
  await until(async () => (await prompt())?.includes('Update password?') === true, 'A new password is an update');
  await answer('Update');
  await until(async () => await reveal('ann@example.com') === 'second secret', 'The password is updated');
  assert.equal((await names()).length, 1);
  await mira.open(`${site}/app`);
  await type('#username', 'bob');
  await type('[type=password]', 'third');
  await clickPage('button');
  await until(async () => (await prompt())?.includes('Save password?') === true, 'Sites without page loads work');
  if (process.env.MIRA_TEST_SCREENSHOTS) await command('screenshot', { file: path.join(process.env.MIRA_TEST_SCREENSHOTS, 'password-save.png') });
  await answer('Save');
  await until(async () => (await names()).length === 2, 'A second account is saved');
  console.log('PASS: password changes and single-page sites');

  await mira.open(`http://other.localhost:${port}/form`);
  await clickPage('[name=email]');
  await delay(500);
  assert.deepEqual(await suggestions(), [], 'Other sites get no suggestions');
  await type('[name=email]', 'eve@example.com');
  await type('[name=pass]', 'fourth');
  await clickPage('button');
  await until(async () => await prompt() !== null, 'The other site is offered');
  await answer('Never for this site');
  await until(async () => (await list()).never.length === 1, 'The site is remembered');
  await mira.open(`http://other.localhost:${port}/form?again`);
  await type('[name=email]', 'eve@example.com');
  await type('[name=pass]', 'fourth');
  await clickPage('button');
  await at('/welcome');
  await delay(1500);
  assert.equal(await prompt(), null, 'A refused site is not offered again');
  await mira.open(`http://other.localhost:${port}/embedded`);
  await delay(500);
  await clickPage('iframe');
  const frame = await guest();
  await command('click', { x: frame.left + 60, y: frame.top + 28 });
  await delay(700);
  assert.deepEqual(await suggestions(), [], 'A form inside another site gets no suggestions');
  console.log('PASS: other sites get nothing');

  await mira.open('mira://Settings#section=privacy-security&subsection=passwords');
  await until(async () => await evaluate<number>(`document.querySelectorAll('[data-password-row]').length`) === 2, 'Settings lists the passwords');
  await mira.click('[aria-label^="Show password"]');
  await until(async () => await evaluate<string>(`document.querySelector('[data-password-row] code')?.textContent ?? ''`) === 'second secret', 'A password can be shown');
  if (process.env.MIRA_TEST_SCREENSHOTS) await command('screenshot', { file: path.join(process.env.MIRA_TEST_SCREENSHOTS, 'password-settings.png') });
  await evaluate(`[...document.querySelectorAll('button')].find(item => item.textContent === 'Ask again').click(); true`);
  await until(async () => !(await list()).never.length, 'A refused site can be asked again');
  await mira.click('[aria-label^="Delete password"]');
  await until(() => evaluate<boolean>(`!!document.querySelector('.site-interaction-primary')`), 'Deleting asks first');
  await mira.click('.site-interaction-primary');
  await until(async () => (await names()).join() === 'bob', 'A password can be deleted');

  await invoke('window-new-private');
  await mira.windowReady(1);
  await mira.open(`${site}/form`, 1);
  await type('[name=email]', 'zoe@example.com', 1);
  await type('[name=pass]', 'private', 1);
  await clickPage('button', 1);
  await at('/welcome', 1);
  await delay(1800);
  assert.equal(await prompt(1), null, 'Private windows save nothing');
  await mira.restart();
  assert.deepEqual(await names(), ['bob'], 'Passwords survive a restart');
  console.log('PASS: settings, private windows and restarts');
} finally {
  await mira.quit();
  server.closeAllConnections();
  server.close();
}
