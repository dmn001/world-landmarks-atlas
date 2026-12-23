/* Where the photos on the map go. Each photo belongs to a dot on the exact spot of its place, joined by a line.
   Zoomed out, a photo is always straight above its dot, and left out if there is no room. Zoomed in ("spread") it
   may go to any free space around the dot, and all but the best places have smaller photos so that more fit.
   No photo covers another photo, a dot or a control, and lines do not cross. All in screen pixels. */
(() => {
  const SIZES = { large: { width: 116, height: 88 }, small: { width: 84, height: 63 } }; // of the photo itself
  const NAME_MARGIN = 2; // between photo and name
  const GAP = 5; // around photos
  const DOT = 7; // half the width kept free around a dot
  const STEM = 13; // from a dot to its photo when that is next to it
  const LARGE_PLACES = 6; // the best places have a large photo, or all if there are only a few
  const FEW_PLACES = 10;
  const LINE_INSET = 12; // a line meets the side of a photo, not its very corner

  // Directions and distances to try, the nearest first and above before beside before below
  const SPOTS = [STEM, 28, 48, 74, 104]
    .flatMap((distance) =>
      Array.from({ length: 16 }, (_, i) => {
        const angle = (i / 16) * 2 * Math.PI;
        return { distance, sin: Math.sin(angle), up: Math.cos(angle), cost: distance + 9 * (1 - Math.cos(angle)) };
      })
    )
    .sort((a, b) => a.cost - b.cost);
  const ABOVE = { distance: STEM, sin: 0, up: 1 };

  const overlap = (a, b, gap = 0) => a.x1 - gap < b.x2 && a.x2 + gap > b.x1 && a.y1 - gap < b.y2 && a.y2 + gap > b.y1;
  const around = (x, y, r) => ({ x1: x - r, x2: x + r, y1: y - r, y2: y + r });
  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
  const moved = (box, x, y) => ({ x1: box.x1 + x, x2: box.x2 + x, y1: box.y1 + y, y2: box.y2 + y });

  // Does the line from (x1, y1) to (x2, y2) touch the box?
  function lineHitsBox({ x1, y1, x2, y2 }, box) {
    let from = 0;
    let to = 1;
    for (const [start, change, min, max] of [
      [x1, x2 - x1, box.x1, box.x2],
      [y1, y2 - y1, box.y1, box.y2],
    ]) {
      if (Math.abs(change) < 1e-9) {
        if (start <= min || start >= max) return false;
        continue;
      }
      const a = (min - start) / change;
      const b = (max - start) / change;
      from = Math.max(from, Math.min(a, b));
      to = Math.min(to, Math.max(a, b));
    }
    return from < to;
  }

  function linesCross(a, b) {
    const side = (l, x, y) => Math.sign((l.x2 - l.x1) * (y - l.y1) - (l.y2 - l.y1) * (x - l.x1));
    return side(a, b.x1, b.y1) !== side(a, b.x2, b.y2) && side(b, a.x1, a.y1) !== side(b, a.x2, a.y2);
  }

  // Photo, name and line for one spot, relative to the dot. name: { width, height }
  function shape(spot, size, name) {
    const { width, height } = SIZES[size];
    const w = Math.max(width, name.width) / 2;
    const h = (height + NAME_MARGIN + name.height) / 2;
    const { sin, up, distance } = spot;
    const reach = distance + Math.min(w / Math.max(Math.abs(sin), 1e-9), h / Math.max(Math.abs(up), 1e-9));
    const x = Math.round(sin * reach);
    const top = Math.round(-up * reach - h);
    const nameTop = top + height + NAME_MARGIN;
    const photo = { x1: x - width / 2, x2: x + width / 2, y1: top, y2: top + height };
    const label = { x1: x - name.width / 2, x2: x + name.width / 2, y1: nameTop, y2: nameTop + name.height };
    // The line ends at the nearest of the two
    const ends = [photo, label].map((box) => {
      const inset = Math.min(LINE_INSET, (box.x2 - box.x1) / 2, (box.y2 - box.y1) / 2);
      const endX = clamp(0, box.x1 + inset, box.x2 - inset);
      const endY = clamp(0, box.y1 + inset, box.y2 - inset);
      // Back from the inside of the box to its edge
      const share = Math.max(
        endX ? Math.min(1, clamp(0, box.x1, box.x2) / endX) : 0,
        endY ? Math.min(1, clamp(0, box.y1, box.y2) / endY) : 0
      );
      return { x: endX * share, y: endY * share };
    });
    const end = ends.sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y))[0];
    return { spot, size, x, top, end, boxes: [photo, label] };
  }

  /* places: [{ id, x, y, name: { width, height }, pin, before, first }], the best first. pin is the box around the dot that the
     normal pin needs if the place gets no photo, and before is the result of the last time: photos stay put if they can.
     first is for the selected place, which goes before all that.
     Returns a Map of id -> { x, top, size, end, boxes }, relative to the dot. */
  function arrange(places, { width, height, taken = [], spread = false, max = 20 }) {
    const allLarge = !spread || places.length <= FEW_PLACES;
    const without = new Set(); // places without a photo keep their pin, which then needs room too
    let placed;
    for (let round = 0; round < 4; round++) {
      placed = new Map();
      const boxes = [...taken];
      const pins = [];
      const lines = [];
      const dots = [];
      places.forEach((place, i) => {
        if (spread && (place.pin || i < max)) dots.push({ id: place.id, ...around(place.x, place.y, DOT) });
        if (place.pin && without.has(place.id)) pins.push(moved(place.pin, place.x, place.y));
      });
      let missed = false;

      const put = (place, i, kept) => {
        if (placed.size >= max || placed.has(place.id) || without.has(place.id)) return;
        const { x, y } = place;
        const own = around(x, y, DOT);
        if (boxes.some((box) => overlap(own, box))) return;
        const line = (s) => ({ x1: x, y1: y, x2: x + s.end.x, y2: y + s.end.y });

        const fits = (s) => {
          const mine = s.boxes.map((box) => moved(box, x, y));
          if (mine.some((b) => b.x1 < 0 || b.y1 < 0 || b.x2 > width || b.y2 > height)) return false;
          if (mine.some((b) => boxes.some((other) => overlap(b, other, GAP)))) return false;
          if (mine.some((b) => pins.some((pin) => overlap(b, pin)))) return false;
          if (mine.some((b) => dots.some((dot) => dot.id !== place.id && overlap(b, dot)))) return false;
          if (mine.some((b) => lines.some((other) => lineHitsBox(other, b)))) return false;
          const l = line(s);
          if (boxes.some((box) => lineHitsBox(l, box)) || lines.some((other) => linesCross(l, other))) return false;
          if (pins.some((pin) => !overlap(own, pin) && lineHitsBox(l, pin))) return false;
          return !dots.some((dot) => dot.id !== place.id && !overlap(own, dot) && lineHitsBox(l, dot));
        };

        const large = allLarge || i < LARGE_PLACES;
        const tries = function* () {
          if (!spread) {
            yield [ABOVE, "large"];
            return;
          }
          if (kept) {
            yield [place.before.spot, place.before.size];
            return;
          }
          if (large) for (const spot of SPOTS) if (spot.distance < 80) yield [spot, "large"];
          for (const spot of SPOTS) yield [spot, "small"];
        };
        for (const [spot, size] of tries()) {
          const s = shape(spot, size, place.name);
          if (!fits(s)) continue;
          placed.set(place.id, s);
          boxes.push(...s.boxes.map((box) => moved(box, x, y)));
          lines.push(line(s));
          dots.push({ id: place.id, ...own });
          return;
        }
      };
      places.forEach((place, i) => place.first && put(place, i, false));
      if (spread) places.forEach((place, i) => place.before && put(place, i, true));
      places.forEach((place, i) => put(place, i, false));

      places.forEach(({ id, pin }) => {
        if (!pin || placed.has(id) || without.has(id)) return;
        without.add(id);
        missed = true;
      });
      if (!missed) break;
    }
    return placed;
  }

  globalThis.PhotoLayout = { arrange, SIZES, overlap, lineHitsBox, linesCross };
})();
