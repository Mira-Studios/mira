/**
 * @format
 */

import React from 'react';
import { TextInput } from 'react-native';
import WebView from 'react-native-webview';
import ReactTestRenderer from 'react-test-renderer';
import MiraApp from '../src/MiraApp';
import { saveAppState } from '../src/app/appState';
import { saveBrowserSettings } from '../src/features/settings/browserSettings';
import { initializeStorageCache, removeCachedString, setCachedJson } from '../src/storage/cacheStorage';

const SESSION = 'mira.mobile.session.tabs.v1';
const act = (change: () => void) => ReactTestRenderer.act(async () => change());
let app: ReactTestRenderer.ReactTestRenderer;
const start = () => act(() => { app = ReactTestRenderer.create(<MiraApp />); });
const page = () => app.root.findAll((item) => (item.type as unknown) === WebView && !!item.props.source)[0]?.props;
const bar = () => app.root.findAllByType(TextInput).find((item) => item.props.placeholder === 'Search or enter address')!.props;
const pageMovesTo = (url: string) =>
  act(() => page().onNavigationStateChange({ url, title: 'Page', canGoBack: false, canGoForward: false, loading: false }));

beforeEach(async () => {
  jest.useFakeTimers();
  await initializeStorageCache();
  saveAppState({ onboardingCompleted: true, lastOpenedAt: 1 });
});
afterEach(() => act(() => app.unmount()));

test('typed text stays when the page changes its own address', async () => {
  setCachedJson(SESSION, { tabs: [{ id: 'page', url: 'https://page.example/', title: 'Page' }], activeId: 'page', savedAt: 1 });
  await start();
  await act(() => bar().onChangeText('some words'));
  await pageMovesTo('https://page.example/moved');
  expect(bar().value).toBe('some words');

  await act(() => bar().onBlur?.({}));
  expect(bar().value).toBe('https://page.example/moved');
  await pageMovesTo('https://page.example/again');
  expect(bar().value).toBe('https://page.example/again');

  await act(() => bar().onChangeText('other.example'));
  await act(() => bar().onSubmitEditing({}));
  await act(() => bar().onBlur?.({}));
  expect(bar().value).toBe('https://other.example/');
  expect(page().source.uri).toBe('https://other.example/');
});

test('a new tab page entered without https:// opens', async () => {
  removeCachedString(SESSION);
  saveBrowserSettings({ newTabPage: 'start.example' });
  await start();
  expect(page().source.uri).toBe('https://start.example/');
});
