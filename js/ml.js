/* ML travel-time estimate in the browser.
   Runs the models trained in ml/ (Python): a deep neural network (TensorFlow/Keras)
   and a linear regression (scikit-learn). Weights come from js/ml-model.js.
   No server and no library: a forward pass is a few loops, so it works offline. */
const ML = (() => {
  const M = window.ETA_MODEL || null;
  const CITY_IDS = ['isb', 'lhr', 'khi', 'pew', 'mux', 'fsd', 'qta'];
  const TURN_MODS = new Set(['left', 'right', 'sharp left', 'sharp right', 'uturn']);
  const ROUND = new Set(['roundabout', 'rotary', 'roundabout turn']);

  function cityOf(lat, lon) {
    const r = Offline.REGIONS.find(r => lat >= r.bbox[0] && lat <= r.bbox[2] && lon >= r.bbox[1] && lon <= r.bbox[3]);
    return r ? r.id : null;
  }

  // Same features as ml/features.py
  function features(route, mode) {
    const a = route.coords[0], b = route.coords[route.coords.length - 1];
    const routeKm = route.distance / 1000;
    const straightKm = Offline.hav(a[0], a[1], b[0], b[1]) / 1000;
    const steps = route.steps || [];
    const turns = steps.filter(s => s.type !== 'depart' && s.type !== 'arrive' && TURN_MODS.has(s.modifier)).length;
    const rounds = steps.filter(s => ROUND.has(s.type)).length;
    const city = cityOf(a[0], a[1]);
    const f = {
      route_km: routeKm, log_route_km: Math.log1p(routeKm), straight_km: straightKm,
      detour: routeKm / Math.max(straightKm, 0.05), turns, turns_per_km: turns / Math.max(routeKm, 0.1),
      roundabouts: rounds, is_car: mode === 'car' ? 1 : 0,
    };
    f.car_km = f.route_km * f.is_car; f.foot_km = f.route_km * (1 - f.is_car); f.car_turns = f.turns * f.is_car;
    CITY_IDS.forEach(c => { f['city_' + c] = city === c ? 1 : 0; });
    return M.features.map(k => f[k]);
  }

  function dnn(x) {
    const d = M.dnn;
    let v = x.map((xi, i) => (xi - d.mean[i]) / d.std[i]);
    for (const L of d.layers) {
      const out = L.b.slice();
      for (let i = 0; i < v.length; i++) { const vi = v[i], row = L.w[i]; for (let j = 0; j < out.length; j++) out[j] += vi * row[j]; }
      v = L.act === 'relu' ? out.map(z => (z > 0 ? z : 0)) : out;
    }
    return Math.max(0, Math.expm1(v[0]));
  }

  const linear = x => Math.max(0, x.reduce((s, xi, i) => s + xi * M.linear.coef[i], M.linear.intercept));

  /* Minutes for a route. Motorcycle = the car model × the app's motorcycle factor. */
  function predict(route, profile, motoFactor) {
    if (!M || !route || !route.coords || route.coords.length < 2) return null;
    const mode = profile === 'foot' ? 'foot' : 'car';
    const x = features(route, mode);
    const k = profile === 'moto' ? motoFactor : 1;
    return { dnn: dnn(x) * k, linear: linear(x) * k };
  }

  return { ready: !!M, predict, info: M && { trainedOn: M.trainedOn, metrics: M.metrics } };
})();
