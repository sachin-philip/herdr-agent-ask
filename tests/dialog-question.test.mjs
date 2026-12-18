// A pi dialog (rpiv ask_user_question): the report only says "Waiting for your answer" — pi's
// blocked reports never carry the question text. The card must show the real question line from
// the dialog screen, with the options and details parsed off it.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { Engine } from "../mods/tabs-asks/engine.js";
import { readState } from "../mods/tabs-asks/state.js";
import { resetHerdr } from "./herdr-stub.mjs";

const H = globalThis.__herdr;
const fixture = (n) => fs.readFileSync(new URL(`./fixtures/${n}.txt`, import.meta.url), "utf8");
const cx = { notify() {}, spawn: (fn) => (cx.last = fn(cx)), timer: { after() {}, every() {} } };

beforeEach(() => resetHerdr());

test("a pi dialog card takes the question text from the screen, not the report's label", async () => {
  H.terminals = [{ address: "t1", state: "live", name: "pi", cwd: "/repo", turn: 1, labels: {},
    status: { app: "pi", state: "blocked", msg: "Waiting for your answer", kind: "question" } }];
  H.hc = async (args) => args[0] === "read"
    ? { code: 0, stdout: JSON.stringify({ text: fixture("pi-dialog-question") }), stderr: "" }
    : { code: 1, stdout: "", stderr: `unexpected ${args[0]}` };
  const e = Object.assign(new Engine(), { config: { toast: false } });
  e.tick(cx);
  const ask = readState().asks.find((a) => a.address === "t1");
  assert.ok(ask, "the blocked report makes a card at once");
  assert.equal(ask.source, "report");
  assert.equal(ask.kind, "QUESTION");
  assert.equal(ask.question, "Waiting for your answer", "before enrich: the report's label");
  await cx.last; // enrich reads the screen and patches the card
  const card = readState().asks.find((a) => a.id === ask.id);
  assert.equal(card.question, "Which database should the new service use?");
  assert.deepEqual(card.options.map((o) => o.label), ["Postgres (recommended)", "SQLite", "MySQL", "Type something."]);
  assert.equal(card.options[0].detail, "Recommended option for the new service's database.");
  assert.equal(card.source, "report", "still report-driven: no classifier ran");
});