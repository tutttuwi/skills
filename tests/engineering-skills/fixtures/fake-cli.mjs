#!/usr/bin/env node
// gh / glab の代役。FAKE_ROUTES の応答を返し、呼び出しを FAKE_LOG に残す。
import { appendFileSync, readFileSync } from "node:fs";

const args = process.argv.slice(2);
const method = args[args.indexOf("--method") + 1];
const path = args[args.indexOf("--method") + 2];
const payload = args.includes("--input") ? JSON.parse(readFileSync(0, "utf8")) : null;
appendFileSync(process.env.FAKE_LOG, `${JSON.stringify({ method, path, payload })}\n`);

const routes = JSON.parse(readFileSync(process.env.FAKE_ROUTES, "utf8"));
const key = `${method} ${path.replace(/[?&]per_page=.*$/, "")}`;
const mutationError = payload?.query?.startsWith("mutation") && routes["mutation error"];
if (mutationError) {
  console.error(`gh: ${mutationError}`);
  process.exit(1);
} else if (key in routes) console.log(JSON.stringify(routes[key]));
else if (method === "GET") {
  console.error(`想定外の GET: ${key}`);
  process.exit(1);
} else console.log("{}");
