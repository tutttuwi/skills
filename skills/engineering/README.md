# Engineering

日常のコード作業で使うスキル。

## User-invoked

人間が打ったときだけ動く (`disable-model-invocation: true`)。

- [playbook-autopilot](./playbook-autopilot/SKILL.md): 企画構想からリリースまでを、[pmbok-dev-playbook](https://github.com/tutttuwi/pmbok-dev-playbook) の工程とゲートに沿って、エージェントとスキルを起動しながら自動で進める。

## Model-invoked

モデルもユーザーも起動できる。

- [app-improve](./app-improve/SKILL.md): 既存アプリの不具合と改善点を自分で探し、確かめて選別し、段階ごとのレビューを経て PR/MR まで進める。仕様の判断が要る改善は提案で止める。
- [auto-implement](./auto-implement/SKILL.md): チケットなどの情報から、要件の確認、worktree での実装、PR/MR の作成、チケットとの相互リンク、レビュー対応までを自律的に進める。
- [review-loop](./review-loop/SKILL.md): 実装者とは別のエージェントが PR/MR をレビューし、サマリ 1 件と指摘ごとのスレッドを投稿する。人間の確認が必要な点だけが残るまで、修正と再レビューを繰り返す。
- [playbook-setup](./playbook-setup/SKILL.md): プレイブックの取得、テーラリング、工程・ゲート・作業項目の状態管理。
- [playbook-phase](./playbook-phase/SKILL.md): プレイブックの一工程について、成果物の作成、レビュー、終了基準の評価までを進める。
- [playbook-gate](./playbook-gate/SKILL.md): フェーズゲート G0〜G6 の根拠を別のエージェントが確認し、判定者の決定を記録する。

## 関係

```text
playbook-autopilot ─┬─ playbook-setup    (状態管理)
                    ├─ playbook-phase ─┬─ auto-implement ── review-loop
                    │                  └─ review-loop
                    └─ playbook-gate

app-improve ─┬─ auto-implement
             └─ review-loop
```

`app-improve`、`auto-implement`、`review-loop` は、プレイブックを使わないリポジトリでも単独で使える。

GitHub では `gh`、GitLab では `glab` のログインが必要。スクリプトの実行には Node.js 20 以上を使う。
