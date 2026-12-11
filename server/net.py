"""Outgoing HTTP with a SQLite cache, plus the 1-request-per-second rule for Nominatim."""
import hashlib
import threading
import time

import requests

from . import db
from .config import USER_AGENT

_session = requests.Session()
_session.headers["User-Agent"] = USER_AGENT
_slow = {}                      # host -> (lock, last request time)


class Upstream(Exception):
    """A public service failed or refused."""


def _polite(host, gap):
    lock, _ = _slow.setdefault(host, (threading.Lock(), 0.0))
    with lock:
        wait = gap - (time.time() - _slow[host][1])
        if wait > 0:
            time.sleep(wait)
        _slow[host] = (lock, time.time())


def get(url, params=None, ttl=0, min_gap=0.0, timeout=30, cache_key=None):
    """GET with an optional cache (ttl seconds). Returns (status, content_type, body bytes).
    cache_key lets callers leave secrets (API keys) out of the stored key."""
    key = hashlib.sha256((cache_key or (url + "?" + "&".join(f"{k}={v}" for k, v in sorted((params or {}).items())))).encode()).hexdigest()
    if ttl:
        hit = db.q("SELECT status, ctype, body, ts FROM http_cache WHERE key=?", (key,))
        if hit and time.time() - hit[0]["ts"] < ttl:
            return hit[0]["status"], hit[0]["ctype"], hit[0]["body"]
    if min_gap:
        _polite(requests.utils.urlparse(url).hostname, min_gap)
    try:
        r = _session.get(url, params=params, timeout=timeout)
    except requests.RequestException as e:
        raise Upstream(f"{requests.utils.urlparse(url).hostname}: {type(e).__name__}") from e
    ctype = r.headers.get("Content-Type", "application/octet-stream")
    if ttl and r.ok:
        db.run("INSERT OR REPLACE INTO http_cache(key, status, ctype, body, ts) VALUES (?,?,?,?,?)",
               (key, r.status_code, ctype, r.content, time.time()))
    return r.status_code, ctype, r.content


def get_json(url, params=None, **kw):
    import json
    status, _, body = get(url, params, **kw)
    if status >= 400:
        raise Upstream(f"{requests.utils.urlparse(url).hostname}: HTTP {status}")
    return json.loads(body)


def prune(days=7):
    db.run("DELETE FROM http_cache WHERE ts < ?", (time.time() - days * 86400,))
