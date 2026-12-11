# Hybrid Pakistan Maps

A university prototype of a navigation website for Pakistan, built from the *Hybrid Pakistan Mapping System* project blueprint.
Plain HTML, CSS and JavaScript. No build step, no backend, no API keys needed (traffic is optional).

| Blueprint feature | Where it lives |
|---|---|
| Map of Pakistan (Leaflet, Esri World Street Map tiles) | `js/app.js` → `map` |
| Built-in map of Pakistan that works with no internet: country, 7 provinces, 168 districts, 896 cities and towns, 26,275 villages, motorways to tertiary roads | `data/pk/*.json`, drawn by `drawPkBase()` |
| Search (Nominatim, limited to Pakistan) | `js/app.js` → `search()` |
| Online routing (OSRM) with alternatives | `js/app.js` → `osrm()`, `computeRoute()` |
| Shortest / fastest | `pick()` online, A* cost function offline |
| Walking / motorcycle / car comparison | `computeRoute()` asks for all three; comparison cards in `renderResult()` |
| Offline routing (real, in the browser) | `js/offline.js`: downloads a city road network, stores it in IndexedDB, routes with A* |
| Offline map display | `sw.js` caches tiles you have viewed; downloaded roads are drawn as a vector layer |
| Live traffic | Optional TomTom traffic-flow layer (Settings → API key). Without a key the app says traffic is unavailable |
| English / Urdu with right-to-left layout | `js/i18n.js`, `applyLang()` |
| Voice directions | Browser `speechSynthesis`, `speak()` |
| Turn-by-turn navigation, re-routing, arrival | `startNav()`, `onPosition()` |
| Simulated trip (for demos without GPS) | "Simulate trip" button |
| Saved places (home, work, favourites) | Saved tab, stored in `localStorage` |
| Privacy: clear all data | Settings → Clear all saved data |

## Run it

Location, offline caching and voice need a real web server (not double-clicking the file).

- **Python backend (recommended):** in this folder run `pip install -r server/requirements.txt`, then `python -m server`, and open http://127.0.0.1:8000. Set `TOMTOM_KEY` first for live traffic. See [server/README.md](server/README.md).
- **Without the backend:** `python -m http.server 5520` (or VS Code Live Server) and open http://localhost:5520. The app then calls the public services directly.

## Demo script (about 3 minutes)

1. Route tab → click **Faisal Mosque → Centaurus Mall** under *Try a route*. Show the three travel-time cards; click Walking, then Car.
2. Switch **Fastest / Shortest**.
3. Click **اردو** at the top right. The whole layout flips right-to-left.
4. Click **Simulate trip**. The next turn appears as a headline: Urdu on top, English underneath. Voice speaks if your computer has the voice installed.
5. Offline maps tab → **Download** *Islamabad & Rawalpindi* (1–3 minutes, depending on the public servers).
6. Click **Offline** at the top, then calculate the same route. It is now calculated on your computer, with no server. You can also turn on airplane mode.

## Things to know

- **Public servers.** Search (Nominatim), routing (routing.openstreetmap.de) and map data downloads (Overpass) use free public servers with usage limits. They can be slow or busy; the region download tries several mirrors automatically. A production version should host its own OSRM/Overpass.
- **Motorcycle times** online use the car road network without motorways (motorcycles are not allowed on M-series motorways) multiplied by a factor you can change in Settings. They are labelled as an estimate. Offline, a separate motorcycle speed profile is used.
- **Urdu voice** needs an Urdu text-to-speech voice installed on the device (Windows: Settings → Time & language → Speech → Add voices → Urdu). Without one, Urdu directions are shown as text only and the Settings tab says so.
- **Streets.** The built-in map includes main roads down to tertiary. Every small street of Pakistan would be several hundred MB, so streets come from the online tiles, or from the per-city download in the Offline maps tab.
- **Traffic.** No free traffic API covers Pakistan well. With a TomTom key, the traffic-flow layer is shown with an update time. ETAs are not traffic-adjusted.

## Files

| File | Contents |
|---|---|
| `index.html` | Page structure |
| `css/app.css` | All styling ("Sabz" design: Pakistani green, navy, red and yellow; light and dark theme) |
| `js/i18n.js` | Every English and Urdu string |
| `js/offline.js` | Region download, IndexedDB storage, road graph, A* routing, turn instructions, offline search |
| `js/app.js` | Map, search, online routing, results, navigation, voice, traffic, saved places, settings |
| `sw.js` | Service worker: app shell offline, cache of viewed map tiles |
| `js/backend.js` | Finds the Python backend; when present, search, routes, traffic, photo check and reports go through it |
| `data/pk/` | Built-in Pakistan map: `base.json` (outline, provinces, districts, cities), `roads-1.json` (motorway, trunk, primary), `roads-2.json` (secondary, tertiary; shown from zoom 9), `places.json` (villages; shown from zoom 11) |
| `tools/build_pk_osm.py` | Rebuilds `data/pk/` from a Geofabrik extract: `pip install osmium`, download `pakistan-latest.osm.pbf`, run `python tools/build_pk_osm.py pakistan-latest.osm.pbf` (about 12 minutes) |
| `server/` | Python backend (FastAPI, SQLite, APScheduler): caching, AI time, TomTom key, 12-hour update, photo check, shared reports |

Map data © OpenStreetMap contributors (ODbL).
