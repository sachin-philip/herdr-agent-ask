// Live helper for scripts/e2e.py: the Asks panel's own answer code (mods/asks/main.js) run
// outside the app against the real `hc`, for what no panel command can do: typing an answer.
// The card comes from the running app's state; only the click is stood in for.
//   node --import ./tests/register.mjs scripts/e2e-panel.mjs type <terminal> <card id> <text>
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";

const [what, address, cardId, text] = process.argv.slice(2);
if (what !== "type" || !address || !cardId || !text) { console.error("usage: e2e-panel.mjs type <terminal> <card id> <text>"); process.exit(2); }
await import("../tests/herdr-stub.mjs");
const H = globalThis.__herdr;
const env = { ...process.env }; delete env.HC_TERMINAL_ID; delete env.HC_TERMINAL_SOCKET;
const did = [];
const hc = (args) => new Promise((res) => execFile("hc", args, { env }, (e, stdout, stderr) => res({ code: e ? (typeof e.code === "number" ? e.code : 1) : 0, stdout: stdout ?? "", stderr: stderr ?? "" })));
H.hc = (args) => { if (args[0] === "keys" || args[0] === "send") did.push(args[0] === "keys" ? `key ${args[2]}` : `type ${args.at(-1)}`); return hc(args); };
H.exec = async () => ({ code: 0, stdout: "", stderr: "" });   // the decisions log is the app's to write

const real = JSON.parse(fs.readFileSync(`${os.homedir()}/.config/herdr-app/shared.json`, "utf8"))["asks.state"];
const ask = real.asks.find((a) => a.id === cardId);
if (!ask) { console.log(JSON.stringify({ state: "no such card", did })); process.exit(1); }
H.store.set("asks.state", { ...real, asks: [ask] });
const g = JSON.parse((await hc(["get", address, "--json"])).stdout);
H.terminals = [{ address, state: g.state, status: g.status, turn: g.turn, labels: g.labels ?? {} }];

const { default: Asks } = await import("../mods/asks/main.js");
const { readState } = await import("../mods/asks/state.js");
const panel = Object.assign(Object.create(Asks.prototype), { config: { log: "" }, input: { set_value() {}, focus() {} }, other: null, otherText: "", drafts: {}, boxes: {} });
let job = null;
const cx = { notify() {}, spawn: (fn) => { job = fn(cx); }, timer: { after: (ms, cb) => setTimeout(cb, ms), every() {} } };
panel.sendText(ask, text, cx);
await job;
const now = readState().asks.find((a) => a.id === cardId);
console.log(JSON.stringify({ state: now?.state, answer: now?.answer, error: now?.error ?? null, note: now?.note ?? null, did }));
process.exit(now?.state === "delivered" ? 0 : 1);
