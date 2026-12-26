/* Favorite places and countries: what is kept of each one, and the formats to export them in. A country has kind "country".
   They are stored in the browser as GeoJSON, an open format that map programs can read, and the exported
   JSON file is the same text. People keep these files, so old ones must keep working: add properties, but
   do not rename any. Everything in a file is checked when it is read, as it may come from anyone. */
(() => {
  const COUNTRIES = { us: "United States of America", vegas: "United States of America", uk: "United Kingdom" };
  const TEXTS = ["country", "region", "year", "text", "article", "photo", "tile", "added"];
  const LINKS = ["article", "photo"];

  // The same place has another id in the atlas of its country, but the same article
  // A country is not the landmark that shares its article, such as Vatican City
  const isCountry = ({ kind }) => kind === "country";
  const key = ({ kind, slug, atlas, id, article, wikipediaUrl }) => (isCountry({ kind }) ? `country/${slug}` : article || wikipediaUrl || `${atlas}/${id}`);

  // From a place on the map. text and photo are what its card shows
  function fromItem(item, { atlas, atlasName, text, photo, tile, added }) {
    const intro = `${item.name} — `;
    const place = {
      atlas,
      slug: item.regionSlug,
      id: item.id,
      name: item.name,
      lat: item.lat,
      lng: item.lng,
      country: COUNTRIES[atlas] || (atlas === "world" ? item.regionName : atlasName),
      region: atlas === "world" ? null : item.regionName,
      year: item.yearDisplay,
      text: text.startsWith(intro) ? text.slice(intro.length) : text,
      article: item.wikipediaUrl,
      photo,
      tile,
      added,
    };
    return Object.fromEntries(Object.entries(place).filter(([, value]) => value !== null && value !== undefined && value !== ""));
  }

  // urlOf gives the link that opens a place in the atlas
  function toJson(places, urlOf) {
    const features = places.map((place) => {
      const { lat, lng, ...properties } = place;
      return { type: "Feature", geometry: { type: "Point", coordinates: [lng, lat] }, properties: { ...properties, ...(urlOf && { url: urlOf(place) }) } };
    });
    return JSON.stringify({ type: "FeatureCollection", features }, null, 2);
  }

  function readFeature(feature) {
    const { atlas, slug, id, name, ...rest } = feature?.properties || {};
    const [lng, lat] = feature?.geometry?.type === "Point" && Array.isArray(feature.geometry.coordinates) ? feature.geometry.coordinates : [];
    if (![atlas, slug, id, name].every((value) => typeof value === "string" && value)) return null;
    if (![atlas, slug].every((value) => /^[a-z0-9-]+$/.test(value))) return null;
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
    const place = { ...(isCountry(rest) && { kind: "country" }), atlas, slug, id, name, lat, lng };
    TEXTS.forEach((field) => {
      const value = rest[field];
      if (typeof value === "string" && value && (!LINKS.includes(field) || value.startsWith("https://"))) place[field] = value;
    });
    return place;
  }

  // Throws if it is not such a file at all. skipped: entries in it that are not places of this atlas
  function fromJson(text) {
    const { type, features } = JSON.parse(text) || {};
    if (type !== "FeatureCollection" || !Array.isArray(features)) throw new Error("Not a list of places");
    const read = features.map(readFeature);
    const places = merge([], read.filter(Boolean));
    return { places, skipped: read.filter((place) => !place).length };
  }

  // Adds the places that are not there yet
  function merge(places, more) {
    const known = new Set(places.map(key));
    return places.concat(more.filter((place) => !known.has(key(place)) && known.add(key(place))));
  }

  function byCountry(places) {
    const groups = new Map();
    [...places]
      .sort((a, b) => isCountry(b) - isCountry(a) || a.name.localeCompare(b.name)) // the country itself before its places
      .forEach((place) => {
        const country = place.country || "Elsewhere";
        groups.set(country, [...(groups.get(country) || []), place]);
      });
    return [...groups].sort(([a], [b]) => a.localeCompare(b));
  }

  function count(places) {
    const countries = places.filter(isCountry).length;
    const amount = (n, one, more) => `${n.toLocaleString("en")} ${n === 1 ? one : more}`;
    return [
      (places.length > countries || !countries) && amount(places.length - countries, "place", "places"),
      countries > 0 && amount(countries, "country", "countries"),
    ]
      .filter(Boolean)
      .join(" and ");
  }
  const dateText = (date) => date.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const SOURCES = "Descriptions from Wikipedia (CC BY-SA 4.0) and Wikidata.";
  const PHOTO_SOURCES = "Photos from Wikimedia Commons and Wikipedia. Where no credit is shown, the article of the place leads to the photographer and licence.";
  const TITLE = "My favorite places";

  function toText(places, urlOf, date) {
    const parts = byCountry(places).map(([country, group]) => {
      const entries = group.map((place) =>
        [
          `${place.name}${place.year ? ` (${place.year})` : ""}`,
          place.region,
          place.text,
          !isCountry(place) && `${place.lat.toFixed(5)}, ${place.lng.toFixed(5)}`,
          place.article,
          urlOf(place),
        ]
          .filter(Boolean)
          .map((line, i) => (i ? `  ${line}` : line))
          .join("\n")
      );
      return `${country.toUpperCase()}\n\n${entries.join("\n\n")}`;
    });
    return `${TITLE}\nPicture Atlas, ${dateText(date)}, ${count(places)}\n\n\n${parts.join("\n\n\n")}\n\n\n${SOURCES}\n`;
  }

  const escape = (text) => String(text ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

  // The address as people read it
  function readable(url) {
    try {
      return decodeURI(url).replace(/^https:\/\//, "");
    } catch (_) {
      return url.replace(/^https:\/\//, "");
    }
  }

  // Whole sentences, up to about this many characters
  function shorten(text = "", length = 420) {
    if (text.length <= length) return text;
    // Not at the point in "4.0 m", "St. Paul" or "U.S. Army"
    const ends = [...text.slice(0, length + 1).matchAll(/(?<=[\p{L}\d)]{3}[.!?])\s+(?=[\p{Lu}\d"“])/gu)].map((match) => match.index);
    return ends.at(-1) > 80 ? text.slice(0, ends.at(-1)) : `${text.slice(0, length).replace(/\s+\S*$/, "")}…`;
  }

  // A page of its own, to print or to save as PDF. creditOf gives { label, author, license, url } of a photo, if known
  function toPage(places, urlOf, date, creditOf = () => null) {
    const creditText = (place) => {
      const credit = creditOf(place);
      const text = credit && [credit.author, credit.license].filter(Boolean).join(" · ");
      if (!text) return "";
      const line = `${escape(credit.label || "Photo")}: ${escape(text)}`;
      return `<figcaption>${credit.url ? `<a href="${escape(credit.url)}">${line}</a>` : line}</figcaption>`;
    };
    const card = (place) => `
      <article>
        ${place.photo ? `<figure${isCountry(place) ? ' class="flag"' : ""}><img src="${escape(place.photo)}" alt="" />${creditText(place)}</figure>` : ""}
        <div>
          <h3><a href="${escape(urlOf(place))}">${escape(place.name)}</a></h3>
          <p class="facts">${[place.year, place.region].filter(Boolean).map(escape).join(" · ")}</p>
          <p>${escape(shorten(place.text))}</p>
          <p class="facts">${[
            !isCountry(place) && `${place.lat.toFixed(5)}, ${place.lng.toFixed(5)}`,
            place.article && `<a href="${escape(place.article)}">${escape(readable(place.article))}</a>`,
          ]
            .filter(Boolean)
            .join(" · ")}</p>
        </div>
      </article>`;
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${TITLE} | Picture Atlas</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body { max-width: 900px; margin: 0 auto; padding: 24px; background: #ffffff; color: #1b2733; font: 13px/1.45 Inter, "Segoe UI", system-ui, sans-serif; }
  header { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; padding-bottom: 10px; border-bottom: 2px solid #b98a2f; }
  h1, h2, h3 { font-family: "Playfair Display", Georgia, serif; line-height: 1.2; }
  h1 { margin: 0; font-size: 28px; }
  h2 { margin: 20px 0 8px; font-size: 18px; color: #7a5410; break-after: avoid; }
  h3 { margin: 0; font-size: 15px; }
  p { margin: 3px 0 0; overflow-wrap: anywhere; }
  a { color: inherit; text-decoration: none; }
  .facts { color: #5a6876; font-size: 11px; }
  article { display: flex; gap: 14px; margin-bottom: 14px; break-inside: avoid; }
  article > div { min-width: 0; }
  figure { flex: none; width: 144px; margin: 0; }
  figure:has(.failed) { display: none; }
  figcaption { margin-top: 3px; color: #5a6876; font-size: 9px; line-height: 1.3; overflow-wrap: anywhere; }
  img { display: block; width: 144px; height: 100px; border-radius: 6px; object-fit: cover; background: #e6ebf0; }
  .flag img { height: auto; max-height: 100px; border-radius: 0; object-fit: contain; background: none; }
  footer { margin-top: 22px; padding-top: 8px; border-top: 1px solid #d5dce3; color: #5a6876; font-size: 10.5px; }
  button { padding: 9px 14px; border: 1px solid #b98a2f; border-radius: 8px; background: #fff8e8; color: #7a5410; font: 600 13px Inter, system-ui, sans-serif; cursor: pointer; }
  @page { margin: 14mm; }
  @media print {
    body { max-width: none; padding: 0; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
    button { display: none; }
  }
</style>
</head>
<body>
<header>
  <div><h1>${TITLE}</h1><p class="facts">Picture Atlas · ${dateText(date)} · ${count(places)}</p></div>
  <button type="button" onclick="print()">Print or save as PDF</button>
</header>
${byCountry(places)
  .map(([country, group]) => `<section><h2>${escape(country)}</h2>${group.map(card).join("")}</section>`)
  .join("\n")}
<footer>${SOURCES} ${PHOTO_SOURCES}</footer>
</body>
</html>`;
  }

  globalThis.Favorites = { isCountry, key, fromItem, toJson, fromJson, merge, toText, toPage };
})();
