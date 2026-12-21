// Unflatten javascript-obfuscator "control flow flattening" dispatch loops:
//   var o = "5|2|0".split("|"), i = 0; while (true) { switch (o[i++]) { case "0": ...; continue; ... } break; }
const fs=require('fs'),parser=require('@babel/parser'),traverse=require('@babel/traverse').default,gen=require('@babel/generator').default,t=require('@babel/types');
const ast=parser.parse(fs.readFileSync(process.argv[2],'utf8'),{sourceType:'script',errorRecovery:true}); let n=0,skipped=0;
function order(decl){ // returns {name, idx, list} for `var o = "a|b".split("|")`
  const d=decl.declarations.find(x=>t.isCallExpression(x.init)&&t.isMemberExpression(x.init.callee)&&t.isStringLiteral(x.init.callee.object)&&(x.init.callee.property.name==='split'||x.init.callee.property.value==='split')); if(!d) return null;
  return {name:d.id.name,list:d.init.callee.object.value.split('|'),decl:d}; }
const hasCont=(stmts)=>{ let f=false; (function w(x){ if(!x||typeof x!=='object') return; if(Array.isArray(x)) return x.forEach(w); if(t.isContinueStatement(x)) f=true; if(t.isFunction(x)||t.isLoop(x)) return; for(const k in x) if(k!=='loc') w(x[k]); })(stmts); return f; };
function tryBlock(stmts){ // find [decl split][decl idx][while] triple in a statement list
  for(let i=0;i<stmts.length;i++){ const s=stmts[i]; if(!t.isVariableDeclaration(s)) continue; const o=order(s); if(!o) continue;
    // while is the next statement that is a WhileStatement (index var may be declared in same decl or the next)
    let j=i+1; while(j<stmts.length&&!t.isWhileStatement(stmts[j])&&j<i+3) j++; const w=stmts[j]; if(!w||!t.isWhileStatement(w)) continue;
    const body=w.body.body; const sw=body.find(x=>t.isSwitchStatement(x)); if(!sw) continue;
    const d=sw.discriminant; if(!(t.isMemberExpression(d)&&t.isIdentifier(d.object,{name:o.name}))) continue;
    const cases=new Map(); let bad=false; for(const c of sw.cases){ if(!t.isStringLiteral(c.test)){bad=true;break;} let b=c.consequent.slice(); const last=b[b.length-1]; if(t.isContinueStatement(last)) b.pop(); else if(!(t.isBreakStatement(last)||t.isReturnStatement(last)||t.isThrowStatement(last))&&false){ } if(hasCont(b)) {bad=true;break;} cases.set(c.test.value,b); }
    if(bad||!o.list.every(k=>cases.has(k))){ skipped++; continue; }
    // remove the index var decl too (declared in same decl or in stmts between)
    const flat=[]; for(const k of o.list){ let b=cases.get(k); // a trailing `break` inside a case would have ended the loop => treat as end
      flat.push(...b); }
    const keep=[]; if(s.declarations.length>1) keep.push(t.variableDeclaration(s.kind,s.declarations.filter(x=>x!==o.decl&&!(t.isIdentifier(x.id)&&x.init&&t.isNumericLiteral(x.init,{value:0}))))); 
    for(let m=i+1;m<j;m++){ const x=stmts[m]; if(t.isVariableDeclaration(x)&&x.declarations.every(dd=>t.isNumericLiteral(dd.init,{value:0}))) continue; keep.push(x); }
    const cleaned=keep.filter(x=>!(t.isVariableDeclaration(x)&&x.declarations.length===0));
    stmts.splice(i,j-i+1,...cleaned,...flat); n++; return true; }
  return false; }
for(let pass=0;pass<12;pass++){ const before=n;
  traverse(ast,{BlockStatement(p){ while(tryBlock(p.node.body)); }, Program(p){ while(tryBlock(p.node.body)); }, SwitchCase(p){ while(tryBlock(p.node.consequent)); }});
  if(n===before) break; }
fs.writeFileSync(process.argv[3],gen(ast,{jsescOption:{minimal:true}}).code); console.error({unflattened:n,skipped});
