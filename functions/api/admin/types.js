// Admin: review suggested type sequences and edit the shared list. Owner only (same model as admin/feature.js):
// Cloudflare Access covers /api/admin/*, identity comes only from a verified Access JWT matching OWNER_EMAIL, fails closed.
import { verifyAccessJwt } from '../../../explorer/server/api.js';
import { TYPES_KEY, PENDING_KEY, normalizeEntry, normalizeId } from '../../../src/lib/type-list.js';

const HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow', 'x-content-type-options': 'nosniff' };
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: HEADERS });

async function owner(request, env) {
  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token) return null;
  let email;
  try { email = await verifyAccessJwt(token, env); } catch { return null; }
  return env.OWNER_EMAIL && email === String(env.OWNER_EMAIL).trim().toLowerCase() ? email : null;
}

export async function onRequest({ request, env }) {
  if (!env.SITE) return json({ error: 'Storage is not set up yet: add a Workers KV binding named SITE to the Pages project.' }, 503);
  const who = await owner(request, env);
  if (!who) return json({ error: 'Only the site owner can use this page. Sign in through Cloudflare Access with the owner e-mail.' }, 403);
  const load = async () => [(await env.SITE.get(TYPES_KEY, { type: 'json' })) || {}, (await env.SITE.get(PENDING_KEY, { type: 'json' })) || []];

  if (request.method === 'GET') { const [types, pending] = await load(); return json({ types, pending, email: who }); }
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  if (request.headers.get('Origin') !== new URL(request.url).origin) return json({ error: 'Saves must come from this site.' }, 403);
  if (!(request.headers.get('content-type') || '').includes('application/json')) return json({ error: 'Expected JSON.' }, 415);
  let body;
  try { body = await request.json(); } catch { return json({ error: 'Could not read the request.' }, 400); }
  const [types, pending] = await load();
  const now = new Date().toISOString();

  if (body.action === 'save') {               // add or edit an entry; approving a suggestion is a save with its sid
    const { entry, error } = normalizeEntry(body.entry);
    if (error) return json({ error }, 400);
    types[entry.id] = { ...entry, addedAt: types[entry.id]?.addedAt || now, updatedAt: now, by: who };
    const rest = body.sid ? pending.filter((p) => p.sid !== body.sid) : pending;
    await env.SITE.put(TYPES_KEY, JSON.stringify(types));
    if (rest.length !== pending.length) await env.SITE.put(PENDING_KEY, JSON.stringify(rest));
    return json({ types, pending: rest });
  }
  if (body.action === 'reject') {
    const rest = pending.filter((p) => p.sid !== body.sid);
    await env.SITE.put(PENDING_KEY, JSON.stringify(rest));
    return json({ types, pending: rest });
  }
  if (body.action === 'remove') {
    const id = normalizeId(body.id);
    if (!id || !types[id]) return json({ error: 'No such entry.' }, 404);
    delete types[id];
    await env.SITE.put(TYPES_KEY, JSON.stringify(types));
    return json({ types, pending });
  }
  return json({ error: 'Unknown action.' }, 400);
}
