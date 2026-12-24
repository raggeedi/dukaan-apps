import type { Text } from '../i18n/i18n';
import { SO } from '../i18n/so';

// Ready-made product pictures for shops: small square JPEGs (160 or 240
// pixels, about 5 to 10 KB). They are cut from pictures Hamza gave for the
// app, with the brand names on the packets made plain ("COLA", "SOAP"). They
// are part of the app, so they also show with no internet.
const urls = import.meta.glob<string>('../assets/shop/*.jpg', { eager: true, query: '?url', import: 'default' });

// words: other names people type for it (English, Somali, well-known brands),
// so the app finds the picture from a product's name. The label is always one,
// in both languages.
export type ShopPhoto = { id: string; label: Text; url: string; words: string[] };
const photo = (id: string, label: Text, words = ''): ShopPhoto => ({
  id,
  label,
  url: urls[`../assets/shop/${id}.jpg`],
  words: [...new Set([label, SO[label], ...words.split('|')].map(plainWords).filter(Boolean))],
});

// "Shaah  (Lipton)" → "shaah lipton": small letters, words with one space between.
function plainWords(s: string) {
  return s.toLowerCase().normalize('NFD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export const SHOP_PHOTOS: { title: Text; photos: ShopPhoto[] }[] = [
  {
    title: 'Food',
    photos: [
      photo('rice', 'Rice', 'basmati'),
      photo('flour', 'Flour', 'daqiiq|bur qamadi|maize flour|wheat flour'),
      photo('sugar', 'Sugar'),
      photo('salt', 'Salt', 'milix|iodized salt'),
      photo('oil', 'Cooking oil', 'oil|saliid cunto|sunlite|vegetable oil|sunflower oil'),
      photo('ghee', 'Ghee'),
      photo('bread', 'Bread', 'roti'),
      photo('buns', 'Buns'),
      photo('macaroni', 'Macaroni', 'penne'),
      photo('spaghetti', 'Spaghetti', 'pasta'),
      photo('noodles', 'Noodles', 'indomie|noodle|maggi'),
      photo('oats', 'Oats', 'quaker|oat'),
      photo('maize', 'Maize', 'corn'),
      photo('wheat', 'Wheat'),
      photo('beans', 'Beans'),
      photo('lentils', 'Lentils', 'misir'),
      photo('green-peas', 'Green peas', 'peas'),
      photo('chickpeas', 'Chickpeas'),
      photo('tinned-beans', 'Tinned beans', 'baked beans|canned beans'),
      photo('tuna', 'Tuna'),
      photo('sardines', 'Sardines'),
      photo('tomato-paste', 'Tomato paste', 'tomato puree|yaanyo shiidan|maraq yaanyo'),
      photo('ketchup', 'Ketchup', 'tomato sauce'),
      photo('mayonnaise', 'Mayonnaise', 'mayo'),
      photo('chilli-sauce', 'Chilli sauce', 'chili sauce|hot sauce|basbaas dareere'),
      photo('margarine', 'Margarine', 'blue band'),
      photo('corn-flakes', 'Corn flakes', 'cornflakes|cereal|weetabix'),
      photo('honey', 'Honey'),
      photo('jam', 'Jam', 'marmalade'),
      photo('chocolate-spread', 'Chocolate spread', 'nutella'),
      photo('meat', 'Meat', 'beef|hilib lo'),
      photo('chicken', 'Chicken'),
      photo('cake', 'Cake', 'keeg'),
    ],
  },
  {
    title: 'Meat & fish',
    photos: [
      photo('beef-bone', 'Beef with bone', 'beef ribs'),
      photo('beef-boneless', 'Beef without bone', 'boneless beef|beef boneless|beef steak'),
      photo('beef-mince', 'Beef mince', 'minced beef|minced meat|mince'),
      photo('beef-liver', 'Beef liver', 'cow liver'),
      photo('beef-kidney', 'Beef kidney', 'cow kidney|beef kidneys'),
      photo('goat-bone', 'Goat with bone', 'mutton with bone|goat meat with bone|hilib ari laf leh'),
      photo('goat-boneless', 'Goat without bone', 'mutton|mutton without bone|goat meat|boneless goat|goat boneless|hilib adhi|hilib ari|hilib ari laf la'),
      photo('goat-mince', 'Goat mince', 'mutton mince|minced goat|hilib ari shiidan'),
      photo('goat-liver', 'Goat liver', 'mutton liver|beer ari'),
      photo('goat-kidney', 'Goat kidney', 'mutton kidney|goat kidneys|kelyo ari'),
      photo('goat-tripe', 'Goat tripe', 'tripe|shucuur'),
      photo('goat-stomach', 'Goat stomach'),
      photo('goat-head', 'Goat head', 'mutton head|madax ari'),
      photo('goat-brain', 'Goat brain', 'mutton brain|maskax ari'),
      photo('camel-bone', 'Camel with bone', 'camel meat with bone'),
      photo('camel-boneless', 'Camel without bone', 'camel meat|hilib geel|boneless camel|camel boneless'),
      photo('camel-mince', 'Camel mince', 'minced camel'),
      photo('camel-liver', 'Camel liver'),
      photo('whole-chicken', 'Whole chicken', 'chicken whole'),
      photo('chicken-bone', 'Chicken with bone', 'chicken pieces'),
      photo('chicken-boneless', 'Chicken without bone', 'boneless chicken|chicken boneless'),
      photo('chicken-wings', 'Chicken wings', 'chicken wing'),
      photo('chicken-thighs', 'Chicken thighs', 'chicken thigh|chicken legs|chicken leg'),
      photo('chicken-breast', 'Chicken breast'),
      photo('chicken-gizzards', 'Chicken gizzards', 'chicken gizzard|gizzards'),
      photo('fish', 'Fish', 'malaay'),
      photo('duck-meat', 'Duck meat'),
      photo('turkey-meat', 'Turkey meat'),
    ],
  },
  {
    title: 'Spices & nuts',
    photos: [
      photo('black-pepper', 'Black pepper', 'pepper powder'),
      photo('chilli-powder', 'Chilli powder', 'chili powder|red pepper|basbaas'),
      photo('turmeric', 'Turmeric', 'hurud'),
      photo('curry-powder', 'Curry powder', 'curry|spices|spice'),
      photo('peanuts', 'Peanuts', 'lows|groundnuts'),
      photo('almonds', 'Almonds', 'almond'),
      photo('cashews', 'Cashews', 'cashew'),
      photo('raisins', 'Raisins'),
      photo('dates', 'Dates'),
      photo('frankincense', 'Frankincense', 'beeyo|foox|incense|luubaan'),
    ],
  },
  {
    title: 'Snacks & sweets',
    photos: [
      photo('biscuits', 'Biscuits', 'biscuit|buskud|cookies|digestive|oreo|marie'),
      photo('crisps', 'Crisps', 'lays|doritos|cheetos|pringles|chips'),
      photo('sweets', 'Sweets', 'candy|candies|toffee|toffees'),
      photo('chocolate', 'Chocolate', 'kitkat|snickers|twix|mars|galaxy|shokolaato'),
      photo('chewing-gum', 'Chewing gum', 'gum|orbit'),
      photo('donut', 'Donut', 'doughnut'),
      photo('ice-cream', 'Ice cream'),
    ],
  },
  {
    title: 'Fruit & vegetables',
    photos: [
      photo('tomato', 'Tomatoes', 'tomato'),
      photo('onion', 'Onions', 'onion'),
      photo('potato', 'Potatoes', 'potato|bataati'),
      photo('carrot', 'Carrots', 'carrot'),
      photo('pepper', 'Peppers', 'green pepper'),
      photo('cabbage', 'Cabbage'),
      photo('banana', 'Banana', 'bananas'),
      photo('orange', 'Oranges', 'orange'),
      photo('apple', 'Apples', 'apple'),
      photo('mango', 'Mango', 'mangoes'),
    ],
  },
  {
    title: 'Drinks',
    photos: [
      photo('water', 'Water', 'dasani|aquafina'),
      photo('soda', 'Soda', 'coca cola|cocacola|coke|cola|fanta|sprite|pepsi|mirinda|7up|soft drink|kooka kola'),
      photo('juice', 'Juice', 'cabitaan|sunquick|rani|tropicana|mango juice|orange juice|apple juice|cabitaan cambe'),
      photo('energy-drink', 'Energy drink', 'red bull|redbull|monster|energy'),
      photo('milk', 'Milk'),
      photo('cow-milk', 'Cow milk', 'cows milk|fresh milk'),
      photo('camel-milk', 'Camel milk'),
      photo('condensed-milk', 'Condensed milk', 'sweetened condensed milk|caano macaan'),
      photo('yoghurt', 'Yoghurt', 'yogurt'),
      photo('cheese', 'Cheese', 'jibin'),
      photo('butter', 'Butter', 'burcad'),
      photo('tea', 'Tea', 'lipton|chai|tea leaves|caleen shaah|caleen'),
      photo('coffee', 'Coffee', 'nescafe|bun'),
    ],
  },
  {
    title: 'Home & cleaning',
    photos: [
      photo('washing-powder', 'Washing powder', 'omo|ariel|persil|surf|detergent|soap powder|toss'),
      photo('soap-bar', 'Soap', 'soap bar|bar soap|lux|lifebuoy'),
      photo('dish-soap', 'Dish soap', 'washing up liquid|dishwashing liquid'),
      photo('bleach', 'Bleach', 'kaloriin|clorox'),
      photo('fabric-softener', 'Fabric softener', 'softener|comfort|downy'),
      photo('cleaner', 'Cleaning spray', 'cleaner|dettol|harpic'),
      photo('sponge', 'Sponge'),
      photo('tissue', 'Tissue', 'toilet paper|tissues|kleenex|tishu'),
      photo('buckets', 'Buckets', 'bucket|baaldi'),
      photo('basin', 'Basin'),
      photo('jerrycan', 'Jerrycan', 'jerry can|jirikaan|jarikaan'),
      photo('laundry-basket', 'Laundry basket', 'basket'),
      photo('storage-box', 'Storage box'),
      photo('dustbin', 'Dustbin', 'bin|trash can'),
      photo('bin-bags', 'Bin bags', 'garbage bag|garbage bags|bin liner|trash bags'),
      photo('matches', 'Matches', 'matchbox|match box|tarraq'),
      photo('lighters', 'Lighters', 'lighter|qiiqshid'),
      photo('candles', 'Candles', 'candle'),
      photo('umbrella', 'Umbrella', 'dalad'),
      photo('padlock', 'Padlock', 'lock'),
    ],
  },
  {
    title: 'Kitchen',
    photos: [
      photo('pot', 'Cooking pot', 'pot|dheri'),
      photo('pressure-cooker', 'Pressure cooker'),
      photo('frying-pan', 'Frying pan', 'pan'),
      photo('kettle', 'Kettle', 'kirli'),
      photo('flask', 'Flask', 'thermos|tarmuus'),
      photo('plates', 'Plates', 'plate|saxan'),
      photo('bowls', 'Bowls', 'bowl|baaquli'),
      photo('tubs', 'Food boxes', 'food box'),
      photo('mug', 'Cup', 'cups|mug|mugs|tea cup|coffee cup|glass'),
      photo('electric-kettle', 'Electric kettle'),
      photo('blender', 'Blender'),
      photo('microwave', 'Microwave'),
      photo('fridge', 'Fridge', 'refrigerator|firinji|freezer'),
      photo('washing-machine', 'Washing machine'),
    ],
  },
  {
    title: 'Furniture & fabric',
    photos: [
      photo('chair', 'Chair', 'chairs'),
      photo('table', 'Table'),
      photo('sofa', 'Sofa', 'sofas|kuraas'),
      photo('cupboard', 'Cupboard', 'cabinet|wardrobe|kabadh'),
      photo('carpet', 'Carpet', 'carpets|rug|kaarbad'),
      photo('curtains', 'Curtains', 'curtain|daahyo'),
      photo('pillow', 'Pillow', 'pillows|barkimo|cushion'),
      photo('bed-sheets', 'Bed sheets', 'bed sheet|sheets|go sariir'),
      photo('blankets', 'Blankets', 'blanket|bustayaal'),
      photo('towels', 'Towels', 'towel|tuwaal|shukumaan'),
      photo('fabric', 'Fabric', 'cloth|dirac|textile'),
      photo('fan', 'Fan', 'marwaxad'),
      photo('mirror', 'Mirror'),
    ],
  },
  {
    title: 'Beauty & body',
    photos: [
      photo('shampoo', 'Shampoo', 'sunsilk|pantene'),
      photo('lotion', 'Body lotion', 'lotion|nivea|loosh'),
      photo('face-cream', 'Face cream', 'cream|kareem|fair lovely'),
      photo('petroleum-jelly', 'Petroleum jelly', 'vaseline|baasaliin'),
      photo('toothpaste', 'Toothpaste', 'colgate|signal|sensodyne|daawo ilko'),
      photo('toothbrush', 'Toothbrush', 'buraash ilko'),
      photo('deodorant', 'Deodorant', 'body spray|rexona|roll on'),
      photo('perfume', 'Perfume', 'barafuun|catar|attar'),
      photo('hair-oil', 'Hair oil', 'saliid timo|dabur amla'),
      photo('hair-gel', 'Hair gel', 'gel'),
      photo('hair-clips', 'Hair clips', 'hair clip'),
      photo('hair-dryer', 'Hair dryer'),
      photo('lipstick', 'Lipstick'),
      photo('face-powder', 'Face powder'),
      photo('nail-polish', 'Nail polish', 'cidiyo rinji'),
      photo('nail-clipper', 'Nail clipper', 'ciddiyo jar'),
      photo('makeup-brushes', 'Makeup brushes', 'makeup|makeup brush'),
      photo('razor', 'Razor', 'razors|gillette'),
      photo('trimmer', 'Trimmer', 'shaver|clippers'),
      photo('pads', 'Pads', 'sanitary pads|always|kotex'),
      photo('nappies', 'Nappies', 'diapers|diaper|pampers|huggies|xafaayado'),
      photo('wet-wipes', 'Wet wipes', 'wipes|baby wipes'),
      photo('baby-lotion', 'Baby lotion', 'baby oil|johnsons baby'),
      photo('baby-milk', 'Baby milk', 'infant formula'),
    ],
  },
  {
    title: 'Health',
    photos: [
      photo('tablets', 'Tablets', 'panadol|paracetamol|medicine|daawo|aspirin|kaniini'),
      photo('cough-syrup', 'Cough syrup', 'syrup|sharoobo'),
      photo('vitamins', 'Vitamins', 'vitamin'),
      photo('first-aid', 'First aid', 'bandage|faashad'),
      photo('sanitiser', 'Hand sanitiser', 'sanitizer|hand sanitizer'),
      photo('mask', 'Face mask', 'mask'),
    ],
  },
  {
    title: 'Clothes & shoes',
    photos: [
      photo('shirt', 'T-shirt', 'tshirt|polo|garan'),
      photo('shirts', 'Shirts', 'shirt|shaadh|shaati'),
      photo('jeans', 'Jeans', 'trousers|surwaal|trouser'),
      photo('shoes', 'Shoes', 'shoe|sneakers|kab'),
      photo('sandals', 'Sandals', 'dacas|slippers|kabo dabacsan'),
      photo('handbag', 'Handbag', 'bag|boorsooyin|shandad'),
      photo('gloves', 'Gloves', 'glove|gacmo gashi'),
      photo('smart-watch', 'Smart watch', 'watch|smartwatch'),
    ],
  },
  {
    title: 'School & office',
    photos: [
      photo('notebook', 'Notebook', 'book|books|exercise book|buugaag|kitaab'),
      photo('pens', 'Pens', 'pen|biro|qalin'),
      photo('pencils', 'Pencils', 'pencil|laabis'),
      photo('school-bag', 'School bag', 'backpack'),
      photo('calculator', 'Calculator', 'xisaabiye'),
      photo('paper', 'Paper', 'a4 paper|copy paper|waraaqo'),
      photo('files', 'Files', 'folder|folders'),
      photo('stapler', 'Stapler'),
    ],
  },
  {
    title: 'Phone & electric',
    photos: [
      photo('phone', 'Phone', 'phones|smartphone|iphone|samsung|tecno|infinix|redmi|mobile'),
      photo('charger', 'Charger', 'phone charger|jaajar|shaarjar'),
      photo('cable', 'Cable', 'usb cable|data cable|fiilo'),
      photo('car-charger', 'Car charger'),
      photo('power-bank', 'Power bank', 'powerbank'),
      photo('earbuds', 'Earphones', 'earbuds|airpods'),
      photo('headphones', 'Headphones', 'headphone'),
      photo('phone-case', 'Phone case', 'phone cover|cover|case'),
      photo('speaker', 'Speaker', 'speakers|bluetooth speaker|samaacad weyn'),
      photo('tv', 'TV', 'television|tiifii'),
      photo('laptop', 'Laptop', 'computer|kombiyuutar'),
      photo('tablet', 'Tablet', 'ipad'),
      photo('camera', 'Camera', 'kamarad'),
      photo('printer', 'Printer'),
      photo('keyboard', 'Keyboard'),
      photo('mouse', 'Mouse', 'computer mouse'),
      photo('usb-drive', 'USB drive', 'flash disk|flash drive|usb|memory card'),
      photo('router', 'Router', 'wifi|modem'),
      photo('batteries', 'Batteries', 'battery|batari|beytari'),
      photo('light-bulb', 'Light bulb', 'bulb|led bulb|nal|laambad'),
      photo('light-switch', 'Light switch', 'switch'),
      photo('socket', 'Socket', 'plug socket'),
      photo('extension-cable', 'Extension cable', 'extension'),
      photo('solar-panel', 'Solar panel', 'solar|soolar'),
      photo('solar-light', 'Solar light', 'solar lamp'),
      photo('lantern', 'Lantern'),
      photo('cctv', 'Security camera', 'cctv'),
    ],
  },
  {
    title: 'Hardware',
    photos: [
      photo('hammer', 'Hammer'),
      photo('screwdriver', 'Screwdriver', 'screwdrivers'),
      photo('pliers', 'Pliers'),
      photo('drill', 'Drill'),
      photo('tape-measure', 'Tape measure', 'measuring tape'),
      photo('nails', 'Nails', 'nail|musmaar'),
      photo('paint', 'Paint', 'ranji'),
      photo('cement', 'Cement', 'sibidh|sibir'),
      photo('bricks', 'Bricks', 'blocks|block|brick|buluketi'),
      photo('toolbox', 'Toolbox', 'tool box'),
      photo('wheelbarrow', 'Wheelbarrow'),
      photo('hose', 'Hose', 'pipe|tuubo'),
    ],
  },
  {
    title: 'Other',
    photos: [
      photo('teddy', 'Toys', 'toy|teddy|doll'),
      photo('gift', 'Gift', 'gifts'),
    ],
  },
];

const urlOf = new Map(SHOP_PHOTOS.flatMap((g) => g.photos).map((p) => [p.id, p.url]));

// Words that make the name mean something else: a water tank is not water,
// a rice cooker is not rice.
const OTHER_THINGS = ['tank', 'pump', 'filter', 'cooker', 'holder', 'stand', 'opener', 'strainer', 'machine', 'motor', 'engine', 'egg', 'eggs', 'ukun', 'airtime'];

// Companies that make many things. What the thing is comes first: "Samsung TV"
// is a TV and "Dettol soap" is soap. Only "Samsung A15" alone is a phone.
const COMPANIES = new Set('samsung|tecno|infinix|redmi|apple|dettol|colgate|signal|nivea|vaseline|lipton|galaxy|always'.split('|'));

const has = (name: string, words: string) => ` ${name} `.includes(` ${words} `) || ` ${name} `.includes(` ${words}s `);

const found = new Map<string, ShopPhoto | null>();

// The ready-made picture that fits a product's name, or null. The longest
// words win: "Baby lotion" is baby lotion and not body lotion, "Hair oil" is
// not cooking oil.
export function photoForName(name: string | null | undefined): ShopPhoto | null {
  const plain = plainWords(name ?? '');
  if (!plain) return null;
  const known = found.get(plain);
  if (known !== undefined) return known;
  let best: ShopPhoto | null = null;
  let bestWords = '';
  let bestScore = 0;
  for (const p of SHOP_PHOTOS.flatMap((g) => g.photos)) {
    for (const w of p.words) {
      const score = COMPANIES.has(w) ? w.length / 100 : w.length;
      if (score > bestScore && has(plain, w)) {
        best = p;
        bestWords = w;
        bestScore = score;
      }
    }
  }
  if (OTHER_THINGS.some((w) => has(plain, w) && !has(bestWords, w))) best = null;
  if (found.size > 5000) found.clear(); // typing in the form adds a name per letter
  found.set(plain, best);
  return best;
}

// Is there a word in this text that is a thing with a picture ("Orange")?
export const hasPhotoWord = (text: string) => photoForName(text) !== null;

// Pictures for the search box in the picture list.
export function searchPhotos(text: string): ShopPhoto[] {
  const wanted = plainWords(text);
  return SHOP_PHOTOS.flatMap((g) => g.photos).filter((p) => p.words.some((w) => w.includes(wanted)));
}

// A product with no photo of its own and no emoji chosen (it still has the
// 📦 every new product starts with) shows the picture that fits its name.
// A product saved with another emoji shows the new picture of the same thing.
// The saved product is not changed. Some emojis stand for several things (🍚
// is rice or sugar), so those need a word in the name too; a product that
// fits nothing here keeps its emoji. The first rule that fits wins.
export const NO_PICTURE = '📦';
const RULES: { emojis: string; words?: RegExp; id: string | null }[] = [
  { emojis: '🥛', words: /yog|caano fadhi/i, id: 'yoghurt' },
  { emojis: '🥛', id: 'milk' },
  { emojis: '💧', id: 'water' },
  { emojis: '🥤🧋', words: /juice|cabb?itaan|casiir|water|biyo/i, id: null },
  { emojis: '🥤', id: 'soda' },
  { emojis: '☕🍵', words: /coffee|qaxw|kahawa/i, id: 'coffee' },
  { emojis: '☕🍵', words: /\btea\b|shaah|chai/i, id: 'tea' },
  { emojis: '🍚🌾', words: /\brice|bariis|basmati/i, id: 'rice' },
  { emojis: '🍚', words: /sugar|sonkor/i, id: 'sugar' },
  { emojis: '🍚🌾🌽', words: /flour|\bbur\b|daqiiq/i, id: 'flour' },
  { emojis: '🛢️', words: /motor|engine|brake|matoor|gaari/i, id: null },
  { emojis: '🛢️🫙', words: /\boil\b|saliid/i, id: 'oil' },
  { emojis: '🫘', words: /lentil|cadas|misir/i, id: 'lentils' },
  { emojis: '🫘', words: /peas/i, id: 'green-peas' },
  { emojis: '🫘', words: /coffee|qaxw|\bbun\b/i, id: null },
  { emojis: '🫘', id: 'beans' },
  { emojis: '🥫', words: /tuna/i, id: 'tuna' },
  { emojis: '🥫', words: /bean|digir/i, id: 'tinned-beans' },
  { emojis: '🍞', id: 'bread' },
  { emojis: '🍅', words: /paste|sauce|ketchup|yaanyo qas/i, id: null },
  { emojis: '🍅', id: 'tomato' },
  { emojis: '🧅', id: 'onion' },
  { emojis: '🥕', id: 'carrot' },
  { emojis: '🍌', id: 'banana' },
  { emojis: '🍎', id: 'apple' },
  { emojis: '🍊', id: 'orange' },
  { emojis: '🧴🧼🧺', words: /\bomo\b|\bariel\b|detergent|washing|soap powder|saabuun bud/i, id: 'washing-powder' },
  { emojis: '🧼', words: /dish|weel/i, id: 'dish-soap' },
  { emojis: '🧼', words: /\bsoap|saabuun/i, id: 'soap-bar' },
  { emojis: '🧴', words: /shampoo|shaambo/i, id: 'shampoo' },
  { emojis: '🧴', words: /baby|ilmo|carruur/i, id: 'baby-lotion' },
  { emojis: '🧴', words: /lotion|loosh|lawshan/i, id: 'lotion' },
  { emojis: '🧴', words: /perfume|cadar|barafuun/i, id: 'perfume' },
  { emojis: '🪣', id: 'buckets' },
  { emojis: '🧻', id: 'tissue' },
  { emojis: '👕', id: 'shirt' },
  { emojis: '👟', words: /sandal|dacas|kabo dabac/i, id: 'sandals' },
  { emojis: '👟', id: 'shoes' },
  { emojis: '📱', id: 'phone' },
  { emojis: '🔌', words: /charg|jaarj|shaarj|jarj/i, id: 'charger' },
  { emojis: '🔋', words: /power ?bank/i, id: 'power-bank' },
  { emojis: '🔋', id: 'batteries' },
  { emojis: '✏️', words: /book|buug/i, id: 'notebook' },
  { emojis: '✏️', words: /\bpens?\b|\bbiro|qalin/i, id: 'pens' },
  { emojis: '🔨', id: 'hammer' },
  { emojis: '🪛', id: 'screwdriver' },
  { emojis: '🎁', id: 'gift' },
  { emojis: '🧃', id: 'juice' },
  { emojis: '🥔', id: 'potato' },
  { emojis: '🥜', id: 'peanuts' },
  { emojis: '🧂', id: 'salt' },
  { emojis: '🍯', id: 'honey' },
  { emojis: '🍬', words: /gum|xanjo/i, id: 'chewing-gum' },
  { emojis: '🍬', id: 'sweets' },
  { emojis: '🍪', id: 'biscuits' },
  { emojis: '🍝', words: /maca?roni|makaroni/i, id: 'macaroni' },
  { emojis: '🍝', words: /spaghetti|baasto|pasta/i, id: 'spaghetti' },
  { emojis: '🔥', words: /match|kabriid|tarraq/i, id: 'matches' },
  { emojis: '🕯️', id: 'candles' },
  { emojis: '💡', id: 'light-bulb' },
  { emojis: '💊', id: 'tablets' },
  { emojis: '🪑', id: 'chair' },
];

// The ready-made picture (its web address) for a product that has no photo
// of its own, or null when there is none for it.
export function shopPhotoFor(emoji: string | null | undefined, name: string | null | undefined): string | null {
  if (!emoji || emoji === NO_PICTURE) return photoForName(name)?.url ?? null;
  const rule = RULES.find((r) => r.emojis.includes(emoji) && (!r.words || r.words.test(name ?? '')));
  return (rule?.id && urlOf.get(rule.id)) || null;
}

// True for an emoji that shows as a ready-made picture whatever the name is,
// so there is no use offering it in the picture list.
export const isAlwaysPhoto = (emoji: string) => shopPhotoFor(emoji, '') !== null;
