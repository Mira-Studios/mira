import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseSpellingLanguages, spellingFix } from '../electron/spellingPolicy.ts';

test('a misspelled word in a text field comes with its suggestions', () => {
  assert.deepEqual(spellingFix({ isEditable: true, misspelledWord: 'helo', dictionarySuggestions: ['hello', 'help', 'hello', 5, ''] }),
    { word: 'helo', suggestions: ['hello', 'help'] });
  assert.deepEqual(spellingFix({ isEditable: true, misspelledWord: 'qqxz' }), { word: 'qqxz', suggestions: [] });
  assert.equal(spellingFix({ isEditable: true, misspelledWord: 'x', dictionarySuggestions: Array.from({ length: 9 }, (_, i) => `w${i}`) })?.suggestions.length, 5);
});

test('nothing is offered without a misspelled word in a text field', () => {
  for (const params of [undefined, {}, { isEditable: true, misspelledWord: '' }, { isEditable: false, misspelledWord: 'helo' }, { isEditable: true, misspelledWord: 'x'.repeat(201) }]) {
    assert.equal(spellingFix(params), null);
  }
});

test('only known languages are kept', () => {
  assert.deepEqual(chooseSpellingLanguages(['fr', 'xx', 'en-US', 'fr'], ['en-US', 'de', 'fr']), ['en-US', 'fr']);
  assert.deepEqual(chooseSpellingLanguages('fr', ['fr']), []);
});
