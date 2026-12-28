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
    print(json.dumps({"type": "thread.started", "thread_id": "g-test"}))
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
        self.room._call = lambda *a: "Shorter.\n```passage\n" + text + "\n```"
        data = self.room.paper("book", {})
        base = next((m["id"] for m in reversed(self.room.data["messages"]) if m.get("book")), None)
        self.room.paper("book-turn", dict(base=base, draft=data["drafts"]["version"], path=ch["path"], stamp=ch["stamp"],
                                          at=block["key"], agent="gpt", stage="rewrite", text="shorter"))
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

    def test_edits_name_the_section_and_follow_their_manuscript(self):
        self.room.paper("book-source", {"paths":[self.MAIN]})
        paper = self.room.paper("book", {})["chapters"][0]
        self.turn(paper, next(b for b in paper["blocks"] if b.get("number") == "2"), "We scanned a phantom.")
        edit = self.room.data["messages"][-1]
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
        self.assertEqual(self.room.paper("chapter",{})["citations"],labels)
        with self.assertRaises(r.UserError):
            self.room.paper("chapter",{"path":"latex/build/main.bbl"})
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
        self.assertEqual(self.room.paper("chapter",{})["crossrefs"],labels)
        with self.assertRaises(r.UserError):
            self.room.paper("chapter",{"path":"latex/build/main.aux"})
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
        self.assertEqual((equation["kind"], equation["text"]), ("tex", raw))
        defs.write_bytes(b"\xff")
        self.assertEqual(self.room.paper("book", {})["macros"], {})
        defs.rename(root / "private.tex")
        defs.symlink_to(root / "private.tex")
        self.assertEqual(self.room.paper("book", {})["macros"], {})

    def cursor(self):
        base = next((m["id"] for m in reversed(self.room.data["messages"]) if m.get("book")), None)
        return dict(base=base, draft=self.room.drafts.version)

    def turn(self,where,reply,stage="rewrite",text="Edit",**kw):
        agent=kw.pop("agent","gpt" if stage=="rewrite" else "claude")
        args=dict(where,**self.cursor(),agent=agent,stage=stage,text=text,**kw)
        with patch.object(r,"run_turn",return_value=reply) as run:
            self.room.paper("book-turn",args)
            self.room.worker.join(10)
            msg=self.room.data["messages"][-1]
            self.assertEqual(msg.get("status"),"ok",msg)
            self.assertIsNone(self.room.busy)
            self.assertNotIn("extra",self.room.data["messages"][-2])
            return msg,run.call_args.args[2]

    def test_book_selection_quote_stays_with_the_exchange(self):
        edit,_ = self.turn(self.first,"New.\n```passage\nmeasured\n```",span=[6,11])
        self.assertEqual(edit["book_quote"],"small")
        self.assertEqual(self.room.data["messages"][-2]["book_quote"],"small")  # Shown above the author's own note.
        self.assertNotIn("book_quote",self.room.drafts.snapshot()["history"][0])
        review,_ = self.turn(self.first,"Looks right.","guidance",proposal=edit["id"],span=[6,14])
        self.assertEqual(review["book_quote"],"measured")
        self.restart()
        self.assertEqual(self.room.view()["messages"][-1]["book_quote"],"measured")
        follow,_ = self.turn(self.first,"More.","guidance",proposal=edit["id"])
        self.assertNotIn("book_quote",follow)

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
        figure, table = [b["view"]["parts"] for b in blocks if b.get("view")]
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

    def test_captions_work_as_paragraphs(self):
        blocks = self.with_floats()
        body = [b for b in blocks if b["kind"]=="prose" and "caption" not in b]
        captions = [b for b in blocks if "caption" in b]
        self.assertEqual([b["number"] for b in body],["1","2"])  # Captions do not count.
        self.assertEqual([(b["number"],b["text"]) for b in captions],
                         [("Figure 2.1","A small bias\nof the \\textbf{fit} at $90^\\circ$."),("Table 2.2","Median error.")])
        for b in captions:
            self.assertFalse(b.get("gap"))
        chapter = self.chapters[1]
        where = [dict(path=chapter["path"],stamp=chapter["stamp"],at=b["key"]) for b in captions]
        for change, text in zip(where,("Bias of the \\textbf{fit} at $90^\\circ$.","Median error, lower is better.")):
            edit, prompt = self.turn(change,"Shorter.\n```passage\n"+text+"\n```")
            self.assertEqual(edit["revisions"],{change["at"]:text})
            self.assertIn("The caption of ",prompt)
            self.room.paper("book-decision",dict(change,**self.cursor(),proposal=edit["id"],accept=True))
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
        chapter = self.chapters[1]
        where = dict(path=chapter["path"],stamp=chapter["stamp"],at=captions[0]["key"])
        for change in ("book-delete","book-join"):
            with self.assertRaises(r.UserError):
                self.room.paper(change,dict(where,**self.cursor()))
        with self.assertRaises(r.UserError):
            self.room.paper("book-split",dict(where,**self.cursor(),span=[2,7],side="before"))
        edit, _ = self.turn(where,"Two parts.\n```passage\nFirst part.\n\nSecond part.\n```")
        self.assertFalse(edit.get("revisions"))

    def test_delete_sentences_from_pending_draft(self):
        initial = "Keep 🪐.\nRemove first.\nRemove second.\nKeep this."
        original = self.intro.read_bytes()
        edit,_ = self.turn(self.first,"```passage\n"+initial+"\n```")
        span = [initial.index("Remove"),initial.rindex("Keep")-1]
        deleted,prompt = self.turn(self.first,"Delete both.\n```passage\n```",proposal=edit["id"],span=span)
        key = self.first["at"]
        self.assertIn("empty passage block",prompt)
        self.assertEqual(deleted["text"],"Delete both.")
        self.assertEqual(deleted["book_quote"],"Remove first.\nRemove second.")
        self.assertEqual(deleted["previous"][key],initial)
        self.assertEqual(deleted["revisions"][key],"Keep 🪐.\nKeep this.")
        self.assertEqual(self.room.drafts.snapshot()["saved"],{})
        with self.assertRaises(r.UserError):
            self.room.paper("book-decision",dict(self.first,**self.cursor(),proposal=edit["id"],accept=True))
        self.room.paper("book-decision",dict(self.first,**self.cursor(),proposal=deleted["id"],accept=True))
        self.restart()
        self.assertIn("Keep 🪐.\nKeep this.",self.room.paper("book-copy",self.cursor())["text"])
        self.assertEqual(original,self.intro.read_bytes())

    def test_empty_replacement_needs_valid_selection_and_complete_fences(self):
        empty = "Remove.\n```passage\n```"
        suggest = r.passage.suggestion
        self.assertEqual(suggest(empty,"One small step.",[4,9]),"One step.")
        self.assertEqual(suggest("```passage\r\n\r\n```","First. Second.",[0,6]),"Second.")
        self.assertEqual(suggest(empty,"First. Second.",[7,14]),"First.")
        self.assertEqual(suggest(empty,"甲乙丙",[1,2]),"甲丙")
        self.assertEqual(suggest(empty,"One.\n\nTwo.\n\nThree.",[6,10]),"One.\n\nThree.")
        for span in (None,[0,3],[2,5],[2,2]):
            self.assertIsNone(suggest(empty,"abc",span))
        for reply in ("Delete it.",empty[:-1],empty+"\nExtra.",empty+"\n"+empty):
            self.assertIsNone(suggest(reply,"abc",[1,2]))
        for scope in (self.first,self.mini):
            m,_ = self.turn(scope,empty)
            self.assertNotIn("revisions",m)
            self.assertNotIn("```",m["text"])
        self.assertEqual(r.manuscript.revision(empty,dict(book=dict(keys=["key"]),span=[0,5]),
                         dict(texts=["Only.\n\\par\\endgroup"])),{})

    def test_failed_deletion_recovery_is_explicit_and_version_bound(self):
        edit,_ = self.turn(self.first,"```passage\nOne small step.\n```")
        text = "Delete.\n```passage\n```" + r.manuscript.LEGACY_FAILURE
        def failure(quote):
            return self.room.post("gpt",text,book=edit["book"],proposal=edit["id"],span=[4,9],
                                  book_quote=quote,stage="rewrite",status="ok")
        stale = failure("wrong")
        with self.assertRaises(r.UserError):
            self.room.paper("book-recover",dict(self.cursor(),message=stale["id"]))
        old = failure("small")
        self.restart()
        self.assertTrue(self.room.view()["messages"][-1]["retry_deletion"])
        self.assertEqual(self.room.drafts.version,edit["id"])
        with patch.object(r,"run_turn") as run:
            result = self.room.paper("book-recover",dict(self.cursor(),message=old["id"]))
            run.assert_not_called()
        self.assertEqual(self.room.message(old["id"])["text"],text)
        self.assertEqual(self.room.message(result["id"])["revisions"][self.first["at"]],"One step.")
        self.assertEqual(self.room.drafts.snapshot()["saved"],{})
        with self.assertRaises(r.UserError):
            self.room.paper("book-recover",dict(self.cursor(),message=old["id"]))

    def test_recover_larger_selection_after_deleting_only_its_last_sentence(self):
        key = self.first["at"]
        draft = "Intro.\nOne.\nTwo.\nEnd."
        edit,_ = self.turn(self.first,"```passage\n"+draft+"\n```")
        def failure(start):
            return self.room.post("gpt","Delete.\n```passage\n```" + r.manuscript.LEGACY_FAILURE,
                                  book=edit["book"],proposal=edit["id"],span=[start,16],
                                  book_quote=draft[start:16],stage="rewrite",status="ok")
        both, last = failure(7), failure(12)
        def recover(message,proposal):
            args = dict(self.cursor(),message=message["id"],proposal=proposal["id"])
            return self.room.message(self.room.paper("book-recover",args)["id"])
        shorter = recover(last,edit)
        self.assertEqual(shorter["revisions"][key],"Intro.\nOne.\nEnd.")
        with self.assertRaises(r.UserError):
            recover(last,shorter)
        full = recover(both,shorter)
        self.assertEqual(full["previous"],shorter["revisions"])
        self.assertEqual(full["book_quote"],"One.")
        self.assertEqual(full["revisions"][key],"Intro.\nEnd.")
        with self.assertRaises(r.UserError):
            recover(last,full)

    def test_book_scope_and_shared_editorial_context(self):
        self.assertEqual(["First","Discussion"],[ch["title"] for ch in self.chapters])
        self.assertTrue(self.room.view()["has_book"])
        self.assertEqual(self.room.data["messages"],[])
        self.turn(self.first,"Choose a sharper adjective.","guidance","Make the contrast precise.")
        m,prompt=self.turn(self.first,"Revised.\n```passage\nmeasured\n```",span=[6,11])
        self.assertIn("sharper adjective",prompt)
        self.assertIn("Make the contrast",prompt)
        self.assertIn("Brief.",prompt)
        self.assertIn("Another sentence.",prompt)
        self.assertIn("Next section.",prompt)
        self.assertNotIn("Last one.",prompt)
        self.assertEqual(m["revisions"][self.first["at"]],"One 🪐 measured step.")
        _,review=self.turn(self.first,"Reads well.","guidance",proposal=m["id"])
        self.assertIn("Revised.",review)
        self.assertIn("measured step",review)
        _,independent=self.turn(self.first,"First impression","readback",proposal=m["id"])
        self.assertIn("measured step",independent)
        self.assertNotIn("sharper adjective",independent)
        self.assertNotIn("Brief.",independent)
        choice=dict(self.first,proposal=m["id"],**self.cursor(),accept=True)
        self.room.paper("book-decision",choice)
        with self.assertRaises(r.UserError):
            self.room.paper("book-decision",choice)
        self.restart()
        _,prompt=self.turn(self.first,"Check only","guidance")
        self.assertIn("measured step",prompt)
        self.assertNotIn("small step",prompt)
        self.assertEqual(self.room.data["sessions"],{})
        self.assertFalse(self.room.waiting())
        self.run_it()
        self.assertNotIn("measured step",self.calls()[-1]["prompt"])

    def test_project_readers_share_context_without_resuming_or_writing(self):
        extra = self.top / "related"
        extra.mkdir()
        self.app.add_project(str(extra))
        local = self.top / "other research"
        local.mkdir()
        r.write_json(self.app.home / "read-roots.json", [str(local)])
        p,_ = self.turn(self.at(0,4),"```passage\nUpdated wording.\n```",text="Use this phrasing later")
        for agent, stage in [("claude","guidance"),("gpt","rewrite"),("claude","readback")]:
            self.room.paper("book-turn",dict(self.first,**self.cursor(),agent=agent,stage=stage,text="Check the chapter"))
            self.room.worker.join(10)
            call = self.calls()[-1]
            args, prompt = call["argv"], call["prompt"]
            if stage == "readback":
                self.assertEqual(args[args.index("--tools")+1],"")
                self.assertNotIn("--settings",args)
                self.assertNotEqual(call["cwd"],str(self.p))
                for item in [str(self.p),str(extra),str(local),"Updated wording.","Use this phrasing later","Next section."]:
                    self.assertNotIn(item,prompt)
                continue
            self.assertEqual(call["cwd"],str(self.p))
            for item in [self.first["path"],str(extra),str(local),"Updated wording.","Use this phrasing later","Next section.","¶3 (pending)"]:
                self.assertIn(item,prompt)
            if agent == "claude":
                self.assertEqual(args[args.index("--tools")+1],"Read,Grep,Glob,WebSearch")
                self.assertEqual([str(self.room.board),str(extra),str(local)],
                                 json.loads(args[args.index("--settings")+1])["permissions"]["additionalDirectories"])
                self.assertIn("--no-session-persistence",args)
            else:
                self.assertEqual(args[args.index("--sandbox")+1],"read-only")
                self.assertIn("--ephemeral",args)
        self.assertEqual(self.room.drafts.snapshot()["pending"],{self.at(0,4)["at"]:p["id"]})
        self.assertEqual(self.room.data["sessions"],{})

    def test_sections_multi_chapter_handoff_and_rework(self):
        anchor=self.mini
        m,prompt=self.turn(anchor,"```passage\n[P1]\nShort.\n[P2]\nAnother point.\n```")
        self.assertNotIn("Hidden figure",prompt)
        self.assertEqual(len(m["revisions"]),2)
        reply,prompt=self.turn(self.at(0,3),"```passage\nCannot overlap\n```")
        self.assertNotIn("revisions",reply)
        self.assertIn("Open Drafts to find it",prompt)
        revised,_=self.turn(anchor,"```passage\n[P2]\nFinal point.\n```",proposal=m["id"])
        with self.assertRaises(r.UserError):
            self.room.paper("book-decision",dict(anchor,**self.cursor(),accept=True,proposal=m["id"]))
        self.room.paper("book-decision",dict(anchor,**self.cursor(),accept=True,proposal=revised["id"]))
        last=self.at(1,1)
        for keep in (True,False):
            m,prompt=self.turn(last,"```passage\nFinal chapter.\n```")
            self.assertNotIn("Short.",prompt)
            self.room.paper("book-decision",dict(last,**self.cursor(),accept=not keep,proposal=m["id"]))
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
        m, _ = self.turn(where,"```passage\n"+wording+"\n```")
        self.room.paper("book-decision",dict(where,**self.cursor(),proposal=m["id"],accept=True))

    def land(self):
        """Apply a copied handoff exactly, as the project's editor is asked to do."""
        text = self.room.paper("book-copy",self.cursor())["text"]
        pieces = re.findall(r"\[Original\]\n(.*?)\n\n\[Replacement\]\n(.*?)(?=\n\nlatex/|\Z)", text, re.S)
        for before, after in pieces:
            source = self.intro.read_text()
            self.assertEqual(source.count(before),1)
            self.intro.write_text(source.replace(before,after))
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
        split = self.room.paper("book-split",dict(where,**self.cursor(),span=[5,9],side="before"))
        self.room.paper("book-decision",dict(where,**self.cursor(),proposal=split["id"],accept=True))
        self.assertEqual([("One. Two.","One.\n\nTwo.")],self.land())
        self.chapters = self.room.paper("book",{})["chapters"]
        self.assertEqual({},self.room.paper("book",{})["drafts"]["saved"])
        right = self.at(0,4)
        joined = self.room.paper("book-turn",dict(right,**self.cursor(),stage="rewrite",agent="gpt",text="这里跟前面一段连起来"))
        self.room.paper("book-decision",dict(right,**self.cursor(),at=joined["joined"],proposal=joined["id"],accept=True))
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
        first, _ = self.turn(self.at(0,4),"```passage\nNew second.\n```")
        self.turn(self.at(0,3),"```passage\nNew first.\n```")
        # One entry per project, even when several chats share the manuscript.
        self.assertEqual([(self.room.data["id"], 2)], changes())
        order = [m["revisions"] for m in r.manuscript.reviewable(self.p, other.drafts)]
        self.assertEqual(["New first.", "New second."], [next(iter(x.values())) for x in order])
        self.room.paper("book-decision",dict(self.at(0,4),**self.cursor(),proposal=first["id"],accept=False))
        self.assertEqual([(self.room.data["id"], 1)], changes())
        self.intro.write_text(self.intro.read_text().replace("Brief.","Edited elsewhere."))
        self.assertEqual([], changes())
        self.intro.unlink()
        self.assertEqual([], changes())

    def test_join_preview_reject_accept_revise_and_handoff(self):
        left, right = self.at(0,3), self.at(0,4)
        original = self.intro.read_text()
        for where, text in [(left,"Better words stay."),(right,"And another sentence.")]:
            p,_ = self.turn(where,"```passage\n"+text+"\n```")
            self.room.paper("book-decision",dict(where,**self.cursor(),proposal=p["id"],accept=True))
        shared = self.app.rooms[self.app.new_room(str(self.p))]
        saved = self.cursor()
        with patch.object(r,"run_turn") as run:
            p = self.room.paper("book-turn",dict(right,**saved,stage="rewrite",agent="gpt",text="这里跟前面一段连起来"))
            run.assert_not_called()
        key = p["joined"]
        at = dict(left,at=key)
        before = "Brief.\n\nAnother sentence."
        merged = "Better words stay.\nAnd another sentence."
        change = self.room.message(p["id"])
        self.assertEqual(change["book"]["label"],"First · ¶2–3")
        self.assertEqual(change["revisions"][key],merged)
        self.assertEqual(change["book"]["join"],[left["at"],right["at"]])
        delta = shared.paper("book-drafts",{"draft":saved["draft"]})
        block = delta["chapters"][0]["blocks"][3]
        self.assertEqual((block["key"],block["text"],block["number"]),(key,before,"2–3"))
        self.assertEqual(delta["pending"],{key:p["id"]})
        self.assertNotIn(before,self.room.paper("book-copy",self.cursor())["text"])
        with self.assertRaises(r.UserError):
            self.room.paper("book-join",dict(right,**saved))
        with self.assertRaises(r.UserError):
            self.turn(left,"Stale edit")
        _,prompt = self.turn(at,"Reads well.",stage="guidance",proposal=p["id"])
        self.assertIn(merged.replace("\n","\\n"),prompt)
        self.room.paper("book-decision",dict(at,**self.cursor(),proposal=p["id"],accept=False))
        self.assertEqual(self.room.paper("book",{})["chapters"],self.chapters)
        self.assertEqual(len(self.room.drafts.snapshot()["saved"]),2)
        p = self.room.paper("book-join",dict(right,**self.cursor()))
        shared.paper("book-decision",dict(at,draft=p["id"],proposal=p["id"],accept=True))
        self.restart()
        book = self.room.paper("book",{})
        self.assertEqual(list(book["drafts"]["saved"]),[key])
        self.assertEqual(book["chapters"][0]["blocks"][3]["key"],key)
        after = self.room.paper("book-copy",self.cursor())["text"]
        self.assertIn(before+"\n\n[Replacement]\n"+merged,after)
        self.assertEqual(after.count("[Original]"),1)
        revised,prompt = self.turn(at,"```passage\nNew\n```",span=[0,6])
        self.assertIn("Better words stay.",prompt)
        self.assertEqual(revised["revisions"][key],"New"+merged[6:])
        self.room.paper("book-decision",dict(at,**self.cursor(),proposal=revised["id"],accept=True))
        self.assertIn(before+"\n\n[Replacement]\nNew"+merged[6:],self.room.paper("book-copy",self.cursor())["text"])
        self.assertEqual(self.intro.read_text(),original)
        self.intro.write_text(original.replace(before,"Brief.\n% protected\nAnother sentence."))
        with self.assertRaises(r.UserError):
            self.room.paper("book-copy",self.cursor())

    def test_join_boundaries_and_active_edits(self):
        left, right = self.at(0,3), self.at(0,4)
        for where in (self.first,self.mini,left,self.at(0,7),self.at(1,1)):
            with self.assertRaises(r.UserError):
                self.room.paper("book-join",dict(where,**self.cursor()))
        self.room.drafts.writers["other"] = {left["at"]}
        with self.assertRaisesRegex(r.UserError,"Another chat"):
            self.room.paper("book-join",dict(right,**self.cursor()))
        self.room.drafts.writers.clear()
        self.turn(left,"```passage\nKeep this.\n```")
        with self.assertRaisesRegex(r.UserError,"pending"):
            self.room.paper("book-join",dict(right,**self.cursor()))
        for text in ("这里跟前面一段连起来","请把这段和上一段合并成一段。","Join with previous paragraph"):
            self.assertTrue(r.manuscript.join_request(text))
        for text in ("和前一段的逻辑怎么衔接？","不要和上一段合并","Should we join with the previous paragraph?"):
            self.assertFalse(r.manuscript.join_request(text))

    def test_join_request_needs_explicit_targets(self):
        left, right = self.at(0,3), self.at(0,4)
        original = self.intro.read_text()
        request = "这两段能不能合并一下"
        self.turn(right, "Discuss the transition.", "guidance", text=request)
        cursor = self.cursor()
        args = dict(right, **cursor, stage="rewrite", agent="gpt")
        for text in (request, "合并这两段", "把这两段合并，保留引用",
                     "这两段可以合并吗？", "合并", "Can you merge these two paragraphs?"):
            with self.assertRaises(r.JoinSelectionRequired):
                self.room.paper("book-turn",dict(args,text=text))
        with self.assertRaises(r.JoinSelectionRequired):
            self.room.paper("book-turn",dict(args,text=request,at=f"range:{self.first['at']}:{right['at']}"))
        for text in ("不要把这两段合并", "这两段的过渡怎么写？", "Should we merge these two paragraphs?"):
            self.assertFalse(r.manuscript.join_request(text, True))
        self.assertEqual(self.cursor(),cursor)
        pair = dict(args,at=f"range:{left['at']}:{right['at']}")
        result = self.room.paper("book-turn",dict(pair,text=request))
        change = self.room.message(result["id"])
        self.assertEqual(change["book"]["join"],[left["at"],right["at"]])
        self.assertEqual(change["revisions"][result["joined"]],"Brief.\nAnother sentence.")
        self.assertEqual(self.intro.read_text(),original)

    def test_split_revise_child_rejoin_and_handoff(self):
        original = self.intro.read_text()
        other = self.app.rooms[self.app.new_room(str(self.p))]
        for side, span in [("before",[0,3]),("after",[0,1]),("after",[6,16]),("bad",[6,11])]:
            with self.assertRaises(r.UserError):
                self.room.paper("book-split",dict(self.first,**self.cursor(),span=span,side=side))
        with patch.object(r,"run_turn") as run:
            p = self.room.paper("book-turn",dict(self.first,**self.cursor(),span=[6,11],
                                stage="rewrite",agent="gpt",text="从这里另起一段"))
            run.assert_not_called()
        self.assertEqual(self.room.message(p["id"])["revisions"][self.first["at"]],"One 🪐\n\nsmall step.")
        self.assertEqual(other.paper("book",{})["chapters"],self.chapters)
        self.room.paper("book-decision",dict(self.first,**self.cursor(),proposal=p["id"],accept=False))
        self.assertFalse(other.paper("book",{})["drafts"]["pending"])
        p = self.room.paper("book-split",dict(self.first,**self.cursor(),span=[6,11],side="after"))
        self.room.paper("book-decision",dict(self.first,**self.cursor(),proposal=p["id"],accept=True))
        delta = other.paper("book-drafts",{"draft":p["id"]})
        blocks = delta["chapters"][0]["blocks"]
        self.assertEqual([b["number"] for b in blocks if b["kind"]=="prose"],["1.1","1.2","2","3","4"])
        self.assertEqual([blocks[i]["text"] for i in [1,2]],["One 🪐 small","step."])
        where = dict(self.first,at=blocks[2]["key"])
        self.assertEqual(set(delta["saved"]),{blocks[1]["key"],where["at"]})
        self.restart()
        self.assertEqual(self.room.paper("book",{})["chapters"],delta["chapters"])
        with self.assertRaises(r.UserError):
            self.turn(self.first,"Stale")
        p,_ = self.turn(where,"```passage\nStep two.\n```")
        self.room.paper("book-decision",dict(where,**self.cursor(),proposal=p["id"],accept=True))
        handoff = self.room.paper("book-copy",self.cursor())["text"]
        self.assertIn("One 🪐 small step.\n\n[Replacement]\nOne 🪐 small\n\nStep two.",handoff)
        self.assertEqual(handoff.count("[Original]"),1)
        p = self.room.paper("book-join",dict(where,**self.cursor()))
        together = dict(self.first,at=p["joined"])
        suggestion,_ = self.turn(together,"```passage\nOne small step together.\n```",proposal=p["id"])
        self.assertEqual(self.room.paper("book",{})["chapters"][0]["blocks"][1]["baseline"],"One 🪐 small\n\nStep two.")
        self.room.paper("book-decision",dict(together,**self.cursor(),proposal=suggestion["id"],accept=True))
        self.restart()
        self.assertEqual(self.room.paper("book",{})["chapters"][0]["blocks"][1]["number"],"1")
        handoff = self.room.paper("book-copy",self.cursor())["text"]
        self.assertIn("One 🪐 small step.\n\n[Replacement]\nOne small step together.",handoff)
        self.assertEqual(self.intro.read_text(),original)

    def test_requested_split_and_join_across_siblings(self):
        left, right = self.at(0,3), self.at(0,4)
        reply = "```passage\nFirst.\n\nSecond.\n```"
        self.assertNotIn("revisions",self.turn(left,reply)[0])
        for broken in ("$a\n\nb$",r"\textbf{Some"+"\n\nwords}", "Hello.\n\n"+r"\par\endgroup"):
            p,_ = self.turn(left,"```passage\n"+broken+"\n```",text="分成两段")
            self.assertNotIn("revisions",p)
        p,prompt = self.turn(left,reply,text="帮我拆成两段")
        self.assertIn("one blank line between paragraphs",prompt)
        self.room.paper("book-decision",dict(left,**self.cursor(),proposal=p["id"],accept=True))
        joined = self.room.paper("book-join",dict(right,**self.cursor()))
        self.room.paper("book-decision",dict(right,**self.cursor(),at=joined["joined"],proposal=joined["id"],accept=True))
        handoff = self.room.paper("book-copy",self.cursor())["text"]
        self.assertIn("Brief.\n\nAnother sentence.\n\n[Replacement]\nFirst.\n\nSecond.\nAnother sentence.",handoff)
        self.assertEqual(handoff.count("[Original]"),1)

    def test_comma_delimited_deletion(self):
        self.assertEqual(r.manuscript.join_wording("These, , work.","These, including A, work."),"These work.")
        self.assertEqual(r.manuscript.join_wording("These, , work.","These once worked."),"These, , work.")
        for text,part,result in [("These, including A, work.","including A","These work."),
                                 ("A, B, C","B","A, C")]:
            start=text.index(part)
            self.assertEqual(r.passage.suggestion("```passage\n```",text,[start,start+len(part)]),result)

    def test_range_can_be_read_revised_and_joined(self):
        start, end = self.at(0,3), self.at(0,4)
        def between(left, right):
            return dict(left,at=f"range:{left['at']}:{right['at']}")
        pair = between(start,end)
        for invalid in [between(end,start),between(start,self.at(1,1)),between(start,start)]:
            with self.assertRaises(r.UserError):
                self.turn(invalid,"No")
        with self.assertRaises(r.UserError):
            self.room.paper("book-join",dict(between(self.first,end),**self.cursor()))
        _,prompt = self.turn(pair,"Feedback.","readback")
        self.assertIn("Brief.\n\nAnother sentence.",prompt)
        self.assertNotIn("Next section.",prompt)
        p,_ = self.turn(pair,"```passage\n[P2]\nAnother point.\n```")
        self.assertEqual(p["book"]["label"], "First · ¶2–¶3")
        self.assertEqual(p["revisions"], {end["at"]:"Another point."})
        reply,_ = self.turn(start,"```passage\nCannot overlap\n```")
        self.assertNotIn("revisions",reply)
        with self.assertRaises(r.UserError):
            self.turn(start,"Cannot overlap",feedback=reply["id"])
        self.room.paper("book-decision",dict(pair,**self.cursor(),proposal=p["id"],accept=True))
        p = self.room.paper("book-turn",dict(pair,**self.cursor(),stage="rewrite",agent="gpt",text="合为一段"))
        self.assertEqual(self.room.message(p["id"])["revisions"][p["joined"]],"Brief.\nAnother point.")

    def test_range_count_excludes_repeated_text_and_retries_keep_source_order(self):
        a,b = self.at(0,3),self.at(0,4)
        region = dict(a,at=f"range:{a['at']}:{b['at']}")
        p,_ = self.turn(region,"```passage\n[P1-P2]\nBrief.\n\nRewrite the second.\n```")
        self.assertEqual(p["revisions"],{b["at"]:"Rewrite the second."})
        p,_ = self.turn(region,"```passage\n[P1]\nRewrite the first.\n```",proposal=p["id"])
        self.assertEqual(list(p["revisions"]),[a["at"],b["at"]])
        self.assertEqual(list(p["revisions"].values()),["Rewrite the first.","Rewrite the second."])

    def test_restructure_multiple_runs_as_one_decision(self):
        source = self.intro.read_text()
        start, end = self.at(0,3), self.at(0,7)
        region = dict(start,at=f"range:{start['at']}:{end['at']}")
        other = self.app.rooms[self.app.new_room(str(self.p))]
        self.turn(start,"```passage\nAccepted sentence.\n```")
        self.room.paper("book-decision",dict(start,**self.cursor(),proposal=self.cursor()["draft"],accept=True))
        plan,_ = self.turn(start,"Move the example after the figure.","guidance")
        before = self.room.paper("book-copy",self.cursor())["text"]
        response = "Reason.\n```passage\n[P1-P2]\nA concise opening.\n[P3-P3]\nA moved example.\n\nConclusion.\n```"
        p,prompt = self.turn(region,response,feedback=plan["id"])
        self.assertIn("Accepted sentence.",prompt)
        self.assertIn('["P1-P2", "P3"]',prompt)
        self.assertEqual(prompt.count(plan["text"]),1)
        self.assertEqual(self.room.paper("book-copy",self.cursor())["text"],before)
        self.assertEqual(len(p["revisions"]),3)
        self.assertEqual(other.paper("book",{})["drafts"]["pending"],{region["at"]:p["id"]})
        _,check=self.turn(region,"Review only","guidance",proposal=p["id"])
        self.assertIn('"P1-P2": "A concise opening."',check)
        self.assertNotIn('"P2": ""',check)
        self.room.paper("book-decision",dict(region,**self.cursor(),proposal=p["id"],accept=False))
        self.assertEqual(self.room.paper("book-copy",self.cursor())["text"],before)
        p,_=self.turn(region,response,feedback=plan["id"])
        invalid,_=self.turn(region,"```passage\n[P2]\nLost.\n```",proposal=p["id"])
        self.assertNotIn("revisions",invalid)
        p,_=self.turn(region,"```passage\n[P1-P2]\nFinal opening.\n```",proposal=p["id"])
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
        _,prompt=self.turn(dict(start,at=blocks[3]["key"]),"Check","guidance")
        self.assertIn("Final opening.",prompt)

    def test_range_rejects_crossing_and_partial_invalid_edits(self):
        a,b = self.at(0,3),self.at(0,7)
        where=dict(a,at=f"range:{a['at']}:{b['at']}")
        for bad in ["[P1-P3]\nAcross a figure.", "[P1-P2]\nOK.\n[P2]\nRepeated.",
                    "[P1]\nOK.\n[P3-P4]\nOutside.", "[P1-P2]\nOK.\n[P3]\n",
                    "[P1-P2]\nOK.\n[P3]\n"+r"\section{Unexpected}",
                    "[P1-P2]\nOK.\n[P3]\n"+r"\textbf{Unclosed"]:
            m,_=self.turn(where,"```passage\n"+bad+"\n```")
            self.assertNotIn("revisions",m)
            self.assertIn("unchanged",m["text"])
        self.assertFalse(self.room.drafts.records)
        with self.assertRaises(r.UserError):
            self.turn(where,"invalid",feedback="unknown")

    def test_selection_bounds_and_stale_chapter(self):
        for scope in [dict(self.first,at="bogus"),dict(self.first,path="../outside.tex"),self.at(0,5)]:
            with self.assertRaises(r.UserError):
                self.turn(scope,"invalid")
        with self.assertRaises(r.UserError):
            self.turn(self.first,"invalid",span=[5,999])
        for malformed in ("[P3]\nOutside.","[P2]\nA\n[P2]\nB","[P1]\nUnfinished\n\nTwo."):
            m,_=self.turn(self.mini,"```passage\n"+malformed+"\n```")
            self.assertNotIn("revisions",m)
        m,_=self.turn(self.first,"```passage\nRevised text.\n```")
        self.intro.write_text("Other.")
        with self.assertRaisesRegex(r.UserError,"changed"):
            self.room.paper("book-decision",dict(self.first,**self.cursor(),proposal=m["id"],accept=True))
        with self.assertRaisesRegex(r.UserError,"changed"):
            self.turn(self.mini,"out of date")

    def test_project_draft_cross_chat_review_revise_accept_and_handoff(self):
        first = self.room
        other = self.app.rooms[self.app.new_room(str(self.p))]
        events = other.subscribe()
        self.addCleanup(other.unsubscribe, events)
        self.assertIsNone(json.loads(events.get_nowait())["room"]["draft_version"])
        self.turn(self.first, "Private review.", "guidance")
        self.assertTrue(events.empty())
        edit,_ = self.turn(self.first,"Private explanation.\n```passage\nRound one.\n```")
        self.assertEqual(json.loads(events.get_nowait()), {"type":"draft", "version":edit["id"]})
        self.assertTrue(events.empty())
        self.assertFalse(other.data["messages"])
        state = other.paper("book-drafts",{})
        self.assertEqual(state["pending"][self.first["at"]],edit["id"])
        self.assertEqual(state["history"][0]["chat"],first.data["id"])
        self.assertNotIn("Private",json.dumps(state))
        stale = dict(self.first, **self.cursor(), proposal=edit["id"], accept=True)
        self.room = other
        _,prompt = self.turn(self.first,"OK","guidance",proposal=edit["id"])
        self.assertIn("Round one.",prompt)
        self.assertNotIn("Private",prompt)
        edit2,_ = self.turn(self.first,"```passage\nRound two.\n```",proposal=edit["id"])
        self.assertEqual(edit2["previous"][self.first["at"]],"Round one.")
        delta = first.paper("book-drafts",{"draft":edit["id"]})
        self.assertTrue(delta["append"])
        self.assertEqual([m["id"] for m in delta["history"]],[edit2["id"]])
        self.assertFalse(first.paper("book-drafts",{"draft":"unknown"})["append"])
        _,review = self.turn(self.first,"OK","guidance",proposal=edit2["id"])
        self.assertIn("Round one.",review)
        self.assertIn("Round two.",review)
        _,blind = self.turn(self.first,"OK","readback",proposal=edit2["id"])
        self.assertNotIn("Round one.",blind)
        with self.assertRaisesRegex(r.UserError, "shared draft changed"):
            first.paper("book-decision",stale)
        first.paper("book-decision",dict(stale,draft=edit2["id"],proposal=edit2["id"]))
        last = self.at(1,1)
        final,_ = self.turn(last,"```passage\nFinal chapter.\n```")
        self.room.paper("book-decision",dict(last,**self.cursor(),proposal=final["id"],accept=True))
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
        edit,_ = self.turn(self.first,"```passage\nNew text.\n```")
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

    def test_either_model_can_revise_or_just_answer(self):
        for agent in ("claude","gpt"):
            before = self.room.drafts.state()[1].get(self.first["at"])
            answer,prompt = self.turn(self.first,"It reads well.",text="Is this too strong?",agent=agent,
                                      proposal=before and before["id"])
            self.assertEqual((answer["who"],answer["label"]),(agent,"Reply"))
            self.assertNotIn("revisions",answer)
            self.assertIn("Distinguish questions from requests to edit",prompt)
            pending = self.room.drafts.state()[1].get(self.first["at"])
            edit,_ = self.turn(self.first,"```passage\nBy "+agent+".\n```",agent=agent,
                               proposal=pending and pending["id"])
            self.assertEqual((edit["who"],edit["label"]),(agent,"Revision"))
            self.assertEqual(self.room.drafts.state()[1][self.first["at"]]["id"],edit["id"])
        self.assertEqual(edit["proposal"],pending["id"])

    def test_paragraph_deletion_is_reviewed_restored_and_handed_off(self):
        original = self.intro.read_text()
        left, right = self.at(0,3), self.at(0,4)
        gone = dict(left)
        def delete():
            p = self.room.paper("book-delete",dict(gone,**self.cursor()))["id"]
            self.assertEqual(self.room.message(p)["revisions"],{gone["at"]:""})
            return p
        with self.assertRaises(r.UserError):
            self.room.paper("book-delete",dict(self.mini,**self.cursor()))
        p = delete()
        with self.assertRaises(r.UserError):
            self.room.paper("book-delete",dict(gone,**self.cursor(),proposal=p))
        reply,prompt = self.turn(gone,"Keep it.",proposal=p)
        self.assertIn("Brief.",prompt)
        self.assertIn("Delete this paragraph. The author has not decided yet.",prompt)
        self.room.paper("book-decision",dict(gone,**self.cursor(),proposal=p,accept=False))
        p = delete()
        before = self.room.drafts.version
        self.room.paper("book-decision",dict(gone,**self.cursor(),proposal=p,accept=True))
        def block():
            return next(b for b in self.room.paper("book",{})["chapters"][0]["blocks"] if b["key"]==gone["at"])
        self.assertTrue(block()["deleted"])
        self.assertIn("chapters",self.room.paper("book-drafts",{"draft":before}))
        section,prompt = self.turn(self.mini,"Fine.")
        self.assertNotIn(gone["at"],section["book"]["keys"])
        self.assertNotIn("Brief.",prompt.split("Current author request")[0].split("Current draft")[1])
        with self.assertRaises(r.UserError):
            self.room.paper("book-join",dict(right,**self.cursor()))  # The deleted source still lies between.
        copied = self.room.paper("book-copy",self.cursor())["text"]
        self.assertIn("[Original]\nBrief.\n\n[Replacement]\n(Delete this paragraph",copied)
        self.room.paper("book-restore",dict(gone,**self.cursor()))
        self.assertNotIn("deleted",block())
        with self.assertRaises(r.UserError):
            self.room.paper("book-restore",dict(gone,**self.cursor()))
        p = delete()
        self.room.paper("book-decision",dict(gone,**self.cursor(),proposal=p,accept=True))
        self.restart()
        self.assertTrue(block()["deleted"])
        self.intro.write_text(original.replace("Brief.\n\n","",1))
        self.assertNotIn(gone["at"],self.room.paper("book",{})["drafts"]["saved"])

    def test_only_overlapping_writes_block_and_stop_releases(self):
        first = self.room
        other = self.app.rooms[self.app.new_room(str(self.p))]
        entered, release = threading.Event(), threading.Event()
        def wait_for_stop(*args):
            entered.set()
            release.wait(5)
            raise r.Stopped()
        with patch.object(first,"_call",side_effect=wait_for_stop):
            first.paper("book-turn",dict(self.mini,agent="gpt",stage="rewrite",text="Edit section"))
            try:
                self.assertTrue(entered.wait(2))
                self.room = other
                # The question is answered. Only an explicit draft request is refused.
                reply,prompt = self.turn(self.at(0,3),"```passage\nOverlap\n```")
                self.assertEqual(reply["stage"],"guidance")
                self.assertNotIn("revisions",reply)
                self.assertIn("cannot be revised this turn",prompt)
                with self.assertRaisesRegex(r.UserError, "Another chat"):
                    self.turn(self.at(0,3),"Overlap",feedback=reply["id"])
                self.turn(self.at(0,3),"Review only","guidance")
                edit,_ = self.turn(self.first,"```passage\nIndependent.\n```")
                self.assertTrue(first.busy)
            finally:
                first.stop()
                release.set()
                first.worker.join(5)
        self.assertFalse(first.drafts.writers)
        self.assertEqual(first.drafts.version,edit["id"])
        self.turn(self.at(0,3),"```passage\nNow available.\n```")

    def test_changed_section_does_not_lock_remaining_paragraph(self):
        self.turn(self.mini,"```passage\n[P1]\nShort.\n```")
        self.intro.write_text(self.intro.read_text().replace("Another sentence.","Other sentence."))
        self.chapters = self.room.paper("book",{})["chapters"]
        self.turn(self.at(0,3),"```passage\nVery short.\n```")
        self.assertEqual(len(self.room.drafts.records),2)


class Passage(Base):
    def setUp(self):
        super().setUp()
        self.path = "latex/chapters/introduction.tex"
        self.chapter = self.p / self.path
        self.chapter.parent.mkdir(parents=True)
        self.raw = "An 🪐 old phrase.\\cite{source}\nMore here.\n\nSecond paragraph."
        self.doc = "\\chapter{Intro}\n\\label{ch:intro}\n\n" + self.raw + "\n\nAnother paragraph.\n"
        self.chapter.write_bytes(self.doc.replace("\n","\r\n").encode())

    def load(self):
        return self.room.paper("new-passage", dict(path=self.path,first=1,last=2,text=self.raw))["id"]

    def speak(self, mid, stage, who="claude", **fields):
        self.room.paper("revise", dict(base=mid,stage=stage,agent=who,**fields))
        self.room.worker.join(10)
        self.assertIsNone(self.room.busy)
        answer = self.room.data["messages"][-1]
        self.assertEqual(answer.get("status"),"ok",answer)
        self.assertEqual(answer["passage_id"],mid)
        return answer

    def test_scoped_sources_and_stale_preview(self):
        self.chapter.with_name("link.tex").symlink_to(self.chapter)
        (self.p/"chapters").symlink_to(self.chapter.parent)
        self.assertEqual(self.room.paper("chapter",{})["files"], [self.path])
        self.assertEqual(self.room.paper("chapter",dict(path=self.path))["paragraphs"], [[3,5],[6,7],[8,9]])
        for invalid in ("../outside.tex","chapters/introduction.tex",str(self.chapter),
                        "latex/chapters/link.tex","latex/chapters/parked/intro.tex"):
            with self.assertRaises(r.UserError):
                self.room.paper("chapter",dict(path=invalid))
        self.chapter.write_text(self.doc.replace("old","edited"))
        with self.assertRaisesRegex(r.UserError,"changed"):
            self.load()
        self.app.remove_project(str(self.p))
        with self.assertRaises(r.UserError):
            self.room.paper("chapter",{})
        self.assertEqual([],self.room.data["messages"])

    def test_independent_read_then_author_intent(self):
        self.room.post("user","prior chat")
        self.room.data["sessions"]["claude"]="regular-session"
        self.room.data["seen"]["claude"]=1
        mid=self.load()
        self.speak(mid,"guidance",text="my private hypothesis")
        first=self.speak(mid,"readback",text="leaked note",quote=mid)
        call=self.calls()[-1]
        self.assertIn(self.raw,call["prompt"])
        for excluded in ("my private hypothesis","prior chat","leaked note",self.path,str(self.p),"Another paragraph"):
            self.assertNotIn(excluded,call["prompt"])
        self.assertNotEqual(call["cwd"],str(self.p))
        self.assertNotIn("--resume",call["argv"])
        self.assertIn("--no-session-persistence",call["argv"])
        self.assertEqual(call["argv"][call["argv"].index("--tools")+1],"")
        self.speak(mid,"guidance",text="Now compare the intended message.")
        prompt=self.calls()[-1]["prompt"]
        self.assertIn(first["text"],prompt)
        self.assertIn("Now compare",prompt)
        self.assertEqual(self.room.data["sessions"],{"claude":"regular-session"})
        self.assertEqual(self.room.data["seen"]["claude"],1)
        self.assertFalse(self.room.waiting())
        self.run_it()
        chat=self.calls()[-1]
        self.assertIn("regular-session",chat["argv"])
        self.assertNotIn("my private hypothesis",chat["prompt"])

    def test_review_selection_handoff_and_reconnect(self):
        original=self.chapter.read_bytes()
        mid=self.load()
        comment=self.speak(mid,"guidance",text="How does this read?")
        start=self.raw.index("old")
        with patch.object(r,"run_turn",return_value="Only the adjective.\n```passage\nprecise\n```") as run:
            proposal=self.speak(mid,"rewrite","gpt",text="only the first change",quote=comment["id"],span=[start,start+3])
        self.assertIn(comment["text"],run.call_args.args[2])
        self.assertIn('"Selected text to replace": "old"',run.call_args.args[2])
        self.assertIsNone(run.call_args.args[3])
        self.assertNotIn("```",proposal["text"])
        after=self.raw.replace("old","precise")
        self.assertEqual(after,proposal["suggestion"])
        self.assertEqual(1,sum(m.get("kind")=="passage" for m in self.room.view()["messages"]))
        readback=self.speak(mid,"readback",proposal=proposal["id"])
        blind=self.calls()[-1]["prompt"]
        self.assertIn(after,blind)
        for excluded in [self.raw,comment["text"],"only the first change",proposal["text"]]:
            self.assertNotIn(excluded,blind)
        with patch.object(r,"run_turn",return_value="```passage\nupdated\n```"):
            revised=self.speak(mid,"rewrite","gpt",text="refine",quote=readback["id"],proposal=proposal["id"],
                               span=[start,start+7])
        self.assertEqual(after.replace("precise","updated"),revised["suggestion"])
        saved=self.room.paper("save-passage",dict(base=mid,proposal=proposal["id"]))["id"]
        self.restart()
        copy=self.room.paper("copy-passage",dict(base=saved))["text"]
        for expected in [self.path,"v2",self.raw,after,"PDF"]:
            self.assertIn(expected,copy)
        for other in ("How does this read?","only the first","Another paragraph"):
            self.assertNotIn(other,copy)
        self.assertEqual(original,self.chapter.read_bytes())
        self.assertEqual(2,self.room.message(saved)["version"])
        self.assertIn(after,Path(self.room.export()).read_text())
        with self.assertRaises(r.UserError):
            self.room.paper("save-passage",dict(base=saved,proposal=proposal["id"]))
        for changed in [self.doc.replace("old","outside"),self.doc+self.raw,self.doc.replace("old","precise"),
                        self.doc.replace("Second paragraph.","Second paragraph.\nA new line.")]:
            self.chapter.write_text(changed)
            with self.assertRaises(r.UserError):
                self.room.paper("copy-passage",dict(base=saved))

    def test_no_accidental_versions(self):
        mid=self.load()
        for span in ([-1,3],[0,90000],[0,0],[1,False],"all"):
            with self.assertRaises(r.UserError):
                self.room.paper("revise",dict(base=mid,text="fix",agent="gpt",stage="rewrite",span=span))
        for partial in ("Looks fine.", "```passage\nHalf an answer","\n```passage\nx\n```\n```passage\ny\n```"):
            with patch.object(r,"run_turn",return_value=partial):
                response=self.speak(mid,"rewrite","gpt",text="fix")
            self.assertNotIn("suggestion",response)
        new=self.room.paper("new-passage",dict(base=mid,text="Independent manuscript"))["id"]
        self.speak(new,"rewrite","gpt",text="rewrite this")
        self.assertNotIn("Second paragraph",self.calls()[-1]["prompt"])
        self.assertIn("--ephemeral",self.calls()[-1]["argv"])
        self.assertEqual(self.room.message(new)["version"],1)
        self.speak(new,"guidance",text="unrelated suggestion")
        restored=self.room.paper("save-passage",dict(base=new,restore=mid))["id"]
        self.speak(restored,"guidance",text="continuing the original")
        self.assertNotIn("unrelated suggestion",self.calls()[-1]["prompt"])
        self.assertIn("Second paragraph",self.calls()[-1]["prompt"])

    def test_two_devices_and_busy_room(self):
        mid=self.load()
        def save(word):
            try:
                return self.room.paper("save-passage",dict(base=mid,text=word))["id"]
            except r.UserError:
                return None
        with ThreadPoolExecutor(2) as pool:
            accepted=list(filter(None,pool.map(save,["desktop","mobile"])))
        self.assertEqual(1,len(accepted))
        with self.assertRaises(r.UserError):
            self.room.paper("revise",dict(base=mid,stage="readback",agent="claude"))
        waiting=threading.Event()
        with patch.object(r,"run_turn",side_effect=lambda *args: waiting.wait(5) and "ok"):
            self.room.paper("revise",dict(base=accepted[0],stage="readback",agent="claude"))
            try:
                self.assertTrue(self.room.view()["writing"])
                with self.assertRaises(r.UserError):
                    self.room.send("do not mix","ask",["gpt"],1)
                with self.assertRaises(r.UserError):
                    self.room.paper("save-passage",dict(base=accepted[0],text="different"))
            finally:
                waiting.set()
                self.room.worker.join(10)
        self.assertFalse(self.room.view()["writing"])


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
            self.assertEqual("Read,Grep,Glob,WebSearch", claude[claude.index("--tools") + 1])
            permissions = json.loads(claude[claude.index("--settings") + 1])["permissions"]
            self.assertEqual([str(self.room.board)] + ([path] if added else []), permissions["additionalDirectories"])
        self.assertIn("--resume", claude)
        self.assertIn("resume", gpt)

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
            self.assertEqual([("gpt", "answer"), ("claude", "answer"), ("gpt", "answer")], calls)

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

    def test_partner_first_read(self):
        mid=self.room.paper("new-passage",dict(text="A sentence."))["id"]
        self.room.paper("revise",dict(base=mid,stage="readback",agent="gemini"))
        self.room.worker.join(10)
        self.assertEqual(self.room.data["messages"][-1]["text"],"Gemini answer")

    def test_no_project_list_sent_to_text_only_partner(self):
        other = self.top / "other-project"
        other.mkdir()
        self.app.add_project(str(other))
        with patch.object(r, "run_turn", return_value="OK") as run:
            self.run_it(mode="ask", who=("gemini",))
        self.assertNotIn(str(other), run.call_args.args[2])
        self.assertEqual([], run.call_args.args[7])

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
            for name in ("model", "plan", "debate", "delegate"):
                self.assertIn(name + ": [", menu)
            self.assertNotIn("run:", menu)
            for name in (key, "gpt"):
                self.assertIn('id="logo-' + name + '"', page)
                self.assertIn(r.LOGOS[name], page)
            self.assertIn("@" + key, page)
            self.assertIn(r.NAMES[key] + " drafts", page)
            if key == "gemini":
                self.assertNotIn("Claude", page)
                self.assertNotIn('name="worker"', page)

    def test_single_icon_uses_same_art_in_both_themes(self):
        with tempfile.TemporaryDirectory() as folder:
            web = Path(folder)
            for filename in ("app.js", "reader.js", "math.js", "katex-0.16.47.min.js", "katex-LICENSE.txt",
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
    def test_optional_private_fonts(self):
        import http.client
        self.assertFalse(self.app.fonts)
        self.assertNotIn("@font-face", self.app.assets["/style.css"][1])
        folder = self.app.home / "fonts"
        folder.mkdir()
        for face in (*r.FONT_FACES, "serif-bold"):
            (folder / (face + ".woff2")).write_bytes(b"wOF2" + face.encode())
        self.restart()
        css = self.app.assets["/style.css"][1]
        self.assertEqual(7, len(self.app.fonts))
        self.assertEqual(7, css.count("font-display: swap"))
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


if __name__ == "__main__":
    unittest.main()
