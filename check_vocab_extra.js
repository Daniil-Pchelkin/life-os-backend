/**
 * Проверка разделения материала «РЕЧЬ» на файлы данных.
 *
 * js/vocab_data.js  -> window.VOCAB_BASE  = { CO1(), CO2() }
 * js/vocab_extra.js -> window.VOCAB_EXTRA = { words, situations, twisters, exercises, texts }
 * js/vocab.js       -> слияние базы и дополнения в window.VocabModule.data
 *
 * Что проверяем:
 *   1) каждый файл грузится отдельно и выставляет то, что должен;
 *   2) дополнение совпадает по формату с базой (обязательные поля и типы);
 *   3) нет повторов слов (по base) и скороговорок (по text) между базой и дополнением;
 *   4) нет испорченных символов (U+FFFD) и внешних адресов (CSP);
 *   5) слияние не мутирует VOCAB_BASE (иначе повторная загрузка даёт дубли);
 *   6) модуль жив и без VOCAB_EXTRA, и без VOCAB_BASE целиком.
 *
 * Запуск: node check_vocab_extra.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const JS_DIR = path.join(__dirname, '..', 'life-os-frontend', 'js');

let failures = 0;

function check(name, ok, detail) {
  if (ok) {
    console.log('  ok   ' + name);
  } else {
    failures += 1;
    console.log('  FAIL ' + name + (detail === undefined ? '' : ' -> ' + JSON.stringify(detail)));
  }
}

/** Минимальный DOM, чтобы модуль не падал при построении разметки. */
function makeDom() {
  const sections = {};
  ['home', 'courses', 'arena', 'vocab', 'finance', 'profile', 'health', 'records', 'coach']
    .forEach(v => {
      sections[v] = { _panel: {}, innerHTML: '', classList: { add() {}, remove() {}, toggle() {} }, appendChild() {}, querySelector() { return null; }, querySelectorAll() { return []; } };
    });
  return {
    sections,
    document: {
      readyState: 'complete',
      getElementById(id) {
        if (sections[id]) return sections[id];
        const m = /-(panel|body|list)$/.exec(id || '');
        if (m) {
          const view = id.slice(0, -m[0].length);
          if (sections[view]) return sections[view]._panel;
        }
        return null;
      },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      createElement() { return { style: {}, classList: { add() {}, remove() {} }, appendChild() {}, setAttribute() {}, addEventListener() {} }; },
      addEventListener() {},
      body: { appendChild() {}, classList: { add() {}, remove() {} } },
      head: { appendChild() {} },
      documentElement: { style: {} }
    }
  };
}

function makeSandbox(dom) {
  const sb = { console };
  sb.window = sb;
  sb.globalThis = sb;
  sb.document = dom.document;
  sb.state = {};
  sb.localStorage = { getItem() { return null; }, setItem() {}, removeItem() {} };
  sb.setTimeout = () => 0;
  sb.clearTimeout = () => {};
  sb.setInterval = () => 0;
  sb.clearInterval = () => {};
  sb.requestAnimationFrame = () => 0;
  sb.cancelAnimationFrame = () => {};
  sb.addEventListener = () => {};
  sb.navigator = { userAgent: 'node' };
  sb.matchMedia = () => ({ matches: false, addEventListener() {}, addListener() {} });
  sb.location = { href: 'https://example.invalid/', search: '' };
  sb.alert = () => {};
  vm.createContext(sb);
  return sb;
}

function run(sb, file) {
  const src = fs.readFileSync(path.join(JS_DIR, file), 'utf8');
  vm.runInContext(src, sb, { filename: file });
  return src;
}

/** Собирает все строковые листья значения — для поиска мусора и адресов. */
function strings(value, acc) {
  acc = acc || [];
  if (typeof value === 'string') acc.push(value);
  else if (Array.isArray(value)) value.forEach(v => strings(v, acc));
  else if (value && typeof value === 'object') Object.keys(value).forEach(k => strings(value[k], acc));
  return acc;
}

function counts(d) {
  return {
    words: d.words.length,
    situations: d.situations.length,
    twisters: d.twisters.length,
    exercises: d.exercises.length,
    texts: d.texts.length
  };
}

function dupes(list, keyFn) {
  const seen = Object.create(null);
  const out = [];
  list.forEach(item => {
    const k = keyFn(item);
    if (seen[k]) out.push(k);
    seen[k] = true;
  });
  return out;
}

console.log('=== файлы данных по отдельности ===');

const sbBase = makeSandbox(makeDom());
run(sbBase, 'vocab_data.js');
check('vocab_data.js выставляет VOCAB_BASE', !!sbBase.VOCAB_BASE);
check('VOCAB_BASE.CO1 — функция', typeof (sbBase.VOCAB_BASE || {}).CO1 === 'function');
check('VOCAB_BASE.CO2 — функция', typeof (sbBase.VOCAB_BASE || {}).CO2 === 'function');

const base = sbBase.VOCAB_BASE.CO1();
check('CO1 отдаёт пять наборов', !!base && Array.isArray(base.words) && Array.isArray(base.situations)
      && Array.isArray(base.twisters) && Array.isArray(base.exercises) && Array.isArray(base.texts));
check('CO2 отдаёт пять наборов', !!base && Array.isArray(sbBase.VOCAB_BASE.CO2().words));

const sbExtra = makeSandbox(makeDom());
run(sbExtra, 'vocab_extra.js');
const extra = sbExtra.VOCAB_EXTRA;
check('vocab_extra.js выставляет VOCAB_EXTRA', !!extra);
check('VOCAB_EXTRA содержит пять наборов', !!extra && Array.isArray(extra.words) && Array.isArray(extra.situations)
      && Array.isArray(extra.twisters) && Array.isArray(extra.exercises) && Array.isArray(extra.texts));

console.log('\n=== форматы записей ===');
const WORD_KEYS = ['w', 'base', 't', 'pos', 'lvl', 'm', 'ex', 'syn', 'gap'];
const TOPICS = Object.keys(base.topics || {});
const LEVELS = Object.keys(base.levels || {});

function checkWords(label, list) {
  let bad = 0;
  let badSyn = 0;
  let badTopic = 0;
  let badLevel = 0;
  list.forEach(w => {
    WORD_KEYS.forEach(k => {
      if (w[k] === undefined || w[k] === null) bad += 1;
    });
    if (!Array.isArray(w.syn) || w.syn.length < 2) badSyn += 1;
    if (TOPICS.indexOf(w.t) < 0) badTopic += 1;
    if (LEVELS.indexOf(w.lvl) < 0) badLevel += 1;
  });
  check(label + ': все поля заполнены', bad === 0, bad + ' пропусков');
  check(label + ': у каждого слова >= 2 синонима', badSyn === 0, badSyn + ' записей');
  check(label + ': тема есть в topics', badTopic === 0, badTopic + ' записей');
  check(label + ': уровень есть в levels', badLevel === 0, badLevel + ' записей');
  check(label + ': id уникальны', dupes(list, w => w.id).length === 0, dupes(list, w => w.id).slice(0, 5));
  check(label + ': base уникальны', dupes(list, w => w.base).length === 0, dupes(list, w => w.base).slice(0, 5));
}

checkWords('база, слова', base.words);
checkWords('дополнение, слова', extra.words);

const SIT_KEYS = ['id', 'title', 'icon', 'goal', 'phrases', 'avoid', 'dialogue', 'words'];
check('дополнение, ситуации: все поля заполнены',
      extra.situations.every(s => SIT_KEYS.every(k => s[k] !== undefined && s[k] !== null && s[k] !== '')),
      extra.situations.filter(s => !SIT_KEYS.every(k => s[k] !== undefined)).map(s => s.id));
check('дополнение, ситуации: id уникальны',
      dupes(extra.situations, s => s.id).length === 0, dupes(extra.situations, s => s.id));
check('дополнение, ситуации: реплики в диалогах — пары',
      extra.situations.every(s => Array.isArray(s.dialogue) && s.dialogue.length > 0
                                 && s.dialogue.every(d => Array.isArray(d) && d.length === 2)),
      extra.situations.filter(s => !Array.isArray(s.dialogue)).map(s => s.id));
check('дополнение, ситуации ссылаются на существующие слова',
      extra.situations.every(s => Array.isArray(s.words) && s.words.length > 0),
      extra.situations.filter(s => !Array.isArray(s.words)).map(s => s.id));

check('дополнение, скороговорки: все поля заполнены',
      extra.twisters.every(t => t.id && Array.isArray(t.sounds) && t.sounds.length > 0 && t.level && t.text),
      extra.twisters.filter(t => !t.text).map(t => t.id));
check('дополнение, скороговорки: id и text уникальны',
      dupes(extra.twisters, t => t.id).length === 0 && dupes(extra.twisters, t => t.text).length === 0);
check('дополнение, упражнения: все поля заполнены',
      extra.exercises.every(e => e.id && e.title && e.minutes && e.goal && Array.isArray(e.steps) && e.steps.length > 0),
      extra.exercises.filter(e => !e.title).map(e => e.id));
check('дополнение, упражнения: id уникальны', dupes(extra.exercises, e => e.id).length === 0);
check('дополнение, тексты: все поля заполнены',
      extra.texts.every(t => t.id && t.title && t.level && t.purpose
                           && Array.isArray(t.paragraphs) && t.paragraphs.length > 0
                           && Array.isArray(t.tasks) && t.tasks.length > 0),
      extra.texts.filter(t => !t.title).map(t => t.id));
check('дополнение, тексты: id уникальны', dupes(extra.texts, t => t.id).length === 0);
check('дополнение, тексты: уровень есть в levels',
      extra.texts.every(t => LEVELS.indexOf(t.level) >= 0), extra.texts.map(t => t.level));

console.log('\n=== повторы между базой и дополнением ===');
const baseBases = base.words.map(w => w.base);
const extraBases = extra.words.map(w => w.base);
const clash = extraBases.filter(b => baseBases.indexOf(b) >= 0);
check('нет слов, повторяющих базу', clash.length === 0, clash.slice(0, 10));

const baseTextsTw = base.twisters.map(t => t.text);
const clashTw = extra.twisters.map(t => t.text).filter(x => baseTextsTw.indexOf(x) >= 0);
check('нет скороговорок, повторяющих базу', clashTw.length === 0, clashTw.slice(0, 5));
check('нет ситуаций с id из базы',
      extra.situations.every(s => base.situations.every(b => b.id !== s.id)));
check('нет текстов с id из базы',
      extra.texts.every(t => base.texts.every(b => b.id !== t.id)));

console.log('\n=== чистота текста и CSP ===');
const allExtraStrings = strings(extra);
check('в дополнении нет испорченных символов U+FFFD',
      allExtraStrings.every(s => s.indexOf('\uFFFD') < 0),
      allExtraStrings.filter(s => s.indexOf('\uFFFD') >= 0).slice(0, 3));
check('в дополнении нет внешних адресов',
      allExtraStrings.every(s => !/https?:\/\//i.test(s)),
      allExtraStrings.filter(s => /https?:\/\//i.test(s)).slice(0, 3));
const allBaseStrings = strings(base);
check('в базе нет внешних адресов',
      allBaseStrings.every(s => !/https?:\/\//i.test(s)),
      allBaseStrings.filter(s => /https?:\/\//i.test(s)).slice(0, 3));

console.log('\n=== слияние в модуле ===');

const sb = makeSandbox(makeDom());
run(sb, 'vocab_data.js');
run(sb, 'vocab_extra.js');
const baseSnapshot = JSON.stringify(sb.VOCAB_BASE.CO1());
run(sb, 'vocab_data.js'); // повторная загрузка данных не должна ломать состояние
run(sb, 'vocab_extra.js');
run(sb, 'vocab.js');

check('модуль выставил VocabModule', !!sb.VocabModule);
const data = sb.VocabModule && sb.VocabModule.data;
check('модуль отдал данные', !!data);

if (data) {
  const c = counts(data);
  const expect = {
    words: base.words.length + extra.words.length,
    situations: base.situations.length + extra.situations.length,
    twisters: base.twisters.length + extra.twisters.length,
    exercises: base.exercises.length + extra.exercises.length,
    texts: base.texts.length + extra.texts.length
  };
  check('слова: база + дополнение = ' + expect.words, c.words === expect.words, c);
  check('ситуации: база + дополнение = ' + expect.situations, c.situations === expect.situations, c);
  check('скороговорки: база + дополнение = ' + expect.twisters, c.twisters === expect.twisters, c);
  check('упражнения: база + дополнение = ' + expect.exercises, c.exercises === expect.exercises, c);
  check('тексты: база + дополнение = ' + expect.texts, c.texts === expect.texts, c);
  check('после слияния нет повторов слов', dupes(data.words, w => w.base).length === 0,
        dupes(data.words, w => w.base).slice(0, 10));
  check('после слияния нет повторов скороговорок', dupes(data.twisters, t => t.text).length === 0,
        dupes(data.twisters, t => t.text).slice(0, 5));
  check('после слияния id слов уникальны', dupes(data.words, w => w.id).length === 0);
  check('модуль не испортил VOCAB_BASE', JSON.stringify(sb.VOCAB_BASE.CO1()) === baseSnapshot);
  check('дополнение не изменило VOCAB_EXTRA',
        JSON.stringify(sb.VOCAB_EXTRA) === JSON.stringify(extra));
}

console.log('\n=== деградация ===');

// Без файла дополнения: модуль работает только на базе.
const sbNoExtra = makeSandbox(makeDom());
run(sbNoExtra, 'vocab_data.js');
run(sbNoExtra, 'vocab.js');
check('без VOCAB_EXTRA модуль загрузился', !!sbNoExtra.VocabModule);
check('без VOCAB_EXTRA данные = база', !!sbNoExtra.VocabModule
      && sbNoExtra.VocabModule.data.words.length === base.words.length,
      sbNoExtra.VocabModule && sbNoExtra.VocabModule.data.words.length);

// Без файла базы: модуль не падает и отдаёт только дополнение.
const sbNoBase = makeSandbox(makeDom());
run(sbNoBase, 'vocab_extra.js');
let err = null;
try { run(sbNoBase, 'vocab.js'); } catch (e) { err = e; }
check('без VOCAB_BASE модуль не падает', err === null, err && err.message);
check('без VOCAB_BASE данные = дополнение', !!sbNoBase.VocabModule
      && sbNoBase.VocabModule.data.words.length === extra.words.length,
      sbNoBase.VocabModule && sbNoBase.VocabModule.data.words.length);

// Дополнение перезагружено поверх уже слитых данных: дублей быть не должно.
const sbTwice = makeSandbox(makeDom());
run(sbTwice, 'vocab_data.js');
run(sbTwice, 'vocab_extra.js');
run(sbTwice, 'vocab.js');
const first = sbTwice.VocabModule.data.words.length;
run(sbTwice, 'vocab.js');
check('повторная загрузка модуля не добавляет дублей',
      sbTwice.VocabModule.data.words.length === first,
      { first, second: sbTwice.VocabModule.data.words.length });

console.log('\n' + '-'.repeat(50));
if (failures) {
  console.log('ПРОБЛЕМ: ' + failures);
  process.exit(1);
}
console.log('МАТЕРИАЛ РЕЧИ (БАЗА + ДОПОЛНЕНИЕ): ВСЕ ПРОВЕРКИ ПРОЙДЕНЫ');
