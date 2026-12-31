// What stands around an Antigravity card, the same as for the other agents: the decisions
// log, the agent's name, icon and space, the toast, and the count per space. Scripted hc.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import Asks from "../mods/asks/main.js";
import { Engine } from "../mods/tabs-asks/engine.js";
import { readState } from "../mods/asks/state.js";
import { resetHerdr } from "./herdr-stub.mjs";

const H = globalThis.__herdr;
const fixture = (name) => fs.readFileSync(new URL(`./fixtures/antigravity-${name}.txt`, import.meta.url), "utf8");
const src = (path) => fs.readFileSync(new URL(`../mods/${path}`, import.meta.url), "utf8");
const PROGRAM = { key: "antigravity", name: "Antigravity", icon: "icons/antigravity.svg", tint: false };
const DONE = "────\n> go\n\n? Which colour?\n> Red\n\n  Noted.\n\n────────\n>\n────────\n? for shortcuts\n";

let clock = 0;
const realNow = Date.now;
const jobs = [];
const cx = { notify() {}, spawn: (fn) => { jobs.push(fn(cx)); }, timer: { after: (ms, cb) => { clock += ms; queueMicrotask(cb); }, every() {} } };
const settle = async () => { while (jobs.length) await jobs.shift(); };
beforeEach(() => { resetHerdr(); clock = 0; jobs.length = 0; Date.now = () => realNow() + clock; });

// One Antigravity agent in the tab "billing" of the space "Shop", sitting at a dialog.
function agent(screen = fixture("dialog")) {
  const a = { screen, state: "blocked", turn: 4, lines: [], onKey: () => {} };
  const status = () => (a.state === "blocked" ? { app: "antigravity", kind: "question", msg: "Which colour?", state: "blocked" } : { app: "antigravity", state: a.state });
  const sync = () => { H.terminals = [{ address: "t1", state: "live", cwd: "/work/shop", status: status(), turn: a.turn, labels: { "herdr.space": "sp1", where: "Shop / billing" } }]; };
  sync();
  H.agents = [{ address: "t1", pane: "p1", space: "sp1", space_name: "Shop", tab_name: "billing", title: "Antigravity CLI", app: "antigravity", program: PROGRAM }];
  H.hc = async (args) => {
    const [cmd] = args;
    if (cmd === "get") return { code: 0, stdout: JSON.stringify({ state: "live", status: status(), turn: a.turn }), stderr: "" };
    if (cmd === "read") return { code: 0, stdout: JSON.stringify({ text: a.screen }), stderr: "" };
    if (cmd === "keys") { a.onKey(args[2]); sync(); return { code: 0, stdout: "", stderr: "" }; }
    return { code: 1, stdout: "", stderr: `unexpected ${cmd}` };
  };
  H.exec = async (cmd, args) => { if (cmd === "sh" && String(args[1]).includes("printf")) a.lines.push({ line: args[3], path: args[4] }); return { code: 0, stdout: "", stderr: "" }; };
  return a;
}
const engine = (config = {}) => Object.assign(new Engine(), { config: { classify: "off", log: "~/.config/herdr-app/decisions/{space}.md", ...config } });
const panel = () => Object.assign(Object.create(Asks.prototype), { config: { log: "~/.config/herdr-app/decisions/{space}.md" }, input: { set_value() {}, focus() {} }, other: null, otherText: "", drafts: {}, boxes: {} });
const look = async (e) => { e.tick(cx); await settle(); };
// The count the two sidebars show for a space: the same line in both.
const COUNT = 'st.asks.filter((a) => a.state === "pending" && a.space === spaceId && a.kind !== "UNCLEAR").length';
const waiting = (spaceId) => readState().asks.filter((a) => a.state === "pending" && a.space === spaceId && a.kind !== "UNCLEAR").length;

test("the card carries the agent's tab name, its program and icon, and its space", async () => {
  agent();
  await look(engine());
  const [ask] = readState().asks;
  assert.equal(ask.agent, "billing");
  assert.deepEqual(ask.program, PROGRAM);
  assert.equal(ask.app, "antigravity");
  assert.equal(ask.space, "sp1");
  assert.equal(ask.space_name, "Shop");
  assert.equal(ask.cwd, "/work/shop");
});

test("an agent in a tab with no name is called by its program: Antigravity", async () => {
  agent();
  H.agents[0].tab_name = "3"; H.agents[0].title = "Antigravity";
  await look(engine());
  assert.equal(readState().asks[0].agent, "Antigravity");
});

test("one answer, one line in the space's decisions log", async () => {
  const a = agent();
  a.onKey = () => { a.state = "working"; a.screen = DONE; };
  const e = engine();
  await look(e);
  const [ask] = readState().asks;
  panel().answer(ask, ask.options.find((o) => o.label === "Red"), cx); await settle();
  await look(e); await look(e);
  assert.equal(a.lines.length, 1, "one line, also after the engine looked again");
  assert.equal(a.lines[0].path, "~/.config/herdr-app/decisions/Shop.md");
  assert.match(a.lines[0].line, /^- \d{4}-\d\d-\d\d \d\d:\d\d · billing @ shop · DECISION · Which colour\? → Red$/);
});

test("each question of a two-question dialog gets its own log line", async () => {
  const a = agent(fixture("dialog-1of2"));
  a.onKey = () => { if (a.screen === fixture("dialog-1of2")) a.screen = fixture("dialog-2of2"); else { a.state = "working"; a.screen = DONE; } };
  const e = engine(), p = panel();
  await look(e);
  let ask = readState().asks.find((x) => x.state === "pending");
  p.answer(ask, ask.options[2], cx); await settle();
  await look(e); await look(e);
  ask = readState().asks.find((x) => x.state === "pending");
  p.answer(ask, ask.options[1], cx); await settle();
  assert.deepEqual(a.lines.map((l) => l.line.replace(/^- \S+ \S+ · /, "")), ["billing @ shop · DECISION · Which colour? → Blue", "billing @ shop · DECISION · Which size? → Small"]);
});

test("the toast: once per dialog, naming the agent, and not for the terminal you are looking at", async () => {
  agent();
  const e = engine({ toast: true });
  await look(e); await look(e); await look(e);
  assert.equal(H.notices.length, 1);
  assert.equal(H.notices[0].title, "billing is asking");
  assert.equal(H.notices[0].body, "Which colour?");
  assert.deepEqual(H.notices[0].action, { name: "tabs-asks.open" });

  resetHerdr(); agent(); H.focused = { terminal: "t1" };
  await look(engine({ toast: true }));
  assert.equal(H.notices.length, 0, "you are already there");

  resetHerdr(); agent();
  await look(engine({ toast: false }));
  assert.equal(H.notices.length, 0, "toast off");
});

test("the count of its space goes up with the card and down with the answer", async () => {
  assert.ok(src("spaces-asks/main.js").includes(COUNT), "the classic sidebar counts this way");
  assert.ok(src("sheet-side-asks/spaces.js").includes(COUNT), "the sheet sidebar counts this way");
  const a = agent();
  a.onKey = () => { a.state = "working"; a.screen = DONE; };
  const e = engine();
  assert.equal(waiting("sp1"), 0);
  await look(e);
  assert.equal(waiting("sp1"), 1);
  assert.equal(waiting("sp2"), 0, "another space is not touched");
  const [ask] = readState().asks;
  panel().answer(ask, ask.options[0], cx); await settle();
  assert.equal(waiting("sp1"), 0);
});

test("a two-question dialog counts as one waiting ask at a time", async () => {
  const a = agent(fixture("dialog-1of2"));
  a.onKey = () => { a.screen = fixture("dialog-2of2"); };
  const e = engine(), p = panel();
  await look(e); await look(e);
  assert.equal(waiting("sp1"), 1);
  const ask = readState().asks.find((x) => x.state === "pending");
  p.answer(ask, ask.options[0], cx); await settle();
  await look(e); await look(e);
  assert.equal(waiting("sp1"), 1, "the second question took its place");
});
