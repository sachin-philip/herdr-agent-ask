// Antigravity (agy) as the CLI that reads plain-text questions: the engine against a scripted
// "herdr". The answers are what `agy --print --output-format json --json-schema …` printed
// on 29 Dec 2026 (agy 1.6.5), cut down. No real CLI is started.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { Engine, NOTICE_ID, NOTICE_TEXT, SCHEMA } from "../mods/tabs-asks/engine.js";
import { readState, DEFAULTS } from "../mods/tabs-asks/state.js";
import { resetHerdr } from "./herdr-stub.mjs";

const H = globalThis.__herdr;
const ANSWER = { asks: true, kind: "QUESTION", question: "Should the build use esbuild or tsc?", options: ["esbuild (recommended)", "tsc"], questions: [], recommended: 0, context: "Build tool choice", confidence: 0.95 };
const AGY_OUT = JSON.stringify({ conversation_id: "0c097adb", status: "SUCCESS", response: `${JSON.stringify(ANSWER)}\n`, duration_seconds: 2.9, num_turns: 1, structured_output: ANSWER, usage: { total_tokens: 12798 } });
const CLAUDE_OUT = JSON.stringify({ structured_output: { ...ANSWER, question: "from claude" } });

// A machine with the given CLIs on PATH; `agy` is what the agy run prints (or an exit code).
function machine({ claude = false, codex = false, opencode = false, agy = false } = {}) {
  const calls = [];
  H.exec = async (cmd, args) => {
    calls.push([cmd, ...args]);
    const script = cmd === "sh" ? args[1] ?? "" : "";
    const has = (yes) => (yes ? { code: 0, stdout: "x\n", stderr: "" } : { code: 1, stdout: "", stderr: "" });
    if (cmd === "sh" && script.includes("command -v claude")) return claude ? { code: 0, stdout: "claude\n", stderr: "" } : has(false);
    if (cmd === "sh" && script.includes("for b in")) return { code: codex ? 0 : 1, stdout: codex ? "/opt/homebrew/bin/codex codex-cli 0.167.0\n" : "", stderr: "" };
    if (cmd === "sh" && script.includes("command -v opencode")) return has(opencode);
    if (cmd === "sh" && script.includes("command -v agy")) return has(Boolean(agy));
    if (cmd === "sh" && script.includes("exec agy")) return typeof agy === "object" ? agy : agy ? { code: 0, stdout: AGY_OUT, stderr: "" } : { code: 127, stdout: "", stderr: "agy: not found" };
    if (cmd === "claude") return { code: 0, stdout: CLAUDE_OUT, stderr: "" };
    return { code: 127, stdout: "", stderr: `unexpected ${cmd}` };
  };
  return calls;
}
const engine = (config = {}) => Object.assign(new Engine(), { config: { classifier: "auto", model: "haiku", ...config } });
const agyCalls = (calls) => calls.filter((c) => c[0] === "sh" && String(c[2]).includes("exec agy"));

beforeEach(() => resetHerdr());

test("only agy on the machine: it reads the question, once, with the schema and stdin closed", async () => {
  const calls = machine({ agy: true });
  const e = engine();
  assert.equal(await e.backend(), "antigravity");
  const out = await e.classify("Should the build use esbuild or tsc?\n\n• esbuild (recommended)\n• tsc", { app: "antigravity" }, "message");
  assert.deepEqual(out, ANSWER);
  const runs = agyCalls(calls);
  assert.equal(runs.length, 1, "one run per turn");
  const run = runs[0];
  assert.match(run[2], /<\/dev\/null/, "stdin is closed");
  assert.ok(run.includes("--print"));
  assert.equal(run[run.indexOf("--output-format") + 1], "json");
  assert.equal(run[run.indexOf("--json-schema") + 1], SCHEMA);
  assert.ok(run.includes("--disable-slash-commands"), "the question's text cannot start a slash command");
  assert.equal(run.includes("--dangerously-skip-permissions"), false);
  assert.match(run[run.indexOf("--print") + 1], /Should the build use esbuild or tsc\?/);
  assert.equal(readState().asks.some((a) => a.id === NOTICE_ID), false, "no 'no CLI' notice");
});

test("auto keeps its order: Claude Code, then Codex, then OpenCode, and Antigravity last", async () => {
  machine({ claude: true, codex: true, opencode: true, agy: true });
  assert.equal(await engine().backend(), "claude");
  machine({ codex: true, opencode: true, agy: true });
  assert.equal(await engine().backend(), "codex");
  machine({ opencode: true, agy: true });
  assert.equal(await engine().backend(), "opencode");
  machine({ agy: true });
  assert.equal(await engine().backend(), "antigravity");
});

test("with Claude Code installed agy is never started, unless asks.json names it", async () => {
  let calls = machine({ claude: true, agy: true });
  const viaClaude = await engine().classify("Tabs or spaces?", { app: "antigravity" }, "message");
  assert.equal(viaClaude.question, "from claude");
  assert.equal(agyCalls(calls).length, 0);
  calls = machine({ claude: true, agy: true });
  const e = engine({ classifier: "antigravity" });
  assert.equal(await e.backend(), "antigravity");
  assert.deepEqual(await e.classify("Tabs or spaces?", { app: "claude-code" }, "message"), ANSWER);
  assert.equal(calls.some((c) => c[0] === "claude"), false);
});

test("antigravity_model in asks.json is passed on; without it agy picks its own", async () => {
  let calls = machine({ agy: true });
  await engine().classify("Tabs or spaces?", {}, "message");
  assert.equal(agyCalls(calls)[0].includes("--model"), false);
  calls = machine({ agy: true });
  await engine({ antigravity_model: "gemini-flash" }).classify("Tabs or spaces?", {}, "message");
  const run = agyCalls(calls)[0];
  assert.equal(run[run.indexOf("--model") + 1], "gemini-flash");
  assert.equal(DEFAULTS.antigravity_model, "");
});

test("the answer as text only (no structured_output) is read too", async () => {
  machine({ agy: { code: 0, stdout: JSON.stringify({ status: "SUCCESS", response: `${JSON.stringify(ANSWER)}\n` }), stderr: "" } });
  assert.deepEqual(await engine().classify("Tabs or spaces?", {}, "message"), ANSWER);
});

test("a broken answer gives nothing: no card can come of it", async () => {
  const broken = [
    { code: 1, stdout: "", stderr: "not signed in" },
    { code: 0, stdout: "Loading…\nnot json", stderr: "" },
    { code: 0, stdout: JSON.stringify({ status: "ERROR", response: "quota exceeded" }), stderr: "" },
    { code: 0, stdout: JSON.stringify({ status: "SUCCESS", response: "Sure! Here you go." }), stderr: "" },
    { code: 0, stdout: JSON.stringify({ status: "SUCCESS", structured_output: { asks: true, question: "no options field" } }), stderr: "" },
  ];
  for (const agy of broken) {
    machine({ agy });
    assert.equal(await engine().classify("Tabs or spaces?", {}, "message"), null, JSON.stringify(agy).slice(0, 60));
  }
});

test("no CLI at all: the notice names Antigravity among the four", async () => {
  machine();
  assert.equal(await engine().backend(), null);
  assert.match(NOTICE_TEXT, /Claude Code, Codex, OpenCode or Antigravity CLI/);
  assert.match(NOTICE_TEXT, /those four agents/);
  assert.equal(readState().asks.filter((a) => a.id === NOTICE_ID).length, 1);
  machine({ agy: true });
  await engine().backend();
  assert.equal(readState().asks.some((a) => a.id === NOTICE_ID), false, "gone once agy is found");
});
