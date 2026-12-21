package io.mope2020.region;

import static org.junit.jupiter.api.Assertions.*;

import java.net.URI;
import java.net.http.*;
import org.junit.jupiter.api.Test;

class AdminHttpTest {
    static String[] call(HttpClient h, String base, String m, String p, String body, String tok) throws Exception {
        var b = HttpRequest.newBuilder(URI.create(base + p)); if (tok != null) b.header("authorization", "Bearer " + tok);
        b.method(m, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(body)); var r = h.send(b.build(), HttpResponse.BodyHandlers.ofString()); return new String[] { "" + r.statusCode(), r.body() };
    }
    @Test void adminApi() throws Exception {
        var rig = new ManagerTest.Rig(); var m = new Manager(ManagerTest.cfg(ManagerTest.BASE), rig); var api = new AdminHttp(m, "adm"); String base = "http://127.0.0.1:" + api.listen(0, "127.0.0.1"); var h = HttpClient.newHttpClient();
        try {
            assertEquals("200", call(h, base, "GET", "/health", null, null)[0]); assertEquals("401", call(h, base, "GET", "/instances", null, "bad")[0]);
            assertEquals(3, ManagerTest.J.readTree(call(h, base, "GET", "/instances", null, "adm")[1]).get("instances").size());
            assertEquals("200", call(h, base, "POST", "/instances/eu-1/start", "", "adm")[0]); assertEquals(Manager.State.running, m.get("eu-1").state);
            assertEquals("400", call(h, base, "POST", "/instances/nope/start", "", "adm")[0]); assertEquals("400", call(h, base, "POST", "/instances/eu-1/stop", "{bad", "adm")[0]);
            assertEquals("200", call(h, base, "POST", "/instances/eu-1/stop", "{\"graceful\":false}", "adm")[0]); assertEquals(Manager.State.stopped, m.get("eu-1").state);
            assertEquals("201", call(h, base, "POST", "/instances", "{\"region\":\"EU\",\"instance\":{\"id\":\"eu-9\",\"port\":7099}}", "adm")[0]); assertEquals("200", call(h, base, "DELETE", "/instances/eu-9", null, "adm")[0]);
            assertEquals("404", call(h, base, "GET", "/zzz", null, "adm")[0]);
        } finally { api.stop(); }
    }
}
