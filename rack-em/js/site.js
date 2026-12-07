// Pool Master Counter - the customer site's small helpers. No libraries.
// - "js" on <html> so the scroll reveals only hide things when this script runs;
// - things marked .reveal (and each chapter's ball) slide in once on screen;
// - a screenshot link (a.zoom) opens the picture bigger in a dialog
//   (without JavaScript it just opens the image).
(function () {
  var root = document.documentElement;
  root.classList.add("js");

  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var items = document.querySelectorAll(".reveal, .chapter-head");
  if (reduce || !("IntersectionObserver" in window)) {
    items.forEach(function (el) { el.classList.add("in"); });
  } else {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); }
      });
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.08 });
    items.forEach(function (el) { io.observe(el); });
  }

  // the zoom dialog
  var dialog = null, dImg = null, dCap = null, lastFocus = null;
  function ensureDialog() {
    if (dialog) return;
    dialog = document.createElement("dialog");
    dialog.className = "zoomer";
    dialog.setAttribute("aria-label", "Screenshot, larger");
    var close = document.createElement("button");
    close.className = "close";
    close.type = "button";
    close.setAttribute("aria-label", "Close");
    close.textContent = "×";
    close.addEventListener("click", function () { dialog.close(); });
    dImg = document.createElement("img");
    dCap = document.createElement("p");
    dialog.appendChild(close);
    dialog.appendChild(dImg);
    dialog.appendChild(dCap);
    dialog.addEventListener("click", function (e) { if (e.target === dialog) dialog.close(); });
    dialog.addEventListener("close", function () { if (lastFocus) lastFocus.focus(); });
    document.body.appendChild(dialog);
  }
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a.zoom");
    if (!a || typeof HTMLDialogElement === "undefined") return;
    var img = a.querySelector("img");
    if (!img) return;
    e.preventDefault();
    ensureDialog();
    lastFocus = a;
    dImg.src = a.getAttribute("href");
    dImg.alt = img.alt;
    var fig = a.closest("figure");
    var cap = fig && fig.querySelector("figcaption");
    dCap.textContent = cap ? cap.textContent : "";
    dialog.showModal();
  });
})();
