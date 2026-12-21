package io.mope2020.server;

/** Wire format of the 2018 baseline client (big-endian). Port of server/src/protocol.ts. */
public final class Protocol {
    private Protocol() {}
    public static final int VERSION = 209;
    public static final int C2S_SPAWN = 2, C2S_MOVE = 5, C2S_CHAT = 19, C2S_ABILITY2 = 20, C2S_ABILITY1 = 21, C2S_AUTH = 250, C2S_PING = 255, S2C_INFO = 1, S2C_SPAWN = 2, S2C_PING = 255;

    public record SpawnRequest(int flag, String name, int screenW, int screenH) {}
    /** c2s opcode 2: u8 op, string name, u16 w, u16 h, u8 flag (1 = join as spectator/idle, 0 = play). */
    public static SpawnRequest decodeSpawn(byte[] msg) {
        Reader r = new Reader(msg); r.u8(); String name = r.string(40); int w = r.u16(), h = r.u16(); int flag = r.left() > 0 ? r.u8() : 0;
        return new SpawnRequest(flag, name, w, h);
    }
    public record Move(int x, int y, int zoom) {}
    public static Move decodeMove(byte[] msg) { Reader r = new Reader(msg); r.u8(); return new Move(r.i16(), r.i16(), r.i16()); }

    public static byte[] encodeInfo(int players) { return new Writer().u8(S2C_INFO).u16(players).u16(VERSION).done(); }
    public record SpawnResult(boolean ok, boolean spectating, int mapW, int mapH, int gameMode, double camX, double camY, double zoom, byte[] mapBlock) {}
    /** s2c opcode 2: u8 status, u8 (2=spectating else 1), u16 mapW, u16 mapH, u8 mode, u16 camX*4, u16 camY*4, u16 zoom*1000, [map block when playing]. */
    public static byte[] encodeSpawnResult(SpawnResult s) {
        Writer w = new Writer().u8(S2C_SPAWN).u8(s.ok() ? 1 : 0);
        if (!s.ok()) return w.done();
        w.u8(s.spectating() ? 2 : 1).u16(s.mapW()).u16(s.mapH()).u8(s.gameMode()).u16(s.camX() * 4).u16(s.camY() * 4).u16(s.zoom() * 1000);
        if (!s.spectating() && s.mapBlock() != null) w.bytes(s.mapBlock());
        return w.done();
    }
}
