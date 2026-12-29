"""Run from the Roundtable root with python3 -B -m tests.browser_test. Requires local Firefox.
Temporary app, temporary profile, loopback HTTP. No external CLI/model calls.
"""
from pathlib import Path
from types import SimpleNamespace
import re, json
import shutil
import signal
import subprocess
import sys
import tempfile
import threading

import roundtable as r
signal.signal(signal.SIGTERM,lambda *_: sys.exit(1)) # The folder goes even when a run is stopped halfway.
with tempfile.TemporaryDirectory(prefix="browser-review-",dir=Path.cwd()) as temp:
    root = Path(temp)
    prof = root/"profile"
    prof.mkdir()
    if "--mobile" in sys.argv:
        (prof/"user.js").write_text('user_pref("toolkit.legacyUserProfileCustomizations.stylesheets", true);\n'
                                    'user_pref("ui.systemUsesDarkTheme", 1);')
        (prof/"chrome").mkdir()
        (prof/"chrome/userChrome.css").write_text(':root {min-width:0 !important;}')
    if "--reduced-motion" in sys.argv:
        with (prof/"user.js").open("a") as prefs:
            prefs.write('\nuser_pref("ui.prefersReducedMotion", 1);\n')
    if "--tablet" in sys.argv: # A touch screen without a mouse.
        with (prof/"user.js").open("a") as prefs:
            prefs.write('\nuser_pref("ui.primaryPointerCapabilities", 1);\nuser_pref("ui.allPointerCapabilities", 1);\n')
    partner = r.Gemini("test") if "--gemini" in sys.argv else r.Claude("/bin/false")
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
        + "\n\n".join(f"Method {i}. More reading. " * 9 for i in range(8)) + "\n\\end{document}\n")
    (paper/"supplement.tex").write_text(top + "\\section{More methods}\nExtra detail.\n\\end{document}\n")
    # Real room, HTTP routes, persistence and two SSE subscribers. Stub only the agent call.
    alpha = app.rooms[ids[0]]
    alpha._call = lambda *args: {"critique":"Reviewed.\n"+r.AGREED, "final":"# Updated plan\n\nVerify the evidence before signing off."}.get(args[1],"Choice received")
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
    beta = app.rooms[ids[1]] = r.Room(app, beta.data)
    block = '\n```roundtable-decision\n{"question":"Which format?","options":["PNG","SVG"]}\n```'
    def book_reply(text, extra):
        """A question gets an answer. [[old|new]] in a request changes these words."""
        number, words = {k:n for n,k in extra["places"].items()}, extra["words"]
        swaps = [(k,old,new) for old,new in re.findall(r"\[\[(.*?)\|(.*?)\]\]", text) for k in number if words[k].count(old) == 1]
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
    js = js[:js.rindex('(async () => {')]
    injected = r'''
const report=api; // Some checks put something else in the place of api.
(async()=>{
 const ids=ROOMS;
 const PARTNER=Object.keys(NAMES)[0];
 const family=node=>getComputedStyle(node).fontFamily;
 showLogin();
 const loginFont=family($("login-form").querySelector("button"))+family($("login-form").querySelector("h1"));
 await login(LOGIN);
 const wait = async id=>{
   for(let i=0;i<100 && room?.id!==id;++i)await new Promise(r=>setTimeout(r,25));
   if(room?.id!==id)throw Error("SSE snapshot not delivered");
 };
 const check = (v, msg)=>{if(!v)throw Error(msg)};
 const tick=()=>new Promise(r=>setTimeout(r,60));
 const until=async (condition,description)=>{
   for(let i=0;i<60&&!condition();i++)await tick();
   check(condition(),description);
 };
 const textFont=family(document.body);
 const hasCJK=font=>font.includes("PingFang SC") && font.includes("Microsoft YaHei") && font.includes("Noto Sans CJK SC");
 check(!loginFont.includes("Roundtable"),"private font used before login");
 check(textFont.split(",")[0].includes("Roundtable Sans") && textFont.includes("Anthropic Sans Text") && hasCJK(textFont),"page font");
 const titleFont=family(document.querySelector(".side h1"));
 check(["#text",".threads b",".body",".meta","#title"].every(q=>!document.querySelector(q) || getComputedStyle(document.querySelector(q)).fontVariantNumeric==="tabular-nums"),"digits lost their fixed width");
 check(titleFont.split(",")[0].includes("Roundtable Serif") && hasCJK(titleFont),"only the name and large titles keep the serif");
 check(family(document.querySelector(".add-project input")).split(",")[0].includes("Roundtable Mono"),"a path should be in the code font");
 const submit=()=>send({preventDefault(){}});
 const touch = document.querySelector('link[rel="apple-touch-icon"]');
 check(new URL(touch.href).pathname==="/apple-touch-icon.png","Home Screen should always get dark");
 for(const selector of ["#login", "#empty"]){
   const img = document.querySelector(selector+" .table-art img");
   await img.decode();
   check(img.currentSrc===$("favicon").href && new URL(img.currentSrc).pathname===
     (lightTheme.matches ? "/icon-light.png" : "/apple-touch-icon.png"),"wrong theme in "+selector);
 }
 const toggle = $("menu"), side = $("side"), content = $("side-content");
 const main = document.querySelector(".room");
 check(toggle.matches("button[aria-controls=side-content][aria-label]") && toggle.querySelectorAll("svg.table-art use").length===3 &&
   document.querySelectorAll(".side-head .table-art, .top .table-art").length===1,"expected one logo button");
 const palette=()=>[...toggle.querySelectorAll("use")].map(arc=>getComputedStyle(arc).fill).join("/");
 const idleColors=palette();
 check(idleColors===(lightTheme.matches ?
   "rgb(0, 131, 253)/rgb(128, 48, 255)/rgb(255, 113, 11)" :
   "rgb(32, 160, 255)/rgb(151, 85, 255)/rgb(255, 138, 48)"),"idle ring palette");
 // The ring stays as it is while a model thinks. The logo above the answer shows that.
 const calmRing=()=>check(palette()===idleColors && !toggle.getAnimations({subtree:true}).length,"the ring changed while a model thinks");
 calmRing();
 async function checkSide(open) {
   const panel=narrow.matches ? side : $("app");
   await Promise.all(panel.getAnimations().map(a=>a.finished));
   const box=toggle.getBoundingClientRect(), rail=side.getBoundingClientRect();
   const cx=box.left+box.width/2, cy=box.top+box.height/2;
   check(toggle.getAttribute("aria-expanded")===String(open) &&
     (getComputedStyle(content).visibility==="visible")===open,"sidebar visibility");
   check(!!$("shortcuts").offsetWidth===(!open && !narrow.matches),"desktop-only shortcuts");
   if(narrow.matches) {
     check(toggle.parentNode.matches(".top") && toggle.nextElementSibling.matches(".heading") &&
       main.clientWidth===innerWidth && main.inert===open,"mobile logo or drawer");
     check(open ? rail.left===0 : rail.right<=0,"unexpected mobile rail");
     if(open) return;
   } else {
     const title=side.querySelector("h1").getBoundingClientRect();
     check(side.contains(toggle) && main.getBoundingClientRect().left===rail.right,"detached desktop rail");
     if(open) check(rail.right-box.right<20 && (rail.width===260 && rail.width-box.left-box.width/2===29 || !matchMedia("(hover: hover)").matches) && box.left>=title.right &&
       Math.abs(cy-title.top-title.height/2)<1,"logo not aligned with sidebar heading");
     else check(rail.width>=44 && rail.width<85 && Math.abs(cx-rail.width/2)<=1 &&
       getComputedStyle(side.querySelector("h1")).visibility==="hidden","collapsed desktop rail");
   }
   const logo=toggle.querySelector(".table-art").getBoundingClientRect();
   check(logo.width===(narrow.matches ? 32 : matchMedia("(hover: hover)").matches ? 30 : 46) && logo.height===logo.width,"ring size");
   check(box.width>=44 && box.height>=44 && document.elementFromPoint(cx,cy)===toggle,"logo tap target");
 }
 async function checkIcons(){
   const icons=[...$("agents").querySelectorAll("button")];
   const [partner,gpt]=icons;
   const ready=()=>icons.every(b=>b.ariaDisabled==="false");
   check(icons.length===2 && !$("agents").textContent.includes("Check again"),"expected only model icons");
   await until(ready,"initial status check");
   for(const [i,key] of [PARTNER,"gpt"].entries()){
     const button=icons[i];
     button.scrollIntoView({block:"nearest"});
     const box=button.getBoundingClientRect(),size=!narrow.matches && matchMedia("(hover: hover)").matches ? 28 : 44;
     const target=document.elementFromPoint(box.x+box.width/2,box.y+box.height/2);
     check(button.querySelector(".face svg") && button.getAttribute("aria-label").includes(NAMES[key]) &&
       button.title && box.width>=size && box.height>=size && button.contains(target),"status icon "+key);
     check(button.parentNode.textContent.includes(key+"1"),"missing automatic check "+key);
   }
   refreshVisibleLimits(); // A simultaneous cached refresh must not swallow a tap.
   partner.querySelector("svg").dispatchEvent(new MouseEvent("click",{bubbles:true}));
   partner.click();
   check(partner.ariaBusy==="true" && gpt.ariaDisabled==="false" && partner.parentNode.textContent.includes("Checking…"),"individual feedback");
   const halo=getComputedStyle(partner,"::before"), quiet=getComputedStyle(gpt,"::before"), clear="rgba(0, 0, 0, 0)";
   check(parseFloat(halo.width)<27 && parseFloat(halo.width)>23 && parseFloat(halo.borderTopWidth)>=1 && halo.borderTopColor!==clear && getComputedStyle(partner).backgroundColor===clear && quiet.borderTopColor===clear,
     "a thin ring marks the check "+[halo.width,halo.borderTopWidth,halo.borderTopColor,quiet.borderTopColor]);
   await until(ready,"partner refresh");
   check(partner.parentNode.textContent.includes(PARTNER+"2") && gpt.parentNode.textContent.includes("gpt1"),"refresh crossed seats");
   gpt.click();
   await until(ready,"GPT refresh");
   check(gpt.parentNode.textContent.includes("gpt2") && partner.isConnected && toggle.ariaExpanded==="true","refresh closed the drawer");
   gpt.click();
   await until(ready,"failed refresh");
   check($("toast").textContent.includes("Probe failed") && gpt.parentNode.textContent.includes("gpt2"),"failed refresh lost status");
   gpt.click();
   await until(()=>gpt.parentNode.textContent.includes("gpt4"),"retry failed");
   { const real=api; // A phone drops the long request when the page leaves the screen.
     api=async(path,...rest)=>{ if(path==="/api/agents/check") throw Error("Cannot reach Roundtable. Check your VPN connection."); return real(path,...rest); };
     partner.click(); await until(()=>$("toast").textContent.includes("interrupted"),"a dropped check blamed the connection: "+$("toast").textContent);
     api=async()=>{ throw Error("Cannot reach Roundtable. Check your VPN connection."); };
     if(narrow.matches){ const r=$("toast").getBoundingClientRect(), side=$("side").getBoundingClientRect(), low=$("agents").getBoundingClientRect(), at=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
       check(at===$("toast") && r.left>=side.left && r.right<=side.right && r.bottom<=low.top,"the sidebar hides its own notice "+[r.left,r.right,r.bottom,side.right,low.top]); }
     await until(ready,"dropped check"); partner.click(); await until(()=>$("toast").textContent.includes("VPN"),"a lost connection was not named"); await until(ready,"lost connection");
     api=real; }
 }
 await checkSide(!narrow.matches);
 if(!narrow.matches) await checkIcons();
 toggle.click();
 await checkSide(narrow.matches);
 if(narrow.matches) await checkIcons();
 if(!narrow.matches){
   for(const [title,abbr] of [["reconstruction","Re"],["text review","TR"],["方法章节","方法"],
       ["@GPT 实验记录","实验"],["in-depth summary","ID"],["ABC Technical Note","ABC"],["exp123 示例","123"]])
     check(chatAbbreviation(title)===abbr,"abbreviation for "+title);
   const similar=["方法章节","方法补充","方法补充","方法补充","方法补充","方法补充"].map((title,i)=>({id:String(i),title}));
   const labels=recentLabels(similar), reversed=recentLabels([...similar].reverse());
   check(new Set(labels.values()).size===6 && similar.every(t=>labels.get(t.id)===reversed.get(t.id)),"unstable duplicate labels");
   const recent=()=>[...$("recents").querySelectorAll(".shortcut")];
   check(recent().length===2 && recent().every((b,i)=>b.dataset.chat===overview.threads[i].id),"cross-project order");
   const first=recent()[0];
   first.click(); await wait(first.dataset.chat);
   check(recent()[0].getAttribute("aria-current")==="true","recent selection");
   $("find-chat").click();
   $("chat-query").value="beta";
   $("chat-query").dispatchEvent(new Event("input"));
   check($("chat-search").open && $("chat-results").childElementCount===1,"filter by project");
   $("chat-results").querySelector("button:not(.pending-dot)").click(); await wait(ids[1]);
   check(!$("chat-search").open && recent()[0].dataset.chat===first.dataset.chat,"opening changed recency");
 }
 if(narrow.matches) document.elementFromPoint(innerWidth-4,innerHeight/2).click();
 else toggle.click();
 await checkSide(!narrow.matches);
 openThread(ids[0]); await wait(ids[0]);
 const heading=document.querySelector(".heading");
 // Phones and touch screens show answers without bubbles. As in style.css.
 const plain=matchMedia("(max-width: 599px), (max-width: 860px) and (max-height: 540px), (hover: none) and (pointer: coarse)");
 const handsOn=matchMedia("(hover: none) and (pointer: coarse)").matches, tablet=handsOn && Math.min(innerWidth,innerHeight)>=600;
 const boxHeight=tablet ? 60 : narrow.matches || handsOn ? 52 : 48, discSize=tablet ? 44 : narrow.matches || handsOn ? 36 : 32, tip=tablet ? 16.33 : 14;
 { // One line for each chat, in columns. A project folds to its name. A chat that is done moves to Archived and comes back.
   if(narrow.matches){ showSide(true); await Promise.all($("side").getAnimations().map(x=>x.finished)); }
   await refresh();
   const touch=narrow.matches || handsOn, high=tablet && narrow.matches ? 50 : touch ? 46 : 34, side=$("side").getBoundingClientRect();
   const all=q=>[...document.querySelectorAll(q)], group=name=>all(".group").find(g=>g.querySelector(".group-name strong").textContent===name);
   const line=id=>document.querySelector('.side-list [data-row="'+id+'"]'), named=name=>group(name).querySelector(".group-name");
   check(all("#projects .project-head, #projects .chat, #project-new").every(n=>n.offsetHeight===high),"rows of the sidebar "+high);
   const lefts=all("#projects .group-name strong, #projects .chat b, #agents strong, #profile strong").map(n=>n.getBoundingClientRect().left);
   check(Math.max(...lefts)-Math.min(...lefts)<1.1,"names do not share a column "+lefts);
   check(innerHeight<=480 || [$("agents"),$("profile")].every(n=>n.getBoundingClientRect().bottom<=innerHeight) && $("profile").getBoundingClientRect().top>=$("agents").getBoundingClientRect().bottom+4,"usage and account at the end");
   check(getComputedStyle($("agents")).backgroundColor!==getComputedStyle($("side")).backgroundColor,"the usage has no card");
   named("alpha").click(); check(!line(ids[0]).offsetHeight && line(ids[1]).offsetHeight && named("alpha").ariaExpanded==="false","a project did not fold");
   await refresh(); check(!line(ids[0]).offsetHeight,"the sidebar forgot a folded project");
   named("alpha").click(); check(line(ids[0]).offsetHeight && named("alpha").ariaExpanded==="true","a project did not unfold");
   // A resting finger shows what the pointer shows. Lifting it opens nothing.
   const chat=()=>line(ids[1]).querySelector(".chat"), away=()=>line(ids[1]).querySelector(".away"), touchAt=(node,type)=>node.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerType:"touch",clientX:50,clientY:50}));
   check(!away().offsetWidth && !chat().querySelector("time").offsetWidth,"date and archive should wait");
   touchAt(chat(),"pointerdown"); await new Promise(done=>setTimeout(done,520)); touchAt(chat(),"pointerup"); chat().click();
   check(room.id===ids[0] && away().offsetWidth>=(touch ? 44 : 28) && away().offsetHeight>=(touch ? 44 : 28) && chat().querySelector("time").offsetWidth && away().getBoundingClientRect().right<side.right &&
     chat().querySelector("time").getBoundingClientRect().right<=away().getBoundingClientRect().left+1,"holding a chat");
   touchAt(chat(),"pointerdown"); touchAt(chat(),"pointermove"); touchAt(chat(),"pointerup"); check(away().offsetWidth,"a tap on the same chat closed it");
   touchAt(line(ids[0]).querySelector(".chat"),"pointerdown"); touchAt(line(ids[0]).querySelector(".chat"),"pointerup"); check(!away().offsetWidth,"the archive stayed after a tap elsewhere");
   const order=overview.threads.map(t=>t.id).join();
   away().click(); await until(()=>document.querySelector(".side-list .gone"),"no undo");
   check(overview.threads.find(t=>t.id===ids[1]).archived && !group("Archived") && document.querySelector(".side-list .gone").offsetHeight===high,"archived in place");
   document.querySelector(".side-list .gone button").click(); await until(()=>line(ids[1]) && !overview.threads.some(t=>t.archived),"undo");
   // The open chat: the next one takes its place, and the sidebar stays as it is.
   line(ids[0]).querySelector(".away").click(); await wait(ids[1]);
   check($("menu").ariaExpanded==="true","archiving closed the sidebar");
   await until(()=>document.querySelector(".side-list .gone"),"no undo for the open chat");
   openThread(ids[0]); await wait(ids[0]); if(narrow.matches) showSide(true);
   chatMenu(true); check($("chat-archive").textContent==="Move out of Archived","menu of an archived chat"); chatMenu(false);
   clearTimeout(undoable.get(ids[0])); undoable.clear(); drawSide();
   check(!line(ids[0]).offsetHeight && $("archived-count").textContent==="1","Archived should start folded");
   named("Archived").click(); check(line(ids[0]).offsetHeight===high && line(ids[0]).textContent.includes("alpha"),"archived chats");
   if(!narrow.matches){ showSide(false); check(![...$("recents").querySelectorAll(".shortcut")].some(b=>b.dataset.chat===ids[0]),"archived among the recent chats"); showSide(true); }
   named("Archived").click();
   $("chat-archive").click(); await until(()=>!room.archived && group("alpha").contains(line(ids[0])) && !group("Archived"),"did not come back");
   check(overview.threads.map(t=>t.id).join()===order,"archiving changed the order");
   if(narrow.matches){ showSide(false); await Promise.all($("side").getAnimations().map(x=>x.finished)); }
 }
 // A button may look 40px high when a finger just below it still counts, 44px in all.
 const tapsBelow=node=>{ const r=node.getBoundingClientRect(); return r.height>=(narrow.matches || handsOn ? 40 : 36) && node.contains(document.elementFromPoint(r.left+r.width/2,r.bottom+3.5)); };
 const centerY=node=>{const box=node.getBoundingClientRect();return box.top+box.height/2};
 check($("title").textContent===room.title && $("plans").hidden && !$("chat-hide").offsetWidth,"expected only the chat name");
 $("title").click();
 check($("chat-menu").offsetHeight>60 && $("chat-leave").hidden && [...$("chat-menu").children].filter(n=>!n.hidden).every(n=>{ const b=n.getBoundingClientRect(); return n.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2)); }),"chat menu");
 $("chat-rename").click();
 check($("chat-menu").hidden,"chat menu stayed open");
 check(document.activeElement===$("rename") && $("rename").value===room.title,"title editing");
 $("rename").dispatchEvent(new KeyboardEvent("keydown",{key:"Escape"}));
 check($("rename").hidden && $("title").offsetWidth,"restore chat title");
 const mark = $("log").querySelector(".msg.me .face img");
 if(mark){
   await mark.decode();
   check(mark.src===$("profile").querySelector(".face img").src &&
     (plain.matches ? !mark.offsetWidth : mark.width===mark.parentNode.clientWidth && mark.height===mark.width), "avatar size or source");
   $("profile").click();
   check(mark.src===$("initial").querySelector("img").src,"profile preview");
   $("profile-cancel").click();
 }else check($("profile").querySelector(".face").textContent,"initial missing");
 {
   const originalName=NAMES.user, originalIcon=userIcon;
   const saveProfile=async()=>{
     $("profile-form").requestSubmit();
     await until(()=>!$("profile-dialog").open,"save profile "+$("profile-error").textContent);
   };
   $("profile").click();
   $("nickname").value="Alex";
   const image=await (await fetch("/apple-touch-icon.png")).blob();
   const transfer=new DataTransfer();
   transfer.items.add(new File([image],"test.png",{type:"image/png"}));
   $("photo-file").files=transfer.files;
   $("photo-file").dispatchEvent(new Event("change"));
   await until(()=>pendingPhoto?.startsWith("data:image/png"),"photo preview");
   $("profile-cancel").click();
   check(NAMES.user===originalName && userIcon===originalIcon,"cancelled profile changed");
   $("profile").click();
   $("nickname").value="Alex";
   $("photo-file").files=transfer.files;
   $("photo-file").dispatchEvent(new Event("change"));
   await until(()=>pendingPhoto?.startsWith("data:image/png"),"photo selection");
   await saveProfile();
   await refresh();
   const icon=$("log").querySelector(".msg.me .face img");
   await icon.decode();
   check(icon.naturalWidth===160 && icon.naturalHeight===160 &&
     icon.src===$("profile").querySelector(".face img").src && NAMES.user==="Alex","photo not persisted");
   $("profile").click();
   $("photo-remove").click();
   $("nickname").value=originalName;
   await saveProfile();
   check(!userIcon && $("log").querySelector(".msg.me .face").textContent===initial(originalName),"photo removal");
 }
 const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
 if(reduced) check(getComputedStyle(document.querySelector(".side")).transitionDuration==="0s","reduced motion ignored");
 $("text").value="draft for alpha";
 const old = events;
 openThread(ids[1]);
 old.onmessage({data:JSON.stringify({type:"snapshot",room:{id:ids[0]}})});
 check(!room && $("send").disabled,"stale snapshot");
 $("text").value="entered during switch";
 await submit();
 await wait(ids[1]);
 check(!$("text").value,"draft crossed projects");
 $("text").value="draft for beta";
 openThread(ids[0]); openThread(ids[1]); openThread(ids[0]); await wait(ids[0]);
 check($("text").value==="draft for alpha","alpha draft lost");
 const sendingA=submit();
 openThread(ids[1]); await wait(ids[1]); await sendingA;
 check($("text").value==="draft for beta" && !$("send").disabled,"late response");
 await submit();
 const input=$("text");
 input.value="/"; drawCommands();
 const listed=()=>$("command-list").hidden ? "" : [...$("command-list").querySelectorAll("code")].map(n=>n.textContent).join();
 check(listed()==="/plan,/debate,/revise","command menu "+listed());
 $("pick-0").click();
 check(currentMode==="plan","plan command"); activateCommand("chat");
 { // During an answer there is nothing to start, and a begun command is not sent as a message.
   const count=room.messages.length, was=room.busy;
   room.busy="Working"; input.value="/"; drawCommands(); drawButtons(); check(!listed(),"commands offered during an answer");
   await submit(); await tick(); check(input.value==="/" && room.messages.length===count && $("send-error").textContent.startsWith("Wait"),"a slash went out as a message");
   room.busy=was; input.value=""; $("send-error").textContent=""; drawComposer(); grow();
 }
 { // A blank chat shows what the first answer will use, and a tap changes it.
   const kept=room.messages; room.messages=[]; $("log").hidden=true; drawEmpty();
   const seats=()=>[...$("empty").querySelectorAll(".seats button")], panel=$("model-panel");
   check(seats().length===2 && seats().every(b=>b.offsetHeight>=40 && b.querySelector(".face svg").getBoundingClientRect().width===20) && seats()[1].textContent==="Astra 6.3 · xhigh" &&
     Math.abs(seats()[0].getBoundingClientRect().left-seats()[1].getBoundingClientRect().left)<1 && $("scroll").scrollWidth<=$("scroll").clientWidth+1,"model lines on a blank page "+seats().map(b=>b.textContent));
   const ring=$("empty").getBoundingClientRect(), pair=$("empty").querySelector(".seats").getBoundingClientRect();
   check(Math.abs(ring.left+ring.right-pair.left-pair.right)<2,"model lines are not centred");
   seats()[1].click(); check(!panel.hidden && [...panel.querySelectorAll("legend")].map(n=>n.textContent).join()==="GPT,"+NAMES[PARTNER],"both settings, the tapped one first");
   const effort=panel.querySelector(".gpt").querySelectorAll("select")[1]; effort.value="medium"; effort.dispatchEvent(new Event("change",{bubbles:true}));
   await until(()=>seats()[1].textContent==="Astra 6.3 · medium","the blank page kept the old effort");
   const again=panel.querySelector(".gpt").querySelectorAll("select")[1]; again.value=""; again.dispatchEvent(new Event("change",{bubbles:true}));
   await until(()=>seats()[1].textContent==="Astra 6.3 · xhigh","default effort not shown again");
   $("model-done").click(); room.messages=kept; $("log").hidden=false; drawEmpty(); check($("empty").hidden,"blank page over the chat");
 }
 { // Real pointer clicks carry a count and coordinates. A quick choice is not a double tap.
   const was=asked, tap=(id,y)=>$(id).dispatchEvent(new MouseEvent("click",{bubbles:true,detail:1,clientX:32,clientY:y}));
   ask(PARTNER); tap("who",140); tap("seat-gpt",142);
   check($("who-strip") && asked===PARTNER,"a double tap picked the logo underneath");
   tap("seat-both",48); check(!$("who-strip") && asked==="both","a quick tap on both was lost");
   tap("who",140); tap("seat-"+PARTNER,92); check(asked===PARTNER,"a quick tap on the partner was lost");
   ask(was);
 }
 { // An @ calls the choices of the model button. The keys move through them, the words stay, and writing on closes them.
   const type=text=>{ input.value=text; input.dispatchEvent(new Event("input")); }, key=name=>{ const e=new KeyboardEvent("keydown",{key:name,bubbles:true,cancelable:true}); input.dispatchEvent(e); return e.defaultPrevented; };
   const strip=()=>$("who-strip"), marked=()=>strip()?.querySelector(".marked")?.dataset.seat, was=asked, count=room.messages.length;
   ask("gpt"); input.focus(); type("Look at this @");
   check(strip() && $("command-list").hidden && marked()===PARTNER && input.getAttribute("aria-activedescendant")==="seat-"+PARTNER && document.activeElement===input,"an @ did not call the choices "+marked());
   check(key("Enter") && asked===PARTNER && input.value==="Look at this " && !strip() && document.activeElement===input && !input.hasAttribute("aria-activedescendant"),"Enter did not choose "+[asked,input.value]);
   type("Look at this @"); check(marked()==="gpt" && key("ArrowDown") && marked()==="both" && key("ArrowUp") && marked()==="gpt" && key("ArrowUp") && marked()===PARTNER && key("ArrowUp") && marked()==="both" && key("Enter") && asked==="both" && input.value==="Look at this ","the arrows did not reach both "+[asked,input.value]);
   ask(PARTNER); type("Look @"); type("Look @ again"); check(!strip() && !input.hasAttribute("aria-activedescendant") && !key("ArrowDown"),"writing on did not close the choices");
   type("@"); check(strip() && marked()==="gpt" && key("Escape") && !strip() && !input.value && asked===PARTNER,"Escape left something behind");
   type("@"); type("@property"); check(!strip() && input.value==="@property" && $("send").dataset.agent===PARTNER,"a word with an @ was taken for a choice");
   type("me@"); check(!strip(),"an address called the choices");
   type("Now @"); $("seat-both").click(); check(asked==="both" && input.value==="Now ","a tap left the @ in the words "+input.value);
   check(room.messages.length===count,"Enter on a choice sent the message");
   activateCommand("plan"); type("@"); check(!strip(),"choices for a plan"); activateCommand("chat");
   type(""); ask(was); input.blur();
 }
 input.value=""; grow();
 const modelOptions=$("model-fields").querySelector("fieldset.gpt select").options;
 check(modelOptions[0].text==="Default (Astra 6.3)" && modelOptions[1].text==="Astra 6.3" &&
       modelOptions[2].text==="Sol 6.2" && modelOptions[2].value==="gpt-6.2-sol","GPT model labels or IDs");
 check(speakerName({who:"gpt",model:"gpt-6.2-sol",effort:"high"})==="Sol 6.2 · high" &&
       speakerName({who:"gpt",model:"gpt-6-luna"})==="Luna 6" &&
       modelLabel("gpt","GPT-6.1 Terra")==="Terra 6.1" &&
       modelLabel("gpt","GPT-6.3")==="GPT-6.3","GPT family and version format");
 const message=m=>receive({type:"message",message:m});
 const plan={id:"draft",who:"gpt",model:"g-test",effort:"medium",text:"Long\n\n"+"Line\n\n".repeat(90),stage:"draft",steps:["lookup"],secs:1,status:"ok",ts:1700000000};
 room.candidate={message:"draft",state:"reviewed"};
 message(plan);
 const draft=$("message-draft"), steps=draft.querySelector(".steps");
 const byline=node=>node.querySelector(".speaker")?.textContent;
 check(byline(draft)==="Astra 6.3 · medium" && steps.querySelector("summary").textContent==="1 step" && !draft.textContent.includes("1 s ·"),"draft byline and footer");
 const y=$("composer").getBoundingClientRect().bottom;
 const aligned=(a,b)=>Math.abs(a-b)<0.1;
 // Every place of a change at once.
 const every=(root,label)=>{ const scope=root.querySelector(".review-scope"); if(scope?.getAttribute("aria-pressed")==="false") scope.click(); click(root,scope ? label+" all" : label); };
 const click=(root,label)=>{
   const button=[...root.querySelectorAll("button")].find(b=>b.textContent===label && !b.closest("[hidden]"));
   check(button && !button.disabled,"unavailable "+label);
   button.click();
 };
 const fromMenu=(root,label)=>{
   const button=[...root.querySelectorAll(".more-button")].find(b=>b.checkVisibility());
   check(button,"no menu for "+label);
   button.click();
   click(root,label);
   check(root.querySelector(".popup").hidden,"menu stayed open after "+label);
 };
 // Sheets are measured at rest. Their movement has its own test.
 const still=new CSSStyleSheet(); still.replaceSync("dialog,dialog::backdrop{transition:none!important}"); document.adoptedStyleSheets.push(still);
 check(draft.matches(".card.plan-card") && draft.querySelector(".plan-text").hidden &&
       draft.querySelector(".excerpt").textContent==="Long" && draft.querySelector(".status").textContent==="Reviewed","initial plan disclosure");
 fromMenu(draft,"View plan"); steps.open=true;
 check(!draft.querySelector(".plan-text").hidden && draft.querySelector(".excerpt").hidden,"expand");
 click(draft,"Revise");
 check(document.activeElement===draft.querySelector(".feedback"),"feedback focus");
 click(draft,"Cancel");
 fromMenu(draft,"Hide plan");
 {
   const filled=[...draft.querySelectorAll(".decide > button")];
   check(filled.map(b=>b.textContent).join()==="Approve,Revise" && filled[0].matches(".primary") && !filled[1].matches(".primary"),"a plan offers one main and one second choice");
   const line=[...filled,draft.querySelector(".more-button")].map(b=>{ const r=b.getBoundingClientRect(); return [r.top,r.bottom]; });
   check(line.every(r=>Math.abs(r[0]+r[1]-line[0][0]-line[0][1])<2.5),"plan choices wrap "+line.join(" | "));
   const dots=draft.querySelector(".more-button"), menu=draft.querySelector(".popup");
   check(!narrow.matches || dots.offsetHeight>=44 && dots.offsetWidth>=44,"the plan menu is too small to tap");
   dots.click();
   const area=menu.getBoundingClientRect(), view=$("scroll").getBoundingClientRect();
   check(!menu.hidden && dots.getAttribute("aria-expanded")==="true" && area.left>=0 && area.right<=innerWidth && area.top>=view.top && area.bottom<=view.bottom,
     "plan menu is cut off "+[area.left,area.right,area.top,area.bottom,view.top,view.bottom]);
   document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true})); check(menu.hidden,"Escape keeps the menu");
   dots.click(); $("log").click(); check(menu.hidden,"a click elsewhere keeps the menu");
   draft.querySelector(".card-title").click(); check(!draft.querySelector(".plan-text").hidden,"the title does not open the plan");
   draft.querySelector(".card-title").click(); check(draft.querySelector(".plan-text").hidden,"the title does not close the plan");
 }
 stick=true;
 message({...plan,id:"long",stage:"answer",text:"Check `report.py`\n\n"+plan.text});
 const replyBody=$("message-long").querySelector(".body");
 check(byline($("message-long"))==="Astra 6.3 · medium","historical label used today's defaults");
 check(family(replyBody)===textFont,"assistant body font");
 const codeFont=family(replyBody.querySelector("code"));
 check(codeFont.includes("Anthropic Mono Web") && codeFont.includes("Roundtable Mono") && hasCJK(codeFont),"code font");
 $("message-long").querySelector(".steps").open=true;
 {
   const box=$("message-long").querySelector(".bubble"), fold=()=>box.querySelector(".fold"), full=box.offsetHeight;
   check(!box.classList.contains("folded") && full>innerHeight && fold().textContent==="Show less" &&
     fold().getBoundingClientRect().top>=box.querySelector(".body").getBoundingClientRect().bottom-1,"a long message should show in full and close at its end");
   fold().click();
   check(box.classList.contains("folded") && box.offsetHeight<innerHeight*.6 && fold().textContent==="Show more","message did not close");
   foldLong();
   check(box.classList.contains("folded") && box.querySelectorAll(".fold").length===1,"a closed message opened again on redraw");
   $("message-long").querySelector(".fold").click();
   check(!$("message-long").querySelector(".folded"),"expand message");
   $("message-long").querySelector(".steps").open=true;
   const short=messageNode({...plan,id:"half",stage:"answer",text:"Line\n\n".repeat(Math.floor(innerHeight*.7/36))});
   $("log").append(short); foldLong();
   check(short.offsetHeight>innerHeight*.55 && !short.querySelector(".fold"),"a message within one screen needs no control");
   short.remove();
 }
 receive({type:"busy",busy:"Working"});
 check(draft.querySelector(".approve").disabled,"busy restrictions");
 const shownButtons=()=>[...$("composer").querySelectorAll(".buttons button")].filter(b=>b.offsetWidth);
 const typeChat=text=>{ $("text").value=text; $("text").dispatchEvent(new Event("input")); };
 const chatButton=(node,label)=>{
   const found=shownButtons(), stop=label==="Interject" ? found.splice(1,1)[0] : null; // Stopping stays possible next to the arrow.
   const [seat,button,...rest]=found, box=button.getBoundingClientRect(), field=button.closest(".entry").getBoundingClientRect();
   if(stop){ const s=stop.getBoundingClientRect(), hit=x=>document.elementFromPoint(x,s.top+s.height/2);
     check(stop===$("stop") && aligned(s.top,box.top) && aligned(s.width,box.width) && aligned(box.left-s.right,12) && stop.contains(hit(s.right-2)) && stop.contains(hit(s.right+1)) && !stop.contains(hit(s.right+4)) && !button.contains(hit(box.left-4)) && button.contains(hit(box.left-1)),"stop next to the arrow "+[s.right,box.left]); }
   check(!rest.length && seat===$("who") && button===node && button.getAttribute("aria-label")===label && !button.innerText.trim() &&
     box.width===discSize && aligned(box.width,box.height) && box.right<=field.right && box.bottom<=field.bottom,
     "expected the model at the left and one round button for "+label);
 };
 chatButton($("stop"),"Stop");
 typeChat("One more point"); chatButton($("send"),"Interject");
 typeChat(""); chatButton($("stop"),"Stop");
 const agent={text:"",steps:[],stage:"answer",started:Date.now()/1000,model:"g-test",effort:"xhigh"};
 const wideText="path/to/a/file/".repeat(20);
 const inset=plain.matches ? 0 : narrow.matches ? 39 : handsOn ? 50 : 42; // A phone answer takes the full width.
 receive({type:"live",all:{gpt:agent,[PARTNER]:{...agent,text:wideText,steps:["Reading"]}}});
 const stream=liveNodes[PARTNER];
 check(aligned(stream.body.getBoundingClientRect().right,$("log").getBoundingClientRect().right-inset) &&
       aligned(stream.body.getBoundingClientRect().left,$("log").getBoundingClientRect().left+inset),"stream misaligned");
 { // The time and the current step stand below a running answer.
   const foot=stream.now.parentElement, time=stream.time.getBoundingClientRect(), step=stream.now.getBoundingClientRect();
   check(aligned(time.left,stream.body.getBoundingClientRect().left) && time.width && time.right<step.left && aligned(time.top,step.top) &&
     time.top>=stream.body.getBoundingClientRect().bottom-6 && !foot.querySelector(".face,button"),"closing row of a running answer");
 }
 if(plain.matches){
   const foot=stream.now.parentElement;
   check(!liveNodes.gpt.body.querySelector(".typing").offsetWidth,"dots on a phone");
   check((getComputedStyle(foot.closest(".msg").querySelector(":scope > .face")).animationName==="working")===!reduced,
     "the logo above should breathe while an answer runs");
 }
 check(byline($("log").querySelector('[data-live="gpt"]'))==="Astra 6.3 · xhigh","stream byline");
 receive({type:"live",agent:PARTNER,model:"new-model"});
 check(byline($("log").querySelector('[data-live="'+PARTNER+'"]'))==="new-model · xhigh","reported model change");
 receive({type:"live",agent:"gpt",delta:"Streaming"});
 await until(()=>liveNodes.gpt.body.textContent==="Streaming","delta");
 calmRing();
 for (const stage of ["independent","critique","summary"]) {
   receive({type:"live",all:{gpt:{...agent,stage,text:'Analysis\n```roundtable-decision\n{"question":"Unfinished'}}});
   check(liveNodes.gpt.body.textContent==="Analysis","live choice leaked during "+stage);
 }
 message({...plan,id:"new",stage:"answer",text:"Final"});
 receive({type:"live",all:{}});
 calmRing();
 receive({type:"busy",busy:null});
 check(draft===$("message-draft") && steps.open && !draft.querySelector(".approve").disabled,"history changed");
 check($("composer").getBoundingClientRect().bottom===y,"composer shifted "+
   [innerWidth,innerHeight,y,$("composer").getBoundingClientRect().bottom]);
 receive({type:"plan",plan:{id:"p",message:"draft",title:"Test",path:"plans/test.md"}});
 message({id:"approved",who:"user",plan:"p",ts:1700000001});
 check(!$("message-draft").querySelector(".approve") && $("plan-p").querySelector(".record:not([open])"),"approval");
 check($("plan-p").textContent.includes("View plan") && !$("plan-p").textContent.includes("Local Run"),"plan controls");
 const receipt=$("plan-p").querySelector("summary");
 check(receipt.offsetHeight>=44 && receipt.querySelector(".chevron").offsetWidth &&
       receipt.textContent.includes("Approved · v1"),"missing record affordance");
 receipt.querySelector(".record-info").click();
 check(receipt.parentElement.open,"record title cannot expand");
 message({id:"q",text:"",status:"ok",stage:"answer",who:PARTNER,ts:1700000000,
   question:{question:"Which option?",options:["A","B"],recommended:0}});
 const q=$("message-q");
 check(q.matches(".card.feedback-card") && !q.querySelector("input:checked") &&
       q.querySelector(".primary").disabled,"implicit consent");
 receive({type:"busy",busy:"Working"});
 receive({type:"busy",busy:null});
 check(q.querySelector(".primary").disabled,"unanswered choice enabled on idle");
 check(!q.querySelector(".primary").offsetWidth,"confirm shown before an answer");
 q.querySelectorAll("input")[0].click();
 q.querySelectorAll("input")[1].click();
 check(q.querySelectorAll(".choices .choice")[1].contains(q.querySelector(".primary")) && q.querySelector(".primary").offsetWidth &&
   q.querySelectorAll(".primary").length===1,"confirm not beside the selected answer");
 q.querySelectorAll("input")[1].click();
 check(!q.querySelector("input:checked") && !q.querySelector(".primary").offsetWidth,"second tap did not clear the choice");
 q.querySelector("textarea").value="own"; q.querySelector("textarea").dispatchEvent(new Event("input"));
 check(q.querySelector("textarea").parentNode.contains(q.querySelector(".primary")) &&
   q.querySelector(".primary").textContent==="Answer","own answer has no button");
 q.querySelectorAll("input")[1].click();
 q.querySelector("textarea").value="details";
 q.querySelector("textarea").dispatchEvent(new Event("input"));
 drawLog();
 check($("message-q").querySelector("input:checked") && $("message-q").querySelector("textarea").value==="details","lost selection");
 click($("message-q"),"Confirm");
 message({who:"user",id:"answer",text:"B",ts:1700000001,decision:true,reply_to:"q",selection:1});
 check($("message-q").matches(".record:not([open])") && !$("message-answer"),"duplicate decision");
 $("message-q").querySelector(".chevron").click();
 drawLog();
 check($("message-long").querySelector(".steps").open,"steps after reconnect");
 check($("message-q").matches(".record.feedback-card[open]") && $("plan-p").querySelector(".record[open]") &&
       document.querySelectorAll("#plan-p").length===1,"restored records");
 $("message-q").querySelector("summary").click();
 check(!$("message-q").open,"record cannot collapse");
 const legacy={...plan,id:"old",stage:"answer",text:"Old approved plan"};
 message(legacy);
 const oldTitle="VeryLongPlanTitle".repeat(12);
 receive({type:"plan",plan:{id:"old-plan",message:legacy.id,title:oldTitle,path:"plans/old.md"}});
 message({id:"old-approval",who:"user",plan:"old-plan",ts:1700000002});
 drawLog();
 check($("plan-old-plan")?.textContent.includes("View plan"),"legacy approval lost");
 check(!document.querySelector(".folded") && document.documentElement.scrollHeight<=innerHeight+1,"fold and scroll");
 stick=true;
 message({...plan,id:"summary",stage:"summary",text:"## Consensus\n"+"Keep the figure. ".repeat(900)+"\n\n## Disagreements\nNone.\n\n## Open questions\n- Scale bar\n\n## Next steps\nCheck the original."});
 const sections=$("message-summary").querySelectorAll(".summary-section");
 check(sections.length===4 && sections[2].querySelector("li").textContent==="Scale bar" &&
       $("message-summary").matches(".summary-card.optional"),"structured summary lost content");
 if($("message-summary").querySelector(".bubble").offsetHeight>innerHeight){ // It shows in full and can be closed.
 check(!$("message-summary").querySelector(".folded"),"summary closed by itself");
 click($("message-summary"),"Show less");
 const folded=$("message-summary").querySelector(".folded .summary-rows");
 // Stacked headings occupy a separate row. Only the body is clamped.
 const preview=sections[0].querySelector(".section-copy");
 check(folded && preview.offsetHeight<55 && preview.scrollHeight>preview.clientHeight && sections[3].getBoundingClientRect().bottom<=folded.getBoundingClientRect().bottom+1,"fold hid disagreements or next steps");
 foldLong($("message-summary"));
 check($("message-summary").querySelectorAll(".acts .fold").length===1,"duplicate summary controls on resize");
 click($("message-summary"),"Show full summary");
 check(preview.offsetHeight>100,"summary not expanded");
 click($("message-summary"),"Show less");
 }
 message({...plan,id:"compact",stage:"summary",text:"## Keep\nA\n## Gaps\nB\n## Check\nC\n## Next\nD"});
 check($("message-compact").querySelectorAll(".summary-rows:not(.stacked) .summary-section").length===4,"compact headings stacked");
 message({...plan,id:"free",stage:"summary",text:"## Outstanding questions\n\nNo agreement yet."});
 check($("message-free").querySelector("h3").textContent==="Outstanding questions" &&
       $("message-free").querySelector(".body p").textContent==="No agreement yet.","long summary headings");
 message({...plan,id:"en",stage:"summary",text:"## Consensus\nA\n## Disagreement\nB\n## Evidence to check\nC\n## Next step\nD"});
 check($("message-en").querySelector(".stacked .section-copy").textContent==="A","long headings not stacked");
 const oldRow=$("plan-old-plan").querySelector("summary");
 const caption=oldRow.querySelector("strong");
 check(oldRow.querySelector(".chevron").getBoundingClientRect().right<=oldRow.getBoundingClientRect().right &&
       caption.clientHeight<=2*parseFloat(getComputedStyle(caption).lineHeight)+1,"long record title displaced disclosure");
 // One set of icons in two sizes, and room for a finger around the small controls.
 check([...document.querySelectorAll(".icon use")].every(n=>document.querySelector(n.getAttribute("href"))?.matches("symbol")),"icon without a drawing");
 check([...document.querySelectorAll(".icon")].filter(n=>n.getClientRects().length).every(n=>
   (tablet ? [21,28] : [18,24]).includes(n.getBoundingClientRect().width)),"icon squeezed or enlarged");
 const reach=node=>{ // The height that takes a tap at the middle of a control.
   const box=node.getBoundingClientRect(), x=box.left+box.width/2, y=box.top+box.height/2;
   const hit=dy=>node.contains(document.elementFromPoint(x,y+dy));
   let up=0,down=0; while(up<30&&hit(-up-1))up++; while(down<30&&hit(down+1))down++;
   return up+down+1;
 };
 if(narrow.matches){
   check(getComputedStyle($("message-free").querySelector(".body p")).fontSize===(tablet ? "17px" : "16px"),"chat text smaller than the manuscript");
   check(reach($("title"))>=43,"chat title too small to tap: "+reach($("title")));
   const reply=[...$("log").querySelectorAll(".msg .reply, .card > header .reply")].find(n=>n.checkVisibility());
   reply.scrollIntoView({block:"center"});
   check(reach(reply)>=43,"reply arrow too small to tap: "+reach(reply));
   $("text").focus();
   check(getComputedStyle(document.querySelector(".entry")).boxShadow==="none","focus ring on a phone");
   $("text").blur();
 }
 oldRow.click();
 check(caption.clientHeight>46 && caption.scrollHeight<=caption.clientHeight+1 && caption.textContent===oldTitle,"history title still clipped");
 message({...plan,id:"chat",stage:"answer",text:"## Consensus\nStill discussing."});
 message({id:"notice",who:"system",text:"Stopped"});
 check($("message-chat").matches(".msg") && $("message-notice").matches(".note"),"ordinary messages became cards");
 message({id:"long-report",who:"user",report_for:"p",text:plan.text,ts:1700000003,imported:true});
 const report=$("message-long-report");
 check(report.matches(".card.report-card:not(.decision)") && !report.querySelector(".folded") && report.querySelector(".body").childElementCount===91,"long report not in full");
 click(report,"Show less");
 check(report.querySelector(".folded"),"report did not close");
 click(report,"Show full report");
 check(!report.querySelector(".folded"),"report did not open again");
 click(report,"Show less");
 // Measure the conversation column, independent of sidebars and scrollbar widths.
 const column=$("log").getBoundingClientRect();
 for(const who of ["user","gpt",PARTNER]){
   const mine=who==="user";
   const row=messageNode({id:"edges-"+who,who,text:wideText,ts:plan.ts,stage:"answer",status:"ok"});
   $("log").append(row);
   const avatar=row.querySelector(".face").getBoundingClientRect();
   const bubble=row.querySelector(".bubble"), full=bubble.getBoundingClientRect(), foot=row.querySelector(".foot");
   // Below an answer stand copy, reply and the time. The user's own words have none of them.
   if(mine) check(!foot.offsetHeight && !row.querySelector(".reply,.copy,.chat-time"),"buttons at the user's own words");
   else{
     const parts=[...foot.children], at=parts.map(n=>n.getBoundingClientRect()), glyph=parts[0].querySelector("svg").getBoundingClientRect();
     check(parts.map(n=>n.className).join()==="copy,reply,chat-time" && at.every((b,i)=>b.width && b.top>=full.bottom-6 && aligned(b.top,at[0].top) && (!i || b.left>=at[i-1].right-0.1)) &&
       aligned(glyph.left,full.left) && !row.querySelector(".meta .reply,.meta .chat-time") && foot.scrollWidth<=foot.clientWidth+1,"closing row "+who+" "+JSON.stringify(at));
   }
   if(plain.matches){
     // On a phone or a tablet the user keeps a bubble. An answer starts with its logo and model at the left.
     if(mine) check(!avatar.width && !row.querySelector(".meta").offsetWidth && aligned(full.right,column.right) &&
       full.width<=column.width*.86+1 && full.width>column.width*.8,"user bubble on a phone");
     else{
       const name=row.querySelector(".speaker").getBoundingClientRect();
       check(aligned(full.left,column.left) && aligned(full.right,column.right) && getComputedStyle(bubble).padding==="0px" &&
         getComputedStyle(bubble).backgroundColor==="rgba(0, 0, 0, 0)","answer width on a phone "+who);
       check(aligned(avatar.left,column.left) && avatar.width===(tablet ? 24 : 20) && name.left>avatar.right && name.left-avatar.right<10 && name.bottom<=full.top &&
         Math.abs(avatar.top+avatar.height/2-name.top-name.height/2)<2 && ["::before","::after"].every(end=>getComputedStyle(row,end).content==="none"),"logo and model on a phone "+who);
       check(!foot.querySelector(".face") && !foot.textContent.includes(row.querySelector(".speaker").textContent),"a logo in the closing row "+who);
       row.scrollIntoView({block:"center"});
       const at=row.querySelector(".speaker").getBoundingClientRect();
       check(document.elementFromPoint((at.left+at.right)/2,at.top+at.height/2)?.closest("button.face"),"the model name does not open its settings");
     }
     row.remove();
     continue;
   }
   check(mine ? aligned(avatar.right,column.right) : aligned(avatar.left,column.left),"avatar edge "+who);
   check(aligned(full.left,column.left+inset) && aligned(full.right,column.right-inset),"bubble edges "+who);
   const padding=narrow.matches ? "15px" : handsOn ? "20px" : "16px";
   if(!handsOn && !narrow.matches) check(getComputedStyle(document.querySelector(".msg .body")).fontSize==="14px","chat text on a computer");
   check(getComputedStyle(bubble).paddingInlineStart===padding && getComputedStyle(bubble).paddingInlineEnd===padding,"padding "+who);
   bubble.querySelector(".body").textContent="Hi";
   const short=bubble.getBoundingClientRect();
   const edge=mine ? "right" : "left";
   check(short.width<full.width/2 && aligned(short[edge],full[edge]),"short message "+who);
   row.remove();
 }
 // A debate round pairs both speakers, whichever finishes first.
 {
   const turn=(id,who,stage,group,label)=>({id,who,stage,group,label,status:"ok",ts:plan.ts,text:wideText});
   const pairs=[turn("r1","gpt","independent","g1"),turn("r2",PARTNER,"independent","g1"),
     turn("r3",PARTNER,"critique","g2","Critique, round 1"),turn("r4","gpt","critique","g2","Critique, round 1"),
     turn("r5","gpt","critique","g3","Critique, round 2")];
   const earlierRounds=$("log").querySelectorAll(".round").length;
   pairs.forEach(message);
   const checkRounds=()=>{
     const rounds=[...$("log").querySelectorAll(".round")].slice(-3);
     check(rounds.map(n=>n.firstChild.textContent).join("|")==="Independent views|Critique|Critique, round 2","round titles "+rounds.map(n=>n.firstChild.textContent).join("|"));
     check(!$("log").querySelector(".round .meta")?.textContent.includes("Critique"),"round repeated in the byline");
     for(const round of rounds.slice(0,2)){
       const [a,b]=[PARTNER,"gpt"].map(who=>{
         const node=round.querySelector(":scope > .msg."+who), box=n=>n.getBoundingClientRect();
         return {face:box(node.querySelector(".face")),bubble:box(node.querySelector(".bubble")),meta:box(node.querySelector(".meta"))};
       });
       if(innerWidth<=600) check(aligned(a.bubble.left,b.bubble.left) && aligned(a.bubble.width,column.width) && (a.meta.top>=b.bubble.bottom || b.meta.top>=a.bubble.bottom),"phone round not stacked");
       else if(plain.matches) check(aligned(a.face.top,b.face.top) && aligned(a.bubble.top,b.bubble.top) && a.face.bottom<=a.bubble.top && b.face.bottom<=b.bubble.top &&
         aligned(a.bubble.left,column.left) && aligned(b.bubble.right,column.right) && a.bubble.right<b.bubble.left && aligned(a.bubble.width,b.bubble.width) &&
         [a,b].every(n=>aligned(n.face.left,n.bubble.left) && n.meta.left>n.face.right && n.meta.left-n.face.right<10),"tablet round not side by side");
       else check(aligned(a.face.top,b.face.top) && aligned(a.face.left,column.left) && aligned(b.face.right,column.right) &&
         a.face.right<a.bubble.left && a.bubble.right<b.bubble.left && b.bubble.right<b.face.left &&
         aligned(a.bubble.width,b.bubble.width) && a.bubble.width>=250 && aligned(b.meta.right,b.bubble.right),"round not facing each other");
     }
   };
   checkRounds(); drawLog(); checkRounds();
   receive({type:"live",all:{[PARTNER]:{...agent,group:"g3",stage:"critique",label:"Critique, round 2"}}});
   const last=[...$("log").querySelectorAll(".round")].at(-1);
   check(last.querySelectorAll(".msg").length===2 && last.querySelector("[data-live]"),"late speaker outside its round");
   receive({type:"message",message:{id:"aside",who:"user",aside:true,text:"One more point",ts:plan.ts}});
   check($("log").lastElementChild.id==="message-aside","interjection order");
   message(turn("r6",PARTNER,"critique","g3","Critique, round 2"));
   check(!last.querySelector("[data-live]") && last.querySelectorAll(".msg").length===2,"finished reply overlaps its live card");
   receive({type:"live",all:{}});
   const review={gpt:{...agent,group:"g4",stage:"critique",label:"Critique, round 1"}};
   receive({type:"live",all:review});
   check($("log").lastElementChild.dataset.live==="gpt" && $("log").querySelectorAll(".round").length===earlierRounds+3,"plan review shown as a debate");
   receive({type:"live",all:{}});
   room.messages=room.messages.filter(m=>!/^(r[1-6]|aside)$/.test(m.id)); drawLog();
 }
 for(const item of $("log").querySelectorAll(".card, .record, .note")){
   const box=item.getBoundingClientRect();
   check(aligned(box.left+box.right,column.left+column.right),"off center "+item.className);
   check(aligned(box.width,column.width),"wrong width "+item.className);
 }
 for(const item of document.querySelectorAll("#title, #text, #send, .threads b, .body, .meta, .record-info strong, .note, .acts button"))
   check(family(item)===textFont,"inconsistent font on "+(item.id||item.className||item.tagName));
 for(const item of $("log").querySelectorAll(".card, .record, .record > summary"))
   check(item.scrollWidth<=item.clientWidth+1 && item.getBoundingClientRect().right<=innerWidth+1,"card overflow "+item.className);
 await tick();
 const times={};
 const msg=i=>({id:String(i),who:"gpt",status:"ok",stage:"answer",ts:1700000000+i,
   text:"**Status update**\n\n"+"Checking the data. ".repeat(26)+"\n\n- item one\n- item two\n- item three"});
 for(const n of [50,74,200,300]){
   room.messages=Array.from({length:n},(_,i)=>msg(i));
   $("log").replaceChildren(); // As for another chat.
   drawLog();
   const first=$("log").firstChild, had=$("log").childElementCount;
   check(had>=8 && had<=30 && had+undrawn.length===n && $("log").lastChild.id==="message-"+(n-1),"the page holds the recent messages only "+[had,undrawn.length]);
   const results=[];
   stick=true;
   follow();
   for(let i=0;i<5;i++){
     await new Promise(r=>setTimeout(r,50));
     const before=performance.now();
     receive({type:"message",message:msg(n+i)});
     void $("log").offsetHeight;
     results.push(Math.round(performance.now()-before));
   }

   times[n]=results;
   check(first===$("log").firstChild,"full redraw");
   check($("log").childElementCount===had+5,"duplicate / lost messages");
   // Scrolling up brings the earlier ones in, and the message being read stays where it is.
   if(n===74){
     const box=$("scroll"); await tick(); box.scrollTop=box.clientHeight; const at=()=>Math.round(first.getBoundingClientRect().top), was=at(); await tick(); await tick();
     check($("log").childElementCount>had+5 && first.previousElementSibling && Math.abs(at()-was)<2 && !stick,"earlier messages moved the text "+[was,at(),$("log").childElementCount]);
     jumpToSource("0"); check($("message-0").classList.contains("referenced") && Math.abs($("message-0").getBoundingClientRect().top-box.getBoundingClientRect().top)<60 && !undrawn.length,"cannot go back to an early message");
     check([...$("log").children].map(x=>x.id).join()===Array.from({length:n+5},(_,i)=>"message-"+i).join(),"order of the whole chat");
     drawLog(); check($("log").childElementCount===n+5,"a reconnect dropped what was on the page"); stick=true; follow();
   }
 }
 const dot=()=>$("projects").querySelector(".pending-dot");
 const atBottom=()=>$("scroll").scrollHeight-$("scroll").scrollTop-$("scroll").clientHeight<3;
 check(dot(),"missing sidebar marker");
 const todo=kind=>$("waiting").querySelector(".todo."+kind);
 if(narrow.matches) showSide(true);
 await refresh();
 check(!$("waiting").hidden && todo("question") && todo("plan") && !todo("changes") &&
   todo("question").textContent.includes(room.title),"waiting list");
 for(const row of $("waiting").querySelectorAll(".todo"))
   check(row.offsetHeight===(narrow.matches || handsOn ? row.offsetHeight : 34) && row.offsetHeight>=(narrow.matches || handsOn ? 44 : 34) && row.scrollWidth<=row.clientWidth+1 && row.getBoundingClientRect().right<=$("side").getBoundingClientRect().right,"waiting row layout");
 todo("question").click(); await tick();
 {
   const box=$("log").querySelector(".choices").getBoundingClientRect(), pane=$("scroll").getBoundingClientRect();
   check(box.top>=pane.top && box.bottom<=pane.bottom && (!narrow.matches || $("menu").ariaExpanded==="false"),"waiting row did not open its question");
 }
 dot().nextElementSibling.click(); await wait(ids[0]); await tick();
 check(atBottom(),"chat name jumped to an old review");
 dot().click(); await tick();
 check(!atBottom(),"dot did not navigate to the pending decision");
 dot().nextElementSibling.click(); await tick();
 check(atBottom(),"chat name did not return to latest messages");
 const responses=[];
 const peer=new EventSource("/api/threads/"+ids[0]+"/events");
 peer.onmessage=e=>responses.push(JSON.parse(e.data));
 await until(()=>responses[0]?.type==="snapshot","peer not connected");
 dot().click();
 let question=$("log").querySelector(".choices").closest(".decision");
 question.querySelector("input").click();
 click(question,"Later");
 await until(()=>$("log").querySelector(".resume") && responses.some(e=>e.type==="deferred" && e.deferred.length===1),"defer not synced");
 openThread(ids[0]);await wait(ids[0]);
 check($("log").querySelector(".resume") && !$("log").querySelector(".choices"),"defer not persistent");
 click($("log"),"Resume");
 await until(()=>$("log").querySelector(".choices") && responses.some(e=>e.type==="deferred" && !e.deferred.length),"resume not synced");
 question=$("log").querySelector(".choices").closest(".decision");
 check(question.querySelector("input:checked"),"selection lost when deferred");
 click(question,"Confirm");
 await until(()=>!room.busy && $("log").textContent.includes("Choice received") &&
   responses.some(e=>e.message?.selection===0),"reply did not reach both clients");
 const proposal=$("log").querySelector(".decision.plan-card");
 check(!proposal.querySelector(".approve") && proposal.textContent.includes("Revision needed"),"old approval after new input");
 click(proposal,"Revise");
 proposal.querySelector("textarea").value="Shorter";
 click(proposal,"Send feedback");
 await until(()=>!room.busy && $("log").textContent.includes("Updated plan"),"revision");
 check($("log").querySelector(".record.plan-card:not([open])")?.textContent.includes("Earlier draft"),"old draft not in history");
 click($("log"),"Approve");
 await until(()=>$("log").querySelector(".plan") && responses.some(e=>e.type==="plan"),"approval not synced");
 await until(()=>!dot(),"marker persists after approval");
 check($("waiting").hidden,"waiting list kept a finished decision");
 check(!$("message-original-review").querySelector("button") && $("message-original-review").textContent.includes("test.py"),"earlier work not read-only");
 const copied=[];
 Object.defineProperty(navigator,"clipboard",{value:{writeText:async text=>copied.push(text)}});
 {
   const row=messageNode({id:"to-copy",who:"gpt",text:"A **bold** `word`",ts:plan.ts,stage:"answer",status:"ok"}); $("log").append(row);
   const copy=row.querySelector(".foot .copy"), sign=()=>copy.querySelector("use").getAttribute("href");
   check(sign()==="#i-copy","copy sign"); copy.click(); await tick();
   check(copied.pop()==="A **bold** `word`" && !copied.length && sign()==="#i-check" && copy.title==="Copied","an answer was not copied "+[sign(),copy.title]);
   await until(()=>sign()==="#i-copy" && copy.title==="Copy","the copy sign did not return");
   const works=navigator.clipboard.writeText; navigator.clipboard.writeText=async()=>{throw Error("denied")};
   copy.click(); await tick(); await tick();
   check(!$("toast").hidden && $("toast").textContent.includes("copying") && sign()==="#i-copy","a refused copy stays silent");
   navigator.clipboard.writeText=works; $("toast").hidden=true; row.remove();
 }
 const modal=$("journal");
 const ready=()=>modal.open && $("journal-actions").textContent.includes("Copy instructions");
 for(const [old,hint] of [["/delegate","top right"],["/model","logo or name"],["/run tests","retired"]]){
   const before=room.messages.length; input.value=old; await submit(); await tick();
   check($("send-error").textContent.includes(hint) && input.value===old && room.messages.length===before,"earlier command "+old);
 }
 input.value=""; input.dispatchEvent(new Event("input")); $("send-error").textContent="";
 $("plans").click();
 await until(ready,"copy preview unavailable");
 check(family($("journal-body").querySelector(".body"))===textFont,"plan preview font");
 check($("journal-body").textContent.includes("Updated plan"),"wrong handoff version");
 const fits=()=>modal.scrollWidth<=modal.clientWidth+1&&modal.getBoundingClientRect().bottom<=innerHeight+1&&
   $("journal-body").scrollWidth<=$("journal-body").clientWidth+1&&[...$("journal-actions").children].every(b=>b.offsetHeight>=44);
 check(fits(),"modal overflow "+[modal.scrollWidth,modal.clientWidth,modal.getBoundingClientRect().top,modal.getBoundingClientRect().bottom,innerHeight,$("journal-body").scrollWidth,$("journal-body").clientWidth,[...$("journal-actions").children].map(b=>b.offsetHeight)]);
 $("journal-tools").querySelector("summary").click();
 check(fits(),"expanded preview overflow");
 const wide=[...$("journal-actions").children].map(b=>b.offsetWidth), full=[...modal.querySelectorAll("button")].find(b=>b.textContent==="Copy full plan");
 click(modal,"Copy instructions");await tick();
 full.click();await tick();
 check([...$("journal-actions").children].every((b,i)=>b.textContent==="Copied" && b.querySelector("use").getAttribute("href")==="#i-check" && Math.abs(b.offsetWidth-wide[i])<2) && fits(),"the buttons do not say that they copied");
 check(copied[0]===modal.querySelector("#journal-tools p").textContent&&copied[0].includes("/plans/")&&
   copied.every(c=>c.includes("/reports/rt-")) && copied[1].includes("# Updated plan")&&!copied.join("").includes("Later message"),"copied transcript or wrong instructions");
 navigator.clipboard.writeText=()=>{throw Error("denied")};
 full.click();await tick();
 check(!fallback.hidden&&fallback.value===copied[1]&&fallback.selectionEnd===copied[1].length&&fits(),"manual fallback");
 click(modal,"Add report");
 pages.querySelector("textarea").value="Report A";
 click(modal,"Save report");
 await until(()=>!modal.open&&responses.some(e=>e.message?.report_for)&&$("log").textContent.includes("Report A"),"report not synced");
 const manual=$("log").querySelector(".report-card.card");
 check(manual.querySelector("header").textContent.includes("Report · v1") && manual.querySelector(".body").offsetHeight>0,"manual report hidden");
 check($("plans").offsetWidth && $("plan-count").hidden && Math.abs(centerY($("title"))-centerY($("plans")))<1,"plan button");
 $("plans").click();
 await until(ready,"journal not accessible");
 check(pages.textContent.includes("Report A"),"missing earlier report");
 $("journal-close").click();
 click(manual,"Update plan");
 check(modal.open && pages.querySelector(".reference")?.textContent.includes("Report A"),"update dropped report");
 pages.querySelector("textarea").value="A smaller validation set";
 click(modal,"Draft update");
 await until(()=>!modal.open&&!room.busy&&$("log").querySelector(".approve"),"new version");
 check(room.messages.some(m=>m.base_plan && m.quote && "message-"+m.quote===manual.id),"report source not attached");
 click($("log"),"Approve");
 await until(()=>Object.values(room.plans).some(p=>p.version===2),"v2 not saved");
 check(!$(manual.id).textContent.includes("Update plan") && $(manual.id).textContent.includes("Earlier version"),
       "old report can still update plan");
 $("plans").click();
 check(!pages.querySelector(".plan-item"),"two current versions");
 await until(ready,"v2");
 check(!pages.textContent.includes("Report A")&&pages.textContent.includes("A smaller"),"wrong report/lineage");
 await api("/api/test-write",{});
 await until(()=>responses.some(e=>e.message?.imported)&&$("log").textContent.includes("Checked in project."),"project report not synced");
 check(!pages.textContent.includes("Checked in project.") && !dot(),"wrong version or pending indicator");
 click(modal,"v1");
 check(!ready()&&pages.textContent.includes("Report A")&&pages.textContent.includes("Checked in project."),"superseded actions");
 click(modal,"v2");await until(ready,"newer link");
 $("journal-close").click();
 peer.close();
 openThread(ids[0]); await wait(ids[0]); while(drawEarlier()); // The whole chat, also on a low screen.
 check($("log").querySelectorAll(".plan").length===2 && !$("log").querySelector(".decision"),"resolved cards reappeared");
 const cards=$("log").querySelectorAll(".card.report-card");
 check(cards.length===2 && cards[1].querySelector("header").textContent.includes("Project report · v1") &&
       cards[1].textContent.includes("Checked in project.") && $("log").querySelector(".history-card summary").textContent.includes("Earlier local work") &&
       $("log").querySelector(".plan .history-card summary").textContent.includes("Superseded · v1"),"report or history version");
 click(cards[1],"View plan");
 check(modal.open && $("journal-title").textContent.includes("Superseded · v1") && pages.textContent.includes("Report A"),"report linked to wrong version");
 $("journal-close").click();
 cards[1].querySelector(".reply").click();
 check(!$("reply-preview").hidden && $("reply-preview").textContent.includes("Report · v1"),"report quote");
 $("reply-preview").querySelector(".unquote").click();
 check($("reply-preview").hidden && !quotes.has(room.id),"clear reply");
 if(!narrow.matches){
   toggle.click(); await checkSide(false);
   const project=room.project;
   for(let i=0;i<5;i++)await api("/api/threads",{project});
   const created=await api("/api/threads",{project});
   await refresh();
   const latest=()=>$("recents").querySelector(".shortcut");
   check($("recents").childElementCount===6 && latest().dataset.chat===created.id && latest().textContent,"new chat absent");
   latest().click(); await wait(created.id);
   await api("/api/threads/"+created.id+"/rename",{title:"方法章节"});
   await until(()=>latest().textContent==="方法","shortcut did not follow rename");
   $("find-chat").click();
   check($("chat-results").childElementCount===8,"older chats missing from search");
   $("search-close").click();
 }
 openThread(ids[1]); await wait(ids[1]);
 const earlier=$("message-opening");
 check(byline(earlier)===NAMES[PARTNER],"legacy message should not borrow a model");
 check(earlier.querySelector(".bubble").textContent==="Original analysis" &&
       earlier.querySelector("details:not([open])")?.textContent.includes("PNG") &&
       !earlier.querySelector("input,button:not(.reply,.copy,.face)"),"old debate still requires a choice");
 input.value="/debate Compare formats"; await submit();
 const summary=()=>$("log").querySelector(".decision.optional");
 await until(()=>!room.busy && summary()?.textContent.includes("Which format?"),"debate did not finish");
 check(!dot() && !$("log").querySelector(".choices,.decision:not(.optional)") &&
       room.messages.filter(m=>m.text==="Position").length===2 &&
       !$("log").textContent.includes("roundtable-decision"),"interrupted debate");
 openThread(ids[1]); await wait(ids[1]);
 check(!dot() && !$("log").querySelector(".choices") && currentMode==="ask","choice on reconnect");
 const partnerLabel=PARTNER==="claude" ? "Opus 5.6 · high" : "gemini-3.5-flash-lite";
 check(byline(summary())==="Astra 6.3 · xhigh" &&
       [...$("log").querySelectorAll(".msg."+PARTNER)].some(m=>byline(m)===partnerLabel),"debate speaker after reconnect");
 await refresh();
 check($("projects").textContent.includes("Astra 6.3 · xhigh: Use vectors."),"sidebar byline");
 for (const meta of $("log").querySelectorAll(".meta, .decision header"))
   check(meta.scrollWidth<=meta.clientWidth+1 && meta.getBoundingClientRect().right<=innerWidth+1,
     "speaker overflow "+meta.innerText+" "+meta.scrollWidth+"/"+meta.clientWidth);
 const firstSummary=room.summary_card.message;
 summary().querySelector(".reply").click();
 const preview=$("reply-preview");
 check(preview.textContent.includes("Use vectors.") && !preview.hidden && document.activeElement===input,"reply focus or preview");
 input.value="Add a version for the web.";
 openThread(ids[0]); await wait(ids[0]);
 check(preview.hidden && !input.value,"reply crossed rooms");
 openThread(ids[1]); await wait(ids[1]);
 check(!preview.hidden && input.value.includes("web."),"reply draft lost");
 check(asked==="gpt" && $("who").classList.contains("gpt"),"a new chat should ask GPT");
 ask("both"); await submit(); ask("gpt");
 await until(()=>!room.busy && summary()?.textContent.includes("Update summary"),"stale summary not flagged");
 check(preview.hidden && !summary().textContent.includes("Draft plan") && !dot(),"reply sent with wrong state");
 const quoted=$("log").querySelector(".me .quote");
 check(quoted && quoted.textContent.includes("Use vectors.") && quoted.scrollWidth<=quoted.clientWidth+1,"missing quote or overflow");
 check(family(quoted)===textFont && family(quoted.closest(".me").querySelector(".body"))===textFont,"quote or user font");
 click(summary(),"Update summary");
 await until(()=>!room.busy && summary()?.textContent.includes("Draft plan") && room.summary_card?.message!==firstSummary,"summary update");
 const prior=$("message-"+firstSummary);
 check(prior.matches(".record.summary-card:not([open])") && !prior.textContent.includes("Draft plan"),"old summary actionable");
 quoted.click();
 check(prior.open && prior.classList.contains("referenced"),"jump to folded source");
 click(summary(),"Draft plan");
 await until(()=>!room.busy && $("log").querySelector(".approve"),"could not draft after debate");
 check($("log").querySelector(".record.summary-card:not([open])")?.textContent.includes("Use vectors."),"used summary not retained");
 check($("log").querySelector(".decision .reference summary")?.textContent==="Review · Astra 6.3 · xhigh","review speaker");
 const active=()=>$("log").querySelector(".card.plan-card");
 active().querySelector(".reply").click();
 ask("gpt"); input.value="Keep the captions, drop the appendix."; await submit();
 const feedback=()=>$("log").querySelector(".card.feedback-card");
 await until(()=>!room.busy && feedback() && active()?.textContent.includes("Use discussion"),"reply to draft");
 check(!active().querySelector(".approve"),"stale plan can be approved");
 const own=feedback().querySelector(".feedback");
 own.value="Neither, use PDF."; own.dispatchEvent(new Event("input"));
 click(feedback(),"Answer");
 await until(()=>!room.busy && $("log").querySelector(".record.feedback-card")?.textContent.includes("Neither") && feedback(),"custom answer");
 click(feedback(),"Close"); click(feedback(),"Cancel");
 check(feedback().textContent.includes("Later"),"cancel dismissal");
 click(feedback(),"Close"); click(feedback(),"Close item");
 await until(()=>!feedback(),"close question");
 click(active(),"Use discussion");
 await until(()=>!room.busy && active()?.textContent.includes("Revised plan") && active().querySelector(".approve"),"revise from discussion");
 fromMenu(active(),"Withdraw draft");
 await until(()=>!active() && !dot(),"withdraw draft");
 openThread(ids[1]); await wait(ids[1]);
 check(!$("log").querySelector(".decision") && $("log").textContent.includes("Draft withdrawn") &&
       $("log").textContent.includes("Feedback closed") && $("log").querySelector(".me .quote"),"closed items after reload");
 for(const item of $("log").querySelectorAll(".msg, .card, .record, .quote, .meta, .record > summary"))
   check(item.scrollWidth<=item.clientWidth+1 && item.getBoundingClientRect().right<=innerWidth+1,"reply overflow "+item.className);
 input.value="/revise"; await submit();
 await until(()=>book.active() && $("book-pages").children.length===2,"continuous book missing");
 function checkInlineEdits(container){
   const line=el("p",{},changes("Start "+"original ".repeat(28)+"end.","Start "+"revised ".repeat(28)+"end."));
   container.append(line);
   for(const tag of ["del","ins"]){
     const mark=line.querySelector(tag);
     check(mark?.textContent.length>72 && getComputedStyle(mark).display==="inline" &&
       mark.getClientRects().length>1,"long "+tag+" must wrap inline in "+container.id);
   }
   line.remove();
 }
 // First read is a command. It becomes a capsule above the message box, and typed words go along as a wish.
 const callFirstRead=async who=>{
   const frame=input.closest(".entry"), typed=input.value, chip=$("first-read"), before=frame.offsetHeight;
   input.value="/r"; input.dispatchEvent(new Event("input"));
   check([...$("command-list").querySelectorAll("code")].map(n=>n.textContent).join()==="/read","first read is not the only command with r");
   $("command-list").lastElementChild.click(); input.value=typed; grow();
   firstReadFits(who);
   check(chip.textContent.trim().replace(/\s+/g," ")==="First read" && (typed || Math.abs(frame.offsetHeight-before)<=1),"first read capsule "+[chip.textContent,before,frame.offsetHeight]);
 };
 const firstReadFits=who=>{
   const area=$("first-read").getBoundingClientRect(), box=input.closest(".entry").getBoundingClientRect(), cross=$("first-drop").getBoundingClientRect(), name=$("first-note").getBoundingClientRect();
   check(area.width>90 && area.height===36 && Math.abs(area.left-box.left)<=1 && area.right<=box.right+1 && area.bottom+4<=box.top && area.top>=0 &&
     $("first-read").classList.contains(who) && input.offsetWidth && input.placeholder==="What to look for (optional)" && input.scrollWidth<=input.clientWidth+1 && $("send").offsetWidth && name.width>=40 && name.height>=44 && name.right<=cross.left+1 &&
     cross.width>=40 && cross.height>=44 && $("first-drop").contains(document.elementFromPoint(cross.left+cross.width/2,cross.top+cross.height/2)),
     "first read capsule misplaced "+JSON.stringify([document.elementFromPoint(cross.left+cross.width/2,cross.top+cross.height/2)?.outerHTML.slice(0,160),$("first-read").className,area,box,cross,name,input.offsetWidth,input.placeholder]));
 };
 navigator.clipboard.writeText=async text=>copied.push(text);
 const doc=$("book"), paragraphs=[...doc.querySelectorAll(".book-para")];
 checkInlineEdits($("book-pages"));
 const readerFont=family(paragraphs[0]);
 check(readerFont.split(",")[0].includes("Segoe UI") && readerFont.includes("system-ui") &&
   hasCJK(readerFont) && readerFont!==textFont,"manuscript font fallback chain");
 const firstPara=paragraphs[0], tiny=paragraphs[3];
 {
   const table=doc.querySelector(".book-wide table"), pub=doc.querySelector(".publication");
   check(table?.rows.length===2 && table.rows[0].textContent.includes("Example & test") &&
     table.querySelector("math msub") && table.parentNode.scrollWidth<=table.parentNode.clientWidth+1,"abbreviation table");
   check(!doc.querySelector(".book-source") && !doc.innerText.includes("newcommand"),"definition blocks exposed");
   const caption=doc.querySelector(".book-float figcaption"), text=caption.querySelector(".book-para");
   check(text.textContent==="Results from Table\u00a02.1 and Section\u00a02.3.3." &&
     caption.querySelector(".book-number").dataset.number==="Figure B.1" && !/[\\{}]/.test(caption.textContent),
     "figure caption or number "+caption.outerHTML);
   check(parseFloat(getComputedStyle(text).fontSize)<parseFloat(getComputedStyle(firstPara).fontSize),"caption looks like body text");
   check(pub.querySelectorAll(".pub-field").length===3 && pub.querySelector("sup") &&
     pub.textContent.includes("Test MRI paper") && pub.textContent.includes("Gödel") &&
     pub.textContent.includes("ISMRM") && pub.textContent.includes("Program") &&
     pub.textContent.includes("10.1000/test") && !/[\\{}]/.test(pub.textContent) &&
     !pub.querySelector("a,[href]"),"publication not rendered as safe text");
   const contribution=doc.querySelector(".contribution");
   const raw="\\contributionblock{Part I. Title}{\nI wrote the first draft.}";
   const r=document.createRange();
   r.selectNodeContents(contribution.parentNode);
   check(notation.selection(contribution.parentNode,raw,r)?.text===raw,"contribution source lost");
   const word=contribution.querySelector("span.pub-field").firstChild;
   r.setStart(word,word.data.indexOf("first")); r.setEnd(word,word.data.indexOf("first")+5);
   check(notation.selection(contribution.parentNode,raw,r)?.text==="first","contribution word selection");
   const change=el("div",{},changes(raw,raw.replace("first","final")));
   check(change.querySelector(".pub-field del")?.textContent.trim()==="first" &&
     change.querySelector(".pub-field ins")?.textContent.trim()==="final","contribution word diff");
   const source="\\citet{demo2025} wrote this in \\citeyear{demo2025}.";
   const narrative=el("p",{},...notation.parts(source));
   check(narrative.textContent==="Example et al. (2026) wrote this in 2026." &&
     !narrative.querySelector(".book-cite"),"narrative citation treated as a tag");
   r.selectNodeContents(narrative.firstChild);
   check(notation.selection(narrative,source,r)?.text==="\\citet{demo2025}","citation selection lost TeX");
   check(notation.parts("\\citet[Fig.~4]{demo2025}")[0].textContent==="Example et al. (2026, Fig.\u00a04)" &&
     notation.parts("\\citep{demo2025}")[0].classList.contains("book-cite") &&
     notation.parts("\\citet{unknown}")[0].textContent==="\\citet{unknown}","citation type or missing key");
   const refs="Section~\\ref{sec:demo}, Table~\\ref{tab:demo}, Figure~\\ref{fig:demo}b, Eq.~\\eqref{eq:demo}";
   const numbered=el("p",{},...notation.parts(refs));
   check(numbered.textContent.replaceAll("\u00a0"," ")==="Section 2.3.3, Table 2.1, Figure B.1b, Eq. (3.4a)" &&
     !numbered.querySelector(".book-cite"),"unresolved cross-references");
   r.selectNodeContents(numbered);
   check(notation.selection(numbered,refs,r)?.text===refs,"cross-references lost their TeX");
   const grouped=refs+"\n\\par\\endgroup", rendered=el("p",{},...notation.parts(grouped));
   r.selectNodeContents(rendered);
   check(rendered.textContent.trim()===numbered.textContent && notation.selection(rendered,grouped,r)?.text===grouped,
     "paragraph layout commands exposed or lost");
   const number=numbered.querySelector("[title]").firstChild;
   r.setStart(number,1); r.setEnd(number,2);
   check(notation.selection(numbered,refs,r)?.text==="\\ref{sec:demo}","partial reference selection");
   const revised=el("p",{},changes(refs,refs.replace("tab:demo","fig:demo")));
   check(revised.querySelector("del")?.textContent==="2.1" &&
     revised.querySelector("ins")?.textContent==="B.1","diff dropped reference numbers");
   check(markdown("Fig.~\\ref{fig:demo} \x60\\ref{fig:demo}\x60").textContent.includes("B.1 \\ref{fig:demo}"),
     "reference in discussion or literal code");
 }
 {
   const heading="Part I: Learned estimators for QTI.", prefix="\\noindent\\textbf{"+heading+"}";
   const raw=prefix+"\nSee \\emph{the \\textit{model} $x_{1}$ \\citep{example2026}} and \\texttt{a\\_b}.";
   const p=paragraphs.at(-2), title=p.querySelector("strong");
   check(title?.textContent===heading && p.textContent.startsWith(heading+"\nSee ") &&
     +getComputedStyle(title).fontWeight>=600,"unrendered manuscript title");
   check(notation.excerpt(raw,36)===prefix,"title truncated inside the command");
   check(p.querySelector("em i")?.textContent==="model" && p.querySelector("em math msub") &&
     p.querySelector("em .book-cite")?.textContent==="[example 2026]" &&
     p.querySelector("code")?.textContent==="a_b","nested manuscript formatting");
   const r=document.createRange(), word=document.createTreeWalker(title,NodeFilter.SHOW_TEXT).nextNode();
   r.setStart(word,heading.indexOf("Learned")); r.setEnd(word,heading.indexOf("Learned")+7);
   const sel=notation.selection(p,raw,r);
   check(sel.text==="Learned" && [...raw].slice(...sel.span).join("")==="Learned","selection within bold");
   r.setEnd(p.lastChild,1);
   check(notation.selection(p,raw,r).text===raw.slice("\\noindent".length),"unbalanced cross-format selection");
   r.selectNodeContents(p);
   check(notation.selection(p,raw,r).text===raw,"formatted source lost");
   const diffNode=el("div",{},changes(raw,raw.replace("Learned","Trained")));
   check(diffNode.querySelector("strong del")?.textContent.trim()==="Learned" &&
     diffNode.querySelector("strong ins")?.textContent.trim()==="Trained","formatted word diff");
   check(markdown("\\textbf{Title $x^2$}").querySelector("strong math msup") &&
     markdown("\x60"+prefix+"\x60").querySelector("code").textContent===prefix,"formatted discussion or literal code");
   const broken="\\textbf{unfinished";
   check(el("p",{},...notation.parts(broken)).textContent===broken,"incomplete command hidden");
 }
 {
   const p=paragraphs.at(-1), raw="Lead 🪐 $x^2$ and \\Marker{} at 10\\%. Select here.";
   check(document.documentElement.lang==="en" && document.title.endsWith("Roundtable") &&
     $("book-menu").textContent.startsWith("Drafts"),"default interface language");
   check(p.querySelector("msup") && p.querySelectorAll("math").length===2 &&
     p.textContent.includes("μ") && p.textContent.includes("10%"),"inline math or symbols");
   check(doc.querySelector(".book-equation math mfrac") && !doc.querySelector(".book-equation :is(button,pre,summary)") &&
     !doc.querySelector(".book-equation").textContent.includes("label"),"display equation or its source");
   const eq=doc.querySelector(".book-equation"), ink=eq.querySelector("math").getBoundingClientRect(), line=eq.getBoundingClientRect();
   check(eq.querySelector(".equation-number")?.textContent==="(3.4a)" && Math.abs(ink.left+ink.right-line.left-line.right)<3,
     "formula shifted by its number");
   const tensors="$\\mathbf{D}+\\mathbb{C}+\\mathbb{W}+\\mathcal{L}+\\symbfit{\\theta}+\\mathbf{0}$";
   const sample=el("p",{},...notation.parts(tensors)), select=document.createRange();
   check(sample.textContent==="𝐃+ℂ+𝕎+ℒ+𝜽+𝟎","mathematical alphabets "+sample.textContent);
   select.selectNodeContents(sample.querySelector("mi"));
   check(notation.selection(sample,tensors,select)?.text===tensors,"tensor selection lost its TeX");
   const symbolsLine=el("p",{class:"book-para"},...notation.parts("degrees $\\ell=0$, $2$ and $4$."));
   const tall=notation.inline("$\\frac{x^2}{\\sqrt{1+y_2}}$");
   const wide=notation.inline("$"+"x+".repeat(120)+"y$");
   symbolsLine.append(tall,wide);
   $("book-pages").append(symbolsLine);
   for(const node of symbolsLine.querySelectorAll(".tex-preview"))
     check(node.querySelector("math") && getComputedStyle(node).overflowY==="hidden","vertical formula scrollbar");
   check(tall.clientHeight+1>=tall.querySelector("math").getBoundingClientRect().height,"fraction clipped");
   // Only wide formulas on screen can be panned, and only at rest. Many scrollable ones make Safari stutter.
   const pans=node=>getComputedStyle(node).overflowX==="auto", before=doc.scrollTop;
   const scrolled=by=>new Promise(done=>{ doc.addEventListener("scroll",done,{once:true}); doc.scrollTop+=by; });
   check(!pans(wide),"formula off screen can scroll");
   wide.scrollIntoView({block:"center"});
   await until(()=>pans(wide),"wide math must scroll inside the line");
   wide.scrollLeft=40;
   check(wide.scrollLeft>0 && doc.scrollWidth<=doc.clientWidth+1 && !pans(tall),"wide math widens the page, or a short formula scrolls");
   await scrolled(-20);
   check(!doc.querySelector(".pan"),"formulas stay scrollable while the text moves");
   await until(()=>pans(wide) && wide.scrollLeft===40,"wide math lost its place");
   await scrolled(before-doc.scrollTop);
   await until(()=>!$("book-tools").getAnimations().length,"bars still moving");
   symbolsLine.remove();
   const r=document.createRange(), tail=p.lastChild, pos=tail.textContent.indexOf("Select");
   r.setStart(tail,pos); r.setEnd(tail,pos+6);
   const sel=notation.selection(p,raw,r);
   check(sel.text==="Select" && [...raw].slice(...sel.span).join("")==="Select","selection offset after MathML");
   r.selectNodeContents(p.querySelector("msup mi"));
   check(notation.selection(p,raw,r).text==="$x^2$","partial formula selected");
   r.selectNodeContents(p);
   check(notation.selection(p,raw,r).text===raw,"selection lost TeX or escapes");
   const symbols=el("div",{},...notation.parts("\\textsuperscript{\\textdagger} \\ref{eq:test} \\pm"));
   check(symbols.querySelector("sup")?.textContent==="†" && symbols.textContent.includes("[eq:test] ±"),"text symbols");
   const diffNode=el("div",{},changes("A $x_1$","A $x_2$"));
   check(diffNode.querySelector("del math msub") && diffNode.querySelector("ins math msub"),"formula diff");
   const discussion=markdown("\\(b\\) and \x60$literal$\x60\n\n$$\n\\frac{1}{2}\n$$");
   check(discussion.querySelectorAll("math").length===2 && discussion.querySelector("code").textContent==="$literal$",
     "chat math delimiters or code");
   check(notation.inline("$\\UnrecognizedCommand$").textContent==="$\\UnrecognizedCommand$","unknown TeX lost");
   check(!markdown("Costs $5 or $10.").querySelector("math"),"currency interpreted as math");
   check(!notation.inline("$\\href{https://example.org}{a}$").querySelector("a,[href]"),"active content in math");
 }
 // On a phone the header floats over the page instead of taking space from it.
 const splitView=innerWidth>=1050 && innerWidth>innerHeight || innerWidth>=600 && innerHeight>=900 && innerHeight>innerWidth && !handsOn;
 const stacked=splitView && innerHeight>innerWidth; // The chat folds down to its message box.
 const beside=()=>splitView && !!$("scroll").offsetHeight;
 const covering=()=>!splitView && !!$("scroll").offsetHeight; // On a phone the chat has the whole screen.
 const leaveChat=()=>{ if($("scroll").offsetHeight) $("chat-hide").click(); };
 const docTop=()=>doc.getBoundingClientRect().top+(narrow.matches && !beside() ? (tablet ? 68 : 55) : 0);
 const reviewShown=()=>!!$("book-actions").querySelector(".primary")?.offsetHeight;
 const readerFits=()=>[$("book-tools"),doc,$("composer"),$("book-actions")].every(
   n=>n.scrollWidth<=n.clientWidth+1 && n.getBoundingClientRect().right<=innerWidth+1);
 // The chat of an upright screen is a card over the text, which runs on to its round corners.
 const cardInPlace=()=>{
   const card=$("book-card").getBoundingClientRect(), top=$("title").closest("header").getBoundingClientRect(), foot=$("composer").getBoundingClientRect(), text=doc.getBoundingClientRect(), talk=$("scroll").getBoundingClientRect();
   return aligned(card.top,top.top) && aligned(card.top,text.bottom-18) && aligned(card.bottom,innerHeight) && aligned(card.left,text.left) && aligned(card.right,text.right) && card.height>=300 &&
     aligned(talk.top,top.bottom) && talk.bottom<=foot.top+1 && foot.bottom<=innerHeight && parseFloat(getComputedStyle($("book-card")).borderTopLeftRadius)===18 && $("book-split").contains(document.elementFromPoint(card.left+card.width/2,card.top+9));
 };
 const barsInPlace=()=>{
   const header=$("book-tools").getBoundingClientRect();
   const top=$("title").closest("header").getBoundingClientRect(), hit=(x,y)=>document.elementFromPoint(x,y);
   if(covering()){ // The ordinary chat, with nothing of the reader's bars showing through.
     const back=$("chat-hide").getBoundingClientRect();
     return $("title").offsetWidth>60 && $("title").contains(hit(top.left+$("title").getBoundingClientRect().left-top.left+5,top.top+top.height/2)) &&
       (!narrow.matches || Math.abs(innerWidth-($("chat-hide").querySelector("svg").getBoundingClientRect().right-2)-tip)<1) &&
       $("chat-hide").title==="Back to text" && $("chat-hide").querySelector("use").getAttribute("href")==="#i-forward" && $("chat-hide").contains(hit(back.left+back.width/2,back.top+back.height/2)) &&
       aligned($("scroll").getBoundingClientRect().top,top.bottom) && aligned($("book-tools").getBoundingClientRect().top,top.top) &&
       ["book-tools","book"].every(id=>getComputedStyle($(id)).visibility==="hidden") && (!narrow.matches || $("menu").parentElement.contains($("title")));
   }
   if(narrow.matches && !!$("menu").offsetWidth!==beside()) return false; // The projects button stays with the chat.
   if($("chat-show").querySelector("use").getAttribute("href")!==(splitView ? "#i-panel" : "#i-back")) return false;
   { const b=$("chat-show").getBoundingClientRect(), index=$("book-index").getBoundingClientRect();
     if(beside() || stacked ? b.width : getComputedStyle($("chat-show")).visibility!=="hidden" && !(b.width>=44 && b.right<=index.left && b.left>=header.left)) return false; }
   if(stacked && !beside()){ // Only the message box is left of the chat, with an arrow above it.
     const r=$("chat-rise").getBoundingClientRect(), box=input.closest(".entry").getBoundingClientRect();
     if(!(input.offsetWidth && !top.width && r.width>=44 && r.bottom<=box.top-8 && Math.abs(r.left+r.right-box.left-box.right)<3 && $("chat-rise").contains(hit(r.left+r.width/2,r.top+r.height/2)))) return false;
   } else if($("chat-rise").offsetWidth) return false;
   return (narrow.matches && !beside() || aligned(doc.getBoundingClientRect().top,header.bottom)) &&
     (!$("scroll").offsetHeight || aligned($("scroll").getBoundingClientRect().top,(beside() ? $("title").closest("header") : $("book-tools")).getBoundingClientRect().bottom)) &&
     (!beside() || innerWidth>innerHeight || cardInPlace());
 };
 check(barsInPlace(),"the header must sit above the manuscript");
 check(readerFits() && doc.clientHeight>200 && firstPara.textContent.includes("small step"),"book layout or draft leak");
 const checkReadingControls=()=>{
   const left=$("book-left"),right=$("book-right"),bar=$("composer");
   const a=left.getBoundingClientRect(),b=right.getBoundingClientRect(),paper=doc.getBoundingClientRect();
   // The page slides in underneath the buttons. The buttons stay at the room edges.
   const roomBox=doc.closest(".room").getBoundingClientRect();
   check(!!input.offsetWidth===stacked && !!$("send").offsetWidth===stacked && document.activeElement!==input &&
     (reviewShown() || !parseFloat(getComputedStyle(bar).borderTopWidth)) && barsInPlace() && readerFits(),
     "unexpected reader layout "+[innerWidth,input.offsetWidth,$("send").offsetWidth,input.value,document.activeElement.id,
       getComputedStyle(bar).borderTopWidth,barsInPlace(),readerFits()]);
   if(splitView){ // One button in the header opens the chat, so no logos float over the text.
     check(!left.offsetWidth && !right.offsetWidth && aligned(paper.bottom,innerHeight) && (stacked ? !$("book-card").offsetHeight : $("chat-show").offsetWidth>=44),"reader next to a hidden chat");
     const bar=$("book-actions").getBoundingClientRect(), arrow=$("chat-rise").getBoundingClientRect();
     check(!bar.width || !arrow.width || bar.bottom<=arrow.top,"the review bar covers the arrow "+[bar.bottom,arrow.top]);
     check([...$("book-actions").querySelectorAll("button")].every(n=>{ const r=n.getBoundingClientRect();
       return n.scrollWidth<=n.clientWidth+1 && r.left>=bar.left && r.right<=bar.right && r.bottom<=innerHeight && n.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)); }),"review bar in the wide reader");
     return;
   }
   if(reviewShown()){
     check([left,right].every(n=>getComputedStyle(n).visibility==="hidden") && ($("book-actions").querySelector(".review-author")?.offsetHeight ?? 44)>=44,
       "large logos crowd the review bar");
   } else check([left,right].every(n=>{ const r=n.getBoundingClientRect(), x=r.left+r.width/2, y=r.top+r.height/2;
     return [[-20,0],[20,0],[0,-20],[0,20]].every(([dx,dy])=>n.contains(document.elementFromPoint(x+dx,y+dy))); }) && aligned(a.top,b.top) &&
     (tablet && narrow.matches ? aligned(a.left,Math.max(28,(innerWidth-860)/2)+8) && aligned(innerWidth-b.right,a.left) : a.left-roomBox.left<30 && roomBox.right-b.right<30) && innerHeight-a.bottom<60 &&
     [left,right].every(node=>{
       const box=node.getBoundingClientRect();
       return node.contains(document.elementFromPoint(box.left+box.width/2,box.top+box.height/2));
     }),"reading buttons not reachable "+[innerWidth,a.left,b.right,a.top,b.top,innerHeight,
       ...[a,b].map(box=>document.elementFromPoint(box.left+box.width/2,box.top+box.height/2)?.outerHTML.slice(0,70))]);
   check(aligned(paper.bottom,innerHeight) && a.bottom<paper.bottom && a.top>paper.top,
     "reading area must continue behind the floating buttons to the bottom");
   if ($("book-actions").hidden && $("stop").hidden)
     check(doc.contains(document.elementFromPoint((a.right+b.left)/2,a.top+a.height/2)),
       "space between the floating buttons blocks the manuscript");
   // The review bar replaces the two large logos.
   const joinedBar=reviewShown();
   let edge=joinedBar ? 0 : a.right;
   for(const button of $("book-actions").querySelectorAll(".review-nav button")){
     if(innerWidth<=350 && button.matches(".review-place") && !button.offsetWidth) continue;
     const box=button.getBoundingClientRect(), frame=bar.getBoundingClientRect();
     check(box.height>=44 && box.width>=40 && box.left>=frame.left && box.right<=frame.right && box.bottom<=innerHeight &&
       box.bottom<=a.top+1,"review position row: "+button.textContent);
   }
   for(const button of $("book-actions").querySelectorAll(".review-main button")){
     const box=button.getBoundingClientRect();
     check(joinedBar && box.left>=edge && box.right<=innerWidth &&
       box.width>=44 && button.scrollWidth<=button.clientWidth+1 &&
       button.contains(document.elementFromPoint(box.left+box.width/2,box.top+box.height/2)),
       "review control clipped or misplaced: "+[button.textContent,innerWidth,box.left,box.width,button.scrollWidth,button.clientWidth]);
     edge=box.right;
   }
 };
 // Check end positions. The movement itself is covered by the scrolling checks below.
 for(const node of [$("book-tools"),$("book-strip")]) node.style.transition="none";
 if(splitView){ // The first /revise opens the reader next to the chat, with nothing chosen.
   check(beside() && !doc.querySelector(".fixed") && !$("book-context").children.length && $("title").offsetWidth,"reader did not open next to the chat");
   $("chat-hide").click(); await until(()=>!["sliding","sinking"].some(c=>doc.closest(".room").classList.contains(c)),"chat did not leave");
 }
 checkReadingControls();
 const startScroll=doc.scrollTop;
 doc.scrollTop=doc.scrollHeight;
 check(paragraphs.at(-1).getBoundingClientRect().bottom<(splitView ? innerHeight : $("book-left").getBoundingClientRect().top),
   "last paragraph cannot scroll clear of floating controls");
 doc.scrollTop=startScroll;
 const marker=p=>p.previousElementSibling, tinyNow=()=>[...doc.querySelectorAll(".book-para")].find(p=>p.textContent==="Tiny paragraph.");
 // The ordinary chat and the chat about the text share one box.
 // Two rows on every screen: the words, and below them the model at the left and one round button at the right.
 const checkCompactBox=()=>{
   const rect=n=>n.getBoundingClientRect(), frame=rect(input.closest(".entry")), typed=!!input.value.trim();
   const seat=$("who"), button=$(room.busy && !typed ? "stop" : "send");
   const visible=[...input.closest(".entry").querySelectorAll(".buttons > *")].filter(b=>b.offsetWidth);
   if(room.busy && typed && visible[1]===$("stop")) visible.splice(1,1); // Stopping stays possible.
   check(visible.length===2 && visible[0]===seat && visible[1]===button,"expected the model and "+button.id+" in the message box, not "+visible.map(b=>b.id));
   const icon=rect(button.querySelector("svg")), face=rect(seat);
   check(aligned(frame.height,51+discSize) && [icon,face].every(b=>aligned(frame.bottom-b.bottom,8) && aligned(b.height,discSize) && rect(input).bottom<=b.top) &&
     aligned(face.left-frame.left,8) && aligned(frame.right-icon.right,8) && aligned(icon.width,discSize) &&
     aligned(face.width,discSize) && aligned(rect(input).width,frame.width-2),
     "rows of the message box "+JSON.stringify([button.id,frame,icon,face,rect(input)]));
   // On a computer it has the size of the avatars above and stands on their line, as the arrow does for the user's.
   const seats=[...$("log").querySelectorAll(".msg:not(.me) > .face")].filter(n=>n.offsetWidth && !n.closest(".round")).map(rect), mine=[...$("log").querySelectorAll(".msg.me > .face")].filter(n=>n.offsetWidth).map(rect);
   if(!handsOn && !narrow.matches) check(seats.every(a=>a.width===discSize && aligned(a.left,face.left)) && mine.every(a=>a.width===discSize && aligned(a.right,icon.right)),"logos of the chat and of the message box "+JSON.stringify([seats[0],mine[0],face,icon]));
   check(button.id==="stop" || button.classList.contains("idle")===!(typed || ["feedback","comments"].includes(book.about())),"the arrow is pale while there is nothing to send");
   for(const [node,b] of [[seat,face],[button,icon]]) check([-1,1].every(d=>node.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2+d*(discSize/2+3)))),
     "message box clipped the tap target for "+node.id+" "+[-21,21].map(d=>document.elementFromPoint(b.left+b.width/2,b.top+b.height/2+d)?.outerHTML.slice(0,90)));
 };
 const checkCompactEntry=checkCompactBox;
 // Check end positions first. The transition has its own checks below.
 const watch=matchMedia;
 matchMedia=q=>q.includes("reduced-motion")?{matches:true}:watch(q);
 const settled=()=>until(()=>!["sliding","rising","sinking"].some(c=>doc.closest(".room").classList.contains(c)),"swipe did not settle");
 if(sheet.matches) {
   const open=()=>{ $("book-index").click(); return modal.getBoundingClientRect(); };
   const finger=(node,type,y,x=innerWidth/2)=>node.dispatchEvent(Object.assign(new Event(type,{bubbles:true,cancelable:true}),
     {touches:type==="touchend"?[]:[{clientX:x,clientY:y,identifier:1}],changedTouches:[{clientX:x,clientY:y,identifier:1}]}));
   const pull=async(node,from,by)=>{ finger(node,"touchstart",from); for(const part of [.3,.6,1]) { await new Promise(f=>setTimeout(f,30)); finger(node,"touchmove",from+by*part); }
     const top=modal.getBoundingClientRect().top; await new Promise(f=>setTimeout(f,120)); finger(node,"touchend",from+by); return top; };
   const area=open(), handle=getComputedStyle(modal,"::before");
   check(modal.open && aligned(area.bottom,innerHeight) && area.top>=40 && area.width>=Math.min(innerWidth,600)-1 && handle.width==="36px","not a bottom sheet "+[area.left,area.top,area.right,area.bottom,handle.width]);
   const head=modal.querySelector("header");
   check(aligned(await pull(head,area.top+20,40),area.top+40) && modal.open && aligned(modal.getBoundingClientRect().top,area.top),"a short pull should spring back");
   await pull(head,area.top+20,170); check(!modal.open,"pulling down does not close the sheet");
   open(); pages.style.cssText="max-height:60px"; pages.scrollTop=20;
   if(pages.scrollTop) { await pull(pages.firstElementChild,area.top+80,170); check(modal.open,"scrolling back closed the sheet"); }
   pages.style.cssText=""; pages.scrollTop=0;
   const rest=modal.getBoundingClientRect().top;
   finger(head,"touchstart",area.top+20); await new Promise(f=>setTimeout(f,600)); finger(head,"touchmove",area.top+220);
   check(aligned(modal.getBoundingClientRect().top,rest),"a long press moved the sheet "+[area.top,rest,modal.getBoundingClientRect().top,modal.style.translate,pages.scrollTop]); finger(head,"touchend",area.top+220);
   const words=el("textarea"); words.value="Not sent"; pages.append(words);
   await pull(head,modal.getBoundingClientRect().top+20,300); check(modal.open,"pulling down lost typed text");
   $("journal-close").click();
   const real=Object.getOwnPropertyDescriptor(window,"visualViewport");
   Object.defineProperty(window,"visualViewport",{configurable:true,value:{height:innerHeight-300,offsetTop:0,scale:1}}); clearKeyboard();
   const lifted=open(); check(aligned(lifted.bottom,innerHeight-300) && lifted.top>=40,"the keyboard covers the sheet "+[lifted.top,lifted.bottom]); $("journal-close").click();
   Object.defineProperty(window,"visualViewport",real); clearKeyboard();
   check(aligned(open().bottom,innerHeight),"the sheet stays up after the keyboard"); $("journal-close").click();
   still.disabled=true; const began=open(); check(reduced || began.top>area.top+10,"the sheet should rise"); still.disabled=false; $("journal-close").click();
   { // What starts with typing comes down from the top. Its field stays clear of the keyboard, and pushing up closes it.
     const place=box=>box.getBoundingClientRect(), profile=$("profile-dialog"), bar=box=>getComputedStyle(box,"::after").width==="36px" && getComputedStyle(box,"::before").content==="none";
     still.disabled=true; $("book-find").click(); check(reduced || place(modal).bottom<place(modal).height-10,"the search should come down"); still.disabled=false;
     const query=pages.querySelector(".book-query"), low=place(modal).height;
     check(place(modal).top===0 && low<innerHeight/2 && bar(modal) && document.activeElement===query && place(query).top<140,"search is not at the top "+[place(modal).top,low]);
     Object.defineProperty(window,"visualViewport",{configurable:true,value:{height:320,offsetTop:0,scale:1}}); clearKeyboard();
     query.value="e"; query.dispatchEvent(new Event("input"));
     const field=place(query).top; check(place(modal).top===0 && place(modal).bottom<=320-40 && pages.scrollHeight>pages.clientHeight && place(query).top===field,"results lie under the keyboard "+[place(modal).bottom,pages.scrollHeight,pages.clientHeight]);
     await pull(pages.querySelector("button"),200,-150); check(modal.open,"scrolling the results closed the search");
     Object.defineProperty(window,"visualViewport",real); clearKeyboard();
     await pull(modal.querySelector("header"),60,40); check(modal.open && place(modal).top===0,"pulling a top sheet down moved it");
     await pull(modal.querySelector("header"),60,-30); check(modal.open && place(modal).top===0,"a short push should spring back");
     await pull(modal.querySelector("header"),200,-170); check(!modal.open,"pushing up does not close the search");
     check(aligned(open().bottom,innerHeight) && !modal.classList.contains("down"),"contents should still rise from the bottom"); $("journal-close").click();
     $("profile").click(); check(place(profile).top===0 && place(profile).height<innerHeight/2+40 && bar(profile) && document.activeElement===$("nickname") && place(profile.querySelector(".primary")).bottom<=place(profile).bottom-20,"profile is not at the top");
     const push=async by=>{ const head=$("profile-title"); finger(head,"touchstart",200); for(const part of [.5,1]) { await new Promise(f=>setTimeout(f,30)); finger(head,"touchmove",200+by*part); } await new Promise(f=>setTimeout(f,120)); finger(head,"touchend",200+by); };
     const name=$("nickname").value; $("nickname").value="Not saved"; await push(-170); check(profile.open,"pushing up lost a typed name"); $("nickname").value=name; await push(-170); check(!profile.open,"pushing up does not close the profile");
   }
 }
 const swipeOn=async (pane,dx,dy=2)=>{
   const x=innerWidth/2;
   const touch=(type,clientX,clientY)=>{
     const point={clientX,clientY,identifier:1};
     pane.dispatchEvent(Object.assign(new Event(type,{bubbles:true,cancelable:true}),
       {touches:type==="touchend"?[]:[point],changedTouches:[point]}));
   };
   touch("touchstart",x,300);
   touch("touchmove",x+dx,300+dy);
   touch("touchend",x+dx,300+dy);
   await settled();
 };
 {
   const n=marker(firstPara), pos=n.getBoundingClientRect();
   const para=firstPara.getBoundingClientRect();
   check(n.matches("span.book-number") && n.dataset.number==="¶1" &&
     !firstPara.textContent.includes("¶") && pos.left>=0 && marker(tiny).dataset.number==="¶1","paragraph numbers");
   {
     const next=marker(paragraphs[1]).getBoundingClientRect();
     check(aligned(pos.bottom,para.top) && aligned(next.top,para.bottom) && aligned(pos.height,24) &&
       aligned(pos.left+parseFloat(getComputedStyle(n).paddingLeft),para.left+parseFloat(getComputedStyle(firstPara).paddingLeft)) &&
       para.width>=Math.min(doc.clientWidth,parseFloat(getComputedStyle($("book-pages")).maxWidth)||Infinity)-(!narrow.matches ? 42 : tablet ? 66 : 14),"numbers must sit between full-width paragraphs");
   }
   { // A number half behind the top bar comes into view when it is tapped. The text moves no further than that.
     const before=doc.scrollTop; n.click(); check(doc.querySelector("textarea.by-hand"),"the number does not open its paragraph"); firstPara.click();
     check(!doc.querySelector("textarea.by-hand") && doc.scrollTop<=before && before-doc.scrollTop<=28,"opening a paragraph moved the text "+[before,doc.scrollTop]);
     // A tap on a heading or on the text chooses nothing.
     const at=doc.scrollTop;
     for(const node of [firstPara,doc.querySelector("h1"),paragraphs[1]]) node.click();
     check(!doc.querySelector(".fixed,h1 button,h2 button") && !modal.open && $("book-actions").hidden && doc.scrollTop===at && !$("scroll").offsetHeight,"a tap in the text chose something");
     check(getComputedStyle(firstPara).boxShadow==="none","a mark next to the text being read");
   }
   await swipeOn(firstPara,100);
   check($("who").classList.contains("gpt") && $("who").querySelectorAll("svg").length===1,"a new chat should ask GPT");
   check(!$("book-line").offsetHeight && input.placeholder.startsWith("Ask or revise with GPT"),"something above the message box without comments");
   input.value="Keep these notes";
   input.dispatchEvent(new Event("input"));
   leaveChat();
   checkReadingControls();
   $("book-right").click();
   const typeNote=text=>{
     input.value=text;
     input.dispatchEvent(new Event("input"));
   };
   const rect=node=>node.getBoundingClientRect();
   const checkChatSpeaker=who=>{
     const name=NAMES[who], typing=!!input.value.trim();
     const icon=$("who"), send=$("send"), seat=rect(icon), box=rect(input.closest(".entry"));
     check(barsInPlace() && !$("book-context").children.length && rect(input).left-box.left<4 && rect(input).bottom<=seat.top,
       "wrong controls in the "+name+" composer");
     check(seat.width===discSize && seat.height===discSize && !$("book-left").offsetWidth && !$("book-right").offsetWidth &&
       seat.left-box.left<10 && box.right-rect(send.querySelector("svg")).right<10 && send.classList.contains("idle")===!typing &&
       icon.classList.contains(who) && icon.querySelector("svg") && input.placeholder.includes(name) &&
       send.getAttribute("aria-label")==="Send to "+name && send.dataset.agent===who && send.querySelector("svg"),
       "wrong chat icon or recipient for "+name);
   };
   typeNote("");
   input.focus();
   checkChatSpeaker("gpt");
   checkCompactEntry();
   const idleBox=rect($("send").querySelector("svg"));
   const idleHeight=$("composer").offsetHeight;
   typeNote("好");
   checkChatSpeaker("gpt");
   checkCompactEntry();
   check(aligned(idleBox.top,rect($("send").querySelector("svg")).top) && aligned(idleBox.left,rect($("send").querySelector("svg")).left),
     "the arrow moved while typing");
   receive({type:"busy",busy:"Working",writing:true});
   checkCompactEntry();
   check($("send").title==="Interject","a message during a turn");
   typeNote("");
   checkCompactEntry();
   const stop=$("stop"), square=rect(stop.querySelector("rect"));
   check(stop.getAttribute("aria-label")==="Stop" &&
     square.width>0 && aligned(square.width,square.height) &&
     aligned(square.x+square.width/2,idleBox.x+idleBox.width/2) &&
     aligned(square.y+square.height/2,idleBox.y+idleBox.height/2),"misaligned stop icon");
   const savedApi=api, requests=[];
   api=async path=>requests.push(path);
   try { stop.click(); } finally { api=savedApi; }
   check(requests.length===1 && requests[0]==="/api/threads/"+room.id+"/stop","wrong stop action");
   receive({type:"busy",busy:null});
   checkCompactEntry();
   typeNote("  ");
   checkChatSpeaker("gpt");
   typeNote("好");
   check($("composer").offsetHeight<=idleHeight+1 && !$("send").hidden,"a short note made the box taller "+
     [innerWidth,idleHeight,$("composer").offsetHeight,input.clientHeight,input.scrollHeight]);
   const note="两段合并之后，你觉得整体可以怎么润色？结合上下段分析";
   input.focus();
   typeNote(note);
   await tick();
   checkChatSpeaker("gpt");
   check(document.activeElement===input && input.selectionStart===note.length && readerFits() &&
     input.scrollHeight<=input.clientHeight+1,"expanding note lost caret or text");
   check(input.clientHeight<70 && rect($("send")).top+4>=rect(input).bottom-.5,"note or lower row geometry "+[input.clientWidth,input.clientHeight,input.scrollHeight,rect($("send")).top-rect(input).bottom]);
   await swipeOn($("scroll"),-100,160);
   await swipeOn($("scroll"),-24);
   await swipeOn($("scroll"),100);
   await swipeOn(input,-100);
   const wideTable=el("div",{class:"table"});
   $("scroll").append(wideTable);
   await swipeOn(wideTable,-100);
   wideTable.remove();
   checkChatSpeaker("gpt");
   const savedY=doc.scrollTop;
   await swipeOn($("scroll"),-100);
   checkReadingControls();
   await Promise.all(doc.getAnimations().map(anim=>anim.finished));
   checkReadingControls();
   if(narrow.matches) check(doc.scrollTop===savedY,"swipe moved the manuscript");
   await swipeOn(firstPara,-100);
   checkReadingControls();
   await swipeOn(firstPara,100);
   checkChatSpeaker("gpt");
   leaveChat();
   checkReadingControls();
   $("book-left").click();
   checkChatSpeaker(PARTNER);
   await swipeOn($("scroll"),-100);
   checkReadingControls();
   await swipeOn(firstPara,100);
   checkChatSpeaker(PARTNER);
   check(input.value===note && readerFits(),"changing the recipient lost the note");
   typeNote(note.repeat(40));
   check((input.scrollHeight>input.clientHeight || innerHeight>1000) && $("composer").offsetHeight<innerHeight/2 && readerFits(),
     "long note obscures reading");
   typeNote("Keep these notes");
   leaveChat();
   checkReadingControls();
   check(input.value==="Keep these notes","returning to the text lost the note");
   $("book-right").click();
   typeNote("");
   check($("send").classList.contains("idle"),"clearing a note left the arrow ready");
   checkCompactEntry();
   leaveChat();
 }
 {
   const size=narrow.matches && !tablet ? 16 : 17;
   check(family(firstPara)===readerFont && family(doc.querySelector("math"))!==readerFont &&
     getComputedStyle(firstPara).fontSize===size+"px","paper type or math changed");
   $("book-index").click();
   check(!modal.matches(":modal") && $("journal-shade").offsetWidth===innerWidth,"reader tool lacks its own backdrop");
   $("journal-shade").click(); check(!modal.open,"outside tap did not dismiss contents");
   $("book-size").click();
   check([...$("journal-actions").children].every(b=>b.offsetWidth>0),"size controls disappeared after contents");
   const lastSize=$("journal-actions").lastElementChild;
   lastSize.focus();
   lastSize.dispatchEvent(new KeyboardEvent("keydown",{key:"Tab",bubbles:true,cancelable:true}));
   check(document.activeElement===$("journal-close"),"focus escaped the size panel");
   if(sheet.matches) for(const b of $("journal-actions").children){ // In the place of the message box.
     const r=b.getBoundingClientRect(), seat=modal.getBoundingClientRect();
     check(r.height===boxHeight && aligned(innerHeight-r.bottom,8) || modal.getAnimations().length && r.height===boxHeight && aligned(seat.bottom-r.bottom,8),"sheet button off the message box line "+[r.height,innerHeight-r.bottom]);
   }
   const sample=pages.querySelector(".history-prose");
   check(family(sample)===readerFont && fits(),"Aa preview");
   click(modal,"A+");
   check(getComputedStyle(firstPara).fontSize===(size+2)+"px" &&
     getComputedStyle(sample).fontSize===(size+2)+"px" && readerFits(),"reader zoom");
   click(modal,"Reset");
   modal.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true,cancelable:true}));
   check(!modal.open && getComputedStyle(firstPara).fontSize===size+"px","reader reset or Escape failed");
 }
 const center=b=>doc.scrollTop+=b.getBoundingClientRect().top-doc.getBoundingClientRect().top+
   b.offsetHeight/2-(narrow.matches?100+(doc.clientHeight-100)*.44:Math.min(doc.clientHeight*.44,380));
 const sideMark=(node,width)=>{
   const style=getComputedStyle(node);
   check(style.backgroundColor==="rgba(0, 0, 0, 0)" && style.boxShadow.includes("inset") &&
     style.boxShadow.includes(width+"px 0px 0px 0px"),"expected only a left marker on "+node.className);
 };
 // The header names the section in view.
 check($("book-index").textContent==="Introduction","the header does not name the first section");
 doc.scrollTop=(tiny.getBoundingClientRect().top-docTop()+doc.scrollTop-50)/2; await until(()=>$("book-index").textContent.includes("Brief section"),"section not tracked "+$("book-index").textContent);
 center(paragraphs[16]); await until(()=>$("book-index").textContent.includes("Details"),"next section not tracked");
 if(narrow.matches && !beside()) $("book-strip").click();
 await until(barsInPlace,"bars did not return");
 // The contents lead to a section, also to a short one, and it stays the place until the text moves.
 $("book-index").click(); [...pages.querySelectorAll(".book-list button")].find(b=>b.textContent.includes("Brief section")).click(); await tick(); await tick(); await tick();
 check(!modal.open && $("book-index").textContent.includes("Brief section") && tiny.getBoundingClientRect().top>docTop() && book.section().length,"the contents led elsewhere "+$("book-index").textContent);
 if(!reduced && !splitView){
   // The logos never change size. The chosen one carries the message box to its place and back.
   matchMedia=watch;
   const box=n=>n.getBoundingClientRect(), pill=$("book-pill"), frame=input.closest(".entry");
   const same=(a,b,what)=>check(["left","top","width","height"].every(k=>Math.abs(a[k]-b[k])<1.5),
     what+" "+JSON.stringify([a,b]));
   const raf=requestAnimationFrame;
   const at=p=>{
     const moves=document.getAnimations().filter(m=>m.effect.getTiming().duration===1000);
     check(moves.length>5,"no transition");
     moves.forEach(m=>m.currentTime=p*1000);
   };
   for(const [side,who] of [["book-right","gpt"],["book-left",PARTNER]]){
     const seat=$(side), logo=()=>seat.querySelector(".face"), start=box(logo());
     const disc=discSize;
     check(aligned(start.width,disc) && aligned(start.height,disc),"reader logo size");
     requestAnimationFrame=()=>0; // Hold the movement still.
     seat.click();
     at(0);
     same(box(logo()),start,"logo jumped when the chat opened");
     same(box(pill),{left:start.left-3,top:start.top-3,width:disc+6,height:disc+6},"message box did not start as the logo rim");
     at(.5);
     check(aligned(box(logo()).width,disc) && box(pill).width>disc+6 && box(pill).width<box(frame).width &&
       box(pill).left<=box(logo()).left && box(pill).right>=box(logo()).right,"message box does not follow the logo "+[who,box(pill).width,box(pill).right,box(logo()).right]);
     at(1);
     same(box(logo()),box($("who")),"logo jumped into the message box");
     same(box(pill),box(frame),"message box jumped into place");
     requestAnimationFrame=raf;
     leaveChat(); // Interrupting finishes the first change.
     requestAnimationFrame=()=>0;
     at(0);
     same(box(logo()),start,"logo did not return to its place");
     requestAnimationFrame=raf;
     seat.click();
     await settled();
     check(!document.getAnimations().some(m=>m.effect.getTiming().duration===1000) && !$("book-left").offsetWidth &&
       $("who").classList.contains(who) && getComputedStyle(frame).opacity==="1","transition did not finish");
     leaveChat();
     await settled();
     same(box(logo()),start,"logo moved after returning");
   }
   matchMedia=q=>q.includes("reduced-motion")?{matches:true}:watch(q);
 }
 doc.scrollTop=0; await tick();
 $("book-left").click();
 check($("who").classList.contains(PARTNER) && $("scroll").clientHeight>100,"reader chat");
 checkCompactEntry();
 check(barsInPlace(),"the header moved when opening the chat");
 check(["composer","book-shade"].every(id=>!parseFloat(getComputedStyle($(id)).borderTopWidth)),"line above the message box");
 if(narrow.matches){ // The projects list covers the whole height, also over a chat that lies on the manuscript.
   const side=$("side"), chatRoom=doc.closest(".room"), mode=chatRoom.className;
   $("menu").click();
   await until(()=>aligned(side.getBoundingClientRect().left,0) && !side.getAnimations().length,"projects list did not open from the reader's chat");
   chatRoom.inert=false; // An inert page is skipped here even where it is painted on top.
   const wide=side.getBoundingClientRect().width, hidden=[.03,.1,.3,.5,.7,.85,.97].flatMap(y=>[12,wide-12].map(x=>[x,innerHeight*y])).filter(p=>!side.contains(document.elementFromPoint(...p)));
   chatRoom.inert=true;
   check(!hidden.length,"the chat covers the projects list at "+hidden.join(" | "));
   document.elementFromPoint(innerWidth-4,innerHeight/2).click();
   await until(()=>getComputedStyle(side).visibility==="hidden","projects list did not close");
   check(!chatRoom.inert && chatRoom.className===mode && $("scroll").clientHeight>100,"closing the projects list left the chat");
 }
 const modelPanel=$("model-panel");
 { // What opens above the message box lies on the chat, not under it.
   const covered=node=>{ const r=node.getBoundingClientRect();
     const over=[.1,.5,.9].flatMap(y=>[.1,.5,.9].map(x=>[x,y,document.elementFromPoint(r.left+r.width*x,r.top+r.height*y)])).filter(p=>!node.contains(p[2]));
     return r.width<100 || r.height<40 || r.top<0 || over.length ? "covered "+[r.left,r.top,r.right,r.bottom].map(Math.round)+" by "+over.map(p=>[p[0],p[1],p[2]?.id||p[2]?.className||p[2]?.tagName]).join(" | ") : ""; };
   const passing=$("toast"); passing.style.visibility="hidden"; // A notice may lie on top for a moment.
   showModels(true,"gpt"); check(!covered(modelPanel),"model settings "+covered(modelPanel));
   { const entry=input.closest(".entry").getBoundingClientRect(), panel=modelPanel.getBoundingClientRect();
     check(panel.left>=entry.left-1 && panel.right<=entry.right+1,"model settings are wider than the message box "+[panel.left,panel.right,entry.left,entry.right]); }
   showModels(false);
   input.value="/"; input.setSelectionRange(1,1); input.dispatchEvent(new Event("input")); await tick();
   check(!$("command-list").hidden && !covered($("command-list")),"command list "+covered($("command-list")));
   const entry=input.closest(".entry").getBoundingClientRect(), list=$("command-list").getBoundingClientRect();
   check(list.left>=entry.left-1 && list.right<=entry.right+1,"command list is wider than the message box "+[list.left,list.right,entry.left,entry.right]);
   input.value=""; input.dispatchEvent(new Event("input")); check($("command-list").hidden,"command list stayed open"); passing.style.visibility="";
 }
 // On a wide window or a portrait monitor the text stays next to the chat, and so does its review bar.
 const checkSplit=()=>{
   const box=n=>n.getBoundingClientRect(), text=box(doc), chat=box($("scroll")), entry=box(input.closest(".entry")), bar=box($("book-actions"));
   const middle=button=>{ const b=box(button); return button.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2)); };
   check(input.offsetWidth && entry.left>=chat.left && entry.right<=chat.right && entry.top>=chat.bottom-1,"message box left the chat "+[entry.left,entry.right,chat.left,chat.right]);
   check(innerHeight>innerWidth || aligned(text.bottom,innerHeight) && text.left>=entry.right && box($("book-shade")).right<=text.left+1,"the text lost its full height "+[text.bottom,box($("book-shade")).right,text.left]);
   check(reviewShown() && bar.left>=text.left && bar.right<=text.right && bar.top>=text.top && bar.bottom<=text.bottom &&
     Math.abs(bar.left+bar.right-text.left-text.right)<3 && readerFits() &&
     [...$("book-actions").querySelectorAll("button")].every(b=>b.scrollWidth<=b.clientWidth+1 && middle(b)),
     "review bar misplaced beside the chat "+[reviewShown(),readerFits(),...[$("book-tools"),doc,$("composer"),$("book-actions")].filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>[n.id,n.scrollWidth,n.clientWidth,...[...n.querySelectorAll("*")].filter(x=>box(x).right>box(n).right+1).map(x=>x.id||x.className||x.tagName)].join(" ")),bar.top>=text.top,bar.bottom<=text.bottom,...[...$("book-actions").querySelectorAll("button")].filter(b=>b.scrollWidth>b.clientWidth+1 || !middle(b)).map(b=>b.textContent+" under "+document.elementFromPoint(box(b).left+box(b).width/2,box(b).top+box(b).height/2)?.outerHTML.slice(0,80)+$("toast").textContent),bar.left,bar.right,text.left,text.right]);
 };
 // The line between the panes can be dragged, remembers its place and resets on a double click.
 const paragraphInView=()=>{ const r=doc.getBoundingClientRect(); return [...doc.querySelectorAll(".book-para")].find(p=>p.getBoundingClientRect().top>r.top+80); };
 const checkDivider=async()=>{
   const line=$("book-split"), upright=innerHeight>innerWidth, name=upright ? "split-tall" : "split-wide";
   const size=()=>{ const r=$(upright ? "book-card" : "scroll").getBoundingClientRect(); return upright ? r.height : r.width; };
   const usual=size(), b=line.getBoundingClientRect(), x=b.left+b.width/2, y=b.top+b.height/2;
   check(line.contains(document.elementFromPoint(x,y)),"divider covered");
   line.setPointerCapture=()=>{};
   const drag=(dx,dy)=>{
     line.dispatchEvent(new PointerEvent("pointerdown",{clientX:x,clientY:y,button:0,bubbles:true,cancelable:true}));
     line.dispatchEvent(new PointerEvent("pointermove",{clientX:x+dx,clientY:y+dy,bubbles:true}));
     line.dispatchEvent(new PointerEvent("lostpointercapture",{bubbles:true}));
     check(!line.closest(".room").matches(".moving,.skim"),"still laid out for the movement");
   };
   // The text in view keeps its place while the line moves, also far down, and the rest is not laid out until the end.
   { const from=doc.scrollTop; doc.scrollTop=.6*doc.scrollHeight; const p=paragraphInView(), top=()=>Math.round(p.getBoundingClientRect().top), was=top(); book.sync();
     line.dispatchEvent(new PointerEvent("pointerdown",{clientX:x,clientY:y,button:0,bubbles:true,cancelable:true})); line.dispatchEvent(new PointerEvent("pointermove",{clientX:x+30,clientY:y-30,bubbles:true}));
     await tick(); await tick(); const during=top(), skims=line.closest(".room").matches(".moving.skim");
     line.dispatchEvent(new PointerEvent("lostpointercapture",{bubbles:true})); check(skims && Math.abs(during-was)<30 && Math.abs(top()-was)<30,"the text jumped while the line moved "+[skims,was,during,top()]); line.ondblclick(); doc.scrollTop=from; await tick(); }
   drag(60,-60);
   check(Math.abs(size()-usual-60)<8 && +localStorage.getItem(name)>0,"divider did not follow "+[usual,size()]);
   checkSplit();
   drag(3000,-3000); checkSplit();
   if(upright){ // Pulled a little below its smallest height, the card springs back. Pulled further, it folds and keeps its height.
     line.ondblclick(); const low=Math.max(300,.2*innerHeight); drag(0,usual-low+50); checkSplit(); check(aligned(size(),low),"smallest card "+size());
     line.ondblclick(); drag(0,usual-low+120); check(!size() && !beside() && barsInPlace() && !localStorage.getItem(name),"the card did not fold "+size());
     $("chat-rise").click(); check(beside() && Math.abs(size()-usual)<1,"the card lost its height "+size()); return;
   }
   drag(-3000,3000); checkSplit();
   line.ondblclick();
   check(Math.abs(size()-usual)<1 && !localStorage.getItem(name),"divider did not reset "+[usual,size()]);
 };
 // Beside the text only Hide chat and closing the reader end the split.
 const checkStaying=async()=>{
   const chat=$("scroll"), wait=()=>new Promise(resolve=>setTimeout(resolve,170));
   const stays=what=>check(chat.offsetWidth && input.offsetWidth && doc.offsetWidth && readerFits(),what+" closed the chat");
   const all=()=>[...doc.querySelectorAll(".book-para")];
   stays("decision");
   const bars=[$("title").closest("header"),$("book-tools")].map(n=>n.getBoundingClientRect()), chatBox=chat.getBoundingClientRect(), textBox=doc.getBoundingClientRect();
   check($("title").offsetWidth>60 && $("chat-hide").offsetWidth && aligned(bars[0].left,chatBox.left) && aligned(bars[0].right,chatBox.right) &&
     aligned(bars[1].left,textBox.left) && aligned(bars[1].right,textBox.right),"each side needs its own bar");
   // Each dialog and notice stays on the side it was opened from.
   const onSide=(node,text,what)=>{
     const r=node.getBoundingClientRect(), side=(text ? doc : chat).getBoundingClientRect(), bars=(text ? $("book-tools") : $("title").closest("header")).getBoundingClientRect();
     const end=text ? side.bottom : innerHeight;
     check(r.width>200 && r.left>=side.left && r.right<=side.right && r.top>=bars.top && r.bottom<=end && Math.abs(r.left+r.right-side.left-side.right)<3,
       what+" crosses the split "+[r.left,r.right,r.top,r.bottom,side.left,side.right,bars.top,end]);
   };
   for(const id of ["book-index","book-find","book-size","book-menu"]){
     $(id).click(); await wait(); check(modal.open,id+" did not open"); onSide(modal,true,id);
     $("journal-close").click();
   }
   const point=(type,x,y)=>modal.dispatchEvent(new PointerEvent(type,{clientX:x,clientY:y,bubbles:true}));
   $("book-index").click();
   { const r=modal.getBoundingClientRect(); point("pointerdown",r.left+20,r.top+20); point("click",3,3); check(modal.open,"dragging out of a dialog closed it");
     point("pointerdown",3,3); point("click",3,3); check(!modal.open,"a click outside did not close the dialog");
     $("book-index").click(); const typed=el("textarea"); typed.value="Not sent"; pages.append(typed);
     point("pointerdown",3,3); point("click",3,3); check(modal.open,"a click outside lost typed text"); $("journal-close").click(); }
   toast("Saved. A longer notice shows how it fits the side it belongs to."); onSide($("toast"),true,"reader notice");
   check($("book-actions").hidden || $("toast").getBoundingClientRect().bottom<$("book-actions").getBoundingClientRect().top,"notice covers the review bar");
   input.click(); toast("Saved. A longer notice shows how it fits the side it belongs to."); onSide($("toast"),false,"chat notice");
   check($("toast").getBoundingClientRect().bottom<$("composer").getBoundingClientRect().top+1,"notice covers the message box");
   $("toast").hidden=true;
   $("book-index").click(); [...pages.querySelectorAll(".book-list button")].at(-1).click(); await wait();
   check(!modal.open && doc.scrollTop>0,"contents did not move the text"); stays("contents");
   $("book-find").click();
   const field=pages.querySelector("input"); field.value="a"; field.dispatchEvent(new Event("input")); await wait(); await wait();
   [...pages.querySelectorAll(".book-list button")].at(-1).click(); await wait();
   check(!modal.open,"search stayed open"); stays("search");
   all()[0].click(); stays("a tap in the text");
   $("book-menu").click();
   pages.querySelector(".draft-head:not([aria-expanded])").click(); await wait();
   check(!modal.open && !$("book-actions").hidden,"draft stayed open"); stays("draft"); if($("book-actions").textContent.includes("Done")) click($("book-actions"),"Done");
   const old=[...$("log").querySelectorAll(".view-changes")].find(n=>n.dataset.outcome);
   old.click(); await wait(); check(!modal.open && $("book-actions").textContent.includes("Done"),"earlier version not shown"); stays("earlier version"); click($("book-actions"),"Done");
   check($("book-actions").hidden && !doc.querySelector(".show-diff"),"earlier version stays in the text");
   // Reopening the reader brings the split back. Hiding the chat is remembered too.
   for(const shown of [true,false]){
     // The button that hides the chat stays on screen and brings it back.
     $("chat-hide").click(); await settled();
     if(stacked) check(barsInPlace() && readerFits(),"the folded chat");
     else { const b=$("chat-show").getBoundingClientRect();
       check(!input.offsetWidth && b.width>=40 && b.right<=$("book-index").getBoundingClientRect().left && !$("chat-hide").offsetWidth && readerFits() &&
         $("chat-show").contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2)),"no way back to the hidden chat"); }
     $(stacked ? "chat-rise" : "chat-show").click(); await settled(); stays("hiding and showing"); check($("chat-hide").title==="Hide chat" && !$("chat-show").offsetWidth,"toggle label");
     if(!shown) $("chat-hide").click();
     await settled();
     leaveReader(); await until(()=>!book.active(),"reader still open");
     await book.open(); await until(()=>book.active() && doc.querySelector(".book-para"),"reader not reopened");
     check(!!$("scroll").offsetHeight===shown && !!input.offsetWidth===(shown || stacked),"split not remembered "+shown);
   }
 };
 const leaveReader=()=>{ // As the author does it: close the pane, or use the menu of the chat's title.
   if(splitView) return $("book-exit").click();
   check(!$("book-exit").offsetWidth,"a cross in the reader's bar");
   if(!$("scroll").offsetHeight) $("chat-show").click();
   // Escape only closes what lies on top.
   $("composer").dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));
   input.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));
   check(book.active(),"Escape left the manuscript");
   $("title").click();
   check($("chat-leave").offsetHeight>=36 && $("chat-leave").textContent==="Leave manuscript","no way out of the manuscript");
   $("chat-leave").click();
   check($("chat-menu").hidden,"the menu stayed open");
 };
 const viewChanges=async row=>{ // A reply can be on screen a moment before the draft knows of it.
   $("toast").hidden=true; // Left over from an earlier check. It makes room a frame after the bar appears.
   click(row,"View changes");
   await until(reviewShown,"the change did not open"); await tick();
   if(!splitView) return;
   checkSplit();
   await checkDivider();
   leaveChat(); // The rest of the check reads without the chat.
 };
 const checkModelPanel=who=>{
   check(!modelPanel.hidden && modelPanel.dataset.agent===who &&
     modelPanel.querySelectorAll("fieldset").length===2 && modelPanel.querySelector("fieldset").classList.contains(who) &&
     [...modelPanel.querySelectorAll("legend")].every(n=>n.offsetHeight>8) &&
     !modelPanel.querySelector("input") && modelPanel.scrollWidth<=modelPanel.clientWidth+1 &&
     Math.abs(modelPanel.getBoundingClientRect().left+modelPanel.getBoundingClientRect().right-
       input.closest(".entry").getBoundingClientRect().left-input.closest(".entry").getBoundingClientRect().right)<3 &&
     modelPanel.getBoundingClientRect().right<=innerWidth+1 && modelPanel.getBoundingClientRect().top>=0,
     "the logo of "+who+" did not open both settings with its own on top");
 };
 $("who").click();
 check(modelPanel.hidden,"logo in the message box opened model settings");
 {
   // The logo unfolds into three choices in the corner of the message box. The lowest logo stands where the button was. One tap picks.
   $("toast").hidden=true; // Left over from an earlier check.
   const strip=()=>$("who-strip"), rect=n=>n.getBoundingClientRect(), log=$("scroll").scrollTop;
   await Promise.all(strip().getAnimations().map(a=>a.finished));
   const row=who=>strip().querySelector("[data-seat="+who+"]"), on=()=>[...strip().children].filter(b=>b.getAttribute("aria-checked")==="true").map(b=>b.dataset.seat).join();
   const rows=[...strip().children].map(rect), here=rect($("who")), frame=rect(strip()), box=rect(input.closest(".entry")), logos=[...strip().querySelectorAll(".face")].map(rect), firsts=[...strip().querySelectorAll("svg:first-child")].map(rect);
   check([...strip().children].map(b=>b.dataset.seat).join()==="both,"+PARTNER+",gpt" && on()===PARTNER && aligned(frame.left,box.left) && aligned(frame.bottom,box.bottom) &&
     aligned(logos[2].left,here.left) && aligned(logos[2].top,here.top) && firsts.every(r=>aligned(r.left,firsts[0].left)) && rows.every((r,i)=>r.height===discSize+6 && r.width===rows[0].width && (!i || rows[i-1].bottom+1<r.top)) && frame.top>=0 && frame.right<rect($("send")).left &&
     row("both").querySelectorAll("svg").length===2 && [...row("both").querySelectorAll("svg")].every(s=>
       aligned(rect(s).left,firsts[0].left) && aligned(rect(s).top,firsts[0].top) && getComputedStyle(s).clipPath.startsWith("polygon(")) &&
     rows[0].width===rows[0].height && logos[0].right<=rows[0].right && !strip().querySelector(".icon") &&
     [...strip().children].every(b=>[8,rect(b).width-8].every(x=>b.contains(document.elementFromPoint(rect(b).left+x,rect(b).top+rect(b).height/2)))),"choices misplaced "+JSON.stringify([frame,box,here,logos,rows,firsts,on()]));
   // The chosen row alone is grey, whatever its colour.
   const tint=who=>getComputedStyle(row(who)).backgroundColor; check(tint(PARTNER)!==tint("gpt") && tint("both")===tint("gpt"),"the choice is not marked "+[tint(PARTNER),tint("gpt")]);
   // One tap picks and closes, also on the one that is chosen.
   row("both").click();
   check(!strip() && asked==="both" && $("who").classList.contains("both") && $("send").dataset.agent==="both","both chosen");
   $("who").click(); check(on()==="both","both not marked"); row("gpt").click();
   check(!strip() && asked==="gpt" && $("who").classList.contains("gpt") && input.placeholder.includes("GPT") && Math.abs($("scroll").scrollTop-log)<2,"one chosen");
   $("who").click(); row("gpt").click(); check(!strip() && asked==="gpt","a tap on the chosen one closes");
   // A quick second tap on the logo lands on the lowest row and must not change anything.
   $("who").click(); row(PARTNER).dispatchEvent(new MouseEvent("click",{bubbles:true,detail:2}));
   check(strip() && on()==="gpt" && asked==="gpt","a double tap chose somebody"); fold();
   $("who").focus(); $("who").click(); check(document.activeElement===row("gpt"),"the keyboard does not reach the choices");
   { const down=()=>document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowDown",bubbles:true,cancelable:true})); down(); check(document.activeElement===row("both"),"the arrows do not go round"); down(); check(document.activeElement===row(PARTNER),"the arrows do not move on"); }
   document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true})); check(!strip() && document.activeElement===$("who"),"escape lost the place"); $("who").blur();
   $("who").click();
   document.body.dispatchEvent(new PointerEvent("pointerdown",{bubbles:true}));
   check(!strip() && $("who").classList.contains("gpt"),"tap outside did not close the choices");
   $("who").click();
   input.value="Note"; input.dispatchEvent(new Event("input",{bubbles:true}));
   check(!strip() && $("who").offsetWidth && !$("send").classList.contains("idle"),"choices stayed while writing");
   // The partner can also be changed with words in the box.
   $("who").click(); row(PARTNER).click();
   check(input.value==="Note" && $("who").classList.contains(PARTNER) && $("send").dataset.agent===PARTNER,"switching while writing");
   input.value=""; input.dispatchEvent(new Event("input",{bubbles:true}));
 }
 showModels(true,PARTNER);
 checkModelPanel(PARTNER);
 check(modelPanel.querySelectorAll("select").length===(PARTNER==="gemini"?3:4),"unsupported effort settings");
 $("model-done").click();
 check(modelPanel.hidden && $("who").classList.contains(PARTNER),"model panel changed recipient");
 for(const who of ["user","gpt",PARTNER]){
   const row=messageNode({id:"reader-edges-"+who,who,text:wideText,ts:plan.ts,stage:"answer",status:"ok",
     book:{at:firstPara.dataset.block,keys:[firstPara.dataset.block]}});
   $("log").append(row);
   const discussionBox=$("log").getBoundingClientRect();
   const discussionInset=beside() && discussionBox.width<=400 && !plain.matches ? 39 : inset; // A slim chat uses the phone's avatars.
   const bounds=row.querySelector(".bubble").getBoundingClientRect();
   check((plain.matches && who==="user" ? bounds.left>discussionBox.left+40 : aligned(bounds.left,discussionBox.left+discussionInset)) &&
         aligned(bounds.right,discussionBox.right-discussionInset),"reader bubble edges "+[who,discussionBox.width,discussionInset,bounds.left-discussionBox.left,discussionBox.right-bounds.right,getComputedStyle(row).gridTemplateColumns]);
   check(who==="user" ? !row.querySelector(".chat-time") : row.querySelector(".chat-time").textContent.match(/^[0-9]+ [A-Za-z]+ \d\d:\d\d$/),"old message missing date or time");
   if(who!=="user"){
     row.querySelector(".face").click();
     checkModelPanel(who);
     $("model-done").click();
   }
   row.remove();
 }
 input.value="Is this readable?"; await submit();
 await until(()=>$("log").querySelector("[data-live]"),"no live answer");
 check(!$("log").querySelector("[data-live] .meta").textContent.includes("Review") && !$("log").querySelector(".me .quoted:not(.quote)"),"live review tag");
 check(room.busy && readerFits(),"live review missing or reader overflowed");
 checkCompactEntry();
 drawLive();
 check($("log").querySelector("[data-live]"),"live message lost when drawn again");
 await until(()=>!room.busy && room.messages.at(-1).book && room.messages.at(-1).who===PARTNER,"partner review missing");
 checkCompactEntry();
 const reviewId=room.messages.at(-1).id;
 const checkTimeOnly=node=>{
   const meta=node.querySelector(".meta"), foot=node.querySelector(".foot");
   check(/^\d\d:\d\d$/.test(foot.querySelector(".chat-time").textContent) && !/\d s\b/.test(foot.textContent) &&
     !/Revision|Review|First read/.test(meta.textContent),"redundant date or stage "+meta.textContent+foot.textContent);
 };
 checkTimeOnly($("message-"+reviewId));
 check([...$("log").querySelectorAll(".msg.me")].every(n=>!n.querySelector(".chat-time")) && $("log").querySelector(".msg.me b").title,"a time on the author's own message");
 check([...$("message-"+reviewId).querySelectorAll("button")].some(b=>b.textContent==="Use feedback") && !$("message-"+reviewId).querySelector(".view-changes"),"an answer without changes "+$("message-"+reviewId).textContent);
 leaveChat();
 $("book-right").click();
 check($("log").textContent.includes("Change the adjective") && $("log").textContent.includes("Supplement noted"),"one chat for the text and everything else");
 input.value="Kept words"; activateCommand("read");
 check(input.offsetWidth && $("first-note").textContent==="Introduction" && !$("send").hidden,"first read does not name its section "+$("first-note").textContent);
 $("first-drop").click();
 check(input.value==="Kept words" && input.offsetWidth,"cancelled first read lost the words");
 input.value=""; book.composer();
 showModels(true,"gpt");
 checkModelPanel("gpt");
 const chooseSetting=(i,value)=>{
   const select=modelPanel.querySelectorAll("select")[i];
   select.value=value;
   select.dispatchEvent(new Event("change",{bubbles:true}));
 };
 chooseSetting(0,"gpt-6.2-sol");
 await until(()=>room.choices.gpt?.model==="gpt-6.2-sol","model choice not saved");
 checkModelPanel("gpt");
 check(modelPanel.querySelectorAll("select")[1].options.length===2,"efforts did not track model");
 chooseSetting(1,"high");
 await until(()=>room.choices.gpt?.effort==="high","effort not saved");
 $("model-done").click();
 check($("who").classList.contains("gpt"),"choosing a model changed the speaker");
 const originalApi=api;
 api=async (path,...args)=>{if(path.endsWith("/book-send"))throw Error("Offline");return originalApi(path,...args)};
 const wish="Use [[small|measured]] here";
 input.value=wish; input.dispatchEvent(new Event("input")); await submit();
 api=originalApi;
 check(input.value===wish && !$("send").hidden,"failed send lost the words");
 $("send").click();
 await until(()=>!room.busy && room.messages.at(-1).proposals,"no suggestion");
 check(!input.value && $("send").classList.contains("idle") && $("who").offsetWidth,"the box is not empty after sending");
 const sentCard=$("message-"+room.messages.at(-1).id);
 checkTimeOnly(sentCard);
 check(byline(sentCard)==="Sol 6.2 · high","GPT did not use selected settings");
 sentCard.querySelector(".face").click();
 checkModelPanel("gpt");
 chooseSetting(0,"");
 await until(()=>!room.choices.gpt.model && !room.choices.gpt.effort,"default model kept incompatible effort");
 check(byline(sentCard)==="Sol 6.2 · high","model switch relabeled a past turn");
 $("model-done").click();
 const checkColours=(node,who)=>{ // New words in the colour of their author, old ones faded.
   const colour=name=>{ const probe=el("i"); probe.style.color="var("+name+")"; document.body.append(probe);
     const value=getComputedStyle(probe).color; probe.remove(); return value; };
   const fresh=getComputedStyle(node.querySelector("ins")), old=getComputedStyle(node.querySelector("del"));
   check(fresh.color===colour("--"+who) && fresh.backgroundColor!=="rgba(0, 0, 0, 0)" &&
     old.color===colour("--gone") && old.textDecorationLine==="none","change colours of "+who+" "+fresh.color+" "+old.color);
 };
 // One change: its link stands in the closing row, without a list, a paragraph or a line.
 const answered=$("message-"+room.messages.at(-1).id);
 check(!answered.querySelector(".answers") && answered.querySelector(".foot .view-changes").textContent==="View changes" && !answered.querySelector(".foot").textContent.includes("¶") && !firstPara.querySelector("ins") && !reviewShown() &&
   !$("log").contains($("book-actions")),"suggestion in the chat "+answered.textContent);
 await viewChanges($("message-"+room.messages.at(-1).id));
 check(reviewShown() && barsInPlace(),"pending review not reachable from chat");
 sideMark(firstPara,3);
 checkColours(firstPara,"gpt");
 check(family(firstPara.querySelector("del"))===readerFont && family(firstPara.querySelector("ins"))===readerFont &&
   family(document.body)===textFont,"revision or chat font");
 check(firstPara.querySelector("del").textContent.trim()==="small" && $("book-actions").querySelector(".review-asked").textContent===wish,"wrong replacement");
 { // The raised half of the switch keeps its own colour.
   const raised=$("book-actions").querySelector(".review-view [aria-pressed=true]"), rest=$("book-actions").querySelector(".review-view [aria-pressed=false]").getBoundingClientRect();
   check(getComputedStyle(raised,"::before").backgroundColor!=="rgba(0, 0, 0, 0)" && $("book-actions").getBoundingClientRect().right-rest.right<12,"view switch flat or not at the right");
 }
 { // The two decisions lie on the line of the message box, clear of the switch above them.
   const [no,yes]=[...$("book-actions").querySelectorAll(".review-main button")].map(n=>n.getBoundingClientRect()), bar=$("book-actions").getBoundingClientRect();
   const above=Math.max(...[...$("book-actions").querySelectorAll(".review-nav button")].map(n=>n.getBoundingClientRect().bottom));
   check(yes.top-above>=8 && yes.left-no.right>=12 && yes.height<=44 && [...$("book-actions").querySelectorAll(".review-main button")].every(tapsBelow),"decisions too close or too tall "+[above,yes.top,no.right,yes.left,yes.height]);
   const entry=beside() ? input.closest(".entry").getBoundingClientRect() : null;
   const foot=narrow.matches ? 8 : 14, high=boxHeight;
   if(!stacked) check(aligned(innerHeight-bar.bottom,entry ? innerHeight-entry.bottom : foot) && aligned(yes.top+yes.height/2,entry ? entry.bottom-8-discSize/2 : innerHeight-foot-high/2),
     "decisions off the line of the message box "+[bar.bottom,yes.top,yes.height,innerHeight,foot,high]);
 }
 checkReadingControls();
 if(narrow.matches) check([...(stacked ? [] : ["chat-show"]),"book-size","book-find","book-menu"].every(id=>$(id).offsetWidth>=(tablet ? 52 : 44) && $(id).offsetHeight>=(tablet ? 52 : 44)),"reader buttons too small to tap");
 {
   // The way out closes a pane. With one page at a time it is in the menu of the chat.
   check(splitView===!!$("book-exit").offsetWidth,"exit in the wrong place");
   const menu=$("book-menu"), capsule=getComputedStyle(menu,"::before"), badge=getComputedStyle($("book-count"));
   check(capsule.borderRadius==="999px" && capsule.backgroundColor!=="rgba(0, 0, 0, 0)" && getComputedStyle(menu).color===badge.backgroundColor &&
     badge.color!==badge.backgroundColor && getComputedStyle($("book-size")).color!==getComputedStyle(menu).color &&
     $("book-find").getBoundingClientRect().right<=menu.getBoundingClientRect().left-5.9 && menu.scrollWidth<=menu.clientWidth+1,"drafts do not stand apart");
   const words=document.createRange(); words.selectNodeContents(menu);
   check(words.getBoundingClientRect().left>=menu.getBoundingClientRect().left+9 && words.getBoundingClientRect().right<=menu.getBoundingClientRect().right-9,"drafts squeezed against the capsule");
   if(narrow.matches && !splitView) check(aligned(innerWidth-menu.getBoundingClientRect().right,tablet ? 12 : 10),"drafts too close to the edge");
 }
 const viewing=()=>[...$("book-actions").querySelectorAll(".review-view [aria-pressed=true]")].map(n=>n.textContent).join();
 check(viewing()==="Changes","the bar should say changes are shown");
 click($("book-actions"),"Preview");
 checkReadingControls();
 check(viewing()==="Preview","the bar should say the preview is shown");
 check(firstPara.textContent==="One 🪐 measured step." && readerFits(),"preview mismatch");
 click($("book-actions"),"Changes");
 click($("book-actions"),"Accept");
 await until(()=>!firstPara.querySelector("del") && firstPara.textContent.includes("measured"),"paragraph was not accepted");
 const holder=id=>room.messages.find(m=>m.id===id || m.proposals?.some(p=>p.id===id));
 const checkOutcome=(id,accepted)=>{
   const decision=room.messages.find(m=>m.who==="system" && m.proposal===id);
   const link=$("message-"+holder(id).id).querySelector(".view-changes");
   check(link?.textContent.trim()===(accepted?"Accepted":"Discarded") &&
     link.querySelector("svg") && link.getAttribute("aria-label").includes("View changes") &&
     (!decision || !$("message-"+decision.id)),"missing or duplicate outcome for "+id);
   return link;
 };
 const edited=room.messages.findLast(m=>m.proposals), changeId=edited.proposals[0].id;
 checkOutcome(changeId,true);
 checkReadingControls();
 drawLog();
 checkOutcome(changeId,true).click();
 await until(()=>!$("book-actions").hidden,"accepted status did not reopen its change");
 check(!modal.open && /Accepted · \d\d:\d\d/.test($("book-actions").textContent) && firstPara.querySelector("ins")?.textContent.includes("measured") && firstPara.querySelector("del").textContent.includes("small") && readerFits(),
   "accepted status did not reopen its change in the text "+[$("book-actions").textContent,firstPara.textContent]);
 await settled(); click($("book-actions"),"Done");
 check($("book-actions").hidden && !firstPara.querySelector("ins,del") && firstPara.textContent.includes("measured"),"the text did not come back "+firstPara.textContent);
 // Messages of earlier versions keep the words they were about.
 const firstKey=firstPara.dataset.block, oldBook={...edited.proposals[0].book,at:firstKey,keys:[firstKey]};
 const oldEdit={id:"old",who:"gpt",text:"A more precise word.",stage:"rewrite",status:"ok",ts:edited.ts,book:oldBook,span:[6,11],
   previous:{[firstKey]:"One 🪐 small step."},revisions:{[firstKey]:"One 🪐 measured step."}};
 check(book.quoted(oldEdit).querySelector(".book-quote").textContent==="small","older quote followed accepted text");
 check(book.quoted({...oldEdit,span:null,book_quote:"small"}).querySelector(".place").textContent==="¶1" &&
   !book.quoted({book:oldBook,span:[6,14],proposal:"missing"}),"wrong version used to restore quote");
 const longSource="A long sentence. ".repeat(20)+"$x_2$";
 const longQuote=book.quoted({book_quote:longSource});
 check(longQuote.matches("details") && longQuote.textContent.endsWith("…"),"long quote covered reply");
 longQuote.open=true;
 await until(()=>longQuote.querySelector("math msub"),"expanded quote lost math");
 { // A figure opens larger. Its caption is a paragraph, too.
   const figure=doc.querySelector(".book-float[data-kind=figure]"), image=figure.querySelector("img"), viewer=$("figure-view");
   figure.scrollIntoView({block:"center"});
   await until(()=>image.complete && image.naturalWidth===800,"figure not shown");
   check(image.getBoundingClientRect().width<=figure.clientWidth+1 &&
     Math.abs(image.offsetWidth/image.offsetHeight-800/300)<.05 && fits(),"figure size");
   image.click();
   await until(()=>viewer.open && $("figure-image").offsetWidth>0,"figure not enlarged");
   check($("figure-name").textContent==="Figure B.1" && $("figure-image").getBoundingClientRect().width<=innerWidth+1 &&
     $("figure-close").offsetWidth>=36,"enlarged figure");
   $("figure-close").click();
   check(!viewer.open && doc.offsetWidth,"figure did not close");
 }
 $("book-index").click();
 check(pages.querySelectorAll(".book-list button:not(.book-expand)").length===4 && fits(),"contents");
 pages.querySelector(".book-list button").click();
 $("book-find").click(); const query=pages.querySelector(".book-query");
 query.value="measured"; query.dispatchEvent(new Event("input"));
 check(pages.querySelectorAll(".book-list button").length===1,"search draft");
 pages.querySelector(".book-list button").click();
 const part=paragraphs.at(-2);
 part.scrollIntoView();
 await tick();
 $("book-right").click();
 input.value="[[Learned estimators|measured estimators]]"; await submit();
 await until(()=>!room.busy && room.messages.at(-1).proposals,"title suggestion "+JSON.stringify([room.busy,room.messages.at(-1).text,$("send-error").textContent,input.value]));
 await viewChanges($("message-"+room.messages.at(-1).id));
 { // Older servers only acknowledge the write. Fetch the draft without repeating the decision.
   const real=api; let writes=0, reads=0;
   api=async(path,...args)=>{
     if(path.endsWith("/book-drafts")) reads++;
     const result=await real(path,...args);
     if(/\/book-(review|decision)$/.test(path)){ writes++; delete result.drafts; }
     return result;
   };
   try {
     click($("book-actions"),"Accept");
     await until(()=>!part.querySelector("del") && part.querySelector("strong")?.textContent.includes("measured"),"title not accepted");
     check(writes===1 && reads===1,"unexpected reads or duplicate decision on fallback "+[writes,reads]);
   } finally { api=real; }
 }
 const checkBookOrder=()=>{
   const wanted=room.messages.filter(m=>m.book && m.writing!=="decision").map(m=>"message-"+m.id);
   const all=[...$("log").querySelectorAll("[id^=message-]")].map(node=>node.id), order=room.messages.map(m=>"message-"+m.id);
   check(all.filter(id=>wanted.includes(id)).join()===wanted.join() && all.every((id,i)=>!i || order.indexOf(all[i-1])<order.indexOf(id)) &&
     all.length>wanted.length,"the chat lost or reordered messages");
   for(const meta of room.messages.filter(m=>m.book && m.who==="user").flatMap(m=>[...$("message-"+m.id)?.querySelectorAll(".meta") || []])){
     check(meta.textContent===NAMES.user,"extra label beside nickname "+meta.textContent);
   }
   for(const m of room.messages.filter(m=>m.book && m.writing==="decision" && holder(m.proposal)))
     checkOutcome(m.proposal,!!Object.keys(m.revisions).length);
 };
 // Another speaker sees the same conversation.
 $("book-left").click();
 checkBookOrder();
 {
   const test=turnCard({...oldEdit,id:"test-footer",steps:Array(12).fill("Check text"),secs:79});
   test.id="message-test-footer";
   $("log").append(test);
   const row=test.querySelector(".foot"), summary=row.querySelector("summary");
   const checkFooter=()=>{ // Steps, copy, reply and the time from the left, the change at the right, all on one line.
     const parts=[...row.children].filter(n=>n.checkVisibility()).map(n=>(n.matches(".steps") ? summary : n)), at=parts.map(n=>n.getBoundingClientRect());
     const names=parts.map(n=>n===summary ? "steps" : n.className.split(" ")[0]).filter(n=>n!=="hint").join();
     check(names==="steps,copy,reply,chat-time,view-changes" && at.every((b,i)=>Math.abs(b.top+b.height/2-at[0].top-at[0].height/2)<1 && (!i || b.left>=at[i-1].right-0.1)) &&
       row.scrollWidth<=row.clientWidth+1 && !row.textContent.includes("1 min"),"closing row wrapped, overlapped or clipped on "+innerWidth+" "+names+JSON.stringify(at));
     summary.scrollIntoView({block:"center"});
     if(plain.matches) for(const n of parts.slice(0,3)) check(reach(n)>=43 && n.offsetWidth>=40,"too small to tap: "+n.className+" "+[reach(n),n.offsetWidth]);
   };
   checkFooter();
   summary.click();
   book.showDecisions([{id:"kept",who:"system",proposal:"test-footer",ts:oldEdit.ts,revisions:{}}]);
   check(row.querySelector("details[open] ol").offsetHeight && row.querySelector("button.kept"),
     "updating a footer collapsed its steps");
   summary.click();
   checkFooter();
   test.remove();
 }
 const chatPane=$("scroll"), lastTurn=$("log").lastElementChild;
 const atEnd=()=>chatPane.scrollHeight-chatPane.clientHeight-chatPane.scrollTop<2;
 check(atEnd(),"reader did not open on latest message");
 const browsing=chatPane.scrollHeight-chatPane.clientHeight-$("log").offsetTop-5>=80; // A tall pane may show the whole log.
 chatPane.scrollTop=$("log").offsetTop+5;
 if(browsing) await until(()=>!stick,"could not browse older reader messages");
 const topBefore=$("message-"+reviewId).getBoundingClientRect().top;
 await swipeOn(chatPane,-100);
 await swipeOn(firstPara,100);
 await tick();
 check(stick!==browsing && (!browsing || Math.abs($("message-"+reviewId).getBoundingClientRect().top-topBefore)<2) &&
   $("who").classList.contains(PARTNER),"swipe moved older messages or changed recipient");
 leaveChat();
 $("book-right").click();
 await tick();
 check(stick!==browsing && lastTurn.isConnected && (!browsing || Math.abs($("message-"+reviewId).getBoundingClientRect().top-topBefore)<2),
   "lost chat reading position on agent switch");
 checkBookOrder();
 leaveChat();
 navigator.clipboard.writeText=async text=>copied.push(text);
 $("book-menu").click();
 const copyCount=copied.length;
 click(modal,"Copy accepted edits");
 await until(()=>copied.length>copyCount && copied.at(-1).includes("measured step."),"batch handoff");
 check(copied.at(-1).includes("\\noindent\\textbf{Part I: measured estimators for QTI.}") &&
   copied.at(-1).includes("\\emph{the \\textit{model} $x_{1}$ \\citep{example2026}}"),"handoff lost formatting");
 $("journal-close").click();
 openThread(ids[0]); await wait(ids[0]);
 check(!book.active(),"reader leaked to another chat");
 openThread(ids[1]); await wait(ids[1]);
 await until(()=>book.active() && doc.querySelector(".confirmed")?.textContent.includes("measured"),"reader draft not restored");
 // Choosing a chat shows the chat. On a phone the text waits behind it, at the old place, and the arrow leads there.
 { const front=()=>[!!input.offsetWidth,shell().classList.contains("sliding")].join(), shell=()=>doc.closest(".room"), spot=()=>JSON.parse(localStorage.getItem("reading-"+room.id));
   check(splitView ? !$("scroll").offsetHeight : book.talking() && front()==="true,false" && (doc.getBoundingClientRect().left>=innerWidth || !doc.checkVisibility({checkVisibilityCSS:true}) || !doc.contains(document.elementFromPoint(innerWidth/2,innerHeight/2))),"the chosen chat is not in front "+front());
   if(!splitView){
     check($("chat-hide").checkVisibility() && $("chat-hide").querySelector("use").getAttribute("href")==="#i-forward" && atEnd(),"no way on to the text");
     // A reload returns to the page that was on screen, whichever it was.
     const again=async()=>{ const id=room.id; openThread(ids[0]); await wait(ids[0]); openThread(id,false,"reload"); await wait(id); await until(()=>book.active() && doc.querySelector(".book-para"),"text not back after a reload"); };
     await again(); check(book.talking() && input.offsetWidth,"a reload in the chat went to the text");
     $("chat-hide").click(); await settled(); check(!book.talking() && !input.offsetWidth,"the arrow does not lead to the text"); const seen=spot().seen;
     await again(); check(!book.talking() && !input.offsetWidth && spot().seen===seen,"a reload in the text lost the page");
     openThread(ids[0]); await wait(ids[0]); openThread(ids[1]); await wait(ids[1]); $("chat-hide").click(); await until(()=>book.active() && !book.talking() && !input.offsetWidth && doc.querySelector(".book-para"),"the arrow does not work while the text is loading"); check(spot().seen===seen,"the place in the text was lost");
   }
 }
 if(!$("scroll").offsetHeight) $("book-left").click();
 checkBookOrder();
 check(atEnd(),"reopened discussion missed the most recent turn");
 leaveChat();
 // Keep the new reader open while the original chat submits a revision via its own API.
 const originalChat=room.title;
 const sibling=await api("/api/threads",{project:room.project});
 openThread(sibling.id); await wait(sibling.id);
 input.value="/revise"; await submit();
 await until(()=>book.active() && doc.querySelectorAll(".confirmed").length===2,"shared draft not loaded");
 const newParagraphs=doc.querySelectorAll(".book-para");
 $("book-right").click();
 input.value="Keep my unsent note";
 input.dispatchEvent(new Event("input"));
 leaveChat();
 $("book-menu").click();
 check($("journal-title").textContent.includes("Shared draft") && pages.textContent.includes(originalChat) &&
       $("journal-tools").textContent.includes("2 accepted changes") && fits(),"draft attribution or geometry");
 check($("book-count").hidden && !pages.querySelector("select") &&
   pages.querySelectorAll('.draft-list [data-draft="Accepted"] .draft-entry').length===2,"draft entries or controls "+pages.textContent);
 checkInlineEdits(pages);
 check(!pages.textContent.includes("A more precise word.") && !pages.textContent.includes("Is this readable?"),"shared drafts leaked the chat");
 for(const n of [0,1]){ // Each change opens in the text, also in another chat.
   pages.querySelectorAll(".draft-head")[n].click(); await settled();
   check(!modal.open && doc.querySelectorAll(".show-diff").length===1 && $("book-actions").textContent.includes("Accepted"),"a change from another chat is not shown "+n);
   $("book-menu").click(); await tick();
 }
 check(!book.comments.picked(),"nothing was selected");
 const source=await api("/api/threads/"+ids[1]+"/book",{});
 const nextKey=newParagraphs[1].dataset.block;
 await api("/api/threads/"+ids[1]+"/book-send",{draft:source.drafts.version,comments:[],seen:[nextKey,nextKey],agent:"gpt",text:"[[Next|measured]]"});
 await until(()=>pages.textContent.includes("1 pending"),"live draft not synced");
 check(!room.messages.length && fits(),"foreign chat copied or overflow");
 check(!$("book-count").hidden && $("book-count").textContent==="1" &&
   $("journal-tools").textContent.includes("Excludes pending") &&
   pages.querySelector(".draft-list section")?.dataset.draft==="Pending","pending revision not prioritized");
 $("journal-close").click();
 check(input.value==="Keep my unsent note","a change from another chat lost the note");
 input.value="";
 $("book-menu").click();
 const beforeReviewCopy=copied.length;
 click(modal,"Copy accepted edits");
 await until(()=>copied.length>beforeReviewCopy && $("journal-actions").textContent==="Copied" && $("journal-tools").textContent==="Paste into your project chat","the button does not say that it copied");
 check($("toast").hidden && fits(),"a second notice for the copy");
 {
   // A notice comes to the top of an open panel, clear of its buttons, and stays when the panel closes.
   const note=$("toast"); let over=null; note.showPopover=()=>{ over=modal.open; HTMLElement.prototype.showPopover.call(note); };
   toast("Cannot reach Roundtable. Check your VPN connection and the address.");
   const clear=()=>{ const r=note.getBoundingClientRect(); return note.matches(":popover-open") && r.top>=0 && r.bottom<=innerHeight && r.left>=0 && r.right<=innerWidth &&
     [...modal.querySelectorAll("footer button,header button")].filter(b=>b.checkVisibility()).every(b=>{ const q=b.getBoundingClientRect(); return q.bottom<=r.top || q.top>=r.bottom; }); };
   check(over===true && clear(),"a notice behind the panel or on its buttons "+[over,...Object.values(note.getBoundingClientRect().toJSON())]);
   await until(()=>$("journal-actions").textContent==="Copy accepted edits" && $("journal-tools").textContent.includes("accepted"),"the button did not come back");
   modal.close(); await until(()=>over===false,"the notice stayed where the panel was"); $("profile").click(); await tick();
   const r=note.getBoundingClientRect(), save=$("profile-dialog").querySelector(".primary").getBoundingClientRect();
   check(over===false && note.matches(":popover-open") && (save.bottom<=r.top || save.top>=r.bottom) && r.bottom<=innerHeight,"a notice on the buttons of a small window "+[save.top,save.bottom,r.top,r.bottom]);
   $("profile-dialog").close(); delete note.showPopover;
   $("book-menu").click(); await tick(); toast("Cannot reach Roundtable.");
 }
 pages.querySelector('[data-draft="Pending"] .book-row > button').click();
 check(!modal.open && newParagraphs[1].querySelector("ins") && !$("book-actions").hidden,"pending link did not open the edit");
 if(beside()) leaveChat();
 await settled(); await tick();
 {
   const notice=$("toast").getBoundingClientRect(), bar=$("book-actions").getBoundingClientRect();
   check(notice.height>0 && notice.top>=0 && notice.bottom+8<=bar.top,
     "copy confirmation overlaps review controls "+[notice.top,notice.bottom,bar.top,bar.bottom]);
   for(const button of $("book-actions").querySelectorAll("button")){
     const r=button.getBoundingClientRect();
     check(button.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)),"copy blocked "+button.textContent);
   }
 }
 click($("book-actions"),"Accept");
 await until(()=>newParagraphs[1].classList.contains("confirmed"),"could not accept sibling revision");
 const externalDecision=room.messages.at(-1);
 check(externalDecision.writing==="decision" && $("message-"+externalDecision.id)?.matches(".note"),
   "unpaired decision disappeared in the accepting chat");
 check($("book-count").hidden,"stale pending badge");
 openThread(ids[1]); await wait(ids[1]);
 await until(()=>book.active() && doc.querySelectorAll(".confirmed").length===3,"shared decision lost");
 checkOutcome(externalDecision.proposal,true);
 const paraList=()=>doc.querySelectorAll(".book-para"), countBefore=paraList().length;
 const confirmed=paraList()[0], secondText=paraList()[1].textContent, bar=$("book-actions");
 const request=async text=>{ // A request without comments. The answer holds one change.
   if(!$("scroll").offsetHeight) $("book-right").click();
   await settled();
   input.value=text; await submit();
   await until(()=>!room.busy && room.messages.at(-1).proposals && $("message-"+room.messages.at(-1).id),"no change for "+text);
   await book.sync(true); // The reply can arrive a moment before its change. The bar can open at once then.
   return room.messages.at(-1);
 };
 doc.scrollTop=0; await tick();
 const deletion=await request("[[🪐 measured |🪐 ]]");
 await viewChanges($("message-"+deletion.id));
 check(confirmed.querySelector("del").textContent.trim()==="measured" && !confirmed.querySelector("ins"),"deleted word");
 click(bar,"Preview");
 check(confirmed.textContent==="One 🪐 step." && readerFits(),"word deletion spacing or layout");
 // While a change is under review the next message is about it. The cross lets go of it and leaves the change waiting.
 $("book-right").click(); await settled();
 {
   const capsule=$("book-context"), r=capsule.getBoundingClientRect(), release=$("book-release").getBoundingClientRect();
   check(capsule.textContent==="This change" && capsule.querySelector("strong").scrollWidth<=capsule.querySelector("strong").clientWidth && r.height===36 && r.bottom+4<=input.closest(".entry").getBoundingClientRect().top && r.right<=innerWidth &&
     release.width>=40 && release.height>=44 && input.placeholder==="What should be different?","the change above the message box "+[capsule.textContent,r.height,release.width]);
   const again=await request("[[🪐 measured|🪐 careful]]");
   check($("book-count").textContent==="1" && holder(deletion.id) && confirmed.querySelector("ins")?.textContent.trim()==="careful","a further wish did not replace the change "+[$("book-count").textContent,confirmed.innerHTML]);
   { // Feedback goes without the change under review, which waits in grey. A message during a turn leaves it alone as well.
     const reply=room.messages.findLast(m=>[PARTNER,"gpt"].includes(m.who) && m.status==="ok").id, tone=()=>getComputedStyle($("book-context").querySelector("strong")).color, purple=tone(), calls=[], real=api, busy=room.busy;
     setQuote(reply,true); check(book.about()==="feedback" && tone()!==purple,"a change beside feedback");
     api=async(path,body)=>{ calls.push(body); return {}; };
     await submit(); await until(()=>calls.length===1 && !quotes.size,"feedback beside a change"); check(calls[0].feedback===reply && !calls[0].change && calls[0].targets.length===1 && !calls[0].quote,"wrong request "+JSON.stringify(calls[0]));
     check(purple!==getComputedStyle(input).color && !$("book-context").classList.contains("off") && getComputedStyle($("book-context")).backgroundColor!=="rgba(0, 0, 0, 0)","the capsule of a change is not purple");
     check(book.about()==="change" && tone()===purple,"the change did not come back "+[book.about(),tone(),purple]);
     room.busy="Working"; input.value="By the way"; await submit(); await until(()=>calls.length===2,"no interjection"); check(!calls[1].change && !calls[1].comments.length && !calls[1].feedback,"an interjection took the change along");
     room.busy=busy; api=real; drawComposer(); }
   $("book-release").click();
   check(!capsule.children.length && bar.hidden && !doc.querySelector(".fixed,ins") && $("book-count").textContent==="1" && book.active() &&
     input.placeholder.startsWith("Ask or revise"),"the cross did more than let go of the change");
   await viewChanges($("message-"+again.id));
   paraList()[1].click(); await tick();
   check(bar.hidden && !doc.querySelector(".fixed") && $("book-count").textContent==="1","a tap in the text did not put the review away");
   // A paragraph with a waiting change is decided first. Its number leads there instead of opening the text.
   marker(confirmed).click(); check(!doc.querySelector("textarea") && reviewShown() && bar.textContent.includes("Discard"),"a waiting change did not come first"); $("toast").hidden=true;
   [...doc.querySelectorAll(".book-para")].find(p=>p!==confirmed && !p.classList.contains("fixed")).click(); check(bar.hidden,"the review stays");
   if(!$("scroll").offsetHeight) $("book-right").click();
   await viewChanges($("message-"+again.id));
   click(bar,"Discard");
   await until(()=>confirmed.textContent==="One 🪐 measured step.","failed to dismiss the change");
   checkOutcome(again.proposals[0].id,false);
 }
 // Advice becomes a change. It stands above the message box, which takes a note. The change may join, split and delete paragraphs.
 $("book-left").click(); await settled();
 {
   const count=room.messages.length, other="gpt", line=$("reply-preview"), chip=line.firstElementChild, entry=input.closest(".entry"), arrow=$("send"), seat=$("who"), touch=!matchMedia("(hover: hover)").matches;
   const rect=n=>n.getBoundingClientRect(), use=()=>click($("message-"+reviewId),"Use feedback");
   // While something is to be written there are only two choices.
   const write=who=>{ seat.click(); const picks=[...$("who-strip").children], on=()=>picks.filter(b=>b.getAttribute("aria-checked")==="true").map(b=>b.dataset.seat).join(); check(picks.length===2 && on()===seat.dataset.seat && on()!==who && rect($("who-strip")).top>=0,"choice of writers "+on());
     picks.find(b=>b.dataset.seat===who).click(); check(!$("who-strip") && seat.dataset.seat===who,"writer not chosen "+seat.dataset.seat); };
   const goes=why=>check(line.offsetWidth && chip.textContent.includes("Use feedback") && !chip.classList.contains("off") && !arrow.hidden && !arrow.classList.contains("idle") && seat.offsetWidth && !seat.disabled && seat.dataset.seat===arrow.dataset.agent && arrow.dataset.agent!=="both" && input.placeholder==="Note for "+NAMES[arrow.dataset.agent]+" (optional)","feedback should go "+why+" "+JSON.stringify([chip.className,arrow.className,seat.hidden,seat.dataset.seat,arrow.dataset.agent,input.placeholder]));
   const waits=why=>check(line.offsetWidth && chip.textContent.includes("Use feedback") && chip.classList.contains("off"),"feedback should wait "+why);
   const type=text=>{ input.value=text; input.dispatchEvent(new Event("input")); };
   input.blur(); type("Stays here"); use();
   check(!modal.open && input.value==="Stays here" && (document.activeElement===input)===!touch,"feedback opened something or took the note"); goes("at once"); type(""); goes("without a word");
   { const c=rect(chip), e=rect(entry), hit=b=>b.contains(document.elementFromPoint(rect(b).left+18,rect(b).top+18));
     check(c.height===36 && Math.abs(c.left-e.left)<=1 && c.right<=e.right+1 && c.bottom+4<=e.top && c.top>=0 && hit(chip.querySelector(".unquote")),"feedback capsule misplaced "+JSON.stringify([c,e])); }
   // The writer can also be changed with words in the box. An @ calls the choices here too.
   type("Second point only"); write(other); check(arrow.dataset.agent===other && input.value==="Second point only","writer not switched"); goes("to the other");
   type("Second point @"); check($("who-strip")?.children.length===2 && $("who-strip").querySelector(".marked").dataset.seat!==other,"an @ did not offer the other writer");
   input.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true,cancelable:true})); check(!$("who-strip") && input.value==="Second point " && seat.dataset.seat===other,"Escape changed the writer"); type("");
   write(PARTNER); goes("back to the first");
   // One message at a time: a reply takes its place, and the other way round.
   setQuote(reviewId); check(chip.textContent && !chip.textContent.includes("Use feedback") && !seat.hidden && quotes.size===1,"a reply next to feedback"); use(); goes("instead of a reply");
   // Whatever comes first in the meantime leaves it waiting.
   activateCommand("read"); waits("during a first read"); check(firstRead && $("first-read").offsetWidth && rect(chip).top>=rect($("first-read")).bottom && rect($("first-drop")).bottom<=rect(chip.querySelector(".unquote")).top+1,"rows of capsules overlap");
   use(); check(!firstRead && !$("first-read").offsetWidth && input.offsetWidth,"the latest choice does not count"); goes("instead of a first read");
   activateCommand("debate"); waits("for a debate"); check($("options").offsetWidth,"no debate"); activateCommand("chat"); goes("after a debate");
   { const calls=[], real=api, busy=room.busy; api=async(path,body)=>{ calls.push(body); return {}; };
     room.busy="Working"; drawComposer(); waits("during a turn"); check(seat.offsetWidth && arrow.hidden && !$("stop").hidden,"button during a turn");
     type("One more thing"); await submit(); await until(()=>calls.length,"no interjection");
     check(!calls[0].feedback && !calls[0].change && !calls[0].comments.length && !input.value && using()===null && attachedQuote()?.use,"an interjection took the feedback along "+JSON.stringify(calls[0]));
     room.busy=busy; api=real; drawComposer(); goes("after the turn"); }
   // It belongs to the chat, not to the page with the text only.
   if(!splitView){ $("chat-hide").click(); await settled(); check(!line.offsetWidth && !seat.offsetWidth,"capsule over the text"); $("book-left").click(); await settled(); goes("back in the chat"); }
   if(touch) input.blur();
   chip.querySelector(".unquote").click(); check(line.hidden && !seat.hidden && !quotes.size && room.messages.length===count,"cancelling feedback"); check(!touch || document.activeElement!==input,"cancelling opened the keyboard");
   use(); type("Use this plan");
   const real=api; api=async(path,...rest)=>{ if(path.endsWith("/book-send")) throw Error("Offline"); return real(path,...rest); };
   await submit(); await until(()=>$("send-error").textContent==="Offline" && !arrow.disabled,"a failed start is not shown"); api=real;
   goes("after a failed start"); check(input.value==="Use this plan","a failed start lost the note");
   await submit(); await until(()=>room.messages.length>count && !input.value,"feedback not sent"); check(line.hidden && !quotes.size && !$("send-error").textContent,"feedback still attached");
 }
 await until(()=>!room.busy && room.messages.at(-1).proposals && $("message-"+room.messages.at(-1).id),"advice was not used");
 await book.sync();
 const revision=room.messages.at(-1);
 check(!modal.open && revision.who===PARTNER && room.messages.at(-2).text==="Use this plan" && !input.value,"the open chat did not write the change, or lost the note");
 { const mine=$("message-"+room.messages.at(-2).id), from=mine.querySelector(".quote.quoted"), words=mine.querySelector(".bubble"), r=n=>n.getBoundingClientRect();
   check(from?.textContent.includes("Use feedback") && r(from).bottom<=r(words).top && Math.abs(r(from).right-r(words).right)<=1 && getComputedStyle(from).whiteSpace!=="pre-wrap" && from.offsetHeight<=36,"feedback is not shown above the note"); }
 await viewChanges($("message-"+revision.id));
 check(paraList()[1].querySelector("del") && readerFits() && bar.querySelector(".review-places")?.textContent==="Use this plan1 of 3 places","three places "+bar.textContent);
 checkColours(paraList()[0],PARTNER);
 const written=bar.querySelector(".review-nav .face");
 check(written?.classList.contains(PARTNER) && written.offsetWidth && written.closest("button").title.includes(NAMES[PARTNER]),"draft has no author");
 click(bar,"Preview");
 check(paraList()[0].textContent==="Combined opening." && paraList()[1].hidden && !marker(paraList()[1]).offsetHeight &&
   paraList()[2].querySelector(".paragraph-break") && readerFits(),"preview of three places");
 // Each place can be decided on its own. The marked one is next, and the last decision can be taken back.
 { click(bar,"Changes"); const said=room.messages.length, marks=()=>[...paraList()].map((p,i)=>p.classList.contains("here") ? i : -1).filter(i=>i>=0).join(), at=()=>bar.querySelector(".review-places small")?.textContent, buttons=()=>[...bar.querySelectorAll(".review-main button")].map(b=>b.textContent || b.title).join();
   check(marks()==="0" && at()==="1 of 3 places" && buttons()==="All 3,Discard,Accept" && bar.querySelector(".review-place").textContent==="¶1" && readerFits(),"the first place is not marked "+[marks(),at(),buttons()]);
   bar.querySelector(".review-scope").click(); check(marks()==="0,1,2" && buttons()==="All 3,Discard all,Accept all" && document.activeElement===bar.querySelector(".review-scope") && readerFits(),"not all of them "+[marks(),buttons()]);
   bar.querySelector(".review-scope").click(); paraList()[1].click(); check(marks()==="1" && at()==="2 of 3 places" && buttons()==="All 3,Discard,Accept","a tap does not choose the place "+[marks(),at(),getSelection().toString().slice(0,60),getSelection().isCollapsed]);
   bar.querySelector('[title="Previous place"]').click(); await settled(); check(marks()==="0","the arrow leaves the mark behind "+marks());
   click(bar,"Accept"); await until(()=>at()==="1 of 2 places" && paraList()[0].textContent==="Combined opening.","the first place alone "+[at(),paraList()[0].textContent]); await settled();
   check(marks()==="1" && !paraList()[0].querySelector("ins,del") && paraList()[1].querySelector("del") && paraList()[2].querySelector("ins") && buttons()==="Undo the last decision,All 2,Discard,Accept" && $("book-count").textContent==="1" && readerFits(),"what waits after the first decision "+[marks(),buttons(),$("book-count").textContent]);
   click(bar,"Discard"); await until(()=>!at() && buttons()==="Undo the last decision,Discard,Accept","the last place "+[at(),buttons()]); await settled();
   check(paraList()[1].textContent===secondText && !paraList()[1].querySelector("del") && $("message-"+revision.id).querySelector(".view-changes").textContent==="View changes" && !room.messages.slice(said).some(m=>$("message-"+m.id)),"one place is left, and the chat says so");
   $("book-menu").click(); await tick(); check(pages.querySelector('[data-draft="Pending"] .draft-entry').textContent.includes("1 of 3 places left"),"Drafts does not count what is left "+pages.textContent.slice(0,200)); $("journal-close").click();
   bar.querySelector('[title="Undo the last decision"]').click(); await until(()=>at()==="1 of 2 places" && marks()==="1","the wrong tap is not undone "+[at(),marks()]); await settled();
 }
 every(bar,"Accept");
 await until(()=>paraList()[1].textContent==="The example." && paraList()[2].textContent==="Conclusion.","changes missing");
 check(paraList().length===countBefore && paraList()[0].textContent==="Combined opening." && paraList()[3].textContent==="Tiny paragraph." && readerFits(),"wrong paragraphs after the change");
 check(marker(paraList()[0]).dataset.number==="¶1" && marker(paraList()[1]).dataset.number==="¶3.1","stale numbers "+[...paraList()].slice(0,3).map(p=>marker(p).dataset.number));
 // A deleted paragraph can be brought back from Drafts.
 $("book-menu").click();
 const wholeEntry=()=>[...pages.querySelectorAll(".draft-entry")].find(row=>row.textContent.includes("Use this plan"));
 check(wholeEntry()?.closest("[data-draft]").dataset.draft==="Accepted" && wholeEntry().textContent.includes("3 places") && wholeEntry().querySelector(".draft-places").hidden && !wholeEntry().querySelector("li"),"the change is not one folded entry "+wholeEntry()?.textContent);
 wholeEntry().querySelector(".draft-head").click();
 const cutRow=[...wholeEntry().querySelectorAll("li")].find(row=>row.textContent.includes("Restore"));
 check(wholeEntry().querySelectorAll(".place-row").length===3 && cutRow?.querySelector("del") && fits(),"deletion missing from Drafts "+wholeEntry().textContent);
 // A deletion shows in its old place, and only for as long as the author looks.
 cutRow.querySelector(".place-row").click(); await settled();
 { const gone=[...doc.querySelectorAll(".book-line")].find(n=>n.querySelector("del")?.textContent.trim()===secondText.trim());
   check(!modal.open && gone && gone.previousElementSibling.contains(paraList()[0]) && $("book-actions").textContent.includes("2 of 3 places") && readerFits(),"the deleted paragraph is not in its place "+[$("book-actions").textContent,gone?.textContent]);
   click($("book-actions"),"Done"); check(!gone.isConnected && paraList().length===countBefore,"the deleted paragraph stayed"); }
 $("book-menu").click(); check(!wholeEntry().querySelector(".draft-places").hidden,"the entry folded by itself");
 click(wholeEntry(),"Restore");
 await until(()=>paraList().length===countBefore+1,"paragraph not restored");
 check(paraList()[1].textContent===secondText,"restored text differs "+paraList()[1].textContent);
 await until(()=>pages.textContent.includes("Paragraph restored") && wholeEntry().textContent.includes("Changed since then"),"what followed is not marked "+pages.textContent);
 check(![...wholeEntry().querySelectorAll("button")].some(b=>b.textContent==="Undo") && pages.querySelectorAll('[data-draft="Accepted"] .draft-entry').length>=3,"a change that others build on can be undone");
 $("journal-close").click();
 // Someone who did not write the section reads it first.
 doc.scrollTop=0; await tick();
 if(!$("scroll").offsetHeight) $("book-left").click();
 await settled();
 activateCommand("read");
 check($("first-read").classList.contains("gpt") && $("send").dataset.agent==="gpt" && !$("send").hidden && $("who").hidden,"the writer would read its own draft first");
 $("composer").dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));
 check(!firstRead && !$("first-read").offsetWidth && !$("who").hidden,"first read not cancelled in the reader");
 // Any part of the text, and a wish. Backspace takes letters first and the capsule only when no letter is left.
 activateCommand("read");
 {
   const key=k=>{ const e=new KeyboardEvent("keydown",{key:k,bubbles:true,cancelable:true}); input.dispatchEvent(e); return e.defaultPrevented; };
   const name=()=>$("first-note").textContent, rows=()=>[...pages.querySelectorAll(".book-list button")], here=name();
   input.value="Logic"; input.dispatchEvent(new Event("input"));
   check(!key("Backspace") && firstRead,"a letter took the first read away");
   $("first-note").click(); await tick();
   check($("journal").open && rows()[0].textContent.startsWith("The section in view"+here) && rows()[0].getAttribute("aria-current")==="true","parts to read "+rows().map(b=>b.textContent));
   const other=rows().find(b=>b.closest(".book-list:not(.first-parts)") && b.firstElementChild?.tagName==="SPAN" && !b.classList.contains("major") && !b.textContent.includes(here));
   const title=other.textContent.replace(/^§ [\d.]+ · /,""); other.click(); await tick();
   check(!$("journal").open && firstRead && name().startsWith(title) && input.value==="Logic","part not taken "+[title,name()]);
   doc.scrollTop=doc.scrollHeight; await new Promise(r=>setTimeout(r,200)); check(name().startsWith(title),"scrolling changed the chosen part "+name());
   doc.scrollTop=0; await new Promise(r=>setTimeout(r,200));
   $("first-note").click(); await tick(); check(rows().filter(b=>b.getAttribute("aria-current")).length===1 && !rows()[0].getAttribute("aria-current"),"the chosen part is not marked");
   rows()[0].click(); await tick(); check(name()===here,"not back to the section in view "+name());
   { const own=book.comments.picked, two=[...paraList()].slice(1,3); book.comments.picked=()=>two.map(p=>p.dataset.block);
     $("first-note").click(); await tick(); const row=rows().find(b=>b.textContent.startsWith("The paragraphs selected last"));
     check(row && /¶2–¶3(\.1)?$/.test(row.textContent),"selected paragraphs not offered "+rows().map(b=>b.textContent)); row.click(); await tick();
     check(/¶2–¶3(\.1)?$/.test(name()) && $("first-note").getBoundingClientRect().right<=$("first-drop").getBoundingClientRect().left+1,"selected paragraphs not taken "+name());
     book.comments.picked=own; $("first-note").click(); await tick(); rows()[0].click(); await tick(); }
   input.value=""; input.dispatchEvent(new Event("input")); check(key("Backspace") && !firstRead,"Backspace in the empty box keeps the first read");
   activateCommand("read"); input.value="Check the logic"; input.dispatchEvent(new Event("input"));
 }
 await submit();
 await until(()=>!room.busy && room.messages.at(-1).text==="I read this as a first step." && $("message-"+room.messages.at(-1).id),"no first read");
 check(room.messages.at(-2).text==="Check the logic" && room.messages.at(-2).wish==="Check the logic" && !input.value && !firstRead,"the wish of a first read "+[room.messages.at(-2).text,input.value,firstRead]);
 {
   const place=$("message-"+room.messages.at(-2).id).querySelector(".quoted .place");
   check(room.messages.at(-1).who==="gpt" && place.textContent===room.messages.at(-2).book.label && place.textContent.startsWith("Introduction"),"first read without its place "+place?.textContent);
   doc.scrollTop=doc.scrollHeight; await tick(); place.click(); await settled(); await tick();
   check(paraList()[0].getBoundingClientRect().bottom>docTop() && (beside() || !input.offsetWidth),"the place does not lead to the text");
 }
 { // A suggestion of an earlier version, for whole paragraphs.
   const [a,b]=[3,4].map(i=>paraList()[i]), before=[a,b].map(p=>p.textContent);
   doc.scrollTop=0; await tick();
   const old=await api("/api/test-old",{at:paraList()[2].dataset.block,to:a.dataset.block,texts:["Old one.","Old two."]});
   await until(()=>$("book-count").textContent==="1" && $("message-"+old.id),"older suggestion not shown");
   $("book-menu").click(); pages.querySelector('[data-draft="Pending"] .draft-head').click(); pages.querySelector('[data-draft="Pending"] .place-row').click();
   if(beside()) leaveChat();
   await settled(); await tick();
   check(doc.querySelectorAll(".fixed").length===2 && reviewShown() && a.querySelector("ins") && readerFits(),"older suggestion not under review");
   checkReadingControls();
   click(bar,"Preview"); check(a.textContent==="Old two.","older suggestion preview "+a.textContent);
   click(bar,"Discard"); await until(()=>a.textContent===before[0] && bar.hidden,"older suggestion not discarded");
   checkOutcome(old.id,false);
 }
 // Several changes: count, step through and continue after each decision.
 {
   const one=await request("[[Combined|Joined]]");
   doc.scrollTop+=tinyNow().getBoundingClientRect().top-docTop()-80; await tick();
   const two=await request("[[Tiny|Small]]");
   const place=()=>bar.querySelector(".review-place")?.textContent || "";
   await viewChanges($("message-"+two.id));
   if(splitView) await tick(); // Let the review bar reflow after closing the chat.
   check(place().startsWith("2 of 2") && $("book-count").textContent==="2" && readerFits(),"change counter "+place());
   checkReadingControls();
   const step=label=>bar.querySelector('[aria-label="'+label+'"]').click();
   step("Next change"); check(place().startsWith("1 of 2") && !place().includes("edited"),"next change "+place());
   checkReadingControls();
   step("Previous change"); check(place().startsWith("2 of 2"),"previous change");
   step("Previous change");
   input.value="Not sent yet";
   click(bar,"Discard");
   await until(()=>$("book-count").textContent==="1","first decision");
   check(bar.hidden && input.value==="Not sent yet","moved on with an unsent note");
   checkOutcome(one.proposals[0].id,false);
   input.value="";
   await refresh();
   check(overview.waiting.some(item=>item.kind==="changes" && item.count===1),"pending change not in the waiting list");
   const target=tinyNow();
   leaveReader();
   if(narrow.matches) showSide(true);
   todo("changes").click();
   await until(()=>book.active() && target.isConnected===false && !bar.hidden,"waiting row did not open the change");
   check(!place().includes(" of ") && doc.querySelector(".fixed ins"),"single change shows a counter");
   await until(()=>room && !room.busy,"idle");
   // Leave two changes, decide the first, and expect the second.
   $("book-right").click(); await settled(); $("book-release").click();
   doc.scrollTop=0; await tick();
   const third=await request("[[Combined|Joined]]");
   check($("book-count").textContent==="2","two changes again");
   await viewChanges($("message-"+third.id));
   check(place().startsWith("1 of 2"),"reading order "+place());
   click(bar,"Discard");
   await until(()=>$("book-count").textContent==="1" && !bar.hidden && doc.querySelector(".fixed ins"),"did not continue with the next change");
   // Beside the text a decision does not need to close the chat.
   if(splitView){ $("book-right").click(); checkSplit(); }
   click(bar,"Discard");
   await until(()=>$("book-count").hidden && bar.hidden,"last decision");
   if(splitView) await checkStaying();
   await refresh();
   check($("waiting").hidden,"waiting list kept a decided change");
 }
 if(splitView){ // The header stays, except in a slim window without the chat.
   const slim=narrow.matches && !beside() && !stacked, shown=node=>getComputedStyle(node).visibility==="visible";
   doc.scrollTop=0; await tick(); doc.scrollTop=40; await tick(); doc.scrollTop=300; await tick();
   await until(()=>shown($("book-tools"))!==slim && ($("book-strip").offsetWidth>0 && shown($("book-strip")))===slim,"header while reading on");
   doc.scrollTop-=40;
   await until(()=>shown($("book-tools")) && barsInPlace(),"header did not return");
 }
 if(stacked){ // While the chat is folded, a change shows itself in the text, and the arrow says when an answer waits.
   if(!beside()){ $("chat-rise").click(); await settled(); }
   check($("chat-hide").querySelector("use").getAttribute("href")==="#i-down" && !$("chat-rise").offsetWidth,"arrow to fold the chat");
   leaveChat(); await settled(); doc.scrollTop=0; await tick();
   const rise=$("chat-rise"), bar=$("book-actions"), key=doc.querySelector(".book-para").dataset.block;
   const ask=text=>api("/api/threads/"+room.id+"/book-send",{draft:room.draft_version,comments:[],seen:[key,key],agent:"gpt",text});
   const drop=async()=>{ await until(()=>!room.busy && !bar.querySelector(":disabled"),"still busy"); click(bar,"Discard"); await until(()=>$("book-count").hidden && bar.hidden,"not discarded"); };
   check(barsInPlace() && !reviewShown() && !rise.className && rise.title==="Show chat","folded chat");
   input.value="Half a thought"; grow();
   await ask("[[Combined|Joined]]"); await until(()=>!$("book-count").hidden && !room.busy,"no change came"); await tick();
   check(!reviewShown() && rise.classList.contains("gpt") && rise.title==="Show chat · new answer from GPT" && input.value==="Half a thought" && !$("book-context").children.length,"a change got between the author and the message");
   input.value=""; input.dispatchEvent(new Event("input",{bubbles:true}));
   await until(reviewShown,"the change did not show itself"); await tick();
   check(doc.scrollTop===0 && !rise.className && doc.querySelector(".fixed ins") && $("book-context").textContent==="This change" && barsInPlace(),"the change moved the page or left the arrow lit "+[doc.scrollTop,rise.className]);
   check(bar.getBoundingClientRect().bottom<=rise.getBoundingClientRect().top && $("book-context").getBoundingClientRect().right<rise.getBoundingClientRect().left,"arrow, capsule and review bar overlap");
   toast("Saved. A longer notice shows how it stays clear of the review bar."); await tick();
   check($("toast").getBoundingClientRect().bottom<=bar.getBoundingClientRect().top-8,"notice covers the review bar"); $("toast").hidden=true;
   click(bar,"¶"+bar.querySelector(".review-place").textContent.split("¶")[1]); await tick(); await drop();
   await ask("[[Combined|Joined]]"); await until(reviewShown,"a change with an empty message box"); await drop();
   await ask("Is this readable?"); await until(()=>rise.classList.contains("news") && !room.busy,"the arrow does not tell of an answer"); check(!reviewShown(),"an answer without a change");
   const last=room.messages.at(-1).id;
   rise.click(); await settled(); await tick();
   check(beside() && !rise.className && $("message-"+last).getBoundingClientRect().bottom<=$("composer").getBoundingClientRect().top+1,"the new answer is not in view");
   // With real movement: the card slides, the text and the message box stand still, also at the end of the text and when
   // the author changes direction half way.
   { const shell=doc.closest(".room"), reduced=matchMedia, still=reduced("(prefers-reduced-motion: reduce)").matches && watch("(prefers-reduced-motion: reduce)").matches, card=$("book-card"), entry=input.closest(".entry");
     matchMedia=watch;
     const all=[...doc.querySelectorAll(".book-para")], line=()=>all.find(p=>p.getBoundingClientRect().top>doc.getBoundingClientRect().top+20) || all.at(-1), usual=card.offsetHeight;
     for(const where of [0,.5,1]){
       doc.scrollTop=where*(doc.scrollHeight-doc.clientHeight); await tick();
       const p=line(), y=p.getBoundingClientRect().top, box=entry.getBoundingClientRect().top, stays=what=>check(Math.abs(p.getBoundingClientRect().top-y)<.5 && aligned(entry.getBoundingClientRect().top,box),what+" moved the text at "+where+" "+[y,p.getBoundingClientRect().top,box,entry.getBoundingClientRect().top]);
       $("chat-hide").click(); stays("folding"); check(still || shell.classList.contains("sinking") && card.offsetHeight===usual && doc.getBoundingClientRect().bottom===innerHeight,"the card does not slide down");
       await tick(); stays("the card on its way down");
       if(where===.5) check(still || card.getBoundingClientRect().top>innerHeight-usual+5,"the card stands still");
       else await settled();
       stays("the folded card"); const from=card.offsetHeight ? card.getBoundingClientRect().top : innerHeight;
       $("chat-rise").click(); stays("raising"); check(still || shell.classList.contains("rising") && card.getBoundingClientRect().top<=from+1 && card.getBoundingClientRect().top>=from-60,"the card jumps on its way "+[from,card.getBoundingClientRect().top]);
       await settled(); stays("the raised card"); check(beside() && barsInPlace() && aligned(card.offsetHeight,usual),"the card did not arrive");
     }
     check(!document.getAnimations().some(a=>a.effect.target===card),"a movement was left behind"); matchMedia=reduced;
     // A comment on words near the foot of the text opens clear of the card, and of the message box while that is folded.
     for(const low of [false,true]){
       if(low){ leaveChat(); await settled(); }
       doc.scrollTop=0; await tick();
       const foot=(low ? entry : card).getBoundingClientRect().top, p=all.findLast(p=>p.getBoundingClientRect().bottom<foot-6), r=document.createRange(); r.selectNodeContents(p);
       check(p,"no paragraph above the card"); book.comments.open({text:"",...book.comments.pick(r)},r.getBoundingClientRect());
       const b=$("comment-box"); await until(()=>b.offsetHeight && b.getBoundingClientRect().bottom<=foot && b.getBoundingClientRect().top>=doc.getBoundingClientRect().top,"the comment is covered "+low+" "+[b.getBoundingClientRect().top,b.getBoundingClientRect().bottom,foot]);
       book.comments.finish(); check(b.hidden && !room.comments.length,"an empty comment was kept"); }
     $("chat-rise").click(); await settled(); }
   // Hidden on a wide screen means folded on an upright one, and the other way round.
   leaveChat(); await settled();
 }
 if(narrow.matches && !splitView){
   const shell=doc.closest(".room"), strip=$("book-strip"), shown=node=>getComputedStyle(node).visibility==="visible";
   leaveChat(); await settled();
   doc.scrollTop=0; await tick();
   const line=doc.querySelectorAll(".book-para")[3];
   for(const y of [40,140,300]){
     doc.scrollTop=0; void doc.offsetHeight;
     const from=line.getBoundingClientRect().top;
     doc.scrollTop=y;
     check(aligned(from-line.getBoundingClientRect().top,doc.scrollTop),"bars moved the text at "+y);
     await tick();
   }
   await until(()=>shell.classList.contains("bars-away") && !shown($("book-tools")) && shown(strip),"header stayed while reading on");
   check(strip.textContent.includes("¶") && $("book-left").offsetWidth && $("book-right").offsetWidth,"position strip or speakers missing");
   doc.scrollTop-=40;
   await until(()=>!shell.classList.contains("bars-away") && shown($("book-tools")) && barsInPlace(),"header did not return");
   doc.scrollTop+=80;
   await until(()=>shown(strip),"header did not hide again");
   strip.click();
   await until(()=>shown($("book-tools")),"strip tap did not return the header");
   // The chat follows the finger from the left, where the arrow in the reader points. Stopping half way changes nothing.
   check($("chat-show").querySelector("use").getAttribute("href")==="#i-back" && $("chat-hide").querySelector("use").getAttribute("href")==="#i-forward","arrows between text and chat");
   const y=doc.scrollTop, point=x=>({clientX:x,clientY:300,identifier:1});
   const touch=(node,type,x,wait)=>node.dispatchEvent(Object.assign(new Event(type,{bubbles:true,cancelable:true}),
     {touches:type==="touchend"?[]:[point(x)],changedTouches:[point(x)]}));
   const from=60;
   matchMedia=watch; // With the real movement from here on.
   touch(line,"touchstart",from); touch(line,"touchmove",from+30); touch(line,"touchmove",from+90);
   check(shell.classList.contains("sliding") && aligned($("scroll").getBoundingClientRect().right,90) && doc.getBoundingClientRect().left>0 &&
     aligned($("composer").getBoundingClientRect().left,0) && shown(doc),"chat does not follow the finger");
   {
     const pill=$("book-pill").getBoundingClientRect().width, full=input.closest(".entry").getBoundingClientRect().width;
     const show=$("chat-show").getBoundingClientRect(), name=$("book-index").getBoundingClientRect(), header=$("title").closest("header").getBoundingClientRect();
     check(aligned(header.right,90) && show.width>=44 && name.left>=show.right-1,"headers overlap during a swipe "+[header.right,show.left,show.right,name.left]);
     check(aligned(pill,discSize+6+(full-discSize-6)*90/shell.clientWidth),"message box does not follow the finger "+[pill,full]);
   }
   await new Promise(r=>setTimeout(r,120));
   touch(line,"touchend",from+90);
   await settled();
   check(!shell.classList.contains("discuss") && !input.offsetWidth &&
     getComputedStyle(doc).transform==="none" && Math.abs(doc.scrollTop-y)<1,"cancelled swipe changed the reader");
   checkReadingControls();
   touch(line,"touchstart",from); touch(line,"touchmove",from+30); touch(line,"touchmove",innerWidth-40);
   await new Promise(r=>setTimeout(r,120));
   touch(line,"touchend",innerWidth-40); await settled();
   check(shell.classList.contains("discuss") && input.offsetWidth && getComputedStyle($("scroll")).transform==="none","long swipe did not open the chat");
   await swipeOn($("scroll"),-100);
   checkReadingControls();
 }
 // Applied edits leave the handoff but stay in the history.
 {
   const handoff=copied.length;
   $("book-menu").click();
   const accepted=pages.querySelectorAll('[data-draft="Accepted"] .draft-entry').length;
   click(modal,"Copy accepted edits");
   await until(()=>copied.length>handoff,"final handoff");
   $("journal-close").click();
   // The project's editor applies them while this page stays open.
   const before=$("book").innerText.replace(/\s+/g," "), at=doc.scrollTop;
   await api("/api/test-land",{text:copied.at(-1)});
   await book.sync(true);
   check($("book").innerText.replace(/\s+/g," ")===before,"applied edits changed the open text");
   check(Math.abs(doc.scrollTop-at)<3,"applied edits moved the reader "+[at,doc.scrollTop]);
   $("book-menu").click();
   const group=name=>pages.querySelector('[data-draft="'+name+'"]');
   check(accepted && !group("Accepted") && !group("Source changed") && $("journal-actions").querySelector("button").disabled && fits(),
     "applied edits still wait for a handoff "+[accepted,pages.innerText]);
   const fold=group("Earlier").querySelector(".draft-group"), rest=()=>group("Earlier").querySelector(".draft-entry")?.offsetHeight;
   check(!rest() && /^Earlier · \d+$/.test(fold.textContent.trim()) && fold.offsetHeight>=44,"earlier changes are not folded "+fold.textContent); fold.click(); check(rest() && fits(),"earlier changes do not unfold");
   const paper=[...group("Earlier").querySelectorAll(".draft-entry")].filter(n=>n.textContent.includes("In the paper"));
   check(paper.length && paper.every(n=>![...n.querySelectorAll("button")].some(b=>b.textContent==="Undo")),"applied edits are not marked "+group("Earlier").textContent);
   paper[0].querySelector(".draft-head").click(); paper[0].querySelector(".place-row")?.click(); await settled();
   check(!modal.open && doc.querySelector(".show-diff") && $("book-actions").textContent.includes("In the paper") && !$("book-actions").textContent.includes("Undo"),"applied edit cannot be looked up in the text "+$("book-actions").textContent);
   leaveReader();
   await api("/api/test-land",{text:""});
   const real=api; let loads=0;
   api=(path,...args)=>{ if(path.endsWith("/book")) loads++; return real(path,...args); };
   try { await Promise.all([book.open(),book.open()]); } finally { api=real; }
   check(loads===1,"opening the same manuscript twice requested "+loads+" copies");
 }
 leaveReader();
 check(!book.active() && $("log").textContent.includes("Is this readable?"),"the chat lost what was said about the text");
 {
   // The ordinary chat keeps the arrow to the text. Computers have their own pane buttons.
   const arrow=$("chat-hide"), r=arrow.getBoundingClientRect();
   check(!!r.width===!splitView,"arrow to the text in an ordinary chat");
   if(r.width){
     check(arrow.title==="Back to text" && arrow.querySelector("use").getAttribute("href")==="#i-forward" && r.width>=44 && r.height>=44 &&
       arrow.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)) && Math.abs(centerY(arrow)-centerY($("title")))<1 &&
       (!narrow.matches || Math.abs(innerWidth-(arrow.querySelector("svg").getBoundingClientRect().right-2)-tip)<1),"arrow placement");
     input.value="A line begun without the text"; arrow.click();
     await until(()=>book.active() && doc.querySelector(".book-para"),"arrow did not open the text");
     check(!input.offsetWidth,"the arrow should show the text, not the chat");
     // One message box: what is typed stays, with the text or without it.
     $("book-right").click(); await until(()=>input.offsetWidth,"chat not open");
     check(input.value==="A line begun without the text" && !$("book-line").offsetHeight,"the message was lost on the way to the text");
     leaveReader();
     check(!book.active() && input.value==="A line begun without the text","the message was lost on the way back");
     input.value=""; grow();
   }
 }
 // One chat with the text open or closed. The box says who answers, and each chat remembers it.
 {
   const link=[...$("log").querySelectorAll(".view-changes")].at(-1);
   check(link?.dataset.outcome,"decisions unknown without the text");
   link.click(); await until(()=>book.active() && $("book-actions").textContent.includes("Done"),"a change in the chat did not open the text"); await settled(); click($("book-actions"),"Done");
   ask("both"); $("chat-show").click(); await settled();
   if(!$("scroll").offsetHeight){ $("chat-hide").click(); await settled(); $("chat-show").click(); await settled(); }
   check($("who").classList.contains("both") && input.placeholder==="Discuss with both…" && !document.getAnimations().some(m=>m.effect.getTiming().duration===1000),"both logos did not meet in the box");
   input.value="What do you both think?"; grow(); check($("send").dataset.agent==="both","arrow for both");
   const count=room.messages.length; await submit();
   await until(()=>!room.busy && room.messages.length>=count+3,"no two answers");
   const pair=room.messages.slice(-2).map(m=>$("message-"+m.id));
   check(room.messages.slice(-2).map(m=>m.who).sort().join()===["gpt",PARTNER].sort().join() && pair.every(n=>[...n.querySelectorAll("button")].some(b=>b.textContent==="Use feedback") && !n.querySelector(".view-changes")),"both should only discuss the text");
   check(pair.every(n=>[...n.querySelectorAll(".foot button")].filter(b=>b.offsetWidth).every(b=>b.offsetHeight>=(plain.matches ? 36 : 26) && b.getBoundingClientRect().right<=innerWidth)) && readerFits(),"closing row of an answer");
   activateCommand("plan"); await tick();
   check(book.active() && $("options").offsetWidth && input.placeholder==="What should the plan cover?" && $("who").hidden && !$("send").hidden && readerFits() &&
     [...document.querySelectorAll("input[name=author]")].every(n=>n.checkVisibility()),"a plan next to the text");
   $("clear-mode").click(); check(book.active() && !$("options").offsetWidth && $("who").offsetWidth,"plan not cancelled");
   const quoted=room.messages.at(-1).id; setQuote(quoted); check(!$("reply-preview").hidden && readerFits(),"reply next to the text"); setQuote(null);
   openThread(ids[0]); await wait(ids[0]); ask("gpt");
   openThread(ids[1]); await wait(ids[1]); await until(()=>book.active() && doc.querySelector(".book-para"),"text not reopened");
   check(asked==="gpt" && $("who").classList.contains("gpt"),"a chat did not open with GPT"); leaveReader();
   openThread(ids[0]); await wait(ids[0]);
   check(asked==="gpt" && $("who").classList.contains("gpt") && input.placeholder==="Message GPT · / for commands","the other chat did not open with GPT");
   toast("Copied. A long notice should leave the assistant and send buttons reachable."); await tick();
   check($("toast").getBoundingClientRect().bottom <= $("composer").getBoundingClientRect().top, "notice covers ordinary chat controls");
   checkCompactBox(); openThread(ids[1]); await wait(ids[1]); checkCompactBox();
   $("toast").hidden=true;
 }
 // Comments on any words. They are sent together and decided one by one.
 // The author changes a paragraph by hand: in place, without a model, and out of the chat's way.
 const checkEditing=async paras=>{
   const own=$("book-pages"), area=$("book-actions"), rect=n=>n.getBoundingClientRect(), field=()=>own.querySelector("textarea"), line=n=>paras()[n].parentElement, acts=()=>own.querySelector(".hand-acts"), keys=()=>[...acts()?.children||[]].map(b=>b.textContent).join();
   const type=text=>{ field().value=text; field().dispatchEvent(new Event("input")); }, tapText=n=>{ getSelection().removeAllRanges(); paras()[n].click(); };
   if(!splitView && input.offsetWidth){ $("chat-hide").click(); await settled(); }
   const n=[...paras()].findIndex(p=>p.textContent.length>40 && !p.querySelector("math,.tex-preview,a,sup")), words=()=>paras()[n].textContent.replace(/\s+/g," ").trim(), before=words(), height=rect(paras()[n]).height, count=room.messages.length, cards=$("log").childElementCount;
   paras()[n].scrollIntoView({block:"center"}); await tick(); const at=rect(paras()[n]).top;
   { const r=rect(marker(paras()[n])); check(marker(paras()[n]).contains(document.elementFromPoint(r.left+12,r.top+12)) && r.width<200 && (narrow.matches || getComputedStyle(marker(paras()[n])).cursor==="pointer"),"the number cannot be tapped"); }
   marker(paras()[n]).click(); await tick();
   check(field()?.value===before && Math.abs(rect(field()).height-height)<=3 && Math.abs(rect(field()).top-at)<=2 && keys()==="Cancel,Save" && (document.activeElement===field())===matchMedia("(hover: hover)").matches && getComputedStyle(field()).fontFamily===getComputedStyle(paras()[n]).fontFamily,
     "editing in place "+JSON.stringify([field()?.value===before,rect(field()).height,height,rect(field()).top-at,keys(),document.activeElement.className,getComputedStyle(field()).fontFamily===getComputedStyle(paras()[n]).fontFamily]));
   // Cancel and Save are small, and stand at the right end of the number's line, clear of the text and of each other.
   const hits=(node,x,y)=>node.contains(document.elementFromPoint(x,y)), save=()=>acts().lastElementChild, sees=node=>{ const r=rect(node); return hits(node,r.left+r.width/2,r.top+r.height/2); };
   { const [a,b]=[...acts().children].map(rect), row=rect(marker(paras()[n])), text=rect(field());
     check(area.hidden && a.height<=38 && b.left-a.right>=8 && Math.abs(b.right-text.right)<=1 && b.bottom<=text.top && Math.abs(a.top+a.bottom-row.top-row.bottom)<=3 && rect(marker(paras()[n])).height<=48 && hits(field(),b.left+9,text.top+4) && [...acts().children].every(sees),
       "Cancel and Save "+JSON.stringify([a,b,row,text])); }
   // In a long paragraph they stay in sight, below the top bar or at the top of what the keyboard leaves.
   { type(Array(14).fill(before).join(" ")); const page=document.documentElement.style, edge=()=>rect(doc).top+(narrow.matches && !beside() ? parseFloat(getComputedStyle(doc.closest(".room")).getPropertyValue("--head")) : 0);
     doc.scrollTop+=rect(field()).top-rect(doc).top+rect(field()).height/2; await tick(); await tick();
     check(rect(field()).top<rect(doc).top && Math.abs(rect(marker(paras()[n])).top-edge())<=2 && [...acts().children].every(sees) && !doc.closest(".room").classList.contains("bars-away"),"the buttons scrolled away "+JSON.stringify([rect(field()).top,rect(marker(paras()[n])).top,edge()]));
     page.setProperty("--above","150px"); await tick(); check(Math.abs(rect(marker(paras()[n])).top-rect(doc).top-150)<=1 && sees(save()),"the keyboard pushed the buttons out of sight"); page.removeProperty("--above");
     type(before); paras()[n].scrollIntoView({block:"center"}); await tick(); }
   // Selecting inside it is no comment, and a tap elsewhere closes it while nothing changed.
   field().focus(); field().select(); document.dispatchEvent(new Event("selectionchange")); await new Promise(f=>setTimeout(f,520)); check($("comment-box").hidden,"selecting while editing opens a comment");
   tapText(n+1); check(!field() && !acts() && !line(n).className.includes("unsaved"),"an untouched paragraph stays open");
   // What was typed survives a tap elsewhere, a comment, the chat and a new draft from another device.
   marker(paras()[n]).click(); type(before+" By hand."); check(rect(field()).height>height-1,"the field does not grow"); tapText(n+1); check(field(),"a tap threw the words away");
   if(!splitView){ $("chat-show").click(); await settled(); check(!acts().checkVisibility({checkVisibilityCSS:true}) || !sees(save()),"the buttons cover the chat"); $("chat-hide").click(); await settled(); check(field()?.value===before+" By hand." && keys()==="Cancel,Save","the chat closed the editor"); }
   marker(paras()[n+1]).click(); check(own.querySelectorAll("textarea").length===1 && line(n).classList.contains("unsaved") && line(n+1).classList.contains("editing"),"two editors, or the first one lost"); click(acts(),"Cancel");
   check(!field() && !acts(),"cancel"); marker(paras()[n]).click(); check(field().value===before+" By hand." && !line(n).classList.contains("unsaved"),"unsaved words lost");
   { const stored="unsaved-"+room.project; type(before+" By hand."); check(localStorage.getItem(stored)?.includes("By hand."),"a reload would lose the words"); type(before); check(!localStorage.getItem(stored),"the browser keeps words that nobody typed"); type(before+" By hand."); }
   field().focus(); field().setSelectionRange(4,4); await book.sync(true); { const y=field(); check(y?.value===before+" By hand.","reloading lost the words"); }
   // Escape keeps changed words. Without a change it closes the paragraph, and never the manuscript.
   const esc=()=>field().dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true})); esc(); check(field(),"Escape threw the words away");
   type(" "); check(keys()==="Cancel,Delete" && acts().querySelector(".danger"),"an empty paragraph "+keys()); type(before); esc(); check(!field() && book.active(),"Escape does not close");
   // Nothing is saved that breaks the LaTeX, and the words stay.
   marker(paras()[n]).click(); type(before+" {"); click(acts(),"Save"); await until(()=>!$("toast").hidden && $("toast").textContent.startsWith("Check {"),"broken LaTeX was accepted"); check(field()?.value.endsWith("{") && !acts().querySelector(".primary").disabled,"a refused text was lost");
   // It is saved also while a model answers, and stays out of the chat.
   const busy=room.busy; room.busy="Working"; type(before+" By hand."); click(acts(),"Save"); await until(()=>!field() && words()===before+" By hand.","not saved "+$("toast").textContent); room.busy=busy;
   await until(()=>room.messages.length===count+1,"no record"); check(!acts() && !line(n).classList.contains("unsaved") && room.messages.at(-1).hand && $("log").childElementCount===cards && !$("log").textContent.includes("by hand"),"the edit went into the chat");
   $("book-menu").click(); const row=pages.querySelector('[data-draft="Accepted"] .book-row'); check(row?.textContent.includes(marker(paras()[n]).dataset.number),"not in Drafts "+pages.textContent.slice(0,200)); check(row.textContent.includes("Edited by hand"),"no entry for an edit by hand");
   row.querySelector(".draft-head").click(); await settled(); check(paras()[n].querySelector("ins")?.textContent.includes("By hand") && paras()[n].dataset.by==="user" && !$("book-actions").hidden,"the edit by hand is not shown "+paras()[n].textContent);
   // Undone, it is gone from the text. Saved again, the rest goes on as before.
   click($("book-actions"),"Undo"); await until(()=>words()===before && $("book-actions").hidden,"the edit by hand was not undone "+$("toast").textContent);
   marker(paras()[n]).click(); type(before+" By hand."); click(acts(),"Save"); await until(()=>!field() && words()===before+" By hand.","not saved again "+$("toast").textContent); await until(()=>room.messages.at(-1).hand,"no second record");
   // If the paragraph changed elsewhere, both versions stay in sight.
   marker(paras()[n]).click(); type("My words."); const b=paras()[n].dataset.block, path=room.messages.at(-1).book.path;
   const source=room.messages.at(-1).revisions[b]; await api("/api/threads/"+room.id+"/book-edit",{path,at:b,was:source,text:before}); await until(()=>!field() && words()===before,"the other change did not arrive");
   check(line(n).classList.contains("unsaved"),"my words were lost"); marker(paras()[n]).click(); check(field().value===before && own.querySelector(".hint.by-hand").textContent.includes("My words."),"the two versions");
   tapText(n+1); check(!field() && line(n).classList.contains("unsaved"),"looking at both threw my words away"); marker(paras()[n]).click(); check(own.querySelector(".hint.by-hand")?.textContent.includes("My words."),"my words are gone"); click(acts(),"Cancel"); check(!own.querySelector(".by-hand,.hand-acts,.editing") && !line(n).classList.contains("unsaved"),"traces of the editor"); check(!localStorage.getItem("unsaved-"+room.project),"words left in the browser");
 };
 const checkComments=async paras=>{
   const box=$("comment-box"), notes=$("book-notes"), list=$("comment-list"), rect=n=>n.getBoundingClientRect();
   const spot=(node,text)=>{ // The first place of these words.
     const walk=document.createTreeWalker(node,NodeFilter.SHOW_TEXT);
     while(walk.nextNode()){ const i=walk.currentNode.data.indexOf(text); if(i>=0) return [walk.currentNode,i]; }
     throw Error("no words "+text);
   };
   const words=(from,text,to=from,end=text)=>{
     const range=document.createRange(), [a,i]=spot(from,text), [b,j]=spot(to,end);
     range.setStart(a,i); range.setEnd(b,j+end.length); return range;
   };
   const choose=async range=>{
     doc.scrollTop+=range.getBoundingClientRect().top-rect(doc).top-150; await tick();
     getSelection().removeAllRanges(); getSelection().addRange(range);
     if(!handsOn) doc.dispatchEvent(new PointerEvent("pointerup",{bubbles:true,pointerType:"mouse"}));
     await until(()=>!box.hidden,"no comment window for the selected words");
     await tick();
   };
   const field=()=>box.querySelector("textarea");
   const type=text=>{ field().value=text; field().dispatchEvent(new Event("input")); };
   const inside=()=>{
     const r=rect(box), side=box.classList.contains("in-list") ? rect(list) : box.classList.contains("over-chat") || !splitView ? {left:0,right:innerWidth,top:0,bottom:innerHeight} : rect(doc);
     return r.left>=side.left-1 && r.right<=side.right+1 && r.top>=side.top && r.bottom<=side.bottom+1 && box.scrollWidth<=box.clientWidth+1 &&
       [...box.querySelectorAll(".comment-acts button")].every(b=>{ const k=rect(b); return k.height>=40 && b.contains(document.elementFromPoint(k.left+k.width/2,k.top+k.height/2)); });
   };
   const write=async (text,range)=>{
     await choose(range);
     check(inside(),"comment window cut off "+JSON.stringify(rect(box)));
     type(text); click(box,"Save");
     await until(()=>box.hidden && room.comments.some(c=>c.text===text),"comment not saved");
     await tick();
   };
   const P=paras(), marks=()=>[...CSS.highlights.get("comment")];
   if(beside()) $("chat-hide").click();
   await settled();
   const first=words(P[1],"Background 0");
   await choose(first);
   check(box.querySelector(".comment-quote").textContent.includes("Background 0") && box.querySelector(".primary").disabled &&
     (document.activeElement===field())===!handsOn,"a new comment window");
   const r=rect(box), at=first.getBoundingClientRect();
   check(at.bottom<=r.top+1 || at.top>=r.bottom-1,"the comment window covers its words");
   if(handsOn && !splitView) check(getComputedStyle(P[1].closest(".room").querySelector(".composer")).visibility==="hidden" && innerHeight-r.bottom===8,"logos around the comment window");
   // Copying still takes the marked words while nothing is typed.
   { const copy=()=>{ const e=new ClipboardEvent("copy",{clipboardData:new DataTransfer(),bubbles:true,cancelable:true}); field().dispatchEvent(e); return e.clipboardData.getData("text/plain"); };
     check(copy()==="Background 0","copying the marked words "+copy()); type("x"); check(copy()==="","copying took more than the field"); type(""); }
   box.querySelector(".comment-delete").click();
   check(box.hidden && !room.comments.length,"an empty comment was kept");
   // A comment that could not be saved comes back with everything typed.
   { const real=window.fetch; await choose(words(P[1],"Background 0")); type("Not lost");
     window.fetch=(url,...rest)=>String(url).includes("book-comment") ? Promise.reject(new TypeError("offline")) : real(url,...rest);
     click(box,"Save"); await until(()=>!box.hidden && box.querySelector(".problem").textContent,"no word about the failed save");
     window.fetch=real;
     check(field().value==="Not lost" && !room.comments.length && box.querySelector(".comment-quote").textContent.includes("Background 0"),"a failed save lost the comment");
     box.querySelector(".comment-delete").click(); check(box.hidden,"the window did not close"); }
   await write("Shorter, please",words(P[1],"Background 0"));
   check(marks().length===1 && marks()[0].toString()==="Background 0" && getSelection().isCollapsed,"mark in the text");
   // A tap on the mark opens the comment. A tap elsewhere keeps the new wording.
   { const m=marks()[0].getBoundingClientRect(), put={bubbles:true,clientX:m.left+m.width/2,clientY:m.top+m.height/2};
     P[1].dispatchEvent(new MouseEvent("click",put)); await tick();
     check(!box.hidden && field().value==="Shorter, please" && inside() && CSS.highlights.get("comment-open").size===1,"the mark does not open its comment");
     type("Make this shorter"); P[3].click();
     await until(()=>box.hidden && room.comments[0].text==="Make this shorter","a tap outside lost the text"); }
   await write("Join these two",words(P[2],"Background 1",P[3],"Background 2"));
   check(room.comments[1].parts.length===2 && marks().length===3,"one comment on two paragraphs "+marks().length);
   await write("Why is this here?",words(P[4],"Background 3"));
   await write("One too many",words(P[5],"Background 4"));
   if(splitView) $("chat-show").click(); else $("book-right").click();
   await settled();
   const seat=$("who"), arrow=$("send"), entry=input.closest(".entry");
   check(notes.textContent==="4 comments" && !notes.classList.contains("off") && !$("book-context").textContent && input.placeholder==="Note for "+NAMES[arrow.dataset.agent]+" (optional)","comments above the message box "+notes.textContent);
   check(seat.offsetWidth && !arrow.hidden && !arrow.disabled && !arrow.classList.contains("idle") && rect(arrow).right<=rect(entry).right && rect(input).bottom<=rect(seat).top && input.scrollWidth<=input.clientWidth+1 &&
     [...entry.querySelectorAll(".buttons button")].filter(b=>b.offsetWidth).length===2 && rect(notes).height===36 && rect(notes).bottom+4<=rect(entry).top,"the message box with comments");
   // The model button names who writes, and hands over to the other one, also with words in the box. Both can give feedback.
   await tick(); await tick(); // A notice moves up when the capsules make the message box taller.
   { const was=arrow.dataset.agent, other=everyone.find(who=>who!==was), swap=()=>{ const next=everyone.find(who=>who!==seat.dataset.seat); seat.click(); check($("who-strip").children.length===3,"comments leave three choices"); $("seat-"+next).click(); check(!$("who-strip"),"choices stayed"); };
     check(seat.dataset.seat===was && was!=="both","who writes the change");
     input.value="x"; grow(); swap(); await settled(); await tick();
     check(seat.dataset.seat===other && arrow.dataset.agent===other && !arrow.hidden && notes.textContent==="4 comments" && input.placeholder==="Note for "+NAMES[other]+" (optional)","the comments did not go to the other partner");
     input.value=""; grow(); swap(); await settled(); await tick(); check(arrow.dataset.agent===was,"not back with the first partner");
     seat.click(); $("seat-both").click(); await tick();
     check(arrow.dataset.agent==="both" && seat.classList.contains("both") && input.placeholder==="Feedback from both · note optional" && arrow.title==="Ask for feedback from both" && !notes.classList.contains("off") && input.scrollWidth<=input.clientWidth+1 && input.clientHeight<=(plain.matches ? 44 : 40) && !arrow.classList.contains("idle"),"both and the comments "+JSON.stringify([input.placeholder,arrow.title,input.clientHeight]));
     ask(was); }
   check(getComputedStyle(notes).backgroundColor!=="rgba(0, 0, 0, 0)","the capsule of the comments is not purple");
   // Feedback goes alone. The comments wait in grey, and a tick brings them back.
   { const reply="stand-in"; room.messages.push({id:reply,who:"gpt",status:"ok",stage:"answer",text:"Shorten the opening.",ts:1});
     setQuote(reply,true); await tick(); check(book.about()==="feedback" && notes.classList.contains("off") && notes.textContent==="4 comments" && rect($("reply-preview")).bottom<=rect(notes).top,"comments beside feedback");
     setQuote(null); check(!notes.classList.contains("off") && book.about()==="comments","comments did not come back");
     setQuote(reply); check(!notes.classList.contains("off") && book.about()==="comments" && !$("reply-preview").firstElementChild.classList.contains("off"),"a reply goes with the comments");
     setQuote(reply,true); notes.click(); await tick(); const box=()=>list.querySelector(".tick"); check(box().getAttribute("aria-checked")==="false","a waiting comment looks chosen");
     box().click(); await tick(); check(!quotes.size && $("reply-preview").hidden && book.about()==="comments" && !notes.classList.contains("off") && box().getAttribute("aria-checked")==="true","a tick did not bring the comments back"); room.messages.pop(); }
   const rows=()=>[...list.querySelectorAll("li")];
   check(rows().length===4 && rect(list).top>=0 && rect(list).left>=rect(entry).left-1 && rect(list).right<=rect(entry).right+1 && rect(list).bottom<=rect(notes).top &&
     list.scrollWidth<=list.clientWidth+1 && rows().every(l=>l.offsetHeight>=52),"list of comments");
   // A cross deletes its own comment only, and that can be undone. The manuscript stays open.
   const extra=()=>room.comments.find(c=>c.text==="One too many"), written=extra().ts;
   rows()[3].querySelector(".drop").click(); await tick();
   check(rows()[3].textContent.includes("Comment deleted") && notes.textContent==="3 comments" && book.active(),"deleting one comment");
   click(rows()[3],"Undo"); await until(()=>room.comments.length===4 && rows()[3].textContent.includes("One too many"),"undo");
   await until(()=>extra() && extra().ts!==written,"the undo was not saved"); // Its news would bring the comment back for a moment.
   rows()[3].querySelector(".drop").click(); await until(()=>room.comments.length===3,"not deleted again");
   for(const n of [0,1,2]) rows()[n].querySelector(".tick").click();
   check(arrow.classList.contains("idle") && seat.offsetWidth,"an arrow without comments to send");
   for(const n of [0,1]) rows()[n].querySelector(".tick").click(); check(notes.textContent==="2 of 3 comments","leaving one out");
   rows()[2].querySelector(".tick").click(); check(notes.textContent==="3 comments","taking it in again");
   rows()[0].querySelector(".comment-text").click(); await tick();
   check(field().value==="Make this shorter" && document.activeElement===field() && inside() && book.active(),"editing in the chat "+JSON.stringify(rect(box)));
   type("Make it shorter"); click(box,"Save"); await until(()=>box.hidden && rows()[0].textContent.includes("Make it shorter"),"edit in the chat not saved");
   notes.click(); check(list.hidden,"list stayed open");
   check(book.comments.picked()?.every(k=>doc.querySelector('[data-block="'+k+'"]')),"the selected paragraphs are not kept "+book.comments.picked());
   // A first read stands above the comments. They stay behind for now, and its cross removes only the first read.
   { activateCommand("read"); await tick();
     firstReadFits(["gpt",PARTNER].find(seat=>$("first-read").classList.contains(seat)));
     const top=rect($("first-read")), low=rect(notes), taps=rect($("first-drop"));
     check(top.bottom+8<=low.top && low.bottom+4<=rect(entry).top && low.top-taps.bottom>=8 && notes.classList.contains("off") && notes.textContent==="3 comments","first read above the comments "+[top.bottom,low.top,low.bottom,taps.bottom,notes.className,notes.textContent]);
       toast("A notice above the capsules, long enough to take two lines on a small phone."); await tick();
     check(rect($("toast")).bottom<=top.top,"a notice covers the first read "+[rect($("toast")).bottom,top.top]); $("toast").hidden=true;
     check(document.elementFromPoint(low.left+20,low.top-4)?.closest("button")!==notes,"the comments reach up to the first read");
     $("first-drop").click(); await tick();
     check(!$("first-read").offsetWidth && !notes.classList.contains("off") && notes.textContent==="3 comments" && book.active() && input.offsetWidth,"the cross took more than the first read"); }
   // Both give feedback first. Nothing changes, the comments wait in grey, and the feedback that is used takes them along.
   if(innerWidth<innerHeight) {
     const was=seat.dataset.seat, pair=()=>room.messages.slice(-2), use=n=>[...$("message-"+pair()[n].id).querySelectorAll("button")].find(b=>b.textContent==="Use feedback");
     const ticks=()=>[...list.querySelectorAll(".tick")], on=()=>ticks().filter(b=>b.getAttribute("aria-checked")==="true").length, waits=()=>notes.classList.contains("off") && notes.textContent==="3 comments";
     ask("both"); await submit(); await until(()=>!room.busy && pair().every(m=>m.stage==="paired_answer" && m.status==="ok"),"no feedback from both "+$("send-error").textContent); await tick(); await tick();
     const sent=$("message-"+room.messages.at(-3).id);
     check(sent.querySelector(".sent-comments summary").textContent==="3 comments" && !sent.querySelector(".bubble") && use(0) && use(1) && !pair().some(m=>m.answers || m.proposals) && room.comments.every(c=>c.state==="open"),"feedback from both");
     check(waits() && arrow.classList.contains("idle") && input.placeholder==="Discuss with both…" && book.about()!=="comments","comments go twice "+[notes.className,input.placeholder]);
     notes.click(); await tick(); check(on()===0 && [...list.querySelectorAll("em")].filter(n=>n.textContent==="Both gave feedback").length===3,"waiting comments");
     ticks()[1].click(); await tick(); check(on()===3 && !notes.classList.contains("off"),"one tick did not bring them back "+on());
     ticks()[1].click(); await tick(); check(on()===2,"no way to leave one out"); ticks()[0].click(); ticks()[2].click(); await tick(); check(waits(),"still going"); notes.click();
     // Written anew, a comment goes again.
     { const c=room.comments[0], old=c.text; c.text="Other words"; room.comments=[...room.comments]; book.comments.reset(); book.comments.draw(); check(notes.textContent==="1 of 3 comments","a new wording was not offered "+notes.textContent); c.text=old; book.comments.draw(); check(waits(),"back to the old words"); }
     use(1).click(); await tick();
     check(book.about()==="feedback" && !notes.classList.contains("off") && notes.textContent==="3 comments" && !$("reply-preview").firstElementChild.classList.contains("off") && seat.dataset.seat==="gpt" && input.placeholder==="Note for GPT (optional)" && readerFits(),"feedback without its comments "+[notes.textContent,notes.className,input.placeholder]);
     seat.click(); check($("who-strip").children.length===2,"both cannot write"); fold();
     notes.click(); await tick(); ticks()[2].click(); await tick(); check(on()===2 && quotes.size && notes.textContent==="2 of 3 comments","leaving one out took the feedback away"); ticks()[2].click(); await tick(); check(on()===3,"not back"); notes.click();
     input.value=""; grow(); await submit(); ask(was);
   } else await submit();
   await until(()=>!room.busy && room.messages.at(-1).answers,"no answer to the comments "+$("send-error").textContent);
   await tick();
   const reply=$("message-"+room.messages.at(-1).id), mine=$("message-"+room.messages.at(-2).id), answers=()=>[...reply.querySelectorAll(".answers li")];
   check(!mine.querySelector(".bubble") && mine.querySelector(".sent-comments summary").textContent==="3 comments" && room.title==="Make it shorter","sent comments "+room.title);
   check(answers().map(l=>l.textContent).join("|")==="1Make it shorterView changes|2Join these twoView changes" && answers().every(l=>getComputedStyle(l).borderTopWidth==="0px") && reply.querySelector(".accept-all") &&
     !reply.textContent.includes("<<<") && answers().every(l=>l.offsetHeight>=44 && l.scrollWidth<=l.clientWidth+1),"changes for each comment "+answers().map(l=>l.textContent));
   mine.querySelector("summary").click();
   check(mine.querySelectorAll("li").length===3 && mine.scrollWidth<=mine.clientWidth+1,"sent comments do not open");
   // An answer settles a comment. A tap on it in the bubble opens it again.
   check(!notes.offsetWidth && room.comments.length===2 && room.comments.every(c=>c.state==="changed"),"the answered comment is still there "+room.comments.map(c=>c.state));
   mine.querySelectorAll("li button")[2].click(); await tick();
   { const box=$("comment-box"), again=()=>room.comments.find(c=>c.text==="Why is this here?");
     check(again()?.state==="open" && box.offsetWidth && box.querySelector("textarea").value==="Why is this here?" && notes.textContent==="1 comment" && !notes.classList.contains("off"),"the answered comment did not open again "+notes.textContent);
     await until(()=>again().ts,"the reopened comment was not saved");
     box.querySelector(".comment-delete").click(); await until(()=>!again(),"the reopened comment stays"); await tick();
     if(!list.hidden) notes.click(); await tick();
     check(!notes.offsetWidth && room.comments.length===2,"comments after deleting the reopened one "+notes.textContent); }
   click(answers()[0],"View changes"); await settled(); await tick();
   const bar=$("book-actions"), asked=()=>bar.querySelector(".review-asked");
   check(asked()?.textContent==="Make it shorter" && bar.textContent.includes("1 of 2") && readerFits() && P[1].querySelector("ins").textContent.trim()==="Setting" &&
     [...bar.querySelectorAll("button")].every(b=>b.scrollWidth<=b.clientWidth+1),"review of one comment "+[bar.textContent,readerFits(),P[1].querySelector("ins")?.textContent,...[...bar.querySelectorAll("button")].filter(b=>b.scrollWidth>b.clientWidth+1).map(b=>b.textContent)]);
   bar.querySelectorAll(".review-step")[1].click(); await tick();
   // Up and down through the places of one comment, also after scrolling by hand.
   { const row=bar.querySelector(".review-places"), [up,down]=row.querySelectorAll(".review-step"), at=()=>row.querySelector("small").textContent;
     const seen=p=>rect(p).top>=rect(doc).top-1 && rect(p).top<rect(bar).top, low=rect(bar.querySelector(".review-view"));
     check(asked().textContent==="Join these two" && at()==="1 of 2 places" && doc.querySelectorAll("ins").length===2,"two places of one comment "+row.textContent);
     check([up,down].every(b=>rect(b).width>=40 && rect(b).height>=40 && b.contains(document.elementFromPoint(rect(b).left+20,rect(b).top+20))) && rect(up).right<=rect(down).left+1 &&
       rect(up).left>=rect(asked()).right && rect(down).right<=rect(bar).right && low.top-rect(down).bottom>=(matchMedia("(hover: none)").matches ? 8 : 0),"arrows misplaced "+JSON.stringify([rect(up),rect(down),low]));
     down.click(); await tick(); check(at()==="2 of 2 places" && seen(P[3]),"the second place is out of sight "+at());
     up.click(); await tick(); check(at()==="1 of 2 places" && seen(P[2]),"not back to the first place "+at());
     up.click(); await tick(); check(at()==="2 of 2 places","no way round "+at());
     const rests=()=>new Promise(r=>setTimeout(r,200)); // The place in view is worked out once the text rests.
     doc.scrollTop=doc.scrollHeight; await rests();
     if(rect(P[3]).bottom<rect(doc).top){ check(at()==="2 of 2 places","scrolling lost the place "+at()); up.click(); await tick(); check(at()==="2 of 2 places" && seen(P[3]),"up passes over the last place "+at()); }
     doc.scrollTop=doc.scrollHeight; await rests(); doc.scrollTop=0; await rests(); check(at()==="1 of 2 places","the number does not follow the text "+at());
     down.click(); await tick(); click(bar,"Preview"); await tick(); const kept=bar.querySelector(".review-places small").textContent; click(bar,"Changes"); await tick();
     check(kept==="2 of 2 places" && bar.querySelector(".review-places small").textContent===kept,"the views show different places "+kept);
     bar.querySelectorAll(".review-places .review-step")[0].click(); await tick();
     asked().click(); await tick(); check(seen(P[2]) && bar.querySelector(".review-places small").textContent==="1 of 2 places","the comment does not lead to its place"); }
   {
     const real=api, requests=[];
     api=(path,...args)=>{ if(/\/book-(review|drafts)$/.test(path)) requests.push(path.split("/").pop()); return real(path,...args); };
     try {
       every(bar,"Accept");
       book.composer();
       check(bar.querySelector(".review-main .primary:disabled")?.textContent==="Saving…","missing decision feedback");
       await until(()=>bar.textContent.includes("Discard") && asked().textContent==="Make it shorter" || bar.hidden,"not accepted");
       check(requests.join()==="book-review","extra draft reads after review "+requests);
     } finally { api=real; }
   }
   // A comment whose words are gone stays and says so.
   { const real=room.comments; room.comments=[...real,{...real[0],id:"0123456789ab",state:"open",text:"On old words",parts:[{key:real[0].parts[0].key,span:[0,9],text:"Gone from the text"}]}];
     if(!$("scroll").offsetHeight) $("book-right").click(); await settled(); notes.click(); await tick();
     const old=rows().find(l=>l.textContent.includes("On old words"));
     check(old?.querySelector("em")?.textContent==="The marked text has changed" && rows().filter(l=>l.textContent.includes("has changed")).length===1,"no word about the changed text "+rows().map(l=>l.textContent));
     room.comments=real; notes.click(); book.comments.draw(); }
   check(room.comments.length===1 && P[2].textContent.startsWith("Setting 1") && P[3].textContent.startsWith("Setting 2"),"one decision for both places");
   // Accepted by mistake: Drafts has it as one entry, shows both places in the text, and Undo brings the changes back.
   { const entry=()=>[...pages.querySelectorAll(".draft-entry")].find(n=>n.textContent.includes("Join these two")), at=()=>bar.querySelector(".review-places small")?.textContent, count=room.messages.length;
     const words=[P[2],P[3]].map(p=>p.textContent), says=text=>until(()=>bar.textContent.includes(text),"the bar does not say "+text+" but "+bar.textContent);
     const openEntry=async n=>{ $("book-menu").click(); await tick(); if(entry().querySelector(".draft-places").hidden) entry().querySelector(".draft-head").click(); entry().querySelectorAll(".place-row")[n].click(); await settled(); await tick(); };
     $("book-menu").click(); await tick();
     check(entry()?.closest("[data-draft]").dataset.draft==="Accepted" && entry().textContent.includes("2 places") && entry().querySelector(".draft-places").hidden && fits(),"one entry for the change "+pages.textContent);
     entry().querySelector(".draft-head").click();
     check([...entry().querySelectorAll(".place-row")].every(b=>b.offsetHeight>=44 && b.querySelector("ins") && b.querySelector("strong").textContent.startsWith("¶")) && entry().querySelectorAll(".place-row").length===2 && fits(),"places of the change "+entry().textContent);
     $("journal-close").click(); await openEntry(1); await says("Done");
     check(!modal.open && doc.querySelectorAll(".show-diff").length===2 && [P[2],P[3]].every(p=>p.querySelector("ins") && p.querySelector("del")) && at()==="2 of 2 places" && bar.textContent.includes("Accepted") && !bar.textContent.includes("Discard") && readerFits(),
       "an accepted change in the text "+[bar.textContent,at(),doc.querySelectorAll(".show-diff").length]);
     bar.querySelectorAll(".review-step")[0].click(); await tick(); check(at()==="1 of 2 places","no way up in an earlier change");
     click(bar,"Done"); check([P[2],P[3]].every((p,i)=>p.textContent===words[i] && !p.querySelector("ins,del")) && room.messages.length===count,"looking changed the text");
     await openEntry(0); P[1].click(); check(!P[2].querySelector("ins"),"a tap elsewhere does not put it away");
     await openEntry(1); await says("Undo"); click(bar,"Undo"); await says("Discard");
     check(P[2].querySelector("ins") && P[3].querySelector("ins") && asked().textContent==="Join these two" && at()==="2 of 2 places" && room.comments.length===2 && readerFits(),"undo did not bring the changes back "+[bar.textContent,at(),room.comments.length,$("toast").textContent]);
     check(answers()[1].querySelector(".view-changes").textContent==="View changes" && room.messages.length===count+1 && !$("message-"+room.messages.at(-1).id),"the chat does not show that it waits again "+answers()[1].textContent);
     every(bar,"Accept"); await until(()=>room.comments.length===1 && P[2].textContent===words[0] && P[3].textContent===words[1],"not accepted again");
     await until(()=>answers()[1].querySelector(".view-changes").textContent==="Accepted","the chat does not show the second decision");
     // From the list it is a single tap.
     $("book-menu").click(); await tick(); click(entry(),"Undo"); await until(()=>!modal.open && bar.textContent.includes("Discard") && asked().textContent==="Join these two","undo in Drafts "+bar.textContent);
     // One place accepted and the other discarded: the comment is settled, and chat and Drafts say how much was taken over.
     click(bar,"Accept"); await until(()=>bar.querySelector('[title="Undo the last decision"]') && asked().textContent==="Join these two","the second place is not left"); check(room.comments.length===2,"the comment is settled too early");
     click(bar,"Discard"); await until(()=>answers()[1].querySelector(".view-changes").textContent==="Accepted 1 of 2" && room.comments.length===1,"a part is not counted "+answers()[1].textContent);
     $("book-menu").click(); await tick(); check(entry().textContent.includes("1 of 2 places") && fits(),"Drafts does not count the part "+entry().textContent);
     click(entry(),"Undo"); await until(()=>!modal.open && bar.querySelector(".review-scope") && asked().textContent==="Join these two" && room.comments.length===2 && at()?.endsWith("of 2 places"),"the parts do not wait again "+bar.textContent);
     every(bar,"Accept"); await until(()=>room.comments.length===1 && P[2].textContent===words[0],"not accepted the third time"); await tick(); }
   if(bar.hidden){ if(!$("scroll").offsetHeight) $("book-right").click(); await settled(); click(answers()[0],"View changes"); await settled(); }
   click(bar,"Discard"); await until(()=>bar.hidden,"not discarded");
   check(room.comments.find(c=>c.text==="Make it shorter").state==="open" && P[1].textContent.startsWith("Background 0") && marks().length===1,"the comment is not open again");
   if(!$("scroll").offsetHeight) $("book-right").click();
   await settled();
   check(answers().map(l=>l.querySelector(".view-changes").textContent).join()==="Discarded,Accepted" && !reply.querySelector(".accept-all"),"outcomes in the chat "+answers().map(l=>l.textContent));
   // Comments written while a model works can be sent at once. All changes come together, after the last answer.
   { const chatOn=async()=>{ if(!$("scroll").offsetHeight){ (splitView ? $(stacked ? "chat-rise" : "chat-show") : $("book-right")).click(); await settled(); } }, textOn=async()=>{ if(!splitView && $("scroll").offsetHeight){ $("chat-hide").click(); await settled(); } };
     const onward=()=>api("/api/test-onward",{}), about=text=>[...list.querySelectorAll("li")].find(l=>l.textContent.includes(text))?.querySelector("em")?.textContent, find=text=>room.comments.find(c=>c.text===text), notesOf=async f=>{ if(list.hidden) notes.click(); await tick(); const found=f(); book.comments.fold(); return found; };
     await chatOn(); await notesOf(()=>list.querySelector(".tick").click()); check(arrow.classList.contains("idle"),"the first comment stays for later");
     await textOn(); await write("Set 4",words(P[5],"Background 4")); await chatOn();
     check(notes.textContent==="1 of 2 comments" && !arrow.classList.contains("idle"),"one comment to send "+notes.textContent); const said=room.messages.length; await submit();
     await until(()=>room.busy && find("Set 4").state==="sent" && $("stop").offsetWidth && !arrow.offsetWidth,"no answer runs");
     await textOn(); await write("Set 5",words(P[6],"Background 5")); await write("Set 6",words(P[7],"Background 6")); await chatOn();
     check(room.busy && !notes.classList.contains("off") && notes.textContent==="2 of 3 comments" && input.placeholder==="Note for "+NAMES[arrow.dataset.agent]+" (optional)" && arrow.title==="Send next" && [$("stop"),arrow].every(b=>b.offsetWidth && b.contains(document.elementFromPoint(rect(b).left+rect(b).width/2,rect(b).top+rect(b).height/2))) && rect(arrow).left-rect($("stop")).right===12 && rect(seat).right<rect($("stop")).left && readerFits(),"new comments cannot be sent during an answer "+[notes.textContent,input.placeholder,arrow.title]);
     await submit(); await until(()=>find("Set 5").queued && find("Set 6").queued && !arrow.offsetWidth && $("stop").offsetWidth,"the comments are not next in line "+$("send-error").textContent);
     check(room.messages.length===said+2 && room.messages.at(-1).comments.length===2 && !$("send-error").textContent && notes.textContent==="1 comment","what was sent "+notes.textContent);
     check((await notesOf(()=>[about("Set 4"),about("Set 5"),list.querySelectorAll(".drop").length])).join()==="Being answered,Next in line,1","where the comments stand");
     await onward(); await until(()=>room.messages.at(-1).batch && find("Set 4").held,"no first answer"); await tick(); await tick();
     const cards=()=>room.messages.filter(m=>m.batch).map(m=>$("message-"+m.id));
     check(room.busy && cards().length===1 && !cards()[0].querySelector(".view-changes,.answers") && cards()[0].querySelector(".with-others").textContent==="Waits for the others" && cards()[0].querySelector(".foot").scrollWidth<=cards()[0].querySelector(".foot").clientWidth+1,"the first change is offered on its own "+cards()[0].textContent);
     check($("book-count").hidden && bar.hidden && P[5].textContent.startsWith("Background 4") && !doc.querySelector(".show-diff") && !$("chat-rise").className,"the first change came up before the others");
     check((await notesOf(()=>[about("Set 4"),about("Set 5")])).join()==="Change ready. Comes with the others,Being answered","where the comments stand after the first answer");
     $("book-menu").click(); await tick(); check(!pages.querySelector('[data-draft="Pending"]') && ![...pages.querySelectorAll(".draft-entry")].some(n=>n.textContent.includes("Set 4")),"Drafts shows a change that waits for others"); $("journal-close").click();
     await onward(); await until(()=>!room.busy && cards().length===2 && !$("book-count").hidden,"no second answer"); await chatOn(); await tick();
     const lines=()=>[...cards()[1].querySelectorAll(".answers li")], every=()=>cards()[1].querySelector(".accept-all");
     check($("book-count").textContent==="3" && !cards()[0].querySelector(".with-others,.view-changes,.answers") && lines().map(l=>l.querySelector("span").textContent+l.querySelector("button").textContent).join()==="Set 4View changes,Set 5View changes,Set 6View changes" && !cards()[1].querySelector(".answers b") && every() && !every().disabled,
       "the changes do not come together "+[$("book-count").textContent,cards().map(n=>n.textContent)]);
     click(lines()[0],"View changes"); await until(()=>!bar.hidden && P[5].querySelector("ins"),"the first of them does not open"); await settled();
     check(/1 of 3|1\/3/.test(bar.textContent) && readerFits(),"the others are not next to it "+bar.textContent);
     await chatOn(); every().click(); await until(()=>[5,6,7].every(n=>P[n].textContent.startsWith("Setting "+(n-1))) && room.comments.length===1 && $("book-count").hidden,"not accepted together "+$("toast").textContent);
     await until(()=>lines().every(l=>l.querySelector(".view-changes").textContent==="Accepted") && !every(),"outcomes of the batch "+cards()[1].textContent);
     // A suggestion that was never decided, and whose paragraph then went another way, is a thing of the past.
     const act=(name,body)=>api("/api/threads/"+room.id+"/"+name,body), entryOf=text=>[...pages.querySelectorAll(".draft-entry")].find(n=>n.textContent.includes(text));
     await textOn(); await write("Set 7",words(P[8],"Background 7")); await chatOn(); await submit(); await until(()=>room.busy,"not sent"); await onward();
     await until(()=>!room.busy && $("book-count").textContent==="1","no suggestion for Set 7"); const was7=P[8].textContent, part7=find("Set 7").parts[0], change7=find("Set 7").change;
     await act("book-edit",{path:find("Set 7").path,at:part7.key,was:part7.text===was7 ? part7.text : room.messages.at(-1).proposals[0].previous[part7.key],text:"Written by hand."});
     await until(()=>P[8].textContent.trim()==="Written by hand." && $("book-count").hidden,"not edited by hand");
     $("book-menu").click(); await tick();
     check(entryOf("Set 7")?.closest("[data-draft]").dataset.draft==="Earlier" && entryOf("Set 7").textContent.includes("Replaced by a newer change") && !pages.querySelector('[data-draft="Source changed"]'),"an old suggestion asks for attention "+entryOf("Set 7")?.closest("[data-draft]").textContent);
     click(entryOf("Edited by hand"),"Undo"); await until(()=>P[8].textContent===was7 && $("book-count").textContent==="1","the suggestion is not back"); $("journal-close").click();
     await act("book-review",{changes:[change7],accept:false,draft:room.draft_version}); await until(()=>$("book-count").hidden && find("Set 7").state==="open","not discarded"); await chatOn();
     // Instead of deciding on a change, the author talks on and turns the answer into a new one. It takes the place of the first.
     { await submit(); await until(()=>room.busy,"Set 7 not sent again"); await onward(); await until(()=>!room.busy && $("book-count").textContent==="1" && find("Set 7").state==="changed","no change to talk about"); await tick();
       const before=room.messages.at(-1), old=before.proposals[0], link=()=>$("message-"+before.id).querySelector(".view-changes");
       link().click(); await until(()=>!bar.hidden && P[8].querySelector("ins"),"the first change does not open"); await settled(); await chatOn();
       check($("book-context").textContent.includes("This change"),"no change to talk about in the message box"); $("book-release").click(); input.value="Is that right?"; input.dispatchEvent(new Event("input")); await submit();
       await until(()=>!room.busy && room.messages.at(-1).text==="It is.","no answer"); await tick(); check(link().textContent==="View changes" && $("book-count").textContent==="1","talking decided about the change");
       link().click(); await until(()=>!bar.hidden && P[8].querySelector("ins"),"the first change is gone"); await settled(); await chatOn();
       click($("message-"+room.messages.at(-1).id),"Use feedback"); await submit(); await until(()=>room.busy,"feedback not sent"); await onward();
       await until(()=>!room.busy && room.messages.at(-1).proposals && link().textContent==="Replaced","the first change still waits "+link().textContent+$("send-error").textContent); await tick();
       const next=room.messages.at(-1).proposals[0]; check(next.replaces.join()===old.id && find("Set 7").change===next.id && find("Set 7").state==="changed" && $("book-count").textContent==="1","one change for the comment "+JSON.stringify([next.replaces,find("Set 7"),$("book-count").textContent]));
       check(!bar.hidden && bar.textContent.includes("Set 7") && P[8].querySelector("ins").textContent.includes("Chosen") && !P[8].textContent.includes("Setting"),"the new change is not under review "+bar.textContent+P[8].textContent.slice(0,80));
       link().click(); await until(()=>bar.textContent.includes("Replaced by a newer change"),"the first change cannot be looked up "+bar.textContent); await settled(); check(readerFits(),"the bar does not fit"); await chatOn();
       $("book-menu").offsetWidth || await textOn(); $("book-menu").click(); await tick();
       check(pages.querySelectorAll('[data-draft="Pending"] .draft-entry').length===1 && !pages.querySelector('[data-draft="Source changed"]'),"Drafts lists both"); $("journal-close").click();
       await act("book-review",{changes:[next.id],accept:false,draft:room.draft_version}); await until(()=>$("book-count").hidden && find("Set 7").state==="open","the comment is not open again"); await chatOn(); }
     await notesOf(()=>[...list.querySelectorAll("li")].find(l=>l.textContent.includes("Set 7")).querySelector(".drop").click()); await until(()=>room.comments.length===1,"not deleted");
     await notesOf(()=>list.querySelector(".tick").click()); check(notes.textContent==="1 comment" && !notes.classList.contains("off"),"the first comment is still there"); $("toast").hidden=true; }
 };
 // The first /revise in a project without main.tex asks for the manuscript.
 {
   const project=(await api("/api/projects",{path:GAMMA})).path;
   const chat=await api("/api/threads",{project});
   const start=async()=>{ input.value="/revise"; await submit(); };
   const box=name=>[...pages.querySelectorAll(".source-list label")].find(l=>l.textContent.includes(name)).querySelector("input");
   openThread(chat.id); await wait(chat.id);
   check(!room.has_book,"paper found without asking");
   await start(); await until(()=>modal.open,"manuscript chooser");
   const open=()=>[...$("journal-actions").querySelectorAll("button")].find(b=>b.textContent==="Open");
   check($("journal-title").textContent==="Choose manuscript" && pages.querySelectorAll(".source-list input").length===2 &&
     pages.querySelector("legend").textContent==="writing/My draft" && open().disabled && fits(),"chooser content or geometry");
   check([...pages.querySelectorAll(".source-list label")].every(l=>l.getBoundingClientRect().height>=44),"small chooser rows");
   // A wrong path explains itself and keeps the page open.
   const typed=pages.querySelector("input[type=text]");
   typed.value="nowhere.tex"; typed.dispatchEvent(new Event("input")); open().click();
   await until(()=>$("journal-status").textContent.includes("nowhere.tex"),"wrong path message");
   typed.value=""; box("supplement").click(); box("manuscript").click(); open().click();
   await until(()=>book.active() && !modal.open,"paper did not open");
   const paras=()=>[...doc.querySelectorAll(".book-para")], text=doc.textContent;
   check(paras().length===18 && !/Hidden|author/.test(text) && text.includes("Extra detail"),"paper content "+paras().length);
   const own=paras()[0], wide=document.createRange(); wide.selectNodeContents(own);
   await until(()=>!own.textContent.includes("$"),"unit not drawn");
   check(own.querySelector("strong").textContent.startsWith("Aim.") && !/lead|speed/.test(own.textContent),"own commands "+own.textContent);
   check(notation.selection(own,"\\lead{Aim}To test in \\speed{}.",wide)?.text.includes("speed{}"),"own command selection");
   // Safari leaves formulas out of painted marks, so a formula in a comment has a mark of its own.
   { const {path,parts}=book.comments.pick(wide), noted=()=>[...doc.querySelectorAll(".noted")];
     room.comments=[{id:"0123456789ab",state:"open",text:"Which unit?",path,parts}]; book.comments.draw(); await tick(); await tick();
     check(noted().length===own.querySelectorAll(".tex-preview").length && noted().every(n=>own.contains(n)) && noted().length,"formula without a mark "+noted().length);
     room.comments=[]; book.comments.draw(); await tick(); await tick(); check(!noted().length,"the mark on a formula stayed"); }
   check(marker(paras()[9]).dataset.number==="¶10","continuous number");
   $("book-index").click();
   const names=[...pages.querySelectorAll(".book-list .book-row, .book-list > button")];
   check(names.length===2 && pages.textContent.includes("Methods") && pages.textContent.includes("More methods") && fits(),"two documents in contents");
   $("journal-close").click();
   // Reopening goes straight to the paper. Drafts can change it.
   leaveReader(); await start();
   await until(()=>book.active() && paras().length===18,"choice not remembered");
   check(!modal.open,"asked again");
   $("book-menu").click(); click(pages,"Change manuscript");
   await until(()=>$("journal-title").textContent==="Choose manuscript" && box("supplement").checked,"change manuscript");
   box("supplement").click(); open().click();
   await until(()=>!modal.open && paras().length===17,"single paper");
   $("book-index").click();
   const rows=[...pages.querySelectorAll(".book-list button")].map(b=>b.textContent);
   check(rows.join("|")==="Abstract|Purpose|Introduction|Methods|Data" && fits(),"sections first "+rows.join("|"));
   click(pages,"Methods"); await until(()=>!modal.open,"contents navigation");
   await checkComments(paras);
   // Feedback needs the text. It is out of the way while the text is closed.
   room.messages.push({id:"stand-in",who:"gpt",status:"ok",stage:"answer",text:"Shorten the opening.",ts:1}); setQuote("stand-in",true);
   book.close(); check(quotes.size===1 && !attachedQuote() && $("reply-preview").hidden && !$("who").hidden,"feedback without the text "+[quotes.size,!!attachedQuote(),$("reply-preview").hidden,$("who").hidden,book.active(),room.busy,input.value]);
   // Leaving keeps the comments for the next time.
   await start(); await until(()=>book.active() && paras().length===17,"paper not reopened");
   check(using()==="stand-in" && !$("reply-preview").hidden && $("book-notes").classList.contains("off") && room.comments.length===1,"feedback did not come back with the text");
   setQuote(null); room.messages.pop(); check(book.about()==="comments" && !$("book-notes").classList.contains("off"),"comments did not come back with the text");
   await checkEditing(paras);
   check(room.comments.length===1 && $("book-notes").textContent==="1 comment","comments lost when leaving "+$("book-notes").textContent);
   if(!splitView){ // The sheet with the drafts has the same way out.
     if(input.offsetWidth) leaveChat();
     await settled();
     $("book-menu").click(); click(pages,"Leave manuscript");
     check(!book.active() && !modal.open,"Drafts does not leave the manuscript");
   }else leaveReader();
 }
 await api("/api/done",{ok:true,width:innerWidth,height:innerHeight,dark:matchMedia("(prefers-color-scheme: dark)").matches,reduced,touch:matchMedia("(pointer: coarse)").matches,append_ms:times});
})().catch(err=>report("/api/done",{ok:false,error:String(err),stack:err.stack}));
'''.replace("ROOMS",json.dumps(ids)).replace("LOGIN",json.dumps(app.code)).replace("GAMMA",json.dumps(str(root/"gamma")))
    app.assets["/app.js"]=(kind,js+injected)
    threading.Thread(target=server.serve_forever,daemon=True).start()
    width = "320" if "--small" in sys.argv else "390" if "--mobile" in sys.argv else "1080" if "--portrait" in sys.argv else "720" if "--tall" in sys.argv else "1280"
    height = "1920" if "--portrait" in sys.argv else "1280" if "--tall" in sys.argv else "844"
    if "--tablet" in sys.argv:
        width, height = ("1024", "1451") if "--large" in sys.argv else ("1024", "853") if "--small" in sys.argv else ("820", "1265") if "--portrait" in sys.argv else ("1180", "905")
    browser = subprocess.Popen([shutil.which("firefox") or "/snap/bin/firefox", "--headless", "--no-remote",
                                "--width", width, "--height", height, "--profile", str(prof),
                                "http://127.0.0.1:%s/" % server.server_port],
                               stderr=subprocess.DEVNULL, stdout=subprocess.DEVNULL)
    try:
        assert done.wait(100),"browser timeout"
        print(server.result)
        assert server.result["ok"]
        assert "small step" in chapter.read_text() and "measured" not in chapter.read_text()
        if "--reduced-motion" in sys.argv:
            assert server.result["reduced"]
        assert server.captured == [[ids[0], "draft for alpha"], [ids[1], "draft for beta"]], server.captured
        assert server.responses == [{"message":"q","selection":1,"comment":"details"}], server.responses
    finally:
        browser.terminate()
        browser.wait(timeout=8)
        server.shutdown()
        server.server_close()
        app.shutdown()
