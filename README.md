<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/asks-mark-dark.svg">
    <img src="docs/asks-mark.svg" width="86" alt="">
  </picture><br>
  Asks for Herdr
</h1>

<p align="center">
  One inbox for <strong>Claude Code</strong>, <strong>Codex</strong>, <strong>OpenCode</strong>, <strong>Antigravity CLI</strong> and <strong>Pi</strong>.<br>
  Answer questions and approve requests from other spaces without leaving your terminal.
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#walkthrough">Demo</a> ·
  <a href="#layouts">Layouts</a> ·
  <a href="#how-it-works">Supported agents</a> ·
  <a href="#configure">Settings</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

<p align="center">
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-8897ab"></a>
  <a href="https://github.com/sachin-philip/herdr-agent-ask/tags"><img alt="Latest release tag" src="https://img.shields.io/github/v/tag/sachin-philip/herdr-agent-ask?label=release&amp;color=367bb8"></a>
  <a href="https://github.com/sachin-philip/herdr-agent-ask/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/sachin-philip/herdr-agent-ask?style=social"></a>
  <a href="https://github.com/sachin-philip/herdr-agent-ask/actions/workflows/test.yml"><img alt="Test status on main" src="https://img.shields.io/github/actions/workflow/status/sachin-philip/herdr-agent-ask/test.yml?branch=main&amp;label=CI"></a>
  <a href="https://herdr.dev/layouts/sachin-philip/herdr-agent-ask"><img alt="Herdr layout" src="https://img.shields.io/badge/Herdr-layout-367bb8"></a>
</p>

![Asks for Herdr supports Claude Code, Codex, OpenCode, Antigravity CLI and Pi. The inbox beside the checkout terminal shows questions and approvals from two spaces.](docs/preview-0.5.png)

## Install

Open **Herdr Desktop 0.1.19 or later**. Asks runs in the desktop app only.
For OpenCode, use OpenCode 2 on the same computer and make sure Herdr can find
`opencode` on its PATH. For Antigravity, use the Antigravity CLI (`agy`) 1.6 or later.
If Pi is your only agent CLI, set [`"classifier": "pi"`](#configure) so Asks can recognize questions in plain text.

**Model access and privacy.** Asks uses `hc` to read terminal output and send replies.
By default, it can send an agent’s last message or an unrecognized dialog to a model
through one of your installed CLIs. This uses your account and may count toward
your usage limits. To disable model calls for detection, set `"classify": "off"`
in [`~/.config/herdr-app/asks.json`](#configure).

### From the Herdr gallery

For the default Sheet layout, paste this request into an agent running in Herdr.

```text
Read ~/.config/herdr-app/AGENTS.md and install this layout from the Herdr gallery.
https://herdr.dev/layouts/sachin-philip/herdr-agent-ask
Follow RECIPE.md, merge the shortcuts into keys.json and switch to the asks layout.
```

### From the terminal

To add Asks to a copy of your current layout, use Node.js 18 or later with
`herdr-app` on your PATH.

```sh
git clone https://github.com/sachin-philip/herdr-agent-ask
cd herdr-agent-ask
node install.mjs
```

The installer copies the mods, creates the `asks` layout, adds the shortcut if
available, checks the mods and switches layouts. Your original layout stays available.
Use `--no-switch` to keep it on screen.

## Walkthrough

1. Click **Asks** or press **⌘ Shift A**. A badge like **2 +1** means two requests in this space and one elsewhere.
2. Select **All** to include other spaces. Use **Open terminal** if you need more context.
3. Pick an option or type a reply with **Answer** or **Other answer**. **Dismiss** hides a card without answering it.
4. Expand **Answered** to review your replies.

In this staged demo, the inbox starts empty. While Codex tests checkout in
Storefront, requests arrive from Mobile, Design System and Payments. You answer
all three in the panel, then ask Codex to test on Slow 4G in the same terminal.

[![Questions arrive from three other spaces while checkout tests run. The Checkout tab stays active as you reply and start a follow-up test.](demo.gif)](demo.gif)

Asks also saves replies to `~/.config/herdr-app/decisions/{space}.md`.
**Clear** empties the on-screen history for the selected scope and leaves the Markdown log intact.

## Layouts

All three layouts share the same inbox, settings and shortcut. Select a screenshot to enlarge it.

| Sheet · `asks` | Terminals · `asks-terminals` | Classic · `asks-classic` |
|---|---|---|
| [![Sheet with per-space counts and the Asks tray beside two terminals](docs/asks.png)](docs/asks.png) | [![Terminals with a single tab bar and the Asks tray](docs/asks-terminals.png)](docs/asks-terminals.png) | [![Classic with a separate tab bar and bordered panes](docs/asks-classic.png)](docs/asks-classic.png) |
| The gallery default. See waiting counts beside each space and open Asks alongside Files and Changes in the tab bar. | One bar above your terminals. Open the panel when you need it and hide it to reclaim the width. | The original separate tab bar and bordered panes, kept for users of 0.3.8 and earlier. |

<details>
<summary>Install multiple layouts, update or uninstall</summary>

Run any of these commands from the cloned repository. Each copy gets its own name.
Classic comes from this repository because Herdr no longer ships that layout.

```sh
node install.mjs --layout main --as asks
node install.mjs --layout terminals --as asks-terminals
node install.mjs --layout asks-classic --as asks-classic
```

Use Herdr’s layout switcher to move between them, or select one directly with
`herdr-app do layout.switch --name asks-terminals`.

**Updating** an existing copy keeps its look. Pull the latest changes and rerun
the installer with the same `--as` name. If your old `asks` layout uses Classic,
install Sheet under a fresh name with `node install.mjs --layout main --as asks-sheet`.

**Uninstalling** with `node install.mjs --uninstall` removes the default `asks`
layout and its key section. For a named copy, add `--as <name>`. All copies share
the Asks mods, so those are removed only with the last Asks layout.

</details>

## How it works

You can mix agents in one space. Asks watches for new requests even when the panel is closed.

| Agent | What you can answer | What to know |
|---|---|---|
| Claude Code | Permission prompts, choices and questions in plain text | Asks reads status reports and terminal output. For a dialog with several tabs, use **Open terminal** to answer each question. |
| Codex | Questions at the end of a turn, including suggested answers | Replies go back as messages. Codex approval dialogs haven’t been verified as cards. |
| OpenCode | Forms, questions in plain text and permission requests, including those from sub-agents | Asks uses `opencode api` for local sessions. Forms can have multiple questions and multiple selections. Tested with OpenCode 2.6.7. |
| Antigravity CLI | Question dialogs, plain-text questions, command approvals and error stops | Asks shows one question at a time. Choose **Allow** or **Deny** on the card. To always allow a command or trust a folder, use the terminal. Tested with `agy` 1.6.5. |
| Pi | Plain-text questions and `ask_user_question` dialogs | The card shows the question and choices from the dialog. Pi doesn’t mark the prompts you send, so the classifier also sees your own text. |

**Several questions in one message** appear on one card. Expand each question,
draft your answers and choose **Send answers**. The reply asks the agent to revisit
anything you skipped. OpenCode forms require an answer to every question before submission.

<details>
<summary>How Asks detects questions and delivers answers</summary>

For terminal dialogs, Asks checks the agent’s status report and reads the screen for
numbered options. If it needs a model to interpret a dialog, it checks that the suggested
options appear on screen. An **UNCLEAR** card directs you to the terminal.

For a finished turn, Asks looks for a question and asks the configured classifier
whether the agent needs a reply. This helps filter out rhetorical questions and
offers like “let me know.” It recognizes structured `grilling` rounds directly,
including the recommended answers.

Before sending keys, Asks checks that the original dialog is still open. It sends
the option number through `hc` and presses Enter if needed. If you already answered
in the terminal, the card closes. OpenCode requests go through its API.

Antigravity's dialogs take the number key alone, so Asks never presses Enter there. Its
status report names only the first of several questions, so Asks reads the screen to see
which question is up and presses a key only while that question is the one on the card.
A typed answer goes through the dialog's **Write-in** choice. When Antigravity starts it
can report “Sign in required” for a moment: a logged-out card appears only if that
report stays for five seconds.

When a pasted reply fails to start a turn, Asks checks for unsent input and retries
delivery. If the card turns red, choose **Retry**. A late response can still mark
the reply delivered. After ten minutes an unresolved failure moves to history as
**Not delivered**.

</details>

## Configure

All settings are optional. Create or edit `~/.config/herdr-app/asks.json`.
This example keeps dialog detection and disables model calls by Asks.

```json
{
  "classify": "off"
}
```

With classification enabled, Asks looks for Claude Code first, then Codex, then
OpenCode, then Antigravity. The classifier can differ from the agent that asked. For example, set
`"classifier": "codex"` to send classification requests through Codex.
Without a supported CLI, Asks can still handle recognized dialogs but cannot
classify ordinary prose.

Pi can run the classifier too, but only when you set `"classifier": "pi"`. Asks then
calls `pi -p` without tools or a saved session, using Pi’s configured model. `pi` has to
be on the `PATH` Herdr sees. A copy that npm put under a Node version manager such as
fnm may be missing there.

<details>
<summary>All settings and defaults</summary>

| Setting | Default | Effect |
|---|---|---|
| `label` | `"Asks"` | Button and panel title. |
| `classify` | `"auto"` | Classify likely questions in prose and unresolved dialogs. Use `"always"` to also classify parsed terminal dialogs or `"off"` to disable model calls. |
| `classifier` | `"auto"` | Choose `"claude"`, `"codex"`, `"opencode"`, `"antigravity"` or `"pi"` explicitly. |
| `model` | `"haiku"` | Claude model for classification. |
| `codex_model` | `""` | Override the default Codex model. |
| `opencode_model` | `""` | Override the OpenCode model with `"provider/model"`. |
| `antigravity_model` | `""` | Override the model Antigravity classifies with. Each classification is saved by `agy` as a conversation; `agy conversations clean` removes old ones. |
| `pi_model` | `""` | Override Pi’s configured model. |
| `trailing_questions` | `true` | Set to `false` to skip questions in finished messages while keeping dialog detection. |
| `log` | `"~/.config/herdr-app/decisions/{space}.md"` | Path for answers. Use `""` to turn off logging. |
| `toast` | `false` | Add a notification with the question alongside Herdr’s own alert. |
| `debug` | `false` | Log detection and delivery steps to `~/.config/herdr-app/asks.log`. |
| `group_spaces_by_machine` | `true` | In Classic, group spaces under machine names. Set to `false` for a flat list. |
| `show_machine_names` | `true` | Show machine names in Classic’s flat list. |

Log paths accept `{space}` for the space name and `{repo}` for the agent’s folder name.
A relative path such as `docs/decisions.md` writes inside the agent’s checkout,
where the log may appear in Git.

</details>

## Troubleshooting

- **No card for a question?** Check that your classifier CLI is available to Herdr and `trailing_questions` is enabled. Run `herdr-app do tabs-asks.recheck` to rescan current turns.
- **An agent stopped with an error?** For agents that report errors, **STOPPED** cards offer **Continue** when retrying is possible. For a login error, select **Open terminal** and sign in.
- **Shortcut taken?** Use the tab bar button or run `herdr-app do tabs-asks.open`. The installer preserves an existing binding.

<details>
<summary>Commands for custom shortcuts</summary>

| Command | Action |
|---|---|
| `tabs-asks.toggle` | Show or hide the panel. Bound to `cmd-shift-a` by default. |
| `tabs-asks.open` | Open the panel. |
| `tabs-asks.recheck` | Check each agent’s current turn again. |
| `asks.accept` | With the panel open, answer the newest eligible card in the selected scope. Uses the recommendation or the first option, including for approvals. Unbound by default. |

</details>

## Develop

```sh
npm test
npm run check
```

The tests cover parsing, classification, OpenCode, Antigravity CLI, Pi, state and delivery using fixtures
and stubs. The second command loads each mod in Herdr’s checker and requires
`herdr-app` on your PATH.

For a live check, open Asks and run `python3 scripts/e2e.py`. It starts temporary
agents in the current space and uses your signed-in Claude Code and Codex accounts.
See [the harness](scripts/e2e.py) for individual cases.

Detection runs in `tabs-asks` and the panel lives in `asks`. The two sidebar mods
are `sheet-side-asks` and `spaces-asks`. Mods can only import from their own
folder, so keep both copies of `state.js`, `opencode.js` and `antigravity.js` identical.

[Layout recipe](RECIPE.md) · [Design decisions](docs/decisions.md) · [Roadmap](docs/PRD.md) · [MIT license](LICENSE)
