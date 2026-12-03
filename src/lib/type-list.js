// MycoView's shared list of type sequences that GenBank does not label as type.
// Stored in Workers KV (binding SITE). Read by the ITS Bin Comparator; suggestions come from its "Mark as type";
// the owner approves them at /admin/types/. Shared by the Pages Functions and the admin page.

export const TYPES_KEY = 'types:approved';      // { [id]: entry }
export const PENDING_KEY = 'types:pending';     // [ suggestion ], newest first
export const MAX_PENDING = 300;
export const KINDS = ['holotype', 'isotype', 'neotype', 'isoneotype', 'epitype', 'isoepitype', 'lectotype', 'paratype', 'ex-type'];

// An id is a GenBank/ENA/DDBJ accession without its version (AY450349) or an iNaturalist observation ("iNat 194400295").
export function normalizeId(raw) {
  const t = String(raw || '').trim();
  let m = t.match(/^(?:https?:\/\/(?:www\.)?inaturalist\.org\/observations\/|inat\s*#?\s*)(\d{3,12})\/?$/i);
  if (m) return `iNat ${m[1]}`;
  m = t.toUpperCase().match(/^([A-Z]{1,6}_?\d{5,9})(\.\d{1,2})?$/);
  return m ? m[1] : null;
}

const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

// Returns { entry } or { error }. `ref` (the publication or other source) is required: the list only holds documented types.
export function normalizeEntry(body) {
  if (!body || typeof body !== 'object') return { error: 'Expected an object.' };
  const id = normalizeId(body.id ?? body.acc);
  if (!id) return { error: 'Give a GenBank accession (e.g. AY450349) or an iNaturalist observation (e.g. iNat 194400295).' };
  const kind = clean(body.kind, 20).toLowerCase();
  if (!KINDS.includes(kind)) return { error: `Kind must be one of: ${KINDS.join(', ')}.` };
  const taxon = clean(body.taxon, 120);
  if (/[<>]/.test(String(body.taxon)) || !/^[A-Z][a-z-]+( [A-Za-z0-9.'‘’"“”×-]+){0,6}$/.test(taxon)) return { error: 'Give the name the type belongs to, e.g. Pleurotus pulmonarius.' };
  const ref = clean(body.ref, 300);
  if (ref.length < 6) return { error: 'Give the source: the paper (authors, year, journal) or where the type designation is documented.' };
  const entry = { id, kind, taxon, ref, specimen: clean(body.specimen, 160), note: clean(body.note, 600) };
  return { entry };
}
