export type Bounds = { x: number; y: number; width: number; height: number };

const MIN_VISIBLE_WIDTH = 120;
const TITLE_BAR_HEIGHT = 38;

/**
 * Keep saved bounds while the title bar can still be grabbed on some display.
 * Otherwise center the window on the first work area, e.g. after unplugging a monitor.
 */
export function reachableBounds(bounds: Bounds, workAreas: Bounds[]): Bounds {
  const [primary] = workAreas;
  if (!primary) return bounds;
  const reachable = workAreas.some((area) => {
    const visibleWidth = Math.min(bounds.x + bounds.width, area.x + area.width) - Math.max(bounds.x, area.x);
    return visibleWidth >= Math.min(MIN_VISIBLE_WIDTH, bounds.width)
      && bounds.y + TITLE_BAR_HEIGHT > area.y
      && bounds.y + TITLE_BAR_HEIGHT <= area.y + area.height;
  });
  if (reachable) return bounds;
  const width = Math.min(bounds.width, primary.width);
  const height = Math.min(bounds.height, primary.height);
  return {
    x: Math.round(primary.x + (primary.width - width) / 2),
    y: Math.round(primary.y + (primary.height - height) / 2),
    width, height,
  };
}
