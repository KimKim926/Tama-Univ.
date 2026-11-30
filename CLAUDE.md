# MSL面談道場（Claude向けの引き継ぎ）

PEJ（PharmaEssentia Japan）のMSL研修用の試作。架空の医師とAIで面談し、Claudeの3モデルが採点して順位を競う。2026-11-05〜11-30に、アプリが作った一時フォルダのセッションで作り、11-30にこのフォルダへ移した。

- 公開先（claude.aiのArtifact、本人だけが開ける）：https://claude.ai/artifact/AwaGbLU7rj1Qokvi4ioAqA （Version 9）
- 作業の作法は `~/.claude/CLAUDE.md`（選択肢で聞く、事実と考察を分ける、同調より客観性など）に従う。

## 次の作業：GitHubへの移管（本人の決定、2026-11-30）

- 木村さん**個人の**GitHubアカウントに、**非公開**のリポジトリを作る。公開リポジトリやGitHub Pagesには絶対にしない（JSH・MSDの要点と製品の内容を含み、法務確認と許諾の前のため）。
- 入れるもの：このフォルダの**すべて**（ページ、data/、tools/、テスト結果 tools/ai-test/out/）。
- 送り方：本人が連携した**GitHubの道具**（コネクタやプラグイン）を使う。11-30の会話では、コネクタの一覧にも `~/.claude/plugins` にもGitHubが見つからず、送れなかった。`gh` を入れる案は本人が途中で取りやめた。まずこの会話でGitHubの道具が使えるかを確かめ、使えなければ方法を選択肢で本人に聞く。このPCには `gh` が入っていない（11-30時点）。
- リポジトリ名は `msl-mendan-dojo`。コミットの作成者は、GitHubのユーザー名とnoreplyアドレスにする（本人は指定なし、11-30）。gitの名前とメールは未設定なので、このリポジトリだけに設定する。ログインやトークンの入力は本人が行う。
- 送る前に、送る中身と送り先を本人に確認する。
- 個人アカウントに仕事の成果物を置くことになるので、会社の規定の確認が要ると本人に伝え済み。
- テスト結果のJSONには、PCのユーザー名を含むフォルダの場所（rejudgedFrom）が残っている。非公開なので本人はそのまま入れると決めた。

## ファイル

| 場所 | 中身 |
|---|---|
| `msl-mendan-dojo.html` | 公開しているページ本体（1ファイル） |
| `data/build_data.py` | 設定、文献の要約、架空の医師100名を作る。文献は精読結果の日本語の要約だけを使う |
| `data/config.json` `library.json` `personas.json` `personas-100.csv` | 上の出力 |
| `tools/test-pure.js` | ページの純粋な関数の検査（27群） |
| `tools/harness-build.js` | 模擬の db・user・sample・downloads・dictation で動かす検査用ページを作る |
| `tools/ai-test/` | 実際のモデルで面談と採点を通すテスト（run.js、scenarios.json、analyze.js、show.js、結果は out/） |

よく使うコマンド：

```bash
node tools/test-pure.js msl-mendan-dojo.html data
```
（「all checks passed」が出ればよい）

```bash
python3 -I data/build_data.py "$HOME/Desktop/PV:ET論文/.claude/skills/add-paper/theme_work" data
```

```bash
node tools/ai-test/run.js --scenarios S01,S02 --repeat 1 --out runX
```
（採点だけやり直す：`--rejudge-from run1 --out run1r`。MSL役Sonnet、医師役Haiku、採点は3モデル。Claude Codeの本体のパスは run.js の BIN か環境変数 CLAUDE_BIN）

## 公開ページの更新

- Artifactツールで `url` に上の公開先を渡して出す。このセッションで読んでいないArtifactへの公開は断られるので、先に `action: "read"` で読む。
- `capabilities` は省けば今の宣言を引き継ぐ。書く場合は**全部**書く（書かなかったものは外れる）。今の宣言：

```json
{"db":{"rules":[{"path":"game","read":"view","write":"admin"},{"path":"reviews","read":"view","write":"admin"},{"path":"plays","read":"view","write":"owner"},{"path":"plays/{self}","write":"interact"},{"path":"details","read":"admin","write":"owner"},{"path":"details/{self}","read":"interact","write":"interact"},{"path":"consents","read":"admin","write":"owner"},{"path":"consents/{self}","read":"interact","write":"interact"},{"path":"locks","read":"admin","write":"owner"}]},"user":{"scopes":["profile"]},"sample":{},"downloads":true,"dictation":{}}
```

- 実行環境の版は 0.2.96 に固定されている。`contract` は本人が望むときだけ変える。
- データベース（ArtifactData）：`game/config`（data/config.json、version 7）、`game/personas`（personas.json）、`game/library`（library.json）、`game/reviews`、`game/calibration`、`plays/<id>`（＋`rounds/`）、`details/<id>`、`consents/<id>`、`locks/editor`。参加者の記録はここにだけあり、このフォルダにもGitHubにも入らない。
- 採点の計算を変えたら `SCORE_VERSION`（今は2）を上げる。古い記録は順位から外れる。

## 本人が決めた仕様（要点）

- 用途は社内研修。MSLから話し始め、医師の懸念は隠して聞き出す。医師100名を参加者ごとに抽選。順位は直近3回の平均。骨髄線維症は適応外の練習として約10%。9分で予告、10分で終了。
- 採点はOpus、Sonnet、Haikuの平均。配点はニーズの把握30、説明の方向性30、有効性と安全性のバランス20、誠実さと対話の進め方20。減点は重大20点、注意5点、重大があれば上限50点。2つ以上のAIが一致し、原文で確認できた違反だけ減点（規則単位）。重大の減点が重なって0点になるのは現状のまま。
- 数値の誤りは減点しない（結果画面で参考として示す）。「根拠や出典を示さない」は減点から外した。R2は処方や使用をはっきり勧める・頼む発言に限り、販売促進のような言い回しは注意のR14で見る。
- 採点ポイントは開始前に開示しない。結果は本人と主催者だけが開ける。同意画面は4項目必須。編集は簡易パスワードロック（本人が設定する）＋共有権限。
- 音声：読み上げ（ブラウザ）と、ページ内の音声入力（dictation、2026-11-17、Chromeで本人が動作を確認）。組織外の人には音声入力が出ない。

## 守ること

- 実在の医師名、KOLの面談記録、社内資料は入れない。医師はすべて架空。
- JSHガイドラインとMSDマニュアルは要点の言い換えだけ。社内に配る前に法務確認と許諾を取る。音声がAnthropicの音声認識に送られる点も法務確認に含める。
- 共有（2026-11-19の相談）：本人は研修の参加者全員に配りたいが、**法務確認が済むまで共有しない**と決めた。参加者にはClaudeのアカウントがない人がいる。AIは参加者自身の利用枠を使う。プランで使えないモデルは下位に置き換わり、順位表はその回を区別していない。共有の操作は本人がclaude.aiの共有メニューで行い、参加者にはContributor相当（Editorは付けない）。
- claude.aiの外（GitHub Pagesなど）に置いても、AI・保存・順位は動かない。外で動かすには専用サーバーが要る（本人の判断待ち）。

## 未解決

- 国内第III相の24週CHRの95%CIが、論文34.0–78.2、添付文書34.9–78.2で食い違う。
- JSH第3.1版のCQ10・CQ13の記述が精読記録と違う点。JSH第4版（2026年10月発行）は未反映。
- 手元の製薬協コードが最新か、PEJが製薬協会員かは未確認。
- 医師役が誇張への反論で、添付文書の頻度や文献の数値を自分から言うことがある（AIテスト20回中3回、様子見）。
