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
