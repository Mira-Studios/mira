import { useEffect, useMemo, useRef } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { X } from 'lucide-react';
import '../../components/SiteInteractionPrompts.css';
import './QrCodeDialog.css';
import { fitsQrCode, qrCodeAddress } from './qrCode';

export default function QrCodeDialog({
  title,
  url,
  onClose,
}: {
  title: string;
  url: string;
  onClose: () => void;
}) {
  const address = useMemo(() => qrCodeAddress(url), [url]);
  const tooLong = !fitsQrCode(address);
  const closeButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeButton.current?.focus();
    return () => {
      if (previous?.isConnected) previous.focus();
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const copyAddress = () => {
    void navigator.clipboard?.writeText(address).catch(() => undefined);
  };

  return (
    <div
      className="site-interaction-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="site-interaction theme-panel qr-code-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="qr-code-title"
      >
        <div className="qr-code-heading">
          <button ref={closeButton} className="site-interaction-close" aria-label="Close" onClick={onClose}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        {tooLong ? (
          <p className="qr-code-message">This address is too long for a QR code.</p>
        ) : (
          <div className="qr-code-image">
            <QRCodeSVG
              value={address}
              size={216}
              marginSize={4}
              level="M"
              bgColor="#ffffff"
              fgColor="#000000"
              title="QR code for this page"
            />
          </div>
        )}
        <strong id="qr-code-title" className="qr-code-title">{title || address}</strong>
        <p className="qr-code-address">{address}</p>
        <div className="site-interaction-actions">
          <button className="theme-btn theme-btn-nav" onClick={copyAddress}>
            Copy address
          </button>
        </div>
      </section>
    </div>
  );
}
