"""The page in a real browser: a temporary app and profile, loopback HTTP, no external CLI or model calls.
Run from the Roundtable root. Requires local Firefox.

    python3 -B -m tests.browser_test                    every part, on a computer
    python3 -B -m tests.browser_test comments phone     one part in one window
    python3 -B -m tests.browser_test all                every part in every window, before a release

The parts are the files in tests/browser, each from its own start, so they run side by side.
common.js holds what they share. A failure names its file and line, and the other parts go on.
"""
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from types import SimpleNamespace
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import time

PARTS = ("page", "chat", "reader", "review", "changes", "comments", "edit")
WINDOWS = {  # Size, and what sets the window apart: a phone is dark, a touch screen has no mouse. The calm one is a narrow window on a computer.
    "computer": (1280, 844), "upright": (1080, 1920), "tall": (720, 1280), "gemini": (1280, 844, "gemini"), "wide": (3440, 1440),
    "phone": (390, 844, "phone", "touch"), "phone-small": (320, 844, "phone", "touch"), "phone-calm": (390, 844, "phone", "calm"),
    "ipad": (1180, 905, "touch"), "ipad-upright": (820, 1265, "touch"), "ipad-large": (1024, 1451, "touch"), "ipad-small": (1024, 853, "touch"),
}
JS = Path(__file__).parent/"browser"


def script(part, app, values):
    """The app's own code, then the shared helpers and one part. Returns it with where these two start."""
    js = app[:app.rindex("(async () => {")] + "\nconst report=api; // Some checks put something else in the place of api.\n(async()=>{\n"
    common = (JS/"common.js").read_text()
    for name, value in values.items():
        common = common.replace(name, json.dumps(value))
    starts = [("common.js", js.count("\n"))]
    js += common + "{\n"
    starts.append((part+".js", js.count("\n")))
    js += (JS/(part+".js")).read_text() + """}
await api("/api/done",{ok:true,width:innerWidth,height:innerHeight,dark:matchMedia("(prefers-color-scheme: dark)").matches,reduced,append_ms:times});
})().catch(err=>report("/api/done",{ok:false,error:String(err),stack:err.stack}));
"""
    return js, starts


def places(stack, starts):
    """Lines of the page as lines of the test files."""
    found = []
    for line in map(int, re.findall(r"app\.js:(\d+)", stack)):
        found.append(next((f"tests/browser/{name}:{line-at}" for name, at in reversed(starts) if line > at), f"web/app.js:{line}"))
    return found


def run(part, window):
    """One part in one window. Returns what went wrong, or nothing."""
    import roundtable as r
    width, height, *traits = WINDOWS[window]
    with tempfile.TemporaryDirectory(prefix="browser-review-",dir=Path.cwd()) as temp:
        return visit(r, Path(temp), part, width, height, traits)


def visit(r, root, part, width, height, traits):
    prof = root/"profile"
    prof.mkdir()
    prefs = ""
    if "phone" in traits:
        prefs += ('user_pref("toolkit.legacyUserProfileCustomizations.stylesheets", true);\n'
                  'user_pref("ui.systemUsesDarkTheme", 1);\n')
        (prof/"chrome").mkdir()
        (prof/"chrome/userChrome.css").write_text(':root {min-width:0 !important;}')
    if "calm" in traits:
        prefs += 'user_pref("ui.prefersReducedMotion", 1);\n'
    if "touch" in traits:
        prefs += 'user_pref("ui.primaryPointerCapabilities", 1);\nuser_pref("ui.allPointerCapabilities", 1);\n'
    (prof/"user.js").write_text(prefs)
    partner = r.Gemini("test") if "gemini" in traits else r.Claude("/bin/false")
    agents = {partner.key:partner, "gpt":r.Codex("/bin/false")}
    agents["gpt"].options = lambda: {"models":[{"id":"g-test","name":"GPT-6.3-Astra","efforts":["medium","xhigh"]},
                                               {"id":"gpt-6.2-sol","name":"GPT-6.2-Sol","efforts":["high"]}],
                                     "model":"g-test","effort":"xhigh"}
    app = r.App(root/'data', agents, root/'board')
    checks = dict.fromkeys(agents, 0)
    def probe(key):
        checks[key] += 1
        if key == "gpt" and checks[key] == 3:
            raise r.UserError("Probe failed")
        return {"online": checks[key] > 1, "note": key + str(checks[key])}
    for key, provider in agents.items():
        provider.status = lambda *args, key=key: probe(key)
    ids = []
    for name in ("alpha","beta"):
        (root/name).mkdir()
        ids.append(app.new_room(app.add_project(str(root/name))))
    # A paper that is not at latex/main.tex. The page adds this project at the end.
    paper = root / "gamma/writing/My draft"
    paper.mkdir(parents=True)
    top = "\\documentclass{article}\n\\newcommand{\\lead}[1]{\\textbf{#1.}\\enspace}\n\\newcommand{\\speed}{m/s$^2$}\n\\title{Hidden title}\n\\begin{document}\n\\author{Hidden author}\n"
    (paper/"manuscript.tex").write_text(top + "\\abstract{\n\\section{Purpose}\n\\lead{Aim}To test in \\speed{}.\n}\n\\section{Introduction}\n"
        + "\n\n".join(f"Background {i}. More reading. " * 9 for i in range(8)) + "\n\n\\section{Methods}\n\\subsection{Data}\n"
        + "\n\n".join(f"Method {i}. More reading. " * 9 for i in range(8))
        + "\n\n\\paragraph{Fit of $x_2$.}\nThe text goes on beside its title.\n\n\\begin{equation}\na=b\n\\end{equation}\n\n"
        "\\begin{table}\n\\caption{Errors.}\n\\begin{tabular}{lr}\nFit & 1\\\\\nRaw & 27\\\\\n\\end{tabular}\n\\end{table}\n\\end{document}\n")
    (paper/"supplement.tex").write_text(top + "\\section{More methods}\nExtra detail.\n\\end{document}\n")
    # Real room, HTTP routes, persistence and two SSE subscribers. Stub only the agent call.
    alpha = app.rooms[ids[0]]
    alpha._call = lambda *args: {"critique":"Reviewed.\n"+r.AGREED, "final":"# Updated plan\n\nVerify the evidence before signing off."}.get(args[1],"Choice received")
    if part in ("page", "chat"):  # What waits for the author. The other parts expect an empty list.
        alpha.post("gpt", "", stage="answer", status="ok", question={"question":"Format?", "options":["PNG","SVG"]})
        proposal = alpha.post(partner.key, "# Export", stage="draft", status="ok")
        alpha.post("gpt", r.AGREED, stage="critique", status="ok",review_of=proposal["id"])
    alpha.data["changes"]["stale"]=dict(id="stale",status="pending",worktree="/test/review",files=[dict(status="M",path="test.py")])
    alpha.post("system","",change="stale",id="original-review")
    for i in range(20):
        alpha.post("user", f"Later message {i}")
    beta = app.rooms[ids[1]]
    chapter = root / "beta/latex/chapters/introduction.tex"
    chapter.parent.mkdir(parents=True)
    chapter.write_text("\\chapter{Introduction}\n\nOne 🪐 small step.\n\nNext paragraph.\n\nOther text.")
    (chapter.parent.parent/"main.tex").write_text("\\input{macros}\n\\begin{document}\n"
        "\\input{chapters/introduction}\n\\include{chapters/results}\n\\end{document}")
    (chapter.parent.parent/"macros.tex").write_text(r"\newcommand{\Marker}{\ensuremath{\mu\mathrm{FA}}}")
    (chapter.parent.parent/"main.bbl").write_text(r"\bibitem[Example et~al.(2026)]{demo2025}")
    (chapter.parent.parent/"main.aux").write_text(r"""\newlabel{sec:demo}{{2.3.3}{20}}
\newlabel{tab:demo}{{2.1}{22}{A table}{table.caption.17}{}}
\newlabel{fig:demo}{{B.1}{130}}
\newlabel{eq:demo}{{3.4a}{35}}""")
    image = r.floats.png(SimpleNamespace(buffer=bytes([90,120,200])*800*300,width=800,height=300,stride=2400,n_channels=3))
    (chapter.parent.parent/"plot.png").write_bytes(image)
    chapter.with_name("results.tex").write_text("\\chapter{Results}\n\\section{Brief section}\nTiny paragraph.\n\n"
        "\\section{Details}\n" + "\n\n".join(f"An example result {i}. More reading. " * 8 for i in range(25))
        + r"""

\begin{tabular}{ll}
ABC & Example \& test\\
$x_2$ & Second value\\
\end{tabular}
\begin{figure}
\includegraphics{plot}
\caption[Short]{Results from Table~\ref{tab:demo} and \textbf{Section~\ref{sec:demo}}.}
\label{fig:demo}
\end{figure}
\newcommand{\me}[1]{\textbf{#1}}
\newcommand{\pubdoi}[1]{#1}

\contributionblock{Part I. Title}{
I wrote the first draft.}

\pubentry[*]
  {Test {MRI} paper}
  {\me{J.~Doe}, G{\"o}del}
  {\ismrmmeeting{2026}. \href{https://example.org}{\mbox{Program~12}}. DOI: \pubdoi{10.1000/test}}
"""
        + "\n\n\\paragraph{Noise in $x_2$.}\n" + "The run-in words begin the first line. " * 6
        + "\n\n\\paragraph{Alone.}\n\\begin{equation}\nc=d\n\\end{equation}"
        + "\n\n\\noindent\\textbf{Part I: Learned estimators for QTI.}\n"
        "See \\emph{the \\textit{model} $x_{1}$ \\citep{example2026}} and \\texttt{a\\_b}.\n\n"
        "Lead 🪐 $x^2$ and \\Marker{} at 10\\%. Select here.\n\n"
        "\\begin{equation}\n\\frac{a}{b}=\\Marker \\label{eq:demo}\n\\end{equation}\n")
    if partner.key == "claude":
        beta.choose("claude", "claude-opus-5-6", "high")
    beta.post("user", "Earlier debate")
    beta.post(partner.key, "Original analysis", stage="independent", status="ok", id="opening",
              question={"question":"Format?", "options":["PNG","SVG"]})
    beta.post("gpt", "Reviewed", stage="critique", status="ok")
    if part != "chat":  # What the debate in that part leaves behind.
        beta.data["title"] = "Compare formats"
        beta.post("user", "Compare formats")
        beta.post("gpt", "Supplement noted", stage="paired_answer", status="ok")
    beta = app.rooms[ids[1]] = r.Room(app, beta.data)
    block = '\n```roundtable-decision\n{"question":"Which format?","options":["PNG","SVG"]}\n```'
    def book_reply(text, extra):
        """A question gets an answer. [[old|new]] in a request changes these words."""
        number, words = {k:n for n,k in extra["places"].items()}, extra["words"]
        swaps = [(k,old,new) for old,new in re.findall(r"(?s)\[\[(.*?)\|(.*?)\]\]", text) for k in number if words[k].count(old) == 1]
        if extra.get("rewrite"):
            new = "short" if "Rejected: measured" in extra["notes"] else "measured"
            swaps = [(extra["focus"][0], "small", new)]
        if "The author wants this earlier reply" in extra["notes"]:  # Join two paragraphs and split the next.
            a, b, c = list(number)[:3]
            swaps = [(a,words[a],"Combined opening."), (b,words[b],""), (c,words[c],"The example.\n\nConclusion.")]
        if not swaps:
            return "1. Change the adjective."
        return "A more precise word.\n```edits\n" + "".join(
            f"[C1 P{number[k]}]\n<<<<<<<\n{old}\n=======\n{new}{chr(10) if new else ''}>>>>>>>\n" for k,old,new in swaps) + "```"
    def debate_reply(who, stage, *args):
        if r.comments.ours(beta.data["messages"][-1]):
            threading.Event().wait(.4)  # Keep the live card visible for the browser check.
            return book_reply(beta.data["messages"][-1]["text"], args[-1].reading)
        return {"independent":"Position" + block, "critique":"Reviewed\n" + r.AGREED,
                "summary":"Use vectors." + block, "draft":"# Vector plan", "final":"# Revised plan",
                "answer":"Follow-up received" + block, "paired_answer":"Supplement noted",
                "readback":"I read this as a first step."}[stage]
    beta._call = debate_reply
    # The paper has comments: one changes a place, one two places, and one only asks.
    whole = lambda i, start: " ".join([f"{start} {i}. More reading."] + [f"Background {i}. More reading."] * 8)
    edits = [("C1 P2", 0), ("C2 P3", 1), ("C2 P4", 2)]
    onward = threading.Event()
    def waiting_reply(notes):
        """Comments that say "Set 4" change that paragraph, as soon as the page allows it. Feedback on such a change words it anew."""
        again = "Suggestion 1: " in notes
        onward.wait(20)
        onward.clear()
        lines, out = [], []
        for n, note in enumerate(re.split(r"(?m)^## C\d+ · ", notes)[1:], 1):
            lines.append(f"**{n}.** Set.")
            for i in map(int, re.findall(r"Set (\d+)", notes if again else note)):
                out.append(f"[C{n} P{i+2}]\n<<<<<<<\n{whole(i, 'Background')}\n=======\n{whole(i, 'Chosen' if again else 'Setting')}\n>>>>>>>\n")
        return "\n\n".join(lines) + "\n\n```edits\n" + "".join(out) + "```"
    r.Room._call = lambda self, who, stage, *args: "It is." if self.data["messages"][-1]["text"] == "Is that right?" else waiting_reply(args[-1].reading["notes"]) if stage == "rewrite" and re.search(r"[\n“]Set \d", args[-1].reading["notes"]) else "**1.** Cut it.\n\n**2.** Join them.\n\n**3.** Keep it." if stage == "paired_answer" else (
        "**1.** Shorter.\n\n**2.** Joined.\n\n**3.** The reader needs it.\n\n```edits\n" + "".join(
            f"[{at}]\n<<<<<<<\n{whole(i, 'Background')}\n=======\n{whole(i, 'Setting')}\n>>>>>>>\n" for at, i in edits) + "```")
    others = r.Room._call
    # Comments sent on their own: a button, and one that was typed.
    r.Room._call = lambda self, who, stage, *args: "Fine as it is." if stage == "rewrite" and re.search(
        "light edit|Just this one", args[-1].reading["notes"]) else others(self, who, stage, *args)
    done = threading.Event()
    app.start_reports(interval=0.1)
    class Handler(r.Handler):
        def act(self,path,body):
            if path=="/api/done":
                self.server.result=body
                done.set()
                return {"ok":True}
            if path=="/api/test-onward":
                onward.set()
                return {"ok":True}
            if path=="/api/test-reconnect":
                # The first message reaches the live stream. The next one must come from the snapshot.
                if not body.get("drop"):
                    beta.post("gpt", "Before disconnect")
                else:
                    with beta.lock:
                        for client in beta.clients:
                            client.closed = True
                            client.put_nowait('{"type":"busy","busy":"Reading"}')
                        beta.post("gpt", "While offline")
                return {"ok":True}
            if path=="/api/test-land":
                # The project's editor applies a copied handoff exactly. Restored after the check.
                files = [chapter, chapter.with_name("results.tex")]
                if not hasattr(self.server, "originals"):
                    self.server.originals = [f.read_text() for f in files]
                texts = [f.read_text() for f in files] if body["text"] else self.server.originals
                for part in re.split(r"\n\n(?=latex/)", body["text"])[1:]:
                    before, after = part.split("[Original]\n")[1].split("\n\n[Replacement]\n")
                    hits = [n for n, text in enumerate(texts) if before in text]
                    assert len(hits) == 1 and texts[hits[0]].count(before) == 1, before
                    if after.startswith("(Delete this paragraph"):
                        before, after = before+"\n\n", ""
                    texts[hits[0]] = texts[hits[0]].replace(before, after)
                for f, text in zip(files, texts):
                    f.write_text(text)
                return {"ok":True}
            if path=="/api/test-old":
                # A suggestion for whole paragraphs, as earlier versions stored it.
                part = next(c for c in beta.paper("book",{})["chapters"] if any(b.get("key")==body["at"] for b in c["blocks"]))
                book = r.manuscript.scope(part,"range:"+body["at"]+":"+body["to"])[0]
                return {"id":beta.post("gpt","Two edits.",stage="rewrite",status="ok",book=book,
                                       revisions=dict(zip(book["keys"],body["texts"])))["id"]}
            if path=="/api/test-write":
                plan = next(iter(alpha.data["plans"].values()))
                folder = alpha.board/"reports"
                folder.mkdir(exist_ok=True)
                (folder/(r.journal.report_key(plan)+".md")).write_text(
                    "Checked in project.\n\n"+r.journal.report_end(plan)+"\n")
                return {"ok":True}
            if path.endswith("/send") and body.get("mode") != "debate" and not body.get("quote"):
                self.server.captured.append([path.split("/")[3], body["text"]])
                return {"ok":True}
            if path.endswith("/respond") and body.get("message") == "q":
                self.server.responses.append(body)
                return {"ok":True}
            return super().act(path,body)
    Handler.app = app
    server = r.Server(("127.0.0.1",0),Handler)
    server.captured = []
    server.responses = []
    kind, js = app.assets["/app.js"]
    js, starts = script(part, js.decode() if isinstance(js, bytes) else js, dict(ROOMS=ids, LOGIN=app.code, GAMMA=str(root/"gamma")))
    app.assets["/app.js"] = (kind, js)
    threading.Thread(target=server.serve_forever,daemon=True).start()
    browser = subprocess.Popen([shutil.which("firefox") or "/snap/bin/firefox", "--headless", "--no-remote",
                                "--width", str(width), "--height", str(height), "--profile", str(prof),
                                "http://127.0.0.1:%s/" % server.server_port],
                               stderr=subprocess.DEVNULL, stdout=subprocess.DEVNULL)
    try:
        if not done.wait(90):
            return "no result from the browser"
        result = server.result
        if not result["ok"]:
            return result["error"] + "\n    " + " < ".join(places(result.get("stack") or "", starts)[:4])
        assert "small step" in chapter.read_text() and "measured" not in chapter.read_text()
        assert result["reduced"] or "calm" not in traits
        drafts = [[ids[0], "draft for alpha"], [ids[1], "draft for beta"]] if part == "page" else []
        assert server.captured == drafts, server.captured
        assert server.responses == ([{"message":"q","selection":1,"comment":"details"}] if part == "page" else []), server.responses
    finally:
        browser.terminate()
        browser.wait(timeout=8)
        server.shutdown()
        server.server_close()
        app.shutdown()


def main(words):
    parts, windows = [w for w in words if w in PARTS], [w for w in words if w in WINDOWS]
    if unknown := [w for w in words if w not in (*PARTS, *WINDOWS, "all")]:
        sys.exit(f"Unknown: {' '.join(unknown)}\nParts: {' '.join(PARTS)}\nWindows: {' '.join(WINDOWS)} (or all)")
    parts, windows = parts or PARTS, list(WINDOWS) if "all" in words else windows or ["computer"]
    started, running, bad, took = time.monotonic(), set(), 0, {}

    def one(job):
        # A process for each, since a run replaces parts of the service.
        begun = time.monotonic()
        child = subprocess.Popen([sys.executable, "-B", "-m", "tests.browser_test", "--one", *job], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        running.add(child)
        out = child.communicate()[0].strip()
        running.discard(child)
        took[" ".join(job)] = time.monotonic()-begun
        return job, child.returncode, out

    def stop(*_):
        for child in list(running):
            child.terminate()
        for child in list(running):
            child.wait()
        os._exit(1)
    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    jobs = [(p, w) for w in windows for p in parts]
    with ThreadPoolExecutor(max(2, min(12, (os.cpu_count() or 4)//2))) as pool:
        for future in as_completed([pool.submit(one, job) for job in jobs]):
            (part, window), code, out = future.result()
            if code:
                bad += 1
                print(f"FAILED {part} {window}: {out}", flush=True)
    print(f"{len(jobs)-bad} of {len(jobs)} passed in {time.monotonic()-started:.0f} s: {' '.join(parts)} · {' '.join(windows)}")
    if len(jobs) > 1:
        print("Longest: " + ", ".join(f"{job} {took[job]:.0f} s" for job in sorted(took, key=took.get)[:-4:-1]))
    sys.exit(bool(bad))


if __name__ == "__main__":
    if sys.argv[1:2] == ["--one"]:
        signal.signal(signal.SIGTERM, lambda *_: sys.exit(1))  # The folder goes even when a run is stopped halfway.
        if problem := run(*sys.argv[2:4]):
            sys.exit(problem)
    else:
        main(sys.argv[1:])
