"""SQLite storage: one file, no database server. Safe to use from FastAPI's worker threads."""
import json
import sqlite3
import threading
import time

from .config import DB_PATH

_lock = threading.Lock()
_conn = sqlite3.connect(DB_PATH, check_same_thread=False)
_conn.row_factory = sqlite3.Row
_conn.execute("PRAGMA journal_mode=WAL")
_conn.executescript("""
CREATE TABLE IF NOT EXISTS http_cache (
  key TEXT PRIMARY KEY, status INTEGER, ctype TEXT, body BLOB, ts REAL);
CREATE TABLE IF NOT EXISTS incidents (
  id TEXT PRIMARY KEY, cat TEXT, mag INTEGER, descr TEXT, frm TEXT, too TEXT,
  delay INTEGER, length INTEGER, reported REAL, seen REAL, pts TEXT,
  s REAL, w REAL, n REAL, e REAL);
CREATE INDEX IF NOT EXISTS incidents_seen ON incidents(seen);
CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY, cat TEXT, conf REAL, lat REAL, lon REAL, created REAL, source TEXT);
CREATE TABLE IF NOT EXISTS jobs (
  name TEXT PRIMARY KEY, at REAL, ok INTEGER, info TEXT);
""")
_conn.commit()


def q(sql, args=()):
    with _lock:
        return [dict(r) for r in _conn.execute(sql, args).fetchall()]


def run(sql, args=()):
    with _lock:
        _conn.execute(sql, args)
        _conn.commit()


def many(sql, rows):
    with _lock:
        _conn.executemany(sql, rows)
        _conn.commit()


def job_get(name):
    r = q("SELECT * FROM jobs WHERE name=?", (name,))
    if not r:
        return None
    r = r[0]
    r["info"] = json.loads(r["info"] or "{}")
    return r


def job_set(name, ok, info):
    run("INSERT OR REPLACE INTO jobs(name, at, ok, info) VALUES (?,?,?,?)", (name, time.time(), int(ok), json.dumps(info)))
