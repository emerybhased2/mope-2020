const fs=require('fs'),parser=require('@babel/parser'),traverse=require('@babel/traverse').default,gen=require('@babel/generator').default,t=require('@babel/types');
const ast=parser.parse(fs.readFileSync(process.argv[2],'utf8'),{sourceType:'script',errorRecovery:true});
const keyOf=p=>t.isIdentifier(p.key)&&!p.computed?p.key.name:t.isStringLiteral(p.key)?p.key.value:null;
const memberKey=m=>m.computed?(t.isStringLiteral(m.property)?m.property.value:null):(t.isIdentifier(m.property)?m.property.name:null);
function simpleFn(f){ if(!t.isFunctionExpression(f)||f.body.body.length!==1||!t.isReturnStatement(f.body.body[0])||!f.body.body[0].argument||!f.params.every(p=>t.isIdentifier(p))) return null; return {params:f.params.map(p=>p.name),expr:f.body.body[0].argument}; }
const proxies=new Map(); // binding -> Map(key->{lit|fn})
traverse(ast,{VariableDeclarator(path){
  const id=path.node.id,init=path.node.init; if(!t.isIdentifier(id)||!t.isObjectExpression(init)||!init.properties.length) return;
  const b=path.scope.getBinding(id.name); if(!b||!b.constant) return; const map=new Map();
  for(const p of init.properties){ if(!t.isObjectProperty(p)) return; const k=keyOf(p); if(k===null) return;
    if(t.isStringLiteral(p.value)||t.isNumericLiteral(p.value)||t.isBooleanLiteral(p.value)) map.set(k,{lit:p.value}); else { const s=simpleFn(p.value); if(!s) return; map.set(k,{fn:s}); } }
  for(const r of b.referencePaths){ const m=r.parent; if(!(t.isMemberExpression(m)&&m.object===r.node)) return; const k=memberKey(m); if(k===null||!map.has(k)) return; if(r.parentPath.parentPath.isAssignmentExpression({left:m})||r.parentPath.parentPath.isUpdateExpression()) return; }
  proxies.set(b,map); }});
let lit=0,fn=0;
const subst=(n,env)=>{ if(t.isIdentifier(n)&&env[n.name]) return t.cloneNode(env[n.name],true); if(Array.isArray(n)) return n.map(x=>subst(x,env)); if(n&&typeof n==='object'&&n.type){ const o={...n}; for(const k of Object.keys(n)){ if(k==='loc'||k==='start'||k==='end') continue; if(t.isMemberExpression(n)&&k==='property'&&!n.computed) continue; if(t.isObjectProperty(n)&&k==='key'&&!n.computed) continue; o[k]=subst(n[k],env);} return o;} return n; };
const lookup=(path,m)=>{ if(!t.isMemberExpression(m)||!t.isIdentifier(m.object)) return null; const b=path.scope.getBinding(m.object.name); if(!b||!proxies.has(b)) return null; const k=memberKey(m); return k===null?null:proxies.get(b).get(k)||null; };
traverse(ast,{
  CallExpression:{exit(path){ const e=lookup(path,path.node.callee); if(!e||!e.fn) return; const env={}; e.fn.params.forEach((p,i)=>env[p]=path.node.arguments[i]||t.identifier('undefined')); path.replaceWith(subst(e.fn.expr,env)); fn++; }},
  MemberExpression:{exit(path){ if(path.parentPath.isCallExpression({callee:path.node})) return; const e=lookup(path,path.node); if(e&&e.lit){ path.replaceWith(t.cloneNode(e.lit)); lit++; } }},
});
traverse(ast,{VariableDeclarator(path){ if(!t.isIdentifier(path.node.id)) return; const b=path.scope.getBinding(path.node.id.name); if(b&&proxies.has(b)) path.remove(); }});
fs.writeFileSync(process.argv[3],gen(ast,{jsescOption:{minimal:true}}).code); console.error({proxies:proxies.size,lit,fn});
