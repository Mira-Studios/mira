/** Finds entries that contain every typed word in their title or address. */
export function searchHistory<T extends { title: string; url: string }>(entries: T[], query: string): T[] {
  const words = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return entries;
  return entries.filter((entry) => {
    const text = `${entry.title}\n${entry.url}\n${readable(entry.url)}`.toLocaleLowerCase();
    return words.every((word) => text.includes(word));
  });
}

/** Addresses store non-English letters encoded, but people type them as they read them. */
function readable(url: string): string {
  if (!url.includes('%')) return '';
  try { return decodeURI(url); } catch { return ''; }
}
