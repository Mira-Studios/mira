import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isAwakeSite, normalizeAwakeSites, siteHost } from '../src/features/tabs/awakeSites.ts';

test('reads a site from what people type', () => {
  for (const [typed, host] of [['example.com', 'example.com'], ['https://www.Example.com/a?b', 'example.com'], [' chat.example.com ', 'chat.example.com'], ['localhost:3000', 'localhost'], ['http://192.168.1.1/', '192.168.1.1']])
    assert.equal(siteHost(typed), host);
  for (const typed of ['', 'music', 'two words.com', 'mira://Settings']) assert.equal(siteHost(typed), null, typed);
});

test('cleans up saved lists', () => {
  assert.deepEqual(normalizeAwakeSites(['b.com', 'https://a.com/', 'www.b.com', 3, 'nothing']), ['a.com', 'b.com']);
  assert.deepEqual(normalizeAwakeSites('a.com'), []);
});

test('covers subdomains but not lookalikes', () => {
  const sites = ['example.com'];
  for (const url of ['https://example.com/', 'http://www.example.com/a', 'https://mail.example.com/']) assert.equal(isAwakeSite(url, sites), true, url);
  for (const url of ['https://notexample.com/', 'https://example.com.evil.test/', 'mira://NewTab', 'file:///example.com']) assert.equal(isAwakeSite(url, sites), false, url);
  assert.equal(isAwakeSite('https://example.com/', []), false);
});
