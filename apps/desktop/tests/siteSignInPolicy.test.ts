import assert from 'node:assert/strict';
import { test } from 'node:test';
import { signInRequest } from '../electron/siteSignInPolicy.ts';

const auth = { isProxy: false, host: 'router.example', port: 443 };

test('only the page being shown or opened may ask', () => {
  const details = { url: 'https://router.example/admin' };
  assert.ok(signInRequest(details, auth, ['https://router.example/']));
  assert.ok(signInRequest(details, auth, ['https://other.example/', 'https://router.example/admin']), 'A page that is still opening');
  assert.equal(signInRequest(details, auth, ['https://other.example/', undefined]), null, 'An image from another site');
  assert.equal(signInRequest(details, auth, ['https://router.example:8443/']), null, 'Another port is another server');
  assert.equal(signInRequest({ url: 'not a url' }, auth, ['']), null);
});
test('the message explains retries and unprotected connections', () => {
  const message = (url: string, firstAuthAttempt = true) => signInRequest({ url, firstAuthAttempt }, auth, [url])!.message;
  assert.match(message('https://router.example/'), /^This site needs/);
  assert.match(message('https://router.example/', false), /^That user name or password didn’t work/);
  assert.match(message('http://router.example/'), /isn’t private/);
  assert.match(message('http://localhost:8080/'), /^This site needs/);
  assert.match(message('http://app.localhost/'), /^This site needs/);
  assert.match(message('http://notlocalhost/'), /isn’t private/);
});
test('a proxy asks under its own name', () => {
  const request = signInRequest({ url: 'https://site.example/' }, { isProxy: true, host: 'proxy.example', port: 3128 }, []);
  assert.equal(request?.url, 'http://proxy.example:3128/');
  assert.match(request!.message, /proxy/);
});
