/* =====================================================================
   МОДУЛЬ version — ЕДИНЫЙ ИСТОЧНИК ВЕРСИИ ПРИЛОЖЕНИЯ.

   Зачем отдельный файл. Номер версии нужен в двух местах: на экране
   профиля («Версия 1.0.0») и в проверке обновлений, которая сравнивает
   установленную сборку с той, что лежит на сервере. Пока номера живут
   строками по коду, они расходятся: в профиле одно, в проверке другое,
   а в собранном APK — третье. Теперь номер объявлен ровно здесь, и все
   читают window.APP_VERSION / window.APP_VERSION_CODE.

   ВАЖНО: файл грузится ПЕРВЫМ в CORE_MODULES (index.html), поэтому к
   моменту запуска остальных модулей версия уже известна.

   Нативноить определяем только через Capacitor. User-agent для этого не
   годится: он врёт в WebView, в эмуляторах и легко подделывается. Если
   Capacitor не подключён (обычный браузер или Telegram Mini App),
   window.APP_IS_NATIVE остаётся false, и проверка обновлений молчит.
   ===================================================================== */
(function () {
    "use strict";

    window.__MODULES = window.__MODULES || {};

    /* Номер сборки. Менять ЗДЕСЬ и только здесь — вместе с versionCode
       в Android-проекте при выпуске нового APK. */
    window.APP_VERSION = "1.5.10";
    window.APP_VERSION_CODE = 164;

    /* True только внутри нативной оболочки Capacitor. */
    window.APP_IS_NATIVE = !!(window.Capacitor &&
        typeof window.Capacitor.isNativePlatform === "function" &&
        window.Capacitor.isNativePlatform());

    /* Понятная подпись для интерфейса: чтобы «Версия » не собиралась
       конкатенацией в разных местах. */
    window.APP_VERSION_LABEL = "Версия " + window.APP_VERSION;

    /* Платформа одним словом — пригодится в отчётах об ошибках. */
    window.APP_PLATFORM = window.APP_IS_NATIVE ? "native" : "web";

    window.__MODULES["version"] = true;
})();
