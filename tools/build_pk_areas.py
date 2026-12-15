"""Build data/pk/areas.json: the named neighbourhoods (mohallay) of every district, from OpenStreetMap
(data © OpenStreetMap contributors, ODbL).

Input : pakistan-latest.osm.pbf from https://download.geofabrik.de/asia/pakistan.html
        data/pk/base.json (district outlines, made by tools/build_pk_osm.py)
Output: data/pk/areas.json
  { "districts": [[name, urdu|null], ...],
    "areas": [[lon, lat, rank, name, urdu|null, district index|-1], ...] }
  rank 2 suburb / borough, 1 quarter, 0 neighbourhood or named housing area (landuse=residential)
Taken from place nodes and from place / residential areas (their centre). A name that appears twice
within about 1 km (a node and an area for the same mohalla) is kept once.

usage: python tools/build_pk_areas.py <pakistan-latest.osm.pbf>
"""
import json, math, sys, pathlib, time
import osmium

PBF = sys.argv[1]
OUT = pathlib.Path(__file__).resolve().parent.parent / 'data' / 'pk'
RANK = {'suburb': 2, 'borough': 2, 'quarter': 1, 'neighbourhood': 0, 'city_block': 0}


def names(tags):
    name = tags.get('name:en') or tags.get('name')
    ur = tags.get('name:ur')
    return name, (ur if ur and ur != name else None)


class H(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.rows = []

    def node(self, n):
        rank = RANK.get(n.tags.get('place'))
        if rank is None: return
        name, ur = names(n.tags)
        if name: self.rows.append([round(n.location.lon, 5), round(n.location.lat, 5), rank, name, ur])

    def area(self, a):
        rank = RANK.get(a.tags.get('place'))
        if rank is None and a.tags.get('landuse') == 'residential': rank = 0
        if rank is None: return
        name, ur = names(a.tags)
        if not name: return
        best = None                                  # centre of the largest outer ring
        for outer in a.outer_rings():
            pts = [(nd.lon, nd.lat) for nd in outer]
            if len(pts) < 3: continue
            s = cx = cy = 0.0
            for (x1, y1), (x2, y2) in zip(pts, pts[1:] + pts[:1]):
                c = x1 * y2 - x2 * y1; s += c; cx += (x1 + x2) * c; cy += (y1 + y2) * c
            if abs(s) < 1e-12: cx, cy = sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)
            else: cx, cy = cx / (3 * s), cy / (3 * s)
            if best is None or abs(s) > best[0]: best = (abs(s), cx, cy)
        if best: self.rows.append([round(best[1], 5), round(best[2], 5), rank, name, ur])


def inside(x, y, ring):
    hit = False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1: hit = not hit
    return hit


def main():
    t = time.time()
    h = H()
    h.apply_file(PBF, locations=True, idx='flex_mem')
    print(f'read in {time.time() - t:.0f}s: {len(h.rows)} named areas')

    # one row per mohalla: same name within ~1 km, keep the higher rank (nodes come first, so a node wins a tie)
    keep, seen = [], {}
    for r in sorted(h.rows, key=lambda r: -r[2]):
        key = r[3].casefold()
        if any(math.hypot(r[0] - q[0], r[1] - q[1]) < 0.01 for q in seen.get(key, ())): continue
        seen.setdefault(key, []).append(r); keep.append(r)

    base = json.loads((OUT / 'base.json').read_text(encoding='utf-8'))
    dist = []
    for f in base['districts']['features']:
        rings = [poly[0] for poly in f['geometry']['coordinates']]
        xs = [p[0] for r in rings for p in r]; ys = [p[1] for r in rings for p in r]
        dist.append((rings, min(xs), min(ys), max(xs), max(ys)))
    for r in keep:
        x, y = r[0], r[1]
        r.append(next((i for i, (rings, a, b, c, d) in enumerate(dist)
                       if a <= x <= c and b <= y <= d and any(inside(x, y, ring) for ring in rings)), -1))
    keep.sort(key=lambda r: (r[5], -r[2], r[3]))

    out = {'source': 'OpenStreetMap contributors (ODbL), Geofabrik extract', 'built': time.strftime('%Y-%m-%d'),
           'districts': [[f['properties']['n'], f['properties'].get('u')] for f in base['districts']['features']],
           'areas': keep}
    p = OUT / 'areas.json'
    p.write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    covered = len({r[5] for r in keep if r[5] >= 0})
    print(f'{len(keep)} mohallay after merging duplicates; {sum(r[5] < 0 for r in keep)} outside every district; '
          f'{covered} of {len(dist)} districts have at least one; {p.stat().st_size / 1e6:.2f} MB')


if __name__ == '__main__':
    main()
