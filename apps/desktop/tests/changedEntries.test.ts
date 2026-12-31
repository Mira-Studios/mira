import assert from 'node:assert/strict';
import test from 'node:test';
import { changedEntries } from '../src/features/settings/changedEntries.ts';

test('only the entries that changed are returned', () => {
  const previous = { theme: 'dark', size: 1, keys: { google: 'g' } };
  assert.deepEqual(changedEntries(previous, { ...previous, keys: { google: 'g' } }), {});
  assert.deepEqual(changedEntries(previous, { theme: 'dark', size: 2 }), { size: 2 });
  assert.deepEqual(changedEntries(previous, { ...previous, keys: { google: 'x' } }), { keys: { google: 'x' } });
  assert.deepEqual(changedEntries<{ size?: number }>({}, { size: 0 }), { size: 0 });
});
