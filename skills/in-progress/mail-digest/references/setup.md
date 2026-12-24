# 準備

## 必要なもの

- Gmail を読めるコネクタ (`search_threads` と `get_thread`)
- `uv` (Excel を作るスクリプトが使う)

## 個人設定

`~/.config/mail-digest/personal.md` に、次の見出しで書く。どれも省略できる。差出人や利用サービスは個人情報なので、公開リポジトリには入れない。複数の端末で使うなら、非公開リポジトリに置いてこの場所へリンクする。

```markdown
# mail-digest の個人設定

## 出力先

/absolute/path/to/output

## 追加の基準

- 少額の目安は 1,000 円未満。

## 検索から外す差出人

宣伝だけを送ってくるアドレス。購入や予約の確認も届く差出人は、見落とすので入れない。

news@example.com, letter@example.org
```

## Gmail の操作を禁止する (推奨)

スキルの決まりだけに頼らず、書き込みのツールを設定で止める。Claude Code では、使うプロジェクトの `.claude/settings.json` の `permissions.deny` に入れる。ツール名の前半はコネクタによって変わる。

```json
{
  "permissions": {
    "deny": [
      "mcp__claude_ai_Gmail__send_message",
      "mcp__claude_ai_Gmail__reply",
      "mcp__claude_ai_Gmail__forward",
      "mcp__claude_ai_Gmail__create_draft",
      "mcp__claude_ai_Gmail__update_draft",
      "mcp__claude_ai_Gmail__delete_draft",
      "mcp__claude_ai_Gmail__trash_message",
      "mcp__claude_ai_Gmail__trash_thread",
      "mcp__claude_ai_Gmail__untrash_message",
      "mcp__claude_ai_Gmail__untrash_thread",
      "mcp__claude_ai_Gmail__label_message",
      "mcp__claude_ai_Gmail__label_thread",
      "mcp__claude_ai_Gmail__unlabel_message",
      "mcp__claude_ai_Gmail__unlabel_thread",
      "mcp__claude_ai_Gmail__update_message_labels",
      "mcp__claude_ai_Gmail__apply_sensitive_message_label",
      "mcp__claude_ai_Gmail__apply_sensitive_thread_label",
      "mcp__claude_ai_Gmail__mark_message_spam",
      "mcp__claude_ai_Gmail__mark_thread_spam",
      "mcp__claude_ai_Gmail__unmark_message_spam",
      "mcp__claude_ai_Gmail__unmark_thread_spam",
      "mcp__claude_ai_Gmail__create_label",
      "mcp__claude_ai_Gmail__update_label",
      "mcp__claude_ai_Gmail__delete_label"
    ]
  }
}
```

## 検品役の道具を絞る (推奨)

`~/.claude/agents/mail-checker.md` を次の内容で作ると、検品役が使える道具をファイルの読み取りとメールの閲覧だけに絞れる。作った直後は、セッションを開き直すまで読み込まれない。

```markdown
---
name: mail-checker
description: mail-digest スキルの検品役。渡された checker.md に従い、判定 JSON を Gmail の原文と照合する。修正はしない。
tools: Read, mcp__claude_ai_Gmail__get_thread
---

渡された checker.md を最初に読み、その指示に従って検品してください。
```
