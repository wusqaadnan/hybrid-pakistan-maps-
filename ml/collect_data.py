"""
Step 1: build the dataset.

Picks random start and end points inside 7 Pakistani cities, asks the public
OSRM routing server (OpenStreetMap data) for a car and a walking route, and saves
each route's features plus its travel time to data/routes.csv.

Polite to the free server: one request per second. It resumes where it stopped,
so you can stop it (Ctrl+C) and run it again.

Run:  python collect_data.py            (default 100 routes per city per mode)
      python collect_data.py 30         (quick: 30 per city per mode)
"""
import csv
import random
import sys
import time
from pathlib import Path

import requests

from features import BASE_FEATURES, CITIES, haversine_m, route_features

HERE = Path(__file__).resolve().parent
OUT = HERE / "data" / "routes.csv"
SERVERS = {
    "car": "https://routing.openstreetmap.de/routed-car/route/v1/driving/",
    "foot": "https://routing.openstreetmap.de/routed-foot/route/v1/driving/",
}
# straight-line distance range per mode, in km
RANGE = {"car": (0.5, 18.0), "foot": (0.3, 6.0)}
HEADERS = {"User-Agent": "HybridPakistanMaps-StudentProject/1.0 (ETA model dataset)"}
COLUMNS = ["city", "mode", "from_lat", "from_lon", "to_lat", "to_lon"] + BASE_FEATURES + ["duration_min"]


def random_pair(bbox, mode):
    s, w, n, e = bbox
    lo, hi = RANGE[mode]
    for _ in range(200):
        a = (random.uniform(s, n), random.uniform(w, e))
        b = (random.uniform(s, n), random.uniform(w, e))
        if lo <= haversine_m(*a, *b) / 1000 <= hi:
            return a, b
    return a, b


def fetch_route(mode, a, b):
    url = f"{SERVERS[mode]}{a[1]:.6f},{a[0]:.6f};{b[1]:.6f},{b[0]:.6f}?overview=false&steps=true"
    r = requests.get(url, headers=HEADERS, timeout=30)
    if r.status_code != 200:
        return None
    j = r.json()
    if j.get("code") != "Ok" or not j.get("routes"):
        return None
    rt = j["routes"][0]
    # use the points snapped onto the road, like the app does
    wa, wb = j["waypoints"][0]["location"], j["waypoints"][1]["location"]
    start, end = (wa[1], wa[0]), (wb[1], wb[0])
    steps = [{"type": st["maneuver"]["type"], "modifier": st["maneuver"].get("modifier")}
             for st in rt["legs"][0]["steps"]]
    if rt["distance"] < 200:          # snapped to the same road: useless sample
        return None
    return start, end, rt["distance"], rt["duration"], steps


def main():
    per = int(sys.argv[1]) if len(sys.argv) > 1 else 100
    OUT.parent.mkdir(exist_ok=True)
    done = {}
    if OUT.exists():
        with OUT.open(newline="", encoding="utf-8") as f:
            for row in csv.DictReader(f):
                done[(row["city"], row["mode"])] = done.get((row["city"], row["mode"]), 0) + 1
    new_file = not OUT.exists()
    with OUT.open("a", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=COLUMNS)
        if new_file:
            w.writeheader()
        for city, bbox in CITIES.items():
            for mode in ("car", "foot"):
                have = done.get((city, mode), 0)
                tries = 0
                while have < per and tries < per * 3:
                    tries += 1
                    a, b = random_pair(bbox, mode)
                    try:
                        res = fetch_route(mode, a, b)
                    except requests.RequestException as e:
                        print("  network:", e)
                        time.sleep(5)
                        continue
                    finally:
                        time.sleep(1.0)        # 1 request per second
                    if not res:
                        continue
                    start, end, dist, dur, steps = res
                    feats = route_features(dist, start, end, steps, mode)
                    w.writerow({"city": city, "mode": mode,
                                "from_lat": round(start[0], 6), "from_lon": round(start[1], 6),
                                "to_lat": round(end[0], 6), "to_lon": round(end[1], 6),
                                **{k: round(feats[k], 5) for k in BASE_FEATURES},
                                "duration_min": round(dur / 60, 3)})
                    f.flush()
                    have += 1
                    print(f"{city} {mode}: {have}/{per}  {dist/1000:.1f} km  {dur/60:.1f} min")
    print("Saved", OUT)


if __name__ == "__main__":
    main()
