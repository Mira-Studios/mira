/**
 * @format
 */

import React from 'react';
import { Linking, Text } from 'react-native';
import WebView from 'react-native-webview';
import ReactTestRenderer from 'react-test-renderer';
import MiraApp from '../src/MiraApp';
import { saveAppState } from '../src/app/appState';
import { initializeStorageCache, setCachedJson } from '../src/storage/cacheStorage';

const { createOnShouldStartLoadWithRequest, defaultOriginWhitelist } = jest.requireActual('react-native-webview/lib/WebViewShared');
const act = (change: () => void) => ReactTestRenderer.act(async () => change());

test('email and phone links in a page are opened', async () => {
  jest.useFakeTimers();
  // Android answers this unless every kind of link is declared.
  jest.spyOn(Linking, 'canOpenURL').mockResolvedValue(false);
  const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  await initializeStorageCache();
  saveAppState({ onboardingCompleted: true, lastOpenedAt: 1 });
  setCachedJson('mira.mobile.session.tabs.v1', {
    tabs: [{ id: 'page', url: 'https://page.example/', title: 'Page' }],
    activeId: 'page',
    savedAt: 1,
  });
  let app: ReactTestRenderer.ReactTestRenderer;
  await act(() => { app = ReactTestRenderer.create(<MiraApp />); });
  const { root } = app!;
  const follow = async (url: string) => {
    const load = jest.fn();
    await act(() => {
      const { originWhitelist = defaultOriginWhitelist, onShouldStartLoadWithRequest } = root.findAll((item) => (item.type as unknown) === WebView && !!item.props.source)[0].props;
      createOnShouldStartLoadWithRequest(load, originWhitelist, onShouldStartLoadWithRequest)({ nativeEvent: { url } });
    });
    return load.mock.calls[0][0];
  };

  expect(await follow('https://page.example/next')).toBe(true);
  expect(await follow('tel:123')).toBe(false);
  expect(openURL).toHaveBeenCalledWith('tel:123');
  expect(await follow('mailto:someone@page.example')).toBe(false);
  expect(root.findAllByType(Text).some((item) => item.props.children === 'Open Email Link')).toBe(true);
  await act(() => app.unmount());
});
