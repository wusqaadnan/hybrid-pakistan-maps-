"""Build the permanent Pakistan map from an OpenStreetMap extract (data © OpenStreetMap contributors, ODbL).

Input : pakistan-latest.osm.pbf from https://download.geofabrik.de/asia/pakistan.html
Output: data/pk/*.json, loaded by the app on demand and drawn under the online tiles:
  base.json      country, provinces, districts (outlines), cities + towns
  roads-1.json   motorway, trunk, primary            (all zoom levels)
  roads-2.json   secondary, tertiary                 (zoom 9+)
  places.json    villages and hamlets                (zoom 11+, drawn only in view)
The full street network is not bundled (hundreds of MB); streets come from the online
tiles, or from a city downloaded in the Offline maps tab.

usage: python tools/build_pk_osm.py <pakistan-latest.osm.pbf> [--stats]
"""
import json, math, sys, pathlib, time
import osmium

PBF = sys.argv[1]
OUT = pathlib.Path(__file__).resolve().parent.parent / 'data' / 'pk'
STATS = '--stats' in sys.argv


def dp(pts, tol):
    if len(pts) < 3: return pts
    keep = [False] * len(pts); keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        x1, y1 = pts[a]; x2, y2 = pts[b]
        dx, dy = x2 - x1, y2 - y1; den = math.hypot(dx, dy)
        best, idx = 0.0, -1
        for i in range(a + 1, b):
            x, y = pts[i]
            d = abs(dy * x - dx * y + x2 * y1 - y2 * x1) / den if den else math.hypot(x - x1, y - y1)
            if d > best: best, idx = d, i
        if best > tol and idx > 0:
            keep[idx] = True; stack += [(a, idx), (idx, b)]
    return [p for p, k in zip(pts, keep) if k]


def rnd(pts, nd):
    out = []
    for x, y in pts:
        q = [round(x, nd), round(y, nd)]
        if not out or out[-1] != q: out.append(q)
    return out


ROAD1 = {'motorway', 'trunk', 'primary', 'motorway_link', 'trunk_link'}
ROAD2 = {'secondary', 'tertiary'}
PLACE_BIG = {'city': 3, 'town': 2}
PLACE_SMALL = {'village': 1, 'hamlet': 0}


class H(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.big, self.small, self.r1, self.r2, self.admin = [], [], [], [], {2: [], 4: [], 6: []}
        self.count = {}

    def node(self, n):
        pl = n.tags.get('place')
        if pl is None: return
        self.count[pl] = self.count.get(pl, 0) + 1
        name = n.tags.get('name:en') or n.tags.get('name')
        if not name or pl not in PLACE_BIG and pl not in PLACE_SMALL: return
        ur = n.tags.get('name:ur')
        ur = ur if ur and ur != name else None
        lon, lat = round(n.location.lon, 4), round(n.location.lat, 4)
        if pl in PLACE_BIG:                     # [lon, lat, rank, name, urdu|null, population]
            try: pop = int(n.tags.get('population', '0').replace(',', '').split('.')[0] or 0)
            except ValueError: pop = 0
            self.big.append([lon, lat, PLACE_BIG[pl], name, ur, pop])
        else:                                   # [lon, lat, rank, name(, urdu)]
            self.small.append([lon, lat, PLACE_SMALL[pl], name] + ([ur] if ur else []))

    def way(self, w):
        hw = w.tags.get('highway')
        if hw not in ROAD1 and hw not in ROAD2: return
        try: pts = [(nd.lon, nd.lat) for nd in w.nodes]
        except osmium.InvalidLocationError: return
        if len(pts) < 2: return
        if hw in ROAD1:
            self.r1.append((0 if hw.startswith('motorway') else 1 if hw.startswith('trunk') else 2, dp(pts, 0.0004)))
        else:
            self.r2.append((3 if hw == 'secondary' else 4, dp(pts, 0.0003)))

    def area(self, a):
        if a.tags.get('boundary') != 'administrative' or a.from_way(): return
        try: lvl = int(a.tags.get('admin_level', '0'))
        except ValueError: return
        if lvl not in self.admin: return
        if lvl == 2 and a.tags.get('ISO3166-1') != 'PK': return
        polys = []
        for outer in a.outer_rings():
            ring = [(n.lon, n.lat) for n in outer]
            polys.append([rnd(dp(ring, 0.002 if lvl < 6 else 0.0015), 4)])
        polys = [p for p in polys if len(p[0]) >= 4]
        if polys:
            self.admin[lvl].append({'type': 'Feature', 'properties': {'n': a.tags.get('name:en') or a.tags.get('name'), 'u': a.tags.get('name:ur')},
                                    'geometry': {'type': 'MultiPolygon', 'coordinates': polys}})


def main():
    t = time.time()
    h = H()
    h.apply_file(PBF, locations=True, idx='flex_mem')
    print(f'read in {time.time() - t:.0f}s; place tags: {dict(sorted(h.count.items(), key=lambda kv: -kv[1])[:12])}')
    print(f'cities/towns {len(h.big)}, villages/hamlets {len(h.small)}, roads-1 {len(h.r1)}, roads-2 {len(h.r2)}, '
          f'country {len(h.admin[2])}, provinces {len(h.admin[4])}, districts {len(h.admin[6])}')
    if STATS: return
    OUT.mkdir(parents=True, exist_ok=True)
    fc = lambda f: {'type': 'FeatureCollection', 'features': f}
    def roads(items, nd):
        return [[c, rnd(p, nd)] for c, p in items]
    files = {
        'base.json': {'source': 'OpenStreetMap contributors (ODbL), Geofabrik extract', 'built': time.strftime('%Y-%m-%d'),
                      'country': fc(h.admin[2]), 'provinces': fc(h.admin[4]), 'districts': fc(h.admin[6]), 'places': h.big},
        'roads-1.json': roads(h.r1, 4),
        'roads-2.json': roads(h.r2, 4),
        'places.json': h.small,
    }
    for name, obj in files.items():
        p = OUT / name
        p.write_text(json.dumps(obj, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
        print(f'{p.name:14s} {p.stat().st_size / 1e6:6.2f} MB')


if __name__ == '__main__':
    main()
