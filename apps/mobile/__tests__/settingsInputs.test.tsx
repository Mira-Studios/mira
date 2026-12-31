/**
 * @format
 */

import React from 'react';
import { TextInput } from 'react-native';
import ReactTestRenderer, { type ReactTestInstance } from 'react-test-renderer';
import MiraApp from '../src/MiraApp';
import { saveAppState } from '../src/app/appState';
import { getBrowserSettings, saveBrowserSettings } from '../src/features/settings/browserSettings';
import { useTabs } from '../src/features/tabs/TabsProvider';
import InternalPageRouter from '../src/internal/InternalPageRouter';
import { initializeStorageCache, setCachedJson } from '../src/storage/cacheStorage';

const act = (change: () => void) => ReactTestRenderer.act(async () => change());
let tabs: ReturnType<typeof useTabs>;
let app: ReactTestRenderer.ReactTestRenderer;

jest.mock('../src/internal/InternalPageRouter', () => {
  const actual = jest.requireActual('../src/internal/InternalPageRouter');
  return { __esModule: true, default: jest.fn(actual.default) };
});

async function open(url: string) {
  setCachedJson('mira.mobile.session.tabs.v1', { tabs: [{ id: 'page', url, title: 'Page' }], activeId: 'page', savedAt: 1 });
  await act(() => { app = ReactTestRenderer.create(<MiraApp />); });
}

const input = (value: string) =>
  app.root.findAllByType(TextInput).find((item: ReactTestInstance) => item.props.value === value && !item.props.onSubmitEditing)!;
async function type(field: ReactTestInstance, ...texts: string[]) {
  for (const text of texts) {
    await act(() => field.props.onChangeText(text));
    // The same field must still be there, or the keyboard closes.
    expect(field.props.value).toBe(text);
  }
}

beforeEach(async () => {
  jest.useFakeTimers();
  await initializeStorageCache();
  saveAppState({ onboardingCompleted: true, lastOpenedAt: 1 });
  saveBrowserSettings({ searchEngineShortcutsEnabled: true });
});
afterEach(() => act(() => app.unmount()));

test('settings fields can be cleared and typed into', async () => {
  await open('mira://settings?section=general');
  const newTabPage = input('mira://NewTab');
  await type(newTabPage, '', 'h', 'https://page.example/');
  await act(() => newTabPage.props.onEndEditing({}));
  expect(getBrowserSettings().newTabPage).toBe('https://page.example/');

  const sleep = input('3');
  await type(sleep, '', '5');
  await act(() => sleep.props.onEndEditing({}));
  expect(getBrowserSettings().tabSleepValue).toBe(5);
});

test('shortcut characters can be replaced, also by leaving the page', async () => {
  await open('mira://settings?section=search');
  const prefix = input('!');
  await type(prefix, '', '#');
  await act(() => prefix.props.onEndEditing({}));
  expect(getBrowserSettings().searchEngineShortcutPrefix).toBe('#');

  await type(input('g'), '', 'x');
  await act(() => app.unmount());
  expect(getBrowserSettings().searchEngineShortcutChars.google).toBe('x');
});

test('pasted theme JSON stays while something else in the app changes', async () => {
  const router = InternalPageRouter as unknown as jest.Mock;
  const actual = jest.requireActual('../src/internal/InternalPageRouter').default;
  router.mockImplementation((props) => {
    tabs = useTabs();
    return actual(props);
  });
  await open('mira://ThemeCreator');
  const json = app.root.findAllByType(TextInput).find((item) => item.props.multiline)!;
  await act(() => json.props.onChangeText('{"name":'));
  await act(() => tabs.newTab('https://page.example/', { activate: false }));
  expect(json.props.value).toBe('{"name":');
});
