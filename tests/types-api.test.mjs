// Shared type-sequence list: public read and suggest, owner-only review. Run: node --test tests/types-api.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequest as pub } from '../functions/api/types.js';
import { onRequest as admin } from '../functions/api/admin/types.js';
import { makeKeys, AUD } from '../explorer/tests/keys.mjs';

const kv = () => { const m = new Map(); return { get: async (k, o) => { const v = m.get(k); if (v == null) return null; return (o === 'json' || o?.type === 'json') ? JSON.parse(v) : v; }, put: async (k, v) => { m.set(k, v); }, m }; };
const ORIGIN = 'https://mycoview.com';
const req = (path, { method = 'GET', body, headers = {} } = {}) => new Request(ORIGIN + path, { method, body: body && JSON.stringify(body), headers: { ...(body ? { 'content-type': 'application/json', Origin: ORIGIN } : {}), ...headers } });
const good = { id: 'MK123456.1', kind: 'epitype', taxon: 'Boletus variipes', ref: 'Smith (2020) Mycologia 112: 1–20', specimen: 'MICH 10063' };

test('public: read, suggest, validate, rate limit', async () => {
  const env = { SITE: kv() };
  let r = await pub({ request: req('/api/types'), env }); assert.equal(r.status, 200); assert.deepEqual((await r.json()).types, {});
  r = await pub({ request: req('/api/types', { method: 'POST', body: good }), env }); assert.equal(r.status, 200);
  const pending = JSON.parse(env.SITE.m.get('types:pending')); assert.equal(pending.length, 1); assert.equal(pending[0].id, 'MK123456');
  r = await pub({ request: req('/api/types', { method: 'POST', body: good }), env }); assert.equal((await r.json()).duplicate, true);
  r = await pub({ request: req('/api/types', { method: 'POST', body: { ...good, ref: '' } }), env }); assert.equal(r.status, 400);
  r = await pub({ request: req('/api/types', { method: 'POST', body: { ...good, kind: 'cotype' } }), env }); assert.equal(r.status, 400);
  r = await pub({ request: req('/api/types', { method: 'POST', body: { ...good, id: 'not an id' } }), env }); assert.equal(r.status, 400);
  r = await pub({ request: req('/api/types', { method: 'POST', body: { ...good, id: 'iNat 194400295', taxon: 'Pleurotus <b>x</b>' } }), env }); assert.equal(r.status, 400, 'HTML in a name is refused');
  r = await pub({ request: new Request(ORIGIN + '/api/types', { method: 'POST', body: JSON.stringify(good), headers: { 'content-type': 'application/json', Origin: 'https://evil.example' } }), env }); assert.equal(r.status, 403);
  for (let i = 0; i < 12; i++) r = await pub({ request: req('/api/types', { method: 'POST', body: { ...good, ref: `Paper number ${i}` } }), env });
  assert.equal(r.status, 429, 'rate limited after 10 an hour');
  assert.equal(JSON.parse(env.SITE.m.get('types:approved') || '{}').MK123456, undefined, 'suggestions never reach the list directly');
});

test('admin: owner only; approve, edit, reject, remove', async () => {
  const keys = await makeKeys();
  const env = { SITE: kv(), OWNER_EMAIL: 'owner@example.com', ACCESS_AUD: AUD, ALLOW_TEST_KEYS: '1', ACCESS_TEST_JWKS: keys.jwks };
  await pub({ request: req('/api/types', { method: 'POST', body: good }), env });
  await pub({ request: req('/api/types', { method: 'POST', body: { ...good, id: 'iNat 194400295', taxon: 'Pleurotus pulmonarius', kind: 'neotype' } }), env });
  const as = (tok, o) => req('/api/admin/types', { ...o, headers: tok ? { 'Cf-Access-Jwt-Assertion': tok } : {} });
  assert.equal((await admin({ request: as(null), env })).status, 403);
  assert.equal((await admin({ request: as(keys.sign('someone@example.com')), env })).status, 403);
  assert.equal((await admin({ request: as(keys.forge('owner@example.com')), env })).status, 403);
  const tok = keys.sign('owner@example.com');
  let j = await (await admin({ request: as(tok), env })).json(); assert.equal(j.pending.length, 2);
  const [inat, mk] = j.pending;
  j = await (await admin({ request: as(tok, { method: 'POST', body: { action: 'save', sid: mk.sid, entry: { ...mk, note: 'edited' } } }), env })).json();
  assert.equal(j.types.MK123456.note, 'edited'); assert.equal(j.pending.length, 1);
  j = await (await admin({ request: as(tok, { method: 'POST', body: { action: 'reject', sid: inat.sid } }), env })).json(); assert.equal(j.pending.length, 0);
  let r = await pub({ request: req('/api/types'), env }); assert.ok((await r.json()).types.MK123456, 'approved entry is public');
  j = await (await admin({ request: as(tok, { method: 'POST', body: { action: 'remove', id: 'MK123456' } }), env })).json(); assert.deepEqual(j.types, {});
  r = await admin({ request: new Request(ORIGIN + '/api/admin/types', { method: 'POST', body: JSON.stringify({ action: 'remove', id: 'X' }), headers: { 'content-type': 'application/json', Origin: 'https://evil.example', 'Cf-Access-Jwt-Assertion': tok } }), env });
  assert.equal(r.status, 403, 'cross-site save refused');
});
