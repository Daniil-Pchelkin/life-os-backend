/* ------------------------------------------------------------------------
   AvatarKit — встроенная галерея аватарок Synapse.
   Один источник правды для профиля, отношений и друзей: и id хранится в
   state.profile.avatarId, и рисование одинаковое во всех разделах.

   API (совместим с профилем и настройками):
     window.AvatarKit.LIST            — [{id, name, from, to, glyph}]
     window.AvatarKit.get(id)         — {id, name, from, to, glyph} (или null)
     window.AvatarKit.html(id, cls)   — строка <span class="avatar-kit ...">
     window.AvatarKit.letter(name)    — буква-фолбэк

   Рисование полностью на CSS: градиент по data-avatar + символ в
   .avatar-glyph. Никаких сетевых картинок и дублирующихся SVG-id, поэтому
   работает офлайн, в APK и в любом количестве копий на странице.
   ------------------------------------------------------------------------ */
(function () {
    "use strict";

    var LIST = [
        { id: "ember",    name: "Уголь",   from: "#dbd7dd", to: "#35332d", glyph: "✦" },
        { id: "aurora",   name: "Сияние",  from: "#3e5e4a", to: "#35332d", glyph: "◎" },
        { id: "midnight", name: "Полночь", from: "#35332d", to: "#e0d7c8", glyph: "☾" },
        { id: "forest",   name: "Хвоя",    from: "#486a53", to: "#e0d7c8", glyph: "❖" },
        { id: "sand",     name: "Песок",   from: "#dbd7dd", to: "#35332d", glyph: "☀" },
        { id: "steel",    name: "Сталь",   from: "#2c2822", to: "#6b6357", glyph: "◈" },
        { id: "wine",     name: "Вино",    from: "#dbd7dd", to: "#e0d7c8", glyph: "❥" },
        { id: "ash",      name: "Пепел",   from: "#464036", to: "#e0d7c8", glyph: "✧" },
        { id: "coral",    name: "Коралл",  from: "#dbd7dd", to: "#35332d", glyph: "✺" },
        { id: "mint",     name: "Мята",    from: "#3e5e4a", to: "#35332d", glyph: "❋" },
        { id: "plum",     name: "Слива",   from: "#464036", to: "#645468", glyph: "♢" },
        { id: "sky",      name: "Небо",    from: "#35332d", to: "#35332d", glyph: "☁" }
    ];

    function get(id) {
        for (var i = 0; i < LIST.length; i++) if (LIST[i].id === id) return LIST[i];
        return null;
    }

    function letter(name) {
        var s = String(name || "").trim();
        return s ? s.charAt(0).toUpperCase() : "•";
    }

    function html(id, cls) {
        var a = get(id);
        var c = "avatar-kit" + (cls ? " " + cls : "");
        if (!a) {
            return '<span class="' + c + ' is-empty" aria-hidden="true"></span>';
        }
        return '<span class="' + c + '" data-avatar="' + a.id + '" aria-hidden="true">' +
            '<span class="avatar-glyph">' + a.glyph + '</span>' +
            '<span class="avatar-shine"></span>' +
            '</span>';
    }

    window.AvatarKit = { LIST: LIST, get: get, html: html, letter: letter };
    window.__MODULES = window.__MODULES || {};
    window.__MODULES["avatars"] = true;
})();
