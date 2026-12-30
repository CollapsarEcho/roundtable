"""Native Windows checks. Run with python -B -X utf8 -m unittest tests.test_windows."""
import http.client
import json
import os
from pathlib import Path
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

import roundtable as r


ROOT = Path(__file__).resolve().parents[1]


@unittest.skipUnless(os.name == "nt", "requires native Windows")
class Windows(unittest.TestCase):
    def setUp(self):
        self.node = shutil.which("node.exe")
        temp = tempfile.TemporaryDirectory(prefix="Roundtable test ")
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.home = self.root / "Test user"
        self.project = self.home / "Paper Δ"
        self.project.mkdir(parents=True)
        self.board = self.home / "board"
        self.data = self.home / "data"
        env = patch.dict(os.environ, USERPROFILE=str(self.home), HOME=str(self.home),
                         APPDATA=str(self.home / "Roaming"), LOCALAPPDATA=str(self.home / "Local"),
                         CODEX_HOME=str(self.home / ".codex"), CLAUDE_CONFIG_DIR=str(self.home / ".claude"),
                         PATH=str(self.home / "bin"))
        env.start()
        self.addCleanup(env.stop)

    def app(self):
        app = r.App(self.data, {"claude": r.Claude(), "gpt": r.Codex()}, self.board)
        self.addCleanup(app.release_home)
        self.addCleanup(app.shutdown)
        return app

    def manuscript(self):
        paper = self.project / "Draft 1"
        paper.mkdir()
        (paper / "main.tex").write_text("\\documentclass{article}\n\\begin{document}\n\\input{notes}\n\\end{document}\n", "utf-8")
        source = paper / "notes.tex"
        source.write_text("\\section{Results}\n\nThe first reading was $5$.\n\nThe second was $7$.\n", "utf-8")
        return source

    def test_project_and_draft_survive_restart(self):
        app = self.app()
        with self.assertRaisesRegex(r.UserError, "already using"):
            self.app()
        for folder in (self.home, self.home.anchor, "relative", r"\\server\share\paper", "~"):
            with self.assertRaises(r.UserError):
                app.add_project(str(folder))
        p = app.add_project('"' + str(self.project) + '"')
        self.assertEqual(p, app.add_project(p.upper()))
        self.assertEqual([p], app.config["projects"])
        self.assertEqual(app.board_of(p), self.board / self.project.name)
        other = self.home / "other" / self.project.name.upper()
        other.mkdir(parents=True)
        self.assertNotEqual(app.board_of(app.add_project(str(other))), app.board_of(p))
        source = self.manuscript()
        before = source.read_bytes()
        self.assertEqual(r.manuscript.candidates(p)[0]["path"], "Draft 1/main.tex")
        app.choose_manuscript(p, [str(source.parent / "main.tex")])
        room = app.rooms[app.new_room(p)]
        text = r.comments.Text(room.project, room.drafts)
        k = next(k for k in text.blocks if "first reading" in text.words(k))
        self.assertEqual(text.blocks[k][0]["path"], "Draft 1/notes.tex")
        room.paper("book-edit", dict(path="Draft 1/notes.tex", at=k, was=text.words(k), text="New wording."))
        handoff = room.paper("book-copy", dict(draft=room.drafts.version, base=room.data["messages"][-1]["id"]))
        self.assertIn("New wording.", handoff["text"])
        app.shutdown()
        app.release_home()
        restored = self.app().rooms[room.data["id"]]
        self.assertEqual(r.comments.Text(restored.project, restored.drafts).words(k), "New wording.")
        self.assertEqual(before, source.read_bytes())

    def test_known_folders(self):
        app = self.app()
        extra = self.home / "Other"
        extra.mkdir()
        codex = self.home / ".codex"
        codex.mkdir()
        (codex / "config.toml").write_text(f"[projects.'{self.project}']\n[projects.{json.dumps(str(extra))}]\n", "utf-8")
        with patch.object(tempfile, "gettempdir", return_value=str(self.root / "unrelated")):
            self.assertEqual({i["name"] for i in app.known_folders()}, {self.project.name, extra.name})

    def test_reports_and_redirected_folders(self):
        plan = dict(id="0123abcd", file="plans/example.md")
        key = r.journal.report_key(plan)
        name = "reports/" + key + ".md"
        report = self.board / name
        end = r.journal.report_end(plan)
        text = "Report Δ\n" + end + "\n"
        r.journal.publish(report, text)
        with self.assertRaises(ValueError):
            r.journal.location(self.board, "reports/file:stream.md", "reports")
        with self.assertRaises(ValueError):
            r.passage.read_text(self.board, "reports/file:stream.md")
        self.assertEqual(report.read_bytes(), text.encode())
        self.assertEqual(list(r.journal.incoming(self.board, {key}, set())), [(key, end, name, "Report Δ")])
        os.link(report, self.board / "alias.md")
        self.assertFalse(list(r.journal.incoming(self.board, {key}, set())))
        junction = self.project / "chapters"
        subprocess.run([os.environ["COMSPEC"], "/d", "/c", "mklink", "/J", str(junction), str(self.board)],
                       check=True, stdout=subprocess.DEVNULL)
        try:
            self.assertTrue(r.passage.is_link(junction))
            with self.assertRaises(ValueError):
                r.passage.read_text(self.project, "chapters/alias.md")
            for name in ("../alias.md", "alias.md:stream", "aux", "sub\\alias.md"):
                with self.assertRaises(ValueError):
                    r.passage.read_text(self.board, name)
        finally:
            junction.rmdir()

    def test_stop_and_redirected_streams(self):
        seen = []
        def run(script, stopped):
            return r.local_process.run([sys.executable, "-c", script], str(self.project), b"x" * 100000,
                                       lambda proc: None, stopped, lambda line, err: seen.append((line.strip(), err)))
        self.assertEqual(run("import sys;print('err',file=sys.stderr);print(len(sys.stdin.buffer.read()))", lambda: False), 0)
        self.assertCountEqual(seen, [(b"err", True), (b"100000", False)])
        start = time.monotonic()
        with self.assertRaises(r.Stopped):
            run("import time;time.sleep(20)", lambda: time.monotonic() - start > 0.3)
        self.assertLess(time.monotonic() - start, 5)

    def test_both_assistants_with_local_stubs(self):
        if not self.node:
            self.skipTest("Node required for npm fixture")
        npm = Path(os.environ["APPDATA"]) / "npm"
        # Use the node runtime only. Neither provider is installed in this test home.
        os.environ["PATH"] = str(Path(self.node).parent)
        for file in ("@openai/codex/bin/codex.js", "@anthropic-ai/claude-code/cli.js"):
            script = npm / "node_modules" / file
            script.parent.mkdir(parents=True)
            script.write_text("""
const cmd=process.argv[2], say=x=>console.log(JSON.stringify(x));
if(cmd==="auth") say({loggedIn:true,authMethod:"claude.ai"});
else if(cmd==="login") console.log("Logged in with ChatGPT");
else if(cmd==="app-server") require("readline").createInterface({input:process.stdin}).on("line", line=>{
  const {id}=JSON.parse(line);
  if(id) say({id,result:{rateLimits:{secondary:{windowDurationMins:10080,usedPercent:35}}}});
});
else {
  const text=require("fs").readFileSync(0,"utf8").trim();
  if(cmd==="-p") say({type:"result",result:text});
  else say({type:"item.completed",item:{type:"agent_message",text}});
}
""", "utf-8")
        for agent in (r.Codex(str(npm / "codex.cmd")), r.Claude(str(npm / "claude.cmd"))):
            self.assertTrue(r.find_binary(agent.binary).endswith(".js"))
            state = agent.status(True)
            self.assertTrue(state["online"])
            self.assertIn("65%" if agent.key == "gpt" else "Signed in", state["note"])
            turn = r.Turn(lambda change: None, {}, {"model": "", "effort": ""})
            result = r.run_turn(agent, self.project, "Test Δ", None, turn, lambda proc: None, lambda: False)
            self.assertEqual(result, "Test Δ")

    def test_batch_launcher_and_local_http(self):
        self.manuscript()
        os.environ["PATH"] = str(Path(sys.executable).parent)
        # Capture the default browser handoff without opening a desktop window or calling a real CLI.
        os.environ["PYTHONPATH"] = str(self.root)
        (self.root / "webbrowser.py").write_text(
            "from pathlib import Path\ndef open(url): Path(__file__).with_suffix('.url.txt').write_text(url)\n", "utf-8")
        browser = self.root / "webbrowser.url.txt"
        absent = str(self.home / "missing" / "absent.exe")
        cmd = [os.environ["COMSPEC"], "/d", "/c", "call", "Start Roundtable.bat",
               "--codex-bin", absent, "--claude-bin", absent]
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            cmd += ["--port", str(sock.getsockname()[1])]
        log = self.root / "start.log"
        with log.open("wb") as stream, r.owned_process(cmd, cwd=ROOT, stdin=subprocess.DEVNULL, stdout=stream, stderr=subprocess.STDOUT) as proc:
            deadline = time.monotonic() + 10
            while time.monotonic() < deadline and proc.poll() is None:
                match = re.search(rb"localhost:(\d+)/#code=([\w-]+)", log.read_bytes())
                if match and browser.exists() and browser.read_text():
                    break
                time.sleep(0.1)
            else:
                self.fail("Launcher did not open the private link")
            self.assertTrue(browser.read_text() == "http://" + match[0].decode())
            client = http.client.HTTPConnection("127.0.0.1", int(match[1]), timeout=6)
            self.addCleanup(client.close)
            client.request("GET", "/")
            response = client.getresponse()
            self.assertIn(rb"C:\Projects\paper", response.read())
            headers = {"Content-Type": "application/json"}
            client.request("POST", "/api/login", json.dumps(dict(code=match[2].decode())), headers)
            response = client.getresponse()
            response.read()
            self.assertEqual(response.status, 200)
            headers["Cookie"] = response.getheader("Set-Cookie").split(";")[0]

            def post(endpoint, **body):
                client.request("POST", "/api/" + endpoint, json.dumps(body), headers)
                answer = client.getresponse()
                data = json.loads(answer.read())
                self.assertEqual(answer.status, 200, data)
                return data

            project = post("projects", path=str(self.project))["path"]
            thread = post("threads", project=project)["id"]
            self.assertIn("Draft 1/main.tex", str(post(f"threads/{thread}/book-files")))
            self.assertTrue((self.home / ".local/share/roundtable/access-code").is_file())
            config = json.loads((self.home / ".local/share/roundtable/config.json").read_text("utf-8"))
            self.assertIn(project, config["boards"])
