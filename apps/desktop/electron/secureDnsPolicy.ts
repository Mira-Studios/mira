export const SECURE_DNS_PROVIDERS = [
  { id: 'cloudflare', label: 'Cloudflare', server: 'https://cloudflare-dns.com/dns-query' },
  { id: 'quad9', label: 'Quad9 (blocks known harmful sites)', server: 'https://dns.quad9.net/dns-query' },
  { id: 'google', label: 'Google', server: 'https://dns.google/dns-query' },
] as const;

/** `provider` is `automatic`, `off`, `custom`, or one of the providers above. */
export interface SecureDnsSettings { provider: string; custom: string }

/** The address of a DNS over HTTPS server, or null. It may end in `{?dns}`, which some providers document. */
export function normalizeDnsServer(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 500) return null;
  const text = value.trim();
  try {
    const url = new URL(text.replace(/\{\?dns\}$/, ''));
    return url.protocol === 'https:' && !url.username && !url.password && !url.hash ? text : null;
  } catch {
    return null;
  }
}

export function normalizeSecureDns(value: unknown): SecureDnsSettings {
  const data = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const custom = normalizeDnsServer(data.custom) ?? '';
  const known = ['off', ...SECURE_DNS_PROVIDERS.map((provider) => provider.id as string), ...(custom ? ['custom'] : [])];
  return { provider: known.includes(String(data.provider)) ? String(data.provider) : 'automatic', custom };
}

/** Options for `app.configureHostResolver`. A chosen provider never falls back to readable lookups. */
export function resolverOptions({ provider, custom }: SecureDnsSettings): { secureDnsMode: 'off' | 'automatic' | 'secure'; secureDnsServers: string[] } {
  const server = provider === 'custom' ? custom : SECURE_DNS_PROVIDERS.find((item) => item.id === provider)?.server;
  if (server) return { secureDnsMode: 'secure', secureDnsServers: [server] };
  return { secureDnsMode: provider === 'off' ? 'off' : 'automatic', secureDnsServers: [] };
}
