/**
 * @format
 */

import React from 'react';
import { NativeModules } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import ReactTestRenderer from 'react-test-renderer';
import { BookmarksProvider } from '../src/features/bookmarks/BookmarksProvider';
import { listHistoryEntries } from '../src/features/history/clientHistory';
import { getSavedSession } from '../src/features/tabs/privateTabs';
import TabsProvider, { useTabs } from '../src/features/tabs/TabsProvider';
import { initializeStorageCache } from '../src/storage/cacheStorage';

jest.mock('react-native', () => {
  const actual = jest.requireActual('react-native');
  actual.NativeModules.MiraPrivateTabs = { isSupported: async () => true, clear: jest.fn() };
  return actual;
});

const SECRET = 'https://secret.example/';
const PUBLIC = 'https://public.example/';
let tabs: ReturnType<typeof useTabs>;

function Probe() {
  tabs = useTabs();
  return null;
}

const act = (change: () => void) => ReactTestRenderer.act(async () => change());
const load = (id: string, url: string) =>
  tabs.updateTabNavigationState(id, { url, title: 'Page', canGoBack: false, canGoForward: false, loading: false });

test('private tabs leave nothing on the device', async () => {
  await initializeStorageCache();
  await act(() => {
    ReactTestRenderer.create(
      <BookmarksProvider>
        <TabsProvider>
          <Probe />
        </TabsProvider>
      </BookmarksProvider>,
    );
  });
  const clear = NativeModules.MiraPrivateTabs.clear as jest.Mock;

  let normalId = '';
  let privateId = '';
  await act(() => { normalId = tabs.newTab(PUBLIC); });
  await act(() => load(normalId, PUBLIC));
  await act(() => { privateId = tabs.newTab(SECRET, { isPrivate: true }); });
  await act(() => load(privateId, SECRET));
  expect(tabs.activeTab?.isPrivate).toBe(true);
  expect(tabs.activeTab?.favicon).toBeUndefined();

  await act(() => tabs.duplicateTab(privateId));
  expect(tabs.activeTab?.isPrivate).toBe(true);
  await act(() => tabs.bookmarkAllTabs());
  await act(() => tabs.closeTab(tabs.activeId));
  expect(clear).not.toHaveBeenCalled();
  await act(() => tabs.closeTab(privateId));
  expect(clear).toHaveBeenCalledTimes(1);
  await act(() => load(privateId, SECRET));

  await act(() => tabs.reopenLastClosedTab());
  expect(tabs.tabs.some((tab) => tab.isPrivate)).toBe(false);
  expect((await listHistoryEntries()).map((entry) => entry.url)).toEqual([PUBLIC]);
  const stored = JSON.stringify(await AsyncStorage.multiGet([...(await AsyncStorage.getAllKeys())]));
  expect(stored).toContain('public.example');
  expect(stored).not.toContain('secret.example');
  // Nor at any earlier moment.
  expect(JSON.stringify((AsyncStorage.setItem as jest.Mock).mock.calls)).not.toContain('secret.example');
});

test('a restart returns to a normal tab', () => {
  const saved = getSavedSession([{ id: 'a' }, { id: 'b' }, { id: 'c', isPrivate: true }], 'c');
  expect(saved).toEqual({ tabs: [{ id: 'a' }, { id: 'b' }], activeId: 'b' });
  expect(getSavedSession([{ id: 'c', isPrivate: true }], 'c')).toEqual({ tabs: [], activeId: '' });
});
