/**
 * Only whole names count: `[class*="ad-"]` would also hide `head-`, `load-` and `thread-`,
 * and `[src*="ads"]` every address with `uploads` or `downloads` in it.
 */
const AD_SELECTORS = [
  '[class^="ad-"]',
  '[class*=" ad-"]',
  '[id^="ad-"]',
  '[data-testid="ad"]',
  '[data-testid^="ad-"]',
  '[data-testid$="-ad"]',
  '.adsbygoogle',
  '[id^="google_ads_"]',
  '[id^="div-gpt-ad"]',
  'iframe[src*="//ads."]',
  'iframe[src*="/ads/"]',
  'iframe[src*="doubleclick.net/"]',
  'iframe[src*="googlesyndication.com/"]',
  'iframe[src*="amazon-adsystem.com/"]',
].map((selector) => `${selector}:not(html):not(body)`);

/** Hides ads with one stylesheet, so nothing has to run when the page changes. */
export const AD_HIDING_SCRIPT = `
  (function () {
    var css = ${JSON.stringify(`${AD_SELECTORS.join(',')}{display:none!important}`)};
    try {
      // Not affected by the page's own security policy, and works before the page has any elements.
      var sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      document.adoptedStyleSheets = document.adoptedStyleSheets.concat([sheet]);
      return;
    } catch (error) {}
    var add = function () {
      var style = document.createElement('style');
      style.textContent = css;
      (document.head || document.documentElement).appendChild(style);
    };
    if (document.documentElement) add();
    else document.addEventListener('DOMContentLoaded', add);
  })();
  true;
`;
