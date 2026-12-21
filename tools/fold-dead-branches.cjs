const fs=require('fs'),parser=require('@babel/parser'),traverse=require('@babel/traverse').default,gen=require('@babel/generator').default,t=require('@babel/types');
const ast=parser.parse(fs.readFileSync(process.argv[2],'utf8'),{sourceType:'script',errorRecovery:true});
let folded=0,consts=0;
const strCmp=n=>{ if(!t.isBinaryExpression(n)||!t.isStringLiteral(n.left)||!t.isStringLiteral(n.right)) return null; switch(n.operator){case '===':case '==':return n.left.value===n.right.value;case '!==':case '!=':return n.left.value!==n.right.value;} return null; };
for(let pass=0;pass<6;pass++){ const before=folded;
traverse(ast,{
  IfStatement:{exit(path){ const r=strCmp(path.node.test); if(r===null) return; const pick=r?path.node.consequent:path.node.alternate; if(!pick){path.remove();folded++;return;} if(t.isBlockStatement(pick)&&path.parentPath.isBlockStatement()||t.isBlockStatement(pick)&&path.parentPath.isProgram()) path.replaceWithMultiple(pick.body); else path.replaceWith(pick); folded++; }},
  ConditionalExpression:{exit(path){ const r=strCmp(path.node.test); if(r===null) return; path.replaceWith(r?path.node.consequent:path.node.alternate); folded++; }},
});
if(folded===before) break; }
// numeric constants used as case labels / compared values: inline never-reassigned `var x = <number>`
traverse(ast,{SwitchCase(path){ const tst=path.node.test; if(!t.isIdentifier(tst)) return; const b=path.scope.getBinding(tst.name); if(!b||!b.constant||!t.isVariableDeclarator(b.path.node)||!t.isNumericLiteral(b.path.node.init)) return; path.node.test=t.addComment(t.numericLiteral(b.path.node.init.value),'trailing',' '+tst.name+' ',false); consts++; }});
fs.writeFileSync(process.argv[3],gen(ast,{jsescOption:{minimal:true}}).code); console.error({folded,consts});
