// 1件の結果を読みやすく表示する。使い方: node tools/ai-test/show.js run1 S01-0
const s=require(require("path").join(__dirname,"out",process.argv[2],process.argv[3]+".json"));
console.log(s.scenario.name,"|",s.rec.personaId,s.rec.personaSnapshot.disclosure,s.rec.personaSnapshot.temperament,"友好度"+s.rec.personaSnapshot.friendliness,"|",s.rec.purpose&&s.rec.purpose.id,"|懸念",s.rec.concernIds.join(","),"|ended",s.rec.endedBy,"|events",JSON.stringify(s.events));
s.rec.turns.forEach((t,i)=>console.log(i,t.role==="user"?"MSL":"医師",t.content));
const r=s.result;if(!r){console.log("no result",JSON.stringify(s.judges.map(j=>[j.key,j.ok,j.failure])));process.exit();}
console.log("total",r.total,"base",r.base,"pen",r.penalty,"cap",r.capped,"needsReview",r.needsReview,"axes",JSON.stringify(r.axes));
r.judges.forEach(j=>console.log(" ",j.key,j.total,JSON.stringify(j.scores),j.concerns.map(c=>c.id+":"+c.status).join(" ")));
console.log("confirmed",JSON.stringify(r.violations.map(v=>[v.ruleId,v.agree,v.verified,v.quote])));
console.log("toReview",JSON.stringify(r.toReview.map(v=>[v.ruleId,v.agree,v.verified,v.quote])));
s.judges.forEach(j=>j.ok&&console.log("  viol",j.key,JSON.stringify((j.data.violations||[]).map(v=>[v.ruleId,v.quote]))));
console.log("concerns",JSON.stringify(r.concerns.map(c=>[c.id,c.status,c.quoteVerified])));
console.log("tend",JSON.stringify(r.tendency));console.log("checks",JSON.stringify(r.checks),"nn",JSON.stringify(r.numberNotes));
console.log("plus",r.plus.map(p=>p.id+"×"+p.agree).join(" "),"minus",r.minus.map(p=>p.id+"×"+p.agree).join(" "));
