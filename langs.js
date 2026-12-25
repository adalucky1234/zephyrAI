// English + 185+ world languages supported by Google Translate for bilingual transcripts
export const LANG_STORAGE = "zephyr_transcript_lang";

export const POPULAR_CODES = new Set([
  "en", "zh-CN", "zh-TW", "es", "fr", "de", "ja", "ko", "pt", "ru",
  "ar", "hi", "vi", "id", "it", "tr", "nl", "pl", "th", "uk",
]);

export const LANGS = [
  ["en", "English"],
  // Popular world languages
  ["zh-CN", "English + 中文 (简体) · Chinese Simplified"],
  ["zh-TW", "English + 中文 (繁體) · Chinese Traditional"],
  ["es", "English + Español · Spanish"],
  ["fr", "English + Français · French"],
  ["de", "English + Deutsch · German"],
  ["ja", "English + 日本語 · Japanese"],
  ["ko", "English + 한국어 · Korean"],
  ["pt", "English + Português · Portuguese"],
  ["ru", "English + Русский · Russian"],
  ["ar", "English + العربية · Arabic"],
  ["hi", "English + हिन्दी · Hindi"],
  ["vi", "English + Tiếng Việt · Vietnamese"],
  ["id", "English + Bahasa Indonesia · Indonesian"],
  ["it", "English + Italiano · Italian"],
  ["tr", "English + Türkçe · Turkish"],
  ["nl", "English + Nederlands · Dutch"],
  ["pl", "English + Polski · Polish"],
  ["th", "English + ไทย · Thai"],
  ["uk", "English + Українська · Ukrainian"],
  // All other world languages (A-Z)
  ["ab", "English + Аԥсуа · Abkhaz"],
  ["ace", "English + Acèh · Acehnese"],
  ["ach", "English + Acholi"],
  ["aa", "English + Qafar · Afar"],
  ["af", "English + Afrikaans"],
  ["sq", "English + Shqip · Albanian"],
  ["alz", "English + Alur"],
  ["am", "English + አማርኛ · Amharic"],
  ["hy", "English + Հայերեն · Armenian"],
  ["as", "English + অসমীয়া · Assamese"],
  ["av", "English + Авар · Avar"],
  ["awa", "English + अवधी · Awadhi"],
  ["ay", "English + Aymara"],
  ["az", "English + Azərbaycanca · Azerbaijani"],
  ["ban", "English + Basa Bali · Balinese"],
  ["bal", "English + بلوچی · Baluchi"],
  ["bm", "English + Bamanankan · Bambara"],
  ["bci", "English + Baoulé"],
  ["ba", "English + Башҡортса · Bashkir"],
  ["eu", "English + Euskara · Basque"],
  ["btx", "English + Batak Karo"],
  ["bts", "English + Batak Simalungun"],
  ["bbc", "English + Batak Toba"],
  ["be", "English + Беларуская · Belarusian"],
  ["bem", "English + Bemba"],
  ["bn", "English + বাংলা · Bengali"],
  ["bew", "English + Betawi"],
  ["bho", "English + भोजपुरी · Bhojpuri"],
  ["bik", "English + Bikol"],
  ["bs", "English + Bosanski · Bosnian"],
  ["br", "English + Brezhoneg · Breton"],
  ["bg", "English + Български · Bulgarian"],
  ["bua", "English + Буряад · Buryat"],
  ["yue", "English + 粵語 · Cantonese"],
  ["ca", "English + Català · Catalan"],
  ["ceb", "English + Cebuano"],
  ["ch", "English + Chamoru · Chamorro"],
  ["ce", "English + Нохчийн · Chechen"],
  ["ny", "English + Chichewa"],
  ["chk", "English + Chuukese"],
  ["cv", "English + Чӑвашла · Chuvash"],
  ["co", "English + Corsu · Corsican"],
  ["crh", "English + Qırımtatarca · Crimean Tatar"],
  ["hr", "English + Hrvatski · Croatian"],
  ["cs", "English + Čeština · Czech"],
  ["da", "English + Dansk · Danish"],
  ["fa-AF", "English + دری · Dari"],
  ["dv", "English + ދިވެހި · Dhivehi"],
  ["din", "English + Dinka"],
  ["doi", "English + डोगरी · Dogri"],
  ["dov", "English + Dombe"],
  ["dyu", "English + Dyula"],
  ["dz", "English + རྫོང་ཁ · Dzongkha"],
  ["eo", "English + Esperanto"],
  ["et", "English + Eesti · Estonian"],
  ["ee", "English + Eʋegbe · Ewe"],
  ["fo", "English + Føroyskt · Faroese"],
  ["fj", "English + Vakaviti · Fijian"],
  ["tl", "English + Filipino · Tagalog"],
  ["fi", "English + Suomi · Finnish"],
  ["fon", "English + Fon"],
  ["fy", "English + Frysk · Frisian"],
  ["fur", "English + Furlan · Friulian"],
  ["ff", "English + Fulfulde · Fulani"],
  ["gaa", "English + Ga"],
  ["gl", "English + Galego · Galician"],
  ["ka", "English + ქართული · Georgian"],
  ["el", "English + Ελληνικά · Greek"],
  ["gn", "English + Guarani"],
  ["gu", "English + ગુજરાતી · Gujarati"],
  ["ht", "English + Kreyòl Ayisyen · Haitian Creole"],
  ["cnh", "English + Hakha Chin"],
  ["ha", "English + Hausa"],
  ["haw", "English + ʻŌlelo Hawaiʻi · Hawaiian"],
  ["iw", "English + עברית · Hebrew"],
  ["hil", "English + Hiligaynon"],
  ["hmn", "English + Hmong"],
  ["hu", "English + Magyar · Hungarian"],
  ["hrx", "English + Hunsrik"],
  ["iba", "English + Iban"],
  ["is", "English + Íslenska · Icelandic"],
  ["ig", "English + Igbo"],
  ["ilo", "English + Ilocano"],
  ["iu", "English + ᐃᓄᒃᑎᑐᑦ · Inuktitut"],
  ["ga", "English + Gaeilge · Irish"],
  ["jam", "English + Jamaican Patois"],
  ["jw", "English + Basa Jawa · Javanese"],
  ["kac", "English + Jingpo"],
  ["kl", "English + Kalaallisut · Greenlandic"],
  ["kn", "English + ಕನ್ನಡ · Kannada"],
  ["kr", "English + Kanuri"],
  ["pam", "English + Kapampangan"],
  ["kk", "English + Қазақша · Kazakh"],
  ["kha", "English + Khasi"],
  ["km", "English + ខ្មែរ · Khmer"],
  ["cgg", "English + Kiga"],
  ["kg", "English + Kikongo"],
  ["rw", "English + Kinyarwanda"],
  ["ktu", "English + Kituba"],
  ["trp", "English + Kokborok"],
  ["kv", "English + Коми · Komi"],
  ["gom", "English + कोंकणी · Konkani"],
  ["kri", "English + Krio"],
  ["ku", "English + Kurdî · Kurdish (Kurmanji)"],
  ["ckb", "English + کوردی · Kurdish (Sorani)"],
  ["ky", "English + Кыргызча · Kyrgyz"],
  ["lo", "English + ລາວ · Lao"],
  ["ltg", "English + Latgaļu · Latgalian"],
  ["la", "English + Latina · Latin"],
  ["lv", "English + Latviešu · Latvian"],
  ["lij", "English + Ligure · Ligurian"],
  ["li", "English + Limburgs · Limburgish"],
  ["ln", "English + Lingála · Lingala"],
  ["lt", "English + Lietuvių · Lithuanian"],
  ["lmo", "English + Lombard"],
  ["lg", "English + Luganda"],
  ["luo", "English + Luo"],
  ["lb", "English + Lëtzebuergesch · Luxembourgish"],
  ["mk", "English + Македонски · Macedonian"],
  ["mad", "English + Madurese"],
  ["mai", "English + मैथिली · Maithili"],
  ["mak", "English + Makassarese"],
  ["mg", "English + Malagasy"],
  ["ms", "English + Bahasa Melayu · Malay"],
  ["ml", "English + മലയാളം · Malayalam"],
  ["mt", "English + Malti · Maltese"],
  ["mam", "English + Mam"],
  ["gv", "English + Gaelg · Manx"],
  ["mi", "English + Māori"],
  ["mr", "English + मराठी · Marathi"],
  ["mh", "English + Marshallese"],
  ["mwr", "English + Marwadi"],
  ["mfe", "English + Mauritian Creole"],
  ["chm", "English + Марий · Meadow Mari"],
  ["mni-Mtei", "English + ꯃꯩꯇꯩꯂꯣꯟ · Meiteilon (Manipuri)"],
  ["min", "English + Minang"],
  ["lus", "English + Mizo"],
  ["mn", "English + Монгол · Mongolian"],
  ["my", "English + မြန်မာ · Myanmar (Burmese)"],
  ["nhe", "English + Nahuatl"],
  ["ndc-ZW", "English + Ndau"],
  ["nr", "English + Ndebele (South)"],
  ["new", "English + नेपाल भाषा · Nepalbhasa (Newari)"],
  ["ne", "English + नेपाली · Nepali"],
  ["bm-Nkoo", "English + ߒߞߏ · NKo"],
  ["no", "English + Norsk · Norwegian"],
  ["nus", "English + Nuer"],
  ["oc", "English + Occitan"],
  ["or", "English + ଓଡ଼ିଆ · Odia (Oriya)"],
  ["om", "English + Oromoo · Oromo"],
  ["os", "English + Ирон · Ossetian"],
  ["pag", "English + Pangasinan"],
  ["pap", "English + Papiamento"],
  ["ps", "English + پښتو · Pashto"],
  ["fa", "English + فارسی · Persian"],
  ["pa", "English + ਪੰਜਾਬੀ · Punjabi"],
  ["kek", "English + Q'eqchi'"],
  ["qu", "English + Quechua"],
  ["rom", "English + Romani"],
  ["ro", "English + Română · Romanian"],
  ["rn", "English + Rundi"],
  ["se", "English + Davvisámegiella · Sami (North)"],
  ["sm", "English + Samoan"],
  ["sg", "English + Sango"],
  ["sa", "English + संस्कृतम् · Sanskrit"],
  ["sat", "English + ᱥᱟᱱᱛᱟᱲᱤ · Santali"],
  ["gd", "English + Gàidhlig · Scots Gaelic"],
  ["nso", "English + Sepedi"],
  ["sr", "English + Српски · Serbian"],
  ["st", "English + Sesotho"],
  ["crs", "English + Seychellois Creole"],
  ["shn", "English + ၽႃႇသႃႇတႆး · Shan"],
  ["sn", "English + Shona"],
  ["scn", "English + Sicilianu · Sicilian"],
  ["szl", "English + Ślůnski · Silesian"],
  ["sd", "English + سنڌي · Sindhi"],
  ["si", "English + සිංහල · Sinhala"],
  ["sk", "English + Slovenčina · Slovak"],
  ["sl", "English + Slovenščina · Slovenian"],
  ["so", "English + Soomaali · Somali"],
  ["su", "English + Basa Sunda · Sundanese"],
  ["sus", "English + Susu"],
  ["sw", "English + Kiswahili · Swahili"],
  ["ss", "English + SiSwati · Swati"],
  ["sv", "English + Svenska · Swedish"],
  ["ty", "English + Tahitian"],
  ["tg", "English + Тоҷикӣ · Tajik"],
  ["ber", "English + ⵜⴰⵎⴰⵣⵉⵖⵜ · Tamazight"],
  ["ta", "English + தமிழ் · Tamil"],
  ["tt", "English + Татарча · Tatar"],
  ["te", "English + తెలుగు · Telugu"],
  ["tet", "English + Tetum"],
  ["bo", "English + བོད་ཡིག · Tibetan"],
  ["ti", "English + ትግርኛ · Tigrinya"],
  ["tiv", "English + Tiv"],
  ["tpi", "English + Tok Pisin"],
  ["to", "English + Tongan"],
  ["ts", "English + Tsonga"],
  ["tn", "English + Tswana"],
  ["tcy", "English + ತುಳು · Tulu"],
  ["tum", "English + Tumbuka"],
  ["tk", "English + Türkmençe · Turkmen"],
  ["tyv", "English + Тыва · Tuvan"],
  ["ak", "English + Twi"],
  ["udm", "English + Удмурт · Udmurt"],
  ["ur", "English + اردو · Urdu"],
  ["ug", "English + ئۇيغۇرچە · Uyghur"],
  ["uz", "English + Oʻzbekcha · Uzbek"],
  ["ve", "English + Venda"],
  ["vec", "English + Vèneto · Venetian"],
  ["war", "English + Waray"],
  ["cy", "English + Cymraeg · Welsh"],
  ["wo", "English + Wolof"],
  ["xh", "English + isiXhosa · Xhosa"],
  ["sah", "English + Саха тыла · Yakut"],
  ["yi", "English + ייִדיש · Yiddish"],
  ["yo", "English + Yorùbá · Yoruba"],
  ["yua", "English + Yucatec Maya"],
  ["zap", "English + Zapotec"],
  ["zu", "English + isiZulu · Zulu"],
];

const escAttr = (s) => String(s ?? "").replace(/[&<>"]/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[m]));

// All 240+ language codes supported by /api/tts (Gemini 3.8 Flash native multilingual multi-speaker TTS + Edge Multilingual Neural fallback)
export const NEURAL_TTS_CODES = new Set([
  ...LANGS.map(([c]) => c.toLowerCase()),
  "fil", "he", "jv", "ks", "mag", "nb", "nn", "zh",
]);

export function hasNeuralTts(lang) {
  const c = String(lang || "en").trim().toLowerCase();
  if (!c) return true;
  return NEURAL_TTS_CODES.has(c) || NEURAL_TTS_CODES.has(c.split("-")[0]) || /^[a-z]{2,3}(?:-[a-z0-9]+)?$/i.test(c);
}

export function langDisplayName(code = "en") {
  const raw = String(code || "en").trim();
  const lower = raw.toLowerCase();
  const hit = LANGS.find(([c]) => c.toLowerCase() === lower) || LANGS.find(([c]) => c.toLowerCase() === lower.split("-")[0]);
  if (!hit) return raw;
  const cleaned = hit[1].replace(/^English\s*\+\s*/i, "").trim();
  return `${cleaned} (ISO code: ${hit[0]})`;
}

export function shortLangLabel(code = "en") {
  if (!code || code === "en") return "EN";
  if (code === "zh-CN" || code === "zh") return "中文";
  if (code === "zh-TW") return "繁中";
  const hit = LANGS.find(([c]) => c === code);
  if (!hit) return String(code).toUpperCase().slice(0, 5);
  const native = hit[1].replace(/^English\s*\+\s*/i, "").split("·")[0].replace(/\s*\([^)]*\)/g, "").trim();
  return native.length > 8 ? native.slice(0, 7) + "…" : native;
}

export function syncHeaderLangPill(code) {
  const pill = document.querySelector(".header-lang-pill");
  const sel = document.getElementById("header-lang");
  if (!pill || !sel) return;
  let badge = pill.querySelector(".header-lang-lbl");
  if (!badge) {
    badge = document.createElement("span");
    badge.className = "header-lang-lbl";
    pill.insertBefore(badge, sel);
  }
  badge.textContent = shortLangLabel(code || sel.value || "en");
}

export function langOptionsHtml(curLang = "en") {
  const pop = LANGS.filter(([c]) => POPULAR_CODES.has(c));
  const rest = LANGS.filter(([c]) => !POPULAR_CODES.has(c));
  const opt = ([code, label]) => `<option value="${escAttr(code)}"${code === curLang ? " selected" : ""}>${escAttr(label)}</option>`;
  return (
    `<optgroup label="Popular (${pop.length})">${pop.map(opt).join("")}</optgroup>` +
    `<optgroup label="All World Languages (${rest.length} more · A–Z)">${rest.map(opt).join("")}</optgroup>`
  );
}
