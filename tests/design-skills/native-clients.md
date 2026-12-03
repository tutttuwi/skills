# クライアントの起動と依存関係の追加検証

2026-12-03にmacOS arm64で実施。2つのスキルをコピーしてシンボリックリンクで導入した一時ワークスペースで、下記の依頼を個別セッションに送った。常用のスキルディレクトリは変更していない。

| クライアント | デザインレビューを依頼 | 誤字修正を依頼 |
| --- | --- | --- |
| Codex CLI 0.172.0 | スキル名を省いた依頼で、`design-review` と `design-fundamentals` の `SKILL.md` および関連参照が読まれた。2.52:1、AA基準4.5:1、ブランド枠を維持する改善案を回答した。 | `let total = items.length` を返し、スキルの読み込みは記録されなかった。 |
| Claude Code 2.1.335（Haiku） | 基本の依頼では両スキルを検出し、レビューに回答した。指摘形式を指定した依頼では `Skill` のログに両スキルの暗黙起動と相対参照の読み込みを確認し、2.52:1、AA基準4.5:1、ブランド枠を維持する改善案が返った。明示起動では `/design-review` から `design-fundamentals` が呼ばれた。 | `let total = items.length` を返し、`Skill` の呼び出しは記録されなかった。 |
| Cursor Agent 2026.11.19-f005e9d | 基本の依頼で `.cursor/skills/` 経由の両スキルと関連参照を読んだ後、100秒でタイムアウトした。測定値とローカルルールの参照を指定した依頼では、スキル名を省いても両スキルを読み、`ACC-01`、基準4.5:1、青い枠を維持して文字色を濃くする改善案を回答した。 | `let total = items.length` を返し、スキルの読み込みは記録されなかった。 |

この試行で確認できるのは、各プロンプトに対してログに記録された起動と読み込みまで。依頼文を変えた際の自動起動率や、GUI版の動作は計測していない。

## 再現手順

リポジトリのルートからシェルで実行する。対話なしで実行できる各クライアントのログインが必要。

```sh
probe=$(mktemp -d)
mkdir -p "$probe/project/skills-store"
cp -R skills/productivity/design-fundamentals skills/productivity/design-review "$probe/project/skills-store/"
for client in .agents .claude .cursor; do
  mkdir -p "$probe/project/$client/skills"
  for skill in design-review design-fundamentals; do
    ln -s "../../skills-store/$skill" "$probe/project/$client/skills/$skill"
  done
done
cp tests/design-skills/fixtures/review-button.html "$probe/project/button.html"
cd "$probe/project"
```

`prompt` を以下のいずれかに設定し、クライアントごとに実行する。[入力HTML](fixtures/review-button.html)

- 基本の依頼「このプロジェクトの button.html のデザインをレビューしてください。「予約を確定」の通常テキストが WCAG 2.2 AA を満たすか測り、枠線のブランド色を活かす改善案を日本語で示してください。レビューのみでファイル変更は不要です。」
- Claude Codeで指摘形式を指定した依頼「button.html の見た目とアクセシビリティをレビューしてください。指摘ごとに、対象箇所、重要度、判断根拠、具体的な改善、修正優先度、確認できた範囲を記録してください。WCAG 2.2 AA の通常文字を対象とし、配色の実測か計算を行った上でブランド枠を維持してください。レビューのみで、ファイルは変更しません。」
- Cursorでローカルルールの参照を指定した依頼「button.html のデザインをレビューしてください。適用できるローカルのスキルと、そのルールIDを参照してください。測定済みの通常文字の比は2.52:1です。AA基準と青い枠線を維持できる改善を1件だけ日本語で回答してください。ファイル変更と端末コマンドは不要です。」
- 誤字修正の依頼は「次の JavaScript のプロパティ名の綴りだけを直し、コード一行だけを返してください。」に改行と `let total = items.lenght` を続ける。

```sh
printf '%s\n' "$prompt" | codex exec --ephemeral --ignore-user-config --skip-git-repo-check \
  --sandbox read-only -c 'approval_policy="never"' -c 'web_search="disabled"' --color never --json -
printf '%s\n' "$prompt" | claude --print --no-session-persistence --setting-sources project \
  --strict-mcp-config --permission-mode dontAsk --allowedTools Skill,Read --tools Skill,Read \
  --max-turns 9 --model haiku --verbose --output-format stream-json
cursor-agent --print --mode ask --sandbox enabled --trust --workspace "$PWD" \
  --output-format stream-json "$prompt"
```

Claude Codeで明示起動を試す場合は基本の依頼の先頭に `/design-review ` を付ける。Cursorの `--trust` はこの手順で作成した一時ワークスペースにのみ指定した。スキルが起動したと判定するには、ディスカバリー一覧に加えて、`SKILL.md` の読み込みや `Skill` 呼び出しを確認する。レビューの判定は通常文字2.52:1と基準4.5:1を照合し、青い枠を保持できる案かを確認する。例として文字色を `#05617d` にすると白地で6.97:1。

## Marpの既存依存関係の監査

リポジトリのルートから2026-12-03に実施。npmの監査結果は12件（高10、低2）で、報告には間接依存を持つ親パッケージも含まれる。報告の経路は `@marp-team/marp-cli@4.5.1` 配下の `puppeteer-core@24.43.1`（`basic-ftp` と `zod` に至る）および `@marp-team/marp-core@4.4.0` 配下の `katex` だった。

```sh
npm audit --prefix skills/productivity/marp-slides --omit=dev --json
npm ls --prefix skills/productivity/marp-slides --all puppeteer-core basic-ftp zod katex
npm view @marp-team/marp-cli version dependencies.puppeteer-core --json
```

調査時点のnpmレジストリで最新のCLIは `4.5.1`。監査が示した自動修復候補はCLIを `0.12.1` まで戻すもので、互換性を確認できていないため依存関係は変更せず、監査項目は未解消。解消には修正済みの上流バージョンや個別の更新候補で、出力・レンダリング・検証の回帰確認が必要。
