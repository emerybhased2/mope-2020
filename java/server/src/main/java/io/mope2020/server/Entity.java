package io.mope2020.server;

import io.mope2020.gameplay.Rules;

/** A player, spectator or sandbox bot (port of the Entity interface in game.ts). */
public final class Entity {
    /** Black Dragon APEX KILLS wheel: kills per wheel animal id (reset on respawn) */
    public java.util.Map<Integer, Integer> apex;
    /** dragon fire state */ public long burnUntil, fireReadyTick; public int burnOwner = -1; public boolean firing; public double fireEnergy = -1;
    public int id; public String name; public Rules.Player prog;
    public double x, y, tx, ty, angle;
    public boolean alive, spectating, god, frozen;
    public int kills, deathReason; public long invulnUntilTick, upgradeQueuedTick = -1; public double keptXp;
    /** display percentage; the original damage model is unknown, nothing lowers it in normal play */
    public double hp = 100;
    public Abilities.State[] ab; public String abAnimal;
    /** equipped shop skin item id for the current animal (account-linked players only) */
    public String skin;
    /** Dec-2020 rare form of the current animal */
    public String form, formAnimal;
    public int bonusCoins;
    public Game.BotBehavior bot;
}
