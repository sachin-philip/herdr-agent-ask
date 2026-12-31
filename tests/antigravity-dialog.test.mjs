// Antigravity's question dialog, from real screens (tests/fixtures/antigravity-dialog*.txt):
// one card per question, answered with one key and never an Enter. Run against a scripted hc
// and a fake clock: no app, no agent.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import Asks from "../mods/asks/main.js";
import { Engine } from "../mods/tabs-asks/engine.js";
import { readState } from "../mods/asks/state.js";
import { antigravityDialog } from "../mods/asks/antigravity.js";
import { resetHerdr } from "./herdr-stub.mjs";

const H = globalThis.__herdr;
const fixture = (name) => fs.readFileSync(new URL(`./fixtures/antigravity-${name}.txt`, import.meta.url), "utf8");
const DONE = "────\n> go\n\n? Which colour?\n> Blue\n? Which size?\n> Small\n\n  Noted.\n\n────────\n>\n────────\n? for shortcuts\n";

let clock = 0;
const realNow = Date.now;
const jobs = [];
const cx = { notify() {}, spawn: (fn) => { jobs.push(fn(cx)); }, timer: { after: (ms, cb) => { clock += ms; queueMicrotask(cb); }, every() {} } };
const settle = async () => { while (jobs.length) await jobs.shift(); };
beforeEach(() => { resetHerdr(); clock = 0; jobs.length = 0; Date.now = () => realNow() + clock; });

// One Antigravity agent sitting at a dialog. `onKey(key)` says what a key does to it.
function agent(screen, { msg = "Which colour?", turn = 6 } = {}) {
  const a = { screen, state: "blocked", msg, turn, keys: [], sends: [], onKey: () => {} };
  const status = () => (a.state === "blocked" ? { app: "antigravity", kind: "question", msg: a.msg, state: "blocked" } : { app: "antigravity", state: a.state, msg: "Noted." });
  const sync = () => { H.terminals = [{ address: "t1", state: "live", status: status(), turn: a.turn, labels: { where: "Lab / 1" } }]; };
  sync();
  H.hc = async (args) => {
    const [cmd] = args;
    if (cmd === "get") return { code: 0, stdout: JSON.stringify({ state: "live", status: status(), turn: a.turn }), stderr: "" };
    if (cmd === "read") return { code: 0, stdout: JSON.stringify({ text: a.screen }), stderr: "" };
    if (cmd === "keys") { a.keys.push(args.slice(2).join(" ")); a.onKey(args[2]); sync(); return { code: 0, stdout: "", stderr: "" }; }
    if (cmd === "send") { a.sends.push(args.at(-1)); return { code: 0, stdout: "{}", stderr: "" }; }
    return { code: 1, stdout: "", stderr: `unexpected ${cmd}` };
  };
  a.sync = sync;
  return a;
}
const engine = () => Object.assign(new Engine(), { config: { classify: "off", log: "" } });
const panel = () => Object.assign(Object.create(Asks.prototype), { config: { log: "" }, input: { set_value() {}, focus() {} }, other: null, otherText: "", drafts: {}, boxes: {} });
const look = async (e) => { e.tick(cx); await settle(); };
const cards = (state) => readState().asks.filter((a) => !state || a.state === state);
const pick = (ask, label) => ask.options.find((o) => o.label === label);

test("the dialog reader: which question is up, its answers, the recommended one, no Write-in", () => {
  const one = antigravityDialog(fixture("dialog"));
  assert.deepEqual([one.n, one.of, one.question], [1, 1, "Which colour?"]);
  assert.deepEqual(one.options.map((o) => `${o.n} ${o.label}`), ["1 Green", "2 Red", "3 Blue"]);
  assert.equal(one.recommended, 0);
  assert.equal(one.writeIn, 4);
  const first = antigravityDialog(fixture("dialog-1of2")), second = antigravityDialog(fixture("dialog-2of2"));
  assert.deepEqual([first.n, first.of, first.question], [1, 2, "Which colour?"]);
  assert.deepEqual([second.n, second.of, second.question], [2, 2, "Which size?"]);
  assert.deepEqual(second.options.map((o) => `${o.n} ${o.label}`), ["1 Medium", "2 Small", "3 Large"]);
  assert.equal(antigravityDialog(DONE), null, "an answered dialog's remnants are not a dialog");
  assert.equal(antigravityDialog(""), null);
});

test("two questions: one card for the question that is up, and only that one", async () => {
  agent(fixture("dialog-1of2"));
  const e = engine();
  await look(e); await look(e); await look(e);
  const all = cards();
  assert.equal(all.length, 1);
  assert.match(all[0].id, /^t1:6:\w+#1$/);
  assert.deepEqual(all[0].step, { n: 1, of: 2 });
  assert.equal(all[0].question, "Which colour?");
  assert.deepEqual(all[0].options.map((o) => o.label), ["Green", "Red", "Blue"]);
  assert.equal(all[0].recommended, 0);
  assert.equal(all[0].context, "Question 1 of 2");
  assert.equal(all[0].state, "pending");
});

test("answering question 1 presses one key and no Enter; question 2 then gets its own card", async () => {
  const a = agent(fixture("dialog-1of2"));
  a.onKey = (k) => { if (a.screen === fixture("dialog-1of2") && k === "3") a.screen = fixture("dialog-2of2"); };
  const e = engine(), p = panel();
  await look(e);
  const q1 = cards("pending")[0];
  p.answer(q1, pick(q1, "Blue"), cx); await settle();
  assert.deepEqual(a.keys, ["3"], "one key, no Enter");
  assert.equal(readState().asks.find((x) => x.id === q1.id).state, "delivered");
  assert.equal(readState().asks.find((x) => x.id === q1.id).answer, "Blue");
  await look(e); await look(e);
  const open = cards("pending");
  assert.equal(open.length, 1, "the second question is a card of its own");
  assert.match(open[0].id, /#2$/);
  assert.equal(open[0].question, "Which size?");
  assert.deepEqual(open[0].options.map((o) => o.label), ["Medium", "Small", "Large"]);
  assert.equal(cards().length, 2);

  // The last question: its key submits the dialog, the agent goes on.
  a.onKey = (k) => { if (k === "2") { a.state = "working"; a.screen = DONE; } };
  p.answer(open[0], pick(open[0], "Small"), cx); await settle();
  assert.deepEqual(a.keys, ["3", "2"], "again one key, no Enter");
  assert.equal(readState().asks.find((x) => x.id === open[0].id).state, "delivered");
  assert.equal(readState().asks.find((x) => x.id === open[0].id).answer, "Small");
  await look(e);
  assert.equal(cards("pending").length, 0);
});

test("question 1 answered in the terminal: its card ends, question 2 gets a card, nothing is pressed", async () => {
  const a = agent(fixture("dialog-1of2"));
  const e = engine();
  await look(e);
  const q1 = cards("pending")[0];
  a.screen = fixture("dialog-2of2");            // the person pressed a key in the terminal; the report stays the same
  await look(e); await look(e); await look(e);
  const was = readState().asks.find((x) => x.id === q1.id);
  assert.equal(was.state, "stale");
  assert.equal(was.note, "Answered in terminal");
  assert.equal(cards("pending").length, 1);
  assert.equal(cards("pending")[0].question, "Which size?");
  assert.deepEqual(a.keys, []);
});

test("a card whose question is no longer the one on screen presses nothing", async () => {
  const a = agent(fixture("dialog-1of2"));
  const e = engine(), p = panel();
  await look(e);
  const q1 = cards("pending")[0];
  a.screen = fixture("dialog-2of2");            // moved on before the engine looked again
  p.answer(q1, pick(q1, "Green"), cx); await settle();
  assert.deepEqual(a.keys, [], "Green is number 1, which would have picked Medium");
  const now = readState().asks.find((x) => x.id === q1.id);
  assert.equal(now.state, "failed");
  assert.match(now.error, /another question is on screen/);
});

test("a key the dialog did not take: the card says not delivered, and Enter is not pressed", async () => {
  const a = agent(fixture("dialog-1of2"));
  const e = engine(), p = panel();
  await look(e);
  const q1 = cards("pending")[0];
  p.answer(q1, pick(q1, "Red"), cx); await settle();
  assert.deepEqual(a.keys, ["2"]);
  const now = readState().asks.find((x) => x.id === q1.id);
  assert.equal(now.state, "failed");
  assert.match(now.error, /Not delivered/);
});

test("one question: a plain card, answered with one key and no Enter", async () => {
  const a = agent(fixture("dialog"), { turn: 4 });
  a.onKey = (k) => { if (k === "2") { a.state = "working"; a.screen = DONE; } };
  const e = engine(), p = panel();
  await look(e); await look(e);
  const all = cards();
  assert.equal(all.length, 1);
  assert.equal(all[0].step, undefined, "no step: there is only one question");
  assert.doesNotMatch(all[0].id, /#/);
  assert.deepEqual(all[0].options.map((o) => `${o.n} ${o.label}`), ["1 Green", "2 Red", "3 Blue"]);
  assert.equal(all[0].write_in, 4);
  p.answer(all[0], pick(all[0], "Red"), cx); await settle();
  assert.deepEqual(a.keys, ["2"]);
  assert.equal(readState().asks.find((x) => x.id === all[0].id).state, "delivered");
});

test("a dialog that cannot be read: the card presses nothing and says to answer in the terminal", async () => {
  const a = agent(fixture("dialog-1of2"));
  const e = engine(), p = panel();
  await look(e);
  const q1 = cards("pending")[0];
  a.screen = "some other screen\n> 1. Green\n  2. Red\n";
  p.answer(q1, pick(q1, "Green"), cx); await settle();
  assert.deepEqual(a.keys, []);
  assert.match(readState().asks.find((x) => x.id === q1.id).error, /Answer it in the terminal/);
});

test("accept (the key command's path) takes the recommended answer of the question that is up", async () => {
  const a = agent(fixture("dialog-2of2"));
  a.onKey = () => { a.state = "working"; a.screen = DONE; };
  const e = engine(), p = panel();
  await look(e);
  const q2 = cards("pending")[0];
  p.answer(q2, q2.options[q2.recommended ?? 0], cx); await settle();
  assert.deepEqual(a.keys, ["1"]);
  assert.equal(readState().asks.find((x) => x.id === q2.id).answer, "Medium");
});

test("mods/asks/antigravity.js and mods/tabs-asks/antigravity.js are identical", () => {
  const read = (mod) => fs.readFileSync(new URL(`../mods/${mod}/antigravity.js`, import.meta.url), "utf8");
  assert.equal(read("asks"), read("tabs-asks"));
});
