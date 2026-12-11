/* Road conditions: live traffic delay and road problems (accidents, closures,
   road works, flooding, jams) from the TomTom Traffic APIs when online.
   Every report is cached in this browser, so offline the app can still show
   the last known conditions, marked with their age. */
const Roads = (() => {
  const CACHE_KEY = 'hpm.roadCache';
  const MAX_AGE = 7 * 24 * 3600 * 1000;      // forget reports older than a week
  const NEAR_M = 150;                         // a report counts as "on the route" within 150 m

  // TomTom iconCategory → our category key (labels live in i18n.js as inc_<key>)
  const CAT = { 0: 'other', 1: 'accident', 2: 'fog', 3: 'danger', 4: 'rain', 5: 'ice', 6: 'jam', 7: 'lane',
                8: 'closed', 9: 'works', 10: 'wind', 11: 'flood', 14: 'broken' };
  // Problems with the road itself, shown first
  const ROAD_PROBLEM = new Set(['closed', 'works', 'flood', 'danger', 'lane', 'pothole', 'damaged']);

  /* ---------- cache ---------- */
  function readCache() {
    try {
      const c = JSON.parse(localStorage.getItem(CACHE_KEY)) || { items: [] };
      const now = Date.now();
      c.items = c.items.filter(i => now - i.seen < MAX_AGE);
      return c;
    } catch { return { items: [] }; }
  }
  function writeCache(items) {
    const c = readCache(), byId = new Map(c.items.map(i => [i.id, i]));
    for (const i of items) byId.set(i.id, i);
    const all = [...byId.values()].sort((a, b) => b.seen - a.seen).slice(0, 400);
    try { localStorage.setItem(CACHE_KEY, JSON.stringify({ ts: Date.now(), items: all })); } catch { /* storage full: keep going */ }
  }

  /* ---------- geometry ---------- */
  const rad = Math.PI / 180;
  // metres from point p to segment a-b (small distances: flat-earth is fine)
  function distToSeg(p, a, b) {
    const k = Math.cos(p[0] * rad) * 111320, kl = 110540;
    const ax = (a[1] - p[1]) * k, ay = (a[0] - p[0]) * kl, bx = (b[1] - p[1]) * k, by = (b[0] - p[0]) * kl;
    const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
    let t = L2 ? -(ax * dx + ay * dy) / L2 : 0;
    t = Math.max(0, Math.min(1, t));
    const x = ax + t * dx, y = ay + t * dy;
    return Math.sqrt(x * x + y * y);
  }
  // distance from point to route, and how far along the route (metres) it is; cum = metres at each vertex
  function onRoute(p, coords, cum) {
    let best = Infinity, at = 0;
    for (let i = 0; i < coords.length - 1; i++) {
      const d = distToSeg(p, coords[i], coords[i + 1]);
      if (d < best) { best = d; at = cum[i]; }
    }
    return { d: best, along: at };
  }
  function bboxOf(coords, padDeg = 0.01) {
    let s = 90, w = 180, n = -90, e = -180;
    for (const [la, lo] of coords) { s = Math.min(s, la); n = Math.max(n, la); w = Math.min(w, lo); e = Math.max(e, lo); }
    return [s - padDeg, w - padDeg, n + padDeg, e + padDeg];
  }
  // TomTom limits a request to 10,000 km²
  const bboxKm2 = ([s, w, n, e]) => (n - s) * 111 * (e - w) * 111 * Math.cos(((s + n) / 2) * rad);

  /* ---------- TomTom APIs ---------- */
  const FIELDS = '{incidents{type,geometry{type,coordinates},properties{id,iconCategory,magnitudeOfDelay,events{description},from,to,delay,length,lastReportTime}}}';

  async function fetchIncidents(key, bbox) {
    const [s, w, n, e] = bbox;
    if (bboxKm2(bbox) > 9500) throw new Error('area');
    if (!key && typeof Backend !== 'undefined' && Backend.traffic) {          // Python server keeps the key
      const j = await Backend.json(`roads/incidents?bbox=${bbox.map(v => v.toFixed(5)).join(',')}`);
      if (!j.live) throw new Error(j.err || 'server');
      writeCache(j.items);
      return j.items;
    }
    const url = 'https://api.tomtom.com/traffic/services/5/incidentDetails'
      + `?key=${encodeURIComponent(key)}&bbox=${w},${s},${e},${n}`
      + `&fields=${encodeURIComponent(FIELDS)}&language=en-GB&timeValidityFilter=present`;
    const r = await fetch(url);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    const now = Date.now();
    const items = (j.incidents || []).map(inc => {
      const p = inc.properties || {}, g = inc.geometry || {};
      const pts = g.type === 'Point' ? [[g.coordinates[1], g.coordinates[0]]]
        : (g.coordinates || []).map(([lo, la]) => [la, lo]);
      if (!pts.length) return null;
      // keep line geometry light for storage
      const step = Math.max(1, Math.floor(pts.length / 25));
      const slim = pts.filter((_, i) => i % step === 0 || i === pts.length - 1);
      return {
        id: String(p.id || `${pts[0][0].toFixed(5)},${pts[0][1].toFixed(5)},${p.iconCategory}`),
        cat: CAT[p.iconCategory] || 'other',
        mag: p.magnitudeOfDelay ?? 0,
        desc: (p.events && p.events[0] && p.events[0].description) || '',
        from: p.from || '', to: p.to || '',
        delay: p.delay || 0, length: p.length || 0,
        reported: p.lastReportTime ? Date.parse(p.lastReportTime) : now,
        seen: now, pts: slim,
      };
    }).filter(Boolean);
    writeCache(items);
    return items;
  }

  // Live travel time with traffic, for car or motorcycle
  async function fetchTrafficTime(key, from, to, profile) {
    if (!key && typeof Backend !== 'undefined' && Backend.traffic)
      return Backend.json(`roads/traffic-time?from=${from.lat},${from.lon}&to=${to.lat},${to.lon}&profile=${profile === 'moto' ? 'moto' : 'car'}`);
    const mode = profile === 'moto' ? 'motorcycle' : 'car';
    const url = `https://api.tomtom.com/routing/1/calculateRoute/${from.lat},${from.lon}:${to.lat},${to.lon}/json`
      + `?key=${encodeURIComponent(key)}&traffic=true&travelMode=${mode}&routeType=fastest`;
    const r = await fetch(url);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const s = (await r.json()).routes[0].summary;
    return { total: s.travelTimeInSeconds, delay: s.trafficDelayInSeconds || 0, length: s.lengthInMeters };
  }

  /* ---------- public ---------- */
  // Reports on (or within 150 m of) a route, in driving order, road problems flagged
  function alongRoute(items, coords) {
    const out = [], cum = [0];
    for (let i = 1; i < coords.length; i++) cum.push(cum[i - 1] + Offline.hav(coords[i - 1][0], coords[i - 1][1], coords[i][0], coords[i][1]));
    const [s, w, n, e] = bboxOf(coords, 0.003);
    for (const it of items) {
      if (!it.pts.some(([la, lo]) => la >= s && la <= n && lo >= w && lo <= e)) continue;   // quick reject
      let best = { d: Infinity, along: 0 };
      for (const p of it.pts) { const r = onRoute(p, coords, cum); if (r.d < best.d) best = r; }
      if (best.d <= NEAR_M) out.push({ ...it, along: best.along, roadProblem: ROAD_PROBLEM.has(it.cat) });
    }
    return out.sort((a, b) => a.along - b.along);
  }
  function cached() { return readCache(); }

  return { fetchIncidents, fetchTrafficTime, alongRoute, cached, bboxOf, bboxKm2, ROAD_PROBLEM };
})();
