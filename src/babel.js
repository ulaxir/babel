// The mathematics of the library.
//
// Every page has an address (hexagon, wall, shelf, volume, page). A reversible
// function turns an address into the text of its page, and a text back into
// its address. Nothing is stored: searching is a calculation, not a walk.

export const ALPHABET = 'abcdefghijklmnopqrstuvwxyz ,.'; // 26 letters, space, comma, period
export const LINES = 40;
export const COLS = 80;
export const LEN = LINES * COLS;
export const WALLS = 4;
export const SHELVES = 5;
export const VOLUMES = 32;
export const PAGES = 410;

const BASE = ALPHABET.length;           // 29, a prime
const M = BigInt(BASE) ** BigInt(LEN);  // number of distinct pages
const CHUNK_DIGITS = 10;
const CHUNK = BigInt(BASE) ** BigInt(CHUNK_DIGITS);
const DIGITS = '0123456789abcdefghijklmnopqrs'; // BigInt.toString(29) digits
const DIGIT_VALUE = Object.fromEntries([...DIGITS].map((c, i) => [c, i]));
const SYMBOL_VALUE = Object.fromEntries([...ALPHABET].map((c, i) => [c, i]));

// Seeded pseudo-random generator (mulberry32): same seed, same sequence.
export function rng(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const mod = (a, m) => ((a % m) + m) % m;

function toDigits(x) {
  const s = x.toString(BASE).padStart(LEN, '0');
  const d = new Uint8Array(LEN);
  for (let i = 0; i < LEN; i++) d[i] = DIGIT_VALUE[s[i]];
  return d;
}

function fromDigits(d) {
  let acc = 0n;
  for (let i = 0; i < LEN; i += CHUNK_DIGITS) {
    let c = 0;
    for (let j = i; j < i + CHUNK_DIGITS; j++) c = c * BASE + d[j];
    acc = acc * CHUNK + BigInt(c);
  }
  return acc;
}

// Fixed keys: the library is the same for everyone, forever.
const key = rng(1941);
const randomDigits = () => Uint8Array.from({ length: LEN }, () => Math.floor(key() * BASE));
const S = randomDigits();
const T = randomDigits();
const aDigits = randomDigits();
const bDigits = randomDigits();
if (aDigits[LEN - 1] === 0) aDigits[LEN - 1] = 1; // A must not be divisible by 29 to be invertible
const A = fromDigits(aDigits);
const B = fromDigits(bDigits);
let A_INVERSE = null;

function modInverse(a, m) {
  let [r0, r1, s0, s1] = [a, m, 1n, 0n];
  while (r1) {
    const q = r0 / r1;
    [r0, r1] = [r1, r0 - q * r1];
    [s0, s1] = [s1, s0 - q * s1];
  }
  return mod(s0, m);
}

// Diffusion: every symbol ends up depending on every other one,
// so neighbouring pages look nothing alike. Both passes are reversible.
function diffuse(d) {
  let p = 0;
  for (let i = 0; i < LEN; i++) { d[i] = (d[i] + 7 * p + S[i]) % BASE; p = d[i]; }
  p = 0;
  for (let i = LEN - 1; i >= 0; i--) { d[i] = (d[i] + 11 * p + T[i]) % BASE; p = d[i]; }
}

function undiffuse(e) {
  for (let i = 0; i < LEN; i++) {
    const next = i + 1 < LEN ? e[i + 1] : 0;
    e[i] = mod(e[i] - 11 * next - T[i], BASE);
  }
  for (let i = LEN - 1; i >= 0; i--) {
    const prev = i > 0 ? e[i - 1] : 0;
    e[i] = mod(e[i] - 7 * prev - S[i], BASE);
  }
}

export function addressToIndex({ hex, wall, shelf, volume, page }) {
  return (((BigInt(hex) * 4n + BigInt(wall)) * 5n + BigInt(shelf)) * 32n + BigInt(volume)) * 410n + BigInt(page);
}

export function indexToAddress(n) {
  const page = Number(n % 410n); n /= 410n;
  const volume = Number(n % 32n); n /= 32n;
  const shelf = Number(n % 5n); n /= 5n;
  const wall = Number(n % 4n); n /= 4n;
  return { hex: n, wall, shelf, volume, page };
}

/** Address → the 3200 symbols of its page. */
export function pageText(address) {
  const d = toDigits(mod(addressToIndex(address) * A + B, M));
  diffuse(d);
  let s = '';
  for (let i = 0; i < LEN; i++) s += ALPHABET[d[i]];
  return s;
}

/** A full page of 3200 symbols → its address. */
export function findPage(text) {
  if (text.length !== LEN) throw new Error(`A page has exactly ${LEN} symbols`);
  const d = Uint8Array.from(text, c => SYMBOL_VALUE[c]);
  undiffuse(d);
  A_INVERSE ??= modInverse(A, M);
  return indexToAddress(mod((fromDigits(d) - B) * A_INVERSE, M));
}

/** Turns any text into the library's alphabet. */
export function normalize(s) {
  return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[\n\t]/g, ' ')
    .replace(/[;:]/g, ',')
    .replace(/[!?]/g, '.')
    .replace(/[^a-z ,.]/g, '')
    .slice(0, LEN);
}

/** Places a text on a page, among random symbols or alone with spaces. */
export function placeText(text, mode, random = Math.random) {
  if (mode === 'blank') return { page: text.padEnd(LEN, ' '), pos: 0 };
  const pos = Math.floor(random() * (LEN - text.length + 1));
  let page = '';
  for (let i = 0; i < LEN; i++) {
    page += i >= pos && i < pos + text.length ? text[i - pos] : ALPHABET[Math.floor(random() * BASE)];
  }
  return { page, pos };
}

// ---------- Book appearance (decorative, not part of the bijection) ----------

const mix32 = (a, b) => {
  const h = Math.imul(a ^ Math.imul(b + 0x9e3779b1, 0x85ebca6b), 0xc2b2ae35);
  return (h ^ (h >>> 16)) | 0;
};
const hexSeed = hex => Number(mod(BigInt(hex), 4294967291n));

export const bookSeed = (hex, id) => mix32(hexSeed(hex), id);

/** The title on a book's spine. As in the story, it says nothing about the content. */
export function spineTitle(hex, id) {
  const r = rng(bookSeed(hex, id) ^ 0x5bd1e995);
  const letters = 'abcdefghijklmnopqrstuvwxyz';
  const n = 4 + Math.floor(r() * 9);
  let s = '';
  for (let i = 0; i < n; i++) s += i && r() < 0.18 ? ' ' : letters[Math.floor(r() * 26)];
  return s.replace(/ +/g, ' ').trim();
}

/** Short form of a hexagon number for display. */
export function shortHex(hex) {
  const s = BigInt(hex).toString(36);
  return s.length > 16 ? `${s.slice(0, 7)}…${s.slice(-7)}` : s;
}
