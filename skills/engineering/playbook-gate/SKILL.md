---
name: playbook-gate
description: "Use when a pmbok-dev-playbook phase gate (G0-G6) should be prepared, judged or recorded, when the user asks G1 の判定をしたい / ゲートレビューの準備をして / 次の工程に進んでよいか, or when playbook-autopilot reaches a gate. An independent agent checks evidence against the phase gate checklist, the human decision maker decides, and the result is recorded."
---

# Playbook Gate

フェーズゲートの根拠を集めて評価し、判定者の決定を記録する。引数は `G0`〜`G6`。

AI の役割は、根拠をそろえて判定案を示すこと。決めるのは判定者。ただし、テーラリングで委任されたゲート (G2〜G4 のみ) は、条件を満たすときに限り AI の判定で通せる。

## 手順

### 1. 準備する

1. Skill ツールで "playbook-setup" を呼び、状態を得る。以下、スクリプトを `$PB` とする。`next` の `judgeGates` に対象がなければ、足りない工程を伝えて止まる。
2. プレイブックの `management/checklists/phase-gate-checklist.ja.md` と `management/templates/phase-gate-review-record.ja.md` を読む。G5 では `phases/12-release/checklists/go-live-checklist.ja.md` も読む。
3. 対象の工程の PR / MR が、マージされているか確かめる。残っていれば、判定と合わせてマージの可否を聞く。

### 2. 別のエージェントに確認させる

Agent ツールで、確認担当 (PMO / QA 役) を **新しいコンテキストウィンドウで起動する**。成果物の作成担当とは別にする。渡すもの: ゲート番号、チェックリスト、文書の置き場、各工程の `exit-criteria.md`、前のゲートの記録、レビューの PR / MR。

確認担当は、共通基準 (PM-01〜PM-25) と対象ゲートの固有基準を一つずつ、証跡を開いて確かめ、`OK / NG / N/A` と根拠を返す。

- 「完了」と書いてあるだけでは OK にしない。証跡が開けないものは NG。
- 人の承認や合意が要る項目は、記録がなければ NG にし、「判定者の確認待ち」と書く。
- N/A には、テーラリングの決定などの理由を書く。
- 前のゲートの条件が片付いているかを確かめる (PM-16)。
- RTM で、要件から設計、実装、テストへのつながりが切れていないかを数える。

### 3. 記録を作る

専用の worktree とブランチ (`docs-gate-g<N>`) を作り、雛形から `<docs>/management/gates/phase-gate-review-record-g<N>.md` を作り、1〜6 章を埋める。7 章の判定と承認は空にしておく。測っていない実績 (コスト、EVM など) は「未計測」と書く。

### 4. 判定を得る

Must の NG のうち、AI が直せるものは、先に工程へ戻って直し、確認し直す。

**人間が判定するゲート**: 次を一画面に収まる長さで示し、判定を聞く。

- 判定すること、判定案とその理由
- Must の NG と、判定者の確認で OK になる項目
- 残っているリスクと前提、上位三つまで
- 決めたあとに起きること (次の工程、マージされる PR / MR)

| 判定 | `--decision` | チェックリストの表記 |
| --- | --- | --- |
| Go | `go` | 通過 |
| 条件付き Go | `conditional_go` | 条件付き通過 |
| Hold | `hold` | 差し戻し / 保留 |
| Stop | `stop` | 中止 |

返事がない、または曖昧なときは、判定を記録しない。「進めて」のような包括的な指示を、個々のゲートの承認とみなさない。

**委任されたゲート**: Must の NG が 0 件で、人の確認が残っていないときだけ、AI の判定で `go` にできる。それ以外は人間に聞く。

### 5. 記録する

記録の 7 章に、判定、理由、条件、判定者、日付を書いてから、状態を更新する。

```bash
node $PB gate G1 --decision go --by "<判定者>" --record <記録のパス>
node $PB gate G1 --decision conditional_go --by "<判定者>" --record <記録のパス> \
  --condition "IF 仕様の指摘 2 件を解決 / 渡辺 / 2027-04-10"
node $PB gate G2 --decision go --delegated --must-ng 0 --record <記録のパス>
```

どの判定でも、続けて `node $PB snapshot --file <docs>/playbook-state.json` を実行し、記録と一緒にコミットして PR / MR にする。マージは設定の方針に従う。判定のたびに書き足すので、同じゲートの再判定では同じ記録を更新する。

- Go と条件付き Go では、リポジトリでタグを使っているなら、ベースラインのタグ (`baseline-g1` など) を付けるか提案する。
- 条件付き Go の条件は、課題管理表にも載せる。片付いたら `node $PB condition <ゲート> --number <番号> --evidence <パス>` で解決済みにする。
- Hold なら、直すことの一覧を渡す。直す工程が `done` なら `reopen` する。作業中の工程 (G5 の 12、G6 の 13) は、そのまま直しを続ける。
- Stop なら、以後の工程を始めない。完了報告書を作るかを聞く。
