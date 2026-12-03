---
marp: true
theme: friendly
size: 4:3
lang: ja
paginate: true
style: |
  section {
    --paper: #180e25;
    --surface: #261936;
    --ink: #fcf5ff;
    --muted: #fcf5ff;
    --accent: #e6ceff;
    --brand-secondary: #ffc4dc;
    --brand-accent-surface: #342247;
    --line: #635074;
  }
  section {
    background: var(--paper);
    color: var(--ink);
    padding: 52px 60px;
  }
  section.hero { background: var(--paper); }
  section.brand-cover {
    justify-content: center;
    background: var(--brand-accent-surface);
  }
  section.brand-cover h1 {
    max-width: 1080px;
    font-size: 64px;
    line-height: 1.12;
  }
  section.brand-cover p { max-width: 960px; }
  section.brand-cover[data-size="4:3"] h1 { font-size: 54px; }
  section.brand-cover .label, section .accent-card .label { margin-bottom: 12px; }
  section::after { color: var(--muted); }
  section pre, section code { background: var(--surface); color: var(--ink); }
  section .accent-card {
    padding: 24px 27px;
    border-inline-start: 5px solid var(--accent);
    background: var(--surface);
  }
  section .accent-card.secondary { border-inline-start-color: var(--brand-secondary); }
  section .accent-card.secondary .label { color: var(--brand-secondary); }
  section .brand-focus {
    padding: 18px 22px;
    border-inline-start: 5px solid var(--accent);
    border-radius: var(--radius);
    background: var(--brand-accent-surface);
    color: var(--ink);
  }
  section .brand-kpi {
    color: var(--accent);
    font-size: 62px;
    line-height: 1.05;
    font-variant-numeric: tabular-nums;
    margin: 0 0 12px;
  }
  section table tr, section table td { background: var(--paper); color: var(--ink); }
  section table th { background: var(--surface); color: var(--ink); }
  section[data-size="4:3"] {
    padding: 52px 64px;
    font-size: 25px;
    line-height: 1.55;
    line-break: strict;
  }
  section h1 { font-size: 55px; letter-spacing: -0.02em; }
  section h2 { font-size: 45px; letter-spacing: -0.02em; margin-bottom: 28px; }
  section p:last-child { margin-bottom: 0; }
  section .eyebrow {
    color: var(--accent);
    font-size: 19px;
    font-weight: 750;
    margin-bottom: 12px;
  }
  section .scene-lead { font-size: 27px; margin: 22px 0 30px; }
  section .old-note {
    margin: 0;
    padding: 20px 26px 22px;
    background: var(--surface);
    border: 1px solid var(--line);
    border-inline-start: 5px solid var(--brand-secondary);
    border-radius: 0 16px 16px 0;
  }
  section .old-note figcaption { color: var(--brand-secondary); font-size: 19px; font-weight: 750; }
  section .old-note blockquote {
    border: 0;
    font-size: 37px;
    font-weight: 750;
    padding: 0;
    margin: 1px 0 0;
  }
  section .takeaway { margin-top: 25px; }
  section .note-sheet {
    margin: 0;
    overflow: hidden;
    border: 1px solid var(--line);
    border-radius: 18px;
  }
  section .note-phase {
    margin: 0;
    padding: 8px 22px;
    background: var(--brand-accent-surface);
    color: var(--accent);
    font-size: 18px;
    letter-spacing: 0.06em;
  }
  section .note-row {
    display: grid;
    grid-template-columns: 215px minmax(0, 1fr);
    align-items: start;
    gap: 15px;
    padding: 14px 22px;
    background: var(--surface);
  }
  section .note-row + .note-row { border-top: 1px solid var(--line); }
  section .note-row h3 { color: var(--accent); font-size: 22px; line-height: 1.55; margin: 0; }
  section .note-row p { margin: 0; }
  section .closing { font-size: 21px; margin-top: 22px; }
  section .task {
    padding: 15px 22px;
    background: var(--brand-accent-surface);
    border-radius: 14px;
    font-size: 26px;
    font-weight: 700;
    margin-bottom: 17px;
  }
  section .work-lines {
    margin: 22px 0 0;
    padding: 0;
    list-style: none;
  }
  section .work-lines li {
    display: grid;
    grid-template-columns: 215px minmax(0, 1fr);
    align-items: baseline;
    gap: 22px;
    font-size: 22px;
    margin: 0;
    padding: 14px 0;
  }
  section .work-lines li::after {
    content: "";
    min-width: 0;
    border-bottom: 1px solid var(--accent);
  }
  section .confirm { padding: 15px 20px; margin-top: 22px; font-size: 21px; }
---

<p class="eyebrow">地域シアターの受付研修</p>

# 交代メモの書き方

<p class="scene-lead"><strong>18:40の交代。</strong><br>A3席から頼まれたひざ掛け1枚を、まだ渡せていません。</p>

<figure class="old-note">
  <figcaption>前の担当が残したメモ</figcaption>
  <blockquote>「ひざ掛け対応中」</blockquote>
</figure>

<p class="takeaway">これだけでは、次の担当は<strong>どの席に何枚届けるか</strong>分かりません。</p>

---

## 交代メモに残す3項目

<p>ひざ掛けの依頼を、次の担当がそのまま引き継げる形にします。</p>

<div class="note-sheet">
  <h3 class="note-phase">18:40の交代時に書く</h3>
  <div class="note-row">
    <h3>場所と残件</h3>
    <p>A3席に渡すひざ掛け1枚が未対応。</p>
  </div>
  <div class="note-row">
    <h3>次の担当がすること</h3>
    <p>ロビーの棚から1枚取り、A3席のお客様に渡す。</p>
  </div>
  <h3 class="note-phase">対応が終わったら追記する</h3>
  <div class="note-row">
    <h3>完了の記録</h3>
    <p>例　18:45　A3席にひざ掛け1枚を渡した。</p>
  </div>
</div>

<p class="closing">対応に必要な情報は、座席番号や物の名前、数で伝えましょう。</p>

---

<p class="eyebrow">練習</p>

## 貸し出した傘のメモを書く

<p class="task">受付台で貸し出した傘1本が未返却です。</p>

<p>交代時に何を書き、返却されたら何を追記しますか。<br>手元の紙に3項目を書いてみましょう。</p>

<ul class="work-lines">
  <li>場所と残件</li>
  <li>次の担当がすること</li>
  <li>完了の記録</li>
</ul>

<p class="closing">書けたら、次のページの回答例と見比べましょう。</p>

---

<p class="eyebrow">回答例</p>

## 傘が戻ったら時刻と結果を残す

<div class="note-sheet">
  <h3 class="note-phase">交代時に書く</h3>
  <div class="note-row">
    <h3>場所と残件</h3>
    <p>受付台で貸し出した傘1本が未返却。</p>
  </div>
  <div class="note-row">
    <h3>次の担当がすること</h3>
    <p>受付台で傘を受け取り、本数を確認する。</p>
  </div>
  <h3 class="note-phase">返却を受けてから追記する</h3>
  <div class="note-row">
    <h3>完了の記録</h3>
    <p>例　19:05　受付台で傘1本の返却を受けた。</p>
  </div>
</div>

<p class="brand-focus confirm"><strong>自己チェック</strong>　残件、次の行動、完了の時刻と結果が書けましたか？</p>
