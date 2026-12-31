type BookmarkNode<T> = { type: 'bookmark' | 'folder'; url?: string; children?: T[] };

/** Find a saved page anywhere in the tree, including inside folders. */
export function findBookmarkByUrl<T extends BookmarkNode<T>>(bookmarks: T[], url: string): T | undefined {
  for (const bookmark of bookmarks) {
    if (bookmark.type === 'bookmark' && bookmark.url === url) return bookmark;
    const nested = bookmark.children && findBookmarkByUrl(bookmark.children, url);
    if (nested) return nested;
  }
  return undefined;
}
