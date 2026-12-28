/**
 * Packs the Indian Food Composition Tables 2017 (National Institute of Nutrition, Hyderabad; machine-readable copy: npm @ifct2017/compositions)
 * into the same row shape as foods.json, so there is one catalogue. Usage: node scripts/build-indian-foods.mjs <path to index.csv>
 *
 * The table's units differ and are converted here: energy kJ to kcal, everything else grams to mg or µg. Its carbohydrate leaves fibre out while
 * USDA's includes it, so fibre is added back. Where the table prints 0 for something it did not measure (retinol in milk and meat, vitamin B12),
 * the value is left empty. Oils are skipped: their energy is not given.
 */
import { readFileSync, writeFileSync } from 'node:fs'
const parse = (s) => { const rows = []; let r = [], c = '', q = false
  for (let i = 0; i < s.length; i++) { const ch = s[i]
    if (q) { if (ch === '"') { if (s[i + 1] === '"') { c += '"'; i++ } else q = false } else c += ch }
    else if (ch === '"') q = true; else if (ch === ',') { r.push(c); c = '' } else if (ch === '\n') { r.push(c); rows.push(r); r = []; c = '' } else if (ch !== '\r') c += ch }
  if (c || r.length) { r.push(c); rows.push(r) } return rows }
const [head, ...rows] = parse(readFileSync(process.argv[2], 'utf8'))
const at = Object.fromEntries(head.map((h, i) => [h.split('; ').pop(), i]))

/** code | name | other names in English letters | Tamil | portions (first is the usual one) */
const NAMED = `
A003|Kambu (pearl millet), raw|bajra, kambu|கம்பு|
A005|Cholam (sorghum), raw|jowar, cholam|சோளம்|
A008|Sweet corn, raw|makka cholam, corn|மக்காச்சோளம்|cob=100
A010|Ragi (finger millet), raw|kelvaragu, kezhvaragu, ragi flour, nachni|கேழ்வரகு, ராகி|
A011|Aval (rice flakes), dry|poha, beaten rice, flattened rice|அவல்|cup=60
A012|Pori (puffed rice)|murmura, puffed rice|பொரி|cup=15|handful=6
A013|Brown rice, raw|unpolished rice, kaikuthal arisi|கைக்குத்தல் அரிசி|
A014|Puzhungal arisi (parboiled rice), raw|boiled rice raw, idli rice|புழுங்கல் அரிசி|
A016|Samai (little millet), raw|samai arisi, little millet|சாமை|
A017|Varagu (kodo millet), raw|varagu arisi, kodo millet|வரகு|
B002|Kondakadalai (chickpeas), raw|chana, bengal gram|கொண்டைக்கடலை|
B001|Kadalai paruppu (chana dal), raw|bengal gram dal|கடலைப்பருப்பு|
B003|Ulundham paruppu (urad dal), raw|black gram dal, ulundu|உளுத்தம் பருப்பு|
B006|Karamani (cowpea), raw|thatta payaru, lobia|காராமணி, தட்டைப்பயறு|
B009|Mochai (field beans), dry|mochai kottai, val|மொச்சை|
B010|Pasi paruppu (moong dal), raw|payatham paruppu, green gram dal|பாசிப்பருப்பு|
B011|Pachai payaru (green gram), raw|pasi payaru, whole moong|பச்சைப் பயறு|
B012|Kollu (horse gram), raw|kulthi, horsegram|கொள்ளு|
B021|Thuvaram paruppu (toor dal), raw|red gram dal, arhar|துவரம் பருப்பு|
C001|Agathi keerai, raw|agathi leaves|அகத்திக்கீரை|cup=30
C002|Thandu keerai (amaranth), raw|keerai, arai keerai, amaranth leaves|தண்டுக்கீரை, கீரை|cup=30
C003|Red thandu keerai (red amaranth), raw|sivappu keerai|சிவப்பு கீரை|cup=30
C005|Mulai keerai (amaranth), raw|mulakeerai, mullu keerai|முளைக்கீரை|cup=30
C007|Pasalai keerai (Malabar spinach), raw|kodi pasalai|கொடிப்பசலை|cup=30
C008|Paruppu keerai (bathua), raw|chakravarthi keerai, bathua|பருப்புக்கீரை|cup=30
C011|Vetrilai (betel leaf)|betel leaves|வெற்றிலை|leaf=3
C019|Murungai keerai (drumstick leaves), raw|moringa leaves|முருங்கைக்கீரை|cup=21
C020|Vendhaya keerai (fenugreek leaves), raw|methi leaves|வெந்தயக்கீரை|cup=25
C022|Pulicha keerai (gongura), raw|gongura, sorrel leaves|புளிச்சக்கீரை|cup=30
C029|Ponnanganni keerai, raw|ponnanganni|பொன்னாங்கண்ணிக் கீரை|cup=30
C033|Palak keerai (spinach), raw|spinach, palak|பாலக் கீரை|cup=30
D001|Vellai poosani (ash gourd), raw|ash gourd, neer poosani, winter melon|வெண்பூசணி|cup=130
D004|Pavakkai (bitter gourd), raw|bitter gourd, karela|பாகற்காய்|medium=90
D007|Suraikkai (bottle gourd), raw|bottle gourd, lauki|சுரைக்காய்|cup=115
D031|Kathirikkai (brinjal), raw|brinjal, eggplant|கத்திரிக்காய்|small=45|medium=90
D032|Avarakkai (broad beans), raw|broad beans, avarai|அவரைக்காய்|cup=100
D033|Kudaimilagai (green capsicum), raw|capsicum, bell pepper|குடைமிளகாய்|medium=100
D036|Cauliflower, raw|pookosu, gobi|காலிஃபிளவர்|cup=105
D038|Chow chow (chayote), raw|bangalore kathirikkai|சௌ சௌ|medium=200
D039|Kothavarangai (cluster beans), raw|cluster beans|கொத்தவரங்காய்|cup=100
D043|Vellarikkai (cucumber), raw|cucumber, vellari|வெள்ளரிக்காய்|medium=200|small=120|large=300|slice=7|cup=105
D046|Murungakkai (drumstick), raw|drumstick, moringa pods|முருங்கைக்காய்|piece=12|whole=75
D049|Beans (French beans), raw|french beans|பீன்ஸ்|cup=100
D051|Pala kai (raw jackfruit)|raw jackfruit|பலாக்காய்|cup=150
D052|Pala kottai (jackfruit seeds), raw|jackfruit seeds|பலாக்கொட்டை|piece=6
D054|Kovakkai (ivy gourd), raw|tindora, ivy gourd|கோவைக்காய்|cup=100
D056|Vendakkai (lady’s finger), raw|okra, bhindi, ladies finger|வெண்டைக்காய்|piece=12|cup=100
D057|Mangai (raw mango)|green mango, raw mango, maangai|மாங்காய்|medium=150|slice=15
D061|Pachai pattani (green peas), raw|green peas|பச்சைப் பட்டாணி|cup=145
D062|Vazhaipoo (banana flower), raw|banana blossom|வாழைப்பூ|cup=60
D063|Vazhakkai (raw banana)|plantain, raw banana|வாழைக்காய்|medium=150
D064|Vazhaithandu (banana stem), raw|banana stem|வாழைத்தண்டு|cup=100
D066|Parangikkai (pumpkin), raw|yellow pumpkin, manjal poosani|பரங்கிக்காய், மஞ்சள் பூசணி|cup=115
D068|Peerkangai (ridge gourd), raw|ridge gourd|பீர்க்கங்காய்|cup=100
D070|Pudalangai (snake gourd), raw|snake gourd|புடலங்காய்|cup=100
D076|Thakkali (tomato), raw|tomato, country tomato|தக்காளி|medium=80|small=50|large=120|slice=15
C015|Muttaikose (cabbage), raw|cabbage|முட்டைகோஸ்|cup=90
E001|Apple|apple pazham|ஆப்பிள்|medium=160|small=120|large=210|slice=20
E007|Avocado|butter fruit, vennai pazham|வெண்ணெய்ப் பழம்|medium=150|half=75
E010|Poovan banana|poovan pazham, small banana, vazhaipazham|பூவன் பழம்|medium=70|small=50|piece=70
E011|Red banana|sevvazhai, chevvazhai|செவ்வாழை|medium=130|small=100|piece=130
E012|Banana|vazhaipazham, robusta, pachai pazham, yellow banana, morris|வாழைப்பழம்|medium=110|small=80|large=140|piece=110
E009|Monthan banana, ripe|monthan pazham|மொந்தன் பழம்|medium=120
E016|Seetha pazham (custard apple)|sitaphal, custard apple|சீதாப்பழம்|medium=130
E019|Dates|pericham pazham, khajur|பேரீச்சம்பழம்|piece=8
E020|Fig, fresh|athi pazham, anjeer|அத்திப்பழம்|piece=45
E021|Nellikkai (amla)|gooseberry, amla|நெல்லிக்காய்|piece=30
E024|Grapes|dratchai, thiratchai|திராட்சை|cup=150|small bowl=100|piece=5
E022|Paneer grapes|panneer dratchai, black grapes|பன்னீர் திராட்சை|cup=150|piece=4
E028|Guava|koyya pazham, koiya|கொய்யாப்பழம்|medium=130|small=90|large=200
E030|Jackfruit, ripe|pala pazham, palapazham|பலாப்பழம்|piece=25|cup=150
E031|Naaval pazham (jamun)|jamun, naval pazham|நாவல் பழம்|piece=7|cup=100
E034|Sathukudi (sweet lime)|mosambi, sweet lime|சாத்துக்குடி|medium=130
E036|Mango (Banganapalli)|mambazham, maampazham, mango|மாம்பழம்|medium=200|small=130|slice=30|cup=165
E044|Kodukkapuli|manila tamarind, kodikkai|கொடுக்காப்புளி|piece=6|handful=30
E045|Mulam pazham (musk melon)|musk melon, kirni|முலாம் பழம்|cup=160|slice=100
E047|Orange (Kamala)|kamala orange, orange|ஆரஞ்சு|medium=130|small=95
E048|Nungu (ice apple)|palm fruit, ice apple, tadgola|நுங்கு|piece=35
E049|Papaya|pappali pazham|பப்பாளி|cup=145|slice=120|small bowl=100
E051|Pear|berikkai|பேரிக்காய்|medium=150
E053|Pineapple|annasi pazham|அன்னாசிப்பழம்|slice=80|cup=165
E055|Pomegranate|mathulai, maadhulam pazham, anar|மாதுளை|cup=170|small bowl=90|medium=140
E058|Raisins|ular dratchai, kismis|உலர் திராட்சை|tablespoon=9|handful=30
E060|Sapota|chikoo, sappota|சப்போட்டா|medium=90|small=60
E065|Watermelon|tharboosani, dharbusani|தர்பூசணி|slice=280|cup=150
E067|Vilam pazham (wood apple)|wood apple|விளாம்பழம்|medium=100
E068|Elandhai pazham|ber, jujube|இலந்தைப்பழம்|piece=8|handful=40
F001|Beetroot, raw|beet root|பீட்ரூட்|medium=80|cup=135
F002|Carrot, raw|gajar|கேரட்|medium=60|cup=110
F004|Seppankizhangu (colocasia), raw|arbi, taro|சேப்பங்கிழங்கு|piece=40
F006|Urulaikizhangu (potato), raw|potato, aloo|உருளைக்கிழங்கு|medium=100|small=60|large=170
F010|Mullangi (radish), raw|white radish, mooli|முள்ளங்கி|medium=80
F013|Sakkaravalli kizhangu (sweet potato), raw|sweet potato|சர்க்கரைவள்ளிக் கிழங்கு|medium=130|small=80
F015|Maravalli kizhangu (tapioca), raw|tapioca, cassava, kuchi kizhangu|மரவள்ளிக் கிழங்கு|cup=150
F017|Senai kizhangu (elephant yam), raw|elephant yam, karunai kizhangu|சேனைக்கிழங்கு|cup=135
G017|Periya vengayam (onion), raw|onion|வெங்காயம்|medium=80|small=50
G018|Chinna vengayam (small onion), raw|shallots, sambar onion|சின்ன வெங்காயம்|piece=10
G010|Karuveppilai (curry leaves)|curry leaves|கறிவேப்பிலை|
G016|Pudina (mint leaves)|mint|புதினா|
H001|Almonds|badam|பாதாம்|piece=1.2|handful=28
H005|Mundhiri (cashew nuts)|cashew|முந்திரி|piece=1.6|handful=28
H007|Thengai (coconut), fresh|coconut|தேங்காய்|tablespoon=6|piece=20|cup=80
H009|Ellu (sesame seeds, black)|gingelly seeds, sesame|எள்|tablespoon=9
H012|Verkadalai (peanuts), raw|groundnut, nilakkadalai|வேர்க்கடலை|handful=28|tablespoon=9
H018|Pista (pistachios)|pistachio|பிஸ்தா|handful=28
H021|Walnuts|akrot|அக்ரூட்|half=2|handful=28
I001|Vellam (jaggery)|jaggery, gur|வெல்லம்|teaspoon=5|tablespoon=14|piece=10
I002|Karumbu saaru (sugarcane juice)|sugarcane juice, karumbu juice|கரும்புச்சாறு|glass=250|cup=200
K002|Elaneer (tender coconut water)|ilaneer, coconut water, tender coconut|இளநீர்|glass=250|coconut=300|cup=200
L001|Buffalo milk|erumai paal|எருமைப் பால்|glass=240|cup=200|tumbler=150
L002|Cow’s milk|milk, paal, pasum paal|பால், பசும்பால்|glass=240|cup=200|tumbler=150
L003|Paneer|cottage cheese indian|பன்னீர்|piece=15|cup=130|serving=75
M004|Boiled egg|egg, muttai, avicha muttai|முட்டை, அவித்த முட்டை|whole=50|medium=50|piece=50|large=58
M005|Boiled egg white|egg white, muttai vellai karu|முட்டை வெள்ளை|piece=33
M009|Country hen egg, boiled|nattu kozhi muttai|நாட்டுக்கோழி முட்டை|piece=40
P003|Nethili (anchovy), raw|nethili meen|நெத்திலி|piece=5
P034|Kanangeluthi (mackerel), raw|ayila, bangda|கானாங்கெளுத்தி|piece=80
P057|Vaaval (white pomfret), raw|pomfret, vavval|வௌவால் மீன்|piece=100
P071|Mathi (sardine), raw|chaalai, sardine|மத்தி|piece=40
P087|Vanjaram (seer fish), raw|king fish, seer fish|வஞ்சிரம்|slice=100
S002|Catla, raw|kendai meen|கெண்டை மீன்|slice=100
S006|Rohu, raw|rohu, kannadi kendai|ரோகு|slice=100
`.trim().split('\n').map((l) => { const [code, name, also, ta, ...p] = l.split('|'); return [code, { name, also, ta, portions: p.filter(Boolean).join('|') }] })
const named = new Map(NAMED)
/** Near-duplicates of a food named above, fats without an energy value, and things nobody logs. */
const SKIP = /^(D01\d|D02\d|D030|G00[1-7]|T\d|D005|D006|D008|D009|D044|D035|D050|D048|D065|D069|D071|D072|D075|E00[2-4]|E02[3567]|E057|E066|E018|E017|C004|C006|C010|C014|F007|F008|F009|F011|F012|F014|F018|G01[123]|G019|G02\d|G03\d|H00[234]|A001|A002|B01[89]|B015|K001|O00[4567]|O01[0-3]|O01[789]|O02[02-4]|O02[89]|O03\d|O04[0-7]|O05[1-7]|M01[0-3]|M007|P092|A013x)$/
const GROUP = { A: 'grain', B: 'legume', C: 'veg', D: 'veg', E: 'fruit', F: 'veg', G: 'veg', H: 'nut', I: 'sweet', J: 'veg', K: 'drink', L: 'dairy', M: 'egg', N: 'chicken', O: 'meat', P: 'fish', Q: 'fish', R: 'fish', S: 'fish' }
const round = (v, d) => (v === null ? null : +v.toFixed(d))
const out = []
for (const r of rows) {
  const code = r[0]; if (!/^[A-S]\d{3}$/.test(code) || SKIP.test(code)) continue
  const n = (k) => { const v = r[at[k]]; return v === undefined || v === '' || Number.isNaN(+v) ? null : +v }
  const kj = n('enerc'); if (!kj) continue
  const animal = /^[L-S]/.test(code), fibre = n('fibtg'), carbs = n('choavldf'), retinol = n('retol')
  // By-difference carbohydrate can print 0 where the free sugars show there is some (lemon juice).
  const carb = Math.max((carbs ?? 0) + (fibre ?? 0), n('fsugar') ?? 0)
  const vitA = animal && !retinol ? null : ((retinol ?? 0) + (n('cartbeq') ?? n('cartb') ?? 0) / 12) * 1e6
  const v = [round(kj / 4.184, 0), round(n('protcnt'), 2), round(carb, 2), round(n('fatce'), 2), round(fibre, 1), round(n('fsugar'), 2), round((n('na') ?? NaN) * 1e3 || null, 0), round(n('fasat'), 2), round(n('ca') * 1e3, 0), round(n('fe') * 1e3, 2), round(n('k') * 1e3, 0), round(vitA, 0), round(n('vitc') * 1e3, 1), animal || code[0] === 'J' ? null : 0, round(n('folsum') * 1e6, 0)]
  const own = named.get(code), group = code === 'I002' ? 'juice' : /^L00[12]$/.test(code) ? 'milk' : GROUP[code[0]]
  const tam = /Tam\.\s*([^;]+)/.exec(r[at.lang])?.[1]?.replace(/[ .]+$/, '')
  const name = own?.name ?? `${r[1].replace(/^Quial/, 'Quail')}${/^[M]/.test(code) || /raw|boiled|dried|dry/i.test(r[1]) || /^[EHIKL]/.test(code) ? '' : ', raw'}`
  const portions = own?.portions ?? ''
  out.push([code, name, own?.also ?? (tam && tam !== '-' ? tam : ''), group, v, portions, portions ? +portions.split('|')[0].split('=')[1] : 100, own?.ta ?? ''])
}
const missing = [...named.keys()].filter((c) => !out.some((o) => o[0] === c)); if (missing.length) throw new Error(`Not built: ${missing}`)
writeFileSync('src/nutrition/data/indian.json', `[\n${out.map((x) => JSON.stringify(x)).join(',\n')}\n]\n`)
console.log(out.length, 'Indian foods')
