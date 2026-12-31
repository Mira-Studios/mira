import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reachableBounds } from '../electron/windowBounds.ts';

const primary = { x: 0, y: 25, width: 1440, height: 875 };
const second = { x: 1440, y: 0, width: 1920, height: 1080 };

test('keeps reachable windows, including partly off-screen and maximized ones', () => {
  for (const bounds of [
    { x: 100, y: 100, width: 900, height: 700 },
    { x: 1600, y: 50, width: 1200, height: 800 },
    { x: -700, y: 100, width: 900, height: 700 },
    { x: 1200, y: 100, width: 900, height: 700 },
  ]) assert.equal(reachableBounds(bounds, [primary, second]), bounds);
  const maximized = { x: -8, y: -8, width: 1456, height: 876 };
  assert.equal(reachableBounds(maximized, [{ x: 0, y: 0, width: 1440, height: 860 }]), maximized);
});

test('centers windows whose display is gone and shrinks them to fit', () => {
  assert.deepEqual(reachableBounds({ x: 1600, y: 50, width: 1000, height: 675 }, [primary]),
    { x: 220, y: 125, width: 1000, height: 675 });
  assert.deepEqual(reachableBounds({ x: 5000, y: 50, width: 3000, height: 2000 }, [primary]), primary);
  // The title bar would be below the screen, so the window could not be dragged back.
  assert.equal(reachableBounds({ x: 100, y: 890, width: 800, height: 600 }, [primary]).y, 163);
});
