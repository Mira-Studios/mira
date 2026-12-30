/**
 * @format
 */

import React from 'react';
import { Platform, Text } from 'react-native';
import ReactTestRenderer, { type ReactTestInstance } from 'react-test-renderer';
import MiraApp from '../src/MiraApp';
import { saveAppState } from '../src/app/appState';
import { initializeStorageCache, setCachedJson } from '../src/storage/cacheStorage';

const mockReload = jest.fn();
const mockMounted = jest.fn();
jest.mock('react-native-webview', () => {
  const { forwardRef, useEffect, useImperativeHandle } = require('react');
  const MockWebView = forwardRef((_props: object, ref: unknown) => {
    useImperativeHandle(ref, () => ({ reload: mockReload }));
    useEffect(() => mockMounted(), []);
    return null;
  });
  return { __esModule: true, default: MockWebView, WebView: MockWebView };
});

const PAGE = 'https://page.example/';
const act = (change: () => void) => ReactTestRenderer.act(async () => change());
const system = Platform.OS;
let app: ReactTestRenderer.ReactTestRenderer;
const page = () => app.root.findAll((item) => !!item.props.source?.uri)[0]?.props;

beforeEach(async () => {
  jest.useFakeTimers();
  jest.setSystemTime(100_000);
  mockReload.mockClear();
  mockMounted.mockClear();
  await initializeStorageCache();
  saveAppState({ onboardingCompleted: true, lastOpenedAt: 1 });
  setCachedJson('mira.mobile.session.tabs.v1', { tabs: [{ id: 'page', url: PAGE, title: 'Page' }], activeId: 'page', savedAt: 1 });
  await act(() => { app = ReactTestRenderer.create(<MiraApp />); });
});
afterEach(async () => {
  await act(() => app.unmount());
  Platform.OS = system;
});

test('iOS reloads a page that the system stopped', async () => {
  Platform.OS = 'ios';
  await act(() => page().onContentProcessDidTerminate({}));
  expect(mockReload).toHaveBeenCalledTimes(1);
  // A page that stops again right away would otherwise reload forever.
  await act(() => page().onContentProcessDidTerminate({}));
  expect(mockReload).toHaveBeenCalledTimes(1);
  expect(page()).toBeUndefined();
});

test('Android opens a stopped page in a new web view', async () => {
  Platform.OS = 'android';
  expect(mockMounted).toHaveBeenCalledTimes(1);
  await act(() => page().onRenderProcessGone({ nativeEvent: { didCrash: false } }));
  expect(mockMounted).toHaveBeenCalledTimes(2);
  expect(page().source.uri).toBe(PAGE);
});

test('Reload on the crash page returns to the page', async () => {
  Platform.OS = 'android';
  await act(() => page().onRenderProcessGone({ nativeEvent: { didCrash: true } }));
  expect(page()).toBeUndefined();
  let button: ReactTestInstance = app.root.findAllByType(Text).find((item) => item.props.children === 'Reload')!;
  while (!button.props.onPress) button = button.parent!;
  await act(() => button.props.onPress());
  expect(page().source.uri).toBe(PAGE);
});
