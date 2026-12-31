/**
 * @format
 */

import { AD_HIDING_SCRIPT } from '../src/features/adblock/adHidingScript';

const run = (globals: Record<string, unknown>) =>
  // eslint-disable-next-line no-new-func
  new Function(...Object.keys(globals), AD_HIDING_SCRIPT)(...Object.values(globals));

test('the ad rules are added before the page has any elements', () => {
  const css: string[] = [];
  class CSSStyleSheet { replaceSync(text: string) { css.push(text); } }
  const own = {};
  const page = { documentElement: null, adoptedStyleSheets: [own] };
  run({ document: page, CSSStyleSheet });
  expect(page.adoptedStyleSheets).toEqual([own, expect.any(CSSStyleSheet)]);
  expect(css[0]).toMatch(/\{display:none!important\}$/);
  // Parts of words must not match, like "head-line" or "/uploads/".
  expect(css[0]).not.toMatch(/\*="(ad-|ads|ad)"/);
});

test('older web views get a style element once the page exists', () => {
  const added: { textContent: string }[] = [];
  let ready = () => {};
  const page = {
    documentElement: null as unknown,
    head: { appendChild: (style: { textContent: string }) => added.push(style) },
    createElement: () => ({ textContent: '' }),
    addEventListener: (_name: string, listener: () => void) => { ready = listener; },
  };
  run({ document: page, CSSStyleSheet: undefined });
  expect(added).toHaveLength(0);
  page.documentElement = {};
  ready();
  expect(added[0].textContent).toContain('.adsbygoogle');
});
