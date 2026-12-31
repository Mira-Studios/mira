import assert from 'node:assert/strict';
import { test } from 'node:test';
import { previewAddress, previewPosition } from '../src/features/tabs/tabPreviewPolicy.ts';

test('addresses are short and readable', () => {
  assert.equal(previewAddress('https://www.example.com/'), 'example.com');
  assert.equal(previewAddress('http://localhost:3000/a?b=1'), 'localhost:3000/a?b=1');
  assert.equal(previewAddress('file:///tmp/a.html'), 'file:///tmp/a.html');
  assert.equal(previewAddress('nonsense'), 'nonsense');
  assert.equal(previewAddress(`https://example.com/${'x'.repeat(400)}`).length, 201);
});

test('the card stays inside the window', () => {
  const view = { width: 800, height: 600 };
  const card = { width: 256, height: 200 };
  assert.deepEqual(previewPosition({ left: 100, right: 300, top: 0, bottom: 34 }, card, view, false), { left: 100, top: 40 });
  assert.deepEqual(previewPosition({ left: 700, right: 790, top: 0, bottom: 34 }, card, view, false), { left: 536, top: 40 });
  assert.deepEqual(previewPosition({ left: 0, right: 200, top: 580, bottom: 600 }, card, view, true), { left: 208, top: 392 });
  assert.deepEqual(previewPosition({ left: 600, right: 800, top: 50, bottom: 80 }, card, view, true), { left: 336, top: 50 });
});
