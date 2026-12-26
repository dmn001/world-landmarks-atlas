"""Tunable taxonomy, heritage boosts, and scoring rules for rapid offline iteration."""

import json
from pathlib import Path

# Primary Wikidata P31 (instance of) -> Atlas category mapping.
# Ordered by priority when an entity has multiple P31 values.
P31_CATEGORY_MAP = {
    # Ancient & Archaeological
    "Q839954": "ancient",    # archaeological site
    "Q109607": "ancient",    # ruins
    "Q12516": "ancient",     # pyramid
    "Q1935728": "ancient",   # stone circle
    "Q744099": "ancient",    # hillfort
    "Q88205": "ancient",     # Roman fort / castrum
    "Q193475": "ancient",    # menhir
    "Q164240": "ancient",    # megalith
    "Q101659": "ancient",    # dolmen
    "Q44539": "ancient",     # temple
    "Q267596": "ancient",    # ancient Greek temple
    "Q54831": "ancient",     # amphitheatre
    "Q7362268": "ancient",   # Roman amphitheatre
    "Q899959": "ancient",    # cliff dwelling
    "Q93342462": "ancient",  # Ancient Greek archaeological site
    "Q131668": "ancient",    # acropolis

    # Castles & Fortifications
    "Q23413": "castle",      # castle
    "Q17715832": "castle",   # castle ruin
    "Q57821": "castle",      # fortification
    "Q57831": "castle",      # fortress
    "Q88291": "castle",      # citadel
    "Q57346": "castle",      # defensive wall (e.g. Great Wall)
    "Q16748868": "castle",   # city walls
    "Q1785071": "castle",    # fort
    "Q263274": "castle",     # kremlin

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
    "Q56242215": "estate",   # Catholic cathedral
    "Q56242225": "estate",   # Eastern Orthodox cathedral
    "Q56242250": "estate",   # Anglican or Episcopal cathedral
    "Q120560": "estate",     # minor basilica
    "Q2713379": "estate",    # papal basilica
    "Q317557": "estate",     # parish church
    "Q2031836": "estate",    # Eastern Orthodox church building
    "Q11784935": "estate",   # Eastern Orthodox monastery
    "Q5393308": "estate",    # Buddhist temple
    "Q842402": "estate",     # Hindu temple
    "Q162875": "estate",     # mausoleum
    "Q53536964": "estate",   # royal palace
    "Q15848826": "estate",   # city palace

    # Engineering, Bridges, Towers & Monuments
    "Q12280": "engineering",    # bridge
    "Q12570": "engineering",    # suspension bridge
    "Q158555": "engineering",   # cable-stayed bridge
    "Q158626": "engineering",   # beam bridge
    "Q1429218": "engineering",  # cantilever bridge
    "Q911663": "engineering",   # bascule bridge
    "Q158438": "engineering",   # arch bridge
    "Q5592057": "engineering",  # through arch bridge
    "Q537127": "engineering",   # road bridge
    "Q158218": "engineering",   # truss bridge
    "Q1210334": "engineering",  # railway bridge
    "Q1068842": "engineering",  # footbridge
    "Q181348": "engineering",   # viaduct
    "Q474": "engineering",      # aqueduct
    "Q39715": "engineering",    # lighthouse
    "Q863454": "engineering",   # pier
    "Q12323": "engineering",    # dam
    "Q12518": "engineering",    # tower
    "Q1440300": "engineering",  # observation tower
    "Q200334": "engineering",   # bell tower
    "Q853854": "engineering",   # clock tower
    "Q82117": "engineering",    # city gate
    "Q12284": "engineering",    # canal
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
    # Mountain ranges and deserts are left out on purpose: one pin cannot place the Andes.
    "Q1061151": "natural",   # massif
    "Q212057": "natural",    # shield volcano
    "Q1139493": "natural",   # inselberg
    "Q631305": "natural",    # rock formation
    "Q45776": "natural",     # fjord
    "Q188025": "natural",    # salt lake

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
    "Q17431399": "modern",   # national museum
    "Q1970365": "modern",    # natural history museum
    "Q24354": "modern",      # theatre building
    "Q1049757": "modern",    # multi-purpose stadium
    "Q1154710": "modern",    # association football venue
    "Q22746": "modern",      # urban park
    "Q174782": "modern",     # square
    "Q860861": "modern",     # sculpture
    "Q5003624": "modern",    # memorial
    "Q328468": "modern",     # Nazi concentration camp
    "Q2416723": "modern",    # theme park
    "Q194195": "modern",     # amusement park
    "Q2319498": "modern",    # architectural landmark
    # Narrower subtypes. Wikidata often records only these, with no link to the broader type above.
    "Q29048715": "ancient",     # archaeological site in Greece
    "Q125866553": "ancient",    # Ancient Egyptian archaeological site
    "Q125866682": "ancient",    # Ancient Egyptian necropolis
    "Q21752084": "ancient",     # Roman archaeological site
    "Q12137573": "ancient",     # Paleolithic site
    "Q11269813": "ancient",     # cave with prehistoric art
    "Q22022298": "ancient",     # rock relief
    "Q381885": "ancient",       # tomb
    "Q2055789": "ancient",      # Irish passage tomb
    "Q918230": "ancient",       # Roman villa
    "Q42948": "castle",         # wall
    "Q1064905": "castle",       # concentric castle
    "Q92275707": "castle",      # crusader castle
    "Q12797": "castle",         # star fort
    "Q92026": "castle",         # Japanese castle
    "Q615810": "castle",        # water castle
    "Q27627826": "castle",      # separation barrier
    "Q56242235": "estate",      # Lutheran cathedral
    "Q56242275": "estate",      # Lutheran church
    "Q845945": "estate",        # Shinto shrine
    "Q180987": "estate",        # stupa
    "Q2114972": "estate",       # presidential palace
    "Q1802963": "estate",       # mansion
    "Q481289": "estate",        # official residence
    "Q4156067": "estate",       # palace complex
    "Q7138926": "estate",       # parliament building
    "Q3284499": "estate",       # capitol building
    "Q2087181": "estate",       # historic house museum
    "Q15135589": "estate",      # pilgrimage site
    "Q3947": "estate",          # house
    "Q949819": "engineering",   # ship canal
    "Q3497167": "engineering",  # gravity dam
    "Q1244922": "engineering",  # embankment dam
    "Q357679": "engineering",   # arch-gravity dam
    "Q1355334": "engineering",  # buttress dam
    "Q1311958": "engineering",  # railway tunnel
    "Q1317590": "engineering",  # undersea tunnel
    "Q3174082": "engineering",  # base tunnel
    "Q5456378": "engineering",  # bridge–tunnel
    "Q6636777": "engineering",  # road-rail bridge
    "Q12042110": "engineering", # steel bridge
    "Q18142": "engineering",    # tower block
    "Q1021645": "engineering",  # office building
    "Q1254933": "engineering",  # astronomical observatory
    "Q9019918": "natural",      # endorheic lake
    "Q211302": "natural",       # glacial lake
    "Q6341928": "natural",      # rift lake
    "Q11349558": "natural",     # soda lake
    "Q4862338": "natural",      # monomictic lake
    "Q4862348": "natural",      # polymictic lake
    "Q3267675": "natural",      # holomictic lake
    "Q3511952": "natural",      # tectonic lake
    "Q204324": "natural",       # volcanic crater lake
    "Q11762356": "natural",     # valley glacier
    "Q177380": "natural",       # hot spring
    "Q23790": "natural",        # natural monument
    "Q332614": "natural",       # supervolcano
    "Q185113": "natural",       # cape
    "Q191992": "natural",       # headland
    "Q207326": "natural",       # summit
    "Q54050": "natural",        # hill
    "Q40080": "natural",        # beach
    "Q1071482": "natural",      # national park
    "Q1364273": "natural",      # national park of South Africa
    "Q95080679": "natural",     # national park of Thailand
    "Q393259": "natural",       # national park of Indonesia
    "Q34918903": "natural",     # National Park of the United States
    "Q11292": "natural",        # coral reef
    "Q22806": "modern",         # national library
    "Q856584": "modern",        # library building
    "Q3844310": "modern",       # national gallery
    "Q3196771": "modern",       # art museum
    "Q3329412": "modern",       # archaeological museum
    "Q24699794": "modern",      # museum building
    "Q1863818": "modern",       # maritime museum
    "Q2398990": "modern",       # technology museum
    "Q588140": "modern",        # science museum
    "Q17455058": "modern",      # music museum
    "Q667018": "modern",        # wax museum
    "Q27951514": "modern",      # indoor arena
    "Q641226": "modern",        # arena
    "Q589481": "modern",        # Olympic stadium
    "Q926439": "modern",        # street circuit
    "Q43501": "modern",         # zoo
    "Q39614": "modern",         # cemetery
    "Q1107656": "modern",       # garden
    "Q2994840": "modern",       # flower garden
    "Q79007": "modern",         # street
    "Q7543083": "modern",       # avenue
    "Q21000333": "modern",      # shopping street
    "Q1779653": "modern",       # colossal statue
    "Q153813": "modern",        # extermination camp
    "Q152081": "modern",        # concentration camp
    "Q57660343": "modern",      # performing arts building
    "Q1497375": "modern",       # architectural ensemble
    "Q575727": "modern",        # museum ship
    # Visitor places found by listing popular places whose type was missing from this map.
    "Q175582": "ancient",       # Egyptian pyramids
    "Q4363262": "ancient",      # smooth-sided pyramid
    "Q25550691": "estate",      # city hall
    "Q543654": "estate",        # Rathaus
    "Q1137809": "estate",       # courthouse
    "Q3950": "estate",          # villa
    "Q11755880": "estate",      # residential building
    "Q1088552": "estate",       # Catholic church building
    "Q427287": "estate",        # wat
    "Q199451": "estate",        # pagoda
    "Q811165": "estate",        # architectural heritage monument
    "Q10300916": "estate",      # cultural heritage of China
    "Q18247357": "estate",      # group of structures or buildings
    "Q1339195": "engineering",  # station building (ordinary railway stations are left out)
    "Q890545": "engineering",   # arch dam
    "Q142031": "engineering",   # funicular
    "Q131681": "natural",       # reservoir
    "Q893775": "natural",       # National Monument of the United States
    "Q893745": "natural",       # national monument
    "Q30304302": "natural",     # National Park System unit
    "Q1317754": "natural",      # national park of Poland
    "Q1969226": "natural",      # national park of Russia
    "Q21815132": "natural",     # Nationalpark (Germany)
    "Q14215551": "natural",     # national park (Finland)
    "Q954501": "natural",       # natural arch
    "Q2232001": "natural",      # show cave
    "Q179049": "natural",       # nature reserve
    "Q473972": "natural",       # protected area
    "Q4421": "natural",         # forest
    "Q55818": "natural",        # impact crater
    "Q6838244": "natural",      # Chinese AAAAA-rated tourist attraction
    "Q2281788": "modern",       # public aquarium
    "Q3363974": "modern",       # animal theme park (SeaWorld, Chessington)
    "Q875157": "modern",        # resort
    "Q2338524": "modern",       # motorsport racing track
    "Q27686": "modern",         # hotel
    "Q63099748": "modern",      # hotel building
    "Q1076486": "modern",       # sports venue
    "Q595452": "modern",        # baseball venue
    "Q1060829": "modern",       # concert hall
    "Q1763828": "modern",       # multi-purpose hall
    "Q8719053": "modern",       # music venue
    "Q18674739": "modern",      # event venue
    "Q1378975": "modern",       # convention center
    "Q41253": "modern",         # movie theater
    "Q11315": "modern",         # shopping center
    "Q216107": "modern",        # department store
    "Q132510": "modern",        # market
    "Q133215": "modern",        # casino
    "Q54114": "modern",         # boulevard
    "Q820477": "modern",        # mine
    "Q40357": "modern",         # prison
    "Q16735822": "modern",      # history museum
    "Q7075": "modern",          # library
    "Q28564": "modern",         # public library
    "Q130326199": "modern",     # preserved watercraft
    "Q1497364": "modern",       # building complex
    "Q811979": "modern",        # built structure
    "Q41176": "modern",         # building
}

CATEGORY_PRIORITY = ["ancient", "castle", "estate", "engineering", "natural", "modern"]

# Ordinary towns reach the map through a historic "fortress" statement (Krasnodar, Samara) or a
# generic "architectural landmark" one (Volgograd). They are skipped when nothing stronger matches.
# UNESCO-listed towns such as Verona are kept.
SETTLEMENT_QIDS = {
    "Q515",      # city
    "Q1549591",  # big city
    "Q7930989",  # city or town
    "Q3957",     # town
}
WEAK_SETTLEMENT_MATCHES = {
    "Q57831",    # fortress
    "Q57821",    # fortification
    "Q1785071",  # fort
    "Q570116",   # tourist attraction
    "Q2319498",  # architectural landmark
}

# Broad types that also cover institutions and transport (a university is a "building complex").
# A place matched only by these is skipped when it is also one of NOT_LANDMARK_QIDS.
BROAD_TYPE_MATCHES = {
    "Q1497364", "Q811979", "Q41176", "Q18247357", "Q10300916", "Q811165", "Q473972", "Q6838244", "Q7075",
    "Q820477", "Q4421", "Q875157", "Q11755880", "Q893745", "Q1339195", "Q27686",
}
NOT_LANDMARK_QIDS = SETTLEMENT_QIDS | {
    "Q486972",    # human settlement
    "Q532",       # village
    "Q484170",    # commune of France
    "Q747074",    # comune of Italy
    "Q498162",    # census-designated place
    "Q23442",     # island
    "Q3918",      # university
    "Q875538",    # public university
    "Q38723",     # higher education institution
    "Q45400320",  # open-access publisher (set on universities)
    "Q31855",     # research institute
    "Q43229",     # organization
    "Q902104",    # private university
    "Q15936437",  # research university
    "Q23002054",  # private not-for-profit educational institution
    "Q23002039",  # public educational institution of the United States
    "Q414147",    # academy of sciences
    "Q42523",     # atoll
    "Q33837",     # archipelago
    "Q4830453",   # business
    "Q1248784",   # airport
    "Q644371",    # international airport
    "Q94993988",  # commercial traffic aerodrome
}

# P31 classes that remain visitable even when P576 (dissolved/demolished) is set.
RUIN_OR_ARCHAEOLOGICAL_QIDS = {
    "Q109607",   # ruins
    "Q17715832", # castle ruin
    "Q839954",   # archaeological site
    "Q93342462", # Ancient Greek archaeological site
    "Q88205",    # castrum
    "Q744099",   # hillfort
    "Q1935728",  # stone circle
    "Q193475",   # menhir
    "Q164240",   # megalith
    "Q101659",   # dolmen
    "Q899959",   # cliff dwelling
}

# P576 (dissolved/demolished) is unreliable for these famous places, so each is listed by hand.
# Standing today: the date refers to an earlier building, a closure or a since-reversed destruction.
STANDING_DESPITE_P576 = {
    "Q12506",     # Hagia Sophia (404: an earlier church)
    "Q194474",    # Cathedral of Christ the Saviour, rebuilt 2000
    "Q321242",    # Osaka Castle
    "Q613355",    # Kumamoto Castle
    "Q1373583",   # Registan, Samarkand
    "Q608580",    # Ulugh Beg Observatory
    "Q157229",    # Frauenkirche, Dresden
    "Q170119",    # Berlin Palace
    "Q153951",    # Kaiser Wilhelm Memorial Church
    "Q5924",      # Bamberg Cathedral
    "Q830054",    # Saint Sophia Cathedral, Kyiv
    "Q1142386",   # St. Michael's Golden-Domed Monastery
    "Q1472360",   # Sviatohirsk Lavra
    "Q303756",    # Saint Sophia Cathedral, Novgorod
    "Q37222",     # Bagrati Cathedral
    "Q727809",    # St. Peter's Church, Riga
    "Q155699",    # Abbey of Saint Gall
    "Q593147",    # Alcobaça Monastery
    "Q464918",    # Abbey of Fontenay
    "Q36160",     # Hội An (2025: municipal merger)
    "Q5269090",   # Dharahara, rebuilt
    "Q850268",    # Tuol Sleng, now a museum
}

# Gone as a working place, but the remains or memorial can be visited. Treated as ruins.
VISITABLE_REMAINS_QIDS = {
    "Q22647",     # Troy
    "Q5690",      # Sparta
    "Q319242",    # Caesarea Maritima
    "Q391215",    # Volubilis
    "Q952173",    # Selinunte
    "Q4706020",   # Alamut Castle
    "Q157550",    # Lorsch Abbey
    "Q334303",    # St Augustine's Abbey
    "Q5086",      # Berlin Wall
    "Q7341",      # Auschwitz
    "Q151198",    # Dachau
    "Q152802",    # Buchenwald
    "Q160139",    # Mauthausen
    "Q160135",    # Majdanek
    "Q152010",    # Treblinka
    "Q155032",    # Jasenovac
    # Real ruins that is_intact_building in curate.py would take for a standing castle or temple.
    "Q186312",    # Masada
    "Q1361820",   # Kuelap
    "Q471765",    # Shangdu
    "Q943637",    # Nicopolis
    "Q739802",    # Sarmizegetusa Regia
    "Q1486703",   # Taq-i Kisra
    "Q1002656",   # Buhen
    "Q906516",    # Margat
    "Q622438",    # Domus Aurea
    "Q101583",    # Thebes
    "Q420810",    # Acrocorinth
    "Q115253",    # Takht-e Soleyman
    "Q2456319",   # Hisham's Palace
    "Q540964",    # Harlech Castle
    "Q1010980",   # Belvoir Fortress
    "Q1255597",   # Rock of Cashel
    "Q593115",    # Great Mosque of Samarra
    "Q988400",    # Mangup
    "Q464904",    # Yinxu
    "Q929072",    # Sanxingdui
    "Q1149473",   # Qasr al-Hayr al-Sharqi
    "Q2063779",   # Wat Chaiwatthanaram
    "Q788982",    # Bakong
    "Q1092258",   # Preah Ko
    "Q430246",    # Ta Keo
    "Q43951417",  # Daorson
    "Q281330",    # Servian Wall
    "Q689454",    # Danevirke
    "Q1422235",   # Pembroke Castle
    "Q7461875",   # Shahr-e Gholghola
    "Q16964645",  # Dokki Gel
    "Q933214",    # Shalfak
    "Q926195",    # Kumma
    "Q2662617",   # Qasr ibn Wardan
}

# Wikidata gives these places no country, which would otherwise drop them.
COUNTRY_FALLBACK = {
    "Q219821": "Q34",  # Vasa, Stockholm
}

# The app's Historic / Attractions / Nature buttons. A place can be in several groups, or in none (an office
# tower). See `themes_for` in curate.py.
#
# Places people visit for a day out.
ATTRACTION_QIDS = {
    "Q570116",    # tourist attraction
    "Q6838244",   # Chinese AAAAA-rated tourist attraction
    "Q2416723",   # theme park
    "Q194195",    # amusement park
    "Q3363974",   # animal theme park (SeaWorld, Chessington)
    "Q2281788",   # public aquarium
    "Q43501",     # zoo
    "Q33506",     # museum
    "Q207694",    # art museum
    "Q3196771",   # art museum
    "Q17431399",  # national museum
    "Q1970365",   # natural history museum
    "Q3329412",   # archaeological museum
    "Q24699794",  # museum building
    "Q1863818",   # maritime museum
    "Q2398990",   # technology museum
    "Q588140",    # science museum
    "Q17455058",  # music museum
    "Q667018",    # wax museum
    "Q16735822",  # history museum
    "Q3844310",   # national gallery
    "Q2087181",   # historic house museum
    "Q575727",    # museum ship
    "Q130326199", # preserved watercraft
    "Q483110",    # stadium
    "Q1049757",   # multi-purpose stadium
    "Q1154710",   # association football venue
    "Q27951514",  # indoor arena
    "Q641226",    # arena
    "Q589481",    # Olympic stadium
    "Q926439",    # street circuit
    "Q2338524",   # motorsport racing track
    "Q1076486",   # sports venue
    "Q595452",    # baseball venue
    "Q153562",    # opera house
    "Q24354",     # theatre building
    "Q1060829",   # concert hall
    "Q1763828",   # multi-purpose hall
    "Q8719053",   # music venue
    "Q57660343",  # performing arts building
    "Q22698",     # park
    "Q22746",     # urban park
    "Q167346",    # botanical garden
    "Q1107656",   # garden
    "Q2994840",   # flower garden
    "Q174782",    # square
    "Q483453",    # fountain
    "Q21000333",  # shopping street
    "Q11315",     # shopping center
    "Q216107",    # department store
    "Q132510",    # market
    "Q133215",    # casino
    "Q875157",    # resort
    "Q1440300",   # observation tower
    "Q142031",    # funicular
    "Q863454",    # pier
    "Q2232001",   # show cave
    "Q40080",     # beach
    "Q1779653",   # colossal statue
}

# Old by nature, even when Wikidata gives no date or heritage listing.
HISTORIC_QIDS = {
    "Q143912",    # triumphal arch
    "Q170980",    # obelisk
    "Q82117",     # city gate
    "Q474",       # aqueduct
    "Q328468",    # Nazi concentration camp
    "Q153813",    # extermination camp
    "Q152081",    # concentration camp
    "Q575727",    # museum ship
}

# Never called an attraction, however well known.
NEVER_ATTRACTION_QIDS = {
    "Q328468",    # Nazi concentration camp
    "Q153813",    # extermination camp
    "Q152081",    # concentration camp
    "Q39614",     # cemetery
    "Q5003624",   # memorial
    "Q40357",     # prison
    "Q949819",    # ship canal
    "Q12284",     # canal
    "Q12323",     # dam
    "Q3497167",   # gravity dam
    "Q1244922",   # embankment dam
    "Q357679",    # arch-gravity dam
    "Q1355334",   # buttress dam
    "Q890545",    # arch dam
    "Q1311958",   # railway tunnel
    "Q1317590",   # undersea tunnel
    "Q3174082",   # base tunnel
}

# Estates, engineering works and modern buildings from before this year count as historic.
HISTORIC_BEFORE_YEAR = 1900
# Anything man-made scoring this much is a destination in itself (Colosseum, Golden Gate Bridge).
FAMOUS_ATTRACTION_SCORE = 70.0

# P1435 (heritage designation) score boosts.
HERITAGE_BOOSTS = {
    "Q9259": 25.0,       # UNESCO World Heritage Site
    "Q15700818": 10.0,   # Grade I listed building (UK)
    "Q15700831": 5.0,    # Grade II* listed building (UK)
    "Q219538": 8.0,      # Scheduled monument (UK)
    "Q624232": 10.0,     # US National Historic Landmark
    "Q19558910": 6.0,    # National Register of Historic Places
    "Q916475": 8.0,      # Monument historique (France)
    "Q10387684": 8.0,    # Monument historique classé (France)
    "Q10387575": 8.0,    # Monument historique inscrit (France)
    "Q11691318": 8.0,    # Cultural heritage monument (Germany)
    "Q23712": 8.0,       # Bien de Interés Cultural (Spain)
    "Q26971668": 8.0,    # Italian national heritage
    "Q1139795": 8.0,     # National Treasure of Japan
}

DEFAULT_HERITAGE_BOOST = 4.0  # Any other P1435 heritage designation

# Places that Wikidata puts in the wrong spot, with their right location (lat, lng). See scripts/apply_location_fixes.py
LOCATION_FIXES_FILE = Path(__file__).resolve().parent.parent / "data" / "location-fixes.json"
COORDINATE_FIXES = {qid: tuple(fix["at"]) for qid, fix in json.loads(LOCATION_FIXES_FILE.read_text(encoding="utf-8")).items()}

# Default spatial deduplication radius in meters (~150m collapses castle + castle museum).
DEFAULT_DEDUP_METERS = 150.0

# Extra places only appear once the map is zoomed in, so neighbours such as Savoy Hotel and Savoy Theatre fit.
EXTRAS_DEDUP_METERS = 50.0

# Landmarks with at least this many sitelinks, or this score, are famous in their own right, so dedup never merges
# them into a neighbour (Acropolis / Parthenon, Sistine Chapel / St. Peter's Basilica).
DEDUP_PROTECTED_SITELINKS = 40
DEDUP_PROTECTED_SCORE = 65.0  # e.g. Roman Baths / city of Bath, Wawel Castle / Wawel Cathedral
