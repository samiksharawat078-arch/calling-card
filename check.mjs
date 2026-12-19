// check.mjs: checks your code the way a reviewer would.
//
// Run it in this folder:
//
//     node check.mjs
//
// Each line says PASS or FAIL, and a FAIL line says what came back instead. It reads your files fresh
// every time, so just run it again after a change. The checks read your HTML and CSS as text and call your
// JavaScript functions with values of their own, so they run without a browser. You do not need to change
// this file.

import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { inspect, isDeepStrictEqual } from 'node:util';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';

const SECONDS = 5;                                // the most time one check may take
const HERE = path.dirname(fileURLToPath(import.meta.url));

// ---------------------------------------------------------------- what the checks use
const CHECKS = [];

function check(name, fn) {
  CHECKS.push({ name, fn });
}

class Failed extends Error {}

function fail(message) {
  throw new Failed(message);
}

function show(value) {
  const text = inspect(value, { depth: 5, breakLength: Infinity, maxArrayLength: 40, maxStringLength: 200 });
  return text.length > 400 ? `${text.slice(0, 400)} (and more)` : text;
}

// expect(actual, wanted): the same value, compared all the way down (arrays and objects too).
function expect(actual, wanted, what = '') {
  if (!isDeepStrictEqual(actual, wanted)) {
    fail(`${what ? `${what}: ` : ''}got ${show(actual)}, expected ${show(wanted)}`);
  }
}

// ok(test, message): fail with the message when the test is false.
function ok(test, message) {
  if (!test) fail(message);
}

// near(actual, wanted): numbers equal to within a small tolerance (for sums of decimals).
function near(actual, wanted, what = '', tolerance = 1e-6) {
  if (typeof actual !== 'number' || !(Math.abs(actual - wanted) <= tolerance)) {
    fail(`${what ? `${what}: ` : ''}got ${show(actual)}, expected ${wanted}`);
  }
}

// throws(fn, what): the call must throw an Error; gives back its message.
function throws(fn, what) {
  try {
    fn();
  } catch (err) {
    if (err instanceof Failed || isTodo(err)) throw err;
    return String(err && err.message);
  }
  return fail(`${what}: expected an error, but it gave an answer instead`);
}

// randomFrom(0.5, 0.1): a stand-in for Math.random that gives these numbers in turn, then again.
function randomFrom(...values) {
  let i = 0;
  const random = () => {
    random.calls += 1;
    const v = values[i % values.length];
    i += 1;
    return v;
  };
  random.calls = 0;
  return random;
}

// fakeStorage(): a stand-in for localStorage. Like the real one, it keeps every value as text.
function fakeStorage(start = {}) {
  const data = new Map(Object.entries(start).map(([k, v]) => [k, String(v)]));
  return {
    data,
    get length() { return data.size; },
    key: (i) => [...data.keys()][i] ?? null,
    getItem: (k) => (data.has(String(k)) ? data.get(String(k)) : null),
    setItem: (k, v) => { data.set(String(k), String(v)); },
    removeItem: (k) => { data.delete(String(k)); },
    clear: () => { data.clear(); },
  };
}

// load('./tasks.js'): your module, loaded fresh, or a message that says why it would not load.
async function load(file) {
  try {
    return await import(`${pathToFileURL(path.join(HERE, file)).href}?fresh=${Date.now()}`);
  } catch (err) {
    parentPort.postMessage({ type: 'fatal', text: `${file} could not be loaded, so no check ran.\n${describe(err)}` });
    setInterval(() => {}, 60000);              // wait here until the supervisor stops this thread
    return new Promise(() => {});
  }
}

function isTodo(err) {
  return err instanceof Error && /^TODO \d+/.test(err.message);
}

// Where an error happened in your files: "tasks.js line 42".
function whereIn(err) {
  for (const line of String(err && err.stack).split('\n')) {
    const m = line.match(/file:\/\/\/?(.+?):(\d+):\d+\)?$/);
    if (!m) continue;
    const name = path.basename(decodeURIComponent(m[1]).replace(/\?fresh=\d+$/, ''));
    if (name !== 'check.mjs') return `${name} line ${m[2]}`;
  }
  return '';
}

function describe(err) {
  if (err instanceof Failed) return err.message;
  if (isTodo(err)) return `not written yet: ${err.message}`;
  if (!(err instanceof Error)) return `your code threw ${show(err)}, not an Error`;
  const where = whereIn(err);
  let text = `${err.name}: ${err.message}${where ? ` (${where})` : ''}`;
  if (err.name === 'ReferenceError' && /\b(document|window|localStorage|requestAnimationFrame)\b/.test(err.message)) {
    text += '\nThe checks run without a page: keep code that uses the page in main.js';
  } else if (err.name === 'SyntaxError' && !where) {
    const at = String(err.stack).split('\n')[0];
    if (at.includes('file:')) text += `\nat ${at.replace(/^file:\/\/\/?/, '')}`;
  }
  return text;
}

// ---------------------------------------------------------------- reading your HTML and CSS files
// The checks read your files as text, the way a reviewer reads the source. They never open a browser, so
// what a page looks like is for you to test by hand (the test plan in the guide).

// fileText('index.html'): the text of a file in this folder, or a FAIL that says it is missing.
function fileText(file) {
  const full = path.join(HERE, file);
  if (!existsSync(full)) fail(`${file} is missing: it should be in this folder, next to check.mjs`);
  return readFileSync(full, 'utf8');
}

// fileExists('images/one.webp'), and fileSize('images/one.webp') in bytes.
function fileExists(file) {
  return existsSync(path.join(HERE, file));
}

function fileSize(file) {
  return statSync(path.join(HERE, file)).size;
}

const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source',
  'track', 'wbr']);
const RAW_TAGS = new Set(['script', 'style', 'textarea', 'title']);
const TAG_RE = /<!--[\s\S]*?(?:-->|$)|<![^>]*>|<[/]([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*([/]?)>/g;
const ATTR_RE = /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', copy: '(c)', middot: '-' };

function decode(textIn) {
  return textIn.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, name) => {
    if (name[0] === '#') {
      const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
      return Number.isFinite(code) ? String.fromCodePoint(code) : all;
    }
    return ENTITIES[name.toLowerCase()] ?? all;
  });
}

// page('index.html'): the page as a tree. Each element is { tag, attrs, children, parent, line, file }, and
// the text between tags is kept as { text } children. find(), first() and text() below work on it.
// parseHtml(text, name) does the same for HTML that is not in a file, such as what a component draws.
function page(file) {
  return parseHtml(fileText(file), file);
}

function parseHtml(source, file) {
  const starts = [0];
  for (let i = source.indexOf('\n'); i !== -1; i = source.indexOf('\n', i + 1)) starts.push(i + 1);
  const lineOf = (index) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= index) lo = mid; else hi = mid - 1;
    }
    return lo + 1;
  };
  const root = { tag: '#document', attrs: {}, children: [], parent: null, line: 1, file };
  let node = root;
  let last = 0;
  const re = new RegExp(TAG_RE.source, 'g');
  for (let m = re.exec(source); m; m = re.exec(source)) {
    if (m.index > last) node.children.push({ text: decode(source.slice(last, m.index)) });
    last = re.lastIndex;
    if (m[1]) {
      const name = m[1].toLowerCase();
      for (let n = node; n && n !== root; n = n.parent) {
        if (n.tag === name) {
          node = n.parent;
          break;
        }
      }
    } else if (m[2]) {
      const name = m[2].toLowerCase();
      const attrs = {};
      for (const a of m[3].matchAll(ATTR_RE)) attrs[a[1].toLowerCase()] = decode(a[2] ?? a[3] ?? a[4] ?? '');
      const el = { tag: name, attrs, children: [], parent: node, line: lineOf(m.index), file };
      node.children.push(el);
      if (RAW_TAGS.has(name)) {
        const close = source.toLowerCase().indexOf(`</${name}`, last);
        const end = close === -1 ? source.length : close;
        el.children.push({ text: name === 'title' || name === 'textarea' ? decode(source.slice(last, end)) : source.slice(last, end) });
        last = close === -1 ? source.length : source.indexOf('>', close) + 1;
        re.lastIndex = last;
      } else if (!VOID_TAGS.has(name) && !m[4]) {
        node = el;
      }
    }
  }
  if (last < source.length) node.children.push({ text: decode(source.slice(last)) });
  return root;
}

function parseSelector(selector) {
  const steps = [];
  let comb = ' ';
  for (const token of selector.trim().replace(/\s*>\s*/g, ' > ').split(/\s+/)) {
    if (token === '>') {
      comb = '>';
      continue;
    }
    const m = /^([a-zA-Z][\w-]*|\*)?((?:#[\w-]+|\.[\w-]+|\[[^\]]+\])*)$/.exec(token);
    if (!m) throw new Error(`check.mjs cannot read the selector "${selector}"`);
    const simple = { tag: m[1] && m[1] !== '*' ? m[1].toLowerCase() : null, id: null, classes: [], attrs: [] };
    for (const part of m[2].match(/#[\w-]+|\.[\w-]+|\[[^\]]+\]/g) || []) {
      if (part[0] === '#') simple.id = part.slice(1);
      else if (part[0] === '.') simple.classes.push(part.slice(1));
      else {
        const a = /^\[\s*([\w:-]+)\s*(?:([~^$*|]?=)\s*["']?([^"'\]]*)["']?\s*)?\]$/.exec(part);
        simple.attrs.push({ name: a[1].toLowerCase(), op: a[2] || null, value: a[3] ?? null });
      }
    }
    steps.push({ simple, comb });
    comb = ' ';
  }
  return steps;
}

function matchesSimple(el, s) {
  if (!el.tag || el.tag === '#document') return false;
  if (s.tag && el.tag !== s.tag) return false;
  if (s.id && el.attrs.id !== s.id) return false;
  const classes = (el.attrs.class || '').split(/\s+/);
  if (s.classes.some((c) => !classes.includes(c))) return false;
  return s.attrs.every(({ name, op, value }) => {
    if (!(name in el.attrs)) return false;
    const v = el.attrs[name];
    if (op === '=') return v === value;
    if (op === '^=') return v.startsWith(value);
    if (op === '$=') return v.endsWith(value);
    if (op === '*=') return v.includes(value);
    if (op === '~=') return v.split(/\s+/).includes(value);
    return true;
  });
}

function matchesAt(el, steps, i) {
  if (!matchesSimple(el, steps[i].simple)) return false;
  if (i === 0) return true;
  if (steps[i].comb === '>') return Boolean(el.parent) && matchesAt(el.parent, steps, i - 1);
  for (let p = el.parent; p; p = p.parent) if (matchesAt(p, steps, i - 1)) return true;
  return false;
}

function allElements(root) {
  const out = [];
  const walk = (n) => {
    for (const c of n.children || []) {
      if (c.tag) {
        out.push(c);
        walk(c);
      }
    }
  };
  walk(root);
  return out;
}

// find(root, 'section > h2'): every element inside root that matches, in page order. A selector is tags,
// #ids, .classes and [attributes] (also [attr="value"], ^= $= *= ~=), joined by spaces or >.
function find(root, selector) {
  const steps = parseSelector(selector);
  return allElements(root).filter((el) => matchesAt(el, steps, steps.length - 1));
}

// first(root, 'h1'): the first match, or null.
function first(root, selector) {
  return find(root, selector)[0] ?? null;
}

function rawText(n) {
  if (n.text !== undefined) return n.text;
  if (n.tag === 'script' || n.tag === 'style' || n.tag === 'template') return '';
  if (n.tag === 'br') return ' ';
  if (n.tag === 'img') return ` ${n.attrs.alt ?? ''} `;
  return n.children.map(rawText).join('');
}

// text(el): the words inside an element (with the alt text of images), runs of spaces made one.
function text(el) {
  return el ? rawText(el).replace(/\s+/g, ' ').trim() : '';
}

// at(el): "index.html line 12", for messages.
function at(el) {
  return `${el.file} line ${el.line}`;
}

// tagOf(el): a short picture of an element for messages, such as <img src="photo.webp">.
function tagOf(el) {
  const keys = ['id', 'class', 'href', 'src', 'name', 'type', 'for'].filter((k) => k in el.attrs);
  return `<${el.tag}${keys.map((k) => ` ${k}="${el.attrs[k]}"`).join('')}>`;
}

// css('style.css'): the rules of a style sheet, in order: { selectors, decls, media, line, file }. A rule
// inside @media keeps its condition in media (null outside); @keyframes and @font-face are left out.
// decls maps each property (lower case) to its last value, as written.
function css(file) {
  const source = fileText(file).replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '));
  const rules = [];
  let i = 0;
  const lineAt = (pos) => source.slice(0, pos).split('\n').length;
  const skipBlock = () => {
    let depth = 1;
    while (i < source.length && depth > 0) {
      if (source[i] === '{') depth += 1;
      else if (source[i] === '}') depth -= 1;
      i += 1;
    }
  };
  const readBlock = (media) => {
    while (i < source.length) {
      const open = source.indexOf('{', i);
      const close = source.indexOf('}', i);
      const semi = source.indexOf(';', i);
      if (close !== -1 && (open === -1 || close < open)) {
        i = close + 1;
        return;
      }
      if (open === -1) {
        i = source.length;
        return;
      }
      if (semi !== -1 && semi < open && source.slice(i, semi).trim().startsWith('@')) {
        i = semi + 1;
        continue;
      }
      const prelude = source.slice(i, open).trim();
      const line = lineAt(open);
      i = open + 1;
      if (/^@media/i.test(prelude)) {
        const inner = prelude.replace(/^@media\s*/i, '');
        readBlock(media ? `${media} and ${inner}` : inner);
        continue;
      }
      if (/^@(supports|layer|container)/i.test(prelude)) {
        readBlock(media);
        continue;
      }
      if (prelude.startsWith('@')) {
        skipBlock();
        continue;
      }
      const end = source.indexOf('}', i);
      const body = source.slice(i, end === -1 ? source.length : end);
      i = end === -1 ? source.length : end + 1;
      const decls = {};
      for (const part of body.split(';')) {
        const c = part.indexOf(':');
        if (c > 0) decls[part.slice(0, c).trim().toLowerCase()] = part.slice(c + 1).trim().replace(/\s+/g, ' ');
      }
      const selectors = prelude.split(',').map((s) => s.trim().replace(/\s+/g, ' ')).filter(Boolean);
      rules.push({ selectors, decls, media, line, file });
    }
  };
  readBlock(null);
  return rules;
}

// rulesFor(rules, '.card'): the rules whose selector list has exactly this selector.
function rulesFor(rules, selector) {
  const wanted = selector.trim().replace(/\s+/g, ' ');
  return rules.filter((r) => r.selectors.includes(wanted));
}

// prop(rules, '.card', 'display'): the last value given to a property for a selector, outside media
// queries; prop(rules, '.card', 'display', 'min-width') looks only inside media queries whose condition
// includes that text. null when it is never set.
function prop(rules, selector, property, mediaText = null) {
  let value = null;
  for (const r of rulesFor(rules, selector)) {
    const inMedia = mediaText === null ? r.media === null : r.media !== null && r.media.includes(mediaText);
    if (inMedia && property in r.decls) value = r.decls[property];
  }
  return value;
}

// ---------------------------------------------------------------- the supervisor (the first thread)
// The checks run in a second thread, so a loop that never ends can be stopped after SECONDS and the
// checks after it still run.
function runFrom(from) {
  return new Promise((resolve) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { from }, stdout: true, stderr: true });
    let total = 0;
    let passed = 0;
    let current = null;
    let logs = [];
    let timer = null;
    let settled = false;
    const finish = (stoppedAt) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      worker.terminate();
      resolve({ total, passed, stoppedAt });
    };
    const report = (good, name, detail) => {
      console.log(`  ${good ? 'PASS' : 'FAIL'}  ${name}`);
      if (detail) for (const line of detail.split('\n')) console.log(`        ${line}`);
      for (const line of logs.slice(0, 5)) console.log(`        console.log in your code: ${line}`);
      if (logs.length > 5) console.log(`        (and ${logs.length - 5} more console.log lines)`);
      logs = [];
    };
    worker.stdout.on('data', (d) => process.stdout.write(d));
    worker.stderr.on('data', (d) => process.stdout.write(d));
    worker.on('message', (m) => {
      if (m.type === 'total') total = m.n;
      if (m.type === 'done') finish(null);         // every check ran: stop the thread, even if a tool it used is open
      if (m.type === 'log') logs.push(m.text);
      if (m.type === 'fatal') {
        console.log(m.text);
        finish(null);
      }
      if (m.type === 'start') {
        current = m;
        clearTimeout(timer);
        timer = setTimeout(() => {
          report(false, m.name, `still running after ${SECONDS} seconds: look for a loop that never ends`);
          finish(m.i);
        }, SECONDS * 1000);
      }
      if (m.type === 'result') {
        clearTimeout(timer);
        current = null;
        if (m.ok) passed += 1;
        report(m.ok, m.name, m.detail);
      }
    });
    worker.on('error', (err) => {
      if (settled) return;
      if (current) {
        report(false, current.name, describe(err));
        finish(current.i);
      } else {
        console.log(describe(err));
        finish(null);
      }
    });
    worker.on('exit', () => {
      if (current && !settled) {
        report(false, current.name, 'it waited for something that never happened (a Promise that never settles?)');
        finish(current.i);
      } else {
        finish(null);
      }
    });
  });
}

if (isMainThread) {
  console.log('Checking your code\n');
  let from = 0;
  let total = 0;
  let passed = 0;
  for (;;) {
    const r = await runFrom(from);
    total = Math.max(total, r.total);
    passed += r.passed;
    if (r.stoppedAt === null) break;
    from = r.stoppedAt + 1;
  }
  if (total > 0) console.log(`\n${passed} of ${total} checks passed.`);
  process.exit(total > 0 && passed === total ? 0 : 1);
}

// ---------------------------------------------------------------- the checks (the second thread)
for (const level of ['log', 'info', 'warn', 'error', 'debug']) {
  console[level] = (...args) => parentPort.postMessage({
    type: 'log', text: args.map((a) => (typeof a === 'string' ? a : show(a))).join(' ').slice(0, 300),
  });
}

// The profile page: index.html and style.css, read the way a reviewer reads them.
const PAGE = 'index.html';
const SHEET = 'style.css';
const SECTIONS = ['about', 'skills', 'projects', 'contact'];
const TODO_OF = { about: 'it came with the starter', skills: 'TODO 2', projects: 'TODO 3', contact: 'TODO 4' };
const SECTIONING = new Set(['article', 'aside', 'main', 'nav', 'section']);

const html = () => page(PAGE);
const sheet = () => css(SHEET);

// Elements of the whole page, not the header of an article or the like.
function pageLevel(doc, tag) {
  return find(doc, `body ${tag}`).filter((el) => {
    for (let p = el.parent; p && p.tag !== 'body'; p = p.parent) if (SECTIONING.has(p.tag)) return false;
    return true;
  });
}

function relList(a) {
  return (a.attrs.rel || '').toLowerCase().split(/\s+/);
}

// ---------------------------------------------------------------- the head (TODO 1)
check('index.html starts with <!doctype html>, and the head starts with <meta charset="utf-8">', () => {
  ok(/^\s*<!doctype html>/i.test(fileText(PAGE)), 'the first line of index.html should be <!doctype html>');
  const head = first(html(), 'head');
  ok(head, 'index.html has no <head>');
  const firstTag = head.children.find((c) => c.tag);
  ok(firstTag && firstTag.tag === 'meta' && /^utf-8$/i.test(firstTag.attrs.charset || ''),
    'the first tag in the head should be <meta charset="utf-8">');
});

check('the html element says the language of the page, such as lang="en"', () => {
  const root = first(html(), 'html');
  ok(root && /^[a-z]{2,3}(-[A-Za-z0-9]+)*$/.test(root.attrs.lang || ''),
    '<html> has no lang yet: write <html lang="en"> (TODO 1)');
});

check('a viewport meta tag lets phones show the page at its real width', () => {
  const meta = first(html(), 'meta[name="viewport"]');
  ok(meta, 'no <meta name="viewport"> in the head yet (TODO 1)');
  const content = (meta.attrs.content || '').replace(/\s+/g, '');
  ok(content.includes('width=device-width'), `the viewport says "${meta.attrs.content}": it needs width=device-width`);
  ok(!/user-scalable=(no|0)|maximum-scale=1(\.0*)?(,|$)/.test(content),
    'let people zoom: take out user-scalable=no and maximum-scale=1');
});

check('the title names you and what you do, in 60 characters or fewer', () => {
  const t = text(first(html(), 'head title'));
  ok(t && t.toLowerCase() !== 'document', `the title is "${t}": put your name and what you do (TODO 1)`);
  ok(t.split(' ').length >= 2, `"${t}" is one word: add what you do, such as "Kavya Menon - web developer"`);
  ok(t.length <= 60, `the title is ${t.length} characters: search results cut it after about 60`);
});

check('a meta description of 50 to 160 characters, for search results', () => {
  const meta = first(html(), 'meta[name="description"]');
  ok(meta, 'no <meta name="description"> in the head yet (TODO 1)');
  const n = (meta.attrs.content || '').trim().length;
  ok(n >= 50 && n <= 160, `the description is ${n} characters: aim for 50 to 160`);
});

check('the head links style.css, and the file is there', () => {
  const links = find(html(), 'head link[rel="stylesheet"]');
  ok(links.length > 0, 'no <link rel="stylesheet" href="style.css"> in the head yet (TODO 1)');
  for (const l of links) {
    const href = l.attrs.href || '';
    if (/^https?:/.test(href)) continue;
    ok(fileExists(href), `${at(l)}: there is no file ${href} in this folder (check the spelling and the capitals)`);
  }
});

// ---------------------------------------------------------------- the body (TODOs 2 to 5)
check('one header, one nav, one main and one footer: the landmarks of the page', () => {
  const doc = html();
  for (const tag of ['header', 'nav', 'main', 'footer']) {
    const n = pageLevel(doc, tag).length;
    ok(n > 0, `no <${tag}> yet${tag === 'footer' ? ' (TODO 5)' : ''}`);
    ok(n === 1, `found ${n} <${tag}> elements for the page: keep one`);
  }
});

check('exactly one h1, the name at the top of the page, inside the header', () => {
  const doc = html();
  const h1s = find(doc, 'h1');
  ok(h1s.length === 1, `found ${h1s.length} h1 elements: a page has one, its main title`);
  ok(find(doc, 'header h1').length === 1, `${at(h1s[0])}: the h1 should be inside the header`);
});

check('headings go down one level at a time: after an h2 comes an h3, not an h4', () => {
  let level = 0;
  for (const h of find(html(), 'body *').filter((el) => /^h[1-6]$/.test(el.tag))) {
    const n = Number(h.tag[1]);
    ok(n <= level + 1, `${at(h)}: <${h.tag}> "${text(h)}" comes after an h${level}: make it an h${level + 1}`);
    level = n;
  }
});

check('main has four sections, each with its id and an h2 first: about, skills, projects, contact', () => {
  const doc = html();
  for (const id of SECTIONS) {
    const s = first(doc, `main section#${id}`);
    ok(s, `no <section id="${id}"> in main yet (${TODO_OF[id]})`);
    const firstTag = s.children.find((c) => c.tag);
    ok(firstTag && firstTag.tag === 'h2', `${at(s)}: section#${id} should start with its <h2>`);
  }
});

check('every link in the nav goes to a part of the page that exists', () => {
  const doc = html();
  const links = find(doc, 'nav a');
  ok(links.length >= 4, `the nav has ${links.length} links: it needs one for each section`);
  for (const a of links) {
    const id = (a.attrs.href || '').replace(/^#/, '');
    ok(first(doc, `[id="${id}"]`), `${at(a)}: ${a.attrs.href} goes nowhere yet: nothing has id="${id}" (${TODO_OF[id] || 'check the spelling'})`);
  }
});

check('skills: a list of at least six skills', () => {
  const s = first(html(), 'section#skills');
  ok(s, 'no section#skills yet (TODO 2)');
  const items = [...find(s, 'ul li'), ...find(s, 'ol li')];
  ok(items.length >= 6, `the skills list has ${items.length} items: list at least six (TODO 2)`);
  ok(items.every((li) => text(li).length > 0), 'one of the skills is empty');
});

check('projects: at least three, each an article with a picture, an h3, a sentence and a link', () => {
  const s = first(html(), 'section#projects');
  ok(s, 'no section#projects yet (TODO 3)');
  const cards = find(s, 'article');
  ok(cards.length >= 3, `section#projects has ${cards.length} articles: show at least three projects (TODO 3)`);
  for (const card of cards) {
    const name = text(first(card, 'h3')) || 'a project';
    ok(first(card, 'h3'), `${at(card)}: this project has no <h3> with its name`);
    ok(first(card, 'img'), `${at(card)}: "${name}" has no picture`);
    ok(find(card, 'p').some((p) => text(p).length >= 20), `${at(card)}: "${name}" needs a sentence about what it does`);
    ok(first(card, 'a[href]'), `${at(card)}: "${name}" has no link to the project or its code`);
  }
});

check('every image has alt text that says what it shows (alt="" only for decoration)', () => {
  for (const img of find(html(), 'img')) {
    ok('alt' in img.attrs, `${at(img)}: ${tagOf(img)} has no alt: describe what it shows, or alt="" if it is only decoration`);
    const alt = img.attrs.alt.trim();
    ok(!/\.(png|jpe?g|gif|svg|webp|avif)$/i.test(alt), `${at(img)}: alt="${alt}" is a file name: say what the picture shows`);
    ok(!/^(image|photo|picture|img|screenshot|logo)$/i.test(alt), `${at(img)}: alt="${alt}" says nothing: say what the picture shows`);
  }
});

check('every image has width and height, so the page does not jump while pictures load', () => {
  for (const img of find(html(), 'img')) {
    ok(/^\d+$/.test(img.attrs.width || '') && /^\d+$/.test(img.attrs.height || ''),
      `${at(img)}: ${tagOf(img)} needs width and height: the size of the picture in pixels`);
  }
});

check('contact: an email link and at least two other links', () => {
  const s = first(html(), 'section#contact');
  ok(s, 'no section#contact yet (TODO 4)');
  const links = find(s, 'a[href]');
  ok(links.some((a) => /^mailto:[^@\s]+@[^@\s]+\.[^@\s]+$/i.test(a.attrs.href)),
    'no email link such as <a href="mailto:you@example.com"> in the contact section (TODO 4)');
  ok(links.filter((a) => !a.attrs.href.startsWith('mailto:')).length >= 2,
    'add at least two more links, such as GitHub and LinkedIn (TODO 4)');
});

check('every link has words a screen reader can say, and a link to a new tab has rel="noopener"', () => {
  for (const a of find(html(), 'a')) {
    const words = text(a) || (a.attrs['aria-label'] || '').trim();
    ok(words, `${at(a)}: ${tagOf(a)} has no words: a screen reader would only say "link"`);
    ok(!/^(click here|here|link|read more|more)$/i.test(words), `${at(a)}: "${words}" does not say where the link goes`);
    if (a.attrs.target === '_blank') {
      ok(relList(a).some((r) => r === 'noopener' || r === 'noreferrer'),
        `${at(a)}: ${tagOf(a)} opens a new tab, so add rel="noopener"`);
    }
  }
});

check('the footer has a link back to the top of the page', () => {
  const doc = html();
  const footer = pageLevel(doc, 'footer')[0];
  ok(footer, 'no <footer> yet (TODO 5)');
  const back = find(footer, 'a').find((a) => (a.attrs.href || '').startsWith('#'));
  ok(back, 'the footer has no link such as <a href="#top">Back to top</a> (TODO 5)');
  const id = back.attrs.href.slice(1);
  ok(id && first(doc, `[id="${id}"]`), `${at(back)}: ${back.attrs.href} goes nowhere: nothing has id="${id}"`);
});

check('no style attributes: the looks of the page live in style.css', () => {
  const styled = find(html(), '[style]');
  if (styled.length) fail(`${at(styled[0])}: ${tagOf(styled[0])} has a style attribute: move that into style.css`);
});

// ---------------------------------------------------------------- style.css (TODOs 6 to 8)
check('style.css names at least three colours in :root and uses them with var()', () => {
  const rules = sheet();
  const names = rulesFor(rules, ':root').flatMap((r) => Object.keys(r.decls)).filter((p) => p.startsWith('--'));
  ok(names.length >= 3, `:root has ${names.length} custom properties: name at least three, such as --ink (TODO 6)`);
  const values = rules.flatMap((r) => Object.values(r.decls)).join(' ');
  const used = names.filter((n) => values.includes(`var(${n}`));
  ok(used.length >= 3, `only ${used.length} of your custom properties are used: use them in the rules with var(--ink) and so on`);
});

check('body sets a font-family and a line-height of at least 1.4', () => {
  const rules = sheet();
  ok(prop(rules, 'body', 'font-family') || prop(rules, 'body', 'font'), 'body has no font-family yet (TODO 6)');
  const lh = prop(rules, 'body', 'line-height') || '';
  const value = lh.endsWith('%') ? Number.parseFloat(lh) / 100 : Number(lh);
  ok(Number.isFinite(value) && value >= 1.4,
    lh ? `body has line-height: ${lh}: use a number without a unit, 1.4 or more, such as 1.6` : 'body has no line-height yet (TODO 6)');
});

check('lines stay easy to read: main has a max-width of 75ch or less', () => {
  const rules = sheet().filter((r) => r.media === null && r.selectors.includes('main') && r.decls['max-width']);
  ok(rules.length > 0, 'main has no max-width yet: lines that run across a wide screen are hard to read (TODO 7)');
  const value = rules[rules.length - 1].decls['max-width'];
  const m = /^([\d.]+)(ch|rem|em|px)$/.exec(value);
  const limit = { ch: 75, rem: 48, em: 48, px: 800 };
  ok(m && Number(m[1]) <= limit[m[2]], `main has max-width: ${value}: keep it at 75ch or less (about 48rem)`);
});

check('the skills list wraps onto new lines: display: flex and flex-wrap: wrap', () => {
  const rules = sheet();
  ok(prop(rules, '.skills', 'display') === 'flex', '.skills is not display: flex yet (TODO 7)');
  const wrap = prop(rules, '.skills', 'flex-wrap') || prop(rules, '.skills', 'flex-flow') || '';
  ok(/(^|\s)wrap$/.test(wrap), '.skills needs flex-wrap: wrap, or the chips run off a small screen (TODO 7)');
});

check('the projects sit in a grid that fits the width: repeat(auto-fit, minmax(...))', () => {
  const rules = sheet();
  ok(prop(rules, '.projects', 'display') === 'grid', '.projects is not display: grid yet (TODO 7)');
  const cols = prop(rules, '.projects', 'grid-template-columns') || '';
  ok(/repeat\(\s*auto-(fit|fill)\s*,\s*minmax\(/.test(cols),
    `.projects has grid-template-columns: ${cols || 'nothing'}: use repeat(auto-fit, minmax(16rem, 1fr)) (TODO 7)`);
});

check('pictures shrink on small screens: img has max-width: 100% and height: auto', () => {
  const rules = sheet();
  ok(prop(rules, 'img', 'max-width') === '100%', 'img has no max-width: 100% yet (TODO 8)');
  ok(prop(rules, 'img', 'height') === 'auto', 'img needs height: auto too, so pictures keep their shape (TODO 8)');
});

check('a mobile-first media query, @media (min-width: ...), changes the layout on wider screens', () => {
  const wide = sheet().filter((r) => r.media && r.media.includes('min-width'));
  ok(wide.length > 0, 'no @media (min-width: ...) rules yet (TODO 8)');
});

check('keyboard focus shows: a :focus-visible rule with an outline, and no outline: none on its own', () => {
  const rules = sheet();
  const shown = rules.filter((r) => r.selectors.some((s) => s.includes(':focus-visible'))
    && r.decls.outline && !/^(none|0)$/.test(r.decls.outline));
  ok(shown.length > 0, 'no :focus-visible rule with an outline yet (TODO 8)');
  const hidden = rules.find((r) => /^(none|0)$/.test(r.decls.outline || '')
    && !r.selectors.every((s) => s.includes(':not(:focus-visible)')));
  if (hidden) fail(`style.css line ${hidden.line}: outline: none hides where the keyboard is: style :focus-visible instead`);
});

check('no fixed widths over 360px outside media queries, so nothing sticks out on a phone', () => {
  for (const r of sheet()) {
    if (r.media) continue;
    for (const p of ['width', 'min-width']) {
      const m = /^([\d.]+)px$/.exec(r.decls[p] || '');
      if (m && Number(m[1]) > 360) {
        fail(`style.css line ${r.line}: ${r.selectors.join(', ')} has ${p}: ${r.decls[p]}: use max-width, % or rem`);
      }
    }
  }
});

parentPort.postMessage({ type: 'total', n: CHECKS.length });
for (let i = workerData.from; i < CHECKS.length; i += 1) {
  const { name, fn } = CHECKS[i];
  parentPort.postMessage({ type: 'start', i, name });
  let detail = null;
  try {
    await fn();
  } catch (err) {
    detail = describe(err);
  }
  parentPort.postMessage({ type: 'result', i, name, ok: detail === null, detail });
}
parentPort.postMessage({ type: 'done' });
