import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export interface SavedLogin { id: string; origin: string; username: string }
interface StoredLogin extends SavedLogin { password: string; usedAt: number }
interface PasswordFile { version: 1; enabled: boolean; never: string[]; logins: StoredLogin[] }
export interface PasswordCipher { encrypt: (text: string) => string; decrypt: (text: string) => string }

/** Saved passwords only belong to origins that cannot be impersonated on the network. */
export function passwordOrigin(value: string): string | null {
  try {
    const url = new URL(value);
    const local = /^(localhost|.+\.localhost|127(\.\d{1,3}){3}|\[::1\])$/.test(url.hostname);
    return url.protocol === 'https:' || (url.protocol === 'http:' && local) ? url.origin : null;
  } catch {
    return null;
  }
}

function parse(text: string): PasswordFile {
  const data = JSON.parse(text) as PasswordFile;
  const valid = data?.version === 1 && Array.isArray(data.never) && Array.isArray(data.logins) &&
    data.logins.every((login) => [login?.id, login?.origin, login?.username, login?.password].every((value) => typeof value === 'string'));
  if (!valid) throw new Error('Saved passwords could not be read.');
  return data;
}

/** One profile's passwords. The file holds encrypted passwords and is only read once needed. */
export class PasswordStore {
  private readonly file: string;
  private readonly cipher: PasswordCipher;
  private loaded: Promise<PasswordFile> | undefined;
  private writes: Promise<unknown> = Promise.resolve();

  constructor(directory: string, cipher: PasswordCipher) {
    this.file = path.join(directory, 'passwords.v1.json');
    this.cipher = cipher;
  }

  private load(): Promise<PasswordFile> {
    this.loaded ??= fs.readFile(this.file, 'utf8').then(parse, (error) => {
      if (error?.code === 'ENOENT') return { version: 1 as const, enabled: true, never: [], logins: [] };
      throw error;
    });
    // An unreadable file is left alone, and tried again next time.
    this.loaded.catch(() => { this.loaded = undefined; });
    return this.loaded;
  }

  /** Applies a change in memory only after it reached the disk. */
  private update(change: (data: PasswordFile) => PasswordFile): Promise<void> {
    const write = this.writes.then(async () => {
      const next = change(await this.load());
      const temporary = `${this.file}.${randomUUID()}.tmp`;
      try {
        await fs.writeFile(temporary, JSON.stringify(next), { flag: 'wx', mode: 0o600, flush: true });
        await fs.rename(temporary, this.file);
      } finally { await fs.rm(temporary, { force: true }); }
      this.loaded = Promise.resolve(next);
    });
    this.writes = write.catch(() => undefined);
    return write;
  }

  async settings(): Promise<{ enabled: boolean; never: string[] }> {
    const { enabled, never } = await this.load();
    return { enabled: enabled !== false, never: [...never].sort() };
  }

  /** Logins without their passwords, for one origin with the last used first, or all of them. */
  async list(origin?: string): Promise<SavedLogin[]> {
    const { logins } = await this.load();
    const order = origin === undefined
      ? (a: StoredLogin, b: StoredLogin) => a.origin.localeCompare(b.origin) || a.username.localeCompare(b.username)
      : (a: StoredLogin, b: StoredLogin) => b.usedAt - a.usedAt;
    return logins.filter((login) => origin === undefined || login.origin === origin).sort(order)
      .map(({ id, origin: site, username }) => ({ id, origin: site, username }));
  }

  async reveal(id: string): Promise<{ username: string; password: string } | null> {
    const login = (await this.load()).logins.find((item) => item.id === id);
    return login ? { username: login.username, password: this.cipher.decrypt(login.password) } : null;
  }

  /** Adds a login, or changes the password of the same username on the same site. */
  save(origin: string, username: string, password: string): Promise<void> {
    const encrypted = this.cipher.encrypt(password);
    return this.update((data) => {
      const known = data.logins.find((login) => login.origin === origin && login.username === username);
      const login = { id: known?.id ?? randomUUID(), origin, username, password: encrypted, usedAt: Date.now() };
      return { ...data, logins: [...data.logins.filter((item) => item !== known), login] };
    });
  }

  markUsed(id: string): Promise<void> {
    return this.update((data) => ({ ...data, logins: data.logins.map((login) => login.id === id ? { ...login, usedAt: Date.now() } : login) }));
  }

  delete(id: string): Promise<void> {
    return this.update((data) => ({ ...data, logins: data.logins.filter((login) => login.id !== id) }));
  }

  setEnabled(enabled: boolean): Promise<void> {
    return this.update((data) => ({ ...data, enabled }));
  }

  setNever(origin: string, never: boolean): Promise<void> {
    return this.update((data) => ({ ...data, never: [...data.never.filter((item) => item !== origin), ...(never ? [origin] : [])] }));
  }
}
