"""Road reports from users (pothole / damaged road, from a photo, the camera or the jolt sensor), shared with everyone.

A report stays until the road is fixed:
  - the same problem found again within 25 m confirms it (its time is renewed, "fixed" votes reset);
  - a car passing over the spot smoothly (no jolt, or the camera sees a normal road), or a user pressing
    "Fixed", is a "fixed" vote; 2 votes from different users after the last confirmation remove it;
  - otherwise it is forgotten after 30 days."""
import time
import uuid
from collections import defaultdict, deque

import math

from . import db
from .config import PK_BOUNDS, REPORT_MAX_AGE_DAYS

CATS = {"pothole", "damaged"}
_recent = defaultdict(deque)             # client ip -> times of its last reports (simple flood guard)
MAX_PER_HOUR = 30
SAME_SPOT_M = 25
FIXED_VOTES = 2

db.run("CREATE TABLE IF NOT EXISTS report_votes (report TEXT, voter TEXT, how TEXT, ts REAL, PRIMARY KEY (report, voter))")


def _m(lat1, lon1, lat2, lon2):
    x = math.radians(lon2 - lon1) * math.cos(math.radians((lat1 + lat2) / 2))
    return 6371000 * math.hypot(x, math.radians(lat2 - lat1))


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
    # the same problem already reported here: confirm it instead of adding a second one
    d = 0.0005
    for r in db.q("SELECT * FROM reports WHERE cat=? AND created>=? AND lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?",
                  (cat, now - REPORT_MAX_AGE_DAYS * 86400, lat - d, lat + d, lon - d, lon + d)):
        if _m(r["lat"], r["lon"], lat, lon) <= SAME_SPOT_M:
            db.run("UPDATE reports SET created=?, conf=MAX(conf, ?) WHERE id=?", (now, round(conf, 4), r["id"]))
            db.run("DELETE FROM report_votes WHERE report=?", (r["id"],))
            return _row({**r, "created": now, "conf": max(r["conf"], round(conf, 4))})
    rid = "photo-" + uuid.uuid4().hex[:12]
    db.run("INSERT INTO reports VALUES (?,?,?,?,?,?,?)", (rid, cat, round(conf, 4), round(lat, 6), round(lon, 6), now, "photo"))
    return _row({"id": rid, "cat": cat, "conf": round(conf, 4), "lat": round(lat, 6), "lon": round(lon, 6), "created": now})


def fixed(rid, voter, how, client="?"):
    """A user says the road at report rid is fine now. Returns {"removed": bool, "votes": n}."""
    if how not in ("smooth", "camera", "button"):
        raise ValueError("how must be smooth, camera or button")
    if not isinstance(voter, str) or not (8 <= len(voter) <= 40) or not voter.isalnum():
        raise ValueError("voter must be 8-40 letters/digits")
    q = _recent[client]
    now = time.time()
    while q and now - q[0] > 3600:
        q.popleft()
    if len(q) >= MAX_PER_HOUR * 4:
        raise PermissionError("too many updates, try again later")
    q.append(now)
    if not db.q("SELECT id FROM reports WHERE id=?", (rid,)):
        return {"removed": True, "votes": 0}               # already gone
    db.run("INSERT OR REPLACE INTO report_votes VALUES (?,?,?,?)", (rid, voter, how, now))
    n = db.q("SELECT COUNT(*) AS n FROM report_votes WHERE report=?", (rid,))[0]["n"]
    if n >= FIXED_VOTES:
        db.run("DELETE FROM reports WHERE id=?", (rid,))
        db.run("DELETE FROM report_votes WHERE report=?", (rid,))
        return {"removed": True, "votes": n}
    return {"removed": False, "votes": n}


def prune():
    db.run("DELETE FROM reports WHERE created < ?", (time.time() - REPORT_MAX_AGE_DAYS * 86400,))
    db.run("DELETE FROM report_votes WHERE report NOT IN (SELECT id FROM reports)")
