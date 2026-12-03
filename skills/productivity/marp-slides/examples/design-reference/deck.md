---
marp: true
theme: paper-ink
size: 16:9
lang: ja
paginate: true
title: 共用作業室の工具の返却
style: |
  section .tool-board {
    margin: 0;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 18px;
  }
  section .tool-slot {
    padding: 22px 18px 18px;
    text-align: center;
    border: 1px solid var(--line);
    background: var(--surface);
  }
  section .tool-slot.missing {
    border: 2px dashed var(--accent);
    color: var(--accent);
  }
  section .tool-slot svg { display: block; margin: 0 auto 14px; }
  section .tool-slot h3 { margin: 0; font: inherit; font-weight: 700; color: inherit; }
  section .tool-slot small { display: block; margin-top: 8px; color: inherit; }
  section .board-note { margin-top: 27px; }
  section .roles { margin: 14px 0 26px; }
  section .roles > div {
    display: grid;
    grid-template-columns: 260px minmax(0, 1fr);
    gap: 26px;
    border-top: 1px solid var(--line);
    padding: 24px 0;
  }
  section .roles > div:last-child { border-bottom: 1px solid var(--line); }
  section .roles dt { font-style: normal; font-weight: 700; color: var(--accent); }
  section .roles dt, section .roles dd { margin: 0; }
---

<!-- _class: cover -->
<!-- _paginate: false -->

<p class="location">共用作業室</p>

# 借りた工具を、<br>同じ場所へ。

返却先は入口右側の工具棚です。

---

## 空いている枠で、貸出中の工具が分かる

<div class="tool-board" role="group" aria-label="工具棚の置き場所と貸出状況の例">
  <div class="tool-slot">
    <svg aria-hidden="true" width="160" height="120" viewBox="0 0 160 120" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">
      <path d="M100 19 88 32l6 15 15 4 13-13c3 12-2 25-14 31-6 3-14 4-21 3l-32 33a10 10 0 0 1-14-14l33-32c-2-7-1-15 3-22 5-9 13-16 23-18Z"/>
      <circle cx="49" cy="97" r="3"/>
    </svg>
    <h3>スパナ</h3>
    <small>棚にあり</small>
  </div>
  <div class="tool-slot missing">
    <svg aria-hidden="true" width="160" height="120" viewBox="0 0 160 120" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="6 7">
      <path d="M44 83V47q0-16 16-19l29-5q21-2 28 17l6 20v22q0 11-11 11H55q-11 0-11-10Z"/>
      <path d="M104 92v11H63"/>
      <circle cx="82" cy="57" r="12"/>
    </svg>
    <h3>メジャー</h3>
    <small>貸出中</small>
  </div>
  <div class="tool-slot">
    <svg aria-hidden="true" width="160" height="120" viewBox="0 0 160 120" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">
      <path d="M51 103 105 42m0 0 11-19-15 15 4 4m-54 61a8 8 0 0 1-12-11l32-35 12 11-32 35Z"/>
    </svg>
    <h3>ドライバー</h3>
    <small>棚にあり</small>
  </div>
</div>

<p class="board-note">返すときは、工具の名前と形が合う枠に置きます。</p>

---

## 閉室前に、空いた枠を確認する

<dl class="roles">
  <div>
    <dt>使った人</dt>
    <dd>作業が終わったら、工具を元の枠に戻す。</dd>
  </div>
  <div>
    <dt>閉室担当</dt>
    <dd>空いた枠を見つけたら、貸出台帳で返却予定を確認する。</dd>
  </div>
</dl>

台帳で確認できない工具は、工具名を翌日の担当へ伝えます。
