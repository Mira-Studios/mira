/**
 * @format
 */

import React from 'react';
import { Platform, Share, Text } from 'react-native';
import ReactTestRenderer, { type ReactTestInstance } from 'react-test-renderer';
import MiraApp from '../src/MiraApp';
import { saveAppState } from '../src/app/appState';
import { initializeStorageCache, setCachedJson } from '../src/storage/cacheStorage';

const PAGE = 'https://page.example/';
const act = (change: () => void) => ReactTestRenderer.act(async () => change());

test('sharing a page passes its address on every platform', async () => {
  jest.useFakeTimers();
  await initializeStorageCache();
  saveAppState({ onboardingCompleted: true, lastOpenedAt: 1 });
  setCachedJson('mira.mobile.session.tabs.v1', { tabs: [{ id: 'page', url: PAGE, title: 'Page' }], activeId: 'page', savedAt: 1 });
  const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
  let app: ReactTestRenderer.ReactTestRenderer;
  await act(() => { app = ReactTestRenderer.create(<MiraApp />); });
  const { root } = app!;
  const system = Platform.OS;

  for (const [os, expected] of [['android', { message: PAGE, title: 'Page' }], ['ios', { url: PAGE, title: 'Page' }]] as const) {
    Platform.OS = os;
    await act(() => root.findAll((item) => !!item.props.onTouchStart && !!item.props.onPress && typeof item.type !== 'string')[0].props.onPress());
    let button: ReactTestInstance = root.findAllByType(Text).find((item) => item.props.children === 'Share')!;
    while (!button.props.onPress) button = button.parent!;
    await act(() => button.props.onPress());
    expect(share).toHaveBeenLastCalledWith(expected);
  }
  Platform.OS = system;
});
