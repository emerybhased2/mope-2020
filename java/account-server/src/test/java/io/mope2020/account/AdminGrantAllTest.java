package io.mope2020.account;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.*;
import org.junit.jupiter.api.Test;

/** Admin "grant ALL skins": every catalogue skin once (incl. not-for-sale), idempotent, unknown ids still refused. */
class AdminGrantAllTest {
    static final ObjectMapper J = new ObjectMapper();
    @Test void grantsEverythingOnce() throws Exception {
        Store store = new Store(null); store.load(); var cat = Shop.loadCatalog(); Accounts acc = new Accounts(store, System::currentTimeMillis, new Shop(cat, System::currentTimeMillis, false));
        String id = acc.register(J.readTree("\"granted1\""), J.readTree("\"password1\"")).get("id").toString();
        Map<String, Object> r = acc.adminGrantItem(id, J.readTree("\"all-skins\"")); assertEquals(cat.skins.size(), r.get("granted"));
        assertEquals(0, acc.adminGrantItem(id, J.readTree("\"all-skins\"")).get("granted"), "second call grants nothing");
        assertEquals(cat.skins.size(), new HashSet<>(Models.economy(store.byKey("granted1")).inventory).size());
        assertThrows(Errors.Account.class, () -> acc.adminGrantItem(id, J.readTree("\"nope\"")));
    }
}
