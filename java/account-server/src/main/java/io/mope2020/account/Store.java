package io.mope2020.account;

import com.fasterxml.jackson.databind.ObjectMapper;
import io.mope2020.account.Models.*;
import java.io.IOException;
import java.nio.file.*;
import java.util.*;

/** Persistent account store: one JSON file written atomically (tmp + rename). Thread-safe. */
public final class Store {
    private static final ObjectMapper JSON = new ObjectMapper();
    private Data data = new Data(); private final Path file;
    public Store(String file) { this.file = file == null ? null : Path.of(file); }
    public synchronized void load() throws IOException { if (file == null) return; try { data = JSON.readValue(Files.readAllBytes(file), Data.class); } catch (NoSuchFileException e) { } }
    private void persist() {
        if (file == null) return;
        try { Path dir = file.toAbsolutePath().getParent(); Files.createDirectories(dir); Path tmp = dir.resolve(file.getFileName() + "." + ProcessHandle.current().pid() + ".tmp");
            Files.write(tmp, JSON.writeValueAsBytes(data)); try { Files.setPosixFilePermissions(tmp, java.nio.file.attribute.PosixFilePermissions.fromString("rw-------")); } catch (UnsupportedOperationException ignored) { }
            Files.move(tmp, file, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE); } catch (IOException e) { throw new java.io.UncheckedIOException(e); }
    }
    public synchronized Account byId(String id) { return data.accounts.get(id); }
    public synchronized Account byKey(String key) { for (Account a : data.accounts.values()) if (a.usernameKey.equals(key)) return a; return null; }
    public synchronized int count() { return data.accounts.size(); }
    public synchronized void putAccount(Account a) { data.accounts.put(a.id, a); persist(); }
    public synchronized SessionRec session(String hash) { return data.sessions.get(hash); }
    public synchronized void putSession(SessionRec s) { data.sessions.put(s.tokenHash, s); persist(); }
    public synchronized void delSession(String hash) { data.sessions.remove(hash); persist(); }
    public synchronized int purgeExpired(long now) { int n = 0; for (Iterator<SessionRec> it = data.sessions.values().iterator(); it.hasNext();) if (it.next().expiresAt <= now) { it.remove(); n++; } if (n > 0) persist(); return n; }
    public synchronized void delSessionsFor(String accountId) { data.sessions.values().removeIf(s -> s.accountId.equals(accountId)); persist(); }
    public synchronized void deleteAccount(String id) { data.accounts.remove(id); persist(); }
    public synchronized List<Account> all() { return new ArrayList<>(data.accounts.values()); }
    /** claims a username key atomically: returns false when taken */
    public synchronized boolean putIfKeyFree(Account a) { if (byKey(a.usernameKey) != null) return false; putAccount(a); return true; }
}
