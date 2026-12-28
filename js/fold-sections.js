// Sections that fold, as the scoreboard's own parts do (2026-12-28, the owner, of the recording page: "i need the
// title of the sections to be bigger font animate the collapse expand ad it is in the main page"): a wide bar in
// the accent, its name big, what's inside in a line under it, a chevron. A tap grows it open or shrinks it closed
// where it stands; a finger drawn sideways across the bar slides it in from that side, or off with the finger - the
// main page's fold (js/app.js foldWithSlide), for the recording and cues pages (record.html, cues.html and the cue
// viewer's own sections, js/cue-viewer.js). Each one open or folded as it was left, on this device.
//
// <section class="fold-sec" data-fold="key" [data-fold-shut]>   (data-fold-shut: folded until opened)
//   <button type="button" class="fold-bar"><span class="fold-text"><span class="fold-title">Name
//     <small class="fold-note">(a note)</small></span><span class="fold-sum">what's inside</span></span>
//     <span class="fold-chev" aria-hidden="true">(an svg)</span></button>
//   <div class="fold-body">...</div>
// </section>
//
// window.PMCFold = { apply(root) - the sections in it as they were left, open(section, on), isOpen(section),
//   CHEVRON - the bar's chevron, as markup }
(function () {
  "use strict";
  var KEY = "pmc-folds.v1";
  var SLIDE_IN_MS = 380, SLIDE_OUT_MS = 300, EASE = "cubic-bezier(0.22, 0.8, 0.24, 1)";
  var SWIPE_PX = 40, SWIPE_MS = 700, EDGE_PX = 24;
  var CHEVRON = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>';

  var CSS = [
    ".fold-sec { margin-top: 18px; }",
    ".fold-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; box-sizing: border-box; margin: 0; padding: 12px 16px; min-height: 56px;",
    "  border: 1px solid color-mix(in srgb, var(--accent, #e8b923) 55%, var(--border, #4a1e1e)); border-left: 6px solid var(--accent, #e8b923); border-radius: 12px;",
    "  background: color-mix(in srgb, var(--accent, #e8b923) 14%, var(--panel, #241010)); color: var(--text, #f6efe9); font: inherit; text-align: left; cursor: pointer;",
    "  touch-action: pan-y; -webkit-tap-highlight-color: transparent; }",
    ".fold-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }",
    ".fold-title { font-size: 1.2rem; font-weight: 800; letter-spacing: 0.05em; text-transform: uppercase; overflow-wrap: anywhere; }",
    ".fold-title .fold-note { font-size: 0.75rem; font-weight: 700; letter-spacing: 0; text-transform: none; color: var(--rec, #ff4d4d); margin-left: 6px; white-space: nowrap; }",
    ".fold-title .fold-note[hidden] { display: none; }",
    ".fold-sum { font-size: 0.85rem; color: var(--text-dim, #c9a2a2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }",
    ".fold-chev { display: inline-flex; flex: 0 0 auto; color: var(--accent, #e8b923); transform: scale(1.2); transition: transform 0.2s ease; }",
    ".fold-chev svg { display: block; }",
    ".fold-sec.folded > .fold-bar .fold-chev { transform: rotate(-90deg) scale(1.45); }",
    ".fold-body { margin-top: 8px; background: var(--panel, #241010); border: 1px solid var(--border, #4a1e1e); border-radius: 12px; padding: 12px 14px; }",
    ".fold-sec.folded > .fold-body { display: none; }"
  ].join("\n");

  function kept() {
    try { var v = JSON.parse(localStorage.getItem(KEY) || "{}"); return v && typeof v === "object" ? v : {}; } catch (e) { return {}; }
  }
  function keep(sec, open) {
    var k = sec.getAttribute("data-fold");
    if (!k) return;
    var all = kept();
    all[k] = open ? 1 : 0;
    try { localStorage.setItem(KEY, JSON.stringify(all)); } catch (e) {}
  }
  function barOf(sec) { for (var i = 0; i < sec.children.length; i++) if (sec.children[i].classList.contains("fold-bar")) return sec.children[i]; return null; }
  function bodyOf(sec) { for (var i = 0; i < sec.children.length; i++) if (sec.children[i].classList.contains("fold-body")) return sec.children[i]; return null; }
  function isOpen(sec) { return !!sec && !sec.classList.contains("folded"); }
  // (at once - no animation)
  function set(sec, open) {
    sec.classList.toggle("folded", !open);
    var bar = barOf(sec);
    if (bar) bar.setAttribute("aria-expanded", open ? "true" : "false");
  }
  function apply(root) {
    if (!document.getElementById("fold-style")) {
      var st = document.createElement("style");
      st.id = "fold-style";
      st.textContent = CSS;
      document.head.appendChild(st);
    }
    var all = kept();
    Array.prototype.forEach.call((root || document).querySelectorAll(".fold-sec"), function (sec, i) {
      var k = sec.getAttribute("data-fold"), body = bodyOf(sec), bar = barOf(sec);
      if (body && bar) {
        if (!body.id) body.id = "fold-body-" + (k || i);
        bar.setAttribute("aria-controls", body.id);
      }
      set(sec, k && k in all ? !!all[k] : !sec.hasAttribute("data-fold-shut"));
    });
  }

  // ---- the fold, seen: grows / shrinks (a tap), slides in from a side / off to it (a swipe) ----
  var sliding = typeof WeakMap === "function" ? new WeakMap() : null;
  function canSlide(el) {
    var still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    return !still && !!sliding && !!el && typeof el.animate === "function";
  }
  // (the body between nothing - no height, off to the side, unseen - and itself)
  function frames(el, side) {
    var cs = getComputedStyle(el), box = el.getBoundingClientRect();
    var far = Math.round(Math.max(60, Math.min(260, box.width * 0.3))) * side;
    return {
      gone: { height: "0px", marginTop: "0px", marginBottom: "0px", paddingTop: "0px", paddingBottom: "0px", borderTopWidth: "0px", borderBottomWidth: "0px",
        opacity: 0, transform: "translateX(" + far + "px)", overflow: "hidden" },
      there: { height: cs.height, marginTop: cs.marginTop, marginBottom: cs.marginBottom, paddingTop: cs.paddingTop, paddingBottom: cs.paddingBottom,
        borderTopWidth: cs.borderTopWidth, borderBottomWidth: cs.borderBottomWidth, opacity: 1, transform: "translateX(0px)", overflow: "hidden" }
    };
  }
  // dir: +1 a swipe to the right, -1 to the left, 0 a tap (it grows and shrinks where it stands)
  function fold(sec, open, dir) {
    var body = bodyOf(sec);
    if (open === isOpen(sec)) return;
    keep(sec, open);
    if (!canSlide(body)) { set(sec, open); return; }
    if (sliding.get(sec)) return; // (its fold is on its way)
    // (nothing goes past the page's side for the time of the slide)
    var clip = function (on) { document.documentElement.style.overflowX = on ? "clip" : ""; };
    if (open) set(sec, true);
    var f = frames(body, open ? -dir : dir);
    sliding.set(sec, true);
    clip(true);
    var a = body.animate(open ? [f.gone, f.there] : [f.there, f.gone], { duration: open ? SLIDE_IN_MS : SLIDE_OUT_MS, easing: EASE, fill: "both" });
    var over = function () {
      a.onfinish = a.oncancel = null;
      sliding.delete(sec);
      clip(false);
      if (!open) set(sec, false);
      try { a.cancel(); } catch (e) {}
    };
    a.onfinish = over;
    a.oncancel = over;
  }
  function open(sec, on) { if (sec) fold(sec, on !== false, 0); }

  function secOfBar(target) {
    var bar = target && target.closest ? target.closest(".fold-bar") : null;
    return bar && bar.parentElement && bar.parentElement.classList.contains("fold-sec") ? bar.parentElement : null;
  }
  var swallow = null;
  document.addEventListener("click", function (e) {
    var sec = secOfBar(e.target);
    if (!sec) return;
    if (swallow && swallow.sec === sec && Date.now() <= swallow.until) { swallow = null; return; } // (the swipe's own click: not a second fold)
    fold(sec, !isOpen(sec), 0);
  });
  // 👆 a swipe across a bar: 40px or more, mostly sideways, within 0.7 s, not begun at the screen's edge (the
  // browser's own back swipe) - its tap, sliding from the side the finger came from
  var from = null;
  document.addEventListener("touchstart", function (e) {
    from = null;
    if (e.touches.length !== 1) return;
    var t = e.touches[0], sec = secOfBar(e.target);
    if (!sec || t.clientX < EDGE_PX || t.clientX > window.innerWidth - EDGE_PX) return;
    from = { sec: sec, x: t.clientX, y: t.clientY, at: Date.now() };
  }, { passive: true });
  document.addEventListener("touchcancel", function () { from = null; }, { passive: true });
  document.addEventListener("touchend", function (e) {
    var f = from, t = e.changedTouches && e.changedTouches[0];
    from = null;
    if (!f || !t || e.touches.length) return;
    var dx = t.clientX - f.x, dy = t.clientY - f.y;
    if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) < 2 * Math.abs(dy) || Date.now() - f.at > SWIPE_MS || !document.contains(f.sec)) return;
    fold(f.sec, !isOpen(f.sec), dx > 0 ? 1 : -1);
    swallow = { sec: f.sec, until: Date.now() + 500 };
  }, { passive: true });

  window.PMCFold = { apply: apply, open: open, isOpen: isOpen, CHEVRON: CHEVRON };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { apply(document); });
  else apply(document);
})();
