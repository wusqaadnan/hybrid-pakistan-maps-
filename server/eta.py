"""AI travel time in Python: the same neural network and linear regression the app runs in
js/ml.js, read from js/ml-model.js (one source of truth, written by ml/train_dl.py)."""
import json
import math

import numpy as np

from .config import CITIES, ROOT

TURN_MODS = {"left", "right", "sharp left", "sharp right", "uturn"}
ROUND_TYPES = {"roundabout", "rotary", "roundabout turn"}


def _load():
    p = ROOT / "js" / "ml-model.js"
    if not p.exists():
        return None
    txt = p.read_text(encoding="utf-8")
    return json.loads(txt[txt.index("{"): txt.rindex("}") + 1])


M = _load()


def _hav(a, b):
    r, rad = 6371000, math.pi / 180
    dl, dn = (b[0] - a[0]) * rad, (b[1] - a[1]) * rad
    h = math.sin(dl / 2) ** 2 + math.cos(a[0] * rad) * math.cos(b[0] * rad) * math.sin(dn / 2) ** 2
    return 2 * r * math.asin(math.sqrt(h))


def features(distance_m, start, end, steps, mode):
    """Same as ml/features.py route_features(); start/end are (lat, lon)."""
    km = distance_m / 1000
    straight = _hav(start, end) / 1000
    turns = sum(1 for s in steps if s.get("type") not in ("depart", "arrive") and s.get("modifier") in TURN_MODS)
    rounds = sum(1 for s in steps if s.get("type") in ROUND_TYPES)
    city = next((c for c, (s, w, n, e) in CITIES.items() if s <= start[0] <= n and w <= start[1] <= e), None)
    f = {"route_km": km, "log_route_km": math.log1p(km), "straight_km": straight, "detour": km / max(straight, 0.05),
         "turns": turns, "turns_per_km": turns / max(km, 0.1), "roundabouts": rounds, "is_car": 1 if mode == "car" else 0}
    f["car_km"], f["foot_km"], f["car_turns"] = km * f["is_car"], km * (1 - f["is_car"]), turns * f["is_car"]
    for c in CITIES:
        f[f"city_{c}"] = 1 if city == c else 0
    return np.array([f[k] for k in M["features"]], dtype=np.float64)


def predict_osrm(route, profile, moto_factor=1.05):
    """Minutes for one OSRM route object: {'dnn': .., 'linear': ..} or None."""
    if not M:
        return None
    coords = route["geometry"]["coordinates"]
    start, end = (coords[0][1], coords[0][0]), (coords[-1][1], coords[-1][0])
    steps = [{"type": st["maneuver"]["type"], "modifier": st["maneuver"].get("modifier")} for leg in route["legs"] for st in leg["steps"]]
    mode = "foot" if profile == "foot" else "car"
    x = features(route["distance"], start, end, steps, mode)
    d = M["dnn"]
    v = (x - np.array(d["mean"])) / np.array(d["std"])
    for L in d["layers"]:
        v = v @ np.array(L["w"]) + np.array(L["b"])
        if L["act"] == "relu":
            v = np.maximum(v, 0)
    dnn = max(0.0, math.expm1(float(v[0])))
    lin = max(0.0, float(x @ np.array(M["linear"]["coef"]) + M["linear"]["intercept"]))
    k = moto_factor if profile == "moto" else 1.0
    return {"dnn": round(dnn * k, 2), "linear": round(lin * k, 2)}
