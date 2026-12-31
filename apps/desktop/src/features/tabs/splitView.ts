/** Two tabs that share a `splitId` are shown side by side while either one is active. */
type SplitTab = { id: string; splitId?: string };

export const MIN_SPLIT_PERCENT = 20;

export function getSplitPartner<T extends SplitTab>(tabs: T[], id: string): T | undefined {
  const splitId = tabs.find((tab) => tab.id === id)?.splitId;
  if (!splitId) return undefined;
  const others = tabs.filter((tab) => tab.splitId === splitId && tab.id !== id);
  return others.length === 1 ? others[0] : undefined;
}

export function closeSplit<T extends SplitTab>(tabs: T[], id: string): T[] {
  const splitId = tabs.find((tab) => tab.id === id)?.splitId;
  return splitId ? tabs.map((tab) => tab.splitId === splitId ? { ...tab, splitId: undefined } : tab) : tabs;
}

/** Pairs two tabs. Either one leaves the split it was in. */
export function openSplit<T extends SplitTab>(tabs: T[], first: string, second: string, splitId: string): T[] {
  if (first === second || ![first, second].every((id) => tabs.some((tab) => tab.id === id))) return tabs;
  return closeSplit(closeSplit(tabs, first), second)
    .map((tab) => tab.id === first || tab.id === second ? { ...tab, splitId } : tab);
}

export function clampSplitPercent(value: number): number {
  return Number.isFinite(value) ? Math.min(100 - MIN_SPLIT_PERCENT, Math.max(MIN_SPLIT_PERCENT, value)) : 50;
}
