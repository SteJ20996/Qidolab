"""places.json: curated landmarks (positions checked against Overture), cities with boundaries, districts, peaks, beaches."""
import sys, json, math, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from geo import *
import duckdb
from landmarks_data import L as LANDMARKS
con = load_ext(duckdb.connect(), 'spatial'); con.execute("SET geometry_always_xy = true")
R = 'raw/overture/'
ZMIN = -NMAX
dem = np.load('work/dem16f.npy')
def ground(x, z): return float(sample_bilinear(dem, np.array([(x-XMIN)/16.0]), np.array([(z-ZMIN)/16.0]))[0])
def xz(lon, lat): return (lon-LON0)*MLON, -(lat-LAT0)*MLAT

CITY_ZH = {
 'Los Angeles': '洛杉磯', 'Long Beach': '長灘', 'Anaheim': '安那翰', 'Santa Ana': '聖塔安那', 'Irvine': '爾灣', 'Glendale': '格倫代爾', 'Huntington Beach': '杭亭頓海灘',
 'Ontario': '安大略', 'Garden Grove': '園林市', 'Pomona': '波莫納', 'Torrance': '托倫斯', 'Pasadena': '帕薩迪納', 'Fullerton': '富勒頓', 'Orange': '橙市',
 'Thousand Oaks': '千橡市', 'Simi Valley': '西米谷', 'Inglewood': '英格爾伍德', 'Downey': '唐尼', 'El Monte': '艾爾蒙地', 'Costa Mesa': '科斯塔梅薩',
 'West Covina': '西科維納', 'Norwalk': '諾瓦克', 'Burbank': '柏本克', 'Compton': '康普頓', 'South Gate': '南門市', 'Carson': '卡森', 'Santa Monica': '聖塔莫尼卡',
 'Westminster': '西敏市', 'Newport Beach': '紐波特海灘', 'Hawthorne': '霍桑', 'Whittier': '惠提爾', 'Alhambra': '阿罕布拉', 'Buena Park': '布埃納公園',
 'Lakewood': '萊克伍德', 'Baldwin Park': '鮑德溫公園', 'Chino': '奇諾', 'Chino Hills': '奇諾崗', 'Bellflower': '貝爾弗勞爾', 'Lynwood': '林伍德',
 'Redondo Beach': '雷東多海灘', 'Pico Rivera': '皮科里韋拉', 'Montebello': '蒙特貝洛', 'Monterey Park': '蒙特利公園', 'Gardena': '加迪納',
 'Huntington Park': '亨廷頓公園', 'Arcadia': '亞凱迪亞', 'Diamond Bar': '鑽石吧', 'Paramount': '派拉蒙', 'Rosemead': '柔似蜜', 'Glendora': '格倫多拉',
 'Cerritos': '喜瑞都', 'La Mirada': '拉米拉達', 'Covina': '科維納', 'Azusa': '阿蘇薩', 'Cypress': '賽普里斯', 'La Habra': '拉哈布拉', 'Bell Gardens': '貝爾花園',
 'Rancho Palos Verdes': '帕洛斯弗迪斯牧場', 'San Gabriel': '聖蓋博', 'Culver City': '卡爾弗城', 'Monrovia': '蒙羅維亞', 'Temple City': '天普市', 'Bell': '貝爾',
 'Manhattan Beach': '曼哈頓海灘', 'Claremont': '克萊蒙特', 'West Hollywood': '西好萊塢', 'Beverly Hills': '比佛利山', 'San Dimas': '聖迪馬斯', 'Lawndale': '朗代爾',
 'La Verne': '拉文', 'Walnut': '核桃市', 'South Pasadena': '南帕薩迪納', 'Maywood': '梅伍德', 'San Fernando': '聖費爾南多', 'Cudahy': '卡達希', 'Duarte': '杜瓦迪',
 'Calabasas': '卡拉巴薩斯', 'Agoura Hills': '阿古拉山', 'El Segundo': '埃爾塞貢多', 'Hermosa Beach': '赫莫薩海灘', 'Malibu': '馬里布', 'San Marino': '聖瑪利諾',
 'Palos Verdes Estates': '帕洛斯弗迪斯莊園', 'Signal Hill': '信號山', 'Sierra Madre': '馬德雷山', 'Seal Beach': '海豹灘', 'Fountain Valley': '芳泉谷', 'Tustin': '塔斯廷',
 'Yorba Linda': '約巴林達', 'Placentia': '普拉森舍', 'Brea': '布雷亞', 'Stanton': '斯坦頓', 'La Palma': '拉帕爾馬', 'Los Alamitos': '洛斯阿拉米托斯',
 'Montclair': '蒙特克萊爾', 'Upland': '阿普蘭', 'Rancho Cucamonga': '庫卡蒙加牧場', 'La Cañada Flintridge': '拉肯亞達弗林楚奇', 'Hacienda Heights': '哈崗',
 'Rowland Heights': '羅蘭崗', 'East Los Angeles': '東洛杉磯', 'Altadena': '阿爾塔迪納', 'Industry': '工業市', 'City of Industry': '工業市', 'Vernon': '弗農',
 'Commerce': '康莫斯', 'Santa Fe Springs': '聖塔菲泉', 'Artesia': '阿蒂西亞', 'Lomita': '洛米塔', 'Irwindale': '歐文代爾', 'La Puente': '拉朋地',
 'South El Monte': '南艾爾蒙地', 'Westlake Village': '西湖村', 'Marina del Rey': '瑪麗安德爾灣', 'Topanga': '托潘加', 'Hawaiian Gardens': '夏威夷花園',
 'Rolling Hills Estates': '羅靈丘莊園', 'La Crescenta-Montrose': '拉克雷森塔－蒙特羅斯', 'Florence-Graham': '佛羅倫斯－葛拉罕', 'Willowbrook': '威洛布魯克',
 'South Whittier': '南惠提爾', 'West Carson': '西卡森', 'Lennox': '倫諾克斯', 'Oak Park': '橡樹公園', 'Moorpark': '摩爾帕克', 'Camarillo': '卡馬里奧',
 'Santa Clarita': '聖塔克拉利塔', 'Villa Park': '維拉公園', 'Laguna Beach': '拉古納海灘', 'Lake Forest': '森林湖', 'Mission Viejo': '米申維耶霍',
 'San Pedro': '聖佩德羅', 'Avocado Heights': '酪梨崗', 'Walnut Park': '核桃公園', 'Rossmoor': '羅斯莫爾', 'Midway City': '中途城', 'Eastvale': '東谷', 'Norco': '諾科', 'Corona': '科洛納',
}
HOODS = [
 ('好萊塢', 'Hollywood', 34.0980, -118.3295), ('洛杉磯市中心', 'Downtown LA', 34.0465, -118.2530), ('韓國城', 'Koreatown', 34.0610, -118.3005), ('中國城', 'Chinatown', 34.0633, -118.2380),
 ('小東京', 'Little Tokyo', 34.0497, -118.2400), ('藝術區', 'Arts District', 34.0403, -118.2330), ('回聲公園', 'Echo Park', 34.0810, -118.2580), ('銀湖', 'Silver Lake', 34.0869, -118.2702),
 ('洛斯費利茲', 'Los Feliz', 34.1070, -118.2890), ('博伊爾高地', 'Boyle Heights', 34.0339, -118.2050), ('西木區', 'Westwood', 34.0590, -118.4440), ('布倫特伍德', 'Brentwood', 34.0520, -118.4740),
 ('貝萊爾', 'Bel Air', 34.0850, -118.4480), ('太平洋帕利塞德', 'Pacific Palisades', 34.0450, -118.5260), ('威尼斯', 'Venice', 33.9930, -118.4600), ('普拉亞德雷', 'Playa del Rey', 33.9570, -118.4440),
 ('聖佩德羅', 'San Pedro', 33.7360, -118.2920), ('威明頓', 'Wilmington', 33.7800, -118.2620), ('華茲', 'Watts', 33.9400, -118.2420), ('南洛杉磯', 'South Los Angeles', 33.9900, -118.2900),
 ('謝爾曼奧克斯', 'Sherman Oaks', 34.1510, -118.4490), ('影視城', 'Studio City', 34.1430, -118.3960), ('北好萊塢', 'North Hollywood', 34.1720, -118.3790), ('凡奈斯', 'Van Nuys', 34.1890, -118.4490),
 ('恩西諾', 'Encino', 34.1590, -118.5010), ('伍德蘭崗', 'Woodland Hills', 34.1680, -118.6060), ('北嶺', 'Northridge', 34.2280, -118.5370), ('查茨沃斯', 'Chatsworth', 34.2570, -118.6010),
 ('西爾馬', 'Sylmar', 34.3070, -118.4490), ('中威爾希爾', 'Mid-Wilshire', 34.0590, -118.3440), ('高地公園', 'Highland Park', 34.1110, -118.1920), ('鷹岩', 'Eagle Rock', 34.1390, -118.2100),
 ('好萊塢山', 'Hollywood Hills', 34.1200, -118.3600), ('塔扎納', 'Tarzana', 34.1730, -118.5530), ('格拉納達山', 'Granada Hills', 34.2650, -118.5230), ('西徹斯特', 'Westchester', 33.9620, -118.4000),
 ('索特爾', 'Sawtelle', 34.0370, -118.4430), ('克倫肖', 'Crenshaw', 34.0100, -118.3350), ('帕科伊馬', 'Pacoima', 34.2620, -118.4270), ('聖費爾南多谷', 'San Fernando Valley', 34.2000, -118.4700),
]
PEAK_ZH = {'Mount San Antonio': '聖安東尼奧山', 'Mount Wilson': '威爾遜山', 'Mount Lukens': '盧肯斯山', 'Mount Lee': '李山', 'Mount Hollywood': '好萊塢山', 'Cahuenga Peak': '卡溫加峰',
           'Mount Baden-Powell': '貝登堡山', 'Cucamonga Peak': '庫卡蒙加峰', 'Mount Lowe': '洛威山', 'San Gabriel Peak': '聖蓋博峰', 'Strawberry Peak': '草莓峰', 'Mount Disappointment': '失望山',
           'Sandstone Peak': '砂岩峰', 'Saddle Peak': '馬鞍峰', 'Verdugo Peak': '佛杜戈峰', 'Josephine Peak': '約瑟芬峰', 'Mount Harvard': '哈佛山', 'Echo Mountain': '回聲山', 'San Vicente Mountain': '聖維森特山',
           'Throop Peak': '施洛普峰', 'Mount Islip': '艾斯利普山', 'Waterman Mountain': '沃特曼山', 'Twin Peaks': '雙子峰', 'Monrovia Peak': '蒙羅維亞峰', 'Castro Peak': '卡斯楚峰', 'Mount Zion': '錫安山',
           'Telegraph Peak': '電報峰', 'Ontario Peak': '安大略峰', 'Brand Park': None}
BEACH_ZH = {'Santa Monica State Beach': '聖塔莫尼卡州立海灘', 'Huntington State Beach': '杭亭頓州立海灘', 'Dockweiler State Beach': '多克韋勒州立海灘', 'Venice Beach': '威尼斯海灘',
            'Bolsa Chica State Beach': '博爾薩奇卡州立海灘', 'Long Beach City Beach': '長灘市立海灘', 'Manhattan Beach': '曼哈頓海灘', 'Hermosa City Beach': '赫莫薩海灘',
            'Will Rogers State Beach': '威爾羅傑斯州立海灘', 'Seal Beach': '海豹灘', 'Zuma Beach': '祖馬海灘', 'Cabrillo Beach': '卡布里略海灘', 'Redondo Beach State Park': '雷東多海灘',
            'El Segundo Beach': '埃爾塞貢多海灘', 'Balboa Beach': '巴爾博亞海灘', 'Huntington City Beach': '杭亭頓市立海灘', 'Sunset Beach': '日落海灘', 'Malibu Lagoon State Beach': '馬里布潟湖州立海灘',
            'Topanga Beach': '托潘加海灘', 'Torrance Beach': '托倫斯海灘', 'Point Dume State Beach': '杜姆角州立海灘', 'Westward Beach': '西向海灘', 'Surfside Beach': '衝浪邊海灘', 'Newport Beach': '紐波特海灘'}

# ---------------- landmarks
LIFT = {'wilshire-grand': 345, 'us-bank-tower': 320, 'city-hall': 150, 'century-city': 190, 'vincent-thomas': 120, 'lb-bridge': 165, 'mount-wilson': 70, 'mount-baldy': 60,
        'hollywood-sign': 30, 'griffith-observatory': 55, 'dodger-stadium': 60, 'sofi': 90, 'rose-bowl': 55, 'coliseum': 60, 'santa-monica-pier': 50, 'queen-mary': 70, 'crypto-arena': 60, 'lax': 60, 'disneyland': 60, 'getty-center': 60}
out_l = []
for lm in LANDMARKS:
    x, z = xz(lm['lon'], lm['lat'])
    note = ''; bh = None
    if lm['match']:
        m = lm['match'].replace("'", "''")
        rows = con.execute(f"""SELECT names.primary, ST_X(ST_Centroid(geometry)), ST_Y(ST_Centroid(geometry)), height, ST_Area_Spheroid(geometry) FROM '{R}building.parquet'
            WHERE names.primary ILIKE '%{m}%' AND bbox.xmin > {lm['lon']-0.02} AND bbox.xmax < {lm['lon']+0.02} AND bbox.ymin > {lm['lat']-0.02} AND bbox.ymax < {lm['lat']+0.02} ORDER BY 5 DESC LIMIT 1""").fetchall()
        if rows:
            bx, bz = xz(rows[0][1], rows[0][2]); d = math.hypot(bx-x, bz-z)
            note = f"building '{rows[0][0]}' {d:.0f} m away, h={rows[0][3]}"
            if d < 500: x, z = bx, bz; bh = rows[0][3]
        else: note = 'NO BUILDING MATCH'
    key = lm['en'].split('(')[0].replace("'", "''").strip()
    pr = con.execute(f"""SELECT names.primary, ST_X(geometry), ST_Y(geometry) FROM '{R}place.parquet' WHERE names.primary ILIKE '%{key}%'
        AND bbox.xmin > {lm['lon']-0.03} AND bbox.xmax < {lm['lon']+0.03} AND bbox.ymin > {lm['lat']-0.03} AND bbox.ymax < {lm['lat']+0.03} ORDER BY confidence DESC LIMIT 1""").fetchall()
    if pr:
        px, pz = xz(pr[0][1], pr[0][2]); note += f" | place '{pr[0][0]}' {math.hypot(px-xz(lm['lon'], lm['lat'])[0], pz-xz(lm['lon'], lm['lat'])[1]):.0f} m"
    inside = XMIN < x < XMAX and ZMIN < z < ZMIN+NTZ*TILE
    print(f"{lm['id']:22s} {'OK ' if inside else 'OUT'} {note}")
    if not inside: continue
    rec = {'id': lm['id'], 'zh': lm['zh'], 'en': lm['en'], 'cat': lm['cat'], 'x': round(x, 1), 'z': round(z, 1), 'y': round(ground(x, z), 1), 'pri': lm['pri'],
           'facts': [list(f) for f in lm['facts']], 'desc': lm['desc'], 'lift': LIFT.get(lm['id'], round(min(max((bh or 18)+22, 40), 120)))}
    if lm['view']: rec['view'] = list(lm['view'])
    out_l.append(rec)
# ---------------- cities & co
raw = json.load(open('work/places_raw.json'))
cities = []
for c in raw['cities']:
    zh = CITY_ZH.get(c['n'])
    if (c['pop'] or 0) < 3000 and not zh: continue
    cities.append({'n': c['n'], 'zh': zh, 'pop': c['pop'], 'x': c['x'], 'z': c['z'], 'area': c['area'], 'rings': c['rings'], 'cls': c['cls']})
missing = [c['n'] for c in cities if not c['zh']]
print('cities', len(cities), 'without zh:', len(missing), missing[:60])
peaks = []
for p in raw['peaks']:
    if p['n'] in PEAK_ZH and PEAK_ZH[p['n']]: peaks.append({'n': p['n'], 'zh': PEAK_ZH[p['n']], 'ele': p['ele'], 'x': p['x'], 'z': p['z']})
seen = set(); pk = []
for p in sorted(peaks, key=lambda p: -(p['ele'] or 0)):
    if p['n'] in seen: continue
    seen.add(p['n']); pk.append(p)
hoods = []
for zh, en, lat, lon in HOODS:
    x, z = xz(lon, lat); hoods.append({'zh': zh, 'n': en, 'x': round(x), 'z': round(z)})
beaches = [{'n': b['n'], 'zh': BEACH_ZH[b['n']], 'x': b['x'], 'z': b['z']} for b in raw['beaches'] if b['n'] in BEACH_ZH]
bs = {}
for b in beaches: bs.setdefault(b['n'], b)
data = {'landmarks': out_l, 'cities': cities, 'counties': raw['counties'], 'peaks': pk, 'hoods': hoods, 'beaches': list(bs.values())}
json.dump(data, open('out/data/places.json', 'w'), ensure_ascii=False, separators=(',', ':'))
print('landmarks', len(out_l), 'peaks', len(pk), 'hoods', len(hoods), 'beaches', len(bs), 'bytes', os.path.getsize('out/data/places.json'))
