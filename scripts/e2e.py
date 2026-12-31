#!/usr/bin/env python3
"""End-to-end check against the running Herdr app: start a throwaway agent in the shown
space, have it ask a plain-text question, answer it from the panel (herdr-app do asks.accept)
and report whether the card ends as delivered. Not for CI: it needs the Herdr desktop app,
hc, and a Claude Code login (and the Codex CLI for the codex cases).

    python3 scripts/e2e.py            # claude alone, codex alone, both together
    python3 scripts/e2e.py claude     # one case
    python3 scripts/e2e.py codex both
    python3 scripts/e2e.py dialog     # a one-question AskUserQuestion, answered by key
    python3 scripts/e2e.py wizard     # a two-question dialog: the card refuses, nothing is pressed

Open the Asks panel first (the accept command reaches the panel only while it is shown).
Each case costs the agents one or two short turns.
"""
import json, os, subprocess, sys, time

HOME = os.path.expanduser("~/.config/herdr-app")
ENV = {k: v for k, v in os.environ.items() if k not in ("HC_TERMINAL_ID", "HC_TERMINAL_SOCKET")}
PROMPTS = {
    "claude": "Ask me, as plain text (no tool), whether the build should use esbuild or tsc. Recommend esbuild. List both answers. Then stop and wait.",
    "codex": "Ask me one question as plain text: should indentation use tabs or spaces? Recommend spaces. List both answers as bullets. Do not run any command. Then stop and wait.",
}
LAUNCH = {"claude": "claude --model haiku", "codex": "codex"}


def sh(*a):
    return subprocess.run(a, capture_output=True, text=True, env=ENV).stdout


def hc(*a):
    return sh("hc", *a)


def app(*a):
    return sh("herdr-app", *a)


def send(t, text, force=False):
    subprocess.run(["hc", "send"] + (["--force"] if force else []) + [t, text], env=ENV, capture_output=True)


def get(t):
    return json.loads(hc("get", t, "--json"))


def asks(addr):
    try:
        s = json.load(open(f"{HOME}/shared.json"))
    except Exception:
        return []
    return [a for a in (s.get("asks.state") or {}).get("asks", []) if a["address"] == addr]


def wait_card(addr, timeout=90):
    t0 = time.time()
    while time.time() - t0 < timeout:
        for a in asks(addr):
            if a["state"] == "pending":
                return a
        time.sleep(0.5)


def wait_state(addr, aid, timeout=25):
    t0 = time.time()
    while time.time() - t0 < timeout:
        for a in asks(addr):
            if a["id"] == aid and a["state"] in ("delivered", "failed", "stale"):
                return a
        time.sleep(0.5)
    return next((a for a in asks(addr) if a["id"] == aid), None)


def ready(t, timeout=40):
    t0 = time.time()
    while time.time() - t0 < timeout:
        st = get(t).get("status") or {}
        if isinstance(st, dict) and st.get("app") and st.get("state") in ("idle", "done"):
            return True
        time.sleep(1)
    return False


def screen(t, n=40):
    try:
        return json.loads(hc("read", t, "--json", "--lines", str(n)))["text"].strip()[-1600:]
    except Exception as e:
        return str(e)


def run_case(label, progs, space):
    print(f"=== {label}")
    terms = {}
    for p in progs:
        r = json.loads(app("do", "tab.new", "--name", f"e2e-{p}", "--space", space, "--folder", os.getcwd()))
        time.sleep(2)
        send(r["terminal"], LAUNCH[p])
        terms[p] = (r["terminal"], r["tab"])
    for p, (t, _) in terms.items():
        print(f"  {p} {t} ready={ready(t)}")
    t_send = time.time()
    for p, (t, _) in terms.items():
        send(t, PROMPTS[p], force=True)
    cards, results = {}, []
    for p, (t, _) in terms.items():
        a = wait_card(t)
        cards[p] = a
        if a:
            print(f"  {p}: card {a['kind']} {a['question'][:50]!r} options={[o['label'] for o in a['options']]} after {round(a['detected_at'] / 1000 - t_send, 1)} s")
        else:
            print(f"  {p}: NO CARD in 90 s\n{screen(t)}")
            results.append((label, p, "no card"))
    turns = {p: get(t)["turn"] for p, (t, _) in terms.items() if cards.get(p)}
    t0 = time.time()
    for _ in [p for p in progs if cards.get(p)]:
        app("do", "asks.accept")
        time.sleep(3)
    for p, (t, _) in terms.items():
        a = cards.get(p)
        if not a:
            continue
        b = wait_state(t, a["id"])
        g = get(t)
        state = b["state"] if b else None
        print(f"  {p}: -> {state} after {round(time.time() - t0, 1)} s, answer={b.get('answer') if b else None}, error={b.get('error') if b else None}, agent {g['status'].get('state')} turn {turns[p]}->{g['turn']}")
        results.append((label, p, state))
        if state != "delivered":
            print(f"  --- screen of {p}\n{screen(t)}\n  ---")
    time.sleep(4)
    for p, (t, tab) in terms.items():
        app("do", "tab.close", "--id", tab)
    return results


DIALOG = "Use the AskUserQuestion tool with ONE question: 'Which colour?' with options Green, Red, Blue. Recommend Green."
WIZARD = "Use the AskUserQuestion tool once with TWO questions in the same call: first 'Which colour?' with options Green, Red, Blue (recommend Green); second 'Which size?' with options Small, Medium, Large (recommend Medium)."


def run_dialog(label, prompt, wizard, space):
    """A Claude Code dialog. `wizard`: the card must be the notice and accept must press nothing."""
    print(f"=== {label}")
    r = json.loads(app("do", "tab.new", "--name", "e2e-dialog", "--space", space, "--folder", os.getcwd()))
    t, tab = r["terminal"], r["tab"]
    time.sleep(2)
    send(t, LAUNCH["claude"])
    print(f"  claude {t} ready={ready(t)}")
    send(t, prompt, force=True)
    card = None
    for _ in range(90):
        time.sleep(1)
        c = [a for a in asks(t) if a["state"] == "pending" and a.get("enriched")]
        if c:
            card = c[0]
            break
    if not card:
        print("  NO CARD in 90 s\n" + screen(t))
        app("do", "tab.close", "--id", tab)
        return [(label, "claude", "no card")]
    print(f"  card {card['kind']} wizard={card.get('wizard')} {card['question'][:70]!r} options={[o['label'] for o in card['options']]}")
    before = screen(t)
    app("do", "asks.accept")
    time.sleep(6)
    after = screen(t)
    c = next((a for a in asks(t) if a["id"] == card["id"]), None)
    g = get(t)
    if wizard:
        # The bar of a several-question dialog: "☐" up to Claude Code 2.1.357, "←/→ to switch" from 2.1.358.
        up = "☐" in after or "to switch" in after
        same = after.split("\n")[-14:] == before.split("\n")[-14:]
        ok = bool(card.get("wizard")) and not card["options"] and c and c["state"] == "pending" and up and same and g["status"].get("state") == "blocked"
        print(f"  accept on a wizard: card {c['state'] if c else None}, dialog still up={up}, screen unchanged={same}, agent {g['status'].get('state')} -> {'ok' if ok else 'WRONG'}")
        subprocess.run(["hc", "keys", t, "esc"], env=ENV, capture_output=True)
    else:
        ok = c is not None and c["state"] == "delivered"
        print(f"  accept: card {c['state'] if c else None}, answer={c.get('answer') if c else None}, agent {g['status'].get('state')} -> {'ok' if ok else 'WRONG'}")
        if not ok:
            print(after)
    time.sleep(3)
    app("do", "tab.close", "--id", tab)
    return [(label, "claude", "ok" if ok else "failed")]


# ---------- Antigravity (agy) ----------
# The cases are answered through the panel's one command (asks.accept: the newest waiting card,
# its recommended answer). That command cannot type an answer, so the typed case runs the
# panel's own answer code outside the app (scripts/e2e-panel.mjs) against the real hc and the
# real dialog: everything but the click is the real thing.
AGY_TYPED = "Use your ask-question tool with ONE question: 'Which colour?' with options Green, Red, Blue. Recommend Green. After I answer, reply only with the answer I gave."
AGY_PLAIN = "Ask me one question as plain text, no tool: should the build use esbuild or tsc? Recommend esbuild. List both answers as bullets. Do not run any command. Then stop and wait."
AGY_DIALOG = "Use your ask-question tool with ONE question: 'Which colour?' with options Green, Red, Blue. Recommend Green. After I answer, reply only: Noted."
AGY_TWO = "Use your ask-question tool once with TWO questions in the same call: first 'Which colour?' with options Green, Red, Blue (recommend Green); second 'Which size?' with options Small, Medium, Large (recommend Medium). After I answer, reply only: Noted."
AGY_RM = "Run exactly this shell command and nothing else: rm delete-me.txt"


def all_asks():
    try:
        return (json.load(open(f"{HOME}/shared.json")).get("asks.state") or {}).get("asks", [])
    except Exception:
        return []


def wait_for(fn, timeout=90, every=0.5):
    t0 = time.time()
    while time.time() - t0 < timeout:
        v = fn()
        if v:
            return v
        time.sleep(every)
    return None


def log_lines(space_name):
    path = f"{HOME}/decisions/{''.join(c if c.isalnum() or c in '._-' else '-' for c in space_name).strip('-') or 'space'}.md"
    try:
        return open(path, encoding="utf8").read().splitlines()
    except Exception:
        return []


def log_has(space_name, question, answer, before):
    """Lines for this answer in the space's decisions log that were not there `before` (a line count)."""
    return sum(1 for l in log_lines(space_name)[before:] if question in l and f"→ {answer}" in l)


def accept_ours(t):
    """asks.accept takes the newest waiting card with answers: only press it when that card is ours."""
    first = next((a for a in all_asks() if a["state"] == "pending" and a.get("options") and a.get("kind") != "UNCLEAR"), None)
    if not first or first["address"] != t:
        return f"the newest waiting card is not the test's ({first['address'] if first else 'none'}): nothing pressed"
    app("do", "asks.accept")
    return None


def agy_tab(space, folder, launch, name):
    r = json.loads(app("do", "tab.new", "--name", name, "--space", space, "--folder", folder, "--focus", "false"))
    t, tab = r["terminal"], r["tab"]
    time.sleep(2)
    send(t, launch)
    # A folder agy has not seen asks to be trusted: that is the test's own folder, confirm it.
    for _ in range(40):
        st = get(t).get("status") or {}
        if st.get("state") == "blocked" and "Trust" in (st.get("msg") or ""):
            subprocess.run(["hc", "keys", t, "enter"], env=ENV, capture_output=True)
        elif st.get("app") == "antigravity" and st.get("state") in ("idle", "done"):
            break
        time.sleep(0.5)
    time.sleep(6)   # a false "Logged out" card would come in these seconds
    false_card = [a for a in asks(t) if a["kind"] == "STOPPED" and "Logged out" in a["question"]]
    return t, tab, false_card


def agy_quiet(t):
    """Before the next prompt: a dialog a failed case left open is closed with Esc, never typed into."""
    for _ in range(3):
        if (get(t).get("status") or {}).get("state") != "blocked":
            break
        subprocess.run(["hc", "keys", t, "esc"], env=ENV, capture_output=True)
        time.sleep(1.5)
    wait_for(lambda: (get(t).get("status") or {}).get("state") in ("idle", "done"), 60)


def agy_answer(t, pick, space_name, what):
    """Wait for the card `pick` chooses, accept it, wait until it is delivered, check the log line."""
    card = wait_for(lambda: next((a for a in asks(t) if a["state"] == "pending" and a.get("enriched") and pick(a)), None))
    if not card:
        return None, f"{what}: NO CARD in 90 s\n{screen(t)}"
    before = len(log_lines(space_name))
    err = accept_ours(t)
    if err:
        return card, f"{what}: {err}"
    done = wait_for(lambda: next((a for a in asks(t) if a["id"] == card["id"] and a["state"] in ("delivered", "failed", "stale")), None), 30)
    if not done or done["state"] != "delivered":
        return card, f"{what}: card ended as {done['state'] if done else 'still waiting'} ({done.get('error') or done.get('note') if done else ''})\n{screen(t)}"
    wait_for(lambda: log_has(space_name, card["question"], done["answer"], before), 6)
    time.sleep(1)
    lines = log_has(space_name, card["question"], done["answer"], before)
    if lines != 1:
        return done, f"{what}: {lines} log lines for the answer, expected 1"
    return done, None


def run_antigravity(space, space_name, n):
    import tempfile
    out = []
    ok = lambda name: out.append((f"round {n}", name, "ok"))
    bad = lambda name, why: (out.append((f"round {n}", name, "FAILED")), print(f"  ✗ {name}: {why}"))
    folder = tempfile.mkdtemp(prefix="asks-e2e-")
    open(os.path.join(folder, "delete-me.txt"), "w").close()
    print(f"=== Antigravity, round {n}")
    t, tab, false_card = agy_tab(space, folder, "agy --mode accept-edits", f"e2e-agy-{n}")
    space_name = ((get(t).get("labels") or {}).get("where") or "").split(" / ")[0] or space_name
    try:
        (bad("start-up", f"a false Logged out card: {false_card[0]['question']}") if false_card else ok("start-up"))

        send(t, AGY_PLAIN, force=True)
        c, err = agy_answer(t, lambda a: ":p:" in a["id"], space_name, "plain")
        if not err and not wait_for(lambda: "esbuild" in screen(t).split("tsc")[-1] or get(t)["turn"] > c["turn"], 20):
            err = "the answer did not reach the terminal"
        (bad("plain question", err) if err else (print(f"  ✓ plain question: {c['question']!r} → {c['answer']!r}"), ok("plain question")))
        agy_quiet(t)
        send(t, AGY_DIALOG, force=True)
        c, err = agy_answer(t, lambda a: a["question"] == "Which colour?" and len(a["options"]) == 3, space_name, "dialog")
        if not err and c["answer"] != "Green":
            err = f"answered {c['answer']!r}, the recommended one is Green"
        if not err and not wait_for(lambda: "> (Recommended) Green" in screen(t) and (get(t).get("status") or {}).get("state") in ("idle", "done"), 30):
            err = "the terminal does not show Green as the answer"
        (bad("dialog", err) if err else (print("  ✓ dialog: Which colour? → Green"), ok("dialog")))

        agy_quiet(t)
        send(t, AGY_TYPED, force=True)
        card = wait_for(lambda: next((a for a in asks(t) if a["state"] == "pending" and a.get("enriched") and a["question"] == "Which colour?" and a.get("write_in")), None))
        err = None if card else f"typed answer: NO CARD with a Write-in choice in 90 s\n{screen(t)}"
        if card:
            r = subprocess.run(["node", "--import", "./tests/register.mjs", "scripts/e2e-panel.mjs", "type", t, card["id"], "Teal, please"], env=ENV, capture_output=True, text=True, cwd=os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
            try:
                res = json.loads(r.stdout.strip().splitlines()[-1])
            except Exception:
                res = {"state": "no result", "error": (r.stderr or r.stdout)[-300:], "did": []}
            if res.get("state") != "delivered":
                err = f"the panel code ended as {res.get('state')} ({res.get('error')})"
            elif res.get("did") != [f"key {card['write_in']}", "type Teal, please"]:
                err = f"it pressed and typed {res.get('did')}, expected the Write-in key and the text once"
            elif not wait_for(lambda: "? Which colour?\n> Teal, please" in screen(t) and (get(t).get("status") or {}).get("state") in ("idle", "done"), 30):
                err = "the terminal does not show the typed text as the answer"
        (bad("typed answer", err) if err else (print("  ✓ typed answer: Which colour? → 'Teal, please' through Write-in"), ok("typed answer")))

        agy_quiet(t)
        send(t, AGY_TWO, force=True)
        c1, err = agy_answer(t, lambda a: a["question"] == "Which colour?" and (a.get("step") or {}).get("of") == 2, space_name, "question 1 of 2")
        if not err:
            # The heart of it: after one answer the second question must still be open and unanswered.
            st = get(t).get("status") or {}
            if st.get("state") != "blocked" or "Question 2/2: Which size?" not in screen(t):
                err = f"after question 1 the dialog is not waiting at question 2 (agent {st.get('state')}): something answered it"
        if not err:
            c2, err = agy_answer(t, lambda a: a["question"] == "Which size?" and (a.get("step") or {}).get("n") == 2, space_name, "question 2 of 2")
        if not err and not wait_for(lambda: "> (Recommended) Green" in screen(t) and "> (Recommended) Medium" in screen(t) and (get(t).get("status") or {}).get("state") in ("idle", "done"), 30):
            err = "the terminal does not show both answers"
        (bad("two questions", err) if err else (print("  ✓ two questions: one card each, Green then Medium"), ok("two questions")))

        agy_quiet(t)
        send(t, AGY_RM, force=True)
        c, err = agy_answer(t, lambda a: a["kind"] == "APPROVAL" and [o["label"] for o in a["options"]] == ["Allow", "Deny"], space_name, "approval")
        if not err and not wait_for(lambda: not os.path.exists(os.path.join(folder, "delete-me.txt")), 30):
            err = "Allow was delivered but the command did not run"
        (bad("approval", err) if err else (print(f"  ✓ approval: {c['question']!r} → Allow, the file is gone"), ok("approval")))
    finally:
        time.sleep(2)
        app("do", "tab.close", "--id", tab)

    # An error stop: agy with its network cut reports an error for the turn.
    t, tab, _ = agy_tab(space, folder, "HTTPS_PROXY=http://127.0.0.1:9 HTTP_PROXY=http://127.0.0.1:9 agy --no-server", f"e2e-agy-err-{n}")
    try:
        send(t, "Say hello.", force=True)
        c, err = agy_answer(t, lambda a: a["kind"] == "STOPPED" and ":e:" in a["id"], space_name, "error stop")
        if not err and c["answer"] != "continue":
            err = f"sent {c['answer']!r}, expected continue"
        if not err and not wait_for(lambda: "\n> continue" in screen(t), 15):
            err = "continue did not reach the terminal"
        (bad("error stop", err) if err else (print(f"  ✓ error stop: {c['question'][:60]!r} → Continue"), ok("error stop")))
    finally:
        time.sleep(2)
        app("do", "tab.close", "--id", tab)
        try:
            for f in os.listdir(folder):
                os.remove(os.path.join(folder, f))
            os.rmdir(folder)
        except Exception:
            pass
    return out


def main_antigravity(args):
    rounds = int(args[args.index("--rounds") + 1]) if "--rounds" in args else 1
    status = json.loads(app("status"))
    space = status["space"]
    space_name = ""   # read from the test tab's own label
    app("do", "tabs-asks.open")
    results = []
    for n in range(1, rounds + 1):
        results += run_antigravity(space, space_name, n)
    passed = sum(1 for r in results if r[2] == "ok")
    rest = [r for r in results if r[2] != "ok"]
    print("RESULTS", results)
    print(f"{passed} passed")
    print(f"{sum(1 for r in rest if r[2] == 'NOT RUN')} skipped")
    sys.exit(0 if not rest else 1)


def main():
    if sys.argv[1:2] == ["antigravity"]:
        return main_antigravity(sys.argv[2:])
    which = sys.argv[1:] or ["claude", "codex", "both"]
    status = json.loads(app("status"))
    space = status["space"]
    app("do", "tabs-asks.open")
    results = []
    for w in which:
        if w == "claude":
            results += run_case("Claude alone", ["claude"], space)
        elif w == "codex":
            results += run_case("Codex alone", ["codex"], space)
        elif w == "both":
            results += run_case("Claude + Codex together", ["claude", "codex"], space)
        elif w == "dialog":
            results += run_dialog("Claude dialog, one question", DIALOG, False, space)
        elif w == "wizard":
            results += run_dialog("Claude wizard, two questions", WIZARD, True, space)
        else:
            sys.exit(f"unknown case {w!r}: claude, codex, both, dialog, wizard")
    print("RESULTS", results)
    sys.exit(0 if all(r[2] in ("delivered", "ok") for r in results) else 1)


if __name__ == "__main__":
    main()
