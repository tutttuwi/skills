import { createApi } from "./api.mjs";
import { findingBody } from "./findings.mjs";

export function createGitLab({ host, project, number }) {
  const { call, getAll } = createApi("glab", host);
  const mr = `projects/${encodeURIComponent(project)}/merge_requests/${number}`;

  const position = (place, refs) => ({
    position_type: "text",
    base_sha: refs.base_sha,
    start_sha: refs.start_sha,
    head_sha: refs.head_sha,
    old_path: place.file.oldPath,
    new_path: place.file.path,
    new_line: place.line,
    // 変更のない行は、変更前の行番号も渡さないと拒否される
    ...(place.oldLine === null ? {} : { old_line: place.oldLine }),
  });

  return {
    getHeadSha: () => call("GET", mr).sha,

    getFiles: () =>
      getAll(`${mr}/diffs`).map((f) => ({ path: f.new_path, oldPath: f.old_path, patch: f.diff })),

    getSummaryBodies: () => getAll(`${mr}/notes`).map((n) => n.body ?? ""),

    getThreads: () =>
      getAll(`${mr}/discussions`)
        .filter((d) => d.notes[0]?.resolvable)
        .map((d) => ({
          id: d.id,
          isResolved: d.notes.filter((n) => n.resolvable).every((n) => n.resolved),
          isOutdated: null,
          path: d.notes[0].position?.new_path ?? null,
          line: d.notes[0].position?.new_line ?? null,
          comments: d.notes.map((n) => ({
            author: n.author?.username ?? null,
            body: n.body,
            url: `https://${host}/${project}/-/merge_requests/${number}#note_${n.id}`,
            createdAt: n.created_at,
          })),
        })),

    postReview({ summary, placed }) {
      if (summary !== null) call("POST", `${mr}/notes`, { body: summary });
      if (placed.length === 0) return;
      const refs = call("GET", mr).diff_refs;
      for (const { finding, place } of placed) {
        const above = place.startLine ? place.line - place.startLine : 0;
        call("POST", `${mr}/discussions`, {
          body: findingBody(finding, place, `suggestion:-${above}+0`),
          ...(place.kind === "line" ? { position: position(place, refs) } : {}),
        });
      }
    },

    reply: (id, body) => void call("POST", `${mr}/discussions/${id}/notes`, { body }),
    resolve: (id) => void call("PUT", `${mr}/discussions/${id}`, { resolved: true }),
  };
}
