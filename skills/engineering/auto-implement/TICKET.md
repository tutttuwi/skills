# チケットの読み書き

## どこを使うか

| チケット | 読み書きの方法 |
| --- | --- |
| GitHub Issues | `gh issue view <URL> --json title,body,comments,labels,state,url` (`--comments` だけでは本文が出ない) / `gh issue comment <URL> --body-file <本文>` |
| GitLab Issues | `glab issue view <番号>` で本文、`--comments` を付けてコメント / `glab issue note <番号> --message "$(cat <本文>)"` |
| Jira, Linear, Notion など | つながっている MCP ツール、または対応するスキル |
| ローカルの Markdown | 下の「ローカルの Markdown に書くとき」 |
| 会話の依頼文だけ | 書き込み先がないので、PR / MR の「背景と要件」に依頼内容を書く |

書き込めないとき (権限がない、ツールがつながっていない) は、書くはずだった本文をユーザーに渡し、書けていないことを報告する。

チケットを渡されて実装を頼まれたときは、対応状況のコメントを書くことまでが依頼に含まれる。本文の書き換え、担当者やステータスの変更、クローズは、頼まれたときだけ行う。

### ローカルの Markdown に書くとき

- 元の作業ツリーのファイルは変えない。実装方針は先に会話へ出し、worktree を作ってから、その中のファイルに `## 対応記録` として書く。
- 記録は実装と同じブランチにコミットし、同じ PR / MR に含める。PR / MR の URL は、作成後に追加のコミットで書く。
- ファイルがベースブランチにまだなければ、worktree に同じパスで置き、最初のコミットに含める。

## 何を書くか

コメントは一つにまとめ、進むたびに更新する。質問だけは、通知が届くように別のコメントで書く。更新できるように、先頭に目印を置く。

```markdown
<!-- auto-implement:status -->
## 対応状況: <方針決定 / 実装中 / レビュー中 / マージ待ち / 確認待ち>

**PR / MR**: <URL。作成前は「作成前」>

### 実装方針
<要点。推測で決めたことと根拠を含む>

### 結果
<実装したこと、検証結果、未確認のこと>

### 確認してほしいこと
<人間の判断が必要な点と、該当するスレッドの URL。なければ「なし」>
```

GitHub で更新する例:

```bash
gh api "repos/<owner>/<repo>/issues/<番号>/comments" --paginate \
  -q '.[] | select(.body | startswith("<!-- auto-implement:status -->")) | .id'
gh api -X PATCH "repos/<owner>/<repo>/issues/comments/<ID>" -F body=@<本文>
```

GitLab は `glab api` で `projects/<ID>/issues/<番号>/notes/<note_id>` を PUT する。更新できないチケットでは、新しいコメントを足す。

公開されているチケットには、社外に出せない情報を書かない。
