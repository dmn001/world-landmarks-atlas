"""Collect the address of each place's photo from Wikipedia into data/photos.json.

The app used to ask Wikipedia for the photo of every place it showed. With the addresses stored next to the
places it can load the pictures straight away, and only asks Wikipedia when an address no longer works.

    python scripts/build_photos.py              collect what is missing (stop and start again at any time)
    python scripts/build_photos.py --refresh    ask again for every place, for photos that have changed
    python scripts/build_photos.py --dry-run    only say how much there is to do

data/photo-choices.json has pictures that were chosen by hand, mostly because Wikipedia shows a logo that is not
free to use elsewhere. They win over what Wikipedia answers. "use" is the chosen one, empty for none, and "was" the
former one. Neither of these asks Wikipedia anything:

    python scripts/build_photos.py --apply-choices     put the chosen pictures in, after a change to that file
    python scripts/build_photos.py --without-choices   put the former pictures back

Only article titles are sent, 50 at a time. Wikimedia allows 10 requests a minute from a script that does not
say who runs it, and 200 with contact details in --user-agent (then use --per-minute 100, for example):
https://www.mediawiki.org/wiki/Wikimedia_APIs/Rate_limits
"""

import argparse
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date
from pathlib import Path

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
OUT_FILE = DATA_DIR / "photos.json"
CHOICES_FILE = DATA_DIR / "photo-choices.json"
API = "https://en.wikipedia.org/w/api.php"
WIDTH = 330  # what the page summaries of Wikipedia use, so it is always ready to be sent
BATCH = 50


def title_of(url):
    """The article title in a Wikipedia address, or None. Keep in sync with app.py and build-worker-assets.mjs"""
    if not url or "/wiki/" not in url or "Special:Search" in url:
        return None
    return urllib.parse.unquote(url.split("/wiki/")[1]).replace("_", " ")


def expand(short):
    """The full address of a stored one. Keep in sync with static/photos.js"""
    if short.startswith("https://"):
        return short
    *project, folder, name = short.split("/")
    extra = ".png" if name.lower().endswith(".svg") else ""
    return (
        f"https://thumb.wikimedia.org/wikipedia/{project[0] if project else 'commons'}/thumb/{folder[0]}/{folder}/{name}/"
        f"{WIDTH}px-{name}{extra}?utm_source=en.wikipedia.org&utm_campaign=api&utm_content=thumbnail"
    )


def shorten(url):
    """65/Name.jpg instead of the whole address, when that is enough to get the address back"""
    if not url:
        return ""
    parts = url.split("?")[0].split("/wikipedia/")[-1].split("/")
    if len(parts) == 6 and parts[1] == "thumb":
        project, _, _, folder, name, _ = parts
        short = f"{folder}/{name}" if project == "commons" else f"{project}/{folder}/{name}"
        if expand(short) == url:
            return short
    return url


def all_titles():
    """Every article title, the best known places first"""
    known = {}

    def add(place):
        title = title_of(place.get("wikipediaUrl"))
        if title:
            known[title] = max(known.get(title, 0), place.get("notability") or 0)

    for path in [*DATA_DIR.glob("*/regions/*.json"), *DATA_DIR.glob("uk/counties/*.json")]:
        for place in json.loads(path.read_text(encoding="utf-8"))["landmarks"]:
            add(place)
    for place in json.loads((DATA_DIR / "vegas" / "hotels.json").read_text(encoding="utf-8"))["hotels"]:
        add(place)
    main = set(known)
    for path in DATA_DIR.glob("*/extras.json"):
        doc = json.loads(path.read_text(encoding="utf-8"))
        for row in doc["places"]:
            add(dict(zip(doc["fields"], row)))
    return sorted(known, key=lambda title: (title not in main, -known[title], title))


def ask(titles, user_agent):
    """Photo address by title. A title is left out when the answer does not cover it."""
    query = urllib.parse.urlencode({
        "action": "query", "format": "json", "formatversion": 2, "redirects": 1, "maxlag": 5,
        "prop": "pageimages", "piprop": "thumbnail", "pithumbsize": WIDTH, "pilicense": "free", "pilimit": BATCH,
        "titles": "|".join(titles),
    })
    request = urllib.request.Request(API, data=query.encode(), headers={"User-Agent": user_agent})
    with urllib.request.urlopen(request, timeout=60) as response:
        doc = json.load(response)
    if "query" not in doc or "continue" in doc:
        raise ValueError(f"Unexpected answer: {json.dumps(doc)[:300]}")
    return photos_by_title(titles, doc["query"])


def photos_by_title(titles, answer):
    moved = {step["from"]: step["to"] for key in ("normalized", "redirects") for step in answer.get(key, [])}
    pages = {page["title"]: page for page in answer.get("pages", [])}
    found = {}
    for title in titles:
        name = title
        for _ in range(4):
            name = moved.get(name, name)
        if name in pages:
            found[title] = shorten(pages[name].get("thumbnail", {}).get("source"))
    return found


def with_choices(photos, field="use"):
    """The photos with those chosen by hand, or with field="was" the ones they replaced"""
    choices = json.loads(CHOICES_FILE.read_text(encoding="utf-8")) if CHOICES_FILE.exists() else {}
    return photos | {title: choice[field] for title, choice in choices.items() if title in photos}


def save(photos):
    lines = ",\n".join(f"{json.dumps(t, ensure_ascii=False)}: {json.dumps(photos[t], ensure_ascii=False)}" for t in sorted(photos))
    temporary = OUT_FILE.with_suffix(".tmp")
    temporary.write_text(f'{{"updated": "{date.today()}", "photos": {{\n{lines}\n}}}}\n', encoding="utf-8", newline="\n")
    os.replace(temporary, OUT_FILE)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--refresh", action="store_true")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--apply-choices", action="store_true")
    parser.add_argument("--without-choices", action="store_true")
    parser.add_argument("--per-minute", type=float, default=8)
    parser.add_argument("--user-agent", default="photo-address-collector/1.0 (Python urllib)")
    options = parser.parse_args()

    titles = all_titles()
    stored = json.loads(OUT_FILE.read_text(encoding="utf-8"))["photos"] if OUT_FILE.exists() else {}
    if options.apply_choices or options.without_choices:
        photos = with_choices(stored, "was" if options.without_choices else "use")
        changed = sum(photos[title] != stored[title] for title in stored)
        if not options.dry_run:
            save(photos)
        print(f"{changed} pictures {'would change' if options.dry_run else 'changed'}")
        return
    photos = {title: stored[title] for title in titles if title in stored}
    wanted = titles if options.refresh else [title for title in titles if title not in photos]
    batches = [wanted[i : i + BATCH] for i in range(0, len(wanted), BATCH)]
    print(f"{len(titles)} articles, {len(photos)} stored, {len(batches)} requests to make", flush=True)
    if options.dry_run:
        return

    failures = 0
    unanswered = 0
    at = 0
    while at < len(batches):
        started = time.monotonic()
        try:
            found = ask(batches[at], options.user_agent)
        except (OSError, ValueError) as error:
            failures += 1
            wait = float((getattr(error, "headers", None) or {}).get("Retry-After") or 30 * failures) + 5
            print(f"Request {at + 1} failed ({error}), waiting {wait:.0f} s", flush=True)
            if failures == 8:
                raise SystemExit("Stopped after 8 failures in a row. What was collected is saved; run this again later.")
            time.sleep(wait)
            continue
        failures = 0
        photos.update(found)
        unanswered += len(batches[at]) - len(found)
        at += 1
        if at % 10 == 0 or at == len(batches):
            save(with_choices(photos))
            print(f"{at}/{len(batches)} requests, {len(photos)} articles, {sum(map(bool, photos.values()))} with a photo", flush=True)
        if at < len(batches):
            time.sleep(max(0, 60 / options.per_minute - (time.monotonic() - started)))
    print(f"Done. No answer for {unanswered} articles.", flush=True)


if __name__ == "__main__":
    main()
