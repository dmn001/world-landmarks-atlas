"""The countries that scripts/build_country_atlas.py splits, and how.

code      ISO code in the Natural Earth file
unit      what one region is called
merge     use the larger regions of the Natural Earth file (its "region" field) instead of the provinces
names     Natural Earth name -> name to show, where its English name is missing, wrong or unfamiliar.
          Areas given the same name are joined.
groups    every region, by part of the country. Areas that are not listed are left out.
include   places right on the border that Natural Earth draws on the other side
"""

COUNTRIES = {
    "china": {
        "code": "CHN",
        "unit": ("province", "Provinces"),
        "include": {"Mount Paektu": "Jilin"},
        "groups": {
            "North China": ["Beijing", "Tianjin", "Hebei", "Shanxi", "Inner Mongolia"],
            "Northeast China": ["Liaoning", "Jilin", "Heilongjiang"],
            "East China": ["Shanghai", "Jiangsu", "Zhejiang", "Anhui", "Fujian", "Jiangxi", "Shandong"],
            "South Central China": ["Henan", "Hubei", "Hunan", "Guangdong", "Guangxi", "Hainan"],
            "Southwest China": ["Chongqing", "Sichuan", "Guizhou", "Yunnan", "Tibet"],
            "Northwest China": ["Shaanxi", "Gansu", "Qinghai", "Ningxia", "Xinjiang"],
        },
    },
    "canada": {
        "code": "CAN",
        "unit": ("province", "Provinces & Territories"),
        "groups": {
            "Western Canada": ["British Columbia", "Alberta", "Saskatchewan", "Manitoba"],
            "Central Canada": ["Ontario", "Quebec"],
            "Atlantic Canada": ["New Brunswick", "Nova Scotia", "Prince Edward Island", "Newfoundland and Labrador"],
            "Northern Canada": ["Yukon", "Northwest Territories", "Nunavut"],
        },
    },
    "india": {
        "code": "IND",
        "unit": ("state", "States & Territories"),
        "groups": {
            "North India": [
                "Jammu and Kashmir", "Ladakh", "Himachal Pradesh", "Punjab", "Chandigarh", "Haryana", "Delhi",
                "Rajasthan", "Uttarakhand", "Uttar Pradesh",
            ],
            "Central India": ["Madhya Pradesh", "Chhattisgarh"],
            "East India": ["Bihar", "Jharkhand", "Odisha", "West Bengal"],
            "Northeast India": [
                "Arunachal Pradesh", "Assam", "Manipur", "Meghalaya", "Mizoram", "Nagaland", "Sikkim", "Tripura",
            ],
            "West India": ["Goa", "Gujarat", "Maharashtra", "Dadra and Nagar Haveli and Daman and Diu"],
            "South India": [
                "Andhra Pradesh", "Karnataka", "Kerala", "Tamil Nadu", "Telangana", "Puducherry", "Lakshadweep",
                "Andaman and Nicobar Islands",
            ],
        },
    },
    "australia": {
        "code": "AUS",
        "unit": ("state", "States & Territories"),
        "names": {
            "Lord Howe Island": "New South Wales",
            "Jervis Bay Territory": "New South Wales",
            "Macquarie Island": "Tasmania",
        },
        "groups": {
            "Eastern Australia": [
                "New South Wales", "Queensland", "Victoria", "Tasmania", "Australian Capital Territory",
            ],
            "Central and West Australia": ["Northern Territory", "South Australia", "Western Australia"],
        },
    },
    "germany": {
        "code": "DEU",
        "unit": ("state", "States"),
        "names": {"Bremen": "Bremen"},
        "groups": {
            "Northern Germany": [
                "Schleswig-Holstein", "Hamburg", "Bremen", "Lower Saxony", "Mecklenburg-Western Pomerania",
            ],
            "Western Germany": ["North Rhine-Westphalia", "Hesse", "Rhineland-Palatinate", "Saarland"],
            "Eastern Germany": ["Berlin", "Brandenburg", "Saxony", "Saxony-Anhalt", "Thuringia"],
            "Southern Germany": ["Baden-Württemberg", "Bavaria"],
        },
    },
    "france": {
        "code": "FRA",
        "unit": ("region", "Regions"),
        "merge": True,
        "names": {
            "Bretagne": "Brittany", "Normandie": "Normandy", "Corse": "Corsica", "Guyane française": "French Guiana",
            "Provence-Alpes-Côte-d'Azur": "Provence-Alpes-Côte d'Azur",
        },
        "groups": {
            "Northern France": ["Hauts-de-France", "Normandy", "Île-de-France"],
            "Western France": ["Brittany", "Pays de la Loire", "Centre-Val de Loire", "Nouvelle-Aquitaine"],
            "Eastern France": ["Grand Est", "Bourgogne-Franche-Comté", "Auvergne-Rhône-Alpes"],
            "Southern France": ["Occitanie", "Provence-Alpes-Côte d'Azur", "Corsica"],
            "Overseas France": ["Guadeloupe", "Martinique", "French Guiana", "Réunion", "Mayotte"],
        },
    },
    "italy": {
        "code": "ITA",
        "unit": ("region", "Regions"),
        "merge": True,
        "names": {
            "Valle d'Aosta": "Aosta Valley", "Piemonte": "Piedmont", "Lombardia": "Lombardy", "Toscana": "Tuscany",
            "Sardegna": "Sardinia",
        },
        "groups": {
            "Northwest Italy": ["Aosta Valley", "Piedmont", "Liguria", "Lombardy"],
            "Northeast Italy": ["Trentino-Alto Adige", "Veneto", "Friuli-Venezia Giulia", "Emilia-Romagna"],
            "Central Italy": ["Tuscany", "Umbria", "Marche", "Lazio"],
            "Southern Italy": ["Abruzzo", "Molise", "Campania", "Apulia", "Basilicata", "Calabria"],
            "Italian Islands": ["Sicily", "Sardinia"],
        },
    },
    "spain": {
        "code": "ESP",
        "unit": ("region", "Regions"),
        "merge": True,
        "names": {
            "Foral de Navarra": "Navarre", "País Vasco": "Basque Country", "Aragón": "Aragon", "Cataluña": "Catalonia",
            "Andalucía": "Andalusia", "Castilla y León": "Castile and León", "Valenciana": "Valencian Community",
            "Canary Is.": "Canary Islands", "Islas Baleares": "Balearic Islands",
            "Castilla-La Mancha": "Castilla-La Mancha",
        },
        "groups": {
            "Northern Spain": ["Galicia", "Asturias", "Cantabria", "Basque Country", "Navarre", "La Rioja"],
            "Eastern Spain": ["Aragon", "Catalonia", "Valencian Community", "Murcia"],
            "Central Spain": ["Castile and León", "Madrid", "Castilla-La Mancha", "Extremadura"],
            "Southern Spain": ["Andalusia", "Ceuta", "Melilla"],
            "Spanish Islands": ["Balearic Islands", "Canary Islands"],
        },
    },
    "japan": {
        "code": "JPN",
        "unit": ("region", "Regions"),
        "merge": True,
        "names": {"Kinki": "Kansai", "Nagasaki": "Kyushu", "Saga": "Kyushu"},
        "groups": {
            "Northern Japan": ["Hokkaido", "Tohoku"],
            "Central Japan": ["Kanto", "Chubu", "Kansai"],
            "Southern Japan": ["Chugoku", "Shikoku", "Kyushu", "Okinawa"],
        },
    },
    "brazil": {
        "code": "BRA",
        "unit": ("state", "States"),
        "names": {"Distrito Federal": "Federal District"},
        "groups": {
            "North Brazil": ["Acre", "Amapá", "Amazonas", "Pará", "Rondônia", "Roraima", "Tocantins"],
            "Northeast Brazil": [
                "Alagoas", "Bahia", "Ceará", "Maranhão", "Paraíba", "Pernambuco", "Piauí", "Rio Grande do Norte",
                "Sergipe",
            ],
            "Central-West Brazil": ["Federal District", "Goiás", "Mato Grosso", "Mato Grosso do Sul"],
            "Southeast Brazil": ["Espírito Santo", "Minas Gerais", "Rio de Janeiro", "São Paulo"],
            "South Brazil": ["Paraná", "Rio Grande do Sul", "Santa Catarina"],
        },
    },
    "mexico": {
        "code": "MEX",
        "unit": ("state", "States"),
        "names": {"Distrito Federal": "Mexico City", "México": "State of Mexico"},
        "groups": {
            "Northern Mexico": [
                "Baja California", "Baja California Sur", "Sonora", "Chihuahua", "Coahuila", "Nuevo León",
                "Tamaulipas", "Sinaloa", "Durango",
            ],
            "Central Mexico": [
                "Aguascalientes", "Colima", "Guanajuato", "Hidalgo", "Jalisco", "Mexico City", "State of Mexico",
                "Michoacán", "Morelos", "Nayarit", "Puebla", "Querétaro", "San Luis Potosí", "Tlaxcala", "Zacatecas",
            ],
            "Southern Mexico": [
                "Campeche", "Chiapas", "Guerrero", "Oaxaca", "Quintana Roo", "Tabasco", "Veracruz", "Yucatán",
            ],
        },
    },
    "indonesia": {
        "code": "IDN",
        "unit": ("province", "Provinces"),
        "groups": {
            "Sumatra": [
                "Aceh", "North Sumatra", "West Sumatra", "Riau", "Riau Islands", "Jambi", "Bengkulu",
                "South Sumatra", "Bangka Belitung Islands", "Lampung",
            ],
            "Java": ["Banten", "Jakarta", "West Java", "Central Java", "Yogyakarta", "East Java"],
            "Bali and Nusa Tenggara": ["Bali", "West Nusa Tenggara", "East Nusa Tenggara"],
            "Kalimantan": ["West Kalimantan", "Central Kalimantan", "South Kalimantan", "East Kalimantan"],
            "Sulawesi": [
                "North Sulawesi", "Gorontalo", "Central Sulawesi", "West Sulawesi", "South Sulawesi",
                "Southeast Sulawesi",
            ],
            "Maluku and Papua": ["Maluku", "North Maluku", "West Papua", "Papua"],
        },
    },
    "turkey": {
        "code": "TUR",
        "unit": ("province", "Provinces"),
        "names": {"Izmir": "Izmir"},
        "groups": {
            "Marmara": [
                "Istanbul", "Edirne", "Kırklareli", "Tekirdağ", "Kocaeli", "Sakarya", "Yalova", "Bursa", "Bilecik",
                "Balıkesir", "Çanakkale",
            ],
            "Aegean": ["Izmir", "Manisa", "Aydın", "Denizli", "Muğla", "Afyonkarahisar", "Kütahya", "Uşak"],
            "Mediterranean": [
                "Antalya", "Isparta", "Burdur", "Mersin", "Adana", "Osmaniye", "Hatay", "Kahramanmaraş",
            ],
            "Central Anatolia": [
                "Ankara", "Konya", "Eskişehir", "Kayseri", "Sivas", "Yozgat", "Kırşehir", "Nevşehir", "Niğde",
                "Aksaray", "Karaman", "Kırıkkale", "Çankırı",
            ],
            "Black Sea": [
                "Zonguldak", "Bartın", "Karabük", "Bolu", "Düzce", "Kastamonu", "Sinop", "Samsun", "Çorum", "Amasya",
                "Tokat", "Ordu", "Giresun", "Gümüşhane", "Trabzon", "Rize", "Artvin", "Bayburt",
            ],
            "Eastern Anatolia": [
                "Erzurum", "Erzincan", "Ağrı", "Kars", "Ardahan", "Iğdır", "Van", "Muş", "Bitlis", "Bingöl",
                "Elazığ", "Malatya", "Tunceli", "Hakkâri",
            ],
            "Southeastern Anatolia": [
                "Gaziantep", "Kilis", "Şanlıurfa", "Adıyaman", "Diyarbakır", "Mardin", "Batman", "Siirt", "Şırnak",
            ],
        },
    },
    "iran": {
        "code": "IRN",
        "unit": ("province", "Provinces"),
        "groups": {
            "Northern Iran": ["Tehran", "Alborz", "Qazvin", "Gilan", "Mazandaran", "Golestan", "Semnan", "Qom"],
            "Western Iran": [
                "East Azerbaijan", "West Azerbaijan", "Ardabil", "Zanjan", "Kurdistan", "Kermanshah", "Hamadan",
                "Lorestan", "Ilam", "Markazi",
            ],
            "Central Iran": ["Isfahan", "Yazd", "Chaharmahal and Bakhtiari"],
            "Southern Iran": ["Fars", "Bushehr", "Hormozgan", "Khuzestan", "Kohgiluyeh and Boyer-Ahmad"],
            "Eastern Iran": [
                "North Khorasan", "Razavi Khorasan", "South Khorasan", "Kerman", "Sistan and Baluchestan",
            ],
        },
    },
    "russia": {
        "code": "RUS",
        "unit": ("region", "Regions"),
        "names": {
            "Altay": "Altai Krai", "Gorno-Altay": "Altai Republic", "Buryat": "Buryatia", "Khakass": "Khakassia",
            "Tuva": "Tuva", "Leningrad": "Leningrad Oblast", "Nenets": "Nenets", "Adygey": "Adygea",
            "Chechnya": "Chechnya", "Chuvash": "Chuvashia", "Dagestan": "Dagestan", "Ingush": "Ingushetia",
            "Kalmyk": "Kalmykia", "Karachay-Cherkess": "Karachay-Cherkessia", "Mariy-El": "Mari El",
            "Mordovia": "Mordovia", "North Ossetia": "North Ossetia", "Tatarstan": "Tatarstan",
            "Udmurt": "Udmurtia", "Moskovskaya": "Moscow Oblast", "Moskva": "Moscow",
            "Chukchi Autonomous Okrug": "Chukotka", "Khanty-Mansiy": "Khanty-Mansi", "Yamal-Nenets": "Yamalo-Nenets",
            "Yevrey": "Jewish Autonomous Oblast",
            # Natural Earth draws who controls the land. Most countries recognise it as part of Ukraine.
            "Crimea": "Crimea (disputed)", "Sevastopol": "Crimea (disputed)",
        },
        "groups": {
            "Central Russia": [
                "Belgorod", "Bryansk", "Ivanovo", "Kaluga", "Kostroma", "Kursk", "Lipetsk", "Moscow", "Moscow Oblast",
                "Oryol", "Ryazan", "Smolensk", "Tambov", "Tula", "Tver", "Vladimir", "Voronezh", "Yaroslavl",
            ],
            "Northwest Russia": [
                "Arkhangelsk", "Saint Petersburg", "Kaliningrad", "Karelia", "Komi Republic", "Leningrad Oblast",
                "Murmansk", "Nenets", "Novgorod", "Pskov", "Vologda",
            ],
            "Southern Russia": [
                "Adygea", "Astrakhan", "Kalmykia", "Krasnodar Krai", "Rostov", "Volgograd", "Crimea (disputed)",
            ],
            "North Caucasus": [
                "Chechnya", "Dagestan", "Ingushetia", "Kabardino-Balkaria", "Karachay-Cherkessia", "North Ossetia",
                "Stavropol Krai",
            ],
            "Volga": [
                "Bashkortostan", "Chuvashia", "Kirov", "Mari El", "Mordovia", "Nizhny Novgorod", "Orenburg", "Penza",
                "Perm Krai", "Samara", "Saratov", "Tatarstan", "Udmurtia", "Ulyanovsk",
            ],
            "Ural": ["Chelyabinsk", "Khanty-Mansi", "Kurgan", "Sverdlovsk", "Tyumen", "Yamalo-Nenets"],
            "Siberia": [
                "Altai Krai", "Altai Republic", "Irkutsk", "Kemerovo", "Khakassia", "Krasnoyarsk Krai",
                "Novosibirsk", "Omsk", "Tomsk", "Tuva",
            ],
            "Russian Far East": [
                "Buryatia", "Zabaykalsky Krai", "Amur", "Chukotka", "Kamchatka Krai", "Khabarovsk Krai", "Magadan",
                "Primorsky Krai", "Sakha Republic", "Sakhalin", "Jewish Autonomous Oblast",
            ],
        },
    },
}
