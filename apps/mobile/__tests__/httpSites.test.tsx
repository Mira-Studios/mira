/**
 * @format
 */

import React from 'react';
import { Linking, Text } from 'react-native';
import WebView from 'react-native-webview';
import ReactTestRenderer, { type ReactTestInstance } from 'react-test-renderer';
import MiraApp from '../src/MiraApp';
import { saveAppState } from '../src/app/appState';
import { initializeStorageCache, setCachedJson } from '../src/storage/cacheStorage';

const act = (change: () => void) => ReactTestRenderer.act(async () => change());
let app: ReactTestRenderer.ReactTestRenderer;

async function open(url: string) {
  jest.useFakeTimers();
  await initializeStorageCache();
  saveAppState({ onboardingCompleted: true, lastOpenedAt: 1 });
  setCachedJson('mira.mobile.session.tabs.v1', { tabs: [{ id: 'page', url, title: 'Page' }], activeId: 'page', savedAt: 1 });
  await act(() => { app = ReactTestRenderer.create(<MiraApp />); });
}
const page = () => app.root.findAll((item) => (item.type as unknown) === WebView && !!item.props.source)[0]?.props;
const address = () => page()?.source.uri as string | undefined;
async function requests(url: string) {
  let allowed: boolean | undefined;
  await act(() => { allowed = page().onShouldStartLoadWithRequest({ url, isMainFrame: true, navigationType: 'other' }); });
  return allowed;
}
async function press(label: string) {
  let button: ReactTestInstance | null = app.root.findAllByType(Text).find((item) => item.props.children === label)!;
  while (!button!.props.onPress) button = button!.parent;
  await act(() => button!.props.onPress());
}
const warning = () => app.root.findAllByType(Text).some((item) => item.props.children === 'HTTPS-First Warning');

afterEach(() => act(() => app.unmount()));

test('a site without HTTPS shows the warning and can then be opened', async () => {
  await open('https://start.example/');
  expect(await requests('http://old.example/')).toBe(false);
  expect(address()).toBe('https://old.example/');
  await act(() => page().onError({ nativeEvent: {} }));
  expect(warning()).toBe(true);

  await press('Continue to HTTP (Unsafe)');
  expect(address()).toBe('http://old.example/');
  // iOS also asks for the page that Mira opens itself.
  expect(await requests('http://old.example/')).toBe(true);
  expect(await requests('http://old.example/next')).toBe(true);
  expect(address()).toBe('http://old.example/');
});

test('a site that redirects HTTPS back to HTTP shows the warning instead of looping', async () => {
  await open('https://start.example/');
  await requests('http://loop.example/');
  expect(address()).toBe('https://loop.example/');
  await requests('http://loop.example/');
  expect(warning()).toBe(true);
});

test('a page that loaded over HTTPS can be opened again', async () => {
  await open('https://start.example/');
  for (let visit = 0; visit < 2; visit += 1) {
    await requests('http://both.example/');
    expect(address()).toBe('https://both.example/');
    await act(() => page().onLoad({ nativeEvent: {} }));
  }
});

test('an HTTP link from another app tries HTTPS first', async () => {
  jest.spyOn(Linking, 'getInitialURL').mockResolvedValueOnce('http://shared.example/');
  await open('mira://NewTab');
  expect(address()).toBe('https://shared.example/');
});
