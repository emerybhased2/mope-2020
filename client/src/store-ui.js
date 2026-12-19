// RECONSTRUCTED (delta #38): shop UI for the LIVE mope.io skins / deals / currencies (MopeCoins, Gems) on the 2020 page.
// The 2020 page only had inert coin markup; this script adds a self-contained overlay (DOM built with textContent only)
// that talks to the account server (/api/store, /api/loadout/*). Catalogue + art are public data from the live store.
(function () {
  var cfg = window.MOPE_CONFIG || {}, base = cfg.accountUrl, KEY = "mope2020.token", cat = null, view = null, imgs = {};
  var RARITY = { COMMON: "#9aa0a6", UNCOMMON: "#4caf50", RARE: "#2196f3", EPIC: "#a24bd6", LEGENDARY: "#ff9800", MYTHIC: "#ff3d71" };

  /* in-game renderer hook: client.js asks for the image of a skin (patch C10); returns a loaded Image or null */
  window.MopeStore = { img: function (id) {
    if (!/^[a-z0-9_]{1,64}$/.test(id)) return null; var i = imgs[id];
    if (!i) { i = imgs[id] = new Image(); i.src = id.indexOf("y2020_") === 0 ? "store/y2020/" + id.slice(6) + ".png" : id.indexOf("frame_") === 0 ? "store/animals/" + id.slice(6) + ".webp" : "store/skins/" + id + ".webp"; }   // y2020_*: archived Dec-2020 art (delta #41)
    return i.complete && i.naturalWidth > 0 ? i : null;
  } };

  /* default look for animals whose original sprite files are not in any archive: the modern live `<animal>_classic` art (delta #39) */
  var baseMap = null; fetch("store/base-sprites.json").then(function (r) { return r.json(); }).then(function (m) { baseMap = m; }, function () { baseMap = {}; });
  // live mope.io animal frames (delta #43): every 2020-roster animal has its live default frame; the older "classic skin" map is the fallback
  var frameMap = null, frameImgs = {}; fetch("store/animal-frame-map.json").then(function (r) { return r.json(); }).then(function (m) { frameMap = m; }, function () { frameMap = {}; });
  window.MopeStore.base = function (aniName) { var n = String(aniName || "").toLowerCase(), f = frameMap && frameMap[n];
    if (f) { var i = frameImgs[f]; if (!i) { i = frameImgs[f] = new Image(); i.src = "store/animals/" + f; } return i; }
    var id = baseMap && baseMap[n]; return id ? window.MopeStore.img(id) : null; };

  function token() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function api(method, path, body) {
    var t = token(); return fetch(base + path, { method: method, headers: Object.assign({ "content-type": "application/json" }, t ? { authorization: "Bearer " + t } : {}), body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw j; return j; }); });
  }
  function el(tag, props, kids) {
    var e = document.createElement(tag); props = props || {};
    Object.keys(props).forEach(function (k) { if (k === "text") e.textContent = props[k]; else if (k === "style") e.style.cssText = props[k]; else if (k === "on") Object.keys(props.on).forEach(function (ev) { e.addEventListener(ev, props.on[ev]); }); else e.setAttribute(k, props[k]); });
    (kids || []).forEach(function (c) { if (c) e.appendChild(c); }); return e;
  }
  var fmt = function (n) { return Number(n).toLocaleString("en-US"); }, wal = function (n) { return view && view.infinite && n >= 999999999 ? "∞" : fmt(n); };
  var pretty = function (s) { return String(s).split("_").map(function (w) { return w.charAt(0).toUpperCase() + w.slice(1); }).join(" "); };
  var skinName = function (s) { var a = s.animal + "_"; return pretty(s.id.indexOf(a) === 0 ? s.id.slice(a.length) : s.id); };
  var icon = function (cur) { return el("img", { src: "store/" + (cur === "GEMS" ? "gems" : "mopecoins") + ".webp", alt: cur === "GEMS" ? "Gems" : "MopeCoins", style: "width:16px;height:16px;vertical-align:-3px" }); };
  var priceTag = function (cur, n) { return el("span", {}, [icon(cur), el("span", { text: " " + fmt(n) })]); };

  var css = "#mopeShopBar{position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:100000;display:none;gap:6px;font:14px Arial,sans-serif;color:#fff}" +
    "#mopeShopBar>*{background:rgba(0,0,0,.55);border-radius:14px;padding:5px 11px;cursor:default}#mopeShopBar button{cursor:pointer;border:0;color:#fff;background:#2e9d3b;font-weight:bold}" +
    "#mopeShop{position:fixed;inset:0;z-index:100001;background:rgba(0,0,0,.6);display:none;font:14px Arial,sans-serif;color:#222}" +
    "#mopeShop .box{position:absolute;inset:4% 6%;background:#f4f1e6;border-radius:12px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 6px 30px #000a}" +
    "#mopeShop header{display:flex;align-items:center;gap:10px;padding:10px 14px;background:#2e9d3b;color:#fff}#mopeShop header h2{margin:0;font-size:20px;flex:1}" +
    "#mopeShop nav{display:flex;gap:4px;padding:8px 10px 0;background:#e3dfcc}#mopeShop nav button{border:0;border-radius:8px 8px 0 0;padding:8px 14px;background:#cfc9ae;cursor:pointer;font-weight:bold}#mopeShop nav button.on{background:#f4f1e6}" +
    "#mopeShop .body{flex:1;overflow:auto;padding:12px}#mopeShop .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px}" +
    "#mopeShop .card{background:#fff;border-radius:10px;padding:8px;text-align:center;border:3px solid #ccc;display:flex;flex-direction:column;gap:3px}#mopeShop .card img.art{width:100px;height:100px;margin:auto;object-fit:contain}" +
    "#mopeShop .card small{color:#666}#mopeShop button.act{border:0;border-radius:8px;padding:6px;font-weight:bold;cursor:pointer;background:#2e9d3b;color:#fff}#mopeShop button.act[disabled]{background:#aaa;cursor:default}" +
    "#mopeShop .bar{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px}#mopeShop .bar input,#mopeShop .bar select{padding:5px;border-radius:6px;border:1px solid #aaa}" +
    "#mopeShop .deal{background:#fff;border-radius:10px;padding:10px;margin-bottom:10px}#mopeShop .deal .strip{display:flex;gap:4px;overflow:auto;margin:6px 0}#mopeShop .deal .strip img{width:44px;height:44px}" +
    "#xsollaStoreInnerDiv #mopeShop{position:static;display:block;background:none;height:calc(100% - 50px);z-index:auto}#xsollaStoreInnerDiv #mopeShop .box{position:static;height:100%;border-radius:6px;box-shadow:none;text-align:left}#xsollaStoreInnerDiv #mopeShop header{background:#09992f}#xsollaStoreInnerDiv #mopeShop button{font:bold 14px Arial,sans-serif;height:auto;width:auto;margin:0;text-transform:none;box-shadow:none}#xsollaStoreInnerDiv #mopeShop nav button{padding:8px 14px}#xsollaStoreInnerDiv #mopeShop button.act{padding:6px 10px}#xsollaStoreAndButton{overflow:hidden}" +
    "#mopeToast{position:fixed;bottom:24px;left:50%;transform:translateX(-50%);z-index:100002;background:#222;color:#fff;padding:8px 16px;border-radius:10px;font:14px Arial;display:none}";

  var wrap = null, tab = "daily", filt = { q: "", rarity: "", animal: "", only2020: false, page: 0 }, bar, modal, bodyEl, toastEl, timer;
  function toast(m) { toastEl.textContent = m; toastEl.style.display = "block"; clearTimeout(timer); timer = setTimeout(function () { toastEl.style.display = "none"; }, 2800); }
  var skinById = function (id) { return cat.skins.filter(function (s) { return s.id === id; })[0]; };
  var owned = function (id) { return view.owned.indexOf(id) >= 0; };
  var equipped = function (s) { return view.loadout[s.animal] === s.id; };
  var errText = { insufficient_funds: "Not enough funds", already_owned: "Already owned", not_owned: "You don't own that", payments_unavailable: "Real-money purchases are not available in this archive", unauthenticated: "Please log in first" };

  function act(fn) { return fn().then(function (v) { view = Object.assign({}, view, v); paintBar(); render(); }, function (e) { toast(errText[e && e.error] || "Something went wrong"); }); }

  function skinCard(s) {
    var rar = RARITY[s.rarity] || "#ccc", own = owned(s.id), eq = equipped(s), b;
    if (own) b = el("button", { class: "act", text: eq ? "Equipped ✓" : "Equip", on: { click: function () { act(function () { return api("POST", eq ? "/api/loadout/unequip" : "/api/loadout/equip", eq ? { animal: s.animal } : { itemId: s.id }); }); } } });
    else b = el("button", { class: "act", on: { click: function () { act(function () { return api("POST", "/api/store/purchase", { productId: s.id }); }); } } }, [priceTag(s.currency, s.price)]);
    return el("div", { class: "card", style: "border-color:" + rar }, [el("img", { class: "art", src: "store/skins/" + s.id + ".webp", loading: "lazy", alt: skinName(s) }),
      el("b", { text: skinName(s) }), el("small", { text: pretty(s.animal) + " · " + pretty(s.rarity.toLowerCase()) + (s.animal2020 ? "" : " (not in 2020)") }), b]);
  }
  function paintDaily() {
    var left = Math.max(0, view.nextDailyAt - Date.now()), h = Math.floor(left / 3600000), m = Math.floor(left / 60000) % 60;
    return [el("p", { text: "Daily shelf — refreshes in " + h + "h " + m + "m (UTC midnight)" }), el("div", { class: "grid" }, view.daily.map(function (id) { return skinCard(skinById(id)); }))];
  }
  function paintDeals() {
    return view.bundles.map(function (b) {
      return el("div", { class: "deal" }, [el("b", { text: pretty(b.id.replace(/-/g, "_")) + (b.tag ? "  — " + pretty(b.tag.toLowerCase()) : "") }),
        el("div", { class: "strip" }, b.items.map(function (id) { return el("img", { src: "store/skins/" + id + ".webp", title: skinName(skinById(id)), loading: "lazy", alt: "" }); })),
        el("div", {}, [el("span", { text: b.items.length + " skins · worth " }), priceTag(b.currency, b.listTotal), el("span", { text: " · save " }), priceTag(b.currency, b.savings)]),
        el("button", { class: "act", style: "margin-top:6px;padding:6px 16px", disabled: b.owned ? "disabled" : null, on: { click: function () { act(function () { return api("POST", "/api/store/purchase", { productId: b.id }); }); } } },
          b.owned ? [el("span", { text: "Owned ✓" })] : [el("span", { text: "Buy for " }), priceTag(b.currency, b.youPay)])]);
    });
  }
  function paintSkins(onlyOwned) {
    var list = cat.skins.filter(function (s) { return (!onlyOwned || owned(s.id)) && (!filt.rarity || s.rarity === filt.rarity) && (!filt.animal || s.animal === filt.animal) && (!filt.only2020 || s.animal2020) && (!filt.q || (skinName(s) + " " + s.animal).toLowerCase().indexOf(filt.q.toLowerCase()) >= 0); });
    var allBtn = null;
    if (!onlyOwned && view.allSkins) { var as = view.allSkins; allBtn = el("div", { class: "bar", style: "background:#fff;border-radius:10px;padding:8px;align-items:center" }, [
      el("b", { text: as.count ? "Buy all skins: " + as.count + " of " + as.total + " not owned yet" : "You own every skin" }),
      as.count ? el("span", {}, [priceTag("MOPECOINS", as.pay.MOPECOINS), el("span", { text: "  " }), as.pay.GEMS ? priceTag("GEMS", as.pay.GEMS) : null]) : null,
      el("button", { class: "act", style: "padding:6px 16px", disabled: as.count ? null : "disabled", on: { click: function () { act(function () { return api("POST", "/api/store/purchase", { productId: "all-skins" }); }); } } }, [el("span", { text: as.count ? "Buy all skins" : "Owned ✓" })])]); }
    var per = 48, pages = Math.max(1, Math.ceil(list.length / per)); if (filt.page >= pages) filt.page = 0;
    var animals = Array.from(new Set(cat.skins.map(function (s) { return s.animal; }))).sort();
    function sel(opts, val, set) { var s = el("select", { on: { change: function () { set(s.value); filt.page = 0; render(true); } } }, opts.map(function (o) { var op = el("option", { value: o[0], text: o[1] }); if (o[0] === val) op.selected = true; return op; })); return s; }
    var q = el("input", { type: "search", placeholder: "Search skins…", value: filt.q, on: { input: function () { filt.q = q.value; filt.page = 0; clearTimeout(q._t); q._t = setTimeout(function () { render(true); }, 250); } } });
    var o20 = el("input", { type: "checkbox", on: { change: function () { filt.only2020 = o20.checked; filt.page = 0; render(true); } } }); o20.checked = filt.only2020;
    var pager = el("div", { class: "bar", style: "margin-top:10px;justify-content:center" }, [
      el("button", { class: "act", text: "‹", disabled: filt.page === 0 ? "disabled" : null, on: { click: function () { filt.page--; render(true); } } }), el("span", { text: "Page " + (filt.page + 1) + " / " + pages + " · " + list.length + " skins" }),
      el("button", { class: "act", text: "›", disabled: filt.page >= pages - 1 ? "disabled" : null, on: { click: function () { filt.page++; render(true); } } })]);
    return [allBtn, el("div", { class: "bar" }, [q, sel([["", "All rarities"]].concat(Object.keys(RARITY).map(function (r) { return [r, pretty(r.toLowerCase())]; })), filt.rarity, function (v) { filt.rarity = v; }),
      sel([["", "All animals"]].concat(animals.map(function (a) { return [a, pretty(a)]; })), filt.animal, function (v) { filt.animal = v; }), el("label", {}, [o20, el("span", { text: " Only animals in the 2020 game" })])]),
      el("div", { class: "grid" }, list.slice(filt.page * per, filt.page * per + per).map(skinCard)), pager];
  }
  function paintPacks() {
    return [el("p", { text: "Currency packs from the live store. Real-money purchases are not available in this archive; Coins are earned by playing." }),
      el("div", { class: "grid" }, view.packs.map(function (p) { return el("div", { class: "card" }, [p.image ? el("img", { class: "art", src: "store/packs/" + p.sku + ".webp", alt: "" }) : null,
        el("b", {}, [icon(p.currency), el("span", { text: " " + fmt(p.amount) })]), el("small", { text: "$" + (p.priceUsdCents / 100).toFixed(2) + (p.tag ? " · " + pretty(p.tag) : "") }),
        el("button", { class: "act", text: "Unavailable", disabled: "disabled", title: "No payment processor in this archive" })]); }))];
  }
  function render(keep) {
    if (!view || !cat) return; var scroll = bodyEl.scrollTop; bodyEl.textContent = "";
    [].forEach.call(modal.querySelectorAll("nav button"), function (b) { b.className = b.getAttribute("data-t") === tab ? "on" : ""; });
    (tab === "daily" ? paintDaily() : tab === "deals" ? paintDeals() : tab === "skins" ? paintSkins(false) : tab === "mine" ? paintSkins(true) : paintPacks()).forEach(function (n) { if (n) bodyEl.appendChild(n); }); if (keep) bodyEl.scrollTop = scroll;
  }
  var paintBar = function () {
    bar.textContent = ""; if (!view) return;
    var ww = document.getElementById("mopeShopWallet"); if (ww) { ww.textContent = ""; ww.appendChild(icon("MOPECOINS")); ww.appendChild(document.createTextNode(" " + wal(view.wallet.MOPECOINS) + "   ")); ww.appendChild(icon("GEMS")); ww.appendChild(document.createTextNode(" " + wal(view.wallet.GEMS))); }
    bar.appendChild(el("span", {}, [icon("MOPECOINS"), el("span", { text: " " + wal(view.wallet.MOPECOINS) })])); bar.appendChild(el("span", {}, [icon("GEMS"), el("span", { text: " " + wal(view.wallet.GEMS) })]));
    bar.appendChild(el("button", { text: "Shop", on: { click: open } }));
  }
  function refresh() {
    if (!base || !token()) { if (bar) bar.style.display = "none"; return Promise.resolve(); }
    if (wrap) bar.style.display = "none";
    return Promise.all([cat ? 0 : fetch("store/catalog.json").then(function (r) { return r.json(); }).then(function (c) { cat = c; }), api("GET", "/api/store").then(function (v) { view = v; })])
      .then(function () { bar.style.display = wrap ? "none" : "flex"; paintBar(); }, function () { bar.style.display = "none"; });
  }
  function spin(on) { var l = document.getElementById("loadingAnim_xsolla"); if (l) l.style.display = on ? "block" : "none"; }
  function open() { if (wrap) { wrap.style.display = "block"; spin(true); } refresh().then(function () { spin(false); if (wrap) wrap.style.display = "block"; else modal.style.display = "block"; render(); }, function () { spin(false); }); }
  function hide() { (wrap || modal).style.display = "none"; }
  function build() {
    document.head.appendChild(el("style", { text: css }));
    bar = el("div", { id: "mopeShopBar" }); toastEl = el("div", { id: "mopeToast" }); bodyEl = el("div", { class: "body" });
    var tabs = [["daily", "Daily"], ["deals", "Deals"], ["skins", "All skins"], ["mine", "My skins"], ["packs", "Coins & Gems"]];
    modal = el("div", { id: "mopeShop" }, [el("div", { class: "box" }, [el("header", {}, [el("h2", { text: "Shop" }), el("span", { id: "mopeShopWallet" }),
      el("button", { class: "act", text: "Close ✕", style: "background:#1d6e27", on: { click: function () { modal.style.display = "none"; } } })]),
      el("nav", {}, tabs.map(function (t) { return el("button", { "data-t": t[0], text: t[1], on: { click: function () { tab = t[0]; render(); } } }); })), bodyEl])]);
    // The 2020 page ships its own shop popup (#xsollaStoreFrameWrapper: dark overlay, green panel, close button, loading animation) that
    // originally hosted the Xsolla iframe. Our shop renders INSIDE it (delta #44); without that markup it falls back to a full-page modal.
    wrap = document.getElementById("xsollaStoreFrameWrapper"); var inner = document.getElementById("xsollaStoreInnerDiv");
    if (wrap && inner) {
      inner.appendChild(modal); spin(false);
      var cb = document.getElementById("xsollaStoreCloseButton"); if (cb) cb.addEventListener("click", hide);
      modal.querySelector("header button.act").style.display = "none";   // the 2020 close button replaces ours
      wrap.addEventListener("click", function (e) { if (e.target === wrap) hide(); });
      [bar, toastEl].forEach(function (n) { document.body.appendChild(n); });
    } else { wrap = null; modal.addEventListener("click", function (e) { if (e.target === modal) hide(); }); [bar, modal, toastEl].forEach(function (n) { document.body.appendChild(n); }); }
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") hide(); });
    refresh(); setInterval(function () { if ((wrap || modal).style.display !== "block") refresh(); }, 15000); window.addEventListener("storage", refresh);
    window.MopeStore.refresh = refresh;
    // The 2020 page's own shop controls drive the same shop (delta #42): Shop button -> Daily, "+coins" -> Coins & Gems, balance labels show MopeCoins.
    function enter(t) { return function (e) { if (e) e.preventDefault(); if (!token()) return toast("Log in to use the shop"); tab = t; open(); }; }
    var sb = document.getElementById("shopbutton2"), ac = document.getElementById("addCoins"), pc = document.getElementById("plusCoinsLabel");
    if (sb) sb.addEventListener("click", enter("daily")); if (ac) ac.addEventListener("click", enter("packs"));
    var cw = document.getElementById("plusCoinsLabel") && document.getElementById("plusCoinsLabel").parentNode; if (cw) cw.style.cursor = "pointer", cw.addEventListener("click", enter("packs"));
    var paint0 = paintBar; paintBar = function () { paint0(); if (view) { [pc, document.getElementById("loginCoins")].forEach(function (n) { if (n) n.textContent = wal(view.wallet.MOPECOINS); }); } };
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", build); else build();
})();
