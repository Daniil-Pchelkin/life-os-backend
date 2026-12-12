/* ------------------------------------------------------------------------
   AvatarKit — встроенная галерея аватарок Synapse.
   Один источник правды для профиля, отношений и друзей: и id хранится в
   state.profile.avatarId, и рисование одинаковое во всех разделах.

   API:
     window.AvatarKit.LIST            — [{id, name}]
     window.AvatarKit.get(id)         — {id, name, from, to, glyph} (или null)
     window.AvatarKit.html(id, cls)   — строка <span class="avatar-kit ...">
     window.AvatarKit.letter(name)    — буква-фолбэк
   ------------------------------------------------------------------------ */
(function () {
    "use strict";

    var LIST = [
        { id: "ember",    name: "Уголь",     from: "#f4a28c", to: "#8a4a3a", glyph: "flame" },
        { id: "aurora",   name: "Сияние",    from: "#8fb7c9", to: "#2f4350", glyph: "rings" },
        { id: "midnight", name: "Полночь",   from: "#7a7fd6", to: "#242744", glyph: "moon" },
        { id: "forest",   name: "Хвоя",      from: "#8fbf9a", to: "#2f4036", glyph: "leaf" },
        { id: "sand",     name: "Песок",     from: "#e8c98f", to: "#8a6a3c", glyph: "sun" },
        { id: "steel",    name: "Сталь",     from: "#b9c2cc", to: "#39424c", glyph: "blade" },
        { id: "wine",     name: "Вино",      from: "#c98a9a", to: "#4a2a33", glyph: "drop" },
        { id: "ash",      name: "Пепел",     from: "#c9c2b6", to: "#4a463f", glyph: "spark" }
    ];

    function get(id) {
        for (var i = 0; i < LIST.length; i++) if (LIST[i].id === id) return LIST[i];
        return null;
    }

    function letter(name) {
        var s = String(name || "").trim();
        return s ? s.charAt(0).toUpperCase() : "•";
    }

    function glyphPath(kind) {
        switch (kind) {
            case "flame": return '<path d="M50 26c9 12 15 19 15 28a15 15 0 0 1-30 0c0-9 6-16 15-28z" fill="rgba(16,10,8,.55)"/>';
            case "rings": return '<circle cx="50" cy="50" r="16" fill="none" stroke="rgba(10,16,20,.6)" stroke-width="3"/><circle cx="50" cy="50" r="25" fill="none" stroke="rgba(10,16,20,.32)" stroke-width="2"/>';
            case "moon":  return '<path d="M58 30a22 22 0 1 0 12 34A24 24 0 0 1 58 30z" fill="rgba(10,12,26,.6)"/>';
            case "leaf":  return '<path d="M50 70c-14-6-19-18-16-32 15-1 26 6 29 19-1 8-6 12-13 13z" fill="rgba(10,18,12,.6)"/>';
            case "sun":   return '<circle cx="50" cy="50" r="12" fill="rgba(38,26,10,.55)"/><g stroke="rgba(38,26,10,.4)" stroke-width="3" stroke-linecap="round"><path d="M50 24v8M50 68v8M24 50h8M68 50h8"/></g>';
            case "blade": return '<path d="M50 24l7 26-7 26-7-26z" fill="rgba(12,14,18,.55)"/>';
            case "drop":  return '<path d="M50 28c10 14 16 21 16 29a16 16 0 0 1-32 0c0-8 6-15 16-29z" fill="rgba(26,10,16,.55)"/>';
            default:      return '<path d="M50 30l5 15 15 5-15 5-5 15-5-15-15-5 15-5z" fill="rgba(14,13,12,.55)"/>';
        }
    }

    function html(id, cls) {
        var a = get(id);
        var c = "avatar-kit" + (cls ? " " + cls : "");
        if (!a) {
            return '<span class="' + c + ' is-empty" aria-hidden="true"></span>';
        }
        return '<span class="' + c + '" aria-hidden="true">' +
            '<svg viewBox="0 0 100 100" width="100%" height="100%">' +
            '<defs><linearGradient id="ak-' + a.id + '" x1="0" y1="0" x2="1" y2="1">' +
            '<stop offset="0" stop-color="' + a.from + '"/>' +
            '<stop offset="1" stop-color="' + a.to + '"/>' +
            '</linearGradient></defs>' +
            '<circle cx="50" cy="50" r="50" fill="url(#ak-' + a.id + ')"/>' +
            '<circle cx="50" cy="50" r="49" fill="none" stroke="rgba(255,238,210,.35)" stroke-width="2"/>' +
            glyphPath(a.glyph) +
            '</svg></span>';
    }

    window.AvatarKit = { LIST: LIST, get: get, html: html, letter: letter };
    window.__MODULES = window.__MODULES || {};
    window.__MODULES["avatars"] = true;
})();
