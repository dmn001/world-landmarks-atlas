"""Tunable taxonomy, heritage boosts, and scoring rules for rapid offline iteration."""

# Primary Wikidata P31 (instance of) -> Atlas category mapping.
# Ordered by priority when an entity has multiple P31 values.
P31_CATEGORY_MAP = {
    # Ancient & Archaeological
    "Q839954": "ancient",    # archaeological site
    "Q109607": "ancient",    # ruins
    "Q12516": "ancient",     # pyramid
    "Q1207807": "ancient",   # stone circle
    "Q11748805": "ancient",  # henge
    "Q744099": "ancient",    # hillfort
    "Q88205": "ancient",     # Roman fort / castrum
    "Q193475": "ancient",    # megalith
    "Q164240": "ancient",    # dolmen
    "Q44539": "ancient",     # temple
    "Q16748868": "ancient",  # ancient Greek temple
    "Q267596": "ancient",    # amphitheatre
    "Q624232": "ancient",    # cliff dwelling
    "Q34627": "ancient",     # ancient monument / obelisk precursor

    # Castles & Fortifications
    "Q23413": "castle",      # castle
    "Q17715832": "castle",   # castle ruin
    "Q57821": "castle",      # fortification
    "Q57831": "castle",      # fortress
    "Q88291": "castle",      # citadel
    "Q57346": "castle",      # defensive wall (e.g. Great Wall)
    "Q1785071": "castle",    # fort

    # Palaces, Estates & Sacred Architecture
    "Q16560": "estate",      # palace
    "Q2977": "estate",       # cathedral
    "Q160742": "estate",     # abbey
    "Q44613": "estate",      # monastery
    "Q32815": "estate",      # mosque
    "Q16970": "estate",      # church building
    "Q163687": "estate",     # basilica
    "Q1343246": "estate",    # English country house
    "Q879050": "estate",     # manor house
    "Q108325": "estate",     # chapel
    "Q697295": "estate",     # shrine
    "Q34627": "estate",      # synagogue

    # Engineering, Bridges, Towers & Monuments
    "Q12280": "engineering",    # bridge
    "Q12570": "engineering",    # suspension bridge
    "Q158555": "engineering",   # cable-stayed bridge
    "Q158626": "engineering",   # cantilever bridge
    "Q1302299": "engineering",  # bascule bridge
    "Q158438": "engineering",   # arch bridge
    "Q537127": "engineering",   # road bridge
    "Q158218": "engineering",   # railway bridge
    "Q1068842": "engineering",  # footbridge
    "Q181348": "engineering",   # viaduct
    "Q474": "engineering",      # aqueduct
    "Q39715": "engineering",    # lighthouse
    "Q863454": "engineering",   # pier
    "Q12323": "engineering",    # dam
    "Q12518": "engineering",    # tower
    "Q1440300": "engineering",  # observation tower
    "Q200334": "engineering",   # clock tower / bell tower
    "Q11166728": "engineering", # television tower
    "Q1440476": "engineering",  # lattice tower
    "Q143912": "engineering",   # triumphal arch
    "Q170980": "engineering",   # obelisk
    "Q11303": "engineering",    # skyscraper

    # Natural Wonders
    "Q46169": "natural",     # national park
    "Q8502": "natural",      # mountain
    "Q8072": "natural",      # volcano
    "Q169358": "natural",    # stratovolcano
    "Q34038": "natural",     # waterfall
    "Q35509": "natural",     # cave
    "Q107679": "natural",    # cliff / headland
    "Q150784": "natural",    # canyon / gorge
    "Q23397": "natural",     # lake
    "Q35666": "natural",     # glacier

    # Modern & Cultural Icons
    "Q33506": "modern",      # museum
    "Q207694": "modern",     # art museum
    "Q4989906": "modern",    # monument
    "Q570116": "modern",     # tourist attraction
    "Q483110": "modern",     # stadium
    "Q153562": "modern",     # opera house
    "Q179700": "modern",     # statue
    "Q483453": "modern",     # fountain
    "Q22698": "modern",      # park
    "Q167346": "modern",     # botanical garden
}

CATEGORY_PRIORITY = ["ancient", "castle", "estate", "engineering", "natural", "modern"]

# P31 classes that remain visitable even when P576 (dissolved/demolished) is set.
RUIN_OR_ARCHAEOLOGICAL_QIDS = {
    "Q109607",   # ruins
    "Q17715832", # castle ruin
    "Q839954",   # archaeological site
    "Q88205",    # Roman fort
    "Q744099",   # hillfort
    "Q1207807",  # stone circle
    "Q11748805", # henge
    "Q193475",   # megalith
    "Q164240",   # dolmen
    "Q624232",   # cliff dwelling
}

# P1435 (heritage designation) score boosts.
HERITAGE_BOOSTS = {
    "Q9259": 25.0,       # UNESCO World Heritage Site
    "Q15700818": 10.0,   # Grade I listed building (UK)
    "Q15700831": 5.0,    # Grade II* listed building (UK)
    "Q219538": 8.0,      # Scheduled monument (UK)
    "Q624232": 10.0,     # US National Historic Landmark
    "Q19558910": 6.0,    # National Register of Historic Places
    "Q916475": 8.0,      # Monument historique (France)
    "Q11691318": 8.0,    # Cultural heritage monument (Germany)
    "Q10387575": 8.0,    # Bien de Interés Cultural (Spain)
    "Q26971668": 8.0,    # National Treasure of Japan
}

DEFAULT_HERITAGE_BOOST = 4.0  # Any other P1435 heritage designation

# Default spatial deduplication radius in meters (~150m collapses castle + castle museum).
DEFAULT_DEDUP_METERS = 150.0
