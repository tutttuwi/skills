// gh / glab の `api` サブコマンドを呼ぶ薄いラッパー。認証は各 CLI に任せる。
import { execFileSync } from "node:child_process";

const PAGE_SIZE = 100;
const MAX_BUFFER = 64 * 1024 * 1024;

export function createApi(cli, host) {
  const call = (method, path, payload) => {
    const args = ["api", "--hostname", host, "--method", method, path];
    const input = payload === undefined ? undefined : JSON.stringify(payload);
    if (input !== undefined) args.push("-H", "Content-Type: application/json", "--input", "-");
    try {
      const out = execFileSync(cli, args, {
        input: input ?? "",
        encoding: "utf8",
        maxBuffer: MAX_BUFFER,
        stdio: ["pipe", "pipe", "pipe"],
      });
      return out.trim() === "" ? null : JSON.parse(out);
    } catch (error) {
      if (error.code === "ENOENT") throw new Error(`${cli} が見つかりません。インストールしてください。`);
      const detail = [error.stderr, error.stdout].filter(Boolean).join("\n").trim() || error.message;
      throw new Error(`${cli} api ${method} ${path} が失敗しました:\n${detail}`);
    }
  };
  const getAll = (path) => {
    const separator = path.includes("?") ? "&" : "?";
    const items = [];
    for (let page = 1; ; page += 1) {
      const chunk = call("GET", `${path}${separator}per_page=${PAGE_SIZE}&page=${page}`);
      items.push(...chunk);
      if (chunk.length < PAGE_SIZE) return items;
    }
  };
  return { call, getAll };
}
