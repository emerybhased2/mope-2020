// RECONSTRUCTED (mobile): big tappable upgrade buttons for touch devices.
// The game draws its upgrade-choice menu on the canvas with small buttons (~50 px on a phone, under the S/CHAT touch buttons). This script watches the
// game WebSocket for the upgrade-menu packet (s2c 24, both the 2018 and the 2020 layout), shows large HTML buttons with the animal names, and answers
// with the same c2s 24 <index> packet the canvas menu sends. It never touches client.js. Touch devices only (or ?upgradeui=1 to force it).
(function () {
  var touch = ("ontouchstart" in window) || (navigator.maxTouchPoints || 0) > 0;
  if (!touch && !/[?&]upgradeui=(1|debug)\b/.test(location.search)) return;
  var debug = /[?&]upgradeui=debug\b/.test(location.search), stats = { sockets: 0, messages: 0, menus: 0, shown: 0, last: "-" }, badge = null;
  function paintBadge() {
    if (!debug) return; if (!badge) { badge = document.createElement("div"); badge.style.cssText = "position:fixed;left:4px;bottom:4px;z-index:100000;background:rgba(0,0,0,.75);color:#0f0;font:11px monospace;padding:4px 6px;border-radius:4px;pointer-events:none"; (document.body || document.documentElement).appendChild(badge); }
    badge.textContent = "upgrade-ui on | touch=" + touch + " | sockets=" + stats.sockets + " msgs=" + stats.messages + " menus=" + stats.menus + " shown=" + stats.shown + " last=" + stats.last;
  }
  var Native = window.WebSocket, names = window.MOPE_ANIMAL_NAMES || {}, box = null, sock = null;
  var COLOURS = ["#2e9e3e", "#2a79c9", "#8a8f98"];   // button variant byte: land / ocean / arctic (same as the canvas menu)

  /* s2c 24 layouts: 2018 [24][mode][secs][n]{animal,variant}  |  2020 [24][mode][season][secs][n]{animal,biome,species,sub,premium,theme}  |  mode 5 = close */
  function parse(data) {
    if (!(data instanceof ArrayBuffer) || data.byteLength < 2) return null;
    var b = new Uint8Array(data); if (b[0] !== 24) return null;
    if (b[1] === 5) return { close: true };
    if (b[1] > 1) return null;
    var list = [], n, i;
    if (b.length > 3 && (n = b[3]) > 0 && b.length === 4 + 2 * n) { for (i = 0; i < n; i++) list.push({ animal: b[4 + 2 * i], variant: b[5 + 2 * i] }); return { spawn: b[1] === 1, list: list }; }
    if (b.length > 4 && (n = b[4]) > 0 && b.length === 5 + 6 * n) { for (i = 0; i < n; i++) list.push({ animal: b[5 + 6 * i], variant: b[6 + 6 * i] }); return { spawn: b[1] === 1, list: list }; }
    return null;
  }
  function hide() { if (box && box.parentNode) box.parentNode.removeChild(box); box = null; }
  function show(menu, ws) {
    hide(); sock = ws;
    box = document.createElement("div"); box.id = "mopeUpgradeUI";
    box.style.cssText = "position:fixed;left:0;right:0;top:4%;z-index:99999;display:flex;flex-direction:column;align-items:center;gap:8px;pointer-events:none;max-height:70vh;overflow:auto";
    var title = document.createElement("div"); title.textContent = menu.spawn ? "Choose which animal to spawn as" : "Choose an upgrade";
    title.style.cssText = "color:#fff;font:700 18px Arial,sans-serif;text-shadow:0 1px 3px #000,0 0 6px #000"; box.appendChild(title);
    var row = document.createElement("div"); row.style.cssText = "display:flex;flex-wrap:wrap;gap:10px;justify-content:center;padding:0 8px"; box.appendChild(row);
    menu.list.forEach(function (c, i) {
      var bt = document.createElement("button"); bt.type = "button"; bt.className = "mopeUpgradeBtn"; bt.setAttribute("data-index", String(i));
      bt.textContent = names[c.animal] || ("Animal " + c.animal);
      bt.style.cssText = "pointer-events:auto;min-width:96px;min-height:64px;padding:12px 14px;border:3px solid #fff;border-radius:14px;color:#fff;font:700 17px Arial,sans-serif;"
        + "background:" + (COLOURS[c.variant] || COLOURS[0]) + ";box-shadow:0 2px 8px rgba(0,0,0,.55);touch-action:manipulation;-webkit-tap-highlight-color:transparent";
      bt.addEventListener("click", function (ev) {
        ev.preventDefault(); ev.stopPropagation();
        if (sock && sock.readyState === 1) sock.send(new Uint8Array([24, i]).buffer);
        hide();
      });
      row.appendChild(bt);
    });
    (document.body || document.documentElement).appendChild(box); stats.shown++; paintBadge();
  }
  function onMessage(ws, data) {
    stats.messages++; var m = parse(data); if (!m) { if (debug && data && !(data instanceof ArrayBuffer)) stats.last = "non-arraybuffer:" + Object.prototype.toString.call(data).slice(8, -1); paintBadge(); return; }
    stats.menus++; stats.last = m.close ? "close" : "menu x" + m.list.length; paintBadge(); if (m.close) { if (sock === ws) hide(); } else show(m, ws); }

  window.WebSocket = class extends Native {
    constructor(url, protocols) {
      if (protocols === undefined) super(url); else super(url, protocols);   // Safari must never see an explicit "undefined" sub-protocol
      stats.sockets++; paintBadge();
      this.addEventListener("message", function (ev) { try { onMessage(this, ev.data); } catch (e) { stats.last = "error:" + e.message; paintBadge(); } });
      this.addEventListener("close", function () { if (sock === this) hide(); });
    }
  };
})();
