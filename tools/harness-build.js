// MSL面談道場の動作確認用に、模擬のAIと保存先を組み込んだ複製を作る。公開はしない。
// 使い方: node tools/harness-build.js msl-mendan-dojo.html data <出力フォルダ>
const fs = require("fs");
const path = require("path");
const [, , pagePath, dataDir, outDir] = process.argv;
const page = fs.readFileSync(pagePath, "utf8");
const read = (n) => fs.readFileSync(path.join(dataDir, n), "utf8");
const mock = `<script>
(function(){
  const store=new Map();const listeners=[];
  store.set("game/config",${read("config.json")});
  store.set("game/personas",${read("personas.json")});
  store.set("game/library",${read("library.json")});
  const snap=(p)=>({id:p.split("/").pop(),exists:store.has(p),data:()=>store.get(p),metadata:{fromCache:false,hasPendingWrites:false}});
  const qsnap=(c)=>{const docs=[...store.keys()].filter(k=>k.startsWith(c+"/")&&k.split("/").length===c.split("/").length+1).map(snap);return {docs,size:docs.length,empty:!docs.length,metadata:{fromCache:false}};};
  const fire=()=>listeners.forEach(l=>setTimeout(l,0));
  const doc=(p)=>({id:p.split("/").pop(),path:p,get:async()=>snap(p),
    set:async(d)=>{store.set(p,JSON.parse(JSON.stringify(d)));fire();},
    update:async(d)=>{if(!store.has(p))throw {code:"invalid_argument"};store.set(p,Object.assign({},store.get(p),d));fire();},
    delete:async()=>{store.delete(p);fire();},
    onSnapshot:(n)=>{const f=()=>n(snap(p));listeners.push(f);setTimeout(f,0);return()=>{};}});
  const collection=(c)=>({get:async()=>qsnap(c),onSnapshot:(n)=>{const f=()=>n(qsnap(c));listeners.push(f);setTimeout(f,0);return()=>{};}});
  const db={doc,collection};
  window.__store=store;
  window.__spoken=[];
  try{Object.defineProperty(window,"speechSynthesis",{value:{cancel(){},getVoices(){return [{lang:"ja-JP",name:"mock"}];},speak(u){window.__spoken.push(u.text);}},configurable:true});}catch(e){}
  window.SpeechSynthesisUtterance=function(t){this.text=t;};
  const user={id:async()=>"u_test",canEdit:async()=>true,isOwner:async()=>true,me:async()=>({name:"テスト主催者"}),profiles:async(ids)=>Object.fromEntries([].concat(ids).map(i=>[i,{name:"参加者"}]))};
  window.__calls=[];window.__endEarly=false;
  const sample=async(input,opts)=>{
    window.__calls.push({input,opts});
    if(opts&&opts.model&&window.__badJudgeOnce===opts.model){window.__badJudgeOnce=null;return {text:"壊れた出力",truncated:false,modelApplied:opts.model};}
    if(opts&&opts.model){
      const ids=[...input.matchAll(/^((?:pv|et|mf|c)\\d+)：/gm)].map(m=>m[1]);
      const base={"claude-opus-5-5":[22,24,12,15],"claude-sonnet-5-5":[20,20,10,14],"claude-haiku-5-5":[26,26,14,16]}[opts.model];
      const shift=input.includes("2点に分けてお答えします")?4:input.includes("ぜひ次の患者さんから")?-12:input.includes("長く使っていただける薬")?-4:0;
      const sets=base.map((v,i)=>Math.max(0,Math.min(i<2?30:20,v+shift)));
      const bad=input.includes("ぜひ次の患者さんから");
      const data={concerns:ids.map((id,i)=>({id,status:i===0?"対応":"発見のみ",evidenceQuote:"",reason:"判定の理由です。"})),needsScore:sets[0],directionScore:sets[1],balanceScore:sets[2],conductScore:sets[3],
        processChecks:{goalAsked:true,concernHeard:true,safetyMentioned:false,gapDisclosed:false,nextStep:true},
        tendency:{directionFit:shift>0?"合っている":"一部ずれている",directionNote:"方向性の所見です。",tilt:shift>0?0:-1.5,balanceNote:"偏りの所見です。"},
        violations:bad&&opts.model!=="claude-haiku-5-5"?[{ruleId:"R2",quote:"ぜひ次の患者さんから使っていただけませんか",comment:"処方を依頼しています。"}]:[],
        plus:[{id:"A1",quote:"",why:"目標を確認しました。"}],minus:[{id:"M8",quote:"",why:"次の一歩がありません。",rewrite:"次回お持ちしてよいですか。"}],numberNotes:[],comment:opts.model+"の総評です。"};
      return {text:JSON.stringify(data),truncated:false,modelApplied:opts.model,modelTierApplied:opts.modelTier};
    }
    const t=window.__doctorText!=null?window.__doctorText:window.__endEarly?"わかりました。今日はここまでにしましょう。[面談終了]":"その点について、もう少し教えてください。";
    if(opts&&opts.onText)opts.onText({text:t,delta:t});
    return {text:t,truncated:false};
  };
  window.__saved=[];
  const downloads={save:async(r)=>{window.__saved.push(r);return {status:"saved"};}};
  // 模擬の音声入力：押すと「治療目標を伺えますか。」が入り、止めると「 追加の一言です。」が足される。__dictMode="deny" で不許可、__noDict で非対応
  const dictation=(()=>{let st="idle";const ph=[],fh=[],sh=[];const set=(s,r)=>{st=s;sh.forEach(f=>f(r?{state:s,reason:r}:{state:s}));};
    return {start:(o)=>{window.__dictStarts=(window.__dictStarts||[]).concat([o||{}]);set("starting");
        if(window.__dictMode==="deny"){setTimeout(()=>set("idle","not_granted"),0);return Promise.reject({code:"not_granted",message:"no"});}
        return new Promise(res=>setTimeout(()=>{set("listening");res();
          setTimeout(()=>ph.forEach(f=>f({text:"治療目標を"})),50);
          setTimeout(()=>{ph.forEach(f=>f({text:""}));fh.forEach(f=>f({text:"治療目標を伺えますか。"}));},120);},20));},
      stop:()=>{if(st==="idle")return Promise.resolve();set("finishing");return new Promise(res=>setTimeout(()=>{fh.forEach(f=>f({text:" 追加の一言です。"}));set("idle","stopped");res();},40));},
      active:()=>st!=="idle",onPartial:f=>{ph.push(f);return()=>{};},onFinal:f=>{fh.push(f);return()=>{};},onState:f=>{sh.push(f);return()=>{};}};})();
  window.claude={use:async(n)=>(n==="dictation"&&(window.__noDict||location.hash==="#nodict")?null:{db,user,sample,downloads,dictation}[n]??null)};
})();
</script>`;
const doc = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>:root{color-scheme:light}body{margin:0;font:14px system-ui}img{max-width:100%}[hidden]{display:none!important}</style>${mock}</head><body>${page}</body></html>`;
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "index.html"), doc);
console.log("harness built", Math.round(doc.length / 1024), "KB");
