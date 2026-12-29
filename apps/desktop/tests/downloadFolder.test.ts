import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { freeDownloadPath, normalizeDownloadSettings } from '../electron/downloadFolderPolicy.ts';

test('asks unless a folder was chosen on purpose', () => {
  assert.deepEqual(normalizeDownloadSettings(null), { ask: true, folder: null });
  assert.deepEqual(normalizeDownloadSettings({ ask: 'no', folder: 'relative' }), { ask: true, folder: null });
  const folder = path.resolve('files');
  assert.deepEqual(normalizeDownloadSettings({ ask: false, folder }), { ask: false, folder });
});

test('numbers taken names and stays inside the folder', () => {
  const folder = path.resolve('files');
  const name = (file: string, ...taken: string[]) =>
    path.relative(folder, freeDownloadPath(folder, file, (candidate) => taken.includes(path.relative(folder, candidate))));
  assert.equal(name('a.zip'), 'a.zip');
  assert.equal(name('a.zip', 'a.zip', 'a (1).zip'), 'a (2).zip');
  assert.equal(name('a.tar.gz', 'a.tar.gz'), 'a (1).tar.gz');
  assert.equal(name('README', 'README'), 'README (1)');
  assert.equal(name('.env', '.env'), '.env (1)');
  assert.equal(name('../../evil.sh'), 'evil.sh');
  assert.equal(name(''), 'download');
});
