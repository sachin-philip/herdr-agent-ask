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

// A blocked terminal with the given report and screen, enriched: the finished card.
async function cardFor(status, screen) {
  H.terminals = [{ address: "t1", state: "live", name: status.app, cwd: "/repo", turn: 1, labels: {}, status: { state: "blocked", ...status } }];
  H.hc = async () => ({ code: 0, stdout: JSON.stringify({ text: screen }), stderr: "" });
  Object.assign(new Engine(), { config: { toast: false } }).tick(cx);
  await cx.last;
  return readState().asks.find((a) => a.address === "t1");
}
const WRAPPED = [" Should the migration keep the old column for one release so that", " rollback stays possible, or drop it now?", "", "❯ 1. Keep it", "  2. Drop it"].join("\n");
const FULL = "Should the migration keep the old column for one release so that rollback stays possible, or drop it now?";

// Only pi's report leaves the question out. (OpenCode's dialogs come from its API, not the screen.)
for (const app of ["claude-code", "codex", "some-new-agent"]) for (const msg of [`answer: ${FULL}`, `answer: ${FULL} (Keep it · Drop it)`]) {
  test(`${app}: the card keeps the report's question when the screen wraps it (${msg.endsWith(")") ? "with" : "without"} options)`, async () => {
    const card = await cardFor({ app, kind: "question", msg }, WRAPPED);
    assert.equal(card.question, FULL);
    assert.deepEqual(card.options.map((o) => o.label), ["Keep it", "Drop it"]);
  });
}

test("a pi dialog's wrapped question is joined back into one line", async () => {
  const card = await cardFor({ app: "pi", kind: "question", msg: "Waiting for your answer" }, WRAPPED);
  assert.equal(card.question, FULL);
});
