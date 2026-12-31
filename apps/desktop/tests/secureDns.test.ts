import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeDnsServer, normalizeSecureDns, resolverOptions, SECURE_DNS_PROVIDERS } from '../electron/secureDnsPolicy.ts';

test('only encrypted servers are accepted', () => {
  assert.equal(normalizeDnsServer(' https://dns.example/dns-query '), 'https://dns.example/dns-query');
  assert.equal(normalizeDnsServer('https://dns.example/dns-query{?dns}'), 'https://dns.example/dns-query{?dns}');
  for (const value of ['http://dns.example/', '1.1.1.1', 'https://user:pass@dns.example/', '', null]) assert.equal(normalizeDnsServer(value), null, String(value));
});

test('unknown or incomplete choices fall back to automatic', () => {
  assert.equal(normalizeSecureDns(null).provider, 'automatic');
  assert.equal(normalizeSecureDns({ provider: 'custom', custom: 'http://dns.example/' }).provider, 'automatic');
  assert.equal(normalizeSecureDns({ provider: 'gone' }).provider, 'automatic');
  assert.equal(normalizeSecureDns({ provider: 'off' }).provider, 'off');
});

test('a chosen provider is used without falling back to readable lookups', () => {
  for (const { id, server } of SECURE_DNS_PROVIDERS)
    assert.deepEqual(resolverOptions(normalizeSecureDns({ provider: id })), { secureDnsMode: 'secure', secureDnsServers: [server] });
  assert.deepEqual(resolverOptions(normalizeSecureDns({ provider: 'custom', custom: 'https://dns.example/' })), { secureDnsMode: 'secure', secureDnsServers: ['https://dns.example/'] });
  assert.equal(resolverOptions(normalizeSecureDns({ provider: 'off' })).secureDnsMode, 'off');
  assert.equal(resolverOptions(normalizeSecureDns(null)).secureDnsMode, 'automatic');
});
