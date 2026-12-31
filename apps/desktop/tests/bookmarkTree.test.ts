import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findBookmarkByUrl } from '../src/features/bookmarks/bookmarkTree.ts';

type Node = { id: string; type: 'bookmark' | 'folder'; url?: string; children?: Node[] };
const tree: Node[] = [
  { id: 'root', type: 'bookmark', url: 'https://root.test/' },
  { id: 'folder', type: 'folder', children: [
    { id: 'inner', type: 'folder', children: [{ id: 'deep', type: 'bookmark', url: 'https://deep.test/' }] },
  ] },
];

test('finds saved pages inside nested folders', () => {
  assert.equal(findBookmarkByUrl(tree, 'https://root.test/')?.id, 'root');
  assert.equal(findBookmarkByUrl(tree, 'https://deep.test/')?.id, 'deep');
  assert.equal(findBookmarkByUrl(tree, 'https://missing.test/'), undefined);
});
