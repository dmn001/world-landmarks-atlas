/* Addresses of photos on Wikimedia's image servers. data/photos.json stores only the part that differs:
     65/Name.jpg      a file on Wikimedia Commons
     en/65/Name.jpg   a file of the English Wikipedia
     https://...      any other address, in full
     (nothing)        the article has no photo
   Keep in sync with scripts/build_photos.py */
(() => {
  function expand(short) {
    if (!short || short.startsWith("https://")) return short || null;
    const parts = short.split("/");
    const name = parts.pop();
    const folder = parts.pop();
    const project = parts.pop() || "commons";
    const extra = name.toLowerCase().endsWith(".svg") ? ".png" : "";
    return `https://thumb.wikimedia.org/wikipedia/${project}/thumb/${folder[0]}/${folder}/${name}/330px-${name}${extra}?utm_source=en.wikipedia.org&utm_campaign=api&utm_content=thumbnail`;
  }

  const FILE_RE = /^https:\/\/(?:thumb|upload)\.wikimedia\.org\/wikipedia\/([a-z0-9-]+)\/(?:thumb\/)?[0-9a-f]\/[0-9a-f]{2}\/([^/?#]+)/i;
  const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

  function fileOf(url) {
    const match = typeof url === "string" && FILE_RE.exec(url);
    if (!match) return null;
    try {
      return { project: match[1].toLowerCase(), file: decodeURIComponent(match[2]) };
    } catch (_) {
      return null;
    }
  }

  function creditApiUrl(url) {
    const found = fileOf(url);
    if (!found) return null;
    const host = found.project === "commons" ? "commons.wikimedia.org" : `${found.project}.wikipedia.org`;
    return (
      `https://${host}/w/api.php?action=query&format=json&formatversion=2&origin=*` +
      `&titles=${encodeURIComponent(`File:${found.file}`)}&prop=imageinfo&iiprop=extmetadata|url` +
      `&iiextmetadatafilter=Artist|LicenseShortName|AttributionRequired`
    );
  }

  function cleanText(html) {
    return String(html || "")
      .replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
      .replace(/<\/?(?:br|p|div|li|tr|td|th|h[1-6])\b[^>]*>/gi, " ")
      .replace(/<[^>]+>/g, "")
      .replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (m, dec, hex, name) => {
        if (dec) return String.fromCodePoint(Number(dec));
        if (hex) return String.fromCodePoint(parseInt(hex, 16));
        return ENTITIES[name.toLowerCase()] ?? m;
      })
      .replace(/\s+/g, " ")
      .trim();
  }

  function parseCredit(doc) {
    const info = doc?.query?.pages?.[0]?.imageinfo?.[0];
    if (!info) return null;
    const meta = info.extmetadata || {};
    let author = cleanText(meta.Artist?.value).replace(/^(?:Author|Photographer)\s*:\s*/i, "");
    if (/^(?:unknown(?:\s+author)?|anonymous|none|n\/a)$/i.test(author)) author = "";
    const license = cleanText(meta.LicenseShortName?.value);
    if (!author && !license) return null;
    const url = typeof info.descriptionurl === "string" && info.descriptionurl.startsWith("https://") ? info.descriptionurl : null;
    return { author, license, url };
  }

  globalThis.PhotoAddress = { expand, fileOf, creditApiUrl, parseCredit };
})();
