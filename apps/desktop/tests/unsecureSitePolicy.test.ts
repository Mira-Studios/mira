import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import {
  consumePendingHttpsUpgradeHttpUrl, isHttpsUpgradeFailure, isLoopbackHost, toHttpsUrlFromHttp, upgradeTypedAddress,
} from '../src/features/security/unsecureSitePolicy.ts';

const stored = new Map<string, string>();
Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
  getItem: (key: string) => stored.get(key) ?? null,
  setItem: (key: string, value: string) => stored.set(key, value),
  removeItem: (key: string) => stored.delete(key),
} });
beforeEach(() => stored.clear());

test('loopback addresses are never upgraded to HTTPS', () => {
  for (const host of ['localhost', 'app.localhost', '127.0.0.1', '127.1.2.3', '[::1]']) {
    assert.equal(isLoopbackHost(host), true, host);
    assert.equal(toHttpsUrlFromHttp(`http://${host}:3000/`), null, host);
  }
  for (const host of ['example.com', 'localhost.example.com', '192.168.1.1', '127.0.0.1.example.com'])
    assert.equal(isLoopbackHost(host), false, host);
  assert.equal(upgradeTypedAddress('http://localhost:3000', 'http://localhost:3000/'), 'http://localhost:3000/');
});

test('typed addresses remember HTTP unless HTTPS was requested', () => {
  assert.equal(upgradeTypedAddress('http://example.com', 'http://example.com/'), 'https://example.com/');
  assert.equal(consumePendingHttpsUpgradeHttpUrl('https://example.com/'), 'http://example.com/');
  assert.equal(upgradeTypedAddress('192.168.1.1', 'https://192.168.1.1/'), 'https://192.168.1.1/');
  assert.equal(consumePendingHttpsUpgradeHttpUrl('https://192.168.1.1/'), 'http://192.168.1.1/');
  assert.equal(upgradeTypedAddress('https://example.com', 'https://example.com/'), 'https://example.com/');
  assert.equal(consumePendingHttpsUpgradeHttpUrl('https://example.com/'), null);
});

test('offers HTTP for certificate, reset and timeout failures but not when offline', () => {
  for (const errorCode of [-100, -101, -102, -104, -107, -118, -200, -202])
    assert.equal(isHttpsUpgradeFailure({ errorCode }), true, String(errorCode));
  assert.equal(isHttpsUpgradeFailure({ errorCode: -113, errorDescription: 'ERR_SSL_VERSION_OR_CIPHER_MISMATCH' }), true);
  for (const errorCode of [-3, -105, -106, -300])
    assert.equal(isHttpsUpgradeFailure({ errorCode, errorDescription: '' }), false, String(errorCode));
});
