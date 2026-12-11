"""
Step 2: Machine Learning (scikit-learn).

Trains and compares three ML models that predict a route's travel time
(minutes) from its shape: Linear Regression, Random Forest and Gradient
Boosting. Compares them with the simple speed-table formula the offline engine
used before (no learning). Saves metrics, charts and the linear model's
coefficients (which the app runs in the browser).

Run:  python train_ml.py
"""
import json
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from sklearn.ensemble import GradientBoostingRegressor, RandomForestRegressor
from sklearn.linear_model import LinearRegression
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.model_selection import KFold, cross_val_score, train_test_split

from features import FEATURES, add_derived

HERE = Path(__file__).resolve().parent
DATA = HERE / "data" / "routes.csv"
RES = HERE / "results"
SEED = 42


def metrics(y, p):
    return {
        "MAE_min": round(float(mean_absolute_error(y, p)), 3),
        "RMSE_min": round(float(np.sqrt(mean_squared_error(y, p))), 3),
        "R2": round(float(r2_score(y, p)), 4),
        "MAPE_pct": round(float(np.mean(np.abs((y - p) / np.maximum(y, 0.5))) * 100), 2),
    }


def speed_table_baseline(df):
    """What the app had before ML: distance / a fixed average speed."""
    speed = np.where(df["is_car"] == 1, 35.0, 5.0)        # km/h
    return df["route_km"] / speed * 60


def main():
    RES.mkdir(exist_ok=True)
    df = add_derived(pd.read_csv(DATA))
    print(f"Dataset: {len(df)} routes  ({(df['mode'] == 'car').sum()} car, {(df['mode'] == 'foot').sum()} walking)")
    train, test = train_test_split(df, test_size=0.2, random_state=SEED)
    Xtr, ytr = train[FEATURES].values, train["duration_min"].values
    Xte, yte = test[FEATURES].values, test["duration_min"].values

    models = {
        "Linear Regression": LinearRegression(),
        "Random Forest": RandomForestRegressor(n_estimators=300, min_samples_leaf=2, random_state=SEED, n_jobs=-1),
        "Gradient Boosting": GradientBoostingRegressor(n_estimators=400, learning_rate=0.05, max_depth=3, random_state=SEED),
    }
    out = {"dataset_rows": int(len(df)), "train_rows": int(len(train)), "test_rows": int(len(test)), "models": {}}
    out["models"]["Speed-table formula (no ML)"] = metrics(yte, speed_table_baseline(test).values)

    preds = {}
    kf = KFold(n_splits=5, shuffle=True, random_state=SEED)
    for name, m in models.items():
        m.fit(Xtr, ytr)
        p = m.predict(Xte)
        preds[name] = p
        cv = -cross_val_score(m, df[FEATURES].values, df["duration_min"].values, cv=kf, scoring="neg_mean_absolute_error")
        out["models"][name] = {**metrics(yte, p), "CV5_MAE_min": round(float(cv.mean()), 3)}

    print(f"\n{'Model':32s} {'MAE':>7s} {'RMSE':>7s} {'R2':>7s} {'MAPE%':>7s}")
    for name, r in out["models"].items():
        print(f"{name:32s} {r['MAE_min']:7.2f} {r['RMSE_min']:7.2f} {r['R2']:7.3f} {r['MAPE_pct']:7.1f}")

    # Linear model coefficients, for the browser
    lin = models["Linear Regression"]
    (RES / "linear_model.json").write_text(json.dumps({
        "features": FEATURES,
        "coef": [round(float(c), 6) for c in lin.coef_],
        "intercept": round(float(lin.intercept_), 6),
    }, indent=1))

    # Feature importance (Random Forest)
    rf = models["Random Forest"]
    imp = sorted(zip(FEATURES, rf.feature_importances_), key=lambda x: -x[1])
    out["random_forest_feature_importance"] = {k: round(float(v), 4) for k, v in imp}
    (RES / "ml_metrics.json").write_text(json.dumps(out, indent=1))

    # Charts
    best = min(models, key=lambda n: out["models"][n]["MAE_min"])
    fig, ax = plt.subplots(figsize=(6, 6))
    ax.scatter(yte, preds[best], s=12, alpha=.6, color="#b3121f")
    lim = [0, max(yte.max(), preds[best].max()) * 1.05]
    ax.plot(lim, lim, color="#161514", lw=1)
    ax.set(xlim=lim, ylim=lim, xlabel="Actual time (min)", ylabel="Predicted time (min)",
           title=f"{best}: predicted vs actual (test set)")
    fig.tight_layout(); fig.savefig(RES / "ml_pred_vs_actual.png", dpi=130); plt.close(fig)

    fig, ax = plt.subplots(figsize=(7, 4.5))
    names, vals = zip(*imp[:10])
    ax.barh(names[::-1], vals[::-1], color="#161514")
    ax.set(title="Random Forest: which features matter", xlabel="Importance")
    fig.tight_layout(); fig.savefig(RES / "ml_feature_importance.png", dpi=130); plt.close(fig)

    print(f"\nBest ML model: {best}. Results saved in {RES}")


if __name__ == "__main__":
    main()
