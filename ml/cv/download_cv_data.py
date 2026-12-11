"""
CV step 1: download road photos for the road-condition classifier.

Classes:
  normal  - road with no visible damage
  pothole - one or more potholes
  damaged - cracked or broken surface

Sources (Hugging Face):
  Programmer-RD-AI/road-issues-detection-dataset  (CC0 1.0)  -> pothole, damaged
  taroii/pothole-detection                        (licence not stated on the card) -> normal, pothole

Run:  python download_cv_data.py          (default: up to 700 potholes from the big set)
"""
import json
import random
import sys
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
RAW = HERE / "data" / "raw"
UA = {"User-Agent": "HybridPakistanMaps-StudentProject/1.0 (CV dataset)"}
SEED = 42


def listing(repo):
    req = urllib.request.Request(f"https://huggingface.co/api/datasets/{repo}", headers=UA)
    return [s["rfilename"] for s in json.load(urllib.request.urlopen(req, timeout=60))["siblings"]]


def fetch(job):
    repo, path, out = job
    if out.exists() and out.stat().st_size > 0:
        return "skip"
    url = f"https://huggingface.co/datasets/{repo}/resolve/main/{urllib.parse.quote(path)}"
    try:
        req = urllib.request.Request(url, headers=UA)
        out.write_bytes(urllib.request.urlopen(req, timeout=60).read())
        return "ok"
    except Exception as e:  # keep going; a few missing files do not matter
        return f"fail {e}"


def main():
    max_pothole = int(sys.argv[1]) if len(sys.argv) > 1 else 700
    random.seed(SEED)
    jobs = []

    big = "Programmer-RD-AI/road-issues-detection-dataset"
    files = [f for f in listing(big) if f.lower().endswith((".jpg", ".jpeg", ".png"))]
    pot = sorted(f for f in files if f.startswith("data/Road Issues/Pothole Issues/"))
    dam = sorted(f for f in files if f.startswith("data/Road Issues/Damaged Road issues/"))
    random.shuffle(pot)
    for f in pot[:max_pothole]:
        jobs.append((big, f, RAW / "pothole" / ("rid_" + Path(f).name)))
    for f in dam:
        jobs.append((big, f, RAW / "damaged" / ("rid_" + Path(f).name)))

    small = "taroii/pothole-detection"
    for f in listing(small):
        parts = f.split("/")
        if len(parts) != 3 or not f.lower().endswith((".jpg", ".jpeg", ".png")):
            continue
        cls = "normal" if parts[1] == "no pothole" else "pothole" if parts[1] == "pothole" else None
        if cls:
            jobs.append((small, f, RAW / cls / ("tar_" + parts[0] + "_" + parts[2])))

    for c in ("normal", "pothole", "damaged"):
        (RAW / c).mkdir(parents=True, exist_ok=True)
    print(f"Downloading {len(jobs)} images ...")
    done = 0
    with ThreadPoolExecutor(max_workers=6) as ex:
        for r in ex.map(fetch, jobs):
            done += 1
            if r.startswith("fail"):
                print("  ", r)
            if done % 200 == 0:
                print(f"  {done}/{len(jobs)}")
    for c in ("normal", "pothole", "damaged"):
        print(c, len(list((RAW / c).iterdir())))


if __name__ == "__main__":
    main()
