import type { RecentlyClosedEntry } from './recentlyClosed';

export const CLOSE_NOTICE_MS = 5000;

// One notice covers one user action: a single tab, or every tab closed by
// close-to-the-right, close-others or a group. entryIds are the recently closed
// entries to restore on Undo.
export type CloseNotice = { key: number; token: string; entryIds: string[]; count: number };

export function addTabToCloseNotice(notice: CloseNotice | null, token: string, entryId: string): CloseNotice {
  const sameAction = notice?.token === token ? notice : null;
  const entryIds = sameAction?.entryIds ?? [];
  return {
    key: (notice?.key ?? 0) + 1,
    token,
    entryIds: entryIds.includes(entryId) ? entryIds : [...entryIds, entryId],
    count: (sameAction?.count ?? 0) + 1,
  };
}

// The notice ends as soon as one of its entries is reopened some other way.
// Only entries seen in the previous list count, so a broadcast that predates
// the close cannot hide a fresh notice.
export function closeNoticeAfterChange(
  notice: CloseNotice | null,
  previous: RecentlyClosedEntry[],
  next: RecentlyClosedEntry[],
): CloseNotice | null {
  if (!notice) return null;
  const reopened = notice.entryIds.some(id =>
    previous.some(entry => entry.id === id) && !next.some(entry => entry.id === id));
  return reopened ? null : notice;
}

export function closeNoticeMessage(count: number): string {
  return count === 1 ? 'Tab closed' : `${count} tabs closed`;
}
