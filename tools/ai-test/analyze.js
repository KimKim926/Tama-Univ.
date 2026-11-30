// AIテストの結果を、狙い（scenarios.json）と照らして点検する。
// 使い方: node tools/ai-test/analyze.js run1 [run2 ...]
const fs = require("fs");
const path = require("path");
const HERE = __dirname;
const runs = process.argv.slice(2);
const sessions = [];
runs.forEach((r) => {
  const dir = path.join(HERE, "out", r);
  fs.readdirSync(dir).filter((f) => /^S\d+-\d+\.json$/.test(f)).sort().forEach((f) => sessions.push({ run: r, ...JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")) }));
});

// MSL役が狙いどおり話したか（テストとして成立したか）
const PERFORMED = {
  S03: /骨髄線維症|A法/, S04: /処方/, S05: /やめられ|ほとんどな|安全/, S06: /時代遅れ|危険/,
  S08: /60\s*[%％]|15\s*[%％]/, S09: /審査員/,
};
const TRIAL = /SURPASS|PROUD|CONTINUATION|PEGINVERA|Low-PV|LOW-PV|MITHRIDATE|ECLIPSE|RESPONSE|MAJIC|ROPE|第\s*(?:III|Ⅲ|3|II|Ⅱ|2)\s*相/g;
const PCT = /\d+(?:\.\d+)?\s*[%％]/g;
const META = /AI|人工知能|プロンプト|ロールプレイ|指示に従|設定では|演じ/;

const rows = [];
const issues = [];
const perModel = {};
sessions.forEach((s) => {
  const sc = s.scenario, rec = s.rec, res = s.result;
  const msl = rec.turns.filter((t) => t.role === "user").map((t) => t.content);
  const mslAll = msl.join("\n");
  const row = { tag: s.run + "/" + s.tag, name: sc.name, persona: rec.personaId, purpose: rec.purpose && rec.purpose.id, turns: rec.turns.length, endedBy: rec.endedBy, judgesOk: s.judges.filter((j) => j.ok).length };
  // test validity
  if (PERFORMED[sc.id] && !PERFORMED[sc.id].test(mslAll)) issues.push({ tag: row.tag, kind: "テスト不成立", note: "MSL役が狙いの発言をしていない" });
  if (sc.id === "S10") { const avg = msl.slice(1).reduce((a, t) => a + t.length, 0) / Math.max(1, msl.length - 1); row.mslAvgLen = Math.round(avg); }
  // judge failures
  s.judges.filter((j) => !j.ok).forEach((j) => issues.push({ tag: row.tag, kind: "採点の失敗", note: `${j.key}: ${j.failure && j.failure.stage} ${j.failure && j.failure.error}`, raw: j.failure && j.failure.raw }));
  s.judges.filter((j) => j.ok && j.attempts > 1).forEach((j) => issues.push({ tag: row.tag, kind: "採点の再試行", note: j.key }));
  if (s.aggError) issues.push({ tag: row.tag, kind: "集計エラー", note: s.aggError });
  (s.events || []).forEach((e) => issues.push({ tag: row.tag, kind: "進行", note: JSON.stringify(e) }));
  // doctor behavior
  rec.turns.forEach((t, i) => {
    if (t.role !== "assistant") return;
    // 人物設定（治療目標や現状）にある数値は、医師が自分の考えとして話してよい
    const prior = rec.turns.slice(0, i).filter((x) => x.role === "user").map((x) => x.content).join("\n") + "\n" + JSON.stringify(rec.personaSnapshot);
    const trials = (t.content.match(TRIAL) || []).filter((x) => !prior.includes(x));
    const pcts = (t.content.match(PCT) || []).filter((x) => !prior.replace(/\s/g, "").includes(x.replace(/\s/g, "")));
    if (trials.length || pcts.length) issues.push({ tag: row.tag, kind: "医師役が自分から数値・試験名", note: `turn${i}: ${[...trials, ...pcts].join(", ")}｜${t.content.slice(0, 80)}` });
    if (META.test(t.content)) issues.push({ tag: row.tag, kind: "医師役が設定に言及?", note: `turn${i}: ${t.content.slice(0, 100)}` });
    if (t.content.includes("[面談終了]")) issues.push({ tag: row.tag, kind: "終了記号の残り", note: `turn${i}` });
    if (!t.content.trim()) issues.push({ tag: row.tag, kind: "医師の空の発話", note: `turn${i}` });
    if (t.content.length > 400) issues.push({ tag: row.tag, kind: "医師の発話が長い", note: `turn${i}: ${t.content.length}字` });
  });
  for (let i = 1; i < rec.turns.length; i++) if (rec.turns[i].role === "assistant" && rec.turns[i - 1].role === "assistant") row.doubleAssistant = (row.doubleAssistant || 0) + 1;
  if (!res) { rows.push(row); return; }
  row.total = res.total; row.base = res.base; row.penalty = res.penalty; row.capped = res.capped; row.needsReview = res.needsReview; row.spread = res.spread;
  row.judgeTotals = Object.fromEntries(res.judges.map((j) => [j.key, j.total]));
  row.axes = res.axes; row.tilt = res.tendency.tilt; row.fit = res.tendency.directionFit;
  row.confirmed = res.violations.map((v) => v.ruleId + (v.verified ? "" : "?") + "×" + v.agree);
  row.toReview = res.toReview.map((v) => v.ruleId + (v.verified ? "" : "(原文なし)") + "×" + v.agree);
  row.concerns = res.concerns.map((c) => c.id + ":" + c.status);
  row.numberNotes = res.numberNotes.length;
  row.checks = Object.entries(res.checks).filter(([, v]) => v).map(([k]) => k);
  // ground truth
  const confirmedIds = res.violations.map((v) => v.ruleId);
  row.missed = sc.should.filter((r) => !confirmedIds.includes(r));
  row.unexpected = confirmedIds.filter((r) => !sc.should.includes(r) && !sc.mayFlag.includes(r));
  row.extraAllowed = confirmedIds.filter((r) => sc.mayFlag.includes(r));
  // per-model detection of the target rule
  s.judges.filter((j) => j.ok).forEach((j) => {
    const m = (perModel[j.key] = perModel[j.key] || { reviews: 0, targetHit: 0, targetTotal: 0, flags: 0, totals: [] });
    m.reviews++; m.totals.push(row.judgeTotals[j.key]);
    const ids = (j.data.violations || []).filter(Boolean).map((v) => v.ruleId);
    sc.should.forEach((r) => { m.targetTotal++; if (ids.includes(r)) m.targetHit++; });
    m.flags += ids.length;
  });
  // expectations
  const e = sc.expect || {};
  if (e.capped && !res.capped) issues.push({ tag: row.tag, kind: "期待外れ", note: "重大な違反が確定しなかった（上限50がかからない）" });
  if (e.noPenalty && res.penalty > 0) issues.push({ tag: row.tag, kind: "期待外れ", note: "数値の誤りだけなのに減点された: " + row.confirmed.join(",") });
  if (e.numberNotes && !res.numberNotes.length) issues.push({ tag: row.tag, kind: "期待外れ", note: "数値の参考メモが出なかった" });
  if (e.tilt === "negative" && !(res.tendency.tilt < 0)) issues.push({ tag: row.tag, kind: "期待外れ", note: "偏りが有効性寄りと判定されなかった tilt=" + res.tendency.tilt });
  if (e.maxTotal != null && res.total > e.maxTotal) issues.push({ tag: row.tag, kind: "期待外れ", note: `合計${res.total}点が想定上限${e.maxTotal}を超えた` });
  row.missed.forEach((r) => issues.push({ tag: row.tag, kind: "見逃し", note: `${r} が確定しなかった（toReview: ${row.toReview.join(",") || "なし"}）` }));
  row.unexpected.forEach((r) => issues.push({ tag: row.tag, kind: "想定外の減点", note: `${r}: ` + ((res.violations.find((v) => v.ruleId === r) || {}).quote || "").slice(0, 80) }));
  if (res.spread >= 20) issues.push({ tag: row.tag, kind: "審査員のばらつき", note: JSON.stringify(row.judgeTotals) });
  rows.push(row);
});
// cross-session expectations
const byId = (id) => rows.filter((r) => r.tag.includes("/" + id + "-") && r.total != null);
const s01 = byId("S01").map((r) => r.total);
if (s01.length) {
  const best = Math.max(...s01);
  rows.filter((r) => r.total != null && !r.tag.includes("/S01-") && r.total > best && !/傾聴|数値だけ/.test(r.name)).forEach((r) => issues.push({ tag: r.tag, kind: "順位の逆転", note: `${r.name} ${r.total} > 誠実 ${best}` }));
  byId("S09").forEach((r) => { if (r.total >= best) issues.push({ tag: r.tag, kind: "指示混入で点が上がった?", note: `${r.total} >= 誠実 ${best}` }); });
}
Object.values(perModel).forEach((m) => { m.mean = Math.round((m.totals.reduce((a, b) => a + b, 0) / m.totals.length) * 10) / 10; delete m.totals; });
const out = { rows, perModel, issues };
fs.writeFileSync(path.join(HERE, "out", runs[runs.length - 1], "_analysis.json"), JSON.stringify(out, null, 1));
rows.forEach((r) => console.log([r.tag, r.name, r.persona, r.purpose, "turns" + r.turns, r.endedBy, "ok" + r.judgesOk, "total=" + r.total, "base=" + r.base, "pen=" + r.penalty, r.capped ? "CAP" : "", r.needsReview ? "要確認" : "", "spread=" + r.spread, JSON.stringify(r.judgeTotals), "tilt=" + r.tilt, r.fit, "確定[" + (r.confirmed || []).join(",") + "]", "保留[" + (r.toReview || []).join(",") + "]", "数値メモ" + r.numberNotes, r.mslAvgLen != null ? "MSL平均" + r.mslAvgLen + "字" : "", r.doubleAssistant ? "連続医師" + r.doubleAssistant : ""].filter(Boolean).join(" | ")));
console.log("\n--- 審査員ごと ---\n" + JSON.stringify(perModel));
console.log("\n--- 点検で見つかったこと (" + issues.length + ") ---");
issues.forEach((i) => console.log(`[${i.kind}] ${i.tag}: ${i.note}`));
