"""Live traffic from the app's own users (crowd-sourced, like Waze).

While a user navigates (and has turned on "Share my speed"), the phone sends its GPS position and
speed every few seconds, under a random trip id that is made new for every trip and never linked to
a person. The server keeps these points for 7 days.

  live   : the last 20 minutes, per cell of about 150 m: median speed and how many trips passed.
  normal : the speed usually driven in that cell (85th percentile of the last 7 days), or 40 km/h
           when there is not enough history yet; never below 30 km/h.
  level  : speed below 35% of normal = heavy (2), below 65% = slow (1), else free (0).

TomTom has no live traffic for Pakistan, so this is the app's only live source there."""
import math
import time
from collections import defaultdict, deque

from . import db
from .config import PK_BOUNDS

CELL = 0.0015                    # degrees, about 150 m
LIVE_MIN = 20                    # minutes that count as "now"
KEEP_DAYS = 7
DEFAULT_FREE = 40 / 3.6          # m/s, when a cell has little history
MIN_FREE = 30 / 3.6
MIN_HISTORY = 8
MAX_POINTS = 60
MAX_BATCHES_PER_HOUR = 240       # a phone sends one batch every 30 s: 120 an hour
_recent = defaultdict(deque)

db.run("""CREATE TABLE IF NOT EXISTS probes (
  trip TEXT, ts REAL, lat REAL, lon REAL, speed REAL, cell TEXT)""")
db.run("CREATE INDEX IF NOT EXISTS probes_ts ON probes(ts)")
db.run("CREATE INDEX IF NOT EXISTS probes_cell ON probes(cell, ts)")


def cell_of(lat, lon):
    return f"{round(lat / CELL)}:{round(lon / CELL)}"


def add(trip, points, client="?"):
    """points: [{t: ms, lat, lon, speed: m/s}]. Returns how many were kept."""
    if not isinstance(trip, str) or not (8 <= len(trip) <= 40) or not trip.isalnum():
        raise ValueError("trip must be 8-40 letters/digits")
    if not points or len(points) > MAX_POINTS:
        raise ValueError(f"send 1-{MAX_POINTS} points")
    q = _recent[client]
    now = time.time()
    while q and now - q[0] > 3600:
        q.popleft()
    if len(q) >= MAX_BATCHES_PER_HOUR:
        raise PermissionError("too many updates, try again later")
    q.append(now)
    s, w, n, e = PK_BOUNDS
    rows = []
    for p in points:
        try:
            ts, lat, lon, v = float(p["t"]) / 1000, float(p["lat"]), float(p["lon"]), float(p["speed"])
        except (KeyError, TypeError, ValueError):
            continue
        if not (s <= lat <= n and w <= lon <= e) or not (0 <= v <= 60) or not (now - 900 <= ts <= now + 60):
            continue                         # outside Pakistan, impossible speed, or too old / in the future
        rows.append((trip, ts, round(lat, 5), round(lon, 5), round(v, 2), cell_of(lat, lon)))
    if rows:
        db.many("INSERT INTO probes VALUES (?,?,?,?,?,?)", rows)
    return len(rows)


def _pct(vals, p):
    vals = sorted(vals)
    if not vals:
        return None
    k = (len(vals) - 1) * p
    lo, hi = math.floor(k), math.ceil(k)
    return vals[lo] + (vals[hi] - vals[lo]) * (k - lo)


def live(bbox, now=None):
    """Cells with live data in the bbox [s, w, n, e]."""
    now = now or time.time()
    s, w, n, e = bbox
    since = now - LIVE_MIN * 60
    rows = db.q("SELECT trip, ts, lat, lon, speed, cell FROM probes WHERE ts>=? AND lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?",
                (since, s, n, w, e))
    cells = defaultdict(list)
    for r in rows:
        cells[r["cell"]].append(r)
    if not cells:
        return []
    hist = defaultdict(list)                  # 7-day speeds of the same cells, for "normal"
    keys = list(cells)
    for i in range(0, len(keys), 500):
        part = keys[i:i + 500]
        for r in db.q(f"SELECT cell, speed FROM probes WHERE ts>=? AND cell IN ({','.join('?' * len(part))})",
                      (now - KEEP_DAYS * 86400, *part)):
            hist[r["cell"]].append(r["speed"])
    out = []
    for c, rs in cells.items():
        if len(rs) < 2:
            continue                             # one GPS point is not traffic
        v = _pct([r["speed"] for r in rs], 0.5)
        h = hist[c]
        # a cell seen only in jams would get a low "normal": never take less than 30 km/h
        free = max(_pct(h, 0.85), MIN_FREE) if len(h) >= MIN_HISTORY else DEFAULT_FREE
        ratio = v / free
        out.append({
            "lat": round(sum(r["lat"] for r in rs) / len(rs), 5), "lon": round(sum(r["lon"] for r in rs) / len(rs), 5),
            "kmh": round(v * 3.6), "normal": round(free * 3.6), "level": 2 if ratio < 0.35 else 1 if ratio < 0.65 else 0,
            "n": len(rs), "trips": len({r["trip"] for r in rs}), "age": round(now - max(r["ts"] for r in rs)),
        })
    out.sort(key=lambda x: (-x["level"], x["age"]))
    return out[:2000]


def prune():
    db.run("DELETE FROM probes WHERE ts < ?", (time.time() - KEEP_DAYS * 86400,))
