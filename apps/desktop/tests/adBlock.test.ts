import assert from 'node:assert/strict';
import { test } from 'node:test';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { BlockRules, parseBlockRule } from '../electron/blockRules.ts';
import { AD_BLOCK_LIST_URLS, AdBlockLists } from '../electron/adBlockLists.ts';

test('reads hosts files and plain domain lists', () => {
  for (const [line, expected] of [
    ['0.0.0.0 Ads.Example.com # comment', 'ads.example.com'], ['127.0.0.1\tads.example.com', 'ads.example.com'],
    ['::1 ads.example.com', 'ads.example.com'], ['ads.example.com', 'ads.example.com'], ['my_ads.example.com\r', 'my_ads.example.com'],
    ['https://example.com/Ads/', 'example.com/ads/'], ['example.com/', 'example.com'], ['xn--80ak6aa92e.com', 'xn--80ak6aa92e.com'],
    ['# only a comment', null], ['', null], ['0.0.0.0 0.0.0.0', null], ['127.0.0.1 localhost', null],
    ['255.255.255.255 broadcasthost', null], ['fe80::1%lo0 localhost', null], ['0.0.0.0', null], ['a..b.com', null],
  ] as const) assert.equal(parseBlockRule(line), expected, line);
});

test('blocks domains with their subdomains and paths by whole segments', () => {
  const rules = BlockRules.from(['ads.test', 'deep.ads.test', 'video.test/pagead']);
  assert.equal(rules.matches('ads.test', '/'), true);
  assert.equal(rules.matches('x.deep.ads.test', '/'), true);
  assert.equal(rules.matches('badads.test', '/'), false);
  assert.equal(rules.matches('test', '/'), false);
  assert.equal(rules.matches('www.video.test', '/pagead/view'), true);
  assert.equal(rules.matches('video.test', '/pageadmin'), false);
  assert.equal(rules.size, 2, 'A subdomain of a blocked domain takes no space');
});

test('a listed site works when it is the page being visited', () => {
  const rules = BlockRules.from(['tracker.test', 'video.test/pagead']);
  assert.equal(rules.matches('cdn.tracker.test', '/app.js', 'www.tracker.test'), false);
  assert.equal(rules.matches('cdn.tracker.test', '/app.js', 'news.test'), true);
  assert.equal(rules.matches('cdn.tracker.test', '/app.js', 'nottracker.test'), true);
  assert.equal(rules.matches('video.test', '/pagead', 'video.test'), true, 'Path rules still apply on the site itself');
});

test('large lists stay compact, exact and survive saving', () => {
  const domains = Array.from({ length: 50_000 }, (_, i) => `host-${i}.example${i % 97}.com`);
  const data = BlockRules.from([...domains, 'video.test/pagead']).serialize();
  assert.ok(data.length < 50_000 * 8 + 200);
  const rules = BlockRules.deserialize(data);
  for (const domain of domains) assert.ok(rules.matches(domain, '/'));
  for (let i = 50_000; i < 100_000; i++) assert.ok(!rules.matches(`host-${i}.example${i % 97}.com`, '/'));
  assert.ok(rules.matches('video.test', '/pagead'));
  assert.throws(() => BlockRules.deserialize(data.subarray(0, -3)));
});

test('loads lists only while enabled, reuses a fresh cache, and never swaps in a partial set', async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mira-adblock-test-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  let requests = 0;
  let failing = '';
  const fetchText = async (url: string) => {
    requests++;
    if (url === failing) throw new Error('offline');
    return url === AD_BLOCK_LIST_URLS[0] ? '0.0.0.0 first.test\n' : 'second.test\n';
  };
  const blocks = (lists: AdBlockLists, host: string) => lists.rules.matches(host, '/');
  const lists = new AdBlockLists(directory, ['default.test'], fetchText);
  await lists.refresh();
  assert.equal(requests, 0, 'Nothing is downloaded while disabled');

  failing = AD_BLOCK_LIST_URLS[1];
  await lists.setEnabled(true);
  await lists.refresh();
  assert.deepEqual([blocks(lists, 'default.test'), blocks(lists, 'first.test'), blocks(lists, 'second.test')], [true, true, false]);
  assert.deepEqual(await fs.readdir(directory), [], 'A partial set is not cached');
  failing = '';
  await lists.refresh();
  assert.ok(blocks(lists, 'second.test'));
  failing = AD_BLOCK_LIST_URLS[0];
  await lists.refresh();
  assert.ok(blocks(lists, 'first.test'), 'A failed list keeps the full set');
  await lists.setEnabled(false);
  assert.deepEqual([blocks(lists, 'default.test'), blocks(lists, 'first.test')], [true, false], 'Rules are released');

  const before = requests;
  const restarted = new AdBlockLists(directory, ['default.test'], fetchText);
  await restarted.setEnabled(true);
  await delay(30);
  assert.ok(blocks(restarted, 'first.test'));
  assert.equal(requests, before, 'A fresh cache needs no download');
  await restarted.setEnabled(false);
  await fs.writeFile(path.join(directory, 'adblock-rules.v2.bin'), 'damaged');
  await restarted.setEnabled(true);
  assert.ok(blocks(restarted, 'default.test'));
  await restarted.setEnabled(false);
});
