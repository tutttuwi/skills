---
name: marp-slides
description: Use when the user asks for a Marp slide deck or a branded presentation in Markdown. Apply the design preset or supplied reference, clarify missing briefing details, select visual assets for the story, and check the rendered slides.
---

# Marp スライド作成

確認済みの目的とブランドに沿って、編集可能な Marp Markdown と指定形式のスライドを作る。コマンド中の `$SKILL` はこの SKILL.md があるディレクトリの絶対パスとする。

デザイン一覧の確認・登録・既定の変更は、[デザインプリセット](references/design-input.md#デザインプリセット) の手順で扱う。

1. **構成や本文を書く前に**、[デザインの選択順](references/design-input.md#デザインの選択順) に従い、指定デザイン、プロジェクトの見本、または登録済みの既定デザインを選ぶ。[作成前のヒアリング](references/briefing.md) の項目を、依頼文・添付資料・既存の設定と選んだデザインで埋める。今回の資料に当てはまる項目で、文脈から特定できず、選択も任されていないものはまとめて聞き、回答を待つ。
2. [目的・テーマの選択表](references/selection.md) で目的とプリセットを選ぶ。Skill ツールで `design-fundamentals` を呼び、スライドの情報設計・余白・文字組みから必要な項目を選ぶ。Skill ツールがない環境では、登録済みの同名スキルを開く。未導入の場合は [Marp のデザインルール](references/design-rules.md) で構成を進める。テーマやレイアウトの明示指定を優先し、プリセットは構成の出発点にする。
3. ページごとに主役と読み順を決め、視覚素材で何が伝わりやすくなるか考える。[素材の選び方](references/visual-assets.md) で写真・イラスト・同梱アイコン・図解の使いどころと調達方法を確認し、[レイアウト一覧](references/layouts/index.md) の `layout.yaml` と `slide.md` で配置を決める。発表用は補足を発表者ノートに回し、投影面と全体の流れを推敲する。
4. Node.js 22.18 以降を使い、依存が入っていなければ `npm ci --prefix "$SKILL"` を実行する。[設定例](examples/branded/presentation.yaml) を基に `presentation.yaml` を保存し、`resolve.ts --frontmatter` の出力を `deck.md` の先頭に置く。使う素材は資料の `assets/` に同梱し、出典を記録する。[図表の作り方](references/renderers.md) も必要に応じて参照する。数値と事実は根拠を確認し、不明な内容を明示する。
5. PDF・PNG・PPTX 出力と検証には Chrome または Chromium を使う。標準の場所にない場合は `CHROME_PATH` に実行ファイルのパスを指定する。ユーザーが提供した既存ファイルは素材として読み、HTML とローカル素材へのアクセスを有効にするコマンドには確認済みの自作デッキを渡す。

   ```sh
   node "$SKILL/scripts/resolve.ts" ./presentation.yaml
   node "$SKILL/scripts/resolve.ts" ./presentation.yaml --frontmatter
   node "$SKILL/scripts/render.ts" ./deck.md --format pdf,png
   node "$SKILL/scripts/validate.ts" ./deck.md --config ./presentation.yaml
   ```

   対応する出力は `html,pdf,png,pptx`。既定は PDF と全ページの PNG。PPTX 指定時は通常の Marp 出力が画像ベースであることを伝える。HTML を共有する際は参照するローカル素材も一緒に渡す。
6. [品質チェックリスト](references/quality-checklist.md) に沿って `validate.ts` の結果と全 PNG を確認する。Skill ツールで `design-review` を呼び、同じ出力と検証結果を渡して改善箇所を確認する。ツールがない場合は登録済みの同名スキルを開く。未導入ならチェックリストで評価を続ける。必要な箇所を直して再レンダリングし、Markdown・素材・指定形式の出力パスを渡す。検証できなかった範囲は明示する。
