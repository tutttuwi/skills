import assert from "node:assert/strict";
import { readFileSync, readdirSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

const root = fileURLToPath(new URL("../../", import.meta.url));
const productivity = join(root, "skills/productivity");
const fundamentals = join(productivity, "design-fundamentals");
const review = join(productivity, "design-review");
const marp = join(productivity, "marp-slides");
const references = join(fundamentals, "references");
const categories = [
  "principles", "typography", "layout", "color", "shapes", "components",
  "information", "diagrams", "data-visualization", "accessibility",
];
const targets = ["slide", "web", "app", "dashboard", "document", "diagram", "chart"];
const severities = ["mandatory", "recommended", "optional"];
const methods = ["deterministic", "visual", "hybrid"];

const ruleText = [
  "id", "title", "principle", "rule", "rationale", "when", "exceptions", "good", "bad", "fix",
];
const ruleKeys = [...ruleText, "targets", "severity", "verify", "sources"];
const sourceText = ["id", "site", "title", "kind", "terms", "note"];
const sourceKeys = [...sourceText, "url", "reviewed", "categories", "status"];

const location = (file) => relative(root, file);

function readYaml(file) {
  try {
    return parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`${location(file)}: ${error.message}`, { cause: error });
  }
}

function checkKeys(value, keys, where) {
  assert(value && typeof value === "object" && !Array.isArray(value),
    `${where}: expected a mapping`);
  assert.deepEqual(Object.keys(value).sort(), [...keys].sort(), `${where}: unexpected keys`);
}

function checkText(value, where) {
  assert(typeof value === "string" && value.trim(), `${where}: expected nonempty text`);
}

function checkList(value, where) {
  assert(Array.isArray(value) && value.length > 0, `${where}: expected a nonempty sequence`);
}

function* markdownFiles(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const file = join(dir, entry.name);
    if (entry.isDirectory()) yield* markdownFiles(file);
    else if (entry.name.endsWith(".md")) yield file;
  }
}

function checkLocalLinks(file, allowedDirectory) {
  const markdown = readFileSync(file, "utf8");
  const canonicalRoot = realpathSync(allowedDirectory);
  const links = markdown.matchAll(/\]\(\s*(?:<([^>\n]+)>|([^\s)]+))[^)\n]*\)/g);
  for (const [, angleTarget, bareTarget] of links) {
    const target = angleTarget ?? bareTarget;
    if (/^(?:[a-z][\w+.-]*:|\/\/)/i.test(target)) continue;
    const where = `${location(file)}: ${target}`;
    const [path, anchor] = target.split("#", 2).map(decodeURIComponent);
    const destination = path ? resolve(dirname(file), path) : file;
    let canonicalPath;
    try {
      canonicalPath = realpathSync(destination);
    } catch (error) {
      throw new Error(`${where}: broken local link`, { cause: error });
    }
    const fromRoot = relative(canonicalRoot, canonicalPath);
    assert(fromRoot !== ".." && !fromRoot.startsWith(`..${sep}`) && !isAbsolute(fromRoot),
      `${where}: local link leaves the expected directory`);
    if (anchor && canonicalPath.endsWith(".md")) {
      const headings = readFileSync(canonicalPath, "utf8").matchAll(/^#{1,6}\s+(.+?)\s*#*\s*$/gm);
      const slugs = Array.from(headings, ([, heading]) => heading.toLowerCase()
        .replace(/[^\p{L}\p{N}_\- ]/gu, "").replaceAll(" ", "-"));
      assert(slugs.includes(anchor), `${where}: missing Markdown heading`);
    }
    if (anchor && canonicalPath.endsWith(".html")) {
      const ids = readFileSync(canonicalPath, "utf8").matchAll(/\sid\s*=\s*(?:"([^"]+)"|'([^']+)')/g);
      assert(Array.from(ids, ([, doubleQuoted, singleQuoted]) => doubleQuoted ?? singleQuoted).includes(anchor),
        `${where}: missing HTML ID`);
    }
  }
}

function checkModelInvocation(skillDir) {
  const file = join(skillDir, "SKILL.md");
  const frontmatter = readFileSync(file, "utf8").match(/^---\r?\n([\s\S]*?)\r?\n---/);
  assert(frontmatter, `${location(file)}: missing frontmatter`);
  assert(!Object.hasOwn(parse(frontmatter[1]), "disable-model-invocation"),
    `${location(file)}: must allow model invocation`);
  const codex = join(skillDir, "agents/openai.yaml");
  assert(!Object.hasOwn(readYaml(codex).policy ?? {}, "allow_implicit_invocation"),
    `${location(codex)}: must allow implicit invocation`);
}

function main() {
  const sourceFile = join(references, "sources.yaml");
  const sourceList = readYaml(sourceFile);
  checkList(sourceList, location(sourceFile));
  const sourceStatuses = new Map();
  for (const [index, source] of sourceList.entries()) {
    const where = `${location(sourceFile)} entry ${index + 1}`;
    checkKeys(source, sourceKeys, where);
    for (const key of sourceText) checkText(source[key], `${where}.${key}`);
    checkList(source.categories, `${where}.categories`);
    for (const category of source.categories) {
      assert(categories.includes(category), `${where}: invalid category ${category}`);
    }
    assert(["verified", "unverified"].includes(source.status), `${where}: invalid status`);
    assert(URL.canParse(source.url) && ["https:", "http:"].includes(new URL(source.url).protocol),
      `${where}: expected a Web URL`);
    assert(/^\d{4}-\d{2}-\d{2}$/.test(source.reviewed), `${where}: expected a review date`);
    assert(!sourceStatuses.has(source.id), `${where}: duplicate ID ${source.id}`);
    sourceStatuses.set(source.id, source.status);
  }

  const ruleIds = new Set();
  const coveredTargets = new Set();
  const counts = new Map();
  for (const category of categories) {
    const file = join(references, `${category}.yaml`);
    const section = readYaml(file);
    checkKeys(section, ["category", "rules"], location(file));
    assert.equal(section.category, category, `${location(file)}: mismatched category`);
    checkList(section.rules, `${location(file)}.rules`);
    counts.set(category, section.rules.length);
    for (const [index, rule] of section.rules.entries()) {
      const where = `${location(file)} ${rule?.id ?? `entry ${index + 1}`}`;
      checkKeys(rule, ruleKeys, where);
      for (const key of ruleText) checkText(rule[key], `${where}.${key}`);
      assert.match(rule.id, /^[A-Z]{3}-\d{2}$/, `${where}: invalid rule ID`);
      assert(!ruleIds.has(rule.id), `${where}: duplicate rule ID`);
      ruleIds.add(rule.id);
      assert(severities.includes(rule.severity), `${where}: invalid severity`);
      checkKeys(rule.verify, ["method", "check"], `${where}.verify`);
      assert(methods.includes(rule.verify.method), `${where}: invalid verification method`);
      checkText(rule.verify.check, `${where}.verify.check`);
      checkList(rule.targets, `${where}.targets`);
      for (const target of rule.targets) {
        assert(targets.includes(target), `${where}: invalid target ${target}`);
        coveredTargets.add(target);
      }
      checkList(rule.sources, `${where}.sources`);
      for (const id of rule.sources) {
        assert(sourceStatuses.has(id), `${where}: unknown source ${id}`);
        assert.equal(sourceStatuses.get(id), "verified", `${where}: source ${id} needs verification`);
      }
    }
  }
  assert(ruleIds.size >= 50 && ruleIds.size <= 100,
    `Expected 50–100 rules, found ${ruleIds.size}`);
  assert.deepEqual(coveredTargets, new Set(targets), "rules must cover all seven targets");

  for (const dir of [fundamentals, review]) {
    checkModelInvocation(dir);
    for (const file of markdownFiles(dir)) checkLocalLinks(file, dir);
  }
  for (const path of ["SKILL.md", "references/design-rules.md", "references/quality-checklist.md"]) {
    checkLocalLinks(join(marp, path), marp);
  }
  for (const file of markdownFiles(join(root, "tests/design-skills"))) checkLocalLinks(file, root);

  for (const [category, count] of counts) console.log(`${category}: ${count}`);
  const verified = sourceList.filter(({ status }) => status === "verified").length;
  console.log(`Total: ${ruleIds.size} rules, ${verified} verified sources, ${sourceList.length - verified} unverified sources.`);
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
