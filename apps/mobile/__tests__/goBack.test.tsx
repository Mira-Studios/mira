/**
 * @format
 */

import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { BookmarksProvider } from '../src/features/bookmarks/BookmarksProvider';
import TabsProvider, { useTabs } from '../src/features/tabs/TabsProvider';
import { initializeStorageCache } from '../src/storage/cacheStorage';

const FIRST = 'https://first.example/';
const SECOND = 'https://second.example/';
let tabs: ReturnType<typeof useTabs>;

function Probe() {
  tabs = useTabs();
  return null;
}

const act = (change: () => void) => ReactTestRenderer.act(async () => change());
const load = (url: string, canGoBack = false, canGoForward = false) =>
  act(() => tabs.updateTabNavigationState(tabs.activeId, { url, title: 'Page', canGoBack, canGoForward, loading: false }));
const webView = { goBack: jest.fn(), goForward: jest.fn(), reload: jest.fn(), stopLoading: jest.fn(), injectJavaScript: jest.fn() };

test('Back and Forward work across typed addresses, links and tabs', async () => {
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
  const id = tabs.activeId;
  const newTabPage = tabs.activeTab!.url;

  // A typed address gets a fresh web view, which cannot go back by itself.
  await act(() => tabs.navigate(FIRST));
  tabs.registerWebView(id, webView);
  await load(FIRST);
  await act(() => tabs.navigate(SECOND));
  await load(SECOND);
  await act(() => tabs.goBack());
  expect(tabs.activeTab?.url).toBe(FIRST);
  await load(FIRST);
  await act(() => tabs.goForward());
  expect(tabs.activeTab?.url).toBe(SECOND);
  await load(SECOND);
  expect(webView.goBack).not.toHaveBeenCalled();

  // Links are left to the web view, which keeps the page's scroll position and forms.
  await load(`${SECOND}link`, true);
  await act(() => tabs.goBack());
  expect(webView.goBack).toHaveBeenCalledTimes(1);
  await load(SECOND, false, true);
  await act(() => tabs.goForward());
  expect(webView.goForward).toHaveBeenCalledTimes(1);
  await load(`${SECOND}link`, true);

  // Showing another tab replaces the web view.
  await act(() => { tabs.newTab(); });
  tabs.registerWebView(id, null);
  await act(() => tabs.setActive(id));
  tabs.registerWebView(id, webView);
  await load(`${SECOND}link`);
  for (const url of [SECOND, FIRST, newTabPage]) {
    expect(tabs.activeTab?.canGoBack).toBe(true);
    await act(() => tabs.goBack());
    expect(tabs.activeTab?.url).toBe(url);
    if (url !== newTabPage) await load(url);
  }
  expect(tabs.activeTab?.canGoBack).toBe(false);
  expect(webView.goBack).toHaveBeenCalledTimes(1);
});
