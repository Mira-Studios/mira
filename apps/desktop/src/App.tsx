import { resolveAddressBarPosition } from './features/settings/addressBarPlacement';
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { useTabs } from './features/tabs/TabsProvider';
import TabsProvider from './features/tabs/TabsProvider';
import TabBar from './features/tabs/TabBar';
import TabView from './features/tabs/TabView';
import AddressBar from './components/AddressBar';
import BookmarksBar from './components/BookmarksBar';
import BrowserSidebar from './components/BrowserSidebar';
import { useSidebarSettings } from './features/sidebar/useSidebarSettings';
import WorkspaceEditor from './components/WorkspaceEditor';
import QuickNavigateEditor from './components/QuickNavigateEditor';
import PictureInPicture from './components/PictureInPicture';
import FindBar from './components/FindBar';
import LinkPreview from './components/LinkPreview';
import TopBar from './components/TopBar';
import RestoreTabsPrompt from './components/RestoreTabsPrompt';
import SiteInteractionPrompts from './components/SiteInteractionPrompts';
import ProfileEditor from './components/ProfileEditor';
import ProfilePicker from './browser_pages/ProfilePicker';
import UpdatePrompt, { type UpdateCheckPayload } from './components/UpdatePrompt';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import DownloadProvider from './features/downloads/DownloadProvider';
import { BookmarksProvider } from './features/bookmarks/BookmarksProvider';
import { electron } from './electronBridge';
import Onboarding from './browser_pages/Onboarding';
import WebAppWindow from './components/WebAppWindow';
import DevToolsDock from './components/DevToolsDock';
import {
  BROWSER_SETTINGS_CHANGED_EVENT,
  BROWSER_SETTINGS_STORAGE_KEY,
  getBrowserSettings,
  getMinimizedWindowSleepAfterMs,
  type AutoUpdateMode,
  type TabStripPosition,
} from './features/settings/browserSettings';
import { applyTheme } from './features/themes/applyTheme';
import { useBackgroundImageWarmup } from './features/themes/useNewTabAppearance';
import { getThemeById } from './features/themes/themeLoader';
import { applyLayout } from './features/layouts/applyLayout';
import { getLayoutById } from './features/layouts/layoutLoader';
import GitProvider from './features/git/GitProvider';
import GitRepositoryDock from './features/git/GitRepositoryDock';

type PerformanceMemoryInfo = {
  usedJSHeapSize?: number;
  totalJSHeapSize?: number;
};

type PerformanceWithMemory = Performance & {
  memory?: PerformanceMemoryInfo;
};

type PerfOverlayStats = {
  fps: number;
  frameTimeMs: number;
  totalMemoryMb: number | null;
};

type UpdateCheckResponse =
  | { ok: true; data: UpdateCheckPayload }
  | { ok: false; error: string };

function readHeapMetric(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return null;
  }
  return value / (1024 * 1024);
}

type PerfMemorySnapshotResponse = {
  totalMemoryMb: number | null;
};

function normalizeMbValue(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return null;
  }
  return value;
}

function readHeapTotalFallbackMb(): number | null {
  const memory = (performance as PerformanceWithMemory).memory;
  return readHeapMetric(memory?.totalJSHeapSize);
}

async function readTotalMemoryUsage(): Promise<PerfMemorySnapshotResponse> {
  if (!electron?.ipcRenderer) {
    return {
      totalMemoryMb: readHeapTotalFallbackMb(),
    };
  }

  try {
    const snapshot = await electron.ipcRenderer.invoke<{
      totalMemoryMb?: unknown;
    }>('perf-memory-snapshot');
    return {
      totalMemoryMb: normalizeMbValue(snapshot?.totalMemoryMb),
    };
  } catch {
    return {
      totalMemoryMb: readHeapTotalFallbackMb(),
    };
  }
}

function formatMb(value: number | null): string {
  if (value === null) return 'n/a';
  return `${value.toFixed(1)} MB`;
}

function PerfOverlay() {
  const [stats, setStats] = useState<PerfOverlayStats>(() => ({
    fps: 0,
    frameTimeMs: 0,
    totalMemoryMb: readHeapTotalFallbackMb(),
  }));

  useEffect(() => {
    let rafId = 0;
    let sampleStartedAt = performance.now();
    let lastFrameAt = sampleStartedAt;
    let frameCount = 0;
    let totalFrameMs = 0;

    const tick = (timestamp: number) => {
      const frameMs = Math.max(timestamp - lastFrameAt, 0);
      lastFrameAt = timestamp;
      frameCount += 1;
      totalFrameMs += frameMs;

      const elapsed = timestamp - sampleStartedAt;
      if (elapsed >= 500) {
        const fps = frameCount > 0 ? (frameCount * 1000) / elapsed : 0;
        const frameTimeMs = frameCount > 0 ? totalFrameMs / frameCount : 0;

        setStats((current) => ({
          ...current,
          fps,
          frameTimeMs,
        }));

        sampleStartedAt = timestamp;
        frameCount = 0;
        totalFrameMs = 0;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  useEffect(() => {
    let cancelled = false;

    const updateMemory = async () => {
      const totalMemory = await readTotalMemoryUsage();
      if (cancelled) return;

      setStats((current) => ({
        ...current,
        ...totalMemory,
      }));
    };

    void updateMemory();
    const intervalId = window.setInterval(() => {
      void updateMemory();
    }, 1000);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, []);

  return (
    <div
      style={{
        position: 'fixed',
        right: 12,
        bottom: 12,
        zIndex: 1200,
        pointerEvents: 'none',
        minWidth: 170,
        padding: '8px 10px',
        borderRadius: 8,
        border: '1px solid color-mix(in srgb, var(--surfaceBorder, var(--tabBorder)) 82%, black)',
        background: 'color-mix(in srgb, var(--surfaceBg, var(--tabBg)) 92%, black 8%)',
        color: 'var(--surfaceText, var(--text1))',
        fontFamily:
          "var(--fontSecondaryFamilyResolved, var(--fontSecondaryFallbackFamily, 'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif))",
        fontWeight: 'var(--fontSecondaryWeight, 400)',
        fontSize: 11,
        lineHeight: 1.45,
        boxShadow: '0 8px 18px color-mix(in srgb, var(--bg) 70%, transparent)',
      }}
    >
      <div>FPS: {Math.round(stats.fps)}</div>
      <div>Memory Total: {formatMb(stats.totalMemoryMb)}</div>
      <div>Frame: {stats.frameTimeMs.toFixed(1)} ms</div>
    </div>
  );
}

function Browser() {
  const sidebarSettings = useSidebarSettings();
  const addressInputRef = useRef<HTMLInputElement | null>(null);
  const previousTabIdsRef = useRef<string[] | null>(null);
  const didCheckLaunchUpdateRef = useRef(false);
  const [findBarOpen, setFindBarOpen] = useState(false);
  const [findBarFocusToken, setFindBarFocusToken] = useState(0);
  const [showBookmarksBar, setShowBookmarksBar] = useState(() => getBrowserSettings().showBookmarksBar);
  const [pendingUpdate, setPendingUpdate] = useState<UpdateCheckPayload | null>(null);
  const [showPerfOverlay, setShowPerfOverlay] = useState(() => {
    const settings = getBrowserSettings();
    return settings.dev && settings.showPerfOverlay;
  });
  const [tabStripPosition, setTabStripPosition] = useState<TabStripPosition>(() => {
    const settings = getBrowserSettings();
    return settings.tabStripPosition ?? 'top';
  });

  const {
    tabs,
    newTab,
    reopenLastClosedTab,
    openHistory,
    openDownloads,
    openBookmarks,
    toggleBookmarksBar,
    bookmarkCurrentPage,
    bookmarkAllTabs,
    closeWindow,
    closeTab,
    moveActiveTabBy,
    navigateToNewTabPage,
    goBack,
    goForward,
    reload,
    reloadIgnoringCache,
    clearCacheAndReload,
    stopLoading,
    findInPageNext,
    setActive,
    toggleDevTools,
    printPage,
    savePage,
    openFile,
    openViewSource,
    zoomIn,
    zoomOut,
    resetZoom,
    toggleFullScreen,
    scrollPage,
    activeId,
    restorePromptOpen,
    restoreRevision,
    isFullscreen,
    getWebContentsIdForTab,
  } = useTabs();
  const openStartupGuide = useEffectEvent(() => {
    const existing = tabs.find(tab => /^mira:\/\/gettingstarted(?:[/?#]|$)/i.test(tab.url));
    if (existing) setActive(existing.id);
    else newTab('mira://GettingStarted');
  });
  useEffect(() => {
    void electron?.ipcRenderer.invoke<boolean>('getting-started-claim').then(open => {
      if (open) openStartupGuide();
    }).catch(error => console.error('Could not open setup:', error));
  }, []);
  useBackgroundImageWarmup(/^mira:\/\/newtab(?:[?#/]|$)/i.test(tabs.find((tab) => tab.id === activeId)?.url ?? ''));
  const [settledRestoreRevision, setSettledRestoreRevision] = useState(-1);
  const isRestoringLayout = settledRestoreRevision !== restoreRevision;
  useLayoutEffect(() => {
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setSettledRestoreRevision(restoreRevision));
    });
    return () => cancelAnimationFrame(frame);
  }, [restoreRevision]);
  const openFindBar = useCallback(() => {
    setFindBarOpen(true);
    setFindBarFocusToken((token) => token + 1);
  }, []);
  const closeFindBar = useCallback(() => {
    setFindBarOpen(false);
  }, []);
  const openNewWindow = () => {
    if (electron?.ipcRenderer) {
      electron.ipcRenderer.invoke('window-new').catch(() => undefined);
      return;
    }
    window.open(window.location.href, '_blank', 'noopener,noreferrer');
  };

  useKeyboardShortcuts({
    newTab,
    reopenLastClosedTab,
    openHistory,
    openDownloads,
    openBookmarks,
    toggleBookmarksBar,
    bookmarkCurrentPage,
    bookmarkAllTabs,
    openNewWindow,
    closeWindow,
    closeTab,
    moveActiveTabBy,
    navigateToNewTabPage,
    goBack,
    goForward,
    reload,
    reloadIgnoringCache,
    clearCacheAndReload,
    stopLoading,
    findInPage: openFindBar,
    findInPageNext,
    printPage,
    savePage,
    openFile,
    openViewSource,
    zoomIn,
    zoomOut,
    resetZoom,
    toggleFullScreen,
    scrollPage,
    toggleDevTools,
    activeId,
    tabs,
    setActive,
    addressInputRef,
  });

  useEffect(() => {
    const applyRuntimeSettings = () => {
      const settings = getBrowserSettings();
      applyTheme(getThemeById(settings.themeId));
      applyLayout(getLayoutById(settings.layoutId));
      setShowPerfOverlay(settings.dev && settings.showPerfOverlay);
      setTabStripPosition(settings.tabStripPosition ?? 'top');
      setShowBookmarksBar(settings.showBookmarksBar);
      if (!electron?.ipcRenderer) return;

      const rootStyles = getComputedStyle(document.documentElement);
      const symbolColor = rootStyles.getPropertyValue('--text1').trim() || '#e8edf5';
      const overlayColor = rootStyles.getPropertyValue('--surfaceBg').trim() || '#1a2029';

      void Promise.allSettled([
        electron.ipcRenderer.invoke('settings-set-picture-in-picture', { onTabSwitch: settings.pipOnTabSwitch, onWindowHidden: settings.pipOnWindowHidden, themeId: settings.themeId }),
        electron.ipcRenderer.invoke('settings-set-cookie-mode', settings.cookieMode),
        electron.ipcRenderer.invoke('settings-set-devtools-open-mode', settings.devToolsOpenMode),
        electron.ipcRenderer.invoke('settings-set-window-suspension', {
          enabled: settings.suspendMinimizedWindows,
          delayMs: getMinimizedWindowSleepAfterMs(settings),
        }),
        electron.ipcRenderer.invoke('settings-set-ad-block-enabled', settings.adBlockEnabled),
        ...(!electron.isPrivate ? [
          electron.ipcRenderer.invoke('settings-set-history-retention', settings.historyRetentionDays),
          electron.ipcRenderer.invoke('updates-configure-auto-mode', {
            mode: settings.autoUpdateOnLaunch,
            includePrerelease: settings.includePrereleaseUpdates,
          }),
        ] : []),
        electron.ipcRenderer.invoke('settings-set-youtube-ad-beta-enabled', settings.youtubeAdBlockBetaEnabled),
        electron.ipcRenderer.invoke('settings-set-remove-link-tracking', settings.removeLinkTracking),
        electron.ipcRenderer.invoke(
          'settings-set-tracker-block-enabled',
          settings.trackerBlockEnabled,
        ),
        electron.ipcRenderer.invoke(
          'settings-set-quit-on-last-window-close',
          settings.quitOnLastWindowClose,
        ),
        electron.ipcRenderer.invoke('settings-set-run-on-startup', settings.runOnStartup),
        electron.ipcRenderer.invoke(
          'settings-set-open-external-links-in-new-window',
          settings.openExternalLinksInNewWindow,
        ),
        electron.ipcRenderer.invoke('window-set-titlebar-symbol-color', {
          symbolColor,
          color: overlayColor,
        }),
      ]);
    };

    applyRuntimeSettings();

    const onSettingsStorageChanged = (event: StorageEvent) => {
      if (event.key === BROWSER_SETTINGS_STORAGE_KEY || event.key === null) applyRuntimeSettings();
    };
    window.addEventListener(BROWSER_SETTINGS_CHANGED_EVENT, applyRuntimeSettings);
    window.addEventListener('storage', onSettingsStorageChanged);
    return () => {
      window.removeEventListener(BROWSER_SETTINGS_CHANGED_EVENT, applyRuntimeSettings);
      window.removeEventListener('storage', onSettingsStorageChanged);
    };
  }, []);

  useEffect(() => {
    const ipc = electron?.ipcRenderer;
    if (!ipc || didCheckLaunchUpdateRef.current) return;

    const settings = getBrowserSettings();
    const mode = settings.autoUpdateOnLaunch as AutoUpdateMode;
    if (mode === 'off' || mode === 'ask-on-close' || mode === 'auto-on-close') return;

    didCheckLaunchUpdateRef.current = true;
    const runLaunchUpdateCheck = async () => {
      try {
        if (mode === 'auto-on-launch') {
          await ipc.invoke('updates-run-launch-auto', {
            includePrerelease: settings.includePrereleaseUpdates,
          });
          return;
        }

        const response = await ipc.invoke<UpdateCheckResponse>('updates-check', {
          includePrerelease: settings.includePrereleaseUpdates,
        });
        if (!response.ok) return;
        if (!response.data.hasUpdate) return;
        setPendingUpdate(response.data);
      } catch {
        // Swallow launch-time update errors to avoid blocking startup.
      }
    };
    void runLaunchUpdateCheck();
  }, []);

  useEffect(() => {
    const previousTabIds = previousTabIdsRef.current;
    const currentTabIds = tabs.map((tab) => tab.id);
    if (!previousTabIds) {
      previousTabIdsRef.current = currentTabIds;
      return;
    }

    const hasAddedTab = currentTabIds.length > previousTabIds.length;
    const activeTabIsNewlyCreated = !previousTabIds.includes(activeId);
    const activeTab = tabs.find((tab) => tab.id === activeId);
    const normalizedActiveUrl = activeTab?.url.trim().toLowerCase();
    const normalizedNewTabUrl = getBrowserSettings().newTabPage.trim().toLowerCase();
    const isNewTabUrl =
      normalizedActiveUrl === normalizedNewTabUrl || normalizedActiveUrl === 'mira://newtab';

    if (hasAddedTab && activeTabIsNewlyCreated && isNewTabUrl) {
      window.requestAnimationFrame(() => {
        addressInputRef.current?.focus();
        addressInputRef.current?.select();
      });
    }

    previousTabIdsRef.current = currentTabIds;
  }, [tabs, activeId]);

  const isVerticalTabs = tabStripPosition === 'left' || tabStripPosition === 'right';
  const addressPosition = resolveAddressBarPosition(sidebarSettings.addressBarPosition, isVerticalTabs);
  const addressBarInTopBar = addressPosition === 'topbar';
  const hideBars = isFullscreen;
  const showVerticalTabSidebar = isVerticalTabs && !hideBars;

  return (
    <div className={isRestoringLayout ? 'browser-restoring-layout' : undefined}
      style={{ height: '100vh', display: 'flex', flexDirection: 'column', width: '100vw' }}>
      {!hideBars && (
        <TopBar hideBrandWhenNarrow={addressBarInTopBar} horizontalTabCount={isVerticalTabs ? 0 : tabs.filter(tab => !tab.group?.collapsed).length} horizontalPinnedTabCount={isVerticalTabs ? 0 : tabs.filter(tab => tab.isPinned).length}>
          {addressBarInTopBar ? (
            <AddressBar inputRef={addressInputRef} inTopBar />
          ) : (
            !isVerticalTabs && <TabBar key={restoreRevision} orientation="horizontal" />
          )}
        </TopBar>
      )}

      {/* Keep page content mounted when the tab strip changes position. */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'row',
          width: '100%',
        }}
      >
        <BrowserSidebar hidden={hideBars} />
        {showVerticalTabSidebar && (
          <div
            style={{
              width: 280,
              minWidth: 200,
              order: tabStripPosition === 'right' ? 1 : 0,
              maxWidth: 360,
              backgroundColor: 'var(--surfaceBg, var(--tabBg))',
              backgroundImage: 'linear-gradient(var(--surfaceBorder, var(--tabBorder)), var(--surfaceBorder, var(--tabBorder)))',
              backgroundSize: '1px 100%',
              backgroundPosition: tabStripPosition === 'right' ? 'left top' : 'right top',
              backgroundRepeat: 'no-repeat',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            {addressPosition === 'vertical-tabs' && <AddressBar inputRef={addressInputRef} side={tabStripPosition === 'right' ? 'right' : 'left'} />}
            <TabBar key={restoreRevision} orientation="vertical" />
          </div>
        )}

        <div
          style={{
            flex: 1,
            minWidth: 0,
            minHeight: 0,
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          {!hideBars && addressPosition === 'toolbar' && <AddressBar inputRef={addressInputRef} />}
          {!hideBars && showBookmarksBar && !(sidebarSettings.sidebarEnabled && sidebarSettings.sidebarSections.includes('bookmarks')) && <BookmarksBar />}
          <FindBar open={findBarOpen} focusToken={findBarFocusToken} onClose={closeFindBar} />
          <div style={{ flex: 1, minHeight: 0, display: 'flex', position: 'relative' }}>
            <TabView />
            <LinkPreview activeId={activeId} />
            <GitRepositoryDock />
            <DevToolsDock />
            <SiteInteractionPrompts scope={{ tabId: activeId, webContentsId: getWebContentsIdForTab(activeId) }} />
          </div>
        </div>
      </div>

      <RestoreTabsPrompt />
      <ProfileEditor />
      <WorkspaceEditor />
      <QuickNavigateEditor />
      <UpdatePrompt
        open={!!pendingUpdate && !restorePromptOpen}
        update={pendingUpdate}
        onLater={() => setPendingUpdate(null)}
        onView={() => {
          newTab('mira://Updates');
          setPendingUpdate(null);
        }}
      />
      {showPerfOverlay && <PerfOverlay />}
    </div>
  );
}

export default function App() {
  if (new URLSearchParams(window.location.search).get('pip') === '1') return <PictureInPicture />;
  if (new URLSearchParams(window.location.search).get('profilePicker') === '1') return <><ProfilePicker /><ProfileEditor /><SiteInteractionPrompts /></>;
  if (new URLSearchParams(window.location.search).get('webApp') === '1') return <WebAppWindow />;
  const isOnboardingWindow = new URLSearchParams(window.location.search).get('onboarding') === '1';
  if (isOnboardingWindow) {
    return <Onboarding />;
  }

  return (
    <BookmarksProvider>
      <TabsProvider>
        <DownloadProvider>
          <GitProvider>
            <Browser />
          </GitProvider>
        </DownloadProvider>
      </TabsProvider>
    </BookmarksProvider>
  );
}
