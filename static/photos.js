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

  globalThis.PhotoAddress = { expand };
})();
