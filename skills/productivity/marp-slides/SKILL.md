---
name: marp-slides
description: Use when the user asks for a Marp slide deck or a branded presentation in Markdown. Clarify the brief, gather sources, and get the storyline and per-slide plan approved before generating; then apply the design preset or supplied reference, render, and review the slides.
---

# Marp スライド作成

方向性を `plan.md` で合意してから、編集可能な Marp Markdown と指定形式のスライドを作る。コマンド中の `$SKILL` はこの SKILL.md があるディレクトリの絶対パスとする。

デザイン一覧の確認・登録・既定の変更だけの依頼は、[デザインプリセット](references/design-input.md#デザインプリセット) の手順で扱う。

## 進め方

| 段階 | 工程 | 残すもの |
| --- | --- | --- |
| 方向性を決める | 1 要件定義 → 2 情報収集・分析 → 3 ストーリー設計 → 4 スライド単位の設計 | `plan.md` |
| **承認ゲート** | ユーザーが `plan.md` の方向性を承認する | 承認の記録 |
| 作る・仕上げる | 5 デザイン・生成 → 6 レンダリング・品質検証 → 7 修正・納品 | `deck.md`、出力ファイル |

**承認を得るまで `presentation.yaml`・`deck.md` の作成、素材の生成、レンダリングを始めない。** 「スライドを作って」という依頼やヒアリングへの回答は、方向性の承認として扱わない。

次の場合だけ進め方を変える。

- **確認なしで最後まで作るよう明示された場合**: `plan.md` を作り、方向性の要約を伝えて続行する。枚数や見た目だけの「お任せ」は、その項目を任されたものとして扱い、ゲートは残す。
- **承認済みの構成がある場合**: 支給された構成を `plan.md` に写し、不足だけを確認する。構成を変えなければ再承認は求めない。
- **既存デッキの編集**: 誤字・配色・数値の差し替えなど、話の流れが変わらない編集は `plan.md` を作らず 5 から始める。主張、ページ構成、対象者が変わる編集は 1 から行い、変更点の承認を得る。

## 方向性を決める

1. **要件定義**: [デザインの選択順](references/design-input.md#デザインの選択順) で使うデザインを選び、[作成前のヒアリング](references/briefing.md) の項目を依頼文・添付資料・既存の設定で埋める。特定できず、任されてもいない項目はまとめて聞き、回答を待つ。[目的・テーマの選択表](references/selection.md) で目的とプリセットの候補を選ぶ。
2. **情報収集・分析**: [企画の進め方](references/planning.md#情報収集と分析) に沿って元資料やWeb情報を集める。事実と推測を分け、数値・日付・固有名詞を照合し、出典と参照箇所を記録する。
3. **ストーリー設計**: 全体の結論と論理展開を決める。[ストーリー設計](references/planning.md#ストーリー設計) の型と資料プリセットは出発点にする。章立てとページ範囲、[目次スライド](references/planning.md#目次スライド) の有無も決める。
4. **スライド単位の設計**: 各ページの結論、説明内容、表現形式、必要な画像・図表、参照元を決める。Skill ツールで `design-fundamentals` を呼び、情報設計に必要な項目を選ぶ。Skill ツールがない環境では登録済みの同名スキルを開き、未導入なら [Marp のデザインルール](references/design-rules.md) を使う。表現は [素材の選び方](references/visual-assets.md) と [レイアウト一覧](references/layouts/index.md) から選ぶ。

[plan.md のひな型](references/plan-template.md) を使って資料のディレクトリに保存する。

### 承認ゲート

[方向性の提示](references/planning.md#方向性の提示と承認) に沿って目次案を含む要約を会話に載せ、承認を求めてターンを終える。修正の指示だけなら `plan.md` を直し、変わった点を示して再び確認する。承認と明確な修正指示が一緒に届いたら、反映してそのまま進む。承認されたら `plan.md` の状態を「承認済み」に更新し、次へ進む。

## 作る・仕上げる

5. **デザイン・生成**: Node.js 22.18 以降を使い、依存が入っていなければ `npm ci --prefix "$SKILL"` を実行する。[設定例](examples/branded/presentation.yaml) を基に `presentation.yaml` を保存し、`resolve.ts --frontmatter` の出力を `deck.md` の先頭に置く。`plan.md` のページ順に、選んだレイアウトの `layout.yaml` と `slide.md` を使って実装する。素材は資料の `assets/` に同梱して出典を記録し、[図表の作り方](references/renderers.md) も必要に応じて参照する。発表用は補足と話す内容を Markdown の発表者ノートに書く。

   制作中に結論・ページ構成・根拠を変える必要が出たら、`plan.md` の変更案を示して承認を得る。文言の推敲やレイアウトの差し替えは `plan.md` に反映して続ける。
6. **レンダリング・品質検証**: PDF・PNG・PPTX 出力と検証には Chrome または Chromium を使う。標準の場所にない場合は `CHROME_PATH` に実行ファイルのパスを指定する。ユーザーが提供した既存ファイルは素材として読み、HTML とローカル素材へのアクセスを有効にするコマンドには確認済みの自作デッキを渡す。

   ```sh
   node "$SKILL/scripts/resolve.ts" ./presentation.yaml
   node "$SKILL/scripts/resolve.ts" ./presentation.yaml --frontmatter
   node "$SKILL/scripts/render.ts" ./deck.md --format pdf,png
   node "$SKILL/scripts/validate.ts" ./deck.md --config ./presentation.yaml
   ```

   対応する出力は `html,pdf,png,pptx`。既定は PDF と全ページの PNG。`png` を含めると `deck-previews/` に各ページ、`deck-contact-sheet.png` に全ページの一覧画像を保存する。PPTX は各ページが画像になり、PowerPoint 上で文字や図形を編集できない。HTML を共有する際は参照するローカル素材も一緒に渡す。

   `validate.ts` の結果、一覧画像、全ページの PNG を [品質チェックリスト](references/quality-checklist.md) で確認し、[レビュー](references/quality-checklist.md#レビューと修正の繰り返し) を行う。
7. **修正・納品**: 指摘を直し、再レンダリングと再検証を繰り返す。終了条件は [レビューと修正の繰り返し](references/quality-checklist.md#レビューと修正の繰り返し) に従う。`plan.md`・Markdown・素材・指定形式の出力パスを渡し、残った指摘と検証できなかった範囲を明示する。
