/* Ripple-волна по нажатию на кнопки, плитки и карточки.
   Сидит на делегированном pointerdown, ничего не хранит в состоянии.
   Уважает prefers-reduced-motion. */
(function () {
    "use strict";
    if (typeof document === "undefined") return;
    var reduce = false;
    try {
        reduce = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    } catch (e) {}
    if (reduce) return;

    var SELECTOR = "button, .t-btn, .u2-act, .chip, .dock-btn, .course-card, .t-panel";

    function spawn(host, x, y) {
        var rect = host.getBoundingClientRect();
        var size = Math.max(rect.width, rect.height) * 1.1;
        var r = document.createElement("span");
        r.className = "fx-ripple";
        r.style.width = size + "px";
        r.style.height = size + "px";
        r.style.left = (x - rect.left - size / 2) + "px";
        r.style.top = (y - rect.top - size / 2) + "px";
        try { host.appendChild(r); } catch (e) { return; }
        setTimeout(function () { try { r.remove(); } catch (e) {} }, 560);
    }

    document.addEventListener("pointerdown", function (ev) {
        if (ev.button !== undefined && ev.button !== 0) return;
        var el = ev.target;
        var host = null;
        while (el && el !== document.body) {
            if (el.matches && el.matches(SELECTOR)) {
                host = el;
                if (host.classList && (host.classList.contains("t-panel") || host.classList.contains("course-card"))) {
                    if (host.scrollWidth > host.clientWidth + 2) host = null;
                }
                break;
            }
            el = el.parentElement;
        }
        if (!host) return;
        if (host.disabled || host.getAttribute("aria-disabled") === "true") return;
        try {
            var cs = getComputedStyle(host);
            if (cs.overflow === "hidden") {
                // чтобы волна не выходила за скруглённые края
            } else if (!host.classList.contains("t-panel") && !host.classList.contains("course-card")) {
                host.style.overflow = "hidden";
            }
        } catch (e) {}
        spawn(host, ev.clientX, ev.clientY);
    }, { passive: true });
})();
