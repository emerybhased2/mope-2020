package io.mope2020.modern;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.ArrayList;
import java.util.List;

public record Schema(List<Field> fields) {
    public static Schema parse(JsonNode n) { List<Field> fs = new ArrayList<>(); for (JsonNode f : n.get("fields")) fs.add(Field.parse(f)); return new Schema(fs); }
}
