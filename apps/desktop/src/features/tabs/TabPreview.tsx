import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { electron } from '../../electronBridge';
import { useTabs } from './TabsProvider';
import { DRAW_TAB_EVENT, previewAddress, previewPosition } from './tabPreviewPolicy';

const DELAY_MS = 500;

/** A card with a tab's title, address and picture, shown while the pointer rests on the tab. */
export default function TabPreview({ stripRef, vertical, titleOf }: {
  stripRef: RefObject<HTMLElement | null>;
  vertical: boolean;
  titleOf: (url: string, title?: string) => string;
}) {
  const { tabs, activeId, getWebContentsIdForTab } = useTabs();
  const [tabId, setTabId] = useState<string | null>(null);
  // Only the picture of the tab being pointed at is kept.
  const [picture, setPicture] = useState<{ tabId: string; source: string } | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const tab = tabs.find((item) => item.id === tabId);
  const webContentsId = tab && tab.id !== activeId && !tab.isSleeping ? getWebContentsIdForTab(tab.id) : undefined;

  useEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;
    let timer = 0;
    let pointed: string | null = null;
    let open = false;
    const show = (id: string | null) => {
      open = id !== null;
      setTabId(id);
      if (!id) setPicture(null);
    };
    const hide = () => {
      window.clearTimeout(timer);
      pointed = null;
      if (open) show(null);
    };
    const over = (event: PointerEvent) => {
      const element = event.pointerType === 'mouse' && event.buttons === 0 ? (event.target as Element).closest<HTMLElement>('[data-tab-id]') : null;
      const id = element?.dataset.tabId ?? null;
      if (id === pointed) return;
      if (!id) return hide();
      pointed = id;
      window.clearTimeout(timer);
      // Moving on to the next tab does not wait again.
      if (open) show(id);
      else timer = window.setTimeout(() => show(id), DELAY_MS);
    };
    const dismiss = () => {
      // Stays away until the pointer reaches another tab.
      const id = pointed;
      hide();
      pointed = id;
    };
    strip.addEventListener('pointerover', over);
    strip.addEventListener('pointerleave', hide);
    strip.addEventListener('pointerdown', dismiss, true);
    strip.addEventListener('contextmenu', dismiss, true);
    strip.addEventListener('scroll', dismiss, { passive: true });
    window.addEventListener('keydown', dismiss, true);
    window.addEventListener('blur', hide);
    return () => {
      window.clearTimeout(timer);
      strip.removeEventListener('pointerover', over);
      strip.removeEventListener('pointerleave', hide);
      strip.removeEventListener('pointerdown', dismiss, true);
      strip.removeEventListener('contextmenu', dismiss, true);
      strip.removeEventListener('scroll', dismiss);
      window.removeEventListener('keydown', dismiss, true);
      window.removeEventListener('blur', hide);
    };
  }, [stripRef]);

  useEffect(() => {
    if (!tabId || !webContentsId) return;
    let current = true;
    const draw = (id: string | null) => window.dispatchEvent(new CustomEvent(DRAW_TAB_EVENT, { detail: id }));
    // A hidden page draws nothing, so it goes behind the current one until its picture is taken.
    draw(tabId);
    void electron?.ipcRenderer.invoke<string | null>('tab-preview', webContentsId)
      .then((source) => { if (current && source) setPicture({ tabId, source }); }).catch(() => undefined)
      .finally(() => { if (current) draw(null); });
    return () => { current = false; draw(null); };
  }, [tabId, webContentsId]);

  const source = picture && picture.tabId === tabId ? picture.source : null;
  useLayoutEffect(() => {
    const card = cardRef.current;
    const element = tabId && stripRef.current?.querySelector(`[data-tab-id="${CSS.escape(tabId)}"]`);
    if (!card || !element) return;
    const { left, top } = previewPosition(element.getBoundingClientRect(), { width: card.offsetWidth, height: card.offsetHeight },
      { width: window.innerWidth, height: window.innerHeight }, vertical);
    card.style.left = `${left}px`;
    card.style.top = `${top}px`;
  });

  if (!tab) return null;
  return (
    <div
      ref={cardRef}
      data-tab-preview={tab.id}
      aria-hidden="true"
      style={{
        position: 'fixed', zIndex: 900, width: 256, overflow: 'hidden', pointerEvents: 'none',
        borderRadius: 'var(--panelRadius, 8px)', border: '1px solid var(--surfaceBorder, var(--tabBorder))',
        background: 'var(--surfaceBg, var(--panelBg))', color: 'var(--text1)', boxShadow: '0 6px 18px rgba(0, 0, 0, 0.28)',
      }}
    >
      <div style={{ padding: '8px 10px' }}>
        <div style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflowWrap: 'anywhere' }}>{titleOf(tab.url, tab.title)}</div>
        {!tab.url.startsWith('mira://') && <div style={{ marginTop: 2, fontSize: 12, color: 'var(--text2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{previewAddress(tab.url)}</div>}
      </div>
      {source && <img src={source} alt="" style={{ display: 'block', width: '100%', aspectRatio: '16 / 10', objectFit: 'cover', objectPosition: 'top' }} />}
    </div>
  );
}
