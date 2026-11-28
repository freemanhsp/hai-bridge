import test from 'node:test';
import assert from 'node:assert/strict';
import { canonicalLocalJson, decodeLocalJson, localNonce, localProfileDigest, createLocalHello, verifyLocalHello, createLocalIdentity, verifyLocalIdentity,
  createLocalRequest, verifyLocalRequest, createLocalResponse, verifyLocalResponse, createLocalChallengeStore,
  LOCAL_ROUTES, LOCAL_MAX_BYTES, LOCAL_MAX_CHALLENGES, LOCAL_CHALLENGE_TTL_MS } from '../src/runtime/local-protocol.mjs';

const token = 'hai_bridge_synthetic_local_token_123456789';
const clientNonce = 'a'.repeat(64), challenge = 'b'.repeat(64);
const expected = { instance_id: 'c'.repeat(64), profile_digest: 'd'.repeat(64), origin: 'http://127.0.0.1:18084' };
const identity = () => createLocalIdentity(token, expected, clientNonce, challenge);
const verification = { clientNonce, profileDigest: expected.profile_digest, origin: expected.origin };
const clone = value => JSON.parse(JSON.stringify(value));
function config(transport = 'app-device') {
  return { role: 'client', transport, mode: 'mock', target: 'synthetic-user@relay.invalid', sshPort: 22,
    relayPort: 18083, localPort: 18084, tunnelPort: 18085, model: 'relay-ok',
    pair: transport === 'app-device' ? { trust: { instance_id: 'synthetic-instance', server_name: 'synthetic-server',
      server_spki_pin: '1'.repeat(64), ca: 'SYNTHETIC-CA\nPUBLIC' },
    identity: { device_id: '2'.repeat(64), public_key: 'SYNTHETIC-PUBLIC-KEY\nPUBLIC' } }
      : { server_name: 'synthetic-server', server_pin: '1'.repeat(64), client_pin: '2'.repeat(64), ca: Buffer.from('SYNTHETIC-CA\nPUBLIC') } };
}

test('initial identity hello is exact and contains no Bearer or local token', () => {
  const hello = createLocalHello(clientNonce);
  assert.deepEqual(hello, { protocol: 1, client_nonce: clientNonce });
  assert.equal(verifyLocalHello(hello), clientNonce);
  assert.match(verifyLocalHello(createLocalHello()), /^[a-f0-9]{64}$/);
  for (const value of [null, {}, { ...hello, token }, { ...hello, protocol: 2 }, { ...hello, client_nonce: 'bad' }]) {
    assert.throws(() => verifyLocalHello(value), /Invalid local/);
  }
});
test('local canonical JSON is deterministic, bounded and detached on decode', () => {
  assert.equal(canonicalLocalJson({ z: [true, null, '中文'], a: { d: 1, b: false } }), '{"a":{"b":false,"d":1},"z":[true,null,"中文"]}');
  const body = { version: 1, current: { active: 0 } };
  const decoded = decodeLocalJson(Buffer.from(canonicalLocalJson(body)));
  decoded.current.active = 5; assert.equal(body.current.active, 0);
  assert.throws(() => decodeLocalJson('{"a":1,"a":2}'), /Invalid local/);
  assert.throws(() => decodeLocalJson(' {"a":1}'), /Invalid local/);
  assert.throws(() => decodeLocalJson(Buffer.alloc(LOCAL_MAX_BYTES + 1)), /Invalid local/);
  assert.throws(() => decodeLocalJson('{bad'), /Invalid local/);
});
test('canonicalization rejects accessors, poisoned prototypes, cycles and resource excess', () => {
  let getterCalls = 0; const getter = { get value() { getterCalls++; return 'secret'; } };
  const arrayGetter = []; Object.defineProperty(arrayGetter, '0', { get() { getterCalls++; }, enumerable: true });
  const cycle = {}; cycle.self = cycle;
  const symbol = { [Symbol('hidden')]: 'secret' };
  const hidden = {}; Object.defineProperty(hidden, 'secret', { value: 1 });
  const customArray = []; customArray.extra = 1;
  const largeKey = { ['x'.repeat(LOCAL_MAX_BYTES + 1)]: 1 };
  for (const value of [getter, arrayGetter, cycle, symbol, hidden, customArray, largeKey, new Date(), new Map(),
    Object.create({ inherited: 1 }), JSON.parse('{"__proto__":{"secret":1}}'), { constructor: 'bad' },
    [undefined], Array(2), Infinity, NaN, BigInt(1), () => {}, 'x'.repeat(LOCAL_MAX_BYTES + 1),
    String.fromCharCode(0).repeat(4000), Array(2049).fill(1)]) assert.throws(() => canonicalLocalJson(value), /Invalid local/);
  let deep = {}; for (let i = 0; i < 14; i++) deep = { child: deep };
  assert.throws(() => canonicalLocalJson(deep), /Invalid local/); assert.equal(getterCalls, 0);
});
test('public profile digest ignores installation, private data and version; accepts v1 Buffer CA', () => {
  for (const transport of ['app-device', 'app-tls']) {
    const original = config(transport), hash = localProfileDigest(original);
    assert.match(hash, /^[a-f0-9]{64}$/);
    const changed = config(transport);
    for (const key of ['token', 'identityFile', 'knownHostsFile', 'tlsDirectory', 'deviceDirectory', 'version']) {
      Object.defineProperty(changed, key, { get() { throw new Error('DO-NOT-READ-PRIVATE'); } });
    }
    Object.defineProperty(transport === 'app-device' ? changed.pair.identity : changed.pair, 'key', { get() { throw new Error('DO-NOT-READ-PRIVATE'); } });
    assert.equal(localProfileDigest(changed), hash);
    if (transport === 'app-tls') { changed.pair.ca = original.pair.ca.toString(); assert.equal(localProfileDigest(changed), hash); }
  }
});
test('profile digest binds mode, model, transport, routes and public identity', () => {
  const hash = localProfileDigest(config());
  for (const [field, value] of [['mode', 'hai'], ['model', 'other-model'], ['target', 'other@relay.invalid'],
    ['sshPort', 2222], ['relayPort', 19083], ['localPort', 19084], ['tunnelPort', 19085]]) {
    const changed = config(); changed[field] = value; assert.notEqual(localProfileDigest(changed), hash);
  }
  for (const field of ['instance_id', 'server_name', 'server_spki_pin', 'ca']) {
    const changed = config(); changed.pair.trust[field] = field === 'server_spki_pin' ? '3'.repeat(64) : 'other-public';
    assert.notEqual(localProfileDigest(changed), hash);
  }
  for (const field of ['device_id', 'public_key']) {
    const changed = config(); changed.pair.identity[field] = field === 'device_id' ? '3'.repeat(64) : 'other-public';
    assert.notEqual(localProfileDigest(changed), hash);
  }
  assert.notEqual(localProfileDigest(config('app-tls')), hash);
  for (const field of ['server_name', 'server_pin', 'client_pin', 'ca']) {
    const original = config('app-tls'), changed = config('app-tls');
    changed.pair[field] = field.endsWith('_pin') ? '3'.repeat(64) : 'other-public';
    assert.notEqual(localProfileDigest(changed), localProfileDigest(original));
  }
});
test('identity HMAC has a fixed independently computed vector and no token on wire', () => {
  const proof = identity();
  assert.equal(proof.mac, '54fc23dbacb3af684a89bf743a21e5e073489ed78845553f27ab464f68716955');
  assert.deepEqual(verifyLocalIdentity(token, proof, verification), proof);
  assert.equal(canonicalLocalJson(proof).includes(token), false);
  assert.equal(Object.isFrozen(verifyLocalIdentity(token, proof, verification)), true);
  assert.match(localNonce(), /^[a-f0-9]{64}$/); assert.notEqual(localNonce(), localNonce());
});
test('identity verification rejects mutations, wrong keys, origins and unknown fields', () => {
  for (const field of ['protocol', 'client_nonce', 'challenge', 'instance_id', 'profile_digest', 'origin', 'mac']) {
    const proof = identity(); proof[field] = field === 'protocol' ? 2 : field === 'origin' ? 'http://127.0.0.1:19084' : 'e'.repeat(64);
    assert.throws(() => verifyLocalIdentity(token, proof, verification), /Invalid local/);
  }
  assert.throws(() => verifyLocalIdentity(token + 'wrong', identity(), verification), /Invalid local/);
  assert.throws(() => verifyLocalIdentity(token, { ...identity(), secret: 'SYNTHETIC-SECRET' }, verification), error => !error.message.includes('SYNTHETIC-SECRET'));
  for (const origin of ['http://localhost:18084', 'http://127.0.0.1:18084/', 'http://127.0.0.1:18084@evil.invalid', 'http://127.0.0.1:99999']) {
    assert.throws(() => createLocalIdentity(token, { ...expected, origin }, clientNonce, challenge), /Invalid local/);
  }
  assert.throws(() => verifyLocalIdentity(token, identity(), { ...verification, clientNonce: '0'.repeat(64) }), /Invalid local/);
  assert.throws(() => verifyLocalIdentity(token, identity(), { ...verification, profileDigest: '0'.repeat(64) }), /Invalid local/);
});
test('signed status/check requests and responses bind entire request; challenge used once', () => {
  for (const route of [LOCAL_ROUTES.status, LOCAL_ROUTES.check]) {
    const store = createLocalChallengeStore({ nonce: () => challenge });
    const proof = createLocalIdentity(token, expected, clientNonce, store.issue(clientNonce));
    const request = createLocalRequest(token, proof, route);
    const checked = verifyLocalRequest(token, request, expected, store);
    assert.equal(checked.route, route); assert.match(checked.requestHash, /^[a-f0-9]{64}$/);
    assert.throws(() => verifyLocalRequest(token, request, expected, store), /Invalid local/);
    const response = createLocalResponse(token, request, 200, { schema_version: 1, current: { active: 0 } });
    assert.deepEqual(verifyLocalResponse(token, response, request), { status: 200, body: response.body });
    for (const field of ['protocol', 'request_hash', 'status', 'body', 'mac']) {
      const altered = clone(response); altered[field] = field === 'body' ? { active: 9 } : field === 'status' ? 503 : field === 'protocol' ? 2 : '0'.repeat(64);
      assert.throws(() => verifyLocalResponse(token, altered, request), /Invalid local/);
    }
    const other = createLocalRequest(token, proof, route === LOCAL_ROUTES.status ? LOCAL_ROUTES.check : LOCAL_ROUTES.status);
    assert.throws(() => verifyLocalResponse(token, response, other), /Invalid local/);
    assert.throws(() => verifyLocalResponse(token + 'wrong', response, request), /Invalid local/);
  }
});
test('forged request or wrong context does not consume a genuine challenge', () => {
  const store = createLocalChallengeStore({ nonce: () => challenge });
  store.issue(clientNonce);
  const request = createLocalRequest(token, identity(), LOCAL_ROUTES.status);
  for (const changes of [{ method: 'GET' }, { route: LOCAL_ROUTES.check }, { body: { url: 'http://evil.invalid' } },
    { challenge: '0'.repeat(64) }, { client_nonce: '0'.repeat(64) }, { mac: '0'.repeat(64) }, { extra: true }]) {
    assert.throws(() => verifyLocalRequest(token, { ...request, ...changes }, expected, store), /Invalid local/);
    assert.equal(store.size(), 1);
  }
  for (const [field, value] of [['instance_id', '0'.repeat(64)], ['profile_digest', '0'.repeat(64)], ['origin', 'http://127.0.0.1:19084']]) {
    assert.throws(() => verifyLocalRequest(token, request, { ...expected, [field]: value }, store), /Invalid local/);
    assert.equal(store.size(), 1);
  }
  assert.throws(() => verifyLocalRequest(token + 'wrong', request, expected, store), /Invalid local/);
  verifyLocalRequest(token, request, expected, store); assert.equal(store.size(), 0);
});
test('local control has no stop, arbitrary path, method or nonempty body', () => {
  for (const route of [LOCAL_ROUTES.identity, '/healthz', '/openai/v1/responses', '/_haib/local/v1/stop', LOCAL_ROUTES.status + '?url=evil']) {
    assert.throws(() => createLocalRequest(token, identity(), route), /Invalid local/);
  }
  assert.throws(() => createLocalResponse(token, createLocalRequest(token, identity(), LOCAL_ROUTES.status), 200, { huge: 'x'.repeat(LOCAL_MAX_BYTES) }), /Invalid local/);
  const request = createLocalRequest(token, identity(), LOCAL_ROUTES.status);
  const response = createLocalResponse(token, request, 503, { state: 'not_ready' });
  assert.equal(verifyLocalResponse(token, response, request).status, 503);
  assert.throws(() => verifyLocalResponse(token, { ...response, extra: true }, request), /Invalid local/);
});
test('server-side wall and monotonic TTL needs no client clock; sleep/jumps expire', () => {
  for (const [wallJump, monoJump] of [[LOCAL_CHALLENGE_TTL_MS, 0], [0, LOCAL_CHALLENGE_TTL_MS], [-1, 1], [1, -1]]) {
    let w = 1000, m = 10;
    const store = createLocalChallengeStore({ nonce: () => challenge, wall: () => w, monotonic: () => m });
    store.issue(clientNonce); w += wallJump; m += monoJump;
    assert.equal(store.consume(clientNonce, challenge), false); assert.equal(store.size(), 0);
  }
  // Vast absolute clock offsets do not matter: only elapsed values on this server.
  let now = 9000000000000;
  const store = createLocalChallengeStore({ nonce: () => challenge, wall: () => now, monotonic: () => now });
  store.issue(clientNonce); now += LOCAL_CHALLENGE_TTL_MS - 1;
  assert.equal(store.consume(clientNonce, challenge), true);
});
test('reusing a client nonce cannot replay an earlier request with a fresh server challenge', () => {
  let count = 0;
  const store = createLocalChallengeStore({ nonce: () => (++count).toString(16).padStart(64, '0') });
  const old = createLocalRequest(token, createLocalIdentity(token, expected, clientNonce, store.issue(clientNonce)), LOCAL_ROUTES.status);
  verifyLocalRequest(token, old, expected, store);
  const fresh = createLocalRequest(token, createLocalIdentity(token, expected, clientNonce, store.issue(clientNonce)), LOCAL_ROUTES.status);
  assert.throws(() => verifyLocalRequest(token, old, expected, store), /Invalid local/);
  verifyLocalRequest(token, fresh, expected, store);
});
test('unissued or other-client challenges reject and the cache stays bounded', () => {
  let count = 0, now = 1;
  const store = createLocalChallengeStore({ nonce: () => (++count).toString(16).padStart(64, '0'), wall: () => now, monotonic: () => now });
  assert.equal(store.consume(clientNonce, challenge), false);
  const first = store.issue(clientNonce);
  assert.equal(store.consume('0'.repeat(64), first), false); assert.equal(store.size(), 1);
  for (let i = 1; i < LOCAL_MAX_CHALLENGES; i++) store.issue(clientNonce);
  assert.equal(store.size(), LOCAL_MAX_CHALLENGES); assert.throws(() => store.issue(clientNonce), /capacity/);
  now += LOCAL_CHALLENGE_TTL_MS; assert.equal(store.size(), 0); store.issue(clientNonce); store.clear(); assert.equal(store.size(), 0);
  const request = createLocalRequest(token, identity(), LOCAL_ROUTES.status);
  assert.throws(() => verifyLocalRequest(token, request, expected, store), /Invalid local/);
});
