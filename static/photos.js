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

  const hostOf = ({ project }) => (project === "commons" ? "commons.wikimedia.org" : `${project}.wikipedia.org`);
  const apiUrl = (host, files) =>
    `https://${host}/w/api.php?action=query&format=json&formatversion=2&origin=*` +
    `&titles=${encodeURIComponent(files.map((file) => `File:${file}`).join("|"))}&prop=imageinfo&iiprop=extmetadata|url` +
    `&iiextmetadatafilter=Artist|LicenseShortName`;

  function creditApiUrl(url) {
    const found = fileOf(url);
    return found && apiUrl(hostOf(found), [found.file]);
  }

  // For many photos at once: each request asks for up to 25. The answer names them as titleOf does
  const FILES_PER_REQUEST = 25;
  const titleOf = (url) => fileOf(url)?.file.replace(/_/g, " ") ?? null;

  function creditRequests(urls) {
    const byHost = new Map();
    urls.map(fileOf).filter(Boolean).forEach((found) => {
      const host = hostOf(found);
      byHost.set(host, (byHost.get(host) || new Set()).add(found.file));
    });
    return [...byHost].flatMap(([host, names]) => {
      const files = [...names];
      return Array.from({ length: Math.ceil(files.length / FILES_PER_REQUEST) }, (_, i) =>
        apiUrl(host, files.slice(i * FILES_PER_REQUEST, (i + 1) * FILES_PER_REQUEST))
      );
    });
  }

  // title -> credit
  function parseCredits(doc) {
    return new Map((doc?.query?.pages || []).map((page) => [String(page.title).replace(/^File:/, ""), creditOf(page)]));
  }

  // "Photo" or "Image": the type and name of the file tell a logo, map or drawing apart
  const NOT_PHOTO = /\blogos?\b|wordmark|\bmaps?\b|\bkarte\b|\bmapa\b|locator|\bflag of\b|coat of arms|\bemblem|\bseal of\b|diagram|floor ?plan|\bplan of\b|painting|drawing|engraving|lithograph|illustration/i;

  function labelOf(url) {
    const title = titleOf(url) || "";
    return /\.(svg|gif)$/i.test(title) || NOT_PHOTO.test(title.replace(/[-.]+/g, " ")) ? "Image" : "Photo";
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

  const parseCredit = (doc) => creditOf(doc?.query?.pages?.[0]);

  function creditOf(page) {
    const info = page?.imageinfo?.[0];
    if (!info) return null;
    const meta = info.extmetadata || {};
    let author = cleanText(meta.Artist?.value).replace(/^(?:Author|Photographer)\s*:\s*/i, "");
    if (/^(?:unknown(?:\s+author)?|anonymous|none|n\/a)$/i.test(author)) author = "";
    const license = cleanText(meta.LicenseShortName?.value);
    if (!author && !license) return null;
    const url = typeof info.descriptionurl === "string" && info.descriptionurl.startsWith("https://") ? info.descriptionurl : null;
    return { author, license, url };
  }

  globalThis.PhotoAddress = { expand, fileOf, titleOf, labelOf, creditApiUrl, creditRequests, parseCredit, parseCredits };
})();
