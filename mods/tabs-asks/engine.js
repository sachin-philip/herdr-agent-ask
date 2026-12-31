// Detection and understanding. Runs inside the tab bar mod because that copy is always
// shown, so asks are found and counted before the panel is ever opened. The screen and
// report parsers live in parse.js (no Herdr import), so they can be tested with plain Node.
import { terminals, agents, focused, hc, exec, notify, appHome } from "herdr";
import { readState, update, hash, statusOf, reportOf, msgOf, agentName, wizardOn, declinedOn, logAnswer, MAX_ASKS, KEEP_MS } from "./state.js";
import { SCHEMA, normalize, parseScreen, parseReport, parseLastMessage, parseGrill } from "./parse.js";
import { isOpencode, sessionsOf, pendingOf, describe, wroteSince, generate } from "./opencode.js";
import { antigravityDialog, antigravityApproval } from "./antigravity.js";
export { SCHEMA, normalize, parseScreen, parseReport, parseLastMessage, parseClaudeMessage, parseCodexMessage, parsePiMessage, parseGrill } from "./parse.js";
const MAX_CHECKED = 300;
// The card shown when no CLI that can run the classifier is on the machine.
export const NOTICE_ID = "notice:no-classifier";
const SIGNIN_MS = 5000;
export const NOTICE_TEXT = "Asks reads plain-text questions with the Claude Code, Codex, OpenCode or Antigravity CLI, and none is on this machine. Pi works too when it is installed: set \"classifier\": \"pi\" in asks.json. Dialogs still work either way. More agents are coming: ask for yours at github.com/sachin-philip/herdr-agent-ask/issues.";
const noticeAsk = (now) => ({ id: NOTICE_ID, notice: true, address: null, pane: null, space: null, space_name: "", agent: "Asks", program: null, app: null, cwd: null, turn: 0, msg: "",
  detected_at: now, state: "pending", kind: "NOTICE", question: NOTICE_TEXT, options: [], recommended: null, context: "", raw: "", source: "none", confidence: 1, enriched: true,
  answer: null, answered_at: null, error: null, note: null });
const one = (s) => (s ?? "").replace(/\s+/g, " ").trim();
const resolve = (a, note) => { a.state = "stale"; a.note = note; a.ended_at = Date.now(); };

export class Engine {
  constructor() { this.config = null; this.enriching = new Set(); this.notified = new Set(); this.checking = new Set(); this.opencode = new Map(); this.signin = new Map(); this.started = false; }

  // Called every two seconds and from render: agents() is live, so a blocked agent is seen at once.
  tick(cx) {
    const now = Date.now();
    const live = terminals().filter((t) => t.state === "live");
    const byAddress = new Map(live.map((t) => [t.address, t]));
    const list = agents();
    const fresh = [], stopped = [], toCheck = [], healed = [];
    const isOc = (t) => isOpencode(reportOf(t)?.app, t.address);
    update((s) => {
      for (const t of live) {
        if (statusOf(t) !== "blocked" || isOc(t)) { this.signin.delete(t.address); continue; }
        // Antigravity reports "Sign in required" for a moment while it starts, signed in or
        // not: a logged-out card only once that report has stood for a few seconds.
        if (reportOf(t)?.app === "antigravity" && reportOf(t)?.kind === "auth") {
          if (!this.signin.has(t.address)) this.signin.set(t.address, now);
          if (now - this.signin.get(t.address) < SIGNIN_MS) continue;
        } else this.signin.delete(t.address);
        const msg = msgOf(t);
        const id = `${t.address}:${t.turn ?? 0}:${hash(msg)}`;
        // An Antigravity dialog with several questions has one card per question (`base` is
        // this id, see enrich): while one of them is open there is nothing new, and once it is
        // answered the next question gets a fresh card.
        const known = s.asks.find((a) => a.id === id) ?? s.asks.find((a) => a.base === id && (a.state === "pending" || a.state === "sending" || a.state === "failed"));
        if (known) {
          // Marked stale while the dialog is in fact still up (a reload, a slow report): bring it back.
          if (known.state === "stale") { known.state = "pending"; known.note = null; delete known.ended_at; }
          continue;
        }
        for (const a of s.asks) if (a.address === t.address && a.state === "pending") { a.state = "stale"; a.note = "Resolved in terminal"; a.ended_at = now; }
        const agent = list.find((x) => x.address === t.address) ?? null;
        const report = reportOf(t), parsed = parseReport(report);
        const ask = {
          id, address: t.address, pane: agent?.pane ?? null, space: agent?.space ?? t.labels?.["herdr.space"] ?? null,
          space_name: agent?.space_name ?? (t.labels?.where ?? "").split(" / ")[0] ?? "",
          agent: agentName(agent, t), program: agent?.program ? { key: agent.program.key, name: agent.program.name, icon: agent.program.icon, tint: agent.program.tint } : null,
          app: report?.app ?? agent?.app ?? null, cwd: t.cwd ?? null, turn: t.turn ?? 0, msg,
          detected_at: now, state: "pending",
          kind: parsed?.kind ?? "UNCLEAR", question: parsed?.question ?? "", options: parsed?.options ?? [], recommended: parsed?.recommended ?? null,
          context: "", raw: "", source: parsed?.source ?? "none", confidence: parsed ? 1 : 0, enriched: false,
          answer: null, answered_at: null, error: null, note: null,
        };
        // A logged-out agent: the report says it all, there is no dialog to read.
        if (ask.kind === "STOPPED") ask.enriched = true;
        s.asks.unshift(ask);
        fresh.push(ask);
      }
      // A turn that stopped on an error the agent reports (no connection, the API down): one
      // card per (terminal, turn) with Continue, which sends "continue" as a message.
      for (const t of live) {
        if (statusOf(t) !== "error") continue;
        const id = `${t.address}:e:${t.turn ?? 0}`;
        if (s.asks.some((a) => a.id === id)) continue;
        for (const a of s.asks) if (a.address === t.address && a.state === "pending") { a.state = "stale"; a.note = "Resolved in terminal"; a.ended_at = now; }
        const agent = list.find((x) => x.address === t.address) ?? null;
        const ask = {
          id, address: t.address, pane: agent?.pane ?? null, space: agent?.space ?? t.labels?.["herdr.space"] ?? null,
          space_name: agent?.space_name ?? (t.labels?.where ?? "").split(" / ")[0] ?? "",
          agent: agentName(agent, t), program: agent?.program ? { key: agent.program.key, name: agent.program.name, icon: agent.program.icon, tint: agent.program.tint } : null,
          app: reportOf(t)?.app ?? agent?.app ?? null, cwd: t.cwd ?? null, turn: t.turn ?? 0, msg: msgOf(t),
          detected_at: now, state: "pending", delivery: "send", stopped: true,
          kind: "STOPPED", question: one(msgOf(t)) || "Stopped on an error", options: [{ n: 1, label: "Continue", send: "continue", detail: "" }], recommended: null,
          context: "", raw: "", source: "report", confidence: 1, enriched: true,
          answer: null, answered_at: null, error: null, note: null,
        };
        s.asks.unshift(ask);
        stopped.push(ask);
      }
      // Right after a reload terminals() can be empty or without reports for a moment: a card
      // goes stale only when its dialog has been gone for 3 s, and never while nothing is listed.
      if (live.length) for (const a of s.asks) {
        if (a.notice) continue;
        const t = byAddress.get(a.address);
        const st = statusOf(t);
        // syncOpencode settles these; only a closed agent is decided here.
        if (a.request && t) { delete a.gone_since; continue; }
        // An answer the panel gave up on (no reaction in time) was often just held by hc until
        // the terminal went quiet: once the agent moves on, it was delivered after all.
        if (a.state === "failed") {
          if (!t) { a.state = "stale"; a.note = "Agent closed"; a.ended_at = now; continue; }
          // Only a turn that moved on means the answer landed. A dialog that merely closed may
          // have been cancelled in the terminal: that card is resolved there, not delivered.
          if (a.sent_turn != null && (t.turn ?? 0) > a.sent_turn) { a.state = "delivered"; a.answered_at = now; a.error = null; a.note = "Picked up late"; healed.push(a); continue; }
          if (a.delivery !== "send" && !(st === "blocked" && msgOf(t) === a.msg)) { a.state = "stale"; a.note = "Resolved in terminal"; a.ended_at = now; continue; }
          if (now - (a.sent_at ?? a.detected_at) > 10 * 60 * 1000) { a.state = "stale"; a.note = "Not delivered"; a.ended_at = now; }
          continue;
        }
        if (a.state === "sending") continue;
        if (a.state !== "pending") continue;
        const gone = !t ? "Agent closed"
          : a.stopped ? (st === "error" && (t.turn ?? 0) === (a.turn ?? 0) ? null : "Continued in terminal")
          : a.delivery === "send" ? ((st === "idle" || st === "done") && (t.turn ?? 0) === (a.turn ?? 0) ? null : "Answered in terminal")
          : st !== "blocked" || msgOf(t) !== a.msg ? "Resolved in terminal" : null;
        if (!gone) { delete a.gone_since; continue; }
        a.gone_since ??= now;
        if (now - a.gone_since >= 3000) { a.state = "stale"; a.note = gone; a.ended_at = now; delete a.gone_since; }
      }
      // Finished turns: a turn the agent ended in prose may still be a question for the person.
      // Each (address, turn) is checked once; the first pass skips turns already idle when we started.
      s.checked ??= [];
      const checked = new Set(s.checked);
      if (this.config && this.config.trailing_questions !== false && this.config.classify !== "off") for (const t of live) {
        const st = statusOf(t);
        if ((st !== "done" && st !== "idle") || isOc(t)) continue;
        const key = `${t.address}:p:${t.turn ?? 0}`;
        if (checked.has(key) || s.asks.some((a) => a.id === key)) continue;
        checked.add(key); s.checked.push(key);
        if (!this.started && st === "idle") continue;
        toCheck.push(t);
      }
      if (s.checked.length > MAX_CHECKED) s.checked = s.checked.slice(-MAX_CHECKED);
      s.asks = s.asks.filter((a) => a.state === "pending" || a.state === "sending" || now - (a.ended_at ?? a.answered_at ?? a.detected_at) < KEEP_MS).slice(0, MAX_ASKS);
    });
    if (this.config) this.started = true;
    for (const t of live) if (isOc(t)) this.syncOpencode(t, list.find((x) => x.address === t.address) ?? null, cx);
    for (const a of healed) logAnswer(a, this.config, a.answered_at, "picked up late");
    for (const t of toCheck) this.checkTurn(t, list.find((x) => x.address === t.address) ?? null, cx);
    for (const ask of stopped) if (this.config?.toast && focused()?.terminal !== ask.address) notify({ title: `${ask.agent} stopped`, body: ask.question, level: "warning", timeout: 5000, action: { name: "tabs-asks.open" } });
    for (const a of readState().asks) if (a.step && a.state === "pending") this.follow(a, cx);
    for (const ask of fresh) {
      if (ask.kind !== "STOPPED") this.enrich(ask.id, cx);
      if (this.config?.toast !== false && !this.notified.has(ask.id) && focused()?.terminal !== ask.address) {
        this.notified.add(ask.id);
        notify({ title: `${ask.agent} is asking`, body: ask.question || "needs your input", level: "warning", timeout: 5000, action: { name: "tabs-asks.open" } });
      }
    }
  }

  // A card for one question of several (Antigravity): the report does not change when the
  // person answers that question in the terminal, so the screen is read while the card waits.
  // Another question up, or none: this one was answered there, and the next gets its own card.
  follow(ask, cx) {
    const key = `follow:${ask.id}`;
    if (this.enriching.has(key)) return;
    this.enriching.add(key);
    cx.spawn(async (cx) => {
      try {
        const r = await hc(["read", ask.address, "--json"]);
        if (r.code !== 0) return;
        const d = antigravityDialog(JSON.parse(r.stdout).text ?? "");
        if (d && d.n === ask.step.n && d.question === ask.question) return;
        update((s) => { const a = s.asks.find((x) => x.id === ask.id); if (a && a.state === "pending") { a.state = "stale"; a.note = "Answered in terminal"; a.ended_at = Date.now(); } });
      } catch {} finally { this.enriching.delete(key); cx.notify(); }
    });
  }

  // Read the screen for numbering, the question line and context; ask a model only when the
  // report said nothing usable (another agent, or an unknown report).
  enrich(id, cx) {
    if (this.enriching.has(id)) return;
    this.enriching.add(id);
    cx.spawn(async (cx) => {
      try {
        const ask = readState().asks.find((a) => a.id === id);
        if (!ask) return;
        let screen = null;
        try {
          const r = await hc(["read", ask.address, "--json"]);
          if (r.code === 0) screen = JSON.parse(r.stdout);
        } catch {}
        const text = screen?.text ?? "";
        const parsed = parseScreen(text);
        const patch = { raw: text.split("\n").slice(-40).join("\n").slice(-3000), context: parsed.context, enriched: true };
        const tabs = wizardOn(text);
        if (tabs) {
          // Several questions in one dialog: the report only knows the first, so no option on the
          // card would be safe to press. The card says so and opens the terminal.
          Object.assign(patch, { kind: "DECISION", wizard: true, options: [], recommended: null,
            question: `${tabs.length} questions in one dialog: ${tabs.join(" · ")}. Answer them in the terminal.` });
          update((s) => { const a = s.asks.find((x) => x.id === id); if (a) Object.assign(a, patch); });
          return;
        }
        const dialog = ask.app === "antigravity" && ask.kind !== "APPROVAL" ? antigravityDialog(text) : null;
        if (dialog) {
          // Antigravity's question dialog: the screen says which question is up, its answers
          // and the one it recommends. "Write-in..." is not an answer to click (write_in keeps
          // its number for a typed answer). With several questions the card is for this one only.
          Object.assign(patch, { kind: dialog.options.length ? "DECISION" : "QUESTION", question: dialog.question, options: dialog.options, recommended: dialog.recommended, write_in: dialog.writeIn, source: "screen", confidence: 1 });
          if (dialog.of > 1) {
            const stepId = `${id}#${dialog.n}`;
            Object.assign(patch, { id: stepId, base: id, step: { n: dialog.n, of: dialog.of }, context: `Question ${dialog.n} of ${dialog.of}` });
            update((s) => {
              s.asks = s.asks.filter((x) => x.id !== stepId);
              const a = s.asks.find((x) => x.id === id); if (a) Object.assign(a, patch);
            });
            return;
          }
          update((s) => { const a = s.asks.find((x) => x.id === id); if (a) Object.assign(a, patch); });
          return;
        }
        if (ask.app === "antigravity" && ask.kind === "APPROVAL") {
          // Antigravity's approval: Allow and Deny with the numbers on screen. Any other
          // prompt (trusting a folder is picked with the arrow keys) has no answers on the
          // card and is answered in the terminal.
          const approval = antigravityApproval(text);
          patch.options = approval ? [{ n: approval.allow.n, label: "Allow", detail: approval.allow.label }, { n: approval.deny.n, label: "Deny", detail: approval.deny.label }] : [];
          patch.recommended = null;
          if (approval) { patch.source = "screen"; patch.confidence = 1; }
          update((s) => { const a = s.asks.find((x) => x.id === id); if (a) Object.assign(a, patch); });
          return;
        }
        if (ask.source === "report") {
          // Keep the report's words; take the screen's numbering, question line and details when they line up.
          if (ask.options.length && parsed.options.length >= ask.options.length && ask.options.every((o, i) => parsed.options[i].label.startsWith(o.label.slice(0, 12)))) {
            patch.options = ask.options.map((o, i) => ({ ...o, n: parsed.options[i].n, detail: parsed.options[i].detail }));
          } else if (!ask.options.length && parsed.options.length) {
            patch.options = parsed.options;
          }
          if (parsed.question && ask.kind === "APPROVAL") patch.question = `${parsed.question} ${ask.question}`.trim();
          // pi's ask_user_question reports only "Waiting for your answer", never the question: take
          // it from the screen. Other agents' reports carry the full text, so theirs stays.
          if (parsed.question && ask.kind === "QUESTION" && ask.app === "pi") patch.question = parsed.fullQuestion;
        } else if (parsed.options.length) {
          patch.options = parsed.options; patch.source = "screen"; patch.confidence = 0.7;
          patch.kind = parsed.options.some((o) => /^yes\b/i.test(o.label)) && parsed.options.some((o) => /^no\b/i.test(o.label)) ? "APPROVAL" : "DECISION";
          if (parsed.question) patch.question = parsed.question;
        }
        if (this.config?.classify !== "off" && (this.config?.classify === "always" || (ask.source !== "report" && !patch.options?.length))) {
          const model = await this.classify(text, ask);
          if (model) {
            const seen = model.options.filter((o) => text.includes(o));
            if (seen.length === model.options.length && model.confidence >= 0.6) {
              patch.kind = model.kind; patch.question = model.question || patch.question || ask.question; patch.context = model.context || patch.context;
              if (!patch.options?.length && !ask.options.length) patch.options = model.options.map((label, i) => ({ n: parsed.options[i]?.n ?? i + 1, label, detail: "" }));
              patch.recommended = model.recommended; patch.source = patch.source === "screen" ? "screen+model" : "model"; patch.confidence = model.confidence;
            } else if (ask.source !== "report") { patch.kind = "UNCLEAR"; }
          }
        }
        if (patch.kind !== "UNCLEAR" && !(patch.options?.length ?? ask.options.length) && (patch.kind ?? ask.kind) !== "QUESTION" && ask.source !== "report") patch.kind = "UNCLEAR";
        update((s) => { const a = s.asks.find((x) => x.id === id); if (a) Object.assign(a, patch); });
      } finally { this.enriching.delete(id); cx.notify(); }
    });
  }

  // With `debug: true` in asks.json, one line per step goes to ~/.config/herdr-app/asks.log.
  debug(line) {
    if (!this.config?.debug) return;
    exec("sh", ["-c", 'printf "%s %s\n" "$(date +%H:%M:%S)" "$1" >> "$2"', "asks", String(line).slice(0, 600), `${appHome()}/asks.log`]).catch(() => {});
  }

  // OpenCode: ask its server what the terminal's sessions wait on, once per change of turn or
  // status, and every 3 s while blocked (several sub-agents can wait at the same time).
  syncOpencode(t, agent, cx) {
    const st = statusOf(t), key = `${t.turn ?? 0}:${st}`, now = Date.now();
    if (!this.opencode.has(t.address)) this.opencode.set(t.address, { key: null, at: 0, again: false, busy: false, sessions: [] });
    const known = this.opencode.get(t.address);
    if (!this.config || known.busy || (known.key === key && !(known.again && now - known.at >= 3000))) return;
    Object.assign(known, { key, at: now, again: st === "blocked", busy: true });
    cx.spawn(async (cx) => {
      try {
        const sessions = await sessionsOf(t.address);
        if (sessions.length) known.sessions = sessions;
        this.setRequests(t, agent, st === "blocked" ? await pendingOf(known.sessions) : []);
        for (const session of known.sessions) await this.checkSession(t, agent, session, st === "idle" || st === "done");
      } catch (e) { known.again = true; this.debug(`${t.address} opencode: ${e?.message ?? e}`); }
      finally { known.busy = false; cx.notify(); }
    });
  }

  opencodeAsk(t, agent, id, fields) {
    return {
      id, address: t.address, pane: agent?.pane ?? null, space: agent?.space ?? t.labels?.["herdr.space"] ?? null,
      space_name: agent?.space_name ?? (t.labels?.where ?? "").split(" / ")[0] ?? "",
      agent: agentName(agent, t), program: agent?.program ? { key: agent.program.key, name: agent.program.name, icon: agent.program.icon, tint: agent.program.tint } : null,
      app: "opencode", cwd: t.cwd ?? null, turn: t.turn ?? 0, msg: "", detected_at: Date.now(), state: "pending",
      raw: "", source: "api", confidence: 1, enriched: true, answer: null, answered_at: null, error: null, note: null, ...fields,
    };
  }

  // One card per pending form or permission; a card whose request is gone was answered in the terminal.
  setRequests(t, agent, found) {
    const cards = found.map((f) => describe(f)).map((d) => this.opencodeAsk(t, agent, `${t.address}:${d.request.id}`, d));
    const added = [];
    update((s) => {
      for (const a of s.asks) if (a.address === t.address && a.request && a.request.type !== "prompt" && (a.state === "pending" || a.state === "failed") && !cards.some((c) => c.id === a.id)) resolve(a, "Resolved in terminal");
      for (const c of cards) if (!s.asks.some((a) => a.id === c.id)) { s.asks.unshift(c); added.push(c); }
    });
    for (const c of added) this.toast(c);
  }

  // Questions in prose stay open until the person writes in that session, also across the
  // turns a finished sub-agent starts.
  async checkSession(t, agent, session, ended) {
    const { texts, reached } = await wroteSince(session);
    const open = (a) => a.request?.type === "prompt" && a.request.session === session && (a.state === "pending" || a.state === "failed");
    if (reached) update((s) => { for (const a of s.asks) if (open(a) && !texts.some((m) => m.id === a.request.message)) resolve(a, "Answered in terminal"); });
    if (!ended || this.config.trailing_questions === false) return;
    const asking = texts.findLast((m) => parseGrill(m.text).length) ?? texts.findLast((m) => /\?(\s|$)/.test(m.text));
    if (!asking) return;
    const id = `${t.address}:m:${asking.id}`;
    if (readState().checked?.includes(id)) return;
    const fields = await this.understand(asking.text, { app: "opencode" });
    update((s) => { (s.checked ??= []).push(id); });
    if (!fields) return;
    const ask = this.opencodeAsk(t, agent, id, { ...fields, raw: asking.text.slice(-3000), request: { type: "prompt", session, message: asking.id } });
    update((s) => { for (const a of s.asks) if (open(a)) resolve(a, "Asked again"); s.asks.unshift(ask); });
    this.toast(ask);
  }

  toast(ask) {
    if (this.config?.toast && focused()?.terminal !== ask.address) notify({ title: `${ask.agent} is asking`, body: ask.question, level: "warning", timeout: 5000, action: { name: "tabs-asks.open" } });
  }

  // The card fields for a message that asks the person something, or null when it does not.
  async understand(message, ask) {
    const numbered = (labels) => labels.map((label, i) => ({ n: i + 1, label, detail: "" }));
    const round = parseGrill(message).map((q) => ({ ...q, options: numbered(q.options) }));
    if (round.length) {
      const [q] = round, single = round.length === 1;
      return { kind: "QUESTION", question: single ? [q.text, q.detail].filter(Boolean).join("\n") : `${round.length} questions: ${round.map((x) => x.text).join(" · ")}`,
        options: single ? q.options : [], recommended: single ? q.recommended : null, questions: single ? [] : round, context: "", source: "grill", confidence: 1 };
    }
    if (this.config?.classify === "off") return null;
    const model = normalize(await this.classify(message, { ...ask, msg: "" }, "message"));
    if (!model || !model.asks || model.confidence < 0.6) return null;
    return { kind: "QUESTION", question: model.question, options: numbered(model.options), recommended: model.recommended,
      questions: (model.questions ?? []).map((q) => ({ ...q, options: numbered(q.options) })), context: model.context, source: "model", confidence: model.confidence };
  }
  // `tabs-asks.recheck`: forget the finished-turn checks for every live agent's current
  // turn, so the next tick reads those turns again (after a rule change, or a miss).
  recheck() {
    const live = terminals().filter((t) => t.state === "live");
    const keys = new Set(live.map((t) => `${t.address}:p:${t.turn ?? 0}`));
    update((s) => {
      s.checked = (s.checked ?? []).filter((k) => !keys.has(k) && !live.some((t) => k.startsWith(`${t.address}:m:`)));
      s.asks = s.asks.filter((a) => !(a.request?.type === "prompt" && a.state !== "delivered"));
      s.asks = s.asks.filter((a) => !(keys.has(a.id) && a.state !== "delivered"));
    });
    for (const known of this.opencode.values()) known.key = null;
    this.debug(`recheck ${[...keys].join(" ")}`);
  }

  // Read the finished turn; if it ends asking the person something, make a QUESTION card.
  checkTurn(t, agent, cx) {
    const key = `${t.address}:p:${t.turn ?? 0}`;
    if (this.checking.has(key)) return;
    this.checking.add(key);
    cx.spawn(async (cx) => {
      try {
        const r = await hc(["read", t.address, "--json", "--lines", "100"]);
        if (r.code !== 0) { this.debug(`${key} read failed: ${r.stderr}`); return; }
        const text = JSON.parse(r.stdout).text ?? "";
        const { message, hasQuestion } = parseLastMessage(text, reportOf(t)?.app ?? agent?.app ?? null);
        this.debug(`${key} message ${message.length} chars, question=${hasQuestion}`);
        if (!hasQuestion || message.length < 8) return;
        // Not questions for the person: a login prompt or an API error the agent printed.
        if (/API Error|Please run \/login|rate limit/i.test(message)) { this.debug(`${key} skipped: error text`); return; }
        const fields = await this.understand(message, { app: reportOf(t)?.app ?? agent?.app, program: agent?.program });
        this.debug(`${key} understood: ${JSON.stringify(fields)}`);
        if (!fields) return;
        const now = Date.now();
        const ask = {
          id: key, address: t.address, pane: agent?.pane ?? null, space: agent?.space ?? t.labels?.["herdr.space"] ?? null,
          space_name: agent?.space_name ?? (t.labels?.where ?? "").split(" / ")[0] ?? "",
          agent: agentName(agent, t), program: agent?.program ? { key: agent.program.key, name: agent.program.name, icon: agent.program.icon, tint: agent.program.tint } : null,
          app: reportOf(t)?.app ?? agent?.app ?? null, cwd: t.cwd ?? null, turn: t.turn ?? 0, msg: "",
          detected_at: now, state: "pending", delivery: "send",
          ...fields, raw: message.slice(-3000), enriched: true,
          answer: null, answered_at: null, error: null, note: null,
        };
        let added = false;
        update((s) => { if (!s.asks.some((a) => a.id === key)) { s.asks.unshift(ask); added = true; } });
        if (added && this.config?.toast && focused()?.terminal !== t.address) notify({ title: `${ask.agent} is asking`, body: ask.question, level: "warning", timeout: 5000, action: { name: "tabs-asks.open" } });
      } catch {}
      finally { this.checking.delete(key); cx.notify(); }
    });
  }

  async classify(text, ask, mode = "dialog") {
    const prompt = mode === "message" ? [
      "A coding agent just finished a turn and printed this message to the person. Decide whether it is waiting on an answer. Return JSON only.",
      "asks: true only if the agent needs the person to decide, confirm or tell it something before it can usefully continue (a real question, a choice, a go-ahead). false for rhetorical questions, offers like 'let me know if you want X', summaries, or finished work.",
      "A line under a question that starts with ➡️ (or 'Recommended:') is the agent's own recommended answer, not the person's reply: those questions are still open, so asks is true. Put the recommended answer first among that question's options (or as its only option) and set recommended to it.",
      "kind: QUESTION when asks is true, else UNCLEAR.",
      "question: the thing being asked, under 160 characters, in the person's language, no preamble. If the message asks several separate questions, summarise what they are about, e.g. '9 questions before scaffolding: backend, first user, stack…'.",
      "questions: when the message asks several separate questions, one entry per question, in order: text = the question in its own words (no numbering); options = the alternatives the message lists under THAT question, as short labels in its own words, in order, empty if it gives none; recommended = 0-based index of the one the agent says it prefers, else null. Empty array for a single question.",
      "options: alternatives the message offers as answers to ONE question (A or B, yes or no, a list of candidates), as short labels in its own words, in order. A list of questions is never options. Empty if it asks open-endedly or asks several questions. Never invent.",
      "recommended: 0-based index of the option the agent said it prefers, else null.",
      "context: under 120 characters, past tense, what the agent did this turn.",
      "confidence: 0 to 1.",
      `Agent program: ${ask.app ?? ask.program?.name ?? "unknown"}.`,
      "Message:", "```", text.slice(-6000), "```",
    ].join("\n") : [
      "You classify a dialog a coding agent shows a person in its terminal. Return JSON only.",
      "kind: APPROVAL = a permission or confirmation gate; DECISION = enumerated options to choose from; QUESTION = open-ended; UNCLEAR = anything else or no dialog.",
      "question: what is being asked, under 160 characters, in the person's language, no preamble.",
      "options: copied verbatim from the screen, in order, without their numbers. Never invent, merge or reorder. Empty if none.",
      "questions: always empty here.",
      "recommended: 0-based index of an option the agent itself marked recommended, else null.",
      "context: under 120 characters, past tense, what the agent was doing when it stopped.",
      "confidence: 0 to 1.",
      `Agent program: ${ask.app ?? ask.program?.name ?? "unknown"}. Status report: ${JSON.stringify(ask.msg)}.`,
      "Screen (last lines):", "```", text.split("\n").slice(-45).join("\n").slice(-6000), "```",
    ].join("\n");
    const backend = await this.backend();
    if (!backend) { this.debug("no classifier: none of claude, codex, opencode and agy is on PATH"); return null; }
    try {
      const o = backend === "opencode" ? await generate(`${prompt}\nReturn one JSON object matching this schema: ${SCHEMA}`, this.config?.opencode_model) : backend === "codex" ? await this.askCodex(prompt) : backend === "antigravity" ? await this.askAntigravity(prompt) : backend === "pi" ? await this.askPi(prompt) : await this.askClaude(prompt);
      return o && Array.isArray(o.options) ? o : null;
    } catch (e) { this.debug(`${backend} threw: ${e?.message ?? e}`); return null; }
  }

  // Which CLI runs the classifier: `classifier` in asks.json (`claude`, `codex`, `opencode`, `antigravity` or `pi`), or `auto`:
  // claude when installed, else codex, else opencode, else antigravity (agy), else nothing (and a one-time notice asking for an issue
  // so another agent's CLI can be added). Looked up once; reset when the config is reloaded.
  async backend() {
    const want = this.config?.classifier ?? "auto";
    if (want === "claude") return "claude";
    if (want === "opencode") return "opencode";
    if (want === "codex") return (await this.codexBin()) ? "codex" : null;
    if (want === "antigravity") return "antigravity";
    if (want === "pi") return (await this.piBin()) ? "pi" : null;
    if (this._backend !== undefined) return this._backend;
    const r = await exec("sh", ["-c", "command -v claude >/dev/null 2>&1 && echo claude"]);
    this._backend = r.code === 0 && /claude/.test(r.stdout) ? "claude" : (await this.codexBin()) ? "codex" : (await exec("sh", ["-c", "command -v opencode"])).code === 0 ? "opencode" : (await exec("sh", ["-c", "command -v agy"])).code === 0 ? "antigravity" : null;
    this.debug(`classifier: ${this._backend ?? "none"}`);
    // No CLI: say so where the person looks, as a card in every space (once; Dismiss keeps
    // it away). The card goes by itself once a CLI turns up.
    const now = Date.now(), found = this._backend;
    update((s) => {
      const has = s.asks.some((a) => a.id === NOTICE_ID);
      if (!found && !has) s.asks.unshift(noticeAsk(now));
      if (found && has) s.asks = s.asks.filter((a) => a.id !== NOTICE_ID);
    });
    return this._backend;
  }

  // pi on PATH: headless mode runs the same prompt through whatever model pi is configured
  // with (or `pi_model`), no tools and no session file.
  async piBin() {
    const r = await exec("sh", ["-c", "command -v pi >/dev/null 2>&1 && echo pi"]);
    return r.code === 0 && /pi/.test(r.stdout) ? "pi" : null;
  }

  // The newest codex on this machine: Codex's own installer leaves an older copy in
  // ~/.local/bin that can sit first on PATH, and old versions reject newer model names.
  async codexBin() {
    if (this._codex !== undefined) return this._codex;
    const r = await exec("sh", ["-c", 'for b in "$(command -v codex 2>/dev/null)" /opt/homebrew/bin/codex /usr/local/bin/codex "$HOME/.local/bin/codex" "$HOME/.codex/bin/codex"; do [ -n "$b" ] && [ -x "$b" ] && printf "%s %s\n" "$b" "$("$b" --version 2>/dev/null | head -1)"; done']);
    let best = null, bestV = [];
    for (const line of (r.stdout ?? "").split("\n")) {
      const m = /^(\S+) .*?(\d+)\.(\d+)\.(\d+)/.exec(line.trim());
      if (!m) continue;
      const v = [+m[2], +m[3], +m[4]];
      const newer = !best || v[0] > bestV[0] || (v[0] === bestV[0] && (v[1] > bestV[1] || (v[1] === bestV[1] && v[2] > bestV[2])));
      if (newer) { best = m[1]; bestV = v; }
    }
    this._codex = best;
    this.debug(`codex: ${best ?? "none"}${best ? " " + bestV.join(".") : ""}`);
    return best;
  }

  // `agy --print` with the same schema: one JSON object on stdout, the answer in
  // structured_output (or as text in response). stdin is closed so it cannot wait on it.
  // Each run is saved by agy as a conversation of its own (`agy conversations clean`).
  async askAntigravity(prompt) {
    const model = this.config?.antigravity_model ? ["--model", this.config.antigravity_model] : [];
    const r = await exec("sh", ["-c", 'exec agy "$@" </dev/null', "agy", "--print", prompt, "--output-format", "json", "--json-schema", SCHEMA, "--effort", "low", "--disable-slash-commands", "--print-timeout", "60s", ...model]);
    if (r.code !== 0) { this.debug(`agy exit ${r.code}: ${one(r.stderr).slice(0, 200)} ${one(r.stdout).slice(0, 200)}`); return null; }
    let out = null;
    try { out = JSON.parse(r.stdout); } catch { this.debug(`agy gave no JSON: ${one(r.stdout).slice(0, 200)}`); return null; }
    if (out.status !== "SUCCESS") { this.debug(`agy status ${out.status}: ${one(String(out.response ?? out.error ?? "")).slice(0, 200)}`); return null; }
    if (out.structured_output && typeof out.structured_output === "object") return out.structured_output;
    try { return JSON.parse(out.response); } catch { this.debug(`agy answer is not JSON: ${one(String(out.response)).slice(0, 200)}`); return null; }
  }

  async askClaude(prompt) {
    // Skipping the person's MCP servers and settings cuts the CLI's start from ~4 s to ~1 s;
    // the classifier needs neither (it runs no tools). A login that lives in settings
    // (apiKeyHelper, env) needs them though: on an auth error the call is made once more with
    // settings on, and that is remembered.
    const base = ["-p", "--no-session-persistence", "--model", this.config?.model ?? "haiku", "--output-format", "json", "--json-schema", SCHEMA, "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}'];
    const lean = !this._claudeNeedsSettings;
    let r = await exec("claude", [...base, ...(lean ? ["--setting-sources", ""] : []), prompt]);
    const text = `${r.stderr} ${r.stdout}`;
    if (lean && (r.code !== 0 || /"is_error":\s*true/.test(r.stdout)) && /log ?in|auth|api key|credential|unauthori[sz]ed|401/i.test(text)) {
      this.debug("claude: auth error without settings; retrying with the person's settings on");
      this._claudeNeedsSettings = true;
      r = await exec("claude", [...base, prompt]);
    }
    if (r.code !== 0) { this.debug(`claude exit ${r.code}: ${r.stderr} ${r.stdout.slice(0, 200)}`); return null; }
    const out = JSON.parse(r.stdout);
    if (out.is_error) { this.debug(`claude error: ${String(out.result).slice(0, 200)}`); return null; }
    return out.structured_output ?? (typeof out.result === "string" ? JSON.parse(out.result) : null);
  }

  // `codex exec` with the same schema: the schema goes to a file (that is how codex takes it)
  // and the answer is the last JSON line it prints. stdin is closed, or codex waits on it.
  async askCodex(prompt) {
    const schema = `${appHome()}/asks-schema.json`;
    const model = this.config?.codex_model ? ["-m", this.config.codex_model] : [];
    const bin = await this.codexBin();
    if (!bin) { this.debug("codex: not found"); return null; }
    const r = await exec("sh", ["-c", 'printf "%s" "$1" > "$2" || exit 1; bin="$3"; schema="$2"; prompt="$4"; shift 4; exec "$bin" exec --ephemeral --skip-git-repo-check -s read-only --output-schema "$schema" "$@" "$prompt" < /dev/null', "asks", SCHEMA, schema, bin, prompt, ...model]);
    if (r.code !== 0) { this.debug(`codex exit ${r.code}: ${one(r.stderr).slice(0, 200)} ${one(r.stdout).slice(0, 200)}`); return null; }
    const lines = r.stdout.split("\n").map((l) => l.trim()).filter((l) => l.startsWith("{"));
    for (let i = lines.length - 1; i >= 0; i--) { try { return JSON.parse(lines[i]); } catch {} }
    this.debug(`codex gave no JSON: ${one(r.stdout).slice(0, 200)}`);
    return null;
  }

  // pi has no schema flag, so the prompt's "Return JSON only" does the work and the object is
  // lifted out of the reply text (pi pretty-prints it, so line-by-line parsing will not do).
  // stdin is closed, or pi waits on it.
  async askPi(prompt) {
    const model = this.config?.pi_model ? ["--model", this.config.pi_model] : [];
    const r = await exec("sh", ["-c", 'exec pi "$@" < /dev/null', "asks", "-p", "--no-tools", "--no-session", ...model, prompt]);
    if (r.code !== 0) { this.debug(`pi exit ${r.code}: ${one(r.stderr).slice(0, 200)} ${one(r.stdout).slice(0, 20)}`); return null; }
    const a = r.stdout.indexOf("{"), b = r.stdout.lastIndexOf("}");
    if (a >= 0 && b > a) { try { return JSON.parse(r.stdout.slice(a, b + 1)); } catch {} }
    this.debug(`pi gave no JSON: ${one(r.stdout).slice(0, 200)}`);
    return null;
  }
}
