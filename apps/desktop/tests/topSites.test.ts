import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizePinnedSites, normalizeRemovedSites, topSites, TOP_SITES_LIMIT } from '../electron/topSites.ts';

const DAY = 24 * 60 * 60 * 1000;
const now = 1_800_000_000_000;
const visit = (url: string, days = 0) => ({ url, visitedAt: now - days * DAY });
const hosts = (...args: Parameters<typeof topSites>) => topSites(...args).map((site) => site.host);

test('visits to all pages of a site count together, newest address first', () => {
  const visits = [visit('https://a.example/1'), visit('https://www.b.example/x'), visit('http://b.example/y', 1)];
  assert.deepEqual(topSites(visits, [], [], now), [
    { host: 'b.example', url: 'https://www.b.example/', pinned: false },
    { host: 'a.example', url: 'https://a.example/', pinned: false },
  ]);
});

test('recent visits count for more than old ones', () => {
  const visits = [visit('https://new.example/'), ...Array.from({ length: 5 }, () => visit('https://old.example/', 90))];
  assert.deepEqual(hosts(visits, [], [], now), ['new.example', 'old.example']);
});

test('pinned sites stay first, removed ones and other pages are left out', () => {
  const visits = [visit('https://a.example/'), visit('https://gone.example/'), visit('file:///tmp/x'), visit('mira://history'), visit('broken')];
  assert.deepEqual(topSites(visits, ['https://pin.example/'], ['gone.example'], now), [
    { host: 'pin.example', url: 'https://pin.example/', pinned: true },
    { host: 'a.example', url: 'https://a.example/', pinned: false },
  ]);
});

test('the row has a fixed length', () => {
  assert.equal(topSites(Array.from({ length: 30 }, (_, i) => visit(`https://s${i}.example/`)), [], [], now).length, TOP_SITES_LIMIT);
});

test('saved lists are checked', () => {
  assert.deepEqual(normalizePinnedSites(['https://a.example/page', 'https://a.example/', 'mira://history', 5, null]), ['https://a.example/']);
  assert.deepEqual(normalizeRemovedSites(['www.a.example', 'a.example', 'localhost:3000', 5]), ['a.example', 'localhost:3000']);
  assert.deepEqual(normalizePinnedSites('x'), []);
  assert.deepEqual(normalizeRemovedSites(undefined), []);
});
