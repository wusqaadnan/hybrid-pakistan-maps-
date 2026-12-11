# Machine Learning + Deep Learning: Travel-time (ETA) model

The app predicts how long a route will take with two trained models that run inside the browser, offline too:

- **Machine Learning:** Linear Regression (scikit-learn). Random Forest and Gradient Boosting are trained for comparison.
- **Deep Learning:** a deep neural network (TensorFlow / Keras, 3 hidden layers: 64 → 32 → 16).

The result shows as **"AI estimate"** under the travel-time cards, for the selected mode.

## Why

The offline engine estimates time from a fixed speed table. Real travel time also depends on turns, detours, the city and the kind of trip. The models learn this from real routes, so the app gives a better estimate even without internet.

## Pipeline

| Step | File | What it does |
|---|---|---|
| 1 | `collect_data.py` | Builds the dataset: random start/end points in 7 cities, car and walking routes from the OSRM server (OpenStreetMap data), 1 request per second → `data/routes.csv` |
| 2 | `features.py` | Turns a route into 18 numbers: route km, log km, straight km, detour ratio, turns, turns per km, roundabouts, car/walk, car km, walking km, car turns, city (7 one-hot) |
| 3 | `train_ml.py` | Trains Linear Regression, Random Forest, Gradient Boosting; compares them with the old speed-table formula; saves metrics and charts in `results/` |
| 4 | `train_dl.py` | Trains the deep neural network on the same train/test split; exports weights to `../js/ml-model.js` |
| 5 | `../js/ml.js` | Computes the same 15 features in JavaScript and runs both models in the browser |

Target: travel time in minutes. Split: 80% train, 20% test (seed 42). The neural network learns log(1 + minutes) with standardised inputs, Adam optimiser, MSE loss and early stopping.

## Run it again

```
cd pakistan-maps/ml
pip install -r requirements.txt
python collect_data.py 80     # about 30 minutes; resumes if stopped
python train_ml.py
python train_dl.py
```

## Results

Dataset: 1,120 routes (560 car, 560 walking) in 7 cities. Test set: 224 routes the models never saw.

| Model | Type | MAE (min) | RMSE (min) | R² | MAPE | 5-fold CV MAE |
|---|---|---|---|---|---|---|
| Speed-table formula (before ML) | no learning | 5.54 | 6.82 | 0.958 | 18.7% | — |
| Linear Regression | ML | 1.07 | 1.72 | 0.997 | 6.5% | 1.08 |
| Random Forest | ML | 1.03 | 1.76 | 0.997 | 9.6% | 1.31 |
| Gradient Boosting | ML | 1.07 | 1.75 | 0.997 | 8.7% | 1.18 |
| Deep Neural Network (Keras) | DL | 2.12 | 2.92 | 0.992 | 9.1% | — |

- Every learned model cuts the error of the old formula by 60–80%.
- On this small table of numbers, the classic ML models edge out the neural network. That is a known result for small tabular datasets.
- The app runs both the linear regression and the neural network, because both are small enough to run in the browser.
- Random Forest says the most important features are walking km, log route km and route km.

Example, Faisal Mosque → Centaurus Mall:

| Mode | OSRM | Neural network | Linear regression |
|---|---|---|---|
| Car | 6 min | 5 min | 6 min |
| Walking | 46 min | 47 min | 45 min |

The numbers are in `results/ml_metrics.json`, alongside the charts:

- `ml_pred_vs_actual.png`
- `ml_feature_importance.png`
- `dl_learning_curve.png`
- `dl_pred_vs_actual.png`

## Limits

- The target times come from OSRM, which models free-flow traffic. The models learn OSRM-like times, not rush-hour times.
- There is no public motorcycle data, so motorcycle time is the car prediction × the motorcycle factor.
