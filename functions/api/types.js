// Public: the shared list of type sequences GenBank does not label (GET), and suggestions for it (POST).
// Suggestions only go into a pending queue; nothing reaches the list until the owner approves it at /admin/types/.
import { TYPES_KEY, PENDING_KEY, MAX_PENDING, normalizeEntry } from '../../src/lib/type-list.js';

const HEADERS = { 'content-type': 'application/json; charset=utf-8', 'x-content-type-options': 'nosniff' };
const json = (obj, status = 200, extra = {}) => new Response(JSON.stringify(obj), { status, headers: { ...HEADERS, ...extra } });

export async function onRequest({ request, env }) {
  if (request.method === 'GET') {
    const types = env.SITE ? (await env.SITE.get(TYPES_KEY, { type: 'json', cacheTtl: 60 })) || {} : {};
    return json({ types }, 200, { 'cache-control': 'public, max-age=120' });
  }
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  if (!env.SITE) return json({ error: 'Suggestions are not switched on yet.' }, 503);
  if (request.headers.get('Origin') !== new URL(request.url).origin) return json({ error: 'Suggestions must come from this site.' }, 403);
  if (!(request.headers.get('content-type') || '').includes('application/json')) return json({ error: 'Expected JSON.' }, 415);
  const text = await request.text();
  if (text.length > 4000) return json({ error: 'That suggestion is too long.' }, 413);

  // At most 10 suggestions an hour from one address.
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const rlKey = `types:rl:${ip}`;
  const used = Number(await env.SITE.get(rlKey)) || 0;
  if (used >= 10) return json({ error: 'Too many suggestions in the last hour. Please try again later.' }, 429);

  let body;
  try { body = JSON.parse(text); } catch { return json({ error: 'Could not read the suggestion.' }, 400); }
  const { entry, error } = normalizeEntry(body);
  if (error) return json({ error }, 400);

  const pending = (await env.SITE.get(PENDING_KEY, { type: 'json' })) || [];
  if (pending.some((p) => p.id === entry.id && p.kind === entry.kind && p.ref === entry.ref)) return json({ ok: true, duplicate: true });
  if (pending.length >= MAX_PENDING) return json({ error: 'The review queue is full. Please try again in a few days.' }, 503);
  pending.unshift({ ...entry, suggestedAt: new Date().toISOString(), sid: crypto.randomUUID() });
  await env.SITE.put(PENDING_KEY, JSON.stringify(pending));
  await env.SITE.put(rlKey, String(used + 1), { expirationTtl: 3600 });
  return json({ ok: true });
}
