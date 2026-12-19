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
