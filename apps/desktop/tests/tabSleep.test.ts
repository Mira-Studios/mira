import assert from 'node:assert/strict';
import { test } from 'node:test';
import { selectTabIdsToSleep, type SleepCandidate } from '../src/features/tabs/tabSleep.ts';

const none = () => false;
const guards = { activeId: 'active', pipSourceTabId: null, hasDevTools: none, hasPendingPrompt: none };
const tab = (id: string, extra: Partial<SleepCandidate> = {}): SleepCandidate => ({ id, isSleeping: false, ...extra });

test('sleep now puts every requested idle tab to sleep, in tab order', () => {
  const tabs = [tab('active'), tab('a'), tab('b'), tab('c')];
  assert.deepEqual(selectTabIdsToSleep(tabs, ['c', 'a', 'active'], { ...guards, skipAudible: false }), ['a', 'c']);
});

test('the active tab, already sleeping tabs and unrequested tabs are never selected', () => {
  const tabs = [tab('active'), tab('asleep', { isSleeping: true }), tab('idle')];
  assert.deepEqual(selectTabIdsToSleep(tabs, ['active', 'asleep', 'idle'], { ...guards, skipAudible: false }), ['idle']);
  assert.deepEqual(selectTabIdsToSleep(tabs, [], { ...guards, skipAudible: false }), []);
});

test('unsaved editors, restore-deferred tabs, PiP sources, DevTools and pending prompts stay awake', () => {
  const tabs = [
    tab('dirty', { editorDirty: true }),
    tab('deferred', { restoreDeferred: true }),
    tab('pip'),
    tab('devtools'),
    tab('prompt'),
    tab('plain'),
  ];
  const options = {
    activeId: 'active',
    pipSourceTabId: 'pip',
    hasDevTools: (id: string) => id === 'devtools',
    hasPendingPrompt: (id: string) => id === 'prompt',
    skipAudible: false,
  };
  const ids = ['dirty', 'deferred', 'pip', 'devtools', 'prompt', 'plain'];
  assert.deepEqual(selectTabIdsToSleep(tabs, ids, options), ['plain']);
});

test('an explicit single-tab sleep may sleep an audible tab, but bulk sleeps skip it', () => {
  const tabs = [tab('active'), tab('music', { audible: true }), tab('quiet')];
  assert.deepEqual(selectTabIdsToSleep(tabs, ['music'], { ...guards, skipAudible: false }), ['music']);
  assert.deepEqual(selectTabIdsToSleep(tabs, ['music', 'quiet'], { ...guards, skipAudible: true }), ['quiet']);
});

test('a tab shown next to the active one stays awake', () => {
  const pair = (id: string, splitId?: string) => ({ id, isSleeping: false, splitId });
  const tabs = [pair('active', 'one'), pair('beside', 'one'), pair('other', 'two'), pair('single')];
  assert.deepEqual(selectTabIdsToSleep(tabs, ['beside', 'other', 'single'], { ...guards, skipAudible: true }), ['other', 'single']);
});
