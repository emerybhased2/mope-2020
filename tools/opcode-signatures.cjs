const fs=require('fs'),parser=require('@babel/parser'),t=require('@babel/types');
const [,, file, handler, reader]=process.argv; const ast=parser.parse(fs.readFileSync(file,'utf8'),{sourceType:'script',errorRecovery:true});
const fns=new Map(); (function collect(n){ if(!n||typeof n!=='object') return; if(Array.isArray(n)) return n.forEach(collect); if(t.isFunctionDeclaration(n)&&n.id) fns.set(n.id.name,n); for(const k in n) if(k!=='loc'&&n[k]&&typeof n[k]==='object') collect(n[k]); })(ast.program);
const READ=/^read(\w+)$/;
function sig(node,readers,depth,seen){ const out=[];
  const walk=(n)=>{ if(!n||typeof n!=='object') return; if(Array.isArray(n)) return n.forEach(walk);
    if(t.isCallExpression(n)&&t.isMemberExpression(n.callee)&&t.isIdentifier(n.callee.object)&&readers.has(n.callee.object.name)){ const pn=t.isIdentifier(n.callee.property)?n.callee.property.name:(n.callee.property.value||''); const m=READ.exec(pn); if(m){ out.push(m[1].replace('UInt','u').replace('Int','i').replace('String','str').replace('Float','f')); n.arguments.forEach(walk); return; } }
    if(t.isCallExpression(n)&&t.isIdentifier(n.callee)&&fns.has(n.callee.name)){ const idx=n.arguments.findIndex(a=>t.isIdentifier(a)&&readers.has(a.name)); if(idx>=0&&depth<4&&!seen.has(n.callee.name)){ const f=fns.get(n.callee.name), p=f.params[idx]; if(p&&t.isIdentifier(p)){ const s2=new Set(seen); s2.add(n.callee.name); const inner=sig(f.body,new Set([p.name]),depth+1,s2); out.push(n.callee.name+'('+inner+')'); n.arguments.forEach(walk); return; } } }
    if(t.isForStatement(n)||t.isWhileStatement(n)||t.isDoWhileStatement(n)||t.isForInStatement(n)){ const inner=sig(n,readers,depth,seen,true); if(inner) out.push('LOOP{'+inner+'}'); return; }
    if(t.isIfStatement(n)){ const a=sig(n.test,readers,depth,seen), b=sig(n.consequent,readers,depth,seen), c=n.alternate?sig(n.alternate,readers,depth,seen):''; if(a) out.push(a); if(b||c) out.push('IF{'+b+(c?' | '+c:'')+'}'); return; }
    if(t.isSwitchStatement(n)){ const d=sig(n.discriminant,readers,depth,seen); if(d) out.push(d); const cs=n.cases.map(c=>{ const s=sig(c.consequent,readers,depth,seen); return s?(c.test?(t.isNumericLiteral(c.test)?c.test.value:'?'):'default')+':'+s:null; }).filter(Boolean); if(cs.length) out.push('SW{'+cs.join(' ; ')+'}'); return; }
    if(t.isFunctionExpression(n)||t.isArrowFunctionExpression(n)||t.isFunctionDeclaration(n)) return;
    for(const k in n){ if(k==='loc'||k==='start'||k==='end'||k==='leadingComments'||k==='trailingComments') continue; walk(n[k]); } };
  // loops: when called with loop node, walk its children (not itself)
  if(arguments[4]){ for(const k of ['init','test','update','body','left','right']) walk(node[k]); } else walk(node); return out.join(' '); }
const h=fns.get(handler); const top=h.body.body.find(s=>t.isSwitchStatement(s)); 
const res={}; for(const c of top.cases){ const key=c.test?(t.isNumericLiteral(c.test)?c.test.value:(c.test.name||'?')):'default'; const s=sig(c.consequent,new Set([reader]),0,new Set()); res[key]=(res[key]?res[key]+' || ':'')+s; }
console.log(JSON.stringify(res,null,1));
