import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { performance } from 'node:perf_hooks';

// Pure local-control protocol. HTTP routing/safe snapshot selection belongs to runtime.
export const LOCAL_PROTOCOL = 1;
export const LOCAL_PREFIX = '/_haib/local/v1/';
export const LOCAL_ROUTES = Object.freeze({ identity: LOCAL_PREFIX + 'identity', status: LOCAL_PREFIX + 'status', check: LOCAL_PREFIX + 'check' });
export const LOCAL_MAX_BYTES = 16384;
export const LOCAL_CHALLENGE_TTL_MS = 15000;
export const LOCAL_MAX_CHALLENGES = 256;
// Shared token-bucket budget for the T02 HTTP handler, not a per-tool quota.
export const LOCAL_RATE_PER_SECOND = 16;
export const LOCAL_RATE_BURST = 32;
const hex = /^[a-f0-9]{64}$/;
const invalid = () => { throw new Error('Invalid local control message'); };

// Bounded canonical JSON; reject accessors, prototypes and dangerous object keys.
export function canonicalLocalJson(value) {
  let nodes = 0;
  const seen = new Set();
  function encode(item, depth) {
    if (++nodes > 2048 || depth > 12) invalid();
    if (item === null || typeof item === 'boolean') return JSON.stringify(item);
    if (typeof item === 'number') { if (!Number.isFinite(item)) invalid(); return JSON.stringify(item); }
    if (typeof item === 'string') { if (Buffer.byteLength(item) > LOCAL_MAX_BYTES) invalid(); return JSON.stringify(item); }
    if (typeof item !== 'object' || seen.has(item)) invalid();
    seen.add(item);
    let result;
    if (Array.isArray(item)) {
      if (Object.getPrototypeOf(item) !== Array.prototype || item.length > 2048 || Object.getOwnPropertySymbols(item).length) invalid();
      const keys = Object.getOwnPropertyNames(item);
      if (keys.length !== item.length + 1) invalid();
      const parts = [];
      for (let index = 0; index < item.length; index++) {
        const descriptor = Object.getOwnPropertyDescriptor(item, String(index));
        if (!descriptor || !Object.hasOwn(descriptor, 'value')) invalid();
        parts.push(encode(descriptor.value, depth + 1));
      }
      result = '[' + parts.join(',') + ']';
    } else {
      if (Object.getPrototypeOf(item) !== Object.prototype && Object.getPrototypeOf(item) !== null) invalid();
      if (Object.getOwnPropertySymbols(item).length) invalid();
      const parts = [];
      for (const key of Object.getOwnPropertyNames(item).sort()) {
        if (Buffer.byteLength(key) > LOCAL_MAX_BYTES) invalid();
        if (['__proto__', 'prototype', 'constructor'].includes(key)) invalid();
        const descriptor = Object.getOwnPropertyDescriptor(item, key);
        if (!descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) invalid();
        parts.push(JSON.stringify(key) + ':' + encode(descriptor.value, depth + 1));
      }
      result = '{' + parts.join(',') + '}';
    }
    seen.delete(item);
    if (Buffer.byteLength(result) > LOCAL_MAX_BYTES) invalid();
    return result;
  }
  const result = encode(value, 0);
  if (Buffer.byteLength(result) > LOCAL_MAX_BYTES) invalid();
  return result;
}
export function decodeLocalJson(bytes) {
  if (typeof bytes !== 'string' && !Buffer.isBuffer(bytes)) invalid();
  if (Buffer.byteLength(bytes) > LOCAL_MAX_BYTES) invalid();
  let value;
  try { value = JSON.parse(bytes.toString()); } catch { invalid(); }
  // Require the canonical wire representation; duplicate JSON keys cannot hide data.
  if (canonicalLocalJson(value) !== bytes.toString()) invalid();
  return value;
}
function exact(value, keys) {
  canonicalLocalJson(value);
  if (!value || Array.isArray(value) || typeof value !== 'object') invalid();
  const actual = Object.keys(value).sort(), expected = [...keys].sort();
  if (actual.length !== expected.length || actual.some((key, index) => key !== expected[index])) invalid();
}
function digest(value) { return createHash('sha256').update(canonicalLocalJson(value)).digest('hex'); }
function checkHex(value) { if (typeof value !== 'string' || !hex.test(value)) invalid(); }
function text(value) { if (typeof value !== 'string' || !value || value.length > 1024 || /[\x00-\x1f\x7f]/.test(value)) invalid(); return value; }
function port(value) { if (!Number.isInteger(value) || value < 1 || value > 65535) invalid(); return value; }
function materialDigest(value) {
  if ((typeof value !== 'string' && !Buffer.isBuffer(value)) || !value.length || Buffer.byteLength(value) > 16384) invalid();
  // Both v1 Buffer and v2 PEM string. Raw public material is hashed, never displayed.
  return createHash('sha256').update(value).digest('hex');
}
function checkOrigin(value) {
  if (typeof value !== 'string' || !value.startsWith('http://127.0.0.1:')) invalid();
  const number = value.slice('http://127.0.0.1:'.length);
  if (!/^[1-9][0-9]{0,4}$/.test(number)) invalid();
  port(Number(number));
}
function context(value) {
  exact(value, ['instance_id', 'profile_digest', 'origin']);
  checkHex(value.instance_id); checkHex(value.profile_digest); checkOrigin(value.origin);
}
export const localNonce = () => randomBytes(32).toString('hex');
export function createLocalHello(clientNonce = localNonce()) {
  const hello = { protocol: LOCAL_PROTOCOL, client_nonce: clientNonce };
  verifyLocalHello(hello); return Object.freeze(hello);
}
export function verifyLocalHello(hello) {
  exact(hello, ['protocol', 'client_nonce']);
  if (hello.protocol !== LOCAL_PROTOCOL) invalid();
  checkHex(hello.client_nonce); return hello.client_nonce;
}

// Select only public identity/config data from a loaded client. No key, token or path.
export function localProfileDigest(config) {
  if (config?.role !== 'client' || !['hai', 'mock'].includes(config.mode)) invalid();
  let identity;
  if (config.transport === 'app-device') {
    const { trust, identity: device } = config.pair;
    checkHex(device.device_id); checkHex(trust.server_spki_pin);
    identity = { instance_id: text(trust.instance_id), server_name: text(trust.server_name),
      server_pin: trust.server_spki_pin, device_id: device.device_id, public_key_digest: materialDigest(device.public_key),
      ca_digest: materialDigest(trust.ca) };
  } else if (config.transport === 'app-tls') {
    const pair = config.pair;
    checkHex(pair.server_pin); checkHex(pair.client_pin);
    identity = { server_name: text(pair.server_name), server_pin: pair.server_pin, client_pin: pair.client_pin, ca_digest: materialDigest(pair.ca) };
  } else invalid();
  return digest({ schema_version: 1, transport: config.transport, mode: config.mode,
    target: text(config.target), ssh_port: port(config.sshPort), relay_port: port(config.relayPort),
    local_port: port(config.localPort), tunnel_port: port(config.tunnelPort), model: text(config.model), identity });
}
function mac(token, purpose, payload) {
  if (typeof token !== 'string' || token.length < 32 || token.length > 1024 || /[\x00- \x7f]/.test(token)) invalid();
  const key = createHmac('sha256', token).update('hai-bridge/local-control/v1/key').digest();
  return createHmac('sha256', key).update('hai-bridge/local-control/v1/' + purpose + '\n').update(canonicalLocalJson(payload)).digest('hex');
}
function signed(token, purpose, payload) {
  const result = { ...payload, mac: mac(token, purpose, payload) };
  canonicalLocalJson(result); return result;
}
function verify(token, purpose, message) {
  checkHex(message.mac);
  const { mac: received, ...payload } = message;
  if (!timingSafeEqual(Buffer.from(received, 'hex'), Buffer.from(mac(token, purpose, payload), 'hex'))) invalid();
  return payload;
}
const identityKeys = ['protocol', 'client_nonce', 'challenge', 'instance_id', 'profile_digest', 'origin'];
function identityFields(value) {
  if (value.protocol !== LOCAL_PROTOCOL) invalid();
  checkHex(value.client_nonce); checkHex(value.challenge);
  context({ instance_id: value.instance_id, profile_digest: value.profile_digest, origin: value.origin });
}
function match(value, expected) {
  context(expected);
  for (const key of ['instance_id', 'profile_digest', 'origin']) if (value[key] !== expected[key]) invalid();
}
export function createLocalIdentity(token, expected, clientNonce, challenge) {
  context(expected);
  const payload = { protocol: LOCAL_PROTOCOL, client_nonce: clientNonce, challenge, ...expected };
  identityFields(payload); return signed(token, 'identity', payload);
}
export function verifyLocalIdentity(token, proof, { clientNonce, profileDigest, origin }) {
  exact(proof, [...identityKeys, 'mac']); identityFields(proof);
  checkHex(clientNonce); checkHex(profileDigest); checkOrigin(origin);
  if (proof.client_nonce !== clientNonce || proof.profile_digest !== profileDigest || proof.origin !== origin) invalid();
  verify(token, 'identity', proof); return Object.freeze({ ...proof });
}
function requestFields(request) {
  identityFields(request);
  if (request.method !== 'POST' || ![LOCAL_ROUTES.status, LOCAL_ROUTES.check].includes(request.route)) invalid();
  exact(request.body, []); // No arbitrary URL, mutation or file access.
}
export function createLocalRequest(token, proof, route) {
  verifyLocalIdentity(token, proof, { clientNonce: proof.client_nonce, profileDigest: proof.profile_digest, origin: proof.origin });
  const { mac: ignored, ...identity } = proof;
  const request = { ...identity, method: 'POST', route, body: {} };
  requestFields(request); return signed(token, 'request', request);
}
export function verifyLocalRequest(token, request, expected, challenges) {
  exact(request, [...identityKeys, 'method', 'route', 'body', 'mac']);
  requestFields(request); match(request, expected);
  verify(token, 'request', request);
  // Only correctly authenticated, context-bound requests consume a challenge.
  if (!challenges.consume(request.client_nonce, request.challenge)) invalid();
  return Object.freeze({ route: request.route, requestHash: digest(request) });
}
export function createLocalResponse(token, request, status, body) {
  exact(request, [...identityKeys, 'method', 'route', 'body', 'mac']); requestFields(request);
  verify(token, 'request', request);
  if (!Number.isInteger(status) || status < 200 || status > 599) invalid();
  // HTTP handler must select safe snapshot fields; crypto is not log redaction.
  if (!body || typeof body !== 'object' || Array.isArray(body)) invalid();
  return signed(token, 'response', { protocol: LOCAL_PROTOCOL, request_hash: digest(request), status, body });
}
export function verifyLocalResponse(token, response, request) {
  exact(response, ['protocol', 'request_hash', 'status', 'body', 'mac']);
  if (response.protocol !== LOCAL_PROTOCOL || response.request_hash !== digest(request)
    || !Number.isInteger(response.status) || response.status < 200 || response.status > 599
    || !response.body || typeof response.body !== 'object' || Array.isArray(response.body)) invalid();
  verify(token, 'response', response);
  // Deep detached bounded JSON copy, not an alias to untrusted caller objects.
  return decodeLocalJson(canonicalLocalJson({ status: response.status, body: response.body }));
}

export function createLocalChallengeStore({ wall = Date.now, monotonic = () => performance.now(), nonce = localNonce } = {}) {
  const entries = new Map();
  function prune() {
    const w = wall(), m = monotonic();
    if (!Number.isFinite(w) || !Number.isFinite(m)) { entries.clear(); invalid(); }
    for (const [challenge, entry] of entries) {
      const dw = w - entry.wall, dm = m - entry.monotonic;
      if (dw < 0 || dm < 0 || dw >= LOCAL_CHALLENGE_TTL_MS || dm >= LOCAL_CHALLENGE_TTL_MS) entries.delete(challenge);
    }
    return { wall: w, monotonic: m };
  }
  return Object.freeze({
    issue(clientNonce) {
      checkHex(clientNonce); const now = prune();
      if (entries.size >= LOCAL_MAX_CHALLENGES) throw new Error('Local control challenge capacity reached');
      const challenge = nonce(); checkHex(challenge);
      if (entries.has(challenge)) invalid();
      entries.set(challenge, { clientNonce, ...now }); return challenge;
    },
    consume(clientNonce, challenge) {
      checkHex(clientNonce); checkHex(challenge); prune();
      const entry = entries.get(challenge);
      if (!entry || entry.clientNonce !== clientNonce) return false;
      entries.delete(challenge); return true;
    },
    size() { prune(); return entries.size; },
    clear() { entries.clear(); },
  });
}
