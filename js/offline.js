/* Offline engine: download a city road network from OpenStreetMap (Overpass API),
   store it in IndexedDB, and route on it in the browser with A*. */
const Offline = (() => {
  // bbox = [south, west, north, east]
  const REGIONS = [
    { id: 'isb', en: 'Islamabad & Rawalpindi', ur: 'اسلام آباد و راولپنڈی', bbox: [33.52, 72.92, 33.76, 73.18] },
    { id: 'lhr', en: 'Lahore (central)',        ur: 'لاہور (مرکزی)',          bbox: [31.42, 74.22, 31.62, 74.44] },
    { id: 'khi', en: 'Karachi (central)',       ur: 'کراچی (مرکزی)',          bbox: [24.82, 66.97, 24.97, 67.15] },
    { id: 'pew', en: 'Peshawar',                ur: 'پشاور',                  bbox: [33.95, 71.45, 34.06, 71.62] },
    { id: 'mux', en: 'Multan',                  ur: 'ملتان',                  bbox: [30.14, 71.40, 30.25, 71.55] },
    { id: 'fsd', en: 'Faisalabad',              ur: 'فیصل آباد',              bbox: [31.36, 73.01, 31.47, 73.15] },
    { id: 'qta', en: 'Quetta',                  ur: 'کوئٹہ',                  bbox: [30.14, 66.95, 30.25, 67.06] },
  ];

  const HW = ['motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link',
              'tertiary', 'tertiary_link', 'unclassified', 'residential', 'living_street', 'pedestrian', 'service'];
  // km/h per highway class. 0 = not allowed. Motorcycles are not allowed on Pakistan's motorways.
  const SPEED = {
    car:  [100, 60, 80, 50, 60, 40, 50, 40, 40, 30, 30, 25, 10, 0, 15],
    moto: [  0,  0, 70, 45, 55, 40, 45, 35, 38, 30, 30, 25, 12, 0, 15],
    foot: [  0,  0,  5,  5,  5,  5,  5,  5,  5,  5,  5,  5,  5, 5,  5],
  };
  const MAXSPEED = { car: 100, moto: 70, foot: 5 };

  const MAIN = 'motorway|motorway_link|trunk|trunk_link|primary|primary_link|secondary|secondary_link|tertiary|tertiary_link|unclassified';
  const ALL = MAIN + '|residential|living_street|pedestrian';
  // Public Overpass servers, tried in order when one is busy
  const OVERPASS = ['https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];

  /* ---------- IndexedDB ---------- */
  let dbp = null;
  function db() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open('hpm-offline', 1);
      r.onupgradeneeded = () => {
        r.result.createObjectStore('meta', { keyPath: 'id' });
        r.result.createObjectStore('data', { keyPath: 'id' });
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    return dbp;
  }
  async function tx(store, mode, fn) {
    const d = await db();
    return new Promise((res, rej) => {
      const t = d.transaction(store, mode);
      const s = t.objectStore(store);
      const req = fn(s);
      t.oncomplete = () => res(req && req.result);
      t.onerror = () => rej(t.error);
    });
  }
  const listMeta = () => tx('meta', 'readonly', s => s.getAll());
  const getData = id => tx('data', 'readonly', s => s.get(id));
  async function remove(id) {
    await tx('meta', 'readwrite', s => s.delete(id));
    await tx('data', 'readwrite', s => s.delete(id));
    graphs.delete(id);
  }
  async function clearAll() {
    graphs.clear();
    await tx('meta', 'readwrite', s => s.clear());
    await tx('data', 'readwrite', s => s.clear());
  }

  /* ---------- geometry ---------- */
  const R = 6371000, rad = Math.PI / 180;
  function hav(lat1, lon1, lat2, lon2) {
    const dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
  }
  function bearing(lat1, lon1, lat2, lon2) {
    const y = Math.sin((lon2 - lon1) * rad) * Math.cos(lat2 * rad);
    const x = Math.cos(lat1 * rad) * Math.sin(lat2 * rad) - Math.sin(lat1 * rad) * Math.cos(lat2 * rad) * Math.cos((lon2 - lon1) * rad);
    return (Math.atan2(y, x) / rad + 360) % 360;
  }

  /* ---------- download ---------- */
  async function overpass(q) {
    let last;
    for (let round = 0; round < 2; round++) {
      if (round) await new Promise(r => setTimeout(r, 5000));   // busy servers often recover within seconds
      for (const url of OVERPASS) {
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 150000);   // a busy server must not hang the download
        try {
          const r = await fetch(url, {
            signal: ctl.signal,
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: 'data=' + encodeURIComponent(q),
          });
          if (!r.ok) throw new Error(r.status === 429 ? 'map data server busy (429)' : 'map data server error ' + r.status);
          const text = await r.text();
          let json;
          try { json = JSON.parse(text); } catch { throw new Error('map data server returned an error page'); }
          if (json.remark && /error|timed out/i.test(json.remark) && !json.elements.length) throw new Error(json.remark.slice(0, 80));
          return { json, bytes: text.length };
        } catch (e) {
          last = e.name === 'AbortError' ? new Error('map data server timed out') : e;
        } finally {
          clearTimeout(timer);
        }
      }
    }
    throw new Error((last && last.message ? last.message : 'network error') + '. Try again in a minute.');
  }


  async function download(regionId, detail, onStep) {
    const reg = REGIONS.find(r => r.id === regionId);
    const bb = reg.bbox.join(',');
    const re = detail === 'all' ? ALL : MAIN;

    // Download in tiles: small queries survive busy public servers far better than one big one
    const n = detail === 'all' ? 3 : 2;
    const [s0, w0, n0, e0] = reg.bbox, dLat = (n0 - s0) / n, dLon = (e0 - w0) / n;
    const nodePos = new Map(), wayById = new Map();
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      onStep('roads', i * n + j + 1, n * n);
      const tb = [s0 + i * dLat, w0 + j * dLon, s0 + (i + 1) * dLat, w0 + (j + 1) * dLon].map(x => x.toFixed(5)).join(',');
      const part = await overpass(`[out:json][timeout:120];way["highway"~"^(${re})$"](${tb});out body;>;out skel qt;`);
      for (const e of part.json.elements) {
        if (e.type === 'node') nodePos.set(e.id, e);
        else if (e.type === 'way') wayById.set(e.id, e);
      }
    }
    onStep('places');
    const places = await overpass(`[out:json][timeout:90];(
      node["name"]["amenity"~"^(hospital|university|college|bus_station|marketplace|police|fuel|place_of_worship)$"](${bb});
      node["name"]["tourism"~"^(attraction|museum|hotel)$"](${bb});
      node["name"]["place"~"^(suburb|neighbourhood|quarter|village|town|city)$"](${bb});
      node["name"]["railway"="station"](${bb});
      node["name"]["aeroway"="aerodrome"](${bb});
    );out body;`);
    onStep('process');

    const idx = new Map();
    const coordList = [];
    const ways = [];
    for (const e of wayById.values()) {
      if (!e.nodes || e.nodes.length < 2) continue;
      const tg = e.tags || {};
      const h = HW.indexOf(tg.highway);
      if (h < 0) continue;
      const refs = [];
      for (const id of e.nodes) {
        const n = nodePos.get(id);
        if (!n) continue;
        let i = idx.get(id);
        if (i === undefined) { i = coordList.length / 2; idx.set(id, i); coordList.push(n.lat, n.lon); }
        refs.push(i);
      }
      if (refs.length < 2) continue;
      let o = 0;
      if (tg.oneway === 'yes' || tg.oneway === '1' || tg.oneway === 'true') o = 1;
      else if (tg.oneway === '-1') o = -1;
      else if (tg.oneway !== 'no' && (h === 0 || h === 1 || tg.junction === 'roundabout' || tg.junction === 'circular')) o = 1;
      ways.push({ h, o, n: tg.name || tg['name:en'] || '', u: tg['name:ur'] || '', r: Int32Array.from(refs) });
    }
    const placeList = places.json.elements
      .filter(e => e.type === 'node' && e.tags && e.tags.name)
      .map(e => ({ n: e.tags['name:en'] || e.tags.name, u: e.tags['name:ur'] || '', lat: e.lat, lon: e.lon,
                   t: e.tags.amenity || e.tags.tourism || e.tags.place || e.tags.railway || e.tags.aeroway || '' }));

    const coords = Float32Array.from(coordList);
    const bytes = coords.byteLength + ways.reduce((s, w) => s + w.r.byteLength + 24 + w.n.length * 2, 0) + placeList.length * 80;
    const meta = { id: reg.id, detail, date: Date.now(), bytes, nodes: coords.length / 2, ways: ways.length, places: placeList.length };
    await tx('data', 'readwrite', s => s.put({ id: reg.id, coords, ways, places: placeList }));
    await tx('meta', 'readwrite', s => s.put(meta));
    graphs.delete(reg.id);
    return meta;
  }

  /* ---------- graph ---------- */
  const graphs = new Map();
  async function graph(id) {
    if (graphs.has(id)) return graphs.get(id);
    const d = await getData(id);
    if (!d) return null;
    const N = d.coords.length / 2;
    const deg = new Uint32Array(N + 1);
    let segs = 0;
    for (const w of d.ways) for (let k = 0; k < w.r.length - 1; k++) { deg[w.r[k]]++; deg[w.r[k + 1]]++; segs++; }
    const off = new Uint32Array(N + 1);
    for (let i = 0; i < N; i++) off[i + 1] = off[i] + deg[i];
    const fill = off.slice(0, N);
    const eTo = new Int32Array(segs * 2), eLen = new Float32Array(segs * 2), eWay = new Int32Array(segs * 2), eFwd = new Uint8Array(segs * 2);
    const c = d.coords;
    d.ways.forEach((w, wi) => {
      for (let k = 0; k < w.r.length - 1; k++) {
        const a = w.r[k], b = w.r[k + 1];
        const len = hav(c[2 * a], c[2 * a + 1], c[2 * b], c[2 * b + 1]);
        let p = fill[a]++; eTo[p] = b; eLen[p] = len; eWay[p] = wi; eFwd[p] = 1;
        p = fill[b]++; eTo[p] = a; eLen[p] = len; eWay[p] = wi; eFwd[p] = 0;
      }
    });
    const g = { id, N, c, off, eTo, eLen, eWay, eFwd, ways: d.ways, places: d.places, names: null };
    graphs.set(id, g);
    return g;
  }

  function edgeSpeed(g, e, profile) {
    const w = g.ways[g.eWay[e]];
    const sp = SPEED[profile][w.h];
    if (!sp) return 0;
    if (profile !== 'foot') {
      if (w.o === 1 && !g.eFwd[e]) return 0;
      if (w.o === -1 && g.eFwd[e]) return 0;
    }
    return sp;
  }

  function nearestNode(g, lat, lon, profile) {
    let best = -1, bd = Infinity;
    const c = g.c, cosLat = Math.cos(lat * rad);
    for (let i = 0; i < g.N; i++) {
      const dy = c[2 * i] - lat, dx = (c[2 * i + 1] - lon) * cosLat;
      const d2 = dx * dx + dy * dy;
      if (d2 >= bd) continue;
      let ok = false;
      for (let e = g.off[i]; e < g.off[i + 1]; e++) if (SPEED[profile][g.ways[g.eWay[e]].h]) { ok = true; break; }
      if (ok) { bd = d2; best = i; }
    }
    return best;
  }

  // Binary min-heap keyed by f
  class Heap {
    constructor() { this.k = []; this.v = []; }
    get size() { return this.k.length; }
    push(key, val) {
      const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val);
      while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; }
      k[i] = key; v[i] = val;
    }
    pop() {
      const k = this.k, v = this.v, top = v[0], lk = k.pop(), lv = v.pop(), n = k.length;
      if (n) {
        let i = 0;
        for (;;) {
          let l = 2 * i + 1; if (l >= n) break;
          if (l + 1 < n && k[l + 1] < k[l]) l++;
          if (k[l] >= lk) break;
          k[i] = k[l]; v[i] = v[l]; i = l;
        }
        k[i] = lk; v[i] = lv;
      }
      return top;
    }
  }

  function regionFor(lat, lon, metas) {
    return metas.filter(m => {
      const b = REGIONS.find(r => r.id === m.id).bbox;
      return lat >= b[0] && lat <= b[2] && lon >= b[1] && lon <= b[3];
    });
  }

  async function route(from, to, profile, pref) {
    const metas = await listMeta();
    const a = regionFor(from.lat, from.lon, metas).map(m => m.id);
    const id = regionFor(to.lat, to.lon, metas).map(m => m.id).find(x => a.includes(x));
    if (!id) return { error: 'noRegion' };
    const g = await graph(id);
    const s = nearestNode(g, from.lat, from.lon, profile), t = nearestNode(g, to.lat, to.lon, profile);
    if (s < 0 || t < 0) return { error: 'noPath' };
    const c = g.c, tl = c[2 * t], tn = c[2 * t + 1];
    const fastest = pref !== 'shortest';
    const vmax = MAXSPEED[profile] / 3.6;
    const h = i => { const d = hav(c[2 * i], c[2 * i + 1], tl, tn); return fastest ? d / vmax : d; };

    const gScore = new Float64Array(g.N).fill(Infinity);
    const prevE = new Int32Array(g.N).fill(-1);
    const closed = new Uint8Array(g.N);
    const heap = new Heap();
    gScore[s] = 0; heap.push(h(s), s);
    while (heap.size) {
      const u = heap.pop();
      if (closed[u]) continue;
      if (u === t) break;
      closed[u] = 1;
      for (let e = g.off[u]; e < g.off[u + 1]; e++) {
        const sp = edgeSpeed(g, e, profile);
        if (!sp) continue;
        const v = g.eTo[e];
        if (closed[v]) continue;
        const cost = fastest ? g.eLen[e] / (sp / 3.6) : g.eLen[e];
        const ng = gScore[u] + cost;
        if (ng < gScore[v]) { gScore[v] = ng; prevE[v] = e; heap.push(ng + h(v), v); }
      }
    }
    if (s !== t && prevE[t] < 0) return { error: 'noPath' };

    // Reconstruct edges (from node, edge index)
    const path = [];
    for (let v = t; v !== s;) {
      const e = prevE[v];
      // source node of edge e = the node whose range contains e
      let lo = 0, hi = g.N - 1;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (g.off[mid] <= e) lo = mid; else hi = mid - 1; }
      path.push({ from: lo, e });
      v = lo;
    }
    path.reverse();

    const coords = [[from.lat, from.lon], [c[2 * s], c[2 * s + 1]]];
    const cum = [0];
    let distance = hav(from.lat, from.lon, c[2 * s], c[2 * s + 1]);
    let duration = distance / 1.4;
    cum.push(distance);
    for (const p of path) {
      const v = g.eTo[p.e], len = g.eLen[p.e];
      distance += len; duration += len / (edgeSpeed(g, p.e, profile) / 3.6);
      coords.push([c[2 * v], c[2 * v + 1]]); cum.push(distance);
    }
    const tail = hav(c[2 * t], c[2 * t + 1], to.lat, to.lon);
    distance += tail; duration += tail / 1.4;
    coords.push([to.lat, to.lon]); cum.push(distance);

    // Turn instructions
    const nm = e => g.ways[g.eWay[e]].n;
    const nmu = e => g.ways[g.eWay[e]].u;
    const steps = [{ type: 'depart', name: path.length ? nm(path[0].e) : '', nameUr: path.length ? nmu(path[0].e) : '', at: 0, loc: coords[0] }];
    for (let i = 1; i < path.length; i++) {
      const pe = path[i - 1].e, ce = path[i].e, j = path[i].from;
      const pf = path[i - 1].from, nx = g.eTo[ce];
      const bin = bearing(c[2 * pf], c[2 * pf + 1], c[2 * j], c[2 * j + 1]);
      const bout = bearing(c[2 * j], c[2 * j + 1], c[2 * nx], c[2 * nx + 1]);
      let d = bout - bin; if (d > 180) d -= 360; if (d < -180) d += 360;
      const ad = Math.abs(d);
      const junction = (g.off[j + 1] - g.off[j]) > 2;
      const nameChanged = nm(ce) !== nm(pe);
      if (!junction) continue;
      let type = null;
      if (ad >= 50 || (nameChanged && ad >= 20)) type = 'turn';
      else if (nameChanged && nm(ce)) type = 'continue';
      if (!type) continue;
      let modifier = 'straight';
      if (type === 'turn') {
        const side = d > 0 ? 'right' : 'left';
        modifier = ad > 160 ? 'uturn' : ad > 120 ? 'sharp ' + side : ad < 50 ? 'slight ' + side : side;
      }
      steps.push({ type: modifier === 'uturn' ? 'uturn' : type, modifier, name: nm(ce), nameUr: nmu(ce), at: i + 1, loc: coords[i + 1] });
    }
    steps.push({ type: 'arrive', name: '', at: coords.length - 1, loc: coords[coords.length - 1] });
    for (let i = 0; i < steps.length - 1; i++) steps[i].distance = cum[steps[i + 1].at] - cum[steps[i].at];
    steps[steps.length - 1].distance = 0;

    return { routes: [{ distance, duration, coords, steps, region: id }] };
  }

  /* ---------- offline search ---------- */
  async function search(q) {
    q = q.trim().toLowerCase();
    if (!q) return [];
    const metas = await listMeta();
    const out = [];
    for (const m of metas) {
      const g = await graph(m.id);
      if (!g) continue;
      for (const p of g.places) {
        if (p.n.toLowerCase().includes(q) || (p.u && p.u.includes(q))) out.push({ lat: p.lat, lon: p.lon, label: p.n, labelUr: p.u, sub: p.t, score: p.n.toLowerCase().startsWith(q) ? 0 : 1 });
      }
      if (!g.names) {
        g.names = new Map();
        for (const w of g.ways) {
          if (!w.n || g.names.has(w.n)) continue;
          const mid = w.r[w.r.length >> 1];
          g.names.set(w.n, { lat: g.c[2 * mid], lon: g.c[2 * mid + 1], u: w.u });
        }
      }
      for (const [n, v] of g.names) {
        if (n.toLowerCase().includes(q) || (v.u && v.u.includes(q))) out.push({ lat: v.lat, lon: v.lon, label: n, labelUr: v.u, sub: 'road', score: 2 });
      }
    }
    out.sort((a, b) => a.score - b.score);
    return out.slice(0, 10);
  }

  async function roadLines(id) {
    const g = await graph(id);
    if (!g) return [];
    return g.ways.map(w => ({ h: HW[w.h], pts: Array.from(w.r, i => [g.c[2 * i], g.c[2 * i + 1]]) }));
  }

  return { REGIONS, listMeta, download, remove, clearAll, route, search, roadLines, hav };
})();
