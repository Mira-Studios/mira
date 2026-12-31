import { NativeModules } from 'react-native';
import { clearHistoryEntries } from '../history/clientHistory';

export type BrowsingDataTypes = { history: boolean; siteData: boolean; cache: boolean };

/** Clears what websites stored in normal tabs. Rejects if the device could not do it. */
export async function clearBrowsingData({ history, siteData, cache }: BrowsingDataTypes): Promise<void> {
  if (history) await clearHistoryEntries();
  if (siteData || cache) await NativeModules.MiraBrowsingData.clear(siteData, cache);
}
