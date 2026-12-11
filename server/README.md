# Python backend (FastAPI)

The app runs without it (public services directly, or on the device offline). With it:

- search and routes are **cached** (SQLite) and Nominatim's 1-request-per-second rule is kept for everyone together;
- every route comes back with the **AI travel time** computed in Python;
- the **TomTom key stays on the server**: the browser never sees it;
- **every 12 hours** the server fetches traffic and road reports for all 7 cities (APScheduler), even when no one has the app open;
- the **road photo check** runs in Python (numpy), and photo reports are **shared between users**.

## Run

```
cd pakistan-maps
pip install -r server/requirements.txt
set TOMTOM_KEY=your-key          (PowerShell: $env:TOMTOM_KEY="your-key"; optional)
python -m server
```

Open http://127.0.0.1:8000. Settings → *Python server* shows what is connected.
API docs (made by FastAPI): http://127.0.0.1:8000/docs

| Variable | Default | |
|---|---|---|
| `TOMTOM_KEY` | empty | live traffic, road problems, 12-hour job |
| `HPM_HOST`, `HPM_PORT` | 127.0.0.1, 8000 | where it listens |
| `HPM_DATA` | `server/data` | folder of the SQLite file |
| `HPM_STARTUP_REFRESH` | 1 | 0 = do not fetch at start-up even if 12 h passed |

## API

| Method | Path | What it does |
|---|---|---|
| GET | `/api/health` | traffic / photo model / AI time available, job status |
| GET | `/api/search?q=&lang=` | place search, Pakistan only (Nominatim, cached 7 days) |
| GET | `/api/reverse?lat=&lon=&lang=` | name of a point |
| GET | `/api/route?profile=car\|foot\|moto&from=lat,lon&to=lat,lon` | OSRM route, cached 1 h, plus `eta: {dnn, linear}` minutes |
| GET | `/api/roads/incidents?bbox=s,w,n,e` | TomTom road problems (live, 2-min cache); last known if TomTom fails |
| GET | `/api/roads/traffic-time?from=&to=&profile=` | live delay because of traffic |
| GET | `/api/traffic/tile/{z}/{x}/{y}.png` | traffic-flow map tile (key added on the server) |
| POST | `/api/cv/classify` (form field `photo`) | road photo → normal / pothole / damaged |
| GET / POST | `/api/reports` | shared photo reports (30 days; inside Pakistan; 30 per hour per user) |
| GET / POST | `/api/jobs`, `/api/jobs/roads` | 12-hour job status / run it now |

## Files

| File | |
|---|---|
| `main.py` | FastAPI app: endpoints, input checks, serves the web app |
| `config.py` | settings (environment variables), city boxes |
| `db.py` | SQLite: `http_cache`, `incidents`, `reports`, `jobs` |
| `net.py` | outgoing HTTP with cache and polite rate limit |
| `geo.py` | Nominatim search, OSRM routes (+ motorcycle without motorways) |
| `eta.py` | AI travel time: same DNN + linear regression as `js/ml.js`, read from `js/ml-model.js` |
| `traffic.py` | TomTom incidents, travel time, flow tiles; stores reports |
| `vision.py` | road photo CNN in numpy, read from `js/cv-model.js` |
| `reports.py` | shared photo reports |
| `jobs.py` | APScheduler: every 12 h all cities; daily clean-up |
| `tests/test_api.py` | 14 tests, outside services mocked: `python -m pytest server/tests -q` |

The models are read from the same files the browser uses (`js/ml-model.js`, `js/cv-model.js`),
so the server and the offline app always give the same answers.
