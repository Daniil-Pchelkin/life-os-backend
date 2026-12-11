"""Загрузка приложения целиком: главный скрипт index.html в фейковом DOM.

Зачем это нужно. Половина интерфейса рисуется главным inline-скриптом
(шапка, курсы, здоровье, профиль, коуч, сон). Если этот скрипт падает на
первой же ошибочной строке (например, обращается к узлу, которого больше
нет в разметке), приложение выглядит «недогруженным»: часть панелей пустая,
и пользователь видит только то, что успели нарисовать js-модули.

Проверка воспроизводит браузер честно:
  * узлы создаются ровно для тех id, что есть в настоящем index.html;
  * id, которых нет, — null (ровно как в браузере);
  * отложенные колбэки (setTimeout) тоже прогоняются, чтобы поймать
    падения не только в первой итерации.

Плюс проверяется, что renderAll() изолирует разделы друг от друга:
падение одного раздела не должно валить отрисовку остальных.

Итог печатается строкой «ЗАГРУЗКА ПРИЛОЖЕНИЯ: ВСЕ N ПРОВЕРОК ПРОШЛИ».
"""
from __future__ import annotations

import os
import re
import subprocess
import sys
from pathlib import Path

NODE = os.environ.get("NODE_BIN") or r"C:\Users\Daniil\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
FRONT = Path(__file__).parent.parent / "life-os-frontend"

RUNNER = r"""
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const ROOT = process.env.PROJ_ROOT;
const code = fs.readFileSync(process.env.INLINE_FILE, 'utf8');
const htmlSrc = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond, detail });
}

/* ---------- мини-DOM ---------- */
function makeEl(id, tag) {
  const cls = new Set();
  const el = {
    id, tagName: (tag || 'div').toUpperCase(),
    children: [], style: {}, dataset: {}, attributes: {}, handlers: {},
    _html: '', textContent: '', innerText: '', value: '', checked: false,
    hidden: false, disabled: false, parentNode: null, files: null, title: '',
    classList: {
      add(c) { cls.add(c); }, remove(c) { cls.delete(c); },
      toggle(c, on) { if (on === undefined) { cls.has(c) ? cls.delete(c) : cls.add(c); } else { on ? cls.add(c) : cls.delete(c); } },
      contains(c) { return cls.has(c); },
    },
    get innerHTML() { return this._html; },
    set innerHTML(v) { this._html = String(v == null ? '' : v); },
    appendChild(c) { this.children.push(c); if (c) c.parentNode = this; return c; },
    insertBefore(c, ref) { const i = this.children.indexOf(ref); if (i >= 0) this.children.splice(i, 0, c); else this.children.push(c); if (c) c.parentNode = this; return c; },
    removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); if (c) c.parentNode = null; return c; },
    replaceChild(n, o) { const i = this.children.indexOf(o); if (i >= 0) this.children[i] = n; return o; },
    remove() { if (this.parentNode) this.parentNode.removeChild(this); },
    setAttribute(k, v) { this.attributes[k] = String(v); },
    getAttribute(k) { return this.attributes[k] === undefined ? null : this.attributes[k]; },
    removeAttribute(k) { delete this.attributes[k]; },
    hasAttribute(k) { return this.attributes[k] !== undefined; },
    addEventListener(t, fn) { (this.handlers[t] = this.handlers[t] || []).push(fn); },
    removeEventListener() {}, dispatchEvent() { return true; },
    querySelector(sel) { return doc.querySelector(sel); }, querySelectorAll() { return []; },
    getElementsByTagName() { return []; }, closest() { return null; },
    focus() {}, blur() {}, click() {}, scrollIntoView() {}, insertAdjacentHTML() {},
    getBoundingClientRect() { return { top: 0, left: 0, width: 390, height: 844 }; },
    getContext() { return null; },
    get firstChild() { return this.children[0] || null; },
    get lastChild() { return this.children[this.children.length - 1] || null; },
    get nextSibling() { if (!this.parentNode) return null; const a = this.parentNode.children; return a[a.indexOf(this) + 1] || null; },
  };
  return el;
}

const realIds = new Set();
let m;
const idRe = /\sid=["']([A-Za-z0-9_-]+)["']/g;
while ((m = idRe.exec(htmlSrc))) realIds.add(m[1]);

const body = makeEl('body', 'body');
const head = makeEl('head', 'head');
const els = {};
const sections = {};
const panels = {};

const doc = {
  body, head, documentElement: makeEl('html', 'html'), readyState: 'complete',
  activeElement: null, title: 'Synapse',
  createElement(t) { return makeEl('', t); },
  createTextNode(t) { return { nodeValue: String(t), textContent: String(t) }; },
  createDocumentFragment() { return makeEl('', 'fragment'); },
  getElementById(id) {
    if (els[id]) return els[id];
    if (id && id.indexOf('view-') === 0) {
      const name = id.slice(5);
      if (realIds.has(id)) { sections[name] = makeEl(id, 'section'); return sections[name]; }
      return null;
    }
    if (id && /-panel$/.test(id)) {
      const name = id.replace(/-panel$/, '');
      if (realIds.has(id)) { panels[name] = makeEl(id, 'div'); return panels[name]; }
      return null;
    }
    if (!realIds.has(id)) return null;
    els[id] = makeEl(id, 'div');
    return els[id];
  },
  querySelector(sel) {
    if (typeof sel !== 'string') return null;
    if (sel === '.bottom-dock') { if (!els['__dock']) { els['__dock'] = makeEl('', 'nav'); body.appendChild(els['__dock']); } return els['__dock']; }
    if (sel === 'body') return body;
    if (sel.charAt(0) === '#') return doc.getElementById(sel.slice(1));
    if (sel.indexOf('meta[name=') === 0) return { getAttribute: () => null };
    return null;
  },
  querySelectorAll() { return []; }, getElementsByTagName() { return []; },
  getElementsByClassName() { return []; },
  addEventListener() {}, removeEventListener() {}, dispatchEvent() { return true; },
  execCommand() {},
};
body.appendChild(head);

const errors = [];
const timers = [];
const sandbox = {
  document: doc,
  console: {
    log() {}, info() {}, debug() {},
    warn: (...a) => errors.push('warn: ' + a.map(String).join(' ')),
    error: (...a) => errors.push('error: ' + a.map(String).join(' ')),
  },
  setTimeout: (fn) => { timers.push(fn); return timers.length; },
  clearTimeout() {}, setInterval() { return 0; }, clearInterval() {},
  requestAnimationFrame(fn) { timers.push(fn); return 0; }, cancelAnimationFrame() {},
  queueMicrotask(fn) { timers.push(fn); },
  localStorage: { _d: {}, getItem(k) { return k in this._d ? this._d[k] : null; }, setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; }, clear() { this._d = {}; } },
  sessionStorage: { _d: {}, getItem() { return null; }, setItem() {}, removeItem() {}, clear() {} },
  navigator: { userAgent: 'node', language: 'ru', platform: 'node', vibrate() {} },
  location: { origin: 'https://example.test', href: 'https://example.test/', protocol: 'https:', search: '', hash: '', reload() {} },
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {}, media: '' }),
  getComputedStyle: () => ({ getPropertyValue: () => '' }),
  innerWidth: 390, innerHeight: 844, devicePixelRatio: 2,
  Date, Math, JSON, Number, String, Boolean, Array, Object, RegExp, Error, TypeError,
  Map, Set, WeakMap, WeakSet, Promise, Symbol, Proxy, Reflect, BigInt,
  parseInt, parseFloat, isFinite, isNaN, encodeURIComponent, decodeURIComponent,
  encodeURI, decodeURI, escape, unescape, structuredClone,
  alert() {}, confirm: () => true, prompt: () => '',
  fetch: () => Promise.reject(new Error('offline')),
  Audio: function () { return { play() { return Promise.resolve(); }, pause() {}, addEventListener() {}, currentTime: 0, volume: 1, loop: false }; },
  AudioContext: function () { return { createOscillator() { return { connect() {}, start() {}, stop() {}, frequency: { value: 0, setValueAtTime() {} }, type: 'sine' }; }, createGain() { return { connect() {}, gain: { value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} } }; }, createBiquadFilter() { return { connect() {}, frequency: { value: 0 }, type: 'lowpass', Q: { value: 0 } }; }, destination: {}, currentTime: 0, state: 'running', resume() {} }; },
  Image: function () { return {}; },
  Event: function (t) { this.type = t; },
  CustomEvent: function (t, o) { this.type = t; this.detail = (o || {}).detail; },
  IntersectionObserver: function () { return { observe() {}, unobserve() {}, disconnect() {} }; },
  ResizeObserver: function () { return { observe() {}, unobserve() {}, disconnect() {} }; },
  MutationObserver: function () { return { observe() {}, disconnect() {} }; },
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
sandbox.self = sandbox;
sandbox.top = sandbox;
sandbox.parent = sandbox;

const context = vm.createContext(sandbox);
let fatal = null;
try {
  vm.runInContext(code, context, { filename: 'inline_main.js', timeout: 60000 });
} catch (e) { fatal = e; }

check('главный скрипт исполнился без исключения', !fatal,
      fatal ? fatal.name + ': ' + fatal.message + '\n' + String(fatal.stack || '').split('\n').slice(0, 3).join('\n') : '');

let timerFatal = null;
for (let wave = 0; wave < 2 && !fatal; wave++) {
  const batch = timers.splice(0, timers.length);
  for (const fn of batch) {
    try { if (typeof fn === 'function') fn(); } catch (e) { timerFatal = timerFatal || e; }
  }
}
check('отложенные колбэки не падают', !timerFatal,
      timerFatal ? timerFatal.name + ': ' + timerFatal.message : '');

check('window.state создан', !!sandbox.state && typeof sandbox.state === 'object');
check('renderAll объявлена', typeof sandbox.renderAll === 'function');
check('switchView объявлена', typeof sandbox.switchView === 'function');
check('apiFetch выставлен для модулей', typeof sandbox.apiFetch === 'function');
check('API_BASE_URL выставлен для модулей', typeof sandbox.API_BASE_URL === 'string');
check('список модулей для мягкой перерисовки есть', Array.isArray(sandbox.__APP_MODULES_LIST) && sandbox.__APP_MODULES_LIST.length > 10);
check('нет console.error при загрузке', errors.filter(e => e.indexOf('error:') === 0).length === 0,
      errors.filter(e => e.indexOf('error:') === 0).slice(0, 3).join(' | '));

/* --- изоляция разделов: сломанный раздел не должен валить остальные --- */
if (typeof sandbox.renderAll === 'function') {
  sandbox.renderBodyAnalytics = function () { throw new Error('специально сломан'); };
  let renderAllFailed = null;
  try { sandbox.renderAll(); } catch (e) { renderAllFailed = e; }
  check('падение одного раздела не валит renderAll', !renderAllFailed,
        renderAllFailed ? renderAllFailed.message : '');
  check('сбой раздела записан в __renderErrors',
        Array.isArray(sandbox.__renderErrors) && sandbox.__renderErrors.some(x => x.section === 'bodyAnalytics'),
        JSON.stringify(sandbox.__renderErrors || []).slice(0, 200));
}

/* --- ключевые узлы шапки существуют в разметке --- */
['ui-username', 'ui-core-lvl', 'ui-total-xp', 'ui-streak', 'top-progress', 'ui-streak-badge']
  .forEach(id => check('узел шапки #' + id + ' есть в разметке', realIds.has(id)));

if (fatal || timerFatal) {
  console.log('ФАТАЛЬНО: ' + (fatal || timerFatal).message);
}

const failed = results.filter(r => !r.ok);
results.forEach(r => {
  if (!r.ok) console.log('  FAIL ' + r.name + (r.detail ? '  -> ' + String(r.detail).replace(/\n/g, ' ') : ''));
});
console.log('--------------------------------------------------');
if (failed.length) {
  console.log('ЗАГРУЗКА ПРИЛОЖЕНИЯ: ПРОВАЛОВ ' + failed.length + ' из ' + results.length);
  process.exit(1);
}
console.log('ЗАГРУЗКА ПРИЛОЖЕНИЯ: ВСЕ ' + results.length + ' ПРОВЕРОК ПРОШЛИ');
"""


def main() -> int:
    html = (FRONT / "index.html").read_text(encoding="utf-8")
    blocks = re.findall(r"<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)</script>", html)
    if not blocks:
        print("НЕ НАЙДЕН inline-скрипт index.html")
        return 1
    inline = max(blocks, key=len)

    import tempfile
    work = Path(tempfile.mkdtemp())
    inline_path = work / "inline_main.js"
    inline_path.write_text(inline, encoding="utf-8", newline="")
    runner_path = work / "runner.js"
    runner_path.write_text(RUNNER, encoding="utf-8", newline="")

    env = dict(os.environ)
    env.update({"PROJ_ROOT": str(FRONT), "INLINE_FILE": str(inline_path)})
    r = subprocess.run([NODE, str(runner_path)], capture_output=True, text=True,
                       encoding="utf-8", errors="replace", env=env, timeout=600)
    print(r.stdout.rstrip())
    if r.stderr.strip():
        print("STDERR:", r.stderr.strip()[:1500])
    return r.returncode


if __name__ == "__main__":
    sys.exit(main())
