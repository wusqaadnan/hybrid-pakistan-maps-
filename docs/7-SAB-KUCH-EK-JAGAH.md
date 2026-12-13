# 7. Sab kuch ek jagah: kya kya use hua

Is project mein jo bhi library, API, tool aur backend ka kaam hua, sab is ek page par hai. Tafseel ke liye docs 1–6 dekhein.

---

## 1. Browser app (frontend)

| Cheez | Kis liye |
|---|---|
| HTML, CSS, JavaScript (koi framework nahi) | Poori website |
| Leaflet 1.9.4 | Map dikhana, zoom, raaste ki lines, canvas par sadkein |
| Google Fonts: Libre Franklin, Noto Nastaliq Urdu | English aur Urdu likhai |
| CSS custom properties (variables) | Bright aur dark theme ("Sabz": hara, navy, laal, peela) |
| Geolocation API | GPS location |
| Web Speech API (`speechSynthesis`) | Awaaz mein rehnumai |
| IndexedDB | Download kiye gaye shehron ka road network |
| localStorage | Settings, zubaan, theme, saved jagahein |
| Service Worker (`sw.js`) | Internet ke baghair app khulna, tiles cache karna |
| Fetch API | Server aur public APIs se data lena |

**App ki JS files:** `app.js` (map, routing, navigation), `offline.js` (A*, IndexedDB), `i18n.js` (English/Urdu), `ml.js` + `ml-model.js` (AI travel time), `cv.js` + `cv-model.js` (photo check), `roads.js` (road conditions), `backend.js` (server dhoondna).

## 2. Python backend (`server/`)

### Libraries (`server/requirements.txt`)

| Library | Kis liye |
|---|---|
| FastAPI | Web API banana (14 endpoints) |
| uvicorn | Server chalana (port 8000) |
| Pydantic | Aane wale data ko check karna |
| APScheduler | Har 12 ghante wala background job |
| requests | Nominatim, OSRM, TomTom ko call karna |
| numpy | Photo model aur AI travel time chalana |
| Pillow | Upload hui photo parhna |
| python-multipart | Photo upload |
| pytest + httpx | 14 API tests |

**Python ki apni (standard) libraries:** `sqlite3` (database), `threading` (lock), `hashlib` (cache key), `uuid` (report id), `base64` + `json` (model files), `logging`, `time`, `math`.

### Har file ka kaam (taqreeban 780 lines)

| File | Lines | Kaam |
|---|---|---|
| `main.py` | 187 | FastAPI app, 14 routes, website serve karna |
| `traffic.py` | 118 | TomTom incidents, traffic time, traffic tiles |
| `vision.py` | 100 | Photo model numpy mein (MobileNetV2 int8 + logistic regression) |
| `jobs.py` | 71 | Har 12 ghante 7 shehar update, har 24 ghante safai |
| `eta.py` | 65 | AI travel time (neural network + linear regression) |
| `net.py` | 59 | HTTP + SQLite cache, Nominatim 1 request/second |
| `db.py` | 56 | SQLite ke 4 tables |
| `reports.py` | 52 | Photo reports: sirf Pakistan ke andar, 30 per ghanta per IP |
| `config.py` | 37 | Saari settings (environment variables) |
| `geo.py` | 36 | Search (Nominatim) aur routing (OSRM) |

### 14 API endpoints

| Method | Endpoint | Kaam |
|---|---|---|
| GET | `/api/health` | Server kya kar sakta hai |
| GET | `/api/search` | Jagah dhoondna |
| GET | `/api/reverse` | Point ka naam |
| GET | `/api/route` | Raasta + AI travel time |
| GET | `/api/roads/incidents` | Hadsaat, band sadkein, kaam |
| GET | `/api/roads/traffic-time` | Traffic ki wajah se extra minute |
| GET | `/api/traffic/tile/{z}/{x}/{y}.png` | Traffic map tile (key server par rehti hai) |
| POST | `/api/cv/classify` | Photo: normal / pothole / damaged |
| GET | `/api/reports` | Shared reports (30 din) |
| POST | `/api/reports` | Nayi report |
| GET | `/api/jobs` | 12 ghante wala job: pichla aur agla waqt |
| POST | `/api/jobs/roads` | Job abhi chalao |
| GET | `/` | Website |
| GET | `/{file}`, `/css`, `/js`, `/data` | App files aur Pakistan map data |

### Database (SQLite, 4 tables)

- `http_cache`: search, route aur traffic ke jawab, waqt ke saath
- `incidents`: 12 ghante wale job se sadak ke masail
- `reports`: photo reports (qism, confidence, jagah)
- `jobs`: har job kab chala aur kamyab hua ya nahi

### Hifazat (safety)

- TomTom key sirf server par (`TOMTOM_KEY`), browser mein kabhi nahi jati
- Nominatim ko 1 second mein 1 se zyada request nahi
- Ek IP se ek ghante mein 30 se zyada reports nahi
- Pakistan se bahar ke points reject

## 3. ML / DL / CV training (`ml/`)

| Library | Kis liye |
|---|---|
| TensorFlow / Keras | Neural network, RoadNet CNN, MobileNetV2 aur doosre backbones |
| scikit-learn | Linear regression, random forest, gradient boosting, logistic regression, metrics |
| pandas | Route dataset table |
| numpy | Features aur hisaab |
| matplotlib | Graphs (learning curve, confusion matrix, predicted vs actual) |
| Pillow | Photos load karna |
| requests | 1,120 routes ka data jama karna (OSRM) |

**Models:** speed table (purana tareeqa), linear regression, random forest, gradient boosting, neural network 64-32-16, RoadNet CNN (v1), MobileNetV2 + logistic (v2). Tajurbe mein: EfficientNetB0, ResNet50V2, DenseNet121, ConvNeXtTiny, EfficientNetV2S.

## 4. Pakistan ka built-in map (`tools/`, `data/pk/`)

| Cheez | Kis liye |
|---|---|
| Geofabrik `pakistan-latest.osm.pbf` | Poore Pakistan ka OpenStreetMap data |
| pyosmium (`osmium`) | Ye file parh kar zaroori cheezein nikalna |
| Douglas–Peucker | Sadkon ki lines ko halka karna |
| `tools/build_pk_osm.py` | 4 JSON files banana (9.8 MB) |

Nateeja: 7 provinces, 168 districts, 896 shehar/towns, 26,275 gaon, 94,881 sadkon ki lines (motorway se tertiary tak).

## 5. Bahar ki APIs aur data

| API | Kis ki | Kis liye | Key |
|---|---|---|---|
| OSRM | FOSSGIS / OpenStreetMap | Raasta, training ke routes | Nahi |
| Nominatim | OpenStreetMap | Search | Nahi |
| Overpass (mirrors) | OpenStreetMap | Shehar ka road network offline ke liye | Nahi |
| Esri World Street Map | Esri | Map ki tasveerein (tiles) | Nahi |
| Geofabrik | OpenStreetMap | Built-in Pakistan map | Nahi |
| TomTom Traffic Flow, Incidents v5, Routing v1 | TomTom | Live traffic aur sadak ke masail | Free key |
| Hugging Face datasets | taroii, Programmer-RD-AI | 1,657 sadak ki photos | Nahi |

## 6. Testing aur presentation

- pytest + httpx: 14 API tests (network fake se badla gaya)
- Playwright + Microsoft Edge: website ke checks aur screenshots (bright, dark, phone)
- python-pptx: presentation banana; PowerPoint: slides ki tasveerein

## 7. Accuracy 89% ki koshish (3 qismein)

| Model | Validation |
|---|---|
| ResNet50V2 | 87.4% |
| MobileNetV2 (app mein) | 86.2% |
| DenseNet121 | 85.5% |
| EfficientNetB0 | 84.4% |

Test photos (274) par sirf ek dafa check: naya sab se acha 82.1%, app wala 82.5%. Is liye app ka model nahi badla. 89% abhi nahi pohancha. Wajah: sirf 1,657 photos, aur pothole aur damaged ki photos milti julti hain. Script: `ml/cv/exp_89.py`, nateeja: `ml/cv/results/exp_89_metrics.json`.

## 8. Kis ki madad se bani

- **Claude Code** (Anthropic ka AI coding assistant), Visual Studio Code ke andar: code, server, models aur presentation likhne aur test karne mein madad.
- **Hamara kaam:** idea, requirements, har hisse ko check karna aur faisle.
- **Open data:** OpenStreetMap contributors (ODbL), Geofabrik, Hugging Face datasets, Esri tiles.
- **Open source aur services:** Leaflet, FastAPI, TensorFlow, scikit-learn, OSRM, Nominatim, Overpass, TomTom.

## 9. Datasets aur kahan se liye

| Dataset | Kahan se (link) | Kis liye | Licence |
|---|---|---|---|
| Programmer-RD-AI/road-issues-detection-dataset | https://huggingface.co/datasets/Programmer-RD-AI/road-issues-detection-dataset | Sadak ki photos: pothole 700, damaged 677 | CC0 (free) |
| taroii/pothole-detection | https://huggingface.co/datasets/taroii/pothole-detection | Sadak ki photos: normal 191 + kuch potholes | Likha hua nahi (publish se pehle check karein) |
| Pakistan extract (`pakistan-latest.osm.pbf`) | https://download.geofabrik.de/asia/pakistan.html | Built-in map: 94,881 sadkon ki lines, 168 districts, shehar, gaon | ODbL (OpenStreetMap) |
| Shehron ka road network | Overpass mirrors: https://overpass.kumi.systems, https://overpass.private.coffee | Offline raasta (7 shehar) | ODbL (OpenStreetMap) |
| 1,120 raaste (7 shehar) | OSRM: https://routing.openstreetmap.de | AI travel time ki training | OpenStreetMap data |

Kul 1,657 sadak ki photos, 3 classes (normal 191, pothole 789, damaged 677). Split: train 1,114, validation 269, test 274. Download script: `ml/cv/download_cv_data.py`.
