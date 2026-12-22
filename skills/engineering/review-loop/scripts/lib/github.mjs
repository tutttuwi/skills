import { createApi } from "./api.mjs";
import { findingBody } from "./findings.mjs";

const THREADS_QUERY = `query($owner:String!,$repo:String!,$number:Int!,$after:String){
  repository(owner:$owner,name:$repo){pullRequest(number:$number){
    reviewThreads(first:100,after:$after){
      pageInfo{hasNextPage endCursor}
      nodes{id isResolved isOutdated path line
        comments(first:100){nodes{author{login} body url createdAt}}}}}}}`;
const REPLY_MUTATION = `mutation($id:ID!,$body:String!){
  addPullRequestReviewThreadReply(input:{pullRequestReviewThreadId:$id,body:$body}){comment{url}}}`;
const RESOLVE_MUTATION = `mutation($id:ID!){resolveReviewThread(input:{threadId:$id}){thread{isResolved}}}`;

export function createGitHub({ host, project, number }) {
  const { call, getAll } = createApi("gh", host);
  const [owner, repo] = project.split("/");
  const pull = `repos/${owner}/${repo}/pulls/${number}`;

  const graphql = (query, variables) => {
    const result = call("POST", "graphql", { query, variables });
    if (result.errors) throw new Error(result.errors.map((e) => e.message).join("\n"));
    return result.data;
  };

  const inlineComment = ({ finding, place }) => ({
    path: finding.path,
    line: place.line,
    side: "RIGHT",
    ...(place.startLine ? { start_line: place.startLine, start_side: "RIGHT" } : {}),
    body: findingBody(finding, place, "suggestion"),
  });

  return {
    getHeadSha: () => call("GET", pull).head.sha,

    getFiles: () =>
      getAll(`${pull}/files`).map((f) => ({
        path: f.filename,
        oldPath: f.previous_filename ?? f.filename,
        patch: f.patch,
      })),

    getSummaryBodies: () => getAll(`${pull}/reviews`).map((r) => r.body ?? ""),

    getThreads() {
      const threads = [];
      let after = null;
      do {
        const page = graphql(THREADS_QUERY, { owner, repo, number, after }).repository.pullRequest
          .reviewThreads;
        threads.push(...page.nodes);
        after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
      } while (after);
      return threads.map((t) => ({
        id: t.id,
        isResolved: t.isResolved,
        isOutdated: t.isOutdated,
        path: t.path,
        line: t.line,
        comments: t.comments.nodes.map((c) => ({
          author: c.author?.login ?? null,
          body: c.body,
          url: c.url,
          createdAt: c.createdAt,
        })),
      }));
    },

    /**
     * サマリと行への指摘は一つの Review にまとめる (スレッドは指摘ごとに分かれる)。
     * 自分の PR には APPROVE / REQUEST_CHANGES が付けられないので、常に COMMENT にする。
     */
    postReview({ summary, placed, headSha, files }) {
      const inline = placed.filter((p) => p.place.kind === "line");
      const others = placed.filter((p) => p.place.kind !== "line");
      if (others.length > 0 && files.length === 0) {
        throw new Error("差分のない PR には指摘スレッドを作れません。");
      }
      if (summary !== null) {
        call("POST", `${pull}/reviews`, {
          commit_id: headSha,
          event: "COMMENT",
          body: summary,
          comments: inline.map(inlineComment),
        });
      } else {
        for (const item of inline) {
          call("POST", `${pull}/comments`, { commit_id: headSha, ...inlineComment(item) });
        }
      }
      // 差分にないファイルへはスレッドを作れないので、先頭のファイルに付けて本文で対象を示す
      for (const { finding, place } of others) {
        call("POST", `${pull}/comments`, {
          commit_id: headSha,
          path: place.kind === "file" ? finding.path : files[0].path,
          subject_type: "file",
          body: findingBody(finding, place, "suggestion"),
        });
      }
    },

    reply: (id, body) => void graphql(REPLY_MUTATION, { id, body }),
    resolve: (id) => void graphql(RESOLVE_MUTATION, { id }),
  };
}
