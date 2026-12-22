---
name: playbook-phase
description: "Use when one phase (01-13) of pmbok-dev-playbook should be executed, such as 要件定義を進めて / 基本設計書を作って / 結合テスト工程をやって in a project that follows the playbook, or when playbook-autopilot reaches a phase. Creates the deliverables from the playbook templates with an author agent, has separate agents review them, fixes findings, and checks exit criteria."
---

# Playbook Phase

pmbok-dev-playbook の一工程を、成果物の作成、別エージェントによるレビュー、終了基準の確認まで進める。引数は工程番号 (`01`〜`13`)。

工程ごとの担当エージェントと、特に注意する点は [ROLES.md](./ROLES.md)。

## 手順

### 1. 開始する

1. Skill ツールで "playbook-setup" を呼び、プレイブックの場所と状態を得る。以下、状態の操作に使うスクリプトを `$PB` とする。
2. プレイブックの `phases/<NN>-*/README.ja.md` を読む。**目的、開始基準、インプット、作業内容、成果物、終了基準** が、この工程の作業指示になる。同じ工程の `templates/` と `checklists/`、規模に応じた `docs/tailoring.ja.md` も読む。
3. 開始基準とインプットを確かめ、`node $PB start <工程>` を実行する。

### 2. 不足情報を確認する

成果物を書くのに必要で、文書やコードから分からないことを洗い出す。

- 人間にしか決められないこと (目的、予算、優先順位、業務ルール、契約、法令の解釈、判定者) は、選択肢と推奨を付けてまとめて聞く。
- 十分に推測できることは、「前提」として根拠とともに成果物に書き、先へ進む。
- 答えを待つものは、担当者と期限を付けて課題管理表 (`management/templates/issue-log.ja.md`) に載せる。

**事実を作らない。** 金額、効果、工数、利用者の声、合意、承認、テスト結果は、出典があるものだけを書く。分からない欄は `要確認` とし、承認者の欄は空のままにする。雛形の記入例を、実際の値として残さない。

### 3. 成果物を作る

工程用の worktree とブランチ (`docs-<NN>-<工程名>`) を作り、そこで作業する。

[ROLES.md](./ROLES.md) の作成担当を、Agent ツールで **新しいコンテキストウィンドウで起動する**。渡すもの:

- 工程ガイドと雛形のパス、書き出し先、文書 ID
- インプットになる前工程の成果物のパス
- 確認済みの回答、前提、テーラリングの決定
- 「事実を作らない」の規則と、状態を書き換えないこと

互いに依存しない成果物は、並行して作らせてよい。同じファイルを複数のエージェントに書かせない。書き終えたら進行役が、ID、用語、数値が文書間で一致しているかを確かめる。

作成後、要件トレーサビリティマトリクスのうち、この工程で埋める列を更新する。リスク登録簿と課題管理表も見直す。V 字で対になるテスト計画は、設計の時点で書き始める (02 → 09・10・11、03 → 08、04 → 07)。

作成担当は、提出前に工程の `checklists/review-checklist.ja.md` でセルフチェックする。

**工程 05** は文書ではなくコードを作る。手順は [ROLES.md](./ROLES.md) の「05 実装・開発」。

### 4. レビューを回す

成果物をコミットし、PR / MR を作る。説明欄には、工程の目的、成果物の一覧、前提として置いたこと、確認してほしい点を書く。

Skill ツールで "review-loop" を呼び、次を渡す。

- PR / MR の URL と worktree
- 工程の `review-checklist.ja.md` (指摘の `checkId` に観点 ID を使う) と、`docs/review-process.ja.md`
- インプットの成果物 (整合を確かめるため) と、[ROLES.md](./ROLES.md) のレビュー観点

`human` の指摘が残ったら、ユーザーに確認し、回答を反映して再開する。

### 5. 終了基準を評価する

工程ガイドの「レビューと品質ゲート (終了基準)」を一項目ずつ、証跡 (ファイル、PR、テスト結果) とともに `充足 / 一部充足 / 未充足` で評価する。結果は、記入済みのチェックリストとともに `<docs>/<工程>/exit-criteria.md` に残す。

- レビュー指摘の `Major` は、不具合の `High` と同じ扱いにする。未解決の Critical / High があれば完了にしない。
- 人の承認が要る項目は、AI が充足にしない。判定者の回答を証跡にする。
- 「ゲート判定が記録されている」という基準は、次のゲートで満たすので「ゲートで確認」と書く。

未充足があれば、手順 2〜4 に戻る。

### 6. 完了する

PR / MR を、設定に従ってマージする。`auto` なら、review-loop が終わり、CI が通り、`human` の指摘がないときにマージする。`human` なら、ユーザーにマージを頼む。マージを待つ間は、このブランチから次の工程のブランチを切って進めてよいが、ゲートはマージ前に通さない。

```bash
node $PB done <工程> --evidence <docs>/<工程>/exit-criteria.md --evidence <PR の URL>
```

報告すること: 成果物、終了基準の結果、置いた前提、未決事項、`next` が示す次の作業。

## 手戻り

前の工程の成果物に誤りや漏れが見つかったら、この工程の中で黙って読み替えない。

- 字句の修正など、下流に影響しないもの: 前工程の文書を直し、改訂履歴に書く。
- 要件や設計が変わるもの: 変更要求 (`management/templates/change-request.ja.md`) に影響分析を書き、判定者の承認を得てから `node $PB reopen <工程> --reason "CR-001 ..."` を実行する。
