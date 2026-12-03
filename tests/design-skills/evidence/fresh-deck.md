---
marp: true
theme: paper-ink
size: 16:9
lang: ja
paginate: true
title: 来館予約フォームの試験導入
style: |
  section .proposal {
    margin: 0 0 44px;
    font-size: 34px;
    font-weight: 700;
  }
  section .proposal span {
    margin-right: 24px;
    color: var(--accent);
    font-size: 22px;
  }
  section .metric-title {
    margin-bottom: 14px;
  }
  section .metric-pair .card {
    padding: 20px 26px;
  }
  section .metric-pair h4 {
    margin: 0 0 8px;
    font-size: 24px;
    line-height: 1.35;
  }
  section .metric-pair .metric {
    color: var(--ink);
    font-variant-numeric: tabular-nums;
    margin-bottom: 8px;
  }
  section .metric-pair .unit {
    margin-left: 8px;
    font-size: 30px;
  }
  section .metric-detail {
    font-size: 23px;
    color: var(--muted);
  }
  section .rollback {
    display: grid;
    grid-template-columns: 240px minmax(0, 1fr);
    gap: 24px;
    align-items: baseline;
    margin: 34px 0 0;
    padding: 22px 0 0;
    border-top: 1px solid var(--line);
  }
  section .rollback h3 {
    color: var(--accent);
    font-size: 24px;
    margin: 0;
  }
  section .rollback p {
    font-size: 26px;
    margin: 0;
  }
---

<!-- _paginate: false -->

## 来館予約フォームを3窓口目にも導入するか

<p class="proposal"><span>提案</span>7月22日から試験導入</p>

<h3 class="metric-title">入力漏れ率</h3>

<div class="grid two metric-pair">
  <article class="card">
    <h4>先行2窓口の実績</h4>
    <p class="metric">1.8%</p>
    <p class="metric-detail">7月1〜14日、220件中4件</p>
  </article>
  <article class="card">
    <h4>追加導入の基準</h4>
    <p class="metric">2.0%<span class="unit">以下</span></p>
    <p class="metric-detail">先行2窓口の実績は基準内</p>
  </article>
</div>

<div class="rollback">
  <h3>紙受付に戻す条件</h3>
  <p>追加窓口で入力漏れ率が<strong>2.0%を2営業日連続で超えたら</strong>、紙受付に戻す。</p>
</div>
