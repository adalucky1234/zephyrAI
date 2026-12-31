// Zero-cost, on-demand 81-language Dual-Host Neural TTS endpoint for zephyrbrief.
// Synthesizes 2-host (Female + Male) conversational podcast dialogue in the reader's native language
// at 24 kHz 96 kbps mono MP3 (first-generation neural stream, no lossy re-encode) and caches globally on Vercel Edge CDN.
import tls from "node:tls";
import crypto from "node:crypto";
import { langDisplayName } from "../langs.js";

const BASE_HOST = "speech.platform.bing.com";
const TRUSTED_CLIENT_TOKEN = "6A5AA1D4EAFF4E9FB37E23D68491D6F4";
const CHROMIUM_FULL_VERSION = "143.0.3650.75";
const CHROMIUM_MAJOR = "143";
const SEC_MS_GEC_VERSION = `2-${CHROMIUM_FULL_VERSION}`;
const OUTPUT_FORMAT = "audio-24khz-96kbitrate-mono-mp3"; // Tier-2 fallback format (Edge TTS)
const GEMINI_TTS_MODELS = ["gemini-3.8-flash-lite-tts", "gemini-3.8-flash-tts"];
const VOCAL_TAG_RE = /<(?:laugh|laughter|chuckle|chuckles|giggle|cackle|sigh|sighs|breath|heavy breath|exhales|gasp|groan|snicker|phew|pff|tsk|cough|throat-clearing|short pause|long pause|短暂的?停顿|长停顿|停顿|轻笑|笑|大笑|咯咯笑|叹气|叹息|呼吸|吸气|深呼吸|清嗓)>/gi;
const LAUGH_TAG_RE = /<(?:laugh|laughter|chuckle|chuckles|giggle|cackle)>/i;
const SERIOUS_TOPIC_RE = /\b(cancer|tumou?r|mortality|fatal\w*|death|suicide|stroke|alzheimer|casualt\w*)\b|(癌症|肿瘤|死亡|致命|自杀|中风|伤亡)/i;

// Verified 2026 live [FemaleVoice, MaleVoice] pairs across 81 language codes (75 unique base languages)
export const VOICE_PAIRS = {
  af: ["af-ZA-AdriNeural", "af-ZA-WillemNeural"],
  am: ["am-ET-MekdesNeural", "am-ET-AmehaNeural"],
  ar: ["ar-SA-ZariyahNeural", "ar-SA-HamedNeural"],
  az: ["az-AZ-BanuNeural", "az-AZ-BabekNeural"],
  bg: ["bg-BG-KalinaNeural", "bg-BG-BorislavNeural"],
  bn: ["bn-IN-TanishaaNeural", "bn-IN-BashkarNeural"],
  bs: ["bs-BA-VesnaNeural", "bs-BA-GoranNeural"],
  ca: ["ca-ES-JoanaNeural", "ca-ES-EnricNeural"],
  cs: ["cs-CZ-VlastaNeural", "cs-CZ-AntoninNeural"],
  cy: ["cy-GB-NiaNeural", "cy-GB-AledNeural"],
  da: ["da-DK-ChristelNeural", "da-DK-JeppeNeural"],
  de: ["de-DE-TanjaNeural", "de-DE-ChristophNeural"],
  el: ["el-GR-AthinaNeural", "el-GR-NestorasNeural"],
  en: ["en-US-AvaMultilingualNeural", "en-US-BrianMultilingualNeural"],
  es: ["es-ES-XimenaNeural", "es-ES-AlvaroNeural"],
  et: ["et-EE-AnuNeural", "et-EE-KertNeural"],
  fa: ["fa-IR-DilaraNeural", "fa-IR-FaridNeural"],
  fi: ["fi-FI-NooraNeural", "fi-FI-HarriNeural"],
  fil: ["fil-PH-BlessicaNeural", "fil-PH-AngeloNeural"],
  fr: ["fr-FR-YvetteNeural", "fr-FR-YvesNeural"],
  ga: ["ga-IE-OrlaNeural", "ga-IE-ColmNeural"],
  gl: ["gl-ES-SabelaNeural", "gl-ES-RoiNeural"],
  gu: ["gu-IN-DhwaniNeural", "gu-IN-NiranjanNeural"],
  he: ["he-IL-HilaNeural", "he-IL-AvriNeural"],
  hi: ["hi-IN-SwaraNeural", "hi-IN-MadhurNeural"],
  hr: ["hr-HR-GabrijelaNeural", "hr-HR-SreckoNeural"],
  hu: ["hu-HU-NoemiNeural", "hu-HU-TamasNeural"],
  id: ["id-ID-GadisNeural", "id-ID-ArdiNeural"],
  is: ["is-IS-GudrunNeural", "is-IS-GunnarNeural"],
  it: ["it-IT-IsabellaNeural", "it-IT-DiegoNeural"],
  iu: ["iu-Cans-CA-SiqiniqNeural", "iu-Cans-CA-TaqqiqNeural"],
  iw: ["he-IL-HilaNeural", "he-IL-AvriNeural"],
  ja: ["ja-JP-NanamiNeural", "ja-JP-KeitaNeural"],
  jv: ["jv-ID-SitiNeural", "jv-ID-DimasNeural"],
  ka: ["ka-GE-EkaNeural", "ka-GE-GiorgiNeural"],
  kk: ["kk-KZ-AigulNeural", "kk-KZ-DauletNeural"],
  km: ["km-KH-SreymomNeural", "km-KH-PisethNeural"],
  kn: ["kn-IN-SapnaNeural", "kn-IN-GaganNeural"],
  ko: ["ko-KR-SunHiNeural", "ko-KR-HyunsuMultilingualNeural"],
  lo: ["lo-LA-KeomanyNeural", "lo-LA-ChanthavongNeural"],
  lt: ["lt-LT-OnaNeural", "lt-LT-LeonasNeural"],
  lv: ["lv-LV-EveritaNeural", "lv-LV-NilsNeural"],
  mk: ["mk-MK-MarijaNeural", "mk-MK-AleksandarNeural"],
  ml: ["ml-IN-SobhanaNeural", "ml-IN-MidhunNeural"],
  mn: ["mn-MN-YesuiNeural", "mn-MN-BataaNeural"],
  mr: ["mr-IN-AarohiNeural", "mr-IN-ManoharNeural"],
  ms: ["ms-MY-YasminNeural", "ms-MY-OsmanNeural"],
  mt: ["mt-MT-GraceNeural", "mt-MT-JosephNeural"],
  my: ["my-MM-NilarNeural", "my-MM-ThihaNeural"],
  nb: ["nb-NO-PernilleNeural", "nb-NO-FinnNeural"],
  ne: ["ne-NP-HemkalaNeural", "ne-NP-SagarNeural"],
  nl: ["nl-NL-ColetteNeural", "nl-NL-MaartenNeural"],
  no: ["nb-NO-PernilleNeural", "nb-NO-FinnNeural"],
  pl: ["pl-PL-ZofiaNeural", "pl-PL-MarekNeural"],
  ps: ["ps-AF-LatifaNeural", "ps-AF-GulNawazNeural"],
  pt: ["pt-BR-FranciscaNeural", "pt-BR-AntonioNeural"],
  ro: ["ro-RO-AlinaNeural", "ro-RO-EmilNeural"],
  ru: ["ru-RU-SvetlanaNeural", "ru-RU-DmitryNeural"],
  si: ["si-LK-ThiliniNeural", "si-LK-SameeraNeural"],
  sk: ["sk-SK-ViktoriaNeural", "sk-SK-LukasNeural"],
  sl: ["sl-SI-PetraNeural", "sl-SI-RokNeural"],
  so: ["so-SO-UbaxNeural", "so-SO-MuuseNeural"],
  sq: ["sq-AL-AnilaNeural", "sq-AL-IlirNeural"],
  sr: ["sr-RS-SophieNeural", "sr-RS-NicholasNeural"],
  su: ["su-ID-TutiNeural", "su-ID-JajangNeural"],
  sv: ["sv-SE-SofieNeural", "sv-SE-MattiasNeural"],
  sw: ["sw-KE-ZuriNeural", "sw-KE-RafikiNeural"],
  ta: ["ta-IN-PallaviNeural", "ta-IN-ValluvarNeural"],
  te: ["te-IN-ShrutiNeural", "te-IN-MohanNeural"],
  th: ["th-TH-PremwadeeNeural", "th-TH-NiwatNeural"],
  tl: ["fil-PH-BlessicaNeural", "fil-PH-AngeloNeural"],
  tr: ["tr-TR-EmelNeural", "tr-TR-AhmetNeural"],
  uk: ["uk-UA-PolinaNeural", "uk-UA-OstapNeural"],
  ur: ["ur-PK-UzmaNeural", "ur-PK-AsadNeural"],
  uz: ["uz-UZ-MadinaNeural", "uz-UZ-SardorNeural"],
  vi: ["vi-VN-HoaiMyNeural", "vi-VN-NamMinhNeural"],
  yue: ["zh-HK-HiuGaaiNeural", "zh-HK-WanLungNeural"],
  zh: ["zh-CN-XiaoyiNeural", "zh-CN-YunxiNeural"],
  "zh-CN": ["zh-CN-XiaoyiNeural", "zh-CN-YunxiNeural"],
  "zh-TW": ["zh-TW-HsiaoYuNeural", "zh-TW-YunJheNeural"],
  zu: ["zu-ZA-ThandoNeural", "zu-ZA-ThembaNeural"],
};

// ---- Sec-MS-GEC v2 DRM Token (BigInt 32-bit unsigned port of edge-tts drm.py) ----
const U32 = 0xFFFFFFFFn;
const SHA256_INITIAL = [0x6A09E667n, 0xBB67AE85n, 0x3C6EF372n, 0xA54FF53An, 0x510E527Fn, 0x9B05688Cn, 0x1F83D9ABn, 0x5BE0CD19n];
const SHA256_STATE = [0xFD9FBEA2n, 0x91243CE7n, 0xBE499094n, 0xCD2E1E0An, 0x6C006F49n, 0x04BD35ABn, 0xFEB0A7E4n, 0x03EFFBD2n];
const SHA256_SCHEDULE = [
  0xEB24BF9En, 0x1558691Fn, 0xA0C09EE2n, 0x0CFA32BAn, 0xA622EE8Cn, 0xD1DD9491n, 0xC0DD25A0n,
  0xF9E70AB6n, 0xF0C31573n, 0x7058CE4En, 0x7188E606n, 0x00E5AB33n, 0xD258B060n, 0x72766564n,
];
const SHA256_K = [
  0x428A2F98n, 0x71374491n, 0xB5C0FBCFn, 0xE9B5DBA5n, 0x3956C25Bn, 0x59F111F1n, 0x923F82A4n, 0xAB1C5ED5n,
  0xD807AA98n, 0x12835B01n, 0x243185BEn, 0x550C7DC3n, 0x72BE5D74n, 0x80DEB1FEn, 0x9BDC06A7n, 0xC19BF174n,
  0xE49B69C1n, 0xEFBE4786n, 0x0FC19DC6n, 0x240CA1CCn, 0x2DE92C6Fn, 0x4A7484AAn, 0x5CB0A9DCn, 0x76F988DAn,
  0x983E5152n, 0xA831C66Dn, 0xB00327C8n, 0xBF597FC7n, 0xC6E00BF3n, 0xD5A79147n, 0x06CA6351n, 0x14292967n,
  0x27B70A85n, 0x2E1B2138n, 0x4D2C6DFCn, 0x53380D13n, 0x650A7354n, 0x766A0ABBn, 0x81C2C92En, 0x92722C85n,
  0xA2BFE8A1n, 0xA81A664Bn, 0xC24B8B70n, 0xC76C51A3n, 0xD192E819n, 0xD6990624n, 0xF40E3585n, 0x106AA070n,
  0x19A4C116n, 0x1E376C08n, 0x2748774Cn, 0x34B0BCB5n, 0x391C0CB3n, 0x4ED8AA4An, 0x5B9CCA4Fn, 0x682E6FF3n,
  0x748F82EEn, 0x78A5636Fn, 0x84C87814n, 0x8CC70208n, 0x90BEFFFAn, 0xA4506CEBn, 0xBEF9A3F7n, 0xC67178F2n,
];
const SHA256_ADJ = 0xC9DC06A7n;
const SHA256_BLOCK_K = [...SHA256_K.slice(0, 14), SHA256_ADJ, ...SHA256_K.slice(15)];
const SIGMA0_ADJ = 0x059C0B80n;
const SIGMA1_ADJ = 0x000B92C0n;
const CS64_COEFFS = [
  [0xE82E91B1n, 0xB32700D0n], [0x44DE24C6n, 0x88DFF51Dn], [0x3BEB65BCn, 0x29514038n],
  [0xC89C5933n, 0xB328CBDFn], [0x8D1EC211n, 0xD405B4D5n], [0x314EF5D5n, 0x26E55F3Cn],
  [0xE92491B1n, 0x607801C6n], [0xF0A5B9D5n, 0x82B2C1FBn], [0x06064CF3n, 0xFA51A3DAn],
  [0xDA79FA60n, 0x207CC464n], [0xBED20560n, 0x3C3C74F3n], [0x89F9C9F8n, 0xD2D14B61n],
  [0x35FA38C6n, 0xBB04A2C1n], [0xCB49E3C6n, 0xC5626167n],
];
const CS64_FACTOR = 0x82893933n;
const CS64_ADJ0 = 0xF2F90B1An;
const CS64_ADJ1 = 0x0B1A0000n;

const rol16 = (v) => { const x = v & U32; return ((x << 16n) | (x >> 16n)) & U32; };
const rotr = (v, n) => { const x = v & U32; return ((x >> n) | (x << (32n - n))) & U32; };
const sigma0 = (v) => (rotr(v, 7n) ^ rotr(v, 18n) ^ ((v & U32) >> 3n)) & U32;
const sigma1 = (v) => (rotr(v, 17n) ^ rotr(v, 19n) ^ ((v & U32) >> 10n)) & U32;

function expandSchedule(words, first = 16) {
  for (let i = first; i < 64; i++) {
    words[i] = (sigma1(words[i - 2]) + words[i - 7] + sigma0(words[i - 15]) + words[i - 16]) & U32;
  }
}

function sha256Rounds(state, words, firstRound = 0) {
  let [a, b, c, d, e, f, g, h] = state;
  const K = firstRound === 14 ? SHA256_BLOCK_K : SHA256_K;
  for (let i = firstRound; i < 64; i++) {
    const S1 = rotr(e, 6n) ^ rotr(e, 11n) ^ rotr(e, 25n);
    const ch = g ^ (e & (f ^ g));
    const t1 = (h + S1 + ch + K[i] + words[i]) & U32;
    const S0 = rotr(a, 2n) ^ rotr(a, 13n) ^ rotr(a, 22n);
    const maj = (a & b) | (c & (a | b));
    const t2 = (S0 + maj) & U32;
    h = g; g = f; f = e; e = (d + t1) & U32;
    d = c; c = b; b = a; a = (t1 + t2) & U32;
  }
  return [a, b, c, d, e, f, g, h];
}

function sha256Digest(buf) {
  const words0 = new Array(64).fill(0n);
  words0[14] = BigInt((buf[0] << 16) | (buf[1] << 8) | buf[2]);
  words0[15] = BigInt(((buf[3] << 24) >>> 0) + (buf[4] << 16) + (buf[5] << 8) + buf[6]);
  for (let i = 16; i < 30; i++) {
    let val = SHA256_SCHEDULE[i - 16];
    if (i - 2 >= 14) val += i === 16 ? (sigma1(words0[i - 2]) ^ SIGMA1_ADJ) : sigma1(words0[i - 2]);
    if (i - 7 >= 14) val += words0[i - 7];
    if (i - 15 >= 14) val += i === 29 ? (sigma0(words0[i - 15]) ^ SIGMA0_ADJ) : sigma0(words0[i - 15]);
    words0[i] = val & U32;
  }
  words0[30] = (sigma1(words0[28]) + words0[23] + sigma0(words0[15]) + words0[14] + SHA256_ADJ - SHA256_K[14] + 0x100000000n) & U32;
  expandSchedule(words0, 31);
  const w0 = sha256Rounds(SHA256_STATE, words0, 14);
  let state = SHA256_INITIAL.map((x, idx) => (x + w0[idx]) & U32);

  const rest = buf.subarray(7);
  const totalLen = 57 + buf.length;
  const padZeroes = ((55 - totalLen) % 64 + 64) % 64;
  const padded = Buffer.alloc(rest.length + 1 + padZeroes + 8);
  rest.copy(padded, 0);
  padded[rest.length] = 0x80;
  padded.writeBigUInt64BE(BigInt(totalLen) * 8n, padded.length - 8);

  for (let off = 0; off < padded.length; off += 64) {
    const w = new Array(64).fill(0n);
    for (let j = 0; j < 16; j++) w[j] = BigInt(padded.readUInt32BE(off + j * 4));
    expandSchedule(w, 16);
    const wrk = sha256Rounds(state, w, 0);
    state = state.map((x, idx) => (x + wrk[idx]) & U32);
  }
  const out = Buffer.alloc(32);
  for (let i = 0; i < 8; i++) out.writeUInt32BE(Number(state[i]), i * 4);
  return out;
}

function cs64Digest(data, digest) {
  const keyA = BigInt(digest.readUInt32LE(0)) | 1n;
  const keyB = BigInt(digest.readUInt32LE(4)) | 1n;
  const factors = [(keyA * CS64_FACTOR) & U32, (keyB * CS64_FACTOR) & U32];
  const terms = CS64_COEFFS.map(([c], idx) => (c * factors[idx % 2]) & U32);
  const offsets = CS64_COEFFS.map(([, o]) => o);

  const prefixed = Buffer.concat([Buffer.from([0]), data]);
  const rem = prefixed.length % 4;
  const aligned = rem === 0 ? prefixed : Buffer.concat([prefixed, Buffer.alloc(4 - rem)]);
  const words = [];
  for (let off = 0; off < aligned.length; off += 4) words.push(BigInt(aligned.readUInt32LE(off)));
  if (words.length % 2 === 1) words.push(0n);

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    let term = w * (i % 2 === 0 ? keyA : keyB);
    let offset = rol16(w) * (i % 2 === 0 ? 0xEF0569FBn : 0xC31713DBn);
    if (i === 0) {
      term += CS64_ADJ0 * factors[0];
      offset += CS64_ADJ1;
    }
    terms.push(term & U32);
    offsets.push(offset & U32);
  }

  let swapAcc = 0n, swapLast = 0n, state = 0n, acc = 0n;
  for (let i = 0; i < terms.length; i += 2) {
    const x = terms[i], y = terms[i + 1];
    let t = rol16((offsets[i] + x) & U32);
    let q = (t * 0x76F50F34n) & U32;
    swapAcc += (rol16(q) * 0xC3EFEA97n + q) & U32;
    t = rol16((offsets[i + 1] + y) & U32);
    q = (t * 0x1881CE3Cn) & U32;
    swapLast = (rol16(q) * 0x35BD1EC9n + q) & U32;
    swapAcc = (swapAcc + swapLast) & U32;

    state = (state * keyA + x) & U32;
    state = (rol16(state) * 0xCF98B111n) & U32;
    state = (rol16(state) * 0x87085B9Fn) & U32;
    state = (rol16(state) * 0x12CEB96Dn) & U32;
    state = (rol16(state) * 0x257E1D83n) & U32;
    acc += state;
    t = (state * keyB + y) & U32;
    t = (rol16(t) * 0xA27416F5n) & U32;
    t = (rol16(t) * 0xD38396FFn) & U32;
    state = (rol16((rol16(t) * 0x7C932B89n) & U32) * 0xBFA49F69n) & U32;
    acc = (acc + state) & U32;
  }
  const b = Buffer.alloc(8);
  b.writeUInt32LE(Number((swapLast ^ state) & U32), 0);
  b.writeUInt32LE(Number((swapAcc ^ acc) & U32), 4);
  return b.toString("hex").toUpperCase();
}

export function generateSecMsGecV2(unixSeconds = Date.now() / 1000) {
  let ticks = Math.floor(unixSeconds) + 11644473600;
  ticks -= ticks % 300;
  const ticks100ns = BigInt(ticks) * 10000000n;
  const data = Buffer.from(`${ticks100ns}${TRUSTED_CLIENT_TOKEN}`, "ascii");
  const digest = sha256Digest(data);
  const cs64 = cs64Digest(data, digest);
  return `${cs64}-${digest.toString("hex").toUpperCase()}`;
}

// ---- Minimal RFC-6455 TLS WebSocket Client for Edge Neural TTS ----
function encodeWsTextFrame(str) {
  const payload = Buffer.from(str, "utf8");
  const mask = crypto.randomBytes(4);
  const len = payload.length;
  let head;
  if (len < 126) {
    head = Buffer.alloc(2);
    head[0] = 0x81;
    head[1] = 0x80 | len;
  } else if (len < 65536) {
    head = Buffer.alloc(4);
    head[0] = 0x81;
    head[1] = 0x80 | 126;
    head.writeUInt16BE(len, 2);
  } else {
    head = Buffer.alloc(10);
    head[0] = 0x81;
    head[1] = 0x80 | 127;
    head.writeBigUInt64BE(BigInt(len), 2);
  }
  const masked = Buffer.allocUnsafe(len);
  for (let i = 0; i < len; i++) masked[i] = payload[i] ^ mask[i & 3];
  return Buffer.concat([head, mask, masked]);
}

const xmlEsc = (s) => String(s).replace(/[&<>'"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&apos;", '"': "&quot;" }[c]));

function cleanSpoken(text, lang) {
  let t = String(text || "").replace(VOCAL_TAG_RE, " ").replace(/\|mhm\|/gi, " ").replace(/[*_`#]+/g, "").replace(/\s*[—–]\s*/g, ", ").replace(/…/g, "...");
  if (/^en/i.test(lang)) {
    t = t.replace(/\bvs\.?\b/gi, "versus").replace(/\be\.g\.,?/gi, "for example,").replace(/\bi\.e\.,?/gi, "that is,").replace(/%/g, " percent");
  }
  return t.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, " ").replace(/\s{2,}/g, " ").trim();
}

function normalizeLegacyTranscriptClichés(raw) {
  let s = String(raw || "")
    // Normalize accidentally translated CJK vocal tags back to canonical Gemini 3.8 English tags
    .replace(/<(?:短暂的?停顿|停顿)>/g, "<short pause>")
    .replace(/<长停顿>/g, "<long pause>")
    .replace(/<(?:呼吸|吸气|深呼吸)>/g, "<breath>")
    .replace(/<(?:叹气|叹息)>/g, "<sigh>")
    .replace(/<(?:大笑|咯咯笑|笑|laughter|giggle|cackle)>/gi, "<laugh>")
    .replace(/<(?:轻笑|chuckles)>/gi, "<chuckle>")
    // Strip repetitive legacy opener/persona clichés so existing episodes sound natural immediately
    .replace(/^(?:\s*<[a-z ]+>\s*)*(?:Wait,\s*hold on\s*(?:\.{2,3}|--|—|,)?\s*(?:<[a-z ]+>\s*)?)/i, "")
    .replace(/^(?:\s*<[a-z ]+>\s*)*(?:等等[，,\s]*等等\s*(?:\.{2,6}|…+|——|--|[，,])?\s*(?:<[a-z ]+>\s*)?)/, "")
    .replace(/(?:<[a-z ]+>\s*)?Take off (?:the|your) (?:[a-z-]+\s+)?spacesuit(?:\s+for two seconds)?,\s*Brian[!.,—–-]*\s*/gi, "")
    .replace(/(?:<[a-z ]+>\s*)?脱掉(?:你的|企业)?宇航服(?:两秒钟)?[，,]\s*布莱恩[！!。，—–-]*\s*/g, "")
    .replace(/(?:你好[，,]?\s*)?(?:我是|作为)你的(?:AI|科技|前沿)?导航员[^。！!\n]*[。！!，,\s]*/g, "")
    .replace(/\b[Ff]rom first principles,\s*/g, "")
    .replace(/从(?:第一性?原理|基本原理|首要原则)(?:出发|来看|开始)?[，,\s]*/g, "")
    .trim();
  if (s && /^[a-z]/.test(s)) s = s[0].toUpperCase() + s.slice(1);
  return s;
}

function cleanGeminiTranscriptTurn(text) {
  return normalizeLegacyTranscriptClichés(text)
    .replace(/[*_`#]+/g, "")
    .replace(/\s*[—–]\s*/g, " -- ")
    .replace(/…/g, "...")
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

// Infuses natural NotebookLM-style two-host podcast acting metadata + signature vocal bursts (<chuckle>, <laugh>, <sigh>, <short pause>, <breath>)
// so both brand-new scripts AND all existing/translated episodes deliver upbeat male-female podcast banter chemistry.
function buildExpressiveGeminiTurns(turns, lang = "en") {
  const fullSceneText = turns.map((t) => t.body).join(" ");
  const isSeriousScene = SERIOUS_TOPIC_RE.test(fullSceneText);

  return turns.map((t, idx) => {
    let txt = cleanGeminiTranscriptTurn(t.body);
    const hasAnyTag = VOCAL_TAG_RE.test(txt);
    VOCAL_TAG_RE.lastIndex = 0;
    const hasLaughTag = LAUGH_TAG_RE.test(txt);
    const h = jitter(`${lang}:${idx}:${txt.slice(0, 32)}`, 0, 99);
    const isAva = t.spk === "ava";

    if (isSeriousScene) {
      txt = txt.replace(/<(?:laugh|laughter|chuckle|chuckles|giggle|cackle)>\s*/gi, "");
    }

    let style;
    if (isAva && idx === 0) {
      style = "warm, casual, intriguing podcast host chatting spontaneously with a close friend across a coffee table, audible smile, natural everyday rhythm, never newsreader";
      if (!hasAnyTag) {
        const m = txt.match(/^(.{10,55}?(?:[,，?？!！]|--|\.\.\.))(\s*.{10,})$/);
        if (m) txt = `${m[1]} <short pause> ${m[2].trimStart()}`;
      }
    } else if (!isAva && idx === 1) {
      style = "animated, fast-talking, excited Silicon Valley geek jumping into the conversation with infectious curiosity, upbeat chuckle, and lively pitch variation";
      if (!isSeriousScene && !hasLaughTag) {
        const strippedLead = txt.replace(/^<(?:breath|short pause)>\s*/i, "");
        txt = `${h % 2 === 0 ? "<chuckle>" : "<breath>"} ${strippedLead}`;
      } else if (!hasAnyTag) {
        txt = `<breath> ${txt}`;
      }
    } else if (isAva) {
      style = isSeriousScene
        ? "candid, empathetic podcast co-host weighing the real-world stakes with grounded conversational warmth, never newsreader"
        : "amused, playful, dry sarcastic wit, laughing lightly while teasing her geeky co-host on an unscripted chat show";
      if (!isSeriousScene && !hasLaughTag) {
        const strippedLead = txt.replace(/^<(?:breath|short pause)>\s*/i, "");
        txt = `${h % 3 === 0 ? "<laugh>" : "<chuckle>"} ${strippedLead}`;
      }
    } else {
      style = "good-natured smile in voice, relaxed conversational landing, playfully conceding to a friend before dropping a practical insight";
      if (!isSeriousScene && !hasLaughTag) {
        const strippedLead = txt.replace(/^<(?:breath|short pause)>\s*/i, "");
        const m = strippedLead.match(/^(.{2,24}?[,，.。!！])(\s*.{10,})$/);
        const burst = h % 3 === 0 ? "<sigh>" : "<chuckle>";
        txt = m ? `${burst} ${m[1]} <short pause> ${m[2].trimStart()}` : `${burst} ${strippedLead}`;
      }
    }

    txt = txt.replace(/\s{2,}/g, " ").trim();

    return {
      type: "text",
      text: txt,
      annotations: [{
        type: "speech_metadata",
        speaker: isAva ? "Ava" : "Brian",
        style,
      }],
    };
  });
}

const GEMINI_FEMALE_VOICES = new Set(["Aoede", "Leda", "Achernar", "Zephyr", "Autonoe", "Despina"]);

function collectGeminiApiKeys(primaryKey = process.env.GEMINI_API_KEY) {
  // Always spend $0 Free-Tier project keys first before falling back to any paid/backup key
  const rawList = [
    process.env.GEMINI_FREE_API_KEY,
    primaryKey,
    process.env.GEMINI_API_KEY_BACKUP,
    process.env.GOOGLE_API_KEY,
  ]
    .filter(Boolean)
    .flatMap((v) => String(v).split(/[,;\s]+/))
    .map((k) => k.trim())
    .filter(Boolean);
  return [...new Set(rawList)];
}

export async function synthesizeGeminiStudioWav(text, lang = "en", apiKey = process.env.GEMINI_API_KEY, preferLite = false, femaleVoiceName = "Aoede") {
  const keys = collectGeminiApiKeys(apiKey);
  if (!keys.length) return { buffer: null, fallbackReason: "missing_gemini_key" };
  const turns = parseDialogueTurns(text);
  if (!turns.length) return { buffer: null, fallbackReason: "empty_turns" };

  const chosenFemale = GEMINI_FEMALE_VOICES.has(femaleVoiceName) ? femaleVoiceName : "Aoede";

  // Ensure both speakers exist if single-turn text was passed
  const hasAva = turns.some((t) => t.spk === "ava");
  const hasBrian = turns.some((t) => t.spk === "brian");
  const content = buildExpressiveGeminiTurns(turns, lang);
  const speechConfig = (hasAva && hasBrian)
    ? {
        speakers: [
          { speaker: "Ava", voice: chosenFemale },
          { speaker: "Brian", voice: "Puck" },
        ],
      }
    : [{ voice: hasAva ? chosenFemale : "Puck" }];

  // Prioritize flagship studio-grade gemini-3.8-flash-tts for natural multi-speaker podcast banter & laughs
  const models = preferLite
    ? ["gemini-3.8-flash-lite-tts", "gemini-3.8-flash-tts"]
    : GEMINI_TTS_MODELS;

  let lastErr = null;
  let lastStatus = 0;
  for (const key of keys) {
    for (const model of models) {
      try {
        const payload = {
          model,
          store: false,
          input: [{ type: "user_input", content }],
          response_format: { type: "audio" },
          generation_config: { speech_config: speechConfig },
        };
        const res = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-goog-api-key": key,
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(48000),
        });
        const data = await res.json();
        if (!res.ok || data?.error) {
          lastStatus = res.status;
          lastErr = new Error(`${model} HTTP ${res.status}: ${data?.error?.message || "failed"}`);
          // HTTP 402 = project Prepay balance depleted -> skip second model on the same key and try backup/free key immediately
          if (res.status === 402 || res.status === 401 || res.status === 403) break;
          continue;
        }
        const audioParts = (data.steps || [])
          .filter((s) => s.type === "model_output")
          .flatMap((s) => s.content || [])
          .filter((c) => c.type === "audio" && c.data);
        const last = audioParts[audioParts.length - 1];
        if (last?.data) {
          const wavBuf = stripTrailingWavChunks(Buffer.from(last.data, "base64"));
          if (wavBuf.length > 1024) {
            return { buffer: wavBuf, mimeType: "audio/wav", engine: model, voicePair: `${chosenFemale}+Puck` };
          }
        }
        lastErr = new Error(`${model}: empty audio output`);
      } catch (e) {
        lastErr = e;
      }
    }
  }
  if (lastErr) console.warn("Gemini 3.8 TTS fallback to Edge TTS:", lastErr.message);
  return { buffer: null, fallbackReason: lastStatus ? `gemini_http_${lastStatus}` : "gemini_unavailable" };
}

function stripTrailingWavChunks(buf) {
  // Gemini 3.8 TTS appends a ~7.7KB C2PA provenance chunk after PCM `data`; trim to pure canonical RIFF PCM WAV
  if (buf.length < 44 || buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") return buf;
  let off = 12;
  while (off + 8 <= buf.length) {
    const cid = buf.toString("ascii", off, off + 4);
    const csize = buf.readUInt32LE(off + 4);
    const end = off + 8 + csize;
    if (cid === "data" && end <= buf.length) {
      if (end === buf.length) return buf;
      const clean = Buffer.from(buf.subarray(0, end));
      clean.writeUInt32LE(end - 8, 4);
      return clean;
    }
    off = end + (csize % 2);
  }
  return buf;
}

function jitter(seed, lo, hi) {
  const h = parseInt(crypto.createHash("md5").update(seed).digest("hex").slice(0, 6), 16);
  return lo + (h % (hi - lo + 1));
}

// Cached AIA intermediate CA PEMs (speech.platform.bing.com omits Microsoft's 2-hop intermediate CA chain in TLS handshake)
let cachedExtraCaPems = null;

async function resolveMicrosoftIntermediateCa() {
  if (cachedExtraCaPems) return cachedExtraCaPems;
  let nextUrl = await new Promise((resolve) => {
    const probe = tls.connect({ host: BASE_HOST, port: 443, servername: BASE_HOST, rejectUnauthorized: false }, () => {
      const cert = probe.getPeerCertificate(false);
      probe.destroy();
      const uris = cert?.infoAccess?.["CA Issuers - URI"] || [];
      resolve(uris.find((u) => /^https?:\/\//i.test(u)) || null);
    });
    probe.on("error", () => resolve(null));
    setTimeout(() => { try { probe.destroy(); } catch {} resolve(null); }, 4000);
  });

  const pems = [];
  const seen = new Set();
  for (let hop = 0; hop < 4 && nextUrl && !seen.has(nextUrl); hop++) {
    seen.add(nextUrl);
    try {
      const res = await fetch(nextUrl, { signal: AbortSignal.timeout(5000) });
      if (!res.ok) break;
      const der = Buffer.from(await res.arrayBuffer());
      const b64 = der.toString("base64").replace(/(.{64})/g, "$1\n").trim();
      const pem = `-----BEGIN CERTIFICATE-----\n${b64}\n-----END CERTIFICATE-----\n`;
      pems.push(pem);
      const x509 = new crypto.X509Certificate(pem);
      const m = (x509.infoAccess || "").match(/CA Issuers - URI:(https?:\/\/[^\s\n]+)/i);
      nextUrl = m ? m[1].trim() : null;
    } catch {
      break;
    }
  }
  if (pems.length) cachedExtraCaPems = pems;
  return cachedExtraCaPems;
}

function synthesizeOneTurn({ text, voice, rate, pitch, format = OUTPUT_FORMAT, skewSec = 0, extraCaPems = null }) {
  return new Promise((resolve, reject) => {
    const connId = crypto.randomUUID().replace(/-/g, "");
    const reqId = crypto.randomUUID().replace(/-/g, "");
    const muid = crypto.randomBytes(16).toString("hex").toUpperCase();
    const wsKey = crypto.randomBytes(16).toString("base64");
    const gec = generateSecMsGecV2(Date.now() / 1000 + skewSec);
    const path = `/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=${TRUSTED_CLIENT_TOKEN}&ConnectionId=${connId}&Sec-MS-GEC=${gec}&Sec-MS-GEC-Version=${SEC_MS_GEC_VERSION}`;

    const tlsOpts = { host: BASE_HOST, port: 443, servername: BASE_HOST };
    if (extraCaPems?.length) tlsOpts.ca = [...tls.rootCertificates, ...extraCaPems];
    const sock = tls.connect(tlsOpts);
    const audioChunks = [];
    let rx = Buffer.alloc(0);
    let upgraded = false;
    let fragOpcode = 0;
    let fragBufs = [];
    let settled = false;

    const finish = (err, val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { sock.destroy(); } catch {}
      if (err) reject(err);
      else resolve(val);
    };

    const timer = setTimeout(() => finish(new Error("TTS WebSocket timeout")), 15000);

    sock.on("secureConnect", () => {
      const req = [
        `GET ${path} HTTP/1.1`,
        `Host: ${BASE_HOST}`,
        "Upgrade: websocket",
        "Connection: Upgrade",
        `Sec-WebSocket-Key: ${wsKey}`,
        "Sec-WebSocket-Version: 13",
        "Pragma: no-cache",
        "Cache-Control: no-cache",
        "Origin: chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold",
        `User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROMIUM_MAJOR}.0.0.0 Safari/537.36 Edg/${CHROMIUM_MAJOR}.0.0.0`,
        "Accept-Language: en-US,en;q=0.9",
        `Cookie: muid=${muid};`,
        "\r\n",
      ].join("\r\n");
      sock.write(req);
    });

    sock.on("error", (e) => finish(e));
    sock.on("close", () => {
      if (!settled) finish(new Error("Connection closed before turn.end"));
    });

    function handleWsMessage(opcode, payload) {
      if (opcode === 0x1) {
        const txt = payload.toString("utf8");
        if (txt.includes("Path:turn.end")) {
          const out = Buffer.concat(audioChunks);
          if (!out.length) return finish(new Error("Empty audio returned"));
          return finish(null, out);
        }
      } else if (opcode === 0x2) {
        if (payload.length < 2) return;
        const hLen = payload.readUInt16BE(0);
        if (2 + hLen > payload.length) return;
        const hdr = payload.subarray(2, 2 + hLen).toString("latin1");
        if (hdr.includes("Path:audio")) {
          audioChunks.push(Buffer.from(payload.subarray(2 + hLen)));
        }
      } else if (opcode === 0x8) {
        finish(new Error("WebSocket closed by server"));
      } else if (opcode === 0x9) {
        // Respond with masked Pong
        const mask = crypto.randomBytes(4);
        const pong = Buffer.alloc(2 + 4 + payload.length);
        pong[0] = 0x8A;
        pong[1] = 0x80 | payload.length;
        mask.copy(pong, 2);
        for (let i = 0; i < payload.length; i++) pong[6 + i] = payload[i] ^ mask[i & 3];
        sock.write(pong);
      }
    }

    sock.on("data", (chunk) => {
      rx = Buffer.concat([rx, chunk]);
      if (!upgraded) {
        const sep = rx.indexOf("\r\n\r\n");
        if (sep < 0) return;
        const headStr = rx.subarray(0, sep).toString("latin1");
        rx = rx.subarray(sep + 4);
        if (!headStr.startsWith("HTTP/1.1 101")) {
          const dateMatch = headStr.match(/^Date:\s*(.+)$/im);
          const serverTs = dateMatch ? Date.parse(dateMatch[1]) / 1000 : NaN;
          const err = new Error(`Upgrade failed: ${headStr.split("\r\n")[0]}`);
          if (Number.isFinite(serverTs)) err.skewSec = serverTs - Date.now() / 1000;
          return finish(err);
        }
        upgraded = true;
        const nowStr = new Date().toUTCString().replace("GMT", "GMT+0000 (Coordinated Universal Time)");
        const cfgMsg =
          `X-Timestamp:${nowStr}\r\n` +
          "Content-Type:application/json; charset=utf-8\r\n" +
          "Path:speech.config\r\n\r\n" +
          `{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"true","wordBoundaryEnabled":"false"},"outputFormat":"${format}"}}}}\r\n`;
        const voiceLocale = voice.split("-").slice(0, 2).join("-") || "en-US";
        const ssml =
          `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='${voiceLocale}'>` +
          `<voice name='${voice}'><prosody pitch='${pitch}' rate='${rate}' volume='+0%'>${xmlEsc(text)}</prosody></voice></speak>`;
        const ssmlMsg =
          `X-RequestId:${reqId}\r\n` +
          "Content-Type:application/ssml+xml\r\n" +
          `X-Timestamp:${nowStr}Z\r\n` +
          `Path:ssml\r\n\r\n${ssml}`;
        sock.write(encodeWsTextFrame(cfgMsg));
        sock.write(encodeWsTextFrame(ssmlMsg));
      }

      // Parse WebSocket frames
      while (rx.length >= 2) {
        const b0 = rx[0], b1 = rx[1];
        const fin = (b0 & 0x80) !== 0;
        const opcode = b0 & 0x0F;
        const masked = (b1 & 0x80) !== 0;
        let len = b1 & 0x7F;
        let off = 2;
        if (len === 126) {
          if (rx.length < 4) break;
          len = rx.readUInt16BE(2);
          off = 4;
        } else if (len === 127) {
          if (rx.length < 10) break;
          len = Number(rx.readBigUInt64BE(2));
          off = 10;
        }
        const maskLen = masked ? 4 : 0;
        if (rx.length < off + maskLen + len) break;
        let payload = rx.subarray(off + maskLen, off + maskLen + len);
        if (masked) {
          const m = rx.subarray(off, off + 4);
          payload = Buffer.from(payload);
          for (let i = 0; i < payload.length; i++) payload[i] ^= m[i & 3];
        }
        rx = rx.subarray(off + maskLen + len);

        if (opcode >= 0x8) {
          handleWsMessage(opcode, payload);
        } else if (opcode !== 0 && fin) {
          handleWsMessage(opcode, payload);
        } else if (opcode !== 0 && !fin) {
          fragOpcode = opcode;
          fragBufs = [Buffer.from(payload)];
        } else if (opcode === 0 && !fin) {
          fragBufs.push(Buffer.from(payload));
        } else if (opcode === 0 && fin) {
          fragBufs.push(Buffer.from(payload));
          handleWsMessage(fragOpcode, Buffer.concat(fragBufs));
          fragBufs = [];
        }
      }
    });
  });
}

// Trim excess digital silence MP3 frames at start/end of each speaker turn so banter flows tightly (~160ms gap)
function trimMp3TurnSilence(buf, keepLeadFrames = 1, keepTrailFrames = 6) {
  // For 24kHz 96kbps mono MPEG-2 Layer III, each CBR frame is 288 bytes (24ms) starting with 0xFF 0xF3 / 0xFF 0xF2
  const frames = [];
  let i = 0;
  while (i + 4 < buf.length) {
    if (buf[i] === 0xFF && (buf[i + 1] & 0xE0) === 0xE0) {
      // MPEG-2 (24kHz) Layer III bitrate table
      const brIdx = (buf[i + 2] >> 4) & 0x0F;
      const pad = (buf[i + 2] >> 1) & 0x01;
      const brTable = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
      const kbps = brTable[brIdx] || 96;
      const fLen = Math.floor((72000 * kbps) / 24000) + pad;
      if (fLen > 24 && i + fLen <= buf.length) {
        frames.push(buf.subarray(i, i + fLen));
        i += fLen;
        continue;
      }
    }
    i++;
  }
  if (frames.length < 12) return buf;

  const isSilentFrame = (f) => {
    // Side info for MPEG-2 mono is 9 bytes after 4-byte header (bytes 4..12). Check payload entropy/non-fill bytes.
    let active = 0;
    for (let k = 13; k < f.length; k++) {
      const b = f[k];
      if (b !== 0x00 && b !== 0xFF && b !== 0xAA && b !== 0x55) active++;
    }
    return active < 8;
  };

  let firstVoice = 0;
  while (firstVoice < frames.length - 1 && isSilentFrame(frames[firstVoice])) firstVoice++;
  let lastVoice = frames.length - 1;
  while (lastVoice > firstVoice && isSilentFrame(frames[lastVoice])) lastVoice--;

  const start = Math.max(0, firstVoice - keepLeadFrames);
  const end = Math.min(frames.length, lastVoice + 1 + keepTrailFrames);
  return Buffer.concat(frames.slice(start, end));
}

export function parseDialogueTurns(rawText) {
  const norm = String(rawText || "")
    .trim()
    .replace(/([^\n])\s+(?=(?:Ava|Brian|艾娃|布莱恩)\s*[:：])/gi, "$1\n");
  const lines = norm.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const turns = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(Ava|Brian|艾娃|布莱恩)\s*[:：]\s*(.+)$/i);
    if (m) {
      const spk = /^(ava|艾娃)$/i.test(m[1]) ? "ava" : "brian";
      turns.push({ spk, body: m[2].trim() });
    } else if (turns.length) {
      turns[turns.length - 1].body += " " + lines[i];
    } else {
      turns.push({ spk: i % 2 === 0 ? "ava" : "brian", body: lines[i] });
    }
  }
  return turns.filter((t) => t.body);
}

export function resolveVoicePair(lang) {
  const clean = String(lang || "en").trim();
  if (VOICE_PAIRS[clean]) return VOICE_PAIRS[clean];
  const lower = clean.toLowerCase();
  const exactKey = Object.keys(VOICE_PAIRS).find((k) => k.toLowerCase() === lower);
  if (exactKey) return VOICE_PAIRS[exactKey];
  const base = lower.split("-")[0];
  return VOICE_PAIRS[base] || null;
}

export async function synthesizeDualHostMp3(text, lang = "en") {
  // Fall back to Microsoft's polyglot Multilingual Neural voices if a rare language has no dedicated Edge locale pair
  const pair = resolveVoicePair(lang) || VOICE_PAIRS.en;
  const [femaleVoice, maleVoice] = pair;
  const turns = parseDialogueTurns(text);
  if (!turns.length) {
    const err = new Error("Empty text");
    err.statusCode = 400;
    throw err;
  }

  let skewSec = 0;
  let extraCaPems = cachedExtraCaPems;
  const synthTurnWithRetry = async (t, idx) => {
    const cleaned = cleanSpoken(t.body, lang);
    if (!cleaned) return Buffer.alloc(0);
    const isFemale = t.spk === "ava";
    const voice = isFemale ? femaleVoice : maleVoice;
    // Female (Sweet Playful Young Host): lively +6% ± 2%, +5Hz; Male (Mars Geek): energetic +4% ± 2%, -1Hz
    const baseRate = isFemale ? 6 : 4;
    const rateVal = baseRate + jitter(`${lang}:${idx}:${cleaned.slice(0, 24)}`, -2, 2);
    const rate = `${rateVal >= 0 ? "+" : ""}${rateVal}%`;
    const pitch = isFemale ? "+5Hz" : "-1Hz";

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const raw = await synthesizeOneTurn({ text: cleaned, voice, rate, pitch, skewSec, extraCaPems });
        const isLast = idx === turns.length - 1;
        return trimMp3TurnSilence(raw, idx === 0 ? 2 : 1, isLast ? 4 : 6);
      } catch (e) {
        if ((e.code === "UNABLE_TO_GET_ISSUER_CERT_LOCALLY" || e.code === "UNABLE_TO_GET_ISSUER_CERT") && !extraCaPems) {
          extraCaPems = await resolveMicrosoftIntermediateCa();
          continue;
        }
        if (typeof e.skewSec === "number") skewSec = e.skewSec;
        if (attempt === 2) throw e;
      }
    }
    return Buffer.alloc(0);
  };

  const buffers = await Promise.all(turns.map((t, idx) => synthTurnWithRetry(t, idx)));
  return Buffer.concat(buffers.filter((b) => b.length > 0));
}

async function translateDialogueServer(enTurns, tl, apiKey = process.env.GEMINI_API_KEY) {
  const joined = enTurns
    .map((t) => `${t.spk === "ava" ? "Ava" : "Brian"}: ${normalizeLegacyTranscriptClichés(String(t.body || "")).replace(VOCAL_TAG_RE, " ").replace(/\|mhm\|/gi, " ").replace(/\s{2,}/g, " ").trim()}`)
    .join("\n");

  // 1. Primary: Natural spoken conversational translation via gemini-3.5-flash-lite (avoids stiff machine translationese & broken CJK tags)
  const targetDesc = langDisplayName(tl);
  const keys = collectGeminiApiKeys(apiKey);
  for (const key of keys) {
    let keyDepleted = false;
    for (const m of ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite"]) {
      try {
        const prompt = `Translate and adapt this 2-host podcast banter into lively, playful, idiomatic spoken ${targetDesc} — like two witty NotebookLM-style podcast co-hosts (Ava and Brian) bantering, chuckling, and teasing each other over coffee! Use short punchy spoken phrases, vivid everyday vernacular, and natural push-and-pull energy — NEVER sound like a TV news broadcast or stiff translationese, NEVER add host self-introductions, and keep any vocal tags strictly in English angle brackets (<chuckle>, <laugh>, <sigh>, <short pause>). Keep the exact "Ava: ..." and "Brian: ..." prefixes on separate lines and output ONLY the translated dialogue:\n\n${joined}`;
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${encodeURIComponent(key)}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { thinkingConfig: { thinkingBudget: 0 }, temperature: 0.35 },
          }),
          signal: AbortSignal.timeout(10000),
        });
        if (r.status === 402 || r.status === 401 || r.status === 403 || r.status === 429) {
          keyDepleted = true;
          break;
        }
        if (r.ok) {
          const j = await r.json();
          const out = String(j?.candidates?.[0]?.content?.parts?.[0]?.text || "").trim();
          if (out.length >= 12) return out;
        }
      } catch {}
    }
    if (!keyDepleted) break;
  }

  // 2. Fallback: Single-request Google Translate GTX (vocal tags already stripped so they never translate into CJK text)
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=${encodeURIComponent(tl)}&dt=t&q=${encodeURIComponent(joined)}`;
    const r = await fetch(url, { signal: AbortSignal.timeout(6000) });
    if (r.ok) {
      const d = await r.json();
      const out = (d?.[0] || []).map((seg) => seg?.[0] || "").join("").trim();
      if (out.length >= 16) return out;
    }
  } catch {}

  // 3. Free MyMemory fallback
  const outTurns = [];
  for (const t of enTurns) {
    const clean = String(t.body || "").replace(VOCAL_TAG_RE, " ").trim().slice(0, 480);
    const r2 = await fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(clean)}&langpair=${encodeURIComponent("en|" + tl)}`, { signal: AbortSignal.timeout(6000) });
    const d2 = r2.ok ? await r2.json() : null;
    const tr = d2?.responseData?.translatedText?.trim() || clean;
    outTurns.push(`${t.spk === "ava" ? "Ava" : "Brian"}: ${tr}`);
  }
  return outTurns.join("\n");
}

async function resolveEpisodeSceneText({ origin, domainId, epId, sceneIdx, lang }) {
  if (!/^[a-z0-9-]+$/i.test(domainId) || !/^[0-9a-zT:-]+$/i.test(epId)) {
    const err = new Error("Invalid domain or episode id");
    err.statusCode = 400;
    throw err;
  }
  const epUrl = `${origin}/episodes/${encodeURIComponent(domainId)}/${encodeURIComponent(epId)}.json`;
  const r = await fetch(epUrl, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) {
    const err = new Error(`Episode not found (${r.status})`);
    err.statusCode = 404;
    throw err;
  }
  const ep = await r.json();
  const s = ep?.scenes?.[sceneIdx] || ep?.scenes?.[0];
  const en = String(s?.narration || "").trim();
  if (!en) {
    const err = new Error("Episode has no narration");
    err.statusCode = 404;
    throw err;
  }
  if (!lang || lang === "en") return en;

  const pre = String(s?.i18n?.[lang] || "").trim();
  const isCjk = /^(zh|ja|ko|yue)/i.test(lang);
  if (pre && pre.length >= en.length * (isCjk ? 0.21 : 0.50)) return pre;

  const turns = parseDialogueTurns(en);
  return translateDialogueServer(turns, lang);
}

export default async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "POST") {
    res.statusCode = 405;
    return res.end("Method not allowed");
  }
  try {
    const proto = req.headers["x-forwarded-proto"] || "https";
    const host = req.headers["x-forwarded-host"] || req.headers.host || "zephyrbrief.com";
    const origin = `${proto}://${host}`;
    const u = new URL(req.url || "/", origin);
    const body = req.method === "POST" ? (req.body || {}) : {};
    const lang = String(body.lang || u.searchParams.get("lang") || "en").trim();
    const tier = String(body.tier || u.searchParams.get("tier") || "full").trim().toLowerCase();
    const preferLite = tier === "fast_only";
    const domainId = String(body.d || u.searchParams.get("d") || "").trim();
    const epId = String(body.ep || u.searchParams.get("ep") || "").trim();
    const sceneIdx = Math.max(0, Math.min(5, Number(body.scene ?? u.searchParams.get("scene") ?? 0) || 0));

    const mode = String(body.mode || u.searchParams.get("mode") || "audio").trim().toLowerCase();
    let text = String(body.text || u.searchParams.get("text") || "").trim().slice(0, 3600);
    if (!text && domainId && epId) {
      text = (await resolveEpisodeSceneText({ origin, domainId, epId, sceneIdx, lang })).slice(0, 3600);
    } else if (mode === "translate" && text && lang && lang !== "en") {
      text = (await translateDialogueServer(parseDialogueTurns(text), lang)).slice(0, 3600);
    }
    if (!text) {
      res.statusCode = 400;
      return res.end("Missing text or episode identifier");
    }
    if (mode === "translate") {
      const jsonBuf = Buffer.from(JSON.stringify({ lang, text }), "utf8");
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Content-Length", String(jsonBuf.length));
      res.setHeader("Cache-Control", "public, max-age=31536000, s-maxage=31536000, immutable");
      res.statusCode = 200;
      return res.end(jsonBuf);
    }

    const fvoice = String(body.fvoice || u.searchParams.get("fvoice") || "Aoede").trim();

    // Tier 1: Studio NotebookLM-grade multi-speaker acting via Gemini 3.8 TTS (Aoede + Puck with natural chuckles & banter)
    const geminiOut = await synthesizeGeminiStudioWav(text, lang, process.env.GEMINI_API_KEY, preferLite, fvoice);
    if (geminiOut?.buffer) {
      res.setHeader("Content-Type", geminiOut.mimeType);
      res.setHeader("Content-Length", String(geminiOut.buffer.length));
      res.setHeader("Accept-Ranges", "bytes");
      res.setHeader("X-TTS-Engine", geminiOut.engine);
      res.setHeader("X-TTS-Voice", geminiOut.voicePair || "Aoede+Puck");
      res.setHeader("Cache-Control", "public, max-age=31536000, s-maxage=31536000, immutable");
      res.statusCode = 200;
      return res.end(geminiOut.buffer);
    }

    // Tier 2: Zero-cost 81-language 96kbps Edge Neural TTS fallback.
    // CRITICAL: Never cache degraded Edge fallback for 1 year! Keep TTL short (60s) so topping up or rotating GEMINI_API_KEY immediately restores Gemini 3.8 Studio voices.
    const mp3 = await synthesizeDualHostMp3(text, lang);
    res.setHeader("Content-Type", "audio/mpeg");
    res.setHeader("Content-Length", String(mp3.length));
    res.setHeader("Accept-Ranges", "bytes");
    res.setHeader("X-TTS-Engine", "edge-neural");
    if (geminiOut?.fallbackReason) {
      res.setHeader("X-TTS-Fallback-Reason", geminiOut.fallbackReason);
    }
    res.setHeader("Cache-Control", "public, max-age=3600, s-maxage=86400, stale-while-revalidate=3600");
    res.statusCode = 200;
    return res.end(mp3);
  } catch (e) {
    res.statusCode = e.statusCode || 502;
    res.setHeader("Cache-Control", "no-store");
    return res.end(JSON.stringify({ error: e.message || "TTS synthesis failed" }));
  }
}
