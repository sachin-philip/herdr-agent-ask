// A typed answer to Antigravity's dialog goes through its "Write-in..." choice
// (tests/fixtures/antigravity-write-in.txt is the text field it opens). Scripted hc, fake clock.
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
const DONE = "────\n> go\n\n? Which colour?\n> Teal, please\n\n  Teal, please\n\n────────\n>\n────────\n? for shortcuts\n";
const NO_WRITE_IN = fixture("dialog").replace(/\n\s*4\. Write-in\.\.\.\n/, "\n");

let clock = 0;
const realNow = Date.now;
const jobs = [];
const cx = { notify() {}, spawn: (fn) => { jobs.push(fn(cx)); }, timer: { after: (ms, cb) => { clock += ms; queueMicrotask(cb); }, every() {} } };
const settle = async () => { while (jobs.length) await jobs.shift(); };
beforeEach(() => { resetHerdr(); clock = 0; jobs.length = 0; Date.now = () => realNow() + clock; });

function agent(screen) {
  const a = { screen, state: "blocked", turn: 4, did: [], onKey: () => {}, onSend: () => {} };
  const status = () => (a.state === "blocked" ? { app: "antigravity", kind: "question", msg: "Which colour?", state: "blocked" } : { app: "antigravity", state: a.state });
  const sync = () => { H.terminals = [{ address: "t1", state: "live", status: status(), turn: a.turn, labels: {} }]; };
  sync();
  H.hc = async (args) => {
    const [cmd] = args;
    if (cmd === "get") return { code: 0, stdout: JSON.stringify({ state: "live", status: status(), turn: a.turn }), stderr: "" };
    if (cmd === "read") return { code: 0, stdout: JSON.stringify({ text: a.screen }), stderr: "" };
    if (cmd === "keys") { a.did.push(`key ${args[2]}`); a.onKey(args[2]); sync(); return { code: 0, stdout: "", stderr: "" }; }
    if (cmd === "send") { a.did.push(`type ${args.at(-1)}`); a.onSend(args.at(-1)); sync(); return { code: 0, stdout: "{}", stderr: "" }; }
    return { code: 1, stdout: "", stderr: `unexpected ${cmd}` };
  };
  return a;
}
const engine = () => Object.assign(new Engine(), { config: { classify: "off", log: "" } });
const panel = () => Object.assign(Object.create(Asks.prototype), { config: { log: "" }, input: { set_value() {}, focus() {} }, other: null, otherText: "", drafts: {}, boxes: {} });
const card = async () => { engine().tick(cx); await settle(); return readState().asks.find((a) => a.state === "pending"); };
const now = (ask) => readState().asks.find((a) => a.id === ask.id);

test("the reader sees the open text field", () => {
  const d = antigravityDialog(fixture("write-in"));
  assert.equal(d.typing, true);
  assert.equal(d.writeIn, 4);
  assert.equal(d.question, "Which colour?");
});

test("typed text: Write-in is chosen, the field opens, the text is typed once, the card is delivered", async () => {
  const a = agent(fixture("dialog"));
  a.onKey = (k) => { if (k === "4") a.screen = fixture("write-in"); };
  a.onSend = () => { a.state = "working"; a.screen = DONE; };
  const ask = await card();
  panel().sendText(ask, "Teal, please", cx); await settle();
  assert.deepEqual(a.did, ["key 4", "type Teal, please"]);
  assert.equal(now(ask).state, "delivered");
  assert.equal(now(ask).answer, "Teal, please");
});

test("text with a digit is never typed into the list of answers", async () => {
  const a = agent(fixture("dialog"));                       // Write-in is pressed but the field does not open
  const ask = await card();
  panel().sendText(ask, "2 of them", cx); await settle();
  assert.deepEqual(a.did, ["key 4"], "the text was not typed: its 2 would have picked Red");
  assert.equal(now(ask).state, "failed");
  assert.match(now(ask).error, /text field did not open/);
});

test("the field is already open (a retry): the text is typed without pressing Write-in again", async () => {
  const a = agent(fixture("write-in"));
  a.onSend = () => { a.state = "working"; a.screen = DONE; };
  const ask = await card();
  panel().sendText(ask, "Teal", cx); await settle();
  assert.deepEqual(a.did, ["type Teal"]);
  assert.equal(now(ask).state, "delivered");
});

test("a dialog with no Write-in choice: nothing is pressed or typed", async () => {
  const a = agent(NO_WRITE_IN);
  const ask = await card();
  assert.equal(ask.write_in ?? null, null);
  panel().sendText(ask, "Teal", cx); await settle();
  assert.deepEqual(a.did, []);
  assert.match(now(ask).error, /takes no typed answer/);
});

test("the dialog is gone before the text is sent: nothing is typed and the card says so", async () => {
  const a = agent(fixture("dialog"));
  const ask = await card();
  a.state = "done"; a.turn = 5; a.screen = DONE;
  H.terminals[0].status = { app: "antigravity", state: "done" }; H.terminals[0].turn = 5;
  panel().sendText(ask, "Teal", cx); await settle();
  assert.deepEqual(a.did, []);
  assert.equal(now(ask).state, "stale");
  assert.equal(now(ask).note, "Resolved in terminal");
});

test("several lines are sent as one line: a line break would submit the field early", async () => {
  const a = agent(fixture("write-in"));
  a.onSend = () => { a.state = "working"; a.screen = DONE; };
  const ask = await card();
  panel().sendText(ask, "Teal\nand a bit of grey", cx); await settle();
  assert.deepEqual(a.did, ["type Teal and a bit of grey"]);
});

test("typed text to one question of several: that question only, then the next is up", async () => {
  const a = agent(fixture("dialog-1of2"));
  a.onKey = (k) => { if (k === "4") a.screen = fixture("dialog-1of2").replace("  ↑/↓ Navigate", "  Your answer:\n\n  enter Submit · esc Back\n  ↑/↓ Navigate"); };
  a.onSend = () => { a.screen = fixture("dialog-2of2"); };
  const ask = await card();
  assert.deepEqual(ask.step, { n: 1, of: 2 });
  panel().sendText(ask, "Teal", cx); await settle();
  assert.deepEqual(a.did, ["key 4", "type Teal"]);
  assert.equal(now(ask).state, "delivered");
});
