import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clampSplitPercent, closeSplit, getSplitPartner, openSplit } from '../src/features/tabs/splitView.ts';

type Tab = { id: string; splitId?: string };
const tabs: Tab[] = ['a', 'b', 'c'].map((id) => ({ id }));

test('pairs two tabs and lets go of earlier partners', () => {
  const paired = openSplit(tabs, 'a', 'b', 'one');
  assert.equal(getSplitPartner(paired, 'a')?.id, 'b');
  assert.equal(getSplitPartner(paired, 'b')?.id, 'a');
  assert.equal(getSplitPartner(paired, 'c'), undefined);
  const moved = openSplit(paired, 'a', 'c', 'two');
  assert.deepEqual([getSplitPartner(moved, 'a')?.id, getSplitPartner(moved, 'b'), moved[1].splitId], ['c', undefined, undefined]);
  assert.equal(openSplit(tabs, 'a', 'a', 'x'), tabs);
  assert.equal(openSplit(tabs, 'a', 'missing', 'x'), tabs);
});

test('closing the split or one of its tabs leaves a normal tab', () => {
  const paired = openSplit(tabs, 'a', 'b', 'one');
  assert.ok(closeSplit(paired, 'b').every((tab) => !tab.splitId));
  assert.equal(closeSplit(paired, 'c'), paired);
  assert.equal(getSplitPartner(paired.filter((tab) => tab.id !== 'b'), 'a'), undefined);
});

test('neither side can be dragged away', () => {
  assert.deepEqual([clampSplitPercent(5), clampSplitPercent(50), clampSplitPercent(99), clampSplitPercent(NaN)], [20, 50, 80, 50]);
});
