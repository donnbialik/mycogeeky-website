# Shared list of type sequences

Type sequences that GenBank does not label as type, each backed by the publication that designates the type. Check the
designation wording before adding one: AY450349 (TENN 50539) was once listed as the neotype of *Pleurotus pulmonarius*, but
Petersen & Hughes (1993, Sydowia 45: 147) designated it a "representative specimen" and say it "cannot serve as a neotype",
so it was removed (December 2026 audit). If it is on the shared list at /admin/types/, remove it there too. The ITS Bin Comparator marks these as type material wherever they appear:
a GenBank fetch, pasted FASTA, **Find type sequences** and **Genus type coverage**.

* **Built-in entries:** `CURATED_TYPES` in `public/investigate/its-bin-comparator/index.html`. They always apply, even
  offline. Changing them needs a new build.
* **Shared list:** stored in Workers KV (binding `SITE`, key `types:approved`). Served at `GET /api/types` and added on
  top of the built-in entries when the comparator loads.
* **Suggestions:** **Mark as type** on a row of the comparator, with "Suggest for MycoView's shared list" ticked, sends
  `POST /api/types`. A source (paper or other documentation) is required. Suggestions wait in `types:pending` (at most
  300), and one address can send at most 10 an hour. Nothing reaches the list until the owner approves it.
* **Review:** `/admin/types/` (owner only). **Approve**, **Edit, then approve**, or **Reject** suggestions; add, edit or
  remove entries directly.
* **Your own marks:** a visitor's **Mark as type** is also remembered in their browser (`localStorage`, key
  `itsbin.myTypes`), whether or not they suggest it.

Ids are a GenBank/ENA/DDBJ accession without its version (`AY450349`) or an iNaturalist observation
(`iNat 194400295`). Shared code: `src/lib/type-list.js`. API: `functions/api/types.js`,
`functions/api/admin/types.js`. Tests: `node --test tests/types-api.test.mjs`.

## Setup

None beyond the featured-observation setup in `FEATURED-OBSERVATION.md`. This uses the same `SITE` KV binding, the
same Cloudflare Access application (it covers `/admin/*` and `/api/admin/*`) and the same `OWNER_EMAIL`. Without `SITE`,
the comparator uses only the built-in entries and suggestions are refused.

## Reference strength

The comparator's **Reference** column grades how much weight a sequence can bear as a reference for its name. Two things
decide it:

1. What ties it to the name: verified type material (NCBI tag, herbarium type match, or this list), then unconfirmed
   type claims and vouchered specimens, then nothing.
2. Whether the full ITS was read cleanly (5.8S found, ITS1 and ITS2 complete, few Ns and ambiguities, not short, read
   depth not low where recorded).

| | Clean read | Flawed read |
|---|---|---|
| Verified type | Strong | Good |
| Unconfirmed type, or voucher | Good | Fair |
| Nothing | Fair | Weak |

No 5.8S found, or an environmental sample, is always Weak. Length and sequencing technology are deliberately not
counted: they reflect the primers and platform used, not the care taken.
