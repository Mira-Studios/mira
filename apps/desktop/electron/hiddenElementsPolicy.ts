/** The site an address belongs to, or null for anything that is not a website. */
export function hiddenElementsSite(url: string): string | null {
  try {
    const { protocol, host } = new URL(url);
    return /^https?:$/.test(protocol) ? host.replace(/^www\./, '') || null : null;
  } catch {
    return null;
  }
}

/** Rules look like `example.com##div.banner`. Anything that could end the style rule early is dropped. */
export function normalizeHiddenElements(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const rules = value.filter((rule): rule is string => {
    if (typeof rule !== 'string' || rule.length > 1000) return false;
    const split = rule.indexOf('##');
    const selector = rule.slice(split + 2);
    return split > 0 && hiddenElementsSite(`https://${rule.slice(0, split)}`) === rule.slice(0, split)
      && !!selector.trim() && !/[{};@\n\r]|\/\*/.test(selector);
  });
  return [...new Set(rules)].slice(-1000);
}

export function hiddenOnSite(url: string, rules: readonly string[]): string[] {
  const site = hiddenElementsSite(url);
  return site ? rules.filter((rule) => rule.startsWith(`${site}##`)) : [];
}

/** One rule for each element, so a broken one does not affect the others. The made-up ids outrank the page's own styles. */
export function hiddenElementsCss(url: string, rules: readonly string[]): string {
  return hiddenOnSite(url, rules).map((rule) => `:is(#m#m#m,${rule.slice(rule.indexOf('##') + 2)}){display:none!important}`).join('\n');
}
