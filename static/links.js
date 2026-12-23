/* The part of the address after #, which says what is on screen: #spain/andalusia?at=37.4,-5.9,7&map=topo
   People share and bookmark these links, so old ones must keep working: add to the format, but do not
   rename or reuse anything in it. Anything at its default is left out.
   A link never changes the visitor's settings: without map, sort or view their own apply, and whoever
   keeps the map in 2D sees it flat.

     path   atlas, then the region if it is not the whole atlas; or quiz/spain, quiz/countries/europe
     at     latitude, longitude, zoom, and if not 0 the tilt and rotation. Left out: the region's own view
     flat   1 on Antarctica's page when it shows the flat map instead of the round one
     place  id of the open place; tile is where to find it if it is one of the lesser places
     map    topo or satellite
     kind, type, era, top, sort, view, year, q   the group, category, era, highlight, order, "current view
            only", Time Machine year and search text */
(() => {
  const MAP_NAMES = { road: "topo", satellite: "satellite" };
  // Setting -> its name in the address, and its default
  const FILTERS = { placeGroup: ["kind", "all"], filter: ["type", "all"], eraFilter: ["era", "all"], rankMode: ["top", "all"], sortMode: ["sort", "chrono"] };

  // Chat apps end a link at some punctuation, so that is encoded too
  const encode = (text) => encodeURIComponent(text).replace(/[!'()*.~]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

  function quizPath(set) {
    const [kind, atlas, slug] = set.split(":");
    if (kind === "regions") return `quiz/${atlas}`;
    return `quiz/${kind}${slug.startsWith("group-") ? `/${slug.slice(6)}` : ""}`;
  }

  // One pixel at this zoom needs this many decimals
  const decimals = (zoom) => Math.min(6, Math.max(1, Math.ceil(Math.log10((512 * 2 ** zoom) / 360))));

  function cameraText({ center: [lng, lat], zoom, pitch, bearing }) {
    const digits = decimals(zoom);
    const parts = [lat.toFixed(digits), lng.toFixed(digits), zoom.toFixed(2), Math.round(pitch), Math.round(bearing)].map(Number);
    while (parts.length > 3 && !parts.at(-1)) parts.pop();
    return parts.join(",");
  }

  function build(view) {
    if (view.quizSet) return `#${quizPath(view.quizSet)}${MAP_NAMES[view.mapStyle] ? `?map=${MAP_NAMES[view.mapStyle]}` : ""}`;
    const params = [];
    const add = (name, value) => params.push(`${name}=${value}`);
    if (view.camera) add("at", cameraText(view.camera));
    if (view.camera && view.flat) add("flat", 1);
    if (view.selectedId) add("place", encode(view.selectedId));
    if (view.selectedId && view.placeTile) add("tile", view.placeTile);
    if (MAP_NAMES[view.mapStyle]) add("map", MAP_NAMES[view.mapStyle]);
    Object.entries(FILTERS).forEach(([key, [name, normal]]) => {
      if (view[key] && view[key] !== normal) add(name, encode(view[key]));
    });
    if (view.viewOnly) add("view", 1);
    if (typeof view.year === "number") add("year", view.year);
    if (view.search) add("q", encode(view.search));
    return `#${view.atlas}${view.regionSlug ? `/${view.regionSlug}` : ""}${params.length ? `?${params.join("&")}` : ""}`;
  }

  function parseCamera(text) {
    const [lat, lng, zoom, pitch = 0, bearing = 0] = (text || "").split(",").map((part) => (part.trim() ? Number(part) : NaN));
    if (![lat, lng, zoom, pitch, bearing].every(Number.isFinite) || Math.abs(lat) > 90 || Math.abs(lng) > 360) return null;
    return { center: [lng, lat], zoom: Math.min(22, Math.max(0, zoom)), pitch: Math.min(75, Math.max(0, pitch)), bearing };
  }

  // Everything the address decides; null if it is not one of our links. Filters it leaves out are off.
  // The map style, order and "current view only" are only there if the address has them.
  function parse(hash) {
    const [path, query = ""] = hash.replace(/^#/, "").replace(/%3F/i, "?").split(/\?(.*)/s);
    if (!/^[a-z0-9-]+(\/[a-z0-9-]+){0,2}$/.test(path)) return null;
    const params = new URLSearchParams(query);
    let [atlas, regionSlug = null] = path.split("/");
    let quizSet = null;
    if (atlas === "quiz") {
      const [, kind = "", continent] = path.split("/");
      const world = kind === "countries" || kind === "capitals";
      atlas = world ? "world" : kind;
      regionSlug = world && continent ? `group-${continent}` : null;
      quizSet = world ? `${kind}:world:${regionSlug || "all-world"}` : `regions:${kind}:all-${kind}`;
    }
    const camera = quizSet ? null : parseCamera(params.get("at"));
    const year = /^-?\d{1,5}$/.test(params.get("year") || "") ? Number(params.get("year")) : null;
    const view = {
      atlas,
      regionSlug,
      quizSet,
      camera,
      flat: params.get("flat") === "1",
      selectedId: params.get("place") || null,
      placeTile: params.get("tile") || null,
      year,
      timeMachine: year !== null,
      sliderPos: 1000, // set from the year once the atlas is known
      search: params.get("q") || "",
    };
    Object.entries(FILTERS).forEach(([key, [name, normal]]) => {
      view[key] = params.get(name) || normal;
    });
    if (!params.has("sort")) delete view.sortMode;
    if (params.get("view") === "1") view.viewOnly = true;
    const mapStyle = Object.keys(MAP_NAMES).find((style) => MAP_NAMES[style] === params.get("map"));
    if (mapStyle) view.mapStyle = mapStyle;
    return view;
  }

  globalThis.AtlasLinks = { build, parse };
})();
