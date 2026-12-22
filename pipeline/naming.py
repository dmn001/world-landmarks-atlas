"""Names, search names and descriptions of the exported places.

Wikidata labels and descriptions are used as they come, except where that reads badly or hides a
well-known place: see `place_name`, `other_names` and `place_text`.
"""

from __future__ import annotations

import json
import re
import unicodedata
import urllib.parse
from collections.abc import Iterable
from functools import lru_cache
from pathlib import Path

# Wikipedia title -> (Wikidata label, name to show). Picked by hand: Wikipedia titles are often less
# familiar than the label ("El Castillo" for the Temple of Kukulcan), so they are only searchable.
RENAMES: dict[str, tuple[str, str]] = {
    "Sagrada Família": ("Basilica and Expiatory Church of the Holy Family", "Sagrada Família"),
    "Lake Titicaca": ("Titicaca", "Lake Titicaca"),
    "Kangchenjunga": ("Kanchenjunga", "Kangchenjunga"),
    "Golden Temple": ("Harmandir Sahib", "Golden Temple"),
    "Blue Mosque, Istanbul": ("Sultan Ahmed Mosque", "Blue Mosque"),
    "Camino de Santiago": ("Way of Saint James", "Camino de Santiago"),
    "Great Sphinx of Giza": ("The Great Sphinx", "Great Sphinx of Giza"),
    "Saint Catherine's Monastery": ("Saint Catherine Monastery", "Saint Catherine's Monastery"),
    "Brihadisvara Temple": ("Prahadisvarar Temple", "Brihadisvara Temple"),
    "Cave of the Patriarchs": ("Cavern of the Patriarchs", "Cave of the Patriarchs"),
    "Itaipu Dam": ("Itaipu Hydroelectric Power Plant", "Itaipu Dam"),
    "Sheikh Zayed Grand Mosque": ("Sheikh Zayed Mosque", "Sheikh Zayed Grand Mosque"),
    "Alcázar of Seville": ("Reales Alcázares", "Alcázar of Seville"),
    "Basilica of Saint Francis of Assisi": ("Basilica of San Francesco d'Assisi", "Basilica of Saint Francis of Assisi"),
    "Lake Khanka": ("Khanka", "Lake Khanka"),
    "Bremen City Hall": ("Town Hall of Bremen", "Bremen City Hall"),
    "Peterhof Palace": ("Peterhof Palaces and complex", "Peterhof Palace"),
    "The Gherkin": ("30 St Mary Axe", "The Gherkin"),
    "Barcelona Cathedral": ("Cathedral of the Holy Cross and Saint Eulalia", "Barcelona Cathedral"),
    "Circuit de Spa-Francorchamps": ("Spa-Francochamps Circuit", "Circuit de Spa-Francorchamps"),
    "Frauenkirche, Dresden": ("Church of Our Lady", "Frauenkirche, Dresden"),
    "Ostia Antica": ("Ostia", "Ostia Antica"),
    "Kaiser Wilhelm Memorial Church": ("Kaiser-Wilhelm-Gedächtniskirche", "Kaiser Wilhelm Memorial Church"),
    "Tuol Sleng Genocide Museum": ("Tuol Sleng torture center", "Tuol Sleng Genocide Museum"),
    "Berlin Victory Column": ("Siegessäule", "Berlin Victory Column"),
    "Our Lady of Ljeviš": ("Our Lady of Promise", "Our Lady of Ljeviš"),
    "Mount Rinjani": ("Rinjani", "Mount Rinjani"),
    "Lake Texcoco": ("Lake Texcocan", "Lake Texcoco"),
    "Lake Ilmen": ("Ilmen", "Lake Ilmen"),
    "Yellowstone Caldera": ("Yellowstone volcano", "Yellowstone Caldera"),
    "Mount Korab": ("Korab", "Mount Korab"),
    "John Hancock Center": ("875 North Michigan Avenue", "John Hancock Center"),
    "National Museum of Brazil": ("Museu Nacional", "National Museum of Brazil"),
    "Volcán de Colima": ("Colima", "Volcán de Colima"),
    "Kul Sharif Mosque": ("Qol Şärif Mosque", "Kul Sharif Mosque"),
    "Hvannadalshnjúkur": ("Hvannadalshnúkur", "Hvannadalshnjúkur"),
    "Mount Meron": ("Meron", "Mount Meron"),
    "Palacio de Bellas Artes": ("Palace of Fine arts", "Palacio de Bellas Artes"),
    "Loftus Road": ("Kiyan Prince Foundation Stadium", "Loftus Road"),
    "Teatro Colón": ("Colón Theater", "Teatro Colón"),
    "CCTV Headquarters": ("China Media Group Guanghua Road Office Area", "CCTV Headquarters"),
    "Bakhchysarai Palace": ("Khan's Palace", "Bakhchysarai Palace"),
    "Lake Taymyr": ("Taymyr", "Lake Taymyr"),
    "Arena Pernambuco": ("Arena Cidade da Copa", "Arena Pernambuco"),
    "Arena Pantanal": ("Arena Pantaloneta", "Arena Pantanal"),
    "Hanging Temple": ("Xuankong Temple", "Hanging Temple"),
    "Monreale Cathedral": ("Cattedrale di Monreale", "Monreale Cathedral"),
    "Lake Ritsa": ("Ritsa", "Lake Ritsa"),
    "Granada Cathedral": ("S.A.I. Catedral Metropolitana de la Encarnación", "Granada Cathedral"),
}

# Region names that are shortened on the map, as written in a sentence
FULL_REGION_NAMES = {
    "Bosnia and Herz.": "Bosnia and Herzegovina",
    "Dem. Rep. Congo": "Democratic Republic of the Congo",
    "Central African Rep.": "Central African Republic",
    "Dominican Rep.": "Dominican Republic",
    "Eq. Guinea": "Equatorial Guinea",
    "W. Sahara": "Western Sahara",
    "S. Sudan": "South Sudan",
    "United States of America": "United States",
    "N. Cyprus": "Northern Cyprus",
    "Faeroe Is.": "Faroe Islands",
    "eSwatini": "Eswatini",
    "N. Mariana Is.": "Northern Mariana Islands",
    "U.S. Virgin Is.": "U.S. Virgin Islands",
    "British Virgin Is.": "British Virgin Islands",
    "Turks and Caicos Is.": "Turks and Caicos Islands",
    "Cayman Is.": "Cayman Islands",
    "Cook Is.": "Cook Islands",
    "Solomon Is.": "Solomon Islands",
    "Marshall Is.": "Marshall Islands",
    "Falkland Is.": "Falkland Islands",
    "Fr. Polynesia": "French Polynesia",
    "St. Vin. and Gren.": "Saint Vincent and the Grenadines",
    "St. Kitts and Nevis": "Saint Kitts and Nevis",
    "Antigua and Barb.": "Antigua and Barbuda",
    "São Tomé and Principe": "São Tomé and Príncipe",
    "Pitcairn Is.": "Pitcairn Islands",
    "Wallis and Futuna Is.": "Wallis and Futuna",
    "St. Pierre and Miquelon": "Saint Pierre and Miquelon",
    "St-Martin": "Saint Martin",
    "St-Barthélemy": "Saint Barthélemy",
    "Outer Hebrides (Eilean Siar)": "Outer Hebrides",
    "Indian Ocean Ter.": "the Australian Indian Ocean Territories",
}

# Other ways a description may already mention the region
REGION_ALIASES: dict[str, list[str]] = {
    "United States": ["USA", "U.S.", "US", "United States of America", "America"],
    "United Kingdom": ["UK", "U.K.", "England", "Scotland", "Wales", "Northern Ireland", "Britain"],
    "Czechia": ["Czech Republic"],
    "Turkey": ["Türkiye"],
    "Eswatini": ["Swaziland"],
    "Myanmar": ["Burma"],
    "North Macedonia": ["Macedonia"],
    "Côte d'Ivoire": ["Ivory Coast"],
    "Democratic Republic of the Congo": ["DR Congo", "Congo"],
    "Vatican": ["Vatican City", "Holy See"],
    "Macao": ["Macau"],
    "Cabo Verde": ["Cape Verde"],
    "Timor-Leste": ["East Timor"],
    "Palestine": ["West Bank", "Gaza", "State of Palestine", "Palestinian"],
    "Faroe Islands": ["Faroe", "Faeroe"],
    "District of Columbia": ["Washington, D.C.", "Washington, DC", "Washington D.C.", "Washington DC"],
    "Tibet": ["Xizang"],
    "Inner Mongolia": ["Inner Mongol"],
    "Greater London": ["London"],
    "City of Edinburgh": ["Edinburgh"],
    "Glasgow City": ["Glasgow"],
    "Aberdeen City": ["Aberdeen"],
    "Dundee City": ["Dundee"],
    "Durham": ["County Durham"],
    "Ireland": ["Republic of Ireland"],
    "São Tomé and Príncipe": ["Sao Tome"],
}

NATIONS = {
    "us": ["United States", "USA", "U.S.", "US"],
    "uk": ["England", "Scotland", "Wales", "Northern Ireland", "UK", "U.K.", "United Kingdom"],
    "china": ["People's Republic of China", "China", "PRC"],
    "canada": ["Canada"],
    "india": ["India"],
    "australia": ["Australia"],
    "germany": ["Germany"],
    "france": ["France"],
    "italy": ["Italy"],
    "spain": ["Spain"],
    "japan": ["Japan"],
    "brazil": ["Brazil"],
    "mexico": ["Mexico"],
    "indonesia": ["Indonesia"],
    "turkey": ["Turkey", "Türkiye"],
    "iran": ["Iran"],
    "russia": ["Russia", "Russian Federation"],
}
# Cities named like their country or state: "Luxembourg, Luxembourg" is not a slip
CITY_AND_REGION = {
    "New York", "Luxembourg", "Guatemala", "San Marino", "Djibouti", "Quebec", "Panama", "Mexico", "Monaco", "Kuwait",
}
MORE_COUNTRY_NAMES = {
    "USA", "US", "UK", "England", "Scotland", "Wales", "Northern Ireland", "Czech Republic", "Republic of Ireland", "Turkey",
}

_LETTERS = str.maketrans({"ß": "ss", "æ": "ae", "œ": "oe", "ø": "o", "đ": "d", "ł": "l", "ı": "i", "ð": "d", "þ": "th"})
_TAKES_THE = re.compile(r"^(United |Netherlands|Philippines|Bahamas|Gambia|Maldives|Seychelles|Comoros|Vatican$|Democratic Republic|Central African|Dominican Republic|.* Islands$|British Indian|French Southern|Outer Hebrides|Isle of|District of|Scottish Borders|West Midlands$|East Riding)")
_CAPITALISED = r"(?:[A-ZÀ-ÖØ-ÞĀ-ŽḀ-ỿʻ‘'][\w'’ʻ.\-–]*)"
_ENDS_IN_PLACE = re.compile(
    r"\b(?:in|near|at|on|off|outside)\s+(?:the\s+)?" + _CAPITALISED
    + r"(?:,?\s+(?:(?:of|the|de|la|du|and|al|el|upon|on)\s+){0,2}" + _CAPITALISED + r"){0,6}$"
)
_NATION = (
    r"(?:United States of America|United States|USA|U\.S\.A?\.?|US|England|Scotland|Wales|Northern Ireland"
    r"|United Kingdom|UK|U\.K\.|Great Britain)"
)
_ENDS_IN_NATION = re.compile(rf"^(.*?)(,| in(?: the)?) ({_NATION}(?:, {_NATION})*)$")


def _words(text: str) -> str:
    """Lower case words without accents and apostrophes, to compare names as a search would."""
    letters = unicodedata.normalize("NFD", re.sub("['’ʻ]", "", text.lower().translate(_LETTERS)))
    return " ".join("".join(c if c.isalnum() else " " for c in letters if not unicodedata.combining(c)).split())


def _same_letters(a: str, b: str) -> bool:
    return _words(a).replace(" ", "") == _words(b).replace(" ", "")


def wikipedia_title(url: str) -> str:
    if "/wiki/" not in (url or "") or "Special:" in url:
        return ""
    title = urllib.parse.unquote(url.split("/wiki/")[1]).replace("_", " ")
    return re.sub("[\u00ad\u200b-\u200f]", "", title).strip()  # soft hyphens and invisible spaces


def place_name(label: str, url: str) -> str:
    old, new = RENAMES.get(wikipedia_title(url), ("", ""))
    return new if label == old else label


def other_names(name: str, url: str) -> str:
    """Names the place should also be found by, separated by "; ". Often empty."""
    title = wikipedia_title(url)
    old, new = RENAMES.get(title, ("", ""))
    if name == new:
        return old if _same_letters(title, name) else f"{old}; {title}"
    # "Prinzregentenstraße (Munich)" adds nothing to search for
    without_note = re.sub(r"\s*\([^)]*\)$", "", title)
    if _words(title) in _words(name) or _same_letters(title, name) or without_note.lower() == name.lower():
        return ""
    return title


@lru_cache(maxsize=1)
def _ends_in_country() -> re.Pattern[str]:
    index = Path(__file__).resolve().parent.parent / "data" / "world" / "regions_index.json"
    names = {region["name"] for region in json.loads(index.read_text(encoding="utf-8"))["regions"]}
    names |= {FULL_REGION_NAMES.get(name, name) for name in names} | MORE_COUNTRY_NAMES
    longest_first = sorted(map(re.escape, names), key=len, reverse=True)
    return re.compile(rf"(?:, | in | in the | of )(?:{'|'.join(longest_first)})$")


@lru_cache(maxsize=None)
def _ends_in_nation(atlas: str) -> re.Pattern[str]:
    if atlas in ("us", "uk"):
        return _ENDS_IN_NATION
    return re.compile(rf"^(.*?)(,| in(?: the)?) ({'|'.join(map(re.escape, NATIONS[atlas]))})$")


def _mentions(text: str, place: str) -> bool:
    flags = re.IGNORECASE if len(place) > 3 else 0  # not "us" for "US"
    return re.search(rf"(?<!\w){re.escape(place)}(?!\w)", text, flags) is not None


def tidy_condition(condition: str) -> str:
    """Remove slips such as "in in", ",," and "Algeria, Algeria", and the full stop at the end."""
    text = re.sub(r"\s+", " ", condition).strip()
    if text.endswith(".") and not re.search(r"(\b\w\.\w\.|\b(St|Inc|Co|Mt|Jr|Ltd)\.)$", text):
        text = text[:-1]
    text = re.sub(r"\bin in\b", "in", text)
    text = re.sub(r",\s*,+", ",", text).rstrip(" ,")
    while twice := re.search(r"\b(?:in|near|of) (?:the )?([A-Z][^,]+), \1$", text) or re.search(r"([A-Z][^,]+), \1$", text):
        if twice[1] in CITY_AND_REGION:
            break
        text = text[: -len(twice[1]) - 2]
    return text


def place_text(condition: str, region: str, atlas: str, also: Iterable[str] = ()) -> str:
    """The description with its country, state or county, unless it already says where the place is."""
    text = tidy_condition(condition)
    place = FULL_REGION_NAMES.get(region, region)
    the = "the " if _TAKES_THE.match(place) else ""
    if any(_mentions(text, name) for name in [region, place, *REGION_ALIASES.get(place, []), *also]):
        return text
    if atlas == "world":
        # Never add a second country: "in Jerusalem, Israel" stays as it is, also on the Palestine page
        if _ends_in_country().search(text):
            return text
    else:
        nation = _ends_in_nation(atlas).match(text)
        if nation:
            before, link, names = nation.groups()
            return f"{before}, {place}, {names}" if link == "," else f"{before} in {the}{place}, {names}"
        if any(_mentions(text, name) for name in NATIONS[atlas]):
            return text
    return f"{text}, {place}" if _ENDS_IN_PLACE.search(text) else f"{text} in {the}{place}"


def summary(name: str, text: str) -> str:
    return f"{name} — {text}" if text.endswith(".") else f"{name} — {text}."
