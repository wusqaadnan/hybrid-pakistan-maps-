/* Python backend (server/, FastAPI). When the app is opened from that server, search,
   routing, traffic, road reports and the photo check go through it: it caches answers,
   keeps the TomTom key, runs the 12-hour update and shares road reports between users.
   Without it (or offline) the app works as before: public APIs directly, or on the device. */
const Backend = (() => {
  const st = { up: false, info: null };
  async function check() {
    if (location.protocol === 'file:') return st;
    try {
      const c = new AbortController(), timer = setTimeout(() => c.abort(), 3000);
      const r = await fetch('api/health', { signal: c.signal, cache: 'no-store' });
      clearTimeout(timer);
      if (r.ok) { st.info = await r.json(); st.up = st.info.ok === true; }
    } catch { st.up = false; }
    return st;
  }
  const ready = check();

  async function json(path, opts) {
    const r = await fetch('api/' + path, opts);
    if (!r.ok) {
      let msg = 'HTTP ' + r.status;
      try { msg = (await r.json()).detail || msg; } catch { /* not JSON */ }
      throw new Error(msg);
    }
    return r.json();
  }

  return {
    ready, check, json,
    get on() { return st.up && navigator.onLine; },
    get info() { return st.info; },
    get traffic() { return st.up && navigator.onLine && !!(st.info && st.info.traffic); },
    get cv() { return st.up && navigator.onLine && !!(st.info && st.info.cv); },
  };
})();
