"""
Feature extraction for the travel-time (ETA) model.

The SAME features are computed in JavaScript (js/ml.js) from a route the app
finds, online (OSRM) or offline (our own A* search). Keep both in step.
"""
import math

# City bounding boxes [south, west, north, east], same as js/offline.js REGIONS
CITIES = {
    "isb": [33.52, 72.92, 33.76, 73.18],
    "lhr": [31.42, 74.22, 31.62, 74.44],
    "khi": [24.82, 66.97, 24.97, 67.15],
    "pew": [33.95, 71.45, 34.06, 71.62],
    "mux": [30.14, 71.40, 30.25, 71.55],
    "fsd": [31.36, 73.01, 31.47, 73.15],
    "qta": [30.14, 66.95, 30.25, 67.06],
}
CITY_IDS = list(CITIES)

# A real turn: the driver has to steer, not just keep going
TURN_MODS = {"left", "right", "sharp left", "sharp right", "uturn"}
ROUND_TYPES = {"roundabout", "rotary", "roundabout turn"}

# Stored in data/routes.csv
BASE_FEATURES = [
    "route_km", "log_route_km", "straight_km", "detour",
    "turns", "turns_per_km", "roundabouts", "is_car",
] + [f"city_{c}" for c in CITY_IDS]

# Interaction features: let even a linear model use a different speed for cars and walkers
DERIVED = ["car_km", "foot_km", "car_turns"]

# What the models see (order matters: js/ml.js uses the same list from js/ml-model.js)
FEATURES = BASE_FEATURES[:8] + DERIVED + BASE_FEATURES[8:]


def add_derived(f):
    """Works on a dict (one route) or a pandas DataFrame (many routes)."""
    f["car_km"] = f["route_km"] * f["is_car"]
    f["foot_km"] = f["route_km"] * (1 - f["is_car"])
    f["car_turns"] = f["turns"] * f["is_car"]
    return f


def haversine_m(lat1, lon1, lat2, lon2):
    r, rad = 6371000, math.pi / 180
    d_lat, d_lon = (lat2 - lat1) * rad, (lon2 - lon1) * rad
    a = math.sin(d_lat / 2) ** 2 + math.cos(lat1 * rad) * math.cos(lat2 * rad) * math.sin(d_lon / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def city_of(lat, lon):
    for cid, (s, w, n, e) in CITIES.items():
        if s <= lat <= n and w <= lon <= e:
            return cid
    return None


def route_features(distance_m, start, end, steps, mode):
    """start/end = (lat, lon); steps = list of dicts with 'type' and 'modifier'."""
    route_km = distance_m / 1000
    straight_km = haversine_m(start[0], start[1], end[0], end[1]) / 1000
    turns = sum(1 for s in steps
                if s.get("type") not in ("depart", "arrive") and s.get("modifier") in TURN_MODS)
    roundabouts = sum(1 for s in steps if s.get("type") in ROUND_TYPES)
    city = city_of(*start)
    f = {
        "route_km": route_km,
        "log_route_km": math.log1p(route_km),
        "straight_km": straight_km,
        "detour": route_km / max(straight_km, 0.05),
        "turns": turns,
        "turns_per_km": turns / max(route_km, 0.1),
        "roundabouts": roundabouts,
        "is_car": 1 if mode == "car" else 0,
    }
    for c in CITY_IDS:
        f[f"city_{c}"] = 1 if city == c else 0
    return add_derived(f)
