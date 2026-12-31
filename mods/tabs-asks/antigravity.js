// What the engine reads off an Antigravity CLI (agy) screen. Its layout, from real sessions
// (tests/fixtures/antigravity-*.txt):
//   ────────────            a rule, then the prompt the person sent: `> text`, continuation
//   > the prompt            lines indented two spaces, up to the first empty line
//     more of it
//
//   ● Ran (ls) …            tool lines start at the margin; their output hangs under `⎿`
//   ? Which colour?         a dialog that was answered: the question, then `> the answer`
//   > Red
//
//     The agent's words     always indented two spaces
//
//   ────────────            the input box between two rules (empty, or text typed but not sent)
//   >
//   ────────────
//   ? for shortcuts         the footer
const RULE = /^\s*[─╌═━]{3,}\s*$/;

// The agent's own words since the person's last prompt: what a finished turn said.
// hasQuestion is the cheap pre-filter, as for the other agents.
export function parseAntigravityMessage(text) {
  let lines = (text ?? "").replace(/\r/g, "").split("\n");
  // Cut the input box and the footer: everything from the second-last rule on.
  const rules = [];
  for (let i = 0; i < lines.length; i++) if (RULE.test(lines[i])) rules.push(i);
  if (rules.length >= 2) lines = lines.slice(0, rules.at(-2));
  // The last prompt that was sent: a `> text` line right under a rule. An answered dialog's
  // `> answer` stands under its `? question` line, so it is not taken for one.
  let start = -1;
  for (let i = lines.length - 1; i >= 0 && start < 0; i--) {
    if (!/^>\s+\S/.test(lines[i])) continue;
    let j = i - 1;
    while (j >= 0 && !lines[j].trim()) j--;
    if (j >= 0 && RULE.test(lines[j])) start = i;
  }
  if (start < 0) return { message: "", hasQuestion: false };
  let i = start + 1;
  while (i < lines.length && lines[i].trim()) i++; // the prompt's own continuation lines
  const out = [];
  for (; i < lines.length; i++) {
    const l = lines[i];
    if (!l.trim()) { out.push(""); continue; }
    // Only indented lines are the agent's words; tool lines, dialog remnants and section
    // headers ("Command", "Question") start at the margin. `⎿` is tool output or a notice
    // such as "Interrupted · What should Antigravity CLI do instead?".
    if (!/^\s{2}/.test(l) || /^\s*⎿/.test(l)) continue;
    out.push(l.replace(/^\s{2}/, "").replace(/^│\s?/, "").trimEnd());
  }
  const message = out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return { message, hasQuestion: /\?(\s|$)/.test(message) };
}

// The question dialog on screen (the ask-question tool), or null:
//   Question 1/2: Which colour?
//
//   > 1. (Recommended) Green        `>` is the cursor
//     2. Red
//     3. Write-in...                opens a text field instead of answering
//
//     ↑/↓ Navigate · → Next · enter Select · esc Skip
// Herdr's status report names only the first question and does not change from one question
// to the next, so which question is up is read here. A number key answers the question on
// screen and moves on (the last one submits); Enter would take whatever the cursor is on.
const HEAD = /^\s*Question (\d+)\/(\d+):\s*(.*?)\s*$/;
const CHOICE = /^\s*(>\s*)?(\d{1,2})\.\s+(.*?)\s*$/;
const HINT = /↑\/↓ Navigate|enter (Select|Submit|Confirm)|esc (Skip|Back|to cancel)/;
export function antigravityDialog(text) {
  const lines = (text ?? "").replace(/\r/g, "").split("\n").slice(-60);
  let h = -1;
  for (let i = lines.length - 1; i >= 0 && h < 0; i--) if (HEAD.test(lines[i])) h = i;
  if (h < 0) return null;
  const m = HEAD.exec(lines[h]);
  let question = m[3], i = h + 1;
  for (; i < lines.length && lines[i].trim() && !CHOICE.test(lines[i]); i++) question += ` ${lines[i].trim()}`;
  const options = [];
  let cursor = null, writeIn = null, recommended = null, typing = false;
  for (; i < lines.length; i++) {
    const l = lines[i];
    if (HINT.test(l)) break;
    if (/^\s*Your answer:/.test(l)) { typing = true; continue; }
    const c = CHOICE.exec(l);
    if (!c) {
      // A long answer wraps onto the next line.
      if (l.trim() && options.length && !typing && lines[i - 1]?.trim()) { const o = options.at(-1); o.label += (/-$/.test(o.label) ? "" : " ") + l.trim(); }
      continue;
    }
    const n = Number(c[2]);
    if (n !== Math.max(options.at(-1)?.n ?? 0, writeIn ?? 0) + 1) continue;
    if (c[1]) cursor = n;
    if (/^Write-in(\.\.\.|…)?$/i.test(c[3])) { writeIn = n; continue; }
    let label = c[3];
    if (/^\(Recommended\)\s*/i.test(label)) { label = label.replace(/^\(Recommended\)\s*/i, ""); recommended = options.length; }
    options.push({ n, label, detail: "" });
  }
  if (!options.length && !writeIn) return null;
  return { n: Number(m[1]), of: Number(m[2]), question, options, cursor, writeIn, recommended, typing };
}

// The approval prompt on screen, or null:
//   Requesting permission for:
//      rm delete-me.txt
//
//   Run this command?
//   > 1. Yes, run command
//     2. Yes, and always allow in this conversation for commands that start with 'rm'
//     3. Yes, and always allow for commands that start with 'rm' (Persist to settings.json)
//     4. No, cancel
// `allow` is the plain yes and `deny` the no. The "always allow" choices change what the
// agent may do from then on, so the card does not offer them: they stay in the terminal.
export function antigravityApproval(text) {
  const lines = (text ?? "").replace(/\r/g, "").split("\n").slice(-60);
  let first = -1;
  for (let i = lines.length - 1; i >= 0; i--) if (/^\s*(>\s*)?1\.\s+\S/.test(lines[i])) { first = i; break; }
  if (first < 0) return null;
  let q = first - 1;
  while (q >= 0 && !lines[q].trim()) q--;
  if (q < 0 || !/\?\s*$/.test(lines[q]) || HEAD.test(lines[q])) return null;
  const options = [];
  for (let i = first; i < lines.length; i++) {
    const l = lines[i];
    if (HINT.test(l) || /tab Amend/.test(l)) break;
    const c = CHOICE.exec(l);
    if (c && Number(c[2]) === options.length + 1) options.push({ n: Number(c[2]), label: c[3] });
    else if (l.trim() && options.length) { const o = options.at(-1); o.label += (/-$/.test(o.label) ? "" : " ") + l.trim(); }
  }
  const allow = options.find((o) => /^yes\b/i.test(o.label) && !/\balways\b/i.test(o.label)) ?? null;
  const deny = options.find((o) => /^no\b/i.test(o.label)) ?? null;
  if (!allow || !deny) return null;
  let what = "";
  for (let i = q - 1; i >= 0 && q - i < 12; i--) if (/^\s*Requesting permission for:/.test(lines[i])) { what = lines.slice(i + 1, q).map((l) => l.trim()).filter(Boolean).join(" "); break; }
  return { question: lines[q].trim(), what, options, allow, deny };
}
