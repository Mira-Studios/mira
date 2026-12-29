import { promises as fs } from 'node:fs';
import path from 'node:path';

/**
 * Lists which origins use local storage, and how much. Electron has no API for this, so read
 * the small per-origin records from Chromium's LevelDB files. Read-only: anything unexpected
 * is skipped, and values are never kept.
 */

const META_PREFIX = 'META:';
const MAX_FILE_BYTES = 64 * 1024 * 1024;
interface Entry { sequence: bigint; bytes: number | null }

function readVarint(data: Buffer, offset: number): [value: number, next: number] {
  let value = 0;
  for (let scale = 1, i = offset; i < offset + 10 && i < data.length; i++, scale *= 128) {
    value += (data[i] & 127) * scale;
    if (data[i] < 128) return [value, i + 1];
  }
  throw new Error('Invalid number.');
}

/** Snappy block format, which LevelDB uses for its tables. */
export function decompressSnappy(data: Buffer): Buffer {
  const [size, start] = readVarint(data, 0);
  if (size > MAX_FILE_BYTES) throw new Error('Block is too large.');
  const output = Buffer.alloc(size);
  let written = 0;
  for (let i = start; i < data.length; ) {
    const tag = data[i++];
    const kind = tag & 3;
    if (kind === 0) {
      let length = tag >> 2;
      if (length >= 60) {
        const width = length - 59;
        length = data.readUIntLE(i, width);
        i += width;
      }
      written += data.copy(output, written, i, i + length + 1);
      i += length + 1;
      continue;
    }
    const length = kind === 1 ? ((tag >> 2) & 7) + 4 : (tag >> 2) + 1;
    const distance = kind === 1 ? ((tag >> 5) << 8) | data[i] : data.readUIntLE(i, kind === 2 ? 2 : 4);
    i += kind === 1 ? 1 : kind === 2 ? 2 : 4;
    if (!distance || distance > written || written + length > size) throw new Error('Invalid copy.');
    // Copies may overlap their own output, so go byte by byte.
    for (let end = written + length; written < end; written++) output[written] = output[written - distance];
  }
  if (written !== size) throw new Error('Incomplete block.');
  return output;
}

/** The record is a protobuf: 1 = last change, 2 = size in bytes. */
function recordedSize(value: Buffer): number {
  try {
    for (let i = 0; i < value.length; ) {
      const tag = value[i];
      const [number, next] = readVarint(value, i + 1);
      if (tag === 0x10) return number;
      if ((tag & 7) !== 0) return 0;
      i = next;
    }
  } catch { /* The origin still counts. */ }
  return 0;
}

function add(entries: Map<string, Entry>, key: Buffer, value: Buffer | null, sequence: bigint) {
  if (key.toString('latin1', 0, META_PREFIX.length) !== META_PREFIX) return;
  const origin = key.toString('utf8', META_PREFIX.length);
  const known = entries.get(origin);
  if (known && known.sequence > sequence) return;
  entries.set(origin, { sequence, bytes: value && recordedSize(value) });
}

function readTable(data: Buffer, entries: Map<string, Entry>) {
  const block = (offset: number, size: number) => {
    const raw = data.subarray(offset, offset + size);
    const compression = data[offset + size];
    if (compression > 1) throw new Error('Unknown compression.');
    return compression ? decompressSnappy(raw) : raw;
  };
  const each = (content: Buffer, visit: (key: Buffer, value: Buffer) => void) => {
    const end = content.length - 4 - 4 * content.readUInt32LE(content.length - 4);
    let key: Buffer = Buffer.alloc(0);
    for (let i = 0; i < end; ) {
      let shared: number, added: number, size: number;
      [shared, i] = readVarint(content, i);
      [added, i] = readVarint(content, i);
      [size, i] = readVarint(content, i);
      key = Buffer.concat([key.subarray(0, shared), content.subarray(i, i + added)]);
      i += added;
      visit(key, content.subarray(i, i + size));
      i += size;
    }
  };
  let position = data.length - 48;
  [, position] = readVarint(data, position);
  [, position] = readVarint(data, position);
  const [indexOffset, afterOffset] = readVarint(data, position);
  const [indexSize] = readVarint(data, afterOffset);
  const prefix = Buffer.from(META_PREFIX);
  let done = false;
  each(block(indexOffset, indexSize), (lastKey, handle) => {
    // Keys are sorted, so only the few blocks that can hold these records are unpacked.
    if (done || Buffer.compare(lastKey.subarray(0, prefix.length), prefix) < 0) return;
    if (Buffer.compare(lastKey.subarray(0, prefix.length), prefix) > 0) done = true;
    const [offset, next] = readVarint(handle, 0);
    const [size] = readVarint(handle, next);
    each(block(offset, size), (key, value) => {
      if (key.length < 8) return;
      const trailer = key.readBigUInt64LE(key.length - 8);
      add(entries, key.subarray(0, -8), (trailer & 255n) === 1n ? value : null, trailer >> 8n);
    });
  });
}

function readLog(data: Buffer, entries: Map<string, Entry>) {
  let parts: Buffer[] = [];
  for (let i = 0; i + 7 <= data.length; ) {
    const left = 32768 - (i % 32768);
    if (left < 7) { i += left; continue; }
    const size = data.readUInt16LE(i + 4);
    const type = data[i + 6];
    if (!type || type > 4) return;
    if (type === 1 || type === 2) parts = [];
    parts.push(data.subarray(i + 7, i + 7 + size));
    i += 7 + size;
    if (type !== 1 && type !== 4) continue;
    const batch = parts.length === 1 ? parts[0] : Buffer.concat(parts);
    if (batch.length < 12) continue;
    let sequence = batch.readBigUInt64LE(0);
    for (let at = 12; at < batch.length; sequence++) {
      const deleted = batch[at++] === 0;
      let size: number;
      [size, at] = readVarint(batch, at);
      const key = batch.subarray(at, at += size);
      let value: Buffer | null = null;
      if (!deleted) {
        [size, at] = readVarint(batch, at);
        value = batch.subarray(at, at += size);
      }
      add(entries, key, value, sequence);
    }
  }
}

/** Bytes used per storage key, such as `https://example.com`. */
export async function listLocalStorage(directory: string): Promise<Map<string, number>> {
  const entries = new Map<string, Entry>();
  const files = await fs.readdir(directory).catch(() => [] as string[]);
  // One file at a time keeps memory low.
  for (const file of files.filter((name) => /\.(?:ldb|sst|log)$/.test(name))) {
    try {
      const filePath = path.join(directory, file);
      if ((await fs.stat(filePath)).size > MAX_FILE_BYTES) continue;
      const data = await fs.readFile(filePath);
      if (file.endsWith('.log')) readLog(data, entries);
      else readTable(data, entries);
    } catch { /* Chromium may be replacing this file. */ }
  }
  return new Map([...entries].flatMap(([origin, entry]) => entry.bytes === null ? [] : [[origin, entry.bytes] as const]));
}
