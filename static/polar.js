/* The round map of Antarctica. The flat world map stretches it into a strip and stops short of the Pole, so it
   gets a map of its own with the Pole in the middle and Greenwich at the top: the usual polar projection of
   Antarctic maps (EPSG:3031).
   MapLibre can only draw flat world maps. So project() turns a real position into the one on MapLibre's own map
   that lies at the right spot of the circle, and unproject() turns it back. The circle covers the middle of that
   map at a scale at which the polar satellite tiles of NASA (GIBS) would fit its tile grid exactly. */
(() => {
  const EARTH_M = 6378137;
  const ECCENTRICITY = 0.081819190842622;
  const TRUE_SCALE = -71; // the latitude at which distances are exact
  const HALF_WIDTH_M = 4194304 * 4; // from the Pole to the edge of MapLibre's map
  const EDGE = -59; // latitude at which the circle ends
  const rad = (deg) => (deg * Math.PI) / 180;
  const deg = (r) => (r * 180) / Math.PI;

  const flattened = (sin) => ((1 - ECCENTRICITY * sin) / (1 + ECCENTRICITY * sin)) ** (ECCENTRICITY / 2);
  const shrink = (lat) => Math.tan(Math.PI / 4 + rad(lat) / 2) / flattened(Math.sin(rad(-lat)));
  const SCALE = (EARTH_M * Math.cos(rad(TRUE_SCALE))) / Math.sqrt(1 - (ECCENTRICITY * Math.sin(rad(TRUE_SCALE))) ** 2) / shrink(TRUE_SCALE);

  const metresFromPole = (lat) => (lat <= -90 ? 0 : SCALE * shrink(lat));

  // Metres right of and above the Pole <-> longitude and latitude on MapLibre's map
  const place = (x, y) => [(x / HALF_WIDTH_M) * 180, deg(Math.atan(Math.sinh((y / HALF_WIDTH_M) * Math.PI)))];

  function project([lng, lat]) {
    const r = metresFromPole(lat);
    return place(r * Math.sin(rad(lng)), r * Math.cos(rad(lng)));
  }

  function unproject([mapLng, mapLat]) {
    const x = (mapLng / 180) * HALF_WIDTH_M;
    const y = (Math.asinh(Math.tan(rad(mapLat))) / Math.PI) * HALF_WIDTH_M;
    const t = Math.hypot(x, y) / SCALE;
    let south = Math.PI / 2 - 2 * Math.atan(t);
    for (let i = 0; i < 6; i++) south = Math.PI / 2 - 2 * Math.atan(t * flattened(Math.sin(south)));
    return [deg(Math.atan2(x, y)), -deg(south)];
  }

  // On a flat map the outline runs down the date line to the Pole and back, which would be a line across the circle
  const isSeam = ([lng, lat]) => lat < -89.9 || (lat < -84.4 && Math.abs(lng) > 179.99);

  function outline({ geometry: { type, coordinates } }) {
    const polygons = type === "Polygon" ? [coordinates] : coordinates;
    return {
      type: "Feature",
      properties: {},
      geometry: { type: "MultiPolygon", coordinates: polygons.map((rings) => rings.map((ring) => ring.filter((pt) => !isSeam(pt)).map(project))) },
    };
  }

  const feature = (type, coordinates, properties = {}) => ({ type: "Feature", properties, geometry: { type, coordinates } });
  const circle = (lat) => Array.from({ length: 181 }, (_, i) => project([i * 2, lat]));

  const disc = () => feature("Polygon", [circle(EDGE)]);

  function grid() {
    const lines = [-80, -70].map((lat) => feature("LineString", circle(lat)));
    // Only four of them reach the Pole, or they would clutter it
    for (let lng = 0; lng < 360; lng += 30) lines.push(feature("LineString", [project([lng, lng % 90 ? -80 : -90]), project([lng, EDGE])]));
    const names = [-80, -70].map((lat) => feature("Point", project([-135, lat]), { name: `${-lat}°S` }));
    [[0, "0°"], [90, "90°E"], [180, "180°"], [-90, "90°W"]].forEach(([lng, name]) => names.push(feature("Point", project([lng, EDGE + 1.3]), { name })));
    return { type: "FeatureCollection", features: [...lines, ...names] };
  }

  globalThis.PolarMap = { EDGE, HALF_WIDTH_M, metresFromPole, place, project, unproject, outline, disc, grid };
})();
