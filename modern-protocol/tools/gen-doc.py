"""Generates the packet tables of docs/MODERN-PROTOCOL.md from schemas.json (so docs cannot drift from the verified schemas)."""
import json, sys
d = json.load(open('modern-protocol/schemas.json'))
def f(x):
    k = x['k']; n = x.get('name') or '·'
    if k == 'uint': b = f"u{x['bits']}" + (f" ^0x{x['xor']:x}" if x['xor'] else "")
    elif k == 'when': b = f"if({x['flag']}) {f(x['of']).split(': ',1)[1]}"
    elif k in ('list', 'opt'): b = f"{k}<{f(x['of']).split(': ',1)[1]}>"
    elif k == 'struct': b = "{" + ", ".join(f(y) for y in x['fields']) + "}"
    else: b = k
    return f"{n}: {b}"
names = {
 'outer': {7:'serverMessage (chat/info toast)',25:'broadcast banner',33:'observe-target info (admin spectate)',35:'death report',40:'spawned (own entity id)',41:'spawn choices',48:'death-report result',112:'lobby state (log)',114:'ban notice',129:'hello / protocol version',184:'ping (client answers with 148)',201:'resume grant',221:'admin player list'},
 'update': {20:'resource bar',21:'xp + rank',24:'coins',29:'chat message',36:'animal name change',53:'oxygen',68:'(unused by client)',94:'destroy entity',125:'ability usable flag',138:'gems',148:'cooldown',163:'toast/server message',166:'quest counters (JSON)',175:'become static',200:'become dynamic',209:'1v1 request',214:'camera',235:'apexes'},
 'clientEncode': {0:'admin: minutes',15:'observe flag',30:'SPAWN (slot, optional skin/name colour)',34:'admin: duration',50:'report death',60:'1v1 answer',61:'admin message',74:'camera mode',77:'admin: mode/id',78:'admin: text',88:'attack/target id',98:'JOIN (name)',99:'account id',114:'POINTER',116:'VIEWPORT size',138:'(client)',148:'ping reply',218:'(optional floats)',230:'flag'},
}
out = []
for t, title in (('outer', 'Server -> client packets (`[opcode][body]`)'), ('update', 'Update records (inside a `63` batch; id is in the group header, body has no opcode)'), ('clientEncode', 'Client -> server packets (`[opcode][body]`)')):
    out.append(f"### {title}\n\n| id | meaning | fields (wire order) |\n|---|---|---|")
    for id, s in d['tables'][t].items():
        out.append(f"| {id} | {names[t].get(int(id), '?')} | " + (", ".join(f(x) for x in s['fields']) or "—") + " |")
    out.append("")
open('docs/MODERN-PROTOCOL.tables.md', 'w').write("\n".join(out))
