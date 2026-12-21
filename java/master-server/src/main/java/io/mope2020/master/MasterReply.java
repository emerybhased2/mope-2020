package io.mope2020.master;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.*;

/** 2018 client master protocol (big-endian) + the reconstructed hostname extension (packet 101). Port of binary.ts. */
public final class MasterReply {
    private MasterReply() {}
    private static int count(Registry.GameServer s) { return s.status == Registry.Status.offline ? Registry.UNKNOWN_COUNT : Math.min(s.players, 59999); }
    private static void u16(ByteArrayOutputStream o, int v) { o.write(v >> 8 & 255); o.write(v & 255); }
    public static List<byte[]> encode(Registry r) {
        List<Registry.GameServer> list = r.list(), withIp = list.stream().filter(s -> s.ipv4 != null).toList();
        ByteArrayOutputStream a = new ByteArrayOutputStream(); a.write(100); long tot = r.totalPlayers(); for (int i = 3; i >= 0; i--) a.write((int) (tot >> (8 * i) & 255)); u16(a, withIp.size());
        for (var s : withIp) { for (String p : s.ipv4.split("\\.")) a.write(Integer.parseInt(p)); u16(a, count(s)); }
        List<byte[]> out = new ArrayList<>(); out.add(a.toByteArray());
        List<Registry.GameServer> named = list.stream().filter(s -> !Registry.isIPv4(s.host)).toList();
        if (!named.isEmpty()) {
            ByteArrayOutputStream p = new ByteArrayOutputStream(); p.write(101); u16(p, named.size());
            for (var s : named) { byte[] h = s.host.getBytes(StandardCharsets.US_ASCII); p.write(h.length); p.write(h, 0, h.length); u16(p, count(s)); }
            out.add(p.toByteArray());
        }
        return out;
    }
}
