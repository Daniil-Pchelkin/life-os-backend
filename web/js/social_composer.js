/* =====================================================================
   Synapse — мини-редактор поста (композер ленты сообщества)
   Публичный API: window.SynapsePostComposer = { open(opts), close(), isOpen() }
   opts = { onSubmit: async function(payload) {...}, onClose?: function }
   Контракт: .tmp/social_feed_contract.md (раздел «Frontend composer»).

   Самодостаточный IIFE. Никаких внешних библиотек. Пользовательский текст
   попадает в DOM только через textContent / DOM API (innerHTML не используется).
   Стили — только в css/social_composer.css (префикс spc-).
   ===================================================================== */
(function () {
    'use strict';

    /* ------------------------------ константы ------------------------------ */

    var MAX_TITLE = 120;
    var MAX_BODY = 4000;
    var MAX_TAGS = 8;
    var MAX_TAG_LEN = 24;
    var MAX_VIDEO_BYTES = 12 * 1024 * 1024; // 12 МБ

    var DEFAULT_STYLE = { font: 'sans', color: '#f3d08a', size: 'm', align: 'left', bold: false, italic: false };

    var FONTS = [
        { value: 'sans', label: 'Sans' },
        { value: 'serif', label: 'Serif' },
        { value: 'mono', label: 'Mono' },
        { value: 'display', label: 'Display' }
    ];
    var SIZES = [
        { value: 's', label: 'S', title: 'Маленький текст' },
        { value: 'm', label: 'M', title: 'Средний текст' },
        { value: 'l', label: 'L', title: 'Крупный текст' }
    ];
    /* Палитра из 8 приятных на тёмном фоне цветов. Первый — дефолт контракта. */
    var COLORS = [
        { value: '#f3d08a', name: 'Золото' },
        { value: '#e8e2d5', name: 'Светлый' },
        { value: '#ff9d7a', name: 'Коралл' },
        { value: '#f2a7c3', name: 'Роза' },
        { value: '#b79cff', name: 'Лаванда' },
        { value: '#7aa7ff', name: 'Голубой' },
        { value: '#7fd19a', name: 'Мята' },
        { value: '#8fe3e0', name: 'Бирюза' }
    ];

    var VIDEO_MIME_BY_EXT = { mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', m4v: 'video/x-m4v' };
    var ALLOWED_VIDEO_MIMES = {
        'video/mp4': true,
        'video/webm': true,
        'video/quicktime': true,
        'video/x-m4v': true,
        'video/m4v': true
    };
    var VIDEO_ACCEPT = 'video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov,.m4v';

    var SVG_NS = 'http://www.w3.org/2000/svg';
    /* Единый набор штриховых SVG-иконок 24×24 (stroke: currentColor). */
    var ICONS = {
        plus: ['M12 5v14', 'M5 12h14'],
        close: ['M6 6l12 12', 'M18 6L6 18'],
        check: ['M5 12.5l4.5 4.5L19 7.5'],
        bold: ['M7 5h6a3.5 3.5 0 0 1 0 7H7z', 'M7 12h7a3.5 3.5 0 0 1 0 7H7z'],
        italic: ['M19 4h-9', 'M14 20H5', 'M15 4L9 20'],
        'align-left': ['M4 6h16', 'M4 12h10', 'M4 18h13'],
        'align-center': ['M4 6h16', 'M7 12h10', 'M5 18h14'],
        video: ['M3 7.5A2.5 2.5 0 0 1 5.5 5h13A2.5 2.5 0 0 1 21 7.5v9a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 16.5z', 'M10 9.2l5 2.8-5 2.8z']
    };

    /* ------------------------------- состояние ------------------------------ */

    var state = {
        open: false,
        busy: false,
        opts: null,           // { onSubmit, onClose }
        session: 0,           // растёт при каждом open/close — «отменяет» хвосты onSubmit
        tags: [],
        style: cloneStyle(DEFAULT_STYLE),
        video: null,          // { name, mime, size, base64, objectUrl }
        videoReading: false,
        videoReadToken: 0,
        errors: { title: '', body: '', tags: '', video: '', form: '' },
        prevFocus: null,
        scrollPrev: null,     // сохранённые inline-стили для разблокировки скролла
        waitDom: false
    };
    var els = null;           // ссылки на созданные узлы (DOM строится лениво, при первом open)

    /* ------------------------------- утилиты ------------------------------- */

    function cloneStyle(s) {
        return { font: s.font, color: s.color, size: s.size, align: s.align, bold: !!s.bold, italic: !!s.italic };
    }

    function make(tag, className, text) {
        var node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined && text !== null) node.textContent = String(text);
        return node;
    }

    function clearNode(node) {
        while (node.firstChild) node.removeChild(node.firstChild);
    }

    function icon(name, size, extraClass) {
        var svg = document.createElementNS(SVG_NS, 'svg');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('width', String(size || 18));
        svg.setAttribute('height', String(size || 18));
        svg.setAttribute('fill', 'none');
        svg.setAttribute('stroke', 'currentColor');
        svg.setAttribute('stroke-width', '1.8');
        svg.setAttribute('stroke-linecap', 'round');
        svg.setAttribute('stroke-linejoin', 'round');
        svg.setAttribute('aria-hidden', 'true');
        svg.setAttribute('focusable', 'false');
        svg.setAttribute('class', 'spc-ico' + (extraClass ? ' ' + extraClass : ''));
        (ICONS[name] || []).forEach(function (d) {
            var p = document.createElementNS(SVG_NS, 'path');
            p.setAttribute('d', d);
            svg.appendChild(p);
        });
        return svg;
    }

    function button(className, label, iconName, iconSize) {
        var b = make('button', className);
        b.type = 'button';
        if (iconName) b.appendChild(icon(iconName, iconSize || 18));
        if (label) b.appendChild(make('span', 'spc-btn-label', label));
        return b;
    }

    function valueIn(list, value) {
        for (var i = 0; i < list.length; i++) if (list[i].value === value) return true;
        return false;
    }

    function focusEl(node, preventScroll) {
        if (!node || typeof node.focus !== 'function') return;
        try { node.focus(preventScroll ? { preventScroll: true } : undefined); }
        catch (e) { try { node.focus(); } catch (e2) { /* тихо */ } }
    }

    function formatSize(bytes) {
        var n = Number(bytes) || 0;
        if (n >= 1024 * 1024) {
            var mb = n / (1024 * 1024);
            var s = mb >= 100 ? mb.toFixed(0) : mb.toFixed(1);
            if (s.slice(-2) === '.0') s = s.slice(0, -2);
            return s.replace('.', ',') + ' МБ';
        }
        if (n >= 1024) return Math.round(n / 1024) + ' КБ';
        return n + ' Б';
    }

    function fileExt(name) {
        var m = /\.([a-z0-9]+)$/i.exec(String(name || ''));
        return m ? m[1].toLowerCase() : '';
    }

    function resolveVideoMime(type, ext) {
        var t = String(type || '').toLowerCase().trim();
        if (ALLOWED_VIDEO_MIMES[t]) return t;
        if (VIDEO_MIME_BY_EXT[ext]) return VIDEO_MIME_BY_EXT[ext];
        return '';
    }

    function errorText(err) {
        if (typeof err === 'string' && err.trim()) return err.trim();
        if (err && typeof err === 'object') {
            var keys = ['message', 'error', 'detail', 'msg'];
            for (var i = 0; i < keys.length; i++) {
                var v = err[keys[i]];
                if (typeof v === 'string' && v.trim()) return v.trim();
            }
        }
        return 'Не удалось опубликовать пост. Попробуйте ещё раз.';
    }

    /* --------------------------- построение разметки ------------------------- */

    function buildDom() {
        var root = make('div', 'spc-root');
        root.id = 'spc-root';
        root.hidden = true;

        var backdrop = make('div', 'spc-backdrop');
        backdrop.setAttribute('aria-hidden', 'true');

        var sheet = make('div', 'spc-sheet');
        sheet.setAttribute('role', 'dialog');
        sheet.setAttribute('aria-modal', 'true');
        sheet.setAttribute('aria-labelledby', 'spc-heading');

        /* ----- шапка ----- */
        var head = make('div', 'spc-head');
        var headText = make('div', 'spc-head-text');
        headText.appendChild(make('span', 'spc-kicker', 'Пульс сообщества'));
        var heading = make('h2', 'spc-heading', 'Новый пост');
        heading.id = 'spc-heading';
        headText.appendChild(heading);
        var closeBtn = button('spc-icon-btn spc-close', '', 'close', 20);
        closeBtn.setAttribute('aria-label', 'Закрыть редактор');
        closeBtn.title = 'Закрыть';
        head.appendChild(headText);
        head.appendChild(closeBtn);

        /* ----- форма ----- */
        var form = make('form', 'spc-form');
        form.setAttribute('novalidate', '');
        form.setAttribute('autocomplete', 'off');

        var bodyGrid = make('div', 'spc-body');

        /* ===== поля ===== */
        var fields = make('div', 'spc-fields');

        /* Название */
        var titleField = make('div', 'spc-field');
        var titleRow = make('div', 'spc-label-row');
        var titleLabel = make('label', 'spc-label', 'Название');
        titleLabel.htmlFor = 'spc-title';
        var titleReq = make('span', 'spc-req', '*');
        titleReq.setAttribute('aria-hidden', 'true');
        titleLabel.appendChild(titleReq);
        titleLabel.appendChild(make('span', 'spc-sr-only', ' (обязательно)'));
        var titleCount = make('span', 'spc-counter', '0 / ' + MAX_TITLE);
        titleCount.id = 'spc-title-count';
        titleCount.setAttribute('aria-hidden', 'true');
        titleRow.appendChild(titleLabel);
        titleRow.appendChild(titleCount);
        var titleInput = make('input', 'spc-input');
        titleInput.id = 'spc-title';
        titleInput.type = 'text';
        titleInput.maxLength = MAX_TITLE;
        titleInput.required = true;
        titleInput.setAttribute('aria-required', 'true');
        titleInput.setAttribute('autocomplete', 'off');
        titleInput.setAttribute('enterkeyhint', 'next');
        titleInput.placeholder = 'О чём ваш пост?';
        titleInput.setAttribute('aria-describedby', 'spc-title-err spc-title-count');
        var titleErr = make('p', 'spc-field-err');
        titleErr.id = 'spc-title-err';
        titleErr.hidden = true;
        titleField.appendChild(titleRow);
        titleField.appendChild(titleInput);
        titleField.appendChild(titleErr);
        fields.appendChild(titleField);

        /* Описание */
        var bodyField = make('div', 'spc-field');
        var bodyRow = make('div', 'spc-label-row');
        var bodyLabel = make('label', 'spc-label', 'Описание');
        bodyLabel.htmlFor = 'spc-body';
        var bodyCount = make('span', 'spc-counter', '0 / ' + MAX_BODY);
        bodyCount.id = 'spc-body-count';
        bodyCount.setAttribute('aria-hidden', 'true');
        bodyRow.appendChild(bodyLabel);
        bodyRow.appendChild(bodyCount);
        var bodyInput = make('textarea', 'spc-textarea');
        bodyInput.id = 'spc-body';
        bodyInput.rows = 5;
        bodyInput.maxLength = MAX_BODY;
        bodyInput.placeholder = 'Поделитесь мыслью, опытом или историей…';
        bodyInput.setAttribute('aria-describedby', 'spc-body-err spc-body-count');
        var bodyErr = make('p', 'spc-field-err');
        bodyErr.id = 'spc-body-err';
        bodyErr.hidden = true;
        bodyField.appendChild(bodyRow);
        bodyField.appendChild(bodyInput);
        bodyField.appendChild(bodyErr);
        fields.appendChild(bodyField);

        /* Теги */
        var tagsField = make('div', 'spc-field');
        var tagsRow = make('div', 'spc-label-row');
        var tagsLabel = make('label', 'spc-label', 'Теги');
        tagsLabel.htmlFor = 'spc-tag-input';
        var tagsCount = make('span', 'spc-counter', '0 / ' + MAX_TAGS);
        tagsCount.id = 'spc-tags-count';
        tagsCount.setAttribute('aria-hidden', 'true');
        tagsRow.appendChild(tagsLabel);
        tagsRow.appendChild(tagsCount);
        var tagBox = make('div', 'spc-tag-box');
        var tagList = make('span', 'spc-tag-list');
        tagList.id = 'spc-tag-list';
        var tagInput = make('input', 'spc-tag-input');
        tagInput.id = 'spc-tag-input';
        tagInput.type = 'text';
        tagInput.setAttribute('autocomplete', 'off');
        tagInput.setAttribute('autocapitalize', 'off');
        tagInput.setAttribute('spellcheck', 'false');
        tagInput.setAttribute('enterkeyhint', 'done');
        tagInput.placeholder = 'Введите тег и нажмите Enter';
        tagInput.setAttribute('aria-describedby', 'spc-tags-hint spc-tags-err');
        var tagAdd = button('spc-tag-add', 'Добавить', 'plus', 13);
        tagBox.appendChild(tagList);
        tagBox.appendChild(tagInput);
        tagBox.appendChild(tagAdd);
        var tagsHint = make('p', 'spc-hint', 'До ' + MAX_TAGS + ' тегов, каждый до ' + MAX_TAG_LEN + ' символов. Разделяйте запятой или Enter.');
        tagsHint.id = 'spc-tags-hint';
        var tagsErr = make('p', 'spc-field-err');
        tagsErr.id = 'spc-tags-err';
        tagsErr.hidden = true;
        tagsField.appendChild(tagsRow);
        tagsField.appendChild(tagBox);
        tagsField.appendChild(tagsHint);
        tagsField.appendChild(tagsErr);
        fields.appendChild(tagsField);

        /* ===== живой предпросмотр ===== */
        var previewWrap = make('div', 'spc-preview-wrap');
        var previewHead = make('div', 'spc-preview-head');
        previewHead.appendChild(make('h3', 'spc-section-title', 'Предпросмотр'));
        var previewMeta = make('span', 'spc-preview-meta');
        previewMeta.id = 'spc-preview-meta';
        previewHead.appendChild(previewMeta);
        var previewCard = make('div', 'spc-preview-card');
        previewCard.id = 'spc-preview-card';
        previewCard.setAttribute('data-font', 'sans');
        previewCard.setAttribute('data-size', 'm');
        previewCard.setAttribute('data-align', 'left');
        previewCard.setAttribute('data-bold', 'false');
        previewCard.setAttribute('data-italic', 'false');
        var pvTop = make('div', 'spc-pv-top');
        var pvAvatar = make('span', 'spc-pv-avatar', 'Вы');
        pvAvatar.setAttribute('aria-hidden', 'true');
        var pvWho = make('div', 'spc-pv-who');
        pvWho.appendChild(make('span', 'spc-pv-name', 'Ваш пост'));
        pvWho.appendChild(make('span', 'spc-pv-when', 'Пульс сообщества · сейчас'));
        pvTop.appendChild(pvAvatar);
        pvTop.appendChild(pvWho);
        var pvTitle = make('div', 'spc-pv-title');
        pvTitle.id = 'spc-pv-title';
        var pvBody = make('p', 'spc-pv-body');
        pvBody.id = 'spc-pv-body';
        var pvTags = make('div', 'spc-pv-tags');
        pvTags.id = 'spc-pv-tags';
        var pvVideo = make('div', 'spc-pv-video');
        pvVideo.id = 'spc-pv-video';
        pvVideo.hidden = true;
        pvVideo.appendChild(icon('video', 15));
        var pvVideoName = make('span', 'spc-pv-video-name');
        pvVideo.appendChild(pvVideoName);
        previewCard.appendChild(pvTop);
        previewCard.appendChild(pvTitle);
        previewCard.appendChild(pvBody);
        previewCard.appendChild(pvTags);
        previewCard.appendChild(pvVideo);
        previewWrap.appendChild(previewHead);
        previewWrap.appendChild(previewCard);

        /* ===== мини-редактор оформления ===== */
        var format = make('section', 'spc-format');
        format.setAttribute('aria-label', 'Оформление');
        var formatHead = make('div', 'spc-section-head');
        formatHead.appendChild(make('h3', 'spc-section-title', 'Оформление'));
        format.appendChild(formatHead);

        /* шрифт */
        var fontGroup = make('div', 'spc-ctrl-group');
        var fontLabel = make('span', 'spc-ctrl-label', 'Шрифт');
        fontLabel.id = 'spc-font-label';
        var fontsWrap = make('div', 'spc-fonts');
        fontsWrap.setAttribute('role', 'group');
        fontsWrap.setAttribute('aria-labelledby', 'spc-font-label');
        var fontButtons = [];
        FONTS.forEach(function (f) {
            var b = make('button', 'spc-font-opt');
            b.type = 'button';
            b.setAttribute('data-font', f.value);
            b.setAttribute('aria-pressed', f.value === DEFAULT_STYLE.font ? 'true' : 'false');
            b.setAttribute('aria-label', 'Шрифт: ' + f.label);
            b.appendChild(make('span', 'spc-font-sample', 'Aa'));
            b.appendChild(make('span', 'spc-font-name', f.label));
            fontsWrap.appendChild(b);
            fontButtons.push(b);
        });
        fontGroup.appendChild(fontLabel);
        fontGroup.appendChild(fontsWrap);

        /* строка: размер / начертание / выравнивание */
        var ctrlRow = make('div', 'spc-ctrl-row');

        var sizeGroup = make('div', 'spc-ctrl-group');
        var sizeLabel = make('span', 'spc-ctrl-label', 'Размер');
        sizeLabel.id = 'spc-size-label';
        var sizeSeg = make('div', 'spc-seg');
        sizeSeg.setAttribute('role', 'group');
        sizeSeg.setAttribute('aria-labelledby', 'spc-size-label');
        var sizeButtons = [];
        SIZES.forEach(function (s) {
            var b = make('button', 'spc-seg-btn spc-size-btn', s.label);
            b.type = 'button';
            b.setAttribute('data-size', s.value);
            b.setAttribute('aria-pressed', s.value === DEFAULT_STYLE.size ? 'true' : 'false');
            b.setAttribute('aria-label', s.title);
            b.title = s.title;
            sizeSeg.appendChild(b);
            sizeButtons.push(b);
        });
        sizeGroup.appendChild(sizeLabel);
        sizeGroup.appendChild(sizeSeg);
        ctrlRow.appendChild(sizeGroup);

        var togglesGroup = make('div', 'spc-ctrl-group');
        var togglesLabel = make('span', 'spc-ctrl-label', 'Начертание');
        togglesLabel.id = 'spc-toggles-label';
        var togglesSeg = make('div', 'spc-seg');
        togglesSeg.setAttribute('role', 'group');
        togglesSeg.setAttribute('aria-labelledby', 'spc-toggles-label');
        var boldBtn = make('button', 'spc-seg-btn');
        boldBtn.type = 'button';
        boldBtn.setAttribute('data-toggle', 'bold');
        boldBtn.setAttribute('aria-pressed', 'false');
        boldBtn.setAttribute('aria-label', 'Жирный текст');
        boldBtn.title = 'Жирный';
        boldBtn.appendChild(icon('bold', 17));
        var italicBtn = make('button', 'spc-seg-btn');
        italicBtn.type = 'button';
        italicBtn.setAttribute('data-toggle', 'italic');
        italicBtn.setAttribute('aria-pressed', 'false');
        italicBtn.setAttribute('aria-label', 'Курсив');
        italicBtn.title = 'Курсив';
        italicBtn.appendChild(icon('italic', 17));
        togglesSeg.appendChild(boldBtn);
        togglesSeg.appendChild(italicBtn);
        togglesGroup.appendChild(togglesLabel);
        togglesGroup.appendChild(togglesSeg);
        ctrlRow.appendChild(togglesGroup);

        var alignGroup = make('div', 'spc-ctrl-group');
        var alignLabel = make('span', 'spc-ctrl-label', 'Выравнивание');
        alignLabel.id = 'spc-align-label';
        var alignSeg = make('div', 'spc-seg');
        alignSeg.setAttribute('role', 'group');
        alignSeg.setAttribute('aria-labelledby', 'spc-align-label');
        var alignButtons = [];
        [{ value: 'left', title: 'По левому краю', ico: 'align-left' }, { value: 'center', title: 'По центру', ico: 'align-center' }].forEach(function (a) {
            var b = make('button', 'spc-seg-btn');
            b.type = 'button';
            b.setAttribute('data-align', a.value);
            b.setAttribute('aria-pressed', a.value === DEFAULT_STYLE.align ? 'true' : 'false');
            b.setAttribute('aria-label', a.title);
            b.title = a.title;
            b.appendChild(icon(a.ico, 17));
            alignSeg.appendChild(b);
            alignButtons.push(b);
        });
        alignGroup.appendChild(alignLabel);
        alignGroup.appendChild(alignSeg);
        ctrlRow.appendChild(alignGroup);

        /* цвет текста */
        var colorGroup = make('div', 'spc-ctrl-group spc-color-group');
        var colorHead = make('div', 'spc-color-head');
        var colorLabel = make('span', 'spc-ctrl-label', 'Цвет текста');
        colorLabel.id = 'spc-color-label';
        var colorCurrent = make('span', 'spc-color-current');
        colorCurrent.id = 'spc-color-current';
        var colorCurrentDot = make('span', 'spc-color-current-dot');
        colorCurrentDot.setAttribute('aria-hidden', 'true');
        var colorCurrentText = make('span', 'spc-color-current-text');
        colorCurrent.appendChild(colorCurrentDot);
        colorCurrent.appendChild(colorCurrentText);
        colorHead.appendChild(colorLabel);
        colorHead.appendChild(colorCurrent);
        var swatches = make('div', 'spc-swatches');
        swatches.setAttribute('role', 'group');
        swatches.setAttribute('aria-labelledby', 'spc-color-label');
        var swatchButtons = [];
        COLORS.forEach(function (c) {
            var b = make('button', 'spc-swatch');
            b.type = 'button';
            b.setAttribute('data-color', c.value);
            b.setAttribute('aria-pressed', c.value === DEFAULT_STYLE.color ? 'true' : 'false');
            b.setAttribute('aria-label', c.name + ', ' + c.value);
            b.title = c.name + ' · ' + c.value;
            b.style.setProperty('--spc-sw', c.value);
            b.appendChild(make('span', 'spc-swatch-dot'));
            b.appendChild(icon('check', 14, 'spc-swatch-check'));
            swatches.appendChild(b);
            swatchButtons.push(b);
        });
        colorGroup.appendChild(colorHead);
        colorGroup.appendChild(swatches);

        format.appendChild(fontGroup);
        format.appendChild(ctrlRow);
        format.appendChild(colorGroup);

        /* ===== видео ===== */
        var videoBox = make('section', 'spc-video');
        videoBox.setAttribute('aria-label', 'Видео');
        var videoHead = make('div', 'spc-section-head');
        videoHead.appendChild(make('h3', 'spc-section-title', 'Видео'));
        videoHead.appendChild(make('span', 'spc-optional', 'необязательно'));
        videoBox.appendChild(videoHead);

        var fileInput = make('input', 'spc-file');
        fileInput.id = 'spc-video-input';
        fileInput.type = 'file';
        fileInput.accept = VIDEO_ACCEPT;
        fileInput.setAttribute('tabindex', '-1');
        fileInput.setAttribute('aria-hidden', 'true');
        videoBox.appendChild(fileInput);

        var addVideo = button('spc-add-video', 'Добавить видео', 'plus', 17);
        addVideo.id = 'spc-add-video';
        videoBox.appendChild(addVideo);

        var videoHint = make('p', 'spc-hint', 'MP4, WebM, MOV или M4V · до 12 МБ');
        videoBox.appendChild(videoHint);

        var videoReading = make('p', 'spc-video-reading');
        videoReading.hidden = true;
        videoReading.setAttribute('role', 'status');
        videoReading.appendChild(make('span', 'spc-spinner'));
        videoReading.appendChild(make('span', '', 'Читаем видео…'));
        videoBox.appendChild(videoReading);

        var videoErr = make('p', 'spc-field-err');
        videoErr.id = 'spc-video-err';
        videoErr.setAttribute('role', 'alert');
        videoErr.hidden = true;
        videoBox.appendChild(videoErr);

        var videoCard = make('div', 'spc-video-card');
        videoCard.hidden = true;
        var videoFrame = make('div', 'spc-video-frame');
        var videoEl = document.createElement('video');
        videoEl.className = 'spc-video-el';
        videoEl.controls = true;
        videoEl.setAttribute('controls', '');
        videoEl.setAttribute('playsinline', '');
        videoEl.setAttribute('preload', 'metadata');
        videoFrame.appendChild(videoEl);
        var videoInfo = make('div', 'spc-video-info');
        var videoText = make('div', 'spc-video-text');
        var videoName = make('span', 'spc-video-name');
        var videoSize = make('span', 'spc-video-size');
        videoText.appendChild(videoName);
        videoText.appendChild(videoSize);
        var removeVideoBtn = button('spc-remove-video', 'Убрать видео', 'close', 14);
        removeVideoBtn.id = 'spc-remove-video';
        videoInfo.appendChild(videoText);
        videoInfo.appendChild(removeVideoBtn);
        videoCard.appendChild(videoFrame);
        videoCard.appendChild(videoInfo);
        videoBox.appendChild(videoCard);

        /* ===== подвал ===== */
        var foot = make('div', 'spc-foot');
        var formError = make('p', 'spc-form-error');
        formError.id = 'spc-form-error';
        formError.setAttribute('role', 'alert');
        formError.hidden = true;
        var actions = make('div', 'spc-foot-actions');
        var cancelBtn = button('spc-cancel', 'Отмена');
        cancelBtn.id = 'spc-cancel';
        var submitBtn = make('button', 'spc-submit');
        submitBtn.type = 'submit';
        submitBtn.id = 'spc-submit';
        var submitSpin = make('span', 'spc-spinner spc-submit-spin');
        submitSpin.setAttribute('aria-hidden', 'true');
        var submitLabel = make('span', 'spc-submit-label', 'Опубликовать');
        submitBtn.appendChild(submitSpin);
        submitBtn.appendChild(submitLabel);
        actions.appendChild(cancelBtn);
        actions.appendChild(submitBtn);
        foot.appendChild(formError);
        foot.appendChild(actions);

        /* ----- сборка ----- */
        bodyGrid.appendChild(fields);
        bodyGrid.appendChild(previewWrap);
        bodyGrid.appendChild(format);
        bodyGrid.appendChild(videoBox);
        form.appendChild(bodyGrid);
        form.appendChild(foot);
        sheet.appendChild(head);
        sheet.appendChild(form);
        root.appendChild(backdrop);
        root.appendChild(sheet);
        document.body.appendChild(root);

        els = {
            root: root,
            backdrop: backdrop,
            sheet: sheet,
            form: form,
            head: head,
            closeBtn: closeBtn,
            heading: heading,
            bodyGrid: bodyGrid,
            fields: fields,
            title: titleInput,
            titleCount: titleCount,
            titleErr: titleErr,
            body: bodyInput,
            bodyCount: bodyCount,
            bodyErr: bodyErr,
            tagBox: tagBox,
            tagList: tagList,
            tagInput: tagInput,
            tagAdd: tagAdd,
            tagsCount: tagsCount,
            tagsErr: tagsErr,
            previewCard: previewCard,
            previewMeta: previewMeta,
            pvTitle: pvTitle,
            pvBody: pvBody,
            pvTags: pvTags,
            pvVideo: pvVideo,
            pvVideoName: pvVideoName,
            format: format,
            fontButtons: fontButtons,
            sizeButtons: sizeButtons,
            swatchButtons: swatchButtons,
            boldBtn: boldBtn,
            italicBtn: italicBtn,
            alignButtons: alignButtons,
            colorCurrent: colorCurrent,
            colorCurrentText: colorCurrentText,
            videoBox: videoBox,
            file: fileInput,
            addVideo: addVideo,
            videoReading: videoReading,
            videoErr: videoErr,
            videoCard: videoCard,
            videoEl: videoEl,
            videoName: videoName,
            videoSize: videoSize,
            removeVideo: removeVideoBtn,
            foot: foot,
            formError: formError,
            cancel: cancelBtn,
            submit: submitBtn,
            submitLabel: submitLabel
        };
    }

    /* ------------------------------ ошибки/рендер ---------------------------- */

    function setError(kind, msg) {
        if (!els) return;
        var m = msg || '';
        state.errors[kind] = m;
        if (kind === 'title') {
            els.titleErr.textContent = m;
            els.titleErr.hidden = !m;
            if (m) els.title.setAttribute('aria-invalid', 'true'); else els.title.removeAttribute('aria-invalid');
        } else if (kind === 'body') {
            els.bodyErr.textContent = m;
            els.bodyErr.hidden = !m;
            if (m) els.body.setAttribute('aria-invalid', 'true'); else els.body.removeAttribute('aria-invalid');
        } else if (kind === 'tags') {
            els.tagsErr.textContent = m;
            els.tagsErr.hidden = !m;
            els.tagBox.classList.toggle('is-invalid', !!m);
            if (m) els.tagInput.setAttribute('aria-invalid', 'true'); else els.tagInput.removeAttribute('aria-invalid');
        } else if (kind === 'video') {
            els.videoErr.textContent = m;
            els.videoErr.hidden = !m;
        } else if (kind === 'form') {
            els.formError.textContent = m;
            els.formError.hidden = !m;
        }
    }

    function renderCounters() {
        if (!els) return;
        var t = els.title.value.length;
        var b = els.body.value.length;
        els.titleCount.textContent = t + ' / ' + MAX_TITLE;
        els.bodyCount.textContent = b + ' / ' + MAX_BODY;
        els.titleCount.classList.toggle('is-near', t >= MAX_TITLE - 10);
        els.bodyCount.classList.toggle('is-near', b >= MAX_BODY - 100);
    }

    function renderPreviewTags() {
        if (!els) return;
        clearNode(els.pvTags);
        state.tags.forEach(function (tag) {
            els.pvTags.appendChild(make('span', 'spc-pv-tag', '#' + tag));
        });
    }

    function renderTags() {
        if (!els) return;
        clearNode(els.tagList);
        state.tags.forEach(function (tag, index) {
            var chip = make('span', 'spc-tag');
            chip.appendChild(make('span', 'spc-tag-hash', '#'));
            chip.appendChild(make('span', 'spc-tag-text', tag));
            var x = make('button', 'spc-tag-x');
            x.type = 'button';
            x.setAttribute('aria-label', 'Удалить тег #' + tag);
            x.title = 'Удалить тег';
            x.appendChild(icon('close', 12));
            x.addEventListener('click', function (ev) {
                ev.preventDefault();
                ev.stopPropagation();
                removeTag(index);
            });
            chip.appendChild(x);
            els.tagList.appendChild(chip);
        });
        els.tagsCount.textContent = state.tags.length + ' / ' + MAX_TAGS;
        els.tagInput.placeholder = state.tags.length >= MAX_TAGS ? 'Достигнут лимит — ' + MAX_TAGS + ' тегов' : 'Введите тег и нажмите Enter';
        els.tagBox.classList.toggle('is-full', state.tags.length >= MAX_TAGS);
        renderPreviewTags();
    }

    function renderStyleControls() {
        if (!els) return;
        var st = state.style;
        els.fontButtons.forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-font') === st.font ? 'true' : 'false'); });
        els.sizeButtons.forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-size') === st.size ? 'true' : 'false'); });
        els.swatchButtons.forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-color') === st.color ? 'true' : 'false'); });
        els.boldBtn.setAttribute('aria-pressed', st.bold ? 'true' : 'false');
        els.italicBtn.setAttribute('aria-pressed', st.italic ? 'true' : 'false');
        els.alignButtons.forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-align') === st.align ? 'true' : 'false'); });
        var info = null;
        for (var i = 0; i < COLORS.length; i++) if (COLORS[i].value === st.color) info = COLORS[i];
        els.colorCurrent.style.setProperty('--spc-current', st.color);
        els.colorCurrentText.textContent = (info ? info.name + ' · ' : '') + st.color;
    }

    function renderPreview() {
        if (!els) return;
        var st = state.style;
        var card = els.previewCard;
        card.setAttribute('data-font', st.font);
        card.setAttribute('data-size', st.size);
        card.setAttribute('data-align', st.align);
        card.setAttribute('data-bold', st.bold ? 'true' : 'false');
        card.setAttribute('data-italic', st.italic ? 'true' : 'false');
        card.style.setProperty('--spc-pv-color', st.color);

        var titleRaw = els.title.value;
        if (titleRaw.trim()) {
            els.pvTitle.textContent = titleRaw;
            els.pvTitle.classList.remove('is-placeholder');
        } else {
            els.pvTitle.textContent = 'Название поста';
            els.pvTitle.classList.add('is-placeholder');
        }
        var bodyRaw = els.body.value;
        if (bodyRaw.trim()) {
            els.pvBody.textContent = bodyRaw;
            els.pvBody.classList.remove('is-placeholder');
        } else {
            els.pvBody.textContent = 'Текст описания появится здесь';
            els.pvBody.classList.add('is-placeholder');
        }
        if (state.video) {
            els.pvVideo.hidden = false;
            els.pvVideoName.textContent = state.video.name;
        } else {
            els.pvVideo.hidden = true;
            els.pvVideoName.textContent = '';
        }
        var fontLabel = st.font;
        for (var i = 0; i < FONTS.length; i++) if (FONTS[i].value === st.font) fontLabel = FONTS[i].label;
        var bits = [fontLabel, st.size.toUpperCase()];
        if (st.bold) bits.push('B');
        if (st.italic) bits.push('I');
        if (st.align === 'center') bits.push('по центру');
        bits.push(st.color);
        els.previewMeta.textContent = bits.join(' · ');
    }

    function renderVideo() {
        if (!els) return;
        var v = state.video;
        var reading = state.videoReading;
        els.videoReading.hidden = !reading;
        els.addVideo.disabled = reading || state.busy;
        els.addVideo.hidden = !!v;
        els.videoCard.hidden = !v;
        els.removeVideo.disabled = state.busy;
        if (v) {
            els.videoName.textContent = v.name;
            var kind = 'MP4';
            if (v.mime === 'video/webm') kind = 'WebM';
            else if (v.mime === 'video/quicktime') kind = 'MOV';
            else if (v.mime === 'video/x-m4v' || v.mime === 'video/m4v') kind = 'M4V';
            els.videoSize.textContent = formatSize(v.size) + ' · ' + kind;
            var wantSrc = v.objectUrl || '';
            if ((els.videoEl.getAttribute('src') || '') !== wantSrc) {
                if (wantSrc) els.videoEl.src = wantSrc;
                else els.videoEl.removeAttribute('src');
            }
        } else {
            els.videoName.textContent = '';
            els.videoSize.textContent = '';
            if (els.videoEl.hasAttribute('src')) {
                try { els.videoEl.pause(); } catch (e) { /* тихо */ }
                els.videoEl.removeAttribute('src');
                try { els.videoEl.load(); } catch (e2) { /* тихо */ }
            }
        }
    }

    function renderAll() {
        if (!els) return;
        renderCounters();
        renderTags();
        renderStyleControls();
        renderVideo();
        renderPreview();
        updateBusyUi();
    }

    function updateBusyUi() {
        if (!els) return;
        var busy = !!state.busy;
        els.root.classList.toggle('spc-busy', busy);
        els.submit.disabled = busy;
        els.submit.classList.toggle('is-busy', busy);
        if (busy) els.submit.setAttribute('aria-busy', 'true'); else els.submit.removeAttribute('aria-busy');
        els.submitLabel.textContent = busy ? 'Публикуем…' : 'Опубликовать';
        els.cancel.disabled = busy;
        els.closeBtn.disabled = busy;
        els.addVideo.disabled = busy || state.videoReading;
        els.removeVideo.disabled = busy;
        els.tagAdd.disabled = busy;
    }

    /* --------------------------------- теги --------------------------------- */

    function normalizeTag(raw) {
        var t = String(raw == null ? '' : raw).replace(/^[\s#]+/, '').replace(/\s+/g, ' ').trim();
        if (!t) return '';
        var chars = t.split('');
        if (chars.length > MAX_TAG_LEN) t = chars.slice(0, MAX_TAG_LEN).join('').replace(/\s+$/, '');
        return t;
    }

    function sameTag(a, b) {
        return a.toLowerCase() === b.toLowerCase();
    }

    /* Возвращает 'ok' | 'dup' | 'limit' | 'empty'. */
    function addTagFromRaw(raw) {
        var tag = normalizeTag(raw);
        if (!tag) return 'empty';
        if (state.tags.length >= MAX_TAGS) return 'limit';
        for (var i = 0; i < state.tags.length; i++) if (sameTag(state.tags[i], tag)) return 'dup';
        state.tags.push(tag);
        return 'ok';
    }

    /* Забирает текст из поля тегов (включая строку с запятыми) и превращает в чипы. */
    function commitTagInput() {
        if (!els) return;
        var raw = els.tagInput.value;
        if (!raw || !raw.trim()) { els.tagInput.value = ''; return; }
        var parts = raw.split(/[,，]/);
        var kept = [];
        var changed = false;
        var limitHit = false;
        for (var i = 0; i < parts.length; i++) {
            var part = parts[i];
            if (!part.trim()) continue;
            if (limitHit) { kept.push(part.trim()); continue; }
            var res = addTagFromRaw(part);
            if (res === 'limit') {
                limitHit = true;
                kept.push(part.trim());
            } else if (res === 'ok' || res === 'dup') {
                changed = true;
            }
        }
        els.tagInput.value = kept.join(', ');
        if (limitHit) {
            setError('tags', 'Можно добавить не больше ' + MAX_TAGS + ' тегов. Удалите лишние, чтобы добавить новые.');
        } else if (changed || !els.tagInput.value) {
            setError('tags', '');
        }
        if (changed) renderTags();
    }

    function onTagInput() {
        if (!els) return;
        var v = els.tagInput.value;
        if (v.indexOf(',') === -1 && v.indexOf('，') === -1) {
            if (!v && state.tags.length < MAX_TAGS && state.errors.tags) setError('tags', '');
            return;
        }
        var parts = v.split(/[,，]/);
        var rest = parts.pop();
        var before = state.tags.length;
        var leftover = [];
        for (var i = 0; i < parts.length; i++) {
            var piece = String(parts[i]);
            if (!piece.trim()) continue;
            /* Пока есть место — превращаем в чип; всё, что не поместилось, оставляем в поле. */
            if (leftover.length) { leftover.push(piece.trim()); continue; }
            var res = addTagFromRaw(piece);
            if (res === 'limit') leftover.push(piece.trim());
        }
        var keepRest = rest.replace(/^\s+/, '');
        var nextValue = leftover.join(', ');
        if (keepRest.trim()) nextValue = nextValue ? nextValue + ', ' + keepRest : keepRest;
        els.tagInput.value = nextValue;
        var limitHit = leftover.length > 0;
        if (limitHit) {
            setError('tags', 'Можно добавить не больше ' + MAX_TAGS + ' тегов. Удалите лишние, чтобы добавить новые.');
        } else if (state.tags.length !== before) {
            setError('tags', '');
        }
        if (state.tags.length !== before) renderTags();
    }

    function removeTag(index) {
        if (!els || state.busy) return;
        if (index < 0 || index >= state.tags.length) return;
        state.tags.splice(index, 1);
        if (state.errors.tags) setError('tags', '');
        renderTags();
        focusEl(els.tagInput);
    }

    /* ------------------------------ оформление ------------------------------- */

    function setStyle(key, value) {
        var st = state.style;
        if (key === 'font') { if (!valueIn(FONTS, value)) return; st.font = value; }
        else if (key === 'size') { if (!valueIn(SIZES, value)) return; st.size = value; }
        else if (key === 'color') { if (!valueIn(COLORS, value)) return; st.color = value; }
        else if (key === 'align') { if (value !== 'left' && value !== 'center') return; st.align = value; }
        else if (key === 'bold' || key === 'italic') { st[key] = !!value; }
        else return;
        renderStyleControls();
        renderPreview();
    }

    /* -------------------------------- видео --------------------------------- */

    function clearVideoObjectUrl() {
        if (state.video && state.video.objectUrl) {
            try { URL.revokeObjectURL(state.video.objectUrl); } catch (e) { /* тихо */ }
        }
    }

    function handleVideoFile(file) {
        if (!file || state.busy) return;
        setError('video', '');
        var ext = fileExt(file.name);
        var mime = resolveVideoMime(file.type, ext);
        if (!mime) {
            setError('video', 'Неподдерживаемый формат видео. Выберите файл MP4, WebM, MOV или M4V.');
            return;
        }
        if (file.size > MAX_VIDEO_BYTES) {
            setError('video', 'Видео «' + (file.name || 'файл') + '» слишком большое — ' + formatSize(file.size) + '. Максимальный размер: 12 МБ.');
            return;
        }
        if (!file.size) {
            setError('video', 'Файл видео пустой. Выберите другое видео.');
            return;
        }
        var token = ++state.videoReadToken;
        state.videoReading = true;
        renderVideo();

        var reader;
        try {
            reader = new FileReader();
        } catch (e) {
            state.videoReading = false;
            setError('video', 'Не удалось прочитать видеофайл. Попробуйте ещё раз.');
            renderVideo();
            return;
        }
        reader.onload = function () {
            if (token !== state.videoReadToken || !state.open) return;
            state.videoReading = false;
            var dataUrl = reader.result;
            var comma = typeof dataUrl === 'string' ? dataUrl.indexOf(',') : -1;
            if (comma < 0) {
                setError('video', 'Не удалось прочитать видеофайл. Попробуйте ещё раз.');
                renderVideo();
                return;
            }
            var base64 = dataUrl.slice(comma + 1);
            var mimeFromData = /^data:([^;,]+)/i.exec(dataUrl);
            var finalMime = mime;
            if (mimeFromData && ALLOWED_VIDEO_MIMES[mimeFromData[1].toLowerCase()]) finalMime = mimeFromData[1].toLowerCase();

            /* заменяем ранее выбранное видео только после успешного чтения нового */
            clearVideoObjectUrl();
            var objUrl = '';
            try { objUrl = URL.createObjectURL(file); } catch (e) { objUrl = ''; }
            state.video = {
                name: String(file.name || ('video.' + ext)),
                mime: finalMime,
                size: file.size,
                base64: base64,
                objectUrl: objUrl
            };
            setError('video', '');
            if (state.errors.body) setError('body', '');
            if (state.errors.form) setError('form', '');
            renderVideo();
            renderPreview();
        };
        reader.onerror = function () {
            if (token !== state.videoReadToken || !state.open) return;
            state.videoReading = false;
            setError('video', 'Не удалось прочитать видеофайл. Попробуйте ещё раз.');
            renderVideo();
        };
        reader.onabort = function () {
            if (token !== state.videoReadToken || !state.open) return;
            state.videoReading = false;
            renderVideo();
        };
        try {
            reader.readAsDataURL(file);
        } catch (e) {
            state.videoReading = false;
            setError('video', 'Не удалось прочитать видеофайл. Попробуйте ещё раз.');
            renderVideo();
        }
    }

    function removeVideo() {
        if (!els || state.busy) return;
        state.videoReadToken += 1;
        state.videoReading = false;
        clearVideoObjectUrl();
        state.video = null;
        setError('video', '');
        renderVideo();
        renderPreview();
        els.file.value = '';
        focusEl(els.addVideo);
    }

    /* ----------------------------- скролл-лок ------------------------------- */

    function lockScroll() {
        if (state.scrollPrev || !document.body) return;
        var b = document.body;
        var h = document.documentElement;
        state.scrollPrev = { bOverflow: b.style.overflow, hOverflow: h.style.overflow, bPadRight: b.style.paddingRight };
        var gap = window.innerWidth - h.clientWidth;
        if (gap > 8) {
            var cur = parseFloat(window.getComputedStyle(b).paddingRight) || 0;
            b.style.paddingRight = (cur + gap) + 'px';
        }
        b.style.overflow = 'hidden';
        h.style.overflow = 'hidden';
    }

    function unlockScroll() {
        if (!state.scrollPrev || !document.body) return;
        var b = document.body;
        var h = document.documentElement;
        b.style.overflow = state.scrollPrev.bOverflow;
        h.style.overflow = state.scrollPrev.hOverflow;
        b.style.paddingRight = state.scrollPrev.bPadRight;
        state.scrollPrev = null;
    }

    /* -------------------------------- сброс --------------------------------- */

    function resetState() {
        state.tags = [];
        state.style = cloneStyle(DEFAULT_STYLE);
        state.busy = false;
        state.errors = { title: '', body: '', tags: '', video: '', form: '' };
        state.videoReadToken += 1;
        state.videoReading = false;
        clearVideoObjectUrl();
        state.video = null;
        if (!els) return;
        els.title.value = '';
        els.body.value = '';
        els.tagInput.value = '';
        els.file.value = '';
        try { els.videoEl.pause(); } catch (e) { /* тихо */ }
        els.videoEl.removeAttribute('src');
        try { els.videoEl.load(); } catch (e2) { /* тихо */ }
        setError('title', '');
        setError('body', '');
        setError('tags', '');
        setError('video', '');
        setError('form', '');
        renderAll();
    }

    /* ----------------------------- открыть/закрыть --------------------------- */

    function closeInternal() {
        if (!state.open) return;
        state.session += 1; // «отменяем» возможные хвосты onSubmit
        state.open = false;
        state.busy = false;
        var cb = state.opts && state.opts.onClose;
        state.opts = null;
        if (els) {
            els.root.hidden = true;
            els.root.removeAttribute('data-open');
            els.root.classList.remove('spc-busy');
        }
        unlockScroll();
        resetState();
        var prev = state.prevFocus;
        state.prevFocus = null;
        if (prev && document.contains(prev)) focusEl(prev, true);
        if (typeof cb === 'function') {
            try { cb(); } catch (e) { /* обработчик не должен ломать закрытие */ }
        }
    }

    function requestClose() {
        if (!state.open || state.busy) return;
        closeInternal();
    }

    function showComposer() {
        if (!state.open) return;
        ensureDom();
        state.busy = false;
        state.prevFocus = document.activeElement;
        lockScroll();
        renderAll();
        els.root.hidden = false;
        els.root.setAttribute('data-open', 'true');
        els.bodyGrid.scrollTop = 0;
        focusEl(els.title, true);
    }

    function open(opts) {
        opts = opts || {};
        var nextOpts = { onSubmit: opts.onSubmit, onClose: opts.onClose };
        if (state.open) {
            /* Уже открыт: обновляем колбэки, содержимое формы сохраняем. */
            state.opts = nextOpts;
            if (els && !state.busy) focusEl(els.title, true);
            return;
        }
        state.session += 1;
        state.opts = nextOpts;
        state.open = true;
        state.busy = false;
        if (!document.body) {
            if (!state.waitDom) {
                state.waitDom = true;
                document.addEventListener('DOMContentLoaded', function () {
                    state.waitDom = false;
                    if (state.open) showComposer();
                }, { once: true });
            }
            return;
        }
        showComposer();
    }

    /* ------------------------------- отправка -------------------------------- */

    function buildPayload(title, body) {
        var st = state.style;
        var v = state.video;
        return {
            title: title,
            body: body,
            tags: state.tags.slice(),
            style: { font: st.font, color: st.color, size: st.size, align: st.align, bold: !!st.bold, italic: !!st.italic },
            video_base64: v ? v.base64 : null,
            video_mime: v ? v.mime : null,
            video_name: v ? v.name : null
        };
    }

    function setBusy(on) {
        state.busy = !!on;
        updateBusyUi();
    }

    function handleSubmit() {
        if (!state.open || state.busy || !els) return;
        setError('form', '');
        /* «Хвост» из поля тегов (в т.ч. строка с запятыми) фиксируем перед сборкой payload. */
        commitTagInput();
        if (state.videoReading) {
            setError('form', 'Дождитесь окончания загрузки видео и попробуйте ещё раз.');
            return;
        }
        var title = els.title.value.trim();
        var body = els.body.value;
        var firstInvalid = null;
        var firstMsg = '';
        var ok = true;

        if (!title) {
            var tMsg = 'Введите название поста.';
            setError('title', tMsg);
            ok = false;
            firstInvalid = els.title;
            firstMsg = tMsg;
        } else if (title.length > MAX_TITLE) {
            var tLenMsg = 'Название не должно быть длиннее ' + MAX_TITLE + ' символов.';
            setError('title', tLenMsg);
            ok = false;
            firstInvalid = els.title;
            firstMsg = tLenMsg;
        } else {
            setError('title', '');
        }

        if (!body.trim() && !state.video) {
            var bMsg = 'Добавьте описание или прикрепите видео — пустой пост опубликовать нельзя.';
            setError('body', bMsg);
            ok = false;
            if (!firstInvalid) { firstInvalid = els.body; firstMsg = bMsg; }
        } else {
            setError('body', '');
        }

        if (!ok) {
            if (firstMsg) setError('form', firstMsg);
            if (firstInvalid) focusEl(firstInvalid, false);
            return;
        }

        var onSubmit = state.opts ? state.opts.onSubmit : null;
        if (typeof onSubmit !== 'function') {
            setError('form', 'Публикация сейчас недоступна: обработчик отправки не задан.');
            return;
        }

        var payload = buildPayload(title, body);
        var session = state.session;
        setBusy(true);

        var result;
        try {
            result = onSubmit(payload);
        } catch (err) {
            if (session === state.session && state.open) {
                setBusy(false);
                setError('form', errorText(err));
            }
            return;
        }

        Promise.resolve(result).then(function (res) {
            if (session !== state.session || !state.open) return;
            if (res === false) {
                setBusy(false);
                setError('form', 'Не удалось опубликовать пост. Попробуйте ещё раз.');
                return;
            }
            /* Успех: закрываем и очищаем форму (onClose вызовется из closeInternal). */
            closeInternal();
        }, function (err) {
            if (session !== state.session || !state.open) return;
            setBusy(false);
            setError('form', errorText(err));
        });
    }

    /* --------------------------------- события ------------------------------- */

    function trapFocus(ev) {
        var nodes = els.sheet.querySelectorAll('button:not([disabled]), input:not([disabled]):not([tabindex="-1"]), textarea:not([disabled]), select:not([disabled]), [href], video[controls]');
        var list = [];
        for (var i = 0; i < nodes.length; i++) {
            var n = nodes[i];
            if (n.tabIndex < 0) continue;
            if (n.closest && n.closest('[hidden]')) continue;
            var rects = n.getClientRects ? n.getClientRects() : null;
            if (n.offsetParent === null && (!rects || rects.length === 0)) continue;
            list.push(n);
        }
        if (!list.length) return;
        var first = list[0];
        var last = list[list.length - 1];
        var active = document.activeElement;
        if (ev.shiftKey) {
            if (active === first || !els.sheet.contains(active)) {
                ev.preventDefault();
                focusEl(last, false);
            }
        } else if (active === last || !els.sheet.contains(active)) {
            ev.preventDefault();
            focusEl(first, false);
        }
    }

    function onDocKeydown(ev) {
        if (!state.open || !els) return;
        if (ev.key === 'Escape' || ev.key === 'Esc') {
            if (state.busy) return;
            ev.preventDefault();
            ev.stopPropagation();
            requestClose();
            return;
        }
        if (ev.key === 'Tab') trapFocus(ev);
    }

    function bindEvents() {
        els.closeBtn.addEventListener('click', requestClose);
        els.cancel.addEventListener('click', requestClose);
        els.backdrop.addEventListener('click', requestClose);
        els.form.addEventListener('submit', function (ev) {
            ev.preventDefault();
            handleSubmit();
        });

        els.title.addEventListener('input', function () {
            renderCounters();
            if (state.errors.title) setError('title', '');
            if (state.errors.form) setError('form', '');
            renderPreview();
        });
        els.body.addEventListener('input', function () {
            renderCounters();
            if (state.errors.body) setError('body', '');
            if (state.errors.form) setError('form', '');
            renderPreview();
        });

        els.tagInput.addEventListener('keydown', function (ev) {
            if (ev.isComposing) return;
            if (ev.key === 'Enter') {
                ev.preventDefault();
                commitTagInput();
            } else if (ev.key === ',' || ev.key === '，') {
                ev.preventDefault();
                commitTagInput();
            } else if (ev.key === 'Backspace' && els.tagInput.value === '' && state.tags.length && !state.busy) {
                removeTag(state.tags.length - 1);
            }
        });
        els.tagInput.addEventListener('input', onTagInput);
        els.tagAdd.addEventListener('click', function () {
            if (state.busy) return;
            commitTagInput();
            focusEl(els.tagInput);
        });
        els.tagBox.addEventListener('click', function (ev) {
            var b = ev.target && ev.target.closest ? ev.target.closest('button') : null;
            if (!b) focusEl(els.tagInput);
        });

        els.format.addEventListener('click', function (ev) {
            var node = ev.target && ev.target.closest ? ev.target.closest('button') : null;
            if (!node || !els.format.contains(node)) return;
            if (node.hasAttribute('data-font')) setStyle('font', node.getAttribute('data-font'));
            else if (node.hasAttribute('data-size')) setStyle('size', node.getAttribute('data-size'));
            else if (node.hasAttribute('data-color')) setStyle('color', node.getAttribute('data-color'));
            else if (node.hasAttribute('data-toggle')) {
                var key = node.getAttribute('data-toggle');
                setStyle(key, !state.style[key]);
            } else if (node.hasAttribute('data-align')) setStyle('align', node.getAttribute('data-align'));
        });

        els.addVideo.addEventListener('click', function () {
            if (state.busy) return;
            els.file.click();
        });
        els.file.addEventListener('change', function () {
            var f = els.file.files && els.file.files[0] ? els.file.files[0] : null;
            /* сбрасываем value, чтобы повторный выбор того же файла снова вызвал change */
            try { els.file.value = ''; } catch (e) { /* тихо */ }
            if (f) handleVideoFile(f);
        });
        els.removeVideo.addEventListener('click', removeVideo);

        document.addEventListener('keydown', onDocKeydown, true);
    }

    function ensureDom() {
        if (els) return;
        buildDom();
        bindEvents();
        renderAll();
    }

    /* ----------------------------- публичный API ----------------------------- */

    window.SynapsePostComposer = {
        open: open,
        close: function () { closeInternal(); },
        isOpen: function () { return state.open === true; }
    };

    try { window.__MODULES = window.__MODULES || {}; window.__MODULES['social_composer'] = true; } catch (e) { /* тихо */ }
})();
