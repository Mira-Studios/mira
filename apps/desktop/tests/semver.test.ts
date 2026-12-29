import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareSemver } from '../electron/semver.ts';

test('orders releases and prereleases by semver precedence', () => {
  const ordered = ['not-a-version', '1.0.0-alpha', '1.0.0-alpha.1', '1.0.0-alpha.beta', '1.0.0-beta.2',
    '1.0.0-beta.9', '1.0.0-beta.10', '1.0.0-rc.1', '1.0.0', '1.0.1', '1.2.0', '1.10.0', '2.0.0'];
  for (let i = 0; i < ordered.length; i++) {
    for (let j = 0; j < ordered.length; j++)
      assert.equal(compareSemver(ordered[i], ordered[j]), Math.sign(i - j), `${ordered[i]} vs ${ordered[j]}`);
  }
  assert.equal(compareSemver('v1.2.3', '1.2.3+build.5'), 0);
});
