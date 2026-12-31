import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hiddenElementsCss, hiddenElementsSite, hiddenOnSite, normalizeHiddenElements } from '../electron/hiddenElementsPolicy.ts';

test('only websites can have hidden elements', () => {
  assert.equal(hiddenElementsSite('https://www.example.com/page'), 'example.com');
  assert.equal(hiddenElementsSite('http://localhost:3000/'), 'localhost:3000');
  for (const url of ['mira://history', 'file:///tmp/a.html', 'nonsense']) assert.equal(hiddenElementsSite(url), null);
});

test('saved rules cannot add other styles', () => {
  assert.deepEqual(normalizeHiddenElements([
    'example.com##div.ad', 'example.com##div.ad', 'example.com##', '##div', 'example.com', 5,
    'example.com##a{color:red}', 'example.com##@import "x"', 'example.com##a/* b', 'www.example.com##div', 'a b##div',
  ]), ['example.com##div.ad']);
  assert.deepEqual(normalizeHiddenElements('x'), []);
});

test('rules apply to their own site only', () => {
  const rules = ['example.com##div.ad', 'other.com##p', 'example.com##body > div:nth-of-type(2)'];
  assert.deepEqual(hiddenOnSite('https://www.example.com/x', rules), [rules[0], rules[2]]);
  assert.equal(hiddenElementsCss('https://example.com/', rules), ':is(#m#m#m,div.ad){display:none!important}\n:is(#m#m#m,body > div:nth-of-type(2)){display:none!important}');
  assert.equal(hiddenElementsCss('https://sub.example.com/', rules), '');
});
