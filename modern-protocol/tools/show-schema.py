import json,sys
d=json.load(open(sys.argv[1] if len(sys.argv)>1 else 'schemas.json'))
def f(x):
    k=x['k']; n=x.get('name','?')
    if k=='uint': b=f"u{x['bits']}^{x['xor']}"
    elif k=='when': b=f"when({x['flag']})<{f(x['of'])}>"
    elif k in('list','opt'): b=f"{k}<{f(x['of'])}>"
    elif k=='struct': b="{"+",".join(f(y) for y in x['fields'])+"}"
    else: b=k
    return f"{n}:{b}"
for t in ('outer','update'):
    for id,s in d['tables'][t].items(): print(t,id,len(s['names']),len(s['fields']),' '.join(f(x) for x in s['fields']))
