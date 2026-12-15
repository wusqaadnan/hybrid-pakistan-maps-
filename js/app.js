/* Hybrid Pakistan Maps — main app */
(() => {
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const OSRM = { car: 'https://routing.openstreetmap.de/routed-car', foot: 'https://routing.openstreetmap.de/routed-foot' };
  const NOMINATIM = 'https://nominatim.openstreetmap.org';
  const PK_BOUNDS = [[23.6, 60.8], [37.1, 77.9]];

  /* ---------- settings / state ---------- */
  const store = {
    get(k, d) { try { const v = localStorage.getItem('hpm.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { localStorage.setItem('hpm.' + k, JSON.stringify(v)); },
  };
  const hasTraffic = () => !!S.trafficKey || (typeof Backend !== 'undefined' && Backend.traffic);
  const S = {
    lang: store.get('lang', 'en'),
    mode: store.get('mode', navigator.onLine ? 'online' : 'offline'),
    profile: store.get('profile', 'car'),
    pref: store.get('pref', 'fastest'),
    voice: store.get('voice', true),
    rate: store.get('rate', 1),
    motoFactor: store.get('motoFactor', 1.05),
    trafficKey: store.get('trafficKey', ''),
    shareSpeed: store.get('shareSpeed', false),
    traffic: false,
    from: null, to: null,
    result: null,      // { routes, compare, source, region }
    sel: 0,
    nav: null,
  };
  if (!navigator.onLine) S.mode = 'offline';

  const t = (k, vars) => {
    let s = (I18N[S.lang] && I18N[S.lang][k]) ?? I18N.en[k] ?? k;
    if (vars) for (const [a, b] of Object.entries(vars)) s = s.replaceAll('{' + a + '}', b);
    return s;
  };

  /* ---------- formatting ---------- */
  function fmtDist(m) {
    if (m < 1000) return `${Math.max(10, Math.round(m / 10) * 10)} ${t('m')}`;
    return `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} ${t('km')}`;
  }
  function fmtTime(s) {
    const mins = Math.max(1, Math.round(s / 60));
    if (mins < 60) return `${mins} ${t('min')}`;
    const h = Math.floor(mins / 60), m = mins % 60;
    return m ? `${h} ${t('h')} ${m} ${t('min')}` : `${h} ${t('h')}`;
  }
  const fmtBytes = b => b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.round(b / 1e3) + ' KB';
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- toast / banner ---------- */
  let bannerTimer;
  document.getElementById('banner').addEventListener('click', e => { e.currentTarget.hidden = true; });
  function banner(msg, kind = 'info', ms = 4000) {
    const b = $('#banner');
    // A "route changed" notice stays until the user dismisses it; routine notices never cover it
    if (!b.hidden && b.classList.contains('change') && kind !== 'change' && kind !== 'err') return;
    b.textContent = msg; b.className = 'banner ' + kind; b.hidden = false;
    clearTimeout(bannerTimer);
    if (ms) bannerTimer = setTimeout(() => { b.hidden = true; }, ms);
  }
  const status = (msg, kind = '') => { const s = $('#routeStatus'); s.textContent = msg || ''; s.className = 'status ' + kind; };

  /* ---------- map ---------- */
  const map = L.map('map', { zoomControl: false, minZoom: 5, maxBounds: [[20, 55], [40, 82]] }).fitBounds(PK_BOUNDS);
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  // Esri World Street Map: colour street tiles that need no key.
  // (tile.openstreetmap.org is volunteer-run and blocks app traffic under its tile usage policy; CARTO now needs a key.)
  // Where Esri has no detail (zoom 18-19 outside big cities) it used to send a grey "Map data not yet
  // available" picture that covered everything. blankTile=false makes it answer 404 instead, the empty
  // spot stays transparent, and the zoom-17 layer underneath (shown enlarged) fills it. Under both lies
  // the built-in Pakistan map, so there is always a map.
  const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}?blankTile=false';
  const tiles = L.tileLayer(ESRI, {
    maxZoom: 19, maxNativeZoom: 19, className: 'base-tiles', zIndex: 2,
    attribution: 'Tiles © <a href="https://www.esri.com">Esri</a> — Esri, HERE, Garmin, USGS, NGA, © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, GIS User Community',
  }).addTo(map);
  L.tileLayer(ESRI, { minZoom: 18, maxZoom: 19, maxNativeZoom: 17, className: 'base-tiles', zIndex: 1 }).addTo(map);
  /* ---------- permanent map of Pakistan (data/pk/*.json, built from OpenStreetMap by tools/build_pk_osm.py) ----------
     Drawn under the online tiles, so it is what you see whenever tiles are missing: offline, a slow
     connection, a blocked tile server. Country, provinces, districts, main roads, cities, towns and villages;
     the bigger files load only when you zoom in far enough to need them. */
  map.createPane('pkBase').style.zIndex = 150;        // tiles are 200
  map.createPane('pkLabels').style.zIndex = 160;
  map.getPane('pkLabels').style.pointerEvents = 'none';
  // district and mohalla names sit ABOVE the online tiles (which are 200), below routes (400)
  map.createPane('pkAreas').style.zIndex = 380;
  map.getPane('pkAreas').style.pointerEvents = 'none';
  const PK = { files: {}, data: {} };
  // A failed download is forgotten, so the next call tries again (the map never stays empty).
  const pkFile = name => PK.files[name] || (PK.files[name] = fetch('data/pk/' + name + '.json')
    .then(r => r.ok ? r.json() : null).catch(() => null)
    .then(d => { if (!d) delete PK.files[name]; return (PK.data[name] = d); }));
  const pkShapes = L.layerGroup().addTo(map), pkMinor = L.layerGroup(), pkText = L.layerGroup().addTo(map);
  const pkAreaText = L.layerGroup().addTo(map);
  // a name in English and, under it, in Urdu (when OpenStreetMap has the Urdu name)
  const twoNames = (en, ur) => `<b>${esc(en)}</b>${ur ? `<b lang="ur">${esc(ur)}</b>` : ''}`;
  let pkRenderer = null;
  const ll = pts => pts.map(([x, y]) => [y, x]);
  function pkRoads(rows, cls, style) {       // one multi-line per road class: fast on canvas
    const lines = rows.filter(r => r[0] === cls).map(r => ll(r[1]));
    return lines.length ? L.polyline(lines, { renderer: pkRenderer, interactive: false, ...style }) : null;
  }
  let pkRetry = null, pkRetryWait = 3000;
  function pkTryAgain() {                    // base map missing: keep trying (3 s, 6 s … up to 1 min)
    clearTimeout(pkRetry);
    pkRetry = setTimeout(drawPkBase, pkRetryWait);
    pkRetryWait = Math.min(pkRetryWait * 2, 60000);
  }
  async function drawPkBase() {
    try { await drawPkBaseNow(); } catch (e) { console.error('Pakistan map', e); pkTryAgain(); }
  }
  async function drawPkBaseNow() {
    const base = await pkFile('base');
    if (!base) { pkTryAgain(); return; }
    pkRetryWait = 3000;
    pkShapes.clearLayers(); pkMinor.clearLayers();
    pkRenderer = L.canvas({ pane: 'pkBase', padding: 0.5 });
    const geo = (data, style) => L.geoJSON(data, { renderer: pkRenderer, interactive: false, style }).addTo(pkShapes);
    geo(base.country, () => ({ stroke: false, fillColor: css('map-land'), fillOpacity: 1 }));
    geo(base.districts, () => ({ color: css('rule'), weight: 0.8, fill: false }));
    geo(base.provinces, () => ({ color: css('ink-3'), weight: 1.2, dashArray: '5 4', fill: false }));
    const r1 = await pkFile('roads-1');
    if (!r1) pkTryAgain();
    if (r1) [[2, 1.6], [1, 2.2], [0, 2.8]].forEach(([c, w]) => { const l = pkRoads(r1, c, { color: c === 0 ? css('accent') : css('map-road'), weight: w }); if (l) l.addTo(pkShapes); });
    geo(base.country, () => ({ color: css('accent'), weight: 2.5, fill: false }));
    pkMinorLayer();
    pkLabelsInView();
  }
  async function pkMinorLayer() {            // secondary + tertiary roads from zoom 9
    if (map.getZoom() < 9) { map.removeLayer(pkMinor); return; }
    if (!pkMinor.getLayers().length) {
      const r2 = await pkFile('roads-2');
      if (r2) [[4, 0.9], [3, 1.3]].forEach(([c, w]) => { const l = pkRoads(r2, c, { color: css('map-road'), weight: w, opacity: .85 }); if (l) l.addTo(pkMinor); });
    }
    if (map.getZoom() >= 9) pkMinor.addTo(map);
  }
  // labels: only the places in view that fit the zoom, at most 200 at a time
  async function pkLabelsInView() {
    pkText.clearLayers();
    const base = PK.data.base; if (!base) return;
    const z = map.getZoom(), b = map.getBounds().pad(0.1), ur = S.lang === 'ur';
    const rule = ([, , rank, , , pop]) => rank === 3 ? (pop >= 1e6 ? 5 : 7) : rank === 2 ? 9 : rank === 1 ? 11 : 13;
    let rows = base.places.filter(r => z >= rule(r) && b.contains([r[1], r[0]]));
    if (z >= 11) {
      const vil = await pkFile('places');
      if (vil) rows = rows.concat(vil.filter(r => z >= rule(r) && b.contains([r[1], r[0]])));
      if (map.getZoom() !== z) return;        // zoomed again while loading
    }
    rows.sort((p, q) => q[2] - p[2] || (q[5] || 0) - (p[5] || 0));
    for (const r of rows.slice(0, 200)) {
      const name = ur && r[4] ? r[4] : r[3];
      L.marker([r[1], r[0]], { pane: 'pkLabels', interactive: false, keyboard: false,
        icon: L.divIcon({ className: 'pk-city r' + r[2], iconSize: [0, 0], iconAnchor: [0, 0],
          html: `<i></i><span${ur && r[4] ? ' lang="ur"' : ''}>${esc(name)}</span>` }) }).addTo(pkText);
    }
    if (z >= 5 && z <= 7) for (const f of base.provinces.features) {
      const c = L.geoJSON(f).getBounds().getCenter(), n = ur && f.properties.u ? f.properties.u : f.properties.n;
      if (n && b.contains(c)) L.marker(c, { pane: 'pkLabels', interactive: false, keyboard: false,
        icon: L.divIcon({ className: 'pk-prov', iconSize: [0, 0], html: `<span${ur && f.properties.u ? ' lang="ur"' : ''}>${esc(n)}</span>` }) }).addTo(pkText);
    }
    pkAreasInView();
  }
  // District names (zoom 8-10) and mohalla names (suburbs from zoom 12, smaller ones from 13 and 14),
  // from data/pk/areas.json (tools/build_pk_areas.py). Both English and Urdu are written.
  const pkDistrictCentre = [];
  async function pkAreasInView() {
    const base = PK.data.base; if (!base) return;
    const z = map.getZoom(), b = map.getBounds().pad(0.05), out = [];
    if (z >= 8 && z <= 10) base.districts.features.forEach((f, i) => {
      const c = pkDistrictCentre[i] || (pkDistrictCentre[i] = L.geoJSON(f).getBounds().getCenter());
      if (f.properties.n && b.contains(c)) out.push([c, 'pk-dist', twoNames(f.properties.n, f.properties.u)]);
    });
    if (z >= 12) {
      const a = await pkFile('areas');
      if (map.getZoom() !== z) return;          // zoomed again while loading
      if (a) {
        const min = { 2: 12, 1: 13, 0: 14 };
        // biggest first; a name that would overlap one already placed is left out (zoom in to see it)
        const boxes = [];
        a.areas.filter(r => z >= min[r[2]] && b.contains([r[1], r[0]]))
          .sort((p, q) => q[2] - p[2] || q[3].length - p[3].length).forEach(r => {
            if (boxes.length >= 160) return;
            const pt = map.latLngToContainerPoint([r[1], r[0]]);
            const w = Math.max(r[3].length * 6.3, r[4] ? r[4].length * 6.5 : 0) / 2 + 4, h = r[4] ? 17 : 9;
            const box = [pt.x - w, pt.y - h, pt.x + w, pt.y + h];
            if (boxes.some(q => box[0] < q[2] && q[0] < box[2] && box[1] < q[3] && q[1] < box[3])) return;
            boxes.push(box);
            out.push([[r[1], r[0]], 'pk-area r' + r[2], twoNames(r[3], r[4])]);
          });
      }
    }
    pkAreaText.clearLayers();
    for (const [at, cls, html] of out) L.marker(at, { pane: 'pkAreas', interactive: false, keyboard: false,
      icon: L.divIcon({ className: cls, iconSize: [0, 0], html: `<span>${html}</span>` }) }).addTo(pkAreaText);
  }
  // Search inside the built-in mohalla list (works online and offline): "Gulberg" → "Gulberg · Lahore District"
  async function areaMatches(q) {
    const a = await pkFile('areas'); if (!a) return [];
    const k = q.toLocaleLowerCase(), hits = [];
    for (const r of a.areas) {
      const en = r[3].toLocaleLowerCase();
      if (en.includes(k) || (r[4] && r[4].includes(q))) hits.push([en === k || r[4] === q ? 0 : en.startsWith(k) ? 1 : 2, r]);
    }
    hits.sort((p, q2) => p[0] - q2[0] || q2[1][2] - p[1][2]);
    return hits.slice(0, 6).map(([, r]) => {
      const d = a.districts[r[5]], dn = d ? (S.lang === 'ur' && d[1] ? d[1] : d[0]) : '';
      return { lat: r[1], lon: r[0], label: r[3], labelUr: r[4] || null, sub: t('mohalla') + (dn ? ' · ' + dn : '') };
    });
  }
  let pkMoveTimer = null;
  map.on('moveend', () => { clearTimeout(pkMoveTimer); pkMoveTimer = setTimeout(() => { pkMinorLayer().catch(() => {}); pkLabelsInView().catch(() => {}); }, 120); });
  addEventListener('online', () => { if (!PK.data.base || !PK.data['roads-1']) drawPkBase(); });

  const canvas = L.canvas({ padding: 0.5 });
  const roadLayer = L.layerGroup();      // downloaded roads drawn offline
  const routeLayer = L.layerGroup().addTo(map);
  let trafficLayer = null, trafficTimer = null, liveLayer = null, liveTimer = null;
  const incidentLayer = L.layerGroup().addTo(map);      // road problems along the route
  let roadTimer = null, roadSeq = 0, roadLive = null;   // roadLive: { loading } | { at, items, err, time }

  const css = name => getComputedStyle(document.documentElement).getPropertyValue('--' + name).trim();
  const pinIcon = cls => L.divIcon({ className: 'pin ' + cls, html: '<i></i>', iconSize: [26, 26], iconAnchor: [13, 13] });
  const markers = { from: null, to: null, me: null };
  function setMarker(which, p) {
    if (markers[which]) map.removeLayer(markers[which]);
    markers[which] = p ? L.marker([p.lat, p.lon], { icon: pinIcon(which === 'from' ? 'pin-start' : 'pin-end'), draggable: true, keyboard: false }).addTo(map) : null;
    if (markers[which]) markers[which].on('dragend', e => {
      const ll = e.target.getLatLng();
      setPoint(which, { lat: ll.lat, lon: ll.lng, label: t('droppedPin') }, false);
      reverse(which, ll.lat, ll.lng);
    });
  }
  function setPoint(which, p, fly = true) {
    S[which] = p;
    $(which === 'from' ? '#fromInput' : '#toInput').value = p ? p.label : '';
    setMarker(which, p);
    if (p && fly && !S.nav) map.setView([p.lat, p.lon], Math.max(map.getZoom(), 14));
    clearRoute();
  }

  map.on('click', e => {
    if (S.nav) return;
    const { lat, lng } = e.latlng;
    const div = document.createElement('div');
    div.className = 'pop';
    div.innerHTML = `<button type="button" class="btn btn-small" data-w="from">${esc(t('setStart'))}</button><button type="button" class="btn btn-small btn-primary" data-w="to">${esc(t('setEnd'))}</button>`;
    const pop = L.popup({ closeButton: false }).setLatLng(e.latlng).setContent(div).openOn(map);
    div.addEventListener('click', ev => {
      const w = ev.target.dataset.w; if (!w) return;
      map.closePopup(pop);
      setPoint(w, { lat, lon: lng, label: t('droppedPin') }, false);
      reverse(w, lat, lng);
      if (S.from && S.to) computeRoute();
    });
  });

  async function reverse(which, lat, lon) {
    if (S.mode !== 'online') return;
    try {
      const j = Backend.on ? await Backend.json(`reverse?lat=${lat}&lon=${lon}&lang=${S.lang}`)
        : await (await fetch(`${NOMINATIM}/reverse?format=jsonv2&lat=${lat}&lon=${lon}&zoom=17&accept-language=${S.lang},en`)).json();
      if (j && j.display_name && S[which] && S[which].lat === lat) {
        S[which].label = shortName(j);
        $(which === 'from' ? '#fromInput' : '#toInput').value = S[which].label;
      }
    } catch { /* keep "Dropped pin" */ }
  }
  const shortName = j => j.display_name.split(',').slice(0, 3).join(',').trim();

  /* ---------- search ---------- */
  let lastSearch = 0;
  async function search(which) {
    const input = $(which === 'from' ? '#fromInput' : '#toInput');
    const list = $(which === 'from' ? '#fromResults' : '#toResults');
    const q = input.value.trim();
    if (!q) return;
    list.hidden = false;
    list.innerHTML = `<li class="muted">${esc(t('searching'))}</li>`;
    let items = savedMatches(q).concat(await areaMatches(q).catch(() => []));
    try {
      if (S.mode === 'online') {
        // Nominatim policy: max 1 request per second, no autocomplete
        let j;
        if (Backend.on) j = await Backend.json(`search?lang=${S.lang}&q=${encodeURIComponent(q)}`);   // server: cached, rate-limited
        else {
          const wait = 1100 - (Date.now() - lastSearch);
          if (wait > 0) await new Promise(r => setTimeout(r, wait));
          lastSearch = Date.now();
          const r = await fetch(`${NOMINATIM}/search?format=jsonv2&countrycodes=pk&limit=8&accept-language=${S.lang},en&q=${encodeURIComponent(q)}`);
          if (!r.ok) throw new Error();
          j = await r.json();
        }
        items = items.concat(j.map(x => ({ lat: +x.lat, lon: +x.lon, label: shortName(x), sub: x.type })));
      } else {
        items = items.concat(await Offline.search(q));
      }
    } catch {
      list.innerHTML = `<li class="muted">${esc(t('searchFail'))}</li>`;
      return;
    }
    if (!items.length) { list.innerHTML = `<li class="muted">${esc(t('noResults'))}</li>`; return; }
    list.innerHTML = '';
    items.forEach(it => {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      const label = S.lang === 'ur' && it.labelUr ? it.labelUr : it.label;
      b.innerHTML = `<span>${esc(label)}</span>${it.sub ? `<small>${esc(it.sub)}</small>` : ''}`;
      b.onclick = () => { list.hidden = true; setPoint(which, { lat: it.lat, lon: it.lon, label }); if (S.from && S.to) computeRoute(); };
      li.appendChild(b); list.appendChild(li);
    });
  }
  ['from', 'to'].forEach(w => {
    const input = $(w === 'from' ? '#fromInput' : '#toInput');
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); search(w); } });
    input.addEventListener('search', () => { if (!input.value) { S[w] = null; setMarker(w, null); clearRoute(); } });
  });
  document.addEventListener('click', e => {
    if (!e.target.closest('.field')) $$('.results').forEach(l => { l.hidden = true; });
  });
  $('#pointsForm').addEventListener('submit', e => e.preventDefault());
  $('#swapBtn').onclick = () => {
    const a = S.from, b = S.to;
    setPoint('from', b, false); setPoint('to', a, false);
    if (S.from && S.to) computeRoute();
  };

  /* ---------- geolocation ---------- */
  function geoError(err) {
    if (!err) return t('gpsUnsupported');
    if (err.code === 1) return window.isSecureContext ? t('gpsDenied') : t('gpsInsecure');
    if (err.code === 3) return t('gpsTimeout');
    return t('gpsUnavailable');
  }
  function locate() {
    return new Promise((res, rej) => {
      if (!navigator.geolocation) return rej(t('gpsUnsupported'));
      navigator.geolocation.getCurrentPosition(
        p => res({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy }),
        e => rej(geoError(e)), { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
    });
  }
  function showMe(p) {
    if (markers.me) markers.me.setLatLng([p.lat, p.lon]);
    else markers.me = L.marker([p.lat, p.lon], { icon: L.divIcon({ className: 'me', html: '<i></i>', iconSize: [20, 20] }), interactive: false, zIndexOffset: 1000 }).addTo(map);
  }
  $('#locateBtn').onclick = async () => {
    banner(t('locating'), 'info', 0);
    try { const p = await locate(); $('#banner').hidden = true; showMe(p); map.setView([p.lat, p.lon], 16); }
    catch (m) { banner(m, 'warn', 7000); }
  };
  $('#locateFromBtn').onclick = async () => {
    status(t('locating'));
    try {
      const p = await locate(); showMe(p);
      setPoint('from', { lat: p.lat, lon: p.lon, label: t('myPos') });
      status('');
      if (S.to) computeRoute();
    } catch (m) { status(m, 'err'); }
  };

  /* ---------- routing ---------- */
  async function osrm(profile, from, to, alternatives) {
    const base = profile === 'foot' ? OSRM.foot : OSRM.car;
    const q = `${from.lon},${from.lat};${to.lon},${to.lat}?overview=full&geometries=geojson&steps=true&alternatives=${alternatives ? 3 : 'false'}`;
    let j;
    if (Backend.on) {                                                 // Python server: OSRM + cache + AI time
      j = await Backend.json(`route?profile=${profile}&from=${from.lat},${from.lon}&to=${to.lat},${to.lon}&alternatives=${!!alternatives}&moto_factor=${S.motoFactor}`);
    } else {
      const url = `${base}/route/v1/driving/${q}`;
      let r = await fetch(profile === 'moto' ? url + '&exclude=motorway' : url);
      if (!r.ok && profile === 'moto') r = await fetch(url);          // server without exclude support
      if (!r.ok) throw new Error('HTTP ' + r.status);
      j = await r.json();
    }
    if (j.code !== 'Ok' || !j.routes.length) throw new Error(j.message || j.code);
    const k = profile === 'moto' ? S.motoFactor : 1;
    return j.routes.map(rt => ({
      distance: rt.distance,
      duration: rt.duration * k,
      eta: rt.eta || null,                                           // AI minutes from the Python server
      coords: rt.geometry.coordinates.map(([x, y]) => [y, x]),
      steps: rt.legs[0].steps.map(st => ({
        type: st.maneuver.type, modifier: st.maneuver.modifier, exit: st.maneuver.exit,
        name: st.name, distance: st.distance, loc: [st.maneuver.location[1], st.maneuver.location[0]],
      })),
    }));
  }

  function pick(routes) {
    const key = S.pref === 'shortest' ? 'distance' : 'duration';
    return routes.slice().sort((a, b) => a[key] - b[key]);
  }

  let routeSeq = 0;
  async function computeRoute() {
    if (!S.from || !S.to) { status(t('needPoints'), 'err'); return; }
    const seq = ++routeSeq;
    status(t('routing'), 'busy');
    $('#routeBtn').disabled = true;
    const profiles = ['foot', 'moto', 'car'];
    try {
      let all;
      if (S.mode === 'online') {
        if (!navigator.onLine) throw new Error(t('needOnline'));
        all = await Promise.all(profiles.map(p => osrm(p, S.from, S.to, p === S.profile).then(r => ({ routes: r }), e => ({ error: e.message }))));
      } else {
        all = [];
        for (const p of profiles) all.push(await Offline.route(S.from, S.to, p, S.pref));
      }
      if (seq !== routeSeq) return;
      const mine = all[profiles.indexOf(S.profile)];
      if (mine.error) {
        const msg = mine.error === 'noRegion' ? t('noRegion') : mine.error === 'noPath' ? t('noPath') : mine.error;
        status(t('routeFail', { msg }), 'err');
        clearRoute(false);
        return;
      }
      const compare = {};
      profiles.forEach((p, i) => { compare[p] = all[i].routes ? pick(all[i].routes)[0] : null; });
      S.result = { routes: pick(mine.routes), compare, source: S.mode, region: mine.routes[0].region };
      S.sel = 0;
      status('');
      roadLive = null;
      renderResult(true);
      refreshRoads();
    } catch (e) {
      if (seq === routeSeq) status(t('routeFail', { msg: e.message }), 'err');
    } finally {
      if (seq === routeSeq) $('#routeBtn').disabled = false;
    }
  }
  $('#routeBtn').onclick = computeRoute;

  function clearRoute(hideStatus = true) {
    routeLayer.clearLayers();
    incidentLayer.clearLayers();
    clearTimeout(roadTimer); roadSeq++; roadLive = null;
    S.result = null;
    $('#routeResults').hidden = true;
    $('#examples').hidden = false;
    if (hideStatus) status('');
  }

  /* ---------- instructions ---------- */
  function instruction(st) {
    const name = S.lang === 'ur' && st.nameUr ? st.nameUr : (st.name || '');
    const mod = st.modifier ? (I18N[S.lang].mods[st.modifier] || st.modifier) : '';
    const sideMod = st.modifier && st.modifier.includes('left') ? I18N[S.lang].mods.left : I18N[S.lang].mods.right;
    switch (st.type) {
      case 'depart': return name ? t('mDepart', { name }) : t('mDepartNo');
      case 'arrive': return t('mArrive');
      case 'roundabout': case 'rotary': case 'roundabout turn':
        if (!st.exit) return t('mRoundNo');
        return name ? t('mRoundOnto', { n: st.exit, name }) : t('mRound', { n: st.exit });
      case 'exit roundabout': case 'exit rotary': return name ? t('mStraightOn', { name }) : t('mStraight');
      case 'on ramp': case 'off ramp': return name ? t('mRampOnto', { mod: sideMod, name }) : t('mRamp', { mod: sideMod });
      case 'fork': return name ? t('mKeepOnto', { mod: sideMod, name }) : t('mKeep', { mod: sideMod });
      case 'uturn': return t('mUturn');
      default:
        if (st.modifier === 'uturn') return t('mUturn');
        if (!st.modifier || st.modifier === 'straight') return name ? t('mStraightOn', { name }) : t('mStraight');
        return name ? t('mTurnOnto', { mod, name }) : t('mTurn', { mod });
    }
  }
  function arrowFor(st) {
    if (st.type === 'arrive') return 'arrive';
    if (st.type === 'roundabout' || st.type === 'rotary') return 'round';
    const m = st.modifier || 'straight';
    return m.replace(' ', '-');
  }
  const ARROWS = {
    straight: 'M12 20V5M12 5l-5 5M12 5l5 5',
    left: 'M17 20v-7a3 3 0 00-3-3H6M6 10l4-4M6 10l4 4',
    right: 'M7 20v-7a3 3 0 013-3h8M18 10l-4-4M18 10l-4 4',
    'slight-left': 'M15 20v-6L8 7M8 7v5M8 7h5',
    'slight-right': 'M9 20v-6l7-7M16 7v5M16 7h-5',
    'sharp-left': 'M16 4v9l-9 6M7 19v-5M7 19h5',
    'sharp-right': 'M8 4v9l9 6M17 19v-5M17 19h-5',
    uturn: 'M8 20V9a4 4 0 018 0v4M16 13l-3-3M16 13l3-3',
    round: 'M12 21v-6M12 15a3 3 0 110-6 3 3 0 010 6zM14 10l4-4M18 6h-4M18 6v4',
    arrive: 'M12 21s-6-6-6-11a6 6 0 0112 0c0 5-6 11-6 11zM12 12a2 2 0 100-4 2 2 0 000 4z',
    depart: 'M12 20V5M12 5l-5 5M12 5l5 5',
  };
  const arrowSvg = k => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ARROWS[k] || ARROWS.straight}"/></svg>`;

  const urduDigits = s => String(s).replace(/[0-9]/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]);
  function inLang(l, fn) { const o = S.lang; S.lang = l; try { return fn(); } finally { S.lang = o; } }

  /* ---------- results ---------- */
  function renderResult(fit) {
    const R = S.result; if (!R) return;
    const sel = R.routes[S.sel];
    routeLayer.clearLayers();
    R.routes.forEach((r, i) => {
      if (i === S.sel) return;
      L.polyline(r.coords, { color: css('route-alt'), weight: 6, opacity: .8 }).on('click', () => { S.sel = i; renderResult(false); }).addTo(routeLayer);
    });
    L.polyline(sel.coords, { color: css('route-casing'), weight: 9, opacity: .95, lineCap: 'butt', lineJoin: 'miter' }).addTo(routeLayer);
    L.polyline(sel.coords, { color: S.profile === 'foot' ? css('gold') : css('accent'), weight: S.profile === 'foot' ? 3 : 5, dashArray: S.profile === 'foot' ? '6 6' : null, lineCap: 'butt', lineJoin: 'miter' }).addTo(routeLayer);
    if (fit) map.fitBounds(L.latLngBounds(sel.coords), { padding: [40, 40] });
    const jams = S.profile === 'foot' ? [] : drawRouteTraffic(sel.coords);

    // comparison
    const cards = ['foot', 'moto', 'car'].map(p => {
      const r = R.compare[p];
      return `<button type="button" class="cmp ${p === S.profile ? 'on' : ''}" data-p="${p}">
        <span class="cmp-mode">${esc(t(p))}</span>
        <strong>${r ? esc(fmtTime(r.duration)) : esc(t('unavailable'))}</strong>
        <span class="cmp-dist">${r ? esc(fmtDist(r.distance)) : ''}</span></button>`;
    }).join('');
    $('#compareCards').innerHTML = cards;
    $$('#compareCards .cmp').forEach(b => b.onclick = () => setProfile(b.dataset.p, true));
    const notes = [R.source === 'online' ? t('motoNoteOnline', { f: S.motoFactor.toFixed(2) }) : t('motoNoteOffline'), t('footNote')];
    if (S.traffic) notes.push(t('trafficEtaNote'));
    if (S.profile !== 'foot') notes.push(jams.length
      ? t('trRouteSum', { n: num(jams.length), m: fmtTime(jams.reduce((a, s) => a + s.extra, 0)) }) + (jams.some(s => !s.live) ? ' ' + t('trEstNote') : '')
      : t('trRouteNone'));

    // AI estimate: models trained in ml/ (neural network + linear regression), run in the browser
    const ai = sel.eta || (typeof ML !== 'undefined' && ML.ready ? ML.predict(sel, S.profile, S.motoFactor) : null);
    $('#mlEta').hidden = !ai;
    if (ai) {
      $('#mlVals').textContent = t('mlVals', { mode: t(S.profile), dnn: fmtTime(ai.dnn * 60), lin: fmtTime(ai.linear * 60) });
      notes.push(t('mlNote', { n: S.lang === 'ur' ? urduDigits(ML.info.trainedOn) : ML.info.trainedOn }));
    }
    $('#compareNote').textContent = notes.join(' ');

    // alternatives
    $('#altList').innerHTML = R.routes.map((r, i) => `
      <button type="button" class="alt ${i === S.sel ? 'on' : ''}" data-i="${i}">
        <span>${esc(t('route', { n: i + 1 }))}${i === 0 ? ` <em>${esc(t(S.pref === 'shortest' ? 'viaShortest' : 'viaFastest'))}</em>` : ''}</span>
        <strong>${esc(fmtTime(r.duration))}</strong><small>${esc(fmtDist(r.distance))}</small>
      </button>`).join('');
    $$('#altList .alt').forEach(b => b.onclick = () => { S.sel = +b.dataset.i; renderResult(false); });
    $('#routeSource').textContent = R.source === 'online' ? t('srcOnline') : t('srcOffline', { r: regionName(R.region) });

    // steps
    $('#stepList').innerHTML = sel.steps.map((st, i) => `
      <li data-i="${i}"><span class="arrow">${arrowSvg(arrowFor(st))}</span>
      <span class="st-text">${esc(instruction(st))}</span>
      <span class="st-dist">${st.distance ? esc(fmtDist(st.distance)) : ''}</span></li>`).join('');
    $$('#stepList li').forEach(li => li.onclick = () => { const s = sel.steps[+li.dataset.i]; map.setView(s.loc, 17); });
    $('#routeResults').hidden = false;
    $('#examples').hidden = true;
    renderRoads();
  }
  const regionName = id => { const r = Offline.REGIONS.find(x => x.id === id); return r ? r[S.lang] : id; };

  /* ---------- example routes (empty state) ---------- */
  const EXAMPLES = [
    { city: ['Islamabad', 'اسلام آباد'], a: [33.7295, 73.0372, 'Faisal Mosque', 'فیصل مسجد'], b: [33.7077, 73.0503, 'Centaurus Mall', 'سینٹورس مال'] },
    { city: ['Lahore', 'لاہور'], a: [31.5925, 74.3095, 'Minar-e-Pakistan', 'مینارِ پاکستان'], b: [31.5130, 74.3330, 'Gaddafi Stadium', 'قذافی اسٹیڈیم'] },
    { city: ['Karachi', 'کراچی'], a: [24.8752, 67.0409, 'Mazar-e-Quaid', 'مزارِ قائد'], b: [24.7870, 67.0640, 'Sea View, Clifton', 'سی ویو، کلفٹن'] },
  ];
  function renderExamples() {
    const ur = S.lang === 'ur' ? 1 : 0;
    $('#exampleList').innerHTML = EXAMPLES.map((e, i) => `
      <li><button type="button" class="example" data-ex="${i}">
        <span>${esc(e.a[2 + ur])} <svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ur ? 'M19 12H5M5 12l5-5M5 12l5 5' : 'M5 12h14M19 12l-5-5M19 12l-5 5'}"/></svg> ${esc(e.b[2 + ur])}</span>
        <small>${esc(e.city[ur])}</small></button></li>`).join('');
  }
  $('#exampleList').addEventListener('click', e => {
    const b = e.target.closest('[data-ex]'); if (!b) return;
    const ex = EXAMPLES[+b.dataset.ex], ur = S.lang === 'ur' ? 1 : 0;
    setPoint('from', { lat: ex.a[0], lon: ex.a[1], label: ex.a[2 + ur] }, false);
    setPoint('to', { lat: ex.b[0], lon: ex.b[1], label: ex.b[2 + ur] }, false);
    computeRoute();
  });

  /* ---------- segmented controls ---------- */
  function setProfile(p, recompute) {
    S.profile = p; store.set('profile', p);
    $$('#profileSeg button').forEach(b => b.setAttribute('aria-checked', b.dataset.profile === p));
    if (recompute && S.from && S.to) computeRoute();
  }
  $$('#profileSeg button').forEach(b => b.onclick = () => setProfile(b.dataset.profile, true));
  function setPref(p, recompute) {
    S.pref = p; store.set('pref', p);
    $$('#prefSeg button').forEach(b => b.setAttribute('aria-checked', b.dataset.pref === p));
    if (recompute && S.result) computeRoute();
  }
  $$('#prefSeg button').forEach(b => b.onclick = () => setPref(b.dataset.pref, true));

  /* ---------- mode (online/offline) ---------- */
  async function setMode(m, silent) {
    S.mode = m; store.set('mode', m);
    $$('#modeSeg button').forEach(b => b.setAttribute('aria-checked', b.dataset.mode === m));
    document.body.classList.toggle('is-offline', m === 'offline');
    $('#searchHint').textContent = m === 'offline' ? t('searchHintOffline') : t('searchHint');
    if (m === 'offline') {
      if (!silent) banner(t('offlineBanner'));
      setTraffic(false);
      await drawRoads();
      const metas = await Offline.listMeta();
      if (!metas.length) banner(t('noRegions'), 'warn', 7000);
    } else {
      map.removeLayer(roadLayer);
    }
    if (S.from && S.to && S.result) computeRoute();
  }
  $$('#modeSeg button').forEach(b => b.onclick = () => {
    if (b.dataset.mode === 'online' && !navigator.onLine) { banner(t('needOnline'), 'warn'); return; }
    setMode(b.dataset.mode);
  });
  async function drawRoads() {
    roadLayer.clearLayers();
    const metas = await Offline.listMeta();
    const c = { big: css('accent'), mid: css('ink-2'), small: css('ink-3'), tiny: css('rule') };
    const style = h => /motorway|trunk/.test(h) ? { color: c.big, weight: 3.5 }
      : /primary|secondary/.test(h) ? { color: c.mid, weight: 2.5 }
      : /tertiary|unclassified/.test(h) ? { color: c.small, weight: 1.75 } : { color: c.tiny, weight: 1.25 };
    for (const m of metas) {
      const lines = await Offline.roadLines(m.id);
      for (const l of lines) L.polyline(l.pts, { ...style(l.h), renderer: canvas, interactive: false }).addTo(roadLayer);
    }
    if (S.mode === 'offline') roadLayer.addTo(map);
  }
  function updateNet() {
    const on = navigator.onLine;
    $('#netPill').classList.toggle('off', !on);
    $('#netText').textContent = on ? t('netOnline') : t('netOffline');
  }
  window.addEventListener('online', () => { updateNet(); banner(t('backOnline'), 'ok'); autoRoads(); });
  window.addEventListener('offline', () => {
    updateNet();
    if (S.mode === 'online') { setMode('offline', true); banner(t('lostConn'), 'warn', 6000); }
  });

  /* ---------- language ---------- */
  function applyLang() {
    const ur = S.lang === 'ur';
    document.documentElement.lang = ur ? 'ur' : 'en';
    document.documentElement.dir = ur ? 'rtl' : 'ltr';
    document.title = t('appName');
    $$('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
    $$('[data-i18n-ph]').forEach(el => { el.placeholder = t(el.dataset.i18nPh); });
    $$('[data-i18n-title]').forEach(el => { el.title = t(el.dataset.i18nTitle); el.setAttribute('aria-label', t(el.dataset.i18nTitle)); });
    $$('[data-i18n-html]').forEach(el => { el.innerHTML = t(el.dataset.i18nHtml); });
    renderPhotoCard();
    renderAutoNote();
    renderServerNote();
    $('#langBtn').textContent = ur ? 'English' : 'اردو';
    $('#langBtn').lang = ur ? 'en' : 'ur';
    $$('#langSeg button').forEach(b => b.setAttribute('aria-pressed', b.dataset.lang === S.lang));
    $('#searchHint').textContent = S.mode === 'offline' ? t('searchHintOffline') : t('searchHint');
    updateNet(); voiceNote(); renderSaved(); renderExamples(); renderRegions(); updateTrafficMsg();
    if (S.result) renderResult(false);
    if (S.nav) navUpdateUI();
    drawPkBase();
  }
  function setLang(l) { S.lang = l; store.set('lang', l); applyLang(); }
  $('#langBtn').onclick = () => setLang(S.lang === 'en' ? 'ur' : 'en');
  $$('#langSeg button').forEach(b => b.onclick = () => setLang(b.dataset.lang));

  /* ---------- colour theme: bright / dark ---------- */
  const darkMQ = matchMedia('(prefers-color-scheme: dark)');
  function applyTheme(redraw = true) {
    const pick = store.get('theme', 'auto');
    const theme = pick === 'dark' || pick === 'light' ? pick : darkMQ.matches ? 'dark' : 'light';
    const root = document.documentElement;
    root.classList.add('theme-flip');
    root.dataset.theme = theme;
    $('meta[name="theme-color"]').content = css('mast');
    $$('#themeSeg button').forEach(b => b.setAttribute('aria-pressed', b.dataset.themePick === pick));
    $$('#themeBtn, #themeTool').forEach(b => b.setAttribute('aria-pressed', theme === 'dark'));
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.toggle('theme-flip', false)));
    if (!redraw) return;
    if (S.result) renderResult(false);
    drawRoads();
    renderRoads();
    drawPkBase();
  }
  function setTheme(pick) { store.set('theme', pick); applyTheme(); }
  $$('#themeBtn, #themeTool').forEach(b => b.onclick = () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));
  $$('#themeSeg button').forEach(b => b.onclick = () => setTheme(b.dataset.themePick));
  darkMQ.addEventListener('change', () => { if (store.get('theme', 'auto') === 'auto') applyTheme(); });

  /* ---------- tabs & mobile sheet ---------- */
  $$('.tabs button').forEach(b => b.onclick = () => {
    $$('.tabs button').forEach(x => x.setAttribute('aria-selected', x === b));
    $$('.tab-body').forEach(s => { s.hidden = s.id !== 'tab-' + b.dataset.tab; });
    if (b.dataset.tab === 'offline') renderRegions();
    $('#panel').classList.add('open');
  });
  $('#sheetHandle').onclick = () => { $('#panel').classList.toggle('open'); setTimeout(() => map.invalidateSize(), 250); };

  /* ---------- voice ---------- */
  const synth = window.speechSynthesis;
  function pickVoice() {
    if (!synth) return null;
    const vs = synth.getVoices();
    if (S.lang === 'ur') return vs.find(v => /^ur/i.test(v.lang)) || null;
    return vs.find(v => /^en-(PK|IN)/i.test(v.lang)) || vs.find(v => /^en-GB/i.test(v.lang)) || vs.find(v => /^en/i.test(v.lang)) || null;
  }
  function speak(text, force) {
    if (!synth || (!S.voice && !force)) return;
    const v = pickVoice();
    if (!v) return;                    // no voice for this language: text only
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.voice = v; u.lang = v.lang; u.rate = S.rate;
    synth.speak(u);
  }
  function voiceNote() {
    const n = $('#voiceNote');
    if (!synth) { n.textContent = t('voiceUnsupported'); return; }
    const v = pickVoice();
    n.textContent = v ? t('voiceOk', { v: `${v.name} (${v.lang})` }) : S.lang === 'ur' ? t('noUrduVoice') : t('voiceUnsupported');
    n.classList.toggle('warn', !v);
  }
  if (synth) synth.addEventListener?.('voiceschanged', voiceNote);
  $('#voiceToggle').checked = S.voice;
  $('#voiceToggle').onchange = e => { S.voice = e.target.checked; store.set('voice', S.voice); $('#navVoiceBtn').setAttribute('aria-pressed', S.voice); if (!S.voice && synth) synth.cancel(); };
  $('#voiceRate').value = S.rate; $('#voiceRateOut').textContent = (+S.rate).toFixed(1);
  $('#voiceRate').oninput = e => { S.rate = +e.target.value; store.set('rate', S.rate); $('#voiceRateOut').textContent = S.rate.toFixed(1); };
  $('#testVoiceBtn').onclick = () => { speak(t('voiceTest'), true); voiceNote(); };
  $('#navVoiceBtn').onclick = () => { $('#voiceToggle').checked = !S.voice; $('#voiceToggle').onchange({ target: $('#voiceToggle') }); };

  $('#motoFactor').value = S.motoFactor; $('#motoFactorOut').textContent = S.motoFactor.toFixed(2);
  $('#motoFactor').oninput = e => { S.motoFactor = +e.target.value; store.set('motoFactor', S.motoFactor); $('#motoFactorOut').textContent = S.motoFactor.toFixed(2); };
  $('#motoFactor').onchange = () => { if (S.result && S.mode === 'online') computeRoute(); };

  /* ---------- traffic ---------- */
  let trafficStamp = null, trafficError = false;
  const liveTraffic = () => S.mode === 'online' && hasTraffic();
  function updateTrafficMsg() {
    const m = $('#trafficMsg');
    if (!S.traffic) return;
    const crowd = !Backend.on ? t('trLiveNoServer') : crowdCount == null ? '' : crowdCount ? t('trLiveCount', { n: num(crowdCount) }) : t('trLiveNone');
    m.textContent = [t(liveTraffic() ? 'trafficNoPk' : 'trafficEstimate'), crowd].filter(Boolean).join(' ');
    $('#trafficCard').querySelector('.legend').hidden = false;
  }
  /* Estimated traffic, used when there is no live provider (no TomTom key, or offline).
     Not live data: city roads are coloured by the usual rush of that hour in Pakistani cities
     (morning office/school 8-10, school closing 13-15, evening 17-20; Sunday lighter), scaled by
     city size and distance from the centre, and by road type (motorways jam least). */
  const RUSH = [.05, .03, .03, .03, .05, .1, .2, .4, .8, .8, .5, .45, .5, .75, .75, .55, .6, .85, .9, .85, .6, .45, .3, .15];
  let cityGrid = null;
  const cell = (x, y) => Math.floor(x * 2) + ':' + Math.floor(y * 2);   // half-degree cells
  function cityPull(x, y) {                  // 0 outside cities, up to 1 in the centre of a big city
    if (!cityGrid) {
      const base = PK.data.base; if (!base) return 0;
      cityGrid = new Map();
      for (const [cx, cy, , , , pop] of base.places) {
        if (!(pop >= 1e5)) continue;
        const c = { x: cx, y: cy, R: (4 + 10 * Math.sqrt(pop / 1e6)) / 111, w: Math.min(1, .45 + .3 * Math.log10(pop / 1e5)) };
        for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
          const k = cell(c.x + i * .5, c.y + j * .5); cityGrid.has(k) ? cityGrid.get(k).push(c) : cityGrid.set(k, [c]);
        }
      }
    }
    let near = 0;
    for (const c of cityGrid.get(cell(x, y)) || []) {
      const d = Math.hypot((x - c.x) * Math.cos(y * Math.PI / 180), y - c.y);
      if (d < c.R) near = Math.max(near, c.w * (1 - d / c.R));
    }
    return near;
  }
  const rushNow = (d = new Date()) => RUSH[d.getHours()] * (d.getDay() === 0 ? .55 : 1);
  const jitterAt = (x, y) => .75 + .5 * ((Math.sin(x * 9301 + y * 4927) * 43758.5453) % 1 + 1) % 1;
  const CLASS = [.45, .9, 1, .9, .75];                  // motorway, trunk, primary, secondary, tertiary
  const levelOf = s => s < .5 ? 0 : s < .9 ? 1 : 2;     // free, moderate, heavy
  function estimatedTraffic() {
    const r1 = PK.data['roads-1'], r2 = PK.data['roads-2'];
    if (!PK.data.base || !r1) return null;
    const rush = rushNow();
    const lines = [[], [], []];                         // free, moderate, heavy
    for (const [cls, pts] of r1.concat(r2 || [])) for (let i = 1; i < pts.length; i++) {
      const [x1, y1] = pts[i - 1], [x2, y2] = pts[i];
      const near = cityPull((x1 + x2) / 2, (y1 + y2) / 2);
      if (!near) continue;
      lines[levelOf(rush * near * CLASS[cls] * jitterAt(x1, y1) * 1.1)].push([[y1, x1], [y2, x2]]);
    }
    const r = L.canvas({ padding: 0.3 }), g = L.layerGroup();
    [['t-free', 1.8, .55], ['gold', 3, .9], ['red', 3.5, .9]].forEach(([c, w, o], i) => {
      if (lines[i].length) L.polyline(lines[i], { renderer: r, interactive: false, color: css(c), weight: w, opacity: o }).addTo(g);
    });
    return g;
  }
  /* Traffic pins along the route: the route is cut into 500 m pieces, each gets the estimated level,
     and every stretch of moderate or heavy traffic (400 m or more) gets a pinned message with its
     length and the extra minutes it may cost (city speed 35 km/h; moderate 70%, heavy 45% of it).
     A stretch is at most 2.5 km, so a long slow road gets a pin every few km. */
  // live: cells from users (server/crowd.py). A piece with a live cell within 120 m of it uses the live speed
  // instead of the estimate, and its pin says "live".
  function routeTrafficStretches(coords, live = []) {
    if (!PK.data.base || !coords || coords.length < 2) return [];
    const rush = rushNow(), pieces = [];
    let acc = 0, start = 0;
    for (let i = 1; i < coords.length; i++) {
      acc += Offline.hav(coords[i - 1][0], coords[i - 1][1], coords[i][0], coords[i][1]);
      if (acc >= 500 || i === coords.length - 1) {
        const m = coords[Math.floor((start + i) / 2)];
        const part = coords.slice(start, i + 1);
        const near = live.filter(c => part.some(q => Offline.hav(c.lat, c.lon, q[0], q[1]) < 120));
        if (near.length) {
          const worst = near.reduce((x, y) => (y.kmh < x.kmh ? y : x));
          pieces.push({ from: start, to: i, len: acc, level: Math.max(...near.map(c => c.level)), live: true, kmh: worst.kmh, normal: worst.normal });
        } else {
          const sc = rush * cityPull(m[1], m[0]) * CLASS[2] * jitterAt(m[1], m[0]) * 1.1;
          pieces.push({ from: start, to: i, len: acc, level: levelOf(sc), live: false });
        }
        acc = 0; start = i;
      }
    }
    const v = 35 / 3.6;                                 // m/s, estimate: city speed
    const extraOf = p => p.live
      ? p.len / Math.max(p.kmh / 3.6, 1) - p.len / (p.normal / 3.6)
      : p.len / (v * (p.level === 2 ? .45 : .7)) - p.len / v;      // seconds
    const out = [];
    for (const p of pieces) {
      if (!p.level) continue;
      const last = out[out.length - 1];
      if (last && last.to === p.from && last.live === p.live && last.len + p.len <= 2500) {
        last.to = p.to; last.len += p.len; last.level = Math.max(last.level, p.level); last.extra += extraOf(p);
        if (p.live) last.kmh = Math.min(last.kmh, p.kmh);
      } else out.push({ ...p, extra: extraOf(p) });
    }
    return out.filter(s => s.live || s.len >= 400).map(s => ({ ...s, extra: Math.max(0, s.extra), at: coords[Math.floor((s.from + s.to) / 2)] }));
  }
  function drawRouteTraffic(coords) {
    const st = routeTrafficStretches(coords, routeLiveFor(coords));
    for (const s of st) {
      L.polyline(coords.slice(s.from, s.to + 1), { color: s.level === 2 ? css('red') : css('gold'), weight: 5, opacity: .95, interactive: false }).addTo(routeLayer);
      const title = s.live ? (s.level === 2 ? 'trPinLiveHeavy' : 'trPinLiveMod') : (s.level === 2 ? 'trPinHeavy' : 'trPinMod');
      const info = s.live ? t('trPinLiveInfo', { d: fmtDist(s.len), v: num(s.kmh), m: fmtTime(s.extra) }) : t('trPinInfo', { d: fmtDist(s.len), m: fmtTime(s.extra) });
      L.marker(s.at, { keyboard: false, interactive: false, zIndexOffset: 500,
        icon: L.divIcon({ className: 'tr-pin l' + s.level + (s.live ? ' live' : ''), iconSize: [0, 0],
          html: `<span><b>${esc(t(title))}</b>${esc(info)}</span>` }) }).addTo(routeLayer);
    }
    return st;
  }

  /* ---------- live traffic from users (server/crowd.py) ----------
     Opt-in ("Share my speed"). While navigating or running the driving check, the GPS position and
     speed go to the server every 30 s under a random trip id made new for each trip. The first 300 m
     of a trip are never sent, so the start (often home) stays private. */
  const PROBE = { trip: null, start: null, left: false, buf: [], last: null, timer: null };
  function probeFeed(p) {
    if (!S.shareSpeed || !Backend.on) return;
    const lat = p.coords.latitude, lon = p.coords.longitude, ts = p.timestamp || Date.now();
    if (!PROBE.trip) {
      PROBE.trip = Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join('');
      PROBE.start = [lat, lon];
    }
    const prev = PROBE.last;
    let v = p.coords.speed;
    if (v == null || v < 0) v = prev && ts > prev.t ? Offline.hav(prev.lat, prev.lon, lat, lon) / ((ts - prev.t) / 1000) : null;
    if (prev && ts - prev.t < 4000) return;            // one point every 4 s or more
    PROBE.last = { t: ts, lat, lon };
    if (!PROBE.left) { if (Offline.hav(PROBE.start[0], PROBE.start[1], lat, lon) < 300) return; PROBE.left = true; }
    if (v == null || v > 60) return;
    PROBE.buf.push({ t: ts, lat: +lat.toFixed(5), lon: +lon.toFixed(5), speed: +v.toFixed(2) });
    if (!PROBE.timer) PROBE.timer = setInterval(probeFlush, 30000);
  }
  function probeFlush() {
    if (!PROBE.buf.length || !PROBE.trip) return;
    const points = PROBE.buf.splice(0, 60);
    Backend.json('traffic/probe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trip: PROBE.trip, points }) })
      .catch(() => { /* no connection: these points are dropped, the next ones go later */ });
  }
  function probeEnd() {
    probeFlush();
    clearInterval(PROBE.timer);
    Object.assign(PROBE, { trip: null, start: null, left: false, buf: [], last: null, timer: null });
  }
  const bboxStr = b => [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()].map(v => v.toFixed(4)).join(',');
  // live cells along the selected route: fetched once per route, then the route is drawn again with them
  let routeLive = { key: null, cells: [] };
  function routeLiveFor(coords) {
    const key = coords.length + ':' + coords[0] + ':' + coords[coords.length - 1];
    if (routeLive.key === key) return routeLive.cells;
    routeLive = { key, cells: [] };
    if (Backend.on) Backend.json('traffic/live?bbox=' + bboxStr(L.latLngBounds(coords).pad(0.05)))
      .then(j => { if (routeLive.key !== key) return; routeLive.cells = j.cells; if (j.cells.length && S.result) renderResult(false); })
      .catch(() => {});
    return [];
  }
  // live layer on the map (traffic button on): every spot with users' data in view, refreshed every minute
  const crowdLayer = L.layerGroup().addTo(map);
  let crowdTimer = null, crowdSeq = 0, crowdCount = null;
  async function drawCrowd() {
    crowdLayer.clearLayers();
    if (!S.traffic || !Backend.on) { crowdCount = null; return; }
    const seq = ++crowdSeq;
    let j;
    try { j = await Backend.json('traffic/live?bbox=' + bboxStr(map.getBounds().pad(0.1))); } catch { return; }
    if (seq !== crowdSeq || !S.traffic) return;
    crowdLayer.clearLayers();
    const colour = [css('t-free'), css('gold'), css('red')];
    let pins = 0;
    for (const c of j.cells) {
      const tip = t('trLiveTip', { v: num(c.kmh), n: num(c.normal), c: num(c.trips), a: ago(Date.now() - c.age * 1000) });
      L.circleMarker([c.lat, c.lon], { radius: 6, color: css('paper-2'), weight: 1.5, fillColor: colour[c.level], fillOpacity: 1 })
        .bindTooltip(tip).addTo(crowdLayer);
      if (c.level && pins < 25 && !S.result) {            // with a route, its own pins show these spots
        pins++;
        L.marker([c.lat, c.lon], { keyboard: false, interactive: false, zIndexOffset: 400,
          icon: L.divIcon({ className: 'tr-pin live l' + c.level, iconSize: [0, 0],
            html: `<span><b>${esc(t(c.level === 2 ? 'trPinLiveHeavy' : 'trPinLiveMod'))}</b>${esc(tip)}</span>` }) }).addTo(crowdLayer);
      }
    }
    crowdCount = j.cells.filter(c => c.level).length;
    updateTrafficMsg();
  }
  let crowdMove = null;
  map.on('moveend', () => { if (!S.traffic) return; clearTimeout(crowdMove); crowdMove = setTimeout(drawCrowd, 400); });
  function setTraffic(on) {
    S.traffic = on;
    $('#trafficBtn').setAttribute('aria-pressed', on);
    $('#trafficCard').hidden = !on;
    clearInterval(trafficTimer);
    if (trafficLayer) { map.removeLayer(trafficLayer); trafficLayer = null; }
    trafficError = false;
    if (liveLayer) { map.removeLayer(liveLayer); liveLayer = null; }
    clearInterval(liveTimer);
    clearInterval(crowdTimer); crowdLayer.clearLayers(); crowdCount = null;
    if (on) { drawCrowd(); crowdTimer = setInterval(() => { if (!document.hidden) { drawCrowd(); routeLive.key = null; } }, 30000); }
    if (on) {
      // TomTom has no live traffic for Pakistan (checked Dec 2026: Lahore, Karachi, Islamabad give empty
      // tiles and no incidents), so the estimate is always drawn; TomTom tiles go on top when a key is set,
      // so real data shows up by itself if TomTom ever covers Pakistan.
      const draw = async () => {
        await pkFile('roads-2').catch(() => null);
        if (!S.traffic) return;
        const old = trafficLayer; trafficLayer = estimatedTraffic();
        if (trafficLayer) trafficLayer.addTo(map);
        if (old) map.removeLayer(old);
        updateTrafficMsg();
      };
      draw(); trafficTimer = setInterval(draw, 10 * 60000);   // the hour changes, so redraw every 10 minutes
    }
    if (on && liveTraffic()) {
      const tiles = () => S.trafficKey
        ? `https://api.tomtom.com/traffic/map/4/tile/flow/relative0/{z}/{x}/{y}.png?key=${encodeURIComponent(S.trafficKey)}&t=${Date.now()}`
        : `api/traffic/tile/{z}/{x}/{y}.png?t=${Date.now()}`;          // through the Python server
      const make = () => L.tileLayer(tiles(), { maxZoom: 19, opacity: .85, zIndex: 5 })
        .on('tileerror', () => { trafficError = true; updateTrafficMsg(); })
        .on('load', () => { trafficStamp = new Date(); trafficError = false; updateTrafficMsg(); });
      liveLayer = make().addTo(map);
      liveTimer = setInterval(() => { const old = liveLayer; liveLayer = make().addTo(map); setTimeout(() => map.removeLayer(old), 1500); }, 120000);
    }
    updateTrafficMsg();
    if (S.result) renderResult(false);
  }
  $('#trafficBtn').onclick = () => setTraffic(!S.traffic);
  $('#shareSpeed').checked = S.shareSpeed;
  $('#shareSpeed').onchange = e => { S.shareSpeed = e.target.checked; store.set('shareSpeed', S.shareSpeed); if (!S.shareSpeed) probeEnd(); };
  $('#trafficKey').value = S.trafficKey;
  $('#saveKeyBtn').onclick = () => {
    S.trafficKey = $('#trafficKey').value.trim(); store.set('trafficKey', S.trafficKey);
    banner(t('keySaved'), 'ok'); if (S.traffic) setTraffic(true);
    if (S.result) refreshRoads();
    autoRoads(true);
  };

  /* ---------- road conditions (live online, last known offline) ---------- */
  const num = s => (S.lang === 'ur' ? urduDigits(s) : String(s));
  const clock = ms => new Date(ms).toLocaleTimeString(S.lang === 'ur' ? 'ur-PK' : 'en-PK', { hour: '2-digit', minute: '2-digit' });
  function ago(ms) {
    const m = Math.round((Date.now() - ms) / 60000);
    if (m < 1) return t('agoNow');
    if (m < 60) return t('agoMin', { n: num(m) });
    const h = Math.round(m / 60);
    return h < 48 ? t('agoH', { n: num(h) }) : t('agoD', { n: num(Math.round(h / 24)) });
  }

  async function refreshRoads() {
    clearTimeout(roadTimer);
    const R = S.result;
    if (!R) return;
    const seq = ++roadSeq;
    if (S.mode === 'online' && navigator.onLine && hasTraffic()) {
      roadLive = { loading: true };
      renderRoads();
      const sel = R.routes[S.sel];
      const [inc, tt] = await Promise.allSettled([
        Roads.fetchIncidents(S.trafficKey, Roads.bboxOf(sel.coords)),
        S.profile === 'foot' ? Promise.resolve(null) : Roads.fetchTrafficTime(S.trafficKey, S.from, S.to, S.profile),
      ]);
      if (seq !== roadSeq) return;
      roadLive = {
        at: Date.now(),
        items: inc.status === 'fulfilled' ? inc.value : null,
        err: inc.status === 'rejected' ? (inc.reason.message === 'area' ? t('rcArea') : inc.reason.message) : null,
        time: tt.status === 'fulfilled' ? tt.value : null,
      };
      roadTimer = setTimeout(refreshRoads, 120000);     // live data: refresh every 2 minutes
    } else {
      roadLive = null;
    }
    renderRoads();
  }

  function renderRoads() {
    const R = S.result;
    incidentLayer.clearLayers();
    if (!R) return;
    const sel = R.routes[S.sel];
    const online = S.mode === 'online' && navigator.onLine;
    const list = $('#rcList'), note = $('#rcNote'), delay = $('#rcDelay'), stamp = $('#rcStamp');
    list.innerHTML = ''; delay.hidden = true; stamp.textContent = ''; note.className = 'note';

    const mine = Roads.alongRoute(photoReports(), sel.coords);
    if (online && !hasTraffic() && !mine.length) { note.textContent = t('rcNoKey'); return; }
    if (online && roadLive && roadLive.loading) { note.textContent = t('rcLoading'); return; }

    let items = null, live = false, asOf = null;
    const notes = [];
    if (online && roadLive) {
      if (roadLive.items) { items = roadLive.items; live = true; asOf = roadLive.at; }
      else { notes.push(t('rcErr', { msg: roadLive.err || '' })); note.className = 'note warn'; }
      if (roadLive.time) {
        const d = roadLive.time.delay;
        // TomTom answers 'no delay' for Pakistani roads because it has no traffic data there, so only a real delay is shown
        delay.textContent = d >= 60 ? t('rcDelay', { d: fmtTime(d), total: fmtTime(roadLive.time.total) }) : '';
        delay.className = 'rc-delay' + (d >= 300 ? ' bad' : '');
        delay.hidden = false;
      }
    }
    if (online && !hasTraffic()) items = [];                      // no key: only the user's own photo reports
    else if (!items) { const c = Roads.cached(); items = c.items; asOf = c.ts || null; }
    items = items.concat(photoReports());      // the user's own CNN-checked photos, kept on the device
    if (!live && !items.length) { notes.push(t('rcNoCache')); note.textContent = notes.join(' '); return; }

    const on = Roads.alongRoute(items, sel.coords);
    // road problems first, then by position along the route
    on.sort((a, b) => (b.roadProblem - a.roadProblem) || (a.along - b.along));
    stamp.textContent = live ? t('rcLive', { t: clock(asOf) }) : asOf ? t('rcOld', { ago: ago(asOf) }) : '';

    list.innerHTML = on.map((it, i) => {
      const where = it.photo ? t(it.shared ? 'rcShared' : 'rcMine', { p: Math.round(it.conf * 100) }) : [it.from, it.to].filter(Boolean).join(' → ') || it.desc;
      const meta = [t('rcAlong', { d: fmtDist(it.along) })];
      if (it.delay >= 60) meta.push('+' + fmtTime(it.delay));
      if (it.mag >= 1 && it.mag <= 3) meta.push(t('sev' + it.mag));
      if (!live || it.photo) meta.push(t('rcReported', { ago: ago(it.reported || it.seen) }));
      return `<li class="rc-item${it.roadProblem || it.cat === 'accident' ? ' prob' : ''}" data-i="${i}">
        <span class="rc-cat">${esc(t('inc_' + it.cat))}</span>
        <span class="rc-where">${esc(where)}</span>
        <span class="rc-meta">${esc(meta.join(' · '))}</span></li>`;
    }).join('');
    $$('#rcList .rc-item').forEach(li => li.onclick = () => { const it = on[+li.dataset.i]; map.setView(it.pts[0], 16); });

    for (const it of on) {
      if (it.photo) continue;                   // photo reports already have their own marker
      const bad = it.roadProblem || it.cat === 'accident';
      const label = `${t('inc_' + it.cat)}${it.desc ? ': ' + it.desc : ''}`;
      if (it.pts.length > 1) L.polyline(it.pts, { color: bad ? css('red') : css('gold'), weight: 7, opacity: live ? .8 : .45, dashArray: live ? null : '4 6' }).bindPopup(esc(label)).addTo(incidentLayer);
      L.circleMarker(it.pts[0], { radius: 7, color: css('route-casing'), weight: 2, fillColor: bad ? css('red') : css('gold'), fillOpacity: live ? 1 : .6 })
        .bindPopup(esc(label)).addTo(incidentLayer);
    }

    if (online && !hasTraffic()) { note.textContent = t('rcNoKey'); return; }
    notes.push(on.length ? t(live ? 'rcLiveNote' : 'rcOldNote') : t(live ? 'rcClear' : 'rcClearOld'));
    note.textContent = notes.join(' ');
    if (!live) note.className = 'note warn';
  }


  /* ---------- road photo check: CNN (js/cv.js) -> my own road reports ---------- */
  const PHOTO_KEY = 'photoReports', PHOTO_MAX_AGE = 30 * 864e5, PHOTO_MIN_CONF = 0.6;
  const photoLayer = L.layerGroup().addTo(map);
  let photoLast = null, photoSavedAt = 0;      // { label, conf, probs, ms } of the photo on screen
  let sharedReports = [];   // other users' photo reports, from the Python server
  function photoReports() {
    const now = Date.now(), mine = store.get(PHOTO_KEY, []).filter(r => now - r.seen < PHOTO_MAX_AGE);
    const ids = new Set(mine.map(r => r.serverId || r.id));
    return mine.concat(sharedReports.filter(r => !ids.has(r.id)));
  }
  /* Other users' reports are fetched every 20 s while driving (else every minute), so a pothole someone
     reports shows up for everyone almost at once. A new one in view or on your route also gives a message and a pulsing mark. */
  let sharedSeen = null, justNew = new Set();
  async function loadShared() {
    if (!Backend.on) return;
    let items;
    try { items = (await Backend.json('reports')).items; } catch { return; }      // keep the last list
    const mine = new Set(store.get(PHOTO_KEY, []).map(r => r.serverId).filter(Boolean));
    const fresh = sharedSeen ? items.filter(r => !sharedSeen.has(r.id) && !mine.has(r.id)) : [];
    sharedSeen = new Set(items.map(r => r.id));
    sharedReports = items;
    // my own shared reports that the server no longer has (fixed by others, or expired) go here too
    const ids = new Set(items.map(r => r.id)), mineAll = store.get(PHOTO_KEY, []);
    const keep = mineAll.filter(r => !r.serverId || ids.has(r.serverId) || Date.now() - r.seen < 120000);
    if (keep.length !== mineAll.length) store.set(PHOTO_KEY, keep);
    if (S.nav) navHazards(S.nav);
    const sel = S.result && S.result.routes[S.sel], b = map.getBounds();
    const near = fresh.filter(r => b.contains(r.pts[0]) || (sel && Roads.alongRoute([r], sel.coords).length));
    justNew = new Set(near.map(r => r.id));
    renderPhotoCard(); if (S.result) renderRoads();
    if (near.length) banner(near.length === 1 ? t('newReportOne', { c: t('inc_' + near[0].cat) }) : t('newReportMany', { n: num(near.length) }), 'warn', 8000);
  }
  // every 20 s while driving (navigation or the driving check), else every minute; not while the page is hidden
  let sharedAt = 0;
  setInterval(() => {
    const every = S.nav || BS.on ? 20000 : 60000;
    if (!document.hidden && Date.now() - sharedAt >= every - 500) { sharedAt = Date.now(); loadShared(); }
  }, 5000);
  addEventListener('online', loadShared);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) loadShared(); });
  function drawPhotoMarks() {
    photoLayer.clearLayers();
    for (const r of photoReports()) {
      const box = document.createElement('div');
      box.className = 'pm-pop';
      box.innerHTML = `<span>${esc(`${t('inc_' + r.cat)} · ${t(r.shared ? 'rcShared' : 'rcMine', { p: Math.round(r.conf * 100) })} · ${ago(r.seen)}`)}</span>
        <button type="button" class="btn btn-small">${esc(t('fixedBtn'))}</button>`;
      box.querySelector('button').onclick = () => { map.closePopup(); reportFixed(r, 'button'); };
      L.marker(r.pts[0], { icon: L.divIcon({ className: 'photo-mark ' + r.cat + (justNew.has(r.id) ? ' new' : ''), iconSize: [14, 14] }), keyboard: false })
        .bindPopup(box).addTo(photoLayer);
    }
  }
  /* "The road is fine now": from the Fixed button, or found by itself when a car passes the spot
     smoothly (driving check: no jolt) or the camera sees a normal road there. Shared reports get a
     vote on the server (2 users and it is gone for everyone); the user's own unshared ones go at once. */
  const VOTER = Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join('');
  const voted = new Set();
  async function reportFixed(r, how) {
    const sid = r.shared ? r.id : r.serverId;
    if (voted.has(r.id)) return;
    voted.add(r.id);
    let removed = !sid;
    if (sid && Backend.on) {
      try { removed = (await Backend.json(`reports/${encodeURIComponent(sid)}/fixed`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ voter: VOTER, how }) })).removed; }
      catch { voted.delete(r.id); return; }
    }
    if (!r.shared) { store.set(PHOTO_KEY, store.get(PHOTO_KEY, []).filter(x => x.id !== r.id)); removed = true; }
    if (removed) sharedReports = sharedReports.filter(x => x.id !== sid);
    renderPhotoCard(); if (S.result) renderRoads(); if (S.nav) navHazards(S.nav);
    if (how === 'button') banner(t(removed ? 'fixedGone' : 'fixedVote'), 'ok', 4000);
  }
  // report near a point (within m metres)
  const reportNear = (lat, lon, m) => photoReports().filter(r => Offline.hav(r.pts[0][0], r.pts[0][1], lat, lon) < m);
  function renderPhotoCard() {
    const all = photoReports(), n = all.filter(r => !r.shared).length, others = all.length - n;
    $('#photoCount').textContent = (n ? t('photoCount', { n: num(n) }) : t('photoNone')) + (others ? ' ' + t('photoShared', { n: num(others) }) : '');
    $('#photoClear').hidden = !n;
    drawPhotoMarks();
    if (typeof CV === 'undefined' || !CV.ready) { $('#photoNote').textContent = t('photoNoModel'); return; }
    if (!photoLast && Date.now() - photoSavedAt < 10000) { $('#photoNote').textContent = t('photoSaved'); return; }
    if (!photoLast) { $('#photoNote').textContent = t('photoInfo', { acc: Math.round(CV.info.accuracy * 100), pacc: Math.round(CV.info.problemAccuracy * 100) }); return; }
    const r = photoLast, bad = r.label !== 'normal', sure = r.conf >= PHOTO_MIN_CONF;
    const lab = $('#photoLabel');
    lab.textContent = t('photoResult', { c: t('cls_' + r.label), p: Math.round(r.conf * 100) });
    lab.className = 'pc-label' + (bad && sure ? ' bad' : '');
    $('#photoBars').innerHTML = CV.info.classes.map(c => {
      const p = Math.round(r.probs[c] * 100);
      return `<li class="${c === r.label ? 'top' : ''}"><span>${esc(t('cls_' + c))}</span><b>${p}%</b><i style="--w:${p}%"></i></li>`;
    }).join('');
    $('#photoActions').hidden = !(bad && sure);
    $('#photoNote').textContent = [!sure ? t('photoUnsure') : !bad ? t('photoNormalNote') : '', t(r.where === 'server' ? 'photoTimeServer' : 'photoTime', { ms: r.ms })].filter(Boolean).join(' ');
  }
  function setPhotoCard(on) {
    $('#photoCard').hidden = !on;
    $('#photoBtn').setAttribute('aria-pressed', on);
    if (on) renderPhotoCard();
  }
  $('#photoBtn').onclick = () => setPhotoCard($('#photoCard').hidden);
  $('#photoClose').onclick = () => setPhotoCard(false);
  $('#photoInput').onchange = e => {
    const f = e.target.files && e.target.files[0];
    if (!f || typeof CV === 'undefined' || !CV.ready) return;
    let img = $('#photoImg');
    if (!img) { img = new Image(); img.id = 'photoImg'; img.alt = ''; $('#photoBody').prepend(img); }
    if (img.src.startsWith('blob:')) URL.revokeObjectURL(img.src);
    img.onload = async () => {
      try {
        if (Backend.cv) {                                            // Python server (same model, numpy)
          const fd = new FormData(); fd.append('photo', f);
          photoLast = { ...(await Backend.json('cv/classify', { method: 'POST', body: fd })), where: 'server' };
        } else {
          $('#photoNote').textContent = t('photoChecking');
          await new Promise(r => setTimeout(r, 30));                  // let the message paint first
          photoLast = { ...CV.classify(img), where: 'device' };
        }
      } catch {
        try { photoLast = { ...CV.classify(img), where: 'device' }; }
        catch { photoLast = null; $('#photoNote').textContent = t('photoBadImg'); return; }
      }
      $('#photoBody').hidden = false;
      renderPhotoCard();
    };
    img.onerror = () => { photoLast = null; $('#photoBody').hidden = true; $('#photoActions').hidden = true; $('#photoNote').textContent = t('photoBadImg'); };
    img.src = URL.createObjectURL(f);
    e.target.value = '';
  };
  function savePhotoReport(lat, lon, auto) {
    const r = auto || photoLast; if (!r) return;
    const now = Date.now();
    const list = [{ id: 'photo-' + now, photo: true, cat: r.label, conf: r.conf, mag: 0, desc: '', from: '', to: '', delay: 0, length: 0,
      reported: now, seen: now, pts: [[+lat.toFixed(6), +lon.toFixed(6)]] }, ...photoReports()].slice(0, 200);
    store.set(PHOTO_KEY, list);
    if (Backend.on) {
      Backend.json('reports', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cat: r.label, conf: +r.conf.toFixed(4), lat, lon }) })
        .then(saved => { const l = store.get(PHOTO_KEY, []); if (l[0] && l[0].id === list[0].id) { l[0].serverId = saved.id; store.set(PHOTO_KEY, l); } loadShared(); })
        .catch(() => { /* kept on this device */ });
    }
    if (auto) { drawPhotoMarks(); if (S.result) renderRoads(); return; }
    photoLast = null;
    $('#photoBody').hidden = true; $('#photoActions').hidden = true;
    renderPhotoCard();
    photoSavedAt = Date.now();
    $('#photoNote').textContent = t('photoSaved');
    map.setView([lat, lon], Math.max(map.getZoom(), 15));
    if (S.result) renderRoads();
  }
  $('#photoHere').onclick = async () => {
    try { const p = await locate(); showMe(p); savePhotoReport(p.lat, p.lon); }
    catch (err) { banner(String(err), 'warn'); }
  };
  $('#photoCentre').onclick = () => { const c = map.getCenter(); savePhotoReport(c.lat, c.lng); };

  /* ---------- automatic road check: the camera stays on (phone on the dashboard / in hand), a frame is
     checked by the same CNN every few seconds, and a pothole or damaged road seen in 2 frames in a row
     (each at least 75% sure) is saved at the GPS position by itself. The same problem within 30 m in
     the last 2 minutes is not saved twice. Frames are never stored or uploaded, only the result. */
  const AUTO_MIN_CONF = 0.75, AUTO_GAP_MS = 1500;
  const AS = { on: false, stream: null, watch: null, pos: null, checked: 0, saved: 0, prev: null, recent: [] };
  function autoScanNote(extra) {
    $('#autoScanNote').textContent = AS.on
      ? t('autoScanRun', { n: num(AS.checked), s: num(AS.saved) }) + (AS.pos ? '' : ' ' + t('autoScanNoGps')) + (extra ? ' ' + extra : '')
      : (extra || t('autoScanInfo'));
  }
  async function classifyFrame(canvas) {
    if (Backend.cv) {
      try {
        const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.85));
        const fd = new FormData(); fd.append('photo', blob, 'frame.jpg');
        return await Backend.json('cv/classify', { method: 'POST', body: fd });
      } catch { /* fall back to the phone */ }
    }
    return CV.classify(canvas);
  }
  async function autoScanLoop() {
    const v = $('#autoScanVideo'), c = document.createElement('canvas');
    while (AS.on) {
      if (v.videoWidth) {
        c.width = v.videoWidth; c.height = v.videoHeight;
        c.getContext('2d').drawImage(v, 0, 0);
        let r = null;
        try { r = await classifyFrame(c); } catch { r = null; }
        if (!AS.on) break;
        if (r) {
          AS.checked++;
          const bad = r.label !== 'normal' && r.conf >= AUTO_MIN_CONF;
          let msg = t('autoScanLast', { c: t('cls_' + r.label), p: Math.round(r.conf * 100) });
          if (bad && AS.prev === r.label && AS.pos) {
            const now = Date.now(), { lat, lon } = AS.pos;
            AS.recent = AS.recent.filter(q => now - q.at < 120000);
            const dup = AS.recent.some(q => q.cat === r.label && Offline.hav(q.lat, q.lon, lat, lon) < 30);
            if (!dup) {
              savePhotoReport(lat, lon, r);
              AS.recent.push({ cat: r.label, lat, lon, at: now }); AS.saved++;
              msg = t('autoScanSavedOne', { c: t('cls_' + r.label) });
              renderPhotoCard();
            }
          }
          if (r.label === 'normal' && r.conf >= 0.8 && AS.pos) for (const rep of reportNear(AS.pos.lat, AS.pos.lon, 15)) reportFixed(rep, 'camera');
          AS.prev = bad ? r.label : null;
          autoScanNote(msg);
        }
      }
      await new Promise(res => setTimeout(res, AUTO_GAP_MS));
    }
  }
  async function autoScanStart() {
    if (typeof CV === 'undefined' || !CV.ready) { autoScanNote(t('photoNoModel')); return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { autoScanNote(t('autoScanNoCam')); return; }
    try {
      AS.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 640 } }, audio: false });
    } catch { autoScanNote(t('autoScanNoCam')); return; }
    const v = $('#autoScanVideo'); v.srcObject = AS.stream; v.hidden = false; await v.play().catch(() => {});
    Object.assign(AS, { on: true, checked: 0, saved: 0, prev: null, pos: null });
    if (navigator.geolocation) AS.watch = navigator.geolocation.watchPosition(
      p => { AS.pos = { lat: p.coords.latitude, lon: p.coords.longitude }; },
      () => { AS.pos = null; autoScanNote(); }, { enableHighAccuracy: true, maximumAge: 5000 });
    $('#autoScanBtn').textContent = t('autoScanStop'); $('#autoScanBtn').setAttribute('aria-pressed', 'true');
    autoScanNote();
    autoScanLoop();
  }
  function autoScanStop() {
    const wasOn = AS.on;
    AS.on = false;
    if (AS.stream) AS.stream.getTracks().forEach(tr => tr.stop());
    AS.stream = null;
    if (AS.watch != null) navigator.geolocation.clearWatch(AS.watch);
    AS.watch = null;
    const v = $('#autoScanVideo'); v.srcObject = null; v.hidden = true;
    $('#autoScanBtn').textContent = t('autoScanStart'); $('#autoScanBtn').setAttribute('aria-pressed', 'false');
    autoScanNote(wasOn ? t('autoScanDone', { n: num(AS.checked), s: num(AS.saved) }) : '');
  }
  /* ---------- automatic road check without the camera: phone motion sensor + GPS ----------
     A pothole gives the phone a sharp jolt; a broken road gives many small ones. While you drive
     (GPS speed at least 11 km/h, so picking up the phone at a stop does not count):
       - one jolt above 0.7 g          -> pothole, saved at the GPS position
       - shaking above 0.22 g (RMS) for 4 seconds -> damaged road
     The same problem within 30 m (pothole) or 60 m (damaged) in the last 2 minutes is not saved twice. */
  const JOLT = 7, ROUGH_RMS = 2.2, MIN_SPEED = 3;        // m/s², m/s², m/s
  const BS = { on: false, watch: null, pos: null, speed: 0, base: 9.81, win: [], lastJolt: 0, lastRough: 0, saved: 0, events: 0, recent: [], passing: new Set() };
  function bumpNote(extra) {
    $('#bumpNote').textContent = BS.on
      ? t('bumpRun', { s: num(BS.saved), v: num(Math.round(BS.speed * 3.6)) }) + (BS.pos ? '' : ' ' + t('autoScanNoGps')) + (extra ? ' ' + extra : '')
      : (extra || t('bumpInfo'));
  }
  function bumpSave(cat, conf, minGap) {
    const now = Date.now(); if (!BS.pos) return;
    const { lat, lon } = BS.pos;
    BS.recent = BS.recent.filter(q => now - q.at < 120000);
    if (BS.recent.some(q => q.cat === cat && Offline.hav(q.lat, q.lon, lat, lon) < minGap)) return;
    savePhotoReport(lat, lon, { label: cat, conf });
    BS.recent.push({ cat, lat, lon, at: now }); BS.saved++;
    renderPhotoCard();
    bumpNote(t('autoScanSavedOne', { c: t('cls_' + cat) }));
  }
  function onMotion(e) {
    const a = e.accelerationIncludingGravity; if (!a || a.x == null) return;
    BS.events++;
    const m = Math.hypot(a.x, a.y, a.z);
    BS.base += (m - BS.base) * 0.02;                     // slow average = gravity + phone holder
    const dev = Math.abs(m - BS.base), now = Date.now();
    BS.win.push([now, dev]); while (BS.win.length && now - BS.win[0][0] > 4000) BS.win.shift();
    if (BS.speed < MIN_SPEED) return;
    if (dev > JOLT && now - BS.lastJolt > 1500) {
      BS.lastJolt = now;
      bumpSave('pothole', Math.min(0.99, 0.6 + (dev - JOLT) / 20), 30);
    } else if (now - BS.lastRough > 4000 && BS.win.length > 20 && now - BS.win[0][0] > 3500) {
      // shaking most of the time, not one or two jolts: big jolts are capped, and 40% of the samples must shake
      const rms = Math.sqrt(BS.win.reduce((s, [, d]) => s + Math.min(d, 4) ** 2, 0) / BS.win.length);
      const share = BS.win.filter(([, d]) => d > 1.5).length / BS.win.length;
      if (rms > ROUGH_RMS && share >= 0.4) { BS.lastRough = now; bumpSave('damaged', Math.min(0.95, 0.5 + share / 2), 60); }
    }
  }
  /* Driving without a route (driving check on): a report within 200 m in front of the car, that is
     within 35 degrees of the direction of travel, is warned about once, by banner and voice. */
  const HAZ_AHEAD = 200;                 // metres: warn this far before a pothole or damaged road
  const bearing = (a, b) => {
    const r = Math.PI / 180, y = Math.sin((b.lon - a.lon) * r) * Math.cos(b.lat * r);
    const x = Math.cos(a.lat * r) * Math.sin(b.lat * r) - Math.sin(a.lat * r) * Math.cos(b.lat * r) * Math.cos((b.lon - a.lon) * r);
    return (Math.atan2(y, x) / r + 360) % 360;
  };
  const freeWarned = new Set();
  function freeDriveWarn(prev, pos) {
    if (BS.speed < MIN_SPEED || Offline.hav(prev.lat, prev.lon, pos.lat, pos.lon) < 3) return;
    const head = bearing(prev, pos);
    for (const r of reportNear(pos.lat, pos.lon, HAZ_AHEAD)) {
      if (freeWarned.has(r.id)) continue;
      const to = { lat: r.pts[0][0], lon: r.pts[0][1] }, d = Offline.hav(pos.lat, pos.lon, to.lat, to.lon);
      const diff = Math.abs(((bearing(pos, to) - head + 540) % 360) - 180);
      if (d > 15 && diff > 35) continue;                           // beside or behind the car
      freeWarned.add(r.id);
      const msg = t(r.cat === 'pothole' ? 'hzAheadPothole' : 'hzAheadDamaged', { d: fmtDist(Math.max(10, Math.round(d / 10) * 10)) });
      banner(msg, 'warn', 7000); speak(msg);
    }
  }
  async function bumpStart() {
    if (typeof DeviceMotionEvent === 'undefined' || !navigator.geolocation) { bumpNote(t('bumpNoSensor')); return; }
    // iPhone (and newer Chrome) ask first; if the answer is no, no motion arrives and the 3-second check below says so
    if (typeof DeviceMotionEvent.requestPermission === 'function') { try { await DeviceMotionEvent.requestPermission(); } catch { /* checked below */ } }
    Object.assign(BS, { on: true, pos: null, speed: 0, base: 9.81, win: [], saved: 0, events: 0 });
    let last = null;
    BS.watch = navigator.geolocation.watchPosition(p => {
      const pos = { lat: p.coords.latitude, lon: p.coords.longitude, at: p.timestamp };
      BS.speed = p.coords.speed != null ? p.coords.speed
        : last && pos.at > last.at ? Offline.hav(last.lat, last.lon, pos.lat, pos.lon) / ((pos.at - last.at) / 1000) : 0;
      if (!S.nav && last) freeDriveWarn(last, pos);
      last = pos; BS.pos = pos; bumpNote(); probeFeed(p);
      // passing over a reported spot without a jolt: the road may be fixed (checked 3 s after the closest point)
      if (BS.speed >= MIN_SPEED) for (const r of reportNear(pos.lat, pos.lon, 15)) {
        if (voted.has(r.id) || BS.passing.has(r.id)) continue;
        BS.passing.add(r.id);
        const at = Date.now();
        setTimeout(() => { BS.passing.delete(r.id); if (BS.on && BS.lastJolt < at - 2000) reportFixed(r, 'smooth'); }, 3000);
      }
    }, () => { BS.pos = null; bumpNote(); }, { enableHighAccuracy: true, maximumAge: 2000 });
    addEventListener('devicemotion', onMotion);
    $('#bumpBtn').textContent = t('bumpStop'); $('#bumpBtn').setAttribute('aria-pressed', 'true');
    bumpNote();
    setTimeout(() => { if (BS.on && !BS.events) { bumpStop(); bumpNote(t('bumpNoSensor')); } }, 3000);
  }
  function bumpStop() {
    const wasOn = BS.on;
    BS.on = false;
    removeEventListener('devicemotion', onMotion);
    if (BS.watch != null) navigator.geolocation.clearWatch(BS.watch);
    BS.watch = null;
    if (!S.nav) probeEnd();
    $('#bumpBtn').textContent = t('bumpStart'); $('#bumpBtn').setAttribute('aria-pressed', 'false');
    bumpNote(wasOn ? t('bumpDone', { s: num(BS.saved) }) : '');
  }
  $('#bumpBtn').onclick = () => (BS.on ? bumpStop() : bumpStart());
  bumpNote();

  $('#autoScanBtn').onclick = () => (AS.on ? autoScanStop() : autoScanStart());
  $('#photoClose').addEventListener('click', autoScanStop);
  autoScanNote();
  $('#photoClear').onclick = () => { store.set(PHOTO_KEY, []); renderPhotoCard(); if (S.result) renderRoads(); };


  /* ---------- automatic update of traffic + road reports every 12 hours ----------
     Live view (a route on screen) still refreshes every 2 minutes. This keeps the
     saved reports for downloaded cities and the map area at most 12 hours old, so
     offline warnings stay recent. Browsers run it only while the app is open: if
     12 hours passed while it was closed, it runs as soon as the app opens online. */
  const AUTO_EVERY = 12 * 36e5, AUTO_RETRY = 36e5;
  let autoBusy = false;
  function inTime(ms) {
    const m = Math.max(1, Math.round(ms / 60000));
    return m < 60 ? t('inMin', { n: num(m) }) : t('inH', { n: num(Math.round(m / 60)) });
  }
  function renderAutoNote() {
    const el = $('#autoNote'), a = store.get('roadAuto', null);
    el.className = 'note';
    $('#autoBtn').disabled = autoBusy || !hasTraffic() || !navigator.onLine;
    if (autoBusy) { el.textContent = t('autoRunning'); return; }
    if (!hasTraffic()) { el.textContent = t('autoNeed'); return; }
    if (!a || !a.at) { el.textContent = t('autoNever'); }
    else {
      const due = a.at + AUTO_EVERY - Date.now();
      el.textContent = t('autoLast', { ago: ago(a.at), n: num(a.n), a: num(a.areas), next: due > 0 ? inTime(due) : t('autoDue') });
    }
    if (!S.trafficKey && Backend.traffic) el.textContent += ' ' + t('autoServer');
    if (a && a.err) { el.textContent += ' ' + t('autoErr', { msg: a.err }); el.className = 'note warn'; }
  }
  async function autoRoads(force = false) {
    if (autoBusy || !navigator.onLine || !hasTraffic()) { renderAutoNote(); return; }
    const a = store.get('roadAuto', {}) || {};
    const now = Date.now();
    if (!force && ((a.at && now - a.at < AUTO_EVERY) || (a.failAt && now - a.failAt < AUTO_RETRY))) { renderAutoNote(); return; }
    autoBusy = true; renderAutoNote();
    const areas = [];
    try { for (const m of await Offline.listMeta()) { const r = Offline.REGIONS.find(x => x.id === m.id); if (r) areas.push(r.bbox); } } catch { /* no downloads */ }
    const v = map.getBounds(), view = [v.getSouth(), v.getWest(), v.getNorth(), v.getEast()];
    if (Roads.bboxKm2(view) <= 9500) areas.push(view);
    else { const c = map.getCenter(); areas.push([c.lat - .25, c.lng - .25, c.lat + .25, c.lng + .25]); }   // zoomed far out: ~55 km around the centre
    let n = 0, ok = 0, err = null;
    for (const bb of areas) {
      try { n += (await Roads.fetchIncidents(S.trafficKey, bb)).length; ok++; }
      catch (e) { err = e.message === 'area' ? t('rcArea') : e.message; }
    }
    store.set('roadAuto', ok ? { at: Date.now(), n, areas: ok, err: ok < areas.length ? err : null }
                             : { ...a, failAt: Date.now(), err: err || '—' });
    autoBusy = false;
    renderAutoNote();
    if (S.result) renderRoads();
  }
  $('#autoBtn').onclick = () => autoRoads(true);
  setInterval(() => autoRoads(), 15 * 60000);               // check every 15 min whether 12 h have passed
  document.addEventListener('visibilitychange', () => { if (!document.hidden) autoRoads(); });

  function renderServerNote() {
    const el = $('#serverNote'), i = Backend.info;
    if (!Backend.on || !i) { el.textContent = t(location.protocol === 'file:' ? 'serverNone' : 'serverOff'); return; }
    const yes = v => (v ? t('yes') : t('no'));
    el.textContent = t('serverOn', { traffic: yes(i.traffic), cv: yes(i.cv), eta: yes(i.eta) });
  }

  /* ---------- saved places ---------- */
  const saved = () => store.get('saved', { home: null, work: null, favs: [] });
  function savedMatches(q) {
    const s = saved(), ql = q.toLowerCase(), out = [];
    if (s.home && (t('home').toLowerCase().startsWith(ql) || 'home'.startsWith(ql))) out.push({ ...s.home, sub: t('home') });
    if (s.work && (t('work').toLowerCase().startsWith(ql) || 'work'.startsWith(ql))) out.push({ ...s.work, sub: t('work') });
    s.favs.forEach(f => { if (f.label.toLowerCase().includes(ql)) out.push({ ...f, sub: t('favourites') }); });
    return out;
  }
  function renderSaved() {
    const s = saved();
    $('#savedFixed').innerHTML = ['home', 'work'].map(k => `
      <div class="saved-card">
        <strong>${esc(t(k))}</strong>
        <span>${esc(s[k] ? s[k].label : t('notSet'))}</span>
        <div class="row">
          ${s[k] ? `<button type="button" class="btn btn-small btn-primary" data-go="${k}">${esc(t('go'))}</button>` : ''}
          <button type="button" class="btn btn-small" data-set="${k}">${esc(t('setFromDest'))}</button>
        </div>
      </div>`).join('');
    $('#favList').innerHTML = s.favs.length ? s.favs.map((f, i) => `
      <li class="fav"><span>${esc(f.label)}</span>
        <button type="button" class="btn btn-small btn-primary" data-fav="${i}">${esc(t('go'))}</button>
        <button type="button" class="btn btn-small btn-ghost" data-del="${i}">${esc(t('remove'))}</button></li>`).join('')
      : `<li class="muted">${esc(t('noFavs'))}</li>`;
  }
  function goTo(p) {
    $$('.tabs button')[0].click();
    setPoint('to', { lat: p.lat, lon: p.lon, label: p.label });
    if (S.from) computeRoute();
  }
  $('#tab-saved').addEventListener('click', e => {
    const d = e.target.dataset, s = saved();
    if (d.go) goTo(s[d.go]);
    else if (d.set) { if (!S.to) { banner(t('noDestYet'), 'warn'); return; } s[d.set] = { lat: S.to.lat, lon: S.to.lon, label: S.to.label }; store.set('saved', s); renderSaved(); }
    else if (d.fav) goTo(s.favs[+d.fav]);
    else if (d.del) { s.favs.splice(+d.del, 1); store.set('saved', s); renderSaved(); }
  });
  $('#saveDestBtn').onclick = () => {
    if (!S.to) return;
    const s = saved();
    if (!s.favs.some(f => f.lat === S.to.lat && f.lon === S.to.lon)) s.favs.unshift({ lat: S.to.lat, lon: S.to.lon, label: S.to.label });
    store.set('saved', s); renderSaved(); banner(t('savedDest'), 'ok');
  };

  /* ---------- offline regions UI ---------- */
  const busy = new Set();
  const progress = {};   // region id -> latest progress text
  async function renderRegions() {
    const metas = await Offline.listMeta().catch(() => []);
    const byId = Object.fromEntries(metas.map(m => [m.id, m]));
    $('#regionList').innerHTML = Offline.REGIONS.map(r => {
      const m = byId[r.id];
      const info = busy.has(r.id) ? `<span class="busy-text" id="rs-${r.id}">${esc(progress[r.id] || t('downloading'))}</span>`
        : m ? esc(t('downloaded', { date: new Date(m.date).toLocaleDateString(S.lang === 'ur' ? 'ur-PK' : 'en-GB'), size: fmtBytes(m.bytes), detail: t(m.detail === 'all' ? 'detailAll' : 'detailMain').split(' (')[0] }))
        : esc(t('notDownloaded'));
      return `<li class="region ${m ? 'has' : ''}">
        <div><strong>${esc(r[S.lang])}</strong><small>${info}</small></div>
        <div class="row">
          ${m ? `<button type="button" class="btn btn-small btn-ghost" data-show="${r.id}">${esc(t('show'))}</button>` : ''}
          <button type="button" class="btn btn-small ${m ? '' : 'btn-primary'}" data-dl="${r.id}" ${busy.has(r.id) ? 'disabled' : ''}>${esc(t(m ? 'update' : 'download'))}</button>
          ${m ? `<button type="button" class="btn btn-small btn-ghost" data-rm="${r.id}">${esc(t('del'))}</button>` : ''}
        </div></li>`;
    }).join('');
    if (navigator.storage && navigator.storage.estimate) {
      const e = await navigator.storage.estimate();
      $('#storageNote').textContent = t('storage', { used: fmtBytes(e.usage || 0), quota: fmtBytes(e.quota || 0) });
    }
  }
  $('#regionList').addEventListener('click', async e => {
    const d = e.target.dataset;
    if (d.show) { const r = Offline.REGIONS.find(x => x.id === d.show); map.fitBounds([[r.bbox[0], r.bbox[1]], [r.bbox[2], r.bbox[3]]]); }
    if (d.rm) { await Offline.remove(d.rm); renderRegions(); drawRoads(); }
    if (d.dl) {
      if (!navigator.onLine) { banner(t('dlNeedsOnline'), 'warn'); return; }
      const id = d.dl;
      busy.add(id); renderRegions();
      try {
        if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
        await Offline.download(id, $('#detailSelect').value, (step, i, n) => {
          progress[id] = t(step === 'roads' ? 'downloading' : step === 'places' ? 'downloadingPlaces' : 'processing') + (n ? ` ${i}/${n}` : '');
          const el = document.getElementById('rs-' + id);
          if (el) el.textContent = progress[id];
        });
        banner(t('dlDone', { r: regionName(id) }), 'ok');
        await drawRoads();
      } catch (err) {
        banner(t('dlFail', { msg: err.message }), 'err', 8000);
      } finally {
        busy.delete(id); delete progress[id]; renderRegions();
      }
    }
  });

  /* ---------- clear data ---------- */
  $('#clearBtn').onclick = async () => {
    if (!confirm(t('confirmClear'))) return;
    Object.keys(localStorage).filter(k => k.startsWith('hpm.')).forEach(k => localStorage.removeItem(k));
    await Offline.clearAll();
    if (window.caches) for (const k of await caches.keys()) if (k.startsWith('hpm-tiles')) await caches.delete(k);
    roadLayer.clearLayers();
    renderSaved(); renderRegions();
    banner(t('cleared'), 'ok');
  };

  /* ---------- navigation ---------- */
  function prepNav(route) {
    const c = route.coords, cum = [0];
    for (let i = 1; i < c.length; i++) cum.push(cum[i - 1] + Offline.hav(c[i - 1][0], c[i - 1][1], c[i][0], c[i][1]));
    // index of each step's location along the line (monotonic)
    let k = 0;
    const stepIdx = route.steps.map(st => {
      let best = k, bd = Infinity;
      for (let i = k; i < c.length; i++) {
        const d = Offline.hav(st.loc[0], st.loc[1], c[i][0], c[i][1]);
        if (d < bd) { bd = d; best = i; }
        if (bd < 2 && d > 200) break;
      }
      k = best; return best;
    });
    return { cum, stepIdx, total: cum[cum.length - 1] };
  }
  function snap(nav, lat, lon) {
    const c = nav.route.coords;
    let best = nav.idx, bd = Infinity, bt = 0;
    const lo = Math.max(0, nav.idx - 5), hi = Math.min(c.length - 1, nav.idx + 400);
    const cosLat = Math.cos(lat * Math.PI / 180);
    for (let i = lo; i < hi; i++) {
      const ax = c[i][1] * cosLat, ay = c[i][0], bx = c[i + 1][1] * cosLat, by = c[i + 1][0], px = lon * cosLat, py = lat;
      const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
      const tt = L2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2)) : 0;
      const qx = ax + tt * dx, qy = ay + tt * dy;
      const d = Math.hypot(px - qx, py - qy) * 111320;
      if (d < bd) { bd = d; best = i; bt = tt; }
    }
    return { idx: best, along: nav.cum[best] + bt * (nav.cum[best + 1] - nav.cum[best] || 0), off: bd };
  }
  function pointAt(nav, dist) {
    const { cum } = nav, c = nav.route.coords;
    let i = nav.idx;
    while (i < cum.length - 2 && cum[i + 1] < dist) i++;
    const seg = cum[i + 1] - cum[i] || 1, f = Math.min(1, (dist - cum[i]) / seg);
    return { lat: c[i][0] + (c[i + 1][0] - c[i][0]) * f, lon: c[i][1] + (c[i + 1][1] - c[i][1]) * f };
  }

  const FAR = { car: 400, moto: 300, foot: 60 }, NEAR = { car: 70, moto: 50, foot: 15 };
  /* Road problems on the route while navigating: each one is pinned on the map with a message, and
     200 m before it (100 m walking) a banner and the voice say "Pothole ahead, slow down". */
  const hazardLayer = L.layerGroup().addTo(map);
  function navHazards(n) {
    const c = n.route.coords;
    n.hazards = [];
    for (const r of photoReports()) {
      const [la, lo] = r.pts[0];
      let best = -1, bd = 30;
      for (let i = 0; i < c.length; i++) { const d = Offline.hav(la, lo, c[i][0], c[i][1]); if (d < bd) { bd = d; best = i; } }
      if (best >= 0) n.hazards.push({ r, along: n.cum[best] });
    }
    drawHazards(n);
  }
  function drawHazards(n) {
    hazardLayer.clearLayers();
    for (const h of n.hazards || []) {
      if (h.along < n.along - 20) continue;                       // already passed
      L.marker(h.r.pts[0], { keyboard: false, interactive: false, zIndexOffset: 600,
        icon: L.divIcon({ className: 'tr-pin hz l' + (h.r.cat === 'pothole' ? 2 : 1), iconSize: [0, 0],
          html: `<span><b>${esc(t(h.r.cat === 'pothole' ? 'hzPothole' : 'hzDamaged'))}</b>${esc(t('hzSlow'))}</span>` }) }).addTo(hazardLayer);
    }
  }
  function checkHazards(n) {
    const ahead = S.profile === 'foot' ? 100 : HAZ_AHEAD;
    let changed = false;
    for (const h of n.hazards || []) {
      const d = h.along - n.along;
      if (d < -20 && !h.passed) { h.passed = true; changed = true; }
      if (d >= 0 && d <= ahead && !h.warned) {
        h.warned = true;
        const msg = t(h.r.cat === 'pothole' ? 'hzAheadPothole' : 'hzAheadDamaged', { d: fmtDist(Math.max(10, Math.round(d / 10) * 10)) });
        banner(msg, 'warn', 7000); speak(msg);
      }
    }
    if (changed) drawHazards(n);
  }
  function startNav(sim) {
    if (!S.result) return;
    const route = S.result.routes[S.sel];
    S.nav = { lastFix: Date.now(), route, ...prepNav(route), idx: 0, along: 0, next: 1, said: {}, offCount: 0, sim, watch: null, timer: null };
    navHazards(S.nav);
    // by car or motorcycle the jolt check runs by itself for the whole trip: potholes are found and
    // fixed roads noticed without pressing anything (phones only; a laptop has no motion sensor)
    if (!sim && S.profile !== 'foot' && !BS.on) { BS.auto = true; bumpStart(); }
    document.body.classList.add('navigating');
    $('#navTop').hidden = false; $('#navBottom').hidden = false;
    $('#navVoiceBtn').setAttribute('aria-pressed', S.voice);
    $('#panel').classList.remove('open');
    map.closePopup();
    setTimeout(() => map.invalidateSize(), 50);
    speak(instruction(route.steps[0]) + '. ' + (route.steps[1] ? instruction(route.steps[1]) : ''));
    S.nav.said['far1'] = true;
    if (sim) {
      const speed = { car: 14, moto: 12, foot: 1.4 }[S.profile] * 6;   // 6x real time
      S.nav.timer = setInterval(() => {
        const n = S.nav; if (!n) return;
        const p = pointAt(n, Math.min(n.total, n.along + speed * 0.25));
        onPosition(p.lat, p.lon);
      }, 250);
    } else {
      if (!navigator.geolocation) { banner(t('gpsUnsupported'), 'err'); return stopNav(); }
      S.nav.watch = navigator.geolocation.watchPosition(
        p => { onPosition(p.coords.latitude, p.coords.longitude); probeFeed(p); },
        e => { if (Date.now() - (S.nav?.lastFix || 0) > 10000) banner(geoError(e), 'warn', 6000); },   // ignore brief GPS hiccups
        { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
    }
    banner(t('navStarted'), 'ok', 2000);
    navUpdateUI();
  }
  function stopNav() {
    const n = S.nav; if (!n) return;
    if (n.watch !== null) navigator.geolocation.clearWatch(n.watch);
    clearInterval(n.timer);
    S.nav = null;
    if (!BS.on) probeEnd();
    hazardLayer.clearLayers();
    if (BS.auto) { BS.auto = false; if (BS.on) bumpStop(); }
    if ($('#banner').classList.contains('change')) $('#banner').hidden = true;   // the change notice belongs to this trip
    document.body.classList.remove('navigating');
    $('#navTop').hidden = true; $('#navBottom').hidden = true;
    if (synth) synth.cancel();
    setTimeout(() => map.invalidateSize(), 50);
  }
  $('#navBtn').onclick = () => startNav(false);
  $('#simBtn').onclick = () => startNav(true);
  $('#stopNavBtn').onclick = stopNav;

  async function onPosition(lat, lon) {
    const n = S.nav; if (!n) return;
    n.lastFix = Date.now();
    showMe({ lat, lon });
    const s = snap(n, lat, lon);
    if (s.off > 50 && !n.sim) {
      if (++n.offCount >= 3 && !n.rerouting) {
        n.rerouting = true;
        banner(t('offRoute'), 'warn', 3000); speak(t('offRoute'));
        S.from = { lat, lon, label: t('myPos') };
        $('#fromInput').value = S.from.label;
        setMarker('from', S.from);
        await computeRoute();
        if (S.nav && S.result) {
          const route = S.result.routes[0]; S.sel = 0;
          Object.assign(S.nav, { route, ...prepNav(route), idx: 0, along: 0, next: 1, said: {}, offCount: 0, rerouting: false });
          navHazards(S.nav);
          banner(t('rerouted'), 'change', 0);   // stays until the rider dismisses it
        }
        return;
      }
    } else n.offCount = 0;
    n.idx = s.idx; n.along = Math.max(n.along, s.along);
    while (n.next < n.route.steps.length - 1 && n.cum[n.stepIdx[n.next]] <= n.along + 5) n.next++;
    const st = n.route.steps[n.next];
    const toStep = n.cum[n.stepIdx[n.next]] - n.along;
    const remain = n.total - n.along;
    if (remain < 20 || (n.next === n.route.steps.length - 1 && toStep < 20)) {
      stopNav(); speak(t('arrived')); banner(t('arrived'), 'ok', 6000);
      return;
    }
    checkHazards(n);
    const far = FAR[S.profile], near = NEAR[S.profile];
    if (toStep <= far && toStep > near * 2 && !n.said['far' + n.next]) {
      n.said['far' + n.next] = true;
      speak(t('inDist', { d: fmtDist(toStep), i: instruction(st) }));
    } else if (toStep <= near && !n.said['near' + n.next]) {
      n.said['near' + n.next] = n.said['far' + n.next] = true;
      speak(instruction(st));
    }
    // Jump to street zoom once, then only pan: panning during a zoom animation leaves Leaflet stuck mid-zoom
    if (map.getZoom() < 16) map.setView([lat, lon], 17, { animate: false });
    else map.panTo([lat, lon], { animate: true, duration: .25 });
    navUpdateUI(toStep, remain);
  }
  function navUpdateUI(toStep, remain) {
    const n = S.nav; if (!n) return;
    if (toStep === undefined) { toStep = n.cum[n.stepIdx[n.next]] - n.along; remain = n.total - n.along; }
    const st = n.route.steps[n.next], after = n.route.steps[n.next + 1];
    // Signature motion: a new turn is "set" like a fresh headline (state indication, once per turn)
    if (n.shown !== n.next) {
      if (n.shown !== undefined) {
        const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
        $('.nav-text').animate(reduce
          ? [{ opacity: 0 }, { opacity: 1 }]
          : [{ opacity: 0, transform: 'translateY(6px)', clipPath: 'inset(0 0 100% 0)' }, { opacity: 1, transform: 'none', clipPath: 'inset(0 0 0 0)' }],
          { duration: 240, easing: 'cubic-bezier(.23, 1, .32, 1)' });
      }
      n.shown = n.next;
    }
    $('#navArrow').innerHTML = arrowSvg(arrowFor(st));
    const d = fmtDist(Math.max(0, toStep));
    $('#navDist').textContent = S.lang === 'ur' ? urduDigits(d) : d;
    // Signature: the turn is set as a bilingual headline, Urdu over English
    $('#navUr').textContent = urduDigits(inLang('ur', () => instruction(st)));
    $('#navEn').textContent = inLang('en', () => instruction(st));
    $('#navThen').textContent = after ? t('then', { i: instruction(after) }) : '';
    const avg = n.route.duration / Math.max(1, n.total);
    // Arrival clock: in Urdu, Urdu digits and صبح/شام, isolated with <bdi> so the bidi order can't split it
    const at = new Date(Date.now() + remain * avg * 1000);
    const ur = S.lang === 'ur';
    const clock = ur
      ? `${urduDigits(at.getHours() % 12 || 12)}:${urduDigits(String(at.getMinutes()).padStart(2, '0'))} ${at.getHours() < 12 ? 'صبح' : 'شام'}`
      : at.toLocaleTimeString('en-PK', { hour: 'numeric', minute: '2-digit' });
    const left = t('remaining', { d: fmtDist(remain), t: fmtTime(remain * avg) });
    $('#navRemaining').innerHTML = `<span>${esc(ur ? urduDigits(left) : left)}</span><span class="nav-eta"> · <span class="eta-word">${esc(t('arrive', { t: '' }).trim())}</span> <bdi>${esc(clock)}</bdi></span>`;
  }

  /* ---------- service worker ---------- */
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  /* ---------- init ---------- */
  applyTheme(false);
  setProfile(S.profile, false);
  setPref(S.pref, false);
  applyLang();
  setMode(S.mode, true);
  Backend.ready.then(() => {
    renderServerNote();
    renderAutoNote();
    if (S.traffic) setTraffic(true);
    loadShared();
    setTimeout(() => autoRoads(), 1500);                             // on open: update if 12 h have passed
  });                     // on open: update if 12 h have passed
})();
