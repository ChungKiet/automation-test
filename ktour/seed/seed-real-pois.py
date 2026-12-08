"""
Load the real Hồ Thị Kỷ food-street catalogue into the LOCAL test database (demo / screenshots / device tests).

    1. Export (read-only, public endpoint the mobile app itself uses):
         curl https://heristep.onrender.com/api/poi -o seed/real-pois.json
    2. Import into the docker-compose DB:
         python seed/seed-real-pois.py | docker compose exec -T db psql -U postgres -d heristepai

Writes SQL to stdout. Never touches production. POIs are owned by the seeded shop owner (owner@shop.com, id 2).
"""
import json
import pathlib
import sys

src = pathlib.Path(__file__).with_name("real-pois.json")
pois = json.loads(src.read_text(encoding="utf-8"))


def q(v):
    if v is None:
        return "NULL"
    if isinstance(v, bool):
        return "TRUE" if v else "FALSE"
    if isinstance(v, (int, float)):
        return repr(v)
    return "'" + str(v).replace("'", "''") + "'"


out = ["BEGIN;"]
for p in pois:
    cols = {
        "Id": p["Id"], "Name": p["Name"], "Description": p.get("Description") or "",
        "Latitude": p["Latitude"], "Longitude": p["Longitude"], "Address": p.get("Address"),
        "Radius": p["Radius"], "Priority": p["Priority"], "OwnerId": 2, "ImageUrl": p.get("ImageUrl"),
        "MapLink": p.get("MapLink"), "IsActive": True, "Rating": p.get("Rating"), "ReviewCount": p.get("ReviewCount") or 0,
        "Category": p.get("Category") or 0, "TourId": p.get("TourId"), "EstimatedMinutes": p.get("EstimatedMinutes") or 30,
        "FoodType": p.get("FoodType") or 0, "PriceMin": p.get("PriceMin") or 0, "PriceMax": p.get("PriceMax") or 0,
    }
    names = ", ".join(f'"{k}"' for k in cols) + ', "CreatedAt", "UpdatedAt"'
    values = ", ".join(q(v) for v in cols.values()) + ", NOW(), NOW()"
    updates = ", ".join(f'"{k}" = EXCLUDED."{k}"' for k in cols if k != "Id")
    out.append(f'INSERT INTO "POIs" ({names}) VALUES ({values}) ON CONFLICT ("Id") DO UPDATE SET {updates};')
    out.append(f'DELETE FROM "POIContents" WHERE "POId" = {p["Id"]};')
    for c in p.get("Contents", []):
        out.append(
            'INSERT INTO "POIContents" ("POId", "Language", "TextContent", "AudioUrl", "ContentType", "CreatedAt") '
            f'VALUES ({p["Id"]}, {q(c["Language"])}, {q(c.get("TextContent"))}, {q(c.get("AudioUrl"))}, {q(c.get("ContentType", 1))}, NOW());'
        )
# Hide the API's built-in demo POIs (no images) so the catalogue only shows the real stalls.
real_ids = ", ".join(str(p["Id"]) for p in pois)
out.append(f'UPDATE "POIs" SET "IsActive" = FALSE WHERE "Id" NOT IN ({real_ids}) AND "ImageUrl" IS NULL AND "Id" < 11;')
out.append('SELECT setval(pg_get_serial_sequence(\'"POIs"\', \'Id\'), (SELECT MAX("Id") FROM "POIs"));')
out.append('SELECT setval(pg_get_serial_sequence(\'"POIContents"\', \'Id\'), (SELECT MAX("Id") FROM "POIContents"));')
out.append("COMMIT;")
sys.stdout.reconfigure(encoding="utf-8")
print("\n".join(out))
