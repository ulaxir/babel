import '@fontsource/eb-garamond/latin-400.css';
import '@fontsource/eb-garamond/latin-500.css';
import '@fontsource/eb-garamond/latin-400-italic.css';
import './style.css';
import { pageText, findPage, normalize, placeText, spineTitle, shortHex, SHELVES, VOLUMES, PAGES, COLS } from './babel.js';
import { STRINGS } from './i18n.js';
import { createLibrary } from './scene.js';

const $ = id => document.getElementById(id);

// ---------- Language ----------
const stored = (() => { try { return localStorage.getItem('lang'); } catch { return null; } })();
const fromUrl = new URLSearchParams(location.search).get('lang');
let lang = [fromUrl, stored].find(l => l in STRINGS) || (navigator.language?.startsWith('es') ? 'es' : 'en');
const t = (key, vars = {}) => STRINGS[lang][key].replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');

function applyLang() {
  document.documentElement.lang = lang;
  document.title = t('pageTitle');
  document.querySelector('meta[name=description]').content = t('description');
  for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of document.querySelectorAll('[data-i18n-placeholder]')) el.placeholder = t(el.dataset.i18nPlaceholder);
  for (const el of document.querySelectorAll('[data-i18n-label]')) el.setAttribute('aria-label', t(el.dataset.i18nLabel));
  showHex();
  preview();
  if (cur) $('rWhere').textContent = label(cur);
  if (found) showResult();
}
$('lang').onclick = () => {
  lang = lang === 'es' ? 'en' : 'es';
  try { localStorage.setItem('lang', lang); } catch { /* private mode */ }
  applyLang();
};

const label = a => t('label', { w: a.wall + 1, s: a.shelf + 1, v: a.volume + 1 });
const addrOf = id => ({ wall: Math.floor(id / (SHELVES * VOLUMES)), shelf: Math.floor(id / VOLUMES) % SHELVES, volume: id % VOLUMES });
const idOf = a => (a.wall * SHELVES + a.shelf) * VOLUMES + a.volume;
const digits = hex => hex.toString().length.toLocaleString(lang);

// ---------- Shareable links: #b=<hex base 36>-wall-shelf-volume-page[-from-to] ----------
function parseBase36(s) {
  let n = 0n;
  for (const c of s) n = n * 36n + BigInt(parseInt(c, 36));
  return n;
}
function bookHash(a) {
  const hl = a.hl && a.hl.page === a.page ? `-${a.hl.from}-${a.hl.to}` : '';
  return `#b=${a.hex.toString(36)}-${a.wall + 1}-${a.shelf + 1}-${a.volume + 1}-${a.page + 1}${hl}`;
}
function readHash() {
  const m = location.hash.match(/^#b=([0-9a-z]{1,4000})-([1-4])-([1-5])-(\d{1,2})-(\d{1,3})(?:-(\d{1,4})-(\d{1,4}))?$/);
  if (!m) return null;
  const [volume, page] = [+m[4] - 1, +m[5] - 1];
  if (volume >= VOLUMES || page >= PAGES) return null;
  const a = { hex: parseBase36(m[1]), wall: +m[2] - 1, shelf: +m[3] - 1, volume, page };
  if (m[6]) a.hl = { page, from: +m[6], to: +m[7] };
  return a;
}

// ---------- Scene ----------
let library;
try {
  library = createLibrary($('scene'), {
    onHexChange: showHex,
    onPick: id => openBook({ hex: library.hex, ...addrOf(id), page: 0 }),
    onHover: (id, x, y) => {
      const tip = $('tip');
      tip.hidden = id < 0;
      if (id >= 0) {
        tip.textContent = label(addrOf(id));
        tip.style.transform = `translate(${x + 16}px, ${y + 18}px)`;
      }
    },
    onProgress: p => { $('bar').style.transform = `scaleX(${p})`; },
  });
} catch (err) {
  console.error(err);
  $('loading-text').textContent = t('noWebgl');
  $('bar').parentElement.hidden = true;
}

function showHex(hex = library?.hex) {
  if (hex === undefined) return;
  const s = shortHex(hex);
  $('hex').textContent = s;
  $('hex').title = s.includes('…') ? t('bigHex', { d: digits(hex) }) : '';
}

$('up').onclick = () => library?.go(1);
$('down').onclick = () => library?.go(-1);
$('random').onclick = () => library?.setHex(BigInt(Math.floor(Math.random() * 1e15)));
addEventListener('keydown', e => {
  if (document.querySelector('dialog[open]') || e.target.matches('input, textarea')) return;
  if (e.key === 'PageUp') library?.go(1);
  if (e.key === 'PageDown') library?.go(-1);
});

// ---------- Reader ----------
const reader = $('reader');
let cur = null;

function openBook(a) {
  cur = a;
  $('rTitle').textContent = spineTitle(a.hex, idOf(a));
  $('rWhere').textContent = label(a);
  renderPage();
  if (!reader.open) reader.showModal();
}
function renderPage() {
  const text = pageText(cur);
  const hl = cur.hl && cur.hl.page === cur.page ? cur.hl : null;
  // The text only contains a-z, space, comma and period, so it is safe as HTML.
  let html = '';
  for (let i = 0; i < text.length; i++) {
    if (i && i % COLS === 0) html += '\n';
    if (hl && i === hl.from) html += '<mark>';
    html += text[i];
    if (hl && i === hl.to - 1) html += '</mark>';
  }
  const pre = $('page');
  pre.innerHTML = html;
  pre.scrollTop = pre.scrollLeft = 0;
  if (hl) requestAnimationFrame(() => {
    const mk = pre.querySelector('mark');
    if (!mk) return;
    pre.scrollTop = mk.offsetTop - pre.offsetTop - pre.clientHeight / 2;
    pre.scrollLeft = mk.offsetLeft - pre.offsetLeft - pre.clientWidth / 3;
  });
  $('pnum').value = cur.page + 1;
  $('status').textContent = '';
  history.replaceState(null, '', bookHash(cur));
}
const turn = p => { cur.page = ((p % PAGES) + PAGES) % PAGES; renderPage(); };
$('prev').onclick = () => turn(cur.page - 1);
$('next').onclick = () => turn(cur.page + 1);
$('rand').onclick = () => turn(Math.floor(Math.random() * PAGES));
$('pnum').onchange = e => {
  const n = parseInt(e.target.value, 10);
  if (n >= 1 && n <= PAGES) turn(n - 1); else e.target.value = cur.page + 1;
};
$('rclose').onclick = () => reader.close();
reader.addEventListener('close', () => { cur = null; history.replaceState(null, '', location.pathname + location.search); });
reader.addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') return;
  if (e.key === 'ArrowLeft') turn(cur.page - 1);
  if (e.key === 'ArrowRight') turn(cur.page + 1);
});
async function copy(text, ok) {
  try { await navigator.clipboard.writeText(text); $('status').textContent = t(ok); } catch { $('status').textContent = t('copyFail'); }
}
$('copy').onclick = () => copy(pageText(cur).match(/.{1,80}/g).join('\n'), 'copiedPage');
$('share').onclick = () => copy(location.href, 'copiedLink');

// ---------- Search ----------
const search = $('search');
let found = null;
$('find').onclick = () => { search.showModal(); $('q').focus(); };
$('sclose').onclick = () => search.close();
function preview() {
  const n = normalize($('q').value);
  $('norm').textContent = n ? t('normAs', { t: n }) : t('normHelp');
}
$('q').addEventListener('input', preview);
const mode = () => search.querySelector('input[name=mode]:checked').value;

function showResult() {
  const out = $('result');
  out.hidden = false;
  out.replaceChildren();
  const p = document.createElement('p');
  p.textContent = t('foundAt', { hex: shortHex(found.hex), d: digits(found.hex), label: label(found), p: found.page + 1 });
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'primary';
  b.textContent = t('goBook');
  b.onclick = goToFound;
  const note = document.createElement('small');
  note.textContent = t(found.mode === 'noise' ? 'noiseNote' : 'blankNote');
  out.append(p, b, note);
  return b;
}
$('sform').addEventListener('submit', e => {
  e.preventDefault();
  const text = normalize($('q').value);
  const out = $('result');
  out.hidden = false;
  if (!text.trim()) { out.textContent = t('empty'); return; }
  out.textContent = t('searching');
  setTimeout(() => {
    const m = mode();
    const { page, pos } = placeText(text, m);
    const a = findPage(page);
    found = { ...a, mode: m, hl: { page: a.page, from: pos, to: pos + text.length } };
    showResult().focus();
  }, 30);
});
function goToFound() {
  const { mode: _, ...a } = found;
  search.close();
  library?.setHex(a.hex);
  library?.mark(a.hex, idOf(a));
  library?.faceBook(idOf(a));
  openBook(a);
}

// ---------- Start ----------
applyLang();
if (library) {
  const fromLink = readHash();
  library.ready.then(() => {
    library.start(fromLink ? fromLink.hex : BigInt(Math.floor(Math.random() * 1e15)));
    $('loading').classList.add('done');
    if (fromLink) {
      library.mark(fromLink.hex, idOf(fromLink));
      library.faceBook(idOf(fromLink));
      openBook(fromLink);
    }
  });
  addEventListener('hashchange', () => {
    const a = readHash();
    if (!a) return;
    if (a.hex !== library.hex) library.setHex(a.hex);
    library.mark(a.hex, idOf(a));
    library.faceBook(idOf(a));
    openBook(a);
  });
}
