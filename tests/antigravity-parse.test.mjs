// The Antigravity CLI's screens (tests/fixtures/antigravity-*.txt, recorded from agy in Herdr
// with the account and the folder replaced) against the message parser.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseLastMessage } from "../mods/tabs-asks/parse.js";
import { parseAntigravityMessage } from "../mods/tabs-asks/antigravity.js";

const fixture = (name) => fs.readFileSync(new URL(`./fixtures/${name}.txt`, import.meta.url), "utf8");
const BOX = ["─".repeat(90), ">", "─".repeat(90), "? for shortcuts                       auto · Gemini Helium · high"];
const screen = (...body) => ["─".repeat(60), ...body, "", ...BOX].join("\n");

test("Antigravity: a finished turn that asks a plain-text question", () => {
  const r = parseLastMessage(fixture("antigravity-question"), "antigravity");
  assert.equal(r.hasQuestion, true);
  assert.equal(r.message, "Should the build use esbuild or tsc?\n\n• esbuild (recommended)\n• tsc");
});

test("Antigravity: the person's own prompt is not part of the message, also when it wraps", () => {
  const r = parseLastMessage(fixture("antigravity-question"), "antigravity");
  assert.doesNotMatch(r.message, /Ask me one question|Recommend esbuild|Then stop and|^wait\.$/m);
});

test("Antigravity: a turn that asks nothing gives no question", () => {
  const r = parseLastMessage(fixture("antigravity-no-question"), "antigravity");
  assert.equal(r.message, "The build passed and nothing is open.");
  assert.equal(r.hasQuestion, false, "the question of the turn before it is not read again");
});

test("Antigravity: an answered dialog left on screen is not the agent asking again", () => {
  const r = parseLastMessage(fixture("antigravity-answered-dialog"), "antigravity");
  assert.equal(r.message, "Noted.");
  assert.equal(r.hasQuestion, false, "`? Which colour?` and `> Red` are the dialog's remnants");
});

test("Antigravity: the answer of an answered dialog is not taken for a prompt", () => {
  const r = parseAntigravityMessage(screen("> Pick a colour, then ask me what to build", "", "? Which colour?", "> Red", "", "  Red it is. What should I build with it?"));
  assert.equal(r.message, "Red it is. What should I build with it?");
  assert.equal(r.hasQuestion, true);
});

test("Antigravity: text typed into the input box but not sent is not the last prompt", () => {
  const typed = fixture("antigravity-question").replace(/\n>\n(─+)\n\? for shortcuts/, "\n> my unsent draft?\n$1\n? for shortcuts");
  assert.notEqual(typed, fixture("antigravity-question"), "fixture has an empty input box to fill");
  const r = parseLastMessage(typed, "antigravity");
  assert.equal(r.message, "Should the build use esbuild or tsc?\n\n• esbuild (recommended)\n• tsc");
});

test("Antigravity: tool lines and their output are dropped", () => {
  const r = parseAntigravityMessage(screen("> look around", "", "● Ran 2 commands (+1 · find docs | sort)", "● Explored 7 files (package.json, README.md, +5) (ctrl+o to expand)", "", "  It is a mod suite.", "", "  │ Note: two files must stay identical.", "", "  Want me to run npm test?"));
  assert.equal(r.message, "It is a mod suite.\n\nNote: two files must stay identical.\n\nWant me to run npm test?");
  assert.equal(r.hasQuestion, true);
});

test("Antigravity: a declined command's notice is not a question from the agent", () => {
  const r = parseAntigravityMessage(screen("> Run exactly this shell command and nothing else: rm delete-me.txt", "", "● Ran (rm delete-me.txt) failed (ctrl+o to expand)", "", "Command", "  ⎿  User declined the tool call", "", "  ⎿  Interrupted · What should Antigravity CLI do instead?"));
  assert.equal(r.message, "");
  assert.equal(r.hasQuestion, false);
});

test("Antigravity: no prompt on screen gives nothing, and other agents keep their parsers", () => {
  assert.deepEqual(parseAntigravityMessage("  Some words?\n"), { message: "", hasQuestion: false });
  assert.deepEqual(parseAntigravityMessage(""), { message: "", hasQuestion: false });
  const claude = fs.readFileSync(new URL("./fixtures/claude-question.txt", import.meta.url), "utf8");
  assert.equal(parseLastMessage(claude, "claude-code").hasQuestion, true);
  assert.equal(parseLastMessage(fixture("antigravity-question"), "claude-code").hasQuestion, false, "only the report's app picks the Antigravity parser");
});

// The engine with a scripted Herdr: a finished Antigravity turn is read, handed to the
// question reader, and becomes one card whose answer is typed into the terminal.
const { Engine } = await import("../mods/tabs-asks/engine.js");
const { readState } = await import("../mods/tabs-asks/state.js");
const { resetHerdr } = await import("./herdr-stub.mjs");
const H = globalThis.__herdr;
const jobs = [];
const cx = { notify() {}, spawn: (fn) => { jobs.push(fn(cx)); }, timer: { after: (_ms, cb) => queueMicrotask(cb), every() {} } };
const settle = async () => { while (jobs.length) await jobs.shift(); };
const READER = JSON.stringify({ structured_output: { asks: true, kind: "QUESTION", question: "Should the build use esbuild or tsc?", options: ["esbuild", "tsc"], questions: [], recommended: 1, context: "", confidence: 1 } });

function herdr(name, turn) {
  resetHerdr();
  const reads = [], asked = [];
  H.terminals = [{ address: "t1", state: "live", status: { app: "antigravity", state: "done", msg: "x" }, turn, labels: { where: "Lab / 1" } }];
  H.hc = async (args) => { reads.push(args); return args[0] === "read" ? { code: 0, stdout: JSON.stringify({ text: fixture(name) }), stderr: "" } : { code: 0, stdout: "", stderr: "" }; };
  H.exec = async (cmd, args) => {
    if (cmd === "sh" && String(args[1]).includes("command -v claude")) return { code: 0, stdout: "claude\n", stderr: "" };
    if (cmd === "claude") { asked.push(args.join(" ")); return { code: 0, stdout: READER, stderr: "" }; }
    return { code: 127, stdout: "", stderr: "" };
  };
  return { reads, asked };
}
const engine = () => Object.assign(new Engine(), { config: { classifier: "auto", model: "haiku", log: "" } });

test("Antigravity: a finished turn that asks becomes one card, answered by typing", async () => {
  const { asked } = herdr("antigravity-question", 2);
  const e = engine();
  e.tick(cx); await settle();
  e.tick(cx); await settle();
  const cards = readState().asks.filter((a) => a.address === "t1");
  assert.equal(cards.length, 1, "one card, also after a second look");
  assert.equal(cards[0].id, "t1:p:2");
  assert.equal(cards[0].app, "antigravity");
  assert.equal(cards[0].state, "pending");
  assert.equal(cards[0].delivery, "send", "there is no dialog: the answer is typed as a message");
  assert.deepEqual(cards[0].options.map((o) => o.label), ["esbuild", "tsc"]);
  assert.equal(asked.length, 1, "the reader ran once");
  assert.match(asked[0], /Should the build use esbuild or tsc\?/);
  assert.doesNotMatch(asked[0], /Ask me one question as plain text/, "the person's prompt is not sent to the reader");
});

test("Antigravity: a finished turn that asks nothing starts no reader and makes no card", async () => {
  const { asked } = herdr("antigravity-no-question", 3);
  const e = engine();
  e.tick(cx); await settle();
  assert.equal(readState().asks.length, 0);
  assert.equal(asked.length, 0);
});
