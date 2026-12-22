// RECONSTRUCTED (docs/2018-to-2020-deltas.md #27): the 2018 client.js has no login code; the 2020 page
// ships the login DOM (#btnLogin, #btnRegister, #onloggedInDiv, ...) but its handlers lived in
// unrecovered 2020 client code. This script drives that DOM against our account server (Task 15).
// Google/Facebook/xsolla buttons and the test-account buttons stay inert (see TASK-15-ACCOUNTS.md).
(function () {
  var cfg = window.MOPE_CONFIG || {}, base = cfg.accountUrl, KEY = "mope2020.token";
  if (!base) return;
  var $ = function (id) { return document.getElementById(id); };
  var token = null; try { token = localStorage.getItem(KEY); } catch (e) {}

  function api(method, path, body) {
    return fetch(base + path, { method: method, headers: Object.assign({ "content-type": "application/json" },
      token ? { authorization: "Bearer " + token } : {}), body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw j; return j; }); });
  }
  function show(el, on) { if (el) el.style.display = on ? "" : "none"; }

  function render(account) {
    show($("notLoggedInDiv"), !account); show($("onloggedInDiv"), !!account);
    show($("btnLogin"), !account); show($("btnRegister"), !account);
    if (!account) return;
    if ($("loggedInNameTxt")) $("loggedInNameTxt").textContent = account.username;
    if ($("loginCoins")) $("loginCoins").textContent = account.profile.coins;
    var nick = $("nickInput"); if (nick && !nick.value) nick.value = account.profile.nickname;
  }
  function refresh() {
    if (!token) return render(null);
    api("GET", "/api/me").then(function (r) { render(r.account); }, function (err) {
      // only a definite "not logged in" answer discards the token; a network/CORS failure keeps it
      if (err && err.error === "unauthenticated") { token = null; try { localStorage.removeItem(KEY); } catch (e) {} }
      render(err && err.error === "unauthenticated" ? null : (token ? undefined : null));
    });
  }

  function dialog(mode) {
    var d = document.createElement("div");
    d.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:99999;display:flex;align-items:center;justify-content:center";
    var f = document.createElement("form");
    f.style.cssText = "background:#2a6f2a;color:#fff;padding:18px;border-radius:8px;font:14px sans-serif;display:flex;flex-direction:column;gap:8px;min-width:240px";
    f.innerHTML = "<b>" + (mode === "register" ? "Register" : "Log in") + "</b>" +
      "<input name=u placeholder=Username maxlength=16 autocomplete=username autocapitalize=off autocorrect=off spellcheck=false required>" +
      "<input name=p type=password placeholder=Password maxlength=128 autocomplete=" + (mode === "register" ? "new-password" : "current-password") + " required>" +
      "<span class=err style='color:#ffd0d0;min-height:1em;max-width:260px'></span>" +
      "<div><button type=submit>OK</button> <button type=button class=x>Cancel</button></div>";
    d.appendChild(f); document.body.appendChild(d);
    f.querySelector(".x").onclick = function () { d.remove(); };
    f.onsubmit = function (e) {
      e.preventDefault();
      var u = f.u.value.trim(), p = f.p.value, err = f.querySelector(".err");
      var go = mode === "register" ? api("POST", "/api/register", { username: u, password: p }).then(function () { return api("POST", "/api/login", { username: u, password: p }); })
                                   : api("POST", "/api/login", { username: u, password: p });
      go.then(function (r) { token = r.token; try { localStorage.setItem(KEY, token); } catch (e) {} d.remove(); render(r.account); },
              function (j) { err.textContent = (j && (j.message || j.error)) || "network error"; });
    };
    f.u.focus();
  }

  function init() {
    // main.css ships `div#divButtons{display:none}` (the 2020 page hid LOGIN/REGISTER); we reveal it because we provide accounts.
    if ($("divButtons")) $("divButtons").style.display = "block";
    if ($("btnLogin")) $("btnLogin").onclick = function () { dialog("login"); };
    if ($("btnRegister")) $("btnRegister").onclick = function () { dialog("register"); };
    if ($("btnLogout2")) $("btnLogout2").onclick = function () {
      api("POST", "/api/logout", {}).catch(function () {}).then(function () { token = null; try { localStorage.removeItem(KEY); } catch (e) {} render(null); });
    };
    refresh();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
  window.mopeAccount = { refresh: refresh, token: function () { return token; } };
})();
