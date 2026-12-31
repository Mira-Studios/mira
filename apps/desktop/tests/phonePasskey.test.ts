import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync } from 'node:crypto';
import test from 'node:test';
import cbor from 'cbor';
import { phoneRequest } from '../electron/phonePasskey.ts';

const challenge = Buffer.alloc(32, 7).toString('base64url');
const url = 'https://accounts.example.com/login';
const rpId = 'example.com';
const id = Buffer.from([0, 255, 1]);
const hash = (value: string | Buffer) => createHash('sha256').update(value).digest();
const auth = (flags = 5) => Buffer.concat([hash(rpId), Buffer.from([flags, 0, 0, 0, 1])]);

test('phone requests bind to the secure calling site and reject public and private suffixes', () => {
  for (const [site, rp] of [
    ['http://example.com', rpId],
    [url, 'other.com'],
    [url, 'com'],
    [url, 'ample.com'],
    ['https://one.github.io', 'github.io'],
    ['https://site.co.uk', 'co.uk'],
    ['https://127.0.0.1', '127.0.0.1'],
  ])
    assert.throws(() => phoneRequest(site, 'get', { challenge, rpId: rp }));
});

test('assertions preserve user handles, validate RP, user verification and allow list', () => {
  const { command, complete } = phoneRequest(url, 'get', {
    challenge,
    rpId,
    ids: [id.toString('base64url')],
  });
  const fields = cbor.decodeFirstSync(command.subarray(1));
  assert.equal(command[0], 2);
  assert.equal(fields.get(1), rpId);
  assert.deepEqual(fields.get(3)[0].id, id);
  const assertion = (data: Buffer, credential = id) =>
    cbor.encodeCanonical(
      new Map<number, unknown>([
        [1, { id: credential, type: 'public-key' }],
        [2, data],
        [3, Buffer.from([1, 2])],
        [4, { id: Buffer.from([4]) }],
      ]),
    );
  const result = complete(assertion(auth()));
  assert.equal(result.id, id.toString('base64url'));
  assert.equal('userHandle' in result.response && result.response.userHandle, 'BA');
  const client = Buffer.from(result.response.clientDataJSON, 'base64url');
  assert.deepEqual(hash(client), fields.get(2));
  assert.deepEqual(JSON.parse(client.toString()), {
    type: 'webauthn.get',
    challenge: challenge,
    origin: 'https://accounts.example.com',
    crossOrigin: false,
  });
  assert.throws(() => complete(assertion(auth(1))));
  assert.throws(() => complete(assertion(auth().fill(0, 0, 32))));
  assert.throws(() => complete(assertion(auth(), Buffer.from([2]))));
});

test('registration returns a discoverable credential, SPKI and anonymous attestation', () => {
  const { publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = publicKey.export({ format: 'jwk' });
  const cose = cbor.encodeCanonical(
    new Map<number, unknown>([
      [1, 2],
      [3, -7],
      [-1, 1],
      [-2, Buffer.from(jwk.x!, 'base64url')],
      [-3, Buffer.from(jwk.y!, 'base64url')],
    ]),
  );
  const request = phoneRequest(url, 'create', {
    challenge,
    rpId,
    rpName: 'Example',
    userId: id.toString('base64url'),
    name: 'user',
    displayName: 'Test',
  });
  assert.equal(request.command[0], 1);
  assert.deepEqual(cbor.decodeFirstSync(request.command.subarray(1)).get(7), {
    rk: true,
    uv: true,
  });
  const data = Buffer.concat([
    auth(69),
    Buffer.alloc(16, 1),
    Buffer.from([0, id.length]),
    id,
    cose,
  ]);
  const result = request.complete(cbor.encodeCanonical(new Map([[2, data]])));
  assert.equal(result.id, id.toString('base64url'));
  const response = result.response;
  assert.ok('attestationObject' in response);
  assert.equal(
    response.publicKey,
    publicKey.export({ type: 'spki', format: 'der' }).toString('base64url'),
  );
  const attested = cbor.decodeFirstSync(Buffer.from(response.attestationObject!, 'base64url'));
  assert.equal(attested.fmt, 'none');
  assert.deepEqual(attested.authData.subarray(37, 53), Buffer.alloc(16));
});

test('large sign-in challenges are preserved in client data but only the hash travels to the phone', () => {
  const longChallenge = Buffer.alloc(8192, 231).toString('base64url');
  const request = phoneRequest('https://accounts.google.com/signin', 'get', {
    challenge: longChallenge,
    rpId: 'google.com',
  });
  const fields = cbor.decodeFirstSync(request.command.subarray(1));
  assert.equal(fields.get(2).length, 32);
  assert.deepEqual(
    fields.get(2),
    hash(
      JSON.stringify({
        type: 'webauthn.get',
        challenge: longChallenge,
        origin: 'https://accounts.google.com',
        crossOrigin: false,
      }),
    ),
  );
  for (const invalid of ['', 'invalid+data', Buffer.alloc(1024 * 1024 + 1).toString('base64url')]) {
    assert.throws(() => phoneRequest(url, 'get', { challenge: invalid }));
  }
});
