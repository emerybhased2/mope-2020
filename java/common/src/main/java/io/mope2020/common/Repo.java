package io.mope2020.common;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;

/** Finds the repo root (PROGRESS.md, or -Drepo.root / REPO_ROOT) and reads the shared JSON data files from it. */
public final class Repo {
    private Repo() {}
    public static final ObjectMapper JSON = new ObjectMapper();
    public static final Path ROOT = findRoot();
    private static Path findRoot() {
        String prop = System.getProperty("repo.root", System.getenv("REPO_ROOT"));
        Path d = prop != null ? Path.of(prop).toAbsolutePath().normalize() : Path.of("").toAbsolutePath();
        for (Path p = d; p != null; p = p.getParent()) if (Files.exists(p.resolve("PROGRESS.md"))) return p;
        throw new IllegalStateException("repo root (PROGRESS.md) not found from " + d);
    }
    public static JsonNode read(String relative) {
        try { return JSON.readTree(Files.readString(ROOT.resolve(relative))); } catch (IOException e) { throw new IllegalStateException(relative, e); }
    }
}
