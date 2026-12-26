# Picture Atlas

[![CI](https://github.com/dmn001/world-landmarks-atlas/actions/workflows/ci.yml/badge.svg)](https://github.com/dmn001/world-landmarks-atlas/actions/workflows/ci.yml)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue.svg)](LICENSE)

Explore 53,000 landmarks in 236 countries and territories, on a map full of photos. Free, open source, and without an account.

**[Open the map: pictureatlas.pages.dev](https://pictureatlas.pages.dev)**

[![Lower Manhattan side by side: Google Maps shows streets and businesses, Picture Atlas shows landmarks with their photos](docs/manhattan.jpg)](https://pictureatlas.pages.dev/#world/united-states-of-america?at=40.72285,-74.00473,13&map=topo&view=1)

<sub>The same part of New York on both maps. [Who took the photos](docs/manhattan-photos.md)</sub>

## Highlights

- **Photos on the map.** The best-known places in view show their photo, on the map or around its edge, with a line to the exact spot. More places appear as you zoom in.
- **Play history.** Watch the landmarks of the world, a country or a region appear in the order in which they were built, from 3500 BC to today.
- **Country cards.** Flag, facts and best-known landmarks of each country, and the national anthem of most.
- **Quiz.** Find countries, capitals, regions or landmarks on the map, and score by how close you were.
- **Regions.** The USA, the UK and 15 other countries, such as Japan and Italy, by state, county or province.
- **Las Vegas Strip.** Its hotels and sights from 1941 to 2028, building by building.
- **Today's landmark.** A different one for each day of the year, with what happened there on that date.
- **Ways to wander.** A guided tour of the top 10, and a button that flies to a surprise.
- **2D, 3D and a globe,** with dark, light, topographic and satellite maps.
- **Yours to keep and share.** Save favorites in your browser and export them, or copy a link to exactly what you see.

It is made for a large screen, and also works on tablets and phones.

## Run it yourself

```bash
pip install -r requirements.txt
python app.py
```

Then open http://127.0.0.1:5000. No API keys are needed. To run the tests:

```bash
python -m unittest discover -s tests
```

The map itself is `static/app.js`, with [MapLibre GL JS](https://maplibre.org/). `app.py` serves the page and the data, and [pipeline/README.md](pipeline/README.md) explains how the data is built.

## Data and credits

- **Landmarks:** [Wikidata](https://www.wikidata.org/) (CC0) and [Wikipedia](https://www.wikipedia.org/) (CC BY-SA 4.0)
- **Photos, flags and anthems:** [Wikimedia Commons](https://commons.wikimedia.org/) and Wikipedia. The cards name the author and license of photos and recordings
- **Map:** [OpenFreeMap](https://openfreemap.org/), [OpenMapTiles](https://www.openmaptiles.org/) and [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors. Terrain from AWS Terrain Tiles, satellite images from Esri
- **Borders:** [Natural Earth](https://www.naturalearthdata.com/) (public domain), [Global LSIB Polygons](https://data.humdata.org/dataset/global-lsib-polygons-detailed) of the US Department of State for 40 small countries and territories (public domain), and [geoBoundaries](https://www.geoboundaries.org/) for Gibraltar (CC BY 4.0, simplified)
- **UK counties:** `evansd/uk-ceremonial-counties` and `martinjc/UK-GeoJSON`, under the [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/). *Contains OS data © Crown copyright and database right.*
- **Population:** [World Bank](https://data.worldbank.org/indicator/SP.POP.TOTL) (CC BY 4.0)

Disputed areas follow the position of the United Nations and most countries, and are marked on the map.

## License

[GNU Affero General Public License v3.0](LICENSE)
