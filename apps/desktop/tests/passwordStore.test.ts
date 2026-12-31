import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { passwordOrigin, PasswordStore } from '../electron/passwordStore.ts';

const cipher = {
  encrypt: (text: string) => Buffer.from(text).toString('hex'),
  decrypt: (text: string) => Buffer.from(text, 'hex').toString(),
};
function setup() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'mira-passwords-'));
  const file = path.join(directory, 'passwords.v1.json');
  return { file, open: () => new PasswordStore(directory, cipher), clean: () => fs.rmSync(directory, { recursive: true, force: true }) };
}

test('passwords only belong to secure and local origins', () => {
  assert.equal(passwordOrigin('https://example.com/login?next=/'), 'https://example.com');
  assert.equal(passwordOrigin('http://localhost:3000/'), 'http://localhost:3000');
  assert.equal(passwordOrigin('http://127.0.0.1/'), 'http://127.0.0.1');
  for (const url of ['http://example.com/', 'http://localhost.example.com/', 'http://127.0.0.1.example.com/', 'file:///a', 'null', 'data:text/html,x'])
    assert.equal(passwordOrigin(url), null, url);
});

test('saves, updates and finds logins per origin', async () => {
  const { file, open, clean } = setup();
  try {
    const store = open();
    assert.deepEqual(await store.settings(), { enabled: true, never: [] });
    assert.equal(fs.existsSync(file), false, 'Nothing is written before a change');
    await Promise.all([store.save('https://a.test', 'ann', 'first'), store.save('https://a.test', 'bob', 'other'), store.save('https://b.test', 'ann', 'third')]);
    await store.save('https://a.test', 'ann', 'second');
    const again = open();
    assert.deepEqual((await again.list('https://a.test')).map((login) => login.username), ['ann', 'bob']);
    assert.equal((await again.list()).length, 3);
    const [ann, bob] = await again.list('https://a.test');
    assert.deepEqual(await again.reveal(ann.id), { username: 'ann', password: 'second' });
    assert.ok(!fs.readFileSync(file, 'utf8').includes('second'), 'The file never holds a readable password');
    assert.ok(!('password' in ann), 'Lists leave passwords out');
    if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await again.markUsed(bob.id);
    assert.equal((await again.list('https://a.test'))[0].username, 'bob');
    await again.delete(ann.id);
    assert.equal(await again.reveal(ann.id), null);
  } finally { clean(); }
});

test('remembers sites that should never be saved', async () => {
  const { open, clean } = setup();
  try {
    await open().setNever('https://a.test', true);
    await open().setEnabled(false);
    assert.deepEqual(await open().settings(), { enabled: false, never: ['https://a.test'] });
    await open().setNever('https://a.test', false);
    assert.deepEqual((await open().settings()).never, []);
  } finally { clean(); }
});

test('an unreadable file is reported and never replaced', async () => {
  const { file, open, clean } = setup();
  try {
    fs.writeFileSync(file, '{"version":2}');
    const store = open();
    await assert.rejects(store.list());
    await assert.rejects(store.save('https://a.test', 'ann', 'x'));
    assert.equal(fs.readFileSync(file, 'utf8'), '{"version":2}');
  } finally { clean(); }
});
