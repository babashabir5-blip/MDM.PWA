/* Android WebView bridge.
   This file does nothing in a normal browser. Inside the Android app it
   routes printing to Android's print service and downloads to the system
   "save as" picker, because WebView does not implement window.print() or
   blob downloads itself. */
(function () {
  if (!window.MdmAndroid) return;

  try {
    window.print = function () {
      window.MdmAndroid.printPage(document.title || "MDM report");
    };
  } catch (err) { /* keep the browser behaviour if the bridge rejects it */ }

  document.addEventListener("click", function (event) {
    var link = event.target && event.target.closest ? event.target.closest("a[download]") : null;
    if (!link || !window.MdmAndroid || typeof window.MdmAndroid.saveBase64File !== "function") return;
    var href = link.getAttribute("href") || "";
    if (href.indexOf("data:") !== 0) return;
    var comma = href.indexOf(",");
    if (comma < 0) return;
    event.preventDefault();
    var meta = href.slice(5, comma);
    var base64 = href.slice(comma + 1);
    var mime = meta.split(";")[0] || "application/octet-stream";
    try {
      window.MdmAndroid.saveBase64File(link.getAttribute("download") || "download", base64, mime);
    } catch (err) { /* ignore and let the WebView try its default */ }
  }, true);
})();
