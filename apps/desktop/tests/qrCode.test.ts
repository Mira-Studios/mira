import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fitsQrCode, isWebPageUrl, qrCodeAddress, QR_CODE_MAX_BYTES } from '../src/features/qrCode/qrCode.ts';

test('only http and https pages get a QR code', () => {
  assert.equal(isWebPageUrl('https://example.com/a'), true);
  assert.equal(isWebPageUrl('http://127.0.0.1:8080/'), true);
  assert.equal(isWebPageUrl('mira://settings'), false);
  assert.equal(isWebPageUrl('file:///tmp/a.html'), false);
  assert.equal(isWebPageUrl('not a url'), false);
});

test('user name and password are removed before encoding', () => {
  assert.equal(qrCodeAddress('https://user:secret@example.com/path?q=1#top'), 'https://example.com/path?q=1#top');
  assert.equal(qrCodeAddress('https://user@example.com/'), 'https://example.com/');
  assert.equal(qrCodeAddress('https://example.com/'), 'https://example.com/');
});

test('long addresses are measured in UTF-8 bytes', () => {
  assert.equal(fitsQrCode('a'.repeat(QR_CODE_MAX_BYTES)), true);
  assert.equal(fitsQrCode('a'.repeat(QR_CODE_MAX_BYTES + 1)), false);
  // Each of these characters is three bytes, so 700 of them are 2,100 bytes.
  assert.equal(fitsQrCode('€'.repeat(700)), false);
  assert.equal(fitsQrCode('€'.repeat(666)), true);
});
