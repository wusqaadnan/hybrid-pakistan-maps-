"""Settings for the Python backend. Everything can be changed with environment variables."""
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent          # the pakistan-maps folder (the web app)
DATA = Path(os.environ.get("HPM_DATA", ROOT / "server" / "data"))
DATA.mkdir(parents=True, exist_ok=True)
DB_PATH = DATA / "hpm.sqlite3"

HOST = os.environ.get("HPM_HOST", "127.0.0.1")
PORT = int(os.environ.get("HPM_PORT", "8000"))

# TomTom key lives on the server only: the browser never sees it.
# From the TOMTOM_KEY environment variable, or else from server/data/tomtom_key.txt
# (written by "TomTom Key Lagayein.bat"; server/data is never uploaded to GitHub).
KEY_FILE = DATA / "tomtom_key.txt"


def _read_key_file():
    try:
        return KEY_FILE.read_text(encoding="utf-8-sig").strip()
    except OSError:
        return ""


TOMTOM_KEY = os.environ.get("TOMTOM_KEY", "").strip() or _read_key_file()

# Generic client name for the public services (their usage policies ask for one)
USER_AGENT = "HybridPakistanMaps/1.0 (student project server)"

OSRM = {"car": "https://routing.openstreetmap.de/routed-car", "foot": "https://routing.openstreetmap.de/routed-foot"}
NOMINATIM = "https://nominatim.openstreetmap.org"
TOMTOM = "https://api.tomtom.com"

# Same cities as js/offline.js and ml/features.py: [south, west, north, east]
CITIES = {
    "isb": [33.52, 72.92, 33.76, 73.18],
    "lhr": [31.42, 74.22, 31.62, 74.44],
    "khi": [24.82, 66.97, 24.97, 67.15],
    "pew": [33.95, 71.45, 34.06, 71.62],
    "mux": [30.14, 71.40, 30.25, 71.55],
    "fsd": [31.36, 73.01, 31.47, 73.15],
    "qta": [30.14, 66.95, 30.25, 67.06],
}
PK_BOUNDS = [23.6, 60.8, 37.1, 77.9]

AUTO_HOURS = 12                    # traffic + road reports for all cities, every 12 hours
INCIDENT_MAX_AGE_DAYS = 7          # forget TomTom reports after a week
REPORT_MAX_AGE_DAYS = 30           # forget photo reports after a month
