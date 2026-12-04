/* FHX geo: polygon geometry in WGS84 lon/lat.
   A "shape" is { rings: [[[lng,lat],...], ...] } evaluated with the even-odd rule, so multipart
   polygons and holes work without depending on ring orientation. Area uses a local equal-area
   approximation per shape (adequate for properties up to tens of km; error < ~0.5%). */
(function (root) {
  const FHX = (root.FHX = root.FHX || {});
  const G = (FHX.geo = {});
  const KM_PER_DEG_LAT = 110.574;
  const kmPerDegLng = (lat) => 111.320 * Math.cos((lat * Math.PI) / 180);

  G.bbox = function (shape) {
    let s = Infinity, w = Infinity, n = -Infinity, e = -Infinity;
    for (const ring of shape.rings) for (const [x, y] of ring) { if (y < s) s = y; if (y > n) n = y; if (x < w) w = x; if (x > e) e = x; }
    return { s, w, n, e };
  };
  G.bboxIntersects = (a, b) => !(a.e < b.w || b.e < a.w || a.n < b.s || b.n < a.s);
  G.inBbox = (b, lng, lat) => lng >= b.w && lng <= b.e && lat >= b.s && lat <= b.n;

  // Even-odd point in polygon over all rings.
  G.contains = function (shape, lng, lat, bb) {
    const b = bb || shape._bb || (shape._bb = G.bbox(shape));
    if (!G.inBbox(b, lng, lat)) return false;
    let inside = false;
    for (const ring of shape.rings) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
        if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
      }
    }
    return inside;
  };

  // Net area in km² by the even-odd rule: |sum of signed ring areas| is wrong for mixed orientations,
  // so we classify each ring as hole or shell by nesting depth (odd depth => hole).
  G.ringSignedArea = function (ring, lat0) {
    const kx = kmPerDegLng(lat0), ky = KM_PER_DEG_LAT; let a = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += (ring[j][0] * kx) * (ring[i][1] * ky) - (ring[i][0] * kx) * (ring[j][1] * ky);
    return a / 2;
  };
  G.areaKm2 = function (shape) {
    const b = shape._bb || (shape._bb = G.bbox(shape)); const lat0 = (b.s + b.n) / 2;
    let total = 0;
    const subs = shape.rings.map((r) => { const s = { rings: [r] }; s._bb = G.bbox(s); return s; });
    shape.rings.forEach((ring, i) => {
      if (ring.length < 3) return;
      const a = Math.abs(G.ringSignedArea(ring, lat0));
      const [x, y] = ring[0];
      let depth = 0;
      subs.forEach((other, j) => { if (j !== i && other.rings[0].length >= 3 && G.contains(other, x, y, other._bb)) depth++; });
      total += depth % 2 ? -a : a;
    });
    return Math.max(0, total);
  };

  // Representative point guaranteed inside the shape (scanline midpoint of the widest interior run).
  G.interiorPoint = function (shape) {
    const b = shape._bb || (shape._bb = G.bbox(shape));
    let best = null;
    for (let k = 1; k <= 9; k++) {
      const lat = b.s + ((b.n - b.s) * k) / 10, xs = [];
      for (const ring of shape.rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i], [xj, yj] = ring[j];
        if ((yi > lat) !== (yj > lat)) xs.push(((xj - xi) * (lat - yi)) / (yj - yi) + xi);
      }
      xs.sort((p, q) => p - q);
      for (let i = 0; i + 1 < xs.length; i += 2) { const w = xs[i + 1] - xs[i]; if (!best || w > best.w) best = { w, lng: (xs[i] + xs[i + 1]) / 2, lat }; }
    }
    return best ? { lat: best.lat, lng: best.lng } : { lat: (b.s + b.n) / 2, lng: (b.w + b.e) / 2 };
  };

  // ---- multipart "parcels": a property is { parts: [shape, ...] } (parts may touch or overlap).
  // Containment = inside ANY part (overlaps are not treated as holes). Area = sum of part areas
  // (overlap between parcels, rare in PAD-US Fee data, would be double counted; flagged in export).
  G.partsBbox = (parts) => parts.reduce((b, p) => { const x = p._bb || (p._bb = G.bbox(p)); return { s: Math.min(b.s, x.s), w: Math.min(b.w, x.w), n: Math.max(b.n, x.n), e: Math.max(b.e, x.e) }; }, { s: Infinity, w: Infinity, n: -Infinity, e: -Infinity });
  G.partsContains = (parts, lng, lat) => parts.some((p) => G.contains(p, lng, lat));
  G.partsArea = (parts) => parts.reduce((a, p) => a + G.areaKm2(p), 0);
  G.partsDistanceKm = (parts, lng, lat) => Math.min(...parts.map((p) => G.distanceKm(p, lng, lat)));

  // Systematic (grid) sample with a seeded random offset over a multipart property. Targets n points
  // inside; refines spacing for thin or fragmented shapes. Returns [{lng,lat}] (equal-area weights).
  G.systematicSample = function (shapeOrParts, nTarget, seed) {
    const parts = Array.isArray(shapeOrParts) ? shapeOrParts : [shapeOrParts];
    const b = G.partsBbox(parts);
    const area = G.partsArea(parts); if (!(area > 0)) return [];
    const rand = FHX.rng(seed ?? 1);
    const lat0 = (b.s + b.n) / 2, kx = kmPerDegLng(lat0), ky = KM_PER_DEG_LAT;
    let spacing = Math.sqrt(area / nTarget); // km
    let pts = [];
    for (let tries = 0; tries < 6; tries++) {
      pts = [];
      const dx = spacing / kx, dy = spacing / ky, ox = rand() * dx, oy = rand() * dy;
      for (let lat = b.s + oy; lat <= b.n; lat += dy) for (let lng = b.w + ox; lng <= b.e; lng += dx) if (G.partsContains(parts, lng, lat)) pts.push({ lng: +lng.toFixed(6), lat: +lat.toFixed(6) });
      if (pts.length >= Math.min(nTarget * 0.6, 20) || spacing < 0.03) break;
      spacing /= 1.6;
    }
    if (pts.length > nTarget * 1.5) { // thin uniformly by a seeded shuffle
      for (let i = pts.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [pts[i], pts[j]] = [pts[j], pts[i]]; }
      pts = pts.slice(0, Math.round(nTarget * 1.2));
    }
    return pts;
  };

  // Distance (km) from a point to the shape boundary; 0 if inside.
  G.distanceKm = function (shape, lng, lat) {
    if (G.contains(shape, lng, lat)) return 0;
    const kx = kmPerDegLng(lat), ky = KM_PER_DEG_LAT; let best = Infinity;
    for (const ring of shape.rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const ax = (ring[j][0] - lng) * kx, ay = (ring[j][1] - lat) * ky, bx = (ring[i][0] - lng) * kx, by = (ring[i][1] - lat) * ky;
      const vx = bx - ax, vy = by - ay, L = vx * vx + vy * vy;
      let t = L ? -(ax * vx + ay * vy) / L : 0; t = Math.max(0, Math.min(1, t));
      const d = Math.hypot(ax + t * vx, ay + t * vy); if (d < best) best = d;
    }
    return best;
  };

  G.merge = (shapes) => ({ rings: shapes.flatMap((s) => s.rings) });

  // ArcGIS JSON polygon -> shape (rings already lon/lat when outSR=4326).
  G.fromEsri = (geom) => (geom && Array.isArray(geom.rings) ? { rings: geom.rings.filter((r) => r.length >= 4) } : null);
  G.toEsri = (shape) => ({ rings: shape.rings, spatialReference: { wkid: 4326 } });

  // OpenStreetMap (Overpass `out geom`) -> shape. Closed ways become a ring. Multipolygon relations are
  // assembled by stitching member way segments end-to-end (outer and inner both become rings; even-odd
  // handles holes). Returns { shape, issues[] } — unclosed rings are reported, not silently invented.
  G.fromOverpass = function (el) {
    const issues = [];
    const toPts = (geom) => (geom || []).map((p) => [p.lon, p.lat]);
    if (el.type === 'way') {
      const pts = toPts(el.geometry);
      if (pts.length < 4) return { shape: null, issues: ['too few nodes'] };
      const a = pts[0], z = pts[pts.length - 1];
      if (a[0] !== z[0] || a[1] !== z[1]) return { shape: null, issues: ['way not closed (line, not area)'] };
      return { shape: { rings: [pts] }, issues };
    }
    if (el.type === 'relation') {
      const segs = (el.members || []).filter((m) => m.type === 'way' && (m.role === 'outer' || m.role === 'inner' || m.role === '') && m.geometry?.length >= 2).map((m) => toPts(m.geometry));
      const rings = [];
      const key = (p) => p[0].toFixed(7) + ',' + p[1].toFixed(7);
      const pool = segs.slice();
      while (pool.length) {
        let ring = pool.shift().slice();
        let guard = 0;
        while (key(ring[0]) !== key(ring[ring.length - 1]) && guard++ < 10000) {
          const end = key(ring[ring.length - 1]);
          const idx = pool.findIndex((s) => key(s[0]) === end || key(s[s.length - 1]) === end);
          if (idx < 0) break;
          let s = pool.splice(idx, 1)[0];
          if (key(s[0]) !== end) s = s.slice().reverse();
          ring = ring.concat(s.slice(1));
        }
        if (key(ring[0]) === key(ring[ring.length - 1]) && ring.length >= 4) rings.push(ring);
        else issues.push('unclosed member ring dropped (' + ring.length + ' nodes)');
      }
      return { shape: rings.length ? { rings } : null, issues };
    }
    return { shape: null, issues: ['node: point-only feature'] };
  };
})(typeof window !== 'undefined' ? window : globalThis);
