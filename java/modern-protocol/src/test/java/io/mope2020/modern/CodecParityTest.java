package io.mope2020.modern;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.InputStream;
import java.util.*;
import org.junit.jupiter.api.Test;

/** The Java codec must emit the exact bytes of the TypeScript codec for 1250 random packets across every schema (and decode them back). */
class CodecParityTest {
    static final JsonNode golden;
    static { try (InputStream in = CodecParityTest.class.getResourceAsStream("/golden-modern.json")) { golden = new ObjectMapper().readTree(in); } catch (Exception e) { throw new RuntimeException(e); } }
    static Schema schema(String table, int id) { return switch (table) { case "outer" -> Protocol.OUTER.get(id); case "update" -> Protocol.UPDATE.get(id); default -> Protocol.CLIENT_ENCODE.get(id); }; }

    @Test void encodesTheSameBytesAndRoundTrips() throws Exception {
        ObjectMapper om = new ObjectMapper(); int n = 0;
        for (JsonNode c : golden) {
            Schema s = schema(c.get("table").asText(), c.get("id").asInt()); assertNotNull(s, c.get("table").asText() + c.get("id"));
            Map<String, Object> obj = om.convertValue(c.get("obj"), new TypeReference<LinkedHashMap<String, Object>>() {});
            byte[] bytes = Codec.encode(s, obj);
            assertEquals(c.get("hex").asText(), HexFormat.of().formatHex(bytes), c.get("table").asText() + " " + c.get("id") + " #" + n);
            assertArrayEquals(bytes, Codec.encode(s, Codec.decode(s, bytes)), "decode->encode is stable");
            n++;
        }
        assertEquals(1250, n);
    }
    @Test void batchAndOuterFraming() {
        Protocol.Batch b = new Protocol.Batch().add(Protocol.UPD.XP, new byte[] { 1, 2, 3 }).add(Protocol.UPD.XP, new byte[300]);
        byte[] e = b.encode(0x01020304L);
        assertEquals(63, e[0]); assertEquals(4, e[1]); assertEquals(1, e[4]);               // opcode, u32 LE time
        assertEquals(21, e[5]); assertEquals(2, e[7]);                                       // group id 21, count 2
        assertEquals(3, e[9]); assertEquals((byte) 255, e[13]);                              // short len, then long-form marker
        assertEquals(1, Protocol.outer(Protocol.S2C.PONG).length);
        assertEquals(0, Protocol.toWorld16(-5, 8500)); assertEquals(65535, Protocol.toWorld16(9999, 8500));
    }
}
