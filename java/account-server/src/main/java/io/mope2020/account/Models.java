package io.mope2020.account;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.*;

/** Persisted shapes (same JSON as the Node store, so a data file is interchangeable). */
public final class Models {
    private Models() {}
    @JsonIgnoreProperties(ignoreUnknown = true) @JsonInclude(JsonInclude.Include.NON_NULL)
    public static final class Profile {
        public String nickname = ""; public long coins, bestXp, totalXp, kills, deaths, gamesPlayed; public long highestTier = 1; public String skin = "default"; public List<String> unlockedSkins = new ArrayList<>(List.of("default"));
        public Long gems; public List<String> inventory; public Map<String, String> loadout;
    }
    @JsonIgnoreProperties(ignoreUnknown = true)
    public static final class Banned { public String reason; public long at; public Banned() {} public Banned(String r, long a) { reason = r; at = a; } }
    @JsonIgnoreProperties(ignoreUnknown = true)
    public static final class Account {
        public String id, username, usernameKey, passwordHash; public long createdAt; public Long lastLoginAt; public int failedLogins; public long lockedUntil = 0; public Profile profile = new Profile();
        @JsonInclude(JsonInclude.Include.NON_NULL) public Banned banned;
    }
    @JsonIgnoreProperties(ignoreUnknown = true)
    public static final class SessionRec { public String tokenHash, accountId; public long createdAt, expiresAt; }
    @JsonIgnoreProperties(ignoreUnknown = true)
    public static final class Data { public int version = 1; public Map<String, Account> accounts = new LinkedHashMap<>(); public Map<String, SessionRec> sessions = new LinkedHashMap<>(); }

    /** fills the economy fields legacy accounts lack (TS emptyEconomy) */
    public static Profile economy(Account a) { Profile p = a.profile; if (p.gems == null) p.gems = 0L; if (p.inventory == null) p.inventory = new ArrayList<>(); if (p.loadout == null) p.loadout = new LinkedHashMap<>(); return p; }
}
