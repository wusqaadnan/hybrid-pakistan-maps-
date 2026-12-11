"""Live traffic and road problems from TomTom, kept in SQLite.

The key stays on the server. Every TomTom answer is stored, so the server can still give
the last known reports (with their age) when TomTom fails or no key is set.
Items have the same shape as js/roads.js builds, so the app reads both the same way."""
import json
import math
import time

from . import db, net
from .config import INCIDENT_MAX_AGE_DAYS, TOMTOM, TOMTOM_KEY

CAT = {0: "other", 1: "accident", 2: "fog", 3: "danger", 4: "rain", 5: "ice", 6: "jam", 7: "lane",
       8: "closed", 9: "works", 10: "wind", 11: "flood", 14: "broken"}
FIELDS = "{incidents{type,geometry{type,coordinates},properties{id,iconCategory,magnitudeOfDelay,events{description},from,to,delay,length,lastReportTime}}}"
LIVE_TTL = 120                      # same bbox asked again within 2 minutes: answer from cache


def enabled():
    return bool(TOMTOM_KEY)


def bbox_km2(b):
    s, w, n, e = b
    return (n - s) * 111 * (e - w) * 111 * math.cos(math.radians((s + n) / 2))


def _ms(iso):
    from datetime import datetime
    try:
        return datetime.fromisoformat(iso.replace("Z", "+00:00")).timestamp() * 1000
    except (ValueError, AttributeError):
        return None


def _normalise(j, now_ms):
    out = []
    for inc in j.get("incidents") or []:
        p, g = inc.get("properties") or {}, inc.get("geometry") or {}
        if g.get("type") == "Point":
            pts = [[g["coordinates"][1], g["coordinates"][0]]]
        else:
            pts = [[la, lo] for lo, la in (g.get("coordinates") or [])]
        if not pts:
            continue
        step = max(1, len(pts) // 25)                 # keep line geometry light
        slim = [q for i, q in enumerate(pts) if i % step == 0 or i == len(pts) - 1]
        ev = p.get("events") or [{}]
        out.append({
            "id": str(p.get("id") or f"{pts[0][0]:.5f},{pts[0][1]:.5f},{p.get('iconCategory')}"),
            "cat": CAT.get(p.get("iconCategory"), "other"), "mag": p.get("magnitudeOfDelay") or 0,
            "desc": ev[0].get("description", "") if ev else "", "from": p.get("from") or "", "to": p.get("to") or "",
            "delay": p.get("delay") or 0, "length": p.get("length") or 0,
            "reported": _ms(p.get("lastReportTime")) or now_ms, "seen": now_ms, "pts": slim,
        })
    return out


def _store(items):
    rows = []
    for it in items:
        la = [q[0] for q in it["pts"]]; lo = [q[1] for q in it["pts"]]
        rows.append((it["id"], it["cat"], it["mag"], it["desc"], it["from"], it["to"], it["delay"], it["length"],
                     it["reported"], it["seen"], json.dumps(it["pts"]), min(la), min(lo), max(la), max(lo)))
    db.many("INSERT OR REPLACE INTO incidents VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", rows)


def stored(bbox, limit=400):
    """Last known reports inside bbox, newest first (no TomTom call)."""
    s, w, n, e = bbox
    since = (time.time() - INCIDENT_MAX_AGE_DAYS * 86400) * 1000
    rows = db.q("SELECT * FROM incidents WHERE seen>=? AND n>=? AND s<=? AND e>=? AND w<=? ORDER BY seen DESC LIMIT ?",
                (since, s, n, w, e, limit))
    return [{"id": r["id"], "cat": r["cat"], "mag": r["mag"], "desc": r["descr"], "from": r["frm"], "to": r["too"],
             "delay": r["delay"], "length": r["length"], "reported": r["reported"], "seen": r["seen"],
             "pts": json.loads(r["pts"])} for r in rows]


def live(bbox, force=False):
    """Ask TomTom for the incidents in bbox, store them, return them."""
    if not enabled():
        raise net.Upstream("no TomTom key on the server")
    if bbox_km2(bbox) > 9500:
        raise ValueError("area")
    s, w, n, e = bbox
    bb = f"{w:.5f},{s:.5f},{e:.5f},{n:.5f}"
    url = f"{TOMTOM}/traffic/services/5/incidentDetails"
    j = net.get_json(url, {"key": TOMTOM_KEY, "bbox": bb, "fields": FIELDS, "language": "en-GB", "timeValidityFilter": "present"},
                     ttl=0 if force else LIVE_TTL, cache_key=f"incidents:{bb}")
    items = _normalise(j, time.time() * 1000)
    _store(items)
    return items


def travel_time(a, b, profile):
    if not enabled():
        raise net.Upstream("no TomTom key on the server")
    mode = "motorcycle" if profile == "moto" else "car"
    url = f"{TOMTOM}/routing/1/calculateRoute/{a[0]:.6f},{a[1]:.6f}:{b[0]:.6f},{b[1]:.6f}/json"
    j = net.get_json(url, {"key": TOMTOM_KEY, "traffic": "true", "travelMode": mode, "routeType": "fastest"},
                     ttl=LIVE_TTL, cache_key=f"tt:{a}:{b}:{mode}")
    s = j["routes"][0]["summary"]
    return {"total": s["travelTimeInSeconds"], "delay": s.get("trafficDelayInSeconds", 0), "length": s["lengthInMeters"]}


def flow_tile(z, x, y):
    """Traffic-flow map tile (PNG). Cached 2 minutes, so many users cost one TomTom call."""
    if not enabled():
        raise net.Upstream("no TomTom key on the server")
    url = f"{TOMTOM}/traffic/map/4/tile/flow/relative0/{z}/{x}/{y}.png"
    status, ctype, body = net.get(url, {"key": TOMTOM_KEY}, ttl=LIVE_TTL, cache_key=f"flow:{z}/{x}/{y}")
    if status >= 400:
        raise net.Upstream(f"TomTom tile HTTP {status}")
    return ctype, body


def prune():
    db.run("DELETE FROM incidents WHERE seen < ?", ((time.time() - INCIDENT_MAX_AGE_DAYS * 86400) * 1000,))
