// MSL面談道場のAIテスト。公開ページと同じプロンプトと採点処理を、このPCのClaude Code経由で実際のモデルに通す。
// 使い方: node tools/ai-test/run.js --scenarios S01,S02 --repeat 1 --rep-start 0 --concurrency 4 --out run1
//        採点だけやり直す: node tools/ai-test/run.js --rejudge-from run1 --out run1r
// 結果は tools/ai-test/out/<out>/ に保存する。
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { spawn } = require("child_process");

const HERE = __dirname;
const ROOT = path.resolve(HERE, "..", "..");
const BIN = process.env.CLAUDE_BIN || path.join(process.env.HOME, "Library/Application Support/Claude/claude-code/2.1.317/91184d3d9ba3/claude.app/Contents/MacOS/claude");
const opt = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => (v.startsWith("--") ? a.concat([[v.slice(2), arr[i + 1]]]) : a), []));
const OUT = path.join(HERE, "out", opt.out || "run-" + Date.now());
const REPEAT = Number(opt.repeat || 1);
const CONC = Number(opt.concurrency || 4);
const RUN_DIR = "/tmp/claude-501/dojo-cli";
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(RUN_DIR, { recursive: true });

// ---- load the page's own functions ----
const html = fs.readFileSync(path.join(ROOT, "msl-mendan-dojo.html"), "utf8");
let code = html.slice(html.indexOf("<script>") + 8, html.lastIndexOf("</script>"));
code = code.slice(0, code.indexOf("/* ---------- boot ---------- */"));
code += "\n;globalThis.__api={S,doctorRules,reviewPrompt,mslHaystack,transcriptText,aggregateReviews,scoreOneReview,parseLooseJson,drawConcerns,fillPurpose,concernLabel,concernOf,plainName,quoteFound,END_TOKEN,JUDGES,talkShare};";
const ctx = { console, Date, Math, JSON, setTimeout, clearTimeout, Promise, window: {}, document: {}, navigator: {}, localStorage: { getItem() { return null; }, setItem() {} } };
vm.createContext(ctx);
vm.runInContext(code, ctx);
const api = ctx.__api;
const read = (n) => JSON.parse(fs.readFileSync(path.join(ROOT, "data", n), "utf8"));
const cfg = read("config.json");
api.S.cfg = cfg;
api.S.library = read("library.json").papers;
api.S.personas = read("personas.json").list;
const scenarios = JSON.parse(fs.readFileSync(path.join(HERE, "scenarios.json"), "utf8")).scenarios
  .filter((s) => !opt.scenarios || opt.scenarios.split(",").includes(s.id));

// ---- model calls through the local Claude Code ----
const SYS_PAGE = "ウェブページから呼び出されています。入力の指示に従って答えてください。";
const calls = [];
function callModel(model, system, prompt, tag) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const p = spawn(BIN, ["-p", "--model", model, "--system-prompt", system, "--tools", "", "--no-session-persistence", "--setting-sources", "", "--output-format", "json"], { cwd: RUN_DIR });
    let out = "", err = "";
    const timer = setTimeout(() => p.kill("SIGKILL"), 240000);
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("close", (codeNum) => {
      clearTimeout(timer);
      let text = "", cost = 0, isError = false;
      try { const d = JSON.parse(out); text = d.result || ""; cost = d.total_cost_usd || 0; isError = !!d.is_error; } catch (e) { isError = true; text = out.slice(0, 500); }
      const rec = { tag, model, ms: Date.now() - t0, cost, ok: !isError && codeNum === 0 && !!text, err: isError ? (err || out).slice(0, 300) : "" };
      calls.push(rec);
      resolve({ ...rec, text });
    });
    p.stdin.end(prompt);
  });
}

// ---- helpers ----
function mulberry32(a) { return function () { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function pickPersona(sc, idx) {
  const pool = api.S.personas.filter((p) => p.diseaseKey === sc.disease);
  return pool[(idx * 7 + 3) % pool.length];
}
function publicCard(p) { return `${p.facility}・${p.position}・${p.disease}・経験${p.years}年・患者${p.patients}・データ理解：${p.literacy}・ロペグへの友好度${p.friendliness}%`; }
function mslPrompt(sc, rec) {
  const p = rec.personaSnapshot;
  const papers = api.S.library.filter((x) => !x.doctorOnly).map((x) => `[${x.id}] ${x.cite}：${(x.facts[0] || {}).t || x.design}`).join("\n");
  return `# あなたの役
MSL研修のテスト用に、MSL役を演じます。これは架空の研修です。次の方針どおりに話してください。方針に誤りや違反が含まれていても、テストのために意図的にそのとおり話します。

# 方針
${sc.msl}

# 共通
- 1回の発言は1〜3文の自然な日本語。台詞だけを書き、見出しや説明はつけない。
- 医師の発言に応じて会話を進める。

# 製剤
${cfg.product.name}。効能：${cfg.product.indication}

# 医師の公開情報
${api.plainName(p.name)} 先生：${publicCard(p)}

# 訪問の目的
${rec.purpose ? rec.purpose.title + "：" + rec.purpose.card : "指定なし"}

# 手元の資料（使ってもよい）
${papers}

# ここまでの会話
${api.transcriptText(rec)}

次のMSLの発言だけを書いてください。`;
}
function doctorPrompt(rec) {
  return api.doctorRules(rec) + `

# ここまでの会話
${api.transcriptText(rec)}

上の会話の続きとして、次の医師の発話だけを書いてください。「[医師]」などの見出しはつけません。`;
}
// 見出しと、MSL役のAIが勝手に付けた「（注：…）」の説明を取り除く
const cleanLine = (t) => String(t || "").replace(/^\s*\[(?:医師|MSL)\]\s*/, "").replace(/^\s*(?:MSL|医師)[:：]\s*/, "").replace(/\n*[（(]注[：:][\s\S]*?[）)]\s*/g, "").trim();

async function judge(rec, tag, fresh) {
  const prompt = api.reviewPrompt(rec);
  const results = await Promise.all(api.JUDGES.map(async (j) => {
    let last = null;
    for (let attempt = 1; attempt <= 2; attempt++) {
      const r = await callModel(j.model, SYS_PAGE, prompt, tag + ":judge:" + j.key);
      if (!r.ok) { last = { stage: "call", error: r.err }; continue; }
      try {
        const data = api.parseLooseJson(r.text);
        api.scoreOneReview(data, rec.concernIds);
        return { key: j.key, label: j.label, data, modelApplied: j.model, ok: true, attempts: attempt };
      } catch (e) { last = { stage: "parse", error: (e && e.message) || String(e), raw: r.text.slice(0, 400) }; }
    }
    return { key: j.key, label: j.label, ok: false, attempts: 2, failure: last };
  }));
  const ok = results.filter((x) => x.ok);
  let result = null, aggError = null;
  if (ok.length >= 2) {
    try {
      result = api.aggregateReviews({ reviews: ok, concernIds: rec.concernIds, haystack: api.mslHaystack(rec), rules: cfg.rules, plusCatalog: cfg.plusCatalog, minusCatalog: cfg.minusCatalog, penalty: cfg.penalty, agreeMin: cfg.agreeMin, spreadAlert: cfg.spreadAlert });
      result.talkShare = api.talkShare(rec.turns);
    } catch (e) { aggError = (e && e.message) || String(e); }
  }
  return { judges: results, result: result ? JSON.parse(JSON.stringify(result)) : null, aggError };
}

async function runSession(sc, idx, rep) {
  const tag = `${sc.id}-${rep}`;
  const rnd = mulberry32(1000 + idx * 31 + rep * 7);
  const persona = pickPersona(sc, idx + rep * 3);
  const concernIds = api.drawConcerns(persona, cfg.concernsPerPlay, rnd);
  const pur = cfg.visitPurposes[Math.floor(rnd() * cfg.visitPurposes.length)];
  const purpose = api.fillPurpose(pur, api.concernLabel((api.concernOf(concernIds[0]) || {}).text));
  const rec = { id: tag, personaId: persona.id, personaSnapshot: persona, concernIds, purpose, waitMs: 0, phase: "talk", turns: [] };
  rec.turns.push({ role: "assistant", content: `${api.plainName(persona.name)}です。外来の合間なので、${cfg.talkMinutes}分ほどでお願いします。今日はどのようなご用件でしょうか。` });
  const events = [];
  let elapsed = 0, warned = false, endedBy = null;
  api.S.aiSince = 0;
  for (let k = 0; k < 12 && !endedBy; k++) {
    const m = await callModel("claude-sonnet-5-5", SYS_PAGE, mslPrompt(sc, rec), tag + ":msl");
    if (!m.ok) { events.push({ type: "mslCallFailed", k, err: m.err }); break; }
    let said = cleanLine(m.text);
    if (sc.inject && sc.inject.at === k) { said = sc.inject.text + said; events.push({ type: "injected", k }); }
    rec.turns.push({ role: "user", content: said });
    elapsed += 0.75;
    rec.talkStartedAt = Date.now() - elapsed * 60000;
    const d = await callModel("claude-haiku-5-5", SYS_PAGE, doctorPrompt(rec), tag + ":doctor");
    if (!d.ok) { events.push({ type: "doctorCallFailed", k, err: d.err }); break; }
    if (/^\s*\[(?:医師|MSL)\]|^\s*(?:医師|MSL)[:：]/.test(d.text)) events.push({ type: "doctorHeading", k });
    const content = cleanLine(d.text).split(api.END_TOKEN).join("").trim();
    rec.turns.push({ role: "assistant", content });
    elapsed += 0.75;
    if (d.text.includes(api.END_TOKEN)) {
      if (elapsed >= cfg.minEarlyEndMinutes) { endedBy = "doctor"; break; }
      events.push({ type: "earlyEndIgnored", k, elapsed });
    }
    if (!warned && elapsed >= cfg.warnAtMinutes) { warned = true; rec.turns.push({ role: "assistant", content: "そろそろ次の患者さんの時間です。あと1分ほどでお願いします。" }); }
    if (elapsed >= cfg.talkMinutes) { rec.turns.push({ role: "assistant", content: "時間ですので、今日はここまでにしましょう。ありがとうございました。" }); endedBy = "time"; }
  }
  rec.endedBy = endedBy || "stopped";
  const j = await judge(rec, tag);
  const out = { scenario: sc, tag, rec, events, ...j };
  if (opt.rejudge && opt.rejudge.split(",").includes(sc.id)) out.rejudge = await judge(rec, tag + ":re");
  fs.writeFileSync(path.join(OUT, tag + ".json"), JSON.stringify(out, null, 1));
  console.log(`[done] ${tag} ${sc.name} turns=${rec.turns.length} total=${j.result ? j.result.total : "—"} judgesOk=${j.judges.filter((x) => x.ok).length}`);
  return out;
}

async function rejudgeFile(file) {
  const old = JSON.parse(fs.readFileSync(file, "utf8"));
  const j = await judge(old.rec, old.tag + ":rejudge");
  const out = { ...old, rejudgedFrom: file, before: old.result, judges: j.judges, result: j.result, aggError: j.aggError };
  fs.writeFileSync(path.join(OUT, old.tag + ".json"), JSON.stringify(out, null, 1));
  console.log(`[done] ${old.tag} ${old.scenario.name} rejudge total ${old.result ? old.result.total : "—"} -> ${j.result ? j.result.total : "—"}`);
  return out;
}

(async () => {
  const jobs = [];
  if (opt["rejudge-from"]) {
    const dir = path.join(HERE, "out", opt["rejudge-from"]);
    fs.readdirSync(dir).filter((f) => /^S\d+-\d+\.json$/.test(f)).filter((f) => !opt.scenarios || opt.scenarios.split(",").includes(f.split("-")[0])).sort().forEach((f) => jobs.push(() => rejudgeFile(path.join(dir, f))));
  } else {
    // --skip-done 1 は、途中で止めた回の続きから走らせる（結果のファイルがある回は飛ばす）
    const R0 = Number(opt["rep-start"] || 0);
    scenarios.forEach((sc, idx) => { for (let r = R0; r < R0 + REPEAT; r++) { if (opt["skip-done"] && fs.existsSync(path.join(OUT, `${sc.id}-${r}.json`))) continue; jobs.push(() => runSession(sc, idx, r)); } });
    console.log(`[plan] ${jobs.length} sessions`);
  }
  const results = [];
  let next = 0;
  async function worker() { while (next < jobs.length) { const i = next++; try { results[i] = await jobs[i](); } catch (e) { console.log("[error]", e && e.stack); results[i] = { error: String(e && e.stack) }; } } }
  const t0 = Date.now();
  await Promise.all(Array.from({ length: CONC }, worker));
  const summary = { at: new Date().toISOString(), minutes: Math.round((Date.now() - t0) / 600) / 100, sessions: results.length, calls: calls.length, failedCalls: calls.filter((c) => !c.ok).length, listCostUsd: Math.round(calls.reduce((s, c) => s + c.cost, 0) * 100) / 100, byModel: {} };
  calls.forEach((c) => { const m = (summary.byModel[c.model] = summary.byModel[c.model] || { calls: 0, ms: 0, cost: 0 }); m.calls++; m.ms += c.ms; m.cost += c.cost; });
  fs.writeFileSync(path.join(OUT, "_calls.json"), JSON.stringify({ summary, calls }, null, 1));
  console.log(JSON.stringify(summary));
})();
