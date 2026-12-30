import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { saveBrowserSettings } from '../src/features/settings/browserSettings';
import { fetchSearchSuggestions, parseSearchSuggestions } from '../src/features/search/searchSuggestions';
import { useSearchSuggestions, type SearchSuggestionRow } from '../src/features/search/useSearchSuggestions';

const fetchMock = jest.fn();
let latest: SearchSuggestionRow[] = [];

function Probe(props: { text: string; active?: boolean; isPrivate?: boolean }) {
  latest = useSearchSuggestions(props.text, props.active ?? true, props.isPrivate ?? false);
  return null;
}

function reply(body: string) {
  return { ok: true, text: async () => body };
}

function mount() {
  let renderer: ReactTestRenderer.ReactTestRenderer | undefined;
  act(() => {
    renderer = ReactTestRenderer.create(<Probe text="" />);
  });
  return renderer as ReactTestRenderer.ReactTestRenderer;
}

async function flush() {
  for (let i = 0; i < 5; i += 1) {
    await act(async () => {});
  }
}

async function typeAndWait(renderer: ReactTestRenderer.ReactTestRenderer, text: string, isPrivate = false) {
  act(() => renderer.update(<Probe text={text} isPrivate={isPrivate} />));
  await act(async () => {
    jest.advanceTimersByTime(150);
  });
  await flush();
}

beforeEach(() => {
  jest.useFakeTimers();
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(reply('["c",["cats","cat food"]]'));
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  latest = [];
  saveBrowserSettings({ searchSuggestions: true });
});

afterEach(() => {
  jest.useRealTimers();
});

test('sends nothing when the setting is off', async () => {
  saveBrowserSettings({ searchSuggestions: false });
  const renderer = mount();
  await typeAndWait(renderer, 'cats');
  expect(fetchMock).not.toHaveBeenCalled();
  expect(latest).toEqual([]);
});

test('sends nothing for private tabs', async () => {
  const renderer = mount();
  await typeAndWait(renderer, 'cats', true);
  expect(fetchMock).not.toHaveBeenCalled();
  expect(latest).toEqual([]);
});

test('sends nothing for text that would open as an address', async () => {
  const renderer = mount();
  for (const text of ['example.com', 'https://example.com', 'localhost:3000', 'mira://NewTab']) {
    await typeAndWait(renderer, text);
  }
  expect(fetchMock).not.toHaveBeenCalled();
});

test('shows suggestions when on, asking the engine without cookies', async () => {
  const renderer = mount();
  await typeAndWait(renderer, 'cat');
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const [url, init] = fetchMock.mock.calls[0];
  expect(url).toBe('https://suggestqueries.google.com/complete/search?client=firefox&q=cat');
  expect(init.credentials).toBe('omit');
  expect(latest.map((row) => row.title)).toEqual(['cats', 'cat food']);
});

test('drops late answers to text that has changed', async () => {
  let resolveOld: (value: unknown) => void = () => undefined;
  let resolveNew: (value: unknown) => void = () => undefined;
  fetchMock
    .mockReturnValueOnce(new Promise((resolve) => { resolveOld = resolve; }))
    .mockReturnValueOnce(new Promise((resolve) => { resolveNew = resolve; }));
  const renderer = mount();
  act(() => renderer.update(<Probe text="ca" />));
  await act(async () => {
    jest.advanceTimersByTime(150);
  });
  act(() => renderer.update(<Probe text="cat" />));
  await act(async () => {
    jest.advanceTimersByTime(150);
  });
  resolveNew(reply('["cat",["cats"]]'));
  await flush();
  resolveOld(reply('["ca",["cake"]]'));
  await flush();
  expect(latest.map((row) => row.title)).toEqual(['cats']);
});

test('bad responses give no suggestions', async () => {
  for (const body of ['not json', '{"0":"x"}', '["cat"]', '["cat",{"0":"x"}]']) {
    expect(parseSearchSuggestions(body)).toEqual([]);
  }
  fetchMock.mockResolvedValue(reply('not json'));
  expect(await fetchSearchSuggestions('google', 'cats')).toEqual([]);
  fetchMock.mockRejectedValue(new Error('offline'));
  expect(await fetchSearchSuggestions('google', 'cats')).toEqual([]);
  const renderer = mount();
  await typeAndWait(renderer, 'cats');
  expect(latest).toEqual([]);
});
