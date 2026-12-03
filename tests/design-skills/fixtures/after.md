---
marp: true
theme: paper-ink
size: 16:9
lang: ja
paginate: true
title: 来所予約フォームの試行報告
style: |
  section .decision-date { margin-bottom: 30px; color: var(--muted); }
  section .comparison { margin-bottom: 30px; }
  section .comparison h3 { margin-bottom: 8px; }
  section .fallback { padding-left: 20px; border-left: 4px solid var(--accent); }
---

## 来所予約フォームを3窓口目へ

<p class="decision-date">承認依頼　7月22日から試験導入</p>

<div class="grid two comparison">
  <div class="card">
    <h3>試行の入力漏れ率</h3>
    <p class="metric">1.8%</p>
    <p>220件中4件（2窓口、7月1日〜14日）</p>
  </div>
  <div class="card">
    <h3>追加導入の条件</h3>
    <p class="metric">2.0%以下</p>
    <p>試行開始前に運営会議で設定</p>
  </div>
</div>

<p class="fallback">追加窓口で入力漏れ率が2.0%を2営業日連続で超えたら、紙での受付に戻します。</p>

<!--
入力漏れは、必須項目が一つ以上空欄の予約。1.8%は4件を220件で割った割合を小数点以下第1位に丸めた値。電話予約は集計対象外。
各窓口の担当が閉室後に当日の来所予約を確認し、記録する。追加窓口でも先行窓口と同じ入力手順を使い、手順書は導入の前日までに共有する。
紙での受付に戻すときは、追加窓口でフォームの受付を止める。
-->
