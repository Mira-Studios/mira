import { useEffect, useRef, useState } from 'react';
import { useTabs } from '../features/tabs/TabsProvider';
import { CLOSE_NOTICE_MS, closeNoticeMessage, type CloseNotice } from '../features/tabs/closeNotice';

export default function CloseUndoNotice() {
  const { closeNotice, undoCloseNotice, dismissCloseNotice } = useTabs();
  if (!closeNotice) return null;
  return (
    <CloseUndoToast
      key={closeNotice.key}
      notice={closeNotice}
      onUndo={() => undoCloseNotice(closeNotice)}
      onDismiss={dismissCloseNotice}
    />
  );
}

// Keyed by notice, so each new close starts a fresh timer.
function CloseUndoToast({ notice, onUndo, onDismiss }: {
  notice: CloseNotice;
  onUndo: () => void;
  onDismiss: () => void;
}) {
  const [pointerInside, setPointerInside] = useState(false);
  const [focusInside, setFocusInside] = useState(false);
  const remainingMsRef = useRef(CLOSE_NOTICE_MS);
  const startedAtRef = useRef(0);
  const paused = pointerInside || focusInside;

  useEffect(() => {
    if (paused) return;
    startedAtRef.current = Date.now();
    const timer = window.setTimeout(onDismiss, remainingMsRef.current);
    return () => {
      window.clearTimeout(timer);
      remainingMsRef.current = Math.max(0, remainingMsRef.current - (Date.now() - startedAtRef.current));
    };
  }, [paused, onDismiss]);

  return (
    <div
      role="status"
      onPointerEnter={() => setPointerInside(true)}
      onPointerLeave={() => setPointerInside(false)}
      onFocus={() => setFocusInside(true)}
      onBlur={() => setFocusInside(false)}
      className="theme-panel"
      style={{
        position: 'fixed',
        left: 16,
        bottom: 16,
        zIndex: 1000,
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        padding: '6px 6px 6px 14px',
        borderRadius: 8,
        fontSize: 13,
      }}
    >
      <span className="theme-text1">{closeNoticeMessage(notice.count)}</span>
      <button
        type="button"
        onClick={onUndo}
        className="theme-btn theme-btn-nav"
        style={{ padding: '5px 10px' }}
      >
        Undo
      </button>
    </div>
  );
}
