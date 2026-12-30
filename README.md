# My Skills

自分専用のエージェントスキル集。[mattpocock/skills](https://github.com/mattpocock/skills) を参考に構成している。

## セットアップ

```bash
git clone https://github.com/tutttuwi/skills.git
cd skills
npm install
npm run link    # Claude Code / Codex / Cursor 向けにリンク
```

リンクなので、以後は `git pull` だけで更新される。スキルを追加・削除・改名したら `npm run link` を再実行する。

### 対応ツール

スキルは `SKILL.md` 一つを書けば、複数のエージェントツールで使える。

| target | リンク先 | 読むツール |
| --- | --- | --- |
| `claude` | `~/.claude/skills` | Claude Code |
| `agents` | `~/.agents/skills` | Codex, Cursor, OpenCode ほか |
| `cursor` | `~/.cursor/skills` | Cursor (通常は不要) |
| `codex` | `~/.codex/skills` | Codex 旧ディレクトリ (非推奨) |
| `opencode` | `~/.config/opencode/skills` | OpenCode (通常は不要) |

既定は `claude` と `agents` で、Claude Code / Codex / Cursor / OpenCode を賄える。Cursor と OpenCode は `~/.agents/skills` と `~/.claude/skills` の両方を読むため、`cursor` や `opencode` を追加する必要は通常ない。

```bash
npm run link -- --dry-run          # 何がリンクされるか確認
npm run link -- claude agents cursor   # target を指定
npm run link -- all                # 全 target
```

## 新しいスキルを作る

1. `templates/skill/` を `skills/<bucket>/<skill-name>/` にコピーする。
2. `SKILL.md` の `name` (ディレクトリ名と同じにする) と `description` を書く。
3. `agents/openai.yaml` を編集する。
4. バケットの `README.md` とこのファイルの一覧にスキルを追加する。
5. `npm run check` で frontmatter を検証し、`npm run link` で反映する。

起動方式の違いは [.agents/invocation.md](./.agents/invocation.md) を参照。

## バケット

| バケット | 用途 | リンク対象 |
| --- | --- | --- |
| [engineering](./skills/engineering/README.md) | 日常のコード作業 | する |
| [productivity](./skills/productivity/README.md) | コード以外の日常ワークフロー | する |
| [in-progress](./skills/in-progress/README.md) | 試作中 | する |
| [misc](./skills/misc/README.md) | ほとんど使わない | しない |
| [deprecated](./skills/deprecated/README.md) | 使わなくなった | しない |

## スキル一覧

### User-invoked

- [playbook-autopilot](./skills/engineering/playbook-autopilot/SKILL.md): 企画構想からリリースまでを、[pmbok-dev-playbook](https://github.com/tutttuwi/pmbok-dev-playbook) の工程とゲートに沿って、エージェントとスキルを起動しながら自動で進める
- [output-from-know](./skills/productivity/output-from-know/SKILL.md): ナレッジから記事を生成し、指定リポジトリのディレクトリへ PR/MR で出力する
- [task-log](./skills/productivity/task-log/SKILL.md): タスクへの対応内容を、Obsidian のタスクノートに「対応記録」として追記し、意思決定を見返せるようにする

### Model-invoked

- [app-improve](./skills/engineering/app-improve/SKILL.md): 既存アプリの不具合と改善点を自分で探し、確かめて選別し、段階ごとのレビューを経て PR/MR まで進める。仕様の判断が要る改善は提案で止める
- [auto-implement](./skills/engineering/auto-implement/SKILL.md): チケットなどの情報から、要件の確認、worktree での実装、PR/MR の作成、チケットとの相互リンク、レビュー対応までを自律的に進める
- [review-loop](./skills/engineering/review-loop/SKILL.md): 実装者とは別のエージェントが PR/MR をレビューし、サマリ 1 件と指摘ごとのスレッドを投稿する。人間の確認が必要な点だけが残るまで、修正と再レビューを繰り返す
- [playbook-setup](./skills/engineering/playbook-setup/SKILL.md): プレイブックの取得、テーラリング、工程・ゲート・作業項目の状態管理
- [playbook-phase](./skills/engineering/playbook-phase/SKILL.md): プレイブックの一工程について、成果物の作成、レビュー、終了基準の評価までを進める
- [playbook-gate](./skills/engineering/playbook-gate/SKILL.md): フェーズゲート G0〜G6 の根拠を別のエージェントが確認し、判定者の決定を記録する
- [put-know](./skills/productivity/put-know/SKILL.md): 会話で得た学びをナレッジとして登録する (リポジトリは PR/MR、ローカルはファイル)。ユーザーが残すと決めたときだけ動く
- [get-know](./skills/productivity/get-know/SKILL.md): 貯めたナレッジを検索し、前にも同じ話があったかをすぐ答える
- [setup-know](./skills/productivity/setup-know/SKILL.md): ナレッジ系スキルの共通基盤 (保存先の設定、PR/MR での公開)
- [design-fundamentals](./skills/productivity/design-fundamentals/SKILL.md): 媒体・読み手に応じて原則と出典を選び、デザイン判断に使う
- [design-review](./skills/productivity/design-review/SKILL.md): レンダリングと測定をもとに、指摘と改善案をまとめ、依頼された修正を再検証する
- [marp-slides](./skills/productivity/marp-slides/SKILL.md): 要件・ストーリー・ページ構成を合意してから、Marp スライドを作成・検証する
- [article-draft](./skills/in-progress/article-draft/SKILL.md): 自分の作業から技術記事の下書きを手元に作り、別のエージェントが事実と文体を確かめる。投稿はしない (試作中)
- [doc-draft](./skills/in-progress/doc-draft/SKILL.md): 手順書、提案書、設計書、事務文書を材料から書き、別のエージェントが根拠と照合したうえで、Markdown と Word にする (試作中)
- [mail-digest](./skills/in-progress/mail-digest/SKILL.md): Gmail の受信メールから対応が要るものを選び、別のエージェントが原文と照合したうえで、重要度つきの Excel にする (試作中)
- [meeting-minutes](./skills/in-progress/meeting-minutes/SKILL.md): 会議の文字起こしやメモから、決定事項・TODO・未決事項を取り出し、原文と照合して議事録にする (試作中)
- [pr-write](./skills/in-progress/pr-write/SKILL.md): PR / MR の説明文を、テンプレートか読み手向けの構成で書く。略語と専門用語に説明を添え、必要なら Mermaid の図を入れ、差分と照合して GitHub、GitLab、Forgejo に投稿する (試作中)
- [work-report](./skills/in-progress/work-report/SKILL.md): Git・タスクノート・予定などの記録から週報・月報の下書きを作り、別のエージェントが記録と照合する。送信はしない (試作中)

デザインのルールは [カテゴリ別索引](./skills/productivity/design-fundamentals/references/index.md)、比較と検証は [デザインスキルの検証記録](./tests/design-skills/RESULTS.md) を参照。

## スクリプト

| コマンド | 内容 |
| --- | --- |
| `npm run check` | 全 `SKILL.md` の frontmatter を検証 (CI でも実行) |
| `npm run test:marp` | `marp-slides` の検証と見本のテスト。先に `npm ci --prefix skills/productivity/marp-slides` を実行する。Chrome が必要 (CI でも実行) |
| `npm test` | スキルに同梱したスクリプトのテスト (CI でも実行) |
| `npm run test:mail` | `mail-digest` の Excel 作成スクリプトのテスト。`uv` が必要 (CI でも実行) |
| `npm run test:doc` | `doc-draft` の検査と Word 作成のテスト。`uv` が必要 (CI でも実行) |
| `npm run list` | `SKILL.md` の一覧を表示 |
| `npm run link` | ローカルのスキルディレクトリへリンク |

## ライセンス

[MIT](./LICENSE)
