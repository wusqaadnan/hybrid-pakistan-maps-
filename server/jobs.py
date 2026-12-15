"""Background jobs (APScheduler): every 12 hours the server fetches traffic and road reports
for all seven cities and keeps them in SQLite, even when no one has the app open.
Old cache entries and reports are cleaned up once a day."""
import logging
import os
import threading
import time

from apscheduler.schedulers.background import BackgroundScheduler

from . import crowd, db, net, reports, traffic
from .config import AUTO_HOURS, CITIES

log = logging.getLogger("hpm.jobs")
_sched = None
_busy = threading.Lock()
STARTUP_REFRESH = os.environ.get("HPM_STARTUP_REFRESH", "1") != "0"


def refresh_cities():
    """One TomTom call per city. Returns the job record."""
    if not traffic.enabled():
        return db.job_get("roads") or {"at": None, "ok": 0, "info": {"err": "no TomTom key on the server"}}
    if not _busy.acquire(blocking=False):
        with _busy:                       # already running (e.g. the start-up run): wait for its result
            pass
        return db.job_get("roads")
    try:
        n, ok, errs = 0, 0, {}
        for cid, bb in CITIES.items():
            try:
                n += len(traffic.live(bb, force=True))
                ok += 1
            except (net.Upstream, ValueError) as e:
                errs[cid] = str(e)
        db.job_set("roads", ok > 0, {"reports": n, "cities": ok, "errors": errs})
        log.info("road reports: %d from %d cities, errors %s", n, ok, errs or "none")
        return db.job_get("roads")
    finally:
        _busy.release()


def cleanup():
    net.prune(7)
    traffic.prune()
    reports.prune()
    crowd.prune()


def status():
    j = db.job_get("roads")
    nxt = None
    if _sched:
        job = _sched.get_job("roads")
        nxt = job.next_run_time.timestamp() if job and job.next_run_time else None
    return {"every_hours": AUTO_HOURS, "last": j and {"at": j["at"], "ok": bool(j["ok"]), **j["info"]}, "next": nxt}


def start():
    global _sched
    _sched = BackgroundScheduler(daemon=True)
    _sched.add_job(refresh_cities, "interval", hours=AUTO_HOURS, id="roads", coalesce=True, max_instances=1)
    _sched.add_job(cleanup, "interval", hours=24, id="cleanup", coalesce=True)
    _sched.start()
    last = db.job_get("roads")
    if STARTUP_REFRESH and traffic.enabled() and (not last or time.time() - last["at"] > AUTO_HOURS * 3600):
        threading.Thread(target=refresh_cities, daemon=True).start()     # missed while the server was off


def stop():
    if _sched:
        _sched.shutdown(wait=False)
