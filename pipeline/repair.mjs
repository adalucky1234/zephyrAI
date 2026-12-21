// Deterministic, text-only repairs for the spoken narration (no LLM needed). Safe to run repeatedly.
const ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

export function intToWords(n) {
  n = Math.floor(Number(n));
  if (!Number.isFinite(n) || n < 0) return String(n);
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : "");
  if (n < 1000) return `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` ${intToWords(n % 100)}` : ""}`;
  if (n < 1e6) return `${intToWords(Math.floor(n / 1000))} thousand${n % 1000 ? ` ${intToWords(n % 1000)}` : ""}`;
  if (n < 1e9) return `${intToWords(Math.floor(n / 1e6))} million${n % 1e6 ? ` ${intToWords(n % 1e6)}` : ""}`;
  if (n < 1e12) return `${intToWords(Math.floor(n / 1e9))} billion${n % 1e9 ? ` ${intToWords(n % 1e9)}` : ""}`;
  return String(n);
}
const yearWords = (y) => {
  if (y >= 2000 && y < 2010) return y === 2000 ? "two thousand" : `two thousand ${ONES[y - 2000]}`;
  const a = Math.floor(y / 100), b = y % 100;
  return `${intToWords(a)} ${b === 0 ? "hundred" : b < 10 ? `oh ${ONES[b]}` : intToWords(b)}`;
};

export function numbersToWords(text) {
  let t = String(text);
  t = t.replace(/\$\s?(\d[\d,]*(?:\.\d+)?)\s?(k|m|b|million|billion|thousand)?\b/gi, (_, n, u) => `${n}${u ? ` ${{ k: "thousand", m: "million", b: "billion" }[String(u).toLowerCase()] || u}` : ""} dollars`);
  t = t.replace(/(\d)\s*%/g, "$1 percent").replace(/%/g, " percent");
  t = t.replace(/(\d)\s?[–-]\s?(\d)/g, "$1 to $2");
  t = t.replace(/\b(\d{1,3}(?:,\d{3})+)\b/g, (m) => m.replace(/,/g, ""));
  t = t.replace(/(\d+)(?:\.(\d+))?(x|×)(?![a-z])/gi, (_, a, b) => `${b ? `${a}.${b}` : a} times`);
  t = t.replace(/(\d+)(?:\.(\d+))?/g, (m, a, b, off, str) => {
    const after = str.slice(off + m.length);
    const spoken = b !== undefined
      ? `${intToWords(a)} point ${b.split("").map((c) => ONES[Number(c)]).join(" ")}`
      : (/^(19|20)\d\d$/.test(a) && !/^\s?(percent|dollars|times)/.test(after) ? yearWords(Number(a)) : intToWords(a));
    return spoken + (/^[A-Za-z]/.test(after) ? " " : "");
  });
  return t.replace(/\s{2,}/g, " ");
}

const CONTRACT = [
  ["do not", "don't"], ["does not", "doesn't"], ["did not", "didn't"], ["is not", "isn't"], ["are not", "aren't"], ["was not", "wasn't"],
  ["were not", "weren't"], ["cannot", "can't"], ["can not", "can't"], ["will not", "won't"], ["would not", "wouldn't"], ["should not", "shouldn't"],
  ["could not", "couldn't"], ["has not", "hasn't"], ["have not", "haven't"], ["it is", "it's"], ["that is", "that's"], ["there is", "there's"],
  ["here is", "here's"], ["what is", "what's"], ["you are", "you're"], ["we are", "we're"], ["they are", "they're"], ["I am", "I'm"],
  ["you will", "you'll"], ["we will", "we'll"], ["it will", "it'll"], ["let us", "let's"], ["who is", "who's"],
];
export function contract(text) {
  let t = text;
  for (const [a, b] of CONTRACT) {
    t = t.replace(new RegExp(`\\b${a}\\b`, "gi"), (m) => (m[0] === m[0].toUpperCase() ? b[0].toUpperCase() + b.slice(1) : b));
  }
  return t;
}

function fixTurn(body) {
  let t = body;
  t = t.replace(/[*_`#]+/g, "").replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "");
  t = t.replace(/\s*\(([^)]*)\)/g, ", $1,").replace(/,\s*,/g, ",").replace(/,\s*([.!?])/g, "$1").replace(/[()]/g, "");
  t = numbersToWords(t);
  t = contract(t);
  t = t.replace(/!{2,}/g, "!");
  // at most one exclamation mark per turn: keep the first, soften the rest
  let seen = false;
  t = t.replace(/!/g, () => (seen ? "." : ((seen = true), "!")));
  return t.replace(/\.\.(?!\.)/g, ".").replace(/\s{2,}/g, " ").replace(/\s+([,.!?])/g, "$1").trim();
}

export function repairNarration(narration) {
  return String(narration || "").split(/\n+/).map((l) => l.trim()).filter(Boolean).map((line) => {
    const m = line.match(/^(Ava|Brian)\s*:\s*([\s\S]*)$/i);
    return m ? `${m[1][0].toUpperCase()}${m[1].slice(1).toLowerCase()}: ${fixTurn(m[2])}` : fixTurn(line);
  }).join("\n");
}

// Mutates ep; returns the number of scenes whose narration changed.
export function repairEpisode(ep) {
  let changed = 0;
  for (const s of ep.scenes || []) {
    if (!s.narration) continue;
    const fixed = repairNarration(s.narration);
    if (fixed !== s.narration) {
      s.narration = fixed;
      if (s.i18n) delete s.i18n["zh-CN"]; // translation no longer matches; re-translated by the pipeline
      changed++;
    }
  }
  return changed;
}
