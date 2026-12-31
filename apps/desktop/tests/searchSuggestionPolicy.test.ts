import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isSuggestibleQuery, parseSearchSuggestions, searchSuggestionUrl } from '../electron/searchSuggestionPolicy.ts';

test('addresses, paths, emails and long text are never sent', () => {
  for (const query of ['how to bake bread', 'c++', 'node.js', '1984 book', 'café', 'ratio 16:9']) assert.ok(isSuggestibleQuery(query), query);
  for (const query of ['a', '192.168.1', 'https:', 'example.com/private', '/Users/me', 'C:\\files', 'me@example.com', 'see https://example.com/x', 'x'.repeat(101)]) {
    assert.ok(!isSuggestibleQuery(query), query);
  }
});

test('only known engines are asked, with the text encoded', () => {
  assert.equal(searchSuggestionUrl('duckduckgo', ' a&b=c '), 'https://duckduckgo.com/ac/?type=list&q=a%26b%3Dc');
  for (const engine of ['toString', 'https://evil.example/?q=', null, 1]) assert.equal(searchSuggestionUrl(engine, 'cats'), null);
  assert.equal(searchSuggestionUrl('google', { trim: 1 }), null);
});

test('only usable suggestions are read', () => {
  assert.deepEqual(parseSearchSuggestions('["cat",["cats","cat  food","cats",7,"",null],[],{}]'), ['cats', 'cat food']);
  for (const broken of ['', '<html>', 'null', '{}', '["cat"]', '["cat",{"0":"x"}]']) assert.deepEqual(parseSearchSuggestions(broken), []);
});
