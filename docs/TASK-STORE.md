# Live mope.io skins, deals and currencies on the 2020 page (delta #38)

**Scope note.** This is a *modern (2026)* feature set integrated into the 2020 reconstruction at the owner's request. The original `index.html` stays untouched in `original/`; everything is added by the build (`client/build.py`: patches H4/C9/C10, `client/src/store-ui.js`, `client/store-art/`).

## Data (public, unauthenticated GET only)
`asset-fetcher/fetch_live_store.py` → `reference/modern-live-store/` (raw JSON + 368 images, MANIFEST with sha256). Endpoints used: `https://api.mope.io/store`, `/currency-bundles` (200 without credentials). Auth-only endpoints (`/inventory/catalog` → 401) were not touched. `shared/tools/build_store_data.py` → `shared/data/store.json` and `client/store-art/` (356 skin cards `items/<id>/<animal>.ui.webp`, 12 pack images, 2 currency icons). Snapshot date is in the file. **The skin artwork is mope.io's copyrighted material; it is deployed publicly at the owner's explicit instruction.**

| What | Count |
|---|---|
| Skins | 356 (COMMON 164 / UNCOMMON 96 / RARE 59 / EPIC 26 / LEGENDARY 7 / MYTHIC 4), 336 in MopeCoins, 20 in Gems |
| Deals (bundles) | 3 (classic, gold-trim, gold) with live list/bundle prices; price scales down for items you already own |
| Daily shelf | 6 skins |
| Currency packs | 12 (6 MopeCoins, 6 Gems), real-money prices shown, **not purchasable** |
| In-game renderable | 269 skins whose animal exists in our 2020 roster (aliases e.g. crocodile→Croc); the rest can be owned/equipped but are not drawn |

## Reconstructed (not from any source)
* Economy rules: wallets (`profile.coins` = MopeCoins, `profile.gems`), inventory, loadout (one skin per animal), validated server-side in `account-server/src/shop.ts`; atomic purchases; no real payments (`/api/store/packs/purchase` → 501).
* Daily rotation: deterministic by UTC day over all purchasable skins (the live pool is private). Earn rule: `min(5000, xp/50 + 5·kills)` coins per finished life. Gems have no in-game source; grant via dashboard (accounts tab: gems / grant skin) or `/admin/accounts/:id/wallet|grant`.
* Protocol: s2c opcode 26 `[26][u32 entityId][string itemId]` tells clients which skin a visible player wears for their *current* animal (cleared on evolve to an animal without a skin). Client patches C9 (parse) and C10 (draw; the modern sprite faces +y like the 2018 tail convention, so no rotation).

## Security
Item ids are `[a-z0-9_]{1,64}` end to end (they become file names); UI is built with `textContent`/attributes only; purchases/equips require a bearer session; admin endpoints need the admin secret.

## Tests
`account-server/test/shop.test.ts` (5), `server/test/skins.test.ts` (2), `tests/client-store.mjs` (real Chromium: wallet, daily, deals, packs disabled, buy + equip through the UI, skin requested in-game).
