"""API tests for the Python backend. No internet needed: outside services are mocked.

Run from the pakistan-maps folder:  python -m pytest server/tests -q
"""
import io
import json
import os
import tempfile

os.environ["HPM_DATA"] = tempfile.mkdtemp(prefix="hpm-test-")      # fresh SQLite file
os.environ["TOMTOM_KEY"] = "TESTKEY"
os.environ["HPM_STARTUP_REFRESH"] = "0"                          # no real network calls from a start-up job

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from server import net, traffic, vision
from server.main import app

calls = []

OSRM_ROUTE = {"code": "Ok", "routes": [{
    "distance": 3800.0, "duration": 360.0,
    "geometry": {"type": "LineString", "coordinates": [[73.0372, 33.7295], [73.045, 33.72], [73.0503, 33.7077]]},
    "legs": [{"steps": [
        {"maneuver": {"type": "depart", "location": [73.0372, 33.7295]}, "name": "A", "distance": 100},
        {"maneuver": {"type": "turn", "modifier": "left", "location": [73.045, 33.72]}, "name": "B", "distance": 3000},
        {"maneuver": {"type": "arrive", "location": [73.0503, 33.7077]}, "name": "", "distance": 0}]}]}]}
INCIDENTS = {"incidents": [
    {"type": "Feature", "geometry": {"type": "Point", "coordinates": [73.06, 33.71]},
     "properties": {"id": "j1", "iconCategory": 6, "magnitudeOfDelay": 3, "events": [{"description": "Stationary traffic"}],
                    "from": "Jinnah Avenue", "delay": 420, "lastReportTime": "2026-12-09T10:00:00Z"}},
    {"type": "Feature", "geometry": {"type": "LineString", "coordinates": [[73.05, 33.70], [73.051, 33.701]]},
     "properties": {"id": "w1", "iconCategory": 9, "events": [{"description": "Roadworks"}]}}]}


def fake_get(url, params=None, ttl=0, min_gap=0.0, timeout=30, cache_key=None):
    calls.append((url, dict(params or {})))
    if "nominatim" in url and url.endswith("/search"):
        body = [{"lat": "33.7295", "lon": "73.0372", "display_name": "Faisal Mosque, Islamabad, Pakistan", "type": "place_of_worship"}]
    elif "nominatim" in url:
        body = {"display_name": "Blue Area, Islamabad, Pakistan"}
    elif "routed-" in url:
        if params and params.get("exclude"):
            return 400, "application/json", b'{"code":"InvalidValue"}'
        body = OSRM_ROUTE
    elif "incidentDetails" in url:
        body = INCIDENTS
    elif "calculateRoute" in url:
        body = {"routes": [{"summary": {"travelTimeInSeconds": 960, "trafficDelayInSeconds": 540, "lengthInMeters": 3800}}]}
    elif "/tile/flow/" in url:
        return 200, "image/png", b"\x89PNG fake"
    else:
        return 404, "text/plain", b""
    return 200, "application/json", json.dumps(body).encode()


@pytest.fixture(autouse=True)
def mock_net(monkeypatch):
    calls.clear()
    monkeypatch.setattr(net, "get", fake_get)


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def test_health(client):
    j = client.get("/api/health").json()
    assert j["ok"] and j["traffic"] and j["eta"]
    assert j["jobs"]["every_hours"] == 12


def test_search_pakistan_only(client):
    j = client.get("/api/search", params={"q": "Faisal Mosque", "lang": "ur"}).json()
    assert j[0]["display_name"].startswith("Faisal Mosque")
    url, params = calls[-1]
    assert params["countrycodes"] == "pk" and params["accept-language"] == "ur,en"


def test_search_validation(client):
    assert client.get("/api/search", params={"q": "x"}).status_code == 422
    assert client.get("/api/search", params={"q": "lahore", "lang": "fr"}).status_code == 422


def test_route_has_ai_eta(client):
    j = client.get("/api/route", params={"profile": "car", "from": "33.7295,73.0372", "to": "33.7077,73.0503"}).json()
    eta = j["routes"][0]["eta"]
    assert eta["dnn"] > 0 and eta["linear"] > 0


def test_moto_falls_back_without_exclude(client):
    j = client.get("/api/route", params={"profile": "moto", "from": "33.7295,73.0372", "to": "33.7077,73.0503"}).json()
    assert j["code"] == "Ok"
    assert any(p.get("exclude") == "motorway" for _, p in calls) and not calls[-1][1].get("exclude")
    car = client.get("/api/route", params={"profile": "car", "from": "33.7295,73.0372", "to": "33.7077,73.0503"}).json()
    assert j["routes"][0]["eta"]["dnn"] == pytest.approx(car["routes"][0]["eta"]["dnn"] * 1.05, rel=0.01)


def test_route_bad_point(client):
    assert client.get("/api/route", params={"profile": "car", "from": "abc", "to": "1,2"}).status_code == 400
    assert client.get("/api/route", params={"profile": "bus", "from": "1,2", "to": "1,2"}).status_code == 422


def test_incidents_live_and_stored(client):
    j = client.get("/api/roads/incidents", params={"bbox": "33.69,73.03,33.74,73.07"}).json()
    assert j["live"] and {i["cat"] for i in j["items"]} == {"jam", "works"}
    jam = next(i for i in j["items"] if i["id"] == "j1")
    assert jam["pts"] == [[33.71, 73.06]] and jam["delay"] == 420
    assert "key" in calls[-1][1]                                     # the server added its key
    assert {i["id"] for i in traffic.stored([33.69, 73.03, 33.74, 73.07])} == {"j1", "w1"}


def test_incidents_area_limit(client):
    assert client.get("/api/roads/incidents", params={"bbox": "24,60,37,77"}).status_code == 400


def test_traffic_time(client):
    j = client.get("/api/roads/traffic-time", params={"from": "33.7295,73.0372", "to": "33.7077,73.0503"}).json()
    assert j == {"total": 960, "delay": 540, "length": 3800}


def test_flow_tile_proxy(client):
    r = client.get("/api/traffic/tile/12/2900/1650.png")
    assert r.status_code == 200 and r.headers["content-type"] == "image/png"
    assert client.get("/api/traffic/tile/3/99/0.png").status_code == 400


def test_reports_shared(client):
    r = client.post("/api/reports", json={"cat": "pothole", "conf": 0.89, "lat": 33.72, "lon": 73.05})
    assert r.status_code == 201
    rid = r.json()["id"]
    items = client.get("/api/reports", params={"bbox": "33.7,73.0,33.75,73.1"}).json()["items"]
    assert any(i["id"] == rid and i["photo"] for i in items)
    assert client.post("/api/reports", json={"cat": "pothole", "conf": 0.9, "lat": 51.5, "lon": -0.1}).status_code == 400
    assert client.post("/api/reports", json={"cat": "cat", "conf": 0.9, "lat": 33.7, "lon": 73.0}).status_code == 422


def test_jobs_refresh_all_cities(client):
    j = client.post("/api/jobs/roads").json()
    assert j["last"]["ok"] and j["last"]["cities"] == 7 and j["next"]


@pytest.mark.skipif(not vision.ready(), reason="js/cv-model.js is not the MobileNetV2 export")
def test_classify_photo(client):
    buf = io.BytesIO()
    Image.new("RGB", (320, 240), (120, 120, 120)).save(buf, "JPEG")
    j = client.post("/api/cv/classify", files={"photo": ("road.jpg", buf.getvalue(), "image/jpeg")}).json()
    assert j["label"] in ("normal", "pothole", "damaged")
    assert abs(sum(j["probs"].values()) - 1) < 1e-3
    assert client.post("/api/cv/classify", files={"photo": ("x.jpg", b"not an image", "image/jpeg")}).status_code == 400


def test_serves_the_app(client):
    assert "Hybrid Pakistan Maps" in client.get("/").text
    assert client.get("/js/backend.js").status_code == 200
    assert client.get("/server/config.py").status_code == 404


def test_live_traffic_from_users(client):
    import time as _t
    now = _t.time() * 1000
    slow = [{"t": now - i * 5000, "lat": 31.5204 + i * 0.00005, "lon": 74.3587, "speed": 2.0} for i in range(6)]    # 7 km/h
    fast = [{"t": now - i * 5000, "lat": 31.6000 + i * 0.00005, "lon": 74.3000, "speed": 12.0} for i in range(6)]   # 43 km/h
    r = client.post("/api/traffic/probe", json={"trip": "abcd1234efgh", "points": slow + fast})
    assert r.status_code == 201 and r.json()["kept"] == 12
    bad = client.post("/api/traffic/probe", json={"trip": "abcd1234efgh", "points": [{"t": now, "lat": 51.5, "lon": 0.1, "speed": 5}]})
    assert bad.status_code == 201 and bad.json()["kept"] == 0                       # outside Pakistan: dropped
    assert client.post("/api/traffic/probe", json={"trip": "x", "points": slow}).status_code == 422
    cells = client.get("/api/traffic/live", params={"bbox": "31.4,74.2,31.7,74.5"}).json()["cells"]
    jam = [c for c in cells if abs(c["lat"] - 31.52) < 0.01]
    free = [c for c in cells if abs(c["lat"] - 31.60) < 0.01]
    assert jam and jam[0]["level"] == 2 and jam[0]["kmh"] == 7
    assert free and free[0]["level"] == 0


def test_report_confirm_and_fixed(client):
    a = client.post("/api/reports", json={"cat": "pothole", "conf": 0.8, "lat": 31.40, "lon": 74.20}).json()
    b = client.post("/api/reports", json={"cat": "pothole", "conf": 0.9, "lat": 31.40005, "lon": 74.20005}).json()
    assert b["id"] == a["id"] and b["conf"] == 0.9                    # same spot: confirmed, not doubled
    near = lambda: [r for r in client.get("/api/reports", params={"bbox": "31.39,74.19,31.41,74.21"}).json()["items"]]
    assert len(near()) == 1
    v1 = client.post(f"/api/reports/{a['id']}/fixed", json={"voter": "voterAAAA1111", "how": "smooth"}).json()
    assert v1 == {"removed": False, "votes": 1}
    v1b = client.post(f"/api/reports/{a['id']}/fixed", json={"voter": "voterAAAA1111", "how": "button"}).json()
    assert v1b["votes"] == 1                                         # the same user twice counts once
    v2 = client.post(f"/api/reports/{a['id']}/fixed", json={"voter": "voterBBBB2222", "how": "camera"}).json()
    assert v2["removed"] is True and near() == []
