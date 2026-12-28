# GitHub と GitLab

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

### 複数あるとき

名前と中身から、変更の種類 (不具合、機能、リリースなど) に合うものを選ぶ。決められなければ聞く。選んだものを報告に書く。

## 改行

| 書き方 | GitHub の PR | GitLab の MR |
| --- | --- | --- |
| 改行 1 つ | **改行される** | **つながる** |
| 空行 | 段落が分かれる | 段落が分かれる |
| 行末に `\` | 改行される | 改行される |

- GitHub では、80 字などで折り返して書くと、文の途中で改行されて読みにくい。一文の途中で改行しない。
- GitLab では、行を分けたつもりの文が 1 行につながる。分けたいところは空行か箇条書きにする。
- `<details>` の中に Markdown を書くときは、`<summary>` の行の後と `</details>` の前に空行を入れる。

## すでにある PR / MR を読む

URL を渡されたときは、今のブランチではなく、その PR / MR から取る。

```bash
gh pr view <URL> --json number,title,body,author,baseRefName,headRefName,isDraft,commits,closingIssuesReferences
gh pr diff <URL>

glab mr view <番号> --repo <グループ>/<プロジェクト> --output json
glab mr diff <番号> --repo <グループ>/<プロジェクト>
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
```

- 画像は CLI では添付できない。手元の画像を見せたいときは、投稿した後に画面から貼ってもらうよう、場所を示して頼む。
- フォークからの PR では、送り先のリポジトリを `--repo` で指定する。
- CLI がないかログインしていないときは、鍵を探し回らない。本文のファイルを渡し、ログインを頼む。
