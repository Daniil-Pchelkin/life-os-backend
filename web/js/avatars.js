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
        { id: "ember",    name: "Уголь",   from: "#f6d7a3", to: "#b4552c", glyph: "✦" },
        { id: "aurora",   name: "Сияние",  from: "#b9f0d2", to: "#2c6f74", glyph: "◎" },
        { id: "midnight", name: "Полночь", from: "#8ea2d8", to: "#1d2140", glyph: "☾" },
        { id: "forest",   name: "Хвоя",    from: "#cfe3a8", to: "#354d27", glyph: "❖" },
        { id: "sand",     name: "Песок",   from: "#f3e4c4", to: "#8a6640", glyph: "☀" },
        { id: "steel",    name: "Сталь",   from: "#e6ebf2", to: "#5d6878", glyph: "◈" },
        { id: "wine",     name: "Вино",    from: "#f2b6b0", to: "#5e1f2c", glyph: "❥" },
        { id: "ash",      name: "Пепел",   from: "#d9d6cf", to: "#3b3936", glyph: "✧" },
        { id: "coral",    name: "Коралл",  from: "#ffd2c2", to: "#b3463c", glyph: "✺" },
        { id: "mint",     name: "Мята",    from: "#d6f5e4", to: "#36796a", glyph: "❋" },
        { id: "plum",     name: "Слива",   from: "#e6c2e8", to: "#4b2a5e", glyph: "♢" },
        { id: "sky",      name: "Небо",    from: "#cfe6ff", to: "#2f5585", glyph: "☁" }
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
