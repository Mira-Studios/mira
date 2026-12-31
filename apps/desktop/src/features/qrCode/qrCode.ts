export const QR_CODE_EVENT = 'mira:show-qr-code';

// Level M holds about 2,300 bytes, so this limit keeps qrcode.react from throwing.
export const QR_CODE_MAX_BYTES = 2000;

export function openQrCode(tabId: string) {
  window.dispatchEvent(new CustomEvent(QR_CODE_EVENT, { detail: { tabId } }));
}

export function isWebPageUrl(url: string): boolean {
  try {
    const { protocol } = new URL(url);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

/** The address without any user name or password. */
export function qrCodeAddress(url: string): string {
  try {
    const parsed = new URL(url);
    parsed.username = '';
    parsed.password = '';
    return parsed.toString();
  } catch {
    return url;
  }
}

export function fitsQrCode(text: string): boolean {
  return new TextEncoder().encode(text).length <= QR_CODE_MAX_BYTES;
}
