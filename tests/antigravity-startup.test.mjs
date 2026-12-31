// Antigravity's sign-in report at start-up and its error stops. The reports are the ones
// Herdr gave for agy 1.6.4/1.6.5 (the start-up one was seen once and went away by itself;
// the error is from a session with its network cut, tests/fixtures/antigravity-error.txt).
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { Engine } from "../mods/tabs-asks/engine.js";
import { parseLastMessage } from "../mods/tabs-asks/parse.js";
import { readState, stillIdle } from "../mods/tabs-asks/state.js";
import { resetHerdr } from "./herdr-stub.mjs";

const H = globalThis.__herdr;
const SIGN_IN = { app: "antigravity", kind: "auth", msg: "Sign in required", state: "blocked" };
const ERROR = "failed to construct executor: plan model not specified; you must specify a valid model";
const cx = { spawn() {}, notify() {} };
const engine = () => Object.assign(new Engine(), { config: { classify: "off", toast: false } });
const terminal = (status, turn = 0) => ({ address: "t1", state: "live", name: "worker", cwd: "/repo", turn, labels: { "herdr.space": "sp1", where: "Lab / 1" }, status });
const cards = () => readState().asks;

const real = Date.now;
let now = 0;
beforeEach(() => { resetHerdr(); now = real(); Date.now = () => now; });
afterEach(() => { Date.now = real; });
const pass = (e, seconds) => { for (let i = 0; i < seconds / 2; i++) { now += 2000; e.tick(cx); } };

test("the sign-in report of a starting agy that goes away makes no card", () => {
  const e = engine();
  H.terminals = [terminal(SIGN_IN)];
  e.tick(cx); pass(e, 4);
  assert.equal(cards().length, 0, "no card in the first seconds");
  H.terminals = [terminal({ app: "antigravity", state: "idle" }, 1)];
  pass(e, 20);
  assert.equal(cards().length, 0, "and none later");
});

test("five starts in a row: no card", () => {
  const e = engine();
  for (let i = 0; i < 5; i++) {
    H.terminals = [terminal(SIGN_IN)]; e.tick(cx); pass(e, 2);
    H.terminals = [terminal({ app: "antigravity", state: "idle" }, 1)]; pass(e, 6);
    H.terminals = []; pass(e, 2);
  }
  assert.equal(cards().length, 0);
});

test("an agy that really is logged out gets its card once the report has stood", () => {
  const e = engine();
  H.terminals = [terminal(SIGN_IN)];
  e.tick(cx); pass(e, 4);
  assert.equal(cards().length, 0);
  pass(e, 4);
  const [ask, ...rest] = cards();
  assert.equal(rest.length, 0);
  assert.equal(ask.kind, "STOPPED");
  assert.equal(ask.state, "pending");
  assert.match(ask.question, /^Logged out: run \/login in the terminal\. \(Sign in required\)$/);
  assert.deepEqual(ask.options, [], "nothing to click: signing in happens in the terminal");
  pass(e, 20);
  assert.equal(cards().length, 1, "still one card");
});

test("the wait is Antigravity's alone: Claude Code's logged-out card comes at once", () => {
  const e = engine();
  H.terminals = [terminal({ app: "claude-code", kind: "auth", msg: "Please run /login", state: "blocked" }, 3)];
  e.tick(cx);
  assert.equal(cards().length, 1);
  assert.equal(cards()[0].kind, "STOPPED");
});

test("a turn that stops on an error: one card with Continue, typed as a message", () => {
  const e = engine();
  H.terminals = [terminal({ app: "antigravity", state: "error", msg: ERROR }, 3)];
  e.tick(cx); e.tick(cx);
  const [ask, ...rest] = cards();
  assert.equal(rest.length, 0, "one card per turn however often the engine looks");
  assert.equal(ask.id, "t1:e:3");
  assert.equal(ask.kind, "STOPPED");
  assert.equal(ask.app, "antigravity");
  assert.equal(ask.question, ERROR);
  assert.equal(ask.delivery, "send");
  assert.deepEqual(ask.options, [{ n: 1, label: "Continue", send: "continue", detail: "" }]);
  assert.equal(stillIdle(ask), true, "Continue may be sent while the error stands");
});

test("the error screen itself is not read as a question from the agent", () => {
  const r = parseLastMessage(fs.readFileSync(new URL("./fixtures/antigravity-error.txt", import.meta.url), "utf8"), "antigravity");
  assert.equal(r.hasQuestion, false);
  assert.equal(r.message, "");
});

test("the error card goes once the agent works again", () => {
  const e = engine();
  H.terminals = [terminal({ app: "antigravity", state: "error", msg: ERROR }, 3)];
  e.tick(cx);
  H.terminals = [terminal({ app: "antigravity", state: "working" }, 4)];
  pass(e, 6);
  assert.equal(cards()[0].state, "stale");
  assert.equal(cards()[0].note, "Continued in terminal");
});

// Continue from the panel, as seen live on 29 Dec 2026: hc reported that the paste started
// nothing, the text sat in the input box, Enter sent it, and agy then stood idle on the same
// turn for a moment before it reported anything new.
const { default: Asks } = await import("../mods/asks/main.js");
const panel = () => Object.assign(Object.create(Asks.prototype), { config: { log: "" }, input: { set_value() {}, focus() {} }, other: null, otherText: "", drafts: {}, boxes: {} });
function stopped(app) {
  const a = { state: "error", turn: 2, did: [] };
  const status = () => ({ app, state: a.state, msg: a.state === "error" ? ERROR : "" });
  const sync = () => { H.terminals = [terminal(status(), a.turn)]; };
  sync();
  H.hc = async (args) => {
    const [cmd] = args;
    if (cmd === "get") return { code: 0, stdout: JSON.stringify({ state: "live", status: status(), turn: a.turn }), stderr: "" };
    if (cmd === "read") return { code: 0, stdout: JSON.stringify({ text: "────\n> Say hello.\n\n⚠ failed\n\n────────\n> continue\n────────\n? for shortcuts\n" }), stderr: "" };
    if (cmd === "send") { a.did.push("send"); return { code: 0, stdout: JSON.stringify({ started: false, status: "error", turn: a.turn }), stderr: "" }; }
    if (cmd === "keys") { a.did.push(`key ${args[2]}`); a.state = "idle"; sync(); return { code: 0, stdout: "", stderr: "" }; }
    return { code: 1, stdout: "", stderr: "" };
  };
  return a;
}
async function pressContinue(app) {
  const a = stopped(app);
  const e = engine(); e.tick(cx);
  const ask = cards()[0];
  let job = null;
  let clock = 0;
  Date.now = () => now + clock;
  const pcx = { notify() {}, spawn: (fn) => { job = fn(pcx); }, timer: { after: (ms, cb) => { clock += ms; queueMicrotask(cb); }, every() {} } };
  panel().answer(ask, ask.options[0], pcx); await job;
  return { a, card: cards().find((x) => x.id === ask.id) };
}

test("Continue that needed an Enter and left agy idle on the same turn counts as delivered", async () => {
  const { a, card } = await pressContinue("antigravity");
  assert.deepEqual(a.did, ["send", "key enter"], "sent once, then Enter for the text in the box");
  assert.equal(card.state, "delivered");
  assert.equal(card.answer, "continue");
});

test("that reading is Antigravity's alone: Claude Code's card keeps its rule", async () => {
  const { card } = await pressContinue("claude-code");
  assert.equal(card.state, "failed");
});
