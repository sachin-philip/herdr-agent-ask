// The screen and report parsers against real screens (tests/fixtures), with plain Node:
//   node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseLastMessage, parseClaudeMessage, parseCodexMessage, parseScreen, parseReport, normalize } from "../mods/tabs-asks/parse.js";

const fixture = (name) => fs.readFileSync(new URL(`./fixtures/${name}.txt`, import.meta.url), "utf8");

test("Claude Code: a finished turn that asks a plain-text question", () => {
  const r = parseLastMessage(fixture("claude-question"), "claude-code");
  assert.equal(r.hasQuestion, true);
  assert.match(r.message, /Should the todo app store tasks in SQLite or in a JSON file\?/);
  assert.match(r.message, /2\. JSON file/);
  assert.doesNotMatch(r.message, /Ask me, as plain text/, "the person's own prompt is not part of the message");
  assert.doesNotMatch(r.message, /Brewed for/, "the done footer is dropped");
});

test("Claude Code: text typed into the prompt box but not sent is not the last prompt", () => {
  const screen = fixture("claude-question");
  const withDraft = screen.replace(/\n❯\s*\n/, "\n❯ my unsent draft\n");
  assert.notEqual(withDraft, screen, "fixture has an empty prompt box to fill");
  const r = parseLastMessage(withDraft, "claude-code");
  assert.equal(r.hasQuestion, true);
  assert.match(r.message, /SQLite or in a JSON file\?/);
});

test("Claude Code: several numbered questions in one message, only the last turn", () => {
  const r = parseLastMessage(fixture("claude-multi-question"), "claude-code");
  assert.equal(r.hasQuestion, true);
  assert.match(r.message, /1\. Who uses the todo app\?/);
  assert.match(r.message, /3\. How should completed tasks be handled\?/);
  assert.match(r.message, /Command line \(recommended\)/);
  assert.doesNotMatch(r.message, /SQLite or in a JSON file/, "the previous turn is not included");
});

test("Claude Code: an AskUserQuestion dialog on screen", () => {
  const d = parseScreen(fixture("claude-dialog"));
  assert.equal(d.question, "Which colour should the heading be?");
  assert.deepEqual(d.options.slice(0, 3).map((o) => [o.n, o.label, o.detail]), [
    [1, "Green (Recommended)", "Recommended colour for the heading."],
    [2, "Red", "Use red for the heading."],
    [3, "Blue", "Use blue for the heading."],
  ]);
  assert.equal(d.cursor, 1, "the cursor sits on option 1");
});

test("Claude Code: the status report carries the dialog, no model needed", () => {
  const q = parseReport({ kind: "question", msg: "answer: Which colour should the heading be? (Green (Recommended) · Red · Blue)" });
  assert.equal(q.kind, "DECISION");
  assert.equal(q.question, "Which colour should the heading be?");
  assert.deepEqual(q.options.map((o) => o.label), ["Green (Recommended)", "Red", "Blue"]);
  assert.equal(q.recommended, 0);
  const p = parseReport({ kind: "permission", msg: "approve Bash: rm -rf build" });
  assert.equal(p.kind, "APPROVAL");
  assert.equal(p.question, "Allow Bash: rm -rf build");
  assert.equal(parseReport({}), null);
});

test("Codex: a finished turn that asks a question with bullet answers", () => {
  const r = parseLastMessage(fixture("codex-question"), "codex");
  assert.equal(r.hasQuestion, true);
  assert.match(r.message, /^Question: What would you like Herdr to help you do\?/);
  assert.match(r.message, /• Track what each agent is working on/);
  assert.doesNotMatch(r.message, /Worked for/, "the footer is dropped");
  assert.doesNotMatch(r.message, /Ask Codex to do anything/, "the input box is not the prompt");
});

test("Codex: a reply without a question, and the content fallback when the app is unknown", () => {
  const r = parseLastMessage(fixture("codex-no-question"), "codex");
  assert.equal(r.hasQuestion, false);
  assert.match(r.message, /^Got it/);
  assert.deepEqual(parseLastMessage(fixture("codex-no-question"), null), r, "no app report: Codex's format is found by content");
  assert.equal(parseClaudeMessage(fixture("codex-no-question")).message, "", "Claude's parser finds no prompt on a Codex screen");
});

test("Codex: text typed into the input box but not sent is not the last prompt", () => {
  const withDraft = fixture("codex-question").replace("› Ask Codex to do anything", "› my unsent draft");
  const r = parseCodexMessage(withDraft);
  assert.match(r.message, /^Question: What would you like Herdr/);
});

test("Pi: a finished turn that asks a question, chrome and padding stripped", () => {
  const r = parseLastMessage(fixture("pi-question"), "pi");
  assert.equal(r.hasQuestion, true);
  assert.match(r.message, /Q1: Does the asks panel work for pi now\?/);
  assert.match(r.message, /Recommended: 1/);
  assert.doesNotMatch(r.message, /128k/, "the token/model status line is chrome");
  assert.doesNotMatch(r.message, /agent-workspace/, "the cwd line is chrome");
  assert.doesNotMatch(r.message, /ponytail/, "the extension badge is chrome");
  assert.doesNotMatch(r.message, /^ \S/m, "pi's one-space padding is removed");
  assert.match(r.message, /Reply with exactly this text/, "pi marks sent prompts nothing, so the person's prompt rides along");
});

test("Pi: tool blocks are stripped from the message", () => {
  const r = parseLastMessage(fixture("pi-tool-noise"), "pi");
  assert.equal(r.hasQuestion, true);
  assert.match(r.message, /Q1: Did the tool noise get stripped\?/);
  assert.doesNotMatch(r.message, /^\$ echo/m, "the command line is tool noise");
  assert.doesNotMatch(r.message, /^hello-from-tool$/m, "the command output is tool noise");
  assert.doesNotMatch(r.message, /^Took /m, "the timing footer is tool noise");
});

test("Pi: every form of the footer is chrome", () => {
  const want = parseLastMessage(fixture("pi-question"), "pi").message;
  for (const [cwd, stats] of [
    ["~/agent-workspace", "0.0%/0 (auto)      no-model"], // no model logged in
    ["~/agent-workspace", "↑1.0k ↓48 ?/128k (auto)      some-model"], // right after a compaction
    ["~/agent-workspace", "↑1.0k ↓48 $0.003 8.2%/1.0M      some-model"], // auto-compact off
    ["~/my repo (feat/x) • a session name", "8.2%/128k (auto)      some-model"],
  ]) {
    const screen = fixture("pi-question").replace(/^~\/agent-workspace$/m, cwd).replace(/^↑.*$/m, () => stats);
    assert.ok(screen.includes(`${cwd}\n${stats}`));
    assert.equal(parseLastMessage(screen, "pi").message, want, `${cwd} | ${stats}`);
  }
});

test("Pi: other parsers find nothing on a pi screen", () => {
  assert.equal(parseClaudeMessage(fixture("pi-question")).message, "", "Claude's parser needs its ❯ prompt marker");
  assert.equal(parseLastMessage(fixture("pi-question"), null).message, "", "without an app report no format matches");
});

test("normalize: a list of questions never becomes clickable options", () => {
  const n = normalize({ asks: true, options: ["What A?", "What B?", "Also C?"], questions: [], recommended: 0 });
  assert.deepEqual(n.options, []);
  assert.equal(n.recommended, null);
  assert.deepEqual(n.questions.map((q) => q.text), ["What A?", "What B?", "Also C?"]);
});

test("normalize: real options stay, and per-question options are cleaned", () => {
  const n = normalize({ asks: true, options: ["SQLite", "JSON file"], questions: [], recommended: 0 });
  assert.deepEqual(n.options, ["SQLite", "JSON file"]);
  assert.equal(n.recommended, 0);
  const m = normalize({ asks: true, options: [], questions: [{ text: "Who?", options: ["A", "B"], recommended: 7 }, { text: "Which?", options: ["C"], recommended: 0 }], recommended: null });
  assert.deepEqual(m.questions.map((q) => [q.text, q.options, q.recommended]), [["Who?", ["A", "B"], null], ["Which?", ["C"], 0]]);
  assert.equal(normalize(null), null);
});
