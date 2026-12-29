import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LinkCleaner, removeLinkTracking } from '../electron/linkTracking.ts';

test('removes tracking parameters and leaves the rest of the address untouched', () => {
  for (const [url, expected] of [
    ['https://a.test/?utm_source=x', 'https://a.test/'],
    ['https://a.test/p?id=1&UTM_Medium=x&b=2#part', 'https://a.test/p?id=1&b=2#part'],
    ['https://a.test/p?fbclid=x&q=a+b%20c&empty&gclid=', 'https://a.test/p?q=a+b%20c&empty'],
    ['https://a.test/p?id=1', null],
    ['https://a.test/p', null],
    ['https://a.test/p?q=utm_source', null],
    ['https://a.test/p?redirect=https%3A%2F%2Fb.test%2F%3Futm_source%3Dx', null],
    ['https://a.test/#/route?utm_source=x', null],
  ] as const) assert.equal(removeLinkTracking(url), expected, url);
});

test('cleans page loads only, and once per navigation', () => {
  const cleaner = new LinkCleaner();
  const page = { id: 1, url: 'https://a.test/?utm_source=x', method: 'GET', resourceType: 'mainFrame' };
  assert.equal(cleaner.clean({ ...page, method: 'POST' }), null);
  assert.equal(cleaner.clean({ ...page, resourceType: 'xhr' }), null);
  assert.equal(cleaner.clean({ ...page, url: 'file:///a?utm_source=x' }), null);
  assert.equal(cleaner.clean(page), 'https://a.test/');
  assert.equal(cleaner.clean(page), null, 'A redirect that adds it back is followed');
  assert.equal(cleaner.clean({ ...page, id: 2 }), 'https://a.test/');
});
