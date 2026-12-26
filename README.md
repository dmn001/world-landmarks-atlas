# Picture Atlas

[![CI](https://github.com/dmn001/world-landmarks-atlas/actions/workflows/ci.yml/badge.svg)](https://github.com/dmn001/world-landmarks-atlas/actions/workflows/ci.yml)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue.svg)](https://www.gnu.org/licenses/agpl-3.0)
[![Live Demo](https://img.shields.io/badge/Live-Demo-brightgreen)](https://pictureatlas.pages.dev)

An interactive, zero-API-key **3D map and chronological timeline** exploring historic and modern landmarks across **World**, **Europe**, **United States**, and **United Kingdom** — plus a featured street-level Time Machine deep dive of the **Las Vegas Strip**.

**Live Demo:** https://pictureatlas.pages.dev

## Features

- **Global & Regional Atlases**
  - **World** — Countries on every continent, plus Antarctica with its research stations and explorers' huts, on a round map with the South Pole in the middle
  - **Europe** — Direct one-click continental focus across European countries
  - **United States** — All 50 US states + District of Columbia
  - **United Kingdom** — All 93 counties across England, Scotland, Wales, and Northern Ireland
- **★ Featured Deep Dive: Las Vegas Strip (1941–2028)** — Street-level Time Machine showcase demonstrating how the same 3D engine zooms from continents down to individual resort parcels, complete with predecessor/successor lineage.
- **Interactive 3D Terrain & Buildings** — Powered by **MapLibre GL JS** with **Dark**, **Topo**, and **Satellite** styles, 3D elevation terrain, 3D camera orbit/tilt/compass HUD, smart non-overlapping map labels, and zero API keys required.
- **Globe** — The map opens in 2D; the **3D** switch in the top bar tilts it. Zoomed out in 3D, the world is a globe you can spin. It turns into the normal map as you zoom in, and the 2D view stays flat.
- **Era-Weighted Timeline** — Drag through history from 3500 BC to the present day to see which landmarks were standing in any year. **History** plays it as a show.
- **Play History** — **History** in the top bar plays the past in under a minute: places light up in the order in which they were built, and photos of the best-known ones fill the edge of the map in the order of time, clockwise from the top. The show starts shortly before the first place. A line joins each new photo to its place for a few seconds, and any other one you point at. Click a photo for its card, while the show waits. In 3D the globe turns from the ancient Near East to the Americas, with one photo at a time. A bar chart shows how many places come from each stretch of time; drag along it to go back and forth. Click another country to see its own history, or the sea for the whole world again. It works for the world, a country or a county, with the places whose year is known.
- **Notability Ranking & Tour Mode** — Filter by category, search for landmarks, countries and regions, or highlight the Top 3 per region / Top 10 / Top 20 / Top 50 / Top 100 landmarks. **Auto** shows every place, and on a crowded map draws the best-known ones larger, with fewer names.
- **Current View Only** — Optionally list and rank everything on screen, whichever country it is in. The list follows the map as you move it.
- **Historic / Attractions / Nature** — One tap narrows the map and list to a kind of place. A place can be in several groups: the Colosseum is both historic and an attraction.
- **Guided Tour** — Visits the top 10 places in the list. Each stop shows the whole country first (the state in the US, the county in the UK), then flies in, and a progress bar shows when it moves on. Step back and forth, pause, and choose how long to stay.
- **Country Cards** — Choose a country and its card opens: flag, capital, people, size, languages, money, a short introduction, its best-known landmarks and a button that plays the anthem. The card also says so when a country is disputed or not widely recognised. Switch it off under Settings, or open it with **About** above the map. **Country flags**, under Layers, shows the flags on the map. While you look at a landmark or watch Play history, the country stays small in the corner, and its anthem plays on.
- **Quiz** — "Where is Andalusia?" Click the map and score by how close you were. Ten questions on countries, capitals, the regions of one country, the places on screen, or your favorites, with every name hidden. Capitals go from well known to hard.
- **Shareable Links** — The address follows the map: region, position, open place, map style and filters. Copy it, or press **Copy link**, and whoever opens it sees the same view, without any change to their own settings. A link copied during a quiz starts the same kind of quiz. The format is described in `static/links.js`.
- **Text Size** — Settings has − and + buttons for the text in the list and the place details (80% to 160%).
- **Keyboard** — Hold the arrow keys to glide over the map, or add Shift to turn and tilt. `+` / `-` zoom, `/` searches, `V` toggles Current view only, `L` the list, `B` the bar with thumbnails and timeline, `N` faces north, `T` goes to today's landmark, `R` to a random place, and `Esc` closes the open place. During a tour, left and right change stop and Space pauses.
- **More Places As You Zoom In** — Beyond the main landmarks, tens of thousands of lesser-known places load only for the area on screen. Crowded cities stay readable: a place appears once there is free space for it.
- **Photo Pins** — On desktop, the most notable places in view appear as photos on the map, each with a dot on its exact spot. Photos use free space nearby, with a line to their dot, and stay on the same side of it while you zoom. When too few would fit on the map, they line up around its edge instead, each on the side on which its place lies. They stay put while you move the map, and a place too far from the edge keeps its dot. **Layers** has a choice between the two; Auto switches by itself.
- **Read Aloud** — The speaker button beside the name of an open place reads its name and description, with the speech that is built into the browser.
- **Google Maps** — A link on the card of a place opens it there, with opening hours, reviews, what is nearby and the way to it.
- **Today's Landmark** — Each day of the year has its own landmark, with what happened there on that date, such as the opening of a bridge or the first climb of a mountain. A card with the date shows it, and the calendar button in the top bar always leads back to it.
- **Smallest First** — The button beside the list of countries, states or counties sorts it by size. The arrows then lead from the smallest to the largest, starting with Vatican City.
- **Surprise Me** — The dice button flies to a random place that is worth seeing but not world-famous.
- **Favorites** — The heart beside the name of an open place saves it, and the heart in the top bar lists what you saved. Export the list as text, as JSON, or as a page with photos to print or save as PDF. It stays in your browser, without an account; the JSON file can be loaded again, also on another computer, and is GeoJSON, which map programs can open. The format is described in `static/favorites.js`.
- **Phone-Friendly, Light & Dark** — Full-screen touch map with a slide-up places panel on phones, a small panel over the map on desktop that opens into a list, and a light/dark mode that follows the system setting until changed.

## Quick Start

```bash
pip install -r requirements.txt
python app.py
```

Open `http://127.0.0.1:5000` in your browser.

### Running Tests

```bash
python -m unittest discover -s tests -v
```

## API Endpoints

| Endpoint | Description |
| --- | --- |
| `GET /api/atlas/:atlas/meta` | Region index, overview counts, and timeline stops (`world`, `us`, `uk`, `vegas`, or a split country such as `canada`) |
| `GET /api/atlas/:atlas/borders` | GeoJSON border polygons for the selected atlas |
| `GET /api/atlas/:atlas/extras/:tile` | Lesser-known places in one 5-degree square (tiles are listed in `meta`) |
| `GET /api/atlas/:atlas/region/:slug` | Landmarks, eras, and camera framing for a region, group (`group-*`), or full atlas (`all-*`) |

## Project Structure

```text
├── .github/workflows/ci.yml   # GitHub Actions CI (unittest)
├── app.py                     # Flask backend & JSON API
├── data/                      # World, US, UK, and Vegas landmark datasets, and 15 countries split by region
├── templates/index.html       # Web UI template
├── static/                    # CSS & 3D MapLibre client app
├── pipeline/                  # Rebuilds the datasets from Wikidata and Wikipedia dumps
├── scripts/                   # Dataset builder script
└── tests/                     # Automated API and pipeline tests
```

## Data Sources & Attribution

- **World borders:** [Natural Earth](https://www.naturalearthdata.com/) (`ne_10m_admin_0_countries_lakes`, Public Domain), written by `scripts/build_borders.py`
- **US state borders:** [Natural Earth](https://www.naturalearthdata.com/) (`ne_10m_admin_1_states_provinces_lakes`, Public Domain), written by the same script
- **Regions of 15 countries, such as China and Canada:** landmarks from the world atlas, with borders from the same Natural Earth file, written by `scripts/build_country_atlas.py`
- **Outline of Gibraltar:** [geoBoundaries](https://www.geoboundaries.org/) (CC BY 4.0), simplified, written by `scripts/build_gibraltar.py`
- **Outlines of 40 small countries and territories,** from Vatican City to Luxembourg: [Global LSIB Polygons Detailed](https://data.humdata.org/dataset/global-lsib-polygons-detailed) of the US Department of State (public domain), put in by `scripts/build_small_outlines.py`
- **Facts about countries:** [Wikidata](https://www.wikidata.org/) (CC0), population from the [World Bank](https://data.worldbank.org/indicator/SP.POP.TOTL) (CC BY 4.0), flags and recordings of anthems from [Wikimedia Commons](https://commons.wikimedia.org/), collected by `scripts/build_countries.py`. The card names the maker and licence of each recording
- **Disputed areas** follow one rule, the position of the United Nations and most countries: Crimea in Ukraine, the Golan Heights in Syria, East Jerusalem in Palestine and West Jerusalem in Israel. The map marks the first three with stripes, and the other country that claims them shows their places too (`static/disputed.json`)
- **Antarctica:** a chosen list of places from the same Wikidata store, written by `scripts/build_antarctica.py`
- **Sizes of countries and regions:** measured from those outlines by `scripts/build_sizes.py`; for the smallest countries, from Wikidata
- **Capital cities in the quiz:** [Natural Earth](https://www.naturalearthdata.com/) (`ne_10m_populated_places_simple`, Public Domain) with a few corrections, written by `scripts/build_capitals.py`
- **Today's landmarks:** chosen by hand for `static/days.json`, from dates in Wikidata that the Wikipedia article of the place confirms
- **Photos:** loaded from Wikimedia's image servers. Their addresses are in `data/photos.json`, collected from Wikipedia by `scripts/build_photos.py`; run it with `--refresh` now and then to pick up changed photos. If an address no longer works, the app asks Wikipedia for the present one. Photographer and license credits appear on each open place card, linked to the Wikimedia file page. Pictures chosen by hand, mostly instead of logos that are not free to use, are in `data/photo-choices.json` together with the ones they replaced; `--without-choices` puts those back
- **UK county borders:** Derived from OS OpenData & ONS Open Geography via `evansd/uk-ceremonial-counties` and `martinjc/UK-GeoJSON`, licensed under the [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/). *Contains OS data © Crown copyright and database right.*
- **Landmarks metadata & summaries:** [Wikidata](https://www.wikidata.org/) (CC0) and [Wikipedia](https://www.wikipedia.org/) (CC BY-SA 4.0)
- **Base map tiles & 3D terrain:** [MapLibre GL JS](https://maplibre.org/), OpenFreeMap / OpenStreetMap contributors, and AWS Terrain Tiles

## License

This project is licensed under the **GNU Affero General Public License v3.0 (AGPL-3.0)** — see [LICENSE](LICENSE) for details.
