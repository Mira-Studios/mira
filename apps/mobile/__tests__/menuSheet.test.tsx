/**
 * @format
 */

import React from 'react';
import { Modal, Text } from 'react-native';
import ReactTestRenderer, { type ReactTestInstance } from 'react-test-renderer';
import MiraApp from '../src/MiraApp';
import { saveAppState } from '../src/app/appState';
import { initializeStorageCache } from '../src/storage/cacheStorage';

const act = (change: () => void) => ReactTestRenderer.act(async () => change());
let root: ReactTestInstance;
const labels = () => root.findAllByType(Text).map((item) => item.props.children);
const isOpen = () => root.findAllByType(Modal).some((modal) => modal.props.visible);
/** The nearest ancestor of a text with the given handler. */
const around = (label: string, handler: string) => {
  let node: ReactTestInstance | null = root.findAllByType(Text).find((item) => item.props.children === label) ?? null;
  while (node && !node.props[handler]) node = node.parent;
  return node!.props;
};
const touch = async (from: number, to: number) => {
  await act(() => around('Settings', 'onTouchStart').onTouchStart({ nativeEvent: { pageY: from } }));
  if (from !== to) await act(() => around('Settings', 'onTouchMove').onTouchMove({ nativeEvent: { touches: [{ pageY: to }] } }));
  await act(() => around('Settings', 'onTouchEnd').onTouchEnd());
};
const openMenu = () => act(() => {
  const button = root.findAll((item) => !!item.props.onTouchStart && !!item.props.onPress && typeof item.type !== 'string')[0];
  button.props.onPress();
});
const canScroll = () => around('Settings', 'onScroll').scrollEnabled;

test('the menu can be touched, dragged open and dragged closed', async () => {
  jest.useFakeTimers();
  await initializeStorageCache();
  saveAppState({ onboardingCompleted: true, lastOpenedAt: 1 });
  let app: ReactTestRenderer.ReactTestRenderer;
  await act(() => { app = ReactTestRenderer.create(<MiraApp />); });
  root = app!.root;
  expect(isOpen()).toBe(false);

  await openMenu();
  expect(isOpen()).toBe(true);
  expect(labels()).toContain('Settings');
  await touch(500, 500);
  expect(isOpen()).toBe(true);
  await touch(500, 495);
  expect(isOpen()).toBe(true);
  expect(canScroll()).toBe(false);

  await touch(500, 400);
  expect(isOpen()).toBe(true);
  expect(canScroll()).toBe(true);
  await touch(300, 600);
  expect(isOpen()).toBe(true);
  await touch(500, 700);
  expect(isOpen()).toBe(false);

  await openMenu();
  await act(() => around('Settings', 'onPress').onPress());
  expect(isOpen()).toBe(false);
});
