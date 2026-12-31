import { NativeModules, Platform } from 'react-native';

type PrivateTabsNative = { isSupported: () => Promise<boolean>; clear: () => void };

const native: PrivateTabsNative | undefined = NativeModules.MiraPrivateTabs;

/** Android needs a recent System WebView to keep private tabs apart from normal ones. */
export async function arePrivateTabsSupported(): Promise<boolean> {
  if (Platform.OS === 'ios') return true;
  return (await native?.isSupported().catch(() => false)) === true;
}

/** Deletes the cookies and storage private tabs share on Android. On iOS they end with each tab. */
export function clearPrivateData(): void {
  native?.clear();
}

/** The tabs to restore after a restart. Private ones are never written to the device. */
export function getSavedSession<T extends { id: string; isPrivate?: boolean }>(
  tabs: T[],
  activeId: string,
): { tabs: T[]; activeId: string } {
  const saved = tabs.filter((tab) => !tab.isPrivate);
  return {
    tabs: saved,
    activeId: saved.some((tab) => tab.id === activeId) ? activeId : saved[saved.length - 1]?.id ?? '',
  };
}
