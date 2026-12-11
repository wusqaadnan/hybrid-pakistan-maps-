# 6. Python Backend (FastAPI)

## Pehle aur ab

- **Pehle:** app ka saara kaam browser ki JavaScript karti thi. Wo seedha bahar ki APIs (Nominatim, OSRM, TomTom) se baat karti thi. Hamara apna koi server nahi tha.
- **Ab:** ek **Python server** (`server/` folder) hai. App usi se khulti hai, aur search, rasta, traffic, photo check aur reports sab isi server ke zariye jate hain.
- **Server band ho ya internet na ho:** app pehle ki tarah kaam karti hai. Online mein seedha public APIs se, offline mein phone par.

## Chalana

```
cd pakistan-maps
pip install -r server/requirements.txt
$env:TOMTOM_KEY="aap-ki-key"      (zaroori nahi; live traffic ke liye)
python -m server
```

Browser mein **http://127.0.0.1:8000** kholein.
- Settings mein "Python server: Connected…" likha aayega.
- API ki documentation FastAPI khud banata hai: **http://127.0.0.1:8000/docs**

## Libraries

| Library | Kaam |
|---|---|
| **FastAPI** | API banana (endpoints, input check, automatic docs) |
| **Uvicorn** | Server chalana |
| **SQLite** (Python mein shamil) | Database: cache, traffic reports, photo reports, job ka record |
| **requests** | Nominatim, OSRM aur TomTom se baat |
| **APScheduler** | Har 12 ghante wala kaam |
| **NumPy** | AI waqt aur photo CNN ka hisaab |
| **Pillow** | Photo kholna, crop, resize, black-and-white |
| **pytest + httpx** | Automated tests |

## Server kya kya karta hai

| API | Kaam |
|---|---|
| `GET /api/search` | Jagah dhoondna (sirf Pakistan). Jawab 7 din cache. Nominatim ki "1 request/second" pabandi sab users ke liye ek jagah |
| `GET /api/reverse` | Naqshay par click ki jagah ka naam |
| `GET /api/route` | OSRM se rasta (1 ghanta cache) + har rastay ka **AI waqt** (neural network + linear regression) Python mein. Motorcycle: motorway ke baghair; agar OSRM na maane to car rasta |
| `GET /api/roads/incidents` | TomTom se jam, accident, band sadak, road works, flooding. Database mein save. TomTom fail ho to aakhri save shuda reports |
| `GET /api/roads/traffic-time` | Traffic ki wajah se kitni der |
| `GET /api/traffic/tile/...png` | Naqshay ke traffic rang. **Key server par**, browser ko nazar nahi aati |
| `POST /api/cv/classify` | Sadak ki photo: normal / pothole / damaged |
| `GET/POST /api/reports` | Photo reports, **sab users ko dikhti hain** (30 din). Sirf Pakistan ke andar; ek user ghante mein 30 se zyada nahi |
| `GET /api/jobs`, `POST /api/jobs/roads` | 12 ghante wale job ka haal, ya abhi chalana |
| `GET /api/health` | Server kya kya kar sakta hai |

## Har 12 ghante ka kaam (APScheduler)

- Server **har 12 ghante** saaton shehron (Islamabad, Lahore, Karachi, Peshawar, Multan, Faisalabad, Quetta) ki traffic aur road reports TomTom se le kar database mein rakhta hai.
- Ye **app band ho tab bhi** hota hai, kyunke ye kaam server karta hai, phone nahi.
- Agar server band tha aur 12 ghante guzar gaye, to server chalte hi pehle ye kaam karta hai.
- Har din purana cache aur purani reports (7/30 din) mit jati hain.

## Database (SQLite, `server/data/hpm.sqlite3`)

| Table | Kya hai |
|---|---|
| `http_cache` | Search aur rastay ke jawab, traffic tiles |
| `incidents` | TomTom ki road reports (7 din) |
| `reports` | Users ki photo reports (30 din) |
| `jobs` | 12 ghante wala kaam kab chala, kitni reports aayin |

## Models: ek hi source

- Server AI waqt aur photo model **unhi files** se parhta hai jo browser parhta hai: `js/ml-model.js` aur `js/cv-model.js`.
- Is liye server aur offline app ka jawab hamesha ek jaisa hota hai.
- Photo check:
  - **Server par:** MobileNetV2 numpy mein, ~0.7–1.5 second, mirror ke saath.
  - **Phone par (offline):** wahi model JavaScript mein, ~3 second.

## Photo model ki nayi accuracy (CV v2)

- Pehle wala chhota CNN (RoadNet) **73%** par tha. Wajah:
  - dataset mein kharab sadak wali photos black-and-white thin aur normal photos rangeen. Model rang dekh kar faisla kar raha tha.
  - kai photos par kaale dabbe (cutout) the.
- **Naya model:** sab photos black-and-white, MobileNetV2 (ImageNet par trained), aur us par logistic regression (`ml/cv/train_cv_v2.py`).

| 274 test photos | Purana (RoadNet) | **Naya (MobileNetV2)** |
|---|---|---|
| Sadak kharab hai ya theek | ~91% | **96.0%** |
| Kharabi ki qisam (normal / pothole / damaged) | 73.4% | **82.5%** |
| Kaale dabbe wali photos nikaal kar (203 photos): kharab ya theek | — | 94.6% |

- "Kharab hai ya theek" wala faisla, jo report karne ke liye asal mein zaroori hai, ab **90% se upar** hai.
- Pothole aur tooti sadak mein farq ab bhi **82.5%** hai, kyunke ye do qisme aapas mein milti hain.
- Poore network ki fine-tuning bhi try ki, lekin 70% aaya (overfit), is liye nahi rakhi (`ml/cv/exp_finetune.py`).
- **3 classes mein 90%** ke liye zyada aur saaf data chahiye, khaas taur par Pakistan ki sadkon ki rangeen photos.

## Tests

```
python -m pytest server/tests -q      → 14 passed
```

Tests bahar ki services ko mock karte hain, is liye internet ya TomTom key ki zaroorat nahi. In mein ye check hota hai:
- search sirf Pakistan mein hoti hai
- rastay ke saath AI waqt aata hai
- motorcycle wala fallback chalta hai
- traffic reports database mein save hoti hain
- area ki had theek lagti hai
- tile proxy chalta hai
- reports share hoti hain, aur Pakistan se bahar wali reports rad hoti hain
- 12 ghante wala job saaton shehron ke liye chalta hai
- photo check ka jawab theek aata hai
- `server/` ki files bahar serve nahi hotin

Browser test (Playwright) asli server ke saath bhi chala:
- rasta aur AI waqt server se aaye: Faisal Mosque → Centaurus, neural network 5 min · linear regression 6 min
- photo server par check hui (pothole 99%)
- report share hui
- koi JavaScript error nahi aaya
