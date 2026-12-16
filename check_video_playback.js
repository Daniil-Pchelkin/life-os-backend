/**
 * Видео в курсах: три бага, из-за которых ролик было невозможно смотреть.
 *
 *  1. Ложная ошибка «ВИДЕО НЕ ЗАГРУЗИЛОСЬ»: жёсткий таймаут 12 секунд
 *     объявлял ошибку, хотя плеер просто медленно грузился на мобильном.
 *  2. Таймер уничтожал играющий iframe: markVideoWatched -> renderDayPlan
 *     перерисовывал план, и вместо видео появлялась заглушка.
 *  3. completeModule(fromTimer) переключал экран на следующий модуль,
 *     выбрасывая пользователя из видео через 45 секунд.
 *
 * Проверяем исходник: жёсткого таймаута нет, плеер переживает
 * перерисовку, таймер не уводит со страницы, длительность берётся
 * из iframe API.
 */
const fs = require('fs');

const HTML = 'C:/Users/Daniil/Games/TelegramProject/life-os-frontend/index.html';
const src = fs.readFileSync(HTML, 'utf8');

let failures = 0;
function check(name, cond, detail) {
  if (cond) console.log('  ok   ' + name);
  else { console.log('  FAIL ' + name + (detail !== undefined ? ' -> ' + JSON.stringify(detail) : '')); failures++; }
}
function grab(re, label) {
  const m = src.match(re);
  if (!m) { console.log('  FAIL не найден блок: ' + label); failures++; return ''; }
  return m[0];
}

console.log('=== 1) ложная ошибка загрузки ===\n');
const loadVideo = grab(/function loadVideo\(el\)[\s\S]*?\r?\n        \}\r?\n/, 'loadVideo');
const embedUrl = grab(/function videoEmbedUrl\(id\)[\s\S]*?\r?\n        \}\r?\n/, 'videoEmbedUrl');
const showError = grab(/function showVideoError\(slot\)[\s\S]*?\r?\n        \}\r?\n/, 'showVideoError');
check('нет жёсткого таймаута 12 секунд',
      !/setTimeout\(fallback,\s*12000\)/.test(loadVideo),
      /setTimeout\(fallback/.test(loadVideo) ? 'всё ещё есть' : '');
check('ошибка показывается только при реальном сбое',
      /addEventListener\("error",\s*fail/.test(loadVideo) && /data\.event === "onError"[\s\S]*?fail\(\)/.test(loadVideo));
check('медленная загрузка не считается ошибкой',
      /document\.body\.contains\(frame\)/.test(loadVideo));
// Проверяем именно текст, который увидит пользователь: он внутри разметки
// сообщения (между <span>/<small>), а не в комментарии с пояснением бага.
const uiTexts = [...loadVideo.matchAll(/<(?:span|small)[^>]*>([^<]*)</g)].map(m => m[1]);
check('в сообщении об ошибке нет обвинения автора ролика',
      !uiTexts.some(t => /автор ограничил встраивание/.test(t)),
      uiTexts.filter(t => t.trim()));

console.log('\n=== 2) плеер переживает перерисовку ===\n');
const renderDayPlan = grab(/function renderDayPlan\(c\)[\s\S]*?\r?\n        function blockedNextDay/, 'renderDayPlan');
check('определяет играющий плеер до перерисовки',
      /livePlayer/.test(renderDayPlan) && /\/embed\\\//.test(renderDayPlan));
check('запоминает, к какому дню относится плеер',
      /ownerDay/.test(renderDayPlan) && /data-video-day/.test(renderDayPlan));
check('возвращает плеер после перерисовки',
      /holder\.innerHTML\s*=\s*`<div class="video-wrap is-watched">/.test(renderDayPlan));
check('возвращённый iframe имеет нужные атрибуты',
      /referrerpolicy="strict-origin-when-cross-origin"/.test(renderDayPlan)
      && /allowfullscreen/.test(renderDayPlan));

console.log('\n=== 3) таймер не выбрасывает из видео ===\n');
/* Модуль засчитывают две функции: completeModule решает, можно ли (замок,
   вопрос), а applyModuleCompletion пишет прогресс. Перерисовку экрана делает
   только та ветка, которую вызывает completeModule. */
const completeModule = grab(/function completeModule\(idx, fromTimer\)[\s\S]*?\r?\n        \}/, 'completeModule');
const applyCompletion = grab(/function applyModuleCompletion\(c, idx, fromTimer\)[\s\S]*?\r?\n        \}/, 'applyModuleCompletion');
check('при срабатывании таймера экран НЕ перерисовывается',
      /if \(!fromTimer\)/.test(applyCompletion) && /renderCourseLessons\(c\)/.test(applyCompletion),
      /if \(!fromTimer\)/.test(applyCompletion) ? 'нет renderCourseLessons после проверки' : 'нет проверки fromTimer');
check('модуль всё равно засчитывается и сохраняется',
      /saveState\(\)/.test(applyCompletion) && /p\.done\.push/.test(applyCompletion));

console.log('\n=== 4) длительность ролика берётся из iframe API ===\n');
check('enablejsapi в src плеера', /enablejsapi=1/.test(embedUrl));
check('origin в embed только для http(s), не для file://',
      /location\.protocol/.test(embedUrl) || /https\?:\\\/\\\//.test(embedUrl));
check('запрос getDuration отправляется', /func:\s*"getDuration"/.test(loadVideo));
check('сообщения iframe API идут с channel:"widget"', /channel:\s*"widget"/.test(loadVideo));
check('ответ YouTube слушается', /addEventListener\("message"/.test(loadVideo));
check('таймер перезапускается на реальную длительность',
      /startWatchTimer\(target,\s*secs/.test(loadVideo));
check('половина длительности (деление на 2 в startWatchTimer)',
      /full\s*\/\s*2/.test(src));

console.log('\n=== 5) регрессия: защита плеера не сломана ===\n');
check('sandbox НЕ ставится (иначе Error 153)', !/sandbox=/.test(loadVideo));
const iframePolicy = (loadVideo.match(/referrerpolicy="[^"]*"/) || [''])[0];
check('referrerpolicy не no-referrer', iframePolicy.indexOf('no-referrer') === -1, iframePolicy);
check('модуль-обходной путь videofix удалён',
      !/videofix/.test(src), 'videofix всё ещё подключён');

console.log('\n=== 6) короткая ошибка и повтор вместо старых заглушек ===\n');
check('короткая ошибка «Видео не загрузилось…»', /Видео не загрузилось/.test(showError)
      && /Проверь интернет или VPN и попробуй ещё раз\./.test(showError));
check('кнопка «ПОВТОРИТЬ» заново запускает loadVideo', /onclick="loadVideo\(this\)"[^>]*>ПОВТОРИТЬ</.test(showError));
check('старые тексты и ручной зачёт удалены', !/ВИДЕО НЕДОСТУПНО ДЛЯ ВСТРАИВАНИЯ|урок можно пройти без него|ЗАДАНИЕ СДЕЛАНО|finishLessonManual|noVideoFallback/.test(src));
check('невалидный id показывает ошибку, а не заглушку',
      /if \(!id\) \{ showVideoError\(slot\); return; \}/.test(loadVideo));

console.log('\n' + '-'.repeat(54));
if (failures) { console.log('ПРОБЛЕМ: ' + failures); process.exit(1); }
console.log('ВИДЕО: ОШИБКИ ЗАГРУЗКИ И ОБРЫВА ПРОСМОТРА УСТРАНЕНЫ');
