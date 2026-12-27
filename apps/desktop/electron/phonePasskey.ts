// The remote page never supplies the origin, transport command or QR payload.
import { createHash, createPublicKey } from 'node:crypto';
import { spawn } from 'node:child_process';
import cbor from 'cbor';
import { getDomain } from 'tldts';

const sha256 = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest();
const encode = (data: Buffer) => data.toString('base64url');
function binary(value: unknown, max = 1024): Buffer {
  if (!(value instanceof Uint8Array) || !value.length || value.length > max)
    throw new Error('Invalid bytes');
  return Buffer.from(value);
}
function requestBytes(value: unknown, max: number, field: string) {
  if (typeof value !== 'string') throw new Error('Unexpected ' + field + ' type');
  if (value.length > Math.ceil((max * 4) / 3)) throw new Error('Oversized ' + field);
  const decoded = Buffer.from(value, 'base64url');
  if (encode(decoded) !== value) throw new Error('Invalid ' + field);
  if (!decoded.length) throw new Error('Empty ' + field);
  return decoded;
}
function label(value: unknown) {
  if (typeof value !== 'string' || !value || value.length > 256) throw new Error('Invalid label');
  return value;
}
function descriptors(list: unknown) {
  if (list === undefined) return [];
  if (!Array.isArray(list) || list.length > 64) throw new Error('Invalid credentials');
  return list.map((item) => ({
    type: 'public-key',
    id: requestBytes(item, 4096, 'credential ID'),
  }));
}

export function phoneRequest(url: string, intent: unknown, options: Record<string, unknown>) {
  const { origin, protocol, hostname } = new URL(url);
  if (protocol !== 'https:' && !(protocol === 'http:' && hostname === 'localhost'))
    throw new Error('Insecure origin');
  const rp = options.rpId === undefined ? hostname : label(options.rpId).toLowerCase();
  const domain = getDomain(hostname, { allowPrivateDomains: true, validateHostname: true });
  if (
    rp !== hostname &&
    (!domain || !hostname.endsWith('.' + rp) || (rp !== domain && !rp.endsWith('.' + domain)))
  )
    throw new Error('Invalid relying party');
  if ((!domain && hostname !== 'localhost') || !/^[a-z0-9.-]+$/.test(rp))
    throw new Error('Invalid host');
  if (intent !== 'get' && intent !== 'create') throw new Error('Invalid operation');
  const create = intent === 'create';
  const client = Buffer.from(
    JSON.stringify({
      type: 'webauthn.' + intent,
      // The challenge can contain server state. Only the fixed-size hash of
      // the resulting client data is transmitted to the phone.
      challenge: encode(requestBytes(options.challenge, 1024 * 1024, 'challenge')),
      origin,
      crossOrigin: false,
    }),
  );
  const hash = sha256(client);
  const ids = descriptors(options.ids);
  const fields = new Map<number, unknown>();
  if (create) {
    fields.set(1, hash);
    fields.set(2, { id: rp, name: label(options.rpName) });
    fields.set(3, {
      id: requestBytes(options.userId, 64, 'user handle'),
      name: label(options.name),
      displayName: label(options.displayName),
    });
    fields.set(4, [{ alg: -7, type: 'public-key' }]);
    if (ids.length) fields.set(5, ids);
    fields.set(7, { rk: true, uv: true });
  } else {
    fields.set(1, rp);
    fields.set(2, hash);
    if (ids.length) fields.set(3, ids);
    fields.set(5, { uv: true });
  }
  const command = Buffer.concat([Buffer.from([create ? 1 : 2]), cbor.encodeCanonical(fields)]);
  return {
    command,
    complete(raw: Buffer) {
      const result = cbor.decodeFirstSync(raw, {
        preferMap: true,
        max_depth: 16,
        preventDuplicateKeys: true,
      });
      if (!(result instanceof Map)) throw new Error('Invalid phone response');
      const auth = binary(result.get(2), 65536);
      if (auth.length < 37 || !auth.subarray(0, 32).equals(sha256(rp)) || (auth[32] & 5) !== 5)
        throw new Error('Wrong site or missing user verification');
      const common = { clientDataJSON: encode(client), authenticatorData: encode(auth) };
      if (!create) {
        const id = binary(result.get(1)?.get('id') ?? (ids.length === 1 ? ids[0].id : undefined));
        if (ids.length && !ids.some((item) => item.id.equals(id)))
          throw new Error('Unexpected credential');
        const handle = result.get(4)?.get('id');
        return {
          id: encode(id),
          response: {
            ...common,
            signature: encode(binary(result.get(3))),
            userHandle: handle == null && ids.length ? null : encode(binary(handle, 64)),
          },
        };
      }
      if (!(auth[32] & 64) || auth.length < 56) throw new Error('Missing attested credential');
      const end = 55 + auth.readUInt16BE(53);
      const id = binary(auth.subarray(55, end));
      if (ids.some((item) => item.id.equals(id))) throw new Error('Excluded credential');
      const key = cbor.decodeFirstSync(auth.subarray(end), {
        preferMap: true,
        max_depth: 8,
        extendedResults: true,
      }).value;
      if (key.get(1) !== 2 || key.get(3) !== -7 || key.get(-1) !== 1)
        throw new Error('Unexpected key type');
      const publicKey = createPublicKey({
        format: 'jwk',
        key: {
          kty: 'EC',
          crv: 'P-256',
          x: encode(binary(key.get(-2), 32)),
          y: encode(binary(key.get(-3), 32)),
        },
      }).export({ type: 'spki', format: 'der' });
      // Return only anonymous WebAuthn attestation, without a device identifier.
      auth.fill(0, 37, 53);
      const attestation = cbor.encodeCanonical({ fmt: 'none', attStmt: {}, authData: auth });
      return {
        id: encode(id),
        response: {
          ...common,
          authenticatorData: encode(auth),
          attestationObject: encode(attestation),
          publicKey: encode(publicKey),
          publicKeyAlgorithm: -7,
          transports: ['hybrid'],
        },
      };
    },
  };
}

export type PhoneRequest = ReturnType<typeof phoneRequest>;
export type PhoneCredential = ReturnType<PhoneRequest['complete']>;
export function runPhone(
  path: string,
  request: PhoneRequest,
  update: (qr: string | null) => void,
  done: (result?: PhoneCredential) => void,
) {
  const child = spawn(path, [], { stdio: ['pipe', 'pipe', 'ignore'] });
  let closed = false;
  let buffer = '';
  const stop = () => {
    closed = true;
    clearTimeout(timer);
    child.kill();
  };
  const finish = (result?: PhoneCredential) => {
    if (closed) return;
    stop();
    done(result);
  };
  const timer = setTimeout(() => finish(), 120000);
  child.on('error', () => finish());
  child.stdin.on('error', () => finish());
  child.on('close', () => finish());
  child.stdout.setEncoding('utf8').on('data', (chunk) => {
    buffer += chunk;
    if (buffer.length > 524288) return finish();
    while (!closed && buffer.includes('\n')) {
      const i = buffer.indexOf('\n');
      try {
        const event = JSON.parse(buffer.slice(0, i));
        buffer = buffer.slice(i + 1);
        if (typeof event.qr === 'string' && /^FIDO:\/[0-9]{50,800}$/.test(event.qr))
          update(event.qr);
        else if (event.connected === true) update(null);
        else if (Array.isArray(event.response))
          finish(request.complete(Buffer.from(event.response)));
        else finish();
      } catch {
        finish();
      }
    }
  });
  child.stdin.end(JSON.stringify({ command: [...request.command] }) + '\n');
  return stop;
}
