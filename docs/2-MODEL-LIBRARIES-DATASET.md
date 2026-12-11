# Hybrid Pakistan Maps: Model, Libraries aur Dataset

**Ek line mein:** routing A\* algorithm se hoti hai. Safar ka waqt **3 ML models + 1 Deep Learning model** predict karte hain. Map ke liye library Leaflet hai, ML ke liye scikit-learn, aur DL ke liye TensorFlow/Keras. Dataset OpenStreetMap hai, aur hum ne khud 1,120 routes ka dataset banaya. Live traffic TomTom se aata hai.

## 1. Models

### A. Machine Learning (scikit-learn): safar ka waqt predict karna

| Model | Kaise kaam karta hai | App mein? |
|---|---|---|
| **Linear Regression** | Har feature ko weight deta hai aur jor kar minutes nikalta hai | **Haan** |
| **Random Forest** | 300 decision trees ka average | Sirf comparison |
| **Gradient Boosting** | 400 chhote trees, har ek pichle ki ghalti theek karta hai | Sirf comparison |

### B. Deep Learning (TensorFlow / Keras)

**Deep Neural Network.** Banawat: Input (18 features) → **64** → **32** → **16** neurons → 1 output (minutes).

| Cheez | Kya istemal hua |
|---|---|
| Activation | ReLU |
| Optimizer | Adam |
| Loss | MSE |
| Target | log(1 + minutes) |
| Overfitting se bachao | L2 regularization, Early Stopping, ReduceLROnPlateau |
| Parameters | 3,841 |
| App mein? | **Haan** |

### C. Nataij (test set: 224 routes jo model ne pehle nahi dekhe)

| Model | Ausat ghalti (MAE) | R² | 5-fold CV MAE |
|---|---|---|---|
| Purana formula (bina ML) | 5.54 min | 0.958 | — |
| Linear Regression | **1.07 min** | 0.997 | 1.08 |
| Random Forest | 1.03 min | 0.997 | 1.31 |
| Gradient Boosting | 1.07 min | 0.997 | 1.18 |
| Deep Neural Network | 2.12 min | 0.992 | — |

ML aur DL ne purane formula ki ghalti **60–80% kam** kar di.

Misaal, Faisal Mosque → Centaurus Mall:

| Sawari | Asal (OSRM) | Neural network | Linear regression |
|---|---|---|---|
| Car | 6 min | 5 min | 6 min |
| Paidal | 46 min | 47 min | 45 min |

### D. Algorithms (model nahi)

| Kaam | Algorithm |
|---|---|
| Offline raasta | A\* search + binary heap |
| Faasla | Haversine formula |
| Mod ki hidayat | Bearing (angle) ka farq |
| Route par masla dhoondna | Point-to-line distance (150 m ke andar) |

## 2. Libraries

### JavaScript (app mein)

| Library | Kaam |
|---|---|
| **Leaflet 1.9.4** | Naqsha |

Model browser mein **bina kisi library ke** chalta hai, apne likhe code [js/ml.js](../js/ml.js) se.

### Python (ML/DL training mein, `ml/` folder)

| Library | Kaam |
|---|---|
| **scikit-learn** | Linear Regression, Random Forest, Gradient Boosting, train/test split, cross-validation |
| **TensorFlow / Keras** | Deep Neural Network |
| **pandas** | Data ki table (CSV) |
| **numpy** | Hisaab kitaab |
| **matplotlib** | Charts (predicted vs actual, learning curve, feature importance) |
| **requests** | OSRM server se data mangwana |
| `math`, `csv`, `json`, `pathlib`, `random`, `time` | Python ki built-in libraries |

Install karne ka tareeqa: `pip install -r ml/requirements.txt`

### Browser APIs

IndexedDB, Service Worker, Geolocation, Web Speech, localStorage, Fetch.

## 3. Dataset

| Dataset | Kahan se | Kis kaam |
|---|---|---|
| **OpenStreetMap** (ODbL) | Overpass, Nominatim, OSRM, OSM tiles | Naqsha, search, raasta, offline sadkein |
| **Hamara apna ETA dataset** | `ml/collect_data.py` ne OSRM se banaya: 7 shehar × 80 car + 80 paidal = **1,120 routes** → `ml/data/routes.csv` | ML aur DL ki training |
| **TomTom Traffic** (key ke saath) | Incident Details API + Routing API + Flow tiles | Live traffic, delay, road problems |

## 4. Training dobara kaise chalayein

```
cd pakistan-maps/ml
pip install -r requirements.txt
python collect_data.py 80
python train_ml.py
python train_dl.py
```

Charts `ml/results/` folder mein bante hain.
