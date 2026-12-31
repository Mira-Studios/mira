export type SleepCandidate = {
  id: string;
  isSleeping: boolean;
  editorDirty?: boolean;
  restoreDeferred?: boolean;
  audible?: boolean;
  /** Shared by two tabs that are shown side by side. */
  splitId?: string;
};

export type SleepGuards = {
  activeId: string | null;
  pipSourceTabId: string | null;
  hasDevTools: (tabId: string) => boolean;
  hasPendingPrompt: (tabId: string) => boolean;
};

/** Tabs that the sleep timer and Sleep now must leave awake. */
export function isTabSleepProtected(tab: SleepCandidate, guards: SleepGuards): boolean {
  return tab.id === guards.activeId
    || tab.id === guards.pipSourceTabId
    || tab.restoreDeferred === true
    || tab.editorDirty === true
    || guards.hasDevTools(tab.id)
    || guards.hasPendingPrompt(tab.id);
}

/** Ids of the requested tabs that would sleep now, in tab order. */
export function selectTabIdsToSleep(
  tabs: SleepCandidate[],
  requestedIds: readonly string[],
  options: SleepGuards & { skipAudible: boolean },
): string[] {
  const requested = new Set(requestedIds);
  const visibleSplitId = tabs.find(tab => tab.id === options.activeId)?.splitId;
  return tabs
    .filter(tab => requested.has(tab.id)
      && !tab.isSleeping
      && !(visibleSplitId && tab.splitId === visibleSplitId)
      && !(options.skipAudible && tab.audible === true)
      && !isTabSleepProtected(tab, options))
    .map(tab => tab.id);
}
