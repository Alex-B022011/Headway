#!/usr/bin/env python3
"""Landmarks for search, from OpenStreetMap: named places notable enough to have a Wikidata entry.

  pip install osmium shapely
  curl -O https://download.bbbike.org/osm/bbbike/NewYork/NewYork.osm.pbf
  python3 scripts/fetch-places.py NewYork.osm.pbf     ->  public/data/places.json
"""
import json, sys
from pathlib import Path
import osmium
from shapely import wkb

BOX = (-74.27, 40.49, -73.68, 40.93)
def kind(t):
    if "name" not in t or t.get("highway") or t.get("railway") or t.get("public_transport") or t.get("route"): return None
    a, to, l, h = t.get("amenity"), t.get("tourism"), t.get("leisure"), t.get("historic")
    note = "wikidata" in t or "wikipedia" in t
    if t.get("aeroway") in ("aerodrome", "terminal"): return "Airport" if t.get("aeroway") == "aerodrome" and note else ("Airport terminal" if t.get("aeroway") == "terminal" and "Terminal" in t["name"] else None)
    if a == "hospital": return "Hospital"
    if a in ("university", "college") and note: return "College"
    if l == "stadium" or (t.get("building") == "stadium"): return "Stadium"
    if a == "theatre" and note: return "Theater"
    if a in ("arts_centre", "events_venue", "marketplace", "library", "courthouse", "townhall", "place_of_worship", "music_venue", "cinema", "school") and note: return {"library": "Library", "marketplace": "Market", "school": "School", "place_of_worship": "Place of worship", "cinema": "Movie theater"}.get(a, "Landmark")
    if to in ("museum", "zoo", "aquarium", "theme_park", "gallery") : return {"museum": "Museum", "zoo": "Zoo", "aquarium": "Aquarium"}.get(to, "Attraction") if note or to in ("museum", "zoo", "aquarium") else None
    if to in ("attraction", "viewpoint", "hotel") and note: return "Hotel" if to == "hotel" else "Attraction"
    if l in ("park", "garden", "beach_resort") and note: return "Park"
    if t.get("natural") == "beach": return "Beach"
    if t.get("shop") in ("mall", "department_store"): return "Shopping"
    if (t.get("building") or h or t.get("office") or t.get("man_made") == "bridge") and note: return "Landmark"
    return None

class Scan(osmium.SimpleHandler):
    def __init__(s): super().__init__(); s.out = {}; s.f = osmium.geom.WKBFactory()
    def put(s, t, k, x, y, size=0):
        if BOX[0] < x < BOX[2] and BOX[1] < y < BOX[3]:
            key = (t["name"], round(x, 2), round(y, 2)); alt = t.get("alt_name") or t.get("short_name") or ""
            if key not in s.out or s.out[key][4] < size: s.out[key] = [t["name"], round(x, 5), round(y, 5), k, size, alt.split(";")[0]]
    def node(s, n):
        k = kind(n.tags)
        if k: s.put(n.tags, k, n.location.lon, n.location.lat)
    def area(s, a):
        k = kind(a.tags)
        if k:
            try: g = wkb.loads(s.f.create_multipolygon(a), hex=True)
            except Exception: return
            p = g.representative_point(); s.put(a.tags, k, p.x, p.y, g.area)
h = Scan(); h.apply_file(sys.argv[1], locations=True)
rows = sorted(h.out.values(), key=lambda r: -r[4])
out = [[r[0], r[1], r[2], r[3]] + ([r[5]] if r[5] else []) for r in rows]
Path(__file__).parent.parent.joinpath("public/data/places.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")))
print(len(out), [r for r in out if any(w in r[0] for w in ("Empire State", "Yankee Stadium", "Barclays", "High Line", "Madison Square", "Stuyvesant High", "JFK", "Kennedy International", "Citi Field", "Metropolitan Museum"))])
