import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isEmptyNewTab } from '../src/features/keepTab/keepTab.ts';

const newTabPage = 'mira://newtab';

test('only a New Tab page with no history to go back or forward to counts as an empty new tab', () => {
  assert.equal(isEmptyNewTab({ url: 'mira://newtab', history: ['mira://newtab'], historyIndex: 0 }, newTabPage), true);
  assert.equal(isEmptyNewTab({ url: ' MIRA://NEWTAB ', history: ['mira://newtab'], historyIndex: 0 }, newTabPage), true);
  assert.equal(isEmptyNewTab({ url: 'https://example.com/', history: ['https://example.com/'], historyIndex: 0 }, newTabPage), false);
  assert.equal(isEmptyNewTab({ url: 'mira://settings', history: ['mira://settings'], historyIndex: 0 }, newTabPage), false);
});

test('a New Tab page that has history is kept', () => {
  assert.equal(isEmptyNewTab({ url: 'mira://newtab', history: ['mira://newtab', 'https://example.com/'], historyIndex: 1 }, newTabPage), false);
  assert.equal(isEmptyNewTab({ url: 'mira://newtab', history: ['https://example.com/', 'mira://newtab'], historyIndex: 0 }, newTabPage), false);
});

test('the configured New Tab page address counts too', () => {
  const custom = 'https://start.example/';
  assert.equal(isEmptyNewTab({ url: 'https://start.example/', history: [custom], historyIndex: 0 }, custom), true);
  assert.equal(isEmptyNewTab({ url: 'https://example.com/', history: ['https://example.com/'], historyIndex: 0 }, 'example.com'), true);
  assert.equal(isEmptyNewTab({ url: 'https://start.example/', history: [custom], historyIndex: 0 }, newTabPage), false);
});
