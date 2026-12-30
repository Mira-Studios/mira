/**
 * @format
 */

import React from 'react';
import { Modal } from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import MiraApp from '../src/MiraApp';
import { saveAppState } from '../src/app/appState';
import { initializeStorageCache } from '../src/storage/cacheStorage';

const act = (change: () => void) => ReactTestRenderer.act(async () => change());
const touch = (pageY: number) => ({ nativeEvent: { pageY, touches: [{ pageY }] } });

test.each(['tap', 'swipe up'])('a %s on the menu button opens the menu', async (gesture) => {
  jest.useFakeTimers();
  await initializeStorageCache();
  saveAppState({ onboardingCompleted: true, lastOpenedAt: 1 });
  let app: ReactTestRenderer.ReactTestRenderer;
  await act(() => { app = ReactTestRenderer.create(<MiraApp />); });
  const { root } = app!;
  const menuOpen = () => root.findAllByType(Modal).some((item) => item.props.visible);
  const button = () => root.findAll((item) => !!item.props.onTouchStart && !!item.props.onPress && typeof item.type !== 'string')[0].props;

  await act(() => button().onTouchStart(touch(100)));
  if (gesture === 'swipe up') {
    await act(() => button().onTouchMove(touch(70)));
    expect(menuOpen()).toBe(true);
  } else {
    expect(menuOpen()).toBe(false);
    // Lifting the finger ends the touch and the press in one event.
    const { onTouchEnd, onPress } = button();
    await act(() => { onTouchEnd?.(); onPress(); });
    expect(menuOpen()).toBe(true);
  }
  await act(() => app.unmount());
});
