import assert from 'node:assert/strict';
import { test } from 'node:test';
import { searchHistory } from '../src/features/history/historySearch.ts';

const entries = [
  { title: 'Banana bread recipe', url: 'https://food.example/bread' },
  { title: 'News', url: 'https://news.example/today' },
  { title: 'Überblick', url: 'https://de.example/wiki/%C3%84pfel' },
  { title: 'Broken address', url: 'https://broken.example/%E0%A4%A' },
];
const titles = (query: string) => searchHistory(entries, query).map((entry) => entry.title);

test('an empty search keeps every entry', () => {
  assert.equal(searchHistory(entries, '  '), entries);
});
test('every word must appear in the title or address', () => {
  assert.deepEqual(titles('recipe BANANA'), ['Banana bread recipe']);
  assert.deepEqual(titles('bread food.example'), ['Banana bread recipe']);
  assert.deepEqual(titles('banana news'), []);
});
test('non-English letters match, also in encoded addresses', () => {
  assert.deepEqual(titles('überblick'), ['Überblick']);
  assert.deepEqual(titles('äpfel'), ['Überblick']);
  assert.deepEqual(titles('broken'), ['Broken address']);
});
