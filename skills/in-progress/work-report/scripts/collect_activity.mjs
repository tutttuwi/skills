#!/usr/bin/env node
// 報告期間の活動記録 (Git のコミットと、タスクノートの「対応記録」) を集めて JSON で出す。
//
// 使い方:
//   node collect_activity.mjs [--period <期間>] [--repo <dir>]... [--root <dir>]...
//                             [--tasks <dir>]... [--author <email か名前>]...
//                             [--out-dir <dir>] [--today <YYYY-MM-DD>]
//
// 期間: today / this-week (既定) / last-week / this-month / last-month / YYYY-MM-DD..YYYY-MM-DD
// 週は月曜始まり。日付はすべて日本時間。リポジトリとノートは読むだけ。
// --author は、リポジトリの user.email に加えて本人とみなす名義。
// --out-dir を付けると <dir>/<開始日>_<終了日>/activity.json に保存し、そのパスを出す。
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { homedir } from "node:os";

const DAY_MS = 24 * 60 * 60 * 1000;
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const ROOT_SCAN_DEPTH = 3;
// --since はコミット日時の古いところで探索を打ち切る。時計のずれに備えて広めに取り、後で絞る
const SINCE_MARGIN_DAYS = 7;
const SHORT_HASH_LENGTH = 9;
const MAX_GIT_OUTPUT = 256 * 1024 * 1024;
const LIST_OPTIONS = ["repo", "root", "tasks", "author"];
const SINGLE_OPTIONS = ["period", "today", "out-dir"];

const toDay = (ms) => new Date(ms).toISOString().slice(0, 10);
const toMs = (day) => Date.parse(`${day}T00:00:00Z`);
const addDays = (day, count) => toDay(toMs(day) + count * DAY_MS);
const jstDay = (iso) => toDay(Date.parse(iso) + JST_OFFSET_MS);
const isDay = (text) =>
  /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(toMs(text)) && toDay(toMs(text)) === text;
const inPeriod = (day, { start, end }) => start <= day && day <= end;

function parseArgs(argv) {
  if (argv.length === 0) return { repo: [], root: [], tasks: [], author: [] };
  const [flag, value] = argv.slice(-2);
  const name = flag?.replace(/^--/, "");
  if (argv.length % 2 !== 0 || !flag.startsWith("--")) {
    throw new Error(`引数は「--名前 値」の組で渡してください: ${argv.join(" ")}`);
  }
  const rest = parseArgs(argv.slice(0, -2));
  if (LIST_OPTIONS.includes(name)) return { ...rest, [name]: [...rest[name], value] };
  if (SINGLE_OPTIONS.includes(name)) return { ...rest, [name]: value };
  throw new Error(`不明な引数です: ${flag}`);
}

function resolvePeriod(spec, today) {
  if (!isDay(today)) throw new Error(`日付が正しくありません: ${today}`);
  const monday = addDays(today, -((new Date(toMs(today)).getUTCDay() + 6) % 7));
  const monthStart = `${today.slice(0, 7)}-01`;
  const lastMonthEnd = addDays(monthStart, -1);
  const named = {
    today: { start: today, end: today },
    "this-week": { start: monday, end: today },
    "last-week": { start: addDays(monday, -7), end: addDays(monday, -1) },
    "this-month": { start: monthStart, end: today },
    "last-month": { start: `${lastMonthEnd.slice(0, 7)}-01`, end: lastMonthEnd },
  };
  if (Object.hasOwn(named, spec)) return named[spec];
  const [start, end, ...extra] = spec.split("..");
  if (extra.length > 0 || !end || !isDay(start) || !isDay(end) || start > end) {
    throw new Error(`期間が正しくありません: ${spec}`);
  }
  return { start, end };
}

const expandPath = (path) => resolve(path.replace(/^~(?=\/|$)/, homedir()));
const isDirectory = (path) => existsSync(path) && statSync(path).isDirectory();

function git(repo, args) {
  const result = spawnSync("git", ["-C", repo, ...args], {
    encoding: "utf8",
    maxBuffer: MAX_GIT_OUTPUT,
  });
  if (result.error) throw result.error;
  return result;
}

/** 子を一覧する。読めない場所で全体を止めず、warning として返す。隠しファイルは見ない。 */
function listDir(dir) {
  try {
    const entries = readdirSync(dir, { withFileTypes: true });
    return { entries: entries.filter((e) => !e.name.startsWith(".")), warnings: [] };
  } catch (error) {
    return { entries: [], warnings: [{ warning: `ディレクトリを読めません: ${dir} (${error.code})` }] };
  }
}

/** root の下のリポジトリを探す。`.git` がファイルの worktree は、本体と重なるので除く。 */
function findRepos(dir, depth = ROOT_SCAN_DEPTH) {
  if (isDirectory(join(dir, ".git"))) return [{ repo: dir }];
  if (depth === 0) return [];
  const { entries, warnings } = listDir(dir);
  const children = entries.filter((e) => e.isDirectory() && e.name !== "node_modules");
  return [...warnings, ...children.flatMap((e) => findRepos(join(dir, e.name), depth - 1))];
}

/** worktree やサブディレクトリを渡されても同じリポジトリだと分かるように、実体の番号を添える。 */
function identifyRepo(path) {
  const common = git(path, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  if (common.status !== 0) return { warning: `Git リポジトリとして読めません: ${path}` };
  const { dev, ino } = statSync(common.stdout.trim());
  const top = git(path, ["rev-parse", "--show-toplevel"]);
  return { id: `${dev}:${ino}`, path: top.status === 0 ? top.stdout.trim() : path };
}

function uniqueBy(items, keyOf) {
  const keys = items.map(keyOf);
  const firstIndex = new Map(keys.map((key, i) => [key, i]).reverse());
  return items.filter((_, i) => firstIndex.get(keys[i]) === i);
}

function parseCommit(line) {
  const [hash, authored, name, email, parents, subject] = line.split("\0");
  return { hash, authored, name, email, merge: parents.includes(" "), subject };
}

function countAuthors(commits) {
  const names = [...new Set(commits.map((c) => c.name))];
  return names.map((name) => ({ name, count: commits.filter((c) => c.name === name).length }));
}

function readRepo(repo, period, authors) {
  const head = git(repo, ["rev-parse", "--verify", "-q", "HEAD"]).status === 0 ? ["HEAD"] : [];
  const log = git(repo, [
    "log", ...head, "--branches", "--remotes", "--no-show-signature",
    `--since=${addDays(period.start, -SINCE_MARGIN_DAYS)}T00:00:00+09:00`,
    "--format=%H%x00%aI%x00%an%x00%ae%x00%P%x00%s",
  ]);
  // コミットが一つもないリポジトリでは git log が失敗するが、報告することがないだけ
  if (log.status !== 0 && head.length > 0) {
    return { warning: `履歴を読めません: ${repo} (${log.stderr.trim()})` };
  }
  const own = [git(repo, ["config", "user.email"]).stdout.trim(), ...authors].filter(Boolean);
  if (own.length === 0) return { warning: `自分の名義が分かりません (--author を指定): ${repo}` };

  const commits = log.stdout.split("\n").filter(Boolean).map(parseCommit);
  // rebase や cherry-pick をすると、作成日時と件名が同じコミットが複数残る。
  // git log は新しい順なので、先に出るほう (rebase 後) を残す
  const unique = uniqueBy(commits, (c) => `${c.authored}\0${c.email}\0${c.subject}`);
  return {
    path: repo,
    mine: new Set(own.map((a) => a.toLowerCase())),
    commits: unique.filter((c) => inPeriod(jstDay(c.authored), period)),
  };
}

function summarizeRepo({ path, mine, commits }) {
  const isMine = (c) => mine.has(c.email.toLowerCase()) || mine.has(c.name.toLowerCase());
  return {
    name: basename(path),
    path,
    commits: commits
      .filter(isMine)
      .toSorted((a, b) => Date.parse(a.authored) - Date.parse(b.authored))
      .map(({ hash, authored, merge, subject }) => ({
        hash: hash.slice(0, SHORT_HASH_LENGTH), date: jstDay(authored), merge, subject,
      })),
    other_authors: countAuthors(commits.filter((c) => !isMine(c))),
  };
}

function collectRepos(paths, period, authors) {
  const identified = paths.map(identifyRepo);
  const repos = uniqueBy(identified.filter((r) => r.id), (r) => r.id);
  const read = repos.map((r) => readRepo(r.path, period, authors));
  const readable = read.filter((r) => r.commits);
  // 複製したリポジトリが別の場所にもあると同じコミットが出るので、最初の一つだけに残す
  const owners = new Map(readable.toReversed().flatMap((r) => r.commits.map((c) => [c.hash, r.path])));
  return {
    repos: readable
      .map((r) => summarizeRepo({ ...r, commits: r.commits.filter((c) => owners.get(c.hash) === r.path) }))
      .filter((r) => r.commits.length > 0 || r.other_authors.length > 0),
    warnings: [...identified, ...read].flatMap((r) => (r.warning ? [r.warning] : [])),
  };
}

/** コードブロックの開始と終了を追う。終わりは、同じ記号が開始と同じ数以上並ぶ行だけ。 */
function nextFence(fence, line) {
  const [, marker, rest] = line.match(/^\s{0,3}(`{3,}|~{3,})(.*)$/) ?? [];
  if (!marker) return fence;
  if (!fence) return marker;
  const closes = marker[0] === fence[0] && marker.length >= fence.length && rest.trim() === "";
  return closes ? null : fence;
}

/** 見出しを拾う。コードブロックの中の `#` は見出しではない。 */
function findHeadings(lines) {
  const scan = lines.reduce(
    ({ fence, found }, text, index) => {
      const match = fence ? null : text.match(/^(#{1,6})\s+(.*?)\s*$/);
      return {
        fence: nextFence(fence, text),
        found: match ? [...found, { index, level: match[1].length, text: match[2] }] : found,
      };
    },
    { fence: null, found: [] },
  );
  return scan.found;
}

function parseTaskNote(path, period) {
  const lines = readFileSync(path, "utf8").split(/\r?\n/);
  const headings = findHeadings(lines);
  const endOf = (h) => headings.find((n) => n.index > h.index && n.level <= h.level)?.index ?? lines.length;
  const section = headings.find((h) => h.level === 2 && h.text === "対応記録");
  if (!section) return [];
  return headings
    .filter((h) => h.level === 3 && h.index > section.index && h.index < endOf(section))
    .map((h) => ({ heading: h, match: h.text.match(/^(\d{4}-\d{2}-\d{2})\s*(.*)$/) }))
    .filter(({ match }) => match && inPeriod(match[1], period))
    .map(({ heading, match }) => ({
      note: basename(path, ".md"),
      path,
      date: match[1],
      summary: match[2],
      body: lines.slice(heading.index + 1, endOf(heading)).join("\n").trim(),
    }));
}

function findNotes(dir) {
  const { entries, warnings } = listDir(dir);
  const notes = entries.filter((e) => e.isFile() && e.name.endsWith(".md"));
  return [
    ...warnings,
    ...notes.map((e) => ({ note: join(dir, e.name) })),
    ...entries.filter((e) => e.isDirectory()).flatMap((e) => findNotes(join(dir, e.name))),
  ];
}

function readNote(path, period) {
  try {
    return parseTaskNote(path, period);
  } catch (error) {
    return [{ warning: `ノートを読めません: ${path} (${error.message})` }];
  }
}

function collect(options) {
  const today = options.today ?? jstDay(new Date().toISOString());
  const period = resolvePeriod(options.period ?? "this-week", today);
  const paths = (name) => options[name].map(expandPath);
  const missing = [...paths("root"), ...paths("tasks")].filter((dir) => !isDirectory(dir));

  const scanned = paths("root").filter(isDirectory).flatMap((dir) => findRepos(dir));
  const repoPaths = [...paths("repo"), ...scanned.flatMap((s) => (s.repo ? [s.repo] : []))];
  const { repos, warnings } = collectRepos(repoPaths, period, options.author);

  const notes = paths("tasks").filter(isDirectory).flatMap((dir) => findNotes(dir));
  const records = notes.flatMap((n) => (n.note ? readNote(n.note, period) : []));
  const problems = [...scanned, ...notes, ...records].flatMap((r) => (r.warning ? [r.warning] : []));
  return {
    period,
    repos,
    tasks: records.filter((r) => r.date).toSorted((a, b) => a.date.localeCompare(b.date)),
    warnings: [...missing.map((dir) => `ディレクトリがありません: ${dir}`), ...problems, ...warnings],
  };
}

function save(activity, outDir) {
  const { start, end } = activity.period;
  const dir = join(expandPath(outDir), `${start}_${end}`);
  mkdirSync(dir, { recursive: true });
  const path = join(dir, "activity.json");
  writeFileSync(path, `${JSON.stringify(activity, null, 2)}\n`);
  return path;
}

try {
  const options = parseArgs(process.argv.slice(2));
  const activity = collect(options);
  console.log(options["out-dir"] ? save(activity, options["out-dir"]) : JSON.stringify(activity, null, 2));
} catch (error) {
  console.error(`error: ${error.message}`);
  process.exit(1);
}
