#!/usr/bin/env python3
"""Generuje data/streets.json dla gry „Ulice Warszawy” z OpenStreetMap.

Źródła:
  * Overpass API – drogi z nazwą w granicach 4 dzielnic Warszawy
    (Bielany, Żoliborz, Wola, Śródmieście),
  * Nominatim – uproszczone poligony granic dzielnic (do przycinania
    geometrii i rysowania obrysu dzielnicy na mapie).

Klasyfikacja ulic (1 = najważniejsze, 2 = ważne, 3 = pozostałe) jest
automatyczna, na podstawie danych OSM: kategoria drogi (highway),
długość w obrębie dzielnicy, liczba pasów, obecność artykułu Wikipedia
(sygnał znaczenia) oraz typ nazwy (most/plac/aleja). Klasa 1 to ulice
z wynikiem >= 90 albo 20 najwyżej ocenianych w dzielnicy; klasa 2 to
wynik >= 50, uzupełniona do min. 28 ulic kolejnymi z rankingu, jeśli
dzielnica jest mała. Jedyna ręczna korekta: Trakt Królewski w
Śródmieściu (Nowy Świat, Krakowskie Przedmieście, Plac Zamkowy) ma
niską kategorię drogową w OSM, a wysoką rangę kulturową, więc te trzy
nazwy są podniesione do klasy 1.

Użycie:
    python3 tools/generate_data.py [--cache KATALOG]

Surowe odpowiedzi API są cache'owane w katalogu cache (domyślnie
tools/.cache), żeby ponowne uruchomienia nie obciążały Overpassa.
Dane OSM: © autorzy OpenStreetMap, licencja ODbL.
"""

import argparse
import json
import math
import os
import re
import sys
import time
import unicodedata
import urllib.parse
import urllib.request
from datetime import date

DISTRICTS = [
    {"id": "bielany", "name": "Bielany", "relation": 2531981, "color": "#58cc02"},
    {"id": "zoliborz", "name": "Żoliborz", "relation": 2531983, "color": "#1cb0f6"},
    {"id": "wola", "name": "Wola", "relation": 2531982, "color": "#ff9600"},
    {"id": "srodmiescie", "name": "Śródmieście", "relation": 2534036, "color": "#ce82ff"},
]

OVERPASS_ENDPOINTS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.nchc.org.tw/api/interpreter",
]

HIGHWAY_RANK = {
    "motorway": 100, "trunk": 100, "primary": 90, "secondary": 75,
    "tertiary": 55, "unclassified": 35, "residential": 20,
    "living_street": 15, "pedestrian": 25,
}
HIGHWAY_RE = "^(" + "|".join(HIGHWAY_RANK) + ")$"

# Nazwy wykluczone z puli pytań: ronda i tunele to punkty, nie ulice do nauki.
EXCLUDE_PREFIX = ("Rondo ", "Tunel ")
# Czysto piesze aleje parkowe/cmentarne, bulwary, pasaże itp. – nie są ulicami.
PURE_PEDESTRIAN_EXCLUDE = (
    "Aleja ", "Pasaż ", "Bulwar ", "Promenada ", "Strona ",
    "Mały Dziedziniec", "Patelnia", "Pomnik ",
)
# Ręczna korekta znaczenia kulturowego (patrz docstring).
ICONIC_CLASS1 = {
    "srodmiescie": {"Nowy Świat", "Krakowskie Przedmieście", "Plac Zamkowy"},
}

USER_AGENT = "UliceWarszawyGame/1.0 (educational PWA; data generation)"


def http_get_json(url):
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=60) as resp:
        return json.load(resp)


def fetch_overpass(district, cache_dir):
    path = os.path.join(cache_dir, district["id"] + ".json")
    if os.path.exists(path):
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    area_id = 3600000000 + district["relation"]
    query = (
        f'[out:json][timeout:180];area({area_id})->.d;'
        f'way(area.d)["highway"~"{HIGHWAY_RE}"]["name"];out geom;'
    )
    last_err = None
    for endpoint in OVERPASS_ENDPOINTS:
        try:
            print(f"Overpass: {district['name']} <- {endpoint}", file=sys.stderr)
            data = urllib.parse.urlencode({"data": query}).encode()
            req = urllib.request.Request(
                endpoint, data=data, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=240) as resp:
                payload = json.load(resp)
            if payload.get("elements"):
                with open(path, "w", encoding="utf-8") as fh:
                    json.dump(payload, fh, ensure_ascii=False)
                return payload
            last_err = "pusta odpowiedź"
        except Exception as exc:  # próbujemy kolejny endpoint
            last_err = exc
            print(f"  błąd: {exc}", file=sys.stderr)
            time.sleep(5)
    raise RuntimeError(f"Overpass niedostępny dla {district['name']}: {last_err}")


def fetch_boundary(district, cache_dir):
    path = os.path.join(cache_dir, f"boundary-{district['relation']}.json")
    if os.path.exists(path):
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    url = "https://nominatim.openstreetmap.org/lookup?" + urllib.parse.urlencode({
        "osm_ids": f"R{district['relation']}", "format": "jsonv2",
        "polygon_geojson": 1, "polygon_threshold": 0.0003,
    })
    payload = http_get_json(url)[0]
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, ensure_ascii=False)
    time.sleep(1)  # Nominatim: max 1 zapytanie/s
    return payload


def boundary_rings(payload):
    """Zwraca listę pierścieni [(lat, lon), ...] z GeoJSON Nominatim."""
    geom = payload["geojson"]
    polys = [geom["coordinates"]] if geom["type"] == "Polygon" else geom["coordinates"]
    rings = []
    for poly in polys:
        for ring in poly:
            rings.append([(lat, lon) for lon, lat in ring])
    return rings


def haversine(a, b):
    r = 6371000.0
    p1, p2 = math.radians(a[0]), math.radians(b[0])
    dp, dl = p2 - p1, math.radians(b[1] - a[1])
    x = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(x))


def line_length(line):
    return sum(haversine(line[i], line[i + 1]) for i in range(len(line) - 1))


def point_in_ring(pt, ring):
    lat, lon = pt
    inside = False
    j = len(ring) - 1
    for i in range(len(ring)):
        yi, xi = ring[i]
        yj, xj = ring[j]
        if (yi > lat) != (yj > lat):
            x_at = xi + (lat - yi) * (xj - xi) / (yj - yi)
            if lon < x_at:
                inside = not inside
        j = i
    return inside


def dist_to_segment_m(pt, a, b):
    # Lokalna projekcja metryczna wokół pt.
    kx = 111320.0 * math.cos(math.radians(pt[0]))
    ky = 110540.0
    px, py = 0.0, 0.0
    ax, ay = (a[1] - pt[1]) * kx, (a[0] - pt[0]) * ky
    bx, by = (b[1] - pt[1]) * kx, (b[0] - pt[0]) * ky
    dx, dy = bx - ax, by - ay
    if dx == dy == 0:
        return math.hypot(px - ax, py - ay)
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))


def near_boundary(pt, rings, tolerance_m=80.0):
    for ring in rings:
        for i in range(len(ring) - 1):
            if dist_to_segment_m(pt, ring[i], ring[i + 1]) <= tolerance_m:
                return True
    return False


def clip_line_to_district(line, rings):
    """Zostawia pododcinki, których środek jest w dzielnicy lub przy granicy."""
    if not rings:
        return [line]
    pieces, current = [], []
    for i in range(len(line) - 1):
        a, b = line[i], line[i + 1]
        mid = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
        inside = any(point_in_ring(mid, ring) for ring in rings)
        if inside or near_boundary(mid, rings):
            if not current:
                current = [a]
            current.append(b)
        else:
            if len(current) >= 2:
                pieces.append(current)
            current = []
    if len(current) >= 2:
        pieces.append(current)
    return pieces


def simplify(line, tolerance_m=10.0):
    """Douglas-Peucker w metrach."""
    if len(line) <= 2:
        return line
    keep = [False] * len(line)
    keep[0] = keep[-1] = True
    stack = [(0, len(line) - 1)]
    while stack:
        lo, hi = stack.pop()
        if hi - lo < 2:
            continue
        dmax, idx = 0.0, None
        for i in range(lo + 1, hi):
            d = dist_to_segment_m(line[i], line[lo], line[hi])
            if d > dmax:
                dmax, idx = d, i
        if idx is not None and dmax > tolerance_m:
            keep[idx] = True
            stack.append((lo, idx))
            stack.append((idx, hi))
    return [pt for pt, k in zip(line, keep) if k]


def street_type(name):
    for prefix, typ in [
        ("Most ", "most"), ("Plac ", "plac"), ("Aleja ", "aleja"),
        ("Aleje ", "aleja"), ("Wybrzeże ", "wybrzeze"), ("Rynek ", "plac"),
        ("Bulwar ", "bulwar"), ("Pasaż ", "pasaz"),
    ]:
        if name.startswith(prefix):
            return typ
    return "ulica"


def display_name(name):
    return ("ul. " + name) if street_type(name) == "ulica" else name


def slugify(name):
    ascii_name = unicodedata.normalize("NFKD", name)
    ascii_name = "".join(c for c in ascii_name if not unicodedata.combining(c))
    ascii_name = ascii_name.replace("ł", "l").replace("Ł", "L")
    return re.sub(r"[^a-z0-9]+", "-", ascii_name.lower()).strip("-")


def score_street(name, agg):
    score = agg["rank"]
    score += min(18.0, math.log10(max(agg["len"], 1)) * 6 - 6)
    score += min(agg["lanes"], 6) * 2
    if agg["wiki"]:
        score += 14
    if name.startswith("Most "):
        score += 30
    if name.startswith(("Aleja ", "Aleje ")):
        score += 5
    if name.startswith("Plac "):
        score += 12
    if agg["len"] < 200 and not name.startswith(("Plac ", "Most ")):
        score -= 10
    return round(score, 1)


def build_district(district, cache_dir):
    raw = fetch_overpass(district, cache_dir)
    rings = boundary_rings(fetch_boundary(district, cache_dir))
    grouped = {}
    for el in raw["elements"]:
        tags = el.get("tags", {})
        name = (tags.get("name") or "").strip()
        highway = tags.get("highway")
        if not name or highway not in HIGHWAY_RANK:
            continue
        geom = [(p["lat"], p["lon"]) for p in el.get("geometry", [])]
        if len(geom) < 2:
            continue
        agg = grouped.setdefault(name, {
            "lines": [], "rank": 0, "types": set(), "lanes": 0, "wiki": False,
        })
        agg["types"].add(highway)
        agg["rank"] = max(agg["rank"], HIGHWAY_RANK[highway])
        agg["wiki"] = agg["wiki"] or ("wikipedia" in tags)
        try:
            agg["lanes"] = max(agg["lanes"], int(tags.get("lanes", 0)))
        except (TypeError, ValueError):
            pass
        for piece in clip_line_to_district(geom, rings):
            agg["lines"].append(piece)

    streets = []
    for name, agg in grouped.items():
        if name.startswith(EXCLUDE_PREFIX):
            continue
        if agg["types"] == {"pedestrian"} and name.startswith(PURE_PEDESTRIAN_EXCLUDE):
            continue
        # Uprość, usuń krótkie ogryzki i duplikaty odcinków.
        lines, seen = [], set()
        for line in agg["lines"]:
            simple = simplify(line)
            if len(simple) < 2:
                continue
            if line_length(simple) < 25 and not name.startswith(("Plac ", "Most ")):
                continue
            key = tuple(sorted([
                (round(simple[0][0], 5), round(simple[0][1], 5)),
                (round(simple[-1][0], 5), round(simple[-1][1], 5)),
            ]))
            if key in seen:
                continue
            seen.add(key)
            lines.append(simple)
        if not lines:
            continue
        total_len = sum(line_length(l) for l in lines)
        if total_len < 90 and not name.startswith(("Plac ", "Most ")):
            continue
        agg["len"] = total_len
        streets.append({
            "name": name, "lines": lines, "len": total_len,
            "score": score_street(name, agg),
        })

    streets.sort(key=lambda s: -s["score"])
    iconic = ICONIC_CLASS1.get(district["id"], set())
    for idx, st in enumerate(streets):
        if st["score"] >= 90 or idx < 20 or st["name"] in iconic:
            st["cls"] = 1
        elif st["score"] >= 50:
            st["cls"] = 2
        else:
            st["cls"] = 3
    # Małe dzielnice: uzupełnij klasę 2 do min. 28 ulic z rankingu.
    class2 = [s for s in streets if s["cls"] == 2]
    if len(class2) < 28:
        for st in streets:
            if len(class2) >= 28:
                break
            if st["cls"] == 3:
                st["cls"] = 2
                class2.append(st)
    return streets, rings


def street_record(district, st):
    lines = [[[round(lat, 5), round(lon, 5)] for lat, lon in line]
             for line in st["lines"]]
    all_pts = [pt for line in lines for pt in line]
    lats = [p[0] for p in all_pts]
    lons = [p[1] for p in all_pts]
    longest = max(lines, key=lambda l: line_length([tuple(p) for p in l]))
    center = longest[len(longest) // 2]
    return {
        "id": f"{district['id']}:{slugify(st['name'])}",
        "n": st["name"],
        "dn": display_name(st["name"]),
        "d": district["id"],
        "c": st["cls"],
        "t": street_type(st["name"]),
        "s": st["score"],
        "l": int(st["len"]),
        "b": [round(min(lats), 5), round(min(lons), 5),
              round(max(lats), 5), round(max(lons), 5)],
        "ctr": center,
        "g": lines,
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--cache", default=os.path.join(
        os.path.dirname(os.path.abspath(__file__)), ".cache"))
    parser.add_argument("--out", default=os.path.join(
        os.path.dirname(os.path.abspath(__file__)), "..", "data", "streets.json"))
    args = parser.parse_args()
    os.makedirs(args.cache, exist_ok=True)
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)

    out_districts, out_streets, counts = [], [], {}
    for district in DISTRICTS:
        streets, rings = build_district(district, args.cache)
        counts[district["id"]] = {
            cls: sum(1 for s in streets if s["cls"] == cls) for cls in (1, 2, 3)
        }
        # Obrys dzielnicy: tylko największy pierścień, uproszczony.
        outline = []
        if rings:
            main_ring = max(rings, key=len)
            outline = [[round(lat, 5), round(lon, 5)]
                       for lat, lon in simplify(main_ring, 60.0)]
        pts = outline or [[52.23, 21.0]]
        out_districts.append({
            "id": district["id"], "name": district["name"],
            "color": district["color"], "outline": outline,
            "b": [min(p[0] for p in pts), min(p[1] for p in pts),
                  max(p[0] for p in pts), max(p[1] for p in pts)],
        })
        out_streets.extend(street_record(district, st) for st in streets)
        print(district["name"], counts[district["id"]],
              "razem", len(streets), file=sys.stderr)

    payload = {
        "meta": {
            "generated": date.today().isoformat(),
            "source": "OpenStreetMap (Overpass API + Nominatim), licencja ODbL",
            "counts": counts,
        },
        "districts": out_districts,
        "streets": out_streets,
    }
    with open(args.out, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, ensure_ascii=False, separators=(",", ":"))
    size = os.path.getsize(args.out)
    print(f"Zapisano {args.out}: {len(out_streets)} ulic, {size/1024:.0f} KiB",
          file=sys.stderr)


if __name__ == "__main__":
    main()
