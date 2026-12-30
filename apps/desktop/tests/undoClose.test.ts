import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addClosedTab, isRecentlyClosableTab } from '../src/features/tabs/recentlyClosed.ts';
import { addTabToCloseNotice, closeNoticeAfterChange, closeNoticeMessage, type CloseNotice } from '../src/features/tabs/closeNotice.ts';
import type { Tab } from '../src/features/tabs/types.ts';

function tab(id: string, url = `https://example.com/${id}`): Tab {
  return { id, title: id, url, history: [url], historyIndex: 0, reloadToken: 0, isSleeping: false, lastActiveAt: 1 };
}

test('blank new tabs are not recordable and record nothing', () => {
  assert.equal(isRecentlyClosableTab(tab('a', 'mira://newtab')), false);
  assert.equal(isRecentlyClosableTab(tab('a', 'about:blank')), false);
  assert.equal(isRecentlyClosableTab(tab('a')), true);
  assert.deepEqual(addClosedTab([], tab('a', 'mira://newtab')), []);
});

test('the renderer supplied entry id is the id restored by Undo', () => {
  const entries = addClosedTab([], tab('a'), undefined, Number.POSITIVE_INFINITY, 'entry-1');
  assert.equal(entries[0].id, 'entry-1');
  const batch = { id: 'batch-1', tabs: [tab('b')], activeId: 'b', closedAt: Date.now() };
  const grouped = addClosedTab([], tab('b'), batch, Number.POSITIVE_INFINITY, 'ignored');
  assert.equal(grouped[0].id, 'batch-1');
});

test('one notice per user action collects every recorded tab under its entry ids', () => {
  let notice: CloseNotice | null = addTabToCloseNotice(null, 'action-1', 'entry-a');
  notice = addTabToCloseNotice(notice, 'action-1', 'entry-b');
  notice = addTabToCloseNotice(notice, 'action-1', 'entry-b');
  assert.equal(notice.count, 3);
  assert.deepEqual(notice.entryIds, ['entry-a', 'entry-b']);
  assert.equal(closeNoticeMessage(notice.count), '3 tabs closed');
  notice = addTabToCloseNotice(notice, 'action-2', 'entry-c');
  assert.equal(notice.count, 1);
  assert.deepEqual(notice.entryIds, ['entry-c']);
  assert.equal(closeNoticeMessage(notice.count), 'Tab closed');
});

test('a grouped close counts each recorded tab but restores one entry', () => {
  let notice: CloseNotice | null = null;
  for (let index = 0; index < 3; index += 1) notice = addTabToCloseNotice(notice, 'group', 'batch-1');
  assert.equal(notice?.count, 3);
  assert.deepEqual(notice?.entryIds, ['batch-1']);
});

test('the notice ends when one of its entries is reopened, but not on an unrelated change', () => {
  const a = addClosedTab([], tab('a'), undefined, Number.POSITIVE_INFINITY, 'entry-a');
  const both = addClosedTab(a, tab('b'), undefined, Number.POSITIVE_INFINITY, 'entry-b');
  const notice: CloseNotice = { key: 1, token: 't', entryIds: ['entry-b'], count: 1 };
  assert.equal(closeNoticeAfterChange(notice, both, both), notice);
  assert.equal(closeNoticeAfterChange(notice, both, a), null);
  assert.equal(closeNoticeAfterChange(notice, a, a), notice);
});

test('a stale list that predates the close does not hide a fresh notice', () => {
  const notice: CloseNotice = { key: 1, token: 't', entryIds: ['entry-new'], count: 1 };
  const before = addClosedTab([], tab('a'), undefined, Number.POSITIVE_INFINITY, 'entry-old');
  assert.equal(closeNoticeAfterChange(notice, before, before), notice);
  assert.equal(closeNoticeAfterChange(null, before, []), null);
});
