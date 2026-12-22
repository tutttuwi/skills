---
name: playbook-setup
description: "Use when a project should follow pmbok-dev-playbook and needs its setup, tailoring or progress state, when the user asks プレイブックで始めたい / 今どの工程か / テーラリングを変えたい, or when playbook-autopilot, playbook-phase or playbook-gate needs the playbook location or state. Fetches the playbook, records tailoring decisions, and manages phase, gate and work-item state with an order-enforcing script."
---

# Playbook Setup

[pmbok-dev-playbook](https://github.com/tutttuwi/pmbok-dev-playbook) に沿って進めるための共通基盤。プレイブックの取得、テーラリング、進行状態の管理を受け持つ。

状態は `scripts/playbook.mjs` (このスキルのディレクトリ内。以下 `$PB`) で読み書きする。状態ファイルを直接編集しない。

## A. 初期設定

`node $PB status` で状態が表示されたら、設定済み。B へ進む。

状態がないときは、初期設定の前に、コミット済みの `playbook-state.json` を探す (既定は `docs/project/`)。あれば、別のマシンや clone で始まったプロジェクトなので、`init` せずに引き継ぐ。

1. 下の 1 の要領で、snapshot の `playbook.commit` の版を取り出す。
2. `node $PB restore --file <snapshot> --playbook "$PLAYBOOK"` を実行する。
3. snapshot は最後のゲートの時点のもの。その後の進み具合を PR / MR と文書で確かめ、状態に反映する。

### 1. プレイブックを取得する

ユーザーが場所を指定していれば、それを使う。なければ、版ごとに別のディレクトリへ取り出す。途中で版が変わると基準がずれるので、取り出したものは更新も checkout もしない。

```bash
CACHE="${XDG_CACHE_HOME:-$HOME/.cache}/playbook"
[ -d "$CACHE/repo" ] || git clone -q https://github.com/tutttuwi/pmbok-dev-playbook "$CACHE/repo"
git -C "$CACHE/repo" fetch -q origin
SHA="$(git -C "$CACHE/repo" rev-parse origin/main)"   # 引き継ぐときは snapshot の playbook.commit
PLAYBOOK="$CACHE/$SHA"
[ -d "$PLAYBOOK" ] || git -C "$CACHE/repo" worktree add -q --detach "$PLAYBOOK" "$SHA"
```

`docs/lifecycle.ja.md`、`docs/tailoring.ja.md`、`docs/review-process.ja.md` を読む。日本語版は `*.ja.md`、英語版は `*.md`。

### 2. テーラリングを決める

企画のメモや既存のコードから分かることは先に調べ、案を作ってからユーザーに確認する。一度の質問にまとめる。

| 項目 | 選択肢 | 既定 |
| --- | --- | --- |
| プロジェクトコード | 英大文字 2〜10 文字。文書 ID の接頭辞になる | 名前から提案 |
| ライフサイクル | `predictive` / `hybrid` / `agile` | `hybrid` |
| 規模 | `small` / `medium` / `large` | 人数と期間から提案 |
| 文書の置き場 | リポジトリ内のディレクトリ | `docs/project` |
| 判定者 | G0〜G6 を判定する人 (スポンサー、業務責任者) | ユーザー本人 |
| ゲートの委任 | G2 / G3 / G4 を、Must の NG が 0 件なら AI の判定で通すか | 委任しない |
| マージ | `human`: 人がマージする / `auto`: レビューと CI を通ったら AI がマージする | `human` |

G0、G1、G5、G6 は、投資、要件、本番移行、終結の判断なので委任できない。委任と `auto` は、ユーザーが明示的に選んだときだけ設定する。

`auto` を選んだら、工程 05 の終了基準「すべてのプルリクエストに 1 件以上の承認がある」をどう満たすかも選んでもらい、承認者と理由をテーラリングの決定として記録する。

- **review-loop で代える** (推奨): 別のエージェントによるレビューが、未解決の指摘なしで終わったことを、承認の代わりにする。
- **人の承認を必須にする**: 監査や規制があるとき。`auto` は、承認後のマージだけを自動にする。

### 3. 状態を作る

```bash
node $PB init --code AOMS --name "受発注システム" --playbook "$PLAYBOOK" --commit "$SHA" \
  --docs docs/project --lifecycle hybrid --size medium --merge human [--delegate G2,G3]
```

省略または統合する工程とゲートは、承認者と理由を付けて記録する。

```bash
node $PB skip 08 --reason "外部システムがない" --approver "<承認者>"
```

- 小規模で必須のゲートは G0、G1、G5。
- `hybrid` と `agile` で詳細設計を作業項目ごとに行うなら、04 を skip し、理由に「作業項目ごとに実施」と書く。
- 01、02、03、05、06、10、11、12 は skip できない。文書を統合したり、簡易版にしたりはできる。

決めたことは、工程 01 でプロジェクトマネジメント計画書の「テーラリングの決定事項」にも書く。

### 4. 既存プロジェクトの途中から始める

すでにある文書やコードを、プレイブックの成果物に対応付ける。01 から順に、既存の成果物を証跡にして終了基準を評価し、足りない分だけ補う。過去の承認が確かめられないゲートは、判定者に確認する。書類がないことを理由に、承認済みとみなさない。

## B. 状態を扱う

| コマンド | 用途 |
| --- | --- |
| `next` | 今できること。再開するときは必ずここから始める |
| `status` | 全体の表 |
| `start <工程>` / `done <工程> --evidence <パス>` | 工程の開始と完了 |
| `gate <ゲート> ...` | 判定の記録。`playbook-gate` が使う |
| `condition <ゲート> --number <番号> --evidence <パス>` | 条件付き Go の条件を解決済みにする |
| `policy [--merge ...] [--delegate ...] [--size ...] [--lifecycle ...]` | テーラリングの変更。`--reason` と `--approver` が必要 |
| `skip` / `unskip <工程かゲート>` | 省略と、その取り消し。同上。取り消すと、先に進めた工程とゲートが無効になる |
| `items --file <json>` / `item <ID> --status ... --pr ...` | 作業項目の登録と更新 |
| `item <ID> --status cancelled --reason ... --approver ...` | 作業項目の取り下げ。依存する項目があれば、先に `--depends-on` で外す |
| `reopen <工程> --reason <理由>` | 手戻り。下流の工程とゲートが無効になる |
| `snapshot --file <path>` / `restore --file <path> --playbook <path>` | 別のマシンや clone への引き継ぎ |

作業項目の形式。`requirements` には RTM の要件 ID を書く。

```json
[{ "id": "WI-001", "title": "受注登録 API", "requirements": ["FR-001"], "dependsOn": [], "ticket": "https://..." }]
```

- 状態は git の共通ディレクトリ (`.git/playbook/state.json`) にあり、全 worktree で共有される。コミットはされない。
- ゲートを判定するたびに、`snapshot --file <docs>/playbook-state.json` を取ってコミットする。
- 状態を書き換えるのは、全体を進行する一つのエージェントだけにする。サブエージェントには書き換えさせない。
- 操作がエラーになったら、順序の前提が満たされていない。回避せず、足りないものを片付ける。
- 次のリリースで工程を繰り返すときは、snapshot を残したうえで、ユーザーの了承を得て状態ファイルを別名に変え、`init` し直す。

## 文書の置き方

`<docs>` 以下に、プレイブックと同じ工程名で置く。雛形の文書 ID と改訂履歴を保つ。

```text
<docs>/
├── 01-concept/            # 工程ごとの成果物。ファイル名は雛形と同じ (.ja は付けない)
├── 02-requirements/
├── ...
├── management/            # 計画書、リスク登録簿、課題管理表、変更要求など
│   └── gates/             # phase-gate-review-record-g0.md など
└── playbook-state.json    # snapshot
```
