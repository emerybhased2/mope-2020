package io.mope2020.modern;

import com.fasterxml.jackson.databind.JsonNode;
import io.mope2020.common.Repo;
import java.io.ByteArrayOutputStream;
import java.util.*;

/** Port of modern-protocol/src/protocol.ts: schema lookup, opcodes, packet framing. Schemas come from modern-protocol/schemas.json. */
public final class Protocol {
    private Protocol() {}
    public static final Map<Integer, Schema> OUTER = new HashMap<>(), UPDATE = new HashMap<>(), CLIENT_ENCODE = new HashMap<>();
    static {
        JsonNode t = Repo.read("modern-protocol/schemas.json").get("tables");
        load(t.get("outer"), OUTER); load(t.get("update"), UPDATE); load(t.get("clientEncode"), CLIENT_ENCODE);
    }
    private static void load(JsonNode n, Map<Integer, Schema> into) { n.fields().forEachRemaining(e -> into.put(Integer.parseInt(e.getKey()), Schema.parse(e.getValue()))); }

    /** Server -> client opcodes. */
    public static final class S2C { private S2C() {}
        public static final int CHAT_OR_MESSAGE = 7, BROADCAST = 25, OBSERVE_TARGET = 33, DEATH = 35, SPAWNED = 40, SPAWN_CHOICES = 41, REPORT_RESULT = 48, PONG = 47,
            UPDATE_BATCH = 63, LOBBY_STATE = 112, BAN = 114, PROTOCOL_HELLO = 129, PING = 184, RESUME_GRANT = 201, EVAL_SCRIPT = 205 /* never sent by this project */, ADMIN_PLAYERS = 221; }
    public static final class C2S { private C2S() {}
        public static final int ADMIN_MINUTES = 0, OBSERVE = 15, SPAWN = 30, ADMIN_DURATION = 34, REPORT = 50, ARENA_ANSWER = 60, ADMIN_MSG = 61, CAMERA = 74, ADMIN_MODE = 77, ADMIN_ANY = 78,
            ATTACK = 88, JOIN = 98, AUTH = 99, POINTER = 114, VIEWPORT = 116, PING_REPLY = 148, PING = 96, SPECTATE = 12, STOP_SPECTATE = 153; }
    /** Entity-update record ids inside a batch (63). */
    public static final class UPD { private UPD() {}
        public static final int XP = 21, RESOURCE = 20, OXYGEN = 53, COINS = 24, COOLDOWN = 148, CAN_USE_ABILITY = 125, SERVER_MESSAGE = 163, CAMERA = 214, APEXES = 235, DESTROY_ENTITY = 94,
            BECOME_STATIC = 175, BECOME_DYNAMIC = 200, CHAT_MESSAGE = 29, ANIMAL_NAME = 36, GEMS = 138, QUEST_COUNTERS = 166, ARENA_REQUEST = 209,
            CREATE_ENTITY = 213, POSITION = 25, LEADERBOARD = 204, MINIMAP = 236; }
    public static final class ENTITY { private ENTITY() {}
        public static final int ANIMAL = 0, FOOD = 1, ABILITY = 2, TREE = 3, HILL = 4, ROCK = 5, HOLE = 6, PUDDLE = 7, MUD = 8, LAKE = 9, RIVER = 10, VOLCANO = 11, ISLAND = 12, BUSH = 13; }
    public static final int WORLD_WIDTH = 8500, WORLD_HEIGHT = 7500;   // union of the client's built-in biome rectangles

    /** [id] + schema body (or just [id] when the packet has no schema). */
    public static byte[] outer(int id, Map<String, Object> obj) {
        Schema s = OUTER.get(id); byte[] b = s != null ? Codec.encode(s, obj) : new byte[0];
        byte[] o = new byte[b.length + 1]; o[0] = (byte) id; System.arraycopy(b, 0, o, 1, b.length); return o;
    }
    public static byte[] outer(int id) { return outer(id, Map.of()); }
    public static byte[] updateBody(int id, Map<String, Object> obj) { return Codec.encode(UPDATE.get(id), obj); }
    public record ClientPacket(int id, Map<String, Object> body) {}
    public static ClientPacket decodeClient(byte[] buf) {
        int id = buf[0] & 0xff; Schema s = CLIENT_ENCODE.get(id); if (s == null) throw new IllegalArgumentException("unknown client opcode " + id);
        return new ClientPacket(id, Codec.decode(s, Arrays.copyOfRange(buf, 1, buf.length)));
    }
    public static int toWorld16(double v, double max) { return (int) Math.max(0, Math.min(65535, Math.floor(v / max * 65535 + 0.5))); }

    /** A tick's worth of updates: groups of same-id records. Wire: [63][u32 time] then repeat { u16 id, u16 count, count x { u8 len | 255,u16 len; payload } } */
    public static final class Batch {
        private final LinkedHashMap<Integer, List<byte[]>> groups = new LinkedHashMap<>();
        public Batch add(int id, byte[] payload) { groups.computeIfAbsent(id, k -> new ArrayList<>()).add(payload); return this; }
        public boolean isEmpty() { return groups.isEmpty(); }
        public byte[] encode(long timeMs) {
            BitWriter w = new BitWriter(); w.u8(S2C.UPDATE_BATCH); w.u32(timeMs & 0xffffffffL);
            for (var e : groups.entrySet()) {
                w.u16(e.getKey()); w.u16(e.getValue().size());
                for (byte[] p : e.getValue()) { if (p.length >= 255) { w.u8(255); w.u16(p.length); } else w.u8(p.length); for (byte b : p) w.u8(b); }
            }
            return w.bytes();
        }
    }
}
