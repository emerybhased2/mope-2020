package io.mope2020.account;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.mope2020.account.Models.*;
import io.mope2020.common.Repo;
import java.nio.file.*;
import java.util.*;
import org.junit.jupiter.api.Test;

/** Golden parity with the TypeScript shop (daily shelf, bundle pricing, purchase/equip/buy-all flows) and scrypt interoperability. */
class ShopParityTest {
    static final ObjectMapper J = new ObjectMapper();
    static JsonNode golden(String name) throws Exception { try (var in = ShopParityTest.class.getResourceAsStream("/" + name)) { return J.readTree(in); } }
    /** numbers compare by value (int vs long vs double nodes are all "equal"), objects by key set */
    static void same(JsonNode want, JsonNode got, String path) {
        if (want.isNumber() && got.isNumber()) { assertEquals(want.asDouble(), got.asDouble(), 0, path); return; }
        assertEquals(want.getNodeType(), got.getNodeType(), path);
        if (want.isObject()) { assertEquals(keys(want), keys(got), path); for (String k : keys(want)) same(want.get(k), got.get(k), path + "." + k); }
        else if (want.isArray()) { assertEquals(want.size(), got.size(), path); for (int i = 0; i < want.size(); i++) same(want.get(i), got.get(i), path + "[" + i + "]"); }
        else assertEquals(want, got, path);
    }
    static Set<String> keys(JsonNode o) { Set<String> s = new TreeSet<>(); o.fieldNames().forEachRemaining(s::add); return s; }

    @Test void scryptInteroperatesWithNode() throws Exception {
        JsonNode g = golden("golden-scrypt.json"); assertTrue(Scrypt.verify(g.get("pw").asText(), g.get("hash").asText()), "hash made by Node verifies in Java");
        assertFalse(Scrypt.verify("wrong password", g.get("hash").asText())); String mine = Scrypt.hash("another-password"); assertTrue(Scrypt.verify("another-password", mine)); assertFalse(Scrypt.verify("", mine));
    }
    @Test void catalogueLoads() { var c = Shop.loadCatalog(); assertEquals(356, c.skins.size()); assertEquals(6, c.dailyCount); }
    @Test void goldenShop() throws Exception {
        JsonNode g = golden("golden-shop.json"); long T = g.get("T").asLong(); var cat = Shop.loadCatalog();
        for (JsonNode d : g.get("days")) { List<String> got = new Shop(cat, () -> T, false).daily(d.get("day").asLong()); List<String> want = new ArrayList<>(); d.get("ids").forEach(n -> want.add(n.asText())); assertEquals(want, got, "daily " + d.get("day")); }
        assertEquals(g.get("nextDaily").asLong(), new Shop(cat, () -> T, false).nextDailyAt());
        var sh = new Shop(cat, () -> T, false); assertEquals(g.get("skinFor").get(0).asText(), sh.skinFor(Map.of("fox", "fox_classic"), "Fox")); assertTrue(g.get("skinFor").get(1).isNull()); assertNull(sh.skinFor(Map.of("fox", "fox_classic"), "Wolf"));
        for (JsonNode sc : g.get("steps")) {
            var shop = new Shop(cat, () -> T, sc.get("infinite").asBoolean()); var a = J.convertValue(sc.get("account"), Models.Account.class); String name = sc.get("name").asText();
            for (int i = 0; i < sc.get("steps").size(); i++) {
                JsonNode st = sc.get("steps").get(i), arg = st.get("arg"); String op = st.get("op").asText(), at = name + "#" + i + ":" + op; JsonNode res = st.get("result"); Object got;
                try {
                    switch (op) { case "purchase" -> got = shop.purchase(a, arg); case "equip" -> { shop.equip(a, arg); got = "ok"; } case "unequip" -> { shop.unequip(a, arg); got = "ok"; } default -> got = shop.buyPack(a, arg); }
                    assertTrue(res.has("ok"), at + " expected error " + res); if (!got.equals("ok")) same(res.get("ok"), J.valueToTree(got), at);
                } catch (Errors.Shop e) { assertTrue(res.has("error"), at + " unexpected error " + e.code); assertEquals(res.get("error").asText(), e.code, at); assertEquals(res.get("status").asInt(), e.status, at); }
                same(st.get("view"), J.valueToTree(shop.view(a)), at + ".view"); JsonNode prof = J.valueToTree(a.profile); JsonNode want = st.get("profile");
                same(want, prof, at + ".profile");
            }
        }
    }
}
