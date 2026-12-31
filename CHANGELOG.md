# Changelog

## 0.6.0 · 2026-12-29

- **Antigravity.** The Antigravity CLI (`agy`) gets what Claude Code and Codex have. A turn
  that ends in a plain-text question becomes a card and the answer is typed back. A question
  dialog becomes a card with its answers and the recommended one; a dialog with several
  questions gives one card per question, in turn. A typed answer goes through the dialog's
  Write-in choice. A command approval becomes a card with Allow and Deny (the "always allow"
  choices and trusting a folder stay in the terminal). An error stop gets the card with Continue.
- **Fixed for Antigravity:** answering the first of two questions from the panel also submitted
  the second with its default; Asks no longer presses Enter in Antigravity's dialogs and
  presses a key only while the card's question is the one on screen. A "Logged out" card that
  flashed up while `agy` started is gone: the card needs the report to stay for five seconds.
- **Antigravity can read plain-text questions.** With `"classifier": "auto"` it comes last,
  after Claude Code, Codex and OpenCode; `"classifier": "antigravity"` names it, and
  `antigravity_model` picks its model.
- **Fixed for Claude Code 2.1.358:** it draws the tab bar of a several-question dialog as plain
  words ("Ask  Colour   Size   Submit"), so Asks took the dialog for a single question and a
  click pressed a key in it. Asks reads both forms of the bar now and presses nothing there.
- Watch Asks in Herdr from the homepage, replay the interactive walkthrough and answer demo cards directly on mobile.
- **pi.** Questions in prose and `ask_user_question` dialogs from pi become cards, with the
  dialog's real question on the card. pi can also read plain-text questions for every agent:
  set `"classifier": "pi"` in `asks.json`, and `pi_model` to use another model than pi's own.

## 0.5.0 · 2026-12-27

- **Three layouts.** `asks` is now Herdr's main layout (0.1.19 on, where tab, header and
  program are one sheet) with the Asks button in its tab row, the count of waiting asks on each
  space in its sidebar (also on the folded rail), and the panel inside the sheet without a card
  of its own, like Files and Changes. `asks-terminals` is new: Herdr's Terminals layout with an
  Asks button in its bar and the panel opening beside the terminals. `asks-classic` is the
  layout shipped up to 0.3.8 (separate tab bar and bordered panes), kept as it was and not
  developed further. All three share the mods, the state, the settings and `cmd-shift-a`.
- **Updating from 0.3.8 or earlier:** a layout you already have keeps its look. The shipped
  `asks` is the new look now; take `asks-classic` to stay on the earlier one.
- **One tab bar mod for every look.** `tabs-asks` draws the bar that fits the layout it is in,
  so the engine and the `tabs-asks.toggle` / `tabs-asks.open` commands are the same everywhere.
  The new sidebar is its own mod, `sheet-side-asks`.
- **Installer.** `node install.mjs` patches the main layout, Terminals or an earlier-look
  layout, and `--layout <name> --as <name>` keeps a second one; `--layout asks-classic` takes
  the classic layout from this repo. It checks only the mods the layout uses.
  `--uninstall --as <name>` removes that layout and keeps the shared mods while another Asks
  layout is installed.
- Needs the Herdr desktop app 0.1.19 or later (was 0.1.13), in every layout.

## 0.3.8 · 2026-12-27

- **OpenCode.** Question dialogs, permission requests (sub-agents' too) and questions in prose
  are cards, found and answered through OpenCode's own server (`opencode api`). `opencode` is
  also a classifier backend, with `opencode_model` (`provider/model`) to pick the model.
- **Grilling rounds** (#13) are parsed without a model, and the classifier is told that a `➡️`
  line is the agent's recommendation, not an answer. Answers name the questions left open.

## 0.3.6 · 2026-12-24

- **Open terminal on sub-agents.** A sub-agent (a terminal another agent started with `hc run`)
  has no pane, so the button did nothing visible in most layouts. It now opens the terminal in
  a peek over the tab. Whether there is a pane is looked up on the click, so an agent kept as a
  tab after its card appeared is focused there.

## 0.3.5 · 2026-11-13

- **Delivery tests.** The panel's send path runs under `node --test` against a scripted hc
  and a fake clock: a message taken, a dropped paste resent once, Enter on text left unsent,
  no reaction (failed with the message), a decline in the terminal, Retry after the agent
  moved on, an answer by key, and a wizard refused by both the panel and the engine. 36 tests.
- **Live harness** gains `dialog` and `wizard` cases (`scripts/e2e.py`).
- **Stopped on an error.** A turn that ends in an error the agent reports (no connection, the
  API down) is a `STOPPED` card with `Continue`, which sends `continue`; a new card comes if the
  next turn fails too. A logged-out agent gets a `STOPPED` card that says to run `/login` in
  the terminal, instead of an `UNCLEAR` one. Tests run the engine against the status reports
  and screens of Claude Code with a dead endpoint and an invalid token.
- **Context line opens on a click.** The dim line beside a card's kind chip is one cut line
  again, so a long one no longer crowds the question; a click on the row shows it in full,
  starting beside the chip with its next lines at the card's edge, and another click closes it.
- **Wizards are safe.** Claude Code's several-question dialog (a tab bar over the questions)
  used to show as one question, and the panel's fallback Enter answered the next question with
  whatever was highlighted. The card now says "N questions in one dialog: … Answer them in the
  terminal." with no options; the panel reads the screen before every key press, also on
  Retry and `asks.accept`, and presses nothing while the bar is up. A dialog declined in the
  terminal is "Declined in terminal", not delivered. Late pickups are logged like any answer.
  A declined dialog's remnants and login or API errors no longer become cards; box borders
  come off dialog lines (as in PR #8). Tests cover all of it against captured screens.
- **Codex.** A Codex turn that ends in a plain-text question becomes a card and is answered
  with a message, like Claude Code's. A space can mix both; each terminal is read in the
  format of the program in it.
- **Classifier on a settings-based login.** The Claude CLI is started without the person's
  settings for speed; when that fails with an auth error (a login kept in settings, such as an
  `apiKeyHelper`), the call is repeated with settings on and that is remembered.
- **Classifier without Claude.** Plain-text questions are read by the Claude Code CLI when
  installed, else by the Codex CLI (`codex exec`, newest copy found); `classifier` in
  `asks.json` forces one. With neither, a card in every space says that only Claude Code and
  Codex are supported for now and where to ask for more; it goes once a CLI turns up.
- **Dropped pastes.** Codex sometimes drops a sent answer; the panel notices (hc reports no
  turn started) and presses Enter or resends once. Failed cards resolve themselves: delivered
  when the agent moves on, `Agent closed` when it is gone, `Not delivered` after ten minutes.
  `Open terminal` on a closed agent no longer throws a toast.
- **Clear** on the Answered list forgets every finished card in the shown scope.
- **Tests for the classifier.** The engine runs under `node --test` against a scripted
  `herdr` module: Claude only, Codex only (newest binary wins), both (Claude by default,
  `classifier` decides), and neither (no model started, one notice card that survives the
  tick and leaves once a CLI appears).
- **Tests.** The screen and report parsers moved to `mods/tabs-asks/parse.js` (no Herdr
  import) and run under `node --test` against real captured screens, on every PR through
  GitHub Actions. `scripts/check-mods.sh` loads the mods in the app's checker;
  `scripts/e2e.py` is the live release check (Claude alone, Codex alone, both).
- **Decisions log out of the repo** (issue #2). The default is now one file per space,
  `~/.config/herdr-app/decisions/<space>.md`; each line also names the agent's folder.
  `log` takes `{space}` and `{repo}`; `"docs/decisions.md"` restores the old in-repo file.

## 0.3.0 · 2026-11-10

- **Flat spaces list** (PR #3, thanks paragbaxi). `group_spaces_by_machine: false` in
  `asks.json` drops the header per machine once a second machine is added and shows one list.
  The default keeps the headers.
- **Installer** recognises its own older copy of the spaces mod after the repo rename, instead
  of refusing to update it.
- **No more false "failed" cards** (issue #1). After an answer, the panel polls the agent for up
  to 8 s and counts the terminal's turn moving on as delivered, so a fast agent that already
  replied, or a paste hc held until the terminal went quiet, no longer fails the card. Retry
  never sends an answer twice: a card whose agent moved on becomes "Picked up late", and the
  engine heals such cards on its own.
- **Faster.** The classifier starts the Claude CLI without your MCP servers and settings, which
  cuts a plain-text question's detection from ~6 s to ~3 s; the engine ticks every second.
- **Log path** (issue #2). `log` accepts `~/…`; the README says the default lands in the
  agent's repo and how to move it.

## 0.2.2 · 2026-11-10

- **Preview, take two.** The product shot now shows the options on every card: the plain-text
  question's choices, the approval's Yes / Yes, and accept edits / No, and the payment menu.

## 0.2.1 · 2026-11-10

- **New preview.** A product shot of the panel with all three card kinds (a plain-text
  question, an approval, an option menu) and the Asks button; it is the README header and the
  gallery picture.

## 0.2.0 · 2026-11-09

- **Named Asks.** Button, panel, README, recipe and gallery entry all say Asks. The default
  tab-bar label is `Asks`; a `label` in `asks.json` still wins.
- **Shared as a layout.** `layouts/asks.json` is Herdr's main layout with the tab bar and
  spaces list pointed at the clones and the panel added, so the gallery's own install flow
  works. `install.mjs` stays for people who keep their own layout.
- **Plain-text questions.** A finished turn that ends by asking you something becomes a card
  (`trailing_questions`, on by default). Text typed into the prompt box but not sent no longer
  hides the agent's message.
- **Several questions at once.** One card lists them; click a question to unfold the options
  the agent gave for it, draft an answer per question, and send them together as one message.
- **Count per space.** The spaces list shows a red pill with the number of asks waiting in each
  space (`spaces-asks`).
- `tabs-asks.recheck` re-reads every agent's current turn after a rule change.
- Fixed a panel re-render failure that froze it on its last good frame.

## 0.1.0 · 2026-11-07

- First build: cards for Claude Code permission dialogs and option menus, answered from the
  panel with a key press or typed text; `Answered` list; one line per answer in
  `docs/decisions.md`; `All` scope; `asks.accept`; installer with `--uninstall`.
