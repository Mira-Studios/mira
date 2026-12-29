import assert from 'node:assert/strict';
import { test } from 'node:test';
import { downloadReducer } from '../src/features/downloads/downloadReducer.ts';
import type { DownloadItem } from '../src/features/downloads/types.ts';

const item: DownloadItem = {
  id: 'a', url: 'https://example.com/a.zip', filename: 'a.zip', totalBytes: 10, receivedBytes: 0,
  status: 'pending', startedAt: 1,
};

test('a canceled download stays canceled when the main process confirms it', () => {
  const canceled = downloadReducer([item], { type: 'CANCEL', payload: { id: 'a' } });
  const [confirmed] = downloadReducer(canceled, { type: 'ERROR', payload: { id: 'a', error: 'cancelled' } });
  assert.equal(confirmed.status, 'canceled');
  assert.equal(confirmed.error, undefined);
});

test('progress after an interruption clears the error', () => {
  const failed = downloadReducer([item], { type: 'ERROR', payload: { id: 'a', error: 'interrupted' } });
  assert.equal(failed[0].status, 'error');
  assert.equal(failed[0].error, 'interrupted');
  const [resumed] = downloadReducer(failed, { type: 'PROGRESS', payload: { id: 'a', receivedBytes: 5, totalBytes: 10 } });
  assert.deepEqual([resumed.status, resumed.receivedBytes, resumed.error, resumed.endedAt], ['in-progress', 5, undefined, undefined]);
});
