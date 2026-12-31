/** 53-bit cyrb53 hash. With a few hundred thousand rules, an accidental match is about 1 in 10^10. */
function hashDomain(domain: string): number {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < domain.length; i++) {
    const code = domain.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return 4294967296 * (2097151 & b) + (a >>> 0);
}

function* domainAndParents(hostname: string): Generator<string> {
  for (let start = 0; ; ) {
    yield hostname.slice(start);
    const dot = hostname.indexOf('.', start);
    if (dot === -1) return;
    start = dot + 1;
  }
}

/** Read one line of a hosts file or a plain domain list, optionally with a path. */
export function parseBlockRule(line: string): string | null {
  const parts = line.split('#', 1)[0].trim().toLowerCase().split(/\s+/);
  const isHostsLine = /^(?:0\.0\.0\.0|127\.0\.0\.1|[0:]*:[01]?)$/.test(parts[0]);
  const token = ((isHostsLine ? parts[1] : parts[0]) ?? '').replace(/^https?:\/\//, '');
  const slash = token.indexOf('/');
  const host = (slash === -1 ? token : token.slice(0, slash)).replace(/\.$/, '');
  if (!/^(?:[a-z0-9_-]+\.)+[a-z0-9-]*[a-z][a-z0-9-]*$/.test(host)) return null;
  const path = slash === -1 ? '' : token.slice(slash).replace(/^\/+/, '/').replace(/[?#].*$/, '');
  return path.length > 1 ? host + path : host;
}

/**
 * Compact, immutable set of blocked domains and paths. Domains are kept only as sorted
 * hashes: 8 bytes each, against over 100 for a string in a Set.
 */
export class BlockRules {
  private readonly hashes: Float64Array;
  private readonly paths: Map<string, string[]>;

  private constructor(hashes: Float64Array, paths: Map<string, string[]>) {
    this.hashes = hashes;
    this.paths = paths;
  }

  static from(rules: Iterable<string>): BlockRules {
    const domains = new Set<string>();
    const paths = new Map<string, string[]>();
    for (const rule of rules) {
      const slash = rule.indexOf('/');
      if (slash === -1) domains.add(rule);
      else paths.set(rule.slice(0, slash), [...(paths.get(rule.slice(0, slash)) ?? []), rule.slice(slash)]);
    }
    const kept: number[] = [];
    for (const domain of domains) {
      // Blocking a domain covers its subdomains, so listing those too only costs memory.
      const [, ...parents] = domainAndParents(domain);
      if (!parents.some((parent) => domains.has(parent))) kept.push(hashDomain(domain));
    }
    return new BlockRules(Float64Array.from(kept).sort(), paths);
  }

  get size(): number { return this.hashes.length + this.paths.size; }

  private hasDomain(domain: string): boolean {
    const target = hashDomain(domain);
    let low = 0;
    let high = this.hashes.length - 1;
    while (low <= high) {
      const middle = (low + high) >>> 1;
      if (this.hashes[middle] === target) return true;
      if (this.hashes[middle] < target) low = middle + 1;
      else high = middle - 1;
    }
    return false;
  }

  /**
   * `pageHost` is the site open in the tab. Its own domain is never blocked by a domain
   * rule, because someone who opens a listed site wants it to work.
   */
  matches(hostname: string, pathname: string, pageHost = ''): boolean {
    for (const domain of domainAndParents(hostname)) {
      if (this.hasDomain(domain) && pageHost !== domain && !pageHost.endsWith(`.${domain}`)) return true;
      if (this.paths.get(domain)?.some((path) => pathname === path || pathname.startsWith(`${path}/`))) return true;
    }
    return false;
  }

  serialize(): Buffer {
    const header = Buffer.from(JSON.stringify({ version: 1, count: this.hashes.length, paths: [...this.paths] }) + '\n');
    return Buffer.concat([header, Buffer.from(this.hashes.buffer, this.hashes.byteOffset, this.hashes.byteLength)]);
  }

  static deserialize(data: Buffer): BlockRules {
    const end = data.indexOf(10);
    const header = JSON.parse(data.toString('utf8', 0, end)) as { version: number; count: number; paths: [string, string[]][] };
    const bytes = data.subarray(end + 1);
    if (header.version !== 1 || bytes.length !== header.count * 8) throw new Error('Unsupported block rule cache.');
    // Copy to an aligned buffer of its own, so the file contents can be released.
    return new BlockRules(new Float64Array(new Uint8Array(bytes).buffer), new Map(header.paths));
  }
}
