/* Register the PWA service worker only in a normal HTTPS browser.
   The APK already ships all files locally, so the WebView bridge must not
   install a service worker on top of the appassets origin. */
(function () {
  if (!("serviceWorker" in navigator)) return;
  if (window.MdmAndroid) return;
  if (!/^https?:$/.test(window.location.protocol)) return;

  window.addEventListener("load", function () {
    navigator.serviceWorker.register("sw.js", { scope: "./" }).catch(function () {
      /* Offline caching is optional; the app still runs normally. */
    });
  });
})();
