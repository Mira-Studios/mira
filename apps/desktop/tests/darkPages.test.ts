import assert from 'node:assert/strict';
import test from 'node:test';
import { darkPageHost, findLightSite, normalizeLightSites } from '../electron/darkPagesPolicy.ts';

test('only websites are darkened', () => {
  assert.equal(darkPageHost('https://www.page.example/a'), 'page.example');
  for (const url of ['mira://Settings', 'file:///a.html', 'about:blank', 'view-source:https://page.example/', '']) assert.equal(darkPageHost(url), null);
});

test('a site that stays light includes its subdomains, not lookalikes', () => {
  const sites = normalizeLightSites(['www.page.example', 'page.example', 3, '', 'a b']);
  assert.deepEqual(sites, ['page.example']);
  assert.equal(findLightSite('https://mail.page.example/', sites), 'page.example');
  assert.equal(findLightSite('https://otherpage.example/', sites), undefined);
});
