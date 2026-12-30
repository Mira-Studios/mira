import assert from 'node:assert/strict';
import test from 'node:test';
import { darkPageHost, findLightSite, isDarkTime, msUntilNextChange, normalizeLightSites, normalizeTime } from '../electron/darkPagesPolicy.ts';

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

test('a schedule time must be HH:MM', () => {
  assert.equal(normalizeTime('07:30', '07:00'), '07:30');
  for (const value of ['7:30', '24:00', '12:60', '', 730, null]) assert.equal(normalizeTime(value, '07:00'), '07:00');
});

test('a span past midnight is dark from its start up to its end', () => {
  const at = (time: string) => new Date(2026, 0, 15, Number(time.slice(0, 2)), Number(time.slice(3)));
  assert.equal(isDarkTime(at('19:59'), '20:00', '07:00'), false);
  assert.equal(isDarkTime(at('20:00'), '20:00', '07:00'), true);
  assert.equal(isDarkTime(at('00:30'), '20:00', '07:00'), true);
  assert.equal(isDarkTime(at('07:00'), '20:00', '07:00'), false);
  assert.equal(isDarkTime(at('12:00'), '09:00', '17:00'), true);
  assert.equal(isDarkTime(at('17:00'), '09:00', '17:00'), false);
  assert.equal(isDarkTime(at('03:00'), '09:00', '09:00'), true);
});

test('the next schedule change is the nearest start or end', () => {
  const at = (hours: number, minutes = 0) => new Date(2026, 0, 15, hours, minutes);
  assert.equal(msUntilNextChange(at(19), '20:00', '07:00'), 60 * 60_000);
  assert.equal(msUntilNextChange(at(21), '20:00', '07:00'), 10 * 60 * 60_000);
  assert.equal(msUntilNextChange(at(6), '20:00', '07:00'), 60 * 60_000);
  assert.equal(msUntilNextChange(at(20), '20:00', '07:00'), 11 * 60 * 60_000);
});

test('the next schedule change follows daylight saving time', () => {
  const now = new Date(2026, 2, 7, 21, 0);
  assert.equal(msUntilNextChange(now, '20:00', '07:00'), new Date(2026, 2, 8, 7, 0).getTime() - now.getTime());
});
