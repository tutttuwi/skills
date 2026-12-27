#!/usr/bin/env node
// PR / MR のレビュースレッドを扱う。GitHub は gh、GitLab は glab を使う。
//
//   review-threads.mjs list    --pr <URL> [--unresolved]
//   review-threads.mjs post    --pr <URL> --file <review.json> [--dry-run]
//   review-threads.mjs reply   --pr <URL> --thread <ID> --body-file <file> [--resolve]
//   review-threads.mjs resolve --pr <URL> --thread <ID>
//
// list は、次に使うレビュー回数 (nextRound)、投稿済みサマリ、スレッドを返す。
// スレッドの findingId は指摘の ID。人間が始めたスレッドでは null。
// post はサマリ 1 件と、指摘ごとに 1 スレッドを投稿する。本文に埋めた目印で
// 投稿済みを見分けるので、途中で失敗しても同じファイルで再実行できる。
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { locate } from "./lib/diff.mjs";
import {
  findingBody,
  findingIdOf,
  markers,
  nextRound,
  parseSummary,
  summaryBody,
  validateReview,
  verifyBody,
} from "./lib/findings.mjs";
import { createGitHub } from "./lib/github.mjs";
import { createGitLab } from "./lib/gitlab.mjs";

function connect(url) {
  const github = url.match(/^https:\/\/([^/]+)\/([^/]+\/[^/]+)\/pull\/(\d+)/);
  if (github) return createGitHub({ host: github[1], project: github[2], number: Number(github[3]) });
  const gitlab = url.match(/^https:\/\/([^/]+)\/(.+?)\/-\/merge_requests\/(\d+)/);
  if (gitlab) return createGitLab({ host: gitlab[1], project: gitlab[2], number: Number(gitlab[3]) });
  throw new Error(`PR / MR の URL として読めません: ${url}`);
}

const print = (value) => console.log(JSON.stringify(value, null, 2));

function required(values, ...names) {
  const missing = names.filter((name) => !values[name]);
  if (missing.length > 0) throw new Error(`--${missing.join(", --")} を指定してください`);
}

const getSummaries = (client) => client.getSummaryBodies().map(parseSummary).filter(Boolean);

function pendingVerifications(review, threads) {
  const byId = new Map(threads.map((t) => [t.id, t]));
  const unknown = review.verified.filter((v) => !byId.has(v.threadId)).map((v) => v.threadId);
  if (unknown.length > 0) throw new Error(`存在しないスレッドです: ${unknown.join(", ")}`);
  return review.verified
    .map((entry) => ({
      ...entry,
      isReplied: byId
        .get(entry.threadId)
        .comments.some((c) => c.body.trimEnd().endsWith(markers.verify(review.round))),
      isResolved: byId.get(entry.threadId).isResolved,
    }))
    .filter((v) => !v.isReplied || (v.status !== "not_fixed" && !v.isResolved));
}

/** GitHub は、スレッドの解決にコードの書き込み権限を求める。持たない鍵でも、返信までは進められるようにする。 */
function tryResolve(client, threadId) {
  try {
    client.resolve(threadId);
    return true;
  } catch (error) {
    if (!/Resource not accessible by/.test(error.message)) throw error;
    return false;
  }
}

function post(client, values) {
  required(values, "file");
  const review = validateReview(JSON.parse(readFileSync(values.file, "utf8")));
  const headSha = client.getHeadSha();
  if (headSha !== review.headSha) {
    throw new Error(
      `レビュー対象 (${review.headSha}) と現在の先頭コミット (${headSha}) が違います。最新のコミットでレビューし直してください。`,
    );
  }
  client.assertCanPost();
  const threads = client.getThreads();
  const postedIds = new Set(threads.map(findingIdOf));
  const summaries = getSummaries(client);
  const posted = summaries.find((s) => s.round === review.round);
  if (posted && posted.headSha !== review.headSha) {
    throw new Error(
      `${review.round} 回目は、別のコミット (${posted.headSha}) のレビューとして投稿済みです。round を ${nextRound(summaries, threads)} に、指摘の ID も合わせて変えてください。`,
    );
  }
  const hasSummary = posted !== undefined;
  const isPosted = (f) => postedIds.has(f.id);
  const files = client.getFiles();
  const placed = review.findings
    .filter((f) => !isPosted(f))
    .map((finding) => {
      const place = locate(finding, files);
      return { finding, place, body: findingBody(finding, place, client.suggestionInfo(place)) };
    });
  const verifications = pendingVerifications(review, threads);
  const result = {
    summary: hasSummary ? "skipped" : "posted",
    findings: placed.map(({ finding, place }) => ({ id: finding.id, place: place.kind })),
    skipped: review.findings.filter(isPosted).map((f) => f.id),
    confidential: review.confidential.length, // 投稿しない。進行役がユーザーに直接伝える
    verified: verifications.map(({ threadId, status }) => ({ threadId, status })),
  };
  if (values["dry-run"]) {
    print({ dryRun: true, ...result, summaryBody: summaryBody(review) });
    return;
  }
  client.postReview({ summary: hasSummary ? null : summaryBody(review), placed, headSha, files });
  const unresolvable = [];
  for (const entry of verifications) {
    if (!entry.isReplied) client.reply(entry.threadId, verifyBody(entry, review.round));
    if (entry.status !== "not_fixed" && !entry.isResolved && !tryResolve(client, entry.threadId)) {
      unresolvable.push(entry.threadId);
    }
  }
  print({ ...result, unresolvable });
}

const commands = {
  list(client, values) {
    const threads = client.getThreads();
    const summaries = getSummaries(client);
    print({
      nextRound: nextRound(summaries, threads),
      summaries,
      threads: threads
        .filter((t) => !values.unresolved || !t.isResolved)
        .map((t) => ({ findingId: findingIdOf(t), ...t })),
    });
  },
  post,
  reply(client, values) {
    required(values, "thread", "body-file");
    client.reply(values.thread, readFileSync(values["body-file"], "utf8"));
    const resolved = Boolean(values.resolve) && tryResolve(client, values.thread);
    print({ replied: values.thread, resolved });
  },
  resolve(client, values) {
    required(values, "thread");
    client.resolve(values.thread);
    print({ resolved: values.thread });
  },
};

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      pr: { type: "string" },
      file: { type: "string" },
      thread: { type: "string" },
      "body-file": { type: "string" },
      unresolved: { type: "boolean" },
      resolve: { type: "boolean" },
      "dry-run": { type: "boolean" },
    },
  });
  const run = Object.hasOwn(commands, positionals[0] ?? "") ? commands[positionals[0]] : null;
  if (!run) throw new Error(`コマンドを指定してください: ${Object.keys(commands).join(" / ")}`);
  required(values, "pr");
  run(connect(values.pr), values);
} catch (error) {
  console.error(`error: ${error.message}`);
  process.exit(1);
}
