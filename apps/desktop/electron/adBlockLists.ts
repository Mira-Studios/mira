import { promises as fs } from 'node:fs';
import path from 'node:path';
import { setImmediate as yieldToApp } from 'node:timers/promises';
import { BlockRules, parseBlockRule } from './blockRules.ts';

export const AD_BLOCK_LIST_URLS = [
  'https://raw.githubusercontent.com/StevenBlack/hosts/master/hosts',
  'https://raw.githubusercontent.com/hagezi/dns-blocklists/main/wildcard/light-onlydomains.txt',
];
const FETCH_TIMEOUT_MS = 30_000;
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const RETRY_MS = 60 * 60 * 1000;

async function download(url: string): Promise<string> {
  const response = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`HTTP ${response.status} while fetching ${url}`);
  return response.text();
}

/** Ad domains from public lists. Loaded only while ad blocking is on, and released when it is off. */
export class AdBlockLists {
  private readonly defaults: BlockRules;
  private readonly defaultRules: string[];
  private readonly cacheFile: string;
  private readonly fetchText: (url: string) => Promise<string>;
  private current: BlockRules;
  private enabled = false;
  private pending: Promise<void> = Promise.resolve();
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(directory: string, defaultRules: string[], fetchText = download) {
    this.cacheFile = path.join(directory, 'adblock-rules.v2.bin');
    this.defaultRules = defaultRules;
    this.defaults = this.current = BlockRules.from(defaultRules);
    this.fetchText = fetchText;
  }

  get rules(): BlockRules { return this.current; }

  /** Resolves once cached rules are active. Downloads continue in the background. */
  async setEnabled(enabled: boolean): Promise<void> {
    if (enabled === this.enabled) return;
    this.enabled = enabled;
    clearTimeout(this.timer);
    if (!enabled) { this.current = this.defaults; return; }
    let age = Infinity;
    try {
      const [data, stat] = await Promise.all([fs.readFile(this.cacheFile), fs.stat(this.cacheFile)]);
      const cached = BlockRules.deserialize(data);
      if (!this.enabled) return;
      this.current = cached;
      age = Math.max(0, Date.now() - stat.mtimeMs);
    } catch { /* No usable cache yet. */ }
    this.schedule(Math.max(0, MAX_AGE_MS - age));
  }

  private schedule(delay: number): void {
    clearTimeout(this.timer);
    if (!this.enabled) return;
    this.timer = setTimeout(() => { void this.refresh(); }, delay);
    this.timer.unref?.();
  }

  refresh(): Promise<void> {
    this.pending = this.pending.then(() => this.update()).catch(() => undefined);
    return this.pending;
  }

  private async update(): Promise<void> {
    if (!this.enabled) return;
    const texts = (await Promise.allSettled(AD_BLOCK_LIST_URLS.map((url) => this.fetchText(url))))
      .flatMap((result) => result.status === 'fulfilled' ? [result.value] : []);
    const complete = texts.length === AD_BLOCK_LIST_URLS.length;
    this.schedule(complete ? MAX_AGE_MS : RETRY_MS);
    // Some rules are better than none, but never swap a full set for a partial one.
    if (!texts.length || (!complete && this.current !== this.defaults)) return;

    const rules = new Set(this.defaultRules);
    for (const text of texts) {
      const lines = text.split('\n');
      for (let i = 0; i < lines.length; i++) {
        const rule = parseBlockRule(lines[i]);
        if (rule) rules.add(rule);
        // Keep the browser responsive while reading a few hundred thousand lines.
        if (i % 5000 === 4999) await yieldToApp();
      }
    }
    const next = BlockRules.from(rules);
    if (!this.enabled) return;
    this.current = next;
    if (!complete) return;
    await fs.writeFile(`${this.cacheFile}.tmp`, next.serialize());
    await fs.rename(`${this.cacheFile}.tmp`, this.cacheFile);
  }
}
