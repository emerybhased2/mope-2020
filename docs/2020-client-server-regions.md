# Server regions inside the 2020 client.js

Extracted from `reference/2020-client-decoded/client.readable.js` (function `a0_0x292426`, line 3320). The client connects to `ws://<host>:80` (`wss://…:443` on https). Two debug lists (`SANDBOX`, `Mope Beta`) are dead branches behind constants that are `false`.

## New York, USA
- New York1 — `newyork1-do-gameserver.mope.io`
- New York2 — `newyork2-do-gameserver.mope.io`
- New York3 — `newyork3-do-gameserver.mope.io`
- New York4 — `newyork4-do-gameserver.mope.io`

## Toronto, Canada
- Toronto1 — `toronto1-do-gameserver.mope.io`

## San Franciso, USA
- SanFran1 — `sanfran1-do-gameserver.mope.io`
- SanFran2 — `sanfran2-do-gameserver.mope.io`
- SanFran3 — `sanfran3-do-gameserver.mope.io`

## Chicago, USA
- Chicago1 — `chicago1-vul-gameserver.mope.io`
- Chicago2 — `chicago2-vul-gameserver.mope.io`

## Miami, USA
- Miami1 — `miami1-vul-gameserver.mope.io`
- Miami2 — `miami2-vul-gameserver.mope.io`

## Los Angeles, USA
- Los Angeles1 — `losangeles1-vul-gameserver.mope.io`
- Los Angeles2 — `losangeles2-vul-gameserver.mope.io`

## Seattle, USA
- Seattle1 — `seattle1-vul-gameserver.mope.io`
- Seattle2 — `seattle2-vul-gameserver.mope.io`

## Dallas, USA
- Dallas1 — `dallas1-vul-gameserver.mope.io`
- Dallas2 — `dallas2-vul-gameserver.mope.io`

## Amsterdam, Netherlands
- Amsterdam1 — `amsterdam1-do-gameserver.mope.io`
- Amsterdam2 — `amsterdam2-do-gameserver.mope.io`
- Amsterdam3 — `amsterdam3-do-gameserver.mope.io`
- Amsterdam4 — `amsterdam4-do-gameserver.mope.io`

## Frankfurt, Germany
- Frankfurt1 — `frankfurt1-do-gameserver.mope.io`
- Frankfurt2 — `frankfurt2-do-gameserver.mope.io`
- Frankfurt3 — `frankfurt3-do-gameserver.mope.io`
- Frankfurt4 — `frankfurt4-do-gameserver.mope.io`

## London, UK
- London1 — `london1-do-gameserver.mope.io`
- London2 — `london2-do-gameserver.mope.io`

## Paris, France
- Paris1 — `paris1-vul-gameserver.mope.io`
- Paris2 — `paris2-vul-gameserver.mope.io`

## Russia
- Russia1 — `frankfurt5-do-gameserver.mope.io`
- Russia2 — `frankfurt6-do-gameserver.mope.io`

## Brazil
- Brazil1 — `brazil1-vul-gameserver.mope.io`
- Brazil2 — `brazil2-vul-gameserver.mope.io`

## Australia
- Sydney1 — `sydney1-vul-gameserver.mope.io`

## Asia
- Singapore — `singapore1-do-gameserver.mope.io`
- Turkey — `turkey1-vul-gameserver.mope.io`
- India — `india1-do-gameserver.mope.io`
- China — `china1-vul-gameserver.mope.io`
- Tokyo — `tokyo1-vul-gameserver.mope.io`
- Korea — `korea1-vul-gameserver.mope.io`

Total: 41 production servers in 16 regions. Note "Russia" maps to frankfurt5/6 and "Asia" groups Singapore, Turkey, India, China, Tokyo and Korea. Host suffixes: `-do-` = DigitalOcean, `-vul-` = Vultr.
