package io.mope2020.modern;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.ArrayList;
import java.util.List;

/** A schema field (port of the Field union in modern-protocol/src/codec.ts). */
public record Field(String name, Kind kind, int bits, long xor, String flag, Field of, List<Field> fields) {
    public enum Kind { UINT, BOOL, STRING, F32, LIST, OPT, WHEN, STRUCT }

    public static Field parse(JsonNode n) {
        String name = n.hasNonNull("name") ? n.get("name").asText() : null;
        return switch (n.get("k").asText()) {
            case "uint" -> new Field(name, Kind.UINT, n.get("bits").asInt(), n.get("xor").asLong(), null, null, null);
            case "bool" -> new Field(name, Kind.BOOL, 0, 0, null, null, null);
            case "string" -> new Field(name, Kind.STRING, 0, 0, null, null, null);
            case "f32" -> new Field(name, Kind.F32, 0, 0, null, null, null);
            case "list" -> new Field(name, Kind.LIST, 0, 0, null, parse(n.get("of")), null);
            case "opt" -> new Field(name, Kind.OPT, 0, 0, null, parse(n.get("of")), null);
            case "when" -> new Field(name, Kind.WHEN, 0, 0, n.get("flag").asText(), parse(n.get("of")), null);
            case "struct" -> { List<Field> fs = new ArrayList<>(); for (JsonNode f : n.get("fields")) fs.add(parse(f)); yield new Field(name, Kind.STRUCT, 0, 0, null, null, fs); }
            default -> throw new IllegalArgumentException(n.get("k").asText());
        };
    }
}
