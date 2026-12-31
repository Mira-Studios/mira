import { normalizeTabGroup, orderGroupedTabs, moveTabGroup as moveGroupTabs, removeTabFromGroup, TAB_GROUP_COLORS, type TabGroup } from '../../../electron/tabGroups';
import { promptDialog } from '../../components/appDialogs';
import { usePendingTabPrompts } from './usePendingTabPrompts';
import { promptMatchesTab } from './tabPromptScope';
import { createContext, useContext, useState, useReducer, useCallback, useEffect, useRef, useEffectEvent } from 'react';
import { electron } from '../../electronBridge';
import type { DevToolsDockState } from '../../../electron/devTools';
import { 
  getBrowserSettings, 
  saveBrowserSettings, 
  BROWSER_SETTINGS_CHANGED_EVENT,
  getTabSleepAfterMs,
  type StartupRestoreBehavior,
} from '../settings/browserSettings';
import { getAddressUrl } from '../history/addressInput';
import { addHistoryEntry, updateHistoryEntryTitle } from '../history/clientHistory';
import { useBookmarks } from '../bookmarks/BookmarksProvider';
import { findBookmarkByUrl } from '../bookmarks/bookmarkTree';
import miraLogo from '../../assets/mira_logo.png';
import { type Tab } from './types';
import { addClosedTab, restoreClosedEntry, type RecentlyClosedEntry } from './recentlyClosed';
import { orderPinnedTabs, moveTabInGroup } from './pinnedTabs';
import { nextPageZoom, type PageZoomAction } from '../../../electron/pageZoomPolicy';
import { getNavigationMetadata, getUpdatedFavicon, type NavigationMetadata } from './tabMetadata';
import {
  captureTabState,
  restoreTabState,
  pauseAnimations,
  resumeAnimations,
} from './tabStateManagement';
import { isLikelyAuthUrl } from './popupFlows';
import { isMutedSite, isTabSilent, normalizeMutedSites, siteOf } from '../../../electron/mutedSitesPolicy';
import { isEditorUrl, checkEditor, saveEditor, findInEditor } from '../editor/editorLifecycle';

const SESSION_STORAGE_KEY = 'mira.session.tabs.v1';
const IPC_OPEN_TAB_DEDUPE_WINDOW_MS = 500;
const INTERNAL_FAVICON_URL = miraLogo;

type FindInPageOptions = {
  forward?: boolean;
  findNext?: boolean;
  matchCase?: boolean;
};

type ScrollPageCommand = 'page-down' | 'page-up' | 'line-down' | 'line-up' | 'top' | 'bottom';

type FindInPageMatchState = {
  activeMatchOrdinal: number;
  matches: number;
  searching: boolean;
};

type WebviewElement = {
  loadURL?: (url: string, options?: unknown) => void;
  goBack?: () => void;
  goForward?: () => void;
  canGoBack?: () => boolean;
  canGoForward?: () => boolean;
  reload: () => void;
  reloadIgnoringCache?: () => void;
  isCurrentlyAudible?: () => boolean;
  isAudioMuted?: () => boolean;
  setAudioMuted?: (muted: boolean) => void;
  stop?: () => void;
  executeJavaScript?: (code: string, userGesture?: boolean) => Promise<unknown>;
  setZoomFactor?: (factor: number) => void;
  getZoomFactor?: () => number;
  findInPage: (text: string, options?: FindInPageOptions) => number;
  stopFindInPage?: (action: 'clearSelection' | 'keepSelection' | 'activateSelection') => void;
  openDevTools: () => void;
  closeDevTools: () => void;
  isDevToolsOpened: () => boolean;
  getWebContentsId?: () => number;
  getAttribute?: (qualifiedName: string) => string | null;
  guestinstance?: string;
  print?: (options?: unknown, callback?: (success: boolean, failureReason: string) => void) => void;
} | null;

type SessionSnapshot = {
  tabs: Tab[];
  activeId: string;
  savedAt: number;
};

type SessionRestoreState = {
  hasPendingRestore: boolean;
  tabCount: number;
  windowCount: number;
};

type SessionRestoreMode = 'tabs' | 'windows';

type DetachedTabWindowPosition = {
  screenX: number;
  screenY: number;
};

type MoveTabToNewWindowOptions = {
  dragMode?: boolean;
  pointerOffsetX?: number;
  pointerOffsetY?: number;
  targetWindowId?: number;
  insertionIndex?: number;
  closeSourceOnComplete?: boolean;
  moveExistingWindow?: boolean;
  windowPointerOffsetX?: number;
  windowPointerOffsetY?: number;
};

type NewTabToRightOptions = {
  activate?: boolean;
  activateDelayMs?: number;
  authFlowSourceTabId?: string;
  authFlowInitialUrl?: string;
};

type DetachedTabTransferPayload = {
  transferId: string;
  tab: Tab;
  guestInstance?: string;
  webContentsId?: number;
  append?: boolean;
  insertionIndex?: number;
};

type MailtoDispatchResponse = {
  handled?: boolean;
  openedExternally?: boolean;
  url?: string;
  title?: string;
};

type TabsContextType = {
  tabs: Tab[];
  tabAudioState: Record<string, { audible: boolean; muted: boolean }>;
  syncTabAudio: (id: string) => void;
  restoreTabAudio: (id: string, url?: string) => void;
  toggleTabMuted: (id: string) => void;
  mutedSites: string[];
  toggleSiteMuted: (id: string) => void;
  isPageLoading: boolean;
  setTabLoading: (id: string, loading: boolean) => void;
  activeId: string;
  newTab: (url?: string, options?: { activate?: boolean; activateDelayMs?: number }) => void;
  newTabToRight: (id: string, url?: string, options?: NewTabToRightOptions) => string | undefined;
  reloadTab: (id: string) => void;
  unloadEditorTab: (id: string) => void;
  duplicateTab: (id: string) => void;
  toggleTabPinned: (id: string) => void;
  createTabGroup: (tabId: string) => Promise<void>;
  moveTabToGroup: (tabId: string, groupId?: string, side?: 'before' | 'after') => void;
  moveTabGroup: (groupId: string, targetId: string, after: boolean) => void;
  updateTabGroup: (groupId: string, patch: Partial<Pick<TabGroup, 'name' | 'color' | 'collapsed'>>) => void;
  ungroupTabs: (groupId: string) => void;
  closeTabGroup: (groupId: string) => Promise<void>;
  recentlyClosed: RecentlyClosedEntry[];
  restoreRecentlyClosed: (id: string, options?: { animate?: boolean }) => void;
  openRecentlyClosed: () => void;
  reopenLastClosedTab: () => void;
  openHistory: () => void;
  openDownloads: () => void;
  openBookmarks: () => void;
  toggleBookmarksBar: () => void;
  bookmarkCurrentPage: () => void;
  bookmarkAllTabs: () => void;
  closeWindow: () => void;
  closeTab: (id: string) => void;
  closeOtherTabs: (id: string) => void;
  closeTabsToRight: (id: string) => void;
  moveTab: (fromId: string, toId: string) => void;
  moveTabToIndex: (tabId: string, toIndex: number, options?: { isPinned?: boolean }) => void;
  moveActiveTabBy: (delta: -1 | 1) => void;
  moveTabToNewWindow: (
    id: string,
    position?: DetachedTabWindowPosition,
    options?: MoveTabToNewWindowOptions,
  ) => Promise<boolean>;
  navigate: (url: string, tabId?: string, options?: { fromWebview?: boolean }) => void;
  navigateToNewTabPage: () => void;
  goBack: () => void;
  goForward: () => void;
  reload: () => void;
  reloadIgnoringCache: () => void;
  clearCacheAndReload: () => void;
  stopLoading: () => void;
  searchInPage: (query: string, options?: FindInPageOptions) => void;
  findInPageNext: (forward?: boolean) => void;
  stopFindInPage: () => void;
  findInPageActiveMatchOrdinal: number;
  findInPageMatches: number;
  findInPageSearching: boolean;
  updateFindInPageMatches: (
    tabId: string,
    requestId: number,
    activeMatchOrdinal: number,
    matches: number,
    finalUpdate?: boolean,
  ) => void;
  toggleDevTools: () => void;
  updateTabMetadata: (id: string, metadata: { title?: string; favicon?: string | null }) => void;
  syncNavigationHistory: (id: string, history: string[], index: number, offset: number, metadata?: NavigationMetadata) => void;
  printPage: () => void;
  savePage: () => void;
  openFile: () => void;
  openViewSource: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  resetZoom: () => void;
  toggleFullScreen: () => void;
  scrollPage: (command: ScrollPageCommand) => void;
  registerWebview: (id: string, el: WebviewElement) => void;
  getWebContentsIdForTab: (id: string) => number | undefined;
  setActive: (id: string) => void;
  restorePromptOpen: boolean;
  restoreRevision: number;
  isFullscreen: boolean;
  restoreTabCount: number;
  restoreWindowCount: number;
  restoreTabsFromPreviousSession: () => void;
  restoreWindowsFromPreviousSession: () => void;
  discardPreviousSession: () => void;
};

const TabsContext = createContext<TabsContextType>(null!);
/**
 * Accessor hook for tab state and tab/window actions.
 */
export const useTabs = () => useContext(TabsContext);
const MAX_RECENTLY_CLOSED_TABS = 25;
const REOPEN_CLOSED_TAB_DEDUPE_WINDOW_MS = 400;
const IPC_OPEN_TAB_ACTIVATE_DELAY_MS = 110;

/**
 * Checks whether a URL points to the configured new-tab experience.
 */
function isNewTabUrl(url: string, defaultTabUrl: string): boolean {
  const normalized = url.trim().toLowerCase();
  return normalized === 'mira://newtab' || normalized === normalizeTabNavigationUrl(defaultTabUrl).toLowerCase();
}

function createInitialTab(address: string): Tab {
  const now = Date.now();
  const url = normalizeTabNavigationUrl(address);
  return {
    id: crypto.randomUUID(),
    url,
    title: url.startsWith('mira://') ? 'New Tab' : url,
    favicon: url.startsWith('mira://') ? INTERNAL_FAVICON_URL : undefined,
    history: [url],
    historyIndex: 0,
    reloadToken: 0,
    isSleeping: false,
    lastActiveAt: now,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function normalizeMailtoNavigationUrl(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol.toLowerCase() !== 'mailto:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function toInternalMailtoTabUrl(url: string): string | null {
  const normalizedMailtoUrl = normalizeMailtoNavigationUrl(url);
  if (!normalizedMailtoUrl) return null;
  return `mira://mailto?url=${encodeURIComponent(normalizedMailtoUrl)}`;
}

function isMailtoNavigationUrl(url: string): boolean {
  return normalizeMailtoNavigationUrl(url) !== null;
}

function normalizeTabNavigationUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return '';

  // Bookmarks and the new tab page may have been entered without "https://".
  if (/^(localhost|[^:/?#\s]+\.[^:/?#\s]+)(:\d|[/?#]|$)/i.test(trimmed)) {
    const address = getAddressUrl(trimmed);
    if (address) return address;
  }

  try {
    const parsed = new URL(trimmed);
    return parsed.toString();
  } catch {
    return trimmed;
  }
}

function normalizeTab(value: unknown, defaultTabUrl: string): Tab | null {
  if (!isRecord(value)) return null;

  const id = typeof value.id === 'string' ? value.id : crypto.randomUUID();
  const url = normalizeTabNavigationUrl(
    typeof value.url === 'string' && value.url.trim() ? value.url : defaultTabUrl,
  );
  const title =
    typeof value.title === 'string' && value.title.trim()
      ? value.title.trim()
      : url.startsWith('mira://')
        ? 'New Tab'
        : url;
  const favicon = url.startsWith('mira://')
    ? INTERNAL_FAVICON_URL
    : typeof value.favicon === 'string' && value.favicon.trim()
      ? value.favicon.trim()
      : undefined;
  const historyRaw = Array.isArray(value.history) ? value.history : [url];
  const history = historyRaw.filter(
    (entry): entry is string => typeof entry === 'string' && !!entry.trim(),
  ).map((entry) => normalizeTabNavigationUrl(entry));
  const normalizedHistory = history.length ? history : [url];
  const historyIndexRaw =
    typeof value.historyIndex === 'number' ? value.historyIndex : normalizedHistory.length - 1;
  const historyIndex = Math.min(
    Math.max(Math.floor(historyIndexRaw), 0),
    normalizedHistory.length - 1,
  );
  const reloadToken =
    typeof value.reloadToken === 'number' && Number.isFinite(value.reloadToken)
      ? value.reloadToken
      : 0;
  const isSleeping = typeof value.isSleeping === 'boolean' ? value.isSleeping : false;
  const lastActiveAt =
    typeof value.lastActiveAt === 'number' && Number.isFinite(value.lastActiveAt)
      ? value.lastActiveAt
      : Date.now();

  return {
    id,
    url,
    title,
    favicon,
    isPinned: value.isPinned === true,
    isMuted: value.isMuted === true,
    group: value.isPinned === true ? undefined : normalizeTabGroup(value.group),
    history: normalizedHistory,
    historyIndex,
    reloadToken,
    isSleeping,
    lastActiveAt,
  };
}

function normalizeOpenUrlInNewTabRequest(
  value: unknown,
): { url: string; sourceWebContentsId?: number } | null {
  if (typeof value === 'string') {
    const normalizedUrl = normalizeTabNavigationUrl(value);
    if (!normalizedUrl || normalizedUrl.toLowerCase() === 'about:blank') return null;
    return { url: normalizedUrl };
  }

  if (!isRecord(value)) return null;

  const normalizedUrl = typeof value.url === 'string' ? normalizeTabNavigationUrl(value.url) : '';
  if (!normalizedUrl || normalizedUrl.toLowerCase() === 'about:blank') return null;

  const sourceWebContentsId =
    typeof value.sourceWebContentsId === 'number' && Number.isFinite(value.sourceWebContentsId)
      ? Math.floor(value.sourceWebContentsId)
      : undefined;

  return sourceWebContentsId && sourceWebContentsId > 0
    ? { url: normalizedUrl, sourceWebContentsId }
    : { url: normalizedUrl };
}

/**
 * Parses and validates a serialized session snapshot.
 */
function parseSnapshot(raw: string | null, defaultTabUrl: string): SessionSnapshot | null {
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!isRecord(parsed)) return null;

    const tabsRaw = Array.isArray(parsed.tabs) ? parsed.tabs : [];
    const tabs = tabsRaw
      .map((tab) => normalizeTab(tab, defaultTabUrl))
      .filter((tab): tab is Tab => tab !== null);
    const restorableTabs = tabs;
    if (!restorableTabs.length) return null;

    const activeIdRaw =
      typeof parsed.activeId === 'string' ? parsed.activeId : restorableTabs[0].id;
    const activeId = restorableTabs.some((tab) => tab.id === activeIdRaw)
      ? activeIdRaw
      : restorableTabs[0].id;

    return {
      tabs: restorableTabs,
      activeId,
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

function normalizeDetachedTabTransfer(
  value: unknown,
  defaultTabUrl: string,
): DetachedTabTransferPayload | null {
  if (!isRecord(value)) return null;

  const transferId = typeof value.transferId === 'string' ? value.transferId.trim() : '';
  if (!transferId) return null;

  const tab = normalizeTab(value.tab, defaultTabUrl);
  if (!tab) return null;

  const guestInstance =
    typeof value.guestInstance === 'string' && value.guestInstance.trim()
      ? value.guestInstance.trim()
      : undefined;
  const webContentsId =
    typeof value.webContentsId === 'number' && Number.isFinite(value.webContentsId)
      ? Math.floor(value.webContentsId)
      : undefined;

  return {
    transferId,
    tab,
    guestInstance,
    webContentsId,
    append: value.append === true,
    insertionIndex: typeof value.insertionIndex === 'number' ? value.insertionIndex : undefined,
  };
}

function isDefaultSnapshot(snapshot: SessionSnapshot, defaultTabUrl: string): boolean {
  return snapshot.tabs.length === 1 && !snapshot.tabs[0].isPinned && !snapshot.tabs[0].group && snapshot.tabs[0].url === defaultTabUrl;
}

/**
 * Provides tab lifecycle state and browser-like tab actions to the app tree.
 */
export default function TabsProvider({ children }: { children: React.ReactNode }) {
  const { addBookmark, deleteBookmark, bookmarks } = useBookmarks();
  const initialTabUrlRef = useRef(getBrowserSettings().newTabPage);
  const initialTabRef = useRef<Tab>(createInitialTab(initialTabUrlRef.current));
  const [tabs, setTabs] = useReducer(
    (current: Tab[], update: Tab[] | ((current: Tab[]) => Tab[])) =>
      orderGroupedTabs(orderPinnedTabs(typeof update === 'function' ? update(current) : update)),
    [initialTabRef.current],
  );
  const toggleTabPinned = useCallback((id: string) => {
    setTabs(current => current.map(tab => tab.id === id ? { ...tab, isPinned: !tab.isPinned } : tab));
  }, [setTabs]);
  const creatingGroupRef = useRef(false);
  const createTabGroup = useCallback(async (tabId: string) => {
    if (creatingGroupRef.current) return;
    creatingGroupRef.current = true;
    try {
      const name = await promptDialog({ title: 'New tab group', defaultValue: '', confirmLabel: 'Create' });
      if (name === null) return;
      const id = crypto.randomUUID();
      setTabs(current => {
        const colors = Object.keys(TAB_GROUP_COLORS) as TabGroup['color'][];
        const count = new Set(current.flatMap(tab => tab.group ? [tab.group.id] : [])).size;
        const group: TabGroup = { id, name: name.trim().slice(0, 60), color: colors[count % colors.length], collapsed: false };
        return current.map(tab => tab.id === tabId ? { ...tab, isPinned: false, group } : tab);
      });
    } finally {
      creatingGroupRef.current = false;
    }
  }, []);
  const updateTabGroup = useCallback((groupId: string, patch: Partial<Pick<TabGroup, 'name' | 'color' | 'collapsed'>>) => {
    setTabs(current => current.map(tab => tab.group?.id === groupId
      ? { ...tab, group: normalizeTabGroup({ ...tab.group, ...patch }) } : tab));
  }, []);
  const moveTabToGroup = useCallback((tabId: string, groupId?: string, side?: 'before' | 'after') => {
    setTabs(current => {
      if (!groupId) return removeTabFromGroup(current, tabId, side);
      const group = current.find(tab => tab.group?.id === groupId)?.group;
      return current.map(tab => tab.id === tabId
        ? { ...tab, isPinned: group ? false : tab.isPinned, group: group ? { ...group, collapsed: false } : undefined }
        : group && tab.group?.id === group.id ? { ...tab, group: { ...group, collapsed: false } } : tab);
    });
  }, []);
  const moveTabGroup = useCallback((groupId: string, targetId: string, after: boolean) => {
    setTabs(current => moveGroupTabs(current, groupId, targetId, after));
  }, []);
  const ungroupTabs = useCallback((groupId: string) => {
    setTabs(current => current.map(tab => tab.group?.id === groupId ? { ...tab, group: undefined } : tab));
  }, []);
  const [activeId, setActiveId] = useState(initialTabRef.current.id);
  useEffect(() => {
    const state = (_: unknown, data: { id: string; dirty: boolean }) => {
      setTabs(current => current.map(tab => tab.id === data.id && tab.editorDirty !== data.dirty ? { ...tab, editorDirty: data.dirty } : tab));
    };
    electron?.ipcRenderer.on('editor-state', state);
    return () => electron?.ipcRenderer.off('editor-state', state);
  }, []);
  const [tabAudioState, setTabAudioState] = useState<Record<string, { audible: boolean; muted: boolean }>>({});
  const [pipSourceTabId, setPipSourceTabId] = useState<string | null>(null);
  const pendingTabPrompts = usePendingTabPrompts();
  const [loadingTabIds, setLoadingTabIds] = useState<Set<string>>(() => new Set());
  const setTabLoading = useCallback((id: string, loading: boolean) => {
    setLoadingTabIds((current) => {
      if (current.has(id) === loading) return current;
      const next = new Set(current);
      if (loading) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);
  const [tabSleepAfterMs, setTabSleepAfterMs] = useState(() =>
    getTabSleepAfterMs(getBrowserSettings()),
  );
  const [restorePromptOpen, setRestorePromptOpen] = useState(false);
  const [pendingSession, setPendingSession] = useState<SessionSnapshot | null>(null);
  const [restoreTabCountState, setRestoreTabCountState] = useState(0);
  const [restoreWindowCount, setRestoreWindowCount] = useState(1);
  const [isBootstrapReady, setIsBootstrapReady] = useState(false);
  const [restoreRevision, setRestoreRevision] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  useEffect(() => {
    const ipc = electron?.ipcRenderer;
    if (!ipc) return;
    const onFullscreenChanged = (_event: unknown, value: boolean) => setIsFullscreen(!!value);
    ipc.on('window-fullscreen-changed', onFullscreenChanged);
    return () => ipc.off('window-fullscreen-changed', onFullscreenChanged);
  }, []);
  const [findInPageMatchesByTab, setFindInPageMatchesByTab] = useState<
    Record<string, FindInPageMatchState>
  >({});

  const webviewMap = useRef<Record<string, WebviewElement>>({});
  const [dockedDevToolsIds, setDockedDevToolsIds] = useState<number[]>([]);
  useEffect(() => {
    const ipc = electron?.ipcRenderer;
    if (!ipc) return;
    const changed = (_event: unknown, state: DevToolsDockState) => setDockedDevToolsIds(state.ids);
    ipc.on('devtools-dock-state', changed);
    return () => ipc.off('devtools-dock-state', changed);
  }, []);
  const hydratedRef = useRef(false);
  const recentIpcTabOpenRef = useRef<{ url: string; openedAt: number } | null>(null);
  const didConsumeIncomingUrlsRef = useRef(false);
  const startupIncomingUrlsRef = useRef<string[]>([]);
  const tabsRef = useRef<Tab[]>([initialTabRef.current]);
  const activeIdRef = useRef(initialTabRef.current.id);
  const lastFindQueryByTabRef = useRef<Record<string, string>>({});
  const activeFindRequestIdByTabRef = useRef<Record<string, number>>({});
  const navigateRef = useRef<
    (url: string, tabId?: string, options?: { fromWebview?: boolean }) => void
  >(() => undefined);
  const newTabRef = useRef<(url?: string) => void>(() => undefined);
  const tabSleepTimerRef = useRef<number | null>(null);
  const [recentlyClosed, setRecentlyClosed] = useState<RecentlyClosedEntry[]>([]);
  const recentlyClosedRef = useRef<RecentlyClosedEntry[]>([]);
  useEffect(() => {
    const ipc = electron?.ipcRenderer;
    if (!ipc || electron?.isPrivate) return;
    let cancelled = false;
    let receivedUpdate = false;
    const update = (entries: RecentlyClosedEntry[]) => {
      if (cancelled) return;
      recentlyClosedRef.current = entries;
      setRecentlyClosed(entries);
    };
    const onRecentlyClosedChanged = (_event: unknown, entries: RecentlyClosedEntry[]) => {
      receivedUpdate = true;
      update(entries);
    };
    ipc.on('recently-closed-changed', onRecentlyClosedChanged);
    void ipc.invoke<RecentlyClosedEntry[]>('recently-closed-get').then(entries => {
      if (!receivedUpdate) update(entries);
    }).catch(() => undefined);
    return () => {
      cancelled = true;
      ipc.off('recently-closed-changed', onRecentlyClosedChanged);
    };
  }, []);

  useEffect(() => {
    if (!isBootstrapReady || !electron?.ipcRenderer || electron?.isPrivate) return;
    void electron.ipcRenderer.invoke('recently-closed-update-window', {
      tabs, activeId, savedAt: Date.now(),
    }).catch(() => undefined);
  }, [tabs, activeId, isBootstrapReady]);

  useEffect(() => {
    if (!isBootstrapReady || !electron?.ipcRenderer) return;
    // Main-process state remains current even when minimized renderers cannot paint.
    void electron.ipcRenderer.invoke('window-suspension-update-state', {
      tabs, activeId, savedAt: Date.now(),
    }).catch(() => undefined);
  }, [tabs, activeId, isBootstrapReady]);

  useEffect(() => {
    const ipc = electron?.ipcRenderer;
    if (!isBootstrapReady || !ipc) return;
    // Keep the native screenshot until fonts and the restored chrome have been laid out.
    let cancelled = false;
    let frame = 0;
    void document.fonts.ready.then(() => {
      if (cancelled) return;
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          if (cancelled) return;
          void ipc.invoke('window-suspension-ready').catch(() => undefined);
        });
      });
    });
    return () => { cancelled = true; cancelAnimationFrame(frame); };
  }, [restoreRevision, isBootstrapReady]);
  const closingGroupTabsRef = useRef(new Map<string, { id: string; tabs: Tab[]; activeId: string; closedAt: number }>());
  const closingGroupRef = useRef(false);
  const lastReopenClosedTabAtRef = useRef(0);
  const zoomFactorByTabRef = useRef<Record<string, number>>({});
  const bootDetachedTransferHandledRef = useRef(false);
  const handledTransfersRef = useRef(new Set<string>());
  const activeFindInPageMatches = findInPageMatchesByTab[activeId] ?? {
    activeMatchOrdinal: 0,
    matches: 0,
    searching: false,
  };
  const applyRestoredSnapshot = useCallback(
    (snapshot: SessionSnapshot) => {
      if (!snapshot.tabs.length) return;

      const now = Date.now();
      const restoredTabs = snapshot.tabs.map((tab) => ({
        ...tab,
        restoreDeferred: tab.id !== snapshot.activeId,
        // A new window has no live frozen document to resume from the old session.
        isSleeping: false,
        frozenState: undefined,
        ...(tab.id === snapshot.activeId ? { lastActiveAt: now } : {}),
      }));

      setTabs(restoredTabs);
      setActiveId(snapshot.activeId);
      setRestoreRevision(revision => revision + 1);

      setPendingSession(null);
      setRestoreTabCountState(0);
      setRestorePromptOpen(false);
      setRestoreWindowCount(1);
    },
    [],
  );

  const clearFindInPageMatchesForTab = useCallback((tabId: string) => {
    setFindInPageMatchesByTab((current) => {
      if (!(tabId in current)) return current;
      const next = { ...current };
      delete next[tabId];
      return next;
    });
  }, []);

  const applyDetachedTransfer = useCallback((payload: unknown) => {
    const detachedTransfer = normalizeDetachedTabTransfer(
      payload,
      getBrowserSettings().newTabPage,
    );
    if (!detachedTransfer) return false;
    if (handledTransfersRef.current.has(detachedTransfer.transferId)) return true;
    handledTransfersRef.current.add(detachedTransfer.transferId);
    if (!detachedTransfer.append) bootDetachedTransferHandledRef.current = true;
    const now = Date.now();
    const transferredTab: Tab = {
      ...detachedTransfer.tab,
      isSleeping: false,
      lastActiveAt: now,
      transferredGuestInstance: detachedTransfer.guestInstance,
      detachedTransferId: detachedTransfer.transferId,
      transferredWebContentsId: detachedTransfer.webContentsId,
    };
    if (!detachedTransfer.append) startupIncomingUrlsRef.current = [];
    setTabs(current => {
      if (!detachedTransfer.append) return [transferredTab];
      const next = current.filter(tab => tab.id !== transferredTab.id);
      next.splice(Math.min(next.length, detachedTransfer.insertionIndex ?? next.length), 0, transferredTab);
      return orderGroupedTabs(orderPinnedTabs(next));
    });
    setActiveId(transferredTab.id);

    if (!detachedTransfer.guestInstance) {
      const ipc = electron?.ipcRenderer;
      if (ipc) {
        window.requestAnimationFrame(() => {
          void ipc
            .invoke('detached-tab-transfer-complete', detachedTransfer.transferId)
            .catch(() => undefined);
        });
      }
    }

    return true;
  }, []);

  const updateFindInPageMatches = useCallback(
    (tabId: string, requestId: number, activeMatchOrdinal: number, matches: number, finalUpdate = true) => {
      const activeRequestId = activeFindRequestIdByTabRef.current[tabId];
      if (typeof activeRequestId !== 'number' || requestId !== activeRequestId) {
        return;
      }

      const nextActiveMatchOrdinal =
        Number.isFinite(activeMatchOrdinal) && activeMatchOrdinal > 0
          ? Math.floor(activeMatchOrdinal)
          : 0;
      const nextMatches = Number.isFinite(matches) && matches > 0 ? Math.floor(matches) : 0;

      setFindInPageMatchesByTab((current) => {
        const existing = current[tabId];
        if (
          existing &&
          existing.activeMatchOrdinal === nextActiveMatchOrdinal &&
          existing.matches === nextMatches && existing.searching === !finalUpdate
        ) {
          return current;
        }
        return {
          ...current,
          [tabId]: {
            activeMatchOrdinal: finalUpdate ? nextActiveMatchOrdinal : (existing?.activeMatchOrdinal ?? 0),
            matches: finalUpdate ? nextMatches : (existing?.matches ?? 0),
            searching: !finalUpdate,
          },
        };
      });
    },
    [],
  );

  const persistSession = (nextTabs: Tab[], nextActiveId: string) => {
    if (electron?.isPrivate) return;
    const restorableTabs = nextTabs;
    const hasExplicitActiveId = restorableTabs.some((tab) => tab.id === nextActiveId);
    const fallbackActiveId =
      restorableTabs.length > 0
        ? restorableTabs.reduce(
            (candidate, tab) => (tab.lastActiveAt > candidate.lastActiveAt ? tab : candidate),
            restorableTabs[0],
          ).id
        : undefined;
    const safeActiveId = hasExplicitActiveId ? nextActiveId : fallbackActiveId;

    if (!restorableTabs.length || !safeActiveId) {
      if (electron?.ipcRenderer) {
        electron.ipcRenderer.invoke('session-save-window', null).catch(() => undefined);
        return;
      }
      try {
        localStorage.removeItem(SESSION_STORAGE_KEY);
      } catch {
        // Ignore storage failures (quota/private mode).
      }
      return;
    }

    const snapshot: SessionSnapshot = {
      tabs: restorableTabs,
      activeId: safeActiveId,
      savedAt: Date.now(),
    };

    if (electron?.ipcRenderer) {
      electron.ipcRenderer.invoke('session-save-window', snapshot).catch(() => undefined);
      return;
    }

    try {
      localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(snapshot));
    } catch {
      // Ignore storage failures (quota/private mode).
    }
  };

  useEffect(() => {
    const syncTabSleepTimeout = () => {
      setTabSleepAfterMs(getTabSleepAfterMs(getBrowserSettings()));
    };

    syncTabSleepTimeout();
    window.addEventListener(BROWSER_SETTINGS_CHANGED_EVENT, syncTabSleepTimeout);
    return () => window.removeEventListener(BROWSER_SETTINGS_CHANGED_EVENT, syncTabSleepTimeout);
  }, []);

  useEffect(() => {
    const ipc = electron?.ipcRenderer;
    if (!ipc) return;

    const onDetachedTabBootstrap = (_event: unknown, payload: unknown) => {
      applyDetachedTransfer(payload);
    };

    ipc.on('window-detached-tab-bootstrap', onDetachedTabBootstrap);
    return () => ipc.off('window-detached-tab-bootstrap', onDetachedTabBootstrap);
  }, [applyDetachedTransfer]);

  useEffect(() => {
    const ipc = electron?.ipcRenderer;
    if (!ipc) {
      startupIncomingUrlsRef.current = [];
      const settings = getBrowserSettings();
      const restoreBehavior: StartupRestoreBehavior = settings.startupRestoreBehavior;
      const currentDefaultTabUrl = getBrowserSettings().newTabPage;
      const snapshot = parseSnapshot(
        localStorage.getItem(SESSION_STORAGE_KEY),
        currentDefaultTabUrl,
      );
      if (snapshot && !isDefaultSnapshot(snapshot, currentDefaultTabUrl)) {
        if (restoreBehavior === 'ask') {
          setPendingSession(snapshot);
          setRestoreTabCountState(snapshot.tabs.length);
          setRestorePromptOpen(true);
        } else if (restoreBehavior === 'fresh') {
          localStorage.removeItem(SESSION_STORAGE_KEY);
        } else {
          applyRestoredSnapshot(snapshot);
        }
      }
      hydratedRef.current = true;
      setIsBootstrapReady(true);
      return;
    }

    let cancelled = false;
    const bootstrapSessionRestore = async () => {
      const fullscreen = ipc.invoke<boolean>('window-is-fullscreen').catch(() => false);
      try {
        if (electron?.isPrivate || electron?.workspaceId) {
          const windowRestore = await ipc.invoke<SessionSnapshot | null>('session-take-window-restore');
          if (cancelled) return;
          if (windowRestore?.tabs.length) applyRestoredSnapshot(windowRestore);
          return;
        }
        const [queuedUrlsRaw, initialWindowUrlRaw] = await Promise.all([
          ipc
            .invoke<string[]>('incoming-urls-consume')
            .then((urls) =>
              Array.isArray(urls)
                ? urls
                    .filter((candidate): candidate is string => typeof candidate === 'string')
                    .map((candidate) => candidate.trim())
                    .filter(Boolean)
                : [],
            )
            .catch(() => []),
          ipc
            .invoke<string>('window-consume-initial-url')
            .then((url) => (typeof url === 'string' ? url.trim() : ''))
            .catch(() => ''),
        ]);
        if (cancelled || bootDetachedTransferHandledRef.current) return;

        const queuedUrls = initialWindowUrlRaw
          ? [initialWindowUrlRaw, ...queuedUrlsRaw]
          : queuedUrlsRaw;
        startupIncomingUrlsRef.current = queuedUrls;

        const windowRestore = await ipc.invoke<SessionSnapshot | null>(
          'session-take-window-restore',
        );
        if (cancelled || bootDetachedTransferHandledRef.current) return;

        if (windowRestore && windowRestore.tabs.length > 0) {
          applyRestoredSnapshot(windowRestore);
          return;
        }

        const restoreState = await ipc.invoke<SessionRestoreState>('session-get-restore-state');
        if (cancelled || bootDetachedTransferHandledRef.current) return;

        if (restoreState?.hasPendingRestore) {
          const restoreBehavior: StartupRestoreBehavior =
            getBrowserSettings().startupRestoreBehavior;
          if (restoreBehavior === 'ask') {
            setRestorePromptOpen(true);
            setRestoreTabCountState(Math.max(restoreState.tabCount || 0, 0));
            setRestoreWindowCount(Math.max(restoreState.windowCount || 1, 1));
          } else if (restoreBehavior === 'fresh') {
            await ipc.invoke('session-discard-restore').catch(() => undefined);
          } else {
            const mode: SessionRestoreMode = restoreBehavior === 'windows' ? 'windows' : 'tabs';
            const snapshot = await ipc
              .invoke<SessionSnapshot | null>('session-accept-restore', mode)
              .catch(() => null);
            if (cancelled || !snapshot) return;
            applyRestoredSnapshot(snapshot);
          }
        }
      } finally {
        const initialFullscreen = await fullscreen;
        if (!cancelled) {
          setIsFullscreen(!!initialFullscreen);
          hydratedRef.current = true;
          setIsBootstrapReady(true);
        }
      }
    };

    void bootstrapSessionRestore();
    return () => {
      cancelled = true;
    };
  }, [applyRestoredSnapshot]);

  const restorePreviousSession = (mode: SessionRestoreMode) => {
    const applyManualRestoreSnapshot = (snapshot: SessionSnapshot) => {
      applyRestoredSnapshot(snapshot);
      persistSession(snapshot.tabs, snapshot.activeId);
    };

    const ipc = electron?.ipcRenderer;
    if (ipc) {
      ipc
        .invoke<SessionSnapshot | null>('session-accept-restore', mode)
        .then((snapshot) => {
          if (!snapshot || !snapshot.tabs.length) {
            setRestorePromptOpen(false);
            return;
          }

          applyManualRestoreSnapshot(snapshot);
        })
        .catch(() => {
          setRestorePromptOpen(false);
        });
      return;
    }

    if (!pendingSession) {
      setRestorePromptOpen(false);
      return;
    }

    applyManualRestoreSnapshot(pendingSession);
  };

  const restoreTabsFromPreviousSession = () => {
    restorePreviousSession('tabs');
  };

  const restoreWindowsFromPreviousSession = () => {
    restorePreviousSession('windows');
  };

  const discardPreviousSession = () => {
    const ipc = electron?.ipcRenderer;
    if (ipc) {
      ipc.invoke('session-discard-restore').catch(() => undefined);
    }
    setRestorePromptOpen(false);
    setPendingSession(null);
    setRestoreTabCountState(0);
    setRestoreWindowCount(1);
    if (!ipc) {
      localStorage.removeItem(SESSION_STORAGE_KEY);
    }
    persistSession(tabs, activeId);
  };

  const registerWebview = (id: string, el: WebviewElement) => {
    if (el) {
      webviewMap.current[id] = el;
    } else {
      delete webviewMap.current[id];
      setTabLoading(id, false);
      setTabAudioState(current => {
        if (!current[id]) return current;
        const next = { ...current };
        delete next[id];
        return next;
      });
    }
  };

  const findTabIdForWebContentsId = useCallback((webContentsId: number): string | undefined => {
    if (!Number.isFinite(webContentsId) || webContentsId <= 0) return undefined;

    for (const [tabId, webview] of Object.entries(webviewMap.current)) {
      if (!webview || typeof webview.getWebContentsId !== 'function') continue;
      try {
        if (webview.getWebContentsId() === webContentsId) {
          return tabId;
        }
      } catch {
        continue;
      }
    }

    return undefined;
  }, []);

  const updateTabAudio = useCallback((id: string, audible: boolean, muted: boolean) => {
    setTabAudioState(current => current[id]?.audible === audible && current[id]?.muted === muted
      ? current : { ...current, [id]: { audible, muted } });
  }, []);

  const syncTabAudio = useCallback((id: string) => {
    const webview = webviewMap.current[id];
    if (!webview) return;
    try { updateTabAudio(id, webview.isCurrentlyAudible?.() ?? false, webview.isAudioMuted?.() ?? false); }
    catch { /* The guest may still be attaching or closing. */ }
  }, [updateTabAudio]);

  const [mutedSites, setMutedSites] = useState<string[]>(() => getBrowserSettings().mutedSites);
  const mutedSitesRef = useRef(mutedSites);

  // Private windows keep their muted sites for this session only, so they never save them.
  const updateMutedSites = useCallback((next: string[]) => {
    const sites = normalizeMutedSites(next);
    mutedSitesRef.current = sites;
    setMutedSites(sites);
    if (!electron?.isPrivate) saveBrowserSettings({ mutedSites: sites });
  }, []);

  // Another window may change the list, and a private window never reads it back.
  useEffect(() => {
    if (electron?.isPrivate) return;
    const refresh = () => {
      const sites = getBrowserSettings().mutedSites;
      if (sites.join() === mutedSitesRef.current.join()) return;
      mutedSitesRef.current = sites;
      setMutedSites(sites);
    };
    window.addEventListener(BROWSER_SETTINGS_CHANGED_EVENT, refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener(BROWSER_SETTINGS_CHANGED_EVENT, refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);

  // The main process silences a muted site as soon as its page starts.
  useEffect(() => {
    void electron?.ipcRenderer.invoke('muted-sites-update', mutedSites).catch(() => undefined);
  }, [mutedSites]);

  // A tab is silent when it is muted itself or its site is muted. Its mute stays on the tab.
  const restoreTabAudio = useCallback((id: string, url?: string) => {
    const webview = webviewMap.current[id];
    const tab = tabsRef.current.find(tab => tab.id === id);
    if (!webview || !tab) return;
    try {
      webview.setAudioMuted?.(isTabSilent({ ...tab, url: url ?? tab.url }, mutedSitesRef.current));
      syncTabAudio(id);
    } catch { /* The guest may still be attaching or closing. */ }
  }, [syncTabAudio]);

  const toggleTabMuted = useCallback((id: string) => {
    const webview = webviewMap.current[id];
    const tab = tabsRef.current.find(tab => tab.id === id);
    if (!tab) return;
    const site = siteOf(tab.url);
    // The speaker on a silenced site makes the tab audible by taking its site off the list.
    const siteMuted = isMutedSite(tab.url, mutedSitesRef.current);
    const muted = siteMuted ? false : !tab.isMuted;
    if (siteMuted) updateMutedSites(mutedSitesRef.current.filter(item => item !== site));
    setTabs(current => current.map(tab => tab.id === id ? { ...tab, isMuted: muted } : tab));
    updateTabAudio(id, false, muted);
    try {
      webview?.setAudioMuted?.(muted);
      if (webview) syncTabAudio(id);
    } catch { /* A closing guest has no audio to control. */ }
  }, [syncTabAudio, updateTabAudio, updateMutedSites]);

  const toggleSiteMuted = useCallback((id: string) => {
    const site = siteOf(tabsRef.current.find(tab => tab.id === id)?.url);
    if (!site) return;
    const sites = mutedSitesRef.current;
    updateMutedSites(sites.includes(site) ? sites.filter(item => item !== site) : [...sites, site]);
  }, [updateMutedSites]);

  useEffect(() => {
    const ipc = electron?.ipcRenderer;
    if (!ipc) return;
    const onAudioChanged = (_event: unknown, payload: { webContentsId: number; audible: boolean; muted: boolean }) => {
      const id = findTabIdForWebContentsId(payload.webContentsId);
      if (id) updateTabAudio(id, payload.audible === true, payload.muted === true);
    };
    ipc.on('tab-audio-changed', onAudioChanged);
    return () => ipc.off('tab-audio-changed', onAudioChanged);
  }, [findTabIdForWebContentsId, updateTabAudio]);

  const getWebContentsIdForTab = useCallback((id: string): number | undefined => {
    if (!id) return undefined;

    const webview = webviewMap.current[id];
    if (!webview || typeof webview.getWebContentsId !== 'function') return undefined;

    try {
      const candidate = webview.getWebContentsId();
      if (typeof candidate === 'number' && Number.isFinite(candidate) && candidate > 0) {
        return Math.floor(candidate);
      }
    } catch {
      return undefined;
    }

    return undefined;
  }, []);

  useEffect(() => {
    const ipc = electron?.ipcRenderer;
    if (!ipc) return;
    const returnToTab = (_event: unknown, webContentsId: number) => {
      const id = findTabIdForWebContentsId(webContentsId);
      if (id) setActiveId(id);
    };
    const unmuted = (_event: unknown, webContentsId: number) => {
      const id = findTabIdForWebContentsId(webContentsId);
      if (!id) return;
      setTabs(current => current.map(tab => tab.id === id ? { ...tab, isMuted: false } : tab));
      syncTabAudio(id);
    };
    const pipSource = (_event: unknown, webContentsId: number | null) => setPipSourceTabId(webContentsId === null ? null : findTabIdForWebContentsId(webContentsId) ?? null);
    ipc.on('pip-source-active', pipSource);
    ipc.on('pip-return-to-tab', returnToTab); ipc.on('pip-tab-unmuted', unmuted);
    return () => { ipc.off('pip-source-active', pipSource); ipc.off('pip-return-to-tab', returnToTab); ipc.off('pip-tab-unmuted', unmuted); };
  }, [findTabIdForWebContentsId, syncTabAudio]);

  const miraUrlToName = useCallback((url?: string) => {
    if (!url?.startsWith('mira://')) {
      throw new Error(`Invalid mira url: '${url}'`);
    }
    const sanitized = url.slice(7);
    const route = sanitized.split(/[?#]/, 1)[0];
    switch (route.toLowerCase()) {
      case 'newtab':
        return 'New Tab';
      case 'gettingstarted':
        return 'Getting started';
      case 'import':
        return 'Import browser data';
      case 'recently-closed':
        return 'Recently Closed';
      case 'mailto':
        return 'Compose Email';
      case 'themecreator':
        return 'Theme Creator';
      case 'workspacesettings':
        return 'Workspace settings';
      default:
        // return a capitalized version of the url
        return route.charAt(0).toUpperCase() + route.slice(1);
    }
  }, []);

  const resolveMailtoTabTarget = useCallback(
    async (
      url: string,
      options?: { allowExternalFallback?: boolean },
    ): Promise<{ url: string; title?: string } | null> => {
      const normalizedMailtoUrl = normalizeMailtoNavigationUrl(url);
      if (!normalizedMailtoUrl) return null;

      const fallbackUrl = toInternalMailtoTabUrl(normalizedMailtoUrl);
      const ipc = electron?.ipcRenderer;
      if (!ipc) {
        return fallbackUrl ? { url: fallbackUrl, title: 'Compose Email' } : null;
      }

      try {
        const response = await ipc.invoke<MailtoDispatchResponse>('mailto-dispatch', {
          url: normalizedMailtoUrl,
          allowExternalFallback: options?.allowExternalFallback !== false,
        });
        const resolvedUrl =
          typeof response?.url === 'string' ? normalizeTabNavigationUrl(response.url) : '';
        if (resolvedUrl) {
          return {
            url: resolvedUrl,
            title:
              typeof response?.title === 'string' && response.title.trim()
                ? response.title.trim()
                : undefined,
          };
        }
        if (response?.openedExternally) return null;
      } catch {
        // Fall back to the internal compose page below.
      }

      return fallbackUrl ? { url: fallbackUrl, title: 'Compose Email' } : null;
    },
    [],
  );

  const applyResolvedNavigation = useCallback(
    (targetTabId: string, targetUrl: string, explicitTitle?: string) => {
      const normalized = normalizeTabNavigationUrl(targetUrl);
      if (!normalized) return;

      if (!normalized.startsWith('mira://')) {
        addHistoryEntry(normalized, normalized).catch(() => undefined);
      }

      setTabs((t) =>
        t.map((tab) => {
          if (tab.id !== targetTabId) return tab;

          const currentUrl = tab.history[tab.historyIndex];
          if (currentUrl === normalized) {
            return tab;
          }

          const newHistory = tab.history.slice(0, tab.historyIndex + 1).concat(normalized);
          const defaultTitle =
            explicitTitle?.trim()
            || (normalized.startsWith('mira://') ? miraUrlToName(normalized) : normalized);
          return {
            ...tab,
            url: normalized,
            title: defaultTitle,
            favicon: normalized.startsWith('mira://') ? INTERNAL_FAVICON_URL : getNavigationMetadata(tab, normalized).favicon,
            history: newHistory,
            historyIndex: newHistory.length - 1,
            reloadToken: tab.reloadToken,
            isSleeping: false,
            editorUnloaded: false,
            editorDirty: false,
          };
        }),
      );
    },
    [miraUrlToName],
  );

  const openResolvedNewTab = useCallback(
    (
      targetUrl: string,
      options?: { activate?: boolean; activateDelayMs?: number },
      explicitTitle?: string,
    ) => {
      const shouldActivate = options?.activate !== false;
      const activateDelayMsRaw = options?.activateDelayMs;
      const activateDelayMs =
        typeof activateDelayMsRaw === 'number' && Number.isFinite(activateDelayMsRaw)
          ? Math.max(0, Math.floor(activateDelayMsRaw))
          : 0;
      const normalizedTargetUrl = normalizeTabNavigationUrl(targetUrl);
      if (!normalizedTargetUrl) return;

      const now = Date.now();
      const newEntry: Tab = {
        id: crypto.randomUUID(),
        url: normalizedTargetUrl,
        title:
          explicitTitle?.trim()
          || (normalizedTargetUrl.startsWith('mira://')
            ? miraUrlToName(normalizedTargetUrl)
            : normalizedTargetUrl),
        favicon: normalizedTargetUrl.startsWith('mira://') ? INTERNAL_FAVICON_URL : undefined,
        history: [normalizedTargetUrl],
        historyIndex: 0,
        reloadToken: 0,
        isSleeping: false,
        lastActiveAt: now,
      };
      setTabs((t) =>
        t
          .map((tab) => (tab.id === activeId ? { ...tab, lastActiveAt: now } : tab))
          .concat(newEntry),
      );
      if (shouldActivate) {
        if (activateDelayMs > 0) {
          window.setTimeout(() => {
            setActiveId(newEntry.id);
          }, activateDelayMs);
        } else {
          setActiveId(newEntry.id);
        }
      }
    },
    [activeId, miraUrlToName],
  );

  const openResolvedNewTabToRight = useCallback(
    (
      id: string,
      targetUrl: string,
      options?: NewTabToRightOptions,
      explicitTitle?: string,
    ) => {
      if (!id) return;

      const shouldActivate = options?.activate !== false;
      const activateDelayMsRaw = options?.activateDelayMs;
      const activateDelayMs =
        typeof activateDelayMsRaw === 'number' && Number.isFinite(activateDelayMsRaw)
          ? Math.max(0, Math.floor(activateDelayMsRaw))
          : 0;
      const normalizedTargetUrl = normalizeTabNavigationUrl(targetUrl);
      if (!normalizedTargetUrl) return;

      const authFlowSourceTabId =
        typeof options?.authFlowSourceTabId === 'string' && options.authFlowSourceTabId.trim()
          ? options.authFlowSourceTabId.trim()
          : undefined;
      const authFlowInitialUrl =
        authFlowSourceTabId
          ? typeof options?.authFlowInitialUrl === 'string' && options.authFlowInitialUrl.trim()
            ? options.authFlowInitialUrl.trim()
            : normalizedTargetUrl
          : undefined;
      const now = Date.now();
      const sourceGroup = tabsRef.current.find(tab => tab.id === id)?.group;
      const newEntry: Tab = {
        id: crypto.randomUUID(),
        url: normalizedTargetUrl,
        title:
          explicitTitle?.trim()
          || (normalizedTargetUrl.startsWith('mira://')
            ? miraUrlToName(normalizedTargetUrl)
            : normalizedTargetUrl),
        favicon: normalizedTargetUrl.startsWith('mira://') ? INTERNAL_FAVICON_URL : undefined,
        group: sourceGroup ? { ...sourceGroup, collapsed: false } : undefined,
        history: [normalizedTargetUrl],
        historyIndex: 0,
        reloadToken: 0,
        isSleeping: false,
        lastActiveAt: now,
        authFlowSourceTabId,
        authFlowInitialUrl,
      };

      setTabs((currentTabs) => {
        const sourceIndex = currentTabs.findIndex((tab) => tab.id === id);
        if (sourceIndex === -1) return currentTabs;

        const nextTabs = currentTabs.map((tab) =>
          tab.id === activeId ? { ...tab, lastActiveAt: now, ...(newEntry.group && tab.group?.id === newEntry.group.id ? { group: newEntry.group } : {}) }
            : newEntry.group && tab.group?.id === newEntry.group.id ? { ...tab, group: newEntry.group } : tab,
        );
        nextTabs.splice(sourceIndex + 1, 0, newEntry);
        return nextTabs;
      });

      if (shouldActivate) {
        if (activateDelayMs > 0) {
          window.setTimeout(() => {
            setActiveId(newEntry.id);
          }, activateDelayMs);
        } else {
          setActiveId(newEntry.id);
        }
      }
      return newEntry.id;
    },
    [activeId, miraUrlToName],
  );

  const newTab = useCallback(
    (url?: string, options?: { activate?: boolean; activateDelayMs?: number }) => {
      const defaultNewTabUrl = getBrowserSettings().newTabPage;
      const requestedUrl =
        typeof url === 'string' && url.trim() ? url.trim() : defaultNewTabUrl;
      if (isMailtoNavigationUrl(requestedUrl)) {
        void resolveMailtoTabTarget(requestedUrl).then((resolved) => {
          if (!resolved) return;
          openResolvedNewTab(resolved.url, options, resolved.title);
        });
        return;
      }

      openResolvedNewTab(requestedUrl, options);
    },
    [openResolvedNewTab, resolveMailtoTabTarget],
  );

  const newTabToRight = useCallback(
    (id: string, url?: string, options?: NewTabToRightOptions) => {
      if (!id) return;

      const defaultNewTabUrl = getBrowserSettings().newTabPage;
      const requestedUrl =
        typeof url === 'string' && url.trim() ? url.trim() : defaultNewTabUrl;
      if (isMailtoNavigationUrl(requestedUrl)) {
        void resolveMailtoTabTarget(requestedUrl).then((resolved) => {
          if (!resolved) return;
          openResolvedNewTabToRight(id, resolved.url, options, resolved.title);
        });
        return undefined;
      }

      return openResolvedNewTabToRight(id, requestedUrl, options);
    },
    [openResolvedNewTabToRight, resolveMailtoTabTarget],
  );

  const duplicateTab = useCallback(
    (id: string) => {
      if (!id) return;
      const tabToDuplicate = tabsRef.current.find((tab) => tab.id === id);
      if (!tabToDuplicate) return;

      const sourceUrl = tabToDuplicate.history[tabToDuplicate.historyIndex] ?? tabToDuplicate.url;
      newTabToRight(id, sourceUrl);
    },
    [newTabToRight],
  );

  const openRecentlyClosed = () => {
    const existing = tabs.find(tab => tab.url === 'mira://recently-closed');
    if (existing) setActive(existing.id);
    else newTab('mira://recently-closed');
  };

  const openHistory = () => {
    const activeTab = tabs.find((t) => t.id === activeId);
    const newTabUrl = getBrowserSettings().newTabPage;
    const isNewTab = !!activeTab && isNewTabUrl(activeTab.url, newTabUrl);

    if (isNewTab && activeTab) {
      navigate('mira://history', activeTab.id); // reuse current tab
    } else {
      newTab('mira://history'); // open separate tab
    }
  };

  const openDownloads = () => {
    const existingDownloadsTab = tabs.find(
      (tab) => tab.url.trim().toLowerCase() === 'mira://downloads',
    );
    if (existingDownloadsTab) {
      setActive(existingDownloadsTab.id);
      return;
    }

    const activeTab = tabs.find((tab) => tab.id === activeId);
    const newTabUrl = getBrowserSettings().newTabPage;
    const isNewTab = !!activeTab && isNewTabUrl(activeTab.url, newTabUrl);
    if (isNewTab && activeTab) {
      navigate('mira://downloads', activeTab.id);
      return;
    }

    newTab('mira://downloads');
  };

  const openBookmarks = () => {
    const existingBookmarksTab = tabs.find(
      (tab) => tab.url.trim().toLowerCase() === 'mira://bookmarks',
    );
    if (existingBookmarksTab) {
      setActive(existingBookmarksTab.id);
      return;
    }

    const activeTab = tabs.find((tab) => tab.id === activeId);
    const newTabUrl = getBrowserSettings().newTabPage;
    const isNewTab = !!activeTab && isNewTabUrl(activeTab.url, newTabUrl);
    if (isNewTab && activeTab) {
      navigate('mira://bookmarks', activeTab.id);
      return;
    }

    newTab('mira://bookmarks');
  };

  const toggleBookmarksBar = () => {
    const currentSettings = getBrowserSettings();
    const newSettings = {
      ...currentSettings,
      showBookmarksBar: !currentSettings.showBookmarksBar,
    };
    saveBrowserSettings(newSettings);
  };

  // Helper functions for bookmark operations - now using BookmarksProvider context
  const bookmarkCurrentPage = () => {
    const activeTab = tabs.find(tab => tab.id === activeId);
    if (!activeTab || !activeTab.url) {
      return;
    }
    
    // Don't allow bookmarking error pages
    if (activeTab.url.startsWith('mira://errors/')) {
      return;
    }
    
    const existingBookmark = findBookmarkByUrl(bookmarks, activeTab.url);
    if (existingBookmark) {
      void deleteBookmark(existingBookmark.id);
    } else {
      // Add bookmark using context method
      addBookmark({
        title: activeTab.title || activeTab.url,
        type: 'bookmark',
        url: activeTab.url,
      });
    }
  };

  const bookmarkAllTabs = () => {
    const added = new Set<string>();
    for (const tab of tabs) {
      if (!tab.url || tab.url.startsWith('mira://errors/') || added.has(tab.url)
        || findBookmarkByUrl(bookmarks, tab.url)) continue;
      added.add(tab.url);
      addBookmark({ title: tab.title || tab.url, type: 'bookmark', url: tab.url });
    }
  };

  const closeWindow = useCallback(async () => {
    if (electron?.ipcRenderer) {
      if (!electron.isPrivate) {
        await electron.ipcRenderer.invoke('recently-closed-update-window', {
          tabs: tabsRef.current, activeId: activeIdRef.current, savedAt: Date.now(),
        }).catch(() => undefined);
      }
      return electron.ipcRenderer.invoke<boolean>('window-close').catch(() => false);
    }
    window.close();
    return true;
  }, []);

  const clearTabRuntimeState = useCallback(
    (id: string) => {
      delete lastFindQueryByTabRef.current[id];
      delete activeFindRequestIdByTabRef.current[id];
      delete zoomFactorByTabRef.current[id];
      clearFindInPageMatchesForTab(id);

      // Clean up frozen state when tab is closed
      setTabs((currentTabs) =>
        currentTabs.map((tab) =>
          tab.id === id ? { ...tab, frozenState: undefined } : tab
        )
      );
    },
    [clearFindInPageMatchesForTab],
  );

  const rememberRecentlyClosedTabs = useCallback((tabsToRemember: Tab[]) => {
    let entries = recentlyClosedRef.current;
    for (const tab of tabsToRemember) {
      const batch = closingGroupTabsRef.current.get(tab.id);
      if (!electron?.isPrivate) {
        if (electron?.ipcRenderer) {
          void electron.ipcRenderer.invoke('recently-closed-add-tabs', { tabs: [tab], batch }).catch(() => undefined);
        } else {
          entries = addClosedTab(entries, tab, batch, MAX_RECENTLY_CLOSED_TABS);
        }
      }
      closingGroupTabsRef.current.delete(tab.id);
    }
    recentlyClosedRef.current = entries;
    setRecentlyClosed(entries);
  }, []);

  /** The tab shown because it has a question before closing, and the tab to return to. */
  const closeQuestionRef = useRef<{ tabId: string; returnTo: string } | null>(null);
  const finalizeTabClose = useCallback((id: string) => {
    const currentTabs = tabsRef.current;
    if (!currentTabs.some(tab => tab.id === id)) return;
    const currentActiveId = activeIdRef.current;
    const shouldCloseWindow = currentTabs.length === 1 && currentTabs[0]?.id === id;
    if (shouldCloseWindow && !closingGroupTabsRef.current.has(id)) {
      closeWindow();
      return;
    }

    const tabToClose = currentTabs.find((tab) => tab.id === id);
    if (tabToClose) {
      rememberRecentlyClosedTabs([tabToClose]);
    }
    clearTabRuntimeState(id);

    setTabs((existingTabs) => {
      const next = existingTabs.filter((tab) => tab.id !== id);
      if (!next.length) next.push(createInitialTab(getBrowserSettings().newTabPage));
      if (id !== currentActiveId || !next.length) return next;

      const closingIndex = existingTabs.findIndex((tab) => tab.id === id);
      const nextIndex =
        closingIndex >= 0 ? Math.min(closingIndex, next.length - 1) : next.length - 1;
      const question = closeQuestionRef.current;
      const nextActive = next.find((tab) => question?.tabId === id && tab.id === question.returnTo) ?? next[nextIndex];
      if (!nextActive) return next;
      const nextActiveId = nextActive.id;
      const now = Date.now();
      setActiveId(nextActiveId);
      return next.map((tab) =>
        tab.id === nextActiveId ? { ...tab, isSleeping: false, lastActiveAt: now } : tab,
      );
    });
  }, [clearTabRuntimeState, closeWindow, rememberRecentlyClosedTabs]);

  const closeTab = useCallback(async (id: string): Promise<boolean> => {
    closeQuestionRef.current = null;
    const currentTabs = tabsRef.current;
    if (currentTabs.length === 1 && currentTabs[0]?.id === id && !closingGroupTabsRef.current.has(id)) return closeWindow();
    const tabToClose = currentTabs.find((tab) => tab.id === id);
    if (!tabToClose) return true;
    if (isEditorUrl(tabToClose.url) && !await checkEditor(id, 'close this tab')) return false;
    const webContentsId = getWebContentsIdForTab(id);
    if (!tabToClose.url.startsWith('mira://') && webContentsId !== undefined && electron?.ipcRenderer) {
      return electron.ipcRenderer.invoke<boolean>('webview-request-close-tab', {
        tabId: id, webContentsId,
      }).catch(() => false);
    }
    finalizeTabClose(id);
    return true;
  }, [closeWindow, finalizeTabClose, getWebContentsIdForTab]);

  const closeOtherTabs = useCallback(async (id: string) => {
    if (!tabsRef.current.some((tab) => tab.id === id)) return;
    for (const tab of tabsRef.current.filter((tab) => tab.id !== id && !tab.isPinned)) {
      if (!await closeTab(tab.id)) break;
    }
  }, [closeTab]);

  const closeTabsToRight = useCallback(async (id: string) => {
    const index = tabsRef.current.findIndex((tab) => tab.id === id);
    if (index < 0) return;
    for (const tab of tabsRef.current.slice(index + 1).filter(tab => !tab.isPinned)) {
      if (!await closeTab(tab.id)) break;
    }
  }, [closeTab]);

  const closeTabGroup = useCallback(async (groupId: string) => {
    if (closingGroupRef.current) return;
    const members = tabsRef.current.filter(tab => tab.group?.id === groupId);
    if (!members.length) return;
    closingGroupRef.current = true;
    const batch = { id: crypto.randomUUID(), tabs: members, activeId: activeIdRef.current, closedAt: Date.now() };
    for (const tab of members) closingGroupTabsRef.current.set(tab.id, batch);
    const accepted = new Set<string>();
    try {
      for (const tab of members) {
        if (!await closeTab(tab.id)) break;
        accepted.add(tab.id);
      }
    } finally {
      for (const tab of members) {
        if (!accepted.has(tab.id)) closingGroupTabsRef.current.delete(tab.id);
      }
      closingGroupRef.current = false;
    }
  }, [closeTab]);

  const restoreRecentlyClosed = useCallback((id?: string, options?: { animate?: boolean }) => {
    const apply = (restored: ReturnType<typeof restoreClosedEntry> | null) => {
      if (!restored) return;
      setTabs(current => current.concat(restored.tabs));
      setActiveId(restored.activeId);
      // Sidebar restores behave like newly opened tabs. Full restore surfaces
      // retain their final-geometry reset so startup and session recovery don't move.
      if (!options?.animate) setRestoreRevision(revision => revision + 1);
    };
    if (electron?.ipcRenderer) {
      void electron.ipcRenderer.invoke<ReturnType<typeof restoreClosedEntry> | null>('recently-closed-restore', id)
        .then(apply).catch(() => undefined);
      return;
    }
    const entry = id === undefined ? recentlyClosedRef.current.at(-1) : recentlyClosedRef.current.find(item => item.id === id);
    if (!entry) return;
    const entries = recentlyClosedRef.current.filter(item => item.id !== entry.id);
    recentlyClosedRef.current = entries;
    setRecentlyClosed(entries);
    apply(restoreClosedEntry(entry));
  }, []);

  const reopenLastClosedTab = useCallback(() => {
    const now = Date.now();
    if (now - lastReopenClosedTabAtRef.current < REOPEN_CLOSED_TAB_DEDUPE_WINDOW_MS) return;
    lastReopenClosedTabAtRef.current = now;
    restoreRecentlyClosed();
  }, [restoreRecentlyClosed]);

  const moveTab = useCallback((fromId: string, toId: string) => {
    if (!fromId || !toId || fromId === toId) return;

    setTabs((currentTabs) => {
      const fromIndex = currentTabs.findIndex((tab) => tab.id === fromId);
      const toIndex = currentTabs.findIndex((tab) => tab.id === toId);
      if (fromIndex === -1 || toIndex === -1 || fromIndex === toIndex) {
        return currentTabs;
      }

      const nextTabs = [...currentTabs];
      const [moved] = nextTabs.splice(fromIndex, 1);
      nextTabs.splice(toIndex, 0, moved);
      return nextTabs;
    });
  }, []);

  const moveTabToIndex = useCallback((tabId: string, toIndex: number, options?: { isPinned?: boolean }) => {
    setTabs(current => {
      const source = current.find(tab => tab.id === tabId);
      const target = current[Math.max(0, Math.min(Math.floor(toIndex), current.length - 1))];
      const moved = moveTabInGroup(current, tabId, toIndex, options);
      if (!source || !target || options?.isPinned !== undefined || source.isPinned || target.isPinned
        || source.group?.id === target.group?.id) return moved;
      return moved.map(tab => tab.id === tabId ? { ...tab, group: target.group ? { ...target.group, collapsed: false } : undefined }
        : target.group && tab.group?.id === target.group.id ? { ...tab, group: { ...target.group, collapsed: false } } : tab);
    });
  }, []);

  const moveActiveTabBy = useCallback(
    (delta: -1 | 1) => {
      if (!tabs.length || !activeId) return;
      const currentIndex = tabs.findIndex((tab) => tab.id === activeId);
      if (currentIndex < 0) return;
      const targetIndex = Math.max(0, Math.min(currentIndex + delta, tabs.length - 1));
      if (targetIndex === currentIndex) return;
      moveTabToIndex(activeId, targetIndex);
    },
    [tabs, activeId, moveTabToIndex],
  );

  const finalizeDetachedTabMove = useCallback(
    (id: string) => {
      if (!id) return;
      clearTabRuntimeState(id);

      setTabs((currentTabs) => {
        const nextTabs = currentTabs.filter((tab) => tab.id !== id);
        if (nextTabs.length === currentTabs.length) {
          return currentTabs;
        }

        if (!nextTabs.length) {
          const replacement = createInitialTab(getBrowserSettings().newTabPage);
          setActiveId(replacement.id);
          return [replacement];
        }

        if (id !== activeIdRef.current) {
          return nextTabs;
        }

        const now = Date.now();
        const nextActiveId = nextTabs[0].id;
        setActiveId(nextActiveId);
        return nextTabs.map((tab) =>
          tab.id === nextActiveId ? { ...tab, isSleeping: false, lastActiveAt: now } : tab,
        );
      });
    },
    [clearTabRuntimeState],
  );

  const moveTabToNewWindow = useCallback(
    async (id: string, position?: DetachedTabWindowPosition, options?: MoveTabToNewWindowOptions) => {
      const tabToMove = tabsRef.current.find((tab) => tab.id === id);
      if (!tabToMove) return false;
      if (isEditorUrl(tabToMove.url) && !await checkEditor(id, 'move this tab')) return false;

      const url = tabToMove.url.trim();
      const ipc = electron?.ipcRenderer;
      if (ipc) {
        const webview = webviewMap.current[id];
        const guestInstanceFromProperty =
          typeof webview?.guestinstance === 'string' ? webview.guestinstance.trim() : '';
        const guestInstanceFromAttribute =
          typeof webview?.getAttribute === 'function'
            ? (webview.getAttribute('guestinstance') ?? '').trim()
            : '';
        const guestInstance = guestInstanceFromProperty || guestInstanceFromAttribute || undefined;
        let webContentsId: number | undefined;
        if (typeof webview?.getWebContentsId === 'function') {
          try {
            const candidate = webview.getWebContentsId();
            if (typeof candidate === 'number' && Number.isFinite(candidate) && candidate > 0) {
              webContentsId = Math.floor(candidate);
            }
          } catch {
            webContentsId = undefined;
          }
        }
        const payload = {
          tab: {
            id: tabToMove.id,
            url: tabToMove.url,
            title: tabToMove.title,
            favicon: tabToMove.favicon,
            isPinned: tabToMove.isPinned,
            isMuted: tabToMove.isMuted,
            group: tabToMove.group,
            history: [...tabToMove.history],
            historyIndex: tabToMove.historyIndex,
            reloadToken: tabToMove.reloadToken,
            isSleeping: false,
            lastActiveAt: Date.now(),
          },
          guestInstance,
          webContentsId,
          dragMode: options?.dragMode === true,
          pointerOffsetX: options?.pointerOffsetX,
          pointerOffsetY: options?.pointerOffsetY,
          position,
          targetWindowId: options?.targetWindowId,
          insertionIndex: options?.insertionIndex,
          closeSourceOnComplete: options?.closeSourceOnComplete,
          moveExistingWindow: options?.moveExistingWindow,
          windowPointerOffsetX: options?.windowPointerOffsetX,
          windowPointerOffsetY: options?.windowPointerOffsetY,
        };

        return await ipc
          .invoke<{ transferId?: unknown } | null>('window-detach-tab-to-new-window', payload)
          .then((result) => {
            const transferId =
              result && typeof result.transferId === 'string' ? result.transferId.trim() : '';
            if (transferId) return true;
            if (options?.targetWindowId !== undefined) return false;
            void ipc.invoke('window-new-with-url', url).catch(() => undefined);
            finalizeDetachedTabMove(id);
            return true;
          })
          .catch(() => {
            if (options?.targetWindowId !== undefined) return false;
            void ipc.invoke('window-new-with-url', url).catch(() => undefined);
            finalizeDetachedTabMove(id);
            return true;
          });
      }

      window.open(url || window.location.href, '_blank', 'noopener,noreferrer');
      finalizeDetachedTabMove(id);
      return true;
    },
    [finalizeDetachedTabMove],
  );

  useEffect(() => {
    const ipc = electron?.ipcRenderer;
    if (!ipc) return;
    const moveDraggedTab = (_event: unknown, payload: unknown) => {
      if (!isRecord(payload) || typeof payload.tabId !== 'string'
        || typeof payload.targetWindowId !== 'number') return;
      void moveTabToNewWindow(payload.tabId, undefined, {
        targetWindowId: payload.targetWindowId,
        insertionIndex: typeof payload.insertionIndex === 'number' ? payload.insertionIndex : undefined,
        closeSourceOnComplete: tabsRef.current.length === 1,
      });
    };
    ipc.on('window-move-dragged-tab', moveDraggedTab);
    return () => ipc.off('window-move-dragged-tab', moveDraggedTab);
  }, [moveTabToNewWindow]);

  const setActive = useCallback(
    (id: string) => {
      const now = Date.now();
      setTabs((currentTabs) => {
        const groupId = currentTabs.find(tab => tab.id === id)?.group?.id;
        let changed = false;
        const nextTabs = currentTabs.map((original) => {
          const tab = groupId && original.group?.id === groupId && original.group.collapsed
            ? { ...original, group: { ...original.group, collapsed: false } } : original;
          if (tab !== original) changed = true;
          if (tab.id === activeId || tab.id === id) {
            const nextLastActiveAt = now;
            const nextIsSleeping = tab.id === id ? false : tab.isSleeping;
            if (tab.lastActiveAt !== nextLastActiveAt || tab.isSleeping !== nextIsSleeping) {
              changed = true;
              return {
                ...tab,
                lastActiveAt: nextLastActiveAt,
                isSleeping: nextIsSleeping,
                editorUnloaded: tab.id === id ? false : tab.editorUnloaded,
              };
            }
          }
          return tab;
        });
        return changed ? nextTabs : currentTabs;
      });
      // Keep close/navigation actions in this event on the newly selected tab.
      activeIdRef.current = id;
      setActiveId(id);
    },
    [activeId],
  );

  useEffect(() => {
    setTabs((currentTabs) => {
      if (!currentTabs.some((tab) => tab.id === activeId && tab.restoreDeferred)) return currentTabs;
      return currentTabs.map((tab) => tab.id === activeId ? { ...tab, restoreDeferred: false } : tab);
    });
  }, [activeId]);

  const updateTabMetadata = useCallback(
    (id: string, metadata: { title?: string; favicon?: string | null }) => {
      const historyTitleUpdates: Array<{ url: string; title: string }> = [];
      setTabs((currentTabs) => {
        let changed = false;
        const nextTabs = currentTabs.map((tab) => {
          if (tab.id !== id) return tab;

          let nextTitle = tab.title;
          let nextFavicon = tab.favicon;

          if (typeof metadata.title === 'string') {
            const normalizedTitle = metadata.title.trim();
            if (normalizedTitle) {
              nextTitle = normalizedTitle;
              if (!tab.url.startsWith('mira://') && normalizedTitle !== tab.url) {
                historyTitleUpdates.push({ url: tab.url, title: normalizedTitle });
              }
            }
          }

          if (metadata.favicon !== undefined) {
            nextFavicon = getUpdatedFavicon(tab.favicon, metadata.favicon);
          }

          if (nextTitle === tab.title && nextFavicon === tab.favicon) {
            return tab;
          }

          changed = true;
          return {
            ...tab,
            title: nextTitle,
            favicon: nextFavicon,
          };
        });

        return changed ? nextTabs : currentTabs;
      });
      for (const update of historyTitleUpdates) {
        updateHistoryEntryTitle(update.url, update.title).catch(() => undefined);
      }
    },
    [],
  );

  const syncNavigationHistory = useCallback((id: string, history: string[], index: number, offset: number, metadata: NavigationMetadata = {}) => {
    if (!history.length || index < 0 || index >= history.length) return;
    if (!history[index].startsWith('mira://')) {
      void addHistoryEntry(history[index], metadata.title?.trim() || history[index]).catch(() => undefined);
    }
    setTabs((current) => current.map((tab) => {
      if (tab.id !== id) return tab;
      let end = offset;
      while (end < tab.history.length && !tab.history[end].startsWith('mira://')) end++;
      const previous = tab.history.slice(offset, end);
      const sameEntries = previous.length === history.length && previous.every((url, i) => url === history[i]);
      const nextHistory = tab.history.slice(0, offset).concat(history, sameEntries ? tab.history.slice(end) : []);
      const nextIndex = offset + index;
      const url = history[index];
      const nextMetadata = getNavigationMetadata(tab, url, metadata);
      if (sameEntries && tab.historyIndex === nextIndex && tab.url === url
        && tab.title === nextMetadata.title && tab.favicon === nextMetadata.favicon) return tab;
      return {
        ...tab, url, history: nextHistory, historyIndex: nextIndex,
        ...nextMetadata,
      };
    }));
  }, []);

  const navigate = useCallback(
    async (url: string, tabId?: string, options?: { fromWebview?: boolean }) => {
      const targetTabId = tabId ?? activeId;
      const previous = tabsRef.current.find(tab => tab.id === targetTabId);
      if (previous && isEditorUrl(previous.url) && !await checkEditor(targetTabId, 'leave this file')) return;
      const requestedUrl = url.trim();
      if (isMailtoNavigationUrl(requestedUrl)) {
        void resolveMailtoTabTarget(requestedUrl).then((resolved) => {
          if (!resolved) return;
          applyResolvedNavigation(targetTabId, resolved.url, resolved.title);
        });
        return;
      }

      const normalizedRequestedUrl = normalizeTabNavigationUrl(requestedUrl);
      const targetTab = tabsRef.current.find((tab) => tab.id === targetTabId);
      const targetWebview = webviewMap.current[targetTabId];
      const shouldUseLiveWebview =
        options?.fromWebview !== true
        && !!targetTab
        && !!targetWebview
        && !targetTab.url.startsWith('mira://')
        && !normalizedRequestedUrl.startsWith('mira://')
        && !isEditorUrl(normalizedRequestedUrl)
        && typeof targetWebview.loadURL === 'function';

      if (shouldUseLiveWebview) {
        try {
          // Failures are reported through did-fail-load.
          Promise.resolve(targetWebview.loadURL?.(normalizedRequestedUrl)).catch(() => undefined);
          return;
        } catch {
          // Fall back to state-based navigation below.
        }
      }

      applyResolvedNavigation(targetTabId, requestedUrl);
    },
    [activeId, applyResolvedNavigation, resolveMailtoTabTarget],
  );

  const navigateToNewTabPage = useCallback(() => {
    navigate(getBrowserSettings().newTabPage);
  }, [navigate]);

  useEffect(() => {
    tabsRef.current = tabs;
    activeIdRef.current = activeId;

    // Clear stale guests when switching to an internal or deferred tab.
    const ipc = electron?.ipcRenderer;
    if (ipc && activeId) {
      const webContentsId = getWebContentsIdForTab(activeId);
      void ipc.invoke('tab-set-active-webcontents', webContentsId ?? null).catch(() => undefined);
    }
  }, [tabs, activeId, getWebContentsIdForTab]);

  // Runs after tabsRef is current, so every open tab, in this window, follows the list at once.
  useEffect(() => {
    for (const id of Object.keys(webviewMap.current)) restoreTabAudio(id);
  }, [mutedSites, restoreTabAudio]);

  useEffect(() => {
    if (!tabs.length) {
      const replacement = createInitialTab(getBrowserSettings().newTabPage);
      setTabs([replacement]);
      setActiveId(replacement.id);
      return;
    }

    const activeTabStillExists = tabs.some((tab) => tab.id === activeId);
    if (!activeTabStillExists) {
      setActiveId(tabs[0].id);
    }
  }, [tabs, activeId]);

  useEffect(() => {
    navigateRef.current = navigate;
  }, [navigate]);

  useEffect(() => {
    newTabRef.current = newTab;
  }, [newTab]);

  const goBack = async () => {
    const activeTab = tabsRef.current.find((tab) => tab.id === activeId);
    if (activeTab && activeTab.historyIndex > 0 && isEditorUrl(activeTab.url) && !await checkEditor(activeId, 'leave this file')) return;
    const activeWebview = webviewMap.current[activeId];
    if (
      activeTab
      && !activeTab.url.startsWith('mira://')
      && activeWebview
      && typeof activeWebview.goBack === 'function'
      && activeTab.history[activeTab.historyIndex - 1]?.startsWith('mira://') !== true
    ) {
      try {
        if (activeWebview.canGoBack?.()) {
          activeWebview.goBack();
          return;
        }
      } catch {
        // Fall through to state-based history below.
      }
    }

    setTabs((t) =>
      t.map((tab) => {
        if (tab.id !== activeId) return tab;
        if (tab.historyIndex === 0) return tab;
        const newIdx = tab.historyIndex - 1;
        const nextUrl = tab.history[newIdx];
        const nextTitle = nextUrl.startsWith('mira://') ? miraUrlToName(nextUrl) : nextUrl;
        return {
          ...tab,
          url: nextUrl,
          title: nextTitle,
          isSleeping: false,
          editorUnloaded: false,
          editorDirty: false,
          favicon: nextUrl.startsWith('mira://') ? INTERNAL_FAVICON_URL : getNavigationMetadata(tab, nextUrl).favicon,
          historyIndex: newIdx,
        };
      }),
    );
  };

  const goForward = async () => {
    const activeTab = tabsRef.current.find((tab) => tab.id === activeId);
    if (activeTab && activeTab.historyIndex < activeTab.history.length - 1 && isEditorUrl(activeTab.url) && !await checkEditor(activeId, 'leave this file')) return;
    const activeWebview = webviewMap.current[activeId];
    if (
      activeTab
      && !activeTab.url.startsWith('mira://')
      && activeWebview
      && typeof activeWebview.goForward === 'function'
      && activeTab.history[activeTab.historyIndex + 1]?.startsWith('mira://') !== true
    ) {
      try {
        if (activeWebview.canGoForward?.()) {
          activeWebview.goForward();
          return;
        }
      } catch {
        // Fall through to state-based history below.
      }
    }

    setTabs((t) =>
      t.map((tab) => {
        if (tab.id !== activeId) return tab;
        if (tab.historyIndex >= tab.history.length - 1) return tab;
        const newIdx = tab.historyIndex + 1;
        const nextUrl = tab.history[newIdx];
        const nextTitle = nextUrl.startsWith('mira://') ? miraUrlToName(nextUrl) : nextUrl;
        return {
          ...tab,
          url: nextUrl,
          title: nextTitle,
          isSleeping: false,
          editorUnloaded: false,
          editorDirty: false,
          favicon: nextUrl.startsWith('mira://') ? INTERNAL_FAVICON_URL : getNavigationMetadata(tab, nextUrl).favicon,
          historyIndex: newIdx,
        };
      }),
    );
  };

  const unloadEditorTab = useCallback(async (id: string) => {
    if (!await checkEditor(id, 'unload this editor')) return;
    setTabs(current => current.map(tab => tab.id === id ? { ...tab, editorUnloaded: true, isSleeping: true, editorDirty: false } : tab));
  }, []);

  const reloadTab = useCallback(async (id: string) => {
    if (!id) return;
    const tab = tabsRef.current.find(tab => tab.id === id);
    if (tab && isEditorUrl(tab.url) && !await checkEditor(id, 'reload this file')) return;

    const wv = webviewMap.current[id];
    if (wv && typeof wv.reload === 'function') {
      wv.reload();
      return;
    }

    setTabs((currentTabs) =>
      currentTabs.map((tab) =>
        tab.id === id ? { ...tab, isSleeping: false, editorUnloaded: false, reloadToken: tab.reloadToken + 1 } : tab,
      ),
    );
  }, []);

  const reload = useCallback(() => {
    reloadTab(activeId);
  }, [activeId, reloadTab]);

  const reloadIgnoringCache = useCallback(() => {
    const wv = webviewMap.current[activeId];
    if (wv && typeof wv.reloadIgnoringCache === 'function') {
      wv.reloadIgnoringCache();
      return;
    }
    reload();
  }, [activeId, reload]);

  const clearCacheAndReload = useCallback(() => {
    const wv = webviewMap.current[activeId];
    const ipc = electron?.ipcRenderer;
    if (!wv || !ipc || !wv.getWebContentsId) {
      reloadIgnoringCache();
      return;
    }
    try {
      void ipc.invoke('webview-clear-cache-and-reload', wv.getWebContentsId()).catch(() => undefined);
    } catch {
      // The guest may have closed before its contents ID became available.
    }
  }, [activeId, reloadIgnoringCache]);

  const stopLoading = useCallback(() => {
    const wv = webviewMap.current[activeId];
    if (!wv || typeof wv.stop !== 'function') return;
    wv.stop();
  }, [activeId]);

  const searchInPage = useCallback(
    (query: string, options?: FindInPageOptions) => {
      if (isEditorUrl(tabsRef.current.find(tab => tab.id === activeId)?.url ?? '')) {
        setFindInPageMatchesByTab(current => ({ ...current, [activeId]: { activeMatchOrdinal: current[activeId]?.activeMatchOrdinal ?? 0, matches: current[activeId]?.matches ?? 0, searching: true } }));
        const requestId = (activeFindRequestIdByTabRef.current[activeId] ?? 0) + 1;
        activeFindRequestIdByTabRef.current[activeId] = requestId;
        lastFindQueryByTabRef.current[activeId] = query.trim();
        findInEditor({ id: activeId, query: query.trim(), requestId, options });
        return;
      }
      const wv = webviewMap.current[activeId];
      if (!wv || typeof wv.findInPage !== 'function') return;

      const normalizedQuery = query.trim();
      if (!normalizedQuery) {
        if (typeof wv.stopFindInPage === 'function') {
          wv.stopFindInPage('clearSelection');
        }
        delete lastFindQueryByTabRef.current[activeId];
        delete activeFindRequestIdByTabRef.current[activeId];
        clearFindInPageMatchesForTab(activeId);
        return;
      }

      const previousQuery = lastFindQueryByTabRef.current[activeId];
      const isNewQuery = previousQuery !== normalizedQuery || options?.findNext !== true;
      setFindInPageMatchesByTab(current => ({ ...current, [activeId]: { activeMatchOrdinal: current[activeId]?.activeMatchOrdinal ?? 0, matches: current[activeId]?.matches ?? 0, searching: true } }));
      if (isNewQuery) {
        if (typeof wv.stopFindInPage === 'function') {
          wv.stopFindInPage('clearSelection');
        }
      }

      const requestId = wv.findInPage(normalizedQuery, {
        forward: options?.forward ?? true,
        // Electron uses true to start a session and false to advance it.
        findNext: !(options?.findNext ?? false),
        matchCase: options?.matchCase ?? false,
      });
      if (typeof requestId === 'number' && Number.isFinite(requestId)) {
        activeFindRequestIdByTabRef.current[activeId] = requestId;
      } else {
        delete activeFindRequestIdByTabRef.current[activeId];
      }
      lastFindQueryByTabRef.current[activeId] = normalizedQuery;
    },
    [activeId, clearFindInPageMatchesForTab],
  );

  const findInPageNext = useCallback(
    (forward = true) => {
      const query = lastFindQueryByTabRef.current[activeId];
      if (!query) return;

      searchInPage(query, {
        forward,
        findNext: true,
      });
    },
    [activeId, searchInPage],
  );

  const stopFindInPage = useCallback(() => {
    if (isEditorUrl(tabsRef.current.find(tab => tab.id === activeId)?.url ?? '')) {
      findInEditor({ id: activeId, query: '', requestId: (activeFindRequestIdByTabRef.current[activeId] ?? 0) + 1 });
    }
    const wv = webviewMap.current[activeId];
    const hadSearch = activeFindRequestIdByTabRef.current[activeId] !== undefined
      || !!lastFindQueryByTabRef.current[activeId];
    if (hadSearch && wv && typeof wv.stopFindInPage === 'function') {
      try {
        wv.stopFindInPage('clearSelection');
      } catch {
        // A newly selected or discarded page may not have a ready guest yet.
      }
    }
    delete lastFindQueryByTabRef.current[activeId];
    delete activeFindRequestIdByTabRef.current[activeId];
    clearFindInPageMatchesForTab(activeId);
  }, [activeId, clearFindInPageMatchesForTab]);

  const toggleDevTools = () => {
    const wv = webviewMap.current[activeId];
    if (!wv) return;

    const devToolsOpenMode = getBrowserSettings().devToolsOpenMode;
    const ipc = electron?.ipcRenderer;
    if (ipc && typeof wv.getWebContentsId === 'function') {
      const webContentsId = wv.getWebContentsId();
      if (typeof webContentsId === 'number' && Number.isFinite(webContentsId)) {
        void ipc
          .invoke<boolean>('webview-open-devtools', {
            webContentsId,
            mode: devToolsOpenMode === 'side' ? 'right' : 'detach',
            toggle: true,
          })
          .then((opened) => {
            if (!opened && typeof wv.openDevTools === 'function') {
              wv.openDevTools();
            }
          })
          .catch(() => {
            if (typeof wv.openDevTools === 'function') {
              wv.openDevTools();
            }
          });
        return;
      }
    }

    if (wv.isDevToolsOpened?.()) {
      wv.closeDevTools?.();
    } else if (typeof wv.openDevTools === 'function') {
      wv.openDevTools();
    }
  };
  const printPage = useCallback(() => {
    const activeTab = tabs.find((tab) => tab.id === activeId);
    if (activeTab?.url.startsWith('mira://')) {
      window.print();
      return;
    }

    const wv = webviewMap.current[activeId];
    if (!wv || typeof wv.print !== 'function') return;

    wv.print({ printBackground: true });
  }, [tabs, activeId]);

  const savePage = useCallback(() => {
    const activeTab = tabs.find((tab) => tab.id === activeId);
    if (activeTab && isEditorUrl(activeTab.url)) { void saveEditor(activeId); return; }
    if (!activeTab || activeTab.url.startsWith('mira://')) return;

    const wv = webviewMap.current[activeId];
    if (!wv || typeof wv.getWebContentsId !== 'function') return;
    const webContentsId = wv.getWebContentsId();
    if (typeof webContentsId !== 'number' || !Number.isFinite(webContentsId)) return;

    electron?.ipcRenderer
      ?.invoke('webview-context-action', {
        webContentsId,
        action: 'save-page-as',
      })
      .catch(() => undefined);
  }, [tabs, activeId]);

  const openFile = useCallback(() => {
    const ipc = electron?.ipcRenderer;
    if (!ipc) return;

    ipc
      .invoke<string>('dialog-open-file-url')
      .then((fileUrl) => {
        if (typeof fileUrl !== 'string') return;
        const normalized = fileUrl.trim();
        if (!normalized) return;
        newTab(normalized);
      })
      .catch(() => undefined);
  }, [newTab]);

  const openViewSource = useCallback(() => {
    const activeTab = tabs.find((tab) => tab.id === activeId);
    if (!activeTab) return;

    const sourceUrl = activeTab.url.trim();
    if (!sourceUrl || sourceUrl.startsWith('mira://')) return;

    newTab(`view-source:${sourceUrl}`);
  }, [tabs, activeId, newTab]);

  const changePageZoom = useCallback((action: PageZoomAction) => {
    const tabId = activeIdRef.current;
    const webContentsId = getWebContentsIdForTab(tabId);
    if (electron?.ipcRenderer && webContentsId !== undefined) {
      void electron.ipcRenderer.invoke('page-zoom-change', { webContentsId, action }).catch(() => undefined);
      return;
    }
    const webview = webviewMap.current[tabId];
    if (!webview?.setZoomFactor) return;
    try {
      const current = webview.getZoomFactor?.() ?? zoomFactorByTabRef.current[tabId] ?? 1;
      const next = nextPageZoom(current, action);
      webview.setZoomFactor(next);
      zoomFactorByTabRef.current[tabId] = next;
    } catch { /* The guest may still be attaching. */ }
  }, [getWebContentsIdForTab]);

  const zoomIn = useCallback(() => changePageZoom('in'), [changePageZoom]);
  const zoomOut = useCallback(() => changePageZoom('out'), [changePageZoom]);
  const resetZoom = useCallback(() => changePageZoom('reset'), [changePageZoom]);

  const toggleFullScreen = useCallback(() => {
    const ipc = electron?.ipcRenderer;
    if (ipc) {
      ipc.invoke('window-fullscreen-toggle').catch(() => undefined);
      return;
    }

    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
      return;
    }

    void document.documentElement.requestFullscreen().catch(() => undefined);
  }, []);

  const scrollPage = useCallback(
    (command: ScrollPageCommand) => {
      const wv = webviewMap.current[activeId];
      if (wv && typeof wv.executeJavaScript === 'function') {
        const script = `(() => {
  const command = ${JSON.stringify(command)};
  const pageStep = Math.max(window.innerHeight * 0.9, 120);
  switch (command) {
    case 'page-down':
      window.scrollBy({ top: pageStep, left: 0, behavior: 'auto' });
      break;
    case 'page-up':
      window.scrollBy({ top: -pageStep, left: 0, behavior: 'auto' });
      break;
    case 'line-down':
      window.scrollBy({ top: 60, left: 0, behavior: 'auto' });
      break;
    case 'line-up':
      window.scrollBy({ top: -60, left: 0, behavior: 'auto' });
      break;
    case 'top':
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
      break;
    case 'bottom':
      window.scrollTo({ top: document.documentElement.scrollHeight, left: 0, behavior: 'auto' });
      break;
    default:
      break;
  }
})();`;
        wv.executeJavaScript(script).catch(() => undefined);
        return;
      }

      // Built-in pages scroll inside their own container, not the window.
      const page = document.querySelector<HTMLElement>('.internal-page-scroll[data-active-page]');
      if (!page) return;
      if (command === 'top') page.scrollTop = 0;
      else if (command === 'bottom') page.scrollTop = page.scrollHeight;
      else {
        const step = command.startsWith('line') ? 60 : Math.max(page.clientHeight * 0.9, 120);
        page.scrollTop += command.endsWith('down') ? step : -step;
      }
    },
    [activeId],
  );

  useEffect(() => {
    const hasDevTools = (tabId: string) => {
      const view = webviewMap.current[tabId];
      if (!view) return false;
      try {
        const id = view.getWebContentsId?.();
        return (id !== undefined && dockedDevToolsIds.includes(id)) || view.isDevToolsOpened();
      } catch { return false; }
    };
    const sleepInactiveTabs = async () => {
      const now = Date.now();
      setTabs((currentTabs) => {
        let changed = false;
        const nextTabs = currentTabs.map((tab) => {
          if (tab.id === activeId) {
            if (tab.editorUnloaded) return tab;
            if (tab.isSleeping) {
              changed = true;
              // Restore tab state when waking up
              const webview = webviewMap.current[tab.id];
              if (webview && tab.frozenState) {
                restoreTabState(webview, tab.frozenState);
              }
              return { ...tab, isSleeping: false, lastActiveAt: now, frozenState: undefined };
            }
            return tab;
          }

          if (tab.id === pipSourceTabId || tab.restoreDeferred || tab.editorDirty || hasDevTools(tab.id) || Object.values(pendingTabPrompts).some(request => (request.tabId || !request.app) && promptMatchesTab(request, { tabId: tab.id, webContentsId: getWebContentsIdForTab(tab.id) }))) return tab;
          const shouldSleep = now - tab.lastActiveAt >= tabSleepAfterMs;
          if (shouldSleep && !tab.isSleeping) {
            changed = true;
            // Capture tab state before freezing (async operation)
            const webview = webviewMap.current[tab.id];
            if (webview) {
              // Capture state asynchronously
              captureTabState(webview).then((frozenState) => {
                if (frozenState) {
                  setTabs((currentTabs) =>
                    currentTabs.map((t) =>
                      t.id === tab.id && t.isSleeping && t.url === tab.url ? { ...t, frozenState } : t
                    )
                  );
                }
              }).catch(() => {
                // Ignore capture errors, tab still freezes without state
              });
            }

            return { ...tab, isSleeping: true };
          }

          return tab;
        });
        return changed ? nextTabs : currentTabs;
      });
    };

    const scheduleNextSleepCheck = () => {
      if (tabSleepTimerRef.current !== null) {
        window.clearTimeout(tabSleepTimerRef.current);
      }

      const now = Date.now();
      let nextCheckInMs: number | null = null;

      for (const tab of tabs) {
        if (tab.id === activeId || tab.id === pipSourceTabId || tab.isSleeping || tab.editorDirty || tab.restoreDeferred || hasDevTools(tab.id) || Object.values(pendingTabPrompts).some(request => (request.tabId || !request.app) && promptMatchesTab(request, { tabId: tab.id, webContentsId: getWebContentsIdForTab(tab.id) }))) continue;
        const remainingMs = Math.max(tab.lastActiveAt + tabSleepAfterMs - now, 0);
        if (nextCheckInMs === null || remainingMs < nextCheckInMs) {
          nextCheckInMs = remainingMs;
        }
      }

      if (nextCheckInMs === null) return;

      tabSleepTimerRef.current = window.setTimeout(() => {
        sleepInactiveTabs();
      }, nextCheckInMs);
    };

    sleepInactiveTabs();
    scheduleNextSleepCheck();

    return () => {
      if (tabSleepTimerRef.current !== null) {
        window.clearTimeout(tabSleepTimerRef.current);
        tabSleepTimerRef.current = null;
      }
    };
  }, [tabs, activeId, tabSleepAfterMs, dockedDevToolsIds, pipSourceTabId, pendingTabPrompts, getWebContentsIdForTab]);

  // Capturing a sleeping tab updates the tabs array. Only resume animations
  // when the view actually wakes, rather than on each state update.
  const pausedViews = useRef(new Set<WebviewElement>());
  useEffect(() => {
    const sleeping = new Set<WebviewElement>();
    for (const tab of tabs) {
      const view = webviewMap.current[tab.id];
      if (!view || !tab.isSleeping || tab.id === activeId) continue;
      sleeping.add(view);
      if (!pausedViews.current.has(view)) pauseAnimations(view);
    }
    for (const view of pausedViews.current) {
      if (!sleeping.has(view)) resumeAnimations(view);
    }
    pausedViews.current = sleeping;
  }, [tabs, activeId]);

  useEffect(() => {
    if (!hydratedRef.current || !isBootstrapReady) return;
    if (restorePromptOpen) return;
    persistSession(tabs, activeId);
  }, [tabs, activeId, restorePromptOpen, isBootstrapReady]);

  useEffect(() => {
    const ipc = electron?.ipcRenderer;
    if (!ipc) return;
    const activate = (_event: unknown, payload: unknown) => {
      if (!payload || typeof payload !== 'object') return;
      const { tabId, requestId } = payload as { tabId?: unknown; requestId?: unknown };
      if (typeof tabId !== 'string' || typeof requestId !== 'string') return;
      const activated = tabsRef.current.some(tab => tab.id === tabId);
      if (activated) setActive(tabId);
      void ipc.invoke('open-tabs-activation-result', { requestId, activated }).catch(() => undefined);
    };
    ipc.on('open-tab-activate', activate);
    return () => ipc.off('open-tab-activate', activate);
  }, [setActive]);

  useEffect(() => {
    if (!hydratedRef.current || restorePromptOpen) return;
    void electron?.ipcRenderer.invoke('open-tabs-update', tabs.map(tab => ({
      id: tab.id, title: tab.title, url: tab.url,
    }))).catch(() => undefined);
  }, [tabs, restorePromptOpen]);

  useEffect(() => {
    const ipc = electron?.ipcRenderer;
    if (!ipc) return;

    const onOpenUrlInNewTab = (_event: unknown, payload: unknown) => {
      const request = normalizeOpenUrlInNewTabRequest(payload);
      if (!request) return;

      const normalized = request.url;

      const now = Date.now();
      const last = recentIpcTabOpenRef.current;
      const isDuplicate =
        !!last && last.url === normalized && now - last.openedAt < IPC_OPEN_TAB_DEDUPE_WINDOW_MS;
      if (isDuplicate) return;

      recentIpcTabOpenRef.current = { url: normalized, openedAt: now };
      const sourceTabId =
        request.sourceWebContentsId !== undefined
          ? findTabIdForWebContentsId(request.sourceWebContentsId) ?? activeIdRef.current
          : activeIdRef.current;
      const activeTab = tabsRef.current.find((tab) => tab.id === activeIdRef.current);
      const shouldTrackAuthFlow = isLikelyAuthUrl(normalized);
      if (
        activeTab
        && activeTab.id === sourceTabId
        && isNewTabUrl(activeTab.url, getBrowserSettings().newTabPage)
      ) {
        navigateRef.current(normalized, activeTab.id);
        return;
      }

      if (isMailtoNavigationUrl(normalized)) {
        newTabToRight(
          sourceTabId,
          normalized,
          shouldTrackAuthFlow
            ? {
                activateDelayMs: IPC_OPEN_TAB_ACTIVATE_DELAY_MS,
                authFlowSourceTabId: sourceTabId,
                authFlowInitialUrl: normalized,
              }
            : {
                activateDelayMs: IPC_OPEN_TAB_ACTIVATE_DELAY_MS,
              },
        );
        return;
      }

      const nowForTab = Date.now();
      const stagedTabId = crypto.randomUUID();
      const stagedTab: Tab = {
        id: stagedTabId,
        url: normalized,
        title: normalized.startsWith('mira://')
          ? miraUrlToName(normalized)
          : normalized,
        favicon: normalized.startsWith('mira://') ? INTERNAL_FAVICON_URL : undefined,
        history: [normalized],
        historyIndex: 0,
        reloadToken: 0,
        isSleeping: false,
        lastActiveAt: nowForTab,
        authFlowSourceTabId: shouldTrackAuthFlow ? sourceTabId : undefined,
        authFlowInitialUrl: shouldTrackAuthFlow ? normalized : undefined,
      };
      setTabs((currentTabs) => {
        const sourceTabIndex = currentTabs.findIndex((tab) => tab.id === sourceTabId);
        const activeTabIndex = currentTabs.findIndex((tab) => tab.id === activeIdRef.current);
        const updatedTabs = currentTabs.map((tab) =>
          tab.id === activeIdRef.current ? { ...tab, lastActiveAt: nowForTab } : tab,
        );

        // Insert the new tab next to the source tab when available.
        if (sourceTabIndex >= 0) {
          updatedTabs.splice(sourceTabIndex + 1, 0, stagedTab);
        } else if (activeTabIndex >= 0) {
          updatedTabs.splice(activeTabIndex + 1, 0, stagedTab);
        } else {
          updatedTabs.push(stagedTab);
        }

        return updatedTabs;
      });

      window.setTimeout(() => {
        if (!tabsRef.current.some((tab) => tab.id === stagedTabId)) return;
        setActiveId(stagedTabId);
      }, IPC_OPEN_TAB_ACTIVATE_DELAY_MS);
    };

    ipc.on('open-url-in-new-tab', onOpenUrlInNewTab);

    if (!didConsumeIncomingUrlsRef.current && isBootstrapReady && !restorePromptOpen) {
      didConsumeIncomingUrlsRef.current = true;
      const incomingUrls = startupIncomingUrlsRef.current;
      startupIncomingUrlsRef.current = [];
      if (incomingUrls.length > 0) {
        // An external launch may have just restored a session. Only reuse the
        // placeholder tab when the user started fresh.
        if (restoreRevision === 0) navigateRef.current(incomingUrls.shift()!, activeIdRef.current);
        incomingUrls.forEach((incomingUrl) => newTabRef.current(incomingUrl));
      }
    }

    return () => ipc.off('open-url-in-new-tab', onOpenUrlInNewTab);
  }, [findTabIdForWebContentsId, isBootstrapReady, miraUrlToName, newTabToRight, restorePromptOpen, restoreRevision]);

  useEffect(() => {
    const ipc = electron?.ipcRenderer;
    if (!ipc) return;

    const onOpenUrlInCurrentTab = (_event: unknown, url: string) => {
      if (typeof url !== 'string') return;
      const normalized = url.trim();
      if (!normalized) return;
      navigateRef.current(normalized);
    };

    ipc.on('open-url-in-current-tab', onOpenUrlInCurrentTab);
    return () => ipc.off('open-url-in-current-tab', onOpenUrlInCurrentTab);
  }, []);

  useEffect(() => {
    const ipc = electron?.ipcRenderer;
    if (!ipc) return;

    const onWebviewCloseResult = (_event: unknown, payload: unknown) => {
      if (typeof payload !== 'object' || !payload) return;
      const candidate = payload as { tabId?: unknown; closed?: unknown };
      const tabId = typeof candidate.tabId === 'string' ? candidate.tabId.trim() : '';
      if (!tabId || candidate.closed !== true) return;
      finalizeTabClose(tabId);
    };

    ipc.on('webview-close-result', onWebviewCloseResult);
    return () => ipc.off('webview-close-result', onWebviewCloseResult);
  }, [finalizeTabClose]);

  const showCloseQuestion = useEffectEvent((_event: unknown, payload: unknown) => {
    const request = payload as { bringForward?: boolean; tabId?: string; webContentsId?: number } | null;
    if (!request?.bringForward) return;
    const tabId = request.tabId ?? findTabIdForWebContentsId(request.webContentsId ?? -1);
    if (!tabId || tabId === activeIdRef.current || !tabsRef.current.some((tab) => tab.id === tabId)) return;
    closeQuestionRef.current = { tabId, returnTo: activeIdRef.current };
    setActive(tabId);
  });
  useEffect(() => {
    const ipc = electron?.ipcRenderer;
    if (!ipc) return;
    const listener = (event: unknown, payload: unknown) => showCloseQuestion(event, payload);
    ipc.on('site-interaction-request', listener);
    return () => ipc.off('site-interaction-request', listener);
  }, []);

  useEffect(() => {
    const ipc = electron?.ipcRenderer;
    if (!ipc) return;

    const onDetachedTabTransferComplete = (_event: unknown, payload: unknown) => {
      if (typeof payload !== 'object' || !payload) return;
      const candidate = payload as { tabId?: unknown };
      const tabId = typeof candidate.tabId === 'string' ? candidate.tabId.trim() : '';
      if (!tabId) return;
      finalizeDetachedTabMove(tabId);
    };

    ipc.on('detached-tab-transfer-complete', onDetachedTabTransferComplete);
    return () => ipc.off('detached-tab-transfer-complete', onDetachedTabTransferComplete);
  }, [finalizeDetachedTabMove]);

  return (
    <TabsContext.Provider
      value={{
        tabs,
        tabAudioState,
        syncTabAudio,
        restoreTabAudio,
        toggleTabMuted,
        mutedSites,
        toggleSiteMuted,
        activeId,
        newTab,
        newTabToRight,
        reloadTab,
        unloadEditorTab,
        duplicateTab,
        toggleTabPinned,
        createTabGroup,
        moveTabToGroup,
        moveTabGroup,
        updateTabGroup,
        ungroupTabs,
        closeTabGroup,
        recentlyClosed,
        restoreRecentlyClosed,
        openRecentlyClosed,
        reopenLastClosedTab,
        openHistory,
        openDownloads,
        openBookmarks,
        toggleBookmarksBar,
        bookmarkCurrentPage,
        bookmarkAllTabs,
        closeWindow,
        closeTab,
        closeOtherTabs,
        closeTabsToRight,
        moveTab,
        moveTabToIndex,
        moveActiveTabBy,
        moveTabToNewWindow,
        navigate,
        navigateToNewTabPage,
        goBack,
        goForward,
        reload,
        reloadIgnoringCache,
        clearCacheAndReload,
        stopLoading,
        searchInPage,
        findInPageNext,
        stopFindInPage,
        findInPageActiveMatchOrdinal: activeFindInPageMatches.activeMatchOrdinal,
        findInPageMatches: activeFindInPageMatches.matches,
        findInPageSearching: activeFindInPageMatches.searching,
        updateFindInPageMatches,
        toggleDevTools,
        updateTabMetadata,
        syncNavigationHistory,
        printPage,
        savePage,
        openFile,
        openViewSource,
        zoomIn,
        zoomOut,
        resetZoom,
        toggleFullScreen,
        scrollPage,
        registerWebview,
        isPageLoading: loadingTabIds.has(activeId),
        setTabLoading,
        getWebContentsIdForTab,
        setActive,
        restorePromptOpen,
        restoreRevision,
        isFullscreen,
        restoreTabCount: pendingSession?.tabs.length ?? restoreTabCountState,
        restoreWindowCount,
        restoreTabsFromPreviousSession,
        restoreWindowsFromPreviousSession,
        discardPreviousSession,
      }}
    >
      {isBootstrapReady ? children : null}
    </TabsContext.Provider>
  );
}
