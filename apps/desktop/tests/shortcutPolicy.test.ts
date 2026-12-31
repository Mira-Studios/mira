import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  actionUsing, activeShortcuts, defaultShortcuts, normalizeShortcutChoices, resolveShortcut, shortcutAccelerator,
  shortcutFromKeyPress, shortcutLabel, shortcutProblem, SHORTCUT_GROUPS, type KeyPress,
} from '../electron/shortcutPolicy.ts';

const press = (key: string, code: string, held: Partial<KeyPress> = {}): KeyPress =>
  ({ key, code, control: false, meta: false, alt: false, shift: false, ...held });

test('key presses are named the same whatever the modifiers or layout do to them', () => {
  assert.equal(shortcutFromKeyPress(press('k', 'KeyK', { meta: true }), true), 'Mod+K');
  assert.equal(shortcutFromKeyPress(press('k', 'KeyK', { control: true }), true), 'Ctrl+K');
  assert.equal(shortcutFromKeyPress(press('k', 'KeyK', { control: true }), false), 'Mod+K');
  assert.equal(shortcutFromKeyPress(press('!', 'Digit1', { meta: true, shift: true }), true), 'Mod+Shift+1');
  assert.equal(shortcutFromKeyPress(press('˚', 'KeyK', { meta: true, alt: true }), true), 'Mod+Alt+K');
  assert.equal(shortcutFromKeyPress(press('л', 'KeyK', { meta: true }), true), 'Mod+K');
  assert.equal(shortcutFromKeyPress(press('a', 'KeyQ', { meta: true }), true), 'Mod+A', 'AZERTY');
  assert.equal(shortcutFromKeyPress(press('+', 'Equal', { control: true, shift: true }), false), 'Mod+Shift+=');
  assert.equal(shortcutFromKeyPress(press('ArrowLeft', 'ArrowLeft', { alt: true }), false), 'Alt+ArrowLeft');
  assert.equal(shortcutFromKeyPress(press('Meta', 'MetaLeft', { meta: true }), true), null);
});

test('typing keys and reserved shortcuts cannot be chosen', () => {
  for (const shortcut of ['K', 'Shift+K', 'ArrowDown', 'Alt+K', 'Mod+C', 'Mod+1', 'Mod+Q']) assert.ok(shortcutProblem(shortcut, true), shortcut);
  for (const shortcut of ['Mod+K', 'Ctrl+K', 'F7', 'Alt+ArrowUp', 'Mod+Alt+Shift+K']) assert.equal(shortcutProblem(shortcut, true), null, shortcut);
  assert.equal(shortcutProblem('Alt+K', false), null);
});

test('no two actions share a default, and every default can be chosen again', () => {
  for (const isMac of [true, false]) {
    const all = SHORTCUT_GROUPS.flatMap(({ actions }) => actions).flatMap(({ id }) => defaultShortcuts(id, isMac));
    assert.equal(new Set(all).size, all.length);
    for (const shortcut of all) if (!(isMac && shortcut === 'Alt+D')) assert.equal(shortcutProblem(shortcut, isMac), null, shortcut);
  }
});

test('saved choices are checked', () => {
  assert.deepEqual(normalizeShortcutChoices({
    'new-tab': 'Mod+K', 'close-tab': 'Mod+K', 'open-history': null, 'find-in-page': 'Mod+C', 'print-page': 'Shift+Mod+P', 'zoom-in': 'Mod+Boom', unknown: 'Mod+J',
  }, true), { 'new-tab': 'Mod+K', 'open-history': null });
  for (const value of [null, 'x', [], undefined]) assert.deepEqual(normalizeShortcutChoices(value, true), {});
});

test('a chosen shortcut replaces the default and wins over other defaults', () => {
  const choices = { 'new-tab': 'Mod+R', 'open-history': null };
  assert.deepEqual(resolveShortcut(press('r', 'KeyR', { meta: true }), choices, true), { action: 'new-tab' });
  assert.equal(resolveShortcut(press('t', 'KeyT', { meta: true }), choices, true), 'off');
  assert.equal(resolveShortcut(press('t', 'KeyT', { control: true }), choices, true), 'off');
  assert.equal(resolveShortcut(press('y', 'KeyY', { meta: true }), choices, true), 'off');
  assert.equal(resolveShortcut(press('F5', 'F5'), choices, true), null, 'Reload keeps its other default');
  assert.deepEqual(activeShortcuts('reload-tab', choices, true), ['F5']);
  assert.equal(actionUsing('Mod+R', choices, true)?.id, 'new-tab');
  assert.equal(actionUsing('Mod+T', choices, true), undefined);
});

test('shortcuts are written for people and for menus', () => {
  assert.equal(shortcutLabel('Mod+Alt+Shift+ArrowLeft', true), 'Cmd+Option+Shift+Left');
  assert.equal(shortcutLabel('Mod+Alt+Shift+PageUp', false), 'Ctrl+Alt+Shift+Page Up');
  assert.equal(shortcutAccelerator('Mod+Shift+ArrowLeft'), 'CommandOrControl+Shift+Left');
});
