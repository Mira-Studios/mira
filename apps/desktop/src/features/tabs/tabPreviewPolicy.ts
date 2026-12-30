/** Asks for a background tab to be drawn behind the page on screen, or for none. */
export const DRAW_TAB_EVENT = 'mira:draw-tab';

/** The address as shown under a tab's title, without the parts everyone knows. */
export function previewAddress(url: string): string {
  try {
    const { protocol, host, pathname, search } = new URL(url);
    if (!/^https?:$/.test(protocol)) return url.length > 200 ? `${url.slice(0, 200)}…` : url;
    const address = `${host.replace(/^www\./, '')}${pathname === '/' && !search ? '' : pathname + search}`;
    return address.length > 200 ? `${address.slice(0, 200)}…` : address;
  } catch {
    return url;
  }
}

type Rect = { left: number; right: number; top: number; bottom: number };

/** Below a horizontal tab, or beside a vertical one, and always inside the window. */
export function previewPosition(tab: Rect, card: { width: number; height: number }, view: { width: number; height: number }, vertical: boolean) {
  const inside = (value: number, size: number, limit: number) => Math.max(8, Math.min(value, limit - size - 8));
  if (!vertical) return { left: inside(tab.left, card.width, view.width), top: inside(tab.bottom + 6, card.height, view.height) };
  const right = tab.right + 8;
  return {
    left: right + card.width + 8 <= view.width ? right : inside(tab.left - card.width - 8, card.width, view.width),
    top: inside(tab.top, card.height, view.height),
  };
}
