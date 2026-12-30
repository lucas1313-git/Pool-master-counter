// 🖱️ The context menu (2026-12-28, the owner: "if we use right click and 2 finger, it should open a menu like all the
// apps do never do an action directly"; "for a tablet or phone right click should be a 2 finger click").
//
// One menu for the whole app. This file knows only the DOM, where to put the menu, the keyboard, the two-finger
// tap, the theme's variables and the analytics hooks: what each menu holds, in the user's language, js/app.js
// registers (wireContextMenus - its actions and T() are private to its IIFE). THE RULE: a right click, a two-finger
// click or a two-finger tap only OPENS the menu; nothing happens until an item is picked; Esc, a click outside or a
// scroll closes it with nothing done; the gesture's own click never reaches what was under it.
//
// window.PMCContextMenu:
// - register({ selector, build, priority?, kind? }): build(target, hit) -> { title?, items, kind? } or null (nothing
//   for this spot - the next registration is tried: a two-finger tap across two score cards falls through to the
//   board's menu); target = hit.element.closest(selector); hit = { element, x, y, via: "mouse" | "touch" |
//   "keyboard", touches?: [{ x, y, element }, { x, y, element }] }. Several matching: the deepest matching ancestor
//   first, then the higher priority. Returns a function that unregisters.
// - an item: { id, icon, label, hint?, checked?, radio?, disabled?, danger?, separator?, children?, feature?,
//   run(hit) }; label and hint are text already translated (the component has no words of its own); children open
//   a second level (a fly-out on a wide screen, in place of the first on a narrow one - NARROW_PX); an item with
//   feature is dropped when options.isHiddenFeature(feature) says so. id: letters and dashes (js/analytics.js names
//   the click click_<id> - digits would make it ui_click).
// - open(items, { x, y, anchor?, title?, via, kind, hit? }), close(), isOpen(),
//   setOptions({ ariaMenuLabel (text, or a function giving it - the language can change), trackOpen(kind, via),
//   isHiddenFeature(id) }).
//
// How it opens:
// 1. a mouse or trackpad: the document's "contextmenu" (bubbling: js/app.js's, js/voice.js's and js/night-map.js's
//    own suppressors keep working); left to the browser inside a text box (input - not a checkbox or a radio button,
//    which have no menu of their own: a 📇 Contact sheet row's ✅ opens the row's), textarea, select, [contenteditable],
//    a[href] (a link's own menu), [data-no-context-menu] (the video panes and the 3D night map: their own pinch zoom and
//    drag) and over selected text; when a registration gives items: preventDefault and the menu at the pointer;
//    nothing matching: the browser's own menu. A contextmenu a touch made (a long press on Android) isn't ours -
//    the two-finger tap is the touch screen's right click.
// 2. a two-finger tap: both fingers down (the second within TAP_MS of the first), up again within TAP_MS of the
//    second landing, neither moved TAP_SLIP_PX, no third finger - the touchend is preventDefault-ed (no click reaches what's under the fingers: a + in a
//    points game, the giant shot clock - and a click that comes anyway, DEDUP_MS after, outside the menu, is swallowed), "pmc:twofingertap" is dispatched (cancelable, detail: the hit) on the
//    element under the midpoint, then the menu opens there. A two-finger scroll (moved), a pinch or a hold (longer),
//    one finger: nothing of ours happens and nothing is prevented. touch-action is not changed anywhere (the
//    viewport has user-scalable=no already, the buttons touch-action: manipulation): the 12 px / 300 ms rule is
//    what keeps two-finger scrolls working; the video panes opt out with data-no-context-menu.
// 3. de-duplication: an iPad's trackpad two-finger click is a real contextmenu event, and iPadOS can send
//    contextmenu for touches: a contextmenu within DEDUP_MS of a two-finger or keyboard open (and a tap within
//    DEDUP_MS of a contextmenu open) is ignored; never two menus - opening closes the one before.
// 4. the keyboard: Shift+F10 or the ContextMenu key on a focused element that has a menu - anchored under it (above
//    it when there's no room below).
// Inside: role="menu" (position: fixed, z-index 3000 - over the sheets), one role="menuitem" / "menuitemcheckbox" /
// "menuitemradio" button per item with the item's id; focus on the first item (a touch open: on the menu itself, so
// no keyboard pops up); Arrow keys wrap, Home/End, Enter/Space pick, Right opens children, Left/Backspace go back,
// a letter jumps to the next item starting with it, Escape and Tab close (their keydown stops here: the app's own
// Escape handlers don't act on it); focus comes back to where it was. It closes on a scroll, a pointerdown outside
// (never prevented: the ⚙️ and 👤 drop-downs take the same one), the window's blur, and when its anchor leaves the
// page (the roster drawn again, the win banner replaced). Picked: the menu closes, then run(hit) a moment later.
(function () {
  "use strict";
  var TAP_MS = 300, TAP_SLIP_PX = 12, DEDUP_MS = 500, MARGIN = 8, NARROW_PX = 600, SCROLL_GRACE_MS = 150;
  var SKIP = "input:not([type=checkbox]):not([type=radio]), textarea, select, [contenteditable]:not([contenteditable=false]), a[href], [data-no-context-menu]";
  var FOCUSABLE = "button, a[href], input, select, textarea, summary, [tabindex]:not([tabindex='-1'])";
  var regs = [];
  var options = { ariaMenuLabel: "", trackOpen: null, isHiddenFeature: null };
  // the menu up now: { panels: [{ el, items, title, parentItem?, parentBtn?, inPlace? }], hit, anchor, target, x, y,
  // prevFocus, openedAt, raf }
  var open = null;
  var lastTouchOpenAt = 0, lastMouseOpenAt = 0, lastKeyOpenAt = 0;
  var lastTwoFingerTapAt = 0; // (a two-finger tap's end: a click that follows it, outside the menu, is swallowed)
  var focusBeforePointer = null; // { el, at }: the focus as the pointer went down (a right click's mousedown moves it to the body first)
  var gesture = null; // a two-finger touch in progress: { at, points: [{ x, y, element, id }, ...], moved, extra, late }
  var firstTouchAt = 0; // (when the first finger landed: a second one TAP_MS later is a hold with another finger, not a tap)

  function now() { return Date.now(); }
  function narrow() { return window.innerWidth <= NARROW_PX; }
  function hidden(item) {
    return !!(item && item.feature && typeof options.isHiddenFeature === "function" && options.isHiddenFeature(item.feature));
  }
  // (the items as shown: hidden features out, no separator first, last or twice; children cleaned the same way)
  function clean(items) {
    var out = [], i, it;
    for (i = 0; i < (items || []).length; i++) {
      it = items[i];
      if (!it || hidden(it)) continue;
      if (it.separator) { if (out.length && !out[out.length - 1].separator) out.push(it); continue; }
      if (it.children) {
        it = Object.assign({}, it, { children: clean(it.children) });
        if (!it.children.length) { if (typeof it.run !== "function") continue; delete it.children; }
      }
      out.push(it);
    }
    while (out.length && out[out.length - 1].separator) out.pop();
    return out;
  }
  function depthOf(el) { var d = 0; while (el) { d++; el = el.parentElement; } return d; }
  // (the registrations matching an element, most specific first: the deepest target, then the higher priority)
  function candidates(el) {
    var list = [];
    if (!el || !el.closest) return list;
    regs.forEach(function (r) {
      var target = null;
      try { target = el.closest(r.selector); } catch (e) {}
      if (target) list.push({ reg: r, target: target, depth: depthOf(target) });
    });
    list.sort(function (a, b) { return b.depth - a.depth || (b.reg.priority || 0) - (a.reg.priority || 0); });
    return list;
  }
  // (the first registration that builds items for this hit - { target, title, items, kind } - or null)
  function buildFor(hit) {
    var list = candidates(hit.element), i, built, items;
    for (i = 0; i < list.length; i++) {
      built = null;
      try { built = list[i].reg.build(list[i].target, hit); } catch (e) { console.error(e); built = null; }
      if (!built) continue;
      items = clean(Array.isArray(built) ? built : built.items);
      if (items.length) return { target: list[i].target, title: (!Array.isArray(built) && built.title) || "", items: items, kind: (!Array.isArray(built) && built.kind) || list[i].reg.kind || "" };
    }
    return null;
  }
  function skipped(el) {
    return !!(el && el.closest && el.closest(SKIP));
  }
  // (selected text under the pointer: the browser's own menu - copy, look up)
  function inSelection(el) {
    var sel, i, range;
    try { sel = window.getSelection(); } catch (e) { return false; }
    if (!sel || !sel.rangeCount || sel.isCollapsed || !el) return false;
    for (i = 0; i < sel.rangeCount; i++) {
      range = sel.getRangeAt(i);
      if (range.intersectsNode && range.intersectsNode(el)) return true;
    }
    return false;
  }
  function fromTouch(e) {
    return e.pointerType === "touch" || !!(e.sourceCapabilities && e.sourceCapabilities.firesTouchEvents);
  }

  // ---- the markup ----
  function span(cls, text, ariaHidden) {
    var s = document.createElement("span");
    s.className = cls;
    s.textContent = text;
    if (ariaHidden) s.setAttribute("aria-hidden", "true");
    return s;
  }
  function itemButton(item) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "pmc-ctx-item" + (item.danger ? " is-danger" : "") + (item.checked ? " is-checked" : "") + (item.disabled ? " is-disabled" : "") + (item.children ? " has-children" : "");
    if (item.id) b.id = String(item.id);
    b.setAttribute("role", item.radio ? "menuitemradio" : typeof item.checked === "boolean" ? "menuitemcheckbox" : "menuitem");
    if (typeof item.checked === "boolean" || item.radio) b.setAttribute("aria-checked", item.checked ? "true" : "false");
    if (item.disabled) b.setAttribute("aria-disabled", "true"); // (not disabled: it stays focusable and readable)
    if (item.children) { b.setAttribute("aria-haspopup", "menu"); b.setAttribute("aria-expanded", "false"); }
    b.tabIndex = -1;
    b.appendChild(span("pmc-ctx-check", item.checked ? "✓" : "", true));
    b.appendChild(span("pmc-ctx-icon", item.icon || "", true));
    var text = span("pmc-ctx-text", "");
    text.appendChild(span("pmc-ctx-label", item.label || ""));
    if (item.hint) text.appendChild(span("pmc-ctx-hint", item.hint));
    b.appendChild(text);
    if (item.children) b.appendChild(span("pmc-ctx-arrow", "▸", true));
    b._pmcItem = item;
    return b;
  }
  // (a panel's content: its title - or, a level in on a narrow screen, the parent item as a way back - then the items)
  function fill(panel, items, title, backItem) {
    panel.innerHTML = "";
    if (backItem) {
      var back = document.createElement("button");
      back.type = "button";
      back.className = "pmc-ctx-title pmc-ctx-back";
      back.tabIndex = -1;
      back.appendChild(span("pmc-ctx-icon", "◂", true));
      back.appendChild(span("pmc-ctx-label", backItem.label || ""));
      back.addEventListener("click", function (e) { e.preventDefault(); e.stopPropagation(); closeLevel(); });
      panel.appendChild(back);
    } else if (title) {
      var t = document.createElement("div");
      t.className = "pmc-ctx-title";
      t.textContent = title;
      panel.appendChild(t);
    }
    items.forEach(function (item) {
      if (item.separator) {
        var hr = document.createElement("hr");
        hr.setAttribute("role", "separator");
        panel.appendChild(hr);
        return;
      }
      var b = itemButton(item);
      b.addEventListener("click", function (e) { e.stopPropagation(); activate(b); });
      b.addEventListener("mouseenter", function () { hover(b); });
      panel.appendChild(b);
    });
  }
  function newPanel(root) {
    var p = document.createElement("div");
    if (root) p.id = "pmc-context-menu";
    p.className = "pmc-ctx-panel" + (root ? "" : " pmc-ctx-sub");
    p.setAttribute("role", "menu");
    p.tabIndex = -1;
    var label = typeof options.ariaMenuLabel === "function" ? options.ariaMenuLabel() : options.ariaMenuLabel;
    if (label) p.setAttribute("aria-label", String(label));
    p.addEventListener("contextmenu", function (e) { e.preventDefault(); e.stopPropagation(); });
    return p;
  }
  function itemsOf(panel) {
    return Array.prototype.slice.call(panel.querySelectorAll(".pmc-ctx-item"));
  }
  function enabledItems(panel) {
    return itemsOf(panel).filter(function (b) { return b.getAttribute("aria-disabled") !== "true"; });
  }
  function topPanel() { return open ? open.panels[open.panels.length - 1] : null; }
  function panelOf(el) {
    if (!open || !el || el.nodeType !== 1) return null;
    for (var i = 0; i < open.panels.length; i++) if (open.panels[i].el.contains(el)) return open.panels[i];
    return null;
  }

  // ---- where it goes ----
  // (at a point: to the left / upwards of it when it would cross the right / bottom edge; clamped with a margin)
  function placeAt(el, x, y) {
    var vw = window.innerWidth, vh = window.innerHeight, w = el.offsetWidth, h = el.offsetHeight;
    if (x + w > vw - MARGIN) x = x - w;
    if (y + h > vh - MARGIN) y = y - h;
    if (x < MARGIN) x = Math.max(MARGIN, Math.min(x, vw - w - MARGIN));
    if (y < MARGIN) y = MARGIN;
    el.style.left = Math.round(x) + "px";
    el.style.top = Math.round(y) + "px";
  }
  // (under an element's bottom-left corner - above it when there's no room below, over it when neither fits)
  function placeByAnchor(el, anchor) {
    var r = anchor.getBoundingClientRect(), vh = window.innerHeight, h = el.offsetHeight, y;
    if (r.bottom + 4 + h <= vh - MARGIN) y = r.bottom + 4;
    else if (r.top - 4 - h >= MARGIN) y = r.top - 4 - h;
    else y = Math.max(MARGIN, Math.min(r.top, vh - h - MARGIN));
    var x = r.left;
    if (x + el.offsetWidth > window.innerWidth - MARGIN) x = window.innerWidth - el.offsetWidth - MARGIN;
    el.style.left = Math.round(Math.max(MARGIN, x)) + "px";
    el.style.top = Math.round(y) + "px";
  }
  // (a fly-out: beside its item, to the left when the right edge is near)
  function placeBeside(el, btn) {
    var r = btn.getBoundingClientRect(), vw = window.innerWidth, vh = window.innerHeight, w = el.offsetWidth, h = el.offsetHeight;
    var x = r.right - 4, y = r.top - 6;
    if (x + w > vw - MARGIN) x = r.left - w + 4;
    if (x < MARGIN) x = MARGIN;
    if (y + h > vh - MARGIN) y = Math.max(MARGIN, vh - h - MARGIN);
    el.style.left = Math.round(x) + "px";
    el.style.top = Math.round(y) + "px";
  }
  function position() {
    if (!open) return;
    var root = open.panels[0];
    if (open.anchor && open.hit.via === "keyboard" && document.contains(open.anchor)) placeByAnchor(root.el, open.anchor);
    else placeAt(root.el, open.x, open.y);
    for (var i = 1; i < open.panels.length; i++) {
      if (!open.panels[i].inPlace && open.panels[i].parentBtn && document.contains(open.panels[i].parentBtn)) placeBeside(open.panels[i].el, open.panels[i].parentBtn);
    }
  }

  // ---- focus ----
  function focusItem(b) {
    if (!b) return;
    try { b.focus({ preventScroll: true }); } catch (e) { b.focus(); }
  }
  function focusFirst(panel) {
    var list = enabledItems(panel.el);
    if (list.length) focusItem(list[0]);
    else focusItem(panel.el);
  }
  // (back to where it was; a mouse or touch open with nothing focused: the nearest focusable thing under the pointer,
  // or the registered target itself, focusable for the moment - never left on the body when it was somewhere)
  function restoreFocus(was) {
    var prev = was.prevFocus, hit = was.hit, to = null;
    if (prev && prev !== document.body && prev !== document.documentElement && document.contains(prev)) to = prev;
    else if (hit && hit.element && hit.element.closest && document.contains(hit.element)) to = hit.element.closest(FOCUSABLE);
    if (!to && was.target && document.contains(was.target)) {
      to = was.target;
      if (!to.hasAttribute("tabindex")) {
        to.setAttribute("tabindex", "-1");
        to.addEventListener("blur", function once() { to.removeEventListener("blur", once); to.removeAttribute("tabindex"); });
      }
    }
    if (to) { try { to.focus({ preventScroll: true }); } catch (e) { try { to.focus(); } catch (err) {} } }
  }

  // ---- open and close ----
  function openMenu(items, opts) {
    opts = opts || {};
    var hit = opts.hit || { element: opts.anchor || document.body, x: opts.x || 0, y: opts.y || 0, via: opts.via || "mouse" };
    hit.via = opts.via || hit.via || "mouse";
    items = clean(items);
    if (!items.length) return false;
    var prevFocus = document.activeElement;
    // (a mouse or touch open: the focus as the pointer went down - the browser moved it to the body by now)
    if (hit.via !== "keyboard" && focusBeforePointer && now() - focusBeforePointer.at < 1000 && focusBeforePointer.el && document.contains(focusBeforePointer.el)) prevFocus = focusBeforePointer.el;
    if (open) { prevFocus = open.prevFocus; closeMenu(true); } // (never two: the one before goes, its focus owed on)
    var root = newPanel(true);
    fill(root, items, opts.title || "");
    document.body.appendChild(root);
    open = {
      panels: [{ el: root, items: items, title: opts.title || "" }], hit: hit, anchor: opts.anchor || null, target: opts.target || opts.anchor || null,
      x: opts.x || 0, y: opts.y || 0, prevFocus: prevFocus, kind: opts.kind || "", openedAt: now(), raf: 0
    };
    position();
    if (hit.via === "touch") focusItem(root); else focusFirst(open.panels[0]);
    document.addEventListener("pointerdown", onOutsidePointer, true);
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    window.addEventListener("resize", position);
    window.addEventListener("orientationchange", position);
    window.addEventListener("blur", onWindowBlur);
    watchAnchor();
    if (typeof options.trackOpen === "function") { try { options.trackOpen(opts.kind || "", hit.via); } catch (e) {} }
    return true;
  }
  // (the anchor gone from the page - the roster drawn again, the win banner replaced: the menu goes with it)
  function watchAnchor() {
    var me = open;
    function tick() {
      if (open !== me) return;
      var a = me.target || me.anchor;
      if (a && !document.contains(a)) { closeMenu(); return; }
      me.raf = requestAnimationFrame(tick);
    }
    me.raf = requestAnimationFrame(tick);
  }
  function closeMenu(replacing) {
    if (!open) return;
    var was = open;
    open = null;
    cancelAnimationFrame(was.raf);
    was.panels.forEach(function (p) { if (p.el.parentNode) p.el.parentNode.removeChild(p.el); });
    document.removeEventListener("pointerdown", onOutsidePointer, true);
    document.removeEventListener("keydown", onKey, true);
    document.removeEventListener("scroll", onScroll, { capture: true, passive: true });
    window.removeEventListener("resize", position);
    window.removeEventListener("orientationchange", position);
    window.removeEventListener("blur", onWindowBlur);
    if (!replacing) restoreFocus(was);
  }
  // (a level in: a fly-out beside the item on a wide screen; in place of the list on a narrow one)
  function openLevel(btn) {
    var item = btn._pmcItem;
    if (!open || !item || !item.children || !item.children.length) return;
    var parent = panelOf(btn);
    if (!parent) return;
    closeLevelsAbove(parent);
    btn.setAttribute("aria-expanded", "true");
    if (narrow()) {
      fill(parent.el, item.children, "", item);
      open.panels.push({ el: parent.el, items: item.children, title: "", parentItem: item, inPlace: true });
      position();
      return;
    }
    var sub = newPanel(false);
    fill(sub, item.children, "");
    document.body.appendChild(sub);
    open.panels.push({ el: sub, items: item.children, title: "", parentItem: item, parentBtn: btn });
    placeBeside(sub, btn);
  }
  function closeLevelsAbove(panel) {
    if (!open) return;
    var idx = open.panels.indexOf(panel);
    while (idx !== -1 && open.panels.length > idx + 1) closeLevel(true);
  }
  // (a level out: the fly-out gone, or the list before back in place - the parent item focused again)
  function closeLevel(silent) {
    if (!open || open.panels.length < 2) return;
    var top = open.panels.pop(), below = open.panels[open.panels.length - 1], btn;
    if (top.inPlace) {
      fill(below.el, below.items, below.title, below.inPlace ? below.parentItem : null);
      position();
    } else if (top.el.parentNode) top.el.parentNode.removeChild(top.el);
    btn = itemsOf(below.el).filter(function (b) { return b._pmcItem === top.parentItem; })[0];
    if (btn) { btn.setAttribute("aria-expanded", "false"); if (!silent) focusItem(btn); }
    else if (!silent) focusFirst(below);
  }
  // (the mouse over an item: it takes the focus; a wide screen's parent item opens its fly-out, another item closes it)
  function hover(btn) {
    if (!open) return;
    var panel = panelOf(btn);
    if (!panel) return;
    closeLevelsAbove(panel);
    if (btn._pmcItem.children && !narrow() && btn.getAttribute("aria-disabled") !== "true") openLevel(btn);
    focusItem(btn);
  }
  // (an item picked: the menu closes first, the action runs a moment later - its own re-render or sheet doesn't
  // fight the menu's teardown)
  function activate(btn) {
    var item = btn._pmcItem;
    if (!open || !item || btn.getAttribute("aria-disabled") === "true") return;
    if (item.children && item.children.length) { openLevel(btn); focusFirst(topPanel()); return; }
    var hit = open.hit;
    closeMenu();
    if (typeof item.run === "function") setTimeout(function () { try { item.run(hit); } catch (e) { console.error(e); } }, 0);
  }

  // ---- while it's open ----
  function onOutsidePointer(e) {
    if (!open || panelOf(e.target)) return;
    closeMenu(); // (never prevented: the ⚙️ and 👤 drop-downs take the same pointerdown to close)
  }
  function onScroll(e) {
    if (!open || now() - open.openedAt < SCROLL_GRACE_MS) return;
    if (panelOf(e.target)) return; // (the menu's own list scrolling)
    closeMenu();
  }
  function onWindowBlur() { closeMenu(); }
  function onKey(e) {
    if (!open) return;
    var panel = panelOf(e.target) || topPanel(), items = enabledItems(panel.el), at = items.indexOf(document.activeElement), k = e.key, handled = true;
    if (k === "Escape" || k === "Tab") { closeMenu(); }
    else if (k === "ArrowDown") { if (items.length) focusItem(items[(at + 1) % items.length]); }
    else if (k === "ArrowUp") { if (items.length) focusItem(items[(at <= 0 ? items.length : at) - 1]); }
    else if (k === "Home") { focusItem(items[0]); }
    else if (k === "End") { focusItem(items[items.length - 1]); }
    else if (k === "Enter" || k === " ") { if (at !== -1) items[at].click(); } // (a click: js/analytics.js counts it as one)
    else if (k === "ArrowRight") { if (at !== -1 && items[at]._pmcItem.children) { openLevel(items[at]); focusFirst(topPanel()); } }
    else if (k === "ArrowLeft" || k === "Backspace") { if (open.panels.length > 1) closeLevel(); }
    else if (k === "ContextMenu" || (k === "F10" && e.shiftKey)) { /* (open already) */ }
    else if (k.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && /\S/.test(k)) {
      var ch = k.toLowerCase(), n = items.length, i, b;
      for (i = 1; i <= n; i++) {
        b = items[(at + i) % n];
        if ((b.querySelector(".pmc-ctx-label").textContent || "").trim().toLowerCase().indexOf(ch) === 0) { focusItem(b); break; }
      }
    } else handled = false;
    if (handled) { e.preventDefault(); e.stopPropagation(); }
  }

  // ---- the gestures that open it ----
  document.addEventListener("pointerdown", function (e) {
    if (!panelOf(e.target)) focusBeforePointer = { el: document.activeElement, at: now() };
  }, true);
  function openFor(hit) {
    var built = buildFor(hit);
    if (!built) return false;
    return openMenu(built.items, { x: hit.x, y: hit.y, title: built.title, via: hit.via, kind: built.kind, hit: hit, target: built.target, anchor: hit.via === "keyboard" ? hit.element : null });
  }
  document.addEventListener("contextmenu", function (e) {
    if (e.defaultPrevented || fromTouch(e)) return; // (an element's own suppressor spoke; a long press isn't ours)
    if (now() - lastTouchOpenAt < DEDUP_MS || now() - lastKeyOpenAt < DEDUP_MS) { if (open) e.preventDefault(); return; } // (that open's menu is up)
    var el = e.target && e.target.nodeType === 1 ? e.target : null;
    if (!el || skipped(el) || inSelection(el)) return;
    var hit = { element: el, x: e.clientX, y: e.clientY, via: "mouse" };
    if (openFor(hit)) { e.preventDefault(); lastMouseOpenAt = now(); }
  });
  function pointOf(t) { return { x: t.clientX, y: t.clientY, element: document.elementFromPoint(t.clientX, t.clientY), id: t.identifier }; }
  document.addEventListener("touchstart", function (e) {
    if (e.touches.length === 1) firstTouchAt = now();
    else if (e.touches.length === 2) gesture = { at: now(), points: [pointOf(e.touches[0]), pointOf(e.touches[1])], moved: false, extra: false, late: now() - firstTouchAt > TAP_MS };
    else if (e.touches.length > 2 && gesture) gesture.extra = true;
  }, { capture: true, passive: true }); // (passive: nothing is prevented here - only the tap's touchend is)
  document.addEventListener("touchmove", function (e) {
    if (!gesture || gesture.moved) return;
    for (var i = 0; i < e.changedTouches.length; i++) {
      var t = e.changedTouches[i], p = gesture.points[0].id === t.identifier ? gesture.points[0] : gesture.points[1].id === t.identifier ? gesture.points[1] : null;
      if (p && (Math.abs(t.clientX - p.x) > TAP_SLIP_PX || Math.abs(t.clientY - p.y) > TAP_SLIP_PX)) { gesture.moved = true; return; }
    }
  }, { capture: true, passive: true });
  document.addEventListener("touchcancel", function () { gesture = null; }, { capture: true, passive: true });
  document.addEventListener("touchend", function (e) {
    if (!gesture || e.touches.length > 0) return; // (no two-finger gesture, or one finger still down)
    var g = gesture;
    gesture = null;
    if (g.moved || g.extra || g.late || now() - g.at > TAP_MS) return; // (a scroll, a pinch, a hold: not ours, nothing prevented)
    var x = (g.points[0].x + g.points[1].x) / 2, y = (g.points[0].y + g.points[1].y) / 2;
    var el = document.elementFromPoint(x, y);
    if (!el || skipped(el) || inSelection(el)) return;
    var hit = { element: el, x: x, y: y, via: "touch", touches: [{ x: g.points[0].x, y: g.points[0].y, element: g.points[0].element }, { x: g.points[1].x, y: g.points[1].y, element: g.points[1].element }] };
    var ev = null;
    try { ev = new CustomEvent("pmc:twofingertap", { bubbles: true, cancelable: true, detail: hit }); } catch (err) {}
    if (ev && !el.dispatchEvent(ev)) return; // (a listener took the tap for itself)
    e.preventDefault(); // (THE RULE: the gesture itself never acts - no click reaches what's under the fingers, menu or not)
    lastTwoFingerTapAt = now();
    if (now() - lastMouseOpenAt < DEDUP_MS) return; // (the trackpad's contextmenu opened it already)
    if (openFor(hit)) lastTouchOpenAt = now();
  }, { capture: true, passive: false });
  // (a click the browser makes of a two-finger tap anyway - a finger lifted first, an engine that sends one for the
  // tap: an All Players card would toggle under the menu - swallowed in the capture phase, DEDUP_MS after, unless it's
  // on the menu itself)
  document.addEventListener("click", function (e) {
    if (now() - lastTwoFingerTapAt >= DEDUP_MS || panelOf(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
  }, true);
  document.addEventListener("keydown", function (e) {
    if (open || !(e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey))) return; // (open: onKey has it)
    var el = document.activeElement && document.activeElement !== document.body ? document.activeElement : document.body;
    if (skipped(el)) return;
    var r = el.getBoundingClientRect ? el.getBoundingClientRect() : { left: 0, bottom: 0 };
    if (openFor({ element: el, x: r.left, y: r.bottom, via: "keyboard" })) { e.preventDefault(); lastKeyOpenAt = now(); }
  });

  window.PMCContextMenu = {
    register: function (reg) {
      if (!reg || typeof reg.selector !== "string" || typeof reg.build !== "function") return function () {};
      regs.push(reg);
      return function () { var i = regs.indexOf(reg); if (i !== -1) regs.splice(i, 1); };
    },
    open: function (items, opts) { return openMenu(items, opts); },
    close: function () { closeMenu(); },
    isOpen: function () { return !!open; },
    setOptions: function (o) { Object.keys(o || {}).forEach(function (k) { options[k] = o[k]; }); }
  };
})();
