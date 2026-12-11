"""Road reports from users' photos (pothole / damaged road), shared with everyone."""
import time
import uuid
from collections import defaultdict, deque

from . import db
from .config import PK_BOUNDS, REPORT_MAX_AGE_DAYS

CATS = {"pothole", "damaged"}
_recent = defaultdict(deque)             # client ip -> times of its last reports (simple flood guard)
MAX_PER_HOUR = 30


def _row(r):
    return {"id": r["id"], "photo": True, "shared": True, "cat": r["cat"], "conf": r["conf"], "mag": 0, "desc": "",
            "from": "", "to": "", "delay": 0, "length": 0, "reported": r["created"] * 1000, "seen": r["created"] * 1000,
            "pts": [[r["lat"], r["lon"]]]}


def recent(bbox=None, limit=500):
    since = time.time() - REPORT_MAX_AGE_DAYS * 86400
    if bbox:
        s, w, n, e = bbox
        rows = db.q("SELECT * FROM reports WHERE created>=? AND lat BETWEEN ? AND ? AND lon BETWEEN ? AND ? ORDER BY created DESC LIMIT ?",
                    (since, s, n, w, e, limit))
    else:
        rows = db.q("SELECT * FROM reports WHERE created>=? ORDER BY created DESC LIMIT ?", (since, limit))
    return [_row(r) for r in rows]


def add(cat, conf, lat, lon, client="?"):
    if cat not in CATS:
        raise ValueError("cat must be pothole or damaged")
    if not 0 <= conf <= 1:
        raise ValueError("conf must be 0..1")
    s, w, n, e = PK_BOUNDS
    if not (s <= lat <= n and w <= lon <= e):
        raise ValueError("location is outside Pakistan")
    q = _recent[client]
    now = time.time()
    while q and now - q[0] > 3600:
        q.popleft()
    if len(q) >= MAX_PER_HOUR:
        raise PermissionError("too many reports, try again later")
    q.append(now)
    rid = "photo-" + uuid.uuid4().hex[:12]
    db.run("INSERT INTO reports VALUES (?,?,?,?,?,?,?)", (rid, cat, round(conf, 4), round(lat, 6), round(lon, 6), now, "photo"))
    return _row({"id": rid, "cat": cat, "conf": round(conf, 4), "lat": round(lat, 6), "lon": round(lon, 6), "created": now})


def prune():
    db.run("DELETE FROM reports WHERE created < ?", (time.time() - REPORT_MAX_AGE_DAYS * 86400,))
