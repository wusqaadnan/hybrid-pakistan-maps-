"""Hybrid Pakistan Maps: Python backend (FastAPI).

Serves the web app and an API under /api:
  GET  /api/health                      what the server can do
  GET  /api/search?q=&lang=             place search (Nominatim, Pakistan only, cached)
  GET  /api/reverse?lat=&lon=&lang=     name of a point
  GET  /api/route?profile=&from=&to=    route (OSRM, cached) + AI travel time (eta) per route
  GET  /api/roads/incidents?bbox=       live road problems (TomTom), or last known if TomTom fails
  GET  /api/roads/traffic-time?from=&to=&profile=   live delay because of traffic
  GET  /api/traffic/tile/{z}/{x}/{y}.png            traffic-flow map tile (TomTom key stays here)
  POST /api/cv/classify                 road photo -> normal / pothole / damaged
  POST /api/traffic/probe               a phone's speed along its trip (anonymous, opt-in)
  GET  /api/traffic/live?bbox=          live traffic from users: slow and jammed spots, last 20 min
  GET  /api/reports?bbox=               shared photo reports (last 30 days)
  POST /api/reports                     add a road report (the same spot again confirms it)
  POST /api/reports/{id}/fixed          the road there is fine now (2 users: the report goes)
  GET  /api/jobs                        12-hour background update: last and next run
  POST /api/jobs/roads                  run it now

Run from the pakistan-maps folder:  python -m server
"""
import logging
import time
from contextlib import asynccontextmanager

from fastapi import FastAPI, File, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import crowd, geo, jobs, net, reports, traffic, vision
from .config import ROOT

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(message)s")
STARTED = time.time()


@asynccontextmanager
async def lifespan(app):
    jobs.start()
    yield
    jobs.stop()


app = FastAPI(title="Hybrid Pakistan Maps API", version="1.0", lifespan=lifespan)


def latlon(s, name):
    try:
        la, lo = (float(v) for v in s.split(","))
    except ValueError:
        raise HTTPException(400, f"{name} must be 'lat,lon'")
    if not (-90 <= la <= 90 and -180 <= lo <= 180):
        raise HTTPException(400, f"{name} out of range")
    return la, lo


def bbox_of(s):
    try:
        b = [float(v) for v in s.split(",")]
        assert len(b) == 4 and b[0] < b[2] and b[1] < b[3]
        return b
    except (ValueError, AssertionError):
        raise HTTPException(400, "bbox must be 'south,west,north,east'")


@app.exception_handler(net.Upstream)
async def upstream_failed(_, e):
    return JSONResponse({"detail": str(e)}, status_code=502)


@app.get("/api/health")
def health():
    return {"ok": True, "traffic": traffic.enabled(), "cv": vision.ready(), "eta": geo.eta.M is not None, "crowd": True,
            "uptime_s": round(time.time() - STARTED), "jobs": jobs.status()}


@app.get("/api/search")
def search(q: str = Query(..., min_length=2, max_length=200), lang: str = Query("en", pattern="^(en|ur)$")):
    return geo.search(q, lang)


@app.get("/api/reverse")
def reverse(lat: float, lon: float, lang: str = Query("en", pattern="^(en|ur)$")):
    return geo.reverse(lat, lon, lang)


@app.get("/api/route")
def route(profile: str = Query(..., pattern="^(car|foot|moto)$"), from_: str = Query(..., alias="from"), to: str = Query(...),
          alternatives: bool = False, moto_factor: float = Query(1.05, ge=0.5, le=2.0)):
    return geo.route(profile, latlon(from_, "from"), latlon(to, "to"), alternatives, moto_factor)


@app.get("/api/roads/incidents")
def incidents(bbox: str):
    b = bbox_of(bbox)
    if traffic.bbox_km2(b) > 9500:
        raise HTTPException(400, "area")
    if traffic.enabled():
        try:
            return {"live": True, "at": time.time() * 1000, "items": traffic.live(b)}
        except net.Upstream as e:
            return {"live": False, "err": str(e), "items": traffic.stored(b)}
    return {"live": False, "err": "no TomTom key on the server", "items": traffic.stored(b)}


@app.get("/api/roads/traffic-time")
def traffic_time(from_: str = Query(..., alias="from"), to: str = Query(...), profile: str = Query("car", pattern="^(car|moto)$")):
    return traffic.travel_time(latlon(from_, "from"), latlon(to, "to"), profile)


@app.get("/api/traffic/tile/{z}/{x}/{y}.png")
def flow_tile(z: int, x: int, y: int):
    if not (0 <= z <= 22 and 0 <= x < 2 ** z and 0 <= y < 2 ** z):
        raise HTTPException(400, "bad tile")
    ctype, body = traffic.flow_tile(z, x, y)
    return Response(body, media_type=ctype, headers={"Cache-Control": "max-age=120"})


@app.post("/api/cv/classify")
async def classify(photo: UploadFile = File(...)):
    data = await photo.read(8 * 1024 * 1024 + 1)
    if len(data) > 8 * 1024 * 1024:
        raise HTTPException(413, "photo larger than 8 MB")
    try:
        return vision.classify(data)
    except RuntimeError as e:
        raise HTTPException(503, str(e))
    except Exception:
        raise HTTPException(400, "could not read the image")


class ReportIn(BaseModel):
    cat: str = Field(pattern="^(pothole|damaged)$")
    conf: float = Field(ge=0, le=1)
    lat: float
    lon: float


@app.get("/api/reports")
def list_reports(bbox: str | None = None):
    return {"items": reports.recent(bbox_of(bbox) if bbox else None)}


def client_ip(request: Request) -> str:
    """The caller's address. Behind a local tunnel (cloudflared) every request arrives from 127.0.0.1,
    so only then trust the visitor address the tunnel adds; a direct caller cannot spoof it."""
    host = request.client.host if request.client else "?"
    if host in ("127.0.0.1", "::1"):
        return request.headers.get("cf-connecting-ip") or host
    return host


@app.post("/api/reports", status_code=201)
def add_report(r: ReportIn, request: Request):
    try:
        return reports.add(r.cat, r.conf, r.lat, r.lon, client=client_ip(request))
    except ValueError as e:
        raise HTTPException(400, str(e))
    except PermissionError as e:
        raise HTTPException(429, str(e))


class ProbeIn(BaseModel):
    trip: str = Field(min_length=8, max_length=40)
    points: list[dict] = Field(min_length=1, max_length=crowd.MAX_POINTS)


@app.post("/api/traffic/probe", status_code=201)
def add_probe(p: ProbeIn, request: Request):
    try:
        return {"kept": crowd.add(p.trip, p.points, client=client_ip(request))}
    except ValueError as e:
        raise HTTPException(400, str(e))
    except PermissionError as e:
        raise HTTPException(429, str(e))


@app.get("/api/traffic/live")
def live_traffic(bbox: str):
    b = bbox_of(bbox)                     # all of Pakistan is allowed: at most 2000 spots come back
    return {"at": time.time() * 1000, "minutes": crowd.LIVE_MIN, "cells": crowd.live(b)}


class FixedIn(BaseModel):
    voter: str = Field(min_length=8, max_length=40)
    how: str = Field(pattern="^(smooth|camera|button)$")


@app.post("/api/reports/{rid}/fixed")
def report_fixed(rid: str, f: FixedIn, request: Request):
    try:
        return reports.fixed(rid, f.voter, f.how, client=client_ip(request))
    except ValueError as e:
        raise HTTPException(400, str(e))
    except PermissionError as e:
        raise HTTPException(429, str(e))


@app.get("/api/jobs")
def job_status():
    return jobs.status()


@app.post("/api/jobs/roads")
def job_run():
    jobs.refresh_cities()
    return jobs.status()


# ---------- the web app itself ----------
for folder in ("css", "js", "data"):
    app.mount(f"/{folder}", StaticFiles(directory=ROOT / folder), name=folder)


@app.get("/")
def index():
    return FileResponse(ROOT / "index.html")


@app.get("/{name}")
def root_file(name: str):
    allowed = {"index.html", "sw.js", "icon.svg", "manifest.webmanifest"}
    if name not in allowed:
        raise HTTPException(404)
    return FileResponse(ROOT / name, headers={"Cache-Control": "no-cache"} if name == "sw.js" else None)
