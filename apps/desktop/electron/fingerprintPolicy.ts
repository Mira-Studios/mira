import { createHash } from 'node:crypto';

/** The number that decides a site's noise. It differs between sites and stays the same until Mira quits. */
export function fingerprintSeed(secret: string, host: string): number {
  return createHash('sha256').update(`${secret} ${host}`).digest().readUInt32LE() || 1;
}
