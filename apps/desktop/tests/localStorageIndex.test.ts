import assert from 'node:assert/strict';
import { test } from 'node:test';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { decompressSnappy, listLocalStorage } from '../electron/localStorageIndex.ts';
import { storageKeyOrigin } from '../electron/siteStorage.ts';

test('unpacks snappy literals and overlapping copies', () => {
  // "ab" as a literal, then copy 6 bytes from 2 back.
  assert.equal(decompressSnappy(Buffer.from([8, 0b0100, 97, 98, ((6 - 4) << 2) | 1, 2])).toString(), 'abababab');
  assert.throws(() => decompressSnappy(Buffer.from([8, 1, 9])));
});

const text = (value: string) => Buffer.concat([Buffer.from([value.length]), Buffer.from(value, 'latin1')]);
function log(sequence: number, entries: [key: string, value: string | null][]) {
  const head = Buffer.alloc(12);
  head.writeBigUInt64LE(BigInt(sequence), 0);
  head.writeUInt32LE(entries.length, 8);
  const batch = Buffer.concat([head, ...entries.map(([key, value]) =>
    value === null ? Buffer.concat([Buffer.from([0]), text(key)]) : Buffer.concat([Buffer.from([1]), text(key), text(value)]))]);
  const header = Buffer.alloc(7);
  header.writeUInt16LE(batch.length, 4);
  header[6] = 1;
  return Buffer.concat([header, batch]);
}

test('lists local storage by origin, newest record first, without deleted sites', async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'mira-local-storage-test-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  // Last change 1, then the size in bytes.
  const size = (bytes: number) => String.fromCharCode(8, 1, 16, bytes);
  await fs.writeFile(path.join(directory, '000009.log'), Buffer.concat([
    log(10, [['META:https://a.test', size(20)], ['_https://a.test\0x', 'value'], ['META:https://gone.test', size(9)]]),
    log(13, [['META:https://a.test', size(40)], ['META:https://gone.test', null]]),
  ]));
  await fs.writeFile(path.join(directory, '000005.log'), log(1, [['META:https://a.test', size(5)], ['META:https://b.test', size(7)]]));
  await fs.writeFile(path.join(directory, '000004.ldb'), 'damaged');
  assert.deepEqual([...await listLocalStorage(directory)].sort(), [['https://a.test', 40], ['https://b.test', 7]]);
  assert.equal((await listLocalStorage(path.join(directory, 'missing'))).size, 0);
});

test('only websites count as storage owners', () => {
  assert.equal(storageKeyOrigin('https://a.test/^0https://top.test'), 'https://a.test');
  assert.equal(storageKeyOrigin('http://localhost:5173'), 'http://localhost:5173');
  assert.equal(storageKeyOrigin('file://'), null);
  assert.equal(storageKeyOrigin('devtools://devtools'), null);
});
