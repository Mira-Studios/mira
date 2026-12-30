/**
 * Shortcuts are written as "Mod+Alt+Shift+KEY". Mod is Command on a Mac and Ctrl elsewhere,
 * so "Ctrl" only appears in Mac shortcuts.
 */
export type ShortcutChoices = Record<string, string | null>; // null: turned off
type Action = { id: string; label: string; keys: string[]; mac?: string[] };

export const SHORTCUT_GROUPS: ReadonlyArray<{ title: string; actions: ReadonlyArray<Action> }> = [
  { title: 'Tabs and windows', actions: [
    { id: 'new-tab', label: 'New tab', keys: ['Mod+T'] },
    { id: 'close-tab', label: 'Close tab', keys: ['Mod+W'] },
    { id: 'reopen-closed-tab', label: 'Reopen closed tab', keys: ['Mod+Shift+T'] },
    { id: 'activate-next-tab', label: 'Next tab', keys: ['Mod+Tab'], mac: ['Ctrl+Tab'] },
    { id: 'activate-previous-tab', label: 'Previous tab', keys: ['Mod+Shift+Tab'], mac: ['Ctrl+Shift+Tab'] },
    { id: 'move-active-tab-left', label: 'Move tab back', keys: ['Mod+Shift+PageUp'] },
    { id: 'move-active-tab-right', label: 'Move tab forward', keys: ['Mod+Shift+PageDown'] },
    { id: 'open-window', label: 'New window', keys: ['Mod+N'] },
    { id: 'new-private-window', label: 'New private window', keys: ['Mod+Shift+N'] },
    { id: 'close-window', label: 'Close window', keys: ['Mod+Shift+W'] },
    { id: 'toggle-fullscreen', label: 'Full screen', keys: ['F11'] },
  ] },
  { title: 'Pages', actions: [
    { id: 'focus-address-bar', label: 'Go to the address bar', keys: ['Mod+L', 'Alt+D', 'F6'] },
    { id: 'go-back', label: 'Back', keys: ['Alt+ArrowLeft'] },
    { id: 'go-forward', label: 'Forward', keys: ['Alt+ArrowRight'] },
    { id: 'navigate-new-tab-page', label: 'New Tab page', keys: ['Alt+Home'] },
    { id: 'reload-tab', label: 'Reload', keys: ['Mod+R', 'F5'] },
    { id: 'reload-tab-ignore-cache', label: 'Hard reload', keys: ['Mod+Shift+R', 'Mod+F5'] },
    { id: 'reload-tab-clear-cache', label: 'Clear cache and reload', keys: ['Mod+Alt+Shift+R'] },
    { id: 'find-in-page', label: 'Find in page', keys: ['Mod+F'] },
    { id: 'find-next', label: 'Find next', keys: ['Mod+G'] },
    { id: 'find-previous', label: 'Find previous', keys: ['Mod+Shift+G'] },
    { id: 'zoom-in', label: 'Zoom in', keys: ['Mod+=', 'Mod+Shift+='] },
    { id: 'zoom-out', label: 'Zoom out', keys: ['Mod+-'] },
    { id: 'zoom-reset', label: 'Reset zoom', keys: ['Mod+0'] },
    { id: 'print-page', label: 'Print', keys: ['Mod+P'] },
    { id: 'save-page', label: 'Save page', keys: ['Mod+S'] },
    { id: 'open-file', label: 'Open file', keys: ['Mod+O'] },
    { id: 'view-source', label: 'View page source', keys: ['Mod+U'] },
    { id: 'toggle-devtools', label: 'Developer tools', keys: ['F12', 'Mod+Shift+I', 'Mod+Shift+J'], mac: ['Mod+Alt+I', 'Mod+Alt+J', 'F12'] },
  ] },
  { title: 'Mira', actions: [
    { id: 'open-history', label: 'History', keys: ['Mod+H'], mac: ['Mod+Y'] },
    { id: 'open-downloads', label: 'Downloads', keys: ['Mod+J'] },
    { id: 'open-bookmarks', label: 'Bookmarks', keys: ['Mod+Shift+O'] },
    { id: 'bookmark-current-page', label: 'Bookmark this page', keys: ['Mod+D'] },
    { id: 'bookmark-all-tabs', label: 'Bookmark all tabs', keys: ['Mod+Shift+D'] },
    { id: 'toggle-bookmarks-bar', label: 'Show or hide the bookmarks bar', keys: ['Mod+Shift+B'] },
  ] },
];
const ACTIONS = new Map(SHORTCUT_GROUPS.flatMap(({ actions }) => actions).map((action) => [action.id, action]));

/** Editing, tab numbers and system shortcuts that Mira does not change. */
const RESERVED = ['Mod+C', 'Mod+X', 'Mod+V', 'Mod+Shift+V', 'Mod+A', 'Mod+Z', 'Mod+Shift+Z', 'Mod+Alt+Shift+J',
  ...Array.from('123456789', (digit) => `Mod+${digit}`)];
const RESERVED_MAC = ['Mod+Q', 'Mod+H', 'Mod+Alt+H', 'Mod+M', 'Mod+Tab', 'Mod+Shift+Tab', 'Mod+`'];
const RESERVED_OTHER = ['Mod+Y', 'Alt+F4', 'Alt+Tab'];

const NAMED_KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown', 'Tab', 'Insert', 'Delete'];
const CODE_KEYS: Record<string, string> = {
  Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'",
  Comma: ',', Period: '.', Slash: '/', Backquote: '`',
};
const MODIFIERS = ['Mod', 'Ctrl', 'Alt', 'Shift'];

export interface KeyPress { key: string; code: string; control: boolean; meta: boolean; alt: boolean; shift: boolean }

/** The typed letter on Latin layouts, otherwise the key's position. Modifiers can change `key`, as in Shift+1. */
function keyName({ key, code }: KeyPress): string | null {
  if (/^[a-z0-9]$/i.test(key)) return key.toUpperCase();
  const named = NAMED_KEYS.find((name) => name.toLowerCase() === key.toLowerCase());
  if (named) return named;
  if (/^F([1-9]|1\d|2[0-4])$/i.test(key)) return key.toUpperCase();
  return code.match(/^(?:Key|Digit)([A-Z0-9])$/)?.[1] ?? CODE_KEYS[code] ?? null;
}

/** Writes a key press as a shortcut, or null while only modifiers are held. */
export function shortcutFromKeyPress(press: KeyPress, isMac: boolean): string | null {
  const key = keyName(press);
  if (!key) return null;
  const held = { Mod: isMac ? press.meta : press.control, Ctrl: isMac && press.control, Alt: press.alt, Shift: press.shift };
  return [...MODIFIERS.filter((name) => held[name as keyof typeof held]), key].join('+');
}

/** Why a shortcut cannot be chosen, or null when it can. */
export function shortcutProblem(shortcut: string, isMac: boolean): string | null {
  const parts = shortcut.split('+');
  const key = parts.pop() ?? '';
  if (RESERVED.includes(shortcut) || (isMac ? RESERVED_MAC : RESERVED_OTHER).includes(shortcut)) {
    return `${shortcutLabel(shortcut, isMac)} is reserved.`;
  }
  // Option types letters on a Mac, and every other key is needed for typing or moving around a page.
  const usable = parts.includes('Mod') || parts.includes('Ctrl') || /^F\d/.test(key)
    || (parts.includes('Alt') && (!isMac || (NAMED_KEYS.includes(key) && key !== 'Delete')));
  return usable ? null : `Add ${isMac ? 'Cmd or Ctrl' : 'Ctrl or Alt'} to the shortcut.`;
}

function isShortcut(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const parts = value.split('+');
  const key = parts.pop() ?? '';
  return (/^[A-Z0-9]$|^F([1-9]|1\d|2[0-4])$/.test(key) || NAMED_KEYS.includes(key) || Object.values(CODE_KEYS).includes(key))
    && parts.join() === MODIFIERS.filter((name) => parts.includes(name)).join();
}

/** Keeps usable choices for known actions. The first of two actions with the same shortcut wins. */
export function normalizeShortcutChoices(value: unknown, isMac: boolean): ShortcutChoices {
  if (!value || typeof value !== 'object') return {};
  const used = new Set<string>();
  return Object.fromEntries(Object.entries(value).filter(([id, shortcut]) => {
    if (!ACTIONS.has(id)) return false;
    if (shortcut === null) return true;
    if (!isShortcut(shortcut) || shortcutProblem(shortcut, isMac) || used.has(shortcut)) return false;
    used.add(shortcut);
    return true;
  }));
}

export function defaultShortcuts(id: string, isMac: boolean): string[] {
  const action = ACTIONS.get(id);
  return (isMac && action?.mac) || action?.keys || [];
}

/** The shortcuts that currently trigger an action. A chosen shortcut takes it away from other defaults. */
export function activeShortcuts(id: string, choices: ShortcutChoices, isMac: boolean): string[] {
  if (Object.hasOwn(choices, id)) return choices[id] ? [choices[id]] : [];
  const chosen = Object.values(choices);
  return defaultShortcuts(id, isMac).filter((shortcut) => !chosen.includes(shortcut));
}

export function actionUsing(shortcut: string, choices: ShortcutChoices, isMac: boolean): { id: string; label: string } | undefined {
  return [...ACTIONS.values()].find(({ id }) => activeShortcuts(id, choices, isMac).includes(shortcut));
}

/** What a key press does because of the person's choices. `off` is a default that no longer applies. */
export function resolveShortcut(press: KeyPress, choices: ShortcutChoices, isMac: boolean): { action: string } | 'off' | null {
  const shortcut = shortcutFromKeyPress(press, isMac);
  if (!shortcut) return null;
  const chosen = Object.keys(choices).find((id) => choices[id] === shortcut);
  if (chosen) return { action: chosen };
  // Mira's defaults accept Ctrl as well as Command on a Mac.
  const variants = [shortcut, shortcut.replace(/^Ctrl\+/, 'Mod+')];
  return Object.keys(choices).some((id) => defaultShortcuts(id, isMac).some((key) => variants.includes(key))) ? 'off' : null;
}

const KEY_LABELS: Record<string, string> = { ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down', PageUp: 'Page Up', PageDown: 'Page Down' };
export function shortcutLabel(shortcut: string, isMac: boolean): string {
  return shortcut.split('+').map((part) => part === 'Mod' ? (isMac ? 'Cmd' : 'Ctrl') : part === 'Alt' && isMac ? 'Option' : KEY_LABELS[part] ?? part).join('+');
}

/** The same shortcut for an Electron menu. */
export function shortcutAccelerator(shortcut: string): string {
  return shortcut.replace(/^Mod\+/, 'CommandOrControl+').replace(/Arrow(\w+)$/, '$1');
}
