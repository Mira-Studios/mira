import assert from 'node:assert/strict';
import test from 'node:test';
import { isMutedSite, isTabSilent, normalizeMutedSites, siteOf } from '../electron/mutedSitesPolicy.ts';

test('a tab belongs to its web host without www., and only web pages have one', () => {
  assert.equal(siteOf('https://www.Page.example/a?b#c'), 'page.example');
  assert.equal(siteOf('http://127.0.0.1:8080/'), '127.0.0.1');
  for (const url of ['mira://Settings', 'file:///a.html', 'about:blank', '']) assert.equal(siteOf(url), null);
  assert.equal(siteOf(undefined), null);
});

test('the muted list is normalized to unique lower case hosts', () => {
  assert.deepEqual(normalizeMutedSites(['WWW.Page.example', 'page.example', 3, '', 'a b']), ['page.example']);
  assert.deepEqual(normalizeMutedSites(['z.example', 'a.example']), ['a.example', 'z.example']);
  assert.deepEqual(normalizeMutedSites('page.example'), []);
});

test('a muted site covers only its exact host, not subdomains or lookalikes', () => {
  const sites = ['page.example'];
  assert.equal(isMutedSite('https://page.example/', sites), true);
  assert.equal(isMutedSite('https://www.page.example/', sites), true);
  assert.equal(isMutedSite('https://mail.page.example/', sites), false);
  assert.equal(isMutedSite('https://otherpage.example/', sites), false);
});

test('a tab is silent when muted itself or when its site is muted', () => {
  const sites = ['page.example'];
  assert.equal(isTabSilent({ isMuted: true, url: 'https://other.example/' }, sites), true);
  assert.equal(isTabSilent({ url: 'https://page.example/a' }, sites), true);
  assert.equal(isTabSilent({ isMuted: false, url: 'https://other.example/' }, sites), false);
  assert.equal(isTabSilent({ url: 'mira://Settings' }, sites), false);
});
