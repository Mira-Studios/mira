import { useEffect, useState } from 'react';
import './LinkPreview.css';

/** Shows where the link under the pointer leads, in the corner of its page. */
export default function LinkPreview({ activeId }: { activeId: string }) {
  const [link, setLink] = useState<{ url: string; left: number; bottom: number; maxWidth: number } | null>(null);
  useEffect(() => {
    let hideTimer: number | undefined;
    // The webview's own events do not bubble, but they can be captured.
    const onTarget = (event: Event) => {
      window.clearTimeout(hideTimer);
      const { url } = event as Event & { url?: string };
      if (!url || !(event.target instanceof Element)) {
        // Moving between links would otherwise make the preview flicker.
        hideTimer = window.setTimeout(() => setLink(null), 120);
        return;
      }
      const page = event.target.getBoundingClientRect();
      setLink({ url, left: page.left, bottom: window.innerHeight - page.bottom, maxWidth: page.width * 0.6 });
    };
    const hide = () => setLink(null);
    document.addEventListener('update-target-url', onTarget, true);
    document.addEventListener('did-start-loading', hide, true);
    window.addEventListener('resize', hide);
    return () => {
      window.clearTimeout(hideTimer);
      document.removeEventListener('update-target-url', onTarget, true);
      document.removeEventListener('did-start-loading', hide, true);
      window.removeEventListener('resize', hide);
    };
  }, []);
  useEffect(() => setLink(null), [activeId]);
  if (!link) return null;
  const { url, ...position } = link;
  return <div className="link-preview theme-panel" aria-hidden="true" style={position}>{url}</div>;
}
