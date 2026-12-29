/** Parameters that only identify a click, campaign or visitor. Pages work the same without them. */
const TRACKING_PARAMETERS = new Set([
  'fbclid', 'gclid', 'gclsrc', 'dclid', 'gbraid', 'wbraid', 'gad_source', 'gad_campaignid', 'srsltid',
  'msclkid', 'twclid', 'ttclid', 'igshid', 'igsh', 'yclid', 'ysclid', 'li_fat_id', 'epik', 'rdt_cid', 'sccid',
  'mc_eid', 'mkt_tok', '_hsenc', '_hsmi', '__hssc', '__hstc', '__hsfp', 'hsctatracking',
  'vero_id', 'oly_anon_id', 'oly_enc_id', '_openstat', 'wickedid', 'rb_clickid',
]);

/** Returns the address without tracking parameters, or null when there is nothing to remove. */
export function removeLinkTracking(value: string): string | null {
  const start = value.indexOf('?');
  if (start === -1) return null;
  const hash = value.indexOf('#');
  if (hash !== -1 && hash < start) return null;
  const end = hash === -1 ? value.length : hash;
  // Work on the raw text: rebuilding the query would re-encode parameters the site relies on.
  const parameters = value.slice(start + 1, end).split('&');
  const kept = parameters.filter((parameter) => {
    const name = parameter.split('=', 1)[0].toLowerCase();
    return !name.startsWith('utm_') && !TRACKING_PARAMETERS.has(name);
  });
  if (kept.length === parameters.length) return null;
  return value.slice(0, start) + (kept.length ? `?${kept.join('&')}` : '') + value.slice(end);
}

/**
 * Cleans each navigation once. A site that keeps adding a parameter through redirects gets
 * its way, instead of looping until the browser gives up.
 */
export class LinkCleaner {
  private readonly cleaned = new Set<number>();

  clean(request: { id: number; url: string; method: string; resourceType: string }): string | null {
    if (request.resourceType !== 'mainFrame' || request.method !== 'GET' || this.cleaned.has(request.id)) return null;
    const url = /^https?:/i.test(request.url) ? removeLinkTracking(request.url) : null;
    if (url === null) return null;
    if (this.cleaned.size >= 100) this.cleaned.clear();
    this.cleaned.add(request.id);
    return url;
  }
}
