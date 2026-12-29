# GitHub、GitLab、Forgejo

## 投稿先を見分ける

自分で立てたサーバーは、ホスト名では分からない。PR / MR の URL の形か、サーバーの応答で見分ける。

| 投稿先 | URL の形 | 確かめ方 |
| --- | --- | --- |
| GitHub | `/pull/<番号>` | `gh auth status` に載っている |
| GitLab | `/-/merge_requests/<番号>` | `glab auth status` に載っている |
| Forgejo | `/pulls/<番号>` | `curl -s https://<ホスト>/api/forgejo/v1/version` が版を返す |

Gitea も `/pulls/<番号>` だが、上の応答は 404 になる。Gitea では確かめていないので、本文を書いて渡すところで止まる。

## テンプレートの探し方

利用者かリポジトリの文書 (`AGENTS.md`、`CLAUDE.md`、`CONTRIBUTING`) に指定があれば、それを使う。

### GitHub

リポジトリのものも、組織の共通のものも、まとめて取れる。返ってくるのは JSON なので、名前を見て選び、本文だけをファイルに保存する。

```bash
Q='query($o:String!,$n:String!){repository(owner:$o,name:$n){pullRequestTemplates{filename body}}}'
gh api graphql -f o=<owner> -f n=<repo> -f query="$Q" --jq '.data.repository.pullRequestTemplates[].filename'
gh api graphql -f o=<owner> -f n=<repo> -f query="$Q" \
  --jq '.data.repository.pullRequestTemplates[] | select(.filename == "<名前>") | .body' > <テンプレート.md>
```

API を使えないときは、既定のブランチの `.github/`、ルート、`docs/` にある `pull_request_template.md` と、`PULL_REQUEST_TEMPLATE/` の中を見る。大文字と小文字は区別されない。

```bash
git ls-tree -r --name-only origin/<既定のブランチ> | grep -iE '(^|/)pull_request_template(\.[a-z]+$|/)'
```

先頭が `---` で囲まれた設定 (フロントマター) なら、本文には入れない。

組織やアカウントの共通のテンプレート (`.github` リポジトリにあるもの) しかなく、最近の PR が使っていないなら、使うかを利用者に聞く。リポジトリ自身にあるものは、聞かずに従う。

```bash
gh pr list --state merged --limit 5 --json number,title,body   # 最近の PR の書き方
```

### GitLab

```bash
glab api "projects/:id" | jq -r '.merge_requests_template // empty'                          # プロジェクトの設定にある既定のもの
glab api "projects/:id/templates/merge_requests" | jq -r '.[].name'                          # 名前の一覧
glab api "projects/:id/templates/merge_requests/<名前>" | jq -r .content > <テンプレート.md>   # 中身
```

- 既定の優先順は、プロジェクトの設定、親グループの `Default.md`、リポジトリの `.gitlab/merge_request_templates/Default.md`。
- `%{all_commits}`、`%{source_branch}` などの変数は、画面から作ったときに置き換わる。CLI で渡すなら、自分で値を書く。
- `/assign` や `/label` で始まる行は、投稿すると実行されることがある。消さずに残し、何が起きるかを投稿の前に利用者へ伝える。

### Forgejo

テンプレートを取る API はない。既定のブランチにあるファイルを見る。

```bash
git ls-tree -r --name-only origin/<既定のブランチ> | grep -E '^((\.(forgejo|gitea|github)|docs)/)?(PULL_REQUEST_TEMPLATE|pull_request_template)\.(md|ya?ml)$'
git show origin/<既定のブランチ>:<見つかったファイル> > <テンプレート.md>
```

- 使われるのは 1 つだけ。ルート、`.forgejo/`、`.gitea/`、`.github/`、`docs/` の順に探し、最初に見つかったものを使う。同じ場所では、大文字の名前、`.md`、`.yaml`、`.yml` の順。`.gitlab/` は見ない。
- 先頭の設定 (フロントマター) は本文に入れない。`title` があればタイトルの先頭に、`labels` があればラベルに使う。
- `.yaml` / `.yml` はフォーム形式。画面から作ると、欄ごとに `### <label>` の見出しが付いた本文になる。同じ形の `.md` を作り、テンプレートとして使う。`checkboxes` の選択肢は `- [ ] <label>` と書く。`type: markdown` の欄は案内なので、`visible` に `content` がなければ入れない。

### 複数あるとき

名前と中身から、変更の種類 (不具合、機能、リリースなど) に合うものを選ぶ。決められなければ聞く。選んだものを報告に書く。

## 改行

| 書き方 | GitHub と Forgejo の PR | GitLab の MR |
| --- | --- | --- |
| 改行 1 つ | **改行される** | **つながる** |
| 空行 | 段落が分かれる | 段落が分かれる |
| 行末に `\` | 改行される | 改行される |

- GitHub と Forgejo では、80 字などで折り返して書くと、文の途中で改行されて読みにくい。一文の途中で改行しない。
- Forgejo は、サーバーの設定 (`ENABLE_HARD_LINE_BREAK_IN_COMMENTS`) で変えられる。初期値では改行される。
- GitLab では、行を分けたつもりの文が 1 行につながる。分けたいところは空行か箇条書きにする。
- `<details>` の中に Markdown を書くときは、`<summary>` の行の後と `</details>` の前に空行を入れる。

## すでにある PR / MR を読む

URL を渡されたときは、今のブランチではなく、その PR / MR から取る。

```bash
gh pr view <URL> --json number,title,body,author,baseRefName,headRefName,isDraft,commits,closingIssuesReferences
gh pr diff <URL>

glab mr view <番号> --repo <グループ>/<プロジェクト> --output json
glab mr diff <番号> --repo <グループ>/<プロジェクト>

# Forgejo: 公開リポジトリなら、ログインしなくても取れる
curl -s "https://<ホスト>/api/v1/repos/<owner>/<repo>/pulls/<番号>"           # title、body、user、base.ref、head.ref、draft
curl -s "https://<ホスト>/api/v1/repos/<owner>/<repo>/pulls/<番号>/commits"
curl -sL "https://<ホスト>/<owner>/<repo>/pulls/<番号>.diff"
# Forgejo: 非公開リポジトリなら、その手元のコピーの中で動かす
fj pr view <番号> body
fj pr view <番号> diff
fj pr view <番号> commits
```

## 投稿

本文は必ずファイルで渡す。コマンドに直接書くと、バッククォートや `$` が壊れる。

```bash
# GitHub
gh pr view --json number,url,title,body,isDraft              # 今のブランチの PR
git push -u origin <ブランチ>
gh pr create --base <ベース> --head <ブランチ> --title "<タイトル>" --body-file <本文> [--draft]
gh api -X PATCH "repos/<owner>/<repo>/pulls/<番号>" -f title="<タイトル>" -F body=@<本文> -q .html_url
gh pr view <番号> --json body -q .body                       # 投稿した本文を確かめる

# GitLab
glab mr view --output json
git push -u origin <ブランチ>
glab mr create --source-branch <ブランチ> --target-branch <ベース> --title "<タイトル>" --description "$(cat <本文>)" --yes [--draft]
glab mr update <番号> --title "<タイトル>" --description "$(cat <本文>)"

# Forgejo (fj は Forgejo を操作するコマンド)
fj pr view                                                   # 今のブランチの PR
git push -u origin <ブランチ>
fj pr create --base <ベース> --head <ブランチ> --body-file <本文> "<タイトル>"
fj pr edit <番号> title -- "<タイトル>"
fj pr edit <番号> body -- "$(cat <本文>)"
fj pr view <番号> body                                       # 投稿した本文を確かめる
```

- Forgejo の下書きは、タイトルの先頭に `WIP: ` を付けて表す。外すと下書きでなくなるので、タイトルを直すときに消さない。
- Forgejo では、`fj pr edit` の `title` と `body` に値を渡し忘れると、編集画面が開いて止まる。
- 取り直した本文の改行は CRLF のことがある。手元と比べる前に `tr -d '\r'` でそろえる。

- 画像は CLI では添付できない。手元の画像を見せたいときは、投稿した後に画面から貼ってもらうよう、場所を示して頼む。
- フォークからの PR では、送り先のリポジトリを `--repo` で指定する。
- CLI (`gh`、`glab`、`fj`) がないかログインしていないときは、鍵を探し回らない。本文のファイルを渡し、ログインを頼む。
