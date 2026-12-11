"""Place search (Nominatim) and routing (OSRM), proxied and cached by the server."""
from . import eta, net
from .config import NOMINATIM, OSRM


def search(q, lang="en"):
    # Nominatim policy: at most 1 request per second, cache results
    return net.get_json(f"{NOMINATIM}/search", {"format": "jsonv2", "countrycodes": "pk", "limit": 8,
                                                "accept-language": f"{lang},en", "q": q},
                        ttl=7 * 86400, min_gap=1.1)


def reverse(lat, lon, lang="en"):
    return net.get_json(f"{NOMINATIM}/reverse", {"format": "jsonv2", "lat": f"{lat:.6f}", "lon": f"{lon:.6f}",
                                                 "zoom": 17, "accept-language": f"{lang},en"},
                        ttl=7 * 86400, min_gap=1.1)


def route(profile, a, b, alternatives=False, moto_factor=1.05):
    """OSRM route JSON (same shape the app already reads) with an 'eta' (AI minutes) on every route.
    Motorcycle: car network without motorways; falls back to the plain car route."""
    base = OSRM["foot"] if profile == "foot" else OSRM["car"]
    url = f"{base}/route/v1/driving/{a[1]:.6f},{a[0]:.6f};{b[1]:.6f},{b[0]:.6f}"
    params = {"overview": "full", "geometries": "geojson", "steps": "true", "alternatives": 3 if alternatives else "false"}
    j = None
    if profile == "moto":
        try:
            j = net.get_json(url, {**params, "exclude": "motorway"}, ttl=3600)
        except net.Upstream:
            j = None
    if j is None:
        j = net.get_json(url, params, ttl=3600)
    if j.get("code") == "Ok":
        for rt in j["routes"]:
            rt["eta"] = eta.predict_osrm(rt, profile, moto_factor)
    return j
