// OpenCode: cards come from its server and are answered there. A scripted `opencode api`.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import Asks from "../mods/asks/main.js";
import { Engine } from "../mods/tabs-asks/engine.js";
import { readState } from "../mods/asks/state.js";
import { parseGrill } from "../mods/tabs-asks/parse.js";
import { resetHerdr } from "./herdr-stub.mjs";

const H = globalThis.__herdr;
const ok = (value) => ({ code: 0, stdout: value === null ? "" : JSON.stringify(value), stderr: "" });
let jobs, server;
const cx = { notify() {}, spawn: (fn) => { jobs.push(fn(cx)); }, timer: { after: (_ms, cb) => queueMicrotask(cb), every() {} } };
const settle = async () => { while (jobs.length) await jobs.shift(); };

beforeEach(() => {
  resetHerdr(); jobs = [];
  server = { forms: [], permissions: [], messages: [], posts: [], refuse: null, model: null };
  H.hc = async () => ok({ records: { ses_root: {} } });
  H.exec = async (cmd, args) => {
    if (cmd === "sh") return /opencode/.test(args[1]) ? ok(null) : { code: 1, stdout: "", stderr: "" };
    const [, method, path, , data] = args;
    if (path.startsWith("/api/experimental")) return ok({ data: { text: JSON.stringify(server.model) } });
    if (method === "POST") { server.posts.push([path, JSON.parse(data)]); return server.refuse ?? ok(null); }
    if (path.startsWith("/api/form")) return ok({ data: server.forms });
    if (path.startsWith("/api/permission")) return ok({ data: server.permissions });
    if (path.includes("/message")) return ok({ data: server.messages });
    return ok({ data: { id: path.split("/").pop(), title: "Child", parentID: path.endsWith("ses_child") ? "ses_root" : undefined, location: { directory: "/x" } } });
  };
});
const terminal = (status, turn = 1) => { H.terminals = [{ address: "t1", state: "live", status, report: { app: "opencode", state: status }, turn, labels: {} }]; };
const engine = () => Object.assign(new Engine(), { config: { log: "" } });
const panel = () => Object.assign(Object.create(Asks.prototype), { config: { log: "" }, input: { set_value() {}, focus() {} }, drafts: {} });
const cards = (state = "pending") => readState().asks.filter((a) => a.state === state);
const field = (key, type, labels) => ({ key, type, description: `${key}?`, custom: true, options: labels.map((l) => ({ value: l.toLowerCase(), label: l })) });
const said = (id, text) => ({ id, type: "assistant", content: [{ type: "text", text }] });
const user = { id: "msg_u", type: "user", text: "go" };

test("a sub-agent's permission is a card, other sessions' are not; the answer goes to the sub-agent", async () => {
  server.permissions = [
    { id: "per_1", sessionID: "ses_child", action: "shell", resources: ["kubectl delete pod x"], save: ["kubectl *"] },
    { id: "per_2", sessionID: "ses_other", action: "shell", resources: ["ls"] },
  ];
  terminal("blocked"); engine().tick(cx); await settle();
  assert.deepEqual(cards().map((a) => a.question), ["Allow shell: kubectl delete pod x"]);
  panel().answer(cards()[0], cards()[0].options.at(-1), cx); await settle();
  assert.deepEqual(server.posts, [["/api/session/ses_child/permission/per_1/reply", { decision: "reject" }]]);
  assert.equal(cards("delivered").length, 1);
});

test("a dialog with several questions is answered in one reply, with option values", async () => {
  server.forms = [{ id: "frm_1", sessionID: "ses_root", title: "Questions", fields: [field("q0", "string", ["Red", "Blue"]), field("q1", "multiselect", ["S", "M", "L"])] }];
  terminal("blocked"); engine().tick(cx); await settle();
  const p = panel(), [ask] = cards();
  p.draft(ask.id, 0, "Purple"); for (const x of ["S", "M", "L", "M"]) p.draft(ask.id, 1, x, true);
  p.sendDrafts(ask, cx); await settle();
  assert.deepEqual(server.posts[0][1], { answer: { q0: "Purple", q1: ["s", "l"] } });
});

test("a refused answer: gone means resolved elsewhere, anything else can be retried", async () => {
  server.forms = [{ id: "frm_1", sessionID: "ses_root", title: "Q", fields: [field("q0", "string", ["Red"])] }];
  terminal("blocked"); engine().tick(cx); await settle();
  const p = panel();
  server.refuse = { code: 1, stdout: "", stderr: "connection refused" };
  p.answer(cards()[0], cards()[0].options[0], cx); await settle();
  assert.equal(cards("failed").length, 1);
  server.refuse = { code: 1, stdout: '{"_tag":"FormAlreadySettledError","message":"settled"}', stderr: "" };
  p.retry(cards("failed")[0], cx); await settle();
  assert.equal(cards("stale").length, 1);
});

test("a grilling round is a card without a model, survives a sub-agent's result, and goes when answered", async () => {
  const round = said("msg_1", fs.readFileSync(new URL("./fixtures/grill-round.txt", import.meta.url), "utf8"));
  server.messages = [round, user];
  const e = engine();
  terminal("working"); e.tick(cx); await settle();
  terminal("idle"); e.tick(cx); await settle();
  assert.equal(cards().length, 1);
  server.messages = [said("msg_2", "The explorer is back. Nothing changes."), { id: "msg_s", type: "synthetic" }, round, user];
  terminal("idle", 2); e.tick(cx); await settle();
  assert.equal(cards().length, 1, "still open after the sub-agent's turn");
  const p = panel(), [ask] = cards();
  p.draft(ask.id, 0, ask.questions[0].options[0].label); p.sendDrafts(ask, cx); await settle();
  const [path, { text }] = server.posts[0];
  assert.equal(path, "/api/session/ses_root/prompt");
  assert.match(text, /^Q1\. Pin the version → Yes, pin 3\.6\.5\.\nNot answered yet, ask again: Q2, Q3$/);
});

test("a prose question answered in the terminal closes its card", async () => {
  server.model = { asks: true, kind: "QUESTION", question: "Which colour?", options: ["Red"], questions: [], recommended: null, context: "", confidence: 0.9 };
  server.messages = [said("msg_1", "Which colour?"), user];
  const e = engine();
  terminal("working"); e.tick(cx); await settle();
  terminal("idle"); e.tick(cx); await settle();
  assert.equal(cards()[0].question, "Which colour?");
  server.messages = [{ ...user, id: "msg_u2" }, ...server.messages];
  terminal("working", 2); e.tick(cx); await settle();
  assert.equal(cards().length, 0);
});

test("parseGrill keeps each question's body and recommended answer, and ignores other prose", () => {
  const round = parseGrill(fs.readFileSync(new URL("./fixtures/grill-round.txt", import.meta.url), "utf8"));
  assert.deepEqual(round.map((q) => [q.label, q.text, q.recommended]), [["Q1", "Pin the version", 0], ["Q2", "Rollout order", 0], ["Q3", "Budget", null]]);
  assert.match(round[1].detail, /- A: staging first/);
  assert.deepEqual(parseGrill("Done. Why? ➡️ because"), []);
});

test("mods/asks/opencode.js and mods/tabs-asks/opencode.js are identical", () => {
  const read = (mod) => fs.readFileSync(new URL(`../mods/${mod}/opencode.js`, import.meta.url), "utf8");
  assert.equal(read("asks"), read("tabs-asks"));
});
