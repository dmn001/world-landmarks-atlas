(() => {
  const STORAGE_KEY = "world_atlas_3d_state_v1";
  const HOVER_DELAY_MS = 400;
  // Keep in sync with the phone media query in style.css
  const MOBILE_QUERY = window.matchMedia("(max-width: 900px), (max-height: 500px)");
  const CAPITALS_URL = new URL("capitals.json?v=3", document.currentScript.src);
  const COUNTRIES_URL = new URL("countries.json?v=1", document.currentScript.src);
  const DISPUTED_URL = new URL("disputed.json?v=1", document.currentScript.src);
  const DAYS_URL = new URL("days.json?v=4", document.currentScript.src);
  const HOVER_QUERY = window.matchMedia("(hover: hover)");
  const TOUCH_QUERY = window.matchMedia("(hover: none) and (pointer: coarse)"); // not by the name of the browser: an iPad says it is a Mac
  // Countries shown by state or province: their atlas and name. Keep in sync with src/index.ts
  const SPLIT_COUNTRIES = {
    australia: "Australia",
    brazil: "Brazil",
    canada: "Canada",
    china: "China",
    france: "France",
    germany: "Germany",
    india: "India",
    indonesia: "Indonesia",
    iran: "Iran",
    italy: "Italy",
    japan: "Japan",
    mexico: "Mexico",
    russia: "Russia",
    spain: "Spain",
    turkey: "Turkey",
    uk: "UK",
    us: "USA",
  };
  // The world-atlas country each one covers
  const HOME_COUNTRY = {
    ...Object.fromEntries(Object.keys(SPLIT_COUNTRIES).map((atlas) => [atlas, atlas])),
    us: "united-states-of-america",
    uk: "united-kingdom",
  };
  const ownAtlas = (countrySlug) => Object.keys(HOME_COUNTRY).find((atlas) => HOME_COUNTRY[atlas] === countrySlug);

  const COLORS = {
    castle: "#f59e0b",
    ancient: "#c084fc",
    estate: "#38bdf8",
    engineering: "#f472b6",
    natural: "#34d399",
    modern: "#34d399",
    present: "#2dd4bf",
    old: "#f472b6",
    new: "#fbbf24",
    landmark: "#a78bfa",
  };

  const VEGAS_STRIP_LINE = [
    [-115.1728, 36.0820],
    [-115.1728, 36.1024],
    [-115.1728, 36.1147],
    [-115.1695, 36.1255],
    [-115.1642, 36.1355],
    [-115.1567, 36.1436],
    [-115.1566, 36.1475],
  ];

  // All of Anglesey is sea in the map of 20 December 2026, and land in the one before. A newer map is used as it is, and when
  // OpenFreeMap no longer has the older one it answers with its newest
  const FAULTY_MAP = "/planet/20261220_080001_pt/";
  const SOUND_MAP = "/planet/20261214_190122_pt/";

  const TERRAIN_SOURCE = {
    type: "raster-dem",
    tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"],
    encoding: "terrarium",
    tileSize: 256,
    maxzoom: 15,
    // Antarctica stays flat: its heights are of the rock at some zooms and of the ice at others, kilometres apart
    bounds: [-180, -60, 180, 85.06],
  };

  function loadSavedPrefs() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (_) {
      return {};
    }
  }

  // A link decides what is on screen for this visit. The visitor's own settings stay as they are: see keepOwnSettings
  const link = AtlasLinks.parse(location.hash);
  const ownPrefs = loadSavedPrefs();
  // Before there was "auto", everyone had "all" and the oldest places first, chosen or not
  const NEW_DEFAULTS = 2;
  if (!(ownPrefs.defaults >= NEW_DEFAULTS)) {
    if (ownPrefs.rankMode === "all") delete ownPrefs.rankMode;
    if (ownPrefs.sortMode === "chrono") delete ownPrefs.sortMode;
  }
  const saved = { ...ownPrefs, ...link };
  const VALID_ATLASES = ["world", ...Object.keys(SPLIT_COUNTRIES), "vegas"];
  const VALID_RANK_MODES = ["auto", "all", "top3-unit", "top10", "top20", "top50", "top100"];

  const state = {
    atlas: VALID_ATLASES.includes(saved.atlas) ? saved.atlas : "world",
    meta: null,
    region: null,
    landmarks: [],
    eras: [],
    timelineStops: [],
    // "natural" was a category pill before the Nature button replaced it
    filter: saved.filter && saved.filter !== "natural" ? saved.filter : "all",
    placeGroup: saved.filter === "natural" ? "nature" : ["historic", "attraction", "nature"].includes(saved.placeGroup) ? saved.placeGroup : "all",
    eraFilter: saved.eraFilter || "all",
    dockTab: saved.dockTab === "timeline" ? "timeline" : "thumbnails",
    dockShown: saved.dockShown === true, // hidden until asked for: the photos are on the map
    thumbHeight: typeof saved.thumbHeight === "number" ? Math.max(52, Math.min(240, saved.thumbHeight)) : 84,
    rankMode: VALID_RANK_MODES.includes(saved.rankMode) ? saved.rankMode : "auto",
    sortMode: saved.sortMode === "chrono" ? "chrono" : "rank",
    regionsBySize: Boolean(saved.regionsBySize), // the list of countries, from the smallest
    viewOnly: Boolean(saved.viewOnly),
    textSize: saved.textSize >= 80 && saved.textSize <= 160 ? saved.textSize : 100, // percent
    tourStay: [3, 6, 10, 20].includes(saved.tourStay) ? saved.tourStay : 6, // seconds at each tour stop
    extras: [], // lesser places loaded for the area on screen
    viewIds: null, // ids on screen while viewOnly is on; null means no restriction
    search: link?.search || "",
    timeMachine: Boolean(saved.timeMachine),
    sliderPos: typeof saved.sliderPos === "number" ? saved.sliderPos : 1000,
    year: 2026,
    selectedId: saved.selectedId || null,
    mapStyle: ["dark", "road", "satellite"].includes(saved.mapStyle) ? saved.mapStyle : "dark",
    is3D: saved.is3D !== undefined ? Boolean(saved.is3D) : link?.camera?.pitch > 15, // 2D until asked for, or sent a link to a tilted view
    terrainOn: saved.terrainOn !== undefined ? Boolean(saved.terrainOn) : true,
    showLabels: saved.showLabels !== undefined ? Boolean(saved.showLabels) : true,
    showPhotos: saved.showPhotos !== false,
    hintSeen: Boolean(saved.hintSeen),
    photoSpots: ["map", "edge"].includes(saved.photoSpots) ? saved.photoSpots : "auto", // where photos go
    todaySeen: saved.todaySeen || null, // the last day on which today's landmark was visited or closed
    hoverCards: Boolean(saved.hoverCards), // else a place opens on a click only
    countryCards: saved.countryCards !== false, // the card of a country opens when it is chosen
    countryFlags: Boolean(saved.countryFlags), // on the map of the world, at the names of countries
    showBorders: saved.showBorders !== undefined ? Boolean(saved.showBorders) : true,
    showRegionNames: Boolean(saved.showRegionNames), // of the countries in the world atlas
    showPartNames: saved.showPartNames !== false, // of the states or provinces in a country
    quizKeepsAnswers: saved.quizKeepsAnswers !== false, // earlier guesses stay on the map
    orbiting: false,
    orbitRaf: null,
    bordersByAtlas: new Map(),
    regionLabelsByAtlas: new Map(),
    wasDragging: false,
    listLimit: 120,
    usingGpuPoints: false,
    styleReady: false,
    themeChoice: saved.theme === "light" || saved.theme === "dark" ? saved.theme : null,
    theme: document.documentElement.dataset.theme === "light" ? "light" : "dark",
    sidebarOpen: Boolean(saved.sidebarOpen), // else its header is a small panel on the map
    filtersOpen: Boolean(saved.filtersOpen), // in that panel
    panelHidden: saved.panelHidden ?? TOUCH_QUERY.matches, // and only a button is left of it. A tablet has little room
    sheetOpen: false,
    savedRegionSlug: saved.regionSlug || null,
    savedCamera: saved.camera || null,
    savedAtlas: saved.atlas || null,
  };

  let mlMap = null;
  let mlMarkers = new Map();
  let navSeq = 0; // bumped on every navigation so a slow, superseded load is dropped
  let lastPointerType = "mouse";
  let hoverTimer = null;
  let pendingHoverId = null;
  const wikiImageCache = new Map(); // place id -> what Wikipedia answered
  const storedPhotos = new Map(); // place id -> photo address that came with the places, or null if it has none
  const wikiInFlight = new Map();
  let listObserver = null;

  // DOM refs
  const brandMark = document.getElementById("brandMark");
  const regionTitleEl = document.getElementById("regionTitle");
  const regionTotalPill = document.getElementById("regionTotalPill");
  const regionTaglineEl = document.getElementById("regionTagline");
  const regionPickerRow = document.getElementById("regionPickerRow");
  const regionSelect = document.getElementById("regionSelect");
  const prevRegionBtn = document.getElementById("prevRegionBtn");
  const nextRegionBtn = document.getElementById("nextRegionBtn");
  const regionOrderBtn = document.getElementById("regionOrderBtn");
  const searchInput = document.getElementById("searchInput");
  const filterPillsEl = document.getElementById("filterPills");
  const placeGroupsEl = document.getElementById("placeGroups");
  const top3UnitBtn = document.getElementById("top3UnitBtn");
  const viewOnlyToggle = document.getElementById("viewOnlyToggle");
  const viewOnlyBtn = document.getElementById("viewOnlyBtn"); // on the map, while the sidebar is hidden
  const visibleCountEl = document.getElementById("visibleCount");
  const landmarkListEl = document.getElementById("landmarkList");
  const regionNamesBtn = document.getElementById("regionNamesBtn");
  const bordersBtn = document.getElementById("bordersBtn");
  const labelsBtn = document.getElementById("labelsBtn");
  const photosBtn = document.getElementById("photosBtn");
  const terrainBtn = document.getElementById("terrainBtn");
  const toggle3dBtn = document.getElementById("toggle3dBtn");
  const orbitBtn = document.getElementById("orbitBtn");
  const fitBtn = document.getElementById("fitBtn");
  const northBtn = document.getElementById("northBtn");
  const northNeedle = document.getElementById("northNeedle");
  const northLabelEl = northBtn.querySelector(".north-label");
  const rotateLeftBtn = document.getElementById("rotateLeftBtn");
  const rotateRightBtn = document.getElementById("rotateRightBtn");
  const tiltUpBtn = document.getElementById("tiltUpBtn");
  const tiltDownBtn = document.getElementById("tiltDownBtn");
  const mouseHintEl = document.getElementById("mouseHint");
  const detailCard = document.getElementById("detailCard");
  const detailContent = document.getElementById("detailContent");
  const closeDetailBtn = document.getElementById("closeDetailBtn");
  const yearLabel = document.getElementById("yearLabel");
  const eraLabel = document.getElementById("eraLabel");
  const eraChipsEl = document.getElementById("eraChips");
  const timelineMarkersEl = document.getElementById("timelineMarkers");
  const eraSlider = document.getElementById("eraSlider");
  const appShell = document.getElementById("appShell");
  const sidebarEl = document.getElementById("sidebar");
  const sidebarToggleBtn = document.getElementById("sidebarToggleBtn");
  const sidebarToggleLabel = document.getElementById("sidebarToggleLabel");
  const mapOptionsBtn = document.getElementById("mapOptionsBtn");
  const mapActionsEl = document.getElementById("mapActions");
  const baseStyleBtn = document.getElementById("baseStyleBtn");
  const themeBtn = document.getElementById("themeBtn");
  const bottomDockEl = document.getElementById("bottomDock");
  const dockHideBtn = document.getElementById("dockHideBtn");
  const dockShowBtn = document.getElementById("dockShowBtn");
  const favoritesBtn = document.getElementById("favoritesBtn");
  const favoritesPanel = document.getElementById("favoritesPanel");
  const hoverCardsBtn = document.getElementById("hoverCardsBtn");
  const timelineTicksEl = document.getElementById("timelineTicks");

  // Settings that came with the link are not saved, until the visitor changes them
  const linkSettings = new Set(link ? ["mapStyle", "filter", "placeGroup", "eraFilter", "rankMode", "sortMode", "viewOnly", "timeMachine", "sliderPos", "dockShown", "dockTab"] : []);
  if (link?.timeMachine) Object.assign(state, { dockShown: true, dockTab: "timeline" });
  let linkShown = null; // their values once the link has loaded

  function keepOwnSettings(payload) {
    linkSettings.forEach((key) => {
      if (linkShown && payload[key] !== linkShown[key]) linkSettings.delete(key);
      else payload[key] = ownPrefs[key];
    });
  }

  function savePrefs() {
    try {
      const payload = {
        defaults: NEW_DEFAULTS,
        atlas: state.atlas,
        regionSlug: state.region ? state.region.slug : state.savedRegionSlug,
        selectedId: state.selectedId,
        mapStyle: state.mapStyle,
        theme: state.themeChoice,
        sidebarOpen: state.sidebarOpen,
        filtersOpen: state.filtersOpen,
        panelHidden: state.panelHidden,
        is3D: quizRunning() ? quiz.was3D : state.is3D,
        terrainOn: state.terrainOn,
        showLabels: state.showLabels,
        showPhotos: state.showPhotos,
        hintSeen: state.hintSeen,
        hoverCards: state.hoverCards,
        countryCards: state.countryCards,
        countryFlags: state.countryFlags,
        todaySeen: state.todaySeen,
        photoSpots: state.photoSpots,
        showBorders: state.showBorders,
        showRegionNames: state.showRegionNames,
        showPartNames: state.showPartNames,
        quizKeepsAnswers: state.quizKeepsAnswers,
        filter: state.filter,
        placeGroup: state.placeGroup,
        eraFilter: state.eraFilter,
        rankMode: state.rankMode,
        sortMode: state.sortMode,
        regionsBySize: state.regionsBySize,
        viewOnly: state.viewOnly,
        textSize: state.textSize,
        tourStay: state.tourStay,
        dockTab: state.dockTab,
        dockShown: state.dockShown,
        thumbHeight: state.thumbHeight,
        timeMachine: state.timeMachine,
        sliderPos: state.sliderPos,
        camera: mlMap
          ? {
              round: roundMap,
              center: [mlMap.getCenter().lng, mlMap.getCenter().lat],
              zoom: Number(mlMap.getZoom().toFixed(3)),
              pitch: Number(mlMap.getPitch().toFixed(1)),
              bearing: Number(mlMap.getBearing().toFixed(1)),
            }
          : state.savedCamera,
      };
      keepOwnSettings(payload);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch (_) {}
    updateAddress();
  }

  /* ---------------- LINKS: the address says what is on screen (see links.js) ---------------- */

  let addressTimer = null;
  let ownCamera = null; // the region's own view on this screen

  // Left out of the link while it shows the whole region, so that it fits the visitor's screen too
  function movedCamera() {
    const { lng, lat } = mlMap.getCenter().wrap();
    const now = { center: [lng, lat], zoom: mlMap.getZoom(), pitch: mlMap.getPitch(), bearing: mlMap.getBearing() };
    if (hasRoundMap() && !roundMap) return now;
    const own = ownCamera;
    const twoPixels = 720 / (512 * 2 ** now.zoom);
    const same =
      Math.abs(own.center[0] - lng) < twoPixels &&
      Math.abs(own.center[1] - lat) < twoPixels &&
      Math.abs(own.zoom - now.zoom) < 0.02 &&
      Math.abs((state.is3D ? own.pitch : 0) - now.pitch) < 1 &&
      Math.abs(now.bearing) < 1;
    if (same) return null;
    return roundMap ? { ...now, center: PolarMap.unproject(now.center) } : now;
  }

  function currentLink() {
    const { atlas, region, meta, selectedId } = state;
    const place = selectedId && findPlace(selectedId);
    return AtlasLinks.build({
      ...state,
      quizSet: quizRunning() && !PLACE_QUIZZES[quiz.set] ? quiz.set : null, // the others are only here
      regionSlug: atlas === "vegas" || region.slug === meta.allSlug ? null : region.slug,
      camera: movedCamera(),
      flat: hasRoundMap() && !roundMap,
      selectedId: place ? selectedId : null,
      placeTile: place?.isExtra ? extraTileKey(place.lng, place.lat) : null,
      year: state.timeMachine ? state.year : null,
    });
  }

  // Each country, region or place that is opened is a step in the history of the browser, so that Back leads to the one
  // before. Moving the map only changes the address of the step. A tour, Play history, a quiz, or looking at cards by
  // resting the mouse on places, is one step however much it shows. Closing a card is a step that Back and Forward pass over
  let step = null; // the one on screen: { index, place, brief }
  let arriving = false; // on the way to a place in another region: the region alone is not a step
  let goingBack = 0; // counts the times, as another one can start before the last has arrived
  let backUnderWay = false;
  let hovered = null; // the place whose card opened by resting the mouse on it

  function stepNow() {
    const brief = Boolean(tourActive || historyRun || quizRunning() || (hovered && hovered === state.selectedId));
    const region = quizRunning() ? `quiz ${quiz.set}` : `${state.atlas}/${state.region.slug}`;
    return { region, place: `${region} ${state.selectedId || ""}`, open: Boolean(state.selectedId), brief };
  }

  function writeAddress() {
    addressTimer = null;
    if (!mlMap || !state.region || state.meta?.atlas !== state.atlas || backUnderWay || arriving) return;
    const now = stepNow();
    const isNew = step && now.place !== step.place && !(now.brief && step.brief);
    if (step && !isNew && now.brief && !step.brief) return; // a show, with a view of its own, that has not shown a place yet
    const closed = isNew && !now.brief && !now.open && step.open && now.region === step.region;
    const index = step ? step.index + (isNew ? 1 : 0) : history.state?.step ?? history.length;
    try {
      const entry = { step: index, closed: isNew ? closed : Boolean(history.state?.closed) };
      if (isNew) history.pushState(entry, "", currentLink());
      else history.replaceState(entry, "", currentLink());
      // A show or tour that starts here does not make this step a part of it
      step = { ...now, index, brief: now.brief && (isNew || !step || step.brief) };
    } catch (e) {
      console.warn("Address not updated:", e);
    }
  }

  // Not at every movement: browsers only allow so many changes of the address. A new step is written almost at once, so
  // that Back can be pressed right after it
  function updateAddress() {
    const isNew = step && state.region && stepNow().place !== step.place;
    if (addressTimer && !isNew) return;
    clearTimeout(addressTimer);
    addressTimer = setTimeout(writeAddress, isNew ? 60 : 400);
  }

  window.addEventListener("popstate", (e) => {
    const index = e.state?.step;
    if (index === undefined || !step) return; // another link opened in this tab: see hashchange
    clearTimeout(addressTimer);
    addressTimer = null;
    const direction = index < step.index ? -1 : 1;
    const attempt = ++goingBack;
    step = { ...step, index };
    if (!e.state.closed) return void showStep(attempt);
    history.go(direction);
    // The last step has nothing after it
    setTimeout(() => attempt === goingBack && showStep(attempt), 300);
  });

  // Another link opened in this tab, which on its own would not load anything
  window.addEventListener("hashchange", () => history.state?.step === undefined && location.reload());

  // Shows what the address says, without loading the page again. The visitor's map style and filters stay
  async function showStep(attempt) {
    const view = AtlasLinks.parse(location.hash);
    if (!view || view.quizSet || !VALID_ATLASES.includes(view.atlas)) return location.reload();
    backUnderWay = true;
    cancelHoverPreview();
    hovered = null;
    closeFavorites();
    if (historyRun) stopHistory();
    if (quiz) stopQuiz();
    stopTour();
    const slug = view.regionSlug || (view.atlas === "vegas" ? "strip" : `all-${view.atlas}`);
    if (state.atlas !== view.atlas || state.region?.slug !== slug) await goTo(view.atlas, slug, { keepFilters: true, keepCamera: Boolean(view.camera) });
    if (view.placeTile && attempt === goingBack) await loadExtraTile(view.placeTile);
    if (attempt !== goingBack) return;
    if (state.atlas === view.atlas && state.region?.slug === slug) {
      state.selectedId = findPlace(view.selectedId) ? view.selectedId : null;
      countryCard = !state.selectedId && smallCountryCards() ? chosenCountry() : null;
      const { center, zoom, pitch, bearing } = view.camera || ownCamera;
      mlMap.flyTo({
        center: view.camera && roundMap ? PolarMap.project(center) : center,
        zoom,
        pitch: state.is3D ? pitch || 0 : 0,
        bearing: state.is3D ? bearing || 0 : 0,
        duration: 900,
      });
    }
    backUnderWay = false;
    step = { ...stepNow(), index: history.state?.step ?? step.index };
    savePrefs();
    renderAll();
  }

  const copyLinkBtn = document.getElementById("copyLinkBtn");
  copyLinkBtn.addEventListener("click", async () => {
    if (!mlMap || !state.region) return;
    const url = new URL(currentLink(), location.href).href;
    try {
      await navigator.clipboard.writeText(url);
    } catch (_) {
      window.prompt("Copy this link:", url); // the browser does not let us copy
      return;
    }
    copyLinkBtn.textContent = "Link copied ✓";
    setTimeout(() => { copyLinkBtn.textContent = "Copy link"; }, 2000);
  });

  async function fetchJson(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  // Search ignores case, accents, apostrophes and full stops: "st pauls" finds "St Paul's"
  const PLAIN_LETTERS = { ß: "ss", æ: "ae", œ: "oe", ø: "o", đ: "d", ð: "d", þ: "th", ł: "l", ı: "i" };

  function searchText(str) {
    return String(str)
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\p{M}'’‘ʻʼ`.]/gu, "")
      .replace(/[ßæœøđðþłı]/g, (c) => PLAIN_LETTERS[c]);
  }

  const itemSearchTexts = new WeakMap(); // place -> its searchable text

  function itemSearchText(item) {
    if (!itemSearchTexts.has(item)) {
      const parts = [item.name, item.aliases, item.summary, item.location, item.condition, item.yearDisplay, item.regionName, item.groupName];
      itemSearchTexts.set(item, searchText(parts.map((part) => part || "").join(" ")));
    }
    return itemSearchTexts.get(item);
  }

  /* ---------------- TIMELINE MATH ---------------- */

  function posToYear(pos) {
    const stops = state.timelineStops;
    if (!stops || stops.length < 2) return 2026;
    const clamped = Math.max(0, Math.min(1000, pos));
    for (let i = 0; i < stops.length - 1; i++) {
      const a = stops[i];
      const b = stops[i + 1];
      if (clamped >= a.pos && clamped <= b.pos) {
        const t = (clamped - a.pos) / (b.pos - a.pos);
        return Math.round(a.year + t * (b.year - a.year));
      }
    }
    return stops[stops.length - 1].year;
  }

  function yearToPos(year) {
    const stops = state.timelineStops;
    if (!stops || stops.length < 2) return 1000;
    if (year <= stops[0].year) return 0;
    const last = stops[stops.length - 1];
    if (year >= last.year) return 1000;
    for (let i = 0; i < stops.length - 1; i++) {
      const a = stops[i];
      const b = stops[i + 1];
      if (year >= a.year && year <= b.year) {
        const t = (year - a.year) / (b.year - a.year);
        return a.pos + t * (b.pos - a.pos);
      }
    }
    return 1000;
  }

  function formatYear(y) {
    if (y < 0) return `${Math.abs(y)} BC`;
    if (y < 1000) return `${y} AD`;
    return String(y);
  }

  /* ---------------- CATEGORY & STYLING HELPERS ---------------- */

  function markerColor(item) {
    if (state.atlas === "vegas") {
      if (item.category === "landmark") {
        if (item.status === "closed") return COLORS.old;
        if (item.status === "upcoming") return COLORS.new;
        return COLORS.landmark;
      }
      if (item.category === "new" || item.status === "upcoming") return COLORS.new;
      if (item.status === "closed") return COLORS.old;
      return COLORS.present;
    }
    return COLORS[item.category] || COLORS.castle;
  }

  function tagInfo(item) {
    if (state.atlas === "vegas") {
      if (item.status === "upcoming") return { text: `Est. ${item.built}`, cls: "tag-castle" };
      if (item.status === "closed") return { text: `Closed ${item.closed}`, cls: "tag-ruin" };
      if (item.category === "landmark") return { text: "Landmark", cls: "tag-ancient" };
      if (item.category === "new") return { text: "New", cls: "tag-castle" };
      return { text: "Open", cls: "tag-open" };
    }
    if (item.status === "ruined") return { text: "Ruin", cls: "tag-ruin" };
    if (item.category === "ancient") return { text: "Ancient", cls: "tag-ancient" };
    if (item.category === "castle") return { text: state.atlas === "us" ? "Fort / Mon." : "Castle", cls: "tag-castle" };
    if (item.category === "estate") return { text: state.atlas === "us" || state.atlas === "uk" ? "Estate" : "Palace / Sacred", cls: "tag-estate" };
    if (item.category === "engineering") return { text: "Engineering", cls: "tag-engineering" };
    if (item.category === "natural") return { text: "Natural", cls: "tag-natural" };
    return { text: "Modern", cls: "tag-natural" };
  }

  function renderFilterPills() {
    if (state.atlas === "vegas") {
      const pills = [
        ["all", "All", null],
        ["present", "Present", "dot-open"],
        ["old", "Past", "dot-ruin"],
        ["new", "New & Upcoming", "dot-new"],
        ["landmark", "Landmarks", "dot-ancient"],
      ];
      filterPillsEl.innerHTML = pills
        .map(
          ([k, lbl, dot]) =>
            `<button class="pill ${state.filter === k ? "active" : ""}" data-filter="${k}" role="tab">${
              dot ? `<span class="dot ${dot}"></span>` : ""
            }${lbl}</button>`
        )
        .join("");
    } else {
      const castleLabel = state.atlas === "us" ? "Forts & Mon." : "Castles";
      const estateLabel = state.atlas === "us" || state.atlas === "uk" ? "Estates & Kirks" : "Palaces & Sacred";
      // Nature places are nearly all one category, so there is nothing to narrow down
      const pills = state.placeGroup === "nature" ? [] : [
        ["castle", castleLabel, "dot-castle"],
        ["ancient", "Ancient", "dot-ancient"],
        ["estate", estateLabel, "dot-estate"],
        ["engineering", "Bridges & Towers", "dot-engineering"],
        ["modern", "Modern", "dot-natural"],
        ["ruins", "Ruins", "dot-ruin"],
      ];
      if (state.filter !== "all" && !pills.some(([k]) => k === state.filter)) state.filter = "all";
      filterPillsEl.innerHTML = pills
        .map(
          ([k, lbl, dot]) =>
            `<button class="pill ${state.filter === k ? "active" : ""}" data-filter="${k}" role="tab">${
              dot ? `<span class="dot ${dot}"></span>` : ""
            }${lbl}</button>`
        )
        .join("");
    }

    placeGroupsEl.classList.toggle("hidden", state.atlas === "vegas");
    placeGroupsEl.querySelectorAll("button").forEach((b) => {
      const on = b.dataset.group === state.placeGroup;
      b.classList.toggle("active", on);
      b.setAttribute("aria-checked", String(on));
    });
    filterPillsEl.classList.toggle("hidden", !filterPillsEl.childElementCount);

    filterPillsEl.querySelectorAll(".pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        // Outside Vegas there is no "All" pill: pressing the active one again clears it
        const clear = state.atlas !== "vegas" && state.filter === btn.dataset.filter;
        state.filter = clear ? "all" : btn.dataset.filter;
        filterPillsEl.querySelectorAll(".pill").forEach((b) => b.classList.toggle("active", b.dataset.filter === state.filter));
        savePrefs();
        renderAll();
        refreshExtras();
      });
    });
  }

  placeGroupsEl.querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.placeGroup = btn.dataset.group;
      state.listLimit = 120;
      renderFilterPills();
      savePrefs();
      renderAll();
      refreshExtras();
    });
  });

  // The quiz being set up or played: see QUIZ
  let quiz = null;
  const quizRunning = () => Boolean(quiz) && quiz.phase !== "setup";

  const namesSetting = () => (state.atlas === "world" ? "showRegionNames" : "showPartNames");

  function syncPhotoSpots() {
    document.querySelectorAll("[data-photo-spots]").forEach((btn) => {
      const active = btn.dataset.photoSpots === state.photoSpots;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-checked", String(active));
    });
  }

  function syncCountryCards() {
    document.getElementById("countryCardsBtn").classList.toggle("is-active", state.countryCards);
    appShell.classList.toggle("country-cards", state.countryCards); // the small card then does what "About" does
  }

  function syncHoverCards() {
    hoverCardsBtn.classList.toggle("is-active", state.hoverCards);
    hoverCardsBtn.setAttribute("aria-pressed", String(state.hoverCards));
  }

  function syncViewOnly() {
    viewOnlyToggle.checked = state.viewOnly;
    viewOnlyBtn.classList.toggle("is-active", state.viewOnly);
    viewOnlyBtn.setAttribute("aria-pressed", String(state.viewOnly));
  }

  function syncToolbarFromState() {
    document.querySelectorAll(".style-btn").forEach((b) => b.classList.toggle("active", b.dataset.style === state.mapStyle));
    bordersBtn.classList.toggle("is-active", state.showBorders);
    regionNamesBtn.classList.toggle("is-active", state[namesSetting()]);
    labelsBtn.classList.toggle("is-active", state.showLabels);
    photosBtn.classList.toggle("is-active", state.showPhotos);
    syncPhotoSpots();
    syncCountryCards();
    document.getElementById("countryFlagsBtn").classList.toggle("is-active", state.countryFlags);
    syncHoverCards();
    terrainBtn.classList.toggle("is-active", state.terrainOn);
    document.getElementById("map").classList.toggle("hide-labels", !state.showLabels);
    syncViewOnly();
    eraSlider.value = state.sliderPos;
    document.querySelectorAll(".rank-pill").forEach((btn) => {
      const active = btn.dataset.rank === state.rankMode;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-checked", String(active));
    });
    document.querySelectorAll(".sort-chip").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.sort === state.sortMode);
    });
    update3DButton();
  }

  const regionsMenu = document.getElementById("regionsMenu");
  const mapTrail = document.getElementById("mapTrail");

  regionsMenu.insertAdjacentHTML(
    "beforeend",
    `<optgroup label="Close-up"><option value="vegas">★ Las Vegas Strip</option></optgroup>
     <optgroup label="Countries by region">${Object.entries(SPLIT_COUNTRIES).map(([atlas, name]) => `<option value="${atlas}">${name}</option>`).join("")}</optgroup>`
  );
  regionsMenu.addEventListener("change", () => {
    const atlas = regionsMenu.value;
    regionsMenu.value = ""; // so that the same country can be picked again
    goTo(atlas, atlas === "vegas" ? "strip" : `all-${atlas}`);
  });
  mapTrail.addEventListener("click", (e) => {
    const step = e.target.closest("button");
    if (step?.id === "roundMapBtn") showRoundMap();
    else if (step?.id === "aboutCountryBtn") {
      const open = countryCard && !state.selectedId;
      state.selectedId = null;
      countryCard = open ? null : chosenCountry();
      renderAll();
    }
    else if (step) goTo(step.dataset.atlas, step.dataset.slug, { keepFilters: true });
  });

  function goTo(atlas, slug, opts = {}) {
    return atlas === state.atlas ? loadRegion(slug, opts) : switchAtlas(atlas, slug, false, opts);
  }

  // Between a country as a whole and the same country by region. null where that is not possible
  function regionsSwitch() {
    if (state.atlas === "world") {
      const atlas = ownAtlas(state.region.slug);
      return atlas ? { atlas, slug: `all-${atlas}`, label: "Show regions" } : null;
    }
    const home = HOME_COUNTRY[state.atlas];
    return home && state.region.slug === state.meta.allSlug ? { atlas: "world", slug: home, label: "Hide regions" } : null;
  }

  // World › Canada › Ontario
  function updateTrail() {
    const steps = state.atlas === "vegas" ? [] : [["world", "all-world", "World"]];
    if (state.atlas in SPLIT_COUNTRIES) steps.push([state.atlas, state.meta.allSlug, SPLIT_COUNTRIES[state.atlas]]);
    const atlas = state.atlas === "world" && ownAtlas(state.region.slug);
    const name = SPLIT_COUNTRIES[atlas] || state.region.name.replace(/^All /, "");
    if (steps.length && state.region.slug !== state.meta.allSlug) steps.push([state.atlas, state.region.slug, name]);
    mapTrail.classList.toggle("hidden", steps.length < 2);
    mapTrail.innerHTML = steps
      .map(([atlas, slug, name], i) =>
        i === steps.length - 1
          ? `<span aria-current="location">${escapeHtml(name)}</span>`
          : `<button type="button" data-atlas="${atlas}" data-slug="${escapeHtml(slug)}">${escapeHtml(name)}</button>`
      )
      .join('<span aria-hidden="true">›</span>');
    const regions = regionsSwitch();
    if (regions) mapTrail.innerHTML += `<button type="button" class="map-trail-more" data-atlas="${regions.atlas}" data-slug="${regions.slug}">${regions.label}</button>`;
    if (chosenCountry()) mapTrail.innerHTML += '<button type="button" id="aboutCountryBtn" class="map-trail-more">About</button>';
    if (hasRoundMap() && !roundMap) mapTrail.innerHTML += '<button type="button" id="roundMapBtn" class="map-trail-more">Round map</button>';
  }

  function updateAtlasTabsUI() {
    const slug = state.region ? state.region.slug : "";
    // The USA and UK have their own tabs
    regionsMenu.classList.toggle("active", state.atlas !== "world" && !document.querySelector(`button.atlas-tab[data-atlas="${state.atlas}"]`));
    document.querySelectorAll("button.atlas-tab").forEach((btn) => {
      const isEuropeTab = btn.dataset.start === "group-europe";
      let active = false;
      if (state.atlas === "world") {
        active = isEuropeTab ? slug === "group-europe" : slug !== "group-europe" && btn.dataset.atlas === "world";
      } else {
        active = btn.dataset.atlas === state.atlas;
      }
      btn.classList.toggle("active", active);
    });
  }

  /* ---------------- EXTRA PLACES (only loaded for the area on screen) ---------------- */

  // Tile size in degrees. Keep in sync with app.py and build-worker-assets.mjs
  const EXTRA_TILE_DEGREES = 5;
  const EXTRA_MIN_ZOOM = 9;
  const EXTRA_ALL_ZOOM = 16; // street level: show every place
  const EXTRA_CELL_PX = 110; // below that, at most one extra place per empty square of this size
  const EXTRA_TILES_MAX = 12; // a steeply tilted view can reach the horizon
  const extraTiles = new Map(); // "atlas/tile" -> Promise of places
  const loadedExtras = new Map(); // "atlas/id" -> place
  let extraRun = 0; // a newer run makes the older one stop

  function extraTileKey(lng, lat) {
    const x = Math.floor((((lng + 180) % 360) + 360) % 360 / EXTRA_TILE_DEGREES);
    const y = Math.max(0, Math.min(180 / EXTRA_TILE_DEGREES - 1, Math.floor((lat + 90) / EXTRA_TILE_DEGREES)));
    return `${x}_${y}`;
  }

  function loadExtraTile(key) {
    const { atlas, meta } = state;
    if (!meta || meta.atlas !== atlas || !(meta.extraTiles || []).includes(key)) return Promise.resolve([]);
    const cacheKey = `${atlas}/${key}`;
    if (!extraTiles.has(cacheKey)) {
      const regions = new Map(meta.grouped.flatMap((g) => g.items.map((r) => [r.slug, { name: r.name, group: g.group }])));
      const promise = fetch(`/api/atlas/${encodeURIComponent(atlas)}/extras/${key}?v=21`)
        .then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.json();
        })
        .then(({ fields, places, photos = [] }) =>
          places.map((row, at) => {
            const item = Object.fromEntries(fields.map((f, i) => [f, row[i]]));
            const region = regions.get(item.regionSlug) || { name: "", group: "" };
            item.isExtra = true;
            item.regionName = region.name;
            item.groupName = region.group;
            item.location = [region.name, region.group].filter(Boolean).join(", ");
            item.summary = `${item.name} — ${item.condition}${item.condition.endsWith(".") ? "" : "."}`;
            loadedExtras.set(`${atlas}/${item.id}`, item);
            storePhoto(item.id, photos[at]);
            return item;
          })
        )
        .catch((e) => {
          extraTiles.delete(cacheKey); // try again on the next move
          console.warn("Extra places load error:", e);
          return [];
        });
      extraTiles.set(cacheKey, promise);
    }
    return extraTiles.get(cacheKey);
  }

  // Tiles under the visible map, nearest the centre first
  function extraTileKeysInView() {
    const bounds = mlMap.getBounds();
    const center = mlMap.getCenter();
    const d = EXTRA_TILE_DEGREES;
    const found = [];
    for (let x = Math.floor(bounds.getWest() / d); x <= Math.floor(bounds.getEast() / d); x++) {
      for (let y = Math.floor(bounds.getSouth() / d); y <= Math.floor(bounds.getNorth() / d); y++) {
        const lng = (x + 0.5) * d;
        const lat = (y + 0.5) * d;
        found.push({ key: extraTileKey(lng, lat), far: Math.hypot(lng - center.lng, lat - center.lat) });
      }
    }
    found.sort((a, b) => a.far - b.far);
    return [...new Set(found.map((f) => f.key))].slice(0, EXTRA_TILES_MAX);
  }

  // Keep crowded cities readable: the main landmarks claim their square first, then the most notable
  // extra place gets each square that is still empty. Zooming in makes the squares smaller, so more
  // places appear. Squares are fixed to the ground, so panning never swaps one place for another.
  function thinOutExtras(extras) {
    const zoom = Math.floor(mlMap.getZoom() * 2) / 2;
    if (zoom >= EXTRA_ALL_ZOOM) return extras;
    const perWorld = (512 * 2 ** zoom) / EXTRA_CELL_PX;
    const square = (item) => {
      const at = maplibregl.MercatorCoordinate.fromLngLat([item.lng, item.lat]);
      return `${Math.floor(at.x * perWorld)}_${Math.floor(at.y * perWorld)}`;
    };
    const taken = new Set(state.landmarks.filter(matchesPlaceFilters).map(square));
    return [...extras]
      .sort((a, b) => b.notability - a.notability || (a.id < b.id ? -1 : 1))
      .filter((item) => {
        const key = square(item);
        if (taken.has(key)) return false;
        taken.add(key);
        return true;
      });
  }

  function isInRegion(item) {
    const { region } = state;
    if (!region) return false;
    if (state.viewOnly) return true;
    if (!region.isOverview) return item.regionSlug === region.slug || disputedAreaOf(item)?.properties.also.includes(region.slug);
    return !region.groupFilter || item.groupName === region.groupFilter;
  }

  async function extraTilesInView() {
    if (!mlMap || !state.styleReady || state.atlas === "vegas" || roundMap || mlMap.getZoom() < EXTRA_MIN_ZOOM) return [];
    return Promise.all(extraTileKeysInView().map(loadExtraTile));
  }

  const extrasToShow = (tiles) =>
    tiles.length ? thinOutExtras(tiles.flat().filter((item) => isInRegion(item) && matchesPlaceFilters(item))) : [];

  async function refreshExtras() {
    if (!mlMap || mlMap.isMoving()) return; // moveend starts the next run
    const run = ++extraRun;
    const region = state.region;
    const wantTiles = Boolean(state.styleReady && state.atlas !== "vegas" && !roundMap && mlMap.getZoom() >= EXTRA_MIN_ZOOM);
    if (!wantTiles && !state.extras.length) return;
    const tiles = wantTiles ? await extraTilesInView() : [];
    if (run !== extraRun || region !== state.region) return;
    const extras = extrasToShow(tiles);
    const old = state.extras;
    if (old.length === extras.length && extras.every((item, i) => item === old[i])) return;
    state.extras = extras;
    if (state.viewOnly) scheduleViewRefresh();
    if (!mapDrawsWholeRegion()) return; // ranked maps only change with the list
    const onMap = getMapLandmarks();
    prunePhotoPins(onMap);
    renderMapMarkers(onMap);
    schedulePhotoPins(30);
  }

  /* "Current view only" lists whatever is on screen, so it works on the whole atlas: the chosen region
     then only decides where the map goes. */
  const wholeAtlases = new Map(); // atlas -> Promise of its landmarks, or null if loading failed

  function loadWholeAtlas() {
    const { atlas, meta } = state;
    if (atlas === "vegas" || !meta || meta.atlas !== atlas) return Promise.resolve(null);
    loadStoredPhotos(atlas, meta.allSlug);
    if (!wholeAtlases.has(atlas)) {
      const promise = fetch(`/api/atlas/${encodeURIComponent(atlas)}/region/${encodeURIComponent(meta.allSlug)}?v=21`)
        .then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.json();
        })
        .then((doc) => doc.landmarks)
        .catch((e) => {
          wholeAtlases.delete(atlas); // try again next time
          console.warn("Whole atlas load error:", e);
          return null;
        });
      wholeAtlases.set(atlas, promise);
    }
    return wholeAtlases.get(atlas);
  }

  function spansRegions() {
    return Boolean(state.region && (state.region.isOverview || (state.viewOnly && state.atlas !== "vegas")));
  }

  function regionTagline() {
    const { region, atlas, meta, viewOnly } = state;
    if (!region) return "";
    if (region.slug === "all-world" && meta) return `${meta.totalLandmarks.toLocaleString("en")} landmarks in ${meta.regionCount} ${meta.unitPlural}`;
    if (!viewOnly || atlas === "vegas" || !meta || region.slug === meta.allSlug) return region.tagline;
    return `Listing everything on screen, in any ${meta.unit}`;
  }

  function allPlaces() {
    return state.extras.length ? state.landmarks.concat(state.extras) : state.landmarks;
  }

  function findPlace(id) {
    return state.landmarks.find((x) => x.id === id) || loadedExtras.get(`${state.atlas}/${id}`);
  }

  /* ---------------- CURRENT VIEW ONLY ---------------- */

  let viewTimer = null;
  let viewHeld = false; // a listed place was opened: keep the list until the user moves the map
  let mapResizing = false;

  // Ids of every place on the part of the map that is not covered by the bottom dock
  function findIdsInView() {
    const mapRect = mlMap.getContainer().getBoundingClientRect();
    const dock = bottomDockEl.getBoundingClientRect();
    const dockCoversMap = dock.height && dock.width > mapRect.width * 0.6 && dock.top > mapRect.top;
    const bottom = dockCoversMap ? Math.min(mapRect.height, dock.top - mapRect.top) : mapRect.height;
    const bounds = mlMap.getBounds();
    const centerLng = mlMap.getCenter().lng;
    const ids = new Set();
    allPlaces().forEach((item) => {
      if (roundMap && item.lat > PolarMap.EDGE) return;
      const at = nearestCopy(onMap(item), centerLng);
      if (isBehindGlobe(at)) return;
      // Tilted views: the bounds test also drops places behind the camera, which project() gets wrong
      if (!showsGlobe() && !bounds.contains(at)) return;
      const { x, y } = mlMap.project(at);
      if (x >= 0 && y >= 0 && x <= mapRect.width && y <= bottom) ids.add(item.id);
    });
    return ids;
  }

  function scheduleViewRefresh() {
    if (!state.viewOnly || viewHeld || state.orbiting) return; // the list would jump about during an orbit
    clearTimeout(viewTimer);
    viewTimer = setTimeout(refreshView, 180);
  }

  function refreshView() {
    if (!state.viewOnly || !mlMap || mlMap.isMoving()) return; // moveend schedules the next run
    const ids = findIdsInView();
    const old = state.viewIds;
    if (old && old.size === ids.size && [...ids].every((id) => old.has(id))) return;
    state.viewIds = ids;
    state.listLimit = 120;
    const visible = getFilteredLandmarks();
    renderLandmarkList(visible);
    renderThumbStrip(visible);
    landmarkListEl.scrollTop = 0;
    if (thumbStripEl) thumbStripEl.scrollLeft = 0;
    if (!mapDrawsWholeRegion()) {
      const onMap = getMapLandmarks();
      prunePhotoPins(onMap);
      renderMapMarkers(onMap);
    }
    schedulePhotoPins();
    renderTimelineTicksAndDots();
  }

  // With no "top N" limit, keep off-screen pins drawn so they are already there when the map is dragged.
  function mapDrawsWholeRegion() {
    return state.rankMode === "all" || state.rankMode === "auto";
  }

  function getMapLandmarks() {
    return getFilteredLandmarks(mapDrawsWholeRegion());
  }

  // The list covers the whole region, so extra places only join it while it follows the map. The map
  // itself always shows them, without a rank number when the list does not include them.
  // The Historic / Attractions / Nature buttons and the category pills
  function matchesPlaceFilters(item) {
    if (state.placeGroup !== "all" && !(item.themes || []).includes(state.placeGroup)) return false;
    if (state.filter === "all") return true;
    return state.filter === "ruins" ? item.status === "ruined" : item.category === state.filter;
  }

  function getFilteredLandmarks(wholeRegionForMap = false) {
    const query = searchText(state.search);
    const viewIds = state.viewOnly && !wholeRegionForMap ? state.viewIds : null;
    const matches = (item) => {
      if (roundMap && item.lat > PolarMap.EDGE) return false; // "Current view only" has the whole world
      if (viewIds && !viewIds.has(item.id)) return false;
      if (state.atlas === "vegas") {
        if (state.filter === "present" && item.status !== "open") return false;
        if (state.filter === "old" && item.status !== "closed") return false;
        if (state.filter === "new" && item.category !== "new" && item.built < 2020) return false;
        if (state.filter === "landmark" && !item.isLandmark) return false;
      } else {
        if (!matchesPlaceFilters(item)) return false;
      }

      if (state.eraFilter !== "all" && item.era !== state.eraFilter) return false;

      if (state.timeMachine) {
        if (item.built > state.year) return false;
        if (state.atlas === "vegas" && item.closed !== null && item.closed !== undefined && item.closed < state.year) {
          return false;
        }
      }

      return !query || itemSearchText(item).includes(query);
    };
    // While the map flies to a region there is no view yet, so list that region
    const flying = state.viewOnly && !state.viewIds && !wholeRegionForMap;
    const base = (flying ? state.region.landmarks : state.viewOnly ? allPlaces() : state.landmarks).filter(matches);

    // Rank by notability (Wikipedia sitelinks)
    const byRank = [...base].sort((a, b) => (b.notability || 0) - (a.notability || 0) || a.built - b.built);
    const viewRankMap = new Map();
    const unitCounts = new Map();
    const unitRankMap = new Map();

    byRank.forEach((item, idx) => {
      viewRankMap.set(item.id, idx + 1);
      const uKey = item.regionSlug || "default";
      const uRank = (unitCounts.get(uKey) || 0) + 1;
      unitCounts.set(uKey, uRank);
      unitRankMap.set(item.id, uRank);
    });

    let result = base;
    if (state.rankMode === "top3-unit") {
      result = base.filter((item) => unitRankMap.get(item.id) <= 3);
    } else if (state.rankMode === "top10") {
      result = byRank.slice(0, 10);
    } else if (state.rankMode === "top20") {
      result = byRank.slice(0, 20);
    } else if (state.rankMode === "top50") {
      result = byRank.slice(0, 50);
    } else if (state.rankMode === "top100") {
      result = byRank.slice(0, 100);
    }

    const enriched = result.map((item) => ({
      ...item,
      _viewRank: viewRankMap.get(item.id),
      _unitRank: unitRankMap.get(item.id),
      _displayRank: state.rankMode === "top3-unit" ? unitRankMap.get(item.id) : viewRankMap.get(item.id),
    }));

    if (state.sortMode === "rank") {
      enriched.sort((a, b) => a._viewRank - b._viewRank);
    } else {
      enriched.sort((a, b) => a.built - b.built || a.name.localeCompare(b.name));
    }
    if (wholeRegionForMap && !state.viewOnly) {
      state.extras.filter(matches).forEach((item) => {
        enriched.push({ ...item, _viewRank: byRank.length + 1000 - item.notability, _displayRank: null });
      });
    }
    return enriched;
  }

  /* ---------------- MAP STYLES & BORDERS ---------------- */

  const BASE_PALETTES = {
    dark: {
      background: "#0b131a", wood: "#10211d", water: "#091f33", waterway: "#143754",
      shadeShadow: "#04080c", shadeHighlight: "#2c4955", shadeAccent: "#192e36", shadeAmount: 0.6,
      roadMinor: "#1d2c38", roadMajor: "#3f5360",
      buildings: ["#1c2c3a", "#2f4761", "#5a5a75", "#7c6b64"],
      place: "#94aec0", placeHalo: "#080f14", ice: "#24384a",
    },
    light: {
      background: "#f3f1ec", wood: "#d5e5cf", water: "#b5d3e6", waterway: "#9cc3db",
      shadeShadow: "#8a949c", shadeHighlight: "#ffffff", shadeAccent: "#b9c1c6", shadeAmount: 0.35,
      roadMinor: "#dcd8d0", roadMajor: "#c9b998",
      buildings: ["#e3dfd8", "#d3ccc2", "#c3bbb6", "#b5a99f"],
      place: "#44566a", placeHalo: "#ffffff", ice: "#fbfaf7",
    },
  };

  function buildBaseStyle(theme) {
    const c = BASE_PALETTES[theme];
    return {
      version: 8,
      name: `Atlas ${theme} 3D`,
      glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
      sources: {
        openmaptiles: { type: "vector", url: "https://tiles.openfreemap.org/planet" },
        "terrain-dem": TERRAIN_SOURCE,
      },
      layers: [
        { id: "background", type: "background", paint: { "background-color": c.background } },
        {
          id: "landcover-wood",
          type: "fill",
          source: "openmaptiles",
          "source-layer": "landcover",
          filter: ["in", "class", "wood", "grass", "park", "wetland"],
          paint: { "fill-color": c.wood, "fill-opacity": 0.6 },
        },
        {
          id: "hillshade",
          type: "hillshade",
          source: "terrain-dem",
          minzoom: 4, // on the globe it hardly shows, and is a quarter of the first download
          paint: {
            "hillshade-shadow-color": c.shadeShadow,
            "hillshade-highlight-color": c.shadeHighlight,
            "hillshade-accent-color": c.shadeAccent,
            "hillshade-exaggeration": c.shadeAmount,
          },
        },
        { id: "water", type: "fill", source: "openmaptiles", "source-layer": "water", paint: { "fill-color": c.water } },
        { id: "waterway", type: "line", source: "openmaptiles", "source-layer": "waterway", paint: { "line-color": c.waterway, "line-width": 1.2 } },
        {
          id: "roads-minor",
          type: "line",
          source: "openmaptiles",
          "source-layer": "transportation",
          filter: ["in", "class", "minor", "service", "secondary", "tertiary"],
          paint: { "line-color": c.roadMinor, "line-width": ["interpolate", ["linear"], ["zoom"], 8, 0.5, 15, 2.8] },
        },
        {
          id: "roads-major",
          type: "line",
          source: "openmaptiles",
          "source-layer": "transportation",
          filter: ["in", "class", "primary", "trunk", "motorway"],
          paint: { "line-color": c.roadMajor, "line-width": ["interpolate", ["linear"], ["zoom"], 5, 0.8, 15, 6] },
        },
        {
          id: "building-3d",
          type: "fill-extrusion",
          source: "openmaptiles",
          "source-layer": "building",
          minzoom: 12.5,
          filter: ["!", ["has", "hide_3d"]],
          paint: {
            "fill-extrusion-color": [
              "interpolate",
              ["linear"],
              ["coalesce", ["get", "render_height"], 10],
              0, c.buildings[0],
              30, c.buildings[1],
              100, c.buildings[2],
              200, c.buildings[3],
            ],
            "fill-extrusion-height": ["coalesce", ["get", "render_height"], 10],
            "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
            "fill-extrusion-opacity": 0.9,
            "fill-extrusion-vertical-gradient": true,
          },
        },
        {
          id: "place-labels",
          type: "symbol",
          source: "openmaptiles",
          "source-layer": "place",
          filter: ["in", "class", "city", "town"],
          layout: {
            "text-field": ["coalesce", ["get", "name:en"], ["get", "name"]],
            "text-font": ["Noto Sans Bold"],
            "text-size": ["interpolate", ["linear"], ["zoom"], 4, 9, 11, 13],
          },
          paint: { "text-color": c.place, "text-halo-color": c.placeHalo, "text-halo-width": 1.6 },
        },
      ],
    };
  }

  function buildSatelliteStyle() {
    return {
      version: 8,
      name: "Atlas Satellite 3D",
      glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
      sources: {
        esri: {
          type: "raster",
          tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"],
          tileSize: 256,
          attribution: "Tiles &copy; Esri",
        },
        openmaptiles: { type: "vector", url: "https://tiles.openfreemap.org/planet" },
        "terrain-dem": TERRAIN_SOURCE,
      },
      layers: [
        { id: "esri-satellite", type: "raster", source: "esri" },
        {
          id: "building-3d",
          type: "fill-extrusion",
          source: "openmaptiles",
          "source-layer": "building",
          minzoom: 13.5,
          filter: ["!", ["has", "hide_3d"]],
          paint: {
            "fill-extrusion-color": "#d8c39b",
            "fill-extrusion-height": ["coalesce", ["get", "render_height"], 10],
            "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
            "fill-extrusion-opacity": 0.45,
          },
        },
        {
          id: "place-labels",
          type: "symbol",
          source: "openmaptiles",
          "source-layer": "place",
          filter: ["in", "class", "city", "town"],
          layout: {
            "text-field": ["coalesce", ["get", "name:en"], ["get", "name"]],
            "text-font": ["Noto Sans Bold"],
            "text-size": 11,
          },
          paint: { "text-color": "#ffffff", "text-halo-color": "#0b1116", "text-halo-width": 1.7 },
        },
      ],
    };
  }

  /* ---------------- ROUND MAP (Antarctica, see polar.js) ---------------- */

  // While it is on, the map holds positions from PolarMap.project(). So every position of a place has to go
  // through onMap() on its way to the map.
  const ROUND_SLUG = "antarctica";
  const ROUND_ZOOM = { min: 1, max: 8, place: 4.5, site: 6.5, tour: 5 };
  let roundMap = false;

  const hasRoundMap = () => state.atlas === "world" && state.region?.slug === ROUND_SLUG;

  function onMap({ lng, lat }) {
    return roundMap ? PolarMap.project([lng, lat]) : [lng, Math.max(-85, lat)]; // the flat map ends there
  }

  // The flat map repeats sideways. Use the copy nearest the centre, so views across the date line work
  function nearestCopy([lng, lat], centerLng) {
    return roundMap ? [lng, lat] : [lng + 360 * Math.round((centerLng - lng) / 360), lat];
  }

  function applyMapShape() {
    appShell.classList.toggle("round-map", roundMap);
    northLabelEl.textContent = roundMap ? "0°" : "N"; // every way out from the Pole is north
    if (!mlMap) return;
    mlMap.setRenderWorldCopies(!roundMap);
    mlMap.setMinZoom(roundMap ? ROUND_ZOOM.min : null);
    mlMap.setMaxZoom(roundMap ? ROUND_ZOOM.max : null);
  }

  // The same camera means another place on the other map, so the caller has to move it, and to draw the pins again
  function setRoundMap(on) {
    if (roundMap === on) return false;
    if (state.orbiting) setOrbiting(false);
    mlMap?.stop();
    roundMap = on;
    [...photoPins.keys()].forEach(removePhotoPin);
    updatePickRing(null);
    applyMapShape();
    reloadMapStyle();
    return true;
  }

  // The whole circle, in the part of the map that the bottom dock leaves free
  function roundCamera() {
    const { clientWidth: w, clientHeight: h } = document.getElementById("map");
    const top = MOBILE_QUERY.matches ? 100 : 50;
    const free = h - bottomDockEl.offsetHeight - top;
    const across = 2 * PolarMap.metresFromPole(PolarMap.EDGE + 2); // with room for the names around it
    const worldPx = (Math.max(200, Math.min(w - 16, free)) * 2 * PolarMap.HALF_WIDTH_M) / across;
    const down = h / 2 - (top + free / 2); // pixels from the Pole to the centre of the map
    return {
      center: PolarMap.place(0, (-down * 2 * PolarMap.HALF_WIDTH_M) / worldPx),
      zoom: Math.max(ROUND_ZOOM.min, Math.log2(worldPx / 512)),
      pitch: 0,
      bearing: 0,
    };
  }

  // The circle starts flat, also for visitors who like 3D: until they tilt it, it behaves like the 2D view
  const isTilted = () => state.is3D && !(roundMap && (!mlMap || mlMap.getPitch() <= 15));

  /* ---------------- GLOBE (3D view, zoomed out) ---------------- */

  const FLAT_PROJECTION = { type: "mercator" };
  const GLOBE_PROJECTION = { type: "globe" }; // MapLibre turns it into the flat map by itself between zoom 10 and 12
  const GLOBE_MIN_ZOOM = 0.5; // beyond this it would shrink to a dot
  const GLOBE_SPIN_ZOOM = 5; // further out, dragging spins the globe instead of tilting the view

  // A thin glow around the globe. Up close, where the map is flat, the sky keeps the plain colour it always had
  function globeSky() {
    const plain = getComputedStyle(document.documentElement).getPropertyValue("--map-bg").trim();
    return {
      "sky-color": plain, "horizon-color": plain, "fog-color": plain, "fog-ground-blend": 1,
      "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 0, 1, 4, 1, 7, 0],
    };
  }

  const showsGlobe = () => state.is3D && !roundMap && !quizRunning(); // a quiz is always flat
  const spinsGlobe = () => showsGlobe() && Boolean(mlMap) && mlMap.getZoom() < GLOBE_SPIN_ZOOM;

  // Runs after every change of the 3D setting and of the style, which starts out flat
  function applyGlobe() {
    const on = showsGlobe();
    appShell.classList.toggle("globe-map", on);
    if (!mlMap || !state.styleReady) return;
    if ((mlMap.getProjection()?.type === "globe") !== on) {
      mlMap.setProjection(on ? GLOBE_PROJECTION : FLAT_PROJECTION);
      mlMap.setSky(on ? globeSky() : undefined);
      mlMap.setMinZoom(on ? GLOBE_MIN_ZOOM : null); // the flat map stops by itself when it fills the window
    }
    applyTerrain();
    hidePinsBehindGlobe();
  }

  // The far side of the globe has positions on the screen too
  const isBehindGlobe = (at) => showsGlobe() && mlMap.transform.isLocationOccluded(maplibregl.LngLat.convert(at));

  function hidePinsBehindGlobe() {
    [...mlMarkers.values(), ...[...photoPins.values()].filter((pin) => pin.marker).map((pin) => pin.marker), ...(pickRing ? [pickRing.marker] : [])].forEach((marker) =>
      marker.getElement().classList.toggle("behind-globe", isBehindGlobe(marker.getLngLat()))
    );
  }

  // The tilt decides between 2D and 3D, except on the globe, which is also 3D seen from straight above, and in Play history, which always looks straight down
  function readTilt() {
    if (!spinsGlobe() && !historyRun) state.is3D = mlMap.getPitch() > 15;
    update3DButton();
  }

  // The whole globe, clear of the buttons above and the dock below
  function globeCamera({ center }) {
    const { clientWidth: w, clientHeight: h } = document.getElementById("map");
    const radius = Math.max(120, Math.min(w / 2 - 8, h / 2 - bottomDockEl.offsetHeight - 12, h / 2 - 56));
    // Zoom is the scale at the centre of the view, and the flat map draws everything larger away from the equator
    const zoom = Math.log2((2 * Math.PI * radius * Math.cos((center[1] * Math.PI) / 180)) / 512);
    return { center, zoom, pitch: 0, bearing: 0 };
  }

  const regionCamera = (region) =>
    hasRoundMap() ? roundCamera() : showsGlobe() && region.slug === "all-world" ? globeCamera(region.camera) : fitCamera(region.camera);

  function showRoundMap() {
    const changed = setRoundMap(true);
    ownCamera = roundCamera();
    // As in a tour: seen from straight above, which does not mean that the visitor chose 2D
    if (changed) mlMap.jumpTo(ownCamera, { tour: true });
    else mlMap.flyTo({ ...ownCamera, duration: 900 }, { tour: true });
    if (!changed) return;
    update3DButton();
    updateTrail();
    renderAll();
  }

  // The window or the bottom dock changed size: keep the whole circle in view, unless the visitor has moved it
  function refitRoundMap() {
    if (!roundMap || !mlMap || !ownCamera || mlMap.isMoving() || movedCamera()) return;
    ownCamera = roundCamera();
    mlMap.jumpTo(ownCamera, { tour: true });
  }

  function buildRoundStyle(theme) {
    const c = BASE_PALETTES[theme];
    const continent = state.bordersByAtlas.get("world")?.features.find((f) => f.properties.slug === ROUND_SLUG);
    const lines = ["==", ["geometry-type"], "LineString"];
    return {
      version: 8,
      name: `Atlas ${theme} round`,
      glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
      sources: {
        "round-sea": { type: "geojson", data: PolarMap.disc() },
        "round-land": { type: "geojson", data: continent ? PolarMap.outline(continent) : NO_FEATURES, tolerance: 0.2 },
        "round-grid": { type: "geojson", data: PolarMap.grid() },
      },
      layers: [
        { id: "background", type: "background", paint: { "background-color": c.background } },
        { id: "round-sea", type: "fill", source: "round-sea", paint: { "fill-color": c.water } },
        { id: "round-land", type: "fill", source: "round-land", paint: { "fill-color": c.ice } },
        { id: "round-grid", type: "line", source: "round-grid", filter: lines, paint: { "line-color": c.place, "line-width": 0.8, "line-opacity": 0.35 } },
        { id: "round-edge", type: "line", source: "round-sea", paint: { "line-color": c.place, "line-width": 1.5, "line-opacity": 0.6 } },
        { id: "round-coast", type: "line", source: "round-land", layout: { "line-join": "round" }, paint: { "line-color": getBorderPalette().activeDash, "line-width": ["interpolate", ["linear"], ["zoom"], 2, 1.1, 7, 2] } },
        {
          id: "round-names",
          type: "symbol",
          source: "round-grid",
          filter: ["==", ["geometry-type"], "Point"],
          layout: { "text-field": ["get", "name"], "text-font": ["Noto Sans Bold"], "text-size": 11 },
          paint: { "text-color": c.place, "text-halo-color": c.placeHalo, "text-halo-width": 1.4 },
        },
      ],
    };
  }

  // The round map has a style of its own, which follows the theme like the plain basemap
  const shownStyle = () => (roundMap ? "dark" : state.mapStyle);

  function getStyleConfig(style) {
    if (roundMap) return buildRoundStyle(state.theme);
    if (style === "road") return "https://tiles.openfreemap.org/styles/liberty";
    if (style === "satellite") return buildSatelliteStyle();
    return buildBaseStyle(state.theme);
  }

  // "dark" is the stored key of the plain basemap, which follows the app theme
  function isLightBasemap() {
    return shownStyle() === "road" || (shownStyle() === "dark" && state.theme === "light");
  }

  function getBorderPalette() {
    if (isLightBasemap()) {
      return {
        activeDash: "#be123c",
        activeCasing: "#ffffff",
        otherLine: "#1e293b",
        otherOpacity: 0.62,
        fillActive: "#be123c",
        labelColor: "#0f172a",
        labelActiveColor: "#9f1239",
        labelHalo: "#ffffff",
      };
    }
    if (shownStyle() === "satellite") {
      return {
        activeDash: "#fde047",
        activeCasing: "#090e14",
        otherLine: "#e2e8f0",
        otherOpacity: 0.52,
        fillActive: "#fde047",
        labelColor: "#ffffff",
        labelActiveColor: "#fde047",
        labelHalo: "#060b10",
      };
    }
    return {
      activeDash: "#fbbf24",
      activeCasing: "#060b10",
      otherLine: "#94a3b8",
      otherOpacity: 0.48,
      fillActive: "#fbbf24",
      labelColor: "#e2e8f0",
      labelActiveColor: "#fbbf24",
      labelHalo: "#060b10",
    };
  }

  // Flags at the names of countries. The map asks for the ones it is about to draw: each gets an empty picture
  // at once, all of one size, and the flag is drawn into it when it has arrived
  const FLAG_IMAGE = "flag:";
  const FLAG_SIZE = { width: 96, height: 66 };
  const FLAGS_AT_ONCE = 6;
  const flagPictures = new Map(); // slug -> ImageData, kept for when the style of the map changes
  const flagQueue = new Set();
  let flagsLoading = 0;

  function addFlag({ id }) {
    if (!id.startsWith(FLAG_IMAGE) || mlMap.hasImage(id)) return;
    const slug = id.slice(FLAG_IMAGE.length);
    const ready = flagPictures.get(slug);
    mlMap.addImage(id, ready || new ImageData(FLAG_SIZE.width, FLAG_SIZE.height), { pixelRatio: 3 });
    if (ready) return;
    flagQueue.add(slug);
    while (flagsLoading < FLAGS_AT_ONCE && flagQueue.size) loadNextFlags();
  }

  async function loadNextFlags() {
    flagsLoading++;
    for (const slug of flagQueue) {
      flagQueue.delete(slug);
      try {
        const flag = (await loadCountries())?.[slug]?.flag;
        if (!flag) continue;
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.src = PhotoAddress.expand(flag).replace("/330px-", "/120px-");
        await img.decode();
        flagPictures.set(slug, drawFlag(img));
        if (mlMap.hasImage(FLAG_IMAGE + slug)) mlMap.updateImage(FLAG_IMAGE + slug, flagPictures.get(slug));
      } catch (e) {
        console.warn("Flag not loaded:", slug, e);
      }
    }
    flagsLoading--;
  }

  function drawFlag(img) {
    const { width, height } = FLAG_SIZE;
    const ctx = Object.assign(document.createElement("canvas"), FLAG_SIZE).getContext("2d");
    const scale = Math.min((width - 4) / img.naturalWidth, (height - 8) / img.naturalHeight);
    const w = Math.round(img.naturalWidth * scale), h = Math.round(img.naturalHeight * scale);
    const x = Math.round((width - w) / 2), y = height - 6 - h; // just above the name
    ctx.drawImage(img, x, y, w, h);
    if (w > h) {
      ctx.strokeStyle = "rgba(9, 16, 21, 0.55)"; // so that white flags stand out on a light map
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, w, h);
    }
    return ctx.getImageData(0, 0, width, height);
  }

  // How far a point is inside a ring of [x, y], or below zero how far outside
  function depthInRing([px, py], ring) {
    let inside = false;
    let nearest = Infinity;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, ay] = ring[i], [bx, by] = ring[j];
      if (ay > py !== by > py && px < ((bx - ax) * (py - ay)) / (by - ay) + ax) inside = !inside;
      const dx = bx - ax, dy = by - ay;
      const along = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
      nearest = Math.min(nearest, (px - ax - along * dx) ** 2 + (py - ay - along * dy) ** 2);
    }
    return Math.sqrt(nearest) * (inside ? 1 : -1);
  }

  // The point deepest inside, found by looking closer and closer around the best ones of a grid
  function deepestPoint(ring) {
    const xs = ring.map(([x]) => x), ys = ring.map(([, y]) => y);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const GRID = 14;
    let half = Math.max(x1 - x0, y1 - y0) / GRID / 2;
    const at = (x, y) => ({ x, y, depth: depthInRing([x, y], ring) });
    let best = [];
    for (let x = x0 + half; x < x1; x += 2 * half) for (let y = y0 + half; y < y1; y += 2 * half) best.push(at(x, y));
    for (let step = 0; step < 5; step++) {
      best = best.sort((a, b) => b.depth - a.depth).slice(0, 4);
      half /= 2;
      best = best.flatMap((spot) => [spot, ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([dx, dy]) => at(spot.x + dx * half, spot.y + dy * half))]);
    }
    const { x, y } = best.reduce((a, b) => (b.depth > a.depth ? b : a));
    return [x, y];
  }

  // Of a country that bends around its neighbour, such as Norway, the centre is outside or at the edge. The name then goes
  // where there is most room
  const LABEL_DEPTH = 0.03; // as a share of the square root of the area

  function labelSpot(center, ring) {
    const flat = ([lng, lat]) => {
      const { x, y } = maplibregl.MercatorCoordinate.fromLngLat([lng, Math.max(-85, Math.min(85, lat))]);
      return [x, y];
    };
    const step = Math.ceil(ring.length / 600); // precise enough, and quick
    const points = ring.filter((_, i) => i % step === 0 || i === ring.length - 1).map(flat);
    let twiceArea = 0;
    points.forEach(([x, y], i) => i && (twiceArea += points[i - 1][0] * y - x * points[i - 1][1]));
    if (depthInRing(flat(center), points) >= LABEL_DEPTH * Math.sqrt(Math.abs(twiceArea) / 2)) return center;
    const [x, y] = deepestPoint(points);
    const { lng, lat } = new maplibregl.MercatorCoordinate(x, y).toLngLat();
    return [lng + 360 * Math.round((center[0] - lng) / 360), lat];
  }

  function computeRegionLabelGeoJson(bordersFc) {
    const ringArea = (ring) => {
      let a = 0;
      for (let i = 0; i < ring.length - 1; i++) {
        a += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
      }
      return Math.abs(a) * 0.5;
    };
    const features = (bordersFc.features || []).map((f) => {
      const geom = f.geometry;
      const polys = geom.type === "Polygon" ? [geom.coordinates] : geom.coordinates;
      let bestRing = polys[0][0];
      let bestArea = -1;
      for (const p of polys) {
        const a = ringArea(p[0]);
        if (a > bestArea) {
          bestArea = a;
          bestRing = p[0];
        }
      }
      // Centre of the area: an average of the points would lean towards jagged coasts
      const [x0, y0] = bestRing[0];
      let sx = 0, sy = 0, twiceArea = 0;
      for (let i = 0; i < bestRing.length - 1; i++) {
        const ax = bestRing[i][0] - x0, ay = bestRing[i][1] - y0;
        const bx = bestRing[i + 1][0] - x0, by = bestRing[i + 1][1] - y0;
        const cross = ax * by - bx * ay;
        sx += (ax + bx) * cross;
        sy += (ay + by) * cross;
        twiceArea += cross;
      }
      const center = twiceArea ? [x0 + sx / (3 * twiceArea), y0 + sy / (3 * twiceArea)] : [x0, y0];
      return {
        type: "Feature",
        geometry: { type: "Point", coordinates: labelSpot(center, bestRing) },
        properties: {
          slug: f.properties.slug,
          name: f.properties.name,
          nation: f.properties.nation || "",
          area: bestArea,
        },
      };
    });
    return { type: "FeatureCollection", features };
  }

  // Terrain takes a third of the time of every frame. Further out mountains are too low to see, and straight
  // down they have no height, so it is only on when it shows. The gap between the zooms stops it flickering.
  const TERRAIN_ON_ZOOM = 6;
  const TERRAIN_OFF_ZOOM = 5.5;

  function applyTerrain() {
    // style.load runs this again, once it has added the heights
    if (!mlMap || !state.styleReady || !mlMap.getSource("terrain-dem")) return;
    const on = Boolean(mlMap.getTerrain());
    const shows = state.is3D && mlMap.getZoom() >= (on ? TERRAIN_OFF_ZOOM : TERRAIN_ON_ZOOM);
    const wanted = state.terrainOn && state.atlas !== "vegas" && !roundMap && shows;
    if (wanted !== on) mlMap.setTerrain(wanted ? { source: "terrain-dem", exaggeration: 1.35 } : null);
  }

  // Sending the borders to the map again takes a while, so skip it when nothing changed
  const sentToSource = new WeakMap();

  function setSourceData(id, data) {
    const source = mlMap.getSource(id);
    if (!source) mlMap.addSource(id, { type: "geojson", data });
    else if (sentToSource.get(source) !== data) source.setData(data);
    sentToSource.set(mlMap.getSource(id), data);
  }

  const NO_FEATURES = { type: "FeatureCollection", features: [] };

  function sendBordersToMap() {
    // As an address, so that the map's own worker reads the file; handing over ten megabytes freezes the page
    const borders = !roundMap && state.atlas !== "vegas" && state.bordersByAtlas.has(state.atlas);
    setSourceData("atlas-borders", borders ? new URL(bordersUrl(state.atlas), location.href).href : NO_FEATURES);
    setSourceData("atlas-region-labels", (!roundMap && state.regionLabelsByAtlas.get(state.atlas)) || NO_FEATURES);
  }

  function ensureOverlaysOnMap() {
    if (!mlMap) return;
    if (!mlMap.getSource("terrain-dem")) {
      mlMap.addSource("terrain-dem", TERRAIN_SOURCE);
    }
    if (shownStyle() === "road" && !mlMap.getLayer("hillshade-topo")) {
      const firstSym = mlMap.getStyle().layers.find((l) => l.type === "symbol");
      mlMap.addLayer(
        {
          id: "hillshade-topo",
          type: "hillshade",
          source: "terrain-dem",
          minzoom: 4,
          paint: { "hillshade-exaggeration": 0.4, "hillshade-shadow-color": "#475569" },
        },
        firstSym ? firstSym.id : undefined
      );
    }
    if (mlMap.getLayer("building-3d") && state.mapStyle === "road") {
      mlMap.setLayerZoomRange("building-3d", 12.5, 24);
    }

    applyTerrain();

    // Borders + Region Labels
    const emptyFc = { type: "FeatureCollection", features: [] };
    sendBordersToMap();

    const pal = getBorderPalette();
    if (!mlMap.getLayer("atlas-borders-fill")) {
      mlMap.addLayer({
        id: "atlas-borders-fill",
        type: "fill",
        source: "atlas-borders",
        paint: { "fill-color": pal.fillActive, "fill-opacity": 0.01 },
      });
    }
    if (!mlMap.getLayer("atlas-borders-others")) {
      mlMap.addLayer({
        id: "atlas-borders-others",
        type: "line",
        source: "atlas-borders",
        layout: { "line-cap": "butt", "line-join": "round" },
        paint: {
          "line-color": pal.otherLine,
          "line-width": 1.5,
          "line-opacity": pal.otherOpacity,
          "line-dasharray": [4, 3],
        },
      });
    }
    if (!mlMap.getLayer("atlas-border-casing")) {
      mlMap.addLayer({
        id: "atlas-border-casing",
        type: "line",
        source: "atlas-borders",
        layout: { "line-cap": "butt", "line-join": "round" },
        paint: { "line-color": pal.activeCasing, "line-width": 5.5, "line-opacity": 0.75 },
      });
    }
    if (!mlMap.getLayer("atlas-border-dashed")) {
      mlMap.addLayer({
        id: "atlas-border-dashed",
        type: "line",
        source: "atlas-borders",
        layout: { "line-cap": "butt", "line-join": "round" },
        paint: {
          "line-color": pal.activeDash,
          "line-width": 3.2,
          "line-opacity": 1.0,
          "line-dasharray": [4.5, 2.8],
        },
      });
    }

    // Vegas Strip centerline
    if (!mlMap.getSource("vegas-strip-line")) {
      mlMap.addSource("vegas-strip-line", {
        type: "geojson",
        data: { type: "Feature", geometry: { type: "LineString", coordinates: VEGAS_STRIP_LINE } },
      });
    }
    if (!mlMap.getLayer("vegas-strip-core")) {
      mlMap.addLayer({
        id: "vegas-strip-core",
        type: "line",
        source: "vegas-strip-line",
        layout: { visibility: state.atlas === "vegas" ? "visible" : "none" },
        paint: { "line-color": "#f5c451", "line-width": 3.5, "line-opacity": 0.85, "line-dasharray": [2.5, 1.5] },
      });
    }

    // GPU Landmark Points & Labels
    if (!mlMap.getSource("atlas-gpu")) {
      mlMap.addSource("atlas-gpu", { type: "geojson", data: emptyFc });
    }
    // The names wait for their font, so they have their own source: that way the points show at once
    if (!mlMap.getSource("atlas-gpu-names")) {
      mlMap.addSource("atlas-gpu-names", { type: "geojson", data: emptyFc });
    }
    if (!mlMap.getLayer("atlas-gpu-points")) {
      mlMap.addLayer({
        id: "atlas-gpu-points",
        type: "circle",
        source: "atlas-gpu",
        paint: { "circle-color": ["get", "color"], ...selectionLook().points },
      });
    }
    addFavoriteHearts();
    const lightLabels = shownStyle() === "dark" && state.theme === "light";
    if (!mlMap.getLayer("atlas-gpu-labels")) {
      mlMap.addLayer({
        id: "atlas-gpu-labels",
        type: "symbol",
        source: "atlas-gpu-names",
        filter: nameFilter([...photoPins.keys()].sort()),
        layout: {
          visibility: state.showLabels ? "visible" : "none",
          "text-field": ["get", "name"],
          "text-font": ["Noto Sans Bold"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 3, 9.5, 8, 11.5, 13, 12.5],
          "text-variable-anchor": ["bottom", "top", "right", "left", "top-right", "bottom-right", "top-left", "bottom-left"],
          "text-radial-offset": 1.05,
          "text-justify": "auto",
          "text-optional": true,
          "text-padding": 4,
          "symbol-sort-key": selectionLook().nameOrder,
        },
        paint: {
          "text-color": selectionLook().nameColor,
          "text-halo-color": lightLabels ? "#ffffff" : "#091015",
          "text-halo-width": 1.6,
        },
      });
    }

    // Region Names ALWAYS layered cleanly ON TOP of dots!
    if (!mlMap.getLayer("atlas-region-names")) {
      mlMap.addLayer({
        id: "atlas-region-names",
        type: "symbol",
        source: "atlas-region-labels",
        layout: {
          visibility: "none", // updateBordersAndOverlays decides
          "text-field": ["get", "name"],
          "text-font": ["Noto Sans Bold"],
          "text-transform": "uppercase",
          "text-letter-spacing": 0.08,
          "text-max-width": 9,
          "text-size": ["interpolate", ["linear"], ["zoom"], 2, 10, 5, 13, 8, 17, 11, 22],
          "text-padding": 5,
          "symbol-sort-key": ["-", 0, ["get", "area"]],
          "icon-size": ["interpolate", ["linear"], ["zoom"], 2, 0.7, 5, 1, 8, 1.3],
          "icon-anchor": "bottom",
          "icon-optional": true,
          "icon-padding": 0,
        },
        paint: {
          "text-color": pal.labelColor,
          "text-halo-color": pal.labelHalo,
          "text-halo-width": 2.4,
          "text-halo-blur": 0.4,
          "text-opacity": 0.94,
        },
      });
    } else {
      mlMap.moveLayer("atlas-region-names");
    }

    // See keepNamesOffPhotos. Above the names that must keep clear, but below those of countries and regions,
    // which always stay
    if (!mlMap.getSource("photo-space")) mlMap.addSource("photo-space", { type: "geojson", data: NO_FEATURES });
    if (!mlMap.getLayer("atlas-photo-space")) {
      mlMap.addLayer(
        {
          id: "atlas-photo-space",
          type: "symbol",
          source: "photo-space",
          layout: {
            "icon-image": ["get", "image"],
            "icon-offset": ["array", "number", 2, ["get", "offset"]],
            "icon-allow-overlap": true,
            "icon-padding": 1,
          },
        },
        "atlas-region-names"
      );
    }
    keepNamesOffPhotos();

    updateBordersAndOverlays();
  }

  function updateBordersAndOverlays() {
    if (!mlMap || !state.styleReady) return;
    if (mlMap.getLayer("vegas-strip-core")) {
      mlMap.setLayoutProperty("vegas-strip-core", "visibility", state.atlas === "vegas" ? "visible" : "none");
    }

    sendBordersToMap();

    const isVegas = state.atlas === "vegas";
    const isOverview = Boolean(state.region && state.region.isOverview);
    const groupFilter = state.region ? state.region.groupFilter : null;
    const activeSlug = state.region ? state.region.slug : "";
    const inShow = Boolean(historyRun); // Play history always has borders and names, faint ones around the chosen region
    const vis = !isVegas && (state.showBorders || quizRunning() || inShow) ? "visible" : "none";
    const pal = getBorderPalette();

    const activeExpr = isOverview
      ? groupFilter
        ? ["==", ["get", "nation"], groupFilter]
        : ["!=", ["get", "slug"], ""]
      : ["==", ["get", "slug"], activeSlug];
    const otherExpr = isOverview
      ? groupFilter
        ? ["!=", ["get", "nation"], groupFilter]
        : ["==", ["get", "slug"], "__none__"]
      : ["!=", ["get", "slug"], activeSlug];

    if (mlMap.getLayer("atlas-borders-fill")) {
      mlMap.setLayoutProperty("atlas-borders-fill", "visibility", isVegas ? "none" : "visible");
      mlMap.setPaintProperty("atlas-borders-fill", "fill-color", ["case", activeExpr, pal.fillActive, "#38bdf8"]);
      mlMap.setPaintProperty("atlas-borders-fill", "fill-opacity", [
        "case",
        activeExpr,
        inShow && !isOverview ? 0.16 : state.showBorders ? (isOverview ? 0.02 : 0.06) : 0.001,
        state.showBorders ? 0.008 : 0.001,
      ]);
    }
    if (mlMap.getLayer("atlas-borders-others")) {
      mlMap.setLayoutProperty("atlas-borders-others", "visibility", vis);
      mlMap.setFilter("atlas-borders-others", otherExpr);
      mlMap.setPaintProperty("atlas-borders-others", "line-color", pal.otherLine);
      mlMap.setPaintProperty("atlas-borders-others", "line-opacity", pal.otherOpacity);
    }
    if (mlMap.getLayer("round-coast")) mlMap.setLayoutProperty("round-coast", "visibility", vis);
    if (mlMap.getLayer("atlas-border-casing")) {
      mlMap.setLayoutProperty("atlas-border-casing", "visibility", vis);
      mlMap.setFilter("atlas-border-casing", activeExpr);
      mlMap.setPaintProperty("atlas-border-casing", "line-color", pal.activeCasing);
      mlMap.setPaintProperty("atlas-border-casing", "line-width", isOverview ? 3.5 : 5.6);
      mlMap.setPaintProperty("atlas-border-casing", "line-opacity", !isOverview ? 0.8 : inShow ? 0.15 : 0.55);
    }
    if (mlMap.getLayer("atlas-border-dashed")) {
      mlMap.setLayoutProperty("atlas-border-dashed", "visibility", vis);
      mlMap.setFilter("atlas-border-dashed", activeExpr);
      mlMap.setPaintProperty("atlas-border-dashed", "line-color", inShow && activeSlug === "all-world" ? pal.otherLine : pal.activeDash); // gold is for the dots
      mlMap.setPaintProperty("atlas-border-dashed", "line-width", !isOverview ? 3.3 : inShow ? 1.1 : 2.0);
      mlMap.setPaintProperty("atlas-border-dashed", "line-opacity", !isOverview ? 1.0 : inShow ? 0.4 : 0.9);
    }
    if (mlMap.getLayer("atlas-region-names")) {
      const names = Boolean(state[namesSetting()] || inShow);
      const flags = state.countryFlags && state.atlas === "world" && !inShow;
      const look = {
        visibility: !isVegas && (names || flags) && !quizRunning() ? "visible" : "none",
        "text-field": names ? ["get", "name"] : "",
        "text-anchor": flags ? "top" : "center",
        "icon-image": flags ? ["concat", FLAG_IMAGE, ["get", "slug"]] : "",
      };
      Object.entries(look).forEach(([key, value]) => mlMap.setLayoutProperty("atlas-region-names", key, value));
      mlMap.setPaintProperty("atlas-region-names", "text-color", inShow && isOverview ? pal.labelColor : ["case", activeExpr, pal.labelActiveColor, pal.labelColor]);
      mlMap.setPaintProperty("atlas-region-names", "text-opacity", !inShow ? 0.94 : isOverview ? 0.65 : ["case", activeExpr, 1, 0.6]);
      mlMap.setPaintProperty("atlas-region-names", "text-halo-color", pal.labelHalo);
    }
    syncFavoriteHearts();
    if (historyRun) hideLayersForHistory();
    showDisputedAreas();
  }

  /* ---------------- MAP INIT & 3D/2D CONTROLS ---------------- */

  // Region cameras are authored for a desktop-width map; zoom out to fit narrower ones
  function fitCamera(camera) {
    const width = document.getElementById("map").clientWidth || window.innerWidth;
    if (width >= 800) return camera;
    return { ...camera, zoom: Math.max(0.6, camera.zoom + Math.log2(width / 800)) };
  }

  function pointInRing([x, y], ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  /* ---------------- DISPUTED AREAS ---------------- */

  // static/disputed.json has areas that two countries claim. Each place there belongs to one country, by the position of the
  // United Nations and most countries, but the other country shows it as well, and the map marks the area
  let disputedAreas = null;
  const disputedFile = fetchJson(DISPUTED_URL)
    .then((file) => (disputedAreas = file))
    .catch((e) => console.warn("Disputed areas not loaded:", e));

  const disputedAreaOf = ({ lng, lat }) => (state.atlas !== "vegas" && disputedAreas ? findFeatureAt(disputedAreas, { lng, lat }) : null);

  // A country with the places of the areas that it claims
  async function withDisputedPlaces(data) {
    await disputedFile;
    const areas = state.atlas === "world" && disputedAreas ? disputedAreas.features.filter((area) => area.properties.also.includes(data.slug)) : [];
    if (!areas.length || data.withDisputed) return data;
    areas.forEach((area) => loadStoredPhotos("world", area.properties.home));
    const homes = await Promise.all(areas.map((area) => fetchJson(regionUrl("world", area.properties.home)).catch(() => null)));
    const more = areas.flatMap((area, i) => (homes[i]?.landmarks || []).filter((item) => findFeatureAt({ features: [area] }, item)));
    const landmarks = [...data.landmarks, ...more].sort((a, b) => a.built - b.built);
    return { ...data, landmarks, withDisputed: true };
  }

  function showDisputedAreas() {
    if (!disputedAreas) {
      disputedFile.then(() => disputedAreas && mlMap && state.styleReady && showDisputedAreas());
      return;
    }
    const wanted = state.atlas !== "vegas" && !roundMap && !quizRunning() && (state.showBorders || Boolean(historyRun));
    if (!mlMap.getSource("disputed")) {
      const line = isLightBasemap() ? [30, 41, 59] : [226, 232, 240];
      const size = 12;
      const stripes = new Uint8Array(size * size * 4);
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) if ((x + y) % size < 2) stripes.set([...line, 150], (y * size + x) * 4);
      if (mlMap.hasImage("disputed-stripes")) mlMap.removeImage("disputed-stripes");
      mlMap.addImage("disputed-stripes", { width: size, height: size, data: stripes });
      mlMap.addSource("disputed", { type: "geojson", data: disputedAreas });
      const below = mlMap.getLayer("atlas-border-casing") ? "atlas-border-casing" : undefined;
      mlMap.addLayer({ id: "disputed-fill", type: "fill", source: "disputed", paint: { "fill-pattern": "disputed-stripes", "fill-opacity": 0.55 } }, below);
      mlMap.addLayer(
        {
          id: "disputed-line", type: "line", source: "disputed",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": `rgb(${line})`, "line-width": 2.2, "line-opacity": 0.8, "line-dasharray": [0.1, 2.2] },
        },
        below
      );
      mlMap.addLayer({
        id: "disputed-name", type: "symbol", source: "disputed", minzoom: 5,
        layout: { "text-field": ["concat", ["get", "name"], "\n(disputed)"], "text-font": ["Noto Sans Bold"], "text-size": 12, "text-max-width": 12, "text-padding": 4 },
        paint: { "text-color": `rgb(${line})`, "text-halo-color": isLightBasemap() ? "#ffffff" : "#060b10", "text-halo-width": 2 },
      });
    }
    ["disputed-fill", "disputed-line", "disputed-name"].forEach((id) => mlMap.setLayoutProperty(id, "visibility", wanted ? "visible" : "none"));
  }

  function findFeatureAt(featureCollection, lngLat) {
    const pt = [lngLat.lng, lngLat.lat];
    return (featureCollection.features || []).find((f) => {
      const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
      return polys.some(([outer, ...holes]) => pointInRing(pt, outer) && !holes.some((h) => pointInRing(pt, h)));
    });
  }

  // Clicked outside every region of a country's own atlas: is it another country?
  async function findForeignCountry(lngLat) {
    const home = HOME_COUNTRY[state.atlas];
    if (!home) return null;
    await ensureAtlasBordersLoaded("world", true);
    const borders = state.bordersByAtlas.get("world");
    const hit = borders && findFeatureAt(borders, lngLat.wrap());
    return hit && hit.properties.slug !== home ? hit.properties.slug : null;
  }

  function initMap(camera, moveCamera = true, otherMap = false) {
    if (mlMap) {
      if (otherMap || (roundMap && moveCamera)) {
        const pitch = state.is3D ? camera.pitch ?? 44 : 0;
        const options = { center: camera.center, zoom: camera.zoom, pitch, bearing: 0 };
        if (otherMap) mlMap.jumpTo(options, { tour: roundMap }); // no way to fly from one to the other
        else mlMap.flyTo({ ...options, duration: 850 }, { tour: true });
        update3DButton();
      } else if (moveCamera) {
        mlMap.flyTo({
          center: camera.center,
          zoom: camera.zoom,
          pitch: state.is3D ? (typeof camera.pitch === "number" ? camera.pitch : mlMap.getPitch()) : 0,
          bearing: state.is3D ? mlMap.getBearing() : 0,
          duration: 850,
        });
      }
      return;
    }

    // One worker is the default, and then places, borders and base map wait for each other
    maplibregl.setWorkerCount(Math.max(1, Math.min(4, Math.floor((navigator.hardwareConcurrency || 2) / 2))));
    mlMap = new maplibregl.Map({
      container: "map",
      style: getStyleConfig(state.mapStyle),
      transformRequest: (url) => ({ url: url.replace(FAULTY_MAP, SOUND_MAP) }),
      center: camera.center,
      zoom: camera.zoom,
      pitch: state.is3D ? (typeof camera.pitch === "number" ? camera.pitch : 44) : 0,
      bearing: state.is3D && typeof camera.bearing === "number" ? camera.bearing : 0,
      maxPitch: 75,
      antialias: true,
      dragPan: false, // mouse drags use setupCustomMouseControls; touch turns this on below
      dragRotate: false,
      boxZoom: false,
      keyboard: false, // see setupKeyboard
      renderWorldCopies: !roundMap,
    });
    applyMapShape();
    update3DButton();

    mlMap.addControl(new maplibregl.NavigationControl({ visualizePitch: false, showZoom: true, showCompass: false }), "top-left");

    mlMap.on("styleimagemissing", addFlag);
    mlMap.on("style.load", () => {
      state.styleReady = true;
      applyGlobe();
      ensureOverlaysOnMap();
      loadDetailedBorders();
      quizHiddenLayers = []; // a new style starts with all its names
      if (quizRunning()) applyQuizToMap();
      renderMapMarkers(getMapLandmarks());
      schedulePhotoPins();
      refreshExtras();
    });

    setupCustomMouseControls(mlMap);

    // On phones the open credits cover two lines of map: show them, then fold to the (i) button
    if (MOBILE_QUERY.matches) {
      mlMap.once("idle", () => {
        setTimeout(() => {
          document.querySelector(".maplibregl-ctrl-attrib.maplibregl-compact-show")?.classList.remove("maplibregl-compact-show");
        }, 5000);
      });
    }

    ["touchstart", "wheel"].forEach((evt) => {
      mlMap.on(evt, () => {
        if (state.orbiting) setOrbiting(false);
      });
    });

    mlMap.on("pitchend", (e) => {
      if (roundMap) update3DButton();
      if (e.tour) return; // a tour looks straight down on the country, but stays in 3D
      readTilt();
      savePrefs();
    });
    mlMap.on("zoomend", () => {
      loadDetailedBorders();
      if (quizRunning()) drawQuizAnswer(); // names fit inside more or fewer areas
      if (showsGlobe()) update3DButton(); // dragging does something else further out
    });
    mlMap.on("moveend", (e) => {
      if (keyPanning) return; // one per frame; the last one comes when the glide ends
      if (e.orbit) {
        // Also one per frame: only load the places that turn into view, now and then
        if (performance.now() - orbitRefreshedAt < 1000) return;
        orbitRefreshedAt = performance.now();
        refreshExtras();
        return;
      }
      savePrefs();
      // A resize also ends in moveend, but the user has not moved the map
      if (!mapResizing) viewHeld = Boolean(e.keepView);
      scheduleViewRefresh();
      refreshExtras();
      layoutMarkerLabels();
      schedulePhotoPins(30);
    });
    mlMap.on("rotate", () => {
      updateNorthCompass(mlMap.getBearing());
      scheduleLabelLayout();
    });
    mlMap.on("zoomstart", () => {
      switchCheckedZoom = mlMap.getZoom();
      switchCheckedAt = 0;
    });
    mlMap.on("zoom", applyTerrain);
    mlMap.on("zoom", switchPhotosWhileZooming);
    mlMap.on("move", () => {
      updateNorthCompass(mlMap.getBearing());
      if (showsGlobe()) hidePinsBehindGlobe();
      if (photosAtEdge) drawFrameLines();
      if (historyRun?.framed) drawHistoryLines();
      scheduleLabelLayout();
    });
    mlMap.on("resize", () => {
      mapResizing = true;
      setTimeout(() => {
        mapResizing = false;
        refitRoundMap();
        if (!historyRun?.framed || !historyRun.frame) return;
        frameHistory(historyRun);
        drawHistory(historyRun.at);
      }, 0);
      scheduleLabelLayout();
      schedulePhotoPins();
    });

    // Each click on the map goes one level deeper: a country, all its regions, then one region. The sea goes back up.
    let lastRegionClick = 0;
    mlMap.on("click", async (e) => {
      if (state.wasDragging) return;
      if (quizRunning()) return answerQuestion(e.lngLat.wrap());
      const lmLayers = ["atlas-gpu-points", "atlas-gpu-labels"].filter((id) => mlMap.getLayer(id));
      // Names are drawn on top, and are the easy target where landmarks fill the map
      const hitName = mlMap.getLayer("atlas-region-names") ? await featuresAt(e.point, ["atlas-region-names"]) : [];
      const [heart] = mlMap.getLayer("atlas-favorites") ? await featuresAt(e.point, ["atlas-favorites"]) : [];
      if (heart) return openHeart(heart.properties.key);
      if (state.usingGpuPoints && lmLayers.length && !hitName.length) {
        // Fingers are less precise than a cursor, so search a small box around the tap
        const r = lastPointerType === "touch" ? 11 : 0;
        const area = [[e.point.x - r, e.point.y - r], [e.point.x + r, e.point.y + r]];
        const hitLm = await featuresAt(r ? area : e.point, lmLayers);
        if (hitLm.length && hitLm[0].properties && hitLm[0].properties.id) {
          pickOnMap(hitLm[0].properties.id);
          return;
        }
      }
      if (roundMap) return; // one region, and its sea is no way out
      if (state.atlas !== "vegas" && mlMap.getLayer("atlas-borders-fill")) {
        // The second half of a double-click must not go a level further
        const sinceLast = Date.now() - lastRegionClick;
        lastRegionClick = Date.now();
        if (sinceLast < 400) return;
        const hitRegion = hitName.length ? hitName : await featuresAt(e.point, ["atlas-borders-fill"]);
        if (hitRegion.length) {
          const clickedSlug = hitRegion[0].properties.slug;
          const atlas = state.atlas === "world" && state.region?.slug === clickedSlug && ownAtlas(clickedSlug);
          if (atlas) {
            goTo(atlas, `all-${atlas}`, { focus: true, keepFilters: true });
          } else if (clickedSlug && (!state.region || clickedSlug !== state.region.slug)) {
            loadRegion(clickedSlug, { focus: true });
          }
        } else {
          const seq = navSeq;
          const foreignSlug = await findForeignCountry(e.lngLat);
          if (seq !== navSeq) return;
          if (foreignSlug) {
            goTo("world", foreignSlug, { focus: true, keepFilters: true });
          } else if (state.meta && state.region && state.region.slug !== state.meta.allSlug) {
            // Clicking ocean restores all regions in current atlas without moving camera
            loadRegion(state.meta.allSlug, { keepCamera: true });
          } else if (state.atlas !== "world") {
            goTo("world", "all-world", { keepCamera: true, keepFilters: true });
          }
        }
      }
    });

    mlMap.on("mouseenter", "atlas-favorites", () => (mlMap.getCanvas().style.cursor = "pointer"));
    mlMap.on("mouseleave", "atlas-favorites", () => (mlMap.getCanvas().style.cursor = ""));
    mlMap.on("mouseenter", "atlas-region-names", () => (mlMap.getCanvas().style.cursor = "pointer"));
    mlMap.on("mouseleave", "atlas-region-names", () => (mlMap.getCanvas().style.cursor = ""));

    ["atlas-gpu-points", "atlas-gpu-labels"].forEach((layerId) => {
      mlMap.on("mouseenter", layerId, (e) => {
        mlMap.getCanvas().style.cursor = "pointer";
        if (e.features && e.features.length && e.features[0].properties && e.features[0].properties.id) {
          previewLandmark(e.features[0].properties.id);
        }
      });
      mlMap.on("mousemove", layerId, (e) => {
        if (e.features && e.features.length && e.features[0].properties && e.features[0].properties.id) {
          previewLandmark(e.features[0].properties.id);
        }
      });
      mlMap.on("mouseleave", layerId, () => {
        mlMap.getCanvas().style.cursor = "";
        cancelHoverPreview();
      });
    });

    updateNorthCompass(mlMap.getBearing());
  }

  // Just after the pins were sent to the map again, MapLibre 5 can fail to say what is at a spot. A moment later it can
  async function featuresAt(where, layers) {
    for (let tries = 0; tries < 8; tries++) {
      try {
        return mlMap.queryRenderedFeatures(where, { layers });
      } catch (_) {
        await new Promise((resolve) => setTimeout(resolve, 60));
      }
    }
    return [];
  }

  function setupCustomMouseControls(map) {
    const canvas = map.getCanvas();
    // One-finger pan for touch; the mouse keeps its own orbit/pan handling below.
    // pointerdown fires before touchstart/mousedown, so the switch is in place in time.
    map.getCanvasContainer().addEventListener(
      "pointerdown",
      (e) => {
        lastPointerType = e.pointerType;
        if (e.pointerType === "touch") {
          state.wasDragging = false;
          map.dragPan.enable();
        } else {
          map.dragPan.disable();
        }
      },
      { capture: true }
    );
    const mapEl = document.getElementById("map");
    let dragMode = null;
    let startX = 0, startY = 0, lastX = 0, lastY = 0;

    canvas.addEventListener("contextmenu", (e) => e.preventDefault());

    canvas.addEventListener("mousedown", (e) => {
      if (state.orbiting) setOrbiting(false);
      // preventDefault below would leave the cursor in the search box, and the arrow keys with it
      document.activeElement?.blur();

      if (spinsGlobe() && (e.button === 1 || e.button === 2 || e.shiftKey)) {
        dragMode = "orbit";
        mapEl.classList.add("mode-orbiting");
      } else if (!isTilted() || spinsGlobe()) {
        if (e.button === 0 || e.button === 1 || e.button === 2) {
          dragMode = "pan";
          mapEl.classList.add("mode-panning");
        } else return;
      } else if (e.button === 2 || e.button === 1 || (e.button === 0 && e.shiftKey)) {
        dragMode = "pan";
        mapEl.classList.add("mode-panning");
      } else if (e.button === 0) {
        dragMode = "orbit";
        mapEl.classList.add("mode-orbiting");
      } else return;

      state.wasDragging = false;
      startX = lastX = e.clientX;
      startY = lastY = e.clientY;
      e.preventDefault();
    });

    window.addEventListener("mousemove", (e) => {
      if (!dragMode || !mlMap) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      if (Math.hypot(e.clientX - startX, e.clientY - startY) > 5) state.wasDragging = true;
      lastX = e.clientX;
      lastY = e.clientY;

      if (dragMode === "orbit") {
        const nextBearing = mlMap.getBearing() + dx * 0.35;
        const nextPitch = Math.max(0, Math.min(75, mlMap.getPitch() - dy * 0.28));
        mlMap.jumpTo({ bearing: nextBearing, pitch: nextPitch });
      } else if (dragMode === "pan") {
        mlMap.panBy([-dx, -dy], { animate: false });
      }
    });

    const endDrag = () => {
      if (!dragMode) return;
      const wasOrbit = dragMode === "orbit";
      if (state.wasDragging && !state.hintSeen) {
        // They have worked out dragging, so give the space back for good
        state.hintSeen = true;
        mouseHintEl.classList.add("hidden");
        savePrefs();
      }
      dragMode = null;
      mapEl.classList.remove("mode-orbiting", "mode-panning");
      if (wasOrbit && mlMap) {
        readTilt();
        savePrefs();
      }
    };
    window.addEventListener("mouseup", endDrag);
    window.addEventListener("blur", endDrag);
  }

  /* Hold an arrow key to glide over the map; with Shift it turns and tilts instead. */
  const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  const GLIDE_PX_PER_S = 750;
  const GLIDE_EASE_S = 0.12; // time to get near full speed, and to come to rest
  const arrowsHeld = new Set();
  let keyPanning = false;

  function startGlide() {
    if (keyPanning || !mlMap) return;
    pauseTour();
    if (state.orbiting) setOrbiting(false);
    mlMap.stop();
    keyPanning = true;
    let last = performance.now();
    let vx = 0, vy = 0;
    let turning = false;
    const frame = (now) => {
      const dt = Math.min(0.25, Math.max(0, (now - last) / 1000)); // after a long stall, do not leap
      last = now;
      let tx = 0, ty = 0;
      arrowsHeld.forEach((key) => {
        tx += ARROWS[key][0];
        ty += ARROWS[key][1];
      });
      const length = Math.hypot(tx, ty) || 1;
      const blend = 1 - Math.exp(-dt / GLIDE_EASE_S);
      vx += (tx / length - vx) * blend;
      vy += (ty / length - vy) * blend;
      if (arrowsHeld.size) turning = shiftHeld;
      const done = !arrowsHeld.size && Math.hypot(vx, vy) < 0.02;
      if (done) keyPanning = false; // let the final moveend through
      if (turning) {
        mlMap.jumpTo({
          bearing: mlMap.getBearing() + vx * 90 * dt,
          pitch: Math.max(0, Math.min(75, mlMap.getPitch() - vy * 60 * dt)),
        });
      } else {
        mlMap.panBy([vx * GLIDE_PX_PER_S * dt, vy * GLIDE_PX_PER_S * dt], { animate: false });
      }
      if (!done) {
        requestAnimationFrame(frame);
      } else if (turning) {
        readTilt();
      }
    };
    requestAnimationFrame(frame);
  }

  let shiftHeld = false;

  function zoomByKey(direction) {
    pauseTour();
    if (mlMap) mlMap.easeTo({ zoom: mlMap.getZoom() + direction });
  }

  function setupKeyboard() {
    const typing = (el) => el.closest && el.closest('input:not([type="checkbox"]), select, textarea, [contenteditable="true"]');
    document.addEventListener("keydown", (e) => {
      shiftHeld = e.shiftKey;
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
      if (tourActive && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        e.preventDefault();
        if (!e.repeat) stepTour(e.key === "ArrowLeft" ? -1 : 1);
        return;
      }
      if (tourActive && e.key === " " && !e.target.closest?.("button, summary, a")) {
        e.preventDefault();
        if (!e.repeat) toggleTourPause();
        return;
      }
      if (ARROWS[e.key]) {
        e.preventDefault();
        arrowsHeld.add(e.key);
        startGlide();
        return;
      }
      if (historyRun) {
        if (e.key === " " && !e.target.closest?.("button")) {
          e.preventDefault();
          toggleHistory();
        }
        return;
      }
      if (e.repeat && e.key !== "+" && e.key !== "=" && e.key !== "-") return;
      const actions = {
        "+": () => zoomByKey(1),
        "=": () => zoomByKey(1),
        "-": () => zoomByKey(-1),
        "/": () => {
          if (MOBILE_QUERY.matches) setSidebarOpen(true);
          else if (!state.sidebarOpen && state.panelHidden) setPanelHidden(false);
          searchInput.focus();
        },
        v: () => setViewOnly(!state.viewOnly),
        l: () => setSidebarOpen(!isSidebarShown()),
        b: () => setDockOpen(!state.dockShown),
        n: () => northBtn.click(),
        t: goToday,
        r: surpriseMe, // random. Not S, which many people press to move
      };
      const action = actions[e.key.toLowerCase()];
      if (!action || (quizRunning() && !"+=-".includes(e.key))) return;
      e.preventDefault();
      action();
    });
    document.addEventListener("keyup", (e) => {
      shiftHeld = e.shiftKey;
      arrowsHeld.delete(e.key);
    });
    window.addEventListener("blur", () => arrowsHeld.clear()); // keyup would go to the other window
  }

  function updateNorthCompass(bearing) {
    northNeedle.style.transform = `rotate(${-bearing}deg)`;
    appShell.classList.toggle("north-up", Math.abs(((bearing % 360) + 540) % 360 - 180) < 0.5); // a tablet then shows no compass
    const deg = ((Math.round(bearing) % 360) + 360) % 360;
    northBtn.title = `Compass (${deg}°) — ${roundMap ? "click to turn Greenwich (0°) to the top" : "click to face North"}`;
  }

  function update3DButton() {
    const tilted = isTilted();
    toggle3dBtn.setAttribute("aria-pressed", String(tilted));
    toggle3dBtn.classList.toggle("is-active", tilted);
    appShell.classList.toggle("flat", !tilted); // hides the buttons that only make sense in 3D
    applyGlobe();
    mouseHintEl.textContent = spinsGlobe()
      ? "Globe · Drag or Arrow keys: Spin · Right-drag or Shift+drag: Tilt · Scroll: Zoom"
      : tilted
      ? "3D Mode · Drag: Rotate & Orbit · Right-drag, Shift+drag or Arrow keys: Pan · Scroll: Zoom"
      : "2D Mode · Drag or Arrow keys: Pan · Scroll: Zoom";
  }

  let orbitRefreshedAt = 0;

  function setOrbiting(shouldOrbit) {
    const wasOrbiting = state.orbiting;
    state.orbiting = shouldOrbit;
    orbitBtn.classList.toggle("is-active", shouldOrbit);
    orbitBtn.textContent = shouldOrbit ? "⏸ Orbiting" : "⟳ Orbit";
    if (state.orbitRaf) {
      cancelAnimationFrame(state.orbitRaf);
      state.orbitRaf = null;
    }
    if (shouldOrbit && mlMap) {
      const wasFlat = !state.is3D;
      state.is3D = true;
      if (wasFlat) update3DButton();
      if (mlMap.getPitch() < 30 && !spinsGlobe()) {
        update3DButton();
        mlMap.easeTo({ pitch: 55, duration: 500 });
      }
      const step = () => {
        if (!state.orbiting || !mlMap) return;
        // Turning cancels any other camera move, so let a tilt, zoom or flight finish first
        if (!mlMap.isMoving()) {
          const { lng, lat } = mlMap.getCenter();
          mlMap.jumpTo(spinsGlobe() ? { center: [lng + 0.14, lat] } : { bearing: (mlMap.getBearing() + 0.14) % 360 }, { orbit: true });
        }
        state.orbitRaf = requestAnimationFrame(step);
      };
      state.orbitRaf = requestAnimationFrame(step);
    } else if (wasOrbiting && mlMap) {
      // Catch up on what the orbit skipped
      viewHeld = false;
      savePrefs();
      scheduleViewRefresh();
      refreshExtras();
      schedulePhotoPins();
    }
  }

  // On phones the landmark card and dock cover the lower map, so aim above them
  function mobileFlyOffset() {
    if (!MOBILE_QUERY.matches || !mlMap) return [0, 0];
    const { clientWidth: w, clientHeight: h } = mlMap.getContainer();
    return w > h ? [-w * 0.18, -h * 0.05] : [0, -h * 0.28];
  }

  // Opening a listed place zooms right in. Keep the list as it was, so the next one can be picked;
  // it follows the map again as soon as the user moves it.
  function flyKeepingView(item, options, eventData = {}) {
    const listed = Boolean(state.viewIds && state.viewIds.has(item.id));
    if (listed) clearTimeout(viewTimer);
    mlMap.flyTo(options, { ...eventData, keepView: listed });
  }

  // Close enough to see where a place is, with its surroundings. "Zoom to site" goes all the way in.
  const FOCUS_ZOOM = { uk: 11.5, vegas: 15.6 }; // 11 elsewhere

  function flyToLandmark(item, allTheWay = true) {
    pauseTour();
    if (state.orbiting) setOrbiting(false);
    if (!mlMap) return;
    // Up close the normal map shows more, but it does not reach the Pole
    if (roundMap && allTheWay && item.lat > -85) {
      setRoundMap(false);
      mlMap.jumpTo({ center: onMap(item), zoom: 10, pitch: state.is3D ? 50 : 0, bearing: 0 });
      updateTrail();
      renderAll();
    }
    const siteZoom = roundMap ? ROUND_ZOOM.site : state.atlas === "vegas" ? 16.2 : Math.max(mlMap.getZoom(), 12.8);
    const focusZoom = roundMap ? ROUND_ZOOM.place : FOCUS_ZOOM[state.atlas] ?? 11;
    const targetZoom = allTheWay ? siteZoom : Math.max(mlMap.getZoom(), focusZoom);
    flyKeepingView(item, {
      center: onMap(item),
      zoom: targetZoom,
      pitch: roundMap ? mlMap.getPitch() : !state.is3D ? 0 : mlMap.getPitch() > 15 ? mlMap.getPitch() : 50, // a paused tour may be flat
      bearing: state.is3D ? mlMap.getBearing() : 0,
      offset: TOUCH_QUERY.matches ? offsetBesideCard() : mobileFlyOffset(), // the map of a tablet is small, and the card covers half of it
      duration: allTheWay ? 900 : 1400,
    });
  }

  // Ring around the selected place, so it stands out among the other pins
  let pickRing = null;

  function updatePickRing(item) {
    if (!mlMap) return;
    if (!item) {
      pickRing?.marker.remove();
      pickRing = null;
      return;
    }
    if (pickRing && pickRing.id === item.id) return;
    pickRing?.marker.remove();
    const element = document.createElement("div"); // a new one, so that the pulse starts again
    element.className = "pick-ring";
    element.setAttribute("aria-hidden", "true");
    element.innerHTML = "<span></span>"; // MapLibre positions the outer element, the inner one is animated
    pickRing = {
      id: item.id,
      marker: new maplibregl.Marker({ element, anchor: "center" }).setLngLat(onMap(item)).addTo(mlMap),
    };
  }

  /* ---------------- RENDERING ---------------- */

  function computeDisplayCoords(items) {
    // Only spread exact-duplicate parcels (Vegas Strip predecessors/successors)
    const buckets = new Map();
    items.forEach(({ id, status, ...place }) => {
      const [lng, lat] = onMap(place);
      const h = { id, status, lng, lat };
      const k = `${h.lat.toFixed(5)},${h.lng.toFixed(5)}`;
      if (!buckets.has(k)) buckets.set(k, []);
      buckets.get(k).push(h);
    });
    const out = new Map();
    buckets.forEach((grp) => {
      if (grp.length === 1) {
        out.set(grp[0].id, { lat: grp[0].lat, lng: grp[0].lng });
      } else {
        const sorted = [...grp].sort((a, b) => (a.status === "open" ? 0 : 1) - (b.status === "open" ? 0 : 1));
        sorted.forEach((h, idx) => {
          if (idx === 0) out.set(h.id, { lat: h.lat, lng: h.lng });
          else {
            const ang = (idx * Math.PI) / 2;
            out.set(h.id, { lat: h.lat + Math.sin(ang) * 0.00014, lng: h.lng + Math.cos(ang) * 0.00018 });
          }
        });
      }
    });
    return out;
  }

  // With terrain on, MapLibre reads the picture back from the graphics card for every marker, to fade those behind
  // a mountain. That holds up each frame, so do it once the map is still. This is an internal function of MapLibre:
  // check it again with a newer version. Without it, the markers work as usual.
  const MOUNTAIN_CHECK_MS = 150;
  const mountainChecks = new Map();
  let mountainTimer = null;
  let mountainAskedAt = 0;

  function runMountainChecks() {
    mountainTimer = null;
    const wait = MOUNTAIN_CHECK_MS - (performance.now() - mountainAskedAt);
    if (wait > 5) {
      mountainTimer = setTimeout(runMountainChecks, wait);
      return;
    }
    const checks = [...mountainChecks.values()];
    mountainChecks.clear();
    checks.forEach((check) => check());
  }

  function checkMountainsLater(marker) {
    const check = marker._updateOpacity;
    if (typeof check !== "function") return marker;
    marker._updateOpacity = (force) => {
      if (!mlMap.getTerrain()) {
        check.call(marker, force);
        return;
      }
      mountainAskedAt = performance.now();
      mountainChecks.set(marker, () => marker._map && check.call(marker, true));
      mountainTimer ??= setTimeout(runMountainChecks, MOUNTAIN_CHECK_MS);
    };
    return marker;
  }

  // A place has another id in the world than in the regions of its own country, but the same article
  const placeKey = (item) => item.wikipediaUrl || `${item.name}|${item.lat}|${item.lng}`;
  const itemOf = new WeakMap(); // pin or photo on the map -> its place at present

  const mlMarkerMeta = new Map();
  const LABEL_GAP = 12; // from a place to its name. Keep in sync with .atlas-pin-label in style.css
  let labelLayoutRaf = null;

  function scheduleLabelLayout() {
    if (labelLayoutRaf !== null || !mlMarkerMeta.size) return;
    labelLayoutRaf = requestAnimationFrame(() => {
      labelLayoutRaf = null;
      layoutMarkerLabels();
    });
  }

  function boxesOverlap(a, b) {
    return a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1;
  }

  function overlapArea(a, b) {
    const ox = Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1));
    const oy = Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1));
    return ox * oy;
  }

  function layoutMarkerLabels() {
    if (!mlMap) return;
    const mapEl = document.getElementById("map");
    if (!mlMarkerMeta.size || !state.showLabels) {
      if (mapEl) mapEl.classList.remove("zoom-hide-labels");
      return;
    }

    const zoom = mlMap.getZoom();
    // At far-out continental/world zoom levels, show pins only (hover/selected label still shows)
    const hideForZoom = !roundMap && zoom < 4.5 && mlMarkerMeta.size > 10;
    if (mapEl) mapEl.classList.toggle("zoom-hide-labels", hideForZoom);
    if (hideForZoom) {
      mlMarkerMeta.forEach((meta) => {
        meta.labelEl.classList.remove("label-crowded");
        meta.labelEl.style.transform = "translate3d(0px, 0px, 0)";
      });
      return;
    }

    const canvas = mlMap.getCanvas();
    const viewW = canvas ? canvas.clientWidth : window.innerWidth;
    const viewH = canvas ? canvas.clientHeight : window.innerHeight;
    const margin = 160;
    const pad = 3;
    const spread = photosSpread();
    const maxRow = spread ? 1 : zoom < 6.5 ? 2 : 5; // close up a name stays beside its own pin

    const entries = [];
    mlMarkerMeta.forEach((meta, id) => {
      if (photoPins.has(id)) return; // its photo pin carries the name
      if (isBehindGlobe(meta.marker.getLngLat())) return;
      const pt = mlMap.project(meta.marker.getLngLat());
      if (pt.x < -margin || pt.x > viewW + margin || pt.y < -margin || pt.y > viewH + margin) {
        return;
      }
      const isSelected = id === state.selectedId;
      const w = meta.labelEl.offsetWidth || meta.w || 96;
      const h = meta.labelEl.offsetHeight || meta.h || 22;
      meta.w = w;
      meta.h = h;
      entries.push({
        id,
        meta,
        pt,
        w,
        h,
        isSelected,
        notability: meta.item.notability || 1,
        rank: meta.item._displayRank || 9999,
      });
    });

    if (!entries.length) return;

    // Place selected first, then highest-notability / top-ranked, then top-to-bottom for stability
    entries.sort((a, b) => {
      if (a.isSelected !== b.isSelected) return a.isSelected ? -1 : 1;
      if (b.notability !== a.notability) return b.notability - a.notability;
      if (a.rank !== b.rank) return a.rank - b.rank;
      return a.pt.y - b.pt.y || a.pt.x - b.pt.x;
    });

    const placedBoxes = [...photoPins.values()].flatMap((pin) => {
      if (pin.box) {
        const { x, y } = mlMap.project(pin.at);
        return [pin.box, { x1: x - 8, x2: x + 8, y1: y - 8, y2: y + 8 }];
      }
      const { x, y } = mlMap.project(pin.marker.getLngLat());
      return [{ x1: -8, x2: 8, y1: -8, y2: 8 }, ...pin.layout.boxes].map((b) => ({ x1: b.x1 + x, x2: b.x2 + x, y1: b.y1 + y, y2: b.y2 + y }));
    });
    const photoLines = [...photoPins.values()].filter((pin) => pin.marker).map((pin) => {
      const { x, y } = mlMap.project(pin.marker.getLngLat());
      return { x1: x, y1: y, x2: x + pin.layout.end.x, y2: y + pin.layout.end.y };
    });
    if (spread) {
      const box = PIN_BOX;
      entries.forEach(({ pt }) => placedBoxes.push({ x1: pt.x + box.x1, x2: pt.x + box.x2, y1: pt.y + box.y1, y2: pt.y + box.y2 }));
    }

    for (const entry of entries) {
      const { pt, w, h, meta, isSelected } = entry;
      const baseX = pt.x + LABEL_GAP;
      const baseY = pt.y - h / 2;
      const leftOx = -(w + 2 * LABEL_GAP);
      const stepY = h + 4;

      const candidates = [
        [0, 0],
        [0, -stepY],
        [0, stepY],
        [leftOx, 0],
        [leftOx, -stepY],
        [leftOx, stepY],
      ];
      for (let row = 2; row <= maxRow; row++) {
        candidates.push([0, -row * stepY]);
        candidates.push([0, row * stepY]);
        candidates.push([leftOx, -row * stepY]);
        candidates.push([leftOx, row * stepY]);
      }

      let placed = false;
      let best = candidates[0];
      let bestBox = null;

      for (let i = 0; i < candidates.length; i++) {
        const [ox, oy] = candidates[i];
        const box = {
          x1: baseX + ox - pad,
          y1: baseY + oy - pad,
          x2: baseX + ox + w + pad,
          y2: baseY + oy + h + pad,
        };
        let collides = false;
        for (let j = 0; j < placedBoxes.length; j++) {
          if (boxesOverlap(box, placedBoxes[j])) {
            collides = true;
            break;
          }
        }
        if (!collides && !photoLines.some((line) => PhotoLayout.lineHitsBox(line, box))) {
          best = [ox, oy];
          bestBox = box;
          placed = true;
          break;
        }
      }

      if (!placed && !isSelected) {
        meta.labelEl.classList.add("label-crowded");
        meta.labelEl.style.transform = "translate3d(0px, 0px, 0)";
        continue;
      }

      meta.labelEl.classList.remove("label-crowded");
      if (bestBox) placedBoxes.push(bestBox);
      meta.labelEl.style.transform = `translate3d(${Math.round(best[0])}px, ${Math.round(best[1])}px, 0)`;
    }
  }

  // The zoom from which the name of each place can show. A small square of the map has room for a few names, so
  // the map need not consider the thousands of others: it works out every name again in each frame.
  const NAMES_PER_SQUARE = 5;
  const SQUARES_ACROSS = 32; // at zoom 0, so 16 to 32 pixels each
  const AUTO_NAMES = { perSquare: 1, across: 6 }; // calmer: one name in 85 to 170 pixels
  const MANY_PLACES = 400; // from here on "Auto" thins out the names

  // "Auto" gives this many places the largest points, the next ones medium points, and so on. The rest get specks.
  // So a country with few places looks the same as with "All", and only a crowded map becomes calmer.
  const FAME_RANKS = [1800, 360, 60];
  let fameSteps = [-3, -2, -1]; // notability from which a place belongs to each group, the least known first

  function findFameSteps(items) {
    const sorted = items.map((item) => item.notability || 1).sort((a, b) => b - a);
    const steps = FAME_RANKS.map((rank, i) => (sorted.length > rank ? sorted[rank] : i - 3));
    for (let i = 1; i < steps.length; i++) steps[i] = Math.max(steps[i], steps[i - 1] + 0.5);
    return steps;
  }
  const ALL_NAMES_ZOOM = 14;

  function nameZooms(items) {
    const { perSquare, across: squares } = state.rankMode === "auto" && items.length > MANY_PLACES ? AUTO_NAMES : { perSquare: NAMES_PER_SQUARE, across: SQUARES_ACROSS };
    const counts = Array.from({ length: ALL_NAMES_ZOOM }, () => new Map());
    const zooms = new Map();
    for (const item of [...items].sort((a, b) => (b.notability || 1) - (a.notability || 1))) {
      const [lng, lat] = onMap(item);
      const { x, y } = maplibregl.MercatorCoordinate.fromLngLat([lng, Math.max(-85, Math.min(85, lat))]);
      let from = ALL_NAMES_ZOOM;
      for (let zoom = ALL_NAMES_ZOOM - 1; zoom >= 0; zoom--) {
        const across = squares * 2 ** zoom;
        const square = Math.floor(x * across) * across + Math.floor(y * across);
        const count = counts[zoom].get(square) || 0;
        if (count >= perSquare) break; // further out the square is larger, so just as full
        counts[zoom].set(square, count + 1);
        from = zoom;
      }
      zooms.set(item.id, from);
    }
    return zooms;
  }

  const isSelectedPin = () => ["==", ["get", "id"], state.selectedId || ""];
  const nameFilter = (hiddenIds) => [
    "all",
    ["any", isSelectedPin(), ["<=", ["get", "from"], ["zoom"]]],
    ["!", ["in", ["get", "id"], ["literal", hiddenIds]]],
  ];

  // The selected place has a larger point, and its name goes first. As part of the style, so that selecting a
  // place does not send all of them to the map again
  function selectionLook() {
    const selected = isSelectedPin();
    const light = shownStyle() === "dark" && state.theme === "light";
    // Zoomed out, "Auto" draws a place by how well known it is, so that the famous ones stand out of the thousands
    const byFame = (few, some, many, most) => ["step", ["get", "notability"], few, fameSteps[0], some, fameSteps[1], many, fameSteps[2], most];
    const auto = state.rankMode === "auto" && {
      "circle-radius": [
        "interpolate", ["linear"], ["zoom"],
        2, ["case", selected, 7.5, byFame(1.1, 1.5, 2.6, 4.2)],
        5, ["case", selected, 8.5, byFame(1.8, 2.6, 4.2, 5.6)],
        8, ["case", selected, 9.5, byFame(3.6, 4.6, 5.8, 6.6)],
        12, ["case", selected, 11, ["==", ["get", "extra"], 1], 5, 7.2],
      ],
      "circle-stroke-width": [
        "interpolate", ["linear"], ["zoom"],
        2, ["case", selected, 2.8, byFame(0, 0, 0.6, 1.1)],
        5, ["case", selected, 2.8, byFame(0.4, 0.7, 1.3, 1.4)],
        8, ["case", selected, 2.8, 1.4],
      ],
      "circle-opacity": ["interpolate", ["linear"], ["zoom"], 2, ["case", selected, 1, byFame(0.55, 0.7, 0.9, 1)], 7, 0.95],
    };
    return {
      points: {
        "circle-opacity": 0.95,
        "circle-radius": [
          "interpolate",
          ["linear"],
          ["zoom"],
          2,
          ["case", selected, 7.5, [">=", ["get", "notability"], 40], 5.0, 3.2],
          6,
          ["case", selected, 9, [">=", ["get", "notability"], 30], 6.4, 4.4],
          12,
          ["case", selected, 11, ["==", ["get", "extra"], 1], 5, 7.2],
        ],
        "circle-stroke-color": ["case", selected, "#ffffff", "#0b1116"],
        "circle-stroke-width": ["case", selected, 2.8, 1.4],
        ...auto,
      },
      nameOrder: ["case", selected, -1000, ["-", 0, ["coalesce", ["get", "notability"], 1]]],
      nameColor: ["case", selected, light ? "#9f1239" : "#f5c451", light ? "#14212d" : "#eef4f8"],
    };
  }

  let shownSelection = null;

  function showSelectionOnPins() {
    if (!mlMap || !state.styleReady || !mlMap.getLayer("atlas-gpu-labels")) return;
    const now = { id: state.selectedId, mode: `${state.rankMode} ${fameSteps}`, source: mlMap.getSource("atlas-gpu") };
    if (shownSelection?.id === now.id && shownSelection.mode === now.mode && shownSelection.source === now.source) return;
    shownSelection = now;
    const look = selectionLook();
    Object.entries(look.points).forEach(([name, value]) => mlMap.setPaintProperty("atlas-gpu-points", name, value));
    mlMap.setLayoutProperty("atlas-gpu-labels", "symbol-sort-key", look.nameOrder);
    mlMap.setPaintProperty("atlas-gpu-labels", "text-color", look.nameColor);
    hiddenNames = null; // the filter also lets the selected name through
    hidePinsUnderPhotos();
  }

  let sentPins = null;
  let cachedMainPins = null;

  // Sending thousands of places to the map takes a while, so skip it when nothing about them changed
  function samePinsAsSent(visible) {
    const now = {
      visible,
      source: mlMap.getSource("atlas-gpu"),
      key: [state.atlas, state.rankMode, state.theme, Boolean(roundMap)].join("|"),
    };
    const old = sentPins;
    sentPins = now;
    return Boolean(
      old && old.source === now.source && old.key === now.key && old.visible.length === visible.length &&
        old.visible.every((item, i) => item.id === visible[i].id && item._unitRank === visible[i]._unitRank)
    );
  }

  // Main landmarks rarely change while panning or zooming; cache their name zooms and GeoJSON features
  // so adding or clearing nearby extra places does not recompute 15,000+ world landmarks.
  function gpuFeaturesFor(visible) {
    const key = [state.atlas, state.rankMode, state.theme, Boolean(roundMap)].join("|");
    const main = [];
    const extras = [];
    for (const item of visible) (item.isExtra ? extras : main).push(item);
    const toPoint = (item) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: onMap(item) },
      properties: { id: item.id, notability: item.notability || 1, color: markerColor(item), extra: item.isExtra ? 1 : 0 },
    });
    const toName = (item, from) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: onMap(item) },
      properties: { id: item.id, notability: item.notability || 1, name: item.name, from },
    });
    const sameMain =
      cachedMainPins &&
      cachedMainPins.key === key &&
      cachedMainPins.main.length === main.length &&
      cachedMainPins.main.every((item, i) => item.id === main[i].id && item._unitRank === main[i]._unitRank);
    if (!sameMain) {
      const zooms = nameZooms(main);
      fameSteps = findFameSteps(main);
      cachedMainPins = {
        key,
        main,
        points: main.map(toPoint),
        names: main.map((item) => toName(item, zooms.get(item.id))),
      };
    }
    if (!extras.length) {
      return {
        points: { type: "FeatureCollection", features: cachedMainPins.points },
        names: { type: "FeatureCollection", features: cachedMainPins.names },
      };
    }
    return {
      points: { type: "FeatureCollection", features: cachedMainPins.points.concat(extras.map(toPoint)) },
      names: { type: "FeatureCollection", features: cachedMainPins.names.concat(extras.map((item) => toName(item, EXTRA_MIN_ZOOM))) },
    };
  }

  function renderMapMarkers(visible) {
    if (!mlMap) return;
    if (quizRunning()) visible = [];
    const useGpu = visible.length > 60;
    state.usingGpuPoints = useGpu;

    if (useGpu) {
      mlMarkers.forEach((m) => m.remove());
      mlMarkers.clear();
      mlMarkerMeta.clear();
      if (state.styleReady && mlMap.getSource("atlas-gpu")) {
        if (!samePinsAsSent(visible)) {
          const { points, names } = gpuFeaturesFor(visible);
          mlMap.getSource("atlas-gpu").setData(points);
          mlMap.getSource("atlas-gpu-names").setData(names);
        }
        showSelectionOnPins();
        if (mlMap.getLayer("atlas-gpu-labels")) {
          mlMap.setLayoutProperty("atlas-gpu-labels", "visibility", state.showLabels && !historyRun ? "visible" : "none");
        }
      }
      return;
    }

    if (state.styleReady && mlMap.getSource("atlas-gpu") && !samePinsAsSent([])) {
      ["atlas-gpu", "atlas-gpu-names"].forEach((id) => mlMap.getSource(id).setData(NO_FEATURES));
    }

    // Places that stay keep their pin: a new one would blink
    const old = new Map([...mlMarkerMeta.values()].map((meta) => [placeKey(meta.item), meta]));
    mlMarkers.clear();
    mlMarkerMeta.clear();

    const coords = computeDisplayCoords(visible);

    visible.forEach((item) => {
      const pos = coords.get(item.id);
      const isSelected = item.id === state.selectedId;
      const isDiamond = item.category === "ancient" || item.category === "natural" || item.isLandmark;
      const shortName = item.name.replace(/\s*\(orig\.[^)]+\)/i, "");
      const look = [shortName, item.yearDisplay, markerColor(item), isDiamond].join("|");

      const same = old.get(placeKey(item));
      if (same?.look === look) {
        old.delete(placeKey(item));
        const el = same.marker.getElement();
        itemOf.set(el, item);
        [el, el.querySelector(".atlas-pin")].forEach((part) => part.classList.toggle("selected", isSelected));
        const at = same.marker.getLngLat();
        if (at.lng !== pos.lng || at.lat !== pos.lat) same.marker.setLngLat([pos.lng, pos.lat]);
        mlMarkers.set(item.id, same.marker);
        mlMarkerMeta.set(item.id, Object.assign(same, { item }));
        return;
      }

      const el = document.createElement("div");
      el.className = `atlas-marker ${isSelected ? "selected" : ""}`;
      el.innerHTML = `
        <div class="atlas-marker-inner">
          <div class="atlas-pin-label">${escapeHtml(
        shortName
      )}<span class="label-year">(${escapeHtml(item.yearDisplay)})</span></div>
          <div class="atlas-pin ${isDiamond ? "diamond" : ""} ${isSelected ? "selected" : ""}" style="background:${markerColor(item)}"></div>
        </div>
      `;
      const labelEl = el.querySelector(".atlas-pin-label");
      itemOf.set(el, item);
      el.addEventListener("mouseenter", () => previewLandmark(itemOf.get(el).id));
      el.addEventListener("mouseleave", cancelHoverPreview);
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        pickOnMap(itemOf.get(el).id);
      });

      const marker = checkMountainsLater(new maplibregl.Marker({ element: el, anchor: "center", occludedOpacity: 1 }))
        .setLngLat([pos.lng, pos.lat])
        .addTo(mlMap);
      mlMarkers.set(item.id, marker);
      if (labelEl) {
        mlMarkerMeta.set(item.id, { marker, labelEl, item, look, w: 0, h: 0 });
      }
    });
    old.forEach((meta) => meta.marker.remove());

    hidePinsUnderPhotos();
    hidePinsBehindGlobe();
    scheduleLabelLayout();
  }

  /* ---------------- PHOTO PINS (most notable places in view, desktop only) ---------------- */

  // photo-layout.js decides where each photo goes
  const MAX_PHOTOS = 20;
  const PIXELS_PER_PHOTO = 60000; // of the map: more photos on a larger screen, but not more crowded
  const mostPhotos = ({ width, height }) => Math.round(Math.min(40, Math.max(20, (width * height) / PIXELS_PER_PHOTO)));
  const SPREAD_ZOOM = 8; // from here on photos may stand beside their places, with a line
  const PHOTO_CANDIDATES = 120; // the best places in view that are considered
  let photoZoom = null; // the zoom that the photos on the map were laid out for

  // Also with only a few places on the map, such as the top 20 of a country
  const photosSpread = () => mlMap.getZoom() >= SPREAD_ZOOM || !state.usingGpuPoints;

  const PIN_BOX = { x1: -9, x2: 9, y1: -9, y2: 9 }; // room that a normal pin takes around its place

  const PHOTO_FETCHES_AT_ONCE = 4;
  const photoPins = new Map();
  let photoTimer = null;
  let photoRun = 0; // a newer run makes the older one stop

  function schedulePhotoPins(delay = 220) {
    clearTimeout(photoTimer);
    photoTimer = setTimeout(updatePhotoPins, delay);
  }

  // Names differ in width, so measure each one once with the real font
  const nameSizes = new Map();
  let nameMeasureEl = null;

  function measurePhotoName(name, narrow) {
    const key = `${narrow ? "narrow" : "wide"}|${name}`;
    if (!nameSizes.has(key)) {
      if (!nameMeasureEl) {
        nameMeasureEl = document.createElement("div");
        nameMeasureEl.setAttribute("aria-hidden", "true");
        nameMeasureEl.appendChild(document.createElement("span"));
        document.body.appendChild(nameMeasureEl);
      }
      nameMeasureEl.className = `photo-pin-name photo-pin-measure ${narrow ? "narrow" : ""}`;
      nameMeasureEl.firstChild.textContent = name;
      nameSizes.set(key, { width: Math.ceil(nameMeasureEl.firstChild.getBoundingClientRect().width), height: nameMeasureEl.offsetHeight });
    }
    return nameSizes.get(key);
  }

  document.fonts.ready.then(() => {
    nameSizes.clear();
    schedulePhotoPins();
  });

  function removePhotoPin(id) {
    const pin = photoPins.get(id);
    if (pin.marker) pin.marker.remove();
    else [pin.el, pin.group].forEach((el) => el.remove());
    photoPins.delete(id);
  }

  // Filters and region changes must not leave photos of places that are no longer shown
  function prunePhotoPins(visible) {
    photoOrder = null;
    if (!photoPins.size) return;
    const ids = new Set(visible.map((item) => item.id));
    const gone = [...photoPins.keys()].filter((id) => !ids.has(id));
    const byKey = gone.length ? new Map(visible.map((item) => [placeKey(item), item])) : null;
    gone.forEach((id) => {
      const pin = photoPins.get(id);
      const item = byKey.get(placeKey(itemOf.get(pin.el)));
      if (!item || photoPins.has(item.id)) {
        removePhotoPin(id);
        return;
      }
      photoPins.delete(id);
      photoPins.set(item.id, pin);
      [pin.el, pin.group].forEach((el) => el && itemOf.set(el, item));
    });
    hidePinsUnderPhotos();
  }

  // A photo pin replaces the normal pin and name label of the same place
  let photosComing = []; // places whose photo is on its way
  let hiddenNames = null;

  function hidePinsUnderPhotos() {
    syncFavoriteHearts();
    mlMarkers.forEach((marker, id) => marker.getElement().classList.toggle("has-photo", photoPins.has(id)));
    if (mlMap && state.styleReady && mlMap.getLayer("atlas-gpu-labels")) {
      // Each change makes the map lay out all its names again, so do it once for all photos, not as each one comes in
      const ids = [...new Set([...photoPins.keys(), ...photosComing])].sort();
      const now = { key: ids.join("|"), source: mlMap.getSource("atlas-gpu-names") };
      if (hiddenNames?.key !== now.key || hiddenNames.source !== now.source) {
        mlMap.setFilter("atlas-gpu-labels", nameFilter(ids));
        hiddenNames = now;
      }
    }
    keepNamesOffPhotos();
    scheduleLabelLayout();
  }

  /* The names on the map, its own as well as those of places, keep clear of each other but know nothing of the photos,
     which lie on top. So the map gets an invisible sign in the place of every photo, photo name and dot: a name that
     would be partly covered moves aside or is left out. */
  let sentPhotoSpace = null;

  function photoSpaceImage(width, height) {
    const w = Math.ceil(width / 8) * 8;
    const h = Math.ceil(height / 8) * 8;
    const id = `photo-space-${w}x${h}`;
    if (!mlMap.hasImage(id)) mlMap.addImage(id, { width: w, height: h, data: new Uint8Array(w * h * 4) });
    return id;
  }

  function keepNamesOffPhotos() {
    const source = mlMap && state.styleReady && mlMap.getSource("photo-space");
    if (!source) return;
    const space = (at, { x1, x2, y1, y2 }) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: at.toArray() },
      properties: { image: photoSpaceImage(x2 - x1, y2 - y1), offset: [(x1 + x2) / 2, (y1 + y2) / 2] },
    });
    const dot = { x1: -8, x2: 8, y1: -8, y2: 8 };
    const features = [...photoPins.values()].flatMap(({ marker, layout, at, box }) => {
      if (marker) return [...layout.boxes, dot].map((part) => space(marker.getLngLat().wrap(), part));
      const own = space(maplibregl.LngLat.convert(at).wrap(), dot);
      // Beside the globe there is no map under the photo
      const middle = [(box.x1 + box.x2) / 2, (box.y1 + box.y2) / 2];
      const under = mlMap.unproject(middle);
      const back = mlMap.project(under);
      if (Math.hypot(back.x - middle[0], back.y - middle[1]) > 3) return [own];
      const [w, h] = [box.x2 - box.x1, box.y2 - box.y1];
      return [own, space(under.wrap(), { x1: -w / 2, x2: w / 2, y1: -h / 2, y2: h / 2 })];
    });
    const key = JSON.stringify(features);
    if (sentPhotoSpace?.key === key && sentPhotoSpace.source === source) return;
    sentPhotoSpace = { key, source };
    source.setData({ type: "FeatureCollection", features });
  }

  // The places on the map, the selected one first and then the most notable. Kept for the checks during a zoom, as it takes a while for the whole world
  let photoOrder = null;

  function orderForPhotos() {
    const visible = getMapLandmarks();
    const isSelected = (item) => item.id === state.selectedId;
    const items = tourActive ? visible.filter(isSelected) : [...visible];
    items.sort((a, b) => isSelected(b) - isSelected(a) || a._viewRank - b._viewRank);
    return { selected: state.selectedId, tour: tourActive, items, coords: computeDisplayCoords(visible) };
  }

  // The selected place, then the most notable, skipping any that find no room. A tour shows only its current stop, so that nothing covers the country around it.
  // With onlySwitch it returns nothing, and changes nothing, unless the photos have to go to the edge or come back from it.
  function choosePhotoPins(onlySwitch = false) {
    const mapRect = mlMap.getContainer().getBoundingClientRect();
    const taken = [".map-style-switcher", ".sidebar-toggle", ".map-actions", ".map-options-btn", ".camera-hud", ".maplibregl-ctrl-top-left", ".mouse-hint", ".tour-bar", ".dock-show", ".timeline-dock", ".today-card", ".country-mini", ".compact-panel .atlas-switcher", ".compact-panel .sidebar", ".system-corner"]
      .map((sel) => document.querySelector(sel)?.getBoundingClientRect())
      .filter((r) => r && r.width)
      .map((r) => ({ x1: r.left - mapRect.left, x2: r.right - mapRect.left, y1: r.top - mapRect.top, y2: r.bottom - mapRect.top }));
    const controls = [...taken];
    const bounds = mlMap.getBounds();
    const centerLng = mlMap.getCenter().lng;
    if (!photoOrder || photoOrder.selected !== state.selectedId || photoOrder.tour !== tourActive) photoOrder = orderForPhotos();
    const { coords } = photoOrder;
    const places = [];
    const spread = photosSpread();
    const isSelected = (item) => item.id === state.selectedId;

    for (const item of photoOrder.items) {
      if (places.length >= PHOTO_CANDIDATES) break;
      const known = knownPhoto(item);
      const noPhoto = known && !known.img;
      if (noPhoto && !isSelected(item) && !mlMarkers.has(item.id)) continue;
      const { lat, lng } = coords.get(item.id);
      const at = nearestCopy([lng, lat], centerLng);
      if (showsGlobe() ? isBehindGlobe(at) : !bounds.contains(at)) continue;
      const { x, y } = mlMap.project(at);
      if (x < 0 || y < 0 || x > mapRect.width || y > mapRect.height) continue;
      const dot = { x1: x - 7, x2: x + 7, y1: y - 7, y2: y + 7 };
      if (taken.some((t) => boxesOverlap(dot, t))) continue;
      if (noPhoto) {
        // Its pin stays uncovered, and the name too if it is the selected place
        const box = isSelected(item) ? { x1: -60, x2: 60, y1: -45, y2: 30 } : PIN_BOX;
        taken.push({ x1: x + box.x1, x2: x + box.x2, y1: y + box.y1, y2: y + box.y2 });
        continue;
      }
      places.push({
        id: item.id,
        item,
        at,
        x,
        y,
        name: measurePhotoName(item.name, spread),
        pin: spread && mlMarkers.has(item.id) ? PIN_BOX : null,
        before: photoPins.get(item.id)?.layout,
        first: isSelected(item),
      });
    }

    const max = spread ? mostPhotos(mapRect) : MAX_PHOTOS;
    const placed = PhotoLayout.arrange(places, {
      width: mapRect.width,
      height: mapRect.height,
      taken,
      spread,
      settle: photoZoom === null || Math.abs(mlMap.getZoom() - photoZoom) > 0.01,
      max,
    });
    const atEdge = wantsPhotosAtEdge(placed.size, Math.min(max, places.length), mapRect);
    if (onlySwitch && atEdge === photosAtEdge) return null;
    photoZoom = mlMap.getZoom();
    photosAtEdge = atEdge;
    if (photosAtEdge) {
      const framed = framePhotos(places, mapRect, controls);
      nextPhotos = [];
      return places.filter(({ id }) => framed.has(id)).map(({ id, item, at }) => ({ item, at, box: framed.get(id) }));
    }
    nextPhotos = places.filter(({ id }) => !placed.has(id)).slice(0, PHOTOS_AHEAD).map(({ item }) => item);
    return places.filter(({ id }) => placed.has(id)).map(({ id, item, at }) => ({ item, at, layout: placed.get(id), narrow: spread }));
  }

  /* ---- Photos around the edge of the map: zoomed out, where few of them would fit on it ---- */

  const MAX_FRAME_PHOTOS = 24;
  const FRAME_BELOW = 0.7; // the share of photos that fit on the map below which they go to the edge...
  const MAP_FROM = 0.85; // ...and from which they come back. Not the same, so that they do not go back and forth
  let photosAtEdge = false;

  function wantsPhotosAtEdge(fitting, wanted, { width, height }) {
    if (state.photoSpots === "map" || tourActive || !wanted || width < 700 || height < 480) return false;
    if (state.photoSpots === "edge") return true;
    return wanted >= 8 && fitting / wanted < (photosAtEdge ? MAP_FROM : FRAME_BELOW);
  }

  function framePhotos(places, mapRect, controls) {
    const boxOf = (sel) => {
      const rect = document.querySelector(sel)?.getBoundingClientRect();
      return rect?.width ? { x1: rect.left - mapRect.left, x2: rect.right - mapRect.left, y1: rect.top - mapRect.top, y2: rect.bottom - mapRect.top } : null;
    };
    const credits = boxOf(".maplibregl-ctrl-bottom-right .maplibregl-ctrl-attrib");
    const dock = boxOf(".timeline-dock");
    return PhotoLayout.frame(
      places.map(({ id, x, y }) => ({ id, x, y, before: photoPins.get(id)?.box })),
      {
        area: {
          x1: 8,
          x2: mapRect.width - 8,
          y1: (boxOf(".map-top-bar")?.y2 ?? 0) + 8,
          y2: Math.min(credits?.y1 ?? mapRect.height, dock?.y1 ?? mapRect.height) - 6,
        },
        taken: [...controls, boxOf(".map-trail"), credits].filter(Boolean),
        card: boxOf(".detail-card")?.x1, // its height differs from place to place, so the photos leave all of that side free
        max: Math.min(MAX_FRAME_PHOTOS, mostPhotos(mapRect)),
      }
    );
  }

  const SVG = "http://www.w3.org/2000/svg";
  let frameLines = null; // the drawing with the lines and dots

  function frameDrawing() {
    if (!frameLines) {
      frameLines = document.createElementNS(SVG, "svg");
      frameLines.setAttribute("class", "frame-lines");
      frameLines.setAttribute("aria-hidden", "true");
    }
    const holder = mlMap.getCanvasContainer();
    if (frameLines.parentElement !== holder) holder.appendChild(frameLines);
    return frameLines;
  }

  // The lines follow the map while it moves, and the photos when they glide to another spot
  function drawFrameLine({ at, group, lines, dot }, box) {
    const { x, y } = mlMap.project(at);
    const line = PhotoLayout.frameLine({ x, y }, box);
    lines.forEach((el) => Object.entries(line).forEach(([name, value]) => el.setAttribute(name, value.toFixed(1))));
    // The longer a line, the fainter: full up to 150 pixels, a third of that from 700
    const length = Math.hypot(line.x2 - line.x1, line.y2 - line.y1);
    group.style.setProperty("--near", Math.min(1, Math.max(0.33, 1 - ((length - 150) / 550) * 0.67)).toFixed(2));
    dot.setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
  }

  function drawFrameLines() {
    photoPins.forEach((pin) => {
      if (!pin.box) return;
      drawFrameLine(pin, pin.now);
      const hidden = isBehindGlobe(pin.at);
      pin.group.classList.toggle("behind-globe", hidden);
      pin.el.classList.toggle("far-side", hidden);
    });
  }

  let glideFrame = null;
  const GLIDE_MS = 280;

  function glideFramePhotos() {
    cancelAnimationFrame(glideFrame);
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    photoPins.forEach((pin) => {
      if (pin.box) pin.from = pin.now;
    });
    const started = performance.now();
    const step = (time) => {
      const done = calm ? 1 : Math.min(1, Math.max(0, (time - started) / GLIDE_MS));
      const share = 1 - (1 - done) ** 3;
      photoPins.forEach((pin) => {
        if (!pin.box) return;
        const place = {};
        for (const side of ["x1", "x2", "y1", "y2"]) place[side] = pin.from[side] + (pin.box[side] - pin.from[side]) * share;
        pin.now = place;
        pin.el.style.transform = `translate(${place.x1.toFixed(1)}px, ${place.y1.toFixed(1)}px)`;
      });
      drawFrameLines();
      if (done < 1) glideFrame = requestAnimationFrame(step);
    };
    step(started);
  }

  const boxOnMap = (el) => {
    const map = mlMap.getContainer().getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    return { x1: rect.left - map.left, x2: rect.right - map.left, y1: rect.top - map.top, y2: rect.bottom - map.top };
  };

  function showFramePhoto({ item, at, box }, src) {
    let pin = photoPins.get(item.id);
    const fit = (el) => Object.assign(el.style, { width: `${box.x2 - box.x1}px`, height: `${box.y2 - box.y1}px` });
    if (pin?.box) {
      fit(pin.el);
      Object.assign(pin, { at, box });
      pin.el.classList.toggle("selected", item.id === state.selectedId);
      pin.group.classList.toggle("selected", item.id === state.selectedId);
      return;
    }
    let from = box;
    if (pin) {
      // It was on the map until now, so it leaves from there
      const { x1, x2, y1, y2 } = boxOnMap(pin.el.querySelector(".photo-pin-card"));
      const [x, y] = [(x1 + x2 - box.x2 + box.x1) / 2, (y1 + y2 - box.y2 + box.y1) / 2];
      from = { x1: x, x2: x + box.x2 - box.x1, y1: y, y2: y + box.y2 - box.y1 };
      removePhotoPin(item.id);
    }
    const drawing = frameDrawing();
    const el = document.createElement("div");
    el.className = `frame-photo ${from === box ? "arriving" : ""}`;
    fit(el);
    el.style.setProperty("--pin-color", markerColor(item));
    el.title = `${item.name} (${item.yearDisplay})`;
    el.innerHTML = `
      <div class="frame-photo-card">
        <img src="${escapeHtml(src)}" alt="" draggable="false" />
        <span><b>${escapeHtml(item.name)}</b></span>
      </div>`;
    const group = document.createElementNS(SVG, "g");
    group.style.setProperty("--pin-color", markerColor(item));
    group.innerHTML = '<line class="edge" /><line /><g><circle class="reach" r="13" /><circle r="6" /></g>';
    pin = { el, group, at, box, now: from, lines: [...group.querySelectorAll("line")], dot: group.querySelector("g") };
    [el, group].forEach((part) => {
      itemOf.set(part, item);
      part.classList.toggle("selected", item.id === state.selectedId);
      part.addEventListener("mouseenter", () => {
        [el, group].forEach((both) => both.classList.add("lit"));
        // On top of the other lines. Only once: moving it again while the mouse is on it would lose the click
        if (drawing.lastChild !== group) drawing.appendChild(group);
      });
      // Not on mouseenter: that also happens when a photo glides under a mouse that rests
      part.addEventListener("mousemove", () => previewLandmark(itemOf.get(part).id));
      part.addEventListener("mouseleave", () => {
        [el, group].forEach((both) => both.classList.remove("lit"));
        cancelHoverPreview();
      });
      part.addEventListener("click", (e) => {
        e.stopPropagation();
        pickOnMap(itemOf.get(part).id);
      });
    });
    watchPhotoError(el, src);
    drawing.appendChild(group);
    mlMap.getCanvasContainer().appendChild(el);
    photoPins.set(item.id, pin);
  }

  // A photo that does not load gives up its spot, and its present address is looked up
  function watchPhotoError(el, src) {
    el.querySelector("img").addEventListener("error", () => {
      const item = itemOf.get(el);
      if (photoPins.get(item.id)?.el !== el) return;
      removePhotoPin(item.id);
      hidePinsUnderPhotos();
      if (dropStoredPhoto(item, src)) resolveWikipediaInfo(item).then(() => schedulePhotoPins());
    });
  }

  // Puts the photo and the line where the layout says. Sizes come from there too
  function applyPhotoLayout(el, { size, x, top, end }, narrow) {
    const { width, height } = PhotoLayout.SIZES[size];
    const px = { "--w": width, "--h": height, "--x": x, "--top": top, "--line": Math.hypot(end.x, end.y) };
    Object.entries(px).forEach(([name, value]) => el.style.setProperty(name, `${value}px`));
    el.style.setProperty("--angle", `${Math.atan2(end.y, end.x)}rad`);
    // A photo grows on hover, away from its dot
    el.style.setProperty("--from", `${x > 20 ? "0%" : x < -20 ? "100%" : "50%"} ${top > 0 ? "0%" : "100%"}`);
    el.classList.toggle("small", size === "small");
    el.classList.toggle("narrow", narrow);
  }

  function showPhotoPin(chosen, src) {
    if (chosen.box) {
      showFramePhoto(chosen, src);
      glideFramePhotos();
      return;
    }
    const { item, at, layout, narrow } = chosen;
    const existing = photoPins.get(item.id);
    let cameFrom = null;
    if (existing?.box) {
      cameFrom = existing.now;
      removePhotoPin(item.id);
    } else if (existing) {
      existing.marker.setLngLat(at);
      if (existing.layout.spot.up !== layout.spot.up || existing.layout.spot.sin !== layout.spot.sin) {
        // To another side of its dot: fade in there. Else it slides, see style.css
        existing.el.classList.remove("arriving");
        void existing.el.offsetWidth;
        existing.el.classList.add("arriving");
      }
      existing.layout = layout;
      existing.el.classList.toggle("selected", item.id === state.selectedId);
      applyPhotoLayout(existing.el, layout, narrow);
      return;
    }
    const el = document.createElement("div");
    el.className = `photo-pin ${item.id === state.selectedId ? "selected" : ""}`;
    el.style.setProperty("--pin-color", markerColor(item));
    el.title = `${item.name} (${item.yearDisplay})`;
    applyPhotoLayout(el, layout, narrow);
    el.innerHTML = `
      <div class="photo-pin-line"></div>
      <div class="photo-pin-dot"></div>
      <div class="photo-pin-box">
        <div class="photo-pin-card">
          <img src="${escapeHtml(src)}" alt="" draggable="false" />
        </div>
        <div class="photo-pin-name"><span>${escapeHtml(item.name)}</span></div>
      </div>`;
    itemOf.set(el, item);
    watchPhotoError(el, src);
    el.addEventListener("mouseenter", () => previewLandmark(itemOf.get(el).id));
    el.addEventListener("mouseleave", cancelHoverPreview);
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      pickOnMap(itemOf.get(el).id);
    });
    const marker = checkMountainsLater(new maplibregl.Marker({ element: el, anchor: "center", occludedOpacity: 1 }))
      .setLngLat(at)
      .addTo(mlMap);
    photoPins.set(item.id, { marker, el, layout });
    if (cameFrom) glideOntoMap(el, cameFrom);
  }

  // From the edge of the map to its place
  function glideOntoMap(el, from) {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const to = boxOnMap(el.querySelector(".photo-pin-card"));
    const [x, y] = [(from.x1 + from.x2 - to.x1 - to.x2) / 2, (from.y1 + from.y2 - to.y1 - to.y2) / 2];
    el.classList.add("gliding");
    const timing = { duration: GLIDE_MS, easing: "cubic-bezier(0.2, 0.7, 0.3, 1)" };
    el.querySelector(".photo-pin-box").animate([{ transform: `translateX(-50%) translate(${x}px, ${y}px)` }, { transform: "translateX(-50%)" }], timing);
    el.querySelector(".photo-pin-line").animate([{ opacity: 0 }, { opacity: 0, offset: 0.7 }, { opacity: 1 }], timing);
  }

  document.querySelectorAll("[data-photo-spots]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.photoSpots = btn.dataset.photoSpots;
      syncPhotoSpots();
      savePrefs();
      schedulePhotoPins(0);
    });
  });

  // The photos go to the edge, or come back, as soon as the zoom calls for it, not when the map has come to rest.
  // All else waits for moveend, so that photos do not change places all the time
  const SWITCH_CHECK_MS = 50;
  let switchCheckedAt = 0;
  let switchCheckedZoom = 0;

  function switchPhotosWhileZooming() {
    if (!photoPins.size || !state.showPhotos || !state.styleReady || tourActive || MOBILE_QUERY.matches || quizRunning()) return;
    if (performance.now() - switchCheckedAt < SWITCH_CHECK_MS || mlMap.getZoom() === switchCheckedZoom) return;
    const zoomedIn = mlMap.getZoom() > switchCheckedZoom;
    switchCheckedZoom = mlMap.getZoom();
    // Zooming in only brings them back, zooming out only sends them to the edge
    const chosen = zoomedIn === photosAtEdge ? choosePhotoPins(true) : null;
    switchCheckedAt = performance.now();
    if (!chosen) return;
    photoRun++; // the photos still on their way were for the other layout; moveend asks for them again
    const known = chosen.filter(({ item }) => knownPhoto(item)?.img);
    const ids = new Set(known.map(({ item }) => item.id));
    [...photoPins.keys()].filter((id) => !ids.has(id)).forEach(removePhotoPin);
    known.forEach((c) => showPhotoPin(c, knownPhoto(c.item).img));
    photosComing = [];
    hidePinsUnderPhotos();
  }

  async function updatePhotoPins() {
    clearTimeout(photoTimer);
    const run = ++photoRun;
    if (!state.showPhotos || MOBILE_QUERY.matches || quizRunning()) {
      photosComing = [];
      [...photoPins.keys()].forEach(removePhotoPin);
      hidePinsUnderPhotos();
      return;
    }
    if (!mlMap || !state.styleReady) return;
    if (mlMap.isMoving()) return; // moveend schedules the next run
    await photoFile;
    if (run !== photoRun || mlMap.isMoving()) return;

    // Places without a photo give up their spot, so choose again until the set is settled
    for (let round = 0; round < 4; round++) {
      const chosen = choosePhotoPins();
      const ids = new Set(chosen.map((c) => c.item.id));
      [...photoPins.keys()].forEach((id) => {
        if (!ids.has(id)) removePhotoPin(id);
      });
      const queue = [];
      chosen.forEach((c) => {
        const known = knownPhoto(c.item);
        if (known) showPhotoPin(c, known.img);
        else queue.push(c);
      });
      photosComing = queue.map((c) => c.item.id);
      hidePinsUnderPhotos();
      if (!queue.length) {
        loadPhotosAhead(run);
        return;
      }

      let someMissing = false;
      let refused = false;
      const worker = async () => {
        while (queue.length && run === photoRun && !refused) {
          const c = queue.shift();
          const res = await resolveWikipediaInfo(c.item);
          if (run !== photoRun) return;
          if (res.retry) refused = true;
          else if (res.img) {
            showPhotoPin(c, res.img);
            hidePinsUnderPhotos();
          } else someMissing = true;
        }
      };
      await Promise.all(Array.from({ length: PHOTO_FETCHES_AT_ONCE }, worker));
      if (run !== photoRun) return;
      photosComing = [];
      if (refused) {
        hidePinsUnderPhotos();
        schedulePhotoPins(30000);
        return;
      }
      if (!someMissing) {
        loadPhotosAhead(run);
        return;
      }
    }
    hidePinsUnderPhotos();
  }

  // The next best places in view had no room. They come up on zooming in, so have a few of their photos ready
  const PHOTOS_AHEAD = 10;
  let nextPhotos = [];

  async function loadPhotosAhead(run) {
    if (navigator.connection?.saveData) return;
    for (const item of nextPhotos) {
      const res = knownPhoto(item) || (await resolveWikipediaInfo(item));
      if (run !== photoRun || res.retry) return;
      if (res.img) new Image().src = res.img;
    }
  }

  const seenThumbs = new Map(); // place id -> photo that has loaded, so that it shows at once when the list is drawn again

  function thumbImageHtml(item, badge, extraClass = "") {
    const src = seenThumbs.get(item.id);
    return `
      <div class="thumb-img-wrap ${extraClass} ${src ? "loaded" : ""}">
        <img class="thumb-img" alt="" loading="lazy" ${src ? `src="${escapeHtml(src)}"` : ""} />
        <span class="thumb-fallback-dot" style="background:${markerColor(item)}"></span>
        ${badge ? `<span class="thumb-rank-badge ${badge <= 3 ? "top-three" : ""}">#${badge}</span>` : ""}
      </div>`;
  }

  function loadThumbForCard(cardEl, item) {
    const wrap = cardEl.querySelector(".thumb-img-wrap");
    const img = cardEl.querySelector(".thumb-img");
    if (!wrap || !img || wrap.classList.contains("loaded")) return;
    const show = ({ img: src }) => {
      if (!src || !cardEl.isConnected) return;
      img.onload = () => {
        wrap.classList.add("loaded");
        seenThumbs.set(item.id, src);
      };
      img.onerror = () => {
        if (dropStoredPhoto(item, src)) resolveWikipediaInfo(item).then(show);
      };
      img.src = src;
    };
    photoFile.then(() => knownPhoto(item) || resolveWikipediaInfo(item)).then(show);
  }

  // Fetch photos only for cards that scroll into view. Returns the new observer.
  function observeThumbs(previous, root, selector, items, rootMargin) {
    if (previous) previous.disconnect();
    const itemById = new Map(items.map((it) => [it.id, it]));
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          observer.unobserve(entry.target);
          const it = itemById.get(entry.target.dataset.id);
          if (it) loadThumbForCard(entry.target, it);
        });
      },
      { root: MOBILE_QUERY.matches && root === landmarkListEl ? sidebarEl : root, rootMargin }
    );
    root.querySelectorAll(selector).forEach((el) => observer.observe(el));
    return observer;
  }

  function pickFromList(id) {
    if (MOBILE_QUERY.matches) setSidebarOpen(false); // on a phone the sheet covers the map
    selectLandmark(id);
    const item = findPlace(id);
    if (item) flyToLandmark(item, false);
  }

  function renderLandmarkList(visible) {
    const inView = state.viewOnly && state.viewIds;
    // The header total also counts places that only load when zoomed in, so say which ones are listed here
    const kind = !inView && state.meta && state.meta.extraTiles && state.meta.extraTiles.length ? "main " : "";
    visibleCountEl.textContent = `${visible.length.toLocaleString()} ${kind}site${visible.length === 1 ? "" : "s"}${inView ? " in view" : ""}`;
    if (!visible.length && inView) {
      landmarkListEl.innerHTML = `
        <div class="empty-state">
          No matching places in this part of the map. Zoom out or move the map to find some.
          <button id="leaveViewBtn" class="load-more-btn" type="button">Show places outside this view</button>
        </div>`;
      document.getElementById("leaveViewBtn").addEventListener("click", () => setViewOnly(false));
      return;
    }
    if (!visible.length) {
      landmarkListEl.innerHTML = `<div class="empty-state">No landmarks match the current filter or era.</div>`;
      return;
    }

    const slice = visible.slice(0, state.listLimit);
    const hasMore = visible.length > slice.length;
    const showRankBadge = state.sortMode === "rank"; // in any other order the numbers would say nothing

    landmarkListEl.innerHTML =
      slice
        .map((item) => {
          const tag = tagInfo(item);
          const selectedCls = item.id === state.selectedId ? "selected" : "";
          const sub =
            spansRegions() && item.regionName
              ? `${item.yearDisplay} · ${item.regionName}`
              : item.yearDisplay;
          return `
            <article class="landmark-item ${selectedCls}" data-id="${item.id}" role="listitem" tabindex="0">
              ${thumbImageHtml(item, showRankBadge ? item._displayRank : null, "landmark-thumb")}
              <div class="landmark-meta">
                <div class="landmark-title-row">
                  <span class="landmark-name">${escapeHtml(item.name)}</span>
                  <span class="status-tag ${tag.cls}">${tag.text}</span>
                </div>
                <span class="landmark-year">${escapeHtml(sub)}</span>
                <p class="landmark-snippet">${escapeHtml(item.summary)}</p>
              </div>
            </article>
          `;
        })
        .join("") +
      (hasMore
        ? `<button id="loadMoreBtn" class="load-more-btn">Show more (${slice.length.toLocaleString()} of ${visible.length.toLocaleString()})</button>`
        : "");

    landmarkListEl.querySelectorAll(".landmark-item").forEach((el) => {
      el.addEventListener("mouseenter", () => previewLandmark(el.dataset.id));
      el.addEventListener("mouseleave", cancelHoverPreview);
      el.addEventListener("click", () => pickFromList(el.dataset.id));
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          pickFromList(el.dataset.id);
        }
      });
    });
    listObserver = observeThumbs(listObserver, landmarkListEl, ".landmark-item", slice, "800px 0px");

    const loadMoreBtn = document.getElementById("loadMoreBtn");
    if (loadMoreBtn) {
      loadMoreBtn.addEventListener("click", () => {
        state.listLimit += 150;
        renderLandmarkList(visible);
      });
    }
  }

  function renderEraChips() {
    const allChip = `<button class="era-chip ${state.eraFilter === "all" && !state.timeMachine ? "active" : ""}" data-era="all" title="Every place, whatever the year">All Eras</button>`;
    const chips = state.eras
      .map(
        (e) =>
          `<button class="era-chip ${state.eraFilter === e.id ? "active" : ""}" data-era="${e.id}">${escapeHtml(
            e.name
          )}</button>`
      )
      .join("");
    eraChipsEl.innerHTML = allChip + chips;

    eraChipsEl.querySelectorAll(".era-chip").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.eraFilter = btn.dataset.era;
        if (state.eraFilter === "all") {
          state.timeMachine = false;
          state.sliderPos = 1000;
          state.year = posToYear(1000);
          eraSlider.value = 1000;
        } else if (state.timeMachine) {
          const era = state.eras.find((e) => e.id === state.eraFilter);
          if (era) {
            state.year = era.end;
            state.sliderPos = Math.round(yearToPos(era.end));
            eraSlider.value = state.sliderPos;
          }
        }
        savePrefs();
        renderAll();
      });
    });
  }

  function renderTimelineTicksAndDots() {
    timelineTicksEl.innerHTML = (state.timelineStops || [])
      .map((s) => `<span>${escapeHtml(s.label)}</span>`)
      .join("");

    const items = state.viewOnly && state.viewIds ? allPlaces().filter((x) => state.viewIds.has(x.id)) : state.landmarks;
    const step = items.length > 120 ? Math.ceil(items.length / 120) : 1;
    const sampled = step === 1 ? items : items.filter((_, idx) => idx % step === 0);

    timelineMarkersEl.innerHTML = sampled
      .map((item) => {
        const pct = (yearToPos(item.built) / 1000) * 100;
        const active = item.id === state.selectedId ? "active" : "";
        return `<button class="t-dot ${active}" style="left:${pct.toFixed(2)}%;background:${markerColor(
          item
        )}" title="${escapeHtml(item.name)} (${escapeHtml(item.yearDisplay)})" data-id="${item.id}"></button>`;
      })
      .join("");

    timelineMarkersEl.querySelectorAll(".t-dot").forEach((dot) => {
      dot.addEventListener("click", () => {
        const item = findPlace(dot.dataset.id);
        if (!item) return;
        if (state.timeMachine) {
          state.year = item.built;
          state.sliderPos = Math.round(yearToPos(item.built));
          eraSlider.value = state.sliderPos;
        }
        selectLandmark(item.id, false);
        if (state.timeMachine) renderAll(); // the year has changed
      });
    });
  }

  function renderTimelineHeader() {
    syncDockShowBtn();
    if (state.timeMachine) {
      const era = state.eras.find((e) => state.year >= e.start && state.year <= e.end) || state.eras[state.eras.length - 1];
      yearLabel.textContent = formatYear(state.year);
      eraLabel.textContent = era ? `${era.name} · ${era.summary}` : "";
    } else {
      yearLabel.textContent = "All Eras";
      const era = state.eraFilter !== "all" ? state.eras.find((e) => e.id === state.eraFilter) : null;
      eraLabel.textContent = era
        ? `${era.name} · ${era.summary}`
        : `${regionTagline()} · Drag the slider to see what stood in any year`;
    }
  }

  /* The addresses of the photos come with the places, in files of their own so that the places show first. Wikipedia
     is only asked when an address is missing or no longer works, and for the text in the card of a place. */
  const PHOTO_FILE_WAIT_MS = 4000;
  const photoFiles = new Map(); // "atlas/region" -> Promise
  let photoFile = Promise.resolve(); // the one for the places on show

  function storePhoto(id, short) {
    if (typeof short === "string") storedPhotos.set(id, PhotoAddress.expand(short));
  }

  function fetchStoredPhotos(atlas, slug) {
    const key = `${atlas}/${slug}`;
    if (!photoFiles.has(key)) {
      const file = fetch(`/api/atlas/${encodeURIComponent(atlas)}/photos/${encodeURIComponent(slug)}?v=9`, { priority: "low" })
        .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
        .then((photos) => Object.entries(photos).forEach(([id, short]) => storePhoto(id, short)))
        .catch((e) => {
          photoFiles.delete(key); // try again next time
          console.warn("Photo addresses load error:", e);
        });
      photoFiles.set(key, file);
    }
    return photoFiles.get(key);
  }

  function loadStoredPhotos(atlas, slug) {
    photoFile = Promise.race([fetchStoredPhotos(atlas, slug), new Promise((resolve) => setTimeout(resolve, PHOTO_FILE_WAIT_MS))]);
  }

  // What is stored, else the answer of Wikipedia, else undefined. Stored ones go first, as some are chosen by hand
  // where Wikipedia shows a logo or a flag
  function knownPhoto(item) {
    const stored = storedPhotos.get(item.id);
    return stored ? { img: stored } : wikiImageCache.get(item.id) || (storedPhotos.has(item.id) ? { img: null } : undefined);
  }

  // A stored address that does not work: true the first time, and then Wikipedia is asked for the present one
  function dropStoredPhoto(item, src) {
    if (!src || storedPhotos.get(item.id) !== src) return false;
    return storedPhotos.delete(item.id);
  }

  const photoCreditCache = new Map(); // api url -> { author, license, url } | null
  const photoCreditInFlight = new Map();

  function resolvePhotoCredit(src) {
    const apiUrl = PhotoAddress.creditApiUrl(src);
    if (!apiUrl) return Promise.resolve(null);
    if (photoCreditCache.has(apiUrl)) return Promise.resolve(photoCreditCache.get(apiUrl));
    if (!photoCreditInFlight.has(apiUrl)) {
      const promise = fetch(apiUrl)
        .then((res) => (res.ok ? res.json() : null))
        .then((doc) => {
          if (!doc) return null;
          const credit = PhotoAddress.parseCredit(doc);
          photoCreditCache.set(apiUrl, credit);
          return credit;
        })
        .catch(() => null)
        .finally(() => photoCreditInFlight.delete(apiUrl));
      photoCreditInFlight.set(apiUrl, promise);
    }
    return photoCreditInFlight.get(apiUrl);
  }

  // Credits of many photos: photo address -> { author, license, url }. Without those that do not come in time
  async function resolvePhotoCredits(srcs, ms) {
    const found = new Map();
    const answers = PhotoAddress.creditRequests(srcs).map((url) =>
      fetch(url)
        .then((res) => (res.ok ? res.json() : null))
        .then((doc) => PhotoAddress.parseCredits(doc).forEach((credit, title) => found.set(title, credit)))
        .catch((e) => console.warn("Photo credits not loaded:", e))
    );
    await Promise.race([Promise.all(answers), new Promise((resolve) => setTimeout(resolve, ms))]);
    return new Map(srcs.map((src) => [src, found.get(PhotoAddress.titleOf(src))]).filter(([, credit]) => credit));
  }

  function showDetailPhotoCredit(reqId, src) {
    resolvePhotoCredit(src).then((credit) => {
      if (!credit || state.selectedId !== reqId) return;
      const img = document.getElementById("detailPhoto");
      const creditEl = document.getElementById("detailPhotoCredit");
      if (!img || !creditEl || img.getAttribute("src") !== src) return;
      const parts = [credit.author, credit.license].filter(Boolean);
      if (!parts.length) return;
      const text = `${PhotoAddress.labelOf(src)}: ${parts.join(" · ")}`;
      const tip = credit.url ? `${text} (open file page)` : text;
      creditEl.innerHTML = credit.url
        ? `<a href="${escapeHtml(credit.url)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(tip)}">${escapeHtml(text)}</a>`
        : `<span title="${escapeHtml(tip)}">${escapeHtml(text)}</span>`;
      creditEl.classList.remove("hidden");
    });
  }

  function resolveWikipediaInfo(item) {
    if (wikiImageCache.has(item.id)) return Promise.resolve(wikiImageCache.get(item.id));
    if (!wikiInFlight.has(item.id)) {
      wikiInFlight.set(item.id, fetchWikipediaInfo(item).finally(() => wikiInFlight.delete(item.id)));
    }
    return wikiInFlight.get(item.id);
  }

  // Wikipedia keeps pictures that others may not use, such as logos, on its own server. Those that are free are stored
  function freePhoto(item, src) {
    const local = src && src.includes("/wikipedia/en/") && PhotoAddress.titleOf(src) !== PhotoAddress.titleOf(storedPhotos.get(item.id));
    return local ? null : src;
  }

  async function fetchWikipediaInfo(item) {
    // Rate limits and outages are not cached, so the photo can still load later
    const temporaryFailure = { img: null, url: null, extract: null, retry: true };
    const isTemporary = (res) => res.status === 429 || res.status >= 500;
    let title = null;
    if (item.wikipediaUrl && item.wikipediaUrl.includes("/wiki/") && !item.wikipediaUrl.includes("Special:Search")) {
      title = decodeURIComponent(item.wikipediaUrl.split("/wiki/")[1]).replace(/_/g, " ");
    }
    try {
      if (title) {
        const res = await fetch(
          `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, "_"))}`
        );
        if (res.ok) {
          const j = await res.json();
          const out = {
            img: freePhoto(item, (j.thumbnail && j.thumbnail.source) || (j.originalimage && j.originalimage.source) || null),
            url: (j.content_urls && j.content_urls.desktop && j.content_urls.desktop.page) || null,
            extract: j.extract || null,
          };
          wikiImageCache.set(item.id, out);
          return out;
        }
        if (isTemporary(res)) return temporaryFailure;
      }
      const cleanName = item.name.replace(/\s*\([^)]+\)/g, "").trim();
      const q = state.atlas === "vegas" ? `${cleanName} Las Vegas` : `${cleanName} ${item.regionName || ""}`;
      const sRes = await fetch(
        `https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrsearch=${encodeURIComponent(
          q
        )}&gsrlimit=1&prop=pageimages|info&inprop=url&pithumbsize=640`
      );
      if (isTemporary(sRes)) return temporaryFailure;
      if (sRes.ok) {
        const sj = await sRes.json();
        const pages = sj.query && sj.query.pages ? Object.values(sj.query.pages) : [];
        if (pages.length) {
          const p = pages[0];
          const out = { img: p.thumbnail ? p.thumbnail.source : null, url: p.fullurl || null, extract: null };
          wikiImageCache.set(item.id, out);
          return out;
        }
      }
    } catch (_) {
      return temporaryFailure;
    }
    const empty = { img: null, url: null, extract: null };
    wikiImageCache.set(item.id, empty);
    return empty;
  }

  /* Reads the name and description of the open card aloud, with the speech that is built into the browser. */
  const canSpeak = "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
  let speaking = null; // { id, parts } of the place being read

  function stopSpeaking() {
    if (!speaking) return;
    speaking = null;
    speechSynthesis.cancel();
    syncSpeakButton();
  }

  function syncSpeakButton() {
    const btn = document.getElementById("speakBtn");
    if (!btn) return;
    const on = speaking?.id === state.selectedId;
    btn.classList.toggle("is-active", on);
    btn.title = on ? "Stop reading" : "Read aloud";
    btn.setAttribute("aria-label", btn.title);
  }

  function speakCard(item) {
    if (speaking) {
      stopSpeaking();
      return;
    }
    const summary = detailContent.querySelector(".detail-summary").textContent.trim();
    const text = (summary.startsWith(item.name) ? summary : `${item.name}. ${summary}`).replace(/\s+[—–·]\s+/g, ", ");
    const lang = navigator.languages?.find((l) => /^en\b/i.test(l)) || "en-US";
    // Sentence by sentence, as Chrome breaks off in a long text, but not after "St." or "U.S.". The parts are kept, else it may forget to say that they have ended
    const parts = text.split(/(?<=[\p{L}\d]{3}[.!?])\s+(?=[\p{Lu}\d"“])/u).map((part) => Object.assign(new SpeechSynthesisUtterance(part), { lang }));
    const now = { id: item.id, parts };
    const finish = () => {
      if (speaking === now) stopSpeaking();
    };
    parts.at(-1).onend = finish;
    parts.forEach((part) => (part.onerror = finish));
    stopAnthem();
    speechSynthesis.cancel(); // what another page left behind
    speaking = now;
    parts.forEach((part) => speechSynthesis.speak(part));
    syncSpeakButton();
  }

  if (canSpeak) window.addEventListener("pagehide", stopSpeaking);

  // The name for a bookmark, like the address: the open place with its country, else what the map shows
  function syncTitle(item = null) {
    if (!state.region) return;
    const country = state.atlas === "vegas" ? "Las Vegas" : SPLIT_COUNTRIES[state.atlas] || item?.regionName;
    const place = item && (country && !item.name.includes(country) ? `${item.name}, ${country}` : item.name);
    document.title = !place && state.region.slug === "all-world" ? "Picture Atlas | 3D World Landmarks Map" : `${place || state.region.name} | Picture Atlas`;
  }

  function renderDetailCard() {
    const visible = getFilteredLandmarks();
    const item = visible.find((x) => x.id === state.selectedId) || findPlace(state.selectedId);
    updatePickRing(item);
    syncTitle(item);
    if (speaking && speaking.id !== item?.id) stopSpeaking();
    // The photos around the edge make room for the card, and take it back when the card closes
    if (item) countryCard = null;
    if (photosAtEdge && detailCard.classList.contains("hidden") === Boolean(item || countryCard)) schedulePhotoPins(0);
    if (!item) {
      if (countryCard) renderCountryCard();
      else {
        detailCard.classList.add("hidden");
        syncAnthem();
      }
      return;
    }
    delete detailContent.dataset.country;
    syncAnthem();

    const era = state.eras.find((e) => e.id === item.era);
    const tag = tagInfo(item);
    const regName = item.regionName || (state.region ? state.region.name : "");
    const wikiUrl =
      item.wikipediaUrl ||
      `https://en.wikipedia.org/wiki/Special:Search?search=${encodeURIComponent(
        state.atlas === "vegas" ? `${item.name.replace(/\s*\([^)]+\)/g, "")} Las Vegas` : item.name
      )}`;
    const googleUrl = `https://www.google.com/search?q=${encodeURIComponent(`${item.name} ${regName}`)}`;
    // By name, as a position alone would open without its hours and reviews
    const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([item.name.replace(/\s*\([^)]+\)/g, ""), state.atlas === "vegas" ? "Las Vegas" : regName].filter(Boolean).join(", "))}`;
    const showRegionJump = Boolean(state.atlas !== "vegas" && spansRegions() && item.regionSlug);
    const rankLabel = item._viewRank && state.viewOnly
      ? `#${item._viewRank} in this view`
      : item._unitRank
      ? state.region && state.region.isOverview
        ? `#${item._viewRank} in ${state.region.slug === "all-world" ? "the World" : state.region.name} · #${item._unitRank} in ${regName}`
        : `#${item._unitRank} in ${regName}`
      : null;

    const findVegasPartner = (txt) => {
      if (!txt || state.atlas !== "vegas") return null;
      const low = txt.toLowerCase();
      return state.landmarks.find((h) => low.includes(h.name.toLowerCase().split(" (")[0]));
    };
    const pred = findVegasPartner(item.replaces);
    const succ = findVegasPartner(item.replacedBy);

    const disputed = disputedAreaOf(item)?.properties;

    detailContent.innerHTML = `
      <div id="detailPhotoWrap" class="detail-photo-wrap">
        <img id="detailPhoto" class="detail-photo" alt="${escapeHtml(item.name)}" />
        <div id="detailPhotoCredit" class="detail-photo-credit hidden"></div>
      </div>
      ${today?.id === item.id ? `<div class="detail-day"><b>Today's landmark · ${escapeHtml(today.dateText)}</b>${escapeHtml(today.text || "")}</div>` : ""}
      <div class="detail-era">${escapeHtml(era ? era.name : item.era)}</div>
      <h2 class="detail-title">${escapeHtml(item.name)}${
        canSpeak
          ? `<button id="speakBtn" class="speak-btn"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4z" fill="currentColor" /><path d="M15 9.5a4 4 0 0 1 0 5M17.8 7a8 8 0 0 1 0 10" /></svg></button>`
          : ""
      }<button id="favoriteBtn" class="heart-btn">${HEART}</button></h2>
      <div class="detail-badges">
        <span class="status-tag ${tag.cls}">${tag.text}</span>
        <span class="detail-chip">${escapeHtml(item.yearDisplay)}</span>
        ${rankLabel ? `<span class="detail-chip" title="Ranked by how well known the place is">★ ${escapeHtml(rankLabel)}</span>` : ""}
        ${item.rooms ? `<span class="detail-chip">${item.rooms.toLocaleString()} rooms</span>` : ""}
      </div>
      <p class="detail-summary">${escapeHtml(item.summary)}</p>
      ${disputed ? `<div class="detail-disputed"><b>Disputed territory · ${escapeHtml(disputed.name)}</b>${escapeHtml(disputed.note)}</div>` : ""}
      <div class="detail-grid">
        <div class="detail-row">
          <strong>Location</strong>
          <span>${escapeHtml(item.location)}</span>
          <div class="detail-inline-actions">
            <button id="zoomSiteBtn" class="county-jump-btn">⌖ Zoom to site</button>
            ${
              showRegionJump
                ? `<button id="jumpRegionBtn" class="county-jump-btn">Explore ${escapeHtml(regName)} →</button>`
                : ""
            }
          </div>
        </div>
        <div class="detail-row">
          <strong>Status &amp; Notes</strong>
          <span>${escapeHtml(item.condition || "Landmark")}</span>
        </div>
        ${
          item.replaces
            ? `<div class="detail-row"><strong>Built On Site Of</strong><span>${escapeHtml(item.replaces)}</span>${
                pred ? `<div><button class="county-jump-btn" data-jump-item="${pred.id}">← Inspect ${escapeHtml(pred.name)}</button></div>` : ""
              }</div>`
            : ""
        }
        ${
          item.replacedBy
            ? `<div class="detail-row"><strong>Replaced By</strong><span>${escapeHtml(item.replacedBy)}</span>${
                succ ? `<div><button class="county-jump-btn" data-jump-item="${succ.id}">Inspect ${escapeHtml(succ.name)} →</button></div>` : ""
              }</div>`
            : ""
        }
      </div>
      <div class="detail-links">
        <a id="wikiLinkBtn" class="ext-link-btn wiki-btn" href="${escapeHtml(wikiUrl)}" target="_blank" rel="noopener noreferrer">
          Wikipedia ↗
        </a>
        <a class="ext-link-btn google-btn" href="${escapeHtml(googleUrl)}" target="_blank" rel="noopener noreferrer" title="Search Google for this place">
          Google ↗
        </a>
        <a class="ext-link-btn google-btn" href="${escapeHtml(mapsUrl)}" target="_blank" rel="noopener noreferrer" title="Opening hours, reviews, what is nearby and the way there">
          Google Maps ↗
        </a>
      </div>
    `;

    document.getElementById("speakBtn")?.addEventListener("click", () => speakCard(item));
    syncSpeakButton();
    document.getElementById("favoriteBtn").addEventListener("click", () => toggleFavorite(item));
    syncHeart(item);
    document.getElementById("zoomSiteBtn")?.addEventListener("click", () => flyToLandmark(item));
    document.getElementById("jumpRegionBtn")?.addEventListener("click", () => loadRegion(item.regionSlug));
    detailContent.querySelectorAll("[data-jump-item]").forEach((btn) => {
      btn.addEventListener("click", () => selectLandmark(btn.dataset.jumpItem, true));
    });

    detailCard.classList.remove("hidden");

    const reqId = item.id;
    const stored = knownPhoto(item)?.img;
    if (stored) {
      const img = document.getElementById("detailPhoto");
      img.onload = () => document.getElementById("detailPhotoWrap")?.classList.add("loaded");
      img.src = stored;
      showDetailPhotoCredit(reqId, stored);
    }
    resolveWikipediaInfo(item).then(async (res) => {
      await photoFile; // a stored one goes first, and may still be on its way
      if (state.selectedId !== reqId) return;
      const photo = knownPhoto(item)?.img;
      const wrap = document.getElementById("detailPhotoWrap");
      const img = document.getElementById("detailPhoto");
      const wikiBtn = document.getElementById("wikiLinkBtn");
      if (!wrap || !img) return;
      if (res.url && wikiBtn && wikiBtn.href.includes("Special:Search")) wikiBtn.href = res.url;
      if (res.extract && item.summary.length < 130 && state.atlas !== "vegas") {
        const sumEl = detailContent.querySelector(".detail-summary");
        if (sumEl) sumEl.textContent = res.extract;
      }
      if (photo) {
        img.onload = () => wrap.classList.add("loaded");
        img.onerror = () => {
          const other = dropStoredPhoto(item, photo) && res.img !== photo && res.img;
          if (!other) return wrap.classList.add("hidden");
          img.onerror = () => wrap.classList.add("hidden");
          img.src = other;
          showDetailPhotoCredit(reqId, other);
        };
        if (img.src !== photo || (img.complete && !img.naturalWidth)) {
          document.getElementById("detailPhotoCredit")?.classList.add("hidden");
          img.src = photo;
          showDetailPhotoCredit(reqId, photo);
        }
      } else {
        wrap.classList.add("hidden");
      }
    });
  }

  /* ---------------- CARD OF A COUNTRY ---------------- */

  // static/countries.json has the facts, see scripts/build_countries.py. The introduction comes from Wikipedia, as for places
  let countryCard = null; // the country whose card is open
  let countriesFile = null;
  let anthem = null; // what is playing: { audio, sound, slug, dragging }

  // The country on screen, also when it is shown by region
  function chosenCountry() {
    const { atlas, region, meta } = state;
    if (!region || atlas === "vegas") return null;
    if (atlas === "world") return region.isOverview ? null : region.slug;
    return region.slug === meta.allSlug ? HOME_COUNTRY[atlas] : null;
  }

  // Also while one of its regions is on screen
  const countryOnScreen = () => chosenCountry() || HOME_COUNTRY[state.atlas] || null;

  function openCountryCard(slug) {
    if (state.selectedId && slug) return;
    countryCard = slug;
    renderDetailCard();
  }

  const countWords = (n) =>
    n >= 1e9 ? `${(n / 1e9).toFixed(2)} billion` : n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)} million` : n.toLocaleString("en");

  const countryArticle = (title) => `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`;

  // The first sentences, up to some length
  function shortIntro(text) {
    const cut = text.length > 330 ? text.slice(0, 330).lastIndexOf(". ") : -1;
    return cut > 80 ? text.slice(0, cut + 1) : text;
  }

  function loadCountries() {
    countriesFile ||= fetchJson(COUNTRIES_URL).catch((e) => {
      console.warn("Countries not loaded:", e);
      countriesFile = null;
      return null;
    });
    return countriesFile;
  }

  async function renderCountryCard() {
    const slug = countryCard;
    if (detailContent.dataset.country === slug && !detailCard.classList.contains("hidden")) {
      syncRegionsButton();
      syncAnthem();
      return;
    }
    const country = (await loadCountries())?.[slug];
    if (countryCard !== slug || state.selectedId) return;
    if (!country) {
      detailCard.classList.add("hidden");
      return;
    }
    detailContent.dataset.country = slug;
    const split = ownAtlas(slug);
    const areas = (disputedAreas?.features || []).map((area) => area.properties).filter((area) => area.home === slug || area.also.includes(slug));
    const wikiUrl = countryArticle(country.article);
    const facts = [
      ["Capital", country.capital],
      ["People", country.people && `${countWords(country.people[0])} <small>(${country.people[1]})</small>`, true],
      ["Size", country.area && `${country.area.toLocaleString("en")} km²`],
      ["Languages", country.languages && country.languages.join(", ") + (country.moreLanguages ? ` and ${country.moreLanguages} more` : "")],
      ["Money", country.money?.join(", ")],
    ].filter(([, value]) => value);
    const sound = country.anthem;
    detailContent.innerHTML = `
      <div class="country-head"><h2 class="detail-title">${escapeHtml(country.name)} <button id="countryFavoriteBtn" class="heart-btn">${HEART}</button></h2></div>
      ${country.flag ? `<div class="country-flag"><img src="${escapeHtml(PhotoAddress.expand(country.flag).replace("/330px-", "/960px-"))}" alt="Flag of ${escapeHtml(country.name)}" /></div>` : ""}
      ${country.belongs ? `<p class="country-belongs">${escapeHtml(country.belongs)}</p>` : ""}
      ${country.status ? `<div class="detail-disputed"><b>Status</b>${escapeHtml(country.status)}</div>` : ""}
      ${areas.map((area) => `<div class="detail-disputed"><b>Disputed territory · ${escapeHtml(area.name)}</b>${escapeHtml(area.note)}</div>`).join("")}
      <p id="countryIntro" class="detail-summary"></p>
      <div class="country-actions">
        ${sound ? `<button id="anthemBtn" class="county-jump-btn" type="button" title="${escapeHtml(`${sound.name}, ${formatSeconds(sound.seconds)}`)}">▶ Anthem</button>` : ""}
        <button id="countryHistoryBtn" class="county-jump-btn" type="button">History</button>
        <button id="countryQuizBtn" class="county-jump-btn" type="button">Quiz</button>
        <button id="countryRegionsBtn" class="county-jump-btn" type="button"></button>
      </div>
      <div id="anthemPlayer" class="anthem-player hidden">
        <input class="anthem-slider" type="range" min="0" step="0.1" value="0" aria-label="Position in the anthem" />
        <span class="anthem-time"></span>
      </div>
      <p id="anthemNote" class="country-anthem hidden" role="status"></p>
      <dl class="country-facts">${facts.map(([name, value, isHtml]) => `<dt>${name}</dt><dd>${isHtml ? value : escapeHtml(value)}</dd>`).join("")}</dl>
      <div id="countryBest" class="country-best"></div>
      <div class="detail-links">
        <a class="ext-link-btn wiki-btn" href="${escapeHtml(wikiUrl)}" target="_blank" rel="noopener noreferrer">Wikipedia ↗</a>
        <a class="ext-link-btn google-btn" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(country.name)}" target="_blank" rel="noopener noreferrer">Google Maps ↗</a>
      </div>`;
    detailCard.classList.remove("hidden");
    detailCard.scrollTop = 0;
    document.getElementById("anthemBtn")?.addEventListener("click", () => (anthem ? stopAnthem() : playAnthem(slug, sound)));
    bindAnthemSlider(document.querySelector("#anthemPlayer .anthem-slider"));
    syncAnthem();
    const asFavorite = countryFavorite(slug, country);
    document.getElementById("countryFavoriteBtn").addEventListener("click", () => toggleFavorite(asFavorite, () => countryFavorite(slug, country)));
    syncHeart(asFavorite, document.getElementById("countryFavoriteBtn"));
    document.getElementById("countryHistoryBtn").addEventListener("click", () => startHistory());
    document.getElementById("countryQuizBtn").addEventListener("click", () => startQuiz(split ? `regions:${split}:all-${split}` : "view"));
    document.getElementById("countryRegionsBtn").addEventListener("click", () => {
      const regions = regionsSwitch();
      if (regions) goTo(regions.atlas, regions.slug, { keepFilters: true });
    });
    syncRegionsButton();

    resolveWikipediaInfo({ id: `country-${slug}`, name: country.name, wikipediaUrl: wikiUrl }).then(({ extract }) => {
      const intro = document.getElementById("countryIntro");
      if (extract && intro && countryCard === slug) intro.textContent = shortIntro(extract);
    });
    await photoFile;
    if (countryCard !== slug || state.selectedId) return;
    const best = [...(state.region.landmarks || [])]
      .filter((item) => knownPhoto(item)?.img && !disputedAreaOf(item)?.properties.also.includes(slug))
      .sort((a, b) => b.notability - a.notability)
      .slice(0, 6);
    const holder = document.getElementById("countryBest");
    holder.innerHTML = best
      .map((item) => `<button type="button" data-id="${escapeHtml(item.id)}" title="${escapeHtml(item.name)}"><img src="${escapeHtml(knownPhoto(item).img)}" alt="" loading="lazy" /><span>${escapeHtml(item.name)}</span></button>`)
      .join("");
    holder.querySelectorAll("button").forEach((button) => {
      button.querySelector("img").addEventListener("error", () => button.remove());
      button.addEventListener("click", () => selectLandmark(button.dataset.id, true));
    });
  }

  // The card stays as it is, with its anthem, when the same country is shown by region or as a whole again
  function syncRegionsButton() {
    const button = document.getElementById("countryRegionsBtn");
    const label = regionsSwitch()?.label;
    button.textContent = label || "";
    button.classList.toggle("hidden", !label);
  }

  const formatSeconds = (seconds) => `${Math.floor(Math.round(seconds) / 60)}:${String(Math.round(seconds) % 60).padStart(2, "0")}`;

  // Only ever starts with a click. It then plays on, whatever is opened, until it ends, is stopped, or another country is chosen
  function playAnthem(slug, sound) {
    stopSpeaking();
    const audio = new Audio(sound.url);
    const now = { audio, sound, slug, dragging: false };
    anthem = now;
    anthemOf = slug;
    const failed = () => {
      if (anthem !== now) return;
      stopAnthem();
      const note = document.getElementById("anthemNote");
      if (!note) return;
      note.textContent = "The recording could not be played.";
      note.classList.remove("hidden");
    };
    ["timeupdate", "loadedmetadata"].forEach((type) => audio.addEventListener(type, () => anthem === now && !now.dragging && showAnthemTime(audio.currentTime)));
    audio.addEventListener("ended", () => anthem === now && stopAnthem());
    audio.addEventListener("error", failed);
    audio.play().catch(failed);
    syncAnthem();
  }

  function stopAnthem() {
    if (!anthem) return;
    anthem.audio.pause();
    anthem = null;
    syncAnthem();
  }

  // In the card of the country, and in the small player for when that is not in view
  function showAnthemTime(at) {
    const { audio, sound } = anthem;
    const length = Number.isFinite(audio.duration) ? audio.duration : sound.seconds;
    const time = `${formatSeconds(at)} / ${formatSeconds(length)}`;
    document.querySelectorAll(".anthem-slider").forEach((slider) => {
      slider.max = length;
      slider.value = at;
      slider.setAttribute("aria-valuetext", time);
    });
    document.querySelectorAll(".anthem-time").forEach((el) => (el.textContent = time));
  }

  // The sound moves when the slider is let go, not at each step on the way
  function bindAnthemSlider(slider) {
    slider.addEventListener("input", () => {
      if (!anthem) return;
      anthem.dragging = true;
      showAnthemTime(Number(slider.value));
    });
    slider.addEventListener("change", () => {
      if (!anthem) return;
      anthem.dragging = false;
      anthem.audio.currentTime = Number(slider.value);
    });
  }

  // The country, small in the corner, while its card is not open: closed, behind the card of a place, or during Play
  // history. There, and where cards of countries are switched off or would cover too much, only once its anthem was started
  const countryMini = document.getElementById("countryMini");
  const countryMiniCard = document.getElementById("countryMiniCard");
  const countryMiniAnthem = document.getElementById("countryMiniAnthem");
  const smallCountryCards = () => state.countryCards && !historyRun && !MOBILE_QUERY.matches;
  let anthemOf = null; // the country on screen, if its anthem was started
  let miniShown = "";

  async function syncAnthem() {
    const now = anthem;
    const cardOpen = !state.selectedId && Boolean(countryCard);
    const button = cardOpen && detailContent.dataset.country === countryCard && document.getElementById("anthemBtn");
    if (button) {
      const note = document.getElementById("anthemNote");
      button.textContent = now ? "■ Stop" : "▶ Anthem";
      document.getElementById("anthemPlayer").classList.toggle("hidden", !now);
      note.classList.toggle("hidden", !now);
      if (now) {
        const { name, page, maker, licence } = now.sound;
        note.innerHTML = `♪ ${escapeHtml(name)} · <a href="${escapeHtml(page)}" target="_blank" rel="noopener noreferrer">${escapeHtml([maker, licence].filter(Boolean).join(", "))}</a>`;
      }
    }
    if (now && !now.dragging) showAnthemTime(now.audio.currentTime);

    const wanted = () => {
      const slug = countryOnScreen();
      return slug && !(countryCard && !state.selectedId) && !quizRunning() && (anthemOf === slug || smallCountryCards()) ? slug : null;
    };
    const slug = wanted();
    const country = slug && (await loadCountries())?.[slug];
    if (slug !== wanted() || now !== anthem) return; // a later call shows what is right by now
    if (country) {
      const flag = countryMiniCard.querySelector("img");
      flag.classList.toggle("hidden", !country.flag);
      if (country.flag) flag.src = PhotoAddress.expand(country.flag).replace("/330px-", "/120px-");
      countryMiniCard.querySelector("b").textContent = country.name;
      countryMiniCard.disabled = Boolean(historyRun); // the show has cards of its own
      countryMiniAnthem.textContent = now ? "■ Stop" : "▶ Anthem";
      countryMiniAnthem.classList.toggle("hidden", !country.anthem);
      countryMiniAnthem.onclick = () => (anthem ? stopAnthem() : playAnthem(slug, country.anthem));
      countryMini.querySelector(".anthem-player").classList.toggle("hidden", !now);
    }
    countryMini.classList.toggle("hidden", !country);
    const shows = country ? `${slug} ${Boolean(now)}` : "";
    if (shows === miniShown) return;
    miniShown = shows;
    if (photosAtEdge && !historyRun) schedulePhotoPins(0); // they make room for it
  }

  countryMiniCard.addEventListener("click", () => {
    const slug = countryOnScreen();
    if (chosenCountry() !== slug) return goTo(state.atlas, state.meta.allSlug); // from one of its regions
    state.selectedId = null;
    countryCard = slug;
    savePrefs();
    renderAll();
  });
  bindAnthemSlider(countryMini.querySelector(".anthem-slider"));
  window.addEventListener("pagehide", stopAnthem);

  /* ---------------- FAVORITES (see favorites.js) ---------------- */

  const FAVORITES_KEY = "picture_atlas_favorites_v1";
  const HEART = favoritesBtn.querySelector(".heart").outerHTML;
  let favorites = [];
  let favoritesShown = null; // the places listed in the open panel, also those just removed, so that they can be put back
  let favoritesMessage = "";

  function readFavorites() {
    let text = null;
    try {
      text = localStorage.getItem(FAVORITES_KEY);
      favorites = text ? Favorites.fromJson(text).places : [];
    } catch (e) {
      console.warn("Favorites not readable:", e);
      favorites = [];
      if (text) localStorage.setItem(`${FAVORITES_KEY}_unreadable`, text); // not lost when new ones are saved
    }
  }

  // change gets the latest list, which another tab may have changed. False if the browser did not save it
  function changeFavorites(change) {
    readFavorites();
    const before = favorites;
    favorites = change(favorites);
    try {
      localStorage.setItem(FAVORITES_KEY, Favorites.toJson(favorites));
      favoritesMessage = "";
    } catch (e) {
      console.warn("Favorites not saved:", e);
      favorites = before;
      favoritesMessage = "Not saved: this browser does not let the page store anything, or its storage is full.";
      openFavorites();
      return false;
    }
    showFavorites();
    return true;
  }

  const favoriteKey = (place) => Favorites.key({ atlas: state.atlas, ...place }); // places on the map do not name their atlas
  const isFavorite = (place) => favorites.some((other) => favoriteKey(other) === favoriteKey(place));

  function syncHeart(place, btn = document.getElementById("favoriteBtn")) {
    if (!btn || !place) return;
    const on = isFavorite(place);
    btn.classList.toggle("is-favorite", on);
    btn.title = on ? "Remove from favorites" : "Add to favorites";
    btn.setAttribute("aria-label", btn.title);
    btn.setAttribute("aria-pressed", String(on));
  }

  function favoriteFrom(item, added) {
    const { atlas } = state;
    const extract = wikiImageCache.get(item.id)?.extract;
    return Favorites.fromItem(item, {
      atlas,
      atlasName: SPLIT_COUNTRIES[atlas],
      text: extract && item.summary.length < 130 && atlas !== "vegas" ? extract : item.summary, // as in the card
      photo: knownPhoto(item)?.img,
      tile: item.isExtra ? extraTileKey(item.lng, item.lat) : null,
      added,
    });
  }

  // The country itself, with its flag as the photo and the text of its card
  function countryFavorite(slug, { name, article, flag }) {
    const id = `country-${slug}`;
    const [lng, lat] = state.region.camera.center;
    const extract = wikiImageCache.get(id)?.extract;
    const wikipediaUrl = countryArticle(article);
    return {
      kind: "country", atlas: "world", slug, id, name, lat, lng, country: name, article: wikipediaUrl, wikipediaUrl,
      ...(extract && { text: shortIntro(extract) }),
      ...(flag && { photo: PhotoAddress.expand(flag) }),
      added: new Date().toISOString(),
    };
  }

  // The picture of a place may have changed since it was saved
  const withPhoto = (place) => (storedPhotos.has(place.id) ? { ...place, photo: storedPhotos.get(place.id) || undefined } : place);

  const withoutFavorite = (place) => (list) => list.filter((other) => favoriteKey(other) !== favoriteKey(place));

  // make gives what is kept of it: a place on the map, unless said otherwise
  function toggleFavorite(item, make = (added) => favoriteFrom(item, added)) {
    if (isFavorite(item)) return changeFavorites(withoutFavorite(item));
    const place = make(new Date().toISOString());
    if (!changeFavorites((list) => Favorites.merge(list, [place]))) return;
    if (wikiImageCache.has(item.id)) return;
    const { atlas } = state;
    // The text and photo of the card were still on their way
    resolveWikipediaInfo(item).then((res) => {
      if (res.retry || (state.atlas !== atlas && !Favorites.isCountry(item)) || !isFavorite(item)) return;
      const complete = { ...make(place.added), added: place.added };
      changeFavorites((list) => list.map((other) => (favoriteKey(other) === favoriteKey(item) ? complete : other)));
    });
  }

  // On the map a favorite has a heart at its dot, or on its photo
  const HEART_PATH = "M12 20.5 4.4 13a4.9 4.9 0 0 1 0-7 5 5 0 0 1 7 0l.6.6.6-.6a5 5 0 0 1 7 0 4.9 4.9 0 0 1 0 7z"; // as in the buttons

  function addFavoriteHearts() {
    if (!mlMap.hasImage("favorite-heart")) {
      const size = 48;
      const ctx = Object.assign(document.createElement("canvas"), { width: size, height: size }).getContext("2d");
      ctx.scale(size / 24, size / 24);
      const heart = new Path2D(HEART_PATH);
      Object.assign(ctx, { strokeStyle: "#ffffff", lineWidth: 3.4, lineJoin: "round", fillStyle: "#ef4461" });
      ctx.stroke(heart);
      ctx.fill(heart);
      mlMap.addImage("favorite-heart", ctx.getImageData(0, 0, size, size), { pixelRatio: 3 });
    }
    if (!mlMap.getSource("atlas-favorites")) mlMap.addSource("atlas-favorites", { type: "geojson", data: NO_FEATURES });
    if (!mlMap.getLayer("atlas-favorites")) {
      mlMap.addLayer({
        id: "atlas-favorites",
        type: "symbol",
        source: "atlas-favorites",
        layout: {
          "icon-image": "favorite-heart",
          "icon-size": ["interpolate", ["linear"], ["zoom"], 2, 0.8, 8, 1.05],
          "icon-offset": [7, -7], // beside the dot, which keeps its colour
          "icon-allow-overlap": true,
          "icon-ignore-placement": true,
        },
      });
    }
    syncFavoriteHearts();
  }

  let sentHearts = null; // what the map has now

  function syncFavoriteHearts() {
    photoPins.forEach((pin) => pin.el.classList.toggle("is-saved", isFavorite(itemOf.get(pin.el))));
    if (!mlMap || !state.styleReady || !mlMap.getLayer("atlas-favorites")) return;
    const onPhotos = new Set([...photoPins.values()].map((pin) => favoriteKey(itemOf.get(pin.el))));
    const features = favorites
      .filter((place) => !Favorites.isCountry(place) && (!roundMap || place.lat <= PolarMap.EDGE) && !onPhotos.has(favoriteKey(place)))
      .map((place) => ({ type: "Feature", geometry: { type: "Point", coordinates: onMap(place) }, properties: { key: favoriteKey(place) } }));
    const sent = { text: JSON.stringify(features), source: mlMap.getSource("atlas-favorites") };
    if (sentHearts?.text !== sent.text || sentHearts.source !== sent.source) {
      setSourceData("atlas-favorites", { type: "FeatureCollection", features });
      sentHearts = sent;
    }
    mlMap.setLayoutProperty("atlas-favorites", "visibility", historyRun || quizRunning() ? "none" : "visible");
  }

  // A favorite can lie outside the country on screen, and then has a heart but no dot
  function openHeart(key) {
    const item = getMapLandmarks().find((other) => favoriteKey(other) === key);
    if (item) return pickOnMap(item.id);
    const place = favorites.find((other) => favoriteKey(other) === key);
    if (place) openFavorite(place);
  }

  function favoriteUrl({ kind, atlas, slug, id, tile, lat, lng }) {
    const hash = AtlasLinks.build({
      atlas,
      regionSlug: atlas === "vegas" ? null : slug,
      selectedId: kind === "country" ? null : id,
      placeTile: tile,
      camera: kind !== "country" && lat > PolarMap.EDGE ? { center: [lng, lat], zoom: 13, pitch: 0, bearing: 0 } : null,
    });
    return location.origin + location.pathname + hash;
  }

  // The heart in the bar, the one in the card, and the panel if it is open
  function showFavorites() {
    const known = findPlace(state.selectedId);
    syncHeart(known);
    syncFavoriteHearts();
    if (countryCard) syncHeart({ kind: "country", slug: countryCard }, document.getElementById("countryFavoriteBtn"));
    favoritesBtn.classList.toggle("is-favorite", favorites.length > 0);
    document.getElementById("favoritesCount").textContent = favorites.length || "";
    favoritesBtn.setAttribute("aria-label", `Favorites: ${favorites.length}`);
    favoritesPanel.classList.toggle("hidden", !favoritesShown);
    favoritesBtn.setAttribute("aria-expanded", String(Boolean(favoritesShown)));
    if (!favoritesShown) return;
    favoritesShown = Favorites.merge(favoritesShown, favorites);

    const scrolled = favoritesPanel.querySelector(".favorites-list")?.scrollTop || 0;
    const focused = favoritesPanel.contains(document.activeElement) ? document.activeElement.dataset.key : null;
    const rows = favoritesShown
      .map((place) => ({ place: withPhoto(place), on: isFavorite(place) }))
      .reverse() // the latest first
      .map(({ place, on }) => {
        const id = escapeHtml(favoriteKey(place));
        const where = Favorites.isCountry(place) ? "Country" : [place.region, place.country, place.year].filter(Boolean).join(" · ");
        const heartTitle = `${on ? "Remove from" : "Put back in"} favorites`;
        return `<div class="favorite${on ? "" : " removed"}">
          <button type="button" class="favorite-open" data-key="open ${id}" data-open="${id}">
            <span class="favorite-photo${Favorites.isCountry(place) ? " is-flag" : ""}">${place.photo ? `<img src="${escapeHtml(place.photo)}" alt="" loading="lazy" />` : ""}</span>
            <span><b>${escapeHtml(place.name)}</b><small>${escapeHtml(where)}</small></span>
          </button>
          <button type="button" class="heart-btn${on ? " is-favorite" : ""}" data-key="heart ${id}" data-heart="${id}" title="${heartTitle}" aria-label="${heartTitle}">${HEART}</button>
        </div>`;
      })
      .join("");
    const button = (action, text, title) => `<button type="button" class="action-btn" data-favorites="${action}" title="${title}">${text}</button>`;
    favoritesPanel.innerHTML = `
      <h2>Favorites</h2>
      <button type="button" class="quiz-close" data-favorites="close" title="Close (Esc)" aria-label="Close favorites">×</button>
      ${favoritesMessage ? `<p class="favorites-message" role="status">${escapeHtml(favoritesMessage)}</p>` : ""}
      ${rows ? `<div class="favorites-list">${rows}</div>` : "<p>None yet. Open a place or a country and press the heart beside its name.</p>"}
      <div class="favorites-foot">
        <p>Kept in this browser only. Export them as JSON to have a copy, or to load them on another computer.</p>
        <div>
          ${
            favorites.length
              ? button("text", "Text", "Save the list as a text file") +
                button("json", "JSON", "Save the list as a file that you can load here again, or open in a map program (GeoJSON)") +
                button("print", "Print / PDF", "Open a page with photos, to print or to save as PDF")
              : ""
          }
          ${button("load", "Load…", "Add the places from a JSON file that was saved here")}
        </div>
      </div>`;
    const list = favoritesPanel.querySelector(".favorites-list");
    if (list) list.scrollTop = scrolled;
    if (focused) [...favoritesPanel.querySelectorAll("[data-key]")].find((el) => el.dataset.key === focused)?.focus({ preventScroll: true });
  }

  function openFavorites() {
    if (quiz) stopQuiz();
    setOptionsOpen(false);
    favoritesShown ||= [];
    showFavorites();
  }

  function closeFavorites() {
    if (!favoritesShown) return;
    favoritesShown = null;
    favoritesMessage = "";
    showFavorites();
  }

  // Stays in the region on show if the place is listed there, also under the id of another atlas
  async function openFavorite(place) {
    closeFavorites();
    if (Favorites.isCountry(place)) {
      if (!(await goToPlace(place.atlas, place.slug, {}))) return;
      state.selectedId = null;
      countryCard = place.slug; // also where cards of countries do not open by themselves
      savePrefs();
      renderAll();
      return;
    }
    const wanted = favoriteKey(place);
    const find = (items) => items.find((item) => favoriteKey(item) === wanted);
    const listed = find(getFilteredLandmarks(true));
    if (listed) {
      stopTour();
      selectLandmark(listed.id, true);
    } else if (await goToPlace(place.atlas, place.slug, place)) {
      const item = findPlace(place.id) || find(state.landmarks);
      if (item) selectLandmark(item.id, true);
      else flyToLandmark(place); // no longer in the atlas
    }
  }

  function saveFile(name, type, text) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([text], { type }));
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  }

  // In a tab of its own, which prints as soon as the photos are there
  async function printFavorites() {
    const page = window.open("", "_blank");
    if (!page) {
      favoritesMessage = "The browser blocked the page to print. Allow pop-ups for this site, then try again.";
      showFavorites();
      return;
    }
    page.document.body.textContent = "Preparing your page…";
    const printed = favorites.map(withPhoto);
    const credits = await resolvePhotoCredits(printed.map(({ photo }) => photo).filter(Boolean), 6000);
    if (page.closed) return;
    const creditOf = ({ photo }) => credits.has(photo) && { ...credits.get(photo), label: PhotoAddress.labelOf(photo) };
    page.document.open();
    page.document.write(Favorites.toPage(printed, favoriteUrl, new Date(), creditOf));
    page.document.close();
    const photos = [...page.document.images].map(
      (img) =>
        new Promise((resolve) => {
          const failed = () => {
            img.classList.add("failed");
            resolve();
          };
          if (img.complete) return img.naturalWidth ? resolve() : failed();
          img.onload = resolve;
          img.onerror = failed;
        })
    );
    await Promise.race([Promise.all(photos), new Promise((resolve) => setTimeout(resolve, 10000))]);
    if (!page.closed) page.print();
  }

  const favoritesFile = document.createElement("input");
  favoritesFile.type = "file";
  favoritesFile.accept = ".json,.geojson,application/json,application/geo+json";
  favoritesFile.addEventListener("change", async () => {
    const [file] = favoritesFile.files;
    favoritesFile.value = ""; // so that the same file can be chosen again
    if (!file) return;
    let message;
    try {
      const { places, skipped } = Favorites.fromJson(await file.text());
      const usable = places.filter((place) => VALID_ATLASES.includes(place.atlas));
      const before = favorites.length;
      if (!changeFavorites((list) => Favorites.merge(list, usable))) return;
      const added = favorites.length - before;
      const ignored = skipped + places.length - usable.length;
      message = `${added} added${usable.length > added ? `, ${usable.length - added} already here` : ""}${ignored ? `, ${ignored} not usable` : ""}.`;
    } catch (e) {
      console.warn("Favorites file not loaded:", e);
      message = "That is not a favorites file from Picture Atlas.";
    }
    favoritesMessage = message;
    openFavorites();
  });

  favoritesBtn.addEventListener("click", () => (favoritesShown ? closeFavorites() : openFavorites()));
  favoritesPanel.addEventListener("error", (e) => e.target.remove(), { capture: true }); // a photo that is gone
  favoritesPanel.addEventListener("click", (e) => {
    const { open, heart, favorites: action } = e.target.closest("button")?.dataset || {};
    const chosen = favoritesShown?.find((place) => favoriteKey(place) === (open || heart));
    if (open && chosen) openFavorite(chosen);
    if (heart && chosen) changeFavorites(isFavorite(chosen) ? withoutFavorite(chosen) : (list) => Favorites.merge(list, [chosen]));
    const name = `picture-atlas-favorites-${new Date().toLocaleDateString("sv")}`; // 2026-12-24
    if (action === "text") saveFile(`${name}.txt`, "text/plain;charset=utf-8", Favorites.toText(favorites, favoriteUrl, new Date()));
    if (action === "json") saveFile(`${name}.json`, "application/json", Favorites.toJson(favorites, favoriteUrl));
    if (action === "print") printFavorites();
    if (action === "load") favoritesFile.click();
    if (action === "close") {
      closeFavorites();
      favoritesBtn.focus({ preventScroll: true });
    }
  });
  document.addEventListener("pointerdown", (e) => {
    if (!e.target.closest("#favoritesPanel, #favoritesBtn")) closeFavorites();
  });
  window.addEventListener("storage", (e) => {
    if (e.key !== FAVORITES_KEY) return; // changed in another tab
    readFavorites();
    showFavorites();
  });

  /* ---------------- TODAY'S LANDMARK ---------------- */

  // days.json has a place for each day of the year, with what happened there on that date. A card shows it until it
  // has been visited or closed. The button in the bar always leads to it.
  const todayBtn = document.getElementById("todayBtn");
  const todayCard = document.getElementById("todayCard");
  let today = null; // { date, dateText, tile, id, name, region, text }

  async function loadToday() {
    const now = new Date();
    const date = now.toLocaleDateString("sv"); // 2026-12-24
    if (today?.date === date) return;
    const days = await fetchJson(DAYS_URL).catch((e) => console.warn("Today's landmark not loaded:", e));
    const entry = days?.find(({ day }) => day === date.slice(5));
    if (!entry) return;
    const month = now.toLocaleDateString("en-GB", { month: "short" }).slice(0, 3);
    const dateText = now.toLocaleDateString("en-GB", { day: "numeric", month: "long" });
    today = { ...entry, date, dateText, tile: `<i>${month}</i>${now.getDate()}` };
    showToday();
    if (state.selectedId === entry.id) renderDetailCard(); // opened before its date was known
    await fetchStoredPhotos("world", entry.region);
    showToday();
  }

  function showToday() {
    const shown = state.todaySeen !== today.date;
    todayBtn.classList.remove("hidden");
    todayBtn.querySelector(".today-tile").innerHTML = today.tile;
    todayBtn.title = `Today's landmark, ${today.dateText}: ${today.name}. Shortcut: T`;
    todayBtn.setAttribute("aria-label", todayBtn.title);
    const changed = todayCard.classList.contains("hidden") === shown;
    todayCard.classList.toggle("hidden", !shown);
    if (shown) {
      const photo = storedPhotos.get(today.id);
      todayCard.innerHTML = `
        <button type="button" class="today-open">
          <span class="today-photo">${photo ? `<img src="${escapeHtml(photo)}" alt="" />` : ""}<span class="today-tile" aria-hidden="true">${today.tile}</span></span>
          <span class="today-text"><small>Today's landmark</small><strong>${escapeHtml(today.name)}</strong>${escapeHtml(today.text || `The landmark for ${today.dateText}.`)}</span>
        </button>
        <button type="button" class="close-btn" title="Close. It stays in the bar at the top" aria-label="Close today's landmark">×</button>`;
    }
    if (changed && mlMap) schedulePhotoPins(); // the photos on the map make room for the card
  }

  function markTodaySeen() {
    if (state.todaySeen === today.date) return;
    state.todaySeen = today.date;
    savePrefs();
    showToday();
  }

  async function goToday() {
    await loadToday(); // the date may have changed since
    if (!today) return;
    const { id } = today;
    const slug = id.startsWith("antarctica-") ? "antarctica" : "all-world"; // the first has its own map
    if (await flyToOneOf(slug, () => findPlace(id))) markTodaySeen();
  }

  todayBtn.addEventListener("click", goToday);
  todayCard.addEventListener("error", (e) => e.target.remove(), { capture: true }); // a photo that is gone
  todayCard.addEventListener("click", (e) => {
    if (e.target.closest(".close-btn")) markTodaySeen();
    else goToday();
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) loadToday();
  });

  /* ---------------- SURPRISE ME ---------------- */

  // Any place that is worth a visit and not one that everybody knows

  const surpriseBtn = document.getElementById("surpriseBtn");
  const LITTLE_KNOWN = [35, 110]; // notability
  const NO_SURPRISE = /stadi|arena|airport|\bmall\b|shopping|hotel|office|headquarters|embassy|cemetery|prison|camp\b|massacre|genocide|holocaust|memorial|hospital|\bbank\b|railway|bus station|power (plant|station)|skyscraper|sports|residence of|proposed|planned|under construction/i;
  const surprised = new Set(); // ids shown on this visit

  function randomPlace() {
    const [least, most] = LITTLE_KNOWN;
    const fits = state.landmarks.filter(
      (item) =>
        item.notability >= least &&
        item.notability < most &&
        !surprised.has(item.id) &&
        item.id !== today?.id &&
        /\.jpe?g/i.test(storedPhotos.get(item.id) || "") && // not a logo, map or drawing
        !NO_SURPRISE.test(`${item.name} ${item.condition}`)
    );
    // Large countries have many more places, so theirs come up more often, but not by as much
    const byCountry = new Map();
    fits.forEach((item) => byCountry.set(item.regionSlug, [...(byCountry.get(item.regionSlug) || []), item]));
    const countries = [...byCountry.values()];
    let at = Math.random() * countries.reduce((sum, places) => sum + Math.sqrt(places.length), 0);
    const places = countries.find((list) => (at -= Math.sqrt(list.length)) <= 0) || countries.at(-1) || [];
    return places[Math.floor(Math.random() * places.length)];
  }

  // To one place in the world, wherever the map is now. choose gets it once the places are there
  async function flyToOneOf(slug, choose) {
    if (surpriseBtn.disabled || !mlMap) return null;
    surpriseBtn.disabled = todayBtn.disabled = true;
    try {
      if (state.orbiting) setOrbiting(false);
      closeFavorites();
      setOptionsOpen(false);
      if (!(await goToPlace("world", slug, {}, { keepCamera: slug === "all-world" }))) return null;
      const item = await choose();
      if (!item) return null;
      selectLandmark(item.id);
      if (!roundMap) flyFar(item);
      return item;
    } finally {
      surpriseBtn.disabled = todayBtn.disabled = false;
    }
  }

  async function surpriseMe() {
    const item = await flyToOneOf("all-world", () => photoFile.then(randomPlace));
    if (item) surprised.add(item.id);
  }

  // The middle of the part of the map that the open card leaves free
  function offsetBesideCard() {
    const map = mlMap.getContainer().getBoundingClientRect();
    const card = detailCard.getBoundingClientRect();
    return MOBILE_QUERY.matches || !card.width ? mobileFlyOffset() : [(card.left - map.right) / 2, 0];
  }

  // Over the globe to a place that can be anywhere
  function flyFar(item) {
    flyKeepingView(item, {
      center: onMap(item),
      zoom: item.category === "natural" ? 10.5 : 13,
      pitch: state.is3D ? 50 : 0,
      bearing: 0,
      offset: offsetBesideCard(),
      duration: 4500,
    });
  }

  surpriseBtn.addEventListener("click", surpriseMe);

  /* ---------------- HOVER (SHORT DWELL) & SELECTION ---------------- */

  function cancelHoverPreview() {
    if (hoverTimer) {
      clearTimeout(hoverTimer);
      hoverTimer = null;
    }
    pendingHoverId = null;
  }

  function previewLandmark(id) {
    // Touch taps also fire mouseenter; previewing then makes Safari swallow the first tap
    if (!state.hoverCards || tourActive || !HOVER_QUERY.matches || lastPointerType === "touch") {
      cancelHoverPreview();
      return;
    }
    if (!id || id === state.selectedId) {
      cancelHoverPreview();
      return;
    }
    if (pendingHoverId === id) return;
    cancelHoverPreview();
    pendingHoverId = id;
    hoverTimer = setTimeout(() => {
      hoverTimer = null;
      pendingHoverId = null;
      if (id === state.selectedId) return;
      state.selectedId = hovered = id;
      updateSelectionVisualsOnly();
      renderDetailCard();
      updateAddress();
    }, HOVER_DELAY_MS);
  }

  function updateSelectionVisualsOnly() {
    photoPins.forEach((pin, id) => [pin.el, pin.group].forEach((el) => el?.classList.toggle("selected", id === state.selectedId)));
    landmarkListEl.querySelectorAll(".landmark-item").forEach((el) => {
      el.classList.toggle("selected", el.dataset.id === state.selectedId);
    });
    if (state.usingGpuPoints) {
      showSelectionOnPins();
    } else {
      mlMarkers.forEach((marker, id) => {
        const el = marker.getElement();
        const active = id === state.selectedId;
        el.classList.toggle("selected", active);
        const pin = el.querySelector(".atlas-pin");
        if (pin) pin.classList.toggle("selected", active);
      });
    }
  }

  function selectLandmark(id, shouldFly = false, fromTour = false) {
    if (!fromTour) pauseTour();
    cancelHoverPreview();
    hovered = null;
    state.selectedId = id;
    savePrefs();
    const item = findPlace(id);
    updateSelectionVisualsOnly();
    syncThumbStripSelection();
    scheduleLabelLayout();
    renderDetailCard();
    schedulePhotoPins();
    if (item && shouldFly) flyToLandmark(item, !roundMap); // the round map first shows where it is
  }

  // A click on a place on the map. The map stays still when the place is well in view, and else brings it to the middle of the free part
  const NEAR_EDGE = 0.12; // as a share of the map

  function pickOnMap(id) {
    selectLandmark(id);
    const item = findPlace(id);
    if (!item || !mlMap || roundMap || MOBILE_QUERY.matches || state.orbiting || mlMap.isMoving()) return;
    const map = mlMap.getContainer().getBoundingClientRect();
    const card = detailCard.getBoundingClientRect();
    const right = card.width ? card.left - map.left : map.width;
    const { x, y } = mlMap.project(nearestCopy(onMap(item), mlMap.getCenter().lng));
    const [marginX, marginY] = [map.width * NEAR_EDGE, map.height * NEAR_EDGE];
    if (x > marginX && x < right - marginX / 2 && y > marginY && y < map.height - marginY) return;
    const listed = Boolean(state.viewIds?.has(id));
    if (listed) clearTimeout(viewTimer);
    mlMap.easeTo({ center: nearestCopy(onMap(item), mlMap.getCenter().lng), offset: [(right - map.width) / 2, 0], duration: 700 }, { keepView: listed });
  }

  function renderAll() {
    updateAddress();
    syncFiltersButton();
    const visible = getFilteredLandmarks();
    renderLandmarkList(visible);
    renderThumbStrip(visible);
    const onMap = state.viewOnly || state.extras.length ? getMapLandmarks() : visible;
    prunePhotoPins(onMap);
    renderMapMarkers(onMap);
    schedulePhotoPins();
    renderEraChips();
    renderTimelineTicksAndDots();
    renderTimelineHeader();
    renderDetailCard();
  }

  /* ---------------- ATLAS & REGION LOADING ---------------- */

  const bordersOnTheWay = new Map();
  const roughBorders = new Set(); // atlases of which only the light borders are there
  const bordersUrl = (atlas, light = roughBorders.has(atlas)) => `/api/atlas/${encodeURIComponent(atlas)}/borders${light ? "-light" : ""}?v=10`;
  const DETAIL_ZOOM = 3.5; // from here on the difference shows. See LIGHT_DEGREES in scripts/build_borders.py

  // The detailed borders of the world are 3.4 MB, so they wait until they are needed
  async function loadDetailedBorders() {
    if (state.atlas !== "world" || !roughBorders.has("world") || roundMap || mlMap.getZoom() < DETAIL_ZOOM) return;
    await ensureAtlasBordersLoaded("world", true);
    if (state.atlas === "world" && !roughBorders.has("world")) updateBordersAndOverlays();
  }

  async function ensureAtlasBordersLoaded(atlas, detailed = false) {
    if (atlas === "vegas") {
      state.bordersByAtlas.set("vegas", { type: "FeatureCollection", features: [] });
      state.regionLabelsByAtlas.set("vegas", { type: "FeatureCollection", features: [] });
      return;
    }
    if (state.bordersByAtlas.has(atlas) && !(detailed && roughBorders.has(atlas))) return;
    const light = atlas === "world" && !detailed;
    const key = `${atlas}${light ? " light" : ""}`;
    if (!bordersOnTheWay.has(key)) {
      const load = async () => {
        try {
          const geo = await fetchJson(bordersUrl(atlas, light));
          if (light && state.bordersByAtlas.has(atlas)) return; // the detailed ones were faster
          roughBorders[light ? "add" : "delete"](atlas);
          state.bordersByAtlas.set(atlas, geo);
          state.regionLabelsByAtlas.set(atlas, computeRegionLabelGeoJson(geo));
        } catch (e) {
          console.warn("Borders load error:", e);
        } finally {
          bordersOnTheWay.delete(key);
        }
      };
      bordersOnTheWay.set(key, load());
    }
    await bordersOnTheWay.get(key);
  }

  const regionUrl = (atlas, slug) => `/api/atlas/${encodeURIComponent(atlas)}/region/${encodeURIComponent(slug)}?v=21`;

  const areaText = (km2) => `${km2 < 10 ? km2 : Math.round(km2).toLocaleString("en")} km²`;

  function populateRegionSelect(meta) {
    if (state.atlas === "vegas") {
      regionPickerRow.classList.add("hidden");
      return;
    }
    regionPickerRow.classList.remove("hidden");

    const overviewHtml = `<optgroup label="Overview (${escapeHtml(meta.title)})">${meta.overviews
      .map((o) => `<option value="${escapeHtml(o.slug)}">${escapeHtml(o.name)}</option>`)
      .join("")}</optgroup>`;
    const bySize = meta.grouped.flatMap((g) => g.items).sort((a, b) => a.area - b.area);
    const sizesHtml = `<optgroup label="Smallest first (${bySize.length})">${bySize
      .map((r) => `<option value="${escapeHtml(r.slug)}">${escapeHtml(r.name)} · ${areaText(r.area)}</option>`)
      .join("")}</optgroup>`;
    const groupsHtml = meta.grouped
      .map(
        (g) =>
          `<optgroup label="${escapeHtml(g.group)} (${g.count})">${g.items
            .map((r) => `<option value="${escapeHtml(r.slug)}">${escapeHtml(r.name)} (${r.count})</option>`)
            .join("")}</optgroup>`
      )
      .join("");
    regionSelect.innerHTML = overviewHtml + (state.regionsBySize ? sizesHtml : groupsHtml);
    regionOrderBtn.textContent = state.regionsBySize ? "Size" : "A–Z";
    regionOrderBtn.title = state.regionsBySize ? "The list starts with the smallest. Click for A to Z" : "The list is in A to Z order. Click for the smallest first";
    regionOrderBtn.classList.toggle("is-active", state.regionsBySize);
  }

  const loadErrorEl = document.getElementById("loadError");
  let retryLoad = null;

  // The app stays on what it showed before, and offers to try again
  function showLoadError(error, retry) {
    console.warn("Load error:", error);
    retryLoad = retry;
    loadErrorEl.classList.remove("hidden");
  }

  document.getElementById("loadRetryBtn").addEventListener("click", () => {
    loadErrorEl.classList.add("hidden");
    retryLoad?.();
  });

  async function switchAtlas(atlas, startRegionSlug = null, isInitialLoad = false, opts = {}) {
    const seq = ++navSeq;
    cancelHoverPreview();

    let meta;
    let firstRegion = null;
    try {
      const borders = ensureAtlasBordersLoaded(atlas);
      if (isInitialLoad) {
        // Ask for the places straight away, and do not wait for the borders: they are drawn when they come in
        const slug = (state.savedAtlas === atlas && state.savedRegionSlug) || startRegionSlug || (atlas === "vegas" ? "strip" : `all-${atlas}`);
        firstRegion = { slug, data: fetchJson(regionUrl(atlas, slug)).catch(() => null) };
        loadStoredPhotos(atlas, slug);
        borders.then(() => {
          if (state.atlas === atlas && state.region) updateBordersAndOverlays();
        });
      }
      [meta] = await Promise.all([fetchJson(`/api/atlas/${encodeURIComponent(atlas)}/meta?v=19`), isInitialLoad ? null : borders]);
    } catch (e) {
      if (seq !== navSeq) return;
      if (state.region && state.atlas !== "vegas") regionSelect.value = state.region.slug;
      showLoadError(e, () => switchAtlas(atlas, startRegionSlug, isInitialLoad, opts));
      return;
    }
    if (seq !== navSeq) return;

    const atlasChanged = state.atlas !== atlas;
    state.atlas = atlas;
    if (atlasChanged && !isInitialLoad && !(opts.keepFilters && atlas !== "vegas")) {
      state.filter = "all";
      state.placeGroup = "all";
      state.eraFilter = "all";
      state.selectedId = null;
      state.search = "";
      searchInput.value = "";
    }

    state.meta = meta;
    state.timelineStops = meta.timelineStops || [];
    if (isInitialLoad && link && link.year !== null) state.sliderPos = Math.round(yearToPos(link.year));
    state.year = isInitialLoad && link && link.year !== null ? link.year : posToYear(state.sliderPos);

    // Update Atlas-specific UI labels
    const icons = { world: "✦", us: "★", uk: "♜", vegas: "♦" };
    brandMark.textContent = icons[atlas] || "❖";
    regionTotalPill.textContent =
      atlas === "vegas" ? `${meta.totalLandmarks} Sites` : `${meta.regionCount} ${meta.unitPlural}`;

    const isVegas = atlas === "vegas";
    regionNamesBtn.classList.toggle("hidden", isVegas);
    bordersBtn.classList.toggle("hidden", isVegas);
    terrainBtn.classList.toggle("hidden", isVegas);
    top3UnitBtn.classList.toggle("hidden", isVegas);

    if (!isVegas) {
      const capUnit = meta.unit.charAt(0).toUpperCase() + meta.unit.slice(1);
      regionNamesBtn.textContent = `${capUnit} Names`;
      top3UnitBtn.textContent = `Top 3 / ${meta.unit}`;
    } else if (state.rankMode === "top3-unit") {
      state.rankMode = "auto";
    }

    populateRegionSelect(meta);
    renderFilterPills();
    syncToolbarFromState();

    const validSlugs = new Set(Array.from(regionSelect.options).map((o) => o.value));
    const targetSlug =
      startRegionSlug && (isVegas || validSlugs.has(startRegionSlug))
        ? startRegionSlug
        : isInitialLoad && state.savedAtlas === atlas && state.savedRegionSlug && (isVegas || validSlugs.has(state.savedRegionSlug))
        ? state.savedRegionSlug
        : meta.allSlug;

    const fetched = firstRegion?.slug === targetSlug ? firstRegion.data : null;
    await loadRegion(targetSlug, { ...opts, isInitialLoad, fetched });
  }

  async function loadRegion(slug, opts = {}) {
    stopTour();
    const seq = ++navSeq;
    const isInitialLoad = Boolean(opts.isInitialLoad);
    loadStoredPhotos(state.atlas, slug);
    let data;
    try {
      data = (await opts.fetched) || (await fetchJson(regionUrl(state.atlas, slug)));
      if (slug === ROUND_SLUG) await ensureAtlasBordersLoaded(state.atlas, true); // the round map is drawn from them
      data = await withDisputedPlaces(data);
    } catch (e) {
      if (seq !== navSeq) return;
      if (state.region && state.atlas !== "vegas") regionSelect.value = state.region.slug;
      showLoadError(e, () => loadRegion(slug, opts));
      return;
    }
    const whole = state.viewOnly ? await loadWholeAtlas() : null;
    const tiles = isInitialLoad ? [] : await extraTilesInView();
    if (seq !== navSeq) return;
    loadErrorEl.classList.add("hidden");
    const replay = historyRun && clearHistory(); // Play history goes on with the places of the new region
    state.region = data;
    state.landmarks = (state.viewOnly && whole) || data.landmarks || [];
    state.extras = [];
    state.eras = data.eras || [];
    state.listLimit = 120;

    if (!isInitialLoad) {
      state.selectedId = null;
      state.eraFilter = "all";
    } else {
      if ((!link && state.savedRegionSlug !== data.slug) || !state.landmarks.some((x) => x.id === state.selectedId)) state.selectedId = null;
      if (!state.eras.some((era) => era.id === state.eraFilter)) state.eraFilter = "all";
    }
    // Lesser places that are on the map and belong to the new region too stay there
    if (slug !== ROUND_SLUG) state.extras = extrasToShow(tiles);

    if (state.atlas !== "vegas") regionSelect.value = data.slug;
    regionTitleEl.textContent = data.name;
    regionTotalPill.classList.toggle("hidden", state.atlas === "world"); // the line below says it, and long names need the room
    regionTaglineEl.textContent = regionTagline();
    syncTitle();
    const linkCamera = isInitialLoad && link?.camera;
    const savedCamera =
      isInitialLoad && state.savedAtlas === state.atlas && state.savedRegionSlug === data.slug && !linkCamera && state.savedCamera;
    const flatCloseUp = linkCamera ? link.flat : savedCamera && !savedCamera.round;
    const otherMap = setRoundMap(hasRoundMap() && !flatCloseUp);
    updateAtlasTabsUI();
    updateTrail();
    if (countryOnScreen() !== anthemOf) {
      anthemOf = null;
      stopAnthem();
    }
    updateSidebarToggle();

    ownCamera = { pitch: 44, ...regionCamera(data) };
    const cam = linkCamera
      ? { ...linkCamera, center: roundMap ? PolarMap.project(linkCamera.center) : linkCamera.center }
      : savedCamera || { ...regionCamera(data), bearing: 0 };
    // Picking a region on the map focuses it, unless already zoomed in to street level there
    const keepCamera = Boolean(replay || opts.keepCamera || (opts.focus && mlMap && mlMap.getZoom() > cam.zoom + 1.5));

    if (mlMap && state.styleReady) {
      applyTerrain();
      updateBordersAndOverlays();
    }
    initMap(cam, !keepCamera, otherMap);
    refreshExtras(); // does nothing while the camera flies; moveend follows
    viewHeld = false;
    // While the camera flies to the new region, list all of it; moveend then narrows it to the view
    state.viewIds = state.viewOnly && !mlMap.isMoving() ? findIdsInView() : null;
    if (isInitialLoad && link) linkShown = { ...state };
    // On a phone it would cover the map, and is one tap away
    if (!isInitialLoad) countryCard = state.countryCards && !replay && !MOBILE_QUERY.matches ? chosenCountry() : null;
    savePrefs();
    renderAll();
    if (replay) startHistory(replay);

    // A link to one of the lesser places, which only load for the area on screen
    if (isInitialLoad && link?.selectedId && link.placeTile && !state.selectedId) {
      await loadExtraTile(link.placeTile);
      if (seq === navSeq && !state.selectedId && findPlace(link.selectedId)) selectLandmark(link.selectedId);
    }
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  /* ---------------- EVENT LISTENERS ---------------- */

  document.querySelectorAll("button.atlas-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      const targetAtlas = btn.dataset.atlas;
      const startSlug = btn.dataset.start;
      if (targetAtlas === state.atlas) {
        loadRegion(startSlug);
      } else {
        switchAtlas(targetAtlas, startSlug, false);
      }
    });
  });

  regionSelect.addEventListener("change", (e) => loadRegion(e.target.value));
  const stepRegion = (delta) => {
    let opts = Array.from(regionSelect.options).map((o) => o.value);
    if (!opts.length) return;
    // By size, the arrows go from the whole map straight to the smallest
    if (state.regionsBySize) opts = opts.filter((slug) => slug === regionSelect.value || !slug.startsWith("group-"));
    const cur = opts.indexOf(regionSelect.value);
    loadRegion(opts[(cur + delta + opts.length) % opts.length]);
  };
  prevRegionBtn.addEventListener("click", () => stepRegion(-1));
  nextRegionBtn.addEventListener("click", () => stepRegion(1));
  regionOrderBtn.addEventListener("click", () => {
    const current = regionSelect.value;
    state.regionsBySize = !state.regionsBySize;
    populateRegionSelect(state.meta);
    regionSelect.value = current;
    savePrefs();
  });

  document.querySelectorAll(".style-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.mapStyle = btn.dataset.style;
      document.querySelectorAll(".style-btn").forEach((b) => b.classList.toggle("active", b.dataset.style === state.mapStyle));
      savePrefs();
      reloadMapStyle();
    });
  });

  function reloadMapStyle() {
    if (!mlMap) return;
    state.styleReady = false;
    // MapLibre 5 fails to draw the old terrain while the new style loads. style.load turns it on again
    if (mlMap.getTerrain()) mlMap.setTerrain(null);
    // diff: false, because a patched style never fires style.load and would lose our overlays
    mlMap.setStyle(getStyleConfig(state.mapStyle), { diff: false });
  }

  searchInput.addEventListener("input", (e) => {
    state.search = e.target.value.trim();
    renderAll();
  });

  document.querySelectorAll(".rank-pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.rankMode = btn.dataset.rank;
      if (state.rankMode !== "all") state.sortMode = "rank";
      state.listLimit = 120;
      syncToolbarFromState();
      savePrefs();
      renderAll();
    });
  });

  document.querySelectorAll(".sort-chip").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.sortMode = btn.dataset.sort;
      syncToolbarFromState();
      savePrefs();
      renderAll();
    });
  });

  async function setViewOnly(on) {
    viewHeld = false;
    state.viewOnly = on;
    syncViewOnly();
    const region = state.region;
    if (on) {
      const whole = await loadWholeAtlas();
      if (!state.viewOnly || region !== state.region) return; // switched off or moved on meanwhile
      if (whole) state.landmarks = whole;
    } else if (region) {
      state.landmarks = region.landmarks || [];
      state.extras = [];
    }
    regionTaglineEl.textContent = regionTagline();
    state.viewIds = on && mlMap ? findIdsInView() : null;
    state.listLimit = 120;
    savePrefs();
    renderAll();
    refreshExtras();
  }

  viewOnlyToggle.addEventListener("change", (e) => setViewOnly(e.target.checked));
  viewOnlyBtn.addEventListener("click", () => setViewOnly(!state.viewOnly));

  eraSlider.addEventListener("input", (e) => {
    state.sliderPos = Number(e.target.value);
    state.year = posToYear(state.sliderPos);
    state.timeMachine = true; // "All Eras" ends it
    savePrefs();
    renderAll();
  });

  detailCard.addEventListener("mouseenter", cancelHoverPreview);
  closeDetailBtn.addEventListener("click", () => {
    cancelHoverPreview();
    countryCard = state.selectedId && smallCountryCards() ? chosenCountry() : null; // back from a place to its country
    state.selectedId = null;
    savePrefs();
    renderAll();
    if (historyRun) closeHistoryCard();
  });

  regionNamesBtn.addEventListener("click", () => {
    const setting = namesSetting();
    state[setting] = !state[setting];
    regionNamesBtn.classList.toggle("is-active", state[setting]);
    if (state[setting] && !state.showBorders) {
      state.showBorders = true;
      bordersBtn.classList.toggle("is-active", true);
    }
    updateBordersAndOverlays();
    savePrefs();
  });

  bordersBtn.addEventListener("click", () => {
    state.showBorders = !state.showBorders;
    bordersBtn.classList.toggle("is-active", state.showBorders);
    updateBordersAndOverlays();
    savePrefs();
  });

  photosBtn.addEventListener("click", () => {
    state.showPhotos = !state.showPhotos;
    photosBtn.classList.toggle("is-active", state.showPhotos);
    savePrefs();
    updatePhotoPins();
  });

  hoverCardsBtn.addEventListener("click", () => {
    state.hoverCards = !state.hoverCards;
    syncHoverCards();
    cancelHoverPreview();
    savePrefs();
  });

  document.getElementById("countryFlagsBtn").addEventListener("click", () => {
    state.countryFlags = !state.countryFlags;
    // They belong to the names, so these come with them. The names can be switched off again on their own
    if (state.countryFlags) state.showRegionNames = state.showBorders = true;
    syncToolbarFromState();
    updateBordersAndOverlays();
    savePrefs();
  });
  document.getElementById("countryCardsBtn").addEventListener("click", () => {
    state.countryCards = !state.countryCards;
    syncCountryCards();
    openCountryCard(state.countryCards ? chosenCountry() : null); // shows at once what the switch does
    savePrefs();
  });

  labelsBtn.addEventListener("click", () => {
    state.showLabels = !state.showLabels;
    labelsBtn.classList.toggle("is-active", state.showLabels);
    document.getElementById("map").classList.toggle("hide-labels", !state.showLabels);
    if (mlMap && mlMap.getLayer("atlas-gpu-labels")) {
      mlMap.setLayoutProperty("atlas-gpu-labels", "visibility", state.showLabels ? "visible" : "none");
    }
    if (state.showLabels) scheduleLabelLayout();
    savePrefs();
  });

  terrainBtn.addEventListener("click", () => {
    state.terrainOn = !state.terrainOn;
    terrainBtn.classList.toggle("is-active", state.terrainOn);
    applyTerrain();
    savePrefs();
  });

  toggle3dBtn.addEventListener("click", () => {
    const wholeRegion = mlMap && state.region && !movedCamera();
    state.is3D = !isTilted();
    if (!state.is3D && state.orbiting) setOrbiting(false);
    update3DButton();
    savePrefs();
    if (wholeRegion && state.region.slug === "all-world") {
      ownCamera = { ...regionCamera(state.region), pitch: 0 };
      mlMap.easeTo({ ...ownCamera, bearing: 0, duration: 550 });
    } else if (mlMap) {
      mlMap.easeTo({ pitch: state.is3D && !spinsGlobe() ? 50 : 0, bearing: state.is3D ? mlMap.getBearing() : 0, duration: 550 });
    }
  });

  orbitBtn.addEventListener("click", () => setOrbiting(!state.orbiting));
  fitBtn.addEventListener("click", () => {
    if (state.orbiting) setOrbiting(false);
    if (!mlMap || !state.region) return;
    if (hasRoundMap()) return showRoundMap();
    const cam = regionCamera(state.region);
    mlMap.flyTo({
      center: cam.center,
      zoom: cam.zoom,
      pitch: state.is3D ? (state.region.slug === "all-world" ? 0 : mlMap.getPitch()) : 0,
      bearing: state.is3D ? mlMap.getBearing() : 0,
      duration: 900,
    });
  });

  northBtn.addEventListener("click", () => {
    if (state.orbiting) setOrbiting(false);
    if (mlMap) mlMap.easeTo({ bearing: 0, duration: 450 });
  });
  rotateLeftBtn.addEventListener("click", () => {
    if (state.orbiting) setOrbiting(false);
    if (mlMap) mlMap.easeTo({ bearing: mlMap.getBearing() - 30, duration: 380 });
  });
  rotateRightBtn.addEventListener("click", () => {
    if (state.orbiting) setOrbiting(false);
    if (mlMap) mlMap.easeTo({ bearing: mlMap.getBearing() + 30, duration: 380 });
  });
  tiltUpBtn.addEventListener("click", () => {
    if (!mlMap) return;
    const next = Math.min(75, mlMap.getPitch() + 14);
    mlMap.easeTo({ pitch: next, duration: 320 });
    if (!spinsGlobe()) state.is3D = next > 15;
    update3DButton();
  });
  tiltDownBtn.addEventListener("click", () => {
    if (!mlMap) return;
    const next = Math.max(0, mlMap.getPitch() - 14);
    mlMap.easeTo({ pitch: next, duration: 320 });
    if (!spinsGlobe()) state.is3D = next > 15;
    update3DButton();
  });

  /* ---------------- GLOBAL SEARCH & 3D GUIDED AUTO-TOUR ---------------- */
  const globalSearchResultsEl = document.getElementById("globalSearchResults");
  const tourBtn = document.getElementById("tourBtn");
  let globalSearchIndex = null;
  let globalSearchPromise = null;
  let tourActive = false;
  let tourTimer = null;
  let tourStops = [];
  let tourIdx = 0;

  // Every country and region that has places, once
  let searchRegions = [];
  const REGIONS_FOUND = 3; // at most, above the landmarks

  function regionsToSearch(rows) {
    const regions = new Map(rows.map(([atlas, slug, name]) => [`${atlas}/${slug}`, { atlas, slug, name, kind: atlas === "world" ? "Country" : `Region · ${SPLIT_COUNTRIES[atlas] || "USA"}` }]));
    Object.entries(SPLIT_COUNTRIES).forEach(([atlas, name]) => regions.set(`${atlas} as a whole`, { atlas: "world", slug: HOME_COUNTRY[atlas], name, kind: "Country" }));
    return [...regions.values()].map((region) => ({ ...region, text: searchText(region.name) }));
  }

  // Those that start with what was typed first, and the whole name before all
  function findRegions(q) {
    const place = ({ text }) => (text === q ? 0 : text.startsWith(q) ? 1 : text.includes(` ${q}`) ? 2 : 3);
    const found = searchRegions.filter((region) => place(region) < 3).sort((a, b) => place(a) - place(b) || (a.kind === "Country" ? 0 : 1) - (b.kind === "Country" ? 0 : 1) || a.text.length - b.text.length);
    return found.filter((region, i) => found.findIndex(({ atlas, slug }) => atlas === region.atlas && slug === region.slug) === i).slice(0, REGIONS_FOUND);
  }

  function ensureGlobalSearchIndex() {
    if (globalSearchIndex) return Promise.resolve(globalSearchIndex);
    if (!globalSearchPromise) {
      globalSearchPromise = fetchJson("/api/atlas/search-index?v=20")
        .then((rows) => {
          globalSearchIndex = rows.map((row) => ({
            row,
            name: searchText(row[4]),
            region: searchText(row[2]),
            aliases: (row[10] || "").split("; ").map((alias) => ({ alias, text: searchText(alias) })),
          }));
          searchRegions = regionsToSearch(rows);
          return globalSearchIndex;
        })
        .catch((e) => {
          globalSearchPromise = null; // try again on the next key press
          console.warn("Search index load error:", e);
          return [];
        });
    }
    return globalSearchPromise;
  }

  function hideGlobalSearch() {
    if (globalSearchResultsEl) globalSearchResultsEl.classList.add("hidden");
  }

  async function updateGlobalSearchDropdown() {
    if (!globalSearchResultsEl) return;
    const typed = searchInput.value;
    const q = searchText(typed.trim());
    if (q.length < 2) {
      hideGlobalSearch();
      return;
    }
    const rows = await ensureGlobalSearchIndex();
    if (searchInput.value !== typed) return; // changed or cleared while the index loaded
    const matches = [];
    for (let i = 0; i < rows.length && matches.length < 8; i++) {
      const { row, name, region, aliases } = rows[i];
      // Say which other name matched, or the result looks unrelated to what was typed
      const other = name.includes(q) ? null : aliases.find(({ text }) => text.includes(q));
      if (other || name.includes(q) || region.includes(q)) matches.push({ row, other: other?.alias });
    }
    const regions = findRegions(q);
    if (!matches.length && !regions.length) {
      hideGlobalSearch();
      return;
    }
    const atlasLabels = { world: "World", ...SPLIT_COUNTRIES, vegas: "Vegas" };
    globalSearchResultsEl.innerHTML =
      (regions.length ? '<div class="global-search-header">Countries and regions</div>' : "") +
      regions
        .map(
          ({ name, kind }, idx) => `
          <button type="button" class="global-search-item" data-region="${idx}" role="option">
            <span class="global-search-main"><span class="global-search-name">${escapeHtml(name)}</span></span>
            <span class="global-search-badge">${escapeHtml(kind)}</span>
          </button>`
        )
        .join("") +
      (matches.length ? '<div class="global-search-header">Landmarks</div>' : "") +
      matches
        .map(
          ({ row: r, other }, idx) => `
          <button type="button" class="global-search-item" data-idx="${idx}" role="option">
            <span class="global-search-main">
              <span class="global-search-name">${escapeHtml(r[4])}</span>
              <span class="global-search-sub">${other ? `${escapeHtml(other)} · ` : ""}${escapeHtml(r[2])}${r[5] ? ` · ${escapeHtml(r[5])}` : ""}</span>
            </span>
            <span class="global-search-badge">${atlasLabels[r[0]] || r[0]}</span>
          </button>`
        )
        .join("");
    globalSearchResultsEl.classList.remove("hidden");

    globalSearchResultsEl.querySelectorAll(".global-search-item").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const region = regions[btn.dataset.region];
        if (region) {
          searchInput.blur();
          await goToPlace(region.atlas, region.slug, {});
          return;
        }
        const hit = matches[Number(btn.dataset.idx)];
        if (!hit) return;
        const [targetAtlas, targetSlug, , targetId, , , , , lat, lng] = hit.row;
        if (await goToPlace(targetAtlas, targetSlug, { lat, lng })) selectLandmark(targetId, true);
      });
    });
  }

  // Loads the region of a place, and the lesser places around it. False if that failed or the user went elsewhere meanwhile
  async function goToPlace(...target) {
    arriving = true;
    try {
      return await goToRegionOf(...target);
    } finally {
      // The place itself is opened right after this
      setTimeout(() => {
        arriving = false;
        updateAddress();
      }, 50);
    }
  }

  async function goToRegionOf(targetAtlas, targetSlug, { lat, lng }, opts = {}) {
    hideGlobalSearch();
    stopTour();
    searchInput.value = "";
    // Clear every filter, so that the chosen place is not hidden by one
    state.search = "";
    state.filter = "all";
    state.placeGroup = "all";
    state.eraFilter = "all";
    if (state.rankMode !== "all") state.rankMode = "auto";
    state.timeMachine = false;
    state.sliderPos = 1000;
    state.year = posToYear(1000);
    renderFilterPills();
    syncToolbarFromState();
    if (state.atlas !== targetAtlas) {
      await switchAtlas(targetAtlas, targetSlug, false, opts);
    } else if (!state.region || state.region.slug !== targetSlug) {
      await loadRegion(targetSlug, opts);
    } else {
      renderAll();
    }
    const arrived = () => state.atlas === targetAtlas && state.region?.slug === targetSlug;
    if (!arrived()) return false;
    if (typeof lat === "number") await loadExtraTile(extraTileKey(lng, lat));
    if (!arrived()) return false;
    if (MOBILE_QUERY.matches) setSidebarOpen(false);
    return true;
  }

  searchInput.addEventListener("focus", () => {
    ensureGlobalSearchIndex();
    if ((searchInput.value || "").trim().length >= 2) updateGlobalSearchDropdown();
  });
  searchInput.addEventListener("input", () => updateGlobalSearchDropdown());
  searchInput.addEventListener("keydown", (e) => {
    if (e.key === "Escape") hideGlobalSearch();
    if (e.key === "Enter" && !globalSearchResultsEl.classList.contains("hidden")) globalSearchResultsEl.querySelector(".global-search-item")?.click();
  });
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".search-box")) hideGlobalSearch();
  });

  /* ---------------- PLAY HISTORY ---------------- */

  // The places of the region appear in the order in which they were built. Only those with a known year: natural
  // places and the ones that are just "historic" have a stand-in year.
  const HISTORY_MS = 34000; // at least
  const HISTORY_PHOTO_MS = 1150; // for each photo around the map, so that a wide screen with more of them takes longer
  const HISTORY_STEPS = 48; // groups of places that light up together, each a layer: changing one number of a layer is cheap
  const HISTORY_FACES = 18; // best-known places that are shown with their photo
  const HISTORY_HIDDEN = ["atlas-favorites", "atlas-gpu-points", "atlas-gpu-labels", "vegas-strip-core"];
  const HISTORY_NEAR_KM = 7200;
  const GRIM = /camp\b|massacre|genocide|holocaust|prison|execution|extermination/i;
  const historyShow = document.getElementById("historyShow");
  const historyPlace = document.getElementById("historyPlace");
  const historyPauseBtn = document.getElementById("historyPauseBtn");
  const historyTrack = document.getElementById("historyTrack");
  let historyRun = null; // the running show

  const historyLines = document.getElementById("historyLines");
  const HISTORY_LINE_MS = 2500; // a new photo keeps its line at least so long, also when the next one comes right after it
  const HISTORY_LEAD = 0.02; // the show starts this much of the timeline before the first place
  const HISTORY_PHOTOS = 48; // at most, around the edge of the map: as many as fit, some 25 on a laptop

  const historyLayer = (i) => `history-${i}`;

  // Where the globe is turned to: over all the time from the first to the last year
  const historyCenter = (at) => [70 - 160 * at, 26 + 8 * Math.sin(Math.PI * at)];

  function historyPlaces() {
    return (state.region?.landmarks || [])
      .filter((item) => item.category !== "natural" && /\d/.test(item.yearDisplay) && !(roundMap && item.lat > PolarMap.EDGE))
      .map((item) => ({ item, pos: yearToPos(item.built) }))
      .sort((a, b) => a.pos - b.pos);
  }

  const historyStep = (pos) => Math.min(HISTORY_STEPS - 1, Math.floor((pos / 1000) * HISTORY_STEPS));

  // How many places come from each stretch of the timeline. It is the timeline of the slider, where recent
  // centuries get more room than ancient ones
  function drawHistoryChart(places) {
    const counts = Array(HISTORY_STEPS).fill(0);
    places.forEach(({ pos }) => (counts[historyStep(pos)] += 1));
    const most = Math.max(...counts, 1);
    const bars = counts
      .map((count, i) => {
        const height = count && Math.max(3, (count / most) * 100); // even one place can be seen
        return `<rect x="${i + 0.1}" y="${100 - height}" width="0.8" height="${height}" />`;
      })
      .join("");
    for (const id of ["historyChart", "historyBar"]) {
      const svg = document.getElementById(id);
      svg.setAttribute("viewBox", `0 0 ${HISTORY_STEPS} 100`);
      svg.innerHTML = bars;
    }
    document.getElementById("historyScale").innerHTML = [0, 250, 500, 750, 1000]
      .map((pos) => `<span style="left:${pos / 10}%">${escapeHtml(formatYear(posToYear(pos)))}</span>`)
      .join("");
  }

  // The country or region on screen, in Mercator coordinates: its mainland, the islands near it, and other parts with many
  // of its landmarks. So with Hokkaido, but without Alaska and Svalbard. Null for the world and groups of countries
  const NEAR_MAINLAND = 0.15; // as a share of the size of what is already in
  const MANY_LANDMARKS = 0.15; // of all

  function outlineBox(own, landmarks) {
    const { atlas, region, meta } = state;
    const all = state.bordersByAtlas.get(atlas)?.features || [];
    const features = atlas !== "world" && region.slug === meta.allSlug ? all : all.filter((f) => f.properties.slug === region.slug);
    const center = maplibregl.MercatorCoordinate.fromLngLat(own.center);
    const parts = features
      .flatMap(({ geometry }) => (geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates))
      .map(([outer]) => {
        const xs = [], ys = [];
        let twiceArea = 0;
        outer.forEach((at, i) => {
          const { x, y } = maplibregl.MercatorCoordinate.fromLngLat(at);
          xs.push(x);
          ys.push(y);
          if (i) twiceArea += xs[i - 1] * y - x * ys[i - 1];
        });
        const bounds = (values) => values.reduce(([low, high], value) => [Math.min(low, value), Math.max(high, value)], [Infinity, -Infinity]);
        const [x, y] = [bounds(xs), bounds(ys)];
        const turn = Math.round(center.x - (x[0] + x[1]) / 2); // the copy of the world that is in view
        return { x: x.map((value) => value + turn), y, area: Math.abs(twiceArea) };
      });
    if (!parts.length) return null;
    const main = parts.reduce((a, b) => (b.area > a.area ? b : a));
    const holds = ({ x, y }, spot) => spot.x >= x[0] && spot.x <= x[1] && spot.y >= y[0] && spot.y <= y[1];
    const box = { x: [...main.x], y: [...main.y] };
    const add = (part) => ["x", "y"].forEach((axis) => (box[axis] = [Math.min(box[axis][0], part[axis][0]), Math.max(box[axis][1], part[axis][1])]));
    const isNear = (part) => {
      const gap = (axis) => Math.max(0, part[axis][0] - box[axis][1], box[axis][0] - part[axis][1]);
      return Math.hypot(gap("x"), gap("y")) < NEAR_MAINLAND * Math.max(box.x[1] - box.x[0], box.y[1] - box.y[0]);
    };
    let others = parts.filter((part) => part !== main && part.area > main.area / 100);
    others.filter((part) => landmarks.filter((spot) => holds(part, spot)).length > landmarks.length * MANY_LANDMARKS).forEach(add);
    // From island to island, as in Indonesia
    for (let found = others; found.length; ) {
      found = others.filter(isNear);
      found.forEach(add);
      others = others.filter((part) => !found.includes(part));
    }
    return box;
  }

  // A country that would have to shrink by more than this many levels leaves out what is empty, like the far north of
  // Canada: where its landmarks take up less than this share of its height or width, only their part is shown, and this much around it
  const HISTORY_SHRINK = 0.7;
  const HISTORY_EMPTY = 0.55;
  const HISTORY_AROUND = 0.25;

  // Room around the edge for the photos. In what is left the whole country, or, where that would be too small, the part
  // of it with the places
  function historyFrameCamera(places, foot) {
    const { width, height } = PhotoLayout.tileFor(mlMap.getContainer().clientWidth);
    const padding = { top: height + 34, right: width + 34, bottom: foot + 14, left: width + 34 };
    const free = { x: mlMap.getContainer().clientWidth - padding.left - padding.right, y: mlMap.getContainer().clientHeight - padding.top - padding.bottom };
    const own = regionCamera(state.region);
    const world = state.region.slug === "all-world";
    const spotOf = (item) => maplibregl.MercatorCoordinate.fromLngLat(nearestCopy(onMap(item), own.center[0]));
    const spots = places
      .filter(({ item }) => !world || (item.lat > -48 && item.lat < 68)) // the far north and south would make the rest small
      .map(({ item }) => spotOf(item));
    const fit = (cut, among = spots) => {
      const range = (axis) => {
        const values = among.map((spot) => spot[axis]).sort((a, b) => a - b);
        const left = Math.ceil(values.length * cut);
        return [values[left], values.at(-1 - left)];
      };
      const [x, y] = [range("x"), range("y")];
      return { x, y, zoom: zoomFor({ x, y }) };
    };
    const zoomFor = ({ x, y }) => Math.log2(Math.min(free.x / (x[1] - x[0]), free.y / (y[1] - y[0])) / 512);
    const middle = ([low, high]) => (low + high) / 2;
    const at = (x, y) => Object.values(new maplibregl.MercatorCoordinate(x, y).toLngLat());
    // Few places say little about the size of a country, and some islands far away should not make the rest tiny
    const fits = spots.length < 4 ? [] : [0, 0.04].map((cut) => fit(cut));
    const best = world || state.atlas === "vegas" ? fits[0] : fits.find(({ zoom }) => zoom > own.zoom - 1.2) || null;
    // All landmarks, also those without a year, but a few far away do not count
    const listed = (state.region.landmarks || []).map(spotOf);
    const most = listed.length < 4 ? null : fit(0.04, listed);
    const outline = world || state.atlas === "vegas" ? null : outlineBox(own, listed);
    if (!outline) return best ? { center: at(middle(best.x), middle(best.y)), zoom: Math.min(best.zoom, own.zoom + 1.2), padding } : { center: own.center, zoom: own.zoom - 0.6, padding };

    // In the middle of the free part, as large as in the normal view or else as large as fits
    const country = state.atlas === "world" || state.region.slug === state.meta.allSlug; // a state or province always shows whole
    const shrinks = zoomFor(outline) < own.zoom - HISTORY_SHRINK;
    const shown = (axis) => {
      const [low, high] = outline[axis];
      if (!most || !shrinks || !country) return [low, high];
      const [from, to] = most[axis];
      const around = (to - from) * HISTORY_AROUND;
      return to - from < (high - low) * HISTORY_EMPTY ? [Math.max(low, from - around), Math.min(high, to + around)] : [low, high];
    };
    const view = { x: shown("x"), y: shown("y") };
    return { center: at(middle(view.x), middle(view.y)), zoom: Math.min(own.zoom, zoomFor(view)), padding };
  }

  const canShowInHistory = ({ item }) => /\.jpe?g/i.test(storedPhotos.get(item.id) || "") && !GRIM.test(`${item.name} ${item.condition}`);

  // The photos that will be around the map at the end, in the order of time, like the hours of a clock. All get their
  // spot now, so that none has to move, and each appears when its year comes. They are the best-known places of every
  // stretch of the timeline
  function frameHistory(show) {
    const map = mlMap.getContainer().getBoundingClientRect();
    const boxOf = (el) => {
      const rect = el?.getBoundingClientRect();
      return rect?.width ? { x1: rect.left - map.left, x2: rect.right - map.left, y1: rect.top - map.top, y2: rect.bottom - map.top } : null;
    };
    const corner = boxOf(document.querySelector(".system-corner"));
    const area = { x1: 12, x2: map.width - 12, y1: corner ? 28 : 12, y2: map.height - 12 }; // below the clock
    const panel = boxOf(historyShow.querySelector(".history-foot"));
    const taken = [panel, corner, boxOf(document.querySelector(".maplibregl-ctrl-bottom-right .maplibregl-ctrl-attrib"))].filter(Boolean);
    const most = PhotoLayout.clock({ area, taken, max: HISTORY_PHOTOS }).length;
    const { width, height } = PhotoLayout.tileFor(area.x2 - area.x1);
    appShell.style.setProperty("--ring-w", `${width + 24}px`); // the card stays inside the photos
    appShell.style.setProperty("--ring-h", `${height + 24}px`);
    const stretches = Array.from({ length: most }, () => []);
    const centerLng = mlMap.getCenter().lng;
    show.places.filter(canShowInHistory).forEach(({ item, pos }) => {
      const at = nearestCopy(onMap(item), centerLng);
      const { x, y } = mlMap.project(at);
      // Not a place that is itself under the photos or the panel
      if (x < area.x1 + width + 10 || x > area.x2 - width - 10 || y < area.y1 + height + 10 || y > area.y2 - height - 10) return;
      if (boxesOverlap({ x1: x - 8, x2: x + 8, y1: y - 8, y2: y + 8 }, panel)) return;
      stretches[Math.min(most - 1, Math.floor((pos / 1000) * most))].push({ id: item.id, item, pos, at });
    });
    stretches.forEach((list) => list.sort((a, b) => b.item.notability - a.item.notability));
    const pictures = new Set(); // a city and its palace can have the same one
    const places = [];
    for (let round = 0; places.length < most && stretches.some((list) => list.length > round); round++) {
      for (const place of stretches.map((list) => list[round])) {
        const picture = place && storedPhotos.get(place.id);
        if (!place || places.length === most || pictures.has(picture)) continue;
        pictures.add(picture);
        places.push(place);
      }
    }
    places.sort((a, b) => a.pos - b.pos);
    const spots = PhotoLayout.clock({ area, taken, max: places.length });
    clearHistoryPhotos();
    show.faces = places.map((place, i) => makeHistoryPhoto(place, spots[i]));
    show.face = -1;
    markHistoryCard();
    show.ms = Math.max(HISTORY_MS, (places.length * HISTORY_PHOTO_MS) / (1 - Math.min(0.9, show.from))); // for the whole timeline
    drawHistoryLines();
  }

  function makeHistoryPhoto(place, box) {
    const { item } = place;
    const el = document.createElement("button");
    el.type = "button";
    el.className = "history-photo";
    el.title = `${item.name} (${item.yearDisplay})`;
    Object.assign(el.style, { left: `${box.x1}px`, top: `${box.y1}px`, width: `${box.x2 - box.x1}px`, height: `${box.y2 - box.y1}px` });
    el.innerHTML = `<div class="frame-photo-card"><img src="${escapeHtml(storedPhotos.get(item.id))}" alt="" draggable="false" /><i>${escapeHtml(item.yearDisplay)}</i><span><b>${escapeHtml(item.name)}</b></span></div>`;
    const group = document.createElementNS(SVG, "g");
    group.style.setProperty("--pin-color", markerColor(item));
    group.innerHTML = '<line class="edge" /><line /><g><circle r="6" /></g>';
    el.querySelector("img").addEventListener("error", () => [el, group].forEach((part) => part.remove()));
    el.addEventListener("click", () => openHistoryCard(item));
    [["mouseenter", true], ["mouseleave", false], ["focus", true], ["blur", false]].forEach(([type, on]) =>
      el.addEventListener(type, () => group.classList.toggle("lit", on || hasHistoryLine(el)))
    );
    historyLines.appendChild(group);
    historyLines.after(el); // under the panel
    return { ...place, box, el, group, lines: [...group.querySelectorAll("line")], dot: group.querySelector("g") };
  }

  /* The card of a place, over the show. The show waits, and goes on when the card closes */

  function openHistoryCard(item) {
    const show = historyRun;
    if (!state.selectedId) show.resume = !show.paused;
    pauseHistory(true);
    // On the side where the place is not
    const { x } = mlMap.project(nearestCopy(onMap(item), mlMap.getCenter().lng));
    detailCard.classList.toggle("on-left", show.framed && x > mlMap.getContainer().clientWidth / 2);
    selectLandmark(item.id);
    detailCard.scrollTop = 0;
    markHistoryCard();
  }

  function closeHistoryCard() {
    markHistoryCard();
    if (historyRun.resume && historyRun.at < 1) pauseHistory(false);
    historyRun.resume = false;
  }

  // These have a line without pointing at them: the one of the open card, or else the new ones
  const hasHistoryLine = (el) => el.matches(state.selectedId ? ".open" : ".latest");

  function markHistoryCard() {
    historyRun.faces.forEach(({ item, el, group }) => {
      if (!el) return;
      el.classList.toggle("open", item.id === state.selectedId);
      group.classList.toggle("lit", hasHistoryLine(el) || el.matches(":hover"));
    });
  }

  function drawHistoryLines() {
    const { clientWidth, clientHeight } = mlMap.getContainer();
    historyRun.faces.forEach((face) => {
      drawFrameLine(face, face.box);
      const { x, y } = mlMap.project(face.at);
      const away = x < 0 || y < 0 || x > clientWidth || y > clientHeight || isBehindGlobe(face.at);
      face.group.classList.toggle("behind-globe", away);
      face.el.classList.toggle("far-side", away);
    });
  }

  function clearHistoryPhotos() {
    historyLines.replaceChildren();
    historyShow.querySelectorAll(".history-photo").forEach((el) => el.remove());
  }

  const hideLayersForHistory = () => HISTORY_HIDDEN.forEach((id) => mlMap.getLayer(id) && mlMap.setLayoutProperty(id, "visibility", "none"));

  // "replay": another region was picked during the show. It then starts again there, or, if it was paused, stays at that year
  async function startHistory(replay = null) {
    if (!mlMap || historyRun || !(state.styleReady || replay)) return;
    const places = historyPlaces();
    if (quiz) stopQuiz();
    if (state.orbiting) setOrbiting(false);
    stopTour();
    stopSpeaking();
    closeFavorites();
    setOptionsOpen(false);
    const card = replay ? replay.card : Boolean(countryCard || (state.selectedId && smallCountryCards())); // comes back when the show closes
    if (state.selectedId || countryCard) {
      state.selectedId = null;
      countryCard = null;
      renderAll();
    }
    const from = places.length ? Math.max(0, places[0].pos / 1000 - HISTORY_LEAD) : 0; // no empty centuries first
    const show = { places, from, card, at: replay?.at || from, ms: HISTORY_MS, clock: 0, last: null, paused: Boolean(replay?.paused), lit: -1, counted: 0, face: -1, frame: 0, marker: null, faces: [], camera: null };
    historyRun = show;
    syncAnthem();
    appShell.classList.add("history-on");
    historyShow.classList.remove("hidden");
    drawHistoryChart(places);
    const whole = state.region.slug === "all-world";
    document.getElementById("historyWhere").textContent = whole ? "The whole world" : state.region.name;
    document.getElementById("historyWorldBtn").classList.toggle("hidden", whole);
    pauseHistory(show.paused);
    mlMap.resize();
    if (!state.styleReady) {
      await new Promise((done) => mlMap.once("style.load", done)); // Antarctica has a map of its own
      if (historyRun !== show) return;
    }

    const world = state.region.slug === "all-world";
    // In 3D the globe turns from the ancient Near East by way of Europe to the Americas
    show.turns = world && state.is3D && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const cam = regionCamera(state.region);
    // The panel gets its text later on, and must have its full height now
    ["historyYear", "historyEra", "historyCount"].forEach((id) => (document.getElementById(id).textContent ||= "\u00a0"));
    const foot = historyShow.querySelector(".history-foot").offsetHeight + 34;
    // One card in the corner while the globe turns, as places come and go there, and on small screens
    show.framed = !show.turns && mlMap.getContainer().clientWidth >= 700 && mlMap.getContainer().clientHeight >= 620;
    const view = show.framed && !roundMap ? { ...historyFrameCamera(places, foot), pitch: 0, bearing: 0 } : { center: show.turns ? historyCenter(show.at) : cam.center, zoom: cam.zoom - (world ? 0.25 : 0.35), pitch: 0, bearing: 0, padding: { top: 0, right: 0, left: 0, bottom: foot } };
    // "tour": looking straight down does not switch 3D off
    if (replay && !show.turns && !roundMap) mlMap.flyTo({ ...view, duration: 900 }, { tour: true });
    else mlMap.jumpTo(view, { tour: true });
    show.radius = view.zoom < 3 ? 2.3 : 3.6;

    updateBordersAndOverlays(); // hides what the show does without
    mlMap.addSource("history", {
      type: "geojson",
      data: {
        type: "FeatureCollection",
        features: places.map(({ item, pos }) => ({
          type: "Feature",
          geometry: { type: "Point", coordinates: onMap(item) },
          properties: { step: historyStep(pos), color: markerColor(item) },
        })),
      },
    });
    for (let i = 0; i < HISTORY_STEPS; i++) {
      mlMap.addLayer({
        id: historyLayer(i),
        type: "circle",
        source: "history",
        filter: ["==", ["get", "step"], i],
        paint: {
          "circle-color": ["get", "color"],
          "circle-opacity": 0,
          "circle-opacity-transition": { duration: 250 },
          "circle-radius": 11,
          "circle-radius-transition": { duration: 1100 },
          "circle-blur": 0.9,
          "circle-blur-transition": { duration: 1100 },
        },
      });
    }

    drawHistory(show.at);
    await photoFile;
    if (historyRun !== show) return;
    if (replay && mlMap.isMoving()) await new Promise((done) => mlMap.once("moveend", done));
    if (historyRun !== show) return;
    if (show.framed) frameHistory(show);
    // Else one face for each stretch of the timeline: its best-known place that has a photo
    for (let i = 0; i < HISTORY_FACES && !show.framed; i++) {
      const from = (i / HISTORY_FACES) * 1000;
      const best = places
        .filter(({ pos }) => pos >= from && pos < from + 1000 / HISTORY_FACES)
        .filter(canShowInHistory)
        .filter(({ item, pos }) => !show.turns || kmBetween([item.lng, item.lat], historyCenter(pos / 1000)) < HISTORY_NEAR_KM) // on the side in view
        .reduce((a, b) => (!a || b.item.notability > a.item.notability ? b : a), null);
      if (!best) continue;
      new Image().src = storedPhotos.get(best.item.id); // so that it is there in time
      show.faces.push(best);
    }
    drawHistory(show.at);
    show.frame = requestAnimationFrame(playHistory);
  }

  function playHistory(now) {
    const show = historyRun;
    if (!show) return;
    const passed = show.last === null ? 0 : Math.min(100, now - show.last); // a hidden tab does not skip ahead
    if (!show.paused || show.at === 1) fadeHistoryLines(passed);
    if (!show.paused && !show.dragged) {
      show.at = Math.min(1, show.at + passed / show.ms);
      drawHistory(show.at);
      if (show.at === 1) pauseHistory(true);
    }
    show.last = now;
    show.frame = requestAnimationFrame(playHistory);
  }

  // The lines of photos that have had their time go, but not that of the newest one
  function fadeHistoryLines(passed) {
    const show = historyRun;
    show.clock += passed;
    const over = show.faces.filter(({ until }) => until && until <= show.clock);
    if (!over.length) return;
    over.forEach((face) => (face.until = 0));
    markHistoryPhotos();
  }

  function markHistoryPhotos() {
    const show = historyRun;
    show.faces.forEach(({ el, group, until }, i) => {
      if (!el) return;
      [el, group].forEach((part) => part.classList.toggle("shown", i <= show.face));
      el.classList.toggle("latest", i === show.face || Boolean(until));
    });
    markHistoryCard();
  }

  function drawHistory(at, jump = false) {
    const show = historyRun;
    const pos = at * 1000;
    const year = posToYear(pos);
    document.getElementById("historyYear").textContent = formatYear(year);
    const era = state.eras.find((e) => year >= e.start && year <= e.end) || state.eras.at(-1);
    document.getElementById("historyEra").textContent = era?.name || "";
    document.getElementById("historyBar").style.clipPath = `inset(0 ${100 - at * 100}% 0 0)`;
    document.getElementById("historyHead").style.left = `${at * 100}%`;
    historyTrack.setAttribute("aria-valuenow", Math.round(at * 100));
    historyTrack.setAttribute("aria-valuetext", formatYear(year));
    if (show.turns) mlMap.jumpTo({ center: historyCenter(at) });

    const step = at === 1 ? HISTORY_STEPS - 1 : Math.floor(at * HISTORY_STEPS) - 1;
    while (show.lit < step) {
      show.lit += 1;
      const id = historyLayer(show.lit);
      mlMap.setPaintProperty(id, "circle-opacity", 0.95);
      mlMap.setPaintProperty(id, "circle-radius", show.radius);
      mlMap.setPaintProperty(id, "circle-blur", 0);
    }
    while (show.lit > step) { // dragged back in time
      const id = historyLayer(show.lit);
      mlMap.setPaintProperty(id, "circle-opacity", 0);
      mlMap.setPaintProperty(id, "circle-radius", 11);
      mlMap.setPaintProperty(id, "circle-blur", 0.9);
      show.lit -= 1;
    }
    while (show.counted && at < 1 && show.places[show.counted - 1].pos > pos) show.counted -= 1;
    while (show.counted < show.places.length && (at === 1 || show.places[show.counted].pos <= pos)) show.counted += 1;
    const count = show.places.length ? `${show.counted.toLocaleString("en")} of ${show.places.length.toLocaleString("en")}` : "no";
    document.getElementById("historyCount").textContent = `${count} places with a known year`;

    let face = show.face;
    while (face + 1 < show.faces.length && show.faces[face + 1].pos <= pos) face += 1;
    while (face >= 0 && show.faces[face].pos > pos) face -= 1;
    if (face !== show.face) {
      if (show.framed) {
        if (face - show.face > 4) jump = true; // begins in the middle, or the window changed size
        show.faces.forEach((one, i) => {
          if (jump || i > face) one.until = 0;
          else if (i > show.face) one.until = show.clock + HISTORY_LINE_MS;
        });
        show.face = face;
        markHistoryPhotos();
        return;
      }
      show.face = face;
      if (face >= 0) showHistoryFace(show.faces[face].item);
      else {
        historyPlace.classList.remove("shown");
        show.marker?.remove();
      }
    }
  }

  function showHistoryFace(item) {
    const show = historyRun;
    historyPlace.classList.remove("shown");
    show.marker?.remove();
    const element = document.createElement("div");
    element.className = "history-ring";
    show.marker = new maplibregl.Marker({ element }).setLngLat(onMap(item)).addTo(mlMap);
    setTimeout(() => {
      if (historyRun !== show || show.faces[show.face]?.item !== item) return;
      historyPlace.innerHTML = `<img src="${escapeHtml(storedPhotos.get(item.id))}" alt="" /><span><b>${escapeHtml(item.name)}</b><small>${escapeHtml([item.yearDisplay, item.regionName].filter(Boolean).join(" · "))}</small></span>`;
      historyPlace.classList.add("shown");
    }, 180);
  }

  function pauseHistory(on) {
    if (!historyRun) return;
    historyRun.paused = on;
    historyPauseBtn.textContent = !on ? "Pause" : historyRun.at === 1 ? "Play again" : "Continue";
  }

  function toggleHistory() {
    if (historyRun.at === 1) {
      stopHistory();
      startHistory();
    } else if (state.selectedId) {
      historyRun.resume = true;
      closeDetailBtn.click();
    } else pauseHistory(!historyRun.paused);
  }

  // Takes the show off the map, and tells how to go on with it in another region
  function clearHistory() {
    const show = historyRun;
    historyRun = null;
    cancelAnimationFrame(show.frame);
    show.marker?.remove();
    clearHistoryPhotos();
    historyPlace.classList.remove("shown");
    if (state.styleReady) {
      for (let i = 0; i < HISTORY_STEPS; i++) if (mlMap.getLayer(historyLayer(i))) mlMap.removeLayer(historyLayer(i));
      if (mlMap.getSource("history")) mlMap.removeSource("history");
    }
    const paused = show.paused && !show.resume && show.at < 1;
    return { paused, at: paused ? show.at : 0, card: show.card };
  }

  function stopHistory() {
    if (!historyRun) return;
    const { card } = clearHistory();
    if (card && !state.selectedId) countryCard = chosenCountry();
    historyShow.classList.add("hidden");
    historyPauseBtn.textContent = "Pause";
    appShell.classList.remove("history-on");
    if (state.styleReady) {
      if (mlMap.getLayer("atlas-gpu-points")) mlMap.setLayoutProperty("atlas-gpu-points", "visibility", "visible");
      updateBordersAndOverlays();
    }
    mlMap.resize();
    applySidebar();
    const cam = regionCamera(state.region);
    mlMap.jumpTo({ center: cam.center, zoom: cam.zoom, pitch: state.is3D ? cam.pitch ?? 44 : 0, bearing: 0, padding: { top: 0, right: 0, bottom: 0, left: 0 } });
    renderAll();
  }

  /* Drag along the bars, or use the arrow keys, to go back and forth in time */

  function seekHistory(at) {
    if (!historyRun.frame) return; // still getting ready
    historyRun.at = Math.max(0, Math.min(1, at));
    drawHistory(historyRun.at, true);
    if (historyRun.paused || historyRun.at === 1) pauseHistory(true); // its button depends on where we are
  }

  const seekHistoryTo = (e) => {
    const { left, width } = historyTrack.getBoundingClientRect();
    seekHistory((e.clientX - left) / width);
  };

  historyTrack.addEventListener("pointerdown", (e) => {
    if (!historyRun || e.button) return;
    historyTrack.setPointerCapture(e.pointerId);
    historyRun.dragged = true;
    seekHistoryTo(e);
  });
  historyTrack.addEventListener("pointermove", (e) => historyRun?.dragged && seekHistoryTo(e));
  ["pointerup", "pointercancel"].forEach((type) => historyTrack.addEventListener(type, () => historyRun && (historyRun.dragged = false)));
  historyTrack.addEventListener("keydown", (e) => {
    const move = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
    if (!historyRun || !move) return;
    e.preventDefault();
    e.stopPropagation(); // they move the map otherwise
    seekHistory(historyRun.at + move / HISTORY_STEPS);
  });

  const historyBtn = document.getElementById("historyBtn");
  historyBtn.addEventListener("click", () => startHistory());
  historyPauseBtn.addEventListener("click", toggleHistory);
  document.getElementById("historyWorldBtn").addEventListener("click", () => goTo("world", "all-world"));
  historyPlace.addEventListener("click", () => {
    const item = historyRun?.faces[historyRun.face]?.item;
    if (item) openHistoryCard(item);
  });
  document.getElementById("historyCloseBtn").addEventListener("click", () => {
    stopHistory();
    historyBtn.focus({ preventScroll: true });
  });

  /* ---------------- GUIDED TOUR ---------------- */

  // Each stop first pulls back to the whole country (the state in the US, the county in the UK), so it
  // is clear where the place is, then eases in.
  const TOUR_OUT_MS = 2400;
  const TOUR_HOLD_MS = 900;
  const TOUR_IN_MS = 4200;
  const TOUR_ZOOM = { uk: 10.8, vegas: 16 }; // 10 elsewhere
  const easeInOut = (t) => (1 - Math.cos(Math.PI * t)) / 2;

  const tourBar = document.getElementById("tourBar");
  const tourLabel = document.getElementById("tourLabel");
  const tourPauseBtn = document.getElementById("tourPauseBtn");
  const tourStaySelect = document.getElementById("tourStay");
  let tourPaused = false;
  let tourProgress = null; // fills while the map rests at a place; when full, the tour moves on
  let tourRun = 0; // any change of stop, pause or end makes the older run stop

  function renderTourBar() {
    tourBar.classList.toggle("hidden", !tourActive);
    tourBtn.classList.toggle("is-active", tourActive);
    tourBtn.textContent = tourActive ? "■ Stop Tour" : "▶ Tour";
    if (!tourActive) return;
    const item = tourStops[tourIdx];
    tourLabel.textContent = `${tourIdx + 1}/${tourStops.length} · ${item.name}`;
    tourPauseBtn.textContent = tourPaused ? "▶" : "⏸";
    tourPauseBtn.title = tourPaused ? "Continue the tour (Space)" : "Pause the tour (Space)";
    tourPauseBtn.setAttribute("aria-label", tourPaused ? "Continue the tour" : "Pause the tour");
  }

  function cancelTourStep() {
    tourRun += 1;
    clearTimeout(tourTimer);
    tourProgress?.cancel();
  }

  function stopTour() {
    if (!tourActive) return;
    cancelTourStep();
    tourActive = false;
    tourPaused = false;
    renderTourBar();
    schedulePhotoPins(); // the other photos come back
    mlMap.stop();
    if (state.is3D && mlMap.getPitch() <= 15 && !spinsGlobe()) mlMap.easeTo({ pitch: 50, duration: 600 });
  }

  function pauseTour() {
    if (!tourActive || tourPaused) return;
    cancelTourStep();
    tourPaused = true;
    renderTourBar();
  }

  function waitForTour(ms) {
    return new Promise((resolve) => {
      tourTimer = setTimeout(resolve, ms);
    });
  }

  function flyOnTour(item, options) {
    const bearing = state.is3D ? mlMap.getBearing() : 0;
    flyKeepingView(item, { bearing, easing: easeInOut, essential: true, ...options }, { tour: true });
    // Starting a flight ends the previous one, so listen only from here
    return new Promise((resolve) => mlMap.once("moveend", resolve));
  }

  const outerRings = ({ geometry: { type, coordinates } }) =>
    (type === "Polygon" ? [coordinates] : coordinates).map(([outer]) => outer);

  // The state or county a place stands in, or the nearest one within a degree: the outlines are
  // simplified, so places on the shore can fall just outside
  function partAt({ lng, lat }, parts) {
    const inside = parts.find((f) => outerRings(f).some((ring) => pointInRing([lng, lat], ring)));
    if (inside) return inside;
    let nearest = null;
    let best = 1;
    parts.forEach((f) => outerRings(f).flat().forEach(([x, y]) => {
      const away = Math.hypot((x - lng) * Math.cos((lat * Math.PI) / 180), y - lat);
      if (away < best) [nearest, best] = [f, away];
    }));
    return nearest;
  }

  // Outline to show around a place: its state, county or province, otherwise its country
  async function tourOutline(item) {
    // The world atlas knows only countries, so a tour of a split country there finds the outline by position
    const home = HOME_COUNTRY[state.atlas]
      ? state.atlas
      : ownAtlas(state.region.slug);
    if (home) {
      await ensureAtlasBordersLoaded(home);
      const parts = state.bordersByAtlas.get(home)?.features || [];
      const part = home === state.atlas ? parts.find((f) => f.properties.slug === item.regionSlug) : partAt(item, parts);
      if (part) return { feature: part, isPart: true };
    }
    await ensureAtlasBordersLoaded("world");
    const slug = HOME_COUNTRY[state.atlas] || item.regionSlug;
    const feature = (state.bordersByAtlas.get("world")?.features || []).find((f) => f.properties.slug === slug);
    return feature ? { feature, isPart: false } : null;
  }

  // Camera showing the surroundings of a place. Of a country, only the piece of land it stands on is
  // measured: a frame around all of France would have to reach South America.
  async function overviewCamera(item) {
    if (roundMap) return { ...roundCamera(), maxZoom: ROUND_ZOOM.max };
    if (state.atlas === "vegas") {
      return { ...fitCamera({ ...state.region.camera, zoom: 13 }), maxZoom: 14 }; // the whole Strip
    }
    const outline = await tourOutline(item);
    if (!outline) return null;
    const rings = outerRings(outline.feature);
    const pieces = (outline.isPart ? [rings.flat()] : rings).map((outer) => {
      const lngs = outer.map((pt) => pt[0]);
      const lats = outer.map((pt) => pt[1]);
      const box = [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)];
      const dx = Math.max(box[0] - item.lng, 0, item.lng - box[2]);
      const dy = Math.max(box[1] - item.lat, 0, item.lat - box[3]);
      return { box, inside: pointInRing([item.lng, item.lat], outer), away: Math.hypot(dx, dy) };
    });
    const piece = pieces.find((x) => x.inside) || pieces.sort((a, b) => a.away - b.away)[0];
    // Keep the place itself in the frame when it lies off the coast
    const [west, south, east, north] = piece.box;
    const bounds = [
      [Math.min(west, item.lng), Math.min(south, item.lat)],
      [Math.max(east, item.lng), Math.max(north, item.lat)],
    ];
    const { clientWidth: w, clientHeight: h } = mlMap.getContainer();
    const dock = bottomDockEl.offsetHeight;
    const cardBelow = MOBILE_QUERY.matches && h > w;
    const padding = {
      top: cardBelow ? 110 : 60,
      bottom: dock + (cardBelow ? h * 0.36 : 60),
      left: cardBelow ? 24 : 60,
      right: cardBelow ? 24 : Math.min(380, w * 0.4),
    };
    const camera = mlMap.cameraForBounds(bounds, { padding, bearing: 0 });
    // Small countries, islands and city counties still need some surroundings to be recognisable
    return camera ? { ...camera, maxZoom: outline.isPart ? 9 : 7.5 } : null;
  }

  async function showTourStop() {
    cancelTourStep();
    const run = tourRun;
    const current = () => tourActive && run === tourRun;
    const item = tourStops[tourIdx];
    tourPaused = false;
    renderTourBar();
    selectLandmark(item.id, false, true);

    const base = roundMap ? ROUND_ZOOM.tour : TOUR_ZOOM[state.atlas] ?? 10;
    const overview = await overviewCamera(item).catch(() => null);
    if (!current()) return;
    const closeUp = overview ? Math.max(base, Math.min(13, overview.zoom + 2)) : base;
    if (overview) {
      const zoom = Math.max(1.6, Math.min(overview.zoom, closeUp - 2, overview.maxZoom));
      // When the frame was widened, or is a lone islet, centre it on the place
      const center = zoom < overview.zoom - 0.5 ? onMap(item) : overview.center;
      await flyOnTour(item, { center, zoom, pitch: 0, bearing: 0, duration: TOUR_OUT_MS, curve: 1.2 });
      if (!current()) return;
      await waitForTour(TOUR_HOLD_MS);
      if (!current()) return;
    }
    await flyOnTour(item, {
      center: onMap(item),
      zoom: closeUp,
      pitch: state.is3D ? 50 : 0,
      offset: mobileFlyOffset(),
      duration: TOUR_IN_MS,
      curve: 1.2,
    });
    if (!current()) return;
    const stay = state.tourStay * 1000;
    tourProgress = document.getElementById("tourProgress").animate(
      [{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }],
      { duration: stay }
    );
    await waitForTour(stay);
    if (!current()) return;
    if (tourIdx + 1 < tourStops.length) {
      tourIdx += 1;
      showTourStop();
    } else {
      stopTour();
    }
  }

  function stepTour(delta) {
    if (!tourActive) return;
    tourIdx = (tourIdx + delta + tourStops.length) % tourStops.length;
    showTourStop();
  }

  function toggleTourPause() {
    if (tourPaused) showTourStop();
    else {
      pauseTour();
      mlMap.stop();
    }
  }

  function startTour() {
    const visible = getFilteredLandmarks();
    if (!visible.length || !mlMap) return;
    if (state.orbiting) setOrbiting(false);
    if (hasRoundMap() && !roundMap) showRoundMap();
    setOptionsOpen(false);
    tourStops = [...visible]
      .sort((a, b) => (b.notability || 0) - (a.notability || 0))
      .slice(0, 10);
    tourIdx = 0;
    tourActive = true;
    showTourStop();
  }

  tourBtn.addEventListener("click", () => (tourActive ? stopTour() : startTour()));
  document.getElementById("tourPrevBtn").addEventListener("click", () => stepTour(-1));
  document.getElementById("tourNextBtn").addEventListener("click", () => stepTour(1));
  document.getElementById("tourStopBtn").addEventListener("click", stopTour);
  tourPauseBtn.addEventListener("click", toggleTourPause);
  tourStaySelect.value = String(state.tourStay);
  tourStaySelect.addEventListener("change", () => {
    state.tourStay = Number(tourStaySelect.value);
    savePrefs();
    tourStaySelect.blur(); // so that the arrow keys move the tour again
  });
  // Touching the map pauses the tour where it is, so it can be looked at and then continued
  ["mousedown", "wheel", "touchstart"].forEach((evt) => {
    document.getElementById("map").addEventListener(evt, pauseTour, { passive: true });
  });
  // So do the camera buttons. Capture: pause before the button moves the map, or the tour carries on
  [northBtn, rotateLeftBtn, rotateRightBtn, tiltUpBtn, tiltDownBtn, toggle3dBtn, orbitBtn, fitBtn].forEach((btn) => {
    btn.addEventListener("click", pauseTour, { capture: true });
  });

  /* ---------------- QUIZ ---------------- */

  const QUIZ_QUESTIONS = 10;
  // Quizzes about places, and what to do when there are fewer than three
  const PLACE_QUIZZES = {
    view: "There are not enough places on screen. Move the map, or clear the filters.",
    favorites: "Save at least 3 landmarks as favorites first: open a place and press the heart beside its name.",
  };
  const QUIZ_VIEW_PLACES = 40; // only the best known places on screen are asked
  const quizBtn = document.getElementById("quizBtn");
  const quizPanel = document.getElementById("quizPanel");
  const CONTINENTS = ["Africa", "Asia", "Europe", "North America", "Oceania", "South America"];
  // Not asked: Antarctica, disputed areas, and regions an ocean away from the rest of their country
  const QUIZ_SKIP = new Set(["antarctica", "siachen-glacier", "guadeloupe", "martinique", "french-guiana", "reunion", "mayotte"]);
  // The map shortens long names
  const FULL_WORDS = {
    "Barb.": "Barbuda", "Dem.": "Democratic", "Eq.": "Equatorial", "Fr.": "French", "Gren.": "the Grenadines",
    "Herz.": "Herzegovina", "Is.": "Islands", "N.": "Northern", "Rep.": "Republic", "S.": "South", "Vin.": "Vincent", "W.": "Western",
  };
  const FULL_NAMES = { congo: "Republic of the Congo", "dem-rep-congo": "Democratic Republic of the Congo" };
  const fullName = ({ slug, name }) =>
    state.atlas === "world" ? FULL_NAMES[slug] || name.replace(/\b\w+\./g, (word) => FULL_WORDS[word] || word) : name;

  // The next question comes at once, with the answer to the previous one still on the map
  const QUIZ_LOOK_MS = 1600; // after zooming in: time to see the answer before the whole area shows again
  const QUIZ_PAUSE_MS = 500; // a double click is not an answer to the next question
  let quizAreaTimer = null;
  let quizMarkers = [];
  let quizHiddenLayers = [];
  let capitalsPromise = null;

  function loadCapitals() {
    capitalsPromise ||= fetchJson(CAPITALS_URL).catch((e) => {
      capitalsPromise = null; // try again next time
      throw e;
    });
    return capitalsPromise;
  }

  const EARTH_KM = 6371;
  const rad = (deg) => (deg * Math.PI) / 180;

  function kmBetween([lng1, lat1], [lng2, lat2]) {
    const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
    return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(a)));
  }

  const polygonsOf = ({ geometry: { type, coordinates } }) => (type === "Polygon" ? [coordinates] : coordinates);

  function areaKm2(feature) {
    const ringArea = (ring) => {
      let sum = 0;
      for (let i = 1; i < ring.length; i++) {
        sum += rad(ring[i][0] - ring[i - 1][0]) * (2 + Math.sin(rad(ring[i][1])) + Math.sin(rad(ring[i - 1][1])));
      }
      return Math.abs(sum / 2) * EARTH_KM ** 2;
    };
    return polygonsOf(feature).reduce((sum, [outer, ...holes]) => sum + ringArea(outer) - holes.reduce((s, h) => s + ringArea(h), 0), 0);
  }

  // Point of the outline nearest to a position. Long straight borders are measured every half degree.
  function nearestOnOutline(feature, from) {
    let point = null;
    let km = Infinity;
    polygonsOf(feature).flat().forEach((ring) => {
      for (let i = 1; i < ring.length; i++) {
        const [ax, ay] = ring[i - 1];
        const [bx, by] = ring[i];
        const steps = Math.max(1, Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay)) * 2));
        for (let n = 1; n <= steps; n++) {
          const at = [ax + ((bx - ax) * n) / steps, ay + ((by - ay) * n) / steps];
          const away = kmBetween(from, at);
          if (away < km) [point, km] = [at, away];
        }
      }
    });
    return { point, km };
  }

  function shuffled(items) {
    const list = [...items];
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  }

  // From easy to hard where the items have a level: one question from each of ten groups, which get larger as they
  // get harder, so that the obscure ones come near the end. Else at random
  function pickQuestions(items) {
    const list = shuffled(items);
    if (!items[0]?.level || items.length <= QUIZ_QUESTIONS) return list.sort((a, b) => a.level - b.level || 0).slice(0, QUIZ_QUESTIONS);
    list.sort((a, b) => a.level - b.level);
    const from = (part) => Math.max(part, Math.round((part / QUIZ_QUESTIONS) ** 1.5 * list.length));
    return Array.from({ length: QUIZ_QUESTIONS }, (_, part) => list[from(part) + Math.floor(Math.random() * (from(part + 1) - from(part)))]);
  }

  // Everything that can be asked, and how many km off costs about two thirds of the points
  function quizPool(kind, slug, borders, capitals) {
    const areas = borders
      .filter((f) => slug === state.meta.allSlug || slug === `group-${f.properties.nation.toLowerCase().replaceAll(" ", "-")}`)
      .map((feature) => ({ feature, name: fullName(feature.properties), km2: areaKm2(feature) }));
    // Leave out what is too small to click
    const smallest = state.atlas === "world" ? 2000 : 0.00005 * areas.reduce((sum, a) => sum + a.km2, 0);
    const clickable = areas.filter((a) => a.km2 >= smallest && !QUIZ_SKIP.has(a.feature.properties.slug));
    const sizes = clickable.map((a) => a.km2).sort((a, b) => a - b);
    const scaleKm = 1.5 * Math.sqrt(sizes[Math.floor(sizes.length / 2)]);
    if (kind !== "capitals") return { items: clickable, scaleKm };
    const items = capitals.flatMap((city) => {
      const country = areas.find((a) => a.feature.properties.slug === city.country);
      return country ? [{ ...country, name: city.name, country: country.name, city: [city.lng, city.lat], level: city.level }] : [];
    });
    return { items, scaleKm };
  }

  function quizSetOptions() {
    const places = (kind) =>
      [["all-world", "the world"], ...CONTINENTS.map((name) => [`group-${name.toLowerCase().replace(" ", "-")}`, name])]
        .map(([slug, name]) => `<option value="${kind}:world:${slug}">${kind === "capitals" ? "Capitals" : "Countries"} of ${name}</option>`)
        .join("");
    const regions = Object.entries(SPLIT_COUNTRIES).map(([atlas, name]) => `<option value="regions:${atlas}:all-${atlas}">Regions of ${atlas === "us" || atlas === "uk" ? "the " : ""}${name}</option>`);
    return `<optgroup label="Places">
        <option value="view">Places on screen now</option>
        <option value="favorites">My favorites (${favorites.filter((place) => !Favorites.isCountry(place)).length})</option>
      </optgroup>
      <optgroup label="Countries">${places("countries")}</optgroup>
      <optgroup label="Capitals">${places("capitals")}</optgroup>
      <optgroup label="Regions of a country">${regions.join("")}</optgroup>`;
  }

  // What can be asked in a quiz about places
  function quizPlaces(set) {
    const ask = (place, where, photo) => ({ name: place.name, where, photo, city: [place.lng, place.lat], feature: null });
    let places;
    if (set === "favorites") {
      places = favorites.filter((place) => !Favorites.isCountry(place)).map((place) => ask(place, [place.region, place.country].filter(Boolean).join(", "), place.photo));
    } else if (roundMap || !mlMap) {
      return [];
    } else {
      const ids = findIdsInView();
      places = getFilteredLandmarks(true)
        .filter((item) => ids.has(item.id))
        .sort((a, b) => b.notability - a.notability)
        .slice(0, QUIZ_VIEW_PLACES)
        .map((item) => ask(item, state.atlas === "vegas" ? "" : item.regionName, knownPhoto(item)?.img));
    }
    const names = new Set(); // "Where is Hyde Park?" has one answer
    return places.filter(({ name, city }) => Math.abs(city[1]) < 85 && !names.has(name) && names.add(name));
  }

  // Frame around the places, with room to spare, so that its edges do not give the outer ones away
  function placeBounds(items) {
    const [[west, south], [east, north]] = quizBounds(items, null, [-85, 85]);
    const padLat = Math.max(0.002, (north - south) * 0.15);
    const padLng = Math.max(0.002, (east - west) * 0.15);
    const wide = east - west + 2 * padLng > 340;
    return [[wide ? -168 : west - padLng, Math.max(-82, south - padLat)], [wide ? 180 : east + padLng, Math.min(84, north + padLat)]];
  }

  function openQuizSetup() {
    const set = quiz?.set || (state.atlas in SPLIT_COUNTRIES ? `regions:${state.atlas}:all-${state.atlas}` : "countries:world:all-world");
    stopQuiz();
    setOptionsOpen(false);
    quiz = { phase: "setup", set };
    renderQuiz();
  }

  async function startQuiz(set) {
    const places = PLACE_QUIZZES[set] && ((quizRunning() && quiz.places) || quizPlaces(set)); // the same ones when played again
    if (places?.length < 3) {
      quiz = { phase: "setup", set, note: set === "view" && roundMap ? "This one does not work on the round map." : PLACE_QUIZZES[set] };
      renderQuiz();
      return;
    }
    const [kind, atlas, slug] = set === "view" ? ["view", state.atlas, state.region.slug] : set === "favorites" ? ["favorites", "world", "all-world"] : set.split(":");
    countryCard = null;
    renderDetailCard();
    const run = { places, phase: "loading", set, was3D: quizRunning() ? quiz.was3D : state.is3D };
    quiz = run;
    if (state.orbiting) setOrbiting(false);
    stopTour();
    // Flat, with north up: a drag then moves the map, and nobody gets lost
    state.is3D = false;
    update3DButton();
    state.sheetOpen = false;
    appShell.classList.add("quiz-on");
    stopSpeaking();
    stopAnthem();
    applySidebar();
    mlMap?.resize();
    renderQuiz();
    let capitals = null;
    try {
      [capitals] = await Promise.all([kind === "capitals" ? loadCapitals() : null, kind === "view" ? null : goTo(atlas, slug), ensureAtlasBordersLoaded(atlas, true)]);
    } catch (e) {
      if (quiz === run) stopQuiz();
      showLoadError(e, () => startQuiz(set));
      return;
    }
    if (quiz !== run) return;
    const borders = atlas === "vegas" ? [] : state.bordersByAtlas.get(atlas)?.features;
    if (state.atlas !== atlas || state.region?.slug !== slug || !borders) {
      stopQuiz();
      showLoadError(new Error("Quiz map not loaded"), () => startQuiz(set));
      return;
    }
    if (kind === "view") {
      state.selectedId = null;
      renderAll(); // without the pins and photos
    }
    const { items, scaleKm } = places ? { items: places, scaleKm: 0 } : quizPool(kind, slug, borders, capitals);
    const bounds = places ? placeBounds(items) : quizBounds(items, slug);
    const heightKm = 111 * (bounds[1][1] - bounds[0][1]);
    Object.assign(run, { borders, bounds, scaleKm: Math.max(scaleKm, heightKm / (places ? 8 : 10)), questions: pickQuestions(items), at: -1, points: 0, exact: 0, answers: [] });
    applyQuizToMap();
    nextQuestion();
  }

  function nextQuestion() {
    quiz.at += 1;
    quiz.phase = quiz.at < quiz.questions.length ? "ask" : "done";
    drawQuizAnswer();
    clearTimeout(quizAreaTimer);
    if (quiz.answers.length) quizAreaTimer = setTimeout(showQuizArea, QUIZ_LOOK_MS);
    else showQuizArea();
    renderQuiz();
  }

  // West, south, east and north of the main piece of land
  function mainBox(feature) {
    const boxes = outerRings(feature).map((ring) => {
      const lngs = ring.map((pt) => pt[0]);
      const lats = ring.map((pt) => pt[1]);
      return [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)];
    });
    return boxes.reduce((a, b) => ((b[2] - b[0]) * (b[3] - b[1]) > (a[2] - a[0]) * (a[3] - a[1]) ? b : a));
  }

  // Frame around everything that can be asked, so that no answer lies out of view
  function quizBounds(items, slug, [lowest, highest] = [-56, 74]) {
    if (slug === "all-world") return [[-168, -56], [180, 76]];
    const boxes = items
      .filter(({ feature, city }) => city || slug !== "group-europe" || feature.properties.slug !== "russia") // would shrink Europe
      .map(({ feature, city }) => (city ? [...city, ...city] : mainBox(feature)));
    // The Pacific islands lie on both sides of the date line
    const frame = (shift) => {
      const moved = boxes.map(([w, s, e, n]) => (shift && w < 0 ? [w + 360, s, e + 360, n] : [w, s, e, n]));
      const edge = (pick, i) => pick(...moved.map((box) => box[i]));
      return [[edge(Math.min, 0), Math.max(lowest, edge(Math.min, 1))], [edge(Math.max, 2), Math.min(highest, edge(Math.max, 3))]];
    };
    const [plain, shifted] = [frame(false), frame(true)];
    return shifted[1][0] - shifted[0][0] < plain[1][0] - plain[0][0] ? shifted : plain;
  }

  function showQuizArea() {
    if (!quizRunning() || !quiz.bounds) return;
    const side = MOBILE_QUERY.matches ? 14 : 60;
    mlMap.fitBounds(quiz.bounds, { padding: { top: 60, bottom: 215, left: side, right: side }, pitch: 0, bearing: 0, duration: 700 });
  }

  // The same place in the copy of the world on screen
  const nearView = ([lng, lat]) => [lng - 360 * Math.round((lng - mlMap.getCenter().lng) / 360), lat];

  function answerQuestion({ lng, lat }) {
    if (quiz.phase !== "ask") return;
    if (performance.now() - (quiz.answeredAt ?? -Infinity) < QUIZ_PAUSE_MS) {
      quizAreaTimer = setTimeout(showQuizArea, QUIZ_LOOK_MS); // pressing the button stopped it
      return;
    }
    const from = [lng, lat];
    const question = quiz.questions[quiz.at];
    const { feature, city } = question;
    let to = city;
    let km = city ? kmBetween(from, city) : 0;
    let exact = city ? km <= quiz.scaleKm * 0.1 : findFeatureAt({ features: [feature] }, { lng, lat }) !== undefined;
    if (!city && !exact) ({ point: to, km } = nearestOnOutline(feature, from));
    const points = exact ? 100 : Math.min(95, Math.round(100 * Math.exp(-km / quiz.scaleKm)));
    const clicked = findFeatureAt({ features: quiz.borders }, { lng, lat });
    quiz.answers.push({ question, from, to, km, exact, points, clicked: clicked && clicked !== feature ? fullName(clicked.properties) : "" });
    quiz.points += points;
    if (exact) quiz.exact += 1;
    quiz.answeredAt = performance.now();
    nextQuestion();
  }

  function labelPointOf(feature) {
    const label = computeRegionLabelGeoJson({ features: [feature] }).features[0];
    return label.geometry.coordinates;
  }

  function addQuizMarker(className, at, text, anchor) {
    const element = document.createElement("div");
    element.className = className;
    element.textContent = text;
    quizMarkers.push(new maplibregl.Marker({ element, anchor }).setLngLat(at).addTo(mlMap));
  }

  // For each answer so far: the right place, the pin that was dropped, and a line between them.
  // Earlier ones stay on the map, fainter than the latest, unless they are switched off.
  function drawQuizAnswer() {
    quizMarkers.forEach((marker) => marker.remove());
    quizMarkers = [];
    const shapes = [];
    (quizRunning() ? quiz.answers || [] : []).forEach(({ question, from, to, exact }, i) => {
      const { feature, city, name } = question;
      const past = i < quiz.answers.length - 1;
      if (past && !state.quizKeepsAnswers) return;
      const faded = past ? " is-past" : "";
      const properties = { past };
      if (feature) shapes.push({ type: "Feature", properties, geometry: feature.geometry });
      if (!exact) {
        // The short way round, also across the Pacific
        const lng = to[0] - 360 * Math.round((to[0] - from[0]) / 360);
        shapes.push({ type: "Feature", properties, geometry: { type: "LineString", coordinates: [from, [lng, to[1]]] } });
      }
      if (city) {
        addQuizMarker("quiz-city" + faded, city, "", "center");
        addQuizMarker("quiz-name" + faded, city, name, "top");
      } else {
        // Above the area when it is too small to hold the name
        const [west, south, east, north] = mainBox(feature);
        const [a, b] = [mlMap.project([west, north]), mlMap.project([east, south])];
        const fits = b.x - a.x > 25 + (past ? 6 : 8) * name.length && b.y - a.y > (past ? 32 : 45);
        if (fits) addQuizMarker("quiz-name" + faded, labelPointOf(feature), name, "center");
        else addQuizMarker("quiz-name" + faded, [(west + east) / 2, north], name, "bottom");
      }
      addQuizMarker("quiz-pin" + faded, from, "📍", "bottom");
    });
    if (mlMap && state.styleReady) setSourceData("quiz-answer", { type: "FeatureCollection", features: shapes });
  }

  // Hides every name on the map, which would give the answers away, or brings them back
  function applyQuizToMap() {
    if (!mlMap || !state.styleReady) return;
    if (quizRunning()) {
      mlMap.getStyle().layers.forEach(({ id, type, layout }) => {
        if (type !== "symbol" || id.startsWith("atlas-") || layout?.visibility === "none") return;
        mlMap.setLayoutProperty(id, "visibility", "none");
        quizHiddenLayers.push(id);
      });
      if (!mlMap.getSource("quiz-answer")) {
        // Unlike the borders, which are gold, or red on the light map
        const onLight = isLightBasemap();
        const byAge = (past, latest) => ["case", ["get", "past"], past, latest];
        mlMap.addSource("quiz-answer", { type: "geojson", data: NO_FEATURES });
        const areas = ["==", ["geometry-type"], "Polygon"];
        const line = ["==", ["geometry-type"], "LineString"];
        mlMap.addLayer({ id: "quiz-area", type: "fill", source: "quiz-answer", filter: areas, paint: { "fill-color": "#22c55e", "fill-opacity": byAge(0.2, 0.42) } });
        mlMap.addLayer({ id: "quiz-outline", type: "line", source: "quiz-answer", filter: areas, paint: { "line-color": "#22c55e", "line-width": byAge(1.2, 2), "line-opacity": byAge(0.7, 1) } });
        mlMap.addLayer({ id: "quiz-line-edge", type: "line", source: "quiz-answer", filter: line, paint: { "line-color": onLight ? "#ffffff" : "#04121f", "line-width": byAge(3.5, 6), "line-opacity": byAge(0.45, 0.85) } });
        mlMap.addLayer({ id: "quiz-line", type: "line", source: "quiz-answer", filter: line, paint: { "line-color": onLight ? "#6d28d9" : "#22d3ee", "line-width": byAge(1.6, 3), "line-opacity": byAge(0.65, 1), "line-dasharray": [2, 1.5] } });
      }
    } else {
      quizHiddenLayers.forEach((id) => mlMap.getLayer(id) && mlMap.setLayoutProperty(id, "visibility", "visible"));
      quizHiddenLayers = [];
    }
    updateBordersAndOverlays();
    drawQuizAnswer();
  }

  function stopQuiz() {
    const running = quizRunning();
    const was3D = quiz?.was3D;
    quiz = null;
    renderQuiz();
    if (!running) return;
    state.is3D = was3D;
    update3DButton();
    appShell.classList.remove("quiz-on");
    applySidebar();
    applyQuizToMap();
    savePrefs();
    if (!mlMap) return;
    mlMap.resize();
    if (spinsGlobe() && state.region) {
      ownCamera = regionCamera(state.region);
      mlMap.easeTo({ ...ownCamera, bearing: 0, duration: 600 });
    } else if (was3D) mlMap.easeTo({ pitch: 50, duration: 600 });
    if (state.region) renderAll();
  }

  function distanceText(km) {
    return km < 1 ? "less than 1 km" : `${km < 10 ? km.toFixed(1) : Math.round(km).toLocaleString("en")} km`;
  }

  function resultText() {
    const { question, exact, km, clicked } = quiz.answers.at(-1);
    const { city, name, country, where } = question;
    if (quiz.places) return `${exact ? "Spot on!" : `${km < 1 ? `${Math.max(10, Math.round(km * 100) * 10)} m` : distanceText(km)} away.`}${where ? ` ${where}.` : ""}`;
    if (city) return `${exact ? "Spot on!" : `${distanceText(km)} away.`} ${name === country ? "" : `${name} is the capital of ${country}.`}`;
    return exact ? "Correct!" : `${distanceText(km)} away.${clicked ? ` You clicked ${clicked}.` : ""}`;
  }

  function renderQuiz() {
    quizPanel.classList.toggle("hidden", !quiz);
    quizBtn.classList.toggle("is-active", Boolean(quiz));
    if (!quiz) return;
    const { phase } = quiz;
    const button = (action, text, main = true) => `<button type="button" class="action-btn${main ? " is-active" : ""}" data-quiz="${action}">${text}</button>`;
    const keep = `<label class="quiz-keep"><input type="checkbox"${state.quizKeepsAnswers ? " checked" : ""} /> Keep all guesses on the map</label>`;
    const last = quiz.answers?.at(-1);
    const answer = last ? `<div class="quiz-last"><span><strong>${escapeHtml(last.question.name)}</strong> <b class="quiz-points">+${last.points}</b></span><span>${escapeHtml(resultText())}</span></div>` : "";
    let html = "";
    if (phase === "setup") {
      html = `<strong>What do you want to be tested on?</strong>
        <div class="quiz-row"><select id="quizSet" class="county-select" aria-label="Quiz subject">${quizSetOptions()}</select>${button("start", "Start")}</div>
        ${quiz.note ? `<span role="status">${quiz.note}</span>` : ""}`;
    } else if (phase === "loading") {
      html = "<strong>Loading…</strong>";
    } else if (phase === "done") {
      const { points, exact, questions } = quiz;
      html = `${answer}<strong class="quiz-question">${points} out of ${(questions.length * 100).toLocaleString("en")} points</strong>
        <span>${exact} of ${questions.length} exactly right</span>
        <div class="quiz-row">${button("start", "Play again")}${button("setup", "Change quiz", false)}</div>`;
    } else {
      const { at, questions, points } = quiz;
      html = `<span class="quiz-progress">Question ${at + 1} of ${questions.length} · ${points} points</span>
        <strong class="quiz-question">Where is ${escapeHtml(questions[at].name)}?</strong>`;
      if (questions[at].photo) html = `<div class="quiz-place"><img src="${escapeHtml(questions[at].photo)}" alt="" /><div>${html}</div></div>`;
      html = answer + html + (last ? "" : "<span>Click where you think it is. Drag to move the map.</span>");
    }
    quizPanel.innerHTML = `<div aria-live="polite">${html}</div>${phase === "setup" || phase === "loading" ? "" : keep}<button type="button" class="quiz-close" data-quiz="stop" title="End the quiz (Esc)" aria-label="End the quiz">×</button>`;
    if (phase === "setup") document.getElementById("quizSet").value = quiz.set;
    quizPanel.querySelector(".quiz-place img")?.addEventListener("error", (e) => e.target.remove());
    quizPanel.querySelector(".action-btn")?.focus({ preventScroll: true }); // so that Enter goes on
  }

  quizBtn.addEventListener("click", () => (quiz ? stopQuiz() : openQuizSetup()));
  quizPanel.addEventListener("click", (e) => {
    const action = e.target.closest("[data-quiz]")?.dataset.quiz;
    if (action === "start") startQuiz(document.getElementById("quizSet")?.value || quiz.set);
    if (action === "setup") openQuizSetup();
    if (action === "stop") stopQuiz();
  });
  ["mousedown", "wheel", "touchstart"].forEach((evt) => {
    document.getElementById("map").addEventListener(evt, () => clearTimeout(quizAreaTimer), { passive: true, capture: true }); // the visitor moves the map
  });
  quizPanel.addEventListener("change", (e) => {
    if (!e.target.closest(".quiz-keep")) return;
    state.quizKeepsAnswers = e.target.checked;
    savePrefs();
    drawQuizAnswer();
    quizPanel.querySelector(".action-btn")?.focus({ preventScroll: true }); // so that Enter still goes on
  });

  /* ---------------- BOTTOM DOCK TABS & SCROLLABLE THUMBNAILS ---------------- */
  const dockPanelThumbnails = document.getElementById("dockPanelThumbnails");
  const dockPanelTimeline = document.getElementById("dockPanelTimeline");
  const thumbControlsEl = document.getElementById("thumbControls");
  const thumbCountLabel = document.getElementById("thumbCountLabel");
  const thumbStripEl = document.getElementById("thumbStrip");
  const thumbPrevBtn = document.getElementById("thumbPrevBtn");
  const thumbNextBtn = document.getElementById("thumbNextBtn");
  let thumbObserver = null;

  // With the bar hidden this still says that the map shows one year only
  function syncDockShowBtn() {
    dockShowBtn.textContent = state.timeMachine ? `▴ Timeline · ${formatYear(state.year)}` : `▴ ${bottomDockEl.classList.contains("showing-timeline") ? "Timeline" : "Thumbnails"}`;
  }

  // The bar with the thumbnails and the timeline can make way for the map
  function applyDock() {
    appShell.classList.toggle("dock-hidden", !state.dockShown);
    syncDockShowBtn();
  }

  function setDockOpen(open) {
    const untouched = spinsGlobe() && state.region && !movedCamera();
    state.dockShown = open;
    applyDock();
    savePrefs();
    if (untouched) {
      ownCamera = regionCamera(state.region); // the globe grows or shrinks to fit
      mlMap.easeTo({ ...ownCamera, duration: 400 });
    }
    scheduleViewRefresh();
    schedulePhotoPins();
  }

  dockHideBtn.addEventListener("click", () => {
    setDockOpen(false);
    dockShowBtn.focus({ preventScroll: true });
  });
  dockShowBtn.addEventListener("click", () => {
    if (state.timeMachine) state.dockTab = "timeline"; // as it says
    applyDockTab();
    setDockOpen(true);
    dockHideBtn.focus({ preventScroll: true });
  });

  function applyDockTab() {
    // The open desktop sidebar already lists every place with its photo, so showing the
    // strip too would duplicate it. Collapse the sidebar (or use a phone) to get the strip.
    const listVisible = !MOBILE_QUERY.matches && state.sidebarOpen;
    const isThumbs = state.dockTab === "thumbnails" && !listVisible;
    bottomDockEl.classList.toggle("timeline-only", listVisible);
    bottomDockEl.classList.toggle("showing-timeline", !isThumbs);
    if (dockPanelThumbnails) dockPanelThumbnails.classList.toggle("hidden", !isThumbs);
    if (dockPanelTimeline) dockPanelTimeline.classList.toggle("hidden", isThumbs);
    if (thumbControlsEl) thumbControlsEl.classList.toggle("hidden", !isThumbs);
    document.querySelectorAll(".dock-tab").forEach((btn) => {
      const active = btn.dataset.dockTab === state.dockTab;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    applyDock();
    scheduleViewRefresh(); // the dock may now cover more or less of the map
  }

  document.querySelectorAll(".dock-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.dockTab = btn.dataset.dockTab === "timeline" ? "timeline" : "thumbnails";
      applyDockTab();
      savePrefs();
      if (state.dockTab === "thumbnails") {
        renderThumbStrip(getFilteredLandmarks());
      }
    });
  });

  if (thumbPrevBtn && thumbStripEl) {
    thumbPrevBtn.addEventListener("click", () => {
      thumbStripEl.scrollBy({ left: -460, behavior: "smooth" });
    });
  }
  if (thumbNextBtn && thumbStripEl) {
    thumbNextBtn.addEventListener("click", () => {
      thumbStripEl.scrollBy({ left: 460, behavior: "smooth" });
    });
  }
  if (thumbStripEl) {
    thumbStripEl.addEventListener(
      "wheel",
      (e) => {
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
          e.preventDefault();
          thumbStripEl.scrollLeft += e.deltaY;
        }
      },
      { passive: false }
    );
  }

  function renderThumbStrip(visible) {
    if (!thumbStripEl) return;
    const slice = visible.slice(0, 100);
    if (thumbCountLabel) {
      thumbCountLabel.textContent =
        visible.length > slice.length
          ? `${slice.length} of ${visible.length.toLocaleString()}`
          : `${visible.length.toLocaleString()} site${visible.length === 1 ? "" : "s"}`;
    }

    if (!slice.length) {
      thumbStripEl.innerHTML = `<div class="empty-state" style="padding:18px 8px;">No landmarks match the current filter${state.viewOnly ? " in this view" : ""}.</div>`;
      return;
    }

    thumbStripEl.innerHTML = slice
      .map((item) => {
        const selectedCls = item.id === state.selectedId ? "selected" : "";
        const sub =
          spansRegions() && item.regionName
            ? `${item.regionName} · ${item.yearDisplay}`
            : item.yearDisplay;
        return `
          <button type="button" class="thumb-card ${selectedCls}" data-id="${item.id}" role="listitem" title="${escapeHtml(item.name)}">
            ${thumbImageHtml(item, state.sortMode === "rank" ? item._displayRank : null)}
            <div class="thumb-body">
              <span class="thumb-title">${escapeHtml(item.name)}</span>
              <span class="thumb-meta">${escapeHtml(sub)}</span>
            </div>
          </button>
        `;
      })
      .join("");

    thumbObserver = observeThumbs(thumbObserver, thumbStripEl, ".thumb-card", slice, "0px 240px");
    thumbStripEl.querySelectorAll(".thumb-card").forEach((card) => {
      card.addEventListener("mouseenter", () => previewLandmark(card.dataset.id));
      card.addEventListener("mouseleave", cancelHoverPreview);
      card.addEventListener("click", () => selectLandmark(card.dataset.id, true));
    });
  }

  function syncThumbStripSelection() {
    if (!thumbStripEl) return;
    thumbStripEl.querySelectorAll(".thumb-card").forEach((el) => {
      const isSel = el.dataset.id === state.selectedId;
      el.classList.toggle("selected", isSel);
      if (isSel && state.dockTab === "thumbnails") {
        // Not scrollIntoView: that may also scroll the page and push the header off screen
        thumbStripEl.scrollTo({ left: el.offsetLeft - thumbStripEl.offsetLeft - (thumbStripEl.clientWidth - el.offsetWidth) / 2, behavior: "smooth" });
      }
    });
  }

  const dockResizeHandleEl = document.getElementById("dockResizeHandle");

  function applyThumbSize(h) {
    const clamped = Math.max(52, Math.min(240, Math.round(h)));
    state.thumbHeight = clamped;
    if (bottomDockEl) {
      bottomDockEl.style.setProperty("--thumb-img-h", `${clamped}px`);
      bottomDockEl.style.setProperty("--thumb-card-w", `${Math.round(clamped * 2.06)}px`);
    }
  }

  if (dockResizeHandleEl && bottomDockEl) {
    let dragStartY = 0;
    let dragStartH = state.thumbHeight;
    let isDraggingDock = false;

    const onDragMove = (clientY) => {
      if (!isDraggingDock) return;
      const dy = dragStartY - clientY;
      applyThumbSize(dragStartH + dy);
    };

    const onDragEnd = () => {
      if (!isDraggingDock) return;
      isDraggingDock = false;
      document.body.classList.remove("resizing-dock");
      savePrefs();
      scheduleViewRefresh();
    };

    dockResizeHandleEl.addEventListener("mousedown", (e) => {
      if (state.dockTab !== "thumbnails") return;
      e.preventDefault();
      isDraggingDock = true;
      dragStartY = e.clientY;
      dragStartH = state.thumbHeight;
      document.body.classList.add("resizing-dock");
    });
    window.addEventListener("mousemove", (e) => onDragMove(e.clientY));
    window.addEventListener("mouseup", onDragEnd);

    dockResizeHandleEl.addEventListener(
      "touchstart",
      (e) => {
        if (state.dockTab !== "thumbnails" || !e.touches.length) return;
        isDraggingDock = true;
        dragStartY = e.touches[0].clientY;
        dragStartH = state.thumbHeight;
        document.body.classList.add("resizing-dock");
      },
      { passive: true }
    );
    window.addEventListener(
      "touchmove",
      (e) => {
        if (isDraggingDock && e.touches.length) onDragMove(e.touches[0].clientY);
      },
      { passive: true }
    );
    window.addEventListener("touchend", onDragEnd);

    dockResizeHandleEl.addEventListener("dblclick", () => {
      applyThumbSize(84);
      savePrefs();
    });
  }

  /* ---------------- SIDEBAR / SHEET, OPTIONS MENU & THEME ---------------- */

  function isSidebarShown() {
    return MOBILE_QUERY.matches ? state.sheetOpen : state.sidebarOpen;
  }

  function updateSidebarToggle() {
    const shown = isSidebarShown();
    sidebarToggleLabel.textContent = shown ? "Hide list" : state.region ? state.region.name : "Places";
    sidebarToggleBtn.setAttribute("aria-expanded", String(shown));
    sidebarToggleBtn.title = shown ? "Hide the list" : "Search, countries and filters";
  }

  // Says how many filters are on, as they are out of sight while folded in
  const panelFiltersBtn = document.getElementById("panelFiltersBtn");
  function syncFiltersButton() {
    const on = [state.filter !== "all", state.placeGroup !== "all", state.rankMode !== "auto" && state.rankMode !== "all", state.viewOnly].filter(Boolean).length;
    appShell.classList.toggle("filters-open", state.filtersOpen);
    panelFiltersBtn.textContent = `Filters${on ? ` · ${on}` : ""} ${state.filtersOpen ? "▴" : "▾"}`;
    panelFiltersBtn.classList.toggle("is-active", on > 0);
    panelFiltersBtn.setAttribute("aria-expanded", String(state.filtersOpen));
  }

  panelFiltersBtn.addEventListener("click", () => {
    state.filtersOpen = !state.filtersOpen;
    syncFiltersButton();
    savePrefs();
    schedulePhotoPins(0); // the photos make room for it
  });
  document.getElementById("panelListBtn").addEventListener("click", () => setSidebarOpen(true));

  function applySidebar() {
    const mobile = MOBILE_QUERY.matches;
    appShell.classList.toggle("sidebar-collapsed", !state.sidebarOpen);
    appShell.classList.toggle("compact-panel", !mobile && !state.sidebarOpen && !state.panelHidden);
    syncFiltersButton();
    appShell.classList.toggle("sheet-open", mobile && state.sheetOpen);
    updateSidebarToggle();
    applyDockTab();
  }

  // Only where the browser lets a page do it, and on touch screens: a computer has F11
  const fullscreenBtn = document.getElementById("fullscreenBtn");
  const page = document.documentElement;
  const enterFullscreen = page.requestFullscreen || page.webkitRequestFullscreen;
  const isFullscreen = () => Boolean(document.fullscreenElement || document.webkitFullscreenElement);
  // In full screen an iPad puts a button to leave it in the corner, and the clock along the top: only the name of the device tells
  const IS_IPAD = /iPad|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
  if (TOUCH_QUERY.matches && enterFullscreen && (document.fullscreenEnabled || document.webkitFullscreenEnabled)) {
    fullscreenBtn.classList.remove("hidden");
    fullscreenBtn.addEventListener("click", async () => {
      try {
        if (isFullscreen()) await (document.exitFullscreen || document.webkitExitFullscreen).call(document);
        else await enterFullscreen.call(page);
      } catch (e) {
        console.warn("No full screen:", e);
      }
    });
    ["fullscreenchange", "webkitfullscreenchange"].forEach((type) =>
      document.addEventListener(type, () => {
        const on = isFullscreen();
        fullscreenBtn.classList.toggle("is-active", on);
        fullscreenBtn.title = on ? "Leave full screen" : "Full screen";
        fullscreenBtn.setAttribute("aria-label", fullscreenBtn.title);
        appShell.classList.toggle("ipad-fullscreen", on && IS_IPAD);
        schedulePhotoPins(0);
      })
    );
  }

  // The panel on the map can shrink to the button with the name of the region
  function setPanelHidden(hidden) {
    state.panelHidden = hidden;
    applySidebar();
    savePrefs();
    schedulePhotoPins(0); // the photos make room for it, or take it
  }

  function setSidebarOpen(open) {
    if (MOBILE_QUERY.matches) {
      state.sheetOpen = open;
    } else {
      state.sidebarOpen = open;
      savePrefs();
    }
    applySidebar();
    if (MOBILE_QUERY.matches) (open ? document.getElementById("closeSidebarBtn") : sidebarToggleBtn).focus({ preventScroll: true });
  }

  // Layers and Settings: at most one is open. The mouse opens them by resting on them, and a click keeps one open.
  // The delays: passing by does not open a menu, and a small detour on the way to a switch does not close it.
  const MENU_OPEN_MS = 90;
  const MENU_CLOSE_MS = 350;
  let menuTimer = null;
  let menuKept = false;

  function openMenu(menu, kept = false) {
    clearTimeout(menuTimer);
    menuKept = Boolean(menu) && kept;
    mapActionsEl.querySelectorAll(".action-menu").forEach((other) => {
      other.classList.toggle("open", other === menu);
      other.querySelector(".menu-btn").setAttribute("aria-expanded", String(other === menu));
    });
  }

  mapActionsEl.querySelectorAll(".menu-btn").forEach((btn) => {
    const menu = btn.parentElement;
    btn.addEventListener("click", () => openMenu(menu.classList.contains("open") && menuKept ? null : menu, true));
    const later = (action, ms) => {
      clearTimeout(menuTimer);
      menuTimer = setTimeout(action, ms);
    };
    menu.addEventListener("pointerenter", (e) => {
      if (e.pointerType !== "mouse" || e.buttons) return; // a finger taps, and a drag of the map is not a visit
      if (menu.classList.contains("open")) clearTimeout(menuTimer);
      else later(() => openMenu(menu), MENU_OPEN_MS);
    });
    menu.addEventListener("pointerleave", (e) => {
      if (e.pointerType !== "mouse") return;
      if (menuKept) clearTimeout(menuTimer);
      else later(() => openMenu(null), MENU_CLOSE_MS);
    });
  });

  function setOptionsOpen(open) {
    openMenu(null);
    mapActionsEl.classList.toggle("open", open);
    mapOptionsBtn.classList.toggle("is-active", open);
    mapOptionsBtn.setAttribute("aria-expanded", String(open));
  }

  // Text size of the list and the place card
  function setTextSize(percent) {
    state.textSize = Math.min(160, Math.max(80, percent));
    document.documentElement.style.setProperty("--text-scale", state.textSize / 100);
    document.getElementById("textSizeBtn").textContent = `Text ${state.textSize}%`;
    document.getElementById("textSmallerBtn").disabled = state.textSize <= 80;
    document.getElementById("textLargerBtn").disabled = state.textSize >= 160;
  }
  [["textSmallerBtn", -10], ["textSizeBtn", 0], ["textLargerBtn", 10]].forEach(([id, step]) => {
    document.getElementById(id).addEventListener("click", () => {
      setTextSize(step ? state.textSize + step : 100);
      savePrefs();
    });
  });
  setTextSize(state.textSize);

  function applyTheme(theme) {
    const changed = state.theme !== theme;
    state.theme = theme;
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]').content = theme === "light" ? "#e3e9ef" : "#0a1017";
    themeBtn.classList.toggle("is-active", theme === "dark");
    themeBtn.setAttribute("aria-pressed", String(theme === "dark"));
    baseStyleBtn.textContent = theme === "light" ? "Light" : "Dark";
    // Only the plain basemap follows the theme; Topo and Satellite look the same in both
    if (changed && shownStyle() === "dark") reloadMapStyle();
  }

  sidebarToggleBtn.addEventListener("click", () => {
    if (!MOBILE_QUERY.matches && !state.sidebarOpen && state.panelHidden) setPanelHidden(false);
    else setSidebarOpen(!isSidebarShown());
  });
  document.getElementById("panelHideBtn").addEventListener("click", () => {
    setPanelHidden(true);
    sidebarToggleBtn.focus({ preventScroll: true });
  });
  document.getElementById("closeSidebarBtn").addEventListener("click", () => setSidebarOpen(false));
  document.getElementById("sidebarBackdrop").addEventListener("click", () => setSidebarOpen(false));
  mapOptionsBtn.addEventListener("click", () => setOptionsOpen(!mapActionsEl.classList.contains("open")));
  document.addEventListener("pointerdown", (e) => {
    if (!e.target.closest("#mapActions, #mapOptionsBtn")) setOptionsOpen(false);
    else if (!e.target.closest(".action-menu")) openMenu(null);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    const optionsOpen = mapActionsEl.classList.contains("open") || Boolean(mapActionsEl.querySelector(".action-menu.open"));
    setOptionsOpen(false);
    if (historyRun && !state.selectedId) stopHistory();
    else if (historyRun) closeDetailBtn.click();
    else if (favoritesShown) closeFavorites();
    else if (quiz) stopQuiz();
    else if (tourActive) stopTour();
    else if (!optionsOpen && (state.selectedId || countryCard) && e.target !== searchInput) closeDetailBtn.click();
    if (MOBILE_QUERY.matches && state.sheetOpen) setSidebarOpen(false);
  });
  themeBtn.addEventListener("click", () => {
    state.themeChoice = state.theme === "light" ? "dark" : "light";
    applyTheme(state.themeChoice);
    savePrefs();
  });
  window.matchMedia("(prefers-color-scheme: light)").addEventListener("change", (e) => {
    if (!state.themeChoice) applyTheme(e.matches ? "light" : "dark");
  });
  MOBILE_QUERY.addEventListener("change", () => {
    state.sheetOpen = false;
    applySidebar();
    if (state.region) renderAll();
  });

  // Anything stacked above the dock (card, hint, attribution) is positioned from its real height
  document.addEventListener("pointerdown", (e) => (lastPointerType = e.pointerType), { capture: true });

  new ResizeObserver(() => {
    bottomDockEl.parentElement.style.setProperty("--dock-h", `${bottomDockEl.offsetHeight}px`);
    refitRoundMap();
  }).observe(bottomDockEl);

  setupKeyboard();
  mouseHintEl.classList.toggle("hidden", state.hintSeen);
  applyTheme(state.theme);
  applySidebar();
  applyThumbSize(state.thumbHeight);

  /* ---------------- BOOTSTRAP ---------------- */
  readFavorites();
  showFavorites();
  searchInput.value = state.search;
  const firstLoad = switchAtlas(state.atlas, null, true);
  loadToday();
  if (link?.quizSet && quizSetOptions().includes(`value="${link.quizSet}"`)) {
    firstLoad.then(() => state.region && !quiz && startQuiz(link.quizSet));
  }
})();
