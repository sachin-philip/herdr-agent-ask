// Antigravity's approval prompt (tests/fixtures/antigravity-approval.txt, a real `rm` it
// asked to run outside its auto mode): the card offers Allow and Deny, each pressing the key
// that answer has on screen. Scripted hc, fake clock.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import Asks from "../mods/asks/main.js";
import { Engine } from "../mods/tabs-asks/engine.js";
import { readState } from "../mods/asks/state.js";
import { parseReport } from "../mods/tabs-asks/parse.js";
import { antigravityApproval } from "../mods/asks/antigravity.js";
import { resetHerdr } from "./herdr-stub.mjs";

const H = globalThis.__herdr;
const APPROVAL = fs.readFileSync(new URL("./fixtures/antigravity-approval.txt", import.meta.url), "utf8");
const MSG = "Approve Bash: rm delete-me.txt";
const RAN = "────\n> go\n\n● Ran (rm delete-me.txt) (ctrl+o to expand)\n\n  Done.\n\n────────\n>\n────────\n? for shortcuts\n";
const DECLINED = "────\n> go\n\n● Ran (rm delete-me.txt) failed (ctrl+o to expand)\n\nCommand\n  ⎿  User declined the tool call\n\n  ⎿  Interrupted · What should Antigravity CLI do instead?\n────────\n>\n────────\n? for shortcuts\n";
const TRUST = ["Accessing workspace:", "", "~/project", "", "Do you trust the contents of this project?", "", "Antigravity CLI requires permission to read, edit, and execute files here.", "", "> Yes, I trust this folder", "  No, exit", "", "  ↑/↓ Navigate · enter Confirm"].join("\n");

let clock = 0;
const realNow = Date.now;
const jobs = [];
const cx = { notify() {}, spawn: (fn) => { jobs.push(fn(cx)); }, timer: { after: (ms, cb) => { clock += ms; queueMicrotask(cb); }, every() {} } };
const settle = async () => { while (jobs.length) await jobs.shift(); };
beforeEach(() => { resetHerdr(); clock = 0; jobs.length = 0; Date.now = () => realNow() + clock; });

function agent(screen, msg = MSG) {
  const a = { screen, state: "blocked", turn: 12, keys: [], onKey: () => {} };
  const status = () => (a.state === "blocked" ? { app: "antigravity", kind: "permission", msg, state: "blocked" } : { app: "antigravity", state: a.state });
  const sync = () => { H.terminals = [{ address: "t1", state: "live", status: status(), turn: a.turn, labels: {} }]; };
  sync();
  H.hc = async (args) => {
    const [cmd] = args;
    if (cmd === "get") return { code: 0, stdout: JSON.stringify({ state: "live", status: status(), turn: a.turn }), stderr: "" };
    if (cmd === "read") return { code: 0, stdout: JSON.stringify({ text: a.screen }), stderr: "" };
    if (cmd === "keys") { a.keys.push(args.slice(2).join(" ")); a.onKey(args[2]); sync(); return { code: 0, stdout: "", stderr: "" }; }
    return { code: 1, stdout: "", stderr: `unexpected ${cmd}` };
  };
  return a;
}
const engine = () => Object.assign(new Engine(), { config: { classify: "off", log: "" } });
const panel = () => Object.assign(Object.create(Asks.prototype), { config: { log: "" }, input: { set_value() {}, focus() {} }, other: null, otherText: "", drafts: {}, boxes: {} });
const card = async () => { const e = engine(); e.tick(cx); await settle(); e.tick(cx); await settle(); return readState().asks.find((a) => a.state === "pending"); };
const now = (ask) => readState().asks.find((a) => a.id === ask.id);

test("the report says what is to be approved", () => {
  const r = parseReport({ app: "antigravity", kind: "permission", msg: MSG });
  assert.equal(r.kind, "APPROVAL");
  assert.equal(r.question, "Allow Bash: rm delete-me.txt");
  assert.equal(parseReport({ kind: "permission", msg: "approve Bash: ls" }).question, "Allow Bash: ls", "Claude Code's lower-case report reads as before");
});

test("the reader: the command, the plain yes and the no, with wrapped answers put back together", () => {
  const a = antigravityApproval(APPROVAL);
  assert.equal(a.what, "rm delete-me.txt");
  assert.equal(a.question, "Run this command?");
  assert.deepEqual([a.allow.n, a.allow.label], [1, "Yes, run command"]);
  assert.deepEqual([a.deny.n, a.deny.label], [4, "No, cancel"]);
  assert.equal(a.options[1].label, "Yes, and always allow in this conversation for commands that start with 'rm delete-me.txt'");
  assert.equal(a.options[2].label, "Yes, and always allow for commands that start with 'rm delete-me.txt' (Persist to settings.json)");
  assert.equal(antigravityApproval(TRUST), null, "trusting a folder has no numbered answers");
  assert.equal(antigravityApproval(RAN), null);
});

test("the card shows the command with Allow and Deny, and no always-allow answer", async () => {
  agent(APPROVAL);
  const ask = await card();
  assert.equal(ask.kind, "APPROVAL");
  assert.equal(ask.question, "Allow Bash: rm delete-me.txt");
  assert.deepEqual(ask.options.map((o) => `${o.n} ${o.label}`), ["1 Allow", "4 Deny"]);
  assert.equal(ask.options[0].detail, "Yes, run command");
  assert.equal(ask.options[1].detail, "No, cancel");
  assert.equal(readState().asks.length, 1);
});

test("Allow presses the key of the plain yes, once, and no Enter", async () => {
  const a = agent(APPROVAL);
  a.onKey = (k) => { if (k === "1") { a.state = "working"; a.screen = RAN; } };
  const ask = await card();
  panel().answer(ask, ask.options[0], cx); await settle();
  assert.deepEqual(a.keys, ["1"]);
  assert.equal(now(ask).state, "delivered");
  assert.equal(now(ask).answer, "Allow");
});

test("Deny presses the key of the no; the card is answered, not 'declined in terminal'", async () => {
  const a = agent(APPROVAL);
  a.onKey = (k) => { if (k === "4") { a.state = "idle"; a.turn = 13; a.screen = DECLINED; } };
  const ask = await card();
  panel().answer(ask, ask.options[1], cx); await settle();
  assert.deepEqual(a.keys, ["4"]);
  assert.equal(now(ask).state, "delivered");
  assert.equal(now(ask).answer, "Deny");
});

test("a key the prompt did not take: not delivered, and no Enter (the cursor sits on yes)", async () => {
  const a = agent(APPROVAL);
  const ask = await card();
  panel().answer(ask, ask.options[1], cx); await settle();
  assert.deepEqual(a.keys, ["4"]);
  assert.equal(now(ask).state, "failed");
  assert.match(now(ask).error, /Not delivered/);
});

test("a screen that is not the approval presses nothing", async () => {
  const a = agent(APPROVAL);
  const ask = await card();
  a.screen = TRUST;
  panel().answer(ask, ask.options[0], cx); await settle();
  assert.deepEqual(a.keys, []);
  assert.match(now(ask).error, /Answer it in the terminal/);
});

test("the answers moved (Deny is now another number): nothing is pressed", async () => {
  const a = agent(APPROVAL);
  const ask = await card();
  a.screen = APPROVAL.replace(/\n\s*3\. Yes, and always allow for[^\n]*\n[^\n]*\n\s*4\. No, cancel/, "\n  3. No, cancel");
  assert.equal(antigravityApproval(a.screen).deny.n, 3, "the changed screen is still an approval");
  panel().answer(ask, ask.options[1], cx); await settle();
  assert.deepEqual(a.keys, []);
  assert.equal(now(ask).state, "failed");
});

test("trusting a folder: a card with no answers, so nothing can be pressed from Asks", async () => {
  agent(TRUST, "Trust this folder?");
  const ask = await card();
  assert.equal(ask.kind, "APPROVAL");
  assert.match(ask.question, /Trust this folder\?/);
  assert.deepEqual(ask.options, []);
});
