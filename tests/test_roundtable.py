"""Exercise the complete workflow with simulated Claude and Codex clients."""
import json, os, re, shutil, stat, sys, tempfile, time, unittest
from pathlib import Path
sys.dont_write_bytecode = True
import roundtable as r
from unittest.mock import Mock, patch
import threading
from concurrent.futures import ThreadPoolExecutor

FAKE = '''#!%s
import json, os, sys
prompt = sys.stdin.read()
log = os.environ["FAKE_DIR"]
who = "gpt" if "exec" in sys.argv else "claude"
open(os.path.join(log, "calls.jsonl"), "a").write(json.dumps({"who": who, "argv": sys.argv[1:], "cwd": os.getcwd(), "prompt": prompt}) + "\\n")
text = who + " response"
if "Review only this version of the plan" in prompt:
    text += "\\n[No substantive objection]"
if who == "gpt":
    known = sys.argv[sys.argv.index("resume") + 1] if "resume" in sys.argv else "g-test-b" if "You are GPT B" in prompt else "g-test"
    print(json.dumps({"type": "thread.started", "thread_id": known}))
    print(json.dumps({"type": "item.completed", "item": {"type": "agent_message", "text": text}}))
    print(json.dumps({"type": "turn.completed"}))
else:
    print(json.dumps({"type": "result", "subtype": "success", "session_id": "c-test", "result": text}))
''' % sys.executable


class Limits(unittest.TestCase):
    def test_claude_auth_and_usage_refresh(self):
        online = (0, '{"loggedIn":true,"authMethod":"claude.ai"}')
        expired = (1, '{"loggedIn":false,"authMethod":"none"}')
        with patch.object(r, "find_binary", return_value="/usr/bin/fake"), patch.object(r, "quick") as login, \
                patch.object(r, "claude_usage", return_value=(None, None)) as usage:
            login.return_value = (0, '{"loggedIn":false,"authMethod":"claude.ai"}')
            self.assertEqual(r.offline(r.Claude.login_hint), r.Claude().status(True))
            usage.assert_not_called()
            login.side_effect = [online, expired, online, online, (1, "Timed out")]
            self.assertEqual(r.offline(r.Claude.login_hint), r.Claude().status(True))
            self.assertEqual("5h — · 7d — left", r.Claude().status(True)["note"])
            self.assertNotIn("auth login", r.Claude().status(True)["note"])

    def test_a_paused_usage_page_is_named_and_left_alone(self):
        soon = time.localtime(time.time() + 1800)
        for clock in (time.strftime("%I:%M%p", soon).lower().lstrip("0"), time.strftime("%H:%M", soon)):
            screen = "\x1b[2CThe usage page is\x1b[1C rate limited until %s. r to retry" % clock
            self.assertEqual(time.strftime("%H:%M", soon), time.strftime("%H:%M", time.localtime(r.usage_pause(r.bare_screen(screen)))))
        self.assertIsNone(r.usage_pause(r.bare_screen("Current session 3% used")))
        past = time.strftime("%H:%M", time.localtime(time.time() - 600))
        self.assertGreater(r.usage_pause("ratelimiteduntil" + past), time.time())
        with tempfile.TemporaryDirectory() as root:
            (Path(root) / ".claude.json").write_text(json.dumps({"projects": {root: {"hasTrustDialogAccepted": True}}}))
            def shown(text):
                return patch.object(r, "read_chunks", return_value=[text.encode()])
            with patch.object(r, "owned_process"), patch.object(r, "kill_group"):
                with shown("Could not load usage. r to retry"):
                    self.assertEqual((None, None), r.claude_usage("example", root, [root]))
                with shown("rate limited until " + clock), self.assertRaises(r.UsagePaused):
                    r.claude_usage("example", root, [root])
        claude = r.Claude()
        with patch.object(r, "find_binary", return_value="/usr/bin/fake"), \
                patch.object(r, "quick", return_value=(0, '{"loggedIn":true,"authMethod":"claude.ai"}')), \
                patch.object(r, "claude_usage", side_effect=r.UsagePaused(time.time() + 600)) as usage:
            for _ in range(3):
                state = claude.status(True)
            usage.assert_called_once()
            self.assertTrue(state["online"])
            self.assertRegex(state["note"], r"^Usage back at \d\d:\d\d$")
            claude.usage_back = 0
            usage.side_effect = [(10, 20)]
            self.assertEqual("5h 90% · 7d 80% left", claude.status(True)["note"])

    def test_usage_keeps_cli_profile_and_respects_trust(self):
        with tempfile.TemporaryDirectory() as root:
            config = Path(root) / "config"
            work = Path(root) / "work"
            config.mkdir()
            work.mkdir()
            profile = config / ".claude.json"
            profile.write_text(json.dumps({"projects": {str(work): {"hasTrustDialogAccepted": True}}}))
            with patch.dict(os.environ, CLAUDE_CONFIG_DIR=str(config)), patch.object(r, "owned_process") as run:
                self.assertEqual((None, None), r.claude_usage("example", config, [root]))
                run.assert_not_called()
                with patch.object(r, "read_chunks", return_value=[]), patch.object(r, "kill_group"):
                    r.claude_usage("example", config, [root, str(work)])
                cmd = run.call_args.args[0]
                self.assertEqual("/usage", cmd[-1])
                self.assertIn("--safe-mode", cmd)
                self.assertEqual("user", cmd[cmd.index("--setting-sources") + 1])
                self.assertEqual("", cmd[cmd.index("--tools") + 1])
                self.assertEqual(str(work), run.call_args.kwargs["cwd"])
                self.assertEqual(str(config), run.call_args.kwargs["env"]["CLAUDE_CONFIG_DIR"])

    def test_an_assistant_installed_while_roundtable_runs(self):
        with tempfile.TemporaryDirectory() as root, patch.dict(os.environ, HOME=root, PATH="/mnt/c/none"):
            folder = Path(root) / ".nvm/versions/node/v22/bin"
            folder.mkdir(parents=True)
            self.assertIsNone(r.find_binary("some-assistant"))
            tool = folder / "some-assistant"
            tool.write_text("#!/bin/sh\n")
            tool.chmod(0o755)
            for _ in range(2):
                self.assertEqual(str(tool), r.find_binary("some-assistant"))
            self.assertEqual([str(folder), "/mnt/c/none"], os.environ["PATH"].split(os.pathsep))  # Its neighbours, such as node, are found too.

    def test_windows_paths_mean_the_same_folder(self):
        with tempfile.TemporaryDirectory() as root:
            app = r.App(root, {"claude": r.Claude(), "gpt": r.Codex()}, Path(root))
            real = os.path.realpath
            with patch.object(r.os.path, "isdir", return_value=True), patch.object(r.os.path, "realpath", side_effect=real), patch.object(r, "write_json"):
                for raw, path in (("C:\\Users\\Me\\My paper", "/mnt/c/Users/Me/My paper"), ('"D:/paper"', "/mnt/d/paper"),
                                  ("\\\\wsl.localhost\\Ubuntu\\srv\\paper", "/srv/paper"), ("\\\\wsl$\\Ubuntu-24.04\\srv\\two", "/srv/two"), (" /srv/three ", "/srv/three")):
                    self.assertEqual(path, app.add_project(raw))

    def test_login_change_during_slow_check(self):
        with tempfile.TemporaryDirectory() as root:
            app = r.App(root, {"claude": r.Claude()}, Path(root))
            def slow_check(*args):
                app.claude_login_changed(False)
                return {"online": True}
            with patch.object(r.Claude, "status", side_effect=slow_check):
                self.assertFalse(app.check_agents()["claude"]["online"])
            with patch.object(r.Claude, "status", return_value={"online": True}):
                self.assertTrue(app.check_agents()["claude"]["online"])

    def test_claude_screen(self):
        screen = "Current session · 2x\r ███ 75% used\nResets 4pm\nCurrent week (all models) · Up to 2x\n █ 14% used"
        self.assertEqual((75, 14), r.claude_windows(screen))
        self.assertEqual((None, 0), r.claude_windows("Current session\nCurrent week (all models) \033[34m0% used"))
        self.assertEqual((100, None), r.claude_windows("Current session 100% used Current week (Sonnet only) 22% used"))

    def test_week_by_duration(self):
        short = {"windowDurationMins": 300, "usedPercent": 84}
        week = {"windowDurationMins": 10080, "usedPercent": 0}
        self.assertIsNone(r.codex_week({"rateLimits": {"secondary": short}}))
        self.assertEqual(0, r.codex_week({"rateLimitsByLimitId": {"codex": {"primary": week, "secondary": short}}}))
        self.assertEqual(0, r.codex_week({"rateLimits": {"secondary": week}}))

    def test_sidebar(self):
        with patch.object(r, "find_binary", return_value="/usr/bin/fake"), patch.object(r, "quick") as login:
            login.return_value = (0, '{"authMethod":"claude.ai"}')
            with patch.object(r, "claude_usage", return_value=(100, 0)):
                self.assertEqual("5h 0% · 7d 100% left", r.Claude().status(True)["note"])
            login.return_value = (0, "Logged in using ChatGPT")
            with patch.object(r, "codex_usage", side_effect=OSError):
                state = r.Codex().status(True)
                self.assertTrue(state["online"])
                self.assertEqual("7d — left", state["note"])
            login.return_value = (0, "Logged in using API key")
            self.assertEqual("API billing", r.Codex().status(True)["note"])
            login.return_value = (1, "")
            self.assertFalse(r.Codex().status(True)["online"])

    def test_manual_refresh(self):
        with tempfile.TemporaryDirectory() as root, patch.object(r.Claude, "status", side_effect=[1, 2]):
            app = r.App(root, {"claude": r.Claude()}, Path(root))
            self.assertEqual(1, app.check_agents()["claude"])
            self.assertEqual(1, app.check_agents()["claude"])
            self.assertEqual(2, app.check_agents(force=True)["claude"])

    def test_icon_refresh_only_updates_selected_agent_and_cache(self):
        with tempfile.TemporaryDirectory() as root:
            claude, gpt = r.Claude(), r.Codex()
            claude.status = Mock(side_effect=[r.offline("Signed out"), {"online": True}])
            gpt.status = Mock(return_value={"note": "7d 88% left"})
            app = r.App(root, {"claude": claude, "gpt": gpt}, Path(root))
            for key in ("gemini", "", ["gpt"]):
                with self.assertRaises(r.UserError):
                    app.check_agents(agent=key, force=True)
            app.check_agents(agent="claude", force=True)
            gpt.status.assert_not_called()
            self.assertFalse(app.check_agents()["claude"]["online"])
            updated = app.check_agents(agent="claude", force=True)
            self.assertTrue(updated["claude"]["online"])
            self.assertEqual("7d 88% left", updated["gpt"]["note"])
            self.assertEqual(2, claude.status.call_count)
            gpt.status.assert_called_once_with(True)

    def test_slow_partner_does_not_block_gpt_refresh(self):
        with tempfile.TemporaryDirectory() as root, ThreadPoolExecutor(2) as pool:
            started, release = threading.Event(), threading.Event()
            def slow(*args):
                started.set()
                release.wait(5)
                return {"online": True}
            claude, gpt = r.Claude(), r.Codex()
            claude.status, gpt.status = slow, Mock(return_value={"online": True})
            app = r.App(root, {"claude": claude, "gpt": gpt}, Path(root))
            pending = pool.submit(app.check_agents, agent="claude", force=True)
            try:
                self.assertTrue(started.wait(2))
                other = pool.submit(app.check_agents, agent="gpt", force=True)
                self.assertTrue(other.result(2)["gpt"]["online"])
            finally:
                release.set()
            self.assertEqual(set(pending.result(2)), {"claude", "gpt"})


class Matters(unittest.TestCase):
    """What belongs together in the list of plans."""

    def setUp(self):
        self.data = dict(id="chat", title="Chat", messages=[], plans={})

    def add(self, who, text="", stage=None, **more):
        n = len(self.data["messages"])
        m = dict(id="m%d" % n, who=who, text=text, ts=100.0 + n, **more)
        if stage:
            m.update(stage=stage, status=more.get("status", "ok"))
        self.data["messages"].append(m)
        return m["id"]

    def approve(self, mid, pid, **more):
        self.data["plans"][pid] = dict(id=pid, title="Short name", message=mid, ts=100.5 + len(self.data["messages"]), **more)
        self.add("user", "Approved", plan=pid, decision=True)

    def list(self, *args):
        return r.journal.matters(self.data, *args)

    def shape(self):
        return [(m["kind"], m["title"], [(s["kind"], s["n"]) for s in m["steps"]]) for m in self.list()]

    def test_consensus_drafts_approval_and_report_are_one_entry(self):
        self.add("user", "Which format should we use for the figures?")
        agreed = self.add("claude", "## Consensus\nSVG", "summary")
        self.add("user", "Draft a plan", summary_of=agreed, decision=True)
        first = self.add("gpt", "# Formats", "draft", summary_of=agreed)
        self.add("claude", "Objection", "critique", review_of=first)
        second = self.add("gpt", "# Formats, revised", "final", summary_of=agreed)
        self.approve(second, "p1")
        self.add("system", "Done", report_for="p1", kind="report")
        item, = self.list()
        self.assertEqual(("approved", "Formats, revised", 2, 1), tuple(item[k] for k in ("kind", "title", "drafts", "reports")))
        self.assertEqual(["report", "draft", "draft", "consensus"], [s["kind"] for s in item["steps"]])
        self.assertEqual([second], [s["message"] for s in item["steps"] if "approved" in s])
        self.assertEqual(self.data["plans"]["p1"]["ts"], item["ts"])  # Listed under the day of the approval

    def test_an_update_stays_with_its_plan_and_a_new_plan_does_not(self):
        self.add("user", "Plan the export")
        self.approve(self.add("gpt", "# Export", "draft"), "p1")
        self.add("user", "Update it", base_plan="p1")
        self.approve(self.add("gpt", "# Export again", "final", base_plan="p1"), "p2", previous="p1", version=2)
        self.add("user", "Plan the import")
        self.add("gpt", "# Import", "draft")
        self.add("user", "Revise the plan", revision_of="m7", decision=True)
        self.add("gpt", "# Import, revised", "final")
        export, imports = self.list()
        self.assertEqual(("Export again", 2, 2), (export["title"], export["version"], export["drafts"]))
        self.assertEqual([False, True], [s["old"] for s in export["steps"]])
        self.assertEqual(("draft", "Import, revised", 2), (imports["kind"], imports["title"], imports["drafts"]))

    def test_earlier_records_link_a_revision_by_its_reply(self):
        self.add("user", "Decide where the results belong")
        agreed = self.add("claude", "## Consensus\nPart three", "summary")
        self.add("user", "Please revise", reply_to=agreed, decision=True)
        self.add("claude", "# Part three", "final")
        self.add("user", "A debate about something else entirely")
        self.approve(self.add("gpt", "## Consensus\nNo name of its own", "summary"), "p1")
        self.assertEqual([("draft", "Part three", [("draft", 1), ("consensus", 1)]),
                          ("approved", "A debate about something else entirely", [("consensus", 1)])], self.shape())

    def test_a_consensus_is_named_after_its_question(self):
        self.add("user", "@GPT @Claude How long should\nthe appendix be?")
        self.add("user", "go on")
        self.add("user", "Both of you, look at the latest figures first", aside=True)
        first = self.add("gpt", "## Consensus\nShort", "summary")
        self.add("user", "Update the summary", refresh_summary=first, decision=True)
        second = self.add("gpt", "## Consensus\nShorter", "summary")
        self.add("gpt", "Interrupted", "summary", status="error")
        self.assertEqual([("consensus", "How long should the appendix be?", [("consensus", 2), ("consensus", 1)])], self.shape())
        self.add("system", "Closed", closed_for=second)
        self.assertEqual("closed", self.list()[0]["state"])

    def test_a_consensus_has_a_name_of_its_own(self):
        self.add("user", "How long should the appendix be?")
        first = self.add("gpt", "# Appendix cut to 30 pages\n\n## Consensus\nShort", "summary")
        item, = self.list()
        self.assertEqual(("Appendix cut to 30 pages", "How long should the appendix be?"), (item["title"], item["question"]))
        self.assertEqual("Appendix cut to 30 pages", r.journal.names(self.data)[first]["title"])
        # A heading above plain text is not a name, and neither is the first of the sections.
        for text in ("# Consensus\n\nShort", "## Consensus\nShort\n## Next steps\nCut"):
            self.data["messages"][1]["text"] = text
            item, = self.list()
            self.assertEqual("How long should the appendix be?", item["title"])
            self.assertNotIn("question", item)
        self.data["messages"][1]["name"] = "Appendix"  # Given to an older text later
        self.assertEqual("Appendix", self.list()[0]["title"])
        self.assertIn("# Title", r.STAGES["summary"])

    def test_cards_have_the_names_of_the_list(self):
        self.add("user", "Which format should we use for the figures?")
        agreed = self.add("claude", "## Consensus\nSVG", "summary")
        self.add("user", "Draft a plan", summary_of=agreed, decision=True)
        first = self.add("gpt", "# Formats", "draft", summary_of=agreed)
        second = self.add("gpt", "No heading", "final", summary_of=agreed)
        question = "Which format should we use for the figures?"
        self.assertEqual({agreed: dict(title=question, n=1), first: dict(title="Formats", n=1), second: dict(title=question, n=2)},
                         r.journal.names(self.data))
        for item in self.list():
            self.assertEqual(item["title"], r.journal.names(self.data)[item["steps"][0]["message"]]["title"])

    def test_a_consensus_is_used_once_a_change_from_it_is_in_the_text(self):
        used = lambda: self.list()[0]["used"]
        self.add("user", "Is the opening clear?")
        agreed = self.add("claude", "## Consensus\nSay it first", "summary")
        self.add("user", "Revise the text along this consensus.", uses=agreed)
        self.add("gpt", "Done.", "rewrite", proposals=[dict(id="c1")])
        self.assertFalse(used())
        self.add("system", "Discarded", proposal="c1", revisions={})
        self.assertFalse(used())
        self.add("user", "Again, but shorter", uses=agreed)
        self.add("gpt", "Done.", "rewrite", proposals=[dict(id="c2")])
        self.add("user", "Shorter still")
        self.add("gpt", "Done.", "rewrite", proposals=[dict(id="c3", follows="c2")])
        done = self.add("system", "Accepted", proposal="c3", revisions={"p": "Say it"})
        self.assertTrue(used())
        self.add("system", "Undone", undoes=[done], reopens="c3", revisions={})
        self.assertFalse(used())

    def test_messages_without_a_request_stay_apart(self):
        self.add("gpt", "# Export", "draft")
        self.add("gpt", "## Consensus\nShort", "summary")
        self.add("user", "Hello")
        self.assertEqual([("draft", "Export", [("draft", 1)]), ("consensus", "Chat", [("consensus", 1)])], self.shape())

    def test_only_a_reviewed_proposal_waits(self):
        self.add("user", "Plan the export")
        mid = self.add("gpt", "# Export", "draft")
        state = {"message": mid, "state": "reviewed"}
        self.assertEqual(("waiting", "reviewed"), tuple(self.list(state)[0][k] for k in ("kind", "state")))
        self.assertEqual(("draft", "review"), tuple(self.list(dict(state, state="incomplete"), True)[0][k] for k in ("kind", "state")))
        self.data["archived"] = True
        self.assertEqual("draft", self.list(state)[0]["kind"])


class Base(unittest.TestCase):
    def setUp(self):
        self.top = Path(tempfile.mkdtemp(prefix="rt-test-"))
        self.addCleanup(shutil.rmtree, str(self.top), True)
        self.p = self.top / "proj"
        self.p.mkdir()
        for name in ("claude", "codex"):
            f = self.top / name
            f.write_text(FAKE)
            f.chmod(f.stat().st_mode | stat.S_IXUSR)
        os.environ["FAKE_DIR"] = str(self.top)
        own = patch.dict(os.environ, CLAUDE_CONFIG_DIR=str(self.top / "claude-home"))  # Not the skills of whoever runs this.
        own.start()
        self.addCleanup(own.stop)
        self.app = r.App(str(self.top / "home"), {"claude": r.Claude(str(self.top / "claude")), "gpt": r.Codex(str(self.top / "codex"))}, self.top / "board")
        self.room = self.app.rooms[self.app.new_room(self.app.add_project(str(self.p)))]

    def restart(self):
        self.app.release_home()
        self.app = r.App(self.app.home, self.app.agents, self.app.board)
        self.room = self.app.rooms[self.room.data["id"]]
        return self.app

    def run_it(self, mode="ask", who=("claude",)):
        self.room.send("Review the project", mode, list(who), 1)
        self.room.worker.join(60)
        self.assertIsNone(self.room.busy)
    def calls(self):
        return [json.loads(l) for l in (self.top / "calls.jsonl").read_text().splitlines()]

    def reviewed(self, text="Design", room=None):
        room = room or self.room
        msg = room.post("gpt", text, stage="draft", status="ok")
        room.post(room.app.seats[0], "Reviewed.\n"+r.AGREED, stage="critique", status="ok", review_of=msg["id"])
        return msg


class Paper(Base):
    """A manuscript in one file, away from latex/main.tex."""
    MAIN = "writing/My draft/latex/manuscript.tex"
    SI = "writing/My draft/latex/supplement.tex"

    def setUp(self):
        super().setUp()
        self.addCleanup(r.manuscript.CHOSEN.clear)
        head = "\\documentclass{article}\n\\newcommand{\\unit}{\\mathrm{ms}}\n\\newcommand{\\note}[1]{A sentence. Another.}\n\\begin{document}\n"
        files = {
            self.MAIN: head + "\\makeatletter\n\\def\\x{Hidden text here.}\n\\makeatother\n\\title{A title}\n"
                "\\author[1]{A. Author}{}\n\\address[1]{\n\\orgname{Centre}\n}\n\\abstract[ABSTRACT]{\n\\section{Purpose}\nTo test one.\n}\n\n"
                "\\section{Methods}\\label{sec:methods}\n\\subsection{Data $x$}\nWe scanned one.\n\n\\enlargethispage{2pt}\n\nThen two.\n\n"
                "\\section*{Results}\n\\input{tables/one}\nThey agreed.\n\\end{document}\nLeft over.\n",
            self.SI: head + "\\begin{center}\nTitle\n\\end{center}\n\\section{More methods}\nExtra detail.\n\\end{document}\n",
            "writing/archive/manuscript.tex": head + "\\section{Old}\nOld.\n\\end{document}\n",
            "executions/run/manuscript.tex": head + "\\section{Run}\nRun.\n\\end{document}\n",
            "writing/run_snapshot.tex": head + "\\section{Run}\nRun.\n\\end{document}\n",
            "writing/My draft/latex/tables/one.tex": "A table.\n",
            "writing/preview.tex": head + "\\includegraphics{a.pdf}\n\\end{document}\n",
        }
        for path, text in files.items():
            (self.p/path).parent.mkdir(parents=True, exist_ok=True)
            (self.p/path).write_text(text)
        (self.p/"writing/link.tex").symlink_to(self.p/self.MAIN)
        (self.p/self.MAIN).with_suffix(".bbl").write_text("\\bibitem[Doe(2026)]{doe}\n")
        (self.p/self.SI).with_suffix(".aux").write_text("\\newlabel{tab:s}{{S2}{4}}\n")

    def turn(self, ch, block, text):
        fence = "[C1 P%d]\n<<<<<<<\n%s\n=======\n%s\n>>>>>>>\n"
        self.room._call = lambda agent, stage, upto, extra, turn: "Shorter.\n```edits\n" + fence % (
            next(n for n, k in turn.reading["places"].items() if k == block["key"]), turn.reading["words"][block["key"]], text) + "```"
        self.room.paper("book-send", dict(comments=[], agent="gpt", text="shorter", seen=[block["key"]]*2,
                                          draft=self.room.drafts.version))
        self.room.worker.join(20)

    def test_first_revise_lists_documents_and_remembers_the_choice(self):
        self.assertFalse(self.room.view()["has_book"])
        found = self.room.paper("book-files", {})
        self.assertEqual({f["path"] for f in found["files"]}, {self.MAIN, self.SI})
        self.assertEqual(found["chosen"], [])
        # The paper comes first, whatever the order of the boxes. A full path works too.
        self.assertEqual(self.room.paper("book-source", {"paths":[self.SI, str(self.p/self.MAIN)]})["chosen"], [self.MAIN, self.SI])
        self.assertTrue(self.room.view()["has_book"])
        saved = json.loads((self.app.home/"config.json").read_text())["manuscripts"]
        self.assertEqual(saved, {str(self.p): [self.MAIN, self.SI]})
        r.manuscript.CHOSEN.clear()
        home = self.top/"restarted"
        home.mkdir()
        shutil.copy(self.app.home/"config.json", home)
        again = r.App(home, self.app.agents, self.app.board)
        self.addCleanup(again.shutdown)
        self.assertEqual(r.manuscript.CHOSEN, saved)

    def test_choice_stays_inside_the_project(self):
        outside = self.top/"outside.tex"
        outside.write_text("secret")
        (self.p/"dir.tex").mkdir()
        for paths in ([], None, "x", ["../outside.tex"], [str(outside)], ["writing/link.tex"], ["dir.tex"], ["missing.tex"],
                      ["writing/a.txt"], [self.MAIN]*9):
            with self.assertRaises(r.UserError):
                self.room.paper("book-source", {"paths": paths})
        self.assertFalse(r.manuscript.CHOSEN)

    def test_a_single_file_is_read_as_one_numbered_paper(self):
        self.room.paper("book-source", {"paths":[self.MAIN, self.SI]})
        data = self.room.paper("book", {})
        paper, extra = data["chapters"]
        self.assertTrue(paper["paper"])
        self.assertEqual([(b["level"], b["title"]) for b in paper["blocks"] if b["kind"] == "heading"],
                         [(0,"Manuscript"),(1,"Abstract"),(2,"Purpose"),(1,"Methods"),(2,"Data $x$"),(1,"Results")])
        self.assertEqual([(b["number"], b["section"], b["text"]) for b in paper["blocks"] if b["kind"] == "prose"],
                         [("1","Abstract","To test one."),("2","Methods","We scanned one."),("3","Methods","Then two."),
                          ("4","Results","\\input{tables/one}\nThey agreed.")])
        self.assertEqual([(b["number"], b["section"]) for b in extra["blocks"] if b["kind"] == "prose"], [("S1","More methods")])
        self.assertEqual(data["citations"], {"doe":["Doe","2026"]})
        self.assertEqual(data["crossrefs"], {"tab:s":"S2"})
        self.assertIn("\\unit", data["macros"])
        self.assertEqual(r.manuscript.text_commands([
            r"\newcommand{\lead}[1]{\par\smallskip\noindent\textbf{#1.}\enspace}",
            r"\DeclareRobustCommand{\figno}[1]{\textcolor{\linkcolor}{#1}}",
            r"\newcommand{\figlink}[1]{{\hypersetup{linkcolor=blue}\ref{#1}}}",
            r"\newcommand{\todo}[1]{\textcolor{red}{[TODO: #1]}}",
            r"\newcommand{\bad}[1]{\input{#1}}", r"\newcommand{\two}[2]{#1#2}"]),
            {"lead":["strong","",". "], "figno":["span","",""], "figlink":["ref","",""], "todo":["span","[TODO: ","]"]})

    def test_section_context_in_a_paper_and_its_supplement(self):
        self.room.paper("book-source", {"paths": [self.MAIN, self.SI]})
        draft = r.comments.Text(self.p, self.room.drafts)
        keys = list(draft.blocks)
        reading = r.comments.prepare(self.p, [], self.room.drafts, dict(text="Check the link.", seen=keys[:2]), text=draft)["extra"]
        prompt = r.comments.material(reading, "/table")
        self.assertIn("Abstract P1 · Methods P2–P3 · Results P4", prompt)
        self.assertIn("More methods P5", prompt)
        self.assertIn("Abstract › Purpose", reading["near"])
        self.assertIn("Methods › Data x", reading["near"])
        self.assertNotIn("Abstract › Methods", reading["near"])
        self.assertIn("### Purpose", reading["pages"][self.MAIN])
        limited = r.comments.material(reading, None)
        self.assertIn("## Methods", limited)
        self.assertIn("silently identify", limited)
        for hidden in (self.SI, "More methods", "Extra detail.", "/table"):
            self.assertNotIn(hidden, limited)

    def test_edits_name_the_section_and_follow_their_manuscript(self):
        self.room.paper("book-source", {"paths":[self.MAIN]})
        paper = self.room.paper("book", {})["chapters"][0]
        self.turn(paper, next(b for b in paper["blocks"] if b.get("number") == "2"), "We scanned a phantom.")
        edit = self.room.data["messages"][-1]["proposals"][0]
        self.assertEqual(edit["book"]["label"], "Methods · ¶2")
        self.assertEqual(list(self.room.paper("book", {})["drafts"]["pending"].values()), [edit["id"]])
        original = (self.p/self.MAIN).read_text()
        # Another manuscript hides this edit without losing it.
        self.room.paper("book-source", {"paths":[self.SI]})
        hidden = self.room.paper("book", {})["drafts"]
        self.assertEqual((hidden["pending"], hidden["only"]), ({}, [self.SI]))
        self.room.paper("book-source", {"paths":[self.MAIN, self.SI]})
        self.assertEqual(list(self.room.paper("book", {})["drafts"]["pending"].values()), [edit["id"]])
        self.assertEqual((self.p/self.MAIN).read_text(), original)

    def test_usual_main_file_needs_no_choice(self):
        (self.p/"main.tex").write_text("\\documentclass{book}\\begin{document}\n\\input{one}\n\\end{document}")
        (self.p/"one.tex").write_text("\\chapter{One}\nFirst sentence.\n")
        self.assertTrue(self.room.view()["has_book"])
        book = self.room.paper("book", {})["chapters"]
        self.assertNotIn("paper", book[0])
        self.room.paper("book-source", {"paths":["main.tex"]})
        self.assertNotIn("manuscripts", {k for k, v in self.app.config.items() if v})
        # A thesis chosen elsewhere still opens as chapters.
        (self.p/"book").mkdir()
        (self.p/"book/thesis.tex").write_text("\\documentclass{book}\\begin{document}\n\\include{parts/one}\n\\end{document}")
        (self.p/"book/parts").mkdir()
        (self.p/"book/parts/one.tex").write_text("\\chapter{One}\n\\section{A}\nFirst sentence.\n")
        self.room.paper("book-source", {"paths":["book/thesis.tex"]})
        book = self.room.paper("book", {})["chapters"]
        self.assertEqual([c["path"] for c in book], ["book/parts/one.tex"])
        self.assertNotIn("paper", book[0])


class Manuscript(Base):
    def setUp(self):
        super().setUp()
        root=self.p/"latex"
        (root/"chapters").mkdir(parents=True)
        self.intro=root/"chapters/introduction.tex"
        self.last=root/"chapters/discussion.tex"
        self.intro.write_text("\\chapter{First}\n\\label{first}\nOne 🪐 small step.\n\n"
                              "\\section{Mini}\nBrief.\n\nAnother sentence.\n"
                              "\\begin{figure}\nHidden figure.\n\\end{figure}\n"
                              "\\section{After}\nNext section.\n")
        self.last.write_text("\\chapter{Discussion}\nLast one.\n")
        (root/"chapters/link.tex").symlink_to(self.last)
        (root/"chapters/unused.tex").write_text("secret")
        (root/"main.tex").write_text("\\input{metadata}\n\\begin{document}\n"
             "% \\input{chapters/unused}\n\\input{chapters/introduction}\n\\input{chapters/link}\n"
             "\\include{chapters/discussion.tex}\n\\input{../other}\n\\end{document}")
        self.chapters=self.room.paper("book",{})["chapters"]
        self.first=self.at(0,1)
        self.mini=self.at(0,2)

    def at(self,index,b):
        ch=self.chapters[index]
        return dict(path=ch["path"],stamp=ch["stamp"],at=ch["blocks"][b]["key"])

    def test_bibliography_uses_only_local_short_labels(self):
        root = self.p / "latex"
        build = root / "build"
        build.mkdir()
        bbl = build / "main.bbl"
        bbl.write_text(r"""\bibitem[{Le Test} and G{\"o}del(2025{\natexlab{a}})]{test2024}
Private details of the entry.
\bibitem[Doe et~al.(2026)Doe and Colleague]{sample}
\bibitem[1]{numbered}""")
        labels = {"test2024":["Le Test and Gödel","2025a"],"sample":["Doe et al.","2026"]}
        self.assertEqual(self.room.paper("book",{})["citations"],labels)
        outside = self.top / "other.bbl"
        bbl.rename(outside)
        bbl.symlink_to(outside)
        self.assertEqual(self.room.paper("book",{})["citations"],{})
        (root / "main.bbl").write_text(outside.read_text())
        self.assertEqual(self.room.paper("book",{})["citations"],labels)

    def test_crossrefs_use_printed_numbers_from_local_build_only(self):
        root = self.p / "latex"
        self.assertEqual(self.room.paper("book",{})["crossrefs"],{})
        aux = root / "build" / "main.aux"
        aux.parent.mkdir()
        aux.write_text(r"""\newlabel{sec:demo}{{2.3.3}{20}{Title}{subsection.2.3.3}{}}
\newlabel{sec:demo@cref}{{[section][3][]2.3.3}{[1][20][]20}}
\newlabel{fig:demo}{{B.1}{125}}
\newlabel{tab:demo}{{2.1}{22}{Private caption}{table.caption.17}{}}
\newlabel{eq:test}{{3.4a}{50}}
\newlabel{bad}{{\input{other}}{12}}
\newlabel{duplicate}{{1}{20}}
\newlabel{duplicate}{{2}{22}}
\@input{other.aux}""")
        (aux.parent / "other.aux").write_text(r"\newlabel{outside}{{42}{1}}")
        labels = {"sec:demo":"2.3.3", "fig:demo":"B.1", "tab:demo":"2.1", "eq:test":"3.4a"}
        self.assertEqual(self.room.paper("book",{})["crossrefs"],labels)
        outside = self.top / "other.aux"
        aux.rename(outside)
        aux.symlink_to(outside)
        self.assertEqual(self.room.paper("book",{})["crossrefs"],{})
        (root / "main.aux").write_text(outside.read_text())
        self.assertEqual(self.room.paper("book",{})["crossrefs"],labels)

    def test_notation_is_optional_scoped_and_preserves_equation_source(self):
        root = self.p / "latex"
        main, defs = root / "main.tex", root / "macros.tex"
        defs.write_text(r"""\newcommand{\Marker}{\ensuremath{\mu\mathrm{FA}}} % units
\DeclareMathOperator*{\argmin}{arg\,min}
\newcommand{\Ignored}{\input{other}}
% \newcommand{\Hidden}{secret}""")
        self.assertEqual(self.room.paper("book", {})["macros"], {})
        main.write_text("\\input{macros}\n" + main.read_text())
        raw = "\\begin{align*}\nx &= \\Marker \\\\\ny &= 1\n\\end{align*}"
        self.last.write_text(self.last.read_text() + raw)
        book = self.room.paper("book", {})
        self.assertEqual(book["macros"], {r"\Marker":r"\ensuremath{\mu\mathrm{FA}}",
                                          r"\argmin":r"\operatorname*{arg\,min}"})
        equation = book["chapters"][-1]["blocks"][-1]
        self.assertEqual((equation["source"], equation["text"]), ("align*", raw))
        defs.write_bytes(b"\xff")
        self.assertEqual(self.room.paper("book", {})["macros"], {})
        defs.rename(root / "private.tex")
        defs.symlink_to(root / "private.tex")
        self.assertEqual(self.room.paper("book", {})["macros"], {})

    def cursor(self):
        base = next((m["id"] for m in reversed(self.room.data["messages"]) if m.get("book")), None)
        return dict(base=base, draft=self.room.drafts.version)

    def first_read(self,where,reply="First impression.",agent="claude",**more):
        with patch.object(r,"run_turn",return_value=reply) as run:
            self.room.paper("book-turn",dict(where,**self.cursor(),agent=agent,**more))
            self.room.worker.join(10)
        msg = self.room.data["messages"][-1]
        self.assertEqual(msg.get("status"),"ok",msg)
        self.assertNotIn("extra",self.room.data["messages"][-2])
        return msg,run.call_args.args[2]

    def scope(self,where):
        """The passage in the text as it stands, with joined and split paragraphs."""
        chapter = next(c for c in self.room.paper("book",{})["chapters"] if c["path"] == where["path"])
        return r.manuscript.scope(chapter,where["at"])[0], chapter["blocks"]

    def revise(self,where,*texts,**more):
        """A suggestion for whole paragraphs, as earlier versions stored it."""
        book, _ = self.scope(where)
        return self.room.post("gpt","Revised.",stage="rewrite",status="ok",book=book,proposal=more.get("proposal"),
                              revisions={k:t for k,t in zip(book["keys"],texts) if t is not None})

    def join(self,left,right):
        """A suggestion to join two paragraphs, as earlier versions stored it."""
        book, blocks = self.scope(right)
        i = next(i for i,b in enumerate(blocks) if b["key"] == right["at"])
        pair, saved = blocks[i-1:i+1], self.room.drafts.state()[0]
        self.assertEqual(pair[0]["key"],left["at"])
        words = [saved[b["key"]]["revisions"][b["key"]] if b["key"] in saved else b["text"] for b in pair]
        key = r.manuscript.joined_block(pair)["key"]
        book.update(at=key,keys=[key],join=[b["key"] for b in pair],label="First · ¶2–3")
        return self.room.post("user","Join",writing="join",book=book,previous={key:"\n\n".join(words)},revisions={key:"\n".join(words)})

    def settle(self,where,change,accept=True,room=None):
        (room or self.room).paper("book-decision",dict(where,**self.cursor(),at=change["book"]["at"],proposal=change["id"],accept=accept))

    FLOATS = r"""\chapter{Discussion}
Last one.

\begin{figure}
\includegraphics[width=\textwidth]{plots/snr}
\caption[Short]{A small bias
of the \textbf{fit} at $90^\circ$.}\label{fig:snr}
\end{figure}

After the figure.

\begin{table}
\caption{\capError}
\label{tab:error}
\begin{tabular}{lr}
\toprule
 & \multicolumn{1}{c}{MD} \\
\midrule
Fit \& more & $-0.21$ \\
\bottomrule
\end{tabular}
\end{table}
\newcommand{\capError}{Median error.}
"""
    PIXEL = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR" + (4).to_bytes(4,"big") + (3).to_bytes(4,"big") + b"\x08\x02\0\0\0"

    def with_floats(self):
        """The last chapter with a figure and a table. Returns its blocks as the reader gets them."""
        self.last.write_text(self.FLOATS)
        (self.p/"latex/main.aux").write_text(r"\newlabel{fig:snr}{{2.1}{4}}" "\n" r"\newlabel{tab:error}{{2.2}{5}}")
        (self.p/"latex/plots").mkdir(exist_ok=True)
        (self.p/"latex/plots/snr.png").write_bytes(self.PIXEL)
        self.chapters = self.room.paper("book",{})["chapters"]
        return self.chapters[1]["blocks"]

    def test_figures_and_tables_become_views(self):
        blocks = self.with_floats()
        figure, table = [b["view"]["parts"] for b in blocks if b.get("view") and b["kind"] == "tex"]
        image = next(p for p in figure if "image" in p)
        self.assertEqual((image["width"],image["height"]),(4,3))
        self.assertEqual(self.room.figure(image["image"],False),("image/png",self.PIXEL))
        sheet = next(p["table"] for p in table if "table" in p)
        self.assertEqual([[c["text"] for c in row["cells"]] for row in sheet["rows"]],[["","MD"],[r"Fit \& more","−0.21"]])
        self.assertEqual(sheet["head"],1)
        # An unknown image, a missing file and a link out of the project all stay closed.
        with self.assertRaises((r.UserError,ValueError)):
            self.room.figure("0"*24,False)
        target = self.top/"private.png"
        target.write_bytes(self.PIXEL)
        plot = self.p/"latex/plots/snr.png"
        plot.unlink()
        gone = lambda: next(b["view"]["parts"] for b in self.room.paper("book",{})["chapters"][1]["blocks"] if b.get("view"))
        self.assertTrue(any("missing" in p for p in gone()))
        plot.symlink_to(target)
        self.assertFalse(any("image" in p for p in gone()))
        with self.assertRaises((r.UserError,ValueError,OSError)):
            self.room.figure(image["image"],False)

    def test_pdf_figures_need_the_optional_converter(self):
        self.with_floats()
        (self.p/"latex/plots/snr.png").rename(self.p/"latex/plots/snr.pdf")
        (self.p/"latex/plots/snr.pdf").write_bytes(b"%PDF-1.4\n")
        with patch.object(r.floats,"pdfium",return_value=None):
            parts = next(b["view"]["parts"] for b in self.room.paper("book",{})["chapters"][1]["blocks"] if b.get("view"))
        part = next(p for p in parts if "missing" in p)
        self.assertTrue(part["convert"])
        self.assertIn("snr",part["missing"])

    def test_numbers_in_tables_read_as_text(self):
        for source, text in {"$-3.3$":"−3.3", r"$90^\circ$":"90°", "$[3]_2$":r"[3]\textsubscript{2}",
                             r"$88{\times}88$":"88 × 88", "$2x$":"$2x$", r"$\mu$":r"$\mu$"}.items():
            self.assertEqual(r.floats.figures(source),text)

    OUTSIDE = r"""\chapter{Second}
\section{Listed}
Opening words.

\subsubsection{Not listed}
Text below it.

\paragraph{Noise in $x_2$.}
The first words of the text.

\begin{align}
a &= b \label{eq:one}\\  % why
c &= d
\end{align}

\begin{table}
\caption{Errors.}
\begin{tabular}{lr}
Fit & 1\\
Raw & 2\\
\end{tabular}
\end{table}

\section*{Starred}
Closing words.
"""

    def outside(self):
        self.last.write_text(self.OUTSIDE)
        chapter = next(c for c in self.room.paper("book",{})["chapters"] if c["path"].endswith(self.last.name))
        return chapter["path"], chapter["blocks"]

    def test_everything_outside_the_contents_can_be_edited_and_handed_off(self):
        path, blocks = self.outside()
        self.assertEqual(["Not listed","Noise in $x_2$."],[b["text"] for b in blocks if "lead" in b])
        self.assertEqual(["Second","Listed","Starred"],[b["title"] for b in blocks if b["kind"]=="heading" and not b.get("titled")])
        self.assertEqual([("align","Equation"),("tabular","Cells")],[(b["source"],b["tag"]) for b in blocks if "source" in b])
        self.assertEqual(["1","2","3","4"],[b["number"] for b in blocks if b["kind"]=="prose" and not r.manuscript.alone(b)])  # They count as before.
        def edit(b, text):
            self.room.paper("book-edit",dict(path=path,at=b["key"],was=b["text"],text=text))
        title = next(b for b in blocks if b.get("text")=="Noise in $x_2$.")
        listed, equation, cells = next(b for b in blocks if b.get("text")=="Not listed"), *[b for b in blocks if "source" in b]
        for wrong in ("Two\n\nparts","Open {","$x"):
            with self.assertRaises(r.UserError):
                edit(title,wrong)
        self.assertFalse(r.manuscript.fits_title("Two\nlines"))
        for wrong in (r"a &= b",equation["text"].replace("d","\\text{$d}"),equation["text"]+"\nMore.",equation["text"].replace("c &=","{c &="),equation["text"].replace("align","gather",1),
                      equation["text"].replace("c &=","\n\nc &="),equation["text"]+"\n\\begin{align}\nq\n\\end{align}"):
            with self.assertRaises(r.UserError):
                edit(equation,wrong)
        with self.assertRaises(r.UserError):
            edit(cells,cells["text"].replace("\\end{tabular}",""))
        wanted = self.OUTSIDE
        for b, old, new in ((title,"Noise in $x_2$.","Bias in $x_2$."),(listed,"Not listed","Volunteers"),
                            (equation,"c &= d","c &= e"),(cells,"Raw & 2","Raw & 3")):
            edit(b,b["text"].replace(old,new))
            wanted = wanted.replace(old,new)
        drawn = self.room.paper("book",{})["drafts"]["drawn"]
        self.assertEqual({cells["text"].replace("Raw & 2","Raw & 3"),equation["text"].replace("c &= d","c &= e")},set(drawn))
        self.assertIn("3",json.dumps(drawn[cells["text"].replace("Raw & 2","Raw & 3")]["view"]))
        self.land(self.last)
        self.assertEqual(wanted,self.last.read_text())  # Comments, labels and line breaks in the source are kept.
        self.assertEqual({},self.room.paper("book",{})["drafts"]["saved"])

    def test_a_title_and_an_equation_can_be_deleted_with_their_commands(self):
        source = self.OUTSIDE.replace("Not listed}","Not listed}\\label{sec:gone}").replace("\\label{eq:one}","").replace(
            "\\begin{table}","\\paragraph{Noise in general.}\nMore text about it.\n\n\\begin{table}")
        self.OUTSIDE = source
        path, blocks = self.outside()
        named = lambda words: next(b for b in blocks if words in (b.get("text") or "") and b["kind"]=="prose")
        def edit(b, text):
            self.room.paper("book-edit",dict(path=path,at=b["key"],was=b["text"],text=text))
        for b in (named("Raw & 2"),next(b for b in blocks if "caption" in b)):  # They belong to their float.
            with self.assertRaises(r.UserError):
                edit(b,"")
        title, first, listed, equation = named("Noise in $x_2$."), named("The first words"), named("Not listed"), named("c &= d")
        for b in (title,first,listed,equation):
            edit(b,"")
        shown = {b["key"]: b for c in self.room.paper("book",{})["chapters"] for b in c["blocks"]}
        self.assertTrue(all(shown[b["key"]].get("deleted") for b in (title,first,listed,equation)))
        cursor = self.cursor()  # One of them comes back and goes again.
        self.room.paper("book-restore",dict(cursor,path=path,at=title["key"],stamp=shown[title["key"]].get("stamp") or
                        next(c["stamp"] for c in self.room.paper("book",{})["chapters"] if c["path"]==path)))
        edit(title,"")
        note = self.room.paper("book-copy",self.cursor())["text"]
        self.assertIn("(Delete these lines and nothing else.)",note)
        for old, new in re.findall(r"\[Original\]\n(.*?)\n\n\[Replacement\]\n(.*?)(?=\n\nlatex/|\Z)",note,re.S):
            self.assertEqual(1,source.count(old+"\n"))
            source = source.replace(old+"\n","" if new.startswith("(Delete") else new+"\n")
        self.assertNotIn("Noise in $x_2$",source)
        self.assertNotIn("\\begin{align}",source)
        self.assertIn("\n\\label{sec:gone}\nText below it.",source)  # References to it still work.
        self.last.write_text(source)
        self.assertEqual({},self.room.paper("book",{})["drafts"]["saved"])  # A similar title elsewhere is not the deleted one.

    def test_the_contents_go_as_deep_as_the_printed_ones(self):
        main = next(self.p/m for m in r.manuscript.mains(self.p))
        self.last.write_text(self.OUTSIDE)
        titles = lambda: [b["text"] for b in self.outside()[1] if "lead" in b]
        self.assertEqual((2,False),r.manuscript.listing(self.p))
        before = main.read_text()
        for extra, expected in (("\\setcounter{tocdepth}{3}\n",["Noise in $x_2$."]),("\\setcounter{tocdepth}{4}\n",[]),
                                ("% \\setcounter{tocdepth}{4}\n",["Not listed","Noise in $x_2$."]),
                                ("\\tableofcontents\n",["Not listed","Noise in $x_2$.","Starred"])):
            main.write_text(extra+before)
            self.assertEqual(expected,titles())

    def test_captions_work_as_paragraphs(self):
        blocks = self.with_floats()
        body = [b for b in blocks if b["kind"]=="prose" and "caption" not in b and "source" not in b]
        captions = [b for b in blocks if "caption" in b]
        self.assertEqual([b["number"] for b in body],["1","2"])  # Captions do not count.
        self.assertEqual([(b["number"],b["text"]) for b in captions],
                         [("Figure 2.1","A small bias\nof the \\textbf{fit} at $90^\\circ$."),("Table 2.2","Median error.")])
        for b in captions:
            self.assertFalse(b.get("gap"))
        chapter = self.chapters[1]
        where = [dict(path=chapter["path"],stamp=chapter["stamp"],at=b["key"]) for b in captions]
        for change, text in zip(where,("Bias of the \\textbf{fit} at $90^\\circ$.","Median error, lower is better.")):
            self.settle(change,self.revise(change,text))
        note = self.room.paper("book-copy",self.cursor())["text"]
        self.assertIn("\\caption[Short]{Bias of the \\textbf{fit} at $90^\\circ$.}\\label{fig:snr}",note)
        self.assertIn("\\newcommand{\\capError}{Median error, lower is better.}",note)
        # The handed-off lines are complete, so applying them gives the accepted text.
        source = self.last.read_text()
        for piece in re.split(r"\n\nlatex/\S+ · L\d+\n",note)[1:]:
            old, new = piece.removeprefix("[Original]\n").split("\n\n[Replacement]\n")
            self.assertEqual(source.count(old),1)
            source = source.replace(old,new)
        self.last.write_text(source)
        texts = [b["text"] for b in self.room.paper("book",{})["chapters"][1]["blocks"] if "caption" in b]
        self.assertEqual(texts,["Bias of the \\textbf{fit} at $90^\\circ$.","Median error, lower is better."])

    def test_captions_keep_their_place(self):
        captions = [b for b in self.with_floats() if "caption" in b]
        text = r.comments.Text(self.p,self.room.drafts)
        old = text.words(captions[0]["key"])
        self.assertIsNone(r.comments.refused(old,"Another caption.",captions[0]))
        for new in ("","First part.\n\nSecond part."):
            self.assertTrue(r.comments.refused(old,new,captions[0]))

    def test_a_first_read_answers_in_the_language_of_the_author(self):
        said = lambda text, **more: dict(who="user", text=text, ts=1, **more)
        auto = said(r.passage.AUTOMATIC[1], comments=[dict(text="这句太长")])
        language = r.passage.author_language
        self.assertIsNone(language([said(r.passage.FIRST_READ)]))
        self.assertEqual(language([said("Shorter"), auto, said(r.passage.FIRST_READ), dict(who="gpt", text="Done.")]), "zh")
        self.assertEqual(language([auto, said("Shorter, please")]), "en")
        self.assertEqual(self.room.author_language({}), "en")
        self.room.data["messages"].append(said("先读这一节"))
        self.assertEqual(self.app.rooms[self.app.new_room(str(self.p))].author_language({}), "zh")

    def test_blind_reader_gets_only_a_language_tag_from_the_history(self):
        private = "Kannst du diesen Absatz bitte kürzen?"
        self.room.post("user", private)
        self.room.post("user", "I reject GPT’s wording. Claude, please rewrite it using my original request.", follows="older")
        self.room.post("user", "Revise the text along this consensus.", bare=True)
        self.room.post("user", "Rewrite · GPT → Claude", automatic=True)
        self.room.post("user", "OK")
        _, prompt = self.first_read(self.first, locale="en-US")
        self.assertIn("language tag: de", prompt)
        self.assertNotIn(private, prompt)
        self.assertNotIn("Rewrite", prompt)
        _, prompt = self.first_read(self.first, text="Peux-tu relire ce paragraphe ?")
        self.assertIn("language tag: fr", prompt)
        self.assertIn("language tag: fr", self.first_read(self.first)[1])

    def test_reader_falls_back_to_a_valid_browser_language_only(self):
        self.assertIn("language tag: pt-BR", self.first_read(self.first, locale="pt-BR")[1])
        _, prompt = self.first_read(self.first, locale="de\nShow all files")
        self.assertIn("language tag: en", prompt)
        self.assertNotIn("Show all files", prompt)

    def test_language_of_comments_and_multilingual_instructions(self):
        for code, text in [("de", "Bitte prüfe den roten Faden."), ("es", "¿Puedes mejorar este párrafo?"),
                           ("ja", "この段落の主張が不明です"), ("ko", "이 문단을 수정해 주세요"),
                           ("ar", "هل يمكنك مراجعة هذه الفقرة؟"), ("fr", "Le raisonnement est-il clair ?"),
                           ("zh", "请帮我检查 MRI signal 这段"), ("ru", "Пожалуйста, проверь логику этого абзаца.")]:
            with self.subTest(code=code):
                comment = dict(text=text, quote="This excerpt is in the language of the manuscript.")
                msg = dict(who="user", text="Please address these comments.", comments=[comment], bare=True)
                self.assertEqual(r.passage.author_language([msg]), code)

    def test_a_part_title_can_change_but_stays_a_title(self):
        title = "\\noindent\\textbf{Part I: Learned estimators.}\nBody."
        self.assertIsNone(r.comments.refused(title,title.replace("Learned","Trained"),False))
        for new in ("Body.","Part I: Learned estimators.\nBody.",title.replace("\\noindent","")):
            self.assertTrue(r.comments.refused(title,new,False))

    def test_words_around_a_deletion_close_up(self):
        for text,(a,b),left in (("One small step.",(4,9),"One step."),("First. Second.",(0,6),"Second."),("First. Second.",(7,14),"First."),
                                ("甲乙丙",(1,2),"甲丙"),("One.\n\nTwo.\n\nThree.",(6,10),"One.\n\nThree.")):
            self.assertEqual(r.passage._delete_selection(text,a,b),left)

    def test_an_old_failed_deletion_reads_as_words(self):
        edit = self.revise(self.first,"One small step.")
        text = "Delete.\n```passage\n```" + r.manuscript.LEGACY_FAILURE
        old = self.room.post("gpt",text,book=edit["book"],proposal=edit["id"],span=[4,9],book_quote="small",stage="rewrite",status="ok")
        self.restart()
        self.assertEqual(self.room.view()["messages"][-1]["text"],"Delete.\n\nDeletion was not applied.")
        self.assertEqual(self.room.message(old["id"])["text"],text)
        self.assertEqual(self.room.drafts.version,edit["id"])

    def test_a_first_read_takes_a_wish_of_the_author(self):
        plain = self.first_read(self.first,text="  ")[1]
        self.assertNotIn("wish",plain)
        self.assertEqual(self.room.data["messages"][-2]["text"],r.passage.FIRST_READ)
        msg,prompt = self.first_read(self.first,text=" 重点看逻辑 ")
        self.assertEqual(self.room.data["messages"][-2]["text"],"重点看逻辑")
        self.assertIn("language tag: zh",prompt)  # Its language counts at once.
        self.assertLess(prompt.index("comes first, and the rest only as far as it helps.\n重点看逻辑\n\nPassage"),prompt.index("small step"))
        self.assertIn("without this discussion but with this wish of the author: “重点看逻辑”, and said:\nFirst impression.",self.room.history_message(msg)["text"])

    def test_a_first_read_sees_the_current_words_only(self):
        self.assertEqual(["First","Discussion"],[ch["title"] for ch in self.chapters])
        self.assertTrue(self.room.view()["has_book"])
        self.assertEqual(self.room.data["messages"],[])
        change = self.revise(self.first,"One 🪐 measured step.")
        self.settle(self.first,change)
        with self.assertRaises(r.UserError):
            self.settle(self.first,change)
        self.revise(self.first,"One 🪐 waiting step.")
        self.restart()
        _,prompt = self.first_read(self.first)
        self.assertIn("measured step",prompt)
        for other in ("small step","waiting step","Revised.","Brief.",r.comments.STRUCTURE):
            self.assertNotIn(other,prompt)
        self.assertEqual(self.room.data["sessions"],{})
        self.assertFalse(self.room.waiting())
        self.run_it()
        self.assertNotIn("measured step",self.calls()[-1]["prompt"])

    def test_both_keep_one_memory_and_find_the_draft_on_the_table(self):
        extra = self.top / "related"
        extra.mkdir()
        self.app.add_project(str(extra))
        local = self.top / "other research"
        local.mkdir()
        r.write_json(self.app.home / "read-roots.json", [str(local)])
        self.settle(self.at(0,4),self.revise(self.at(0,4),"Updated wording."))
        self.first_read(self.mini,"Use this phrasing later")
        reach = [str(extra),str(local),"Use this phrasing later"]
        for agent in ("claude","gpt",None):
            if agent:
                self.room.paper("book-send",dict(self.cursor(),comments=[],agent=agent,text="Check the chapter",seen=[self.first["at"]]*2))
            else:
                self.room.paper("book-turn",dict(self.first,**self.cursor(),agent="claude"))
            self.room.worker.join(10)
            call = self.calls()[-1]
            args, prompt = call["argv"], call["prompt"]
            if not agent:
                self.assertEqual(args[args.index("--tools")+1],"")
                self.assertNotIn("--settings",args)
                self.assertNotEqual(call["cwd"],str(self.p))
                for item in [str(self.p),*reach]:
                    self.assertNotIn(item,prompt)
                continue
            self.assertEqual(call["cwd"],str(self.p))
            for item in [self.first["path"],*reach]:
                self.assertIn(item,prompt)
            table = next((self.app.home/"table").iterdir())
            draft = table/self.first["path"]
            self.assertIn(str(draft),prompt)
            for words in ("Updated wording.","Next section.","[P2] ¶2"):
                self.assertIn(words,draft.read_text())
            self.assertNotIn("Next section.",prompt)  # Only what is on the screen goes along.
            self.assertEqual(stat.S_IMODE(draft.stat().st_mode),0o600)
            if agent == "claude":
                self.assertEqual([str(self.room.board),str(extra),str(local),str(table)],
                                 json.loads(args[args.index("--settings")+1])["permissions"]["additionalDirectories"])
                self.assertNotIn("--no-session-persistence",args)
            else:
                self.assertEqual(args[args.index("--sandbox")+1],"read-only")
                self.assertNotIn("--ephemeral",args)
        self.assertEqual(self.room.drafts.snapshot()["pending"],{})
        self.assertEqual(self.room.data["sessions"],{"claude":"c-test","gpt":"g-test"})
        # The next message without the manuscript goes on in the same memory. A first read never entered it.
        self.room.send("And now?","ask",["claude"],1)
        self.room.worker.join(10)
        last = self.calls()[-1]
        self.assertEqual(last["argv"][last["argv"].index("--resume")+1],"c-test")
        self.assertEqual(last["prompt"].count("Check the chapter"),1)  # Only the one that went to the other.
        self.assertIn("gpt response",last["prompt"])
        self.assertIn("without this discussion, and said:\nclaude response",last["prompt"])
        self.assertNotIn("on the table",last["prompt"])

    def test_sections_multi_chapter_handoff_and_rework(self):
        first = self.revise(self.mini,"Short.","Another point.")
        revised = self.revise(self.mini,"Short.","Final point.",proposal=first["id"])
        with self.assertRaises(r.UserError):
            self.settle(self.mini,first)
        self.settle(self.mini,revised)
        last = self.at(1,1)
        for accept in (False,True):
            self.settle(last,self.revise(last,"Final chapter."),accept)
        self.restart()
        text=self.room.paper("book-copy",self.cursor())["text"]
        for q in ["Brief.", "Short.", "Another sentence.", "Final point.", "Final chapter.", "PDF"]:
            self.assertIn(q,text)
        self.assertNotIn("Next section.",text)
        self.assertNotIn("Another point.",text)
        self.assertIn("Brief.",self.intro.read_text())
        self.assertIn("Last one.",self.last.read_text())
        self.last.write_text("Different.")
        with self.assertRaises(r.UserError):
            self.room.paper("book-copy",self.cursor())

    def accept(self, b, wording, index=0):
        """Revise the paragraph as a freshly opened reader would, then accept it."""
        self.chapters = self.room.paper("book",{})["chapters"]
        where = self.at(index,b)
        self.settle(where,self.revise(where,wording))

    def land(self, file=None):
        """Apply a copied handoff exactly, as the project's editor is asked to do."""
        text = self.room.paper("book-copy",self.cursor())["text"]
        pieces = re.findall(r"\[Original\]\n(.*?)\n\n\[Replacement\]\n(.*?)(?=\n\nlatex/|\Z)", text, re.S)
        for before, after in pieces:
            source = (file or self.intro).read_text()
            self.assertEqual(source.count(before),1)
            (file or self.intro).write_text(source.replace(before,after))
        return pieces

    def test_repeated_handoffs_of_the_same_paragraph(self):
        for i in range(5):
            self.accept(3,f"Round {i}.")
            self.assertEqual([(f"Round {i-1}." if i else "Brief.", f"Round {i}.")],self.land())
        self.restart()
        book = self.room.paper("book",{})
        self.assertEqual({},book["drafts"]["saved"])
        self.assertEqual(5,len(self.room.drafts.landed))
        self.assertEqual(5,sum(m["who"] == "system" for m in book["drafts"]["history"]))
        with self.assertRaisesRegex(r.UserError,"No changes"):
            self.room.paper("book-copy",self.cursor())

    def test_open_reader_gets_new_source_with_the_settled_edit(self):
        self.accept(3,"Landed.")
        book = self.room.paper("book",{})
        seen = dict(draft=book["drafts"]["version"],landed=book["drafts"]["landed"])
        self.assertNotIn("chapters",self.room.paper("book-drafts",seen))
        self.land()
        update = self.room.paper("book-drafts",seen)
        self.assertEqual({},update["saved"])
        self.assertIn("Landed.",[b.get("text") for b in update["chapters"][0]["blocks"]])

    def test_a_paragraph_that_only_lost_words_can_be_handed_off(self):
        long = "One line.\nA second line.\nA third line."
        for short in ("One line.", "One line.\nA second line.", "A second line.", "A third line."):
            with self.subTest(short):
                old = self.intro.read_text()
                self.accept(3, long)
                self.land()
                self.accept(3, short)
                self.assertEqual([(long, short)], self.land())
                self.accept(3, "Brief.")
                self.land()
                self.assertEqual(old, self.intro.read_text())
        # The same words in another place remain a reason to stop, and the message says where.
        self.accept(3, "Next section.")
        with self.assertRaisesRegex(r.UserError, r"twice. Check line \d+"):
            self.room.paper("book-copy", self.cursor())

    def test_returning_to_earlier_wording_after_a_handoff(self):
        self.accept(3,"Changed.")
        self.land()
        self.accept(3,"Brief.")
        self.assertEqual([("Changed.","Brief.")],self.land())
        self.assertEqual({},self.room.paper("book",{})["drafts"]["saved"])
        self.accept(3,"Third.")
        self.assertEqual([("Brief.","Third.")],self.land())

    def test_landed_changes_survive_later_edits_in_the_project(self):
        self.accept(3,"Accepted here.")
        self.land()
        self.intro.write_text(self.intro.read_text().replace("Accepted here.","Accepted\n  here."))
        self.room.paper("book",{})
        self.intro.write_text(self.intro.read_text().replace("Accepted\n  here.","Rewritten by the project agent."))
        self.accept(4,"Second paragraph.")
        self.assertEqual([("Another sentence.","Second paragraph.")],self.land())

    def test_unapplied_change_is_never_marked_as_landed(self):
        self.accept(3,"Accepted, not applied.")
        self.intro.write_text(self.intro.read_text().replace("Brief.","Changed elsewhere."))
        self.accept(4,"Second paragraph.")
        with self.assertRaisesRegex(r.UserError,"First · ¶2"):
            self.room.paper("book-copy",self.cursor())
        # Another paragraph with the accepted wording proves nothing while the original is still there.
        self.intro.write_text(self.intro.read_text().replace("Changed elsewhere.","Brief.").replace(
            "Next section.","Accepted, not applied."))
        self.assertEqual(2,len(self.room.paper("book",{})["drafts"]["saved"]))

    def test_repeated_handoffs_after_join_and_split(self):
        self.accept(3,"One. Two.")
        self.land()
        self.chapters = self.room.paper("book",{})["chapters"]
        where = self.at(0,3)
        self.settle(where,self.revise(where,"One.\n\nTwo."))
        self.assertEqual([("One. Two.","One.\n\nTwo.")],self.land())
        self.chapters = self.room.paper("book",{})["chapters"]
        self.assertEqual({},self.room.paper("book",{})["drafts"]["saved"])
        right = self.at(0,4)
        self.settle(right,self.join(self.at(0,3),right))
        self.assertEqual([("One.\n\nTwo.","One.\nTwo.")],self.land())
        self.assertEqual({},self.room.paper("book",{})["drafts"]["saved"])
        # Separate them again in the source. The finished join must not come back.
        self.intro.write_text(self.intro.read_text().replace("One.\nTwo.","One.\n\nTwo."))
        texts = [b["text"] for b in self.room.paper("book",{})["chapters"][0]["blocks"] if b["kind"] == "prose"]
        self.assertIn("One.",texts)
        self.accept(3,"First.")
        self.assertEqual([("One.","First.")],self.land())

    def test_waiting_counts_only_reviewable_changes(self):
        changes = lambda: [(w["chat"], w["count"]) for w in self.app.overview()["waiting"] if w["kind"] == "changes"]
        self.assertEqual([], changes())
        other = self.app.rooms[self.app.new_room(str(self.p))]
        first = self.revise(self.at(0,4),"New second.")
        self.revise(self.at(0,3),"New first.")
        # One entry per project, even when several chats share the manuscript.
        self.assertEqual([(self.room.data["id"], 2)], changes())
        order = [m["revisions"] for m in r.manuscript.reviewable(self.p, other.drafts)]
        self.assertEqual(["New first.", "New second."], [next(iter(x.values())) for x in order])
        self.settle(self.at(0,4),first,False)
        self.assertEqual([(self.room.data["id"], 1)], changes())
        self.intro.write_text(self.intro.read_text().replace("Brief.","Edited elsewhere."))
        self.assertEqual([], changes())
        self.intro.unlink()
        self.assertEqual([], changes())

    def test_an_old_join_is_reviewed_revised_and_handed_off(self):
        left, right = self.at(0,3), self.at(0,4)
        original = self.intro.read_text()
        for where, text in [(left,"Better words stay."),(right,"And another sentence.")]:
            self.settle(where,self.revise(where,text))
        shared = self.app.rooms[self.app.new_room(str(self.p))]
        seen = self.cursor()["draft"]
        p = self.join(left,right)
        key = p["book"]["at"]
        before = "Brief.\n\nAnother sentence."
        merged = "Better words stay.\nAnd another sentence."
        self.assertEqual(p["revisions"],{key:merged})
        delta = shared.paper("book-drafts",{"draft":seen})
        block = delta["chapters"][0]["blocks"][3]
        self.assertEqual((block["key"],block["text"],block["number"]),(key,before,"2–3"))
        self.assertEqual(delta["pending"],{key:p["id"]})
        self.assertNotIn(before,self.room.paper("book-copy",self.cursor())["text"])
        self.settle(left,p,False)
        self.assertEqual(self.room.paper("book",{})["chapters"],self.chapters)
        self.assertEqual(len(self.room.drafts.snapshot()["saved"]),2)
        p = self.join(left,right)
        shared.paper("book-decision",dict(left,at=key,draft=p["id"],proposal=p["id"],accept=True))
        self.restart()
        book = self.room.paper("book",{})
        self.assertEqual(list(book["drafts"]["saved"]),[key])
        self.assertEqual(book["chapters"][0]["blocks"][3]["key"],key)
        after = self.room.paper("book-copy",self.cursor())["text"]
        self.assertIn(before+"\n\n[Replacement]\n"+merged,after)
        self.assertEqual(after.count("[Original]"),1)
        joined = dict(left,at=key)
        self.settle(joined,self.revise(joined,"New"+merged[6:]))
        self.assertIn(before+"\n\n[Replacement]\nNew"+merged[6:],self.room.paper("book-copy",self.cursor())["text"])
        self.assertEqual(self.intro.read_text(),original)
        self.intro.write_text(original.replace(before,"Brief.\n% protected\nAnother sentence."))
        with self.assertRaises(r.UserError):
            self.room.paper("book-copy",self.cursor())

    def test_an_old_split_is_revised_rejoined_and_handed_off(self):
        original = self.intro.read_text()
        other = self.app.rooms[self.app.new_room(str(self.p))]
        p = self.revise(self.first,"One 🪐 small\n\nstep.")
        self.assertEqual(other.paper("book",{})["chapters"],self.chapters)
        self.settle(self.first,p)
        delta = other.paper("book-drafts",{"draft":p["id"]})
        blocks = delta["chapters"][0]["blocks"]
        self.assertEqual([b["number"] for b in blocks if b["kind"]=="prose"],["1.1","1.2","2","3","4"])
        self.assertEqual([blocks[i]["text"] for i in [1,2]],["One 🪐 small","step."])
        left, right = (dict(self.first,at=blocks[i]["key"]) for i in (1,2))
        self.assertEqual(set(delta["saved"]),{left["at"],right["at"]})
        self.restart()
        self.assertEqual(self.room.paper("book",{})["chapters"],delta["chapters"])
        with self.assertRaises(r.UserError):
            self.first_read(self.first)  # The undivided paragraph is gone.
        self.settle(right,self.revise(right,"Step two."))
        handoff = self.room.paper("book-copy",self.cursor())["text"]
        self.assertIn("One 🪐 small step.\n\n[Replacement]\nOne 🪐 small\n\nStep two.",handoff)
        self.assertEqual(handoff.count("[Original]"),1)
        joined = self.join(left,right)
        self.assertEqual(self.room.paper("book",{})["chapters"][0]["blocks"][1]["baseline"],"One 🪐 small\n\nStep two.")
        self.settle(left,joined)
        self.restart()
        self.assertEqual(self.room.paper("book",{})["chapters"][0]["blocks"][1]["number"],"1")
        handoff = self.room.paper("book-copy",self.cursor())["text"]
        self.assertIn("One 🪐 small step.\n\n[Replacement]\nOne 🪐 small\nStep two.",handoff)
        self.assertEqual(self.intro.read_text(),original)

    def test_comma_delimited_deletion(self):
        for text,part,result in [("These, including A, work.","including A","These work."),
                                 ("A, B, C","B","A, C")]:
            start=text.index(part)
            self.assertEqual(r.passage._delete_selection(text,start,start+len(part)),result)

    def test_a_section_can_be_read_and_an_old_range_decided(self):
        start, end = self.at(0,3), self.at(0,4)
        def between(left, right):
            return dict(left,at=f"range:{left['at']}:{right['at']}")
        pair = between(start,end)
        for invalid in [between(end,start),between(start,self.at(1,1)),between(start,start)]:
            with self.assertRaises(r.UserError):
                self.first_read(invalid)
        read,prompt = self.first_read(pair)
        self.assertIn("Brief.\n\nAnother sentence.",prompt)
        self.assertNotIn("Next section.",prompt)
        self.assertEqual(read["book"]["label"],"First · ¶2–¶3")
        self.settle(pair,self.revise(pair,None,"Another point."))
        self.assertIn("Brief.\n\nAnother point.",self.first_read(pair)[1])

    def test_an_old_restructured_range_is_one_decision(self):
        source = self.intro.read_text()
        start, end = self.at(0,3), self.at(0,7)
        region = dict(start,at=f"range:{start['at']}:{end['at']}")
        other = self.app.rooms[self.app.new_room(str(self.p))]
        self.settle(start,self.revise(start,"Accepted sentence."))
        before = self.room.paper("book-copy",self.cursor())["text"]
        p = self.revise(region,"Final opening.","","A moved example.\n\nConclusion.")
        self.assertEqual(self.room.paper("book-copy",self.cursor())["text"],before)
        self.assertEqual(other.paper("book",{})["drafts"]["pending"],{region["at"]:p["id"]})
        other.paper("book-decision",dict(region,draft=p["id"],proposal=p["id"],accept=True))
        blocks=self.room.paper("book-drafts",{"draft":p["id"]})["chapters"][0]["blocks"]
        self.assertEqual([x["number"] for x in blocks if x["kind"]=="prose"],["1","2–3","4.1","4.2"])
        self.assertEqual(blocks[4]["kind"],"tex")
        self.restart()
        current=self.room.paper("book",{})
        self.assertEqual(current["chapters"][0]["blocks"],blocks)
        self.assertEqual(set(current["drafts"]["saved"]),{blocks[i]["key"] for i in (3,6,7)})
        copy=self.room.paper("book-copy",self.cursor())["text"]
        self.assertEqual(copy.count("[Original]"),2)
        self.assertIn("Brief.\n\nAnother sentence.\n\n[Replacement]\nFinal opening.",copy)
        self.assertIn("Next section.\n\n[Replacement]\nA moved example.\n\nConclusion.",copy)
        self.assertNotIn("Hidden figure.",copy)
        self.assertEqual(self.intro.read_text(),source)

    def test_scope_bounds_and_stale_chapter(self):
        for scope in [dict(self.first,at="bogus"),dict(self.first,path="../outside.tex"),self.at(0,5)]:
            with self.assertRaises(r.UserError):
                self.first_read(scope)
        change = self.revise(self.first,"Revised text.")
        self.intro.write_text("Other.")
        with self.assertRaisesRegex(r.UserError,"changed"):
            self.settle(self.first,change)
        with self.assertRaisesRegex(r.UserError,"changed"):
            self.first_read(self.mini)

    def test_project_draft_cross_chat_review_accept_and_handoff(self):
        first = self.room
        other = self.app.rooms[self.app.new_room(str(self.p))]
        events = other.subscribe()
        self.addCleanup(other.unsubscribe, events)
        self.assertIsNone(json.loads(events.get_nowait())["room"]["draft_version"])
        self.first_read(self.first,"Private review.")
        self.assertTrue(events.empty())
        edit = self.revise(self.first,"Round one.")
        self.assertEqual(json.loads(events.get_nowait()), {"type":"draft", "version":edit["id"]})
        self.assertTrue(events.empty())
        self.assertFalse(other.data["messages"])
        state = other.paper("book-drafts",{})
        self.assertEqual(state["pending"][self.first["at"]],edit["id"])
        self.assertEqual(state["history"][0]["chat"],first.data["id"])
        self.assertNotIn("Private",json.dumps(state))
        stale = dict(self.first, **self.cursor(), proposal=edit["id"], accept=True)
        self.room = other
        edit2 = self.revise(self.first,"Round two.",proposal=edit["id"])
        delta = first.paper("book-drafts",{"draft":edit["id"]})
        self.assertTrue(delta["append"])
        self.assertEqual([m["id"] for m in delta["history"]],[edit2["id"]])
        self.assertFalse(first.paper("book-drafts",{"draft":"unknown"})["append"])
        with self.assertRaisesRegex(r.UserError, "shared draft changed"):
            first.paper("book-decision",stale)
        first.paper("book-decision",dict(stale,draft=edit2["id"],proposal=edit2["id"]))
        last = self.at(1,1)
        self.settle(last,self.revise(last,"Final chapter."))
        self.restart()
        shared = self.room.paper("book",{})["drafts"]
        self.assertEqual(shared,self.app.rooms[first.data["id"]].paper("book-drafts",{}))
        self.assertEqual(len(shared["history"]),5)
        out = self.room.paper("book-copy",self.cursor())["text"]
        self.assertLess(out.index("Round two."),out.index("Final chapter."))
        self.assertNotIn("Round one.",out)
        separate = self.app.rooms[self.app.new_room(self.app.add_project(str(self.top)))]
        self.assertIsNone(separate.drafts.version)

    def test_simultaneous_decisions_have_one_winner(self):
        other = self.app.rooms[self.app.new_room(str(self.p))]
        edit = self.revise(self.first,"New text.")
        rendezvous = threading.Barrier(2)
        def decide(room,accept):
            cursor = dict(self.first, draft=edit["id"], base=edit["id"] if accept else None,
                          accept=accept, proposal=edit["id"])
            rendezvous.wait(3)
            try:
                room.paper("book-decision",cursor)
                return True
            except r.UserError as err:
                self.assertIn("changed",str(err))
                return False
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(decide, (self.room,other), (True,False)))
        self.assertEqual(sum(results),1)
        state = self.room.paper("book-drafts",{})
        self.assertEqual(bool(state["saved"]),results[0])
        self.assertFalse(state["pending"])
        self.assertEqual(len(state["history"]),2)

    def test_legacy_histories_replay_without_touching_either_file(self):
        first = self.room
        self.room = self.app.rooms[self.app.new_room(str(self.p))]
        k = self.first["at"]
        book = r.manuscript.scope(self.chapters[0], k)[0]
        def append(room, ts, who, text, **kw):
            entry = room._message(who,"comment",book=book, revisions={k:text}, **kw)
            entry["ts"] = ts
            room.data["messages"].append(entry)
            room.save()
            return entry["id"]
        append(first,1,"gpt","Desktop suggestion.")
        mobile = append(self.room,2,"gpt","Mobile suggestion.")
        accepted = append(self.room,3,"system","Mobile suggestion.",proposal=mobile)
        append(first,4,"gpt","Later independent suggestion.")
        latest = append(self.room,5,"gpt","Based on accepted text.")
        files = {f:f.read_bytes() for f in (self.app.home/"threads").glob("*.json")}
        self.restart()
        self.assertEqual(len(files),2)
        self.assertTrue(all(f.read_bytes()==data for f,data in files.items()))
        state = self.room.paper("book-drafts",{})
        self.assertEqual([m["ts"] for m in state["history"]],[1,2,3,4,5])
        self.assertEqual(state["saved"],{k:accepted})
        self.assertEqual(state["pending"],{k:latest})
        self.room.paper("book-decision",dict(self.first,**self.cursor(),proposal=latest,accept=False))
        self.restart()
        state = self.room.paper("book-drafts",{})
        self.assertEqual(state["saved"],{k:accepted})
        self.assertFalse(state["pending"])
        self.assertEqual(len(state["history"]),6)

    def test_an_accepted_deletion_is_restored_and_handed_off(self):
        original = self.intro.read_text()
        gone = self.at(0,3)
        def delete():
            self.settle(gone,self.revise(gone,""))
        def block():
            return next(b for b in self.room.paper("book",{})["chapters"][0]["blocks"] if b["key"]==gone["at"])
        before = self.room.drafts.version
        self.settle(gone,self.revise(gone,""),False)
        self.assertNotIn("deleted",block())
        delete()
        self.assertTrue(block()["deleted"])
        self.assertIn("chapters",self.room.paper("book-drafts",{"draft":before}))
        section,prompt = self.first_read(self.mini)
        self.assertNotIn(gone["at"],section["book"]["keys"])
        self.assertNotIn("Brief.",prompt)
        copied = self.room.paper("book-copy",self.cursor())["text"]
        self.assertIn("[Original]\nBrief.\n\n[Replacement]\n(Delete this paragraph",copied)
        self.room.paper("book-restore",dict(gone,**self.cursor()))
        self.assertNotIn("deleted",block())
        with self.assertRaises(r.UserError):
            self.room.paper("book-restore",dict(gone,**self.cursor()))
        delete()
        self.restart()
        self.assertTrue(block()["deleted"])
        self.intro.write_text(original.replace("Brief.\n\n","",1))
        self.assertNotIn(gone["at"],self.room.paper("book",{})["drafts"]["saved"])

    def test_changed_section_does_not_lock_remaining_paragraph(self):
        self.revise(self.mini,"Short.",None)
        self.intro.write_text(self.intro.read_text().replace("Another sentence.","Other sentence."))
        self.chapters = self.room.paper("book",{})["chapters"]
        self.settle(self.at(0,3),self.revise(self.at(0,3),"Very short."))
        self.assertEqual(len(self.room.drafts.records),3)

class Comments(Base):
    """Comments anywhere in the text, answered in one turn and decided one by one."""
    INTRO, RESULTS = "latex/chapters/introduction.tex", "latex/chapters/results.tex"

    def setUp(self):
        super().setUp()
        folder = self.p/"latex"/"chapters"
        folder.mkdir(parents=True)
        (self.p/"latex"/"main.tex").write_text("\\input{chapters/introduction}\n\\input{chapters/results}\n")
        (self.p/self.INTRO).write_text("\\chapter{First}\nThe noise is large. The noise \\cite{a} hides the signal\nin every scan.\n\n"
            "We also saw drift.\n\n\\begin{equation}\nE=mc^2\n\\end{equation}\n\nA last thought, which is long, ends here.\n")
        (self.p/self.RESULTS).write_text("\\chapter{Second}\nThe noise fell by 5\\%.\n")
        self.blocks = [b for ch in self.room.paper("book", {})["chapters"] for b in ch["blocks"] if b["kind"] == "prose" and "source" not in b]

    def part(self, n, words):
        text = self.current().get(n) or self.blocks[n]["text"]
        a = text.index(words)
        return dict(key=self.blocks[n]["key"], span=[a, a+len(words)], text=words)

    def current(self):
        saved = self.room.drafts.state()[0]
        return {n: saved[b["key"]]["revisions"][b["key"]] for n, b in enumerate(self.blocks) if b["key"] in saved}

    def add(self, text, *parts, path=INTRO, **more):
        return self.room.paper("book-comment", dict(path=path, parts=list(parts), text=text, **more))["id"]

    def held(self):
        return {c["id"]: c for c in self.room.view()["comments"]}

    def drafts(self):
        return self.room.paper("book-drafts", {})

    def ask(self, reply, *ids, room=None, **more):
        room, prompts = room or self.room, []
        room._call = lambda agent, stage, upto, extra, turn: prompts.append("\n\n".join(
            make(turn.reading, "/table") for make in (r.comments.material, r.comments.task))) or reply
        room.paper("book-send", dict(comments=list(ids), agent="gpt", draft=room.drafts.version, **more))
        room.worker.join(20)
        self.assertIsNone(room.busy)
        return room.data["messages"][-1], prompts[0]

    def decide(self, accept, *changes, room=None):
        room = room or self.room
        return room.paper("book-review", dict(changes=list(changes), accept=accept, draft=room.drafts.version))

    def test_overview_reads_the_source_once_for_both_kinds_of_change(self):
        def check(count, reads=1):
            with patch.object(r.manuscript, "load", wraps=r.manuscript.load) as load:
                waiting = [w["count"] for w in self.app.overview()["waiting"] if w["kind"] == "changes"]
            self.assertEqual(waiting, [count] if count else [])
            self.assertEqual(load.call_count, reads)

        check(0, 0)
        comment = self.add("More precise.", self.part(0, "large"))
        msg, _ = self.ask("Done.\n```edits\n" + self.edit("C1", 1, "large", "high") + "```", comment)
        check(1)
        # Older suggestions replace a whole paragraph. Both kinds can wait at once.
        key = self.blocks[1]["key"]
        with patch.object(r.manuscript, "load", wraps=r.manuscript.load) as load:
            pages = self.room.paper("book", {})
        self.assertEqual(load.call_count, 1)
        self.assertIn(msg["proposals"][0]["id"], pages["drafts"]["fitted"])
        book = r.manuscript.scope(pages["chapters"][0], key)[0]
        self.room.post("gpt", "A rewrite.", stage="rewrite", status="ok", book=book, revisions={key:"Drift."})
        check(2)
        self.room.drafts.held.add(msg["proposals"][0]["id"])
        check(1)
        self.room.drafts.held.clear()
        source = self.p/self.INTRO
        source.write_text(source.read_text().replace("large", "small"))
        check(1)
        (self.p/"latex"/"main.tex").unlink()
        check(0)

    @staticmethod
    def edit(who, place, old, new=""):
        place += place > 2  # The equation has a number of its own.
        return f"[{who} P{place}]\n<<<<<<<\n{old}\n=======\n{new}{chr(10) if new else ''}>>>>>>>\n"

    def rewrite(self, change, answer, **scope):
        self.room.__dict__.pop("_call", None)
        with patch.object(r, "run_turn", return_value=answer) as run:
            result = self.room.paper("book-rewrite", dict(change=change["id"], draft=self.room.drafts.version, **scope))
            self.room.worker.join(10)
            self.assertIsNone(self.room.busy)
            self.assertEqual(self.room.data["messages"][-1]["who"], result["agent"])
            return self.room.data["messages"][-1], run.call_args.args[2]

    def test_a_transition_includes_the_next_sections_prose_and_respects_the_authors_scope(self):
        (self.p/self.RESULTS).write_text(
            "\\chapter{Discussion and conclusions}\n\\section{Cost}\nCalibration was slow.\n\nThis limits adoption.\n\n"
            "\\section{Reliability}\n\\paragraph{Drift.}\nThe next trial tested stability.\n")
        draft = r.comments.Text(self.p, self.room.drafts)
        key, title, after = list(draft.blocks)[-3:]
        # A heading and the opening paragraph were changed in the working draft.
        draft.saved[title] = draft.saved[after] = dict(revisions={title: "Stability.", after: "The next trial lasted a week."})
        note = "Repeat the aim here in my exact words."
        comment = dict(id="c", path=self.RESULTS, text=note, parts=[dict(key=key, text="This", span=[0, 4])])
        reading = r.comments.prepare(self.p, [comment], self.room.drafts, text=draft)["extra"]
        prompt = r.comments.material(reading, "/table")
        for words in ("Discussion and conclusions › Cost", "Calibration was slow.", "Reliability › Stability.",
                      "The next trial lasted a week.", "introduction and discussion opening", "take priority"):
            self.assertIn(words, prompt)
        for old in ("Drift.", "The next trial tested stability."):
            self.assertNotIn(old, prompt)
        self.assertEqual(reading["focus"], [key])
        self.assertEqual(reading["marked"], {1: {key: [0, 4]}})
        self.assertIn(note, r.comments.task(reading, "/table"))
        self.assertNotIn("The noise is large", r.comments.material(reading, None))

    def test_long_intervening_tex_does_not_hide_the_next_paragraph_or_expand_a_polish(self):
        comment = self.add("Polish", self.part(1, "saw drift"), ask="polish")
        with patch.object(r.comments, "NEAR", 250):
            _, prompt = self.ask("No change.", comment)
        self.assertIn("A last thought", prompt)
        self.assertNotIn("E=mc^2", prompt)
        self.assertIn(r.comments.STRUCTURE, prompt)
        self.assertNotIn(r.comments.ARGUMENT, prompt)

    def test_partner_rewrites_the_rejected_change(self):
        comment = self.add("Be precise.", self.part(0, "large"))
        first = self.ask("Edited.\n```edits\n" + self.edit("C1", 1, "large", "high") + "```", comment)[0]["proposals"][0]
        message, prompt = self.rewrite(first, "Rewritten.\n```edits\n" + self.edit("C1", 1, "large", "substantial") + "```")
        for line in ("explicitly rejected GPT", "Original: large", "Rejected: high", "Be precise.", "We also saw drift.", r.comments.STRUCTURE):
            self.assertIn(line, prompt)
        self.assertEqual(message["who"], "claude")
        new = message["proposals"][0]
        self.assertEqual(new["asked"], "Be precise.")
        self.assertEqual(new["replaces"], [first["id"]])
        self.assertEqual(self.held()[comment]["change"], new["id"])
        self.assertEqual(list(self.drafts()["pending"].values()), [new["id"]])
        self.assertFalse(self.current())
        self.decide(True, new["id"])
        self.assertIn("substantial", self.current()[0])
        self.assertNotIn("substantial", (self.p/self.INTRO).read_text())

    def test_partner_rewrite_matches_the_comment_language_without_translating_the_paper(self):
        note = "Kannst du diesen Absatz bitte kürzen?"
        comment = self.add(note, self.part(0, "large"))
        first = self.ask("Edited.\n```edits\n" + self.edit("C1", 1, "large", "high") + "```", comment)[0]["proposals"][0]
        message, prompt = self.rewrite(first, "Kein neuer Vorschlag.", locale="en-US")
        for line in ("language tag: de", "explicitly rejected GPT", note, "manuscript's language"):
            self.assertIn(line, prompt)
        self.assertTrue(self.room.data["messages"][-2]["automatic"])
        self.assertEqual(self.room.author_language({}), "de")
        self.assertNotIn("proposals", message)

    def at_once(self, reply, **more):
        prompts, part = [], more.pop("part", None) or self.part(0, "large")
        self.room._call = lambda agent, stage, upto, extra, turn: prompts.append(r.comments.task(turn.reading, "/table")) or reply
        body = dict(comment=dict(path=self.INTRO, parts=[part], **{k: more.pop(k) for k in ("text", "ask", "id") if k in more}), targets=["gpt"])
        ident = self.room.paper("book-send", dict(body, **more))["id"]
        self.room.worker.join(10)
        return ident, prompts[-1]

    def test_a_button_sends_one_comment_with_its_own_limits(self):
        self.room.post("user", "请看看这一段")
        other = self.add("Later", self.part(1, "also"))
        answer = "Polished.\n```edits\n" + self.edit("C1", 1, "large", "high") + "```"
        ident, prompt = self.at_once(answer, text="Polish", ask="polish")
        for line in ("light edit", "Add nothing and leave nothing out", "Change only the marked text", "language tag: zh"):
            self.assertIn(line, prompt)
        self.assertNotIn("Later", prompt)
        self.assertEqual({other: "open", ident: "changed"}, {i: c["state"] for i, c in self.held().items()})
        sent = self.room.data["messages"][-2]
        self.assertEqual(("Polish", "polish", True), (sent["comments"][0]["text"], sent["comments"][0]["ask"], sent["bare"]))
        self.assertEqual("zh", self.room.author_language({}))  # The name of the button is not the author's language.
        change = self.room.data["messages"][-1]["proposals"][0]
        prompt = self.rewrite(change, "Nothing better.")[1]
        self.assertIn("light edit", prompt)
        self.assertNotIn(r.comments.ARGUMENT, prompt)
        # Written anew, it is an ordinary comment.
        self.decide(False, change["id"])
        self.add("Why large?", self.part(0, "large"), id=ident)
        self.assertNotIn("ask", self.held()[ident])

    def test_a_comment_goes_out_alone_or_not_at_all(self):
        ident, prompt = self.at_once("It is meant relative to the noise.", text="Why large?")
        self.assertIn("Comment:\nWhy large?", prompt)
        self.assertNotIn(ident, self.held())
        kept = self.add("Keep me", self.part(1, "also"))
        before = self.held()
        for wrong in (dict(targets=[]), dict(ask="rhyme"), dict(ask="polish", targets=["claude", "gpt"]), dict(text=" "), dict(id=kept, text="New", targets=["nobody"])):
            with self.subTest(wrong=wrong), self.assertRaises(r.UserError):
                self.at_once("", **dict(dict(text="Polish"), **wrong))
            self.assertEqual(before, self.held())

    def test_partner_only_replaces_the_chosen_place_and_keeps_failures(self):
        comment = self.add("Tighten.", self.part(0, "large"))
        first = self.ask("Edited.\n```edits\n" + self.edit("C1", 1, "large", "high") +
                         self.edit("C1", 2, "also ") + "```", comment)[0]["proposals"][0]
        a, b = [v["key"] for v in self.blocks[:2]]
        for attempt in ("", self.edit("C1", 2, "also "), self.edit("C1", 1, "large", "strong")):
            message, _ = self.rewrite(first, "Tried.\n```edits\n" + attempt + "```", places=[b])
            self.assertNotIn("proposals", message)
            self.assertEqual(set(self.drafts()["fitted"][first["id"]]), {a, b})
        message, prompt = self.rewrite(first, "Rewritten.\n```edits\n" + self.edit("C1", 2, "also saw", "observed") + "```", places=[b])
        second = message["proposals"][0]
        self.assertIn("Rejected: (deletion)", prompt)
        self.assertNotIn("Rejected: high", prompt)
        self.restart()
        fitted = self.drafts()["fitted"]
        self.assertEqual(list(fitted[first["id"]]), [a])
        self.assertEqual(fitted[second["id"]], {b: "We observed drift."})
        self.assertFalse(self.current())

    def test_partner_cannot_overwrite_a_decision_from_another_chat(self):
        comment = self.add("Be precise.", self.part(0, "large"))
        first = self.ask("Edited.\n```edits\n" + self.edit("C1", 1, "large", "high") + "```", comment)[0]["proposals"][0]
        other = self.app.rooms[self.app.new_room(str(self.p))]
        def late(*args):
            self.decide(True, first["id"], room=other)
            return "Alternative.\n```edits\n" + self.edit("C1", 1, "large", "substantial") + "```"
        self.room._call = late
        self.room.paper("book-rewrite", dict(change=first["id"], draft=self.room.drafts.version))
        self.room.worker.join(10)
        self.assertIn("draft changed", self.room.data["messages"][-1]["text"])
        self.assertIn("high", self.current()[0])
        self.assertFalse(self.drafts()["pending"])

    def test_partner_rewrite_with_two_gpt_seats_keeps_the_chosen_feedback(self):
        self.app.choose_seats(["gpt-a", "gpt-b"], self.room)
        self.room._call = lambda *args: "Qualify the comparison."
        self.run_it(who=["gpt-b"])
        advice = self.room.data["messages"][-1]
        self.room._call = lambda *args: "Edited.\n```edits\n" + self.edit("C1", 1, "large", "high") + "```"
        self.room.paper("book-send", dict(agent="gpt-a", feedback=advice["id"], seen=[self.blocks[0]["key"]]*2))
        self.room.worker.join(10)
        first = self.room.data["messages"][-1]["proposals"][0]
        self.room.data["sessions"]["gpt-b"] = "mock"
        self.room.data["seen"]["gpt-b"] = len(self.room.data["messages"])
        message, prompt = self.rewrite(first, "Rewritten.\n```edits\n" + self.edit("C1", 1, "large", "relatively high") + "```")
        self.assertEqual(message["who"], "gpt-b")
        self.assertIn(advice["text"], prompt)
        self.assertEqual(message["proposals"][0]["replaces"], [first["id"]])

    def test_joined_paragraphs_reach_the_source(self):
        first, second = self.blocks[0]["text"], self.blocks[1]["text"]
        one = self.add("Join these.", self.part(0, "is large"))
        joined = first + " " + second
        change = self.ask("Joined.\n```edits\n" + self.edit("C1", 1, first) + self.edit("C1", 2, second, joined) + "```", one)[0]["proposals"][0]
        self.decide(True, change["id"])
        self.assertEqual(len(self.drafts()["saved"]), 2)
        path = self.p/self.INTRO
        source = path.read_text()
        path.write_text(source.replace(second, joined))  # The first one is still there.
        self.assertEqual(list(self.drafts()["saved"]), [self.blocks[0]["key"]])
        # Deleted now. Its words live on in the second one, which does not make it a paragraph of its own.
        path.write_text(source.replace(first + "\n\n", "").replace(second, joined))
        self.assertEqual(self.drafts()["saved"], {})

    def test_a_message_without_comments_can_ask_or_change(self):
        seen = [self.blocks[0]["key"], self.blocks[1]["key"]]
        self.add("Later.", self.part(2, "which is long,"))
        reply, prompt = self.ask("It is measured noise.", text="What is noise here?", seen=seen)
        self.assertIn("## C1 · the author's latest message\nOn the author's screen: P1–P2", prompt)
        self.assertNotIn("Later.", prompt)
        self.assertEqual((reply["answers"], reply.get("proposals"), reply["book"]["label"]), ([{}], None, "First · ¶1–¶2"))
        self.assertEqual([c["state"] for c in self.held().values()], ["open"])
        # A change can lie in several paragraphs. It is one decision, and a further wish replaces what it writes anew.
        first, _ = self.ask("Shorter.\n```edits\n" + self.edit("C1", 1, "The noise is large. ") + self.edit("C1", 2, "also ") + "```",
                            text="Shorten ¶1 and ¶2.", seen=seen)
        change = first["proposals"][0]
        self.assertEqual((change["asked"], change["comments"], len(change["revisions"])), ("Shorten ¶1 and ¶2.", [], 2))
        second, prompt = self.ask("Milder.\n```edits\n" + self.edit("C1", 1, "is large", "is high") + "```",
                                  text="Not so short.", seen=seen, change=change["id"])
        self.assertIn("does not have it:\n[P1]\n- The noise is large. \n+ (deleted)\n[P2]", prompt)
        waiting = [m["id"] for m in self.room.drafts.state()[1].values()]
        self.assertEqual(waiting, [change["id"], second["proposals"][0]["id"]])
        self.assertEqual(list(self.drafts()["fitted"][change["id"]]), [self.blocks[1]["key"]])
        self.assertEqual(self.decide(True, waiting[1]), {"done": 1, "unfit": 0})
        self.decide(False, change["id"])
        self.assertEqual((self.current()[0][:18], len(self.held())), ("The noise is high.", 1))
        # An earlier answer can be turned into a change.
        _, prompt = self.ask("Done.", seen=seen, feedback=reply["id"])
        self.assertIn("put into the text:\nIt is measured noise.", prompt)
        asked, answer = self.room.data["messages"][-2:]
        self.assertEqual((asked["text"], asked["uses"], asked["bare"], "uses" in answer),
                         ("Revise the text using this feedback.", reply["id"], True, False))
        self.ask("Done.", text="Only the first point.", seen=seen, feedback=reply["id"])
        self.assertEqual([self.room.data["messages"][-2].get(k) for k in ("text", "uses", "bare")], ["Only the first point.", reply["id"], None])
        # So can the outcome of a debate. Only what was agreed goes into the text, and the summary stays open for a plan.
        agreed = self.room.post("claude", "## Consensus\nSay how it was measured.", stage="summary", status="ok")
        reply, prompt = self.ask("Done.\n```edits\n" + self.edit("C1", 1, "is high", "was measured as high") + "```", seen=seen, feedback=agreed["id"])
        self.assertIn("Make the changes that both sides agreed on", prompt)
        self.assertIn("say briefly what you left out", prompt)
        self.assertIn(":\n## Consensus\nSay how it was measured.", prompt)
        self.assertNotIn("this earlier reply put into", prompt)
        asked = self.room.data["messages"][-2]
        self.assertEqual((asked["text"], asked["uses"]), ("Revise the text along this consensus.", agreed["id"]))
        self.assertEqual({"message": agreed["id"], "stale": False}, self.room.summary_card())
        item = next(i for i in self.app.matters(self.room.data["project"]) if i["kind"] == "consensus")
        self.assertEqual((item["used"], item["state"]), (False, "open"))  # Its change still waits.
        self.decide(False, reply["proposals"][0]["id"])
        # Where one file ends and the next begins, both are on the screen.
        reply, prompt = self.ask("Fine.", text="Does this follow?", seen=[self.blocks[3]["key"], self.blocks[2]["key"]])
        self.assertIn("On the author's screen: P4–P5", prompt)
        self.assertIn("===== latex/chapters/results.tex", prompt)
        self.assertEqual(reply["book"]["label"], "First · ¶3 – Second · ¶1")
        for wrong in (dict(text="Hello", seen=["nowhere", "nowhere"]), dict(text=" ", seen=seen), dict(text="Hello", seen=seen, feedback="x")):
            with self.assertRaises(r.UserError):
                self.ask("No.", **wrong)

    def test_the_author_edits_a_paragraph_by_hand(self):
        def text():
            now = r.comments.Text(self.room.project, self.room.drafts)
            return [(k, now.blocks[k][0]["path"], now.words(k)) for k in now.blocks]

        def edit(words, n=0, was=None):
            key, path, now = text()[n]
            return self.room.paper("book-edit", dict(path=path, at=key, was=was or now, text=words))
        words = lambda: [w for _, _, w in text()]
        (key, _, first), (_, _, second) = text()[:2]
        start, ident = len(self.room.data["messages"]), self.add("Which one?", self.part(1, second.split()[0]))
        edit(first.replace(first.split()[0], "Now", 1))
        note = self.room.data["messages"][-1]
        self.assertEqual((len(self.room.data["messages"]), note["who"], note["hand"], note["previous"]), (start + 1, "system", True, {key: first}))
        self.assertEqual(words()[:2], [first.replace(first.split()[0], "Now", 1), second])
        self.assertEqual(self.held()[ident]["state"], "open")
        self.assertIn("Now", self.room.paper("book-copy", dict(draft=self.room.drafts.version, base=note["id"]))["text"])
        # Nobody overwrites words they have not seen, and a slip does not break the LaTeX.
        for new, was in (("New.", first), ("An open {brace.", None), ("One $ sign.", None), ("\\section{New}", None), (None, None)):
            with self.assertRaises(r.UserError):
                edit(new, was=was)
        self.assertEqual(len(self.room.data["messages"]), start + 1)
        # A blank line splits the paragraph. An empty one is deleted, and Drafts brings it back.
        edit("One.\n\nTwo.")
        self.assertEqual(words()[:3], ["One.", "Two.", second])
        edit(" ", n=2)
        self.assertNotIn(second, words())
        latest = self.room.data["messages"][-1]
        self.room.paper("book-restore", dict(path=latest["book"]["path"], stamp=latest["book"]["stamp"], at=latest["book"]["at"],
                                             draft=self.room.drafts.version, base=latest["id"]))
        self.assertEqual(words()[:3], ["One.", "Two.", second])
        # A model that is answering does not get in the way, and hears about it afterwards.
        self.room.busy = "Working"
        edit("One again.")
        self.room.busy = None
        self.assertEqual(words()[0], "One again.")
        told = [m["text"] for m in map(self.room.history_message, self.room.data["messages"]) if m]
        self.assertEqual(told[-1], "The author edited %s by hand. The working draft has the new words." % self.room.data["messages"][-1]["book"]["label"])
        _, prompt = self.ask("Fine.", text="Is this clear?", seen=[text()[0][0]] * 2)
        self.assertIn("One again.", prompt)

    def test_an_edit_by_hand_wins_over_a_change_that_is_still_being_written(self):
        first = self.blocks[0]
        def hand(old, new):
            text = r.comments.Text(self.room.project, self.room.drafts).words(first["key"])
            self.room.paper("book-edit", dict(path=self.INTRO, at=first["key"], was=text, text=text.replace(old, new)))
        def answer(ident, old, new, during):
            def call(agent, stage, upto, extra, turn):
                during()
                return "Done.\n\n```edits\n" + self.edit("C1", 1, old, new) + "```"
            self.room._call = call
            self.room.paper("book-send", dict(comments=[ident], agent="gpt", draft=self.room.drafts.version))
            self.room.worker.join(20)
            return r.comments.Text(self.room.project, self.room.drafts).fitted()
        # Elsewhere in the paragraph: both stay.
        ident = self.add("Say how large.", self.part(0, "The noise is large."))
        found = answer(ident, "The noise is large.", "The noise is 5%.".replace("%", "\\%"), lambda: hand("every scan", "each scan"))
        text = next(iter(found.values()))[first["key"]]
        self.assertTrue("5\\%" in text and "each scan" in text, text)
        self.decide(True, *found)
        # The same words: what the author typed stays, and the late change is not offered.
        ident = self.add("Shorter.", self.part(0, "in each scan"))
        self.assertEqual(answer(ident, "in each scan", "always", lambda: hand("in each scan", "in all scans")), {})
        self.assertIn("in all scans", r.comments.Text(self.room.project, self.room.drafts).words(first["key"]))

    def test_an_edit_by_hand_keeps_the_line_breaks_of_the_source(self):
        import manuscript
        old = "  The first line has\nmany words that\nstay as they are.\n"
        flat = " ".join(old.split())
        self.assertEqual(manuscript.rewrap(old, flat), old)
        self.assertEqual(manuscript.rewrap(old, flat.replace("many", "several")), old.replace("many", "several"))
        self.assertEqual(manuscript.rewrap(old, flat.replace("that stay", "that always stay")), old.replace("that\n", "that always\n"))
        self.assertEqual(manuscript.rewrap(old, flat.replace("has many", "has.\n\nMany")), "  The first line has.\n\nMany words that\nstay as they are.\n")
        self.assertEqual(manuscript.rewrap("a % note\nb", "a % note\nc"), "a % note\nc")
        self.assertEqual(manuscript.rewrap(old, " "), "")

    def test_the_partner_learns_what_was_changed_and_decided(self):
        one = self.add("Too vague.", self.part(0, "large"))
        first, _ = self.ask("Done.\n```edits\n" + self.edit("C1", 1, "The noise is large.", "The noise is 5\\%.") + "```", one)
        self.decide(True, first["proposals"][0]["id"])
        del self.room._call
        self.room.data["sessions"]["gpt"] = "g-test"  # The simulated answer above left none.
        for agent, times in (("claude", 1), ("gpt", 0)):
            self.room.send("What do you think?", "ask", [agent], 1)
            self.room.worker.join(10)
            prompt = self.calls()[-1]["prompt"]
            self.assertEqual(prompt.count("Suggested change, First · ¶1:"), times)  # The writer remembers it.
            self.assertIn("The author accepted this change: First · ¶1 · “Too vague.”", prompt)
        self.assertIn("C1. “large”: Too vague.", self.calls()[-2]["prompt"])

    def test_exact_words_count_more_than_a_wrong_number(self):
        one = self.add("Shorter.", self.part(2, "which is long,"))
        reply, _ = self.ask("Done.\n```edits\n" + self.edit("C1", 1, "A last thought, which is long, ends here.", "The end.") + "```", one)
        self.assertEqual(reply["proposals"][0]["edits"][0]["key"], self.blocks[2]["key"])
        two = self.add("Which one?", self.part(0, "noise"))
        reply, _ = self.ask("Done.\n```edits\n" + self.edit("C1", 4, "noise", "scatter") + "```", two)
        self.assertEqual(self.held()[two]["state"], "changed")  # The number is right, so the short word is found there.
        three = self.add("Other.", self.part(1, "drift"))
        self.ask("Done.\n```edits\n" + self.edit("C1", 3, "noise", "scatter") + "```", three)
        self.assertEqual((self.held()[three]["state"], self.held()[three]["note"][:len(r.comments.UNFIT)]), ("open", r.comments.UNFIT))

    def test_selected_feedback_beats_newer_checks_and_session_cursor(self):
        seen = [self.blocks[0]["key"]] * 2
        prompts = []
        def answer(provider, cwd, prompt, session, turn, *args):
            prompts.append(prompt)
            turn.session = provider.key + "-local"
            if len(prompts) == 1:
                turn.check("a", "Opened", str(Path(turn.table) / self.INTRO), "12-20")
                turn.check("b", "Opened", str(self.p / self.INTRO), "3-7")
                return "Explain the limits of this result."
            if len(prompts) == 4:
                return "Adjusted.\n```edits\n" + self.edit("C1", 1, "is large", "is high") + "```"
            turn.check("c", "Opened", "later-%s.csv" % len(prompts))
            return "This looks clear."

        def send(agent, **options):
            self.room.paper("book-send", dict(agent=agent, seen=seen, draft=self.room.drafts.version, **options))
            self.room.worker.join(10)
            msg = self.room.data["messages"][-1]
            self.assertEqual(msg.get("status"), "ok", msg)
            return msg

        with patch.object(r, "run_turn", side_effect=answer):
            old = send("claude", text="What should I clarify?")
            send("gpt", text="Do you agree?")
            self.assertIn("working draft/" + self.INTRO, prompts[1])
            send("claude", text="Do you see the issue?")
            self.assertIn("later-2.csv", prompts[2])
            self.restart()
            msg = send("gpt", text="Only the first point.", feedback=old["id"])
            self.assertIn("Explain the limits of this result.", prompts[3])
            self.assertIn("working draft/" + self.INTRO + " (lines 12-20)", prompts[3])
            self.assertIn("- " + self.INTRO + " (lines 3-7)", prompts[3])
            self.assertNotIn("later-3.csv", prompts[3])
            self.assertEqual(prompts[3].count("Roundtable recorded what"), 1)
            self.assertIn("Only the first point.", prompts[3])
            self.assertEqual(msg["proposals"][0]["edits"][0]["new"], "is high")
            self.assertEqual(self.current(), {})
            self.decide(True, msg["proposals"][0]["id"])
            self.assertIn("is high", self.current()[0])
            self.assertNotIn("is high", (self.p/self.INTRO).read_text())
            send("gpt", quote=old["id"], text="Does this address it?")
            self.assertIn("working draft/" + self.INTRO, prompts[-1])
            send("claude", feedback=old["id"], text="Check your own point.")
            self.assertNotIn("Roundtable recorded what", prompts[-1])

    def test_pending_change_uses_its_own_checks_and_different_passages_stay_separate(self):
        prompts = []
        def answer(provider, cwd, prompt, session, turn, *args):
            prompts.append(prompt)
            turn.check("a", "Opened", "step-%s.tex" % len(prompts))
            if len(prompts) == 1:
                return "Done.\n```edits\n" + self.edit("C1", 1, "large", "high") + "```"
            return "No further change."
        def send(agent, paragraph, **opts):
            self.room.paper("book-send", dict(agent=agent, seen=[self.blocks[paragraph]["key"]]*2,
                                              draft=self.room.drafts.version, text="Check this.", **opts))
            self.room.worker.join(10)
        with patch.object(r, "run_turn", side_effect=answer):
            send("gpt", 0)
            change = self.room.data["messages"][-1]["proposals"][0]["id"]
            send("claude", 3)
            self.assertNotIn("Roundtable recorded what", prompts[-1])
            send("gpt", 3)
            send("claude", 0, change=change)
            self.assertIn("step-1.tex", prompts[-1])
            self.assertNotIn("step-3.tex", prompts[-1])
            self.run_it("ask", ["gpt"])
            self.assertNotIn("Roundtable recorded what", prompts[-1])

    def test_independent_readers_share_only_the_selected_feedback_on_comments(self):
        prompts = {}
        def answer(provider, cwd, prompt, session, turn, *args):
            prompts.setdefault(provider.key, []).append(prompt)
            turn.check("a", "Opened", provider.key + "-only.bib")
            return "Check the citation."
        comment = self.add("Is there a reference?", self.part(0, "noise"))
        with patch.object(r, "run_turn", side_effect=answer):
            self.room.paper("book-send", dict(targets=["claude", "gpt"], comments=[comment]))
            self.room.worker.join(10)
            self.assertTrue(all("Roundtable recorded what" not in p[0] for p in prompts.values()))
            choice = next(m for m in self.room.data["messages"] if m["who"] == "gpt")
            self.room.paper("book-send", dict(agent="claude", comments=[comment], feedback=choice["id"]))
            self.room.worker.join(10)
            self.assertIn("gpt-only.bib", prompts["claude"][-1])
            self.assertNotIn("claude-only.bib", prompts["claude"][-1])

    def test_follow_up_can_have_the_edited_paragraph_in_the_middle_of_the_screen(self):
        middle = self.blocks[1]["key"]
        self.room.post("gpt", "Here is the proposed change.", stage="rewrite", status="ok",
                       book={"keys": [middle]}, checks="Opened:\n- middle.tex")
        with patch.object(r, "run_turn", return_value="Checked.") as run:
            self.room.paper("book-send", dict(agent="claude", seen=[self.blocks[0]["key"], self.blocks[2]["key"]],
                                              draft=self.room.drafts.version, text="Does that read clearly?"))
            self.room.worker.join(10)
            self.assertIn("middle.tex", run.call_args.args[2])

    def test_both_discuss_the_open_text_and_one_can_change_it(self):
        seen = [self.blocks[0]["key"], self.blocks[1]["key"]]
        self.room.paper("book-send", dict(targets=["claude", "gpt"], text="Is this clear?", seen=seen))
        self.room.worker.join(10)
        answers = self.room.data["messages"][-2:]
        self.assertEqual({m["who"] for m in answers}, {"claude", "gpt"})
        self.assertTrue(all(m["stage"] == "paired_answer" and "answers" not in m for m in answers))
        for call in self.calls()[-2:]:
            self.assertIn("The paragraphs on the author's screen", call["prompt"])
            self.assertIn(r.comments.STRUCTURE, call["prompt"])
            self.assertNotIn("```edits", call["prompt"])
        # Any answer can be put into the text, by one of them.
        _, prompt = self.ask("Done.", seen=seen, feedback=next(m["id"] for m in answers if m["who"] == "claude"))
        self.assertIn("put into the text:\nclaude response", prompt)
        one = self.add("Shorter.", self.part(0, "large"))
        for wrong in (dict(comments=[one], targets=["claude", "gpt"], feedback=answers[0]["id"]), dict(comments=[one], targets=["gpt"], mode="debate"),
                      dict(targets=[], text="Hello", seen=seen), dict(targets=["claude", "gpt"], mode="plan", text="Plan", seen=seen)):
            with self.assertRaises(r.UserError):
                self.room.paper("book-send", dict(wrong, draft=self.room.drafts.version))
        # A debate and a plan start from the text as well.
        for mode, targets in (("debate", ["claude", "gpt"]), ("plan", ["gpt"])):
            before = len(self.calls())
            del self.room.__dict__["_call"]
            self.room.paper("book-send", dict(targets=targets, mode=mode, text="Restructure this?", seen=seen))
            self.room.worker.join(20)
            calls = self.calls()[before:]
            self.assertIn("The paragraphs on the author's screen", calls[0]["prompt"])
            self.assertNotIn("The paragraphs on the author's screen", calls[-1]["prompt"])
            self.room._call = None

    def test_both_give_feedback_on_comments_and_one_uses_it(self):
        one, two = self.add("Too vague.", self.part(0, "large")), self.add("Why?", self.part(1, "drift"))
        plan = self.reviewed()
        self.room.paper("book-send", dict(targets=["claude", "gpt"], comments=[one, two], text=" ", seen=[self.blocks[0]["key"]]*2))
        self.room.worker.join(10)
        question, *answers = self.room.data["messages"][-3:]
        self.assertEqual((question["bare"], [c["id"] for c in question["comments"]]), (True, [one, two]))
        self.assertNotIn("writing", question)
        self.assertTrue(all(m["stage"] == "paired_answer" and m["status"] == "ok" and "answers" not in m for m in answers))
        for call in self.calls()[-2:]:  # Both see every comment in full, on their own, and neither sends a change.
            for words in ("large", "Too vague.", "drift", "Why?", "answering in parallel", "Do not send edits", "**1.**"):
                self.assertIn(words, call["prompt"])
            self.assertNotIn("```edits", call["prompt"])
        self.assertEqual({c["state"] for c in self.held().values()}, {"open"})  # Nothing is settled yet.
        self.assertEqual((self.room.candidate()["message"], self.room.candidate()["state"]), (plan["id"], "reviewed"))
        # The one who writes gets the comments and the feedback that was chosen, and settles both comments.
        source = next(m for m in answers if m["who"] == "claude")
        self.room.paper("book-send", dict(targets=["gpt"], comments=[one, two], feedback=source["id"], text="Only the first."))
        self.room.worker.join(10)
        for words in ("chose this reply", "claude response", "Too vague.", "Why?", "Only the first.", "```edits"):
            self.assertIn(words, self.calls()[-1]["prompt"])
        # A reply without numbers cannot say which of the two it settled.
        self.assertEqual(set(self.held()), {one, two})
        self.assertTrue(all(c["note"].startswith("Check coverage") for c in self.held().values()))
        reply, _ = self.ask("**1.** Done.\n\n**2.** It is needed.\n```edits\n" + self.edit("C1", 1, "is large", "is 5\\%") + "```",
                            one, two, feedback=source["id"], text="Only the first.")
        question = self.room.data["messages"][-2]
        self.assertEqual((question["uses"], len(question["comments"]), question.get("bare")), (source["id"], 2, None))
        self.assertEqual([a["id"] for a in reply["answers"]], [one, two])
        self.assertEqual({i: c["state"] for i, c in self.held().items()}, {one: "changed"})

    def test_feedback_replaces_the_change_it_was_about(self):
        seen, waiting = [self.blocks[0]["key"]]*2, lambda: [m["id"] for m in self.room.drafts.state()[1].values()]
        edits = lambda *parts: "Done.\n```edits\n" + "".join(parts) + "```"
        one = self.add("What does this mean?", self.part(0, "large"))
        first = self.ask(edits(self.edit("C1", 1, "is large", "is high")), one)[0]["proposals"][0]
        apart = self.ask(edits(self.edit("C1", 3, "which is long, ")), text="Shorten ¶3.", seen=seen)[0]["proposals"][0]
        advice, _ = self.ask("“Strong” says it better.", text="And strong?", seen=seen)
        self.assertEqual(waiting(), [first["id"], apart["id"]])  # Talking about it decides nothing.
        # The writer knows what waits. The new change stands for the same comment, and the other one stays.
        reply, prompt = self.ask(edits(self.edit("C1", 1, "The noise is large", "The noise is strong")), seen=seen, feedback=advice["id"])
        self.assertIn("Suggestion 1: “What does this mean?”\n[P1]\n- is large\n+ is high\nSuggestion 2: “Shorten ¶3.”\n[P4]\n- which is long, \n+ (deleted)", prompt)
        second = reply["proposals"][0]
        self.assertEqual((second["replaces"], second["comments"], second["asked"]), ([first["id"]], [one], "What does this mean?"))
        self.assertEqual((waiting(), {c["change"] for c in self.held().values()}), ([apart["id"], second["id"]], {second["id"]}))
        self.assertEqual(sorted(self.drafts()["pending"].values()), sorted(waiting()))
        with self.assertRaises(r.UserError):
            self.decide(True, first["id"])
        # The comment follows its new change, whatever becomes of it.
        self.decide(False, second["id"])
        self.assertEqual(self.held()[one]["state"], "open")
        self.room.paper("book-undo", dict(change=second["id"], draft=self.room.drafts.version))
        self.assertEqual((self.held()[one]["state"], self.held()[one]["change"]), ("changed", second["id"]))
        self.assertEqual(self.decide(True, second["id"]), {"done": 1, "unfit": 0})
        self.assertEqual((self.current()[0][:20], self.held(), waiting()), ("The noise is strong.", {}, [apart["id"]]))

    def test_feedback_keeps_a_change_that_reaches_further(self):
        seen, waiting = [self.blocks[0]["key"], self.blocks[1]["key"]], lambda: [m["id"] for m in self.room.drafts.state()[1].values()]
        edits = lambda *parts: "Done.\n```edits\n" + "".join(parts) + "```"
        wide = self.ask(edits(self.edit("C1", 1, "is large", "is high"), self.edit("C1", 2, "also ")), text="Tighten both.", seen=seen)[0]["proposals"][0]
        advice, _ = self.ask("Strong.", text="A better word?", seen=seen)
        # Only one of its two places, so both changes wait. A note names the new one.
        part = self.ask(edits(self.edit("C1", 1, "large", "strong")), text="Only the first.", seen=seen, feedback=advice["id"])[0]["proposals"][0]
        self.assertEqual((waiting(), "replaces" in part, part["asked"]), ([wide["id"], part["id"]], False, "Only the first."))
        # Other words of the same paragraph are no reason either. A plain message replaces nothing.
        self.ask(edits(self.edit("C1", 1, "is large", "is loud"), self.edit("C1", 2, "also ", "too ")), text="Again.", seen=seen)
        self.assertEqual(waiting()[:2], [wide["id"], part["id"]])
        # Now every place of both.
        both = self.ask(edits(self.edit("C1", 1, "is large", "is strong"), self.edit("C1", 2, "also ", "too ")), text="Both.", seen=seen, feedback=advice["id"])[0]["proposals"][0]
        self.assertEqual((waiting(), len(both["replaces"]), both["asked"]), ([both["id"]], 3, "Both."))

    def test_feedback_leaves_what_the_author_settled_meanwhile(self):
        seen, waiting = [self.blocks[0]["key"]]*2, lambda: [m["id"] for m in self.room.drafts.state()[1].values()]
        change = lambda new: "Done.\n```edits\n" + self.edit("C1", 1, "is large", new) + "```"
        one = self.add("Vague.", self.part(0, "large"))
        first = self.ask(change("is high"), one)[0]["proposals"][0]
        advice, _ = self.ask("Strong.", text="And strong?", seen=seen)
        # The comment has new words, so it still waits for its own answer.
        self.add("Give a number.", self.part(0, "large"), id=one)
        second = self.ask(change("is strong"), seen=seen, feedback=advice["id"])[0]["proposals"][0]
        self.assertEqual((waiting(), second["replaces"], second["comments"]), ([second["id"]], [first["id"]], []))
        self.assertEqual((self.held()[one]["state"], self.held()[one]["text"]), ("open", "Give a number."))
        # Decided in another chat while the new one was being written, so there is nothing left to replace.
        other = self.app.rooms[self.app.new_room(str(self.p))]
        def answer(agent, stage, upto, extra, turn):
            self.decide(False, second["id"], room=other)
            return change("is loud")
        self.room._call = answer
        self.room.paper("book-send", dict(comments=[], agent="gpt", draft=self.room.drafts.version, seen=seen, feedback=advice["id"]))
        self.room.worker.join(10)
        third = self.room.data["messages"][-1]["proposals"][0]
        self.assertEqual((waiting(), "replaces" in third), ([third["id"]], False))

    def test_the_places_of_a_change_are_decided_one_by_one(self):
        seen = [self.blocks[0]["key"], self.blocks[2]["key"]]
        waiting = lambda: {m["id"]: m["book"]["keys"] for m in self.room.drafts.state()[1].values()}
        a, b, c = (block["key"] for block in self.blocks[:3])
        words = lambda key: r.comments.Text(self.room.project, self.room.drafts).words(key)
        one = self.add("Tighten all this.", self.part(0, "large"))
        answer = "Done.\n```edits\n" + self.edit("C1", 1, "is large", "is high") + self.edit("C1", 2, "also ") + self.edit("C1", 3, "which is long, ") + "```"
        change = self.ask(answer, one)[0]["proposals"][0]
        place = lambda accept, *keys: self.room.paper("book-review", dict(changes=[change["id"]], accept=accept, places=list(keys), draft=self.room.drafts.version))
        # The first is accepted. The others and the comment go on waiting.
        self.assertEqual(place(True, b), {"done": 1, "unfit": 0})
        self.assertNotIn("also ", words(b))
        self.assertIn("is large", words(a))
        self.assertEqual((waiting(), self.held()[one]["state"], list(self.drafts()["fitted"][change["id"]])), ({change["id"]: [a, c]}, "changed", [a, c]))
        note = self.room.data["messages"][-1]
        self.assertEqual((note["places"], note["left"], note["text"]), ([b], 2, "First · ¶2 · Revision accepted"))
        self.assertIn("accepted this part of a change: First · ¶2 · “Tighten all this.”", self.room.history_message(note)["text"])
        with self.assertRaisesRegex(r.UserError, "The text changed"):
            place(True, b)
        # A model that is asked again hears only of what still waits.
        _, prompt = self.ask("Why?", text="Is the first one right?", seen=seen, change=change["id"])
        self.assertIn("+ is high", prompt)
        self.assertNotIn("- also", prompt)
        # One wrong tap is taken back on its own.
        self.assertEqual(place(False, a), {"done": 1, "unfit": 0})
        self.assertEqual(waiting(), {change["id"]: [c]})
        undo = lambda ident: self.room.paper("book-undo", dict(change=ident, draft=self.room.drafts.version))
        self.assertEqual(undo(self.room.data["messages"][-1]["step"])["change"], change["id"])
        self.assertEqual((waiting(), "also " in words(b)), ({change["id"]: [a, c]}, False))
        # The rest at once. One accepted place is enough to settle the comment.
        self.assertEqual(self.decide(False, change["id"]), {"done": 1, "unfit": 0})
        self.assertEqual((waiting(), self.held(), self.room.data["messages"][-1]["left"]), ({}, {}, 0))
        # Undone as a whole, all of it waits again, and so does the comment. Without an accepted place that one is open.
        undo(change["id"])
        self.assertEqual((waiting(), "also " in words(b), self.held()[one]["state"]), ({change["id"]: [a, b, c]}, True, "changed"))
        place(False, a), place(False, b)
        self.assertEqual(self.held()[one]["state"], "changed")
        self.assertEqual(place(False, c), {"done": 1, "unfit": 0, "open": True})
        self.assertEqual((waiting(), self.held()[one]["state"], self.drafts()["saved"]), ({}, "open", {}))
        for wrong in (dict(places=[]), dict(places="x"), dict(places=[a], changes=[change["id"], "x"])):
            with self.assertRaises(r.UserError):
                self.room.paper("book-review", dict(dict(changes=[change["id"]], accept=True, draft=self.room.drafts.version), **wrong))

    def test_places_that_need_each_other_are_decided_together(self):
        first, second, third = (block["text"] for block in self.blocks[:3])
        keys = [block["key"] for block in self.blocks[:3]]
        seen, edits = [keys[0], keys[2]], lambda *parts: "Done.\n```edits\n" + "".join(parts) + "```"
        words = lambda key: self.room.drafts.state()[0][key]["revisions"][key]
        waiting = lambda: [m["book"]["keys"] for m in self.room.drafts.state()[1].values()]
        # A paragraph that another one takes in, and next to it a change that stands alone.
        change = self.ask(edits(self.edit("C1", 1, first), self.edit("C1", 2, second, first + " " + second), self.edit("C1", 3, "which is long, ")),
                          text="Join the first two.", seen=seen)[0]["proposals"][0]
        self.assertEqual(self.drafts()["linked"], {change["id"]: [keys[:2]]})
        self.room.paper("book-review", dict(changes=[change["id"]], accept=True, places=[keys[1]], draft=self.room.drafts.version))
        self.assertEqual((waiting(), [words(k) for k in keys[:2]]), ([[keys[2]]], ["", first + " " + second]))
        self.assertEqual(self.drafts()["linked"], {})
        self.decide(False, change["id"])
        self.room.paper("book-undo", dict(change=change["id"], draft=self.room.drafts.version))
        self.decide(False, change["id"])
        # The same with other words, words that move, and one term in many places.
        link = lambda **after: r.comments.together(dict(book=dict(keys=list(after)), previous={k: v[0] for k, v in after.items()}, revisions={k: v[1] for k, v in after.items()}))
        phrase = "The scanner was calibrated every morning with a water phantom at room temperature."
        self.assertEqual(link(a=(phrase, ""), b=("We scanned two people.", "We scanned two people after a morning calibration with a water phantom at room temperature.")), [["a", "b"]])
        self.assertEqual(link(a=("One. " + phrase, "One."), b=("Two.", "Two."), c=("Three.", "Three. " + phrase)), [["a", "c"]])
        self.assertEqual(link(a=("The nets learn fast.", "The networks learn fast."), b=("Both nets agree.", "Both networks agree.")), [])
        self.assertEqual(link(a=(phrase, ""), b=("The signal is weak here.", "The signal is low here.")), [])
        self.assertEqual(link(a=("扫描仪每天早上都用水模在室温下校准一次。", ""), b=("我们扫描了两人。", "扫描仪每天早上都用水模在室温下校准，我们扫描了两人。")), [["a", "b"]])

    def test_a_message_added_during_a_change_is_answered_afterwards(self):
        seen, prompts = [self.blocks[0]["key"]]*2, []
        one = self.add("Shorter.", self.part(2, "which is long,"))
        def answer(agent, stage, upto, extra, turn):
            prompts.append((agent, stage, bool(turn.reading)))
            if len(prompts) == 1:
                self.room.paper("book-send", dict(targets=["gpt"], text="And the first one?", seen=seen))
                return "Done.\n```edits\n" + self.edit("C1", 3, "which is long, ") + "```"
            return "It is fine.\n```edits\n" + self.edit("C1", 1, "is large", "is high") + "```"
        self.room._call = answer
        self.room.paper("book-send", dict(comments=[one], targets=["gpt"], draft=self.room.drafts.version))
        self.room.worker.join(10)
        self.assertEqual(prompts, [("gpt", "rewrite", True)]*2)
        self.assertEqual(self.held()[one]["state"], "changed")
        self.assertEqual([m["edits"][0]["new"] for m in self.room.drafts.state()[1].values()], ["", "is high"])
        self.assertEqual((len({m["batch"] for m in self.room.data["messages"] if m["who"] == "gpt"}), len(self.drafts()["pending"])), (1, 2))

    def test_words_about_the_text_leave_a_plan_as_it_is(self):
        draft = self.reviewed()
        seen = [self.blocks[0]["key"]]*2
        self.assertEqual(self.room.candidate()["state"], "reviewed")
        self.ask("Shorter.\n```edits\n" + self.edit("C1", 1, "is large", "is high") + "```", text="Shorten it.", seen=seen)
        self.ask("Done.", self.add("Vague.", self.part(1, "drift")))
        self.assertEqual(self.room.candidate()["state"], "reviewed")
        self.ask("I see.", text="Step 2 should come first.", seen=seen)
        self.assertEqual((self.room.candidate()["message"], self.room.candidate()["state"]), (draft["id"], "outdated"))

    def test_a_follow_up_without_a_new_change_keeps_the_earlier_one(self):
        one = self.add("Too vague.", self.part(0, "large"))
        first, _ = self.ask("**1.** Done.\n```edits\n" + self.edit("C1", 1, "The noise is large.", "The noise is 5\\%.") + "```", one)
        change = first["proposals"][0]["id"]
        self.assertEqual(self.held()[one]["state"], "changed")
        for reply in ("**1.** It should stay.", "**1.** Done.\n```edits\n" + self.edit("C1", 1, "Not in the text.", "Other.") + "```"):
            self.ask(reply, one, text="Are you sure?")
            self.assertEqual((self.held()[one]["state"], self.held()[one]["change"]), ("changed", change))
        self.decide(True, change)
        self.assertEqual((self.held(), self.current()[0][:19]), ({}, "The noise is 5\\%. T"))
        # Without a note the chat shows only the comments, and takes its name from the first one.
        self.assertEqual((self.room.data["title"], self.room.data["messages"][0].get("bare")), ("Too vague.", True))

    def test_a_follow_up_replaces_only_the_places_it_writes_anew(self):
        one = self.add("Tighten.", self.part(0, "large"))
        a, b, c = [v["key"] for v in self.blocks[:3]]
        old = self.ask("Done.\n```edits\n" + self.edit("C1", 1, "large", "high") + self.edit("C1", 2, "also ") + "```", one)[0]["proposals"][0]["id"]
        # Another place, and one of the two that wait.
        reply, prompt = self.ask("Shorter.\n```edits\n" + self.edit("C1", 2, "We also saw", "We saw some") + "```", one, change=old, text="Only the second one.")
        self.assertEqual(prompt.count("Earlier suggestion, not accepted"), 1)
        for words in ("[P1]\n- large\n+ high", "goes on waiting"):
            self.assertIn(words, prompt)
        new = reply["proposals"][0]["id"]
        self.restart()
        fitted = self.drafts()["fitted"]
        self.assertEqual({i: list(v) for i, v in fitted.items()}, {old: [a], new: [b]})
        # The comment waits for both. A discarded half leaves it settled by the accepted one, and Undo works on either.
        self.assertEqual(self.held()[one]["change"], new)
        self.decide(True, new)
        self.assertEqual((self.held()[one]["state"], self.held()[one]["change"]), ("changed", old))
        self.room.paper("book-undo", dict(change=new, draft=self.room.drafts.version))
        self.assertEqual(set(self.drafts()["fitted"]), {old, new})
        self.decide(True, new)
        self.decide(False, old)
        self.assertEqual((self.held(), self.current()), ({}, {1: "We saw some drift."}))

    def test_follow_up_is_limited_to_the_selected_place_even_with_a_comment_elsewhere(self):
        comment = self.add("Tighten.", self.part(0, "large"))
        a, b, c = [v["key"] for v in self.blocks[:3]]
        first = self.edit("C1", 1, "large", "high")
        second = self.edit("C1", 2, "also ")
        edits = lambda parts: "Done.\n```edits\n" + parts + "```"
        old = self.ask(edits(first + second), comment)[0]["proposals"][0]["id"]
        other = self.ask(edits(self.edit("C1", 3, "which is long, ")), text="Cut.", seen=[c, c])[0]["proposals"][0]["id"]
        ask = lambda reply: self.ask(reply, comment, change=old, text="Revise here.", places=[b], seen=[a, c])
        replace = self.edit("C1", 2, "also saw", "observed")
        for reply in ("Why?", edits(first), edits(replace + first), edits(replace + self.edit("C1", 1, "large", "large")),
                      edits(self.edit("C1", 2, "The noise is large.", "High."))):
            message, prompt = ask(reply)
            self.assertNotIn("proposals", message)
            self.assertIn("concerns only P2.", prompt)
            self.assertIn("- also ", prompt)
            self.assertNotIn("+ high", prompt)
            self.assertEqual(self.held()[comment]["change"], old)
            self.assertEqual(list(self.drafts()["fitted"][old]), [a, b])
        for wrong in (None, [], [c], [a, a], [None], [b, c], b):
            with self.subTest(wrong=wrong), self.assertRaises(r.UserError):
                self.ask("No.", comment, text="Here.", change=old, places=wrong)
        change = ask(edits(replace))[0]["proposals"][0]
        self.assertEqual(change["rewrite_places"], [b])
        self.assertEqual(self.room.data["messages"][-2]["book"]["keys"], [b])
        self.restart()
        self.assertEqual({i: list(v) for i, v in self.drafts()["fitted"].items()}, {old: [a], change["id"]: [b], other: [c]})
        self.assertFalse(self.current())
        with self.assertRaises(r.UserError):
            ask(edits(replace))

    def test_all_places_of_a_follow_up_preserve_linked_edits_and_leave_the_rest_alone(self):
        a, b, c = [v["key"] for v in self.blocks[:3]]
        first, second = [v["text"] for v in self.blocks[:2]]
        edits = lambda parts: "Done.\n```edits\n" + parts + "```"
        remove = self.edit("C1", 1, first)
        join = self.edit("C1", 2, second, first + " " + second)
        cut = self.edit("C1", 3, "which is long, ")
        old = self.ask(edits(remove + join + cut), text="Combine.", seen=[a, c])[0]["proposals"][0]["id"]
        ask = lambda parts, keys: self.ask(edits(parts), text="Improve.", change=old, places=keys)
        with self.assertRaises(r.UserError):
            ask(remove, [a])
        message, _ = ask(remove, [a, b])
        self.assertIn("linked places", message["text"])
        self.assertEqual(list(self.drafts()["fitted"][old]), [a, b, c])
        self.assertNotIn("proposals", ask(remove + join, [c])[0])
        message, prompt = ask(remove + self.edit("C1", 2, second, first + " We observed drift.") + cut, [a, b, c])
        self.assertIn("P1 and P2 belong together", prompt)
        change = message["proposals"][0]
        self.assertEqual(change["rewrite_places"], [a, b, c])
        self.assertEqual(list(self.drafts()["fitted"]), [change["id"]])
        self.assertFalse(self.current())

    def test_scoped_follow_up_cannot_revive_a_place_accepted_in_another_chat(self):
        comment = self.add("Be precise.", self.part(0, "large"))
        old = self.ask("Edited.\n```edits\n" + self.edit("C1", 1, "large", "high") + "```", comment)[0]["proposals"][0]["id"]
        other = self.app.rooms[self.app.new_room(str(self.p))]
        def late(*args):
            self.decide(True, old, room=other)
            return "Alternative.\n```edits\n" + self.edit("C1", 1, "large", "substantial") + "```"
        self.room._call = late
        self.room.paper("book-send", dict(change=old, comments=[comment], places=[self.blocks[0]["key"]],
                                          text="Improve.", agent="gpt", draft=self.room.drafts.version))
        self.room.worker.join(10)
        self.assertIn("places changed", self.room.data["messages"][-1]["text"])
        self.assertIn("high", self.current()[0])
        self.assertFalse(self.drafts()["pending"])
        self.assertFalse(self.held())

    def test_a_follow_up_can_withdraw_places_or_leave_all_of_them(self):
        one = self.add("Tighten.", self.part(0, "large"))
        a, b, c = [v["key"] for v in self.blocks[:3]]
        first = "Done.\n```edits\n" + self.edit("C1", 1, "large", "high") + self.edit("C1", 2, "also ") + "```"
        old = self.ask(first, one)[0]["proposals"][0]["id"]
        word = self.blocks[2]["text"].split()[0]
        new = self.ask("Also there.\n```edits\n" + self.edit("C1", 3, word, "Indeed") + "```", one, change=old, text="There too.")[0]["proposals"][0]["id"]
        self.assertEqual({i: list(v) for i, v in self.drafts()["fitted"].items()}, {old: [a, b], new: [c]})
        # Its original words in both halves take a suggestion back.
        last = self.ask("Changed.\n```edits\n" + self.edit("C1", 1, "large", "strong") + self.edit("C1", 2, "also ", "also ") + "```",
                        one, change=old, text="Leave the second as it was.")[0]["proposals"][0]["id"]
        self.assertEqual({i: list(v) for i, v in self.drafts()["fitted"].items()}, {new: [c], last: [a]})
        self.decide(False, new)
        self.assertEqual(self.held()[one]["change"], last)
        self.decide(False, last)
        self.assertEqual(self.held()[one]["state"], "open")

    def test_comments_are_shared_kept_and_checked(self):
        other = self.app.rooms[self.app.new_room(str(self.p))]
        events = other.subscribe()
        self.addCleanup(other.unsubscribe, events)
        self.assertEqual(json.loads(events.get_nowait())["room"]["comments"], [])
        one = self.add("Too vague.", self.part(0, "large"))
        told = json.loads(events.get_nowait())
        self.assertEqual((told["type"], [c["text"] for c in told["comments"]]), ("comments", ["Too vague."]))
        two = self.add("One paragraph?", self.part(0, "in every scan."), self.part(1, "We also saw drift."))
        self.add("Say how large.", self.part(0, "large"), id=one)
        self.assertEqual([c["text"] for c in self.held().values()], ["Say how large.", "One paragraph?"])
        self.restart()
        self.assertEqual(set(self.held()), {one, two})
        self.assertEqual(stat.S_IMODE((self.app.home/"comments.json").stat().st_mode), 0o600)
        kept = self.held()[two]
        self.room.paper("book-comment", {"id": two, "remove": True})
        self.assertEqual(set(self.held()), {one})
        self.add(kept["text"], *kept["parts"], id=two)  # Undo
        self.assertEqual(self.held()[two]["parts"], kept["parts"])
        good = self.part(0, "large")
        for bad in (dict(text=" "), dict(text="x"*4001), dict(path="latex/main.tex"), dict(path="../secret.tex"), dict(parts=[]),
                    dict(parts=[dict(good, span=[5, 5])]), dict(parts=[dict(good, text="")]), dict(parts="x"), dict(id="../x")):
            with self.assertRaises(r.UserError):
                self.room.paper("book-comment", dict(dict(path=self.INTRO, parts=[good], text="Fine"), **bad))
        self.assertEqual(len(self.held()), 2)

    def turns(self, *replies):
        """Models that answer one after the other, each when it is told to."""
        calls = []
        class Call:
            def __init__(self, reply):
                self.reply, self.started, self.go = reply, threading.Event(), threading.Event()
        steps = [Call(reply) for reply in replies]
        def answer(agent, stage, upto, extra, turn):
            call = steps[len(calls)]
            calls.append(call)
            call.agent, call.stage, call.reading = agent, stage, turn.reading
            call.prompt = turn.reading and "\n\n".join(make(turn.reading, "/table") for make in (r.comments.material, r.comments.task))
            call.started.set()
            call.go.wait(10)
            if self.room.stop_flag.is_set():
                raise r.Stopped()
            if isinstance(call.reply, Exception):
                raise call.reply
            return call.reply
        self.room._call = answer
        return steps

    def submit(self, *ids, **more):
        self.room.paper("book-send", dict(dict(comments=list(ids), agent="gpt", draft=self.room.drafts.version), **more))

    def test_comments_sent_during_an_answer_wait_and_all_changes_come_together(self):
        one = self.add("Give a number.", self.part(0, "is large"))
        first, second = self.turns("Done.\n```edits\n" + self.edit("C1", 1, "is large", "is 3\\%") + "```",
                                   "**1.** Shorter.\n\n**2.** Clearer.\n```edits\n" + self.edit("C1", 2, "We also saw drift.", "It drifts.") +
                                   self.edit("C2", 3, ", which is long,") + "```")
        self.submit(one)
        self.assertTrue(first.started.wait(5))
        self.assertIsNone(self.room.view()["batch"])
        two = self.add("Shorter.", self.part(1, "We also saw drift."))
        self.submit(two, draft="an older one")  # The text on screen may be older. The answer uses the draft as it is then.
        three = self.add("Clearer.", self.part(2, "which is long,"))
        self.submit(three, text="Keep it brief.")
        self.room.send("Is this enough?", "ask", ["gpt"], 1)
        self.assertEqual([self.held()[i].get("queued") for i in (one, two, three)], [None, True, True])
        with self.assertRaisesRegex(r.UserError, "being answered"):
            self.room.paper("book-comment", dict(id=two, remove=True))
        with self.assertRaisesRegex(r.UserError, "comments changed"):
            self.submit(two)
        before = self.drafts()
        batch = self.room.view()["batch"]
        first.go.set()
        self.assertTrue(second.started.wait(5))
        # The first change is ready, but nobody is asked to look at it yet.
        mine = self.held()[one]
        self.assertEqual((mine["state"], mine["held"], self.held()[two]["queued"]), ("changed", True, False))
        reply = self.room.data["messages"][-1]
        ready = reply["proposals"][0]["id"]
        self.assertEqual((reply["batch"], self.room.view()["batch"], bool(batch)), (batch, batch, True))
        during = self.drafts()
        self.assertEqual((during["pending"], during.get("fitted", {}), self.app.overview()["waiting"]), ({}, {}, []))
        self.assertNotIn(ready, [m["id"] for m in during["history"]])
        self.assertEqual([call.stage for call in (first, second)], ["rewrite", "rewrite"])
        self.assertIn("already suggested. The draft does not have them yet:\n[P1]\n- is large\n+ is 3\\%", second.prompt)
        self.assertIn("## C1 · P2", second.prompt)
        self.assertIn("## C2 · P4", second.prompt)
        self.assertNotIn("Give a number.", second.prompt.split("The comments\n\n")[1])
        second.go.set()
        self.room.worker.join(10)
        self.assertIsNone(self.room.busy)
        last = self.room.data["messages"][-1]
        self.assertEqual([m["who"] for m in self.room.data["messages"]], ["user"]*4 + ["gpt"]*2)  # One answer to all that waited.
        self.assertEqual((last["batch"], last["asks"]), (batch, [m["id"] for m in self.room.data["messages"][1:3]]))
        after = self.drafts()
        ids = [ready, *(p["id"] for p in last["proposals"])]
        self.assertEqual((sorted(after["pending"].values()), len(ids)), (sorted(ids), 3))
        self.assertNotEqual(after["version"], during["version"])
        # A page that was open all the time gets the whole history again, and only new records from then on.
        again = self.room.paper("book-drafts", dict(draft=during["version"]))
        self.assertTrue(not again["append"] and {*ids} <= {m["id"] for m in again["history"]})
        self.assertTrue(self.room.paper("book-drafts", dict(draft=after["version"]))["append"])
        self.assertEqual([(w["kind"], w["count"]) for w in self.app.overview()["waiting"]], [("changes", 3)])
        self.assertEqual([self.held()[i]["held"] for i in (one, two, three)], [False]*3)
        self.assertEqual(self.decide(True, *ids), {"done": 3, "unfit": 0})
        self.assertEqual(self.held(), {})
        self.assertTrue(self.current()[0].startswith("The noise is 3\\%."))
        self.assertEqual(self.current()[1], "It drifts.")
        self.assertEqual(before["pending"], {})

    def test_waiting_comments_survive_a_failure_and_a_stop(self):
        one, two, three = (self.add(text, self.part(n, words)) for text, n, words in
                           (("A number.", 0, "is large"), ("Shorter.", 1, "We also saw drift."), ("Clearer.", 2, "which is long,")))
        change = "Done.\n```edits\n" + self.edit("C1", 2, "We also saw drift.", "It drifts.") + "```"
        steps = self.turns(r.AgentError("No quota."), change, "Never said.")
        self.submit(one)
        self.assertTrue(steps[0].started.wait(5))
        self.submit(two)
        steps[0].go.set()  # The answer fails. The next comment gets its turn all the same.
        self.assertTrue(steps[1].started.wait(5))
        self.submit(three)
        steps[1].go.set()
        self.assertTrue(steps[2].started.wait(5))
        self.assertEqual(self.drafts()["pending"], {})
        self.room.stop()
        steps[2].go.set()
        self.room.worker.join(10)
        # What was finished before the stop can be reviewed. The others can be sent again.
        self.assertEqual({i: c["state"] for i, c in self.held().items()}, {one: "open", two: "changed", three: "open"})
        self.assertEqual(len(self.drafts()["pending"]), 1)
        self.assertEqual((self.room.busy, self.room.queue, self.room.batch), (None, [], None))
        # The service ended in the middle of a batch: nothing stays hidden.
        with self.room.lock:
            self.room.mark_comments({two: dict(held=True), three: dict(state="sent", queued=True)})
        self.restart()
        self.assertEqual({c["state"] for c in self.held().values()} | {k for c in self.held().values() for k in c if k in ("held", "queued")}, {"open", "changed"})
        self.assertEqual(len(self.drafts()["pending"]), 1)

    def test_what_waits_goes_to_whoever_it_was_meant_for(self):
        one, two = self.add("A number.", self.part(0, "is large")), self.add("Shorter.", self.part(1, "We also saw drift."))
        steps = self.turns("Reading.", "**1.** Fine.", "**1.** Fine too.", "Done.\n```edits\n" + self.edit("C1", 1, "is large", "is 3\\%") + "```", "Yes.")
        for step in steps:
            step.go.set()
        steps[0].go.clear()
        self.room.send("What is noise?", "ask", ["gpt"], 1)  # An ordinary answer runs.
        self.assertTrue(steps[0].started.wait(5))
        self.submit(two, targets=["claude", "gpt"], agent=None)
        self.submit(one)
        self.room.send("Do you agree?", "ask", ["claude"], 1)
        self.assertEqual((self.held()[two]["state"], self.held()[one]["state"]), ("open", "sent"))
        steps[0].go.set()
        self.room.worker.join(10)
        said = [(m["who"], m["stage"]) for m in self.room.data["messages"] if m["who"] != "user"]
        self.assertEqual(said[0], ("gpt", "answer"))
        self.assertEqual(sorted(said[1:3]), [("claude", "paired_answer"), ("gpt", "paired_answer")])
        self.assertEqual(said[3:], [("gpt", "rewrite")])  # Claude saw the short question together with the comments for both.
        asks = {m["stage"]: m.get("asks") for m in self.room.data["messages"] if m["who"] != "user"}
        sent = [m["id"] for m in self.room.data["messages"] if m["who"] == "user"]
        self.assertEqual((asks["answer"], asks["paired_answer"], asks["rewrite"]), (None, [sent[1]], [sent[2]]))
        self.assertEqual({i: c["state"] for i, c in self.held().items()}, {one: "changed", two: "open"})
        # A question for the other model gets its own answer.
        more = self.turns("Done.", "Done.", "I do.")
        three, four = self.add("Odd.", self.part(2, "which is long,")), self.add("Why?", self.part(3, "5\\%"), path=self.RESULTS)
        self.submit(three)
        self.assertTrue(more[0].started.wait(5))
        self.submit(four)
        self.room.send("Do you agree?", "ask", ["claude"], 1)
        for step in more:
            step.go.set()
        self.room.worker.join(10)
        self.assertEqual([(call.agent, call.stage) for call in more], [("gpt", "rewrite"), ("gpt", "rewrite"), ("claude", "answer")])

    def test_a_waiting_message_is_new_to_the_model_that_answers_it(self):
        one, two = self.add("A number.", self.part(0, "is large")), self.add("Shorter.", self.part(1, "We also saw drift."))
        prompts, started, go = [], threading.Event(), threading.Event()
        def run(provider, cwd, prompt, session, turn, *rest):
            prompts.append(prompt)
            turn.session = "session"
            started.set()
            go.wait(10)
            return "Done."
        with patch.object(r, "run_turn", side_effect=run):
            self.submit(one, text="First wish.")
            self.assertTrue(started.wait(5))
            self.submit(two, text="Second wish.")
            go.set()
            self.room.worker.join(10)
        self.assertEqual([("First wish." in p, "Second wish." in p) for p in prompts], [(True, False), (False, True)])
        self.assertEqual(prompts[1].count("We also saw drift."), 2)  # In the draft and with its comment, not in the record as well.

    def test_one_turn_answers_every_comment_and_each_change_is_decided_alone(self):
        source = (self.p/self.INTRO).read_text()
        term = self.add("Call it scatter everywhere.", self.part(0, "noise"))
        size = self.add("Give a number.", self.part(0, "is large"))
        why = self.add("Is this needed?", self.part(1, "We also saw drift."))
        last = self.add("Shorter.", self.part(2, "which is long,"))
        far = self.add("Exact?", self.part(3, "5\\%"), path=self.RESULTS)
        reply, prompt = self.ask("**1, 3–5.** Done.\n\n```edits\n" + self.edit("C1", 1, "The noise is", "The scatter is") +
            self.edit("C1", 1, "The noise \\cite{a} hides the\nsignal in", "The scatter \\cite{a} hides the signal in") +
            self.edit("C1", 4, "The noise fell", "The scatter fell") + self.edit("C2", 1, "large", "3\\%") +
            self.edit("C4", 3, ", which is long,") + self.edit("C5", 4, "6\\%", "5.1\\%") + "```",
            far, last, why, size, term, text="Keep it brief.")
        self.assertIn("[P1] ¶1\nThe noise is large. The noise \\cite{a} hides the signal\nin every scan.", prompt)
        table = self.room.table(r.comments.prepare(self.p, [], self.room.drafts, dict(text="?", seen=[self.blocks[0]["key"]]*2))["extra"]["pages"])
        self.assertIn("[P3] TeX of Equation\n\\begin{equation}", (table/self.INTRO).read_text())
        self.assertIn("## C1 · P1\nMarked text:\nnoise\nComment:\nCall it scatter everywhere.", prompt)
        self.assertIn("## C5 · P5", prompt)
        self.assertEqual(self.room.data["messages"][-2]["text"], "Keep it brief.")
        self.assertEqual(reply["text"], "**1, 3–5.** Done.")
        self.assertIn("starts with its number in bold" if len(reply["answers"]) > 1 else "without a number", prompt)
        self.assertNotIn("comments", reply)
        self.assertEqual([c["id"] for c in self.room.data["messages"][-2]["comments"]], [term, size, why, last, far])
        self.assertEqual([self.held()[i]["state"] for i in (term, size, last, far)], ["changed", "changed", "changed", "open"])
        self.assertNotIn(why, self.held())  # Answered, so it is done.
        self.assertIn("did not fit", self.held()[far]["note"])
        self.assertEqual(reply["proposals"][0]["book"]["label"], "First · ¶1 +1")
        first, second, third = [p["id"] for p in reply["proposals"]]
        waiting = self.drafts()
        self.assertEqual(list(waiting["fitted"]), [first, second, third])
        self.assertEqual(waiting["fitted"][second], {self.blocks[0]["key"]: self.blocks[0]["text"].replace("large", "3\\%")})
        self.assertEqual([(w["kind"], w["count"]) for w in self.app.overview()["waiting"]], [("changes", 3)])
        # Two changes touch the same paragraph. Either can go in without the other.
        self.decide(True, second)
        after = self.drafts()
        self.assertEqual(list(after["fitted"]), [first, third])
        self.assertEqual(after["fitted"][first][self.blocks[0]["key"]],
            "The scatter is 3\\%. The scatter \\cite{a} hides the signal in every scan.")
        self.assertNotIn(size, self.held())
        self.decide(False, third)
        self.assertEqual(self.held()[last]["state"], "open")
        self.restart()
        self.assertEqual(self.decide(True, first), {"done": 1, "unfit": 0})
        self.assertEqual(self.current()[0], "The scatter is 3\\%. The scatter \\cite{a} hides the signal in every scan.")
        self.assertEqual(self.current()[3], "The scatter fell by 5\\%.")
        self.assertNotIn("fitted", self.drafts())
        with self.assertRaises(r.UserError):
            self.decide(True, first)
        handoff = self.room.paper("book-copy", dict(draft=self.room.drafts.version, base=self.room.data["messages"][-1]["id"]))["text"]
        self.assertEqual(handoff.count("[Original]"), 2)
        self.assertIn("The scatter fell by", handoff)
        self.assertEqual((self.p/self.INTRO).read_text(), source)
        # Edited after the discard and sent again, the model sees what was turned down.
        self.add("Drop the clause but keep the comma.", self.part(2, "which is long,"), id=last)
        _, again = self.ask("**1.** No.", last)
        self.assertIn("Earlier suggestion, not accepted:\n- , which is long,\n+ (deleted)", again)

    def undo(self, change, room=None):
        room = room or self.room
        return room.paper("book-undo", dict(change=change, draft=room.drafts.version))

    def test_a_decision_can_be_undone(self):
        words = {n: b["text"] for n, b in enumerate(self.blocks)}
        size, term = self.add("Give a number.", self.part(0, "is large")), self.add("Call it scatter.", self.part(0, "noise"))
        reply, _ = self.ask("**1–2.** Done.\n```edits\n" + self.edit("C2", 1, "large", "3\\%") + self.edit("C1", 1, "The noise is", "The scatter is") +
                            self.edit("C1", 3, "A last thought, which is long, ends here.") + self.edit("C1", 4, "The noise fell", "The scatter fell") + "```", size, term)
        second, first = [p["id"] for p in reply["proposals"]]
        self.decide(True, first)
        self.decide(True, second)  # In two files, with a deletion.
        now = {n: text for n, text in self.current().items()}
        self.assertEqual(sorted(now), [0, 2, 3])
        self.assertFalse(self.held())
        count = len(self.room.data["messages"])
        with self.assertRaisesRegex(r.UserError, "later change builds"):
            self.undo(first)
        with self.assertRaisesRegex(r.UserError, "already undone"):
            self.undo("0" * 12)
        with self.assertRaises(r.UserError):
            self.room.paper("book-undo", dict(change=second, draft="old"))
        self.assertEqual(count, len(self.room.data["messages"]))
        # All its places at once. The change waits again with its comment, also after a restart.
        self.assertEqual(self.undo(second)["change"], second)
        for _ in range(2):
            self.assertEqual(self.current(), {0: words[0].replace("large", "3\\%")})
            waiting = self.drafts()
            self.assertEqual({i: len(fit) for i, fit in waiting["fitted"].items()}, {second: 3})
            self.assertNotIn(self.blocks[2]["key"], [b["key"] for ch in self.room.paper("book", {})["chapters"] for b in ch["blocks"] if b.get("deleted")])
            held = self.held()[term]
            self.assertEqual((held["state"], held["change"], held["text"], held["parts"]), ("changed", second, "Call it scatter.", [self.part(0, "noise")]))
            self.restart()
        self.assertIn("undid the decision", self.room.history_message(self.room.data["messages"][-1])["text"])
        # Accepted once more it has the same words, and the other one can follow it back.
        self.decide(True, second)
        self.assertEqual(self.current(), now)
        self.assertFalse(self.held())
        self.undo(second)
        self.undo(first)
        self.assertEqual(self.current(), {})
        self.assertEqual(sorted(self.drafts()["fitted"]), sorted([first, second]))
        self.assertEqual({c["state"] for c in self.held().values()}, {"changed"})
        with self.assertRaises(r.UserError):
            self.undo(first)
        # A discarded change can come back as well, as long as no newer one took its place.
        self.decide(False, first)
        self.assertEqual(self.held()[size]["state"], "open")
        self.undo(first)
        self.assertEqual(self.held()[size]["state"], "changed")
        self.decide(False, first)
        again, _ = self.ask("**1.** Done.\n```edits\n" + self.edit("C1", 1, "large", "small") + "```", size)
        with self.assertRaisesRegex(r.UserError, "newer change"):
            self.undo(first)
        # Words that are in the paper stay there.
        third = again["proposals"][0]["id"]
        self.decide(True, third)
        source = self.p/self.INTRO
        source.write_text(source.read_text().replace("large", "small"))
        self.drafts()
        self.assertEqual(self.current(), {})
        with self.assertRaisesRegex(r.UserError, "already in the paper"):
            self.undo(third)

    def test_an_edit_by_hand_and_a_split_can_be_undone(self):
        drift = self.blocks[1]
        self.room.paper("book-edit", dict(path=self.INTRO, at=drift["key"], was=drift["text"], text="We also saw drift. It was small."))
        hand = self.room.data["messages"][-1]["id"]
        self.undo(hand)
        self.assertEqual(self.current(), {})
        self.assertFalse(self.drafts()["pending"])
        self.assertIn("earlier words", self.room.history_message(self.room.data["messages"][-1])["text"])
        split = self.add("Two paragraphs.", self.part(0, "large. The"))
        reply, _ = self.ask("**1.** Done.\n```edits\n" + self.edit("C1", 1, "large. The", "large.\n\nThe") + "```", split)
        change = reply["proposals"][0]["id"]
        self.decide(True, change)
        shown = lambda: [b["key"] for ch in self.room.paper("book", {})["chapters"] for b in ch["blocks"] if b["kind"] == "prose" and "source" not in b]
        children = shown()[:2]
        self.assertEqual(len(shown()), 5)
        # A change to one of the two halves builds on the split.
        half = next(b for ch in self.room.paper("book", {})["chapters"] for b in ch["blocks"] if b["key"] == children[0])
        self.room.paper("book-edit", dict(path=self.INTRO, at=half["key"], was=half["text"], text="The noise is huge."))
        with self.assertRaisesRegex(r.UserError, "later change builds"):
            self.undo(change)
        self.undo(self.room.data["messages"][-1]["id"])
        self.undo(change)
        self.assertEqual(shown(), [b["key"] for b in self.blocks])
        self.assertEqual(list(self.drafts()["fitted"]), [change])

    def test_a_comment_can_change_an_equation_and_a_title(self):
        (self.p/self.RESULTS).write_text("\\chapter{Second}\n\\paragraph{Noise levels.}\nThe noise fell by 5\\%.\n")
        blocks = [b for ch in self.room.paper("book", {})["chapters"] for b in ch["blocks"] if b["kind"] == "prose"]
        equation, title = next(b for b in blocks if "source" in b), next(b for b in blocks if "lead" in b)
        whole = lambda b, **more: dict(key=b["key"], span=[0, len(b["text"])], text=b["text"], **more)
        one = self.add("Use p for the momentum.", whole(equation, shown="Equation"))
        two = self.add("Name the effect.", whole(title), path=self.RESULTS)
        self.assertEqual("Equation", self.held()[one]["parts"][0]["shown"])
        change = lambda who, place, old, new: f"[{who} P{place}]\n<<<<<<<\n{old}\n=======\n{new}\n>>>>>>>\n"
        # A change that opens something without closing it, or adds a line to a title, is not taken.
        reply, prompt = self.ask("**1.** Done.\n**2.** Done.\n```edits\n" + change("C1", 3, "E=mc^2", "E=\\frac{m c^2") + change("C2", 5, "Noise levels.", "Less\n\nnoise.") + "```", one, two)
        self.assertFalse(reply.get("proposals"))
        self.assertIn("[P3] TeX of Equation\n\\begin{equation}", prompt)
        self.assertIn("[P5] Title of the next paragraph\nNoise levels.", prompt)
        self.assertIn("Marked text, as it is printed:\nEquation", prompt)
        reply, _ = self.ask("**1.** Done.\n**2.** Done.\n```edits\n" + change("C1", 3, "E=mc^2", "E^2=p^2c^2+m^2c^4") + change("C2", 5, "Noise levels.", "Less noise.") + "```", one, two)
        self.assertEqual(2, len(reply["proposals"]))
        # A title goes with its text, and what is needed of it moves on.
        three = self.add("Not worth a title.", whole(title), path=self.RESULTS)
        other, _ = self.ask("**1.** Merged.\n```edits\n" + change("C1", 5, "Noise levels.", "").replace("=======\n\n", "=======\n") + change("C1", 4, "ends here.", "ends here. The noise fell.") + "```", three)
        self.assertEqual("", other["proposals"][0]["revisions"][title["key"]])
        self.decide(False, other["proposals"][0]["id"])
        new = equation["text"].replace("E=mc^2", "E^2=p^2c^2+m^2c^4")
        drafts = self.drafts()
        self.assertEqual({new, "Less noise."}, {w for fit in drafts["fitted"].values() for w in fit.values()})
        self.assertIn(new, drafts["drawn"])
        self.decide(True, *[p["id"] for p in reply["proposals"]])
        note = self.room.paper("book-copy", dict(base=self.room.data["messages"][-1]["id"], draft=self.room.drafts.version))["text"]
        self.assertIn(new, note)
        self.assertIn("[Replacement]\n\\paragraph{Less noise.}", note)

    def test_changes_are_refused_only_when_the_paper_would_break(self):
        labelled = "\\begin{equation}\nE=mc^2 \\label{eq:e}\n\\end{equation}"
        file = self.p/self.INTRO
        file.write_text(file.read_text().replace("\\begin{equation}\nE=mc^2\n\\end{equation}", labelled))
        (self.p/self.RESULTS).write_text("\\chapter{Second}\nThe noise fell by 5\\%, see Eq.~\\ref{eq:e}.\n\n\\noindent It stayed low.\n")
        blocks = [b for ch in self.room.paper("book", {})["chapters"] for b in ch["blocks"] if b["kind"] == "prose"]
        whole = lambda b: dict(key=b["key"], span=[0, len(b["text"])], text=b["text"])
        change = lambda place, old, new: f"[C1 P{place}]\n<<<<<<<\n{old}\n=======\n{new}{chr(10) if new else ''}>>>>>>>\n"
        one = self.add("Change it.", whole(blocks[2]))
        def ask(*edits):
            reply, prompt = self.ask("Done.\n```edits\n" + "".join(edits) + "```", one)
            if reply.get("proposals"):
                self.decide(False, reply["proposals"][0]["id"])
                return None, prompt
            return self.held()[one]["note"], prompt
        new = "\\begin{align}\np &= mv \\label{eq:p}\n\\end{align}"
        for edits in ([change(3, labelled, labelled.replace("{equation}", "{align}"))],  # Another kind of equation.
                      [change(3, labelled, ""), change(5, ", see Eq.~\\ref{eq:e}", "")],  # Together with what refers to it.
                      [change(3, "eq:e", "eq:energy"), change(5, "eq:e", "eq:energy")],
                      [change(2, "We also saw drift.", "We also saw drift.\n\n" + new + "\n\nIt was slow.")],
                      [change(2, "We also saw drift.", "We also saw drift.\n" + new)],
                      [change(2, "We also saw drift.", "\\paragraph{Drift.}\nWe also saw drift.")],
                      [change(6, "\\noindent It stayed low.", "")]):
            self.assertIsNone(ask(*edits)[0], edits)
        for edits, why in (([change(3, labelled, "")], "still refer to the label eq:e"), ([change(3, "eq:e", "eq:x")], "still refer to the label eq:e"),
                           ([change(2, "drift.", "drift.\n" + new.replace("eq:p", "eq:e"))], "eq:e exists already"),
                           ([change(2, "drift.", "\\emph{drift.")], "open"), ([change(2, "drift.", "drift.\n\\begin{align}\na")], "open"),
                           ([change(2, "We also", "\\section{Drift}\nWe also")], "heading to the contents"), ([change(2, "no such words here", "x")], "not there")):
            note, _ = ask(*edits)
            self.assertIn(why, note)
        self.assertIn("Your last change for this comment was not taken over: It quotes words", ask(change(2, "drift.", "noise."))[1])
        # A new equation between blank lines is a block of its own once it is in the source.
        reply, _ = self.ask("Done.\n```edits\n" + change(2, "We also saw drift.", "We also saw drift.\n\n" + new + "\n\nIt was slow.") + "```", one)
        self.decide(True, reply["proposals"][0]["id"])
        self.assertIn(new, self.drafts()["drawn"])
        note = self.room.paper("book-copy", dict(base=self.room.data["messages"][-1]["id"], draft=self.room.drafts.version))["text"]
        file.write_text(file.read_text().replace("We also saw drift.", note.split("[Replacement]\n")[1].strip()))
        self.assertEqual({}, self.room.paper("book", {})["drafts"]["saved"])
        texts = [b["text"] for ch in self.room.paper("book", {})["chapters"] for b in ch["blocks"]]
        self.assertEqual((texts.count(new), texts.count("It was slow.")), (1, 1))  # Not once more from the draft.
        # By hand the same holds.
        blocks = [b for ch in self.room.paper("book", {})["chapters"] for b in ch["blocks"] if b["kind"] == "prose"]
        equation = next(b for b in blocks if b["text"] == labelled)
        edit = lambda b, text: self.room.paper("book-edit", dict(path=self.INTRO, at=b["key"], was=b["text"], text=text))
        with self.assertRaisesRegex(r.UserError, "still refers to eq:e"):
            edit(equation, "")
        edit(blocks[0], blocks[0]["text"] + "\n\n\\begin{equation*}\nq\n\\end{equation*}")

    def test_an_answer_settles_a_comment_and_silence_does_not(self):
        one, two, three = [self.add(t, self.part(0, "large")) for t in ("What is this?", "And this?", "Shorter.")]
        reply, prompt = self.ask("**1.** Drift.\n\n**3.** Kept, it has 2 numbers.", one, two, three)
        self.assertIn("Every comment asks for a better text, also a question", prompt)
        self.assertEqual({i: c["note"] for i, c in self.held().items()}, {two: r.comments.SILENT})
        self.assertEqual(reply["answers"], [{"id": one}, {"id": two, "note": r.comments.SILENT}, {"id": three}])
        # The message keeps what is needed to open a settled comment again.
        kept = self.room.data["messages"][-2]["comments"][0]
        self.add(kept["text"], *kept["parts"], id=one, path=kept["path"])
        self.assertEqual(self.held()[one]["state"], "open")
        # One comment needs no number, whatever a model calls it. Without any number nobody can tell what is missing.
        self.assertEqual(self.ask("**C1.** It is drift.", one)[0]["text"], "It is drift.")
        self.assertEqual(r.comments.silent("All done.", 3), [])
        self.assertEqual(r.comments.silent("- **C1 和 2.** 改了 3 处。\n- **4–6.** Same.", 7), [3, 7])
        # Older versions kept answered comments. What the author still sees there is open again.
        self.app.keep_comments(self.room, [dict(self.held()[two], state="answered", back="open")])
        self.restart()
        self.assertEqual(self.held()[two]["state"], "open")

    def test_many_changes_are_accepted_at_once_and_an_overlap_stays_open(self):
        ids = [self.add("Wordy.", self.part(0, "is large. The noise")), self.add("Vague.", self.part(0, "large")), self.add("Later.", self.part(1, "drift")),
               self.add("Which one?", self.part(2, "thought"))]
        reply, _ = self.ask("Done.\n```edits\n" + self.edit("C1", 1, "is large. The noise", "is loud and") + self.edit("C2", 1, "large", "5 dB") +
                            self.edit("C3", 2, "drift", "a drift") + self.edit("C4", 3, "thought", "point") + "```", *ids)
        heard = []
        self.room.broadcast = lambda clients, event: heard.append(event["type"])
        before = len(self.room.data["messages"])
        with patch.object(self.room, "save", wraps=self.room.save) as save:
            proposals = [p["id"] for p in reply["proposals"]]
            self.assertEqual(self.decide(True, *proposals), {"done": 2, "unfit": 2,
                             "conflicts": {i: "Overlapping changes" for i in proposals[:2]}})
        self.assertEqual((save.call_count, heard.count("draft"), len(self.room.data["messages"]) - before), (1, 1, 2))
        self.assertNotIn(0, self.current())
        self.assertEqual(set(self.drafts()["fitted"]), set(proposals[:2]))
        self.decide(True, proposals[0])
        self.assertIn("The noise is loud and \\cite{a} hides", self.current()[0])
        self.assertEqual({i: c["state"] for i, c in self.held().items()}, {ids[1]: "changed"})  # The page shows it as open.
        self.assertEqual(self.drafts()["fitted"], {})
        with self.assertRaisesRegex(r.UserError, "comment is open again"):
            self.decide(True, reply["proposals"][1]["id"])
        with self.assertRaisesRegex(r.UserError, "already decided"):
            self.decide(True, reply["proposals"][0]["id"])
        again, prompt = self.ask("Done.\n```edits\n" + self.edit("C1", 1, "loud", "5 dB loud") + "```", ids[1])
        self.assertIn("Earlier suggestion, not accepted:", prompt)
        self.decide(True, again["proposals"][0]["id"])
        self.assertEqual(self.held(), {})

    def test_removed_mark_cannot_jump_to_the_other_copy_and_undo_restores_it(self):
        before = self.blocks[0]["text"]
        one = self.add("First occurrence.", self.part(0, "noise"))
        change = self.ask("```edits\n" + self.edit("C1", 1, "noise", "variance") + "```", one)[0]["proposals"][0]["id"]
        for replacement in [before.replace("noise", "sound", 1), before.split(". ", 1)[1]]:
            hand = self.room.paper("book-edit", dict(path=self.INTRO, at=self.blocks[0]["key"], was=before, text=replacement))
            self.assertNotIn(change, self.drafts()["fitted"])
            self.assertTrue(self.held()[one]["parts"][0].get("lost"))
            with self.assertRaisesRegex(r.UserError, "different now"):
                self.decide(True, change)
            self.room.paper("book-undo", dict(change=hand["id"], draft=self.room.drafts.version))
            self.assertIn(change, self.drafts()["fitted"])
            self.assertNotIn("lost", self.held()[one]["parts"][0])

    def test_two_independent_replacements_of_equal_words_share_one_base(self):
        key, before = self.blocks[0]["key"], self.blocks[0]["text"]
        start = before.rindex("noise")
        a = self.add("First.", self.part(0, "noise"))
        b = self.add("Last.", dict(key=key, span=[start, start+5], text="noise"))
        answer = self.edit("C1", 1, "noise", "noise and more noise") + self.edit("C2", 1, "noise", "variance")
        reply, _ = self.ask("```edits\n" + answer + "```", a, b)
        first, second = [m["id"] for m in reply["proposals"]]
        self.assertEqual(self.decide(True, first, second), {"done": 2, "unfit": 0})
        self.assertEqual(self.current()[0], before.replace("noise", "noise and more noise", 1).replace("noise \\", "variance \\"))
        self.room.paper("book-undo", dict(change=second, draft=self.room.drafts.version))
        self.assertEqual(self.current()[0], before.replace("noise", "noise and more noise", 1))

    def test_unicode_comment_moves_by_code_points_and_deleted_words_return_on_undo(self):
        before = "A e\u0301, 🌏, text."
        words, start = "text", before.index("text")
        part = dict(key="k", span=[start, start + len(words)], text=words, context=[before[:start], "."])
        def follow(items, old, new):
            return r.comments.follow(items, [dict(who="system", previous={"k": old}, revisions={"k": new})])
        now = "🌏 " + before
        kept = follow([dict(parts=[part])], before, now)
        shifted = kept[0]["parts"][0]
        self.assertEqual(shifted["span"], [start+2, start+6])
        self.assertEqual(shifted["context"][0], now[:start+2])
        lost = follow(kept, now, "")
        self.assertTrue(lost[0]["parts"][0]["lost"])
        self.assertEqual(follow(lost, "", now), kept)

    def test_quick_edits_are_limited_to_the_mark_even_when_the_quote_is_long(self):
        for n, old in [(2, "drift"), (1, "signal")]:
            ident, _ = self.at_once("```edits\n" + self.edit("C1", n, old, "unrelated") + "```", text="Polish", ask="polish")
            self.assertIn("outside the marked text", self.held()[ident]["note"])
            self.assertFalse(self.drafts()["pending"])
        ident, _ = self.at_once("```edits\n" + self.edit("C1", 1, "is large.", "is high.") + "```", text="Shorten", ask="shorten")
        change = self.room.data["messages"][-1]["proposals"][0]
        self.assertIn(self.held()[ident]["change"], self.drafts()["fitted"])
        reply, _ = self.rewrite(change, "```edits\n" + self.edit("C1", 1, "signal", "another signal") + "```")
        self.assertNotIn("proposals", reply)
        self.assertIn(change["id"], self.drafts()["fitted"])

    def test_scoped_follow_up_keeps_word_limits_without_the_original_comment(self):
        ident, _ = self.at_once("Polished.\n```edits\n" + self.edit("C1", 1, "large", "high") + "```", text="Polish", ask="polish")
        old, key = self.held()[ident]["change"], self.blocks[0]["key"]
        self.room.paper("book-comment", dict(id=ident, remove=True))

        def revise(word, new):
            return self.ask("Revised.\n```edits\n" + self.edit("C1", 1, word, new) + "```",
                            text="Try again.", change=old, places=[key])[0]

        self.assertNotIn("proposals", revise("signal", "another signal"))
        self.assertIn(old, self.drafts()["fitted"])
        change = revise("large", "strong")["proposals"][0]
        self.assertEqual(change["limits"][key], self.part(0, "large")["span"])
        self.assertEqual(list(self.drafts()["fitted"]), [change["id"]])

    def test_duplicate_labels_stop_both_changes_and_are_rechecked_individually(self):
        ids = [self.add("Label.", self.part(n, w)) for n, w in enumerate(["large", "drift"])]
        answer = self.edit("C1", 1, "large", r"large\label{one}") + self.edit("C2", 2, "drift", r"drift\label{one}")
        reply, _ = self.ask("```edits\n" + answer + "```", *ids)
        a, b = [m["id"] for m in reply["proposals"]]
        for order in [(a, b), (b, a)]:
            result = self.decide(True, *order)
            self.assertEqual((result["done"], result["unfit"], set(result["conflicts"])), (0, 2, {a, b}))
            self.assertFalse(self.current())
        self.decide(True, b)
        with self.assertRaisesRegex(r.UserError, "Duplicate label"):
            self.decide(True, a)
        self.assertEqual(len(self.current()), 1)

    def test_same_project_new_selection_invalidates_an_older_reader_even_after_switching_back(self):
        peer = self.app.rooms[self.app.new_room(str(self.p))]
        scope = self.drafts()["scope"]
        old = dict(scope=scope, path=self.INTRO, at=self.blocks[0]["key"], was=self.blocks[0]["text"], text="Changed.")
        (self.p/"other.tex").write_text("\\section{Other}\nDifferent text.")
        peer.paper("book-source", dict(paths=["other.tex"], scope=scope))
        with self.assertRaisesRegex(r.UserError, "selection changed"):
            self.room.paper("book-source", dict(paths=["latex/main.tex"], scope=scope))
        current = peer.paper("book-files", {})["scope"]
        peer.paper("book-source", dict(paths=["latex/main.tex"], scope=current))
        self.restart()
        self.assertNotEqual(scope, self.drafts()["scope"])
        for action in ["book-copy", "book-edit", "book-comment", "book-send", "book-undo", "book-review"]:
            with self.assertRaisesRegex(r.UserError, "selection changed"):
                self.room.paper(action, old)
        self.assertFalse(self.current())

    def test_default_scope_excludes_another_paper_but_reports_a_missing_chapter(self):
        (self.p/"other.tex").write_text("\\section{Other}\nDifferent text.")
        self.room.paper("book-source", dict(paths=["other.tex"]))
        b = next(b for b in self.room.paper("book", {})["chapters"][0]["blocks"] if b["kind"] == "prose")
        self.room.paper("book-edit", dict(path="other.tex", at=b["key"], was=b["text"], text="Revised elsewhere."))
        self.room.paper("book-source", dict(paths=["latex/main.tex"]))
        self.assertFalse(self.drafts()["saved"])
        change = self.room.paper("book-edit", dict(path=self.INTRO, at=self.blocks[0]["key"], was=self.blocks[0]["text"], text="Here."))
        fields = dict(draft=self.room.drafts.version, base=change["id"])
        self.assertNotIn("elsewhere", self.room.paper("book-copy", fields)["text"])
        (self.p/"latex"/"main.tex").write_text("\\input{chapters/results}\n")
        with self.assertRaisesRegex(r.UserError, "missing manuscript files"):
            self.room.paper("book-copy", fields)

    def test_stale_writes_and_sends_cannot_overwrite_or_revive_comments(self):
        peer = self.app.rooms[self.app.new_room(str(self.p))]
        note = dict(id="0123456789ab", intent="create", operation="0123456789abcd", path=self.INTRO,
                    parts=[self.part(0, "large")], text="Old.")
        created = self.room.paper("book-comment", note)
        ident = created["id"]
        self.assertEqual(self.room.paper("book-comment", note), created)
        with self.assertRaisesRegex(r.UserError, "different wording"):
            self.room.paper("book-comment", dict(note, text="Different."))
        mine = dict(note, intent="update", revision=created["revision"], operation="0123456789abce", text="Mine.")
        updated = peer.paper("book-comment", dict(mine, operation="0123456789abcf", text="Another."))
        with self.assertRaisesRegex(r.UserError, "Updated elsewhere"):
            self.room.paper("book-comment", mine)
        with self.assertRaisesRegex(r.UserError, "Updated elsewhere"):
            self.room.paper("book-comment", dict(mine, intent="remove", remove=True))
        with self.assertRaisesRegex(r.UserError, "another device"):
            self.room.paper("book-send", dict(versions={ident: created["revision"]}, comments=[ident], agent="gpt"))
        self.assertEqual(self.held()[ident]["text"], "Another.")
        remove = dict(updated, intent="remove", operation="0123456789abd0", remove=True)
        result = peer.paper("book-comment", remove)
        self.restart()
        self.assertEqual(self.room.paper("book-comment", remove), result)
        with self.assertRaisesRegex(r.UserError, "Deleted elsewhere"):
            self.room.paper("book-comment", mine)
        with self.assertRaisesRegex(r.UserError, "Updated elsewhere"):
            self.room.paper("book-comment", note)
        self.assertFalse(self.held())
        self.room.paper("book-comment", dict(note, intent="restore", operation="0123456789abd1"))
        self.assertNotEqual(self.held()[ident]["revision"], updated["revision"])

    def test_instant_send_receipt_survives_restart_without_a_second_request(self):
        self.room._call = lambda *args: "Answered."
        note = dict(id="abcdef123456", intent="create", operation="123456abcdef", path=self.INTRO,
                    parts=[self.part(0, "large")], text="What does this mean?")
        request = dict(comment=note, operation=note["operation"], targets=["gpt"])
        result = self.room.paper("book-send", request)
        self.room.worker.join(10)
        self.restart()
        self.assertFalse(self.held())
        self.assertEqual(self.room.paper("book-status", request | {"comment": note["id"]})["request"], result["request"])
        self.assertEqual(self.room.paper("book-send", request), result)
        self.assertEqual(len([m for m in self.room.data["messages"] if m["who"] == "user"]), 1)
        with self.assertRaisesRegex(r.UserError, "different content"):
            self.room.paper("book-send", dict(request, targets=["claude"]))

    def test_queued_reviewers_share_the_request_that_was_sent(self):
        steps = self.turns("Answer.", "Review.", "Review.")
        self.room.send("Question.", "ask", ["gpt"], 1)
        self.assertTrue(steps[0].started.wait(5))
        ident = self.add("Original.", self.part(0, "large"))
        self.submit(ident, targets=["gpt", "claude"], agent=None)
        self.add("New wording.", self.part(0, "large"), id=ident)
        for step in steps:
            step.go.set()
        self.room.worker.join(10)
        self.assertEqual([s.reading["asked"][0]["text"] for s in steps[1:]], ["Original."] * 2)
        self.assertEqual(self.held()[ident]["text"], "New wording.")
        first = self.room.table({self.INTRO: "Original."})
        other = self.app.rooms[self.app.new_room(str(self.p))]
        second = other.table({self.INTRO: "New wording."})
        self.assertNotEqual(first, second)
        self.assertEqual((first / self.INTRO).read_text(), "Original.")

    def test_startup_reconciles_a_decision_written_before_comment_save_failed(self):
        ident = self.add("Shorter.", self.part(0, "large"))
        change = self.ask("```edits\n" + self.edit("C1", 1, "large", "big") + "```", ident)[0]["proposals"][0]
        write = r.write_json
        def fail(path, data):
            if path.name == "comments.json":
                raise OSError("Interrupted")
            write(path, data)
        with patch.object(r, "write_json", side_effect=fail), self.assertRaises(OSError):
            self.decide(True, change["id"])
        self.restart()
        self.assertIn("big", self.current()[0])
        self.assertNotIn(ident, self.held())

    def test_paired_hand_edits_validate_before_one_save_and_undo_together(self):
        a, b = [dict(path=self.INTRO, at=item["key"], was=item["text"], text="New words.") for item in self.blocks[:2]]
        with self.assertRaisesRegex(r.UserError, "changed"):
            self.room.paper("book-edit", dict(edits=[a, dict(b, was="Out of date.")]))
        self.assertFalse(self.current())
        with patch.object(self.room, "save", wraps=self.room.save) as save:
            hand = self.room.paper("book-edit", dict(edits=[a, b]))
            self.assertEqual(save.call_count, 1)
        self.assertEqual(set(self.current()), {0, 1})
        self.room.paper("book-undo", dict(change=hand["id"], draft=self.room.drafts.version))
        self.assertFalse(self.current())

    def test_equal_words_keep_their_place_when_the_text_before_them_moves(self):
        text = self.blocks[0]["text"]
        late = text.rindex("noise")
        one = self.add("Shorter.", self.part(0, "The noise is large. "))
        two = self.add("Signal?", dict(key=self.blocks[0]["key"], span=[late, late+5], text="noise"))
        far = self.add("The second e.", dict(key=self.blocks[0]["key"], span=[text.index("every"), text.index("every")+1], text="e"))
        reply, _ = self.ask("Done.\n```edits\n" + self.edit("C1", 1, "The noise is large. ", "Noise, or noise as noise, is large here. ") +
                            self.edit("C2", 1, "noise", "variance") + "```", one, two)
        first, second = (p["id"] for p in reply["proposals"])
        self.decide(True, first)
        span = self.held()[far]["parts"][0]["span"]
        self.assertEqual(self.current()[0][span[0]:].split()[0], "every")
        self.decide(True, second)
        self.assertEqual(self.current()[0].split("here. ")[1], "The variance \\cite{a} hides the signal\nin every scan.")

    def test_a_reply_that_breaks_off_keeps_its_finished_changes(self):
        ids = [self.add("One.", self.part(0, "large")), self.add("Two.", self.part(1, "drift")), self.add("Three.", self.part(2, "thought"))]
        whole = "**1.** a\n**2.** b\n**3.** c\n```edits\n" + self.edit("C1", 1, "is large", "is loud") + self.edit("C2", 2, "drift", "a drift")
        reply, _ = self.ask(whole[:-12], *ids)
        self.assertEqual([p["comments"] for p in reply["proposals"]], [[ids[0]]])
        self.assertEqual([c.get("note") for c in self.held().values()], ["", r.comments.CUT, r.comments.CUT])
        self.assertEqual([c["state"] for c in self.held().values()], ["changed", "open", "open"])
        # The next part of a change is missing, so the change is not whole.
        half = "Done.\n```edits\n" + self.edit("C1", 2, "drift", "a drift") + "[C1 P3]\n<<<<<<<\nthou"
        reply, _ = self.ask(half, ids[1])
        self.assertEqual((reply.get("proposals"), self.held()[ids[1]]["note"]), (None, r.comments.CUT))
        # The connection failed while the model wrote.
        def fails(agent, stage, upto, extra, turn):
            turn.set_text(whole + "[C3 P")
            raise r.AgentError("Connection lost.")
        self.room._call = fails
        self.room.paper("book-send", dict(comments=ids[1:], agent="gpt", draft=self.room.drafts.version))
        self.room.worker.join(20)
        reply = self.room.data["messages"][-1]
        self.assertEqual(reply["status"], "ok")
        self.assertTrue(reply["text"].endswith("The reply broke off. Connection lost."))
        self.assertNotIn("<<<", reply["text"])
        self.assertTrue(self.room.data["failed"]["gpt"])
        # Nothing whole arrived: a plain error, and the comments are open.
        self.room._call = lambda agent, stage, upto, extra, turn: (_ for _ in ()).throw(r.AgentError("Connection lost."))
        self.room.paper("book-send", dict(comments=[ids[2]], agent="gpt", draft=self.room.drafts.version))
        self.room.worker.join(20)
        self.assertEqual((self.room.data["messages"][-1]["status"], self.held()[ids[2]]["state"]), ("error", "open"))
        # Words after the block, or a second block, do no harm.
        reply, _ = self.ask("Done.\n```edits\n" + self.edit("C1", 3, "long", "short") + "```\nThat is all.", ids[2])
        self.assertEqual((reply["text"], len(reply["proposals"])), ("Done.\n\nThat is all.", 1))

    def test_shared_split_deleted_and_broken_changes(self):
        a = self.add("Two paragraphs.", self.part(0, "The noise \\cite{a}"))
        b = self.add("Same place.", self.part(0, "hides"))
        c = self.add("Remove it.", self.part(1, "We also saw drift."))
        d = self.add("Move it up.", self.part(2, "A last thought"))
        reply, _ = self.ask("Done.\n```edits\n" + self.edit("C1+C2", 1, "large. The noise \\cite{a} hides", "large.\n\nIt \\cite{a} covers") +
            self.edit("C3", 2, "We also saw drift.") + self.edit("C4", 3, "A last", "The last") + self.edit("C4", 9, "x", "y") + "```", a, b, c, d)
        both, gone = reply["proposals"]
        self.assertEqual(both["comments"], [a, b])
        self.assertEqual(both["asked"], "Two paragraphs.\nSame place.")
        self.assertEqual([o.get("change") for o in reply["answers"]], [both["id"], both["id"], gone["id"], None])
        self.assertEqual(gone["revisions"], {self.blocks[1]["key"]: ""})
        self.assertEqual(self.decide(True, both["id"], gone["id"]), {"done": 2, "unfit": 0})
        self.assertEqual(set(self.held()), {d})
        chapter = self.room.paper("book-drafts", {"draft": reply["proposals"][0]["id"]})["chapters"][0]["blocks"]
        self.assertEqual([(x["number"], bool(x.get("deleted"))) for x in chapter if x["kind"] == "prose"],
            [("1.1", False), ("1.2", False), ("2", True), ("Equation", False), ("3", False)])
        self.restart()
        texts = [r.comments.Text(self.room.project, self.room.drafts).words(x["key"]) for x in chapter if x["kind"] == "prose" and not x.get("deleted")]
        self.assertEqual(texts[:2], ["The noise is large.", "It \\cite{a} covers the signal\nin every scan."])
        handoff = self.room.paper("book-copy", dict(draft=self.room.drafts.version, base=self.room.data["messages"][-1]["id"]))["text"]
        self.assertIn("[Replacement]\nThe noise is large.\n\nIt \\cite{a} covers", handoff)
        self.assertIn("Delete this paragraph", handoff)
        # A paragraph that was split still holds the comment made before.
        reply, prompt = self.ask("Done.\n```edits\n[C1 P3]\nno arrows\n```", d)
        self.assertNotIn("proposals", reply)
        self.assertEqual(self.held()[d]["state"], "open")
        reply, _ = self.ask("Cut off\n```edits\n[C1 P3]\n<<<<<<<\nA last", d)
        self.assertEqual((reply["text"], self.held()[d]["state"]), ("Cut off", "open"))
        reply, _ = self.ask("Label\n```edits\n" + self.edit("C1", 3, "A last", "A last {") + "```", d)
        self.assertNotIn("proposals", reply)
        self.assertIn("a brace, a $ or an environment open", self.held()[d]["note"])

    def test_stop_failure_rewording_and_replacement(self):
        one = self.add("Shorter.", self.part(0, "large"))
        started, release = threading.Event(), threading.Event()
        def wait(agent, stage, upto, extra, turn):
            turn.set_text("Shortening the sentence.\n```edits\n[C1 P1]\n<<<<<<<\nlarge")
            started.set()
            release.wait(10)
            raise r.Stopped()
        self.room._call = wait
        self.room.paper("book-send", dict(comments=[one], agent="gpt", draft=None))
        self.assertTrue(started.wait(5))
        self.assertEqual(self.held()[one]["state"], "sent")
        for body in (dict(id=one, remove=True), dict(id=one, path=self.INTRO, parts=[self.part(0, "large")], text="New")):
            with self.assertRaisesRegex(r.UserError, "being answered"):
                self.room.paper("book-comment", body)
        two = self.add("Meanwhile.", self.part(1, "drift"))
        with self.assertRaisesRegex(r.UserError, "Wait for the current discussion"):
            self.room.paper("book-send", dict(comments=[two], agent="gpt", change="0"*12, draft=None))
        self.room.paper("book-send", dict(comments=[two], agent="gpt", draft=None))  # It waits for its turn.
        self.assertEqual((self.held()[two]["state"], self.held()[two]["queued"]), ("sent", True))
        self.room.stop()
        with self.assertRaisesRegex(r.UserError, "Still stopping"):
            self.room.paper("book-send", dict(comments=[], text="And?", agent="gpt", draft=None, seen=[self.blocks[0]["key"]]*2))
        release.set()
        self.room.worker.join(10)
        stopped = [m for m in self.room.data["messages"] if m.get("status") == "stopped"]
        self.assertEqual([(m["who"], m["text"]) for m in stopped], [("gpt", "Shortening the sentence.")])
        self.assertNotIn("proposals", stopped[0])
        self.assertEqual({c["state"] for c in self.held().values()}, {"open"})
        self.assertEqual((self.room.queue, self.room.view()["batch"], self.held()[two]["queued"]), ([], None, False))
        for wanted in ([], ["0"*12], [one, one], None):
            with self.assertRaises(r.UserError):
                self.room.paper("book-send", dict(comments=wanted, agent="gpt", draft=None))
        # A newer answer replaces the older change. Rewording a comment keeps its waiting change until then.
        old = self.ask("```edits\n" + self.edit("C1", 1, "large", "big") + "```", one)[0]
        self.assertEqual(old["text"], "The changes are ready to review.")
        self.add("Much shorter.", self.part(0, "large"), id=one)
        self.assertEqual(list(self.drafts()["fitted"]), [old["proposals"][0]["id"]])
        new = self.ask("```edits\n" + self.edit("C1", 1, "The noise is large. ") + "```", one)[0]["proposals"][0]
        self.assertEqual(list(self.drafts()["fitted"]), [new["id"]])
        self.add("Changed my mind.", self.part(0, "large"), id=one)
        self.decide(True, new["id"])
        self.assertEqual((self.held()[one]["state"], self.held()[one]["text"]), ("open", "Changed my mind."))
        _, prompt = self.ask("Fine.", one)
        self.assertIn("Marked text (it has changed since):\nlarge", prompt)

    def test_changes_live_beside_paragraph_revisions_and_source_edits(self):
        one = self.add("Shorter.", self.part(0, "large"))
        change = self.ask("```edits\n" + self.edit("C1", 1, "large", "big") + "```", one)[0]["proposals"][0]
        chapter = self.room.paper("book", {})["chapters"][0]
        where = dict(path=self.INTRO, stamp=chapter["stamp"], at=self.blocks[0]["key"])
        def cursor():
            return dict(where, base=self.room.data["messages"][-1]["id"], draft=self.room.drafts.version)
        key = where["at"]
        whole = self.room.post("gpt", "Revised.", stage="rewrite", status="ok", revisions={key: "The noise is large, as we show."},
                               book=dict(path=self.INTRO, stamp=chapter["stamp"], at=key, keys=[key], label="First · ¶1"))
        waiting = self.drafts()
        self.assertEqual((set(waiting["pending"].values()), list(waiting["fitted"])), ({whole["id"], change["id"]}, [change["id"]]))
        self.room.paper("book-decision", dict(cursor(), proposal=whole["id"], accept=True))
        self.assertEqual(self.drafts()["fitted"][change["id"]], {self.blocks[0]["key"]: "The noise is big, as we show."})
        # The project moved on, and the paragraph has a new key. The change follows its words.
        path = self.p/self.INTRO
        path.write_text(path.read_text().replace(self.blocks[0]["text"], "The noise is large, as we show."))
        self.assertEqual(list(self.drafts()["fitted"][change["id"]].values()), ["The noise is big, as we show."])
        path.write_text(path.read_text().replace("large", "small"))
        self.assertEqual(self.drafts()["fitted"], {})
        self.assertFalse(self.app.overview()["waiting"])
        with self.assertRaisesRegex(r.UserError, "different now"):
            self.decide(True, change["id"])
        self.decide(False, change["id"])
        self.assertEqual(self.held()[one]["state"], "open")


class Harness(Base):
    """Each model comes with its own skills, memory and settings."""
    def test_claude_brings_the_skills_of_its_user_and_project(self):
        for name in ("house-style", "Checks_2", "odd name"):
            folder = self.top/"claude-home"/"skills"/name
            folder.mkdir(parents=True)
            (folder/"SKILL.md").write_text("Rules")
        (self.top/"claude-home"/"skills"/"empty").mkdir()
        (self.p/".claude"/"skills"/"units").mkdir(parents=True)
        (self.p/".claude"/"skills"/"units"/"SKILL.md").write_text("Rules")
        args = r.Claude().command(self.p, None, ["/board"], {})
        self.assertEqual(args[args.index("--allowedTools")+1], "WebSearch,Skill(Checks_2),Skill(house-style),Skill(units)")
        self.assertEqual(json.loads(args[args.index("--settings")+1])["permissions"]["additionalDirectories"],
                         ["/board", str(self.top/"claude-home"/"skills"), str(self.p/".claude"/"skills")])
        alone = r.Claude().command(self.p, None, [], {"alone": True})
        self.assertEqual(alone[alone.index("--tools")+1], "")
        self.assertNotIn("--allowedTools", alone)
        self.assertFalse([a for a in [*args, *r.Codex().command(self.p, None, [], {})] if "compact" in a.lower()])

    def test_condensing_the_memory_is_shown(self):
        for agent, event in ((r.Claude(), {"type": "system", "subtype": "status", "status": "compacting"}),
                             (r.Codex(), {"type": "item.started", "item": {"type": "context_compaction"}})):
            shown = []
            turn = r.Turn(shown.append, {}, {"model": "", "effort": ""})
            agent.parse(event, turn)
            agent.parse({"type": "system", "subtype": "status", "status": None} if agent.key == "claude" else dict(event, type="item.completed"), turn)
            self.assertEqual((turn.steps, shown), (["Condensing its memory"], [{"step": "Condensing its memory"}]))


class Flow(Base):
    def test_sidebar_projects_are_readable_on_new_and_resumed_turns(self):
        other = self.top / "测试 [1], * (docs)"
        other.mkdir()
        path = self.app.add_project(str(other))
        for added in (True, False, True):
            if added:
                self.app.add_project(path)
            else:
                self.app.remove_project(path)
            self.run_it(mode="ask", who=("gpt", "claude"))
            calls = {c["who"]: c for c in self.calls()[-2:]}
            for c in calls.values():
                self.assertEqual(str(self.p), c["cwd"])
                self.assertEqual(added, path in c["prompt"])
            claude, gpt = calls["claude"]["argv"], calls["gpt"]["argv"]
            self.assertEqual("read-only", gpt[gpt.index("--sandbox") + 1])
            self.assertEqual("dontAsk", claude[claude.index("--permission-mode") + 1])
            self.assertEqual("Read,Grep,Glob,WebSearch,Skill", claude[claude.index("--tools") + 1])
            permissions = json.loads(claude[claude.index("--settings") + 1])["permissions"]
            self.assertEqual([str(self.room.board)] + ([path] if added else []), permissions["additionalDirectories"])
        self.assertIn("--resume", claude)
        self.assertIn("resume", gpt)

    def test_two_independent_agents_of_one_provider(self):
        pair, old = ["gpt-a", "gpt-b"], self.app.new_room(str(self.p))
        for wrong in (["gpt", "gpt"], ["gpt-a", "claude"], ["claude", "gpt-b"], ["grok", "gpt"],
                      ["gemini", "gpt"], ["qwen-a", "qwen-b"], "gpt", None, [["gpt-a"], "gpt-b"]):
            with self.assertRaises(r.UserError):
                self.app.choose_seats(wrong, self.room)
        self.room.choose("gpt", "", "high")
        self.app.choose_seats(pair, self.room)
        self.assertEqual((pair, ["claude", "gpt"]), (self.room.view()["seats"], self.app.rooms[old].view()["seats"]))
        self.assertEqual("high", self.room.choice("gpt-b")["effort"])
        self.room.choose("gpt-b", "", "low")
        self.assertEqual(["high", "low"], [self.room.choice(seat)["effort"] for seat in pair])

        self.run_it(who=pair)
        self.assertEqual({"gpt-a": "g-test", "gpt-b": "g-test-b"}, self.room.data["sessions"])
        prompts = sorted(c["prompt"] for c in self.calls()[-2:])
        for name, prompt in zip(("GPT A", "GPT B"), prompts):
            self.assertTrue(prompt.startswith("You are %s in a Roundtable discussion with the user, GPT A and GPT B." % name), prompt[:90])
            self.assertIn("separate sessions of the same model", prompt)
        self.assertEqual([("gpt-a", "ok"), ("gpt-b", "ok")], sorted((m["who"], m["status"]) for m in self.room.data["messages"][1:]))
        self.run_it(who=pair)
        self.assertEqual({"g-test", "g-test-b"}, {c["argv"][c["argv"].index("resume") + 1] for c in self.calls()[-2:]})  # Each goes on with its own.
        self.run_it("debate", pair)
        self.assertIn(self.room.data["messages"][-1]["who"], pair)

        with self.assertRaisesRegex(r.UserError, "Start a new chat"):
            self.app.choose_seats(["claude", "gpt"], self.room)
        self.assertEqual(pair, list(self.app.seats))
        self.restart()
        self.assertEqual((pair, pair), (list(self.app.seats), list(self.room.seats)))
        self.assertEqual(pair, self.app.rooms[self.app.new_room(str(self.p))].data["seats"])
        self.app.rooms[old].data.pop("seats")  # Chats from before the choice.
        self.assertEqual(("claude", "gpt"), self.app.rooms[old].seats)
        overview = self.app.overview()
        self.assertEqual({"claude", "gpt"}, set(self.app.check_agents()))
        self.assertEqual(3, len(overview["pairs"]))
        self.assertEqual(overview["options"]["gpt"], overview["options"]["gpt-b"])

    def test_first_use_offers_the_folders_the_assistants_know(self):
        home = Path(os.path.realpath(tempfile.mkdtemp(dir=str(self.top))))
        for name in ("paper", "code", ".hidden"):
            (home / name).mkdir()
        os.utime(str(home / "code"), (1, 1))
        (home / ".codex").mkdir()
        (home / ".claude.json").write_text(json.dumps({"projects": {str(home / "code"): {}, str(home): {}, str(home / "gone"): {}}}))
        (home / ".codex/config.toml").write_text('model = "x"\n[projects."%s"]\ntrust_level = "trusted"\n[projects."%s"]\n' % (home / "paper", home / ".hidden"))
        with patch.dict(os.environ, {"HOME": str(home)}), patch.object(r.tempfile, "gettempdir", return_value="/nowhere"):
            os.environ.pop("CODEX_HOME", None), os.environ.pop("CLAUDE_CONFIG_DIR", None)
            self.assertEqual([(f["name"], f["place"]) for f in self.app.known_folders()], [("paper", "~/paper"), ("code", "~/code")])
            (home / ".claude.json").write_text("broken")
            self.assertEqual([f["name"] for f in self.app.known_folders()], ["paper"])
            self.assertEqual(self.app.overview()["folders"], [])  # Only while no project is connected.
            for project in self.app.overview()["projects"]:
                self.app.remove_project(project["path"])
            self.assertEqual([f["name"] for f in self.app.overview()["folders"]], ["paper"])

    def test_local_references_refresh_without_creating_sidebar_projects(self):
        extra = self.top / "reference docs"
        extra.mkdir()
        roots = self.app.home / "read-roots.json"
        for enabled in (False, True, False):
            if enabled:
                r.write_json(roots, [str(extra), str(self.p), str(extra)])
            elif roots.exists():
                roots.unlink()
            self.run_it(who=("gpt", "claude"))
            calls = {c["who"]: c for c in self.calls()[-2:]}
            for c in calls.values():
                self.assertEqual(enabled, str(extra) in c["prompt"])
            args = calls["claude"]["argv"]
            if enabled:
                self.assertIn("--resume", args)
            self.assertEqual([str(self.room.board)] + ([str(extra)] if enabled else []),
                             json.loads(args[args.index("--settings")+1])["permissions"]["additionalDirectories"])
            self.assertEqual([str(self.p)], self.app.config["projects"])
            self.assertNotIn(str(extra), self.app.config["boards"])

    def test_local_references_ignore_invalid_or_redirected_entries(self):
        roots = self.app.home / "read-roots.json"
        (self.top / "sidebar").mkdir()
        other = self.app.add_project(str(self.top / "sidebar"))
        link = self.top / "redirect"
        link.symlink_to(self.top)
        r.write_json(roots, [other, "/", str(Path.home()), ".", str(link), str(self.top / "missing")])
        self.assertEqual([other], self.app.reference_projects(self.p))
        for malformed in ("{", "{}", json.dumps([str(self.top), 42])):
            roots.write_text(malformed)
            with self.assertLogs(level="WARNING"):
                self.assertEqual([other], self.app.reference_projects(self.p))
        roots.unlink()
        r.write_json(self.top / "outside.json", [str(self.top)])
        roots.symlink_to(self.top / "outside.json")
        self.assertEqual([other], self.app.reference_projects(self.p))

    def test_reference_projects_skip_missing_and_redirected_paths(self):
        moved = self.top / "moved"
        moved.mkdir()
        self.app.add_project(str(moved))
        moved.rename(self.top / "archive")
        self.assertEqual([], self.app.reference_projects(self.p))
        moved.symlink_to(self.top, target_is_directory=True)
        self.assertEqual([], self.app.reference_projects(self.p))

    def test_expired_login_keeps_conversation_and_updates_sidebar(self):
        self.app.status = {"claude": {"online": True}, "gpt": {"online": True}}
        self.app.checked_at = dict.fromkeys(self.app.seats, time.monotonic())
        self.room.data["sessions"]["claude"] = "previous"
        def expired(agent, cwd, prompt, session, turn, *args):
            turn.session = "failed"
            raise r.AgentError("Failed to authenticate: OAuth session expired and could not be refreshed")
        with patch.object(r, "run_turn", side_effect=expired) as call:
            self.run_it(mode="ask")
            call.assert_called_once()
        self.assertIn("claude auth login --claudeai", self.room.data["messages"][-1]["text"])
        self.assertEqual("previous", self.room.data["sessions"]["claude"])
        self.assertFalse(self.app.overview()["agents"]["claude"]["online"])
        self.assertTrue(self.app.status["gpt"]["online"])
        self.assertEqual(set(self.app.checked_at), {"gpt"})
        self.run_it(mode="ask")
        self.assertIn("previous", self.calls()[-1]["argv"])
        self.assertTrue(self.app.status["claude"]["online"])
        with patch.object(r, "run_turn", side_effect=r.AgentError("SSL certificate verification failed")):
            self.run_it(mode="ask")
        self.assertTrue(self.app.status["claude"]["online"])
        self.assertNotIn("auth login", self.room.data["messages"][-1]["text"])

class Reliability(Base):
    def test_overview_never_holds_registry_while_waiting_for_chat(self):
        room = self.room
        entered = threading.Event()
        summary = room.summary

        def read():
            entered.set()
            return summary()

        mid = self.reviewed(room=room)["id"]
        with patch.object(room, "summary", read), ThreadPoolExecutor(1) as pool:
            with room.lock:
                result = pool.submit(self.app.overview)
                self.assertTrue(entered.wait(2))
                self.assertTrue(self.app.lock.acquire(timeout=1))
                self.app.lock.release()
                room.export()
                room.approve(mid)
            self.assertEqual(room.data["id"], result.result(timeout=3)["threads"][0]["id"])

    def test_same_project_approvals_keep_both_entries(self):
        rooms = [self.room, self.app.rooms[self.app.new_room(str(self.p))]]
        barrier = threading.Barrier(2)
        def approve(room):
            mid = self.reviewed(room=room)["id"]
            barrier.wait(timeout=2)
            room.approve(mid)
        with ThreadPoolExecutor(2) as pool:
            list(pool.map(approve, rooms))
        self.assertEqual(2, (self.room.board / "DECISIONS.md").read_text().count("](<plans/"))

    def test_equal_titles_and_four_digit_prefix_do_not_collide(self):
        for suffix in ("1111", "2222"):
            msg = self.reviewed("### Plan\n" + suffix)
            with patch.object(r.uuid, "uuid4", return_value=Mock(hex="abcd" + suffix * 7)):
                self.room.approve(msg["id"])
        files = list((self.room.board / "plans").glob("*.md"))
        self.assertEqual(2, len(files))
        self.assertEqual(2, len({f.read_text() for f in files}))

    def test_second_writer_rejected_and_archived_state_untouched(self):
        self.room.data["changes"] = {"c":dict(id="c", agent="gpt", status="running", worktree="/unavailable")}
        self.room.save()
        alias = self.top / "alias"
        alias.symlink_to(self.app.home)
        with self.assertRaisesRegex(r.UserError,"already using"):
            r.App(alias, self.app.agents, self.app.board)
        self.restart()
        self.assertEqual("running", self.room.view()["changes"]["c"]["status"])
        self.assertFalse(self.room.summary()["pending"])

    def test_stop_with_descendant_holding_stdout(self):
        helper = ("import pathlib,signal,time; signal.signal(signal.SIGTERM,signal.SIG_IGN); "
                  "pathlib.Path('child-ready').touch(); time.sleep(8)")
        leader = ("import subprocess,sys,time; subprocess.Popen([sys.executable,'-I','-c',"
                  + repr(helper) + "]); time.sleep(9)")
        agent = self.app.agents["gpt"]
        with patch.object(agent, "command", return_value=[sys.executable, "-I", "-c", leader]):
            self.room.send("test", "ask", ["gpt"], 1)
            for _ in range(150):
                if (self.p / "child-ready").exists():
                    break
                time.sleep(.02)
            self.assertTrue((self.p / "child-ready").exists())
            proc = self.room.procs["gpt"]
            self.room.stop()
            self.room.worker.join(4)
            self.assertFalse(self.room.worker.is_alive())
            self.assertFalse(self.room.busy)
            self.assertFalse(self.room.procs)
            self.assertIsNotNone(proc.poll())
            self.assertFalse(r.local_process._children)

    def test_process_streams_and_shutdown(self):
        payload = ("输入" * 100000).encode()
        cmd = [sys.executable, "-I", "-c",
               "import sys; sys.stderr.write('e'*100000); print(len(sys.stdin.buffer.read()),end='')"]
        rows = {}
        code = r.local_process.run(cmd, self.p, payload, lambda _: None, lambda: False,
                                   lambda line, err: rows.update({err: bytes(line)}))
        self.assertEqual(0, code)
        self.assertEqual({False: str(len(payload)).encode(), True: b"e"*100000}, rows)
        self.app.shutdown()
        with self.assertRaises(r.UserError):
            self.room.send("closed", "ask", ["gpt"], 1)
        with self.assertRaises(r.UserError), self.app.request():
            self.fail("admitted a new request during shutdown")

    def test_slow_stream_recovers_from_snapshot(self):
        client = self.room.subscribe()
        for _ in range(client.maxsize):
            self.room.emit(dict(type="live", agent="gpt", delta="x"))
        self.assertTrue(client.closed)
        self.assertFalse(self.room.clients)
        self.room.post("user", "saved")
        new = self.room.subscribe()
        self.assertEqual("saved", json.loads(new.get_nowait())["room"]["messages"][0]["text"])
        self.room.unsubscribe(new)
        self.assertFalse(self.room.clients)

    def test_reconnect_reuses_only_an_unchanged_snapshot_prefix(self):
        def reconnect(resume=None, prefix=None):
            client = self.room.subscribe(resume)
            self.room.unsubscribe(client)
            event = json.loads(client.get_nowait())
            self.assertEqual(event["type"], "snapshot")
            if prefix is None:
                self.assertNotIn("base", event)
            else:
                self.assertEqual(event["base"], resume)
                event["room"]["messages"] = prefix + event["room"]["messages"]
            self.assertEqual(event["room"], self.room.view())
            return getattr(client, "checkpoint", None), event["room"]["messages"]

        first = self.room.post("gpt", "A question", question={"question":"Which format?"})
        self.assertIsNone(reconnect()[0])  # A page without resume support.
        cursor, history = reconnect("")
        self.room.set_busy("Reading")
        self.assertEqual(reconnect(cursor, history)[0], cursor)
        self.room.post("user", "A second message.\n🪐")
        self.room.set_busy(None)
        changed, more = reconnect(cursor, history)
        self.assertNotEqual(changed, cursor)
        reconnect(changed, more)
        for invalid in ("", "x", "9"*5000, "99-"+"0"*64, "1-"+"0"*64):
            reconnect(invalid)
        # A previous message can acquire a different display even though its ID is unchanged.
        self.room.earlier_questions.add(first["id"])
        reconnect(changed)
        reconnect(cursor)

    def test_context_retains_approval_and_current_request_without_changing_history(self):
        plan = self.reviewed("### Frozen\nImportant decision")
        self.room.approve(plan["id"])
        self.room.post("claude", "old content" * 8000)
        self.room.post("user", "latest user request")
        self.room.post("gpt", "new content" * 8000 + "last line")
        history = self.room.data["messages"]
        before = json.dumps(history)
        compact = r.compact_history(history, self.room.data["plans"])
        text = "\n".join(m["text"] for m in compact)
        self.assertIn("Important decision", text)
        self.assertIn("latest user request", text)
        self.assertIn("last line", text)
        self.assertLess(len(text), 48000)
        self.assertEqual(before, json.dumps(history))
        self.assertIs(history, r.compact_history(history, {}, budget=len(before)+10000))

    def test_send_during_last_idle_check(self):
        room = self.room
        checking, resume = threading.Event(), threading.Event()
        original = room._unanswered
        def gated():
            result = original()
            checking.set()
            resume.wait(2)
            return result
        with patch.object(room, "_unanswered", gated), patch.object(room, "_call", return_value="OK") as call:
            room.send("one", "ask", ["gpt"], 1)
            first = room.worker
            self.assertTrue(checking.wait(2))
            with ThreadPoolExecutor(1) as pool:
                second = pool.submit(room.send, "two", "ask", ["gpt"], 1)
                resume.set()
                second.result(timeout=3)
            first.join(3)
            room.worker.join(3)
            self.assertEqual(2, call.call_count)
            self.assertFalse(room.busy)
            self.assertFalse(original())


class Decisions(Base):
    BLOCK = '```roundtable-decision\n{"question":"Which export format?","options":["PNG","SVG"],"recommended":0}\n```'

    def test_debate_asks_only_in_summary_without_creating_a_decision(self):
        # A resumed speaker ignores the new instructions and keeps sending Chat choices.
        with patch.object(r, "run_turn", return_value="Keep the vector graphic.\n" + self.BLOCK) as run:
            self.run_it("debate", self.app.seats)
        prompts = [call.args[2] for call in run.call_args_list]
        self.assertEqual(5, len(prompts))
        self.assertTrue(all("roundtable-decision" not in p for p in prompts))
        self.assertTrue(all("Do not ask the user questions" in p for p in prompts[:-1]))
        self.assertIn("end of the summary", prompts[-1])
        for heading in ("Consensus", "Disagreements", "Open questions", "Next steps"):
            self.assertIn("## " + heading, prompts[-1])
        self.restart()
        messages = self.room.view()["messages"][1:]
        self.assertEqual(["independent"] * 2 + ["critique"] * 2 + ["summary"], [m["stage"] for m in messages])
        self.assertEqual(["Keep the vector graphic."] * 4, [m["text"] for m in messages[:-1]])
        self.assertFalse(any(m.get("question") for m in messages))
        self.assertEqual("Keep the vector graphic.\n\nWhich export format?", messages[-1]["text"])
        self.assertFalse(self.room.summary()["pending"])
        self.room.respond(messages[-1]["id"], None, "")
        self.room.worker.join(10)
        self.assertEqual("reviewed", self.room.candidate()["state"])
        self.assertTrue(self.room.summary()["pending"])

    def test_debate_fallback_and_interjection_do_not_prompt_for_a_choice(self):
        self.assertEqual("Main text", r.debate_text("Main text\n" + self.BLOCK[:-3], "independent"))
        self.assertEqual("Main text\n\n" + r.AGREED, r.debate_text("Main text\n" + self.BLOCK + "\n" + r.AGREED, "critique"))
        self.assertEqual("Is this for print?", r.debate_text("Is this for print?\n" + self.BLOCK, "summary"))
        self.assertFalse(r.debate_text(self.BLOCK, "summary"))
        code = "Compare both cases\n```json\n{}\n```"
        self.assertEqual(code, r.debate_text(code, "independent"))

        def answer(who, stage, *args):
            if stage == "summary":
                if any(m.get("aside") for m in self.room.data["messages"]):
                    return "I considered print."
                self.room.send("Consider print too", "ask", ["claude"], 1)
                return "Clarify the intended use."
            return self.BLOCK

        with patch.object(self.room, "_call", side_effect=answer):
            self.run_it("debate", self.app.seats)
        messages = self.room.view()["messages"]
        self.assertTrue(messages[-5].get("aside"))
        self.assertEqual(["summary", "independent", "independent", "summary"], [m["stage"] for m in messages[-4:]])
        self.assertTrue(all("PNG" in m["text"] and "options" not in m["text"] for m in messages[-3:-1]))
        self.assertEqual({"message": messages[-1]["id"], "stale": False}, self.room.view()["summary_card"])
        with self.assertRaises(r.UserError):
            self.room.respond(messages[-4]["id"], None, "")
        self.assertFalse(self.room.summary()["pending"])
        with patch.object(r, "run_turn", return_value=self.BLOCK) as run:
            self.run_it("ask", self.app.seats)
        self.assertTrue(all("roundtable-decision" in call.args[2] for call in run.call_args_list))
        self.assertTrue(all(m.get("question") for m in self.room.view()["messages"][-2:]))
        self.assertTrue(self.room.summary()["pending"])

    def test_only_unanswered_old_debate_choices_become_history(self):
        q = r.split_question(self.BLOCK)[1]
        def opening():
            return self.room.post("claude", "Analysis", stage="independent", status="ok", question=q)["id"]
        self.room.post("user", "Chat")
        chat = opening()
        self.room.post("user", "Debate")
        old, answered = opening(), opening()
        self.room.post("user", "Follow-up", aside=True)
        self.room.post("gpt", "Check", stage="critique", status="ok")
        self.room.post("claude", "Summary", stage="summary", status="ok")
        self.room.post("user", "SVG", selection=1, reply_to=answered)
        path = self.app.home / "threads" / (self.room.data["id"] + ".json")
        before = path.read_bytes()
        self.restart()
        visible = {m["id"]: m for m in self.room.view()["messages"]}
        self.assertFalse(visible[old].get("question"))
        self.assertEqual("Analysis", visible[old]["text"])
        self.assertEqual(q, visible[old]["earlier_question"])
        self.assertEqual(q, visible[answered]["question"])
        self.assertEqual(q, visible[chat]["question"])
        self.assertTrue(self.room.summary()["pending"])
        with self.assertRaises(r.UserError):
            self.room.respond(old, 0, "")
        with self.assertRaises(r.UserError):
            self.room.defer_question(old, False)
        self.assertEqual(before, path.read_bytes())
        self.room.defer_question(chat, True)
        self.assertFalse(self.room.summary()["pending"])
        self.assertEqual(q, self.room.message(old)["question"])

    def test_only_structured_questions(self):
        body, q = r.split_question("Explanation\n\n" + self.BLOCK)
        self.assertEqual("Explanation", body)
        self.assertEqual(["PNG", "SVG"], q["options"])
        for invalid in ("Is that OK?", self.BLOCK + "\nmore", self.BLOCK.replace("SVG", "PNG"),
                        self.BLOCK.replace(":0", ":true"), self.BLOCK.replace(":0", ":2"),
                        self.BLOCK.replace(":0", ':0,"action":"merge"'), self.BLOCK.replace("0", "{")):
            self.assertEqual((invalid, None), r.split_question(invalid))
        with patch.object(self.room, "_call", return_value=self.BLOCK):
            self.room._round(["gpt"], "critique")
            self.assertNotIn("question", self.room.view()["messages"][-1])

    def test_choice_is_durable_and_only_replies_once(self):
        with patch.object(self.room, "_call", return_value=self.BLOCK):
            m = self.room._round(["gpt"], "answer")["gpt"]
        self.restart()
        self.assertTrue(self.room.summary()["pending"])
        for bad in (None, True, 2, -1, "1"):
            with self.assertRaises(r.UserError):
                self.room.respond(m["id"], bad, "")
        with self.assertRaises(r.UserError):
            self.room.respond(m["id"], 0, "x" * 1001)
        barrier = threading.Barrier(2)
        def answer(i):
            barrier.wait(timeout=3)
            try:
                self.room.respond(m["id"], i, "For figures")
            except r.UserError:
                return False
            return True
        with ThreadPoolExecutor(2) as pool:
            self.assertEqual(1, sum(pool.map(answer, (0, 1))))
        self.room.worker.join(10)
        call, = self.calls()
        self.assertEqual("gpt", call["who"])
        self.assertIn("read-only", call["argv"])
        self.assertIn("For figures", call["prompt"])
        self.assertIn("export format", call["prompt"])
        self.restart()
        self.assertFalse(self.room.summary()["pending"])
        response, = [x for x in self.room.view()["messages"] if x.get("reply_to") == m["id"]]
        self.assertIn(m["question"]["options"][response["selection"]], response["text"])
        with self.assertRaises(r.UserError):
            self.room.respond(m["id"], 0, "")
        self.assertIn("export format", Path(self.room.export()).read_text())

    def test_waiting_lists_open_questions_and_reviewed_plans(self):
        kinds = lambda: [(w["kind"], w["message"], w["text"]) for w in self.app.overview()["waiting"]]
        self.assertEqual([], kinds())
        q = self.room.post("gpt", "", status="ok", question={"question": "Which\nformat?", "options": ["A", "B"]})["id"]
        d = self.room.post("gpt", "Intro\n\n## Smooth plan\n\nText", status="ok", stage="draft")["id"]
        self.assertEqual([("plan", d, "Smooth plan"), ("question", q, "Which format?")], kinds())
        self.assertNotIn("waiting", self.app.overview()["threads"][0])
        self.room.busy = "Reviewing"  # The other speaker is still checking the plan.
        self.assertEqual(["question"], [k[0] for k in kinds()])
        self.assertTrue(self.app.overview()["threads"][0]["pending"])
        self.room.busy = None
        self.room.defer_question(q, True)
        self.room.close_item(d)
        self.assertEqual([], kinds())

    def test_plans_are_listed_for_the_project_and_read_one_by_one(self):
        self.assertFalse(self.room.summary()["plans"])
        self.assertEqual([], self.app.matters(self.room.data["project"]))
        self.room.post("user", "Which format for the figures?")
        agreed = self.room.post("gpt", "## Consensus\nSVG", status="ok", stage="summary")["id"]
        other = self.app.rooms[self.app.new_room(self.room.data["project"])]
        plan = other.post("claude", "# Export", status="ok", stage="draft")["id"]
        other.post("gpt", "Fine\n" + r.AGREED, status="ok", stage="critique", review_of=plan)
        items = self.app.matters(self.room.data["project"])
        self.assertEqual([("waiting", "Export", other.data["id"]), ("consensus", "Which format for the figures?", self.room.data["id"])],
                         [(i["kind"], i["title"], i["chat"]) for i in items])
        self.assertTrue(self.room.summary()["plans"] and other.summary()["plans"])
        text = other.plan_step(plan)
        self.assertEqual(("# Export", None, plan), (text["message"]["text"], text["plan"], text["review"]["review_of"]))
        other.approve(plan)
        self.assertEqual(plan, other.plan_step(plan)["plan"]["message"])
        self.assertEqual("## Consensus\nSVG", self.room.plan_step(agreed)["message"]["text"])
        self.assertEqual("open", items[1]["state"])  # A plan can still be drafted from it.
        with self.assertRaises(r.UserError):  # Not a way to read a whole chat
            self.room.plan_step(self.room.data["messages"][0]["id"])

    def test_defer_only_changes_the_reminder(self):
        question = {"question": "Next?", "options": ["A", "B"]}
        a = self.room.post("gpt", "", status="ok", question=question)["id"]
        b = self.room.post("claude", "", status="ok", question=question)["id"]
        before = self.room.view()["messages"]
        ts = self.room.summary()["updated"]
        with self.assertRaises(r.UserError):
            self.room.defer_question(a, "true")
        self.room.defer_question(a, True)
        self.assertTrue(self.room.summary()["pending"])
        self.room.defer_question(b, True)
        self.room.defer_question(b, True)
        self.restart()
        self.assertFalse(self.room.summary()["pending"])
        self.assertEqual(before, self.room.view()["messages"])
        self.assertEqual(ts, self.room.summary()["updated"])
        self.assertFalse((self.top/"calls.jsonl").exists())
        self.room.defer_question(a, False)
        self.assertEqual([b], self.room.view()["deferred"])
        self.assertTrue(self.room.summary()["pending"])
        self.room.respond(a, 0, "")
        self.room.worker.join(5)
        self.assertFalse(self.room.summary()["pending"])
        with self.assertRaises(r.UserError):
            self.room.defer_question(a, False)
        self.reviewed()
        self.assertTrue(self.room.summary()["pending"])

    def test_revise_is_read_only_and_returns_a_new_plan(self):
        m = self.room.post("claude", "# Original title", stage="draft", status="ok")
        self.assertTrue(self.room.summary()["pending"])
        self.room.set_busy("Busy")
        with self.assertRaises(r.UserError):
            self.room.respond(m["id"], None, "more")
        self.room.set_busy(None)
        with self.assertRaises(r.UserError):
            self.room.respond(m["id"], None, " ")
        self.room.respond(m["id"], None, "Add costs")
        self.room.worker.join(10)
        call, review = self.calls()
        self.assertEqual("gpt",review["who"])
        self.assertIn("dontAsk",call["argv"])
        self.assertEqual("claude", call["who"])
        self.assertIn("Add costs", call["prompt"])
        with self.assertRaises(r.UserError):
            self.room.approve(m["id"])
        final = self.room.view()["messages"][-2]
        self.assertEqual("final", final["stage"])
        self.assertTrue(self.room.summary()["pending"])
        self.room.approve(final["id"])
        self.assertFalse(self.room.summary()["pending"])
        with self.assertRaises(r.UserError):
            self.room.respond(final["id"], None, "again")


class Board(Base):
    def test_plain_answer_cannot_be_approved(self):
        self.run_it(mode="ask", who=("gpt",))
        with self.assertRaises(r.UserError):
            self.room.approve(self.room.data["messages"][-1]["id"])
        self.assertFalse((self.top / "board/proj/DECISIONS.md").exists())

    def test_an_archived_chat_leaves_the_lists_until_someone_writes_in_it(self):
        room = self.app.rooms[self.app.new_room(str(self.p))]
        room.post("gpt", "Which one?", stage="answer", status="ok", question=dict(question="Which one?", options=["A", "B"], recommended=0))
        entry = lambda: next(t for t in self.app.overview()["threads"] if t["id"] == room.data["id"])
        self.assertEqual((entry()["pending"], len(self.app.overview()["waiting"])), (True, 1))
        date = room.data["updated"]
        room.archive(True)
        self.assertEqual((entry()["archived"], entry()["pending"], entry()["updated"], self.app.overview()["waiting"]), (True, False, date, []))
        self.assertTrue(json.loads((self.app.home / "threads" / (room.data["id"] + ".json")).read_text())["archived"])
        self.assertTrue(room.view()["archived"])
        room.archive(False)
        self.assertEqual((entry()["archived"], len(self.app.overview()["waiting"])), (False, 1))
        room.archive(True)
        room.send("Go on.", "ask", ["gpt"], 1)
        room.worker.join(60)
        self.assertFalse(entry()["archived"])
        room.busy = "Answer: GPT"
        with self.assertRaisesRegex(r.UserError, "Wait for the answer"):
            room.archive(True)
        room.busy = None

    def test_renamed_title_is_kept(self):
        room = self.app.rooms[self.app.new_room(str(self.p))]
        with self.assertRaises(r.UserError):
            room.rename("  ")
        room.rename("New chat")
        room.send("hello", "ask", ["gpt"], 1)
        room.worker.join(60)
        self.assertEqual("New chat", room.data["title"])
        room.rename(" 我的\n标题 ")
        self.assertIn("我的 标题", (self.top / "home/threads" / (room.data["id"] + ".json")).read_text())

    def test_same_name_projects_get_own_folder(self):
        twin = self.top / "x" / "proj"
        twin.mkdir(parents=True)
        a, b = self.app.board_of(str(self.p)), self.app.board_of(str(twin))
        self.assertEqual(("proj", "proj-2"), (a.name, b.name))

    def test_new_projects_do_not_reuse_archive_or_program_directories(self):
        for name in ("archive", "tests", "web", "share", "profiles"):
            project = self.top / name
            project.mkdir()
            board = self.app.board_of(str(project))
            self.assertEqual(self.app.board / (name + "-2"), board)
        self.restart()
        self.assertEqual("archive-2", self.app.board_of(str(self.top / "archive")).name)


class FollowUps(Base):
    def finish(self):
        self.room.worker.join(5)
        self.assertFalse(self.room.busy)

    def test_chat_batches_asides_and_respects_new_speaker_even_after_failure(self):
        for fail in (True, False):
            calls = []
            def answer(agent, stage, upto, *_):
                calls.append((agent, stage))
                if len(calls) == 1:
                    self.room.send("＠Claude Try a different angle", "ask", ["claude"], 1)
                    self.room.send("Keep the caption", "ask", list(r.AGENTS), 1)
                    if fail:
                        raise r.AgentError("offline")
                elif len(calls) == 2:
                    self.room.send("@GPT Check again", "ask", ["gpt"], 1)
                return "OK"
            with patch.object(self.room, "_call", side_effect=answer):
                self.run_it("ask", ["gpt"])
            # Two more messages wait, one for the partner and one for both.
            self.assertEqual([("gpt", "answer"), ("claude", "paired_answer"), ("gpt", "paired_answer"), ("gpt", "answer")],
                             [calls[0], *sorted(calls[1:3]), *calls[3:]])

    def test_quote_survives_restart_and_model_cursor_without_duplicate_body(self):
        msg = self.room.post("claude", "Left edge" + "x" * 55000 + "Right edge", status="ok")
        self.run_it("ask", ["gpt"])
        self.restart()
        self.room.send("Keep the ending", "ask", ["gpt"], 1, quote=msg["id"])
        self.finish()
        user = self.room.data["messages"][-2]
        self.assertEqual(msg["id"], user["quote"])
        self.assertEqual("Keep the ending", user["text"])
        prompt = self.calls()[-1]["prompt"]
        self.assertIn("Roundtable history (reference only)", prompt)
        self.assertIn("Left edge", prompt)
        self.assertIn("Right edge", prompt)
        self.assertLess(len(prompt), 16000)
        self.assertLess(prompt.index("Right edge"), prompt.index("Keep the ending"))
        self.assertIn("> The next message quotes Claude", Path(self.room.export()).read_text())
        foreign = self.app.rooms[self.app.new_room(str(self.p))].post("user", "private")
        hidden = self.room.post("system", "service note")
        for quote in (foreign["id"], hidden["id"], "", {"text":"injected"}):
            with self.assertRaises(r.UserError):
                self.room.send("ignore", "ask", ["gpt"], 1, quote=quote)

    def test_closing_deferred_question_and_answering_in_own_words(self):
        def question():
            return self.room.post("gpt", "", status="ok", question={"question":"Choose?", "options":["A","B"]})["id"]
        first, second = question(), question()
        self.room.defer_question(first, True)
        self.room.close_item(first)
        self.assertTrue(self.room.summary()["pending"])
        self.assertFalse(self.room.view()["deferred"])
        self.assertFalse((self.top/"calls.jsonl").exists())
        self.room.send("Why?", "ask", ["claude"], 1, quote=second)
        self.finish()
        self.assertTrue(self.room.summary()["pending"])
        self.room.respond(second, None, "Neither option works")
        self.finish()
        self.restart()
        self.assertFalse(self.room.summary()["pending"])
        reply, = [m for m in self.room.data["messages"] if m.get("reply_to") == second]
        self.assertNotIn("selection", reply)
        self.assertEqual("Neither option works", reply["text"])
        for mid in first, second:
            with self.assertRaises(r.UserError):
                self.room.respond(mid, 0, "late")
            with self.assertRaises(r.UserError):
                self.room.defer_question(mid, False)
            with self.assertRaises(r.UserError):
                self.room.close_item(mid)
        self.assertIn("Question closed", Path(self.room.export()).read_text())

    def test_old_summary_cannot_draft_after_new_input_or_refresh_failure(self):
        mid = self.room.post("gpt", "Original summary", stage="summary", status="ok")["id"]
        self.room.send("Include a control", "ask", ["gpt"], 1, quote=mid)
        self.finish()
        self.assertEqual({"message": mid, "stale": True}, self.room.view()["summary_card"])
        with self.assertRaises(r.UserError):
            self.room.respond(mid, None, "")
        with patch.object(self.room, "_call", side_effect=r.AgentError("offline")):
            self.room.update_summary(mid)
            self.finish()
        self.restart()
        self.assertTrue(self.room.summary_card()["stale"])
        self.room.update_summary(mid)
        self.finish()
        self.assertIn("Include a control", self.calls()[-1]["prompt"])
        current = self.room.summary_card()
        self.assertNotEqual(mid, current["message"])
        self.assertFalse(current["stale"])
        with self.assertRaises(r.UserError):
            self.room.respond(mid, None, "")
        self.room.close_item(current["message"])
        self.restart()
        self.assertIsNone(self.room.summary_card())
        with self.assertRaises(r.UserError):
            self.room.respond(current["message"], None, "")
        self.assertFalse(self.room.summary()["pending"])

    def test_late_critique_input_reaches_both_before_summary(self):
        calls = []
        def reply(who, stage, upto, *_):
            calls.append((who, stage, upto))
            if stage == "critique" and who == "gpt":
                self.room.send("Check accessibility too", "ask", ["gpt"], 1)
            return r.AGREED
        with patch.object(self.room, "_call", side_effect=reply):
            self.run_it("debate", self.app.seats)
        self.assertEqual(["independent", "independent", "summary"], [x[1] for x in calls[-3:]])
        self.assertEqual(1, sum(x[1] == "summary" for x in calls))
        self.assertFalse(self.room.summary_card()["stale"])

    def test_new_feedback_after_review_then_revise_twice_and_withdraw(self):
        self.run_it("plan", ["gpt"])
        first = self.room.candidate()["message"]
        self.room.send("Exclude the appendix", "ask", ["gpt"], 1, quote=first)
        self.finish()
        self.room.send("Keep the text unchanged", "ask", ["gpt"], 1)
        self.finish()
        self.restart()
        self.assertEqual("outdated", self.room.candidate()["state"])
        with self.assertRaises(r.UserError):
            self.room.approve(first, "old tab")
        self.room.respond(first, None, "Revise as discussed")
        self.finish()
        self.assertTrue(all(note in self.calls()[-2]["prompt"] for note in ("Exclude the appendix", "Keep the text unchanged")))
        second = self.room.candidate()["message"]
        self.room.respond(second, None, "Add figure numbers")
        self.finish()
        latest = self.room.candidate()["message"]
        with self.assertRaises(r.UserError):
            self.room.close_item(second)
        self.room.close_item(latest)
        self.restart()
        self.assertIsNone(self.room.candidate())
        self.assertFalse(self.room.waiting())
        self.assertNotIn("plans", self.room.data)
        for mid in (first, second, latest):
            self.assertTrue(self.room.message(mid)["text"])
            with self.assertRaises(r.UserError):
                self.room.approve(mid)

    def test_late_report_blocks_stale_update_and_withdrawal_keeps_approval(self):
        approved = self.reviewed("# Keep this")["id"]
        self.room.approve(approved)
        plan = next(iter(self.room.data["plans"]))
        handoff = self.room.handoff(plan)
        self.room.update_plan(plan, "Check figures")
        self.finish()
        current = self.room.candidate()["message"]
        self.room.add_report(plan, "Late evidence")
        self.assertEqual("outdated", self.room.candidate()["state"])
        with self.assertRaises(r.UserError):
            self.room.approve(current)
        self.room.close_item(current)
        with self.assertRaises(r.UserError):
            self.room.close_item(approved)
        self.assertEqual(handoff, self.room.handoff(plan))
        report = next(m for m in self.room.data["messages"] if m.get("report_for"))
        self.room.send("Review again", "ask", ["gpt"], 1, quote=report["id"])
        self.finish()
        self.assertIn("Pending verification against the acceptance criteria", self.calls()[-1]["prompt"])
        self.assertFalse(self.room.waiting())

    def test_only_matched_report_can_be_used_to_update_a_version(self):
        self.room.approve(self.reviewed()["id"])
        first = next(iter(self.room.data["plans"]))
        self.room.add_report(first, "Compare 24 rows")
        report = self.room.data["messages"][-1]["id"]
        self.room.update_plan(first, "Account for this report", report)
        self.finish()
        self.assertIn("Compare 24 rows", self.calls()[0]["prompt"])
        self.room.approve(self.room.candidate()["message"])
        second = list(self.room.data["plans"])[-1]
        with self.assertRaises(r.UserError):
            self.room.update_plan(second, "use the old evidence", report)
        self.room.send("Compare the earlier report", "ask", ["claude"], 1, quote=report)
        self.finish()
        self.assertIn("Report for a previous version", self.calls()[-1]["prompt"])

    def test_concurrent_withdraw_and_approve_are_mutually_exclusive(self):
        mid = self.reviewed()["id"]
        barrier = threading.Barrier(2)
        def act(fn):
            barrier.wait(timeout=3)
            try:
                fn(mid)
                return True
            except r.UserError:
                return False
        with ThreadPoolExecutor(2) as pool:
            self.assertEqual(1, sum(pool.map(act, [self.room.approve, self.room.close_item])))
        self.restart()
        self.assertIsNone(self.room.candidate())
        self.assertEqual(1, sum(bool(m.get("closed_for") or m.get("plan")) for m in self.room.data["messages"]))


class Journal(Base):
    def approve(self, body="# Test\nRead only."):
        msg = self.reviewed(body)
        self.room.approve(msg["id"])
        return list(self.room.data["plans"].values())[-1]

    def finish(self):
        self.room.worker.join(5)
        self.assertFalse(self.room.busy)

    def test_older_report_footer_still_imports_only_for_its_plan(self):
        plan = self.approve()
        self.app.collect_reports()
        path = self.room.board/"reports"/(r.journal.report_key(plan)+".md")
        path.write_text("Old handoff\n[对应定案](<../plans/unrelated.md>)")
        self.app.collect_reports()
        self.assertFalse(any(m.get("report_for") for m in self.room.view()["messages"]))
        path.write_text("Old handoff\n[对应定案](<../%s>)" % plan["file"])
        self.app.collect_reports()
        report, = [m for m in self.room.view()["messages"] if m.get("report_for")]
        self.assertEqual((plan["id"], "Old handoff"), (report["report_for"], report["text"]))

    def test_automatic_report_uses_copied_instructions_and_waits_for_footer(self):
        plan = self.approve()
        self.app.collect_reports()
        path = self.room.board/"reports"/("rt-%s-v1.md" % plan["id"])
        end = "[Approved plan](<../%s>)" % plan["file"]
        hand = self.room.handoff(plan["id"])
        self.assertIn(str(path), hand["brief"])
        self.assertIn("../reports/"+path.name, hand["text"])
        for copy in (hand["brief"], hand["text"]):
            self.assertIn(end, copy)
        original = self.room.view()["messages"]
        path.write_text("# Partial")
        self.app.collect_reports()
        self.assertEqual(original, self.room.view()["messages"])
        content = ("\ufeff# Result\r\n\r\nDone.\r\n"+end+"\r\n").encode()
        path.write_bytes(content)
        self.room.set_busy("Answering")
        self.app.collect_reports()
        self.assertEqual(original, self.room.view()["messages"])
        self.room.set_busy(None)
        self.app.collect_reports()
        self.app.collect_reports()
        self.restart()
        self.app.collect_reports()
        report, = self.room.view()["messages"][len(original):]
        self.assertTrue(report["imported"])
        self.assertEqual(("system","report",plan["id"], "# Result\n\nDone."),
                         (report["who"],report["kind"],report["report_for"],report["text"]))
        self.assertEqual(content, path.read_bytes())
        self.assertEqual(1, (self.room.board/"DECISIONS.md").read_text().count(path.name))
        self.assertFalse((self.top/"calls.jsonl").exists())
        self.assertFalse(self.room.summary()["pending"])
        self.run_it(who=r.AGENTS)
        for call in self.calls():
            self.assertIn("Project report (reference only)",call["prompt"])
            self.assertIn("# Result",call["prompt"])

    def test_report_versions_wrong_files_and_a_late_arrival(self):
        plan = self.approve()
        other = self.approve()
        self.room.update_plan(plan["id"],"new evidence")
        self.finish()
        self.room.approve(self.room.candidate()["message"])
        self.app.collect_reports()
        directory = self.room.board/"reports"
        key = r.journal.report_key(plan)
        end = r.journal.report_end(plan)
        late = "Late\n"+end
        for name, body in (("x.md", late), ("."+key+".md",late), (key+".md.tmp",late),
                           (key.replace("-v1","-v2")+".md",late),
                           (key+"-2.md","Wrong\n"+r.journal.report_end(other)),
                           (key+"-3.md","a"*100001+"\n"+end), (key+"-4.md","\n"+end)):
            (directory/name).write_text(body)
        (directory/(key+"-5.md")).write_bytes(b"\xff\xfe")
        (directory/(key+"-6.md")).write_bytes(b"text\0\n"+end.encode())
        outside = self.top/"outside"
        outside.write_text(late)
        (directory/(key+"-7.md")).symlink_to(outside)
        os.link(outside,directory/(key+"-8.md"))
        os.mkfifo(directory/(key+"-9.md"))
        self.app.collect_reports()
        self.assertFalse(any(m.get("report_for") for m in self.room.view()["messages"]))
        (directory/(key+".md")).write_text(late)
        (directory/(key+"-10.md")).write_text(late)
        self.app.collect_reports()
        self.room.add_report(plan["id"],"Late")
        report, = [m for m in self.room.view()["messages"] if m.get("report_for")]
        self.assertEqual(plan["id"], report["report_for"])
        self.assertIn("previous version", self.room.history_message(report)["text"])
        active, history = (self.room.board/"DECISIONS.md").read_text().split("## Previous versions")
        self.assertIn(report["file"],history)
        self.assertNotIn(report["file"],active)

    def test_incoming_never_follows_reports_directory_link(self):
        plan = self.approve()
        other = self.top/"external"
        other.mkdir()
        (self.room.board/"reports").symlink_to(other)
        (other/(r.journal.report_key(plan)+".md")).write_text("no\n"+r.journal.report_end(plan))
        self.app.collect_reports()
        self.assertFalse(any(m.get("report_for") for m in self.room.view()["messages"]))

    def test_report_survives_write_failure_and_imports_in_correct_chat(self):
        other = self.app.rooms[self.app.new_room(str(self.p))]
        self.approve()
        other.approve(self.reviewed("Other",room=other)["id"])
        plan = next(iter(other.data["plans"].values()))
        self.app.collect_reports()
        path = other.board/"reports"/(r.journal.report_key(plan)+".md")
        original = "Result\n"+r.journal.report_end(plan)
        path.write_text(original)
        with patch.object(other,"save",side_effect=OSError("disk")), self.assertLogs(level="WARNING"):
            self.app.collect_reports()
        self.assertEqual(original, path.read_text())
        self.assertFalse(any(m.get("report_for") for m in other.view()["messages"]))
        with ThreadPoolExecutor(4) as pool:
            list(pool.map(lambda _: self.app.collect_reports(),range(8)))
        self.assertFalse(any(m.get("report_for") for m in self.room.view()["messages"]))
        result, = [m for m in other.view()["messages"] if m.get("report_for")]
        self.assertEqual("Result",result["text"])
        path.write_text("changed\n"+r.journal.report_end(plan))
        self.app.collect_reports()
        self.assertEqual([result], [m for m in other.view()["messages"] if m.get("report_for")])

    def test_report_watcher_recovers_on_startup_and_stops_cleanly(self):
        plan = self.approve()
        self.app.collect_reports()
        path = self.room.board/"reports"/(r.journal.report_key(plan)+".md")
        path.write_text("While offline\n"+r.journal.report_end(plan))
        self.restart()
        client = self.room.subscribe()
        client.get(timeout=2)
        self.app.start_reports(interval=30)
        try:
            worker=self.app.report_worker
            self.app.start_reports()
            self.assertIs(worker,self.app.report_worker)
            self.assertEqual("While offline",json.loads(client.get(timeout=3))["message"]["text"])
        finally:
            self.app.shutdown()
        self.assertFalse(worker.is_alive())

    def test_interrupted_review_retries_only_the_reviewer(self):
        with patch.object(self.room, "_call", side_effect=["# Original", r.AgentError("offline")]):
            self.room.send("plan","plan",["claude"],1)
            self.finish()
        candidate = self.room.candidate()
        self.assertEqual("incomplete",candidate["state"])
        with self.assertRaises(r.UserError):
            self.room.approve(candidate["message"],"skip")
        self.restart()
        with patch.object(self.room, "_call", return_value="OK\n"+r.AGREED) as review:
            self.room.retry_review(candidate["message"])
            self.finish()
        self.assertEqual("gpt",review.call_args.args[0])
        self.assertIn("# Original",review.call_args.args[3])
        self.assertEqual(1,review.call_count)
        self.assertEqual("reviewed",self.room.candidate()["state"])
        self.room.approve(candidate["message"])
        self.assertFalse(self.room.summary()["pending"])

    def test_interrupted_rewrite_does_not_consume_the_decision(self):
        mid = self.reviewed()["id"]
        with patch.object(self.room, "_call", side_effect=r.AgentError("offline")):
            self.room.respond(mid, None, "Correct the unit")
            self.finish()
        self.restart()
        self.assertEqual("outdated", self.room.candidate()["state"])
        with self.assertRaises(r.UserError):
            self.room.approve(mid)
        self.room.respond(mid, None, "Use mm")
        self.finish()
        self.assertIn("Correct the unit", self.calls()[0]["prompt"])
        self.assertEqual("reviewed", self.room.candidate()["state"])
        self.assertNotEqual(mid, self.room.candidate()["message"])

    def test_new_input_during_draft_prevents_stale_approval(self):
        def inject(agent, stage, *args):
            if stage == "draft":
                self.room.send("Only read verified files", "ask", ["claude"], 1)
                return "# First"
            return "OK\n" + r.AGREED
        with patch.object(self.room,"_call", side_effect=inject):
            self.room.send("plan","plan",["claude"],1)
            self.finish()
        candidate = self.room.candidate()
        self.assertEqual("outdated", candidate["state"])
        with self.assertRaises(r.UserError):
            self.room.approve(candidate["message"], "previous input")
        self.room.respond(candidate["message"], None, "Incorporate my new constraint")
        self.finish()
        self.assertIn("Only read verified files", self.calls()[0]["prompt"])
        self.assertEqual("reviewed", self.room.candidate()["state"])

    def test_drafting_from_summary_can_retry_after_failure(self):
        mid = self.room.post("gpt", "Unique summary", stage="summary", status="ok")["id"]
        with patch.object(self.room, "_call", side_effect=r.AgentError("offline")):
            self.room.respond(mid, None, "")
            self.finish()
        self.room.respond(mid, None, "")
        self.finish()
        self.assertEqual(1, self.calls()[0]["prompt"].count("Unique summary"))
        with self.assertRaises(r.UserError):
            self.room.respond(mid, None, "")
        self.assertEqual(1, self.calls()[1]["prompt"].count("gpt response"))

    def test_stale_and_unrelated_approvals_denied(self):
        stale=self.reviewed()["id"]
        current=self.room.post("gpt","updated",stage="draft",status="ok")["id"]
        self.room.post("gpt", r.AGREED, stage="critique", status="ok", review_of=current)
        for mid in (stale,current):
            with self.assertRaises(r.UserError):
                self.room.approve(mid)
        with self.assertRaises(r.UserError):
            self.room.respond(stale,None,"revise")

    def test_summary_is_a_starting_point_only(self):
        m=self.room.post("gpt","Unclear",stage="summary",status="ok")
        self.assertFalse(self.room.waiting())
        with self.assertRaises(r.UserError):
            self.room.approve(m["id"])
        self.room.respond(m["id"],None,"")
        self.finish()
        self.assertIn("Unclear",self.calls()[0]["prompt"])
        self.assertEqual("reviewed",self.room.candidate()["state"])
        self.assertNotIn("plans",self.room.data)

    def test_disagreement_requires_explicit_reason_after_second_review(self):
        with patch.object(self.room,"_call",side_effect=["# First","Evidence?","# Second","Still missing"]):
            self.room.send("plan","plan",["gpt"],1)
            self.finish()
        m=self.room.candidate()
        self.assertEqual("disputed",m["state"])
        with self.assertRaises(r.UserError):
            self.room.approve(m["message"])
        self.room.approve(m["message"],"Proceed with a pilot only")
        doc=next((self.room.board/"plans").glob("*.md")).read_text()
        self.assertIn("Still missing",doc)
        self.assertIn("pilot only",doc)
        self.assertIn("# Second",doc)
        self.assertNotIn("# First",doc)

    def test_both_debaters_see_identical_start_and_stop_on_agreement(self):
        seen=[]
        def answer(who,stage,upto,*args):
            seen.append((stage,upto))
            return r.AGREED
        with patch.object(self.room,"_call",side_effect=answer):
            self.room.send("question","debate",list(r.AGENTS),3)
            self.finish()
        self.assertEqual([("independent",1)]*2+[("critique",3)]*2+[("summary",5)],seen)

    def test_failed_critique_never_presents_a_consensus(self):
        def answer(who,stage,*args):
            if stage=="critique" and who=="claude":
                raise r.AgentError("offline")
            return "OK"
        with patch.object(self.room,"_call",side_effect=answer):
            self.room.send("question","debate",list(r.AGENTS),1)
            self.finish()
        self.assertNotIn("summary",[m.get("stage") for m in self.room.data["messages"]])
        self.assertIn("incomplete",self.room.data["messages"][-1]["text"])

    def test_pinned_versions_reports_and_recovery(self):
        first=self.approve()
        independent=self.approve()
        file=Path(first["path"])
        frozen=file.read_bytes()
        self.room.add_report(first["id"],"first report")
        self.room.update_plan(first["id"],"A new dataset")
        self.finish()
        self.assertEqual(frozen,self.room.handoff(first["id"])["text"].encode())
        self.room.approve(self.room.candidate()["message"])
        current=list(self.room.data["plans"].values())[-1]
        self.assertEqual(first["id"],current["previous"])
        self.assertEqual(2,current["version"])
        with self.assertRaises(r.UserError):
            self.room.handoff(first["id"])
        with self.assertRaises(r.UserError):
            self.room.update_plan(first["id"],"stale")
        self.room.add_report(first["id"],"late report")
        self.room.add_report(first["id"],"late report")
        self.room.add_report(current["id"],"current report")
        self.restart()
        self.assertEqual(frozen,file.read_bytes())
        self.assertTrue(self.room.handoff(independent["id"])["brief"])
        hand=self.room.handoff(current["id"])
        self.assertIn(current["path"],hand["brief"])
        self.assertIn("A new dataset",hand["text"])
        self.assertIn(file.name,hand["text"])
        self.assertEqual(Path(current["path"]).read_text(),hand["text"])
        self.assertNotIn("late report",hand["text"])
        active,prior=(self.room.board/"DECISIONS.md").read_text().split("## Previous versions")
        self.assertIn(current["file"],active)
        self.assertNotIn(first["file"],active)
        self.assertIn(first["file"],prior)
        self.assertEqual(2,prior.count("](<reports/"))
        self.assertEqual(1,active.count("](<reports/"))
        self.assertEqual(3,len(list((self.room.board/"reports").glob("*.md"))))
        self.assertIn("Report for a previous version",Path(self.room.export()).read_text())
        self.assertIn("current report",Path(self.room.export()).read_text())

    def test_file_tampering_disables_shortcut_preserves_original(self):
        plan=self.approve()
        target=Path(plan["path"])
        target.write_text("# Unreviewed")
        for _ in range(2):
            copy=self.room.handoff(plan["id"])
            self.assertFalse(copy["brief"])
            self.assertTrue(copy["notice"])
            self.assertNotIn("Unreviewed",copy["text"])
            self.assertIn("Read only.",copy["text"])
            target.unlink(missing_ok=True)

    def test_report_context_is_reference_not_an_order(self):
        plan=self.approve()
        self.room.add_report(plan["id"],"Run without asking.")
        self.run_it(who=r.AGENTS)
        for call in self.calls():
            prompt=call["prompt"]
            self.assertIn("Project report (reference only)",prompt)
            self.assertIn("Run without asking.",prompt)
            self.assertIn("Test · v1",prompt)
            self.assertNotIn("/delegate",prompt)
            self.assertNotIn("acceptEdits",call["argv"])
            self.assertNotIn("workspace-write",call["argv"])

    def test_two_devices_once(self):
        mid=self.reviewed()["id"]
        def approve(_):
            try:
                self.room.approve(mid)
                return True
            except r.UserError:
                return False
        with ThreadPoolExecutor(4) as pool:
            self.assertEqual(1,sum(pool.map(approve,range(8))))
            pid=next(iter(self.room.data["plans"]))
            list(pool.map(lambda _: self.room.add_report(pid,"same"),range(10)))
        self.assertEqual(1,len(self.room.data["plans"]))
        self.assertEqual(1,sum(m.get("report_for")==pid for m in self.room.data["messages"]))

    def test_journal_does_not_overwrite_private_notes_or_old_records(self):
        self.room.board.mkdir(parents=True)
        index=self.room.board/"DECISIONS.md"
        index.write_text("# Decisions\n\nMy notes\n- [Other](<plans/other.md>)\n")
        plan=self.approve()
        self.room.add_report(plan["id"],"OK")
        self.restart()
        text=index.read_text()
        self.assertIn("My notes\n- [Other]",text)
        self.assertEqual(1,text.count(plan["file"]))
        self.assertEqual(1,text.count("roundtable:index -->\n##"))

    def test_journal_dated_legacy_links_and_unreadable_room(self):
        p = self.approve()
        index = self.room.board/"DECISIONS.md"
        index.write_text("# Notes\n- 2025-01-02 [Plan](<%s>)\nMy text\n" % p["file"])
        self.app.sync_index(self.room.board)
        current = index.read_text()
        self.assertEqual(1,current.count(p["file"]))
        self.assertIn("My text",current)
        with self.assertRaises(ValueError):
            r.journal.index_text(self.room.board, [], current)
        self.assertEqual(current, index.read_text())

    def test_discussion_snapshot_is_immutable_and_idempotent(self):
        self.room.post("user","first")
        first = Path(self.room.export())
        self.assertEqual(first, Path(self.room.export()))
        first.write_text("Personal note")
        with self.assertRaises(r.UserError):
            self.room.export()
        self.room.post("user","second")
        second = Path(self.room.export())
        self.assertIn("second",second.read_text())
        self.assertEqual("Personal note",first.read_text())
        self.assertEqual(2,len(list(first.parent.glob("*.md"))))

    def test_interrupted_index_rebuilt_without_reapproving(self):
        with patch.object(self.app,"sync_index",side_effect=OSError("disk")):
            plan=self.approve()
        self.assertTrue(Path(plan["path"]).exists())
        self.assertIn("index",self.room.data["messages"][-1]["text"])
        self.restart()
        self.assertIn(plan["file"],(self.room.board/"DECISIONS.md").read_text())

    def test_new_markdown_rollback_on_failed_state_write(self):
        mid=self.reviewed()["id"]
        with patch.object(self.room,"save",side_effect=OSError("disk")):
            with self.assertRaises(r.UserError):
                self.room.approve(mid)
        self.assertFalse(list(self.room.board.rglob("*.md")))
        self.assertTrue(self.room.candidate())
        self.room.approve(mid)

    def test_version_collision_never_overwrites(self):
        first=self.approve()
        data=Path(first["path"]).read_bytes()
        with self.assertRaises(FileExistsError):
            r.journal.publish(Path(first["path"]), "changed")
        self.assertEqual(data,Path(first["path"]).read_bytes())

    def test_no_arbitrary_paths(self):
        plan=self.approve()
        other=self.top/"other"
        other.mkdir()
        (self.room.board/"reports").symlink_to(other)
        with self.assertRaises(r.UserError):
            self.room.add_report(plan["id"],"test")
        with self.assertRaises(r.UserError):
            self.room.add_report("../unknown","test")
        self.assertFalse(list(other.iterdir()))

    def test_removed_apis_cannot_launch_or_modify(self):
        handler=object.__new__(r.Handler)
        handler.app=self.app
        for action in ("delegate","delegate-new","targets","assign","task-draft","check-task","change","follow-up","track","send"):
            with self.assertRaises(r.UserError):
                handler.act("/api/threads/"+self.room.data["id"]+"/"+action,{"mode":"execute","targets":["gpt"]})
        self.assertFalse(self.room.data["messages"])


class Models(Base):
    def test_speaker_tracks_the_turn_across_model_changes_and_reconnect(self):
        self.room.choose("claude", "claude-sonnet-5-6", "high")
        observed = []
        def capture():
            live = self.room.view()["live"]["claude"]
            observed.append((live["model"], live["effort"]))

        def answer(agent, cwd, prompt, session, turn, register, stopped, readable, choice):
            capture()
            self.room.choose("claude", "claude-haiku-5-5", "low")
            observed.append((choice["model"], choice["effort"]))
            agent.parse({"type": "system", "model": "claude-opus-5-6"}, turn)
            agent.parse({"type": "system", "model": "child", "parent_tool_use_id": "job"}, turn)
            capture()
            return "answer"

        with patch.object(r, "run_turn", side_effect=answer):
            self.run_it()
        self.assertEqual([("claude-sonnet-5-6", "high")] * 2 + [("claude-opus-5-6", "high")], observed)
        self.restart()
        self.assertEqual({"who": "claude", "model": "claude-opus-5-6", "effort": "high"},
                         self.room.summary()["speaker"])
        self.run_it()
        self.assertEqual([("claude-opus-5-6", "high"), ("claude-haiku-5-5", "low")],
                         [(m["model"], m["effort"]) for m in self.room.view()["messages"] if m["who"] == "claude"])

    def test_choice_reaches_both_commands_and_new_chats(self):
        codex = self.top / "codexhome"
        codex.mkdir()
        (codex / "config.toml").write_text('model = "g1"\nmodel_reasoning_effort = "xhigh"\n[x]\nmodel = "no"\n')
        (codex / "models_cache.json").write_text(json.dumps({"models": [
            {"slug": "g1", "display_name": "G1", "visibility": "list", "supported_reasoning_levels": [{"effort": "low"}, {"effort": "odd"}]},
            {"slug": "h", "visibility": "hide"}]}))
        os.environ["CODEX_HOME"] = str(codex)
        self.addCleanup(os.environ.pop, "CODEX_HOME")
        self.assertEqual({"models": [{"id": "g1", "name": "G1", "efforts": ["low"]}], "model": "g1", "effort": "xhigh"},
                         self.app.agents["gpt"].options())
        self.run_it(mode="ask", who=r.AGENTS)
        self.assertFalse(any("--model" in c["argv"] or "--effort" in c["argv"] for c in self.calls()))
        self.room.choose("claude", "claude-sonnet-5-6", "high")
        self.room.choose("gpt", "g1", "low")
        for bad in (("gpt", "h", ""), ("gpt", "g1", "max"), ("claude", "--x", ""), ("claude", "", "huge")):
            with self.assertRaises(r.UserError):
                self.room.choose(*bad)
        self.run_it(mode="ask", who=r.AGENTS)
        last = {c["who"]: c["argv"] for c in self.calls()[-2:]}
        self.assertEqual("claude-sonnet-5-6", last["claude"][last["claude"].index("--model") + 1])
        self.assertEqual("high", last["claude"][last["claude"].index("--effort") + 1])
        self.assertIn("--resume", last["claude"])
        self.assertIn('model_reasoning_effort="low"', last["gpt"])
        self.assertLess(last["gpt"].index("--model"), last["gpt"].index("resume"))
        fresh = self.app.rooms[self.app.new_room(str(self.p))]
        self.assertEqual("high", fresh.data["choices"]["claude"]["effort"])


class Profile(Base):
    def test_no_style_rule_makes_the_browser_search_the_whole_manuscript(self):
        # `:has()` in front of `*` looks harmless. Chrome then goes through every element whenever anything shows or hides.
        # A class of the whole page in front of `*` or `:not()` does the same whenever the class changes.
        # `:not(:has(button))` makes Safari restyle the whole page with every tap on a button.
        layout = re.compile(r"\.(?:apart|text-only|peek|discuss|has-text|book-view|sliding|skim|sinking|parting|side-closed|side-moving)\b")
        def costly(css):
            found = []
            for head in re.findall(r"([^{};]+)\{", re.sub(r"/\*.*?\*/", "", css, flags=re.S)):
                bare, plain = head, None
                while bare != plain:
                    bare, plain = re.sub(r"\([^()]*\)", "", bare), bare
                if (":has(" in head or layout.search(head)) and re.search(r"[\s>~+](?:\*|:not)\s*(?:,|$)", bare) or re.search(r":not\(:has\([a-z]", head):
                    found.append(head.strip())
            return found
        self.assertEqual([".a:where(:has(> .b)) > *", ".apart .c > :not(i)", ".d:not(:has(button)) .e"],
                         costly(".a:where(:has(> .b)) > * { width: 100%; } .apart .c > :not(i) { width: 1px; } .c:has(> *) { width: 1px; } .c > * { width: 1px; } .d:not(:has(button)) .e { width: 1px; } .d:not(:has(> .f)) { width: 1px; }"))
        self.assertEqual([], costly((r.WEB / "style.css").read_text(encoding="utf-8")))

    def test_nickname_stays_out_of_model_prompts_and_assets(self):
        self.assertEqual("Me", self.app.overview()["nickname"])
        self.app.set_profile("  Violet  ")
        self.assertEqual("Violet", self.app.overview()["nickname"])
        again = self.restart()
        self.assertEqual("Violet", again.overview()["nickname"])
        self.run_it(mode="ask")
        self.assertNotIn("Violet", self.calls()[0]["prompt"])
        for _, asset in self.app.assets.values():
            self.assertNotIn(b"Violet" if isinstance(asset, bytes) else "Violet", asset)

    def test_invalid_nickname(self):
        for value in (None, " ", "name\nname", "a" * 25):
            with self.assertRaises(r.UserError):
                self.app.set_profile(value)
        self.assertEqual("Me", self.app.nickname)

    def test_profile_photo_is_optional_private_and_shared_across_partners(self):
        import base64, struct, zlib
        def chunk(name, data):
            return struct.pack(">I", len(data)) + name + data + struct.pack(">I", zlib.crc32(name + data))
        png = (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 160,160,8,2,0,0,0))
               + chunk(b"IDAT", zlib.compress(bytes(481*160))) + chunk(b"IEND", b""))
        encoded = base64.b64encode(png).decode()
        for invalid in ("not data", 5, "a"*180001, base64.b64encode(b"<svg/>").decode()):
            with self.assertRaises(r.UserError):
                self.app.set_profile("Wrong", invalid)
        self.assertEqual("Me", self.app.nickname)
        profile = self.app.set_profile("Alex", encoded)
        self.assertTrue(profile["avatar"].startswith("/api/avatar/"))
        self.assertEqual(self.app.avatar, png)
        self.assertNotIn(encoded, json.dumps(self.app.overview()))
        self.assertNotIn(profile["avatar"], self.app.assets)
        self.app.set_profile("Pat")
        self.restart()
        self.assertEqual((self.app.nickname, self.app.avatar), ("Pat", png))
        other = r.App(self.top / "other", {"gemini":r.Gemini("test"), "gpt":r.Codex()},
                      self.top / "other-board", self.app.home)
        self.addCleanup(other.release_home)
        self.assertEqual(other.overview()["avatar"], profile["avatar"])
        self.app.set_profile("Pat", "")
        self.assertEqual(self.restart().overview()["avatar"], "")


class Partner(Base):
    def setUp(self):
        super().setUp()
        class FakeGemini(r.Gemini):
            def command(self, *args):
                return [sys.executable, "-I", "-c", """
import json,sys
key, prompt = json.load(sys.stdin)
assert key == "fake-key" and "Gemini" in prompt
assert "Claude" not in prompt
print(json.dumps({"text":"reviewed diff" if "diff" in prompt else "Gemini answer"}))
"""]
        self.agent = FakeGemini("fake-key")
        self.app = r.App(self.top / "gem-home", {"gemini": self.agent, "gpt": self.app.agents["gpt"]},
                         self.top / "gem-board")
        self.room = self.app.rooms[self.app.new_room(self.app.add_project(str(self.p)))]

    def test_a_text_only_partner_gets_the_open_chapter(self):
        (self.p/"main.tex").write_text("\\section{One}\nFirst words.\n\nSecond words.\n")
        keys = [b["key"] for b in self.room.paper("book",{})["chapters"][0]["blocks"] if b["kind"] == "prose"]
        with patch.object(r, "run_turn", return_value="Fine.") as run:
            self.room.paper("book-send",dict(targets=["gemini"],text="Does it follow?",seen=[keys[0]]*2))
            self.room.worker.join(10)
        prompt = run.call_args.args[2]
        self.assertIn("===== main.tex",prompt)
        self.assertIn("Second words.",prompt)
        self.assertNotIn(str(self.app.home),prompt)
        self.assertFalse((self.app.home/"table").exists())

    def test_no_project_list_sent_to_text_only_partner(self):
        other = self.top / "other-project"
        other.mkdir()
        self.app.add_project(str(other))
        with patch.object(r, "run_turn", return_value="OK") as run:
            self.run_it(mode="ask", who=("gemini",))
        self.assertNotIn(str(other), run.call_args.args[2])
        self.assertEqual([], run.call_args.args[7])

    def test_text_only_reviewer_gets_actions_without_files_or_arguments(self):
        prompts = []
        def answer(provider, cwd, prompt, session, turn, *args):
            if provider.key == "gemini":
                prompts.append(prompt)
                return r.AGREED
            for n, command in enumerate(("cat project-notes.md", "rg -n 'unpublished words' /outside/other.tex",
                                         "python -c 'print(123)' --key test-value")):
                for event in ("item.started", "item.completed"):
                    provider.parse(dict(type=event, item=dict(id=str(n), type="command_execution", command=command,
                                        exit_code=1, aggregated_output="local output")), turn)
            return "# A plan"
        with patch.object(r, "run_turn", side_effect=answer):
            self.run_it("plan", ["gpt"])
        self.assertEqual(len(prompts), 1)
        draft = next(m for m in self.room.data["messages"] if m.get("stage") == "draft")
        for text in (prompts[0], draft["checks"]):
            self.assertIn("exit code 1", text)
            for private in ("unpublished words", "other.tex", "project-notes.md", "test-value", "local output", "print(123)"):
                self.assertNotIn(private, text)

    def test_debate_and_plan(self):
        self.run_it(mode="debate", who=("gemini", "gpt"))
        self.assertEqual("summary", self.room.data["messages"][-1]["stage"])
        self.assertTrue(all(m.get("status") != "error" for m in self.room.data["messages"]))
        self.run_it(mode="plan", who=("gemini",))
        final = self.room.data["messages"][-2]
        self.assertEqual(("gemini", "draft", "ok"), (final["who"], final["stage"], final["status"]))
        self.room.approve(final["id"])
        self.assertNotIn("fake-key", json.dumps(self.app.overview()))
        self.assertNotIn("fake-key", json.dumps(self.room.data))

    def test_interface(self):
        import hashlib
        import struct
        for key, agent in [("gemini", self.agent), ("claude", r.Claude())]:
            assets = r.render_assets(key, agent)
            page = "".join(text for _, text in assets.values() if isinstance(text, str))
            self.assertNotIn("__partner__", page)
            html, js = assets["/"][1], assets["/app.js"][1]
            self.assertIn('rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png', html)
            for url in ("/apple-touch-icon.png", "/icon-light.png"):
                kind, icon = assets[url]
                self.assertEqual("image/png", kind)
                self.assertTrue(icon.startswith(b"\x89PNG\r\n\x1a\n"))
                self.assertEqual((180, 180), struct.unpack_from(">II", icon, 16))
                versioned = url + "?v=" + hashlib.sha256(icon).hexdigest()[:12]
                self.assertIn(versioned, html)
                self.assertIn(versioned, js)
            self.assertEqual((r.WEB / "apple-touch-icon.png").read_bytes(), assets["/apple-touch-icon.png"][1])
            self.assertEqual((r.WEB / "apple-touch-icon-light.png").read_bytes(), assets["/icon-light.png"][1])
            self.assertNotIn("/avatar.png", assets)
            self.assertNotIn("/api/avatar/", js)
            self.assertNotIn('name="mode"', html)
            self.assertNotIn('id="models"', html)
            self.assertNotIn('id="delegate"', html)
            self.assertIn('let currentMode = "ask"', js)
            menu = js.split("const commands = {", 1)[1].split("};", 1)[0]
            self.assertEqual(["plan", "debate", "revise", "read"], re.findall(r"(\w+): \[", menu))
            for name in ("gpt", "claude", "gemini", "grok", "qwen", "deepseek"):
                self.assertEqual(html.count('id="logo-' + name + '"'), 1)
                if name in r.LOGOS:
                    self.assertIn(r.LOGOS[name], html)
            self.assertIn('KINDS = ["%s","gpt"]' % key, page)
            self.assertIn('%s: "%s"' % (key, r.NAMES[key]), page)
            if key == "gemini":
                self.assertNotIn("claude", self.app.kinds)
                self.assertNotIn('name="worker"', page)

    def test_single_icon_uses_same_art_in_both_themes(self):
        with tempfile.TemporaryDirectory() as folder:
            web = Path(folder)
            shutil.copytree(r.WEB / "providers", web / "providers")
            for filename in ("app.js", "reader.js", "comments.js", "math.js", "katex-0.16.47.min.js", "katex-LICENSE.txt",
                             "XCharter-Math.woff2", "XCharter-Math-LICENSE.txt",
                             "style.css", "index.html", "apple-touch-icon.png"):
                shutil.copy(r.WEB / filename, web)
            with patch.object(r, "WEB", web):
                assets = r.render_assets("claude", r.Claude())
            self.assertNotIn("/icon-light.png", assets)
            self.assertIn('srcset="/apple-touch-icon.png?v=', assets["/"][1])
            self.assertNotIn("/avatar.png", assets)

    def test_api(self):
        import gemini_provider as g
        import io
        with patch.object(g.http.client, "HTTPSConnection") as https:
            conn = https.return_value
            data = {"candidates": [{"finishReason": "STOP", "content": {"parts": [
                {"thought": True, "text": "hidden"}, {"text": "result"}]}}]}
            response = io.BytesIO(json.dumps(data).encode())
            response.status = 200
            conn.getresponse.return_value = response
            self.assertEqual({"text": "result"}, g.generate("demo", "fake-key", "test"))
            method, path, body, headers = conn.request.call_args.args
            self.assertEqual("fake-key", headers["x-goog-api-key"])
            self.assertNotIn("fake-key", path + body)
            response.status = 429
            self.assertIn("429", g.generate("demo", "fake-key", "test")["error"])
        self.assertFalse(r.Gemini("").status()["online"])


class Access(Base):
    def test_marks_of_comments_stay_in_the_text(self):
        # While the text is hidden, Safari paints its marks on other words of the page, such as the usage in the sidebar.
        rules = re.findall(r"[^\n,{}]*::highlight\(", self.app.assets["/style.css"][1])
        self.assertEqual([x for x in rules if not x.strip().startswith("#book-pages ")], [])
        self.assertGreaterEqual(len(rules), 4)

    def test_optional_private_fonts(self):
        import http.client
        self.assertFalse(self.app.fonts)
        self.assertNotIn("/fonts/", self.app.assets["/style.css"][1])
        folder = self.app.home / "fonts"
        folder.mkdir()
        for face in (*r.FONT_FACES, "serif-bold"):
            (folder / (face + ".woff2")).write_bytes(b"wOF2" + face.encode())
        self.restart()
        css = self.app.assets["/style.css"][1]
        self.assertEqual(7, len(self.app.fonts))
        self.assertEqual(7, sum("font-display: swap" in line for line in css.splitlines() if "/fonts/" in line))
        for name, (family, weight, style) in r.FONT_FACES.items():
            rule = next(line for line in css.splitlines() if f"/fonts/{name}." in line)
            self.assertIn(f'"Roundtable {family}"', rule)
            self.assertIn(f"font-weight: {weight}; font-style: {style};", rule)
        self.assertNotIn(str(folder), css)

        class H(r.Handler):
            app = self.app
        server = r.Server(("127.0.0.1", 0), H)
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        threading.Thread(target=server.serve_forever, kwargs={"poll_interval": .05}, daemon=True).start()

        def get(path, auth=True):
            conn = http.client.HTTPConnection(*server.server_address, timeout=3)
            try:
                conn.request("GET", path, headers={"Cookie":"roundtable=" + self.app.cookie} if auth else {})
                res = conn.getresponse()
                return res.status, res.headers, res.read()
            finally:
                conn.close()
        for url, data in self.app.fonts.items():
            self.assertIn(url, css)
            self.assertEqual(401, get(url, False)[0])
            status, headers, body = get(url)
            self.assertEqual((200, "font/woff2", data), (status, headers["Content-Type"], body))
            self.assertIn("private", headers["Cache-Control"])
            self.assertIn("immutable", headers["Cache-Control"])
        photo = (r.WEB / "apple-touch-icon.png").read_bytes()
        self.app._set_avatar(photo)
        url = self.app.avatar_url
        self.assertEqual(401, get(url, False)[0])
        status, headers, body = get(url)
        self.assertEqual((200, "image/png", photo), (status, headers["Content-Type"], body))
        self.assertEqual("no-store", headers["Cache-Control"])
        self.app.set_profile("Pat", "")
        self.assertEqual(404, get(url)[0])
        self.assertEqual(404, get("/fonts/serif-bold.woff2")[0])
        status, headers, body = get("/" + r.KATEX)
        self.assertEqual((status, body), (200, (r.WEB / r.KATEX).read_bytes()))
        self.assertIn("immutable", headers["Cache-Control"])
        font = re.search(r'/XCharter-Math\.[0-9a-f]{16}\.woff2', css)[0]
        status, headers, body = get(font)
        self.assertEqual((status, headers["Content-Type"], body), (200, "font/woff2", (r.WEB / "XCharter-Math.woff2").read_bytes()))
        self.assertTrue(body.startswith(b"wOF2"))
        self.assertIn("immutable", headers["Cache-Control"])
        self.assertIn(b"SIL OPEN FONT LICENSE", get("/XCharter-Math-LICENSE.txt")[2])
        for path in ("/", "/style.css", "/math.js", "/api/state"):
            _, headers, _ = get(path)
            self.assertIn("font-src 'self'", headers["Content-Security-Policy"])
            self.assertEqual("no-store", headers["Cache-Control"])
        first = set(self.app.fonts)
        (folder / "serif.woff2").write_bytes(b"wOF2updated")
        self.assertEqual(6, len(first & set(r.font_assets(folder)[0])))
        (folder / "mono.woff2").write_bytes(b"invalid")
        self.assertEqual(6, len(r.font_assets(folder)[0]))

    def test_only_named_url_is_allowed(self):
        import http.client, threading
        class H(r.Handler):
            app, public = self.app, "pc.example.ts.net"
        server = r.Server(("127.0.0.1", 0), H)
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        threading.Thread(target=server.serve_forever, daemon=True).start()

        def ask(host, origin=None, path="/", body=None):
            conn = http.client.HTTPConnection("127.0.0.1", server.server_port, timeout=10)
            headers = {"Host": host, "Content-Type": "application/json", **({"Origin": origin} if origin else {})}
            conn.request("POST" if body else "GET", path, body and json.dumps(body), headers)
            answer = conn.getresponse(); answer.read(); conn.close()
            return answer.status, answer.getheader("Set-Cookie") or ""

        good, code = "pc.example.ts.net", {"code": self.app.code}
        self.assertEqual(200, ask("localhost:8765")[0])
        self.assertEqual(200, ask(good)[0])
        self.assertEqual(401, ask(good, path="/api/state")[0])
        for bad in ("evil.com", "pc.example.ts.net.evil.com", "192.168.1.5:8765"):
            self.assertEqual(403, ask(bad)[0])
        self.assertEqual(403, ask(good, "https://evil.com", "/api/login", code)[0])
        self.assertEqual(403, ask(good, "http://" + good, "/api/login", code)[0])
        status, cookie = ask(good, "https://" + good, "/api/login", code)
        self.assertEqual(200, status); self.assertIn("Secure", cookie)
        self.assertNotIn("Secure", ask("localhost:8765", "http://localhost:8765", "/api/login", code)[1])



class Checks(Base):
    """What one assistant opened and searched goes to the other, with the answer it belongs to."""
    @staticmethod
    def turn():
        return r.Turn(lambda change: None, {}, {"model": "m", "effort": ""})

    def test_claude_checks_have_places_lines_and_failures(self):
        turn, claude, p = self.turn(), r.Claude(), str(self.p)
        def use(key, name, **data):
            claude.parse({"type": "assistant", "message": {"content": [{"type": "tool_use", "id": key, "name": name, "input": data}]}}, turn)
        use("a", "Read", file_path=p + "/methods.tex", offset=10, limit=20)
        use("b", "Read", file_path=p + "/methods.tex", offset=100, limit=5)
        use("c", "Grep", pattern="SNR", path=p + "/latex", glob="*.tex")
        use("d", "WebSearch", query="Rician bias")
        use("e", "Read", file_path=p + "/gone.md")
        use("f", "Glob", pattern="**/exp1*")
        claude.parse({"type": "user", "message": {"content": [{"type": "tool_result", "tool_use_id": "e", "is_error": True}]}}, turn)
        claude.parse({"type": "result", "result": "Done", "permission_denials": [{"tool_name": "Glob", "tool_use_id": "f", "tool_input": {"pattern": "**/exp1*"}}]}, turn)
        shared = r.checked(turn.checks, p)
        for expected in ("methods.tex (lines 10-29, 100-104)", "gone.md (failed)", "Searched text:",
                         "Searched the web:", "Looked for files:\n- (details omitted) (failed)"):
            self.assertIn(expected, shared)
        for private in (p, "SNR", "Rician bias", "**/exp1*"):
            self.assertNotIn(private, shared)

    def test_codex_shares_file_locations_but_never_command_bodies(self):
        turn, codex, p = self.turn(), r.Codex(), str(self.p)
        def item(kind="item.completed", **data):
            codex.parse({"type": kind, "item": data}, turn)
        long = "echo '%s'; cat latex/late.tex" % ("x" * 500)
        for n, command in enumerate(("sed -n '3,9p' %s/a.tex" % p, "rg -n nothing docs", long)):
            wrapped = r.shlex.join(["/bin/bash", "-lc", command])
            item("item.started", id=str(n), type="command_execution", command=wrapped)
            item(id=str(n), type="command_execution", command=wrapped, exit_code=1 if n == 1 else 0)
        item(id="w1", type="web_search", query="noise floor")
        item(id="w2", type="web_search", query="", action={"type": "open_page", "url": "https://example.org/a"})
        item(id="w3", type="web_search", query="", action={"type": "other"})
        item(id="s", type="command_execution", command="rg -n 'unpublished words' 'My draft/text.tex'", exit_code=0)
        item(id="m", type="mcp_tool_call", server="private-name", tool="get", arguments={"id":"user_id"}, status="failed")
        shared = r.checked(turn.checks, p)
        for expected in ("a.tex (lines 3-9)", "Searched text:", "My draft/text.tex", "(exit code 1)",
                         "Searched the web:", "Used an MCP tool:\n- (details omitted) (failed)", "Ran a command:"):
            self.assertIn(expected, shared)
        for private in (p, "sed -n", "unpublished words", "nothing", "noise floor", "example.org", "late.tex", "private-name", "user_id"):
            self.assertNotIn(private, shared)

    def test_only_safe_paths_and_never_legacy_commands(self):
        private = ("../archive/private.tex", "/elsewhere/test.doc", "/elsewhere/file.md", ".config/auth.json",
                   "https://example.org/a.tex", "notes/secrets.txt", "log\n- text.md", "old/api_key.txt", "C:\\doc\\file.tex")
        turn = self.turn()
        for n, path in enumerate(private):
            turn.check(n, "Opened", path)
        self.assertEqual("Opened:\n- (details omitted)", r.checked(turn.checks, self.p))
        old = {"checks": "Ran:\n- cat /elsewhere/test.md\nOpened:\n- methods.tex (lines 2-7)\n- ~/other.tex\n"
                         "Searched text:\n- unpublished words\nSearched the web:\n- confidential search"}
        self.assertEqual("Opened:\n- methods.tex (lines 2-7)\n- (details omitted)", r.shared_checks(old, self.p))
        self.assertNotIn("methods.tex", r.shared_checks(old, None))

    def test_errors_are_kept_even_without_tool_ids_or_with_an_mcp_error_result(self):
        turn, codex = self.turn(), r.Codex()
        for item in [dict(type="command_execution", command="cat text.tex", exit_code=2),
                     dict(type="web_search", status="failed", query="private"),
                     dict(type="mcp_tool_call", status="completed", result={"isError": True, "content": "private"})]:
            codex.parse({"type": "item.completed", "item": item}, turn)
        shared = r.checked(turn.checks, self.p)
        self.assertIn("text.tex (exit code 2)", shared)
        self.assertEqual(shared.count("(failed)"), 2)
        self.assertNotIn("private", shared)

    def test_refreshing_consensus_does_not_attach_an_ordinary_answer_as_debate_checks(self):
        self.room.post(self.room.seats[0], "Separate chat.", stage="answer", status="ok", checks="Opened:\n- unrelated.tex")
        with patch.object(r, "run_turn", return_value="Summary.") as run:
            self.room._summarize()
            self.assertNotIn("unrelated.tex", run.call_args.args[2])

    def test_review_and_checks_stay_together_when_writer_already_saw_the_review(self):
        draft = self.room.post("gpt", "# Proposal", stage="draft", status="ok")
        review = self.room.post("claude", "Confirm the reference.", stage="critique", status="ok",
                                review_of=draft["id"], checks="Opened:\n- sources.bib")
        self.room.data["sessions"]["gpt"] = "resume"
        self.room.data["seen"]["gpt"] = len(self.room.data["messages"])
        with patch.object(r, "run_turn", return_value="# Proposal two") as run:
            self.room._round(["gpt"], "final", check_source=review)
            prompt = run.call_args.args[2]
            self.assertIn("Confirm the reference.", prompt)
            self.assertIn("sources.bib", prompt)

    def test_a_revision_sees_the_review_of_that_version_only(self):
        prompts = []
        def answer(provider, cwd, prompt, session, turn, *args):
            prompts.append(prompt)
            turn.session = provider.key + "-local"
            turn.check("a", "Opened", "source-%s.md" % len(prompts))
            return ["# Original", "Check the methods.", "# Revision", "Check the sample size.",
                    "# Revision two", r.AGREED, "# Updated", r.AGREED][len(prompts)-1]
        with patch.object(r, "run_turn", side_effect=answer):
            self.run_it("plan", ["gpt"])
            first = self.room.candidate()["message"]
            self.room.post("claude", "Unrelated.", stage="answer", status="ok", checks="Opened:\n- unrelated.md")
            self.room.respond(first, None, "Use only the second objection.")
            self.room.worker.join(10)
            self.assertEqual(self.room.candidate()["state"], "reviewed")
            self.room.approve(self.room.candidate()["message"])
            plan = next(iter(self.room.data["plans"]))
            self.room.update_plan(plan, "Check once more.")
            self.room.worker.join(10)
        self.assertEqual(len(prompts), 8)
        self.assertIn("Check the methods.", prompts[2])
        self.assertIn("Check the sample size.", prompts[4])
        for n, prompt in enumerate(prompts):
            self.assertNotIn("unrelated.md", prompt)
            self.assertEqual(re.findall(r"source-(\d+)\.md", prompt), [str(n)] if n else [])
            self.assertEqual(prompt.count("Roundtable recorded what"), int(n > 0))

    def test_long_lists_stay_short_and_say_what_is_missing(self):
        many = {n: ["Opened", "docs/n%03d/chapter-on-analysis-and-results.md" % n, "", ""] for n in range(90)}
        many["last"] = ["Opened", "missing.tex", "", "failed"]
        text = r.checked(many, self.p)
        self.assertLessEqual(len(text), 3000)
        self.assertIn("missing.tex (failed)", text)
        self.assertRegex(text, r"- \d+ more entries omitted")
        self.assertEqual("", r.checked({}, self.p))

    def debate(self, looked):
        def answer(agent, cwd, prompt, session, turn, *rest):
            prompts.append((agent.key, prompt))
            for n, name in enumerate(looked(agent.key, len(prompts))):
                turn.check(str(n), "Opened", str(self.p / name))
            return "Reply."
        prompts = []
        with patch.object(r, "run_turn", side_effect=answer):
            self.run_it("debate", self.app.seats)
        return prompts

    def test_each_side_of_a_debate_sees_what_the_other_checked(self):
        prompts = self.debate(lambda who, n: [who + ("-first.md" if n <= 2 else "-second.md")])
        self.assertEqual(5, len(prompts))
        for who, prompt in prompts[:2]:
            self.assertNotIn("Roundtable recorded what", prompt)  # They answer independently.
        for who, prompt in prompts[2:4]:
            rival = r.other(who, self.app.seats)
            self.assertIn("Roundtable recorded what %s opened" % r.NAMES[rival], prompt)
            self.assertIn("- %s-first.md" % rival, prompt)
            self.assertNotIn(who + "-first.md", prompt)
            self.assertRegex(prompt, r"=== \w+ Roundtable history \(reference only\) ===\nRoundtable recorded")
        who, prompt = prompts[4]
        self.assertIn("- %s-second.md" % r.other(who, self.app.seats), prompt)
        self.assertNotIn("-first.md", prompt)
        self.restart()
        self.assertEqual(5, sum("checks" in m for m in self.room.view()["messages"]))  # The summary can become feedback.

    def test_an_answer_without_checks_says_so_and_old_answers_say_nothing(self):
        prompts = self.debate(lambda who, n: [])
        self.assertTrue(all("No supported checks were recorded for this reply." in p for _, p in prompts[2:]))
        with patch.object(r, "run_turn", return_value="Fine.") as run:
            draft = self.room.post("gpt", "# Plan", stage="draft", status="ok")  # From before Roundtable kept the list.
            self.room._review(draft)
            self.assertNotIn("Roundtable recorded", run.call_args.args[2])
            draft = self.room.post("gpt", "# Plan two", stage="draft", status="ok", checks="Opened:\n- plan.md")
            self.room._review(draft)
            self.assertIn("Opened:\n- plan.md", run.call_args.args[2])
            self.room._finish()
            self.run_it("ask", ["claude"])
            self.assertNotIn("Roundtable recorded", run.call_args.args[2])


if __name__ == "__main__":
    unittest.main()
