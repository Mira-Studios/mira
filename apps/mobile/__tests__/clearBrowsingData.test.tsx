/**
 * @format
 */

import React from 'react';
import { Alert, NativeModules, Text } from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import { BookmarksProvider } from '../src/features/bookmarks/BookmarksProvider';
import { clearBrowsingData } from '../src/features/browsingData/clearBrowsingData';
import { addHistoryEntry, listHistoryEntries } from '../src/features/history/clientHistory';
import { DEFAULT_BROWSER_SETTINGS } from '../src/features/settings/browserSettings';
import TabsProvider from '../src/features/tabs/TabsProvider';
import SettingsPage from '../src/internal/SettingsPage';
import type { MobileTheme } from '../src/internal/shared';

const theme = {
  isDark: true,
  colors: {},
  metrics: { radius: 8, panelRadius: 12, spacing: 8, controlHeight: 36, tabHeight: 36 },
} as MobileTheme;
const native = jest.fn(async () => undefined);
beforeEach(async () => {
  native.mockClear();
  NativeModules.MiraBrowsingData = { clear: native };
  await addHistoryEntry('https://page.example/', 'Page');
});

test('only the chosen data is cleared', async () => {
  await clearBrowsingData({ history: false, siteData: false, cache: true });
  expect(native).toHaveBeenLastCalledWith(false, true);
  expect(await listHistoryEntries()).toHaveLength(1);

  await clearBrowsingData({ history: true, siteData: false, cache: false });
  expect(native).toHaveBeenCalledTimes(1);
  expect(await listHistoryEntries()).toHaveLength(0);
});

test('Settings asks first, then clears and reports failures', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  let screen!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(async () => {
    screen = ReactTestRenderer.create(
      <BookmarksProvider>
        <TabsProvider>
          <SettingsPage
            theme={theme}
            settings={DEFAULT_BROWSER_SETTINGS}
            updateSettings={() => undefined}
            section="privacy-security"
          />
        </TabsProvider>
      </BookmarksProvider>,
    );
  });
  const texts = () => screen.root.findAllByType(Text).map((node) => node.props.children);
  const clear = async () => {
    const button = screen.root.findAll((node) => node.props.label === 'Clear Data')[0];
    button.props.onPress();
    expect(native).not.toHaveBeenCalled();
    await ReactTestRenderer.act(async () => alert.mock.lastCall?.[2]?.[1].onPress?.());
  };
  await clear();
  expect(native).toHaveBeenLastCalledWith(true, true);
  expect(texts()).toContain('Data cleared.');

  native.mockClear();
  native.mockRejectedValueOnce(new Error('no'));
  await clear();
  expect(texts()).toContain('Could not clear all data. Try again.');
});
