# Hybrid Pakistan Maps: Backend Coding

## Pehle ek zaroori baat

**Is project ka apna koi alag backend server nahi hai.** Na Node/Express hai, na Python/Flask, na koi database server. Iska "backend" do hisson mein hai:

1. **Bahar ke free servers**, jo backend ka kaam karte hain: OSRM, Nominatim, Overpass, OSM tiles.
2. **Browser ke andar chalne wala logic**, jo aam taur par backend mein hota hai: data download karna, database mein save karna, raasta nikalna. Ye `js/offline.js` aur `js/app.js` mein hai.

Viva mein kahein: *"Serverless / client-side architecture: routing aur database browser ke andar hain."*

---

## A. `js/offline.js`: asal "backend" engine

### 1. Shehar aur raftaar ka data (line 5-26)
- **`REGIONS`:** 7 shehron ki hudood (bbox = south, west, north, east).
- **`SPEED`:** har sadak ki qism par raftaar, km/h mein:
  - car: motorway par 100
  - motorcycle: motorway par **0**, yaani motorcycle motorway par nahi jaa sakti
  - paidal: har sadak par 5

### 2. Database: IndexedDB (line 30-66)
- `hpm-offline` naam ka database banta hai, jis mein do "tables" (object stores) hain:
  - **`meta`:** shehar ki maloomat (kab download hua, kitni sadkein)
  - **`data`:** asal coordinates, sadkein aur jagahein
- Functions:
  - `tx()`: har read/write ke liye transaction
  - `listMeta`, `getData`, `remove`, `clearAll`: CRUD operations

### 3. Geometry (line 69-79)
- **`hav()`:** Haversine formula. Zameen ki golaai ko madde nazar rakh kar do points ka faasla meters mein nikalta hai.
- **`bearing()`:** do points ke darmiyan simt (0-360°). Isi se "baen/daen murein" banta hai.

### 4. Data download: Overpass API (line 82-176)
- **`overpass()`:**
  - 4 servers ek ek kar ke try karta hai
  - har request ka 150 second timeout hai
  - sab fail hon to 5 second ruk kar dobara koshish karta hai
- **`download()`:**
  1. Shehar ko 2×2 (ya 3×3) tukron mein baant kar har tukre ki sadkein mangwata hai.
  2. Hospitals, universities, bus stations, masjidein, hotels waghera jagahein mangwata hai.
  3. One-way sadkein pehchanta hai.
  4. Sab ko `Float32Array` / `Int32Array` mein compact kar ke IndexedDB mein save karta hai.

### 5. Graph banana (line 180-215)
- **`graph()`:** sadkon ko **CSR (Compressed Sparse Row)** graph mein badalta hai.
  - Har chauraha ek **node** hai aur har sadak ka tukra ek **edge**.
  - `off`, `eTo`, `eLen` arrays mein saara graph bohat kam memory mein aa jaata hai.
- **`edgeSpeed()`:** check karta hai ke is sadak par is sawari ki ijazat hai ya nahi, aur one-way ki ulti taraf to nahi ja rahe.

### 6. Raasta dhoondna: A\* algorithm (line 217-354)
- **`Heap`:** binary min-heap, jo hamesha sab se sasta agla node jaldi deta hai.
- **`nearestNode()`:** aap ki location ke sab se qareeb wali sadak dhoondta hai.
- **`route()`**, jo asal A\* hai:
  - `gScore`: shuru se is node tak ka kharcha
  - `h()`: manzil tak seedha faasla (heuristic)
  - **Fastest** mein kharcha = waqt, aur **Shortest** mein kharcha = faasla
  - Raasta peeche se wapas jor kar banaya jaata hai
- **Mod ki hidayat:** har chaurahe par aane aur jaane wali simt ka farq dekha jaata hai.
  - 50° se zyada farq → **turn**
  - 120° se zyada → **sharp turn**
  - 160° se zyada → **U-turn**

### 7. Offline search (line 357-382)
- Download ki hui jagahon aur sadkon ke naam mein Urdu ya English text dhoondta hai, aur top 10 nataij deta hai.

---

## B. `js/app.js`: online services se baat

| Function | Kaam |
|---|---|
| `search()` | Nominatim se jagah dhoondna. Sirf Pakistan (`countrycodes=pk`), Urdu/English mein. |
| `reverse()` | Map par click → coordinates se jagah ka naam |
| `osrm()` | OSRM se online raasta. Motorcycle ke liye pehle `exclude=motorway` try hota hai; server mana kare to aam car route. |
| `pick()` | Kayi raaston mein se shortest ya fastest chunna |
| `computeRoute()` | Online/offline faisla, teeno sawariyon ka waqt, nateeja dikhana |
| `setTraffic()` | TomTom traffic tiles, har 2 minute baad naye |
| `snap()` | GPS point ko route line par "chipkana" |
| `onPosition()` | Har GPS update par agla mod, awaaz, aur raaste se hatne par **reroute** |
| `speak()` | Text-to-speech awaaz |

---

## C. `sw.js`: Service Worker (offline cache)

- App ki files (HTML, CSS, JS, Leaflet) pehli dafa mein cache kar leta hai.
- Jo map tiles aap dekh chuke hain, unhein save karta hai, zyada se zyada 3000. Is tarah internet ke baghair bhi app khulti hai.

---

## Viva ke liye khulasa

*"Backend logic client-side JavaScript mein hai. Overpass API se OSM data download hota hai, IndexedDB mein store hota hai, CSR graph banta hai, aur A\* algorithm + binary heap se offline routing hoti hai. Online mein OSRM aur Nominatim REST APIs istemal hoti hain."*
