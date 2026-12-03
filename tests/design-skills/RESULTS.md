# デザインスキルの検証記録

実施日 2026-12-03。macOS arm64、Node.js 26.8.1、Chrome 158.0.8127.91。Chrome の画面幅は通常1280 CSS px、狭幅の文字組みは375 CSS px。スライドの比較は `paper-ink`、1280×720、架空の施設運営データで実施した。

## 既存構成を調査した結果

| 確認範囲 | 見つかった責務と実装判断 |
| --- | --- |
| [AGENTS.md](../../AGENTS.md)・[起動方式](../../.agents/invocation.md)・[雛形](../../templates/skill/SKILL.md)・README | 両スキルは雛形から作成し、モデル呼び出し可とした。スキル単位でリンクする現行方式に合わせる。スキル間はインストール名で解決し、各スキル内の補助ファイルを相対参照する。 |
| [package.json](../../package.json)・[一覧](../../scripts/list-skills.sh)・[リンク](../../scripts/link-skills.sh)・[CI](../../.github/workflows/check.yml) | 既存の YAML 依存を構造・リンク検証に利用する。CIは既存のfrontmatter検証に構造検証を追加する。Chromeでの出力比較には Marp の依存を再利用する。 |
| [Marpの手順](../../skills/productivity/marp-slides/SKILL.md)・[デザインルール](../../skills/productivity/marp-slides/references/design-rules.md)・[品質リスト](../../skills/productivity/marp-slides/references/quality-checklist.md) | 見出し、余白、色、図解の汎用判断は移管し、台割、投影時の寸法、Marpディレクティブ、出力と単体導入時の確認を残す。 |
| [レイアウト](../../skills/productivity/marp-slides/references/layouts/index.md)・[目的とテーマ](../../skills/productivity/marp-slides/references/selection.md)・[ブランドと用途](../../skills/productivity/marp-slides/references/briefing.md)・[デザインプリセット](../../skills/productivity/marp-slides/references/design-presets.yaml) | 170のレイアウト、18の目的、11テーマ、3ブランド、4用途プリセットと個別デザイン設定を既存のまま使う。汎用側は選択の根拠を持ち、具体的なMarpテンプレートは既存カタログに置く。 |
| [設定解決](../../skills/productivity/marp-slides/scripts/resolve.ts)・[出力](../../skills/productivity/marp-slides/scripts/render.ts)・[検証](../../skills/productivity/marp-slides/scripts/validate.ts)・[カタログ](../../skills/productivity/marp-slides/scripts/catalog.ts)・[既存の作例](../../skills/productivity/marp-slides/examples/design-reference/deck.md) | CLI・設定形式はそのまま使う。Chromiumによるページ数、寸法、要素の外枠や画像欠損の確認を再利用し、意味・コントラスト・見た目は別途確認する。 |

[Agent Skills 公式仕様](https://agentskills.io/specification) のフロントマター、相対参照、段階的な読み込みを確認した。リポジトリのGitHubページは調査用Webツールで取得できなかったため、設定されたGitリモートとローカルチェックアウトを調査に使った。

## 出典と知識の形式

[出典台帳](../../skills/productivity/design-fundamentals/references/sources.yaml) は本文を確認した85件、本文未確認の7件。公開資料の下層ページやPDFの該当節を調べ、ルールでは確認済みIDを使った。規格、公式解説、実務上の推奨・事例を区別し、数値は適用条件つきで再構成した。著作物の画像・文章・有料素材を転載せず、比較例は自作した。

未確認は Refactoring UI購入版、パワポ研有料テンプレート、名古屋大学附属図書館の認証付き動画、デジタル庁ガイドの代替テキスト、Material Design 3の直接ページ3件。デジタル庁の正式版PDF、名古屋大学の公開資料、Android DevelopersのMaterial 3公式解説は別の確認済み資料として記録した。本文を読めても記事の再利用条件を特定できなかったものは台帳に明記した。

ルールはカテゴリ別YAMLにした。Markdownより列挙値や出典参照を検証しやすく、既存の YAML 依存で読めるため。検索の入口、比較例、レビュー手順は Markdown と HTML で管理する。

## 再現

リポジトリのルートで実行する。Chrome が標準の場所にない場合は `CHROME_PATH` に指定する。この検証では実際のユーザーのスキルディレクトリを変更せず、比較出力は一時ディレクトリに書く。

```sh
npm ci
npm run check
npm run list
npm run link -- --dry-run
npm run link -- --dry-run all
node tests/design-skills/check.mjs
npm ci --prefix skills/productivity/marp-slides
npm --prefix skills/productivity/marp-slides run check
node tests/design-skills/render.mjs
```

[手動ケース](cases.md) は依頼文・入力素材と確認点を含む。既定のチェックでは出典URLの書式、確認済みの出典参照、ルールの列挙値・ID、起動メタデータとローカルリンクを検査する。URLの到達性は調査時の確認を台帳に記録する。

## 成果物の比較

| ケース・ルール | 実測・目視結果 |
| --- | --- |
| 1. 過密なスライド · INF-02、PRN-05 | [修正前](evidence/dense-before.png) と [修正後](evidence/dense-after.png) を同一条件で出力。本文は空白を除き440→127字。220件中4件、1.8%、2.0%以下、開始日、2営業日連続の条件を表示に残し、補足を発表者ノートへ移した。機械検証は両方とも通過し、表示の改善は比較画像で確認した。 |
| 2. 近接・整列 · PRN-01、PRN-02 | ラベルと値の間隔が20→2 CSS px、項目間は0→22 CSS px。左端のずれが21→0 CSS px。 |
| 3. コントラストのレビュー · ACC-01 | Chromeの描画で前景・背景の色を取得。通常文字の白地で2.52:1。悪い例のみの独立入力で、別コンテキストも4.5:1の基準と改善案を特定した。 |
| 4. 棒グラフ · DAT-02 | 84件と92件の棒を比較。80件起点では長さ64対192、ゼロ起点では168対184（SVGの単位）。値のラベルと共通起点、描画後の棒の比も照合した。悪い例だけの入力からも別コンテキストが過大表示を指摘した。 |
| 5. 新規 Marp 生成 · INF-02、TYP-06、LAY-07 | [別コンテキストの新規生成結果](evidence/fresh-deck.png)。[原稿](evidence/fresh-deck.md) と [設定](evidence/fresh-presentation.yaml) を保存。初回の目視で文末「す。」の孤立を検出し、判断条件を保って文を短縮。再レンダリングで孤立の解消と意味の保持を確認した。既存のデザイン見本3枚もHTML・PNG・PDF出力と境界検証を通過。 |
| 6. ブランドとアクセシビリティ · ACC-01 | ブランド青の枠を維持し、通常文字を青系の濃色に変更。比較見本では2.52:1→8.10:1。別解としてブランド青そのものを白地の文字に使うと6.97:1。 |
| 7. 和文と英数字の混在 · TYP-05 | `Shipping API` に `lang="en"` を付けた。375 CSS pxで `250 ms` が同じ行に収まることを確認。和文と欧文の見え方はブラウザー画像で比較した。 |
| 追加. ダイアログの操作 · ACC-03〜06 | 375 CSS pxの[操作例](fixtures/keyboard.html)で Tab → 起動ボタン、Enter → ダイアログ内の閉じるボタン、Esc → 元のボタンへのフォーカス復帰を確認。対象の寸法は24×24 CSS px以上で、フォーカスが画面内にあり、アウトラインが有効だった。Chromeのアクセシビリティツリーで名前・役割・フォーカス・モーダル状態を照合し、タッチエミュレーションで開閉を確認した。[ダイアログの描画結果](evidence/keyboard-dialog.png) |

## 起動と確認範囲

- 別コンテキストで、実装済みのメタデータとスキル文書を読ませた。レビュー依頼では `design-review` と台帳、生成依頼では `marp-slides` から2つのデザインスキルを選んだ。誤字修正と翻訳ではデザインスキルを選ばなかった。監査では ACC・DAT、生成では INF・LAY・TYP と関連する色の項目を読み、カテゴリを限定できた。
- ネイティブCLIを使った追加検証では、シンボリックリンク経由での起動・参照を実際のイベントログで確認した。クライアントごとの結果と未確認項目、既存Marp依存関係の監査結果も記録した。[追加検証の記録](native-clients.md)
- PDFタグの適合、スクリーンリーダーによる音声出力、実機でのタッチ操作、全媒体の各ルールは未検証。WCAGへの適合評価には、成果物ごとに適用される他の達成基準も確認する必要がある。

## 今後の拡張

Web・モバイル・文書・図解・グラフの媒体別スキルは、実装・検証手順のまとまりができた段階で追加する。ルールIDと出典は共通台帳を参照し、デザインシステムやブランドのトークンと導入手順は媒体別の側で扱う。次の検証対象は実機と支援技術での操作、および未確認のクライアント動作。
