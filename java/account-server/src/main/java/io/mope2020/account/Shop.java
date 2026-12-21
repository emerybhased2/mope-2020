package io.mope2020.account;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.databind.JsonNode;
import io.mope2020.account.Models.*;
import io.mope2020.common.Repo;
import java.util.*;
import java.util.function.LongSupplier;

/** Shop economy (port of account-server/src/shop.ts): skins, bundles, daily shelf, wallets, inventory, loadout. Economy rules are reconstructed. */
public final class Shop {
    @JsonIgnoreProperties(ignoreUnknown = true) public record Skin(String id, String animal, String animal2020, String rarity, int price, String currency, Integer salePrice, boolean purchasable) {}
    @JsonIgnoreProperties(ignoreUnknown = true) public record Bundle(String id, int price, String currency, String tag, List<String> items) {}
    public static final class Catalog { public JsonNode currencies, packs; public List<Skin> skins = new ArrayList<>(); public List<Bundle> bundles = new ArrayList<>(); public int dailyCount; public Set<String> packSkus = new HashSet<>(); }

    public static final String ALL_SKINS = "all-skins"; public static final long INF_DISPLAY = 999_999_999;
    public static Catalog loadCatalog() { return parse(Repo.read("shared/data/store.json")); }
    public static Catalog parse(JsonNode n) {
        try { Catalog c = new Catalog(); c.currencies = n.get("currencies"); c.packs = n.get("packs"); c.dailyCount = n.get("dailyCount").asInt();
            for (JsonNode s : n.get("skins")) c.skins.add(Repo.JSON.treeToValue(s, Skin.class)); for (JsonNode b : n.get("bundles")) c.bundles.add(Repo.JSON.treeToValue(b, Bundle.class)); for (JsonNode p : c.packs) c.packSkus.add(p.get("sku").asText()); return c; }
        catch (com.fasterxml.jackson.core.JsonProcessingException e) { throw new IllegalStateException(e); }
    }
    /** coins earned per finished life (reconstructed, delta #38) */
    public static long earnCoins(long xp, long kills) { return Math.min(5000, xp / 50 + kills * 5); }

    public final Catalog cat; public boolean infinite; private final LongSupplier now;
    private final Map<String, Skin> byId = new HashMap<>(); private final Map<String, Bundle> bundles = new HashMap<>();
    public Shop(Catalog cat, LongSupplier now, boolean infinite) { this.cat = cat; this.now = now; this.infinite = infinite; for (Skin s : cat.skins) byId.put(s.id(), s); for (Bundle b : cat.bundles) bundles.put(b.id(), b); }
    public Skin skin(String id) { return byId.get(id); }
    public int price(Skin s) { return s.salePrice() != null ? s.salePrice() : s.price(); }

    /** deterministic per UTC day, same for everybody */
    public List<String> daily(long day) {
        List<String> ids = cat.skins.stream().filter(Skin::purchasable).map(Skin::id).toList(), out = new ArrayList<>();
        long x = (day * 2654435761L) & 0xFFFFFFFFL; if (x == 0) x = 1;
        while (out.size() < Math.min(cat.dailyCount, ids.size())) { x = ((int) x * 1664525 + 1013904223) & 0xFFFFFFFFL; String id = ids.get((int) (x % ids.size())); if (!out.contains(id)) out.add(id); }
        return out;
    }
    public List<String> daily() { return daily(Math.floorDiv(now.getAsLong(), 86400_000L)); }
    public long nextDailyAt() { return (Math.floorDiv(now.getAsLong(), 86400_000L) + 1) * 86400_000L; }

    public Map<String, Object> bundleView(Bundle b, Set<String> owned) {
        long list = 0, pay = 0; for (String id : b.items()) { int p = price(byId.get(id)); list += p; if (!owned.contains(id)) pay += p; }
        boolean all = b.items().stream().allMatch(owned::contains);
        long youPay = all ? 0 : Math.min(b.price(), (long) Math.ceil((double) b.price() * pay / Math.max(1, list)));
        Map<String, Object> m = new LinkedHashMap<>(); m.put("id", b.id()); m.put("price", b.price()); m.put("currency", b.currency()); m.put("tag", b.tag()); m.put("items", b.items());
        m.put("listTotal", list); m.put("youPay", youPay); m.put("savings", Math.max(0, list - b.price())); m.put("owned", youPay == 0); return m;
    }
    public Map<String, Object> view(Models.Account a) {
        Profile p = Models.economy(a); Set<String> owned = new LinkedHashSet<>(p.inventory); Map<String, Object> v = new LinkedHashMap<>();
        v.put("currencies", cat.currencies); Map<String, Object> w = new LinkedHashMap<>(); w.put("MOPECOINS", infinite ? INF_DISPLAY : p.coins); w.put("GEMS", infinite ? INF_DISPLAY : p.gems); v.put("wallet", w); v.put("infinite", infinite);
        v.put("allSkins", allSkinsView(owned)); v.put("nextDailyAt", nextDailyAt()); v.put("daily", daily()); List<Object> bs = new ArrayList<>(); for (Bundle b : cat.bundles) bs.add(bundleView(b, owned)); v.put("bundles", bs);
        v.put("packs", cat.packs); v.put("owned", new ArrayList<>(owned)); v.put("loadout", p.loadout); return v;
    }
    private void debit(Models.Account a, String cur, long amount) {
        Profile p = Models.economy(a); if (amount < 0) throw new Errors.Shop(400, "bad_price"); if (infinite) return;
        if (cur.equals("GEMS")) { if (p.gems < amount) throw new Errors.Shop(402, "insufficient_funds"); p.gems -= amount; } else { if (p.coins < amount) throw new Errors.Shop(402, "insufficient_funds"); p.coins -= amount; }
    }
    /** Buy a skin or bundle. Caller persists. Atomic: validates first, mutates last. */
    public Map<String, Object> purchase(Models.Account a, JsonNode productId) {
        Profile p = Models.economy(a); Set<String> owned = new LinkedHashSet<>(p.inventory); if (productId == null || !productId.isTextual()) throw new Errors.Shop(400, "bad_product");
        String id = productId.asText(); if (id.equals(ALL_SKINS)) return buyAll(a);
        Map<String, Object> r = new LinkedHashMap<>(); Bundle b = bundles.get(id);
        if (b != null) { var v = bundleView(b, owned); if ((Boolean) v.get("owned")) throw new Errors.Shop(409, "already_owned"); debit(a, b.currency(), (Long) v.get("youPay")); owned.addAll(b.items()); p.inventory = new ArrayList<>(owned);
            r.put("granted", new ArrayList<>(b.items())); r.put("paid", v.get("youPay")); r.put("currency", b.currency()); return r; }
        Skin s = byId.get(id); if (s == null) throw new Errors.Shop(404, "unknown_product"); if (!s.purchasable()) throw new Errors.Shop(403, "not_for_sale"); if (owned.contains(s.id())) throw new Errors.Shop(409, "already_owned");
        debit(a, s.currency(), price(s)); List<String> inv = new ArrayList<>(owned); inv.add(s.id()); p.inventory = inv; r.put("granted", List.of(s.id())); r.put("paid", price(s)); r.put("currency", s.currency()); return r;
    }
    /** what "buy all skins" would cost now: every purchasable skin not owned, paid per currency */
    public Map<String, Object> allSkinsView(Set<String> owned) {
        long coins = 0, gems = 0, count = 0, total = 0; for (Skin x : cat.skins) if (x.purchasable()) { total++; if (!owned.contains(x.id())) { count++; if (x.currency().equals("GEMS")) gems += price(x); else coins += price(x); } }
        Map<String, Object> pay = new LinkedHashMap<>(); pay.put("MOPECOINS", coins); pay.put("GEMS", gems); Map<String, Object> m = new LinkedHashMap<>(); m.put("count", count); m.put("pay", pay); m.put("total", total); return m;
    }
    @SuppressWarnings("unchecked")
    private Map<String, Object> buyAll(Models.Account a) {
        Profile p = Models.economy(a); Set<String> owned = new LinkedHashSet<>(p.inventory); var v = allSkinsView(owned); var pay = (Map<String, Object>) v.get("pay"); long c = (Long) pay.get("MOPECOINS"), g = (Long) pay.get("GEMS");
        if ((Long) v.get("count") == 0) throw new Errors.Shop(409, "already_owned"); if (!infinite && (p.coins < c || p.gems < g)) throw new Errors.Shop(402, "insufficient_funds");
        List<String> granted = new ArrayList<>(); for (Skin x : cat.skins) if (x.purchasable() && !owned.contains(x.id())) granted.add(x.id());
        debit(a, "MOPECOINS", c); debit(a, "GEMS", g); owned.addAll(granted); p.inventory = new ArrayList<>(owned);
        Map<String, Object> r = new LinkedHashMap<>(); r.put("granted", granted); r.put("paid", c + g); r.put("currency", "MIXED"); r.put("paidBy", pay); return r;
    }
    public void equip(Models.Account a, JsonNode itemId) {
        Profile p = Models.economy(a); Skin s = itemId != null && itemId.isTextual() ? byId.get(itemId.asText()) : null; if (s == null) throw new Errors.Shop(404, "unknown_item"); if (!p.inventory.contains(s.id())) throw new Errors.Shop(403, "not_owned"); p.loadout.put(s.animal(), s.id());
    }
    public void unequip(Models.Account a, JsonNode animal) { Profile p = Models.economy(a); if (animal == null || !animal.isTextual()) throw new Errors.Shop(400, "bad_animal"); p.loadout.remove(animal.asText()); }
    /** Real-money packs cannot be bought: no payment processor exists in this archive. */
    public Map<String, Object> buyPack(Models.Account a, JsonNode sku) { if (sku == null || !sku.isTextual() || !cat.packSkus.contains(sku.asText())) throw new Errors.Shop(404, "unknown_pack"); throw new Errors.Shop(501, "payments_unavailable"); }
    public String skinFor(Map<String, String> loadout, String animal2020) {
        if (loadout != null) for (String id : loadout.values()) { Skin s = byId.get(id); if (s != null && s.animal2020() != null && s.animal2020().equals(animal2020)) return id; } return null;
    }
}
