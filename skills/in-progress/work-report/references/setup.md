# 準備

## 必要なもの

- Node.js 20 以上と `git` 2.31 以上 (記録を集めるスクリプトが使う。追加のパッケージは要らない)
- 使うなら、カレンダーと Slack のコネクタ

## 個人設定

`~/.config/work-report/personal.md` に、次の見出しで書く。どれも省略できる。社内の情報が入るので、公開リポジトリには入れない。複数の端末で使うなら、非公開リポジトリに置いてこの場所へリンクする。

```markdown
# work-report の個人設定

## 出力先

/absolute/path/to/output

## 見る場所

- リポジトリの親ディレクトリ (--root): /absolute/path/to/git
- 個別のリポジトリ (--repo): /absolute/path/to/repo
- タスクノート (--tasks): /absolute/path/to/vault/TaskNotes/Tasks
- 自分の別名義 (--author): 12345+me@users.noreply.github.com
- エージェントの名義: Claude, Cursor Agent は自分の仕事に含める (--author)
- カレンダー: 使う (仕事用のカレンダーだけ)
- Slack: 使う (ダイレクトメッセージは見ない)

## 読み手と書式

- 週報の読み手は上長。技術の詳細は書かない。
- 書式を変えるときは、ここに見出しの並びを書く。

## 載せないもの

- 個人開発のリポジトリ
```

- `--root` は 3 階層下まで探す。worktree、`node_modules`、隠しディレクトリは見ない。同じリポジトリの複製が複数あれば、同じコミットは最初の一つにだけ出る。
- リポジトリごとの `user.email` は、書かなくても本人とみなす。`--author` には、それ以外の名義をメールアドレスか名前で足す。GitHub の画面でマージしたコミットは `users.noreply.github.com` の名義になることがある。
- 提出先ごとに載せる範囲が違うなら、提出先の名前を見出しにして分ける。
