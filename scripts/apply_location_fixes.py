"""Move the places in data/location-fixes.json to their right location, in every atlas.

Wikidata puts these in the wrong spot. Each entry was checked against a second and a third source: it moves only where
OpenStreetMap agrees with English Wikipedia and not with Wikidata, or where the pin was plainly in the water. "at" is
the new location and "was" the former one, both as latitude and longitude. pipeline/curate.py uses the same file, so
an export from Wikidata has them right from the start.

    python scripts/apply_location_fixes.py [--dry-run]
    python scripts/apply_location_fixes.py --undo     put the former locations back
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from urllib.parse import unquote

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
FIXES_FILE = DATA_DIR / "location-fixes.json"


def title_of(url: str | None) -> str:
    return unquote((url or "").split("/wiki/")[-1]).replace("_", " ")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--undo", action="store_true")
    args = parser.parse_args()
    places = json.loads(FIXES_FILE.read_text(encoding="utf-8"))
    target = {fix["article"]: fix["was" if args.undo else "at"] for fix in places.values()}
    found, moved = set(), 0

    for path in sorted([*DATA_DIR.glob("*/regions/*.json"), *DATA_DIR.glob("uk/counties/*.json")]):
        text = path.read_text(encoding="utf-8")
        doc, changed = json.loads(text), 0
        for place in doc["landmarks"]:
            title = title_of(place.get("wikipediaUrl"))
            if title in target:
                found.add(title)
                changed += [place["lat"], place["lng"]] != target[title]
                place["lat"], place["lng"] = target[title]
        moved += changed
        if changed and not args.dry_run:
            end = "\n" if text.endswith("\n") else ""
            path.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + end, encoding="utf-8", newline="\n")

    for path in sorted(DATA_DIR.glob("*/extras.json")):  # one place on each line
        lines, changed = path.read_text(encoding="utf-8").split("\n"), 0
        fields = json.loads(path.read_text(encoding="utf-8"))["fields"]
        lat, lng, url = (fields.index(name) for name in ("lat", "lng", "wikipediaUrl"))
        for number, line in enumerate(lines):
            if not line.startswith("[") or "/wiki/" not in line:
                continue
            row = json.loads(line.removesuffix(","))
            title = title_of(row[url])
            if title in target:
                found.add(title)
                changed += [row[lat], row[lng]] != target[title]
                row[lat], row[lng] = target[title]
                lines[number] = json.dumps(row, ensure_ascii=False, separators=(",", ":")) + ("," if line.endswith(",") else "")
        moved += changed
        if changed and not args.dry_run:
            path.write_text("\n".join(lines), encoding="utf-8", newline="\n")

    print(f"{len(found)} of {len(target)} places found, {moved} entries {'would move' if args.dry_run else 'moved'}")
    for title in sorted(target.keys() - found):
        print("not in the atlas:", title)


if __name__ == "__main__":
    main()
