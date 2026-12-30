import assert from 'node:assert/strict';
import test from 'node:test';
import guard from '../electron/fingerprintGuard.cjs';
import { fingerprintSeed } from '../electron/fingerprintPolicy.ts';
import { findUnprotectedSite, fingerprintHost, normalizeFingerprintSites } from '../electron/fingerprintSites.ts';

test('sites get different noise that cannot be linked between runs', () => {
  assert.equal(fingerprintSeed('a', 'page.example'), fingerprintSeed('a', 'page.example'));
  assert.notEqual(fingerprintSeed('a', 'page.example'), fingerprintSeed('a', 'other.example'));
  assert.notEqual(fingerprintSeed('a', 'page.example'), fingerprintSeed('b', 'page.example'));
});

test('only websites are protected, and exceptions include subdomains but not lookalikes', () => {
  for (const url of ['mira://Settings', 'file:///a.html', 'about:blank', '']) assert.equal(fingerprintHost(url), null);
  const sites = normalizeFingerprintSites(['www.page.example', 'page.example', 3, '', 'a b']);
  assert.deepEqual(sites, ['page.example']);
  assert.equal(findUnprotectedSite('https://mail.page.example/', sites), 'page.example');
  assert.equal(findUnprotectedSite('https://otherpage.example/', sites), undefined);
});

test('the graphics card is hidden, and other answers stay true', () => {
  class WebGLRenderingContext {
    getParameter(name: number) { return name === 0x9246 ? 'ANGLE (Apple, Apple M1 Pro)' : name === 0x9245 ? 'Google Inc. (Apple)' : name === 0x0D33 ? 16384 : null; }
    readPixels(...args: unknown[]) { (args[6] as Uint8Array).fill(255); }
  }
  guard.installFingerprintGuard(7, { Function, Uint8Array, WebGLRenderingContext, document: {} } as unknown as Window);
  const webgl = new WebGLRenderingContext();
  assert.deepEqual([0x9245, 0x9246, 0x0D33, 1].map((name) => webgl.getParameter(name)), ['Google Inc.', 'ANGLE', 16384, null]);
  const read = () => { const pixels = new Uint8Array(4000); webgl.readPixels(0, 0, 0, 0, 0, 0, pixels); return pixels; };
  assert.deepEqual(read(), read());
  assert.deepEqual([...new Set(read())].sort(), [254, 255]);
});
