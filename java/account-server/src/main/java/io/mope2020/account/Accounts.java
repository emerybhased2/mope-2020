package io.mope2020.account;

import com.fasterxml.jackson.databind.JsonNode;
import io.mope2020.account.Models.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.*;
import java.util.function.LongSupplier;
import java.util.regex.Pattern;

/** Registration, login, sessions, profile, admin and the shop front (port of account-server/src/accounts.ts). */
public final class Accounts {
    public static final int USERNAME_MIN = 3, USERNAME_MAX = 16, PASSWORD_MIN = 8, PASSWORD_MAX = 128, NICK_MAX = 15, MAX_FAILED = 5;
    public static final long SESSION_TTL_MS = 30L * 24 * 3600 * 1000, LOCK_MS = 15L * 60 * 1000;
    private static final Pattern USER = Pattern.compile("^[A-Za-z0-9_]+$"), CTRL_ANGLE = Pattern.compile("[\\u0000-\\u001f\\u007f<>]"), CTRL_ANGLE2 = Pattern.compile("[\\u0000-\\u001f<>]");
    private static final SecureRandom RNG = new SecureRandom();

    public final Store store; private final LongSupplier now; public final Shop shop; private final String dummy = Scrypt.hash("dummy-password-for-timing");
    public Accounts(Store store, LongSupplier now, Shop shop) { this.store = store; this.now = now; this.shop = shop; }
    public Accounts(Store store) { this(store, System::currentTimeMillis, null); }

    static String sha(String t) { try { StringBuilder sb = new StringBuilder(); for (byte b : MessageDigest.getInstance("SHA-256").digest(t.getBytes(StandardCharsets.UTF_8))) sb.append(String.format("%02x", b)); return sb.toString(); } catch (Exception e) { throw new IllegalStateException(e); } }
    public static String cleanNickname(JsonNode s) { String t = s == null || s.isNull() ? "" : s.isTextual() ? s.asText() : s.toString(); t = CTRL_ANGLE.matcher(t).replaceAll("").strip(); return t.length() > NICK_MAX ? t.substring(0, NICK_MAX) : t; }
    public static Map<String, Object> pub(Models.Account a) { Map<String, Object> m = new LinkedHashMap<>(); m.put("id", a.id); m.put("username", a.username); m.put("createdAt", a.createdAt); m.put("profile", Models.economy(a)); return m; }

    /** Says which part of the username was rejected, e.g. "Username must be 3-16 letters, digits or underscore (not allowed: - @ space)". */
    static String usernameHint(JsonNode u) {
        String base = "Username must be " + USERNAME_MIN + "-" + USERNAME_MAX + " letters, digits or underscore"; if (u == null || !u.isTextual()) return base;
        String s = u.asText(); java.util.LinkedHashSet<String> bad = new java.util.LinkedHashSet<>();
        s.codePoints().forEach(c -> { if (!(c < 128 && (Character.isLetterOrDigit(c) || c == '_'))) bad.add(c == ' ' ? "space" : new String(Character.toChars(c))); });
        if (!bad.isEmpty()) return base + " (not allowed: " + String.join(" ", bad.stream().limit(5).toList()) + ")";
        return base + " (you typed " + s.length() + ")";
    }
    public Map<String, Object> register(JsonNode username, JsonNode password) {
        if (username == null || !username.isTextual() || !USER.matcher(username.asText()).matches() || username.asText().length() < USERNAME_MIN || username.asText().length() > USERNAME_MAX) throw new Errors.Account(400, "bad_username", usernameHint(username));
        if (password == null || !password.isTextual() || password.asText().length() < PASSWORD_MIN || password.asText().length() > PASSWORD_MAX) throw new Errors.Account(400, "bad_password", password != null && password.isTextual() ? "Password must be " + PASSWORD_MIN + "-" + PASSWORD_MAX + " characters (you typed " + password.asText().length() + ")" : "Password must be 8-128 characters");
        String name = username.asText(), key = name.toLowerCase(); if (store.byKey(key) != null) throw new Errors.Account(409, "username_taken");
        Models.Account a = new Models.Account(); a.id = UUID.randomUUID().toString(); a.username = name; a.usernameKey = key; a.passwordHash = Scrypt.hash(password.asText()); a.createdAt = now.getAsLong();
        Profile p = a.profile; p.nickname = name.length() > NICK_MAX ? name.substring(0, NICK_MAX) : name; p.gems = 0L; p.inventory = new ArrayList<>(); p.loadout = new LinkedHashMap<>();
        if (!store.putIfKeyFree(a)) throw new Errors.Account(409, "username_taken"); return pub(a);
    }
    public Map<String, Object> login(JsonNode username, JsonNode password) {
        if (username == null || !username.isTextual() || password == null || !password.isTextual()) throw new Errors.Account(400, "bad_request");
        Models.Account a = store.byKey(username.asText().toLowerCase()); long t = now.getAsLong(); String pw = password.asText();
        if (a == null) { Scrypt.verify(pw, dummy); throw new Errors.Account(401, "invalid_credentials"); }
        if (a.banned != null) { Scrypt.verify(pw, a.passwordHash); throw new Errors.Account(403, "banned", a.banned.reason); }
        if (a.lockedUntil > t) throw new Errors.Account(429, "locked", "too many failed attempts");
        if (!Scrypt.verify(pw, a.passwordHash)) { synchronized (store) { a.failedLogins++; if (a.failedLogins >= MAX_FAILED) { a.lockedUntil = t + LOCK_MS; a.failedLogins = 0; } store.putAccount(a); } throw new Errors.Account(401, "invalid_credentials"); }
        a.failedLogins = 0; a.lastLoginAt = t; store.putAccount(a);
        byte[] raw = new byte[32]; RNG.nextBytes(raw); String token = Base64.getUrlEncoder().withoutPadding().encodeToString(raw); long exp = t + SESSION_TTL_MS;
        SessionRec s = new SessionRec(); s.tokenHash = sha(token); s.accountId = a.id; s.createdAt = t; s.expiresAt = exp; store.putSession(s);
        Map<String, Object> r = new LinkedHashMap<>(); r.put("token", token); r.put("account", pub(a)); r.put("expiresAt", exp); return r;
    }
    public Models.Account authenticate(String token) {
        if (token == null || token.isEmpty()) throw new Errors.Account(401, "unauthenticated", null);
        SessionRec s = store.session(sha(token)); if (s == null || s.expiresAt <= now.getAsLong()) throw new Errors.Account(401, "unauthenticated");
        Models.Account a = store.byId(s.accountId); if (a == null || a.banned != null) throw new Errors.Account(401, "unauthenticated"); return a;
    }
    public void logout(String token) { if (token != null && !token.isEmpty()) store.delSession(sha(token)); }

    // ---- administration ----
    private Map<String, Object> adminView(Models.Account a) { Map<String, Object> m = new LinkedHashMap<>(); m.put("id", a.id); m.put("username", a.username); m.put("createdAt", a.createdAt); m.put("lastLoginAt", a.lastLoginAt); m.put("locked", a.lockedUntil > now.getAsLong()); m.put("banned", a.banned); m.put("profile", a.profile); return m; }
    public Map<String, Object> adminList(String q, int offset, int limit) {
        String k = q.toLowerCase(); List<Models.Account> all = new ArrayList<>(); for (var a : store.all()) if (k.isEmpty() || a.usernameKey.contains(k) || a.profile.nickname.toLowerCase().contains(k)) all.add(a);
        all.sort((x, y) -> Long.compare(y.createdAt, x.createdAt)); List<Object> page = new ArrayList<>(); for (int i = offset; i < Math.min(all.size(), offset + limit); i++) page.add(adminView(all.get(i)));
        Map<String, Object> m = new LinkedHashMap<>(); m.put("total", all.size()); m.put("accounts", page); return m;
    }
    private Models.Account target(String id) { var a = store.byId(id); if (a == null) throw new Errors.Account(404, "unknown_account"); return a; }
    public Map<String, Object> adminGet(String id) { return adminView(target(id)); }
    public Map<String, Object> adminBan(String id, JsonNode reason) {
        var a = target(id); String r = reason == null || reason.isNull() ? "banned" : reason.isTextual() ? reason.asText() : reason.toString(); r = CTRL_ANGLE2.matcher(r).replaceAll(""); if (r.length() > 100) r = r.substring(0, 100); if (r.isEmpty()) r = "banned";
        a.banned = new Banned(r, now.getAsLong()); store.putAccount(a); store.delSessionsFor(a.id); return adminView(a);
    }
    public Map<String, Object> adminUnban(String id) { var a = target(id); a.banned = null; a.lockedUntil = 0; a.failedLogins = 0; store.putAccount(a); return adminView(a); }
    public Map<String, Object> adminRevokeSessions(String id) { store.delSessionsFor(target(id).id); return Map.of("ok", true); }
    public Map<String, Object> adminDelete(String id) { var a = target(id); store.delSessionsFor(a.id); store.deleteAccount(a.id); return Map.of("ok", true); }
    private static boolean intIn(JsonNode v, double hi) { return v != null && v.isNumber() && v.asDouble() == Math.floor(v.asDouble()) && v.asDouble() >= 0 && v.asDouble() <= hi; }
    public Map<String, Object> adminSetCoins(String id, JsonNode coins) { var a = target(id); if (!intIn(coins, 1e9)) throw new Errors.Account(400, "bad_coins"); a.profile.coins = coins.asLong(); store.putAccount(a); return adminView(a); }
    public Map<String, Object> stats() {
        var all = store.all(); long active = all.stream().filter(a -> a.lastLoginAt != null && a.lastLoginAt > now.getAsLong() - 86400_000L).count();
        Map<String, Object> m = new LinkedHashMap<>(); m.put("accounts", all.size()); m.put("banned", all.stream().filter(a -> a.banned != null).count()); m.put("activeLastDay", active); return m;
    }
    public Map<String, Object> adminSetWallet(String id, JsonNode currency, JsonNode amount) {
        var a = target(id); Profile p = Models.economy(a); String c = currency != null && currency.isTextual() ? currency.asText() : ""; if (!c.equals("MOPECOINS") && !c.equals("GEMS")) throw new Errors.Account(400, "bad_currency");
        if (!intIn(amount, 1e9)) throw new Errors.Account(400, "bad_amount"); if (c.equals("GEMS")) p.gems = amount.asLong(); else p.coins = amount.asLong(); store.putAccount(a); return adminView(a);
    }
    public Map<String, Object> adminGrantItem(String id, JsonNode itemId) {
        if (itemId != null && itemId.isTextual() && itemId.asText().equals("all-skins")) {
            var a = target(id); Profile p = Models.economy(a); if (shop == null) throw new Errors.Account(404, "unknown_item");
            Set<String> have = new HashSet<>(p.inventory); int n = 0; for (var s : shop.cat.skins) if (have.add(s.id())) { p.inventory.add(s.id()); n++; }
            store.putAccount(a); Map<String, Object> r = new LinkedHashMap<>(adminView(a)); r.put("granted", n); return r;
        }
        var a = target(id); Profile p = Models.economy(a); if (shop == null || itemId == null || !itemId.isTextual() || shop.skin(itemId.asText()) == null) throw new Errors.Account(404, "unknown_item");
        if (!p.inventory.contains(itemId.asText())) p.inventory.add(itemId.asText()); store.putAccount(a); return adminView(a);
    }

    // ---- profile ----
    public Map<String, Object> updateProfile(Models.Account a, JsonNode patch) {
        if (patch.has("nickname")) a.profile.nickname = cleanNickname(patch.get("nickname"));
        if (patch.has("skin")) { JsonNode s = patch.get("skin"); if (!s.isTextual() || !a.profile.unlockedSkins.contains(s.asText())) throw new Errors.Account(403, "skin_locked"); a.profile.skin = s.asText(); }
        store.putAccount(a); return pub(a);
    }
    public void changePassword(Models.Account a, JsonNode oldPw, JsonNode newPw) {
        if (oldPw == null || !oldPw.isTextual() || !Scrypt.verify(oldPw.asText(), a.passwordHash)) throw new Errors.Account(401, "invalid_credentials");
        if (newPw == null || !newPw.isTextual() || newPw.asText().length() < PASSWORD_MIN || newPw.asText().length() > PASSWORD_MAX) throw new Errors.Account(400, "bad_password");
        a.passwordHash = Scrypt.hash(newPw.asText()); store.putAccount(a); store.delSessionsFor(a.id);
    }
    public void deleteAccount(Models.Account a, JsonNode password) {
        if (password == null || !password.isTextual() || !Scrypt.verify(password.asText(), a.passwordHash)) throw new Errors.Account(401, "invalid_credentials"); store.delSessionsFor(a.id); store.deleteAccount(a.id);
    }
    private static long clamp(JsonNode n, double max) { double v = 0; if (n != null && !n.isNull()) { if (n.isNumber()) v = n.asDouble(); else if (n.isTextual()) { try { v = Double.parseDouble(n.asText().trim()); } catch (NumberFormatException e) { v = 0; } } else if (n.isBoolean()) v = n.asBoolean() ? 1 : 0; } if (Double.isNaN(v)) v = 0; return (long) Math.max(0, Math.min(max, Math.floor(v))); }
    /** Called by game servers (trusted) when a life ends. */
    public Map<String, Object> recordGame(String accountId, JsonNode r) {
        var a = store.byId(accountId); if (a == null) throw new Errors.Account(404, "no_such_account");
        long xp = clamp(r.get("xp"), 1e8), kills = clamp(r.get("kills"), 1e5), tier = clamp(r.get("tier"), 17);
        long coins = (r.has("coins") && !r.get("coins").isNull() ? clamp(r.get("coins"), 1e5) : Shop.earnCoins(xp, kills)) + clamp(r.get("bonusCoins"), 5e4);
        Profile p = a.profile; p.gamesPlayed++; p.totalXp += xp; p.kills += kills; if (r.has("died") && r.get("died").asBoolean()) p.deaths++;
        p.bestXp = Math.max(p.bestXp, xp); p.highestTier = Math.max(p.highestTier, tier); p.coins += coins; store.putAccount(a); return pub(a);
    }

    // ---- shop ----
    private Shop needShop() { if (shop == null) throw new Errors.Shop(503, "shop_unavailable"); return shop; }
    public Map<String, Object> shopView(Models.Account a) { return needShop().view(a); }
    public Map<String, Object> shopPurchase(Models.Account a, JsonNode productId) { var r = needShop().purchase(a, productId); store.putAccount(a); Map<String, Object> m = new LinkedHashMap<>(r); m.putAll(shop.view(a)); return m; }
    public Map<String, Object> shopEquip(Models.Account a, JsonNode itemId) { needShop().equip(a, itemId); store.putAccount(a); return shop.view(a); }
    public Map<String, Object> shopUnequip(Models.Account a, JsonNode animal) { needShop().unequip(a, animal); store.putAccount(a); return shop.view(a); }
    public Map<String, Object> shopPack(Models.Account a, JsonNode sku) { return needShop().buyPack(a, sku); }
    /** animal (2020 roster name) -> item id for every equipped skin */
    public Map<String, String> skinMap(Models.Account a) { Map<String, String> out = new LinkedHashMap<>(); if (shop == null) return out; for (String id : Models.economy(a).loadout.values()) { var s = shop.skin(id); if (s != null && s.animal2020() != null) out.put(s.animal2020(), id); } return out; }
    public String skinFor(Models.Account a, String animal2020) { return shop == null ? null : shop.skinFor(Models.economy(a).loadout, animal2020); }
    public List<Object> leaderboard(int n) {
        var all = store.all(); all.sort((x, y) -> Long.compare(y.profile.bestXp, x.profile.bestXp)); List<Object> out = new ArrayList<>();
        for (int i = 0; i < Math.min(n, all.size()); i++) { var a = all.get(i); Map<String, Object> m = new LinkedHashMap<>(); m.put("username", a.username); m.put("bestXp", a.profile.bestXp); m.put("highestTier", a.profile.highestTier); out.add(m); } return out;
    }
}
