/* 2018 client.js  <->  2020 index.html compatibility shim (see docs/TASK-07-CLIENT.md).
 * The 2018 code expects 9 DOM elements the 2020 page no longer has, and a few globals provided by
 * third-party scripts we do not ship. Stubs are hidden and inert; real 2020-only UI is in the page itself. */
(function () {
  window.ga = window.ga || function () {};            // Google Analytics call sites are unguarded in client.js
  var need = {                                          // id -> element factory (type matters: client reads .checked / .selectedIndex)
    blockedImg: "img", regionSelect: "select",
    button_GMnormal: "button", button_GMsandbox: "button",
    options_leftHanded: "input", options_lowGraphics: "input", options_noImages: "input",
    options_noJoystick: "input", options_noNames: "input"
  };
  var holder = document.createElement("div"); holder.style.display = "none"; holder.id = "mopeCompatStubs";
  Object.keys(need).forEach(function (id) {
    if (document.getElementById(id)) return;
    var el = document.createElement(need[id]); el.id = id;
    if (need[id] === "input") el.type = "checkbox";
    holder.appendChild(el);
  });
  document.body.appendChild(holder);
})();

/* RECONSTRUCTED (delta: onPlayReadyWrap): the 2020 page hides #onPlayReadyWrap (settings, nick input, Shop, Play)
   until a server connection is ready. The 2018 baseline client has no such code; it hides #connecting
   (visibility:hidden) on WebSocket open. We reveal the wrap at that moment. */
(function () {
  function sync() {
    var c = document.getElementById("connecting"), w = document.getElementById("onPlayReadyWrap");
    if (!c || !w) return;
    var ready = getComputedStyle(c).visibility === "hidden";
    w.style.display = ready ? "block" : "none";
  }
  document.addEventListener("DOMContentLoaded", function () {
    var c = document.getElementById("connecting");
    if (c) new MutationObserver(sync).observe(c, { attributes: true, attributeFilter: ["style", "class"] });
    sync();
  });
})();

/* RECONSTRUCTED (delta #37): game-server account handshake. The 2018 protocol has no login; when the player is logged in
   (token saved by account-ui.js) every game-server socket sends c2s opcode 250 [u16 length][token utf8] right after it opens.
   The master-server sockets (client config masterPort/masterWssPort) are skipped. */
(function () {
  var Native = window.WebSocket, KEY = "mope2020.token";
  if (!Native || window.__mopeAuthWrap) return; window.__mopeAuthWrap = true;
  function Wrapped(url, protocols) {
    var ws = protocols === undefined ? new Native(url) : new Native(url, protocols), cfg = window.MOPE_CONFIG || {};
    var port = String(url).match(/:(\d+)(?:\/|$)/); port = port ? Number(port[1]) : 0;
    var isMaster = port === cfg.masterPort || port === cfg.masterWssPort;
    ws.addEventListener("open", function () {
      var t = null; try { t = localStorage.getItem(KEY); } catch (e) {}
      if (!t || isMaster) return;
      var bytes = new TextEncoder().encode(t), buf = new Uint8Array(3 + bytes.length);
      buf[0] = 250; buf[1] = bytes.length >> 8; buf[2] = bytes.length & 255; buf.set(bytes, 3); ws.send(buf);
    });
    return ws;
  }
  Wrapped.prototype = Native.prototype; ["CONNECTING", "OPEN", "CLOSING", "CLOSED"].forEach(function (k) { Wrapped[k] = Native[k]; });
  window.WebSocket = Wrapped;
})();

/* RECONSTRUCTED (delta #51): the 2018 baseline draws no sprite for the 2020 desert foods, plankton or mushroom bush
   (object types 71-80 are project-defined, see server/src/wire.ts FOOD_OTYPE). These are ORIGINAL procedural shapes
   drawn with plain canvas calls — not copies of any mope.io art. Called from patch C7 with the object (already
   translated to its centre) and the 2D context; returns true when the type was handled. */
window.MopeFoods = (function () {
  function disc(c, x, y, r, col) { c.fillStyle = col; c.beginPath(); c.arc(x, y, Math.max(0, r), 0, 6.2832); c.fill(); }
  function oval(c, rx, ry, col, rot) { c.save(); c.rotate(rot || 0); c.fillStyle = col; c.beginPath(); c.ellipse(0, 0, rx, ry, 0, 0, 6.2832); c.fill(); c.restore(); }
  function ring(o, c, col, dark) { disc(c, 0, 0, o.rad, dark); disc(c, 0, 0, o.rad - 1.5, col); }
  function spikes(c, n, r0, r1, col, w) {
    c.strokeStyle = col; c.lineWidth = w; c.lineCap = "round";
    for (var i = 0; i < n; i++) { var a = i * 6.2832 / n; c.beginPath(); c.moveTo(Math.cos(a) * r0, Math.sin(a) * r0); c.lineTo(Math.cos(a) * r1, Math.sin(a) * r1); c.stroke(); }
  }
  var T = {
    71: function (o, c, r) { oval(c, r, r * .62, "#4a2a14", .6); oval(c, r * .8, r * .42, "#6b3e1e", .6); },                           // date
    72: function (o, c, r) { ring(o, c, "#f08a1c", "#a85a08"); disc(c, -r * .3, -r * .3, r * .25, "#f8b45a"); oval(c, r * .35, r * .15, "#3d9a3a", -.7); }, // orange
    73: function (o, c, r) { ring(o, c, "#c2307a", "#7a1650"); spikes(c, 7, r * .35, r * .9, "#f3c14a", 1); },                       // cactus pear
    74: function (o, c, r) { ring(o, c, "#2f8f45", "#1b5a2a"); c.strokeStyle = "#1b5a2a"; c.lineWidth = 1.6; for (var i = -1; i <= 1; i++) { c.beginPath(); c.ellipse(0, 0, r * (.35 + .3 * Math.abs(i)), r * .9, 0, 0, 6.2832); c.stroke(); } }, // melon
    75: function (o, c, r) { c.fillStyle = "#2f8f45"; c.beginPath(); c.arc(0, 0, r, 0, Math.PI); c.fill(); c.fillStyle = "#e84a5f"; c.beginPath(); c.arc(0, 0, r * .8, 0, Math.PI); c.fill(); c.fillStyle = "#e84a5f"; c.fillRect(-r * .8, -r * .35, r * 1.6, r * .35); c.fillStyle = "#e84a5f"; c.beginPath(); c.arc(0, -r * .35, r * .8, Math.PI, 0); c.fill(); disc(c, -r * .3, 0, r * .08, "#222"); disc(c, r * .15, r * .15, r * .08, "#222"); disc(c, r * .4, -r * .15, r * .08, "#222"); }, // melon slice
    76: function (o, c, r) { disc(c, 0, 0, r * .45, "#4fa65a"); for (var i = 0; i < 8; i++) { c.save(); c.rotate(i * .7854); oval(c, r * .22, r * .85, "#3f8f4c"); c.restore(); } disc(c, 0, 0, r * .25, "#7fcf88"); }, // aloe vera
    77: function (o, c, r) { oval(c, r * .35, r, "#7fcf88", .4); oval(c, r * .12, r * .8, "#a8e6b0", .4); },                          // aloe leaf
    78: function (o, c, r) { ring(o, c, "#3c9a54", "#1f5e32"); spikes(c, 10, r * .6, r * 1.15, "#f4f4e8", 1.2); disc(c, 0, 0, r * .3, "#5bbf74"); }, // cactus
    79: function (o, c, r) { c.globalAlpha *= .35; disc(c, 0, 0, r * 1.6, "#48e0d0"); c.globalAlpha /= .35; disc(c, 0, 0, r, "#8ff5e8"); disc(c, 0, 0, r * .4, "#e8fffb"); }, // plankton glow
    80: function (o, c, r) { disc(c, -r * .35, r * .2, r * .6, "#7a4fa8"); disc(c, r * .4, r * .25, r * .55, "#8d63bd"); disc(c, 0, -r * .35, r * .65, "#9a74cc"); disc(c, -r * .15, -r * .45, r * .18, "#d9c5f0"); } // mushroom bush
  };
  return { types: Object.keys(T).map(Number), draw: function (o, c) { var f = T[o.oType]; if (!f) return false; c.save(); f(o, c, o.rad); c.restore(); return true; } };
})();
