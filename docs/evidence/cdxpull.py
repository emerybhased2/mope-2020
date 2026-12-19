import json,sys,urllib.request,collections
base="https://arquivo.pt/wayback/cdx?url=mope.io/*&from=2020&to=2021&output=json&limit=5000"
rows=[json.loads(l) for l in urllib.request.urlopen(base,timeout=120).read().decode().splitlines() if l.strip()]
json.dump(rows,open('cdx_2020_full.json','w'))
print(len(rows))
d=collections.defaultdict(list)
for r in rows:
    if r['status']=='200': d[r['url']].append(r['timestamp'])
for u,t in sorted(d.items()):
    if 'robots' in u or u in('https://mope.io/',): continue
    print(len(t),min(t),max(t),u)
