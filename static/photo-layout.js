/* Where the photos on the map go. Each photo belongs to a dot on the exact spot of its place, joined by a line.
   Zoomed out, a photo is always straight above its dot, and left out if there is no room. Zoomed in ("spread") it
   may go to any free space around the dot, and all but the best places have smaller photos so that more fit.
   No photo covers another photo, a dot or a control, and lines do not cross. All in screen pixels. */
(() => {
  const SIZES = { large: { width: 116, height: 88 }, small: { width: 84, height: 63 } }; // of the photo itself
  const NAME_MARGIN = 2; // between photo and name
  const GAP = 5; // around photos
  const DOT = 7; // half the width of a dot
  const CLEAR = 13; // half the width kept free around the dots of other places, so that it is clear whose photo it is
  const STEM = 13; // from a dot to its photo when that is next to it
  const LARGE_PLACES = 6; // the best places have a large photo, or all if there are only a few
  const FEW_PLACES = 10;
  const OFF_EDGE = 0.6; // the share of a photo that may be off the map before it looks for another spot
  const LINE_INSET = 12; // a line meets the side of a photo, not its very corner

  // Directions and distances to try, the nearest first and above before beside before below
  const DISTANCES = [STEM, 28, 48, 74, 104, 140, 180];
  const USUAL_REACH = 104; // photos only go further out when there are few places, so that all of those can have one
  const SPOTS = DISTANCES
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

  /* places: [{ id, x, y, name: { width, height }, pin, before, first }], the best first. pin is the box around the dot that
     the normal pin needs if the place gets no photo. first is for the selected place, which goes before all others.
     before is the result of the last time. Those photos stay on their side of the dot as long as they fit, so that nothing
     jumps about. With settle (after a zoom) they may also slide along their line, closer to the dot, and grow.
     Returns a Map of id -> { x, top, size, end, boxes }, relative to the dot. */
  function arrange(places, { width, height, taken = [], spread = false, settle = false, max = 20 }) {
    const allLarge = !spread || places.length <= FEW_PLACES;
    const reach = places.length <= max ? Infinity : USUAL_REACH;
    const isLarge = (i) => allLarge || i < LARGE_PLACES;
    const without = new Set(); // places without a photo keep their pin, which then needs room too
    const own = (place) => around(place.x, place.y, DOT);
    let placed;
    for (let round = 0; round < 4; round++) {
      placed = new Map(); // id -> shape, with its boxes and line on the screen
      const dots = [];
      const pins = [];
      places.forEach((place, i) => {
        if (spread && (place.pin || i < max)) dots.push({ id: place.id, isNew: !place.pin && !place.before, ...around(place.x, place.y, CLEAR) });
        if (place.pin && without.has(place.id)) pins.push(moved(place.pin, place.x, place.y));
      });

      // A photo that stays where it is need not make way for new places or normal pins, only for their dots, and may
      // slide partly off the edge of the map
      const fits = (place, s, stays) => {
        const { id, x, y } = place;
        const mine = s.boxes.map((box) => moved(box, x, y));
        const [photo] = mine;
        const outX = stays ? (photo.x2 - photo.x1) * OFF_EDGE : 0;
        const outY = stays ? (photo.y2 - photo.y1) * OFF_EDGE : 0;
        const edge = stays ? [photo] : mine;
        if (edge.some((b) => b.x1 < -outX || b.y1 < -outY || b.x2 > width + outX || b.y2 > height + outY)) return null;
        const line = { x1: x, y1: y, x2: x + s.end.x, y2: y + s.end.y };
        if (taken.some((box) => mine.some((b) => overlap(b, box, GAP)) || lineHitsBox(line, box))) return null;
        const dot = own(place);
        for (const [otherId, other] of placed) {
          if (otherId === id) continue;
          if (other.mine.some((box) => overlap(dot, box) || lineHitsBox(line, box) || mine.some((b) => overlap(b, box, GAP)))) return null;
          if (mine.some((b) => lineHitsBox(other.line, b) || overlap(b, other.dot)) || linesCross(line, other.line)) return null;
        }
        if (stays && pins.some((pin) => overlap(mine[1], pin))) return null; // a pin over a photo is fine, over a name not
        if (!stays && pins.some((pin) => mine.some((b) => overlap(b, pin)) || (!overlap(dot, pin) && lineHitsBox(line, pin)))) return null;
        for (const other of dots) {
          if (other.id === id || (stays && other.isNew)) continue;
          // Dots close together cannot all have free space around them
          const near = Math.abs(other.x1 + CLEAR - x) < 2 * CLEAR && Math.abs(other.y1 + CLEAR - y) < 2 * CLEAR;
          const inner = near || stays ? around(other.x1 + CLEAR, other.y1 + CLEAR, DOT) : other;
          if (mine.some((b) => overlap(b, inner)) || (!near && !stays && lineHitsBox(line, inner))) return null;
        }
        return { ...s, mine, line, dot };
      };

      // The first of the spots that fits
      const put = (place, tries, stays = false) => {
        for (const [spot, size] of tries) {
          const found = fits(place, shape(spot, size, place.name), stays);
          if (!found) continue;
          placed.set(place.id, found);
          return;
        }
      };

      const keep = (place) => {
        if (!place.before || placed.size >= max || without.has(place.id)) return;
        const { spot, size } = place.before;
        // Exactly where it was, else elsewhere on the same line
        const others = DISTANCES.filter((distance) => distance !== spot.distance && distance <= USUAL_REACH);
        others.sort((a, b) => Math.abs(a - spot.distance) - Math.abs(b - spot.distance));
        put(place, [spot, ...others.map((distance) => ({ ...spot, distance }))].map((tried) => [tried, size]), true);
      };
      const slideCloser = (place, i) => {
        const now = placed.get(place.id);
        if (!now || !place.before) return;
        const closer = DISTANCES.filter((distance) => distance <= now.spot.distance).map((distance) => ({ ...now.spot, distance }));
        const sizes = now.size === "small" && isLarge(i) ? ["large", "small"] : [now.size];
        put(place, sizes.flatMap((size) => closer.map((spot) => [spot, size])));
      };
      const add = (place, i) => {
        if (placed.size >= max || placed.has(place.id) || without.has(place.id)) return;
        if (!spread) put(place, [[ABOVE, "large"]]);
        else put(place, [...(isLarge(i) ? SPOTS.filter((spot) => spot.distance < 80).map((spot) => [spot, "large"]) : []), ...SPOTS.filter((spot) => spot.distance <= reach).map((spot) => [spot, "small"])]);
      };

      places.forEach((place, i) => {
        if (!place.first) return;
        keep(place);
        add(place, i);
      });
      places.forEach((place) => !place.first && keep(place));
      if (settle) places.forEach(slideCloser);
      places.forEach(add);

      const missed = places.filter(({ id, pin }) => pin && !placed.has(id) && !without.has(id));
      if (!missed.length) break;
      missed.forEach(({ id }) => without.add(id));
    }
    return new Map([...placed].map(([id, { mine, line, dot, ...result }]) => [id, result]));
  }

  /* The other layout: photos around the edge of the map, like a frame, each with a line to its place. For views in which
     too few photos fit on the map. */
  // The photos are larger on a wide map, where the same size would look small
  function tileFor(width) {
    const scale = width < 1000 ? 1 : clamp(1.12 + (width - 1000) * 0.00018, 1.12, 1.34);
    return { width: Math.round(112 * scale), height: Math.round(78 * scale) };
  }
  const TILE_GAP = 8;
  const LONGEST_LINE = 0.45; // as a share of the diagonal of the map: just enough for places in the middle
  const LONG_LINE = 1; // how much the length of a line counts against its direction
  const START_AFRESH = 0.5; // the share of photos that must keep a place in the frame
  const WRONG_WAY = 2; // no photo gets a new spot further off its direction than this: about 80 degrees
  const HOLD = 1.15; // a photo that has a spot may have a line this much longer

  // Free spots around the edge of the area, evenly spread along each side. A card that lies over the right side, from x = card,
  // takes the spots there: a column beside it replaces them, and all other spots stay as they are
  function frameSlots({ x1, y1, x2, y2 }, taken, card = Infinity) {
    const TILE = tileFor(x2 - x1);
    const slots = [];
    const along = (from, to, size) => {
      const count = Math.floor((to - from + TILE_GAP) / (size + TILE_GAP));
      const step = count > 1 ? (to - from - size) / (count - 1) : 0;
      return Array.from({ length: Math.max(0, count) }, (_, i) => Math.round(from + i * step));
    };
    const inner = [y1 + TILE.height + TILE_GAP, y2 - TILE.height - TILE_GAP];
    for (const [x, y] of [
      ...along(x1, x2, TILE.width).flatMap((x) => [[x, y1], [x, y2 - TILE.height]]),
      ...along(...inner, TILE.height).flatMap((y) => [[x1, y], [Math.min(x2, card - TILE_GAP) - TILE.width, y]]),
    ]) {
      const box = { x1: x, y1: y, x2: x + TILE.width, y2: y + TILE.height };
      if (box.x2 < card && ![...taken, ...slots].some((other) => overlap(box, other, 3))) slots.push(box);
    }
    return slots;
  }

  // Where the line from a place meets a photo in the frame
  function frameLine({ x, y }, box) {
    return { x1: x, y1: y, x2: clamp(x, box.x1 + LINE_INSET, box.x2 - LINE_INSET), y2: clamp(y, box.y1 + LINE_INSET, box.y2 - LINE_INSET) };
  }

  const middle = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
  const turn = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))); // between two directions

  /* places: [{ id, x, y, before }], the best first; before is the box of the last time. In order of importance:
     1. a photo stays in its spot, and only its line follows the map;
     2. no line is very long: a place without a spot within reach gets no photo;
     3. lines do not cross, and do not run under other photos;
     4. a photo goes to the side on which its place lies, seen from the middle of all places: north at the top, east on the right.
     Returns a Map of id -> box on the screen. */
  function frame(places, { area, taken = [], card, max = 24 }) {
    const near = places.slice(0, Math.round(max * 1.5));
    // The best places always, then those that have a photo already
    const comesFirst = (place) => Boolean(place.before) || near.indexOf(place) < max / 3;
    const shown = [...near.filter(comesFirst), ...near.filter((place) => !comesFirst(place))].slice(0, max);
    if (!shown.length) return new Map();
    const slots = frameSlots(area, [...taken, ...shown.map(({ x, y }) => around(x, y, DOT + 3))], card);
    const center = { x: middle(shown.map(({ x }) => x)), y: middle(shown.map(({ y }) => y)) };
    const reach = middle(shown.map(({ x, y }) => Math.hypot(x - center.x, y - center.y))) || 1;
    const size = Math.hypot(area.x2 - area.x1, area.y2 - area.y1);
    const direction = (x, y) => Math.atan2(y - center.y, x - center.x);
    const length = (place, box) => {
      const { x1, y1, x2, y2 } = frameLine(place, box);
      return Math.hypot(x2 - x1, y2 - y1) / size;
    };
    const wrongWay = (place, box) => {
      const off = turn(direction(place.x, place.y), direction((box.x1 + box.x2) / 2, (box.y1 + box.y2) / 2));
      // The direction of a place right in the middle says little
      return (0.1 + Math.min(1, Math.hypot(place.x - center.x, place.y - center.y) / reach)) * off ** 2;
    };
    const cost = (place, box) => wrongWay(place, box) + LONG_LINE * length(place, box) ** 2;
    const clash = (a, boxA, b, boxB) => {
      const [lineA, lineB] = [frameLine(a, boxA), frameLine(b, boxB)];
      const covers = (box, { x, y }) => overlap(box, around(x, y, DOT + 3));
      return linesCross(lineA, lineB) || lineHitsBox(lineA, boxB) || lineHitsBox(lineB, boxA) || covers(boxA, b) || covers(boxB, a);
    };

    // Takes out the lines that are too long, and then the photo with the most clashes until there are none
    const weed = (spots, longest) => {
      spots.forEach((box, place) => length(place, box) > longest && spots.delete(place));
      for (;;) {
        const list = [...spots];
        const clashes = list.map(([a, boxA]) => list.filter(([b, boxB]) => a !== b && clash(a, boxA, b, boxB)).length);
        const most = Math.max(0, ...clashes);
        if (!most) return spots;
        spots.delete(list[clashes.lastIndexOf(most)][0]);
      }
    };
    // Gives the other places the best spot that is still free, if there is one that fits. Lesser places may fill what is left
    const fill = (spots) => {
      for (const place of new Set([...shown, ...places])) {
        if (spots.size >= max) break;
        if (spots.has(place)) continue;
        const used = new Set(spots.values());
        const best = slots
          .filter((box) => !used.has(box) && length(place, box) <= LONGEST_LINE && wrongWay(place, box) < WRONG_WAY && !overlap(box, around(place.x, place.y, DOT + 3)))
          .map((box) => ({ box, cost: cost(place, box) }))
          .sort((a, b) => a.cost - b.cost)
          .find(({ box }) => ![...spots].some(([other, otherBox]) => clash(place, box, other, otherBox)));
        if (best) spots.set(place, best.box);
      }
      return spots;
    };

    const fresh = fill(weed(spreadAround(shown.slice(0, slots.length), slots, cost, direction), LONGEST_LINE));
    const held = new Map();
    for (const place of shown) {
      const box = place.before && slots.find((slot) => Math.hypot(slot.x1 - place.before.x1, slot.y1 - place.before.y1) < TILE_GAP);
      if (box) held.set(place, box);
    }
    if (held.size) fill(weed(held, LONGEST_LINE * HOLD));
    // Starts afresh only when holding on would cost many photos
    const spots = held.size >= fresh.size * START_AFRESH ? held : fresh;
    return new Map([...spots].map(([place, box]) => [place.id, box]));
  }

  // Hands out the spots all at once. Going around the frame, photos are in the same order as their places, so that the lines fan out
  function spreadAround(shown, free, cost, direction) {
    if (!shown.length) return new Map();
    const slots = free
      .map((box) => ({ box, angle: direction((box.x1 + box.x2) / 2, (box.y1 + box.y2) / 2) }))
      .sort((a, b) => a.angle - b.angle);
    const around360 = shown.map((place) => ({ place, angle: direction(place.x, place.y) })).sort((a, b) => a.angle - b.angle);
    const costs = around360.map(({ place }) => slots.map(({ box }) => cost(place, box)));

    // The best way to hand out the spots in order, for every spot that the round can start from
    const [n, m] = [shown.length, slots.length];
    let best = { total: Infinity };
    for (let start = 0; start < m; start++) {
      let row = new Array(m + 1).fill(0); // row[k]: the least cost of the places so far within the first k spots
      const picks = [];
      for (let i = 0; i < n; i++) {
        const next = [Infinity];
        const pick = [false];
        for (let k = 1; k <= m; k++) {
          const here = row[k - 1] + costs[i][(start + k - 1) % m];
          pick[k] = here < next[k - 1];
          next[k] = pick[k] ? here : next[k - 1];
        }
        picks.push(pick);
        row = next;
      }
      if (row[m] < best.total) best = { total: row[m], start, picks };
    }
    const spots = new Map();
    for (let i = n - 1, k = m; i >= 0; i--, k--) {
      while (!best.picks[i][k]) k--;
      spots.set(around360[i].place, slots[(best.start + k - 1) % m].box);
    }

    // Lines end at the side of a photo, not at a point, so a few can still cross
    const crossings = (a, b) => {
      const others = [...spots].filter(([place]) => place !== a && place !== b).map(([place, slot]) => frameLine(place, slot));
      const [lineA, lineB] = [frameLine(a, spots.get(a)), frameLine(b, spots.get(b))];
      return linesCross(lineA, lineB) + others.reduce((sum, line) => sum + linesCross(line, lineA) + linesCross(line, lineB), 0);
    };
    const swap = (a, b) => {
      const slot = spots.get(a);
      spots.set(a, spots.get(b));
      spots.set(b, slot);
    };
    const placed = [...spots.keys()];
    for (let round = 0; round < 3; round++) {
      placed.forEach((a, i) =>
        placed.slice(0, i).forEach((b) => {
          if (!linesCross(frameLine(a, spots.get(a)), frameLine(b, spots.get(b)))) return;
          const before = crossings(a, b);
          swap(a, b);
          if (crossings(a, b) >= before) swap(a, b);
        })
      );
    }
    return spots;
  }

  /* Spots all around the edge in the order of a clock, from the middle of the top to the right, for photos in the order
     of time. At most max, with even gaps along each side. What is in taken, like a panel, splits a side in two. */
  function clock({ area, taken = [], max = 24 }) {
    const { x1, y1, x2, y2 } = area;
    const TILE = tileFor(x2 - x1);
    // The free stretches of a side between two points, without what is taken there
    const free = (from, to, size, boxAt, axis) => {
      const blocks = taken.filter((box) => overlap(box, boxAt)).map((box) => [box[`${axis}1`] - TILE_GAP, box[`${axis}2`] + TILE_GAP]);
      const parts = [];
      let start = from;
      for (const [a, b] of [...blocks.sort((p, q) => p[0] - q[0]), [to, Infinity]]) {
        const count = Math.floor((Math.min(a, to) - start + TILE_GAP) / (size + TILE_GAP));
        if (count > 0) parts.push({ from: start, to: Math.min(a, to), size, count });
        start = Math.max(start, b);
      }
      return parts;
    };
    const [top, bottom] = [y1, y2 - TILE.height];
    const [left, right] = [x1, x2 - TILE.width];
    const [upper, lower] = [y1 + TILE.height + TILE_GAP, y2 - TILE.height - TILE_GAP];
    const sides = [
      ...free(x1, x2, TILE.width, { x1, x2, y1, y2: y1 + TILE.height }, "x").map((part) => ({ ...part, at: (x) => [x, top] })),
      ...free(upper, lower, TILE.height, { x1: right, x2, y1: upper, y2: lower }, "y").map((part) => ({ ...part, at: (y) => [right, y] })),
      ...free(x1, x2, TILE.width, { x1, x2, y1: bottom, y2 }, "x").map((part) => ({ ...part, at: (x) => [x, bottom] })),
      ...free(upper, lower, TILE.height, { x1, x2: x1 + TILE.width, y1: upper, y2: lower }, "y").map((part) => ({ ...part, at: (y) => [left, y] })),
    ];
    // Takes photos away where they are closest together
    const gap = ({ from, to, size, count }) => (count > 1 ? (to - from - size * count) / (count - 1) : (to - from) / 2);
    for (let extra = sides.reduce((sum, { count }) => sum + count, 0) - max; extra > 0; extra--) {
      sides.filter(({ count }) => count).sort((a, b) => gap(a) - gap(b))[0].count -= 1;
    }
    const slots = sides.flatMap(({ from, to, size, count, at }) =>
      Array.from({ length: count }, (_, i) => {
        const [x, y] = at(Math.round(count > 1 ? from + (i * (to - from - size)) / (count - 1) : (from + to - size) / 2));
        return { x1: x, y1: y, x2: x + TILE.width, y2: y + TILE.height };
      })
    );
    // How far around the edge a spot is, from the middle of the top
    const [w, h] = [right - left, bottom - top];
    const way = ({ x1: x, y1: y }) => {
      const corner = y === top ? x - left : x === right ? w + y - top : y === bottom ? w + h + right - x : 2 * w + h + bottom - y;
      return (corner - w / 2 + 2 * (w + h)) % (2 * (w + h));
    };
    return slots.sort((a, b) => way(a) - way(b));
  }

  globalThis.PhotoLayout = { frame, clock, frameLine, tileFor, arrange, SIZES, overlap, lineHitsBox, linesCross };
})();
