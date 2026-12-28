"""Run from the Roundtable root with python3 -B -m tests.browser_test. Requires local Firefox.
Temporary app, temporary profile, loopback HTTP. No external CLI/model calls.
"""
from pathlib import Path
import re, json
import shutil
import subprocess
import sys
import tempfile
import threading

import roundtable as r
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
    chapter.with_name("results.tex").write_text("\\chapter{Results}\n\\section{Brief section}\nTiny paragraph.\n\n"
        "\\section{Details}\n" + "\n\n".join(f"An example result {i}. More reading. " * 8 for i in range(25))
        + r"""

\begin{tabular}{ll}
ABC & Example \& test\\
$x_2$ & Second value\\
\end{tabular}
\begin{figure}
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
        "\\begin{equation}\n\\frac{a}{b}=\\Marker \\label{eq:test}\n\\end{equation}\n")
    if partner.key == "claude":
        beta.choose("claude", "claude-opus-5-6", "high")
    beta.post("user", "Earlier debate")
    beta.post(partner.key, "Original analysis", stage="independent", status="ok", id="opening",
              question={"question":"Format?", "options":["PNG","SVG"]})
    beta.post("gpt", "Reviewed", stage="critique", status="ok")
    beta = app.rooms[ids[1]] = r.Room(app, beta.data)
    block = '\n```roundtable-decision\n{"question":"Which format?","options":["PNG","SVG"]}\n```'
    def debate_reply(who, stage, *args):
        if stage == "rewrite" and beta.data["messages"][-1]["text"] == "Revise the pinned range":
            return "Two edits.\n```passage\n[P1]\nFirst changed.\n[P2]\nSecond changed.\n```"
        if stage == "rewrite" and beta.data["messages"][-1].get("feedback"):
            return "Reorganized.\n```passage\n[P1-P2]\nCombined opening.\n[P3-P3]\nThe example.\n\nConclusion.\n```"
        if stage == "rewrite" and beta.live[who].get("book_quote") == "measured":
            return "Remove it.\n```passage\n```"
        # In the partner's chat of the reader these requests are questions, so no draft follows.
        if stage == "rewrite" and who == partner.key and beta.data["messages"][-1].get("book"):
            stage = "guidance"
        if stage == "guidance" and beta.live[who].get("book_quote"):
            threading.Event().wait(.5)  # Keep the live card visible for the browser check.
        return {"independent":"Position" + block, "critique":"Reviewed\n" + r.AGREED,
                "summary":"Use vectors." + block, "draft":"# Vector plan", "final":"# Revised plan",
                "answer":"Follow-up received" + block, "paired_answer":"Supplement noted",
                "readback":"I read this as a first step.", "guidance":"1. Change the adjective.",
                "rewrite":"A more precise word.\n```passage\nmeasured\n```"}[stage]
    beta._call = debate_reply
    done = threading.Event()
    app.start_reports(interval=0.1)
    class Handler(r.Handler):
        def act(self,path,body):
            if path=="/api/done":
                self.server.result=body
                done.set()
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
(async()=>{
 const ids=ROOMS;
 const PARTNER=Object.keys(NAMES)[0];
 const family=node=>getComputedStyle(node).fontFamily;
 showLogin();
 const loginFont=family($("login-form").querySelector("button"));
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
 check(!loginFont.includes("Roundtable Serif"),"private font used before login");
 check(textFont.includes("Anthropic Serif Text") && textFont.includes("Roundtable Serif") && hasCJK(textFont),"page font");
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
 check(toggle.matches("button[aria-controls=side-content][aria-label]") && toggle.querySelectorAll("svg.table-art use:not(.rim)").length===3 &&
   document.querySelectorAll(".side-head .table-art, .top .table-art").length===1,"expected one logo button");
 const blue=toggle.querySelector('[data-seat="gpt"] .rim'), orange=toggle.querySelector('[data-seat="'+PARTNER+'"] .rim');
 const rims=[blue,orange];
 const rimColors=lightTheme.matches ? ["rgb(151, 213, 255)","rgb(255, 197, 141)"] : ["rgb(255, 255, 255)","rgb(255, 255, 255)"];
 const palette=()=>[...toggle.querySelectorAll("use:not(.rim)")].map(arc=>getComputedStyle(arc).fill).join("/");
 const idleColors=palette();
 check(idleColors===(lightTheme.matches ?
   "rgb(0, 131, 253)/rgb(128, 48, 255)/rgb(255, 113, 11)" :
   "rgb(32, 160, 255)/rgb(151, 85, 255)/rgb(255, 138, 48)"),"idle ring palette");
 function checkRims(gpt,partner) {
   check(palette()===idleColors && toggle.querySelectorAll(".rim").length===2,"solid ring changed");
   rims.forEach((rim,i)=>{
     const style=getComputedStyle(rim);
     check(style.fill==="none" && style.stroke===rimColors[i] && style.filter.includes("#rim-") &&
       (style.visibility==="visible")===[gpt,partner][i],"wrong edge for seat or theme");
   });
 }
 checkRims(false,false);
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
     if(open) check(rail.right-box.right<20 && box.left>=title.right &&
       Math.abs(cy-title.top-title.height/2)<1,"logo not aligned with sidebar heading");
     else check(rail.width>=44 && rail.width<85 && Math.abs(cx-rail.width/2)<=1 &&
       getComputedStyle(side.querySelector("h1")).visibility==="hidden","collapsed desktop rail");
   }
   const logo=toggle.querySelector(".table-art").getBoundingClientRect();
   check(logo.width===(narrow.matches ? 38 : 46) && logo.height===logo.width,"ring size");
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
     const box=button.getBoundingClientRect(),size=narrow.matches?44:30;
     const target=document.elementFromPoint(box.x+box.width/2,box.y+box.height/2);
     check(button.querySelector(".face svg") && button.getAttribute("aria-label").includes(NAMES[key]) &&
       button.title && box.width>=size && box.height>=size && button.contains(target),"status icon "+key);
     check(button.parentNode.textContent.includes(key+"1"),"missing automatic check "+key);
   }
   refreshVisibleLimits(); // A simultaneous cached refresh must not swallow a tap.
   partner.querySelector("svg").dispatchEvent(new MouseEvent("click",{bubbles:true}));
   partner.click();
   check(partner.ariaBusy==="true" && gpt.ariaDisabled==="false" && partner.parentNode.textContent.includes("Checking…"),"individual feedback");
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
 const centerY=node=>{const box=node.getBoundingClientRect();return box.top+box.height/2};
 check($("title").textContent===room.title && $("plans").hidden && !$("chat-hide").offsetWidth,"expected only the chat name");
 $("title").click();
 check($("chat-menu").offsetHeight>60 && [...$("chat-menu").children].every(n=>{ const b=n.getBoundingClientRect(); return n.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2)); }),"chat menu");
 $("chat-rename").click();
 check($("chat-menu").hidden,"chat menu stayed open");
 check(document.activeElement===$("rename") && $("rename").value===room.title,"title editing");
 $("rename").dispatchEvent(new KeyboardEvent("keydown",{key:"Escape"}));
 check($("rename").hidden && $("title").offsetWidth,"restore chat title");
 const mark = $("log").querySelector(".msg.me .face img");
 if(mark){
   await mark.decode();
   check(mark.src===$("profile").querySelector(".face img").src &&
     mark.width===mark.parentNode.clientWidth && mark.height===mark.width, "avatar size or source");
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
 room.live={[PARTNER]:{}}; drawSeats();
 checkRims(false,true);
 const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
 const option=$("logo-pulse");
 const intensity=rim=>Number(getComputedStyle(rim).opacity);
 const thickness=rim=>parseFloat(getComputedStyle(rim).strokeWidth);
 const thin=rim=>thickness(rim)===(lightTheme.matches ? 2.5 : 2);
 const lit=rim=>thin(rim) && intensity(rim)>.9;
 $("profile").click();
 check(!!option.offsetWidth===reduced && !option.checked,"logo motion option should only appear for reduced motion");
 if(reduced) {
   check(rims.every(r=>thin(r) && intensity(r)===.65 && !r.getAnimations().length),"steady reduced-motion edges");
   option.click();
   $("profile-cancel").click();
   $("profile").click();
   check(!option.checked && !orange.getAnimations().length,"cancelled motion preference");
   option.click();
   $("profile-form").requestSubmit();
   check(localStorage.getItem("logoPulse")==="1","logo motion not saved locally");
   check(getComputedStyle(document.querySelector(".side")).transitionDuration==="0s","other motion enabled");
 } else $("profile-cancel").click();
 const pulses=rims.flatMap(rim=>rim.getAnimations());
 check(pulses.length===2,"ring motion preference");
 await Promise.all(pulses.map(p=>p.ready));
 check(pulses[0].startTime===pulses[1].startTime,"rim clocks started apart");
 for(const p of pulses) { p.pause(); p.currentTime=1875; }
 room.live.gpt={}; drawSeats();
 checkRims(true,true);
 check(lit(orange) && thin(blue) && intensity(blue)<.1,"late GPT must join in opposite phase");
 for(const p of pulses) p.currentTime+=625;
 check(rims.every(r=>thin(r) && Math.abs(intensity(r)-.5)<.05),"both edges should fade smoothly without widening");
 for(const p of pulses) p.currentTime+=625;
 checkRims(true,true);
 check(lit(blue) && thin(orange) && intensity(orange)<.1,"edges must alternate");
 delete room.live[PARTNER]; drawSeats();
 checkRims(true,false);
 check(blue.getAnimations()[0]===pulses[0],"remaining pulse restarted");
 if(reduced) {
   $("profile").click();
   option.click();
   $("profile-form").requestSubmit();
   check(rims.every(r=>!r.getAnimations().length),"reduced motion was not restored");
 }
 $("text").value="draft for alpha";
 const old = events;
 openThread(ids[1]);
 checkRims(false,false);
 check(rims.every(r=>!r.getAnimations().length),"speaker leaked across rooms");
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
 input.value="/"; drawMention();
 check($("mention").children.length===5 && $("mention").textContent.includes("/revise"),"command menu");
 $("pick-1").click();
 check(currentMode==="plan","plan command"); activateCommand("chat");
 for(const [i,name] of [NAMES[PARTNER],"GPT"].entries()){
   input.value="@"; drawMention();
   $("pick-"+i).click();
   check(input.value==="@"+name+" ","mention "+i);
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
 check(byline(draft)==="Astra 6.3 · medium" && steps.querySelector("summary").textContent==="1 s · 1 step","draft byline and footer");
 const y=$("composer").getBoundingClientRect().bottom;
 const aligned=(a,b)=>Math.abs(a-b)<0.1;
 const click=(root,label)=>{
   const button=[...root.querySelectorAll("button")].find(b=>b.textContent===label && !b.closest("[hidden]"));
   check(button && !button.disabled,"unavailable "+label);
   button.click();
 };
 check(draft.matches(".card.plan-card") && draft.querySelector(".plan-text").hidden &&
       draft.querySelector(".excerpt").textContent==="Long" && draft.querySelector(".status").textContent==="Reviewed","initial plan disclosure");
 click(draft,"View plan"); steps.open=true;
 check(!draft.querySelector(".plan-text").hidden && draft.querySelector(".excerpt").hidden,"expand");
 click(draft,"Revise");
 check(document.activeElement===draft.querySelector(".feedback"),"feedback focus");
 click(draft,"Cancel");
 click(draft,"Hide plan");
 stick=true;
 message({...plan,id:"long",stage:"answer",text:"Check `report.py`\n\n"+plan.text});
 const replyBody=$("message-long").querySelector(".body");
 check(byline($("message-long"))==="Astra 6.3 · medium","historical label used today's defaults");
 check(family(replyBody)===textFont,"assistant body font");
 const codeFont=family(replyBody.querySelector("code"));
 check(codeFont.includes("Anthropic Mono Web") && codeFont.includes("Roundtable Mono") && hasCJK(codeFont),"code font");
 $("message-long").querySelector(".steps").open=true;
 $("message-long").querySelector(".fold").click();
 check(!$("message-long").querySelector(".bubble").classList.contains("folded"),"expand message");
 receive({type:"busy",busy:"Working"});
 check(draft.querySelector(".approve").disabled,"busy restrictions");
 const shownButtons=()=>[...$("composer").querySelectorAll(".buttons button")].filter(b=>b.offsetWidth);
 const typeChat=text=>{ $("text").value=text; $("text").dispatchEvent(new Event("input")); };
 const chatButton=(node,label)=>{
   const [button,...rest]=shownButtons(), box=button.getBoundingClientRect(), field=button.closest(".entry").getBoundingClientRect();
   check(!rest.length && button===node && button.getAttribute("aria-label")===label && !button.innerText.trim() &&
     box.width>=42 && box.height>=42 && aligned(box.width,box.height) && box.right<=field.right && box.bottom<=field.bottom,
     "expected one round button for "+label);
 };
 chatButton($("stop"),"Stop");
 typeChat("One more point"); chatButton($("send"),"Interject");
 typeChat(""); chatButton($("stop"),"Stop");
 const agent={text:"",steps:[],stage:"answer",started:Date.now()/1000,model:"g-test",effort:"xhigh"};
 const wideText="path/to/a/file/".repeat(20);
 const inset=narrow.matches ? 39 : 50;
 receive({type:"live",all:{gpt:agent,[PARTNER]:{...agent,text:wideText,steps:["Reading"]}}});
 const stream=liveNodes[PARTNER];
 check(aligned(stream.body.getBoundingClientRect().right,$("log").getBoundingClientRect().right-inset) &&
       aligned(stream.body.getBoundingClientRect().left,$("log").getBoundingClientRect().left+inset) &&
       aligned(stream.now.getBoundingClientRect().left,stream.body.getBoundingClientRect().left),"stream or step misaligned");
 check(byline($("log").querySelector('[data-live="gpt"]'))==="Astra 6.3 · xhigh","stream byline");
 receive({type:"live",agent:PARTNER,model:"new-model"});
 check(byline($("log").querySelector('[data-live="'+PARTNER+'"]'))==="new-model · xhigh","reported model change");
 receive({type:"live",agent:"gpt",delta:"Streaming"});
 await until(()=>liveNodes.gpt.body.textContent==="Streaming","delta");
 checkRims(true,true);
 if(!reduced) {
   // Verify real playback during streaming, independent of the paused timeline checks.
   await until(()=>lit(blue) && intensity(orange)<.1,"GPT edge did not brighten");
   await until(()=>lit(orange) && intensity(blue)<.1,"partner edge did not brighten");
 }
 for (const stage of ["independent","critique","summary"]) {
   receive({type:"live",all:{gpt:{...agent,stage,text:'Analysis\n```roundtable-decision\n{"question":"Unfinished'}}});
   check(liveNodes.gpt.body.textContent==="Analysis","live choice leaked during "+stage);
 }
 message({...plan,id:"new",stage:"answer",text:"Final"});
 receive({type:"live",all:{}});
 checkRims(false,false);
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
 message({...plan,id:"summary",stage:"summary",text:"## Consensus\n"+"Keep the figure. ".repeat(300)+"\n\n## Disagreements\nNone.\n\n## Open questions\n- Scale bar\n\n## Next steps\nCheck the original."});
 const sections=$("message-summary").querySelectorAll(".summary-section");
 check(sections.length===4 && sections[2].querySelector("li").textContent==="Scale bar" &&
       $("message-summary").matches(".summary-card.optional"),"structured summary lost content");
 if(innerHeight<1000){ // A tall window shows this summary in full.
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
       caption.clientHeight<=46,"long record title displaced disclosure");
 oldRow.click();
 check(caption.clientHeight>46 && caption.scrollHeight<=caption.clientHeight+1 && caption.textContent===oldTitle,"history title still clipped");
 message({...plan,id:"chat",stage:"answer",text:"## Consensus\nStill discussing."});
 message({id:"notice",who:"system",text:"Stopped"});
 check($("message-chat").matches(".msg") && $("message-notice").matches(".note"),"ordinary messages became cards");
 message({id:"long-report",who:"user",report_for:"p",text:plan.text,ts:1700000003,imported:true});
 const report=$("message-long-report");
 check(report.matches(".card.report-card:not(.decision)") && report.querySelector(".folded"),"long report preview");
 click(report,"Show full report");
 check(!report.querySelector(".folded") && report.querySelector(".body").childElementCount===91,"report truncated");
 click(report,"Show less");
 // Measure the conversation column, independent of sidebars and scrollbar widths.
 const column=$("log").getBoundingClientRect();
 for(const who of ["user","gpt",PARTNER]){
   const mine=who==="user";
   const row=messageNode({id:"edges-"+who,who,text:wideText,ts:plan.ts,stage:"answer",status:"ok"});
   $("log").append(row);
   const avatar=row.querySelector(".face").getBoundingClientRect();
   const bubble=row.querySelector(".bubble"), full=bubble.getBoundingClientRect();
   check(mine ? aligned(avatar.right,column.right) : aligned(avatar.left,column.left),"avatar edge "+who);
   check(aligned(full.left,column.left+inset) && aligned(full.right,column.right-inset),"bubble edges "+who);
   const padding=narrow.matches ? "15px" : "20px";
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
       if(innerWidth<=600) check(aligned(a.face.left,b.face.left) && (a.meta.top>=b.bubble.bottom || b.meta.top>=a.bubble.bottom),"phone round not stacked");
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
   drawLog();
   const first=$("log").firstChild;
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
   check($("log").childElementCount===n+5,"duplicate / lost messages");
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
   check(row.offsetHeight>=44 && row.scrollWidth<=row.clientWidth+1 && row.getBoundingClientRect().right<=$("side").getBoundingClientRect().right,"waiting row layout");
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
 const modal=$("journal");
 const ready=()=>modal.open && $("journal-actions").textContent.includes("Copy instructions");
 input.value="/delegate"; await submit();
 await until(ready,"copy preview unavailable");
 check(family($("journal-body").querySelector(".body"))===textFont,"plan preview font");
 check($("journal-body").textContent.includes("Updated plan"),"wrong handoff version");
 const fits=()=>modal.scrollWidth<=modal.clientWidth+1&&modal.getBoundingClientRect().bottom<=innerHeight+1&&
   $("journal-body").scrollWidth<=$("journal-body").clientWidth+1&&[...$("journal-actions").children].every(b=>b.offsetHeight>=44);
 check(fits(),"modal overflow");
 $("journal-tools").querySelector("summary").click();
 check(fits(),"expanded preview overflow");
 click(modal,"Copy instructions");await tick();
 click(modal,"Copy full plan");await tick();
 check(copied[0]===modal.querySelector("#journal-tools p").textContent&&copied[0].includes("/plans/")&&
   copied.every(c=>c.includes("/reports/rt-")) && copied[1].includes("# Updated plan")&&!copied.join("").includes("Later message"),"copied transcript or wrong instructions");
 navigator.clipboard.writeText=()=>{throw Error("denied")};
 click(modal,"Copy full plan");await tick();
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
 click(modal,"‹ v1");
 check(!ready()&&pages.textContent.includes("Report A")&&pages.textContent.includes("Checked in project."),"superseded actions");
 click(modal,"v2 ›");await until(ready,"newer link");
 $("journal-close").click();
 peer.close();
 openThread(ids[0]); await wait(ids[0]);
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
       !earlier.querySelector("input,button:not(.reply,.face)"),"old debate still requires a choice");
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
 await submit();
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
 input.value="@GPT Keep the captions, drop the appendix."; await submit();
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
 click(active(),"Withdraw"); click(active(),"Withdraw draft");
 await until(()=>!active() && !dot(),"withdraw draft");
 openThread(ids[1]); await wait(ids[1]);
 check(!$("log").querySelector(".decision") && $("log").textContent.includes("Draft withdrawn") &&
       $("log").textContent.includes("Feedback closed") && $("log").querySelector(".me .quote"),"closed items after reload");
 for(const item of $("log").querySelectorAll(".msg, .card, .record, .quote, .meta, .record > summary"))
   check(item.scrollWidth<=item.clientWidth+1 && item.getBoundingClientRect().right<=innerWidth+1,"reply overflow "+item.className);
 input.value="/revise"; await submit();
 await until(()=>currentMode==="book" && $("book-pages").children.length===2,"continuous book missing");
 $("book-menu").click(); click(modal,"Edit a passage");
 const chapter=pages.querySelector(".chapter select");
 await until(()=>chapter?.options.length>1,"no chapters");
 chapter.selectedIndex=1; chapter.dispatchEvent(new Event("change"));
 const through=pages.querySelector(".paragraphs select[aria-label='Last paragraph']");
 await until(()=>through.options.length===3,"chapter range");
 through.value="2"; through.dispatchEvent(new Event("change"));
 check(pages.querySelector("textarea").value==="One 🪐 small step.\n\nNext paragraph." && fits(),"source preview");
 click(modal,"Open passage");
 await until(()=>!modal.open && currentMode==="revise" && passageBase(),"passage missing");
 const paper=$("paper"), body=$("paper-text");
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
 checkInlineEdits(body);
 const readerFont=family(body);
 check(readerFont.split(",")[0].includes("Segoe UI") && readerFont.includes("system-ui") &&
   hasCJK(readerFont) && readerFont!==textFont,"manuscript font fallback chain");
 check(body.textContent===passageBase().text && !paper.hidden && !$("paper-options").hidden,"workspace missing");
 const paperFits=()=>[paper,body,$("paper-actions"),$("paper-tabs"),$("composer"),$("scroll")].every(
   n=>n.scrollWidth<=n.clientWidth+1 && n.getBoundingClientRect().right<=innerWidth+1);
 check(paperFits() && body.clientHeight>64 && $("scroll").clientHeight>100,"passage overflow");
 check(innerWidth<1160 ? paper.getBoundingClientRect().bottom<=$("scroll").getBoundingClientRect().top+1 :
   paper.getBoundingClientRect().left>=$("scroll").getBoundingClientRect().right-1,"paper position");
 if(innerWidth<1160) {
   $("paper-expand").click();
   check(body.clientHeight>innerHeight/2 && !$("composer").offsetHeight,"mobile full page");
   $("paper-expand").click(); $("paper-toggle").click();
   check($("sheet").hidden && $("scroll").clientHeight>innerHeight/2,"collapse paper");
   $("paper-toggle").click();
 }
 input.value="My intended argument";
 $("first-read").click();
 await until(()=>!room.busy && room.messages.at(-1).stage==="readback","independent reading");
 check(input.value==="My intended argument" && room.messages.at(-1).who===PARTNER &&
   $("paper-role").value==="guidance:"+PARTNER,"readback recipient or unsubmitted note lost");
 await submit();
 await until(()=>!room.busy && room.messages.at(-1).stage==="guidance","review");
 const note=room.messages.at(-1);
 click($("message-"+note.id),"Use feedback");
 check(quotes.get(room.id)===note.id && $("paper-role").value==="rewrite:gpt","feedback not linked");
 const pickWord=document.createRange(), firstLine=body.firstChild;
 const pos=firstLine.textContent.indexOf("small");
 pickWord.setStart(firstLine,pos);pickWord.setEnd(firstLine,pos+5);
 getSelection().removeAllRanges();getSelection().addRange(pickWord);
 await until(()=>!$("paper-scope").hidden,"no selection");
 receive({type:"snapshot",room:JSON.parse(JSON.stringify(room))});
 check(!$("paper-scope").hidden && quotes.get(room.id)===note.id,"lost selection or feedback on reconnect");
 input.value="Only point 1"; await submit();
 await until(()=>!room.busy && body.querySelector("ins"),"revision diff");
 check(paperFits() && body.querySelector("ins").textContent.trim()==="measured" && body.querySelector("del").textContent.trim()==="small"
   && passageBase().version===1 && room.messages.at(-1).who==="gpt","revision/scope mismatch");
 click(paper,"Keep v1");
 const proposed=room.messages.at(-1);
 click($("message-"+proposed.id),"Compare");
 $("first-read").click();
 await until(()=>!room.busy && room.messages.at(-1).stage==="readback","second reading");
 check(room.messages.at(-1).proposal===proposed.id && body.querySelector("ins"),"reader missed proposed text");
 click($("message-"+room.messages.at(-1).id),"Use feedback");
 check(activeProposal.id===proposed.id && $("text").value==="" && !preview.hidden,"revision link lost");
 click(paper,"Use revision");
 await until(()=>passageBase().version===2,"revision was not adopted");
 check(body.textContent==="One 🪐 measured step.\n\nNext paragraph." && paperFits() && !dot(),"wrong version or pending indicator");
 navigator.clipboard.writeText=async text=>copied.push(text);
 click(paper,"Copy for project");
 await until(()=>copied.at(-1).includes("introduction.tex"),"copy handoff");
 check(copied.at(-1).includes("small step") && copied.at(-1).includes("measured step") &&
   !copied.at(-1).includes("My intended") && !copied.at(-1).includes("Other text"),"copy context leaked");
 navigator.clipboard.writeText=async()=>{throw Error("denied")};
 click(paper,"Copy for project");
 await until(()=>modal.open && !fallback.hidden && fallback.clientHeight>0,"handoff fallback missing");
 check(fallback.value===copied.at(-1) && fallback.selectionEnd===fallback.value.length && fits(),"manual handoff");
 $("journal-close").click();
 click(paper,"Edit");
 pages.querySelector("textarea").value="A third version.";
 click(modal,"Save version");
 await until(()=>!modal.open && passageBase().version===3,"manual edit");
 openThread(ids[0]); await wait(ids[0]);
 check(paper.hidden && currentMode==="ask","writing leaked to other chat");
 openThread(ids[1]); await wait(ids[1]);
 check(!paper.hidden && body.textContent==="A third version.","draft lost on reconnect");
 const picker=$("paper-tabs").querySelector("select");
 picker.selectedIndex=1;picker.dispatchEvent(new Event("change"));
 click(modal,"Restore as new");
 await until(()=>!modal.open && passageBase().version===4 && body.textContent.includes("measured"),"restore");
 const prevId=passageBase().id;
 $("paper-new").click();
 pages.querySelector("textarea").value="Fresh text";
 click(modal,"Open passage");
 await until(()=>!modal.open && body.textContent==="Fresh text","paste new");
 const previous=$("message-"+prevId);
 previous.open=true; click(previous,"View draft"); click(modal,"Resume passage");
 await until(()=>!modal.open && passageBase().version===5 && body.textContent.includes("measured"),"resume earlier passage");
 $("paper-close").click();
 check(currentMode==="ask" && paper.hidden && $("paper-options").hidden,"return to chat");
 input.value="/revise"; await submit();
 await until(()=>currentMode==="book" && $("book-pages").children.length===2,"reader not reopened");
 const doc=$("book"), paragraphs=[...doc.querySelectorAll(".book-para")];
 checkInlineEdits($("book-pages"));
 const firstPara=paragraphs[0], tiny=paragraphs[3];
 {
   const table=doc.querySelector(".book-glossary"), pub=doc.querySelector(".publication");
   check(table?.rows.length===2 && table.rows[0].textContent.includes("Example & test") &&
     table.querySelector("math msub") && table.scrollWidth<=table.clientWidth+1,"abbreviation table");
   check(doc.querySelectorAll(".book-source summary").length===3 &&
     !doc.innerText.includes("TeX · TeX"),"definition blocks exposed");
   const caption=[...doc.querySelectorAll(".book-source summary")].find(n=>n.textContent.startsWith("Figure "));
   check(caption?.textContent==="Figure B.1 · Results from Table\u00a02.1 and Section\u00a02.3.3." &&
     caption.nextElementSibling.textContent.includes("\\ref{tab:demo}"),"figure summary, number or source");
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
     $("book-pin").textContent==="Pin","default interface language");
   check(p.querySelector("msup") && p.querySelectorAll("math").length===2 &&
     p.textContent.includes("μ") && p.textContent.includes("10%"),"inline math or symbols");
   check(doc.querySelector(".book-equation math mfrac") &&
     doc.querySelector(".book-equation pre").textContent.includes("\\label{eq:test}"),"display equation or source");
   const symbolsLine=el("p",{class:"book-para"},...notation.parts("degrees $\\ell=0$, $2$ and $4$."));
   const tall=notation.inline("$\\frac{x^2}{\\sqrt{1+y_2}}$");
   const wide=notation.inline("$"+"x+".repeat(120)+"y$");
   symbolsLine.append(tall,wide);
   $("book-pages").append(symbolsLine);
   for(const node of symbolsLine.querySelectorAll(".tex-preview"))
     check(node.querySelector("math") && getComputedStyle(node).overflowY==="hidden","vertical formula scrollbar");
   check(tall.clientHeight+1>=tall.querySelector("math").getBoundingClientRect().height,"fraction clipped");
   wide.scrollLeft=40;
   check(wide.scrollLeft>0 && doc.scrollWidth<=doc.clientWidth+1,"wide math must scroll inside the line");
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
 // On a phone the two bars float over the page instead of taking space from it.
 const splitView=innerWidth>=1050 && innerWidth>innerHeight || innerWidth>=600 && innerHeight>=900 && innerHeight>innerWidth;
 const beside=()=>splitView && !!$("scroll").offsetHeight;
 // Next to the text the chat has its own button. Elsewhere the reading position leads back.
 const covering=()=>!splitView && !!$("scroll").offsetHeight; // On a phone the chat has the whole screen.
 const leaveChat=()=>$($("scroll").offsetHeight ? "chat-hide" : "book-back").click();
 const docTop=()=>doc.getBoundingClientRect().top+(narrow.matches && !beside()?100:0);
 const reviewShown=()=>!!$("book-actions").querySelector(".primary")?.offsetHeight;
 const reviewing=()=>$("app").querySelector(".room").classList.contains("reviewing");
 const readerFits=()=>[$("book-tools"),doc,$("composer"),$("book-selection"),$("book-actions")].every(
   n=>n.scrollWidth<=n.clientWidth+1 && n.getBoundingClientRect().right<=innerWidth+1);
 const selectionBelowHeader=()=>{
   const bar=$("book-selection").getBoundingClientRect(), header=$("book-tools").getBoundingClientRect();
   const top=$("title").closest("header").getBoundingClientRect(), hit=(x,y)=>document.elementFromPoint(x,y);
   if(covering()){ // The ordinary chat, with nothing of the reader's bars showing through.
     const back=$("chat-hide").getBoundingClientRect();
     return $("title").offsetWidth>60 && $("title").contains(hit(top.left+$("title").getBoundingClientRect().left-top.left+5,top.top+top.height/2)) &&
       (!narrow.matches || Math.abs(innerWidth-$("chat-hide").querySelector("rect").getBoundingClientRect().right-14)<1) &&
       $("chat-hide").title==="Back to text" && $("chat-hide").contains(hit(back.left+back.width/2,back.top+back.height/2)) &&
       aligned($("scroll").getBoundingClientRect().top,top.bottom) && aligned($("book-tools").getBoundingClientRect().top,top.top) &&
       ["book-tools","book-selection","book"].every(id=>getComputedStyle($(id)).visibility==="hidden") && (!narrow.matches || $("menu").parentElement.contains($("title")));
   }
   if(narrow.matches && !!$("menu").offsetWidth!==beside()) return false; // The projects button stays with the chat.
   { const b=$("chat-show").getBoundingClientRect(), index=$("book-index").getBoundingClientRect();
     if(beside() ? b.width : getComputedStyle($("chat-show")).visibility!=="hidden" && !(b.width>=44 && b.right<=index.left && b.left>=header.left)) return false; }
   if(narrow.matches && reviewing()) return true; // The review bar names the position instead.
   // Wide windows keep everything in one row. Elsewhere the selection has its own row below.
   const placed=(beside() ? doc.clientWidth>=560 : innerWidth>=1000)
     ? $("book-tools").contains($("book-selection")) && bar.top>=header.top && bar.bottom<=header.bottom &&
       bar.left>=$("book-index").getBoundingClientRect().right-1 && bar.right<=$("book-size").getBoundingClientRect().left+1 &&
       aligned(header.bottom,docTop())
     : aligned(bar.top,header.bottom) && (!$("book-excerpt").hidden && narrow.matches || aligned(bar.bottom,docTop()));
   return bar.height>0 && ["book-back","book-range","book-pin"].every(id=>$(id).offsetWidth>0) && placed &&
     (!$("scroll").offsetHeight || aligned($("scroll").getBoundingClientRect().top,
       beside() ? $("title").closest("header").getBoundingClientRect().bottom : Math.max(bar.bottom,header.bottom))) &&
     (!beside() || innerWidth>innerHeight || aligned($("title").closest("header").getBoundingClientRect().top,doc.getBoundingClientRect().bottom));
 };
 check(selectionBelowHeader(),"selection toolbar must sit between header and manuscript");
 check(readerFits() && doc.clientHeight>200 && firstPara.textContent.includes("small step"),"book layout or draft leak");
 const checkReadingControls=()=>{
   const left=$("book-left"),right=$("book-right"),bar=$("composer");
   const a=left.getBoundingClientRect(),b=right.getBoundingClientRect(),paper=doc.getBoundingClientRect();
   // The page slides in underneath the buttons. The buttons stay at the room edges.
   const roomBox=doc.closest(".room").getBoundingClientRect();
   check(!input.offsetWidth && !$("send").offsetWidth && document.activeElement!==input &&
     (reviewShown() || !parseFloat(getComputedStyle(bar).borderTopWidth)) && selectionBelowHeader() && readerFits(),
     "unexpected reader layout "+[innerWidth,input.offsetWidth,$("send").offsetWidth,document.activeElement.id,
       getComputedStyle(bar).borderTopWidth,selectionBelowHeader(),readerFits()]);
   if(splitView){ // One button in the header opens the chat, so no logos float over the text.
     check(!left.offsetWidth && !right.offsetWidth && $("chat-show").offsetWidth>=44 && aligned(paper.bottom,innerHeight),"reader next to a hidden chat");
     const bar=$("book-actions").getBoundingClientRect();
     check([...$("book-actions").querySelectorAll("button")].every(n=>{ const r=n.getBoundingClientRect();
       return n.scrollWidth<=n.clientWidth+1 && r.left>=bar.left && r.right<=bar.right && r.bottom<=innerHeight && n.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)); }),"review bar in the wide reader");
     return;
   }
   if(innerWidth<=980 && reviewShown()){
     check([left,right].every(n=>getComputedStyle(n).visibility==="hidden") && ($("book-actions").querySelector(".review-author")?.offsetHeight ?? 44)>=44,
       "large logos crowd the review bar");
   } else check([left,right].every(n=>{ const r=n.getBoundingClientRect(), x=r.left+r.width/2, y=r.top+r.height/2;
     return [[-20,0],[20,0],[0,-20],[0,20]].every(([dx,dy])=>n.contains(document.elementFromPoint(x+dx,y+dy))); }) && aligned(a.top,b.top) &&
     a.left-roomBox.left<30 && roomBox.right-b.right<30 && innerHeight-a.bottom<60 &&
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
   // On a small screen the review bar replaces the two large logos.
   const joinedBar=innerWidth<=980 && reviewShown();
   let edge=joinedBar ? 0 : a.right;
   for(const button of $("book-actions").querySelectorAll(".review-nav button")){
     const box=button.getBoundingClientRect(), frame=bar.getBoundingClientRect();
     check(box.height>=44 && box.width>=40 && box.left>=frame.left && box.right<=frame.right && box.bottom<=innerHeight &&
       (innerWidth>980 || box.bottom<=a.top+1),"review position row: "+button.textContent);
   }
   if(innerWidth>980 && !$("book-actions").hidden){
     edge=$("book-actions").querySelector(".review-nav").getBoundingClientRect().right;
     check($("book-actions").getBoundingClientRect().left>=a.right,"review bar covers a speaker");
   }
   for(const button of $("book-actions").querySelectorAll(".review-main button")){
     const box=button.getBoundingClientRect();
     check(box.left>=edge && box.right<=(joinedBar ? innerWidth : b.left) && (joinedBar || Math.abs(box.top+box.height/2-a.top-a.height/2)<1) &&
       box.width>=44 && button.scrollWidth<=button.clientWidth+1 &&
       button.contains(document.elementFromPoint(box.left+box.width/2,box.top+box.height/2)),
       "review control clipped or misplaced: "+[button.textContent,innerWidth,box.left,box.width,button.scrollWidth,button.clientWidth]);
     edge=box.right;
   }
 };
 // Check end positions. The movement itself is covered by the scrolling checks below.
 for(const node of [$("book-selection"),$("book-tools"),$("book-strip")]) node.style.transition="none";
 if(splitView){ // The first /revise opens the reader next to the chat, without fixing a paragraph.
   check(beside() && $("book-pin").textContent==="Pin" && $("title").offsetWidth,"reader did not open next to the chat");
   $("chat-hide").click(); await until(()=>!doc.closest(".room").classList.contains("sliding"),"chat did not leave");
 }
 checkReadingControls();
 const startScroll=doc.scrollTop;
 doc.scrollTop=doc.scrollHeight;
 check(paragraphs.at(-1).getBoundingClientRect().bottom<(splitView ? innerHeight : $("book-left").getBoundingClientRect().top),
   "last paragraph cannot scroll clear of floating controls");
 doc.scrollTop=startScroll;
 const marker=p=>p.previousElementSibling;
 const checkCompactEntry=()=>{
   const frame=input.closest(".entry").getBoundingClientRect();
   const button=$(room.busy?"stop":input.value.trim()?"send":"book-model");
   const visible=[...input.closest(".entry").querySelectorAll(".buttons > *")].filter(b=>b.offsetWidth);
   check(visible.length===1 && visible[0]===button,"expected only "+button.id+" in the composer");
   const icon=(button.id==="book-model"?button:button.querySelector("svg")).getBoundingClientRect();
   const top=icon.top-frame.top, bottom=frame.bottom-icon.bottom;
   // A phone follows the Claude app: 52px high, a 36px button and 8px around it.
   const [high,gap,wide]=narrow.matches ? [52,8,36] : beside() ? [60,8,44] : [50,3,44];
   check(aligned(frame.height,high) && aligned(top,bottom) && aligned(top,gap) && aligned(frame.right-icon.right,gap) && aligned(icon.width,wide),
     "single-line composer height or icon inset: "+[button.id,frame.height,top,bottom,frame.right-icon.right,icon.width]);
   const x=icon.left+icon.width/2, y=icon.top+icon.height/2;
   check(     [-21,21].every(d=>button.contains(document.elementFromPoint(x,y+d))),
     "compact composer clipped the tap target for "+button.id);
 };
 // Check end positions first. The transition has its own checks below.
 const watch=matchMedia;
 matchMedia=q=>q.includes("reduced-motion")?{matches:true}:watch(q);
 const settled=()=>until(()=>!doc.closest(".room").classList.contains("sliding"),"swipe did not settle");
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
   check(n.matches("button.book-number") && n.dataset.number==="1" &&
     !firstPara.textContent.includes("¶") && pos.left>=0 && marker(tiny).dataset.number==="1","paragraph numbers");
   if(narrow.matches){
     const next=marker(paragraphs[1]).getBoundingClientRect();
     check(aligned(pos.bottom,para.top) && aligned(next.top,para.bottom) && pos.height>=24 && pos.width>=44 &&
       aligned(pos.left+parseFloat(getComputedStyle(n).paddingLeft),para.left+parseFloat(getComputedStyle(firstPara).paddingLeft)) &&
       para.width>=doc.clientWidth-14,"mobile numbers must sit between full-width paragraphs");
   }else check(pos.right<=para.left+1 && pos.height>=34,"desktop number left of paragraph");
   firstPara.click();
   const before=room.messages.length;
   await swipeOn(firstPara,-100);
   check($("book-model").classList.contains("gpt"),"first swipe did not default to GPT");
   input.value="Keep these notes";
   input.dispatchEvent(new Event("input"));
   leaveChat();
   checkReadingControls();
   $("book-range").click();
   const [start,end]=pages.querySelectorAll("select");
   check($("book-range").textContent==="Selection" && pages.querySelector(".selection-tools")?.textContent.includes("Delete paragraph") &&
     !/First read|Edit a passage|Pick end/.test(modal.textContent)
     && !modal.textContent.includes("Copy accepted edits"),"selection and handoff actions mixed");
   check(modal.open && !pages.querySelector("textarea") && start.value===firstPara.dataset.block &&
     end.value==="" && pages.querySelector(".range-options .primary").hidden && fits(),"reader range defaults");
   end.value=paragraphs[1].dataset.block; end.dispatchEvent(new Event("change"));
   check(pages.textContent.includes("2 paragraphs") && !pages.querySelector(".range-options .primary").hidden &&
     pages.querySelector(".selection-tools").inert && fits(),"reader range count and scope guard");
   click(modal,"Select range");
   check(!modal.open && doc.querySelectorAll(".fixed").length===2 &&
     $("book-back").textContent.includes("¶1–¶2") && readerFits(),"reader range not selected");
   firstPara.click(); paragraphs[2].click();
   $("book-right").click();
   input.dispatchEvent(new Event("input"));
   const selectedText=document.createRange();
   selectedText.selectNodeContents(firstPara);
   getSelection().removeAllRanges(); getSelection().addRange(selectedText);
   await tick();
   getSelection().removeAllRanges();
   check(firstPara.classList.contains("fixed") && paragraphs[1].classList.contains("fixed") &&
     !paragraphs[2].classList.contains("fixed") && selectionBelowHeader() &&
     $("book-back").textContent.includes("¶1–¶2") && $("book-pin").textContent==="Unpin" &&
     input.clientWidth>=90 && input.scrollHeight<=input.clientHeight+1 && readerFits(),
     "pinned range collapsed or chat controls overflowed");
   const typeNote=text=>{
     input.value=text;
     input.dispatchEvent(new Event("input"));
   };
   const rect=node=>node.getBoundingClientRect();
   const checkChatSpeaker=who=>{
     const name=NAMES[who], typing=!!input.value.trim();
     const icon=$("book-model"), send=$("send"), seat=rect(typing?send:icon);
     check(selectionBelowHeader() && $("book-back").textContent.includes("¶1–¶2") &&
       !input.closest(".entry").textContent.includes("¶") &&
       rect(input).left-rect(input.closest(".entry")).left<16 &&
       (rect(input).bottom<=seat.top || seat.left>=rect(input).right),
       "paragraph controls in "+name+" composer or missing from header");
     check(seat.width>=(narrow.matches ? 36 : 44) && seat.height>=(narrow.matches ? 36 : 44) && !$("book-left").offsetWidth && !$("book-right").offsetWidth &&
       rect(input.closest(".entry")).right-seat.right<10 && icon.hidden===typing && send.hidden!==typing &&
       icon.classList.contains(who) && icon.querySelector("svg") && input.placeholder.includes(name) &&
       send.getAttribute("aria-label")==="Send to "+name && send.dataset.agent===who && send.querySelector("svg"),
       "wrong chat icon or recipient for "+name);
   };
   typeNote("");
   input.focus();
   checkChatSpeaker("gpt");
   checkCompactEntry();
   const idleBox=rect($("book-model"));
   const idleHeight=$("composer").offsetHeight;
   typeNote("好");
   checkChatSpeaker("gpt");
   checkCompactEntry();
   check(aligned(idleBox.top,rect($("send").querySelector("svg")).top) && aligned(idleBox.left,rect($("send").querySelector("svg")).left),
     "arrow did not replace logo in place");
   receive({type:"busy",busy:"Working",writing:true});
   checkCompactEntry();
   typeNote("下一句");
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
   check(input.value==="下一句","stopping lost the next note");
   checkCompactEntry();
   typeNote("  ");
   checkChatSpeaker("gpt");
   typeNote("好");
   check($("composer").offsetHeight<=idleHeight+1 && !$("send").hidden &&
     !$("composer").classList.contains("long-note"),"short note grew a toolbar "+
     [innerWidth,idleHeight,$("composer").offsetHeight,input.clientHeight,input.scrollHeight]);
   const note="两段合并之后，你觉得整体可以怎么润色？结合上下段分析";
   input.focus();
   typeNote(note);
   await tick();
   const phone=innerWidth<=600;
   checkChatSpeaker("gpt");
   check(document.activeElement===input && input.selectionStart===note.length && readerFits() &&
     input.scrollHeight<=input.clientHeight+1,"expanding note lost caret or text");
   if(phone){
     check(input.clientWidth>=innerWidth-44 && input.clientHeight<70 &&
       rect($("send")).top>=rect(input).bottom,"mobile note or toolbar geometry "+[input.clientWidth,input.clientHeight,input.scrollHeight,rect($("send")).top-rect(input).bottom]);
   }else check(rect($("send")).left>=rect(input).right,
     "desktop note moved to a second row");
   await swipeOn($("scroll"),100,160);
   await swipeOn($("scroll"),24);
   await swipeOn($("scroll"),-100);
   await swipeOn(input,100);
   const wideTable=el("div",{class:"table"});
   $("scroll").append(wideTable);
   await swipeOn(wideTable,100);
   wideTable.remove();
   checkChatSpeaker("gpt");
   const savedY=doc.scrollTop;
   await swipeOn($("scroll"),100);
   checkReadingControls();
   await Promise.all(doc.getAnimations().map(anim=>anim.finished));
   checkReadingControls();
   if(narrow.matches) check(doc.scrollTop===savedY,"swipe moved the manuscript");
   await swipeOn(firstPara,100);
   checkReadingControls();
   await swipeOn(firstPara,-100);
   checkChatSpeaker("gpt");
   leaveChat();
   checkReadingControls();
   $("book-left").click();
   checkChatSpeaker(PARTNER);
   await swipeOn($("scroll"),100);
   checkReadingControls();
   await swipeOn(firstPara,-100);
   checkChatSpeaker(PARTNER);
   check(input.value===note && $("book-back").title.includes("¶1–¶2") && readerFits(),
     "changing the recipient lost note or paragraphs");
   typeNote(note.repeat(40));
   check((input.scrollHeight>input.clientHeight || innerHeight>1000) && $("composer").offsetHeight<innerHeight/2 && readerFits(),
     "long note obscures reading");
   typeNote("Keep these notes");
   $("book-range").click();
   const ends=pages.querySelectorAll("select");
   check(modal.open && ends[0].value===firstPara.dataset.block && ends[1].value===paragraphs[1].dataset.block,
     "chat selection opened on different paragraphs");
   $("journal-close").click();
   leaveChat();
   checkReadingControls();
   check($("book-back").textContent.includes("¶1–¶2") && input.value==="Keep these notes",
     "returning to the range lost note or controls");
   marker(paragraphs[2]).click();
   check($("book-pin").textContent==="Cancel" && $("book-back").textContent.includes("¶3"),"missing range anchor");
   marker(tiny).click();
   check($("book-pin").textContent==="Cancel","cross chapter range");
   $("book-right").click();
   await submit();
   check($("toast").textContent.includes("last paragraph") && input.value==="Keep these notes" &&
     !input.offsetWidth && room.messages.length===before,"partial range sent or opened chat");
   $("book-pin").click();
   check(!$("send-error").textContent && doc.querySelectorAll(".fixed").length===2 &&
     $("book-back").textContent.includes("¶1–¶2"),"cancel did not restore range");
   marker(paragraphs[2]).click(); n.click();
   check($("book-back").textContent.includes("¶1–¶3") && doc.querySelectorAll(".fixed").length===3 &&
     room.messages.length===before && input.value==="Keep these notes" && readerFits(),"reverse selection sent or lost note");
   $("book-right").click();
   typeNote("");
   check(!$("composer").classList.contains("long-note") && $("send").hidden,"clearing a note left the toolbar");
   checkCompactEntry();
   leaveChat();
   $("book-pin").click();
 }
 {
   const size=narrow.matches?16:17;
   check(family(firstPara)===readerFont && family(doc.querySelector("math"))!==readerFont &&
     getComputedStyle(firstPara).fontSize===size+"px","paper type or math changed");
   $("book-size").click();
   const sample=pages.querySelector(".history-prose");
   check(family(sample)===readerFont && fits(),"Aa preview");
   click(modal,"A+");
   check(getComputedStyle(firstPara).fontSize===(size+2)+"px" &&
     getComputedStyle(sample).fontSize===(size+2)+"px" && readerFits(),"reader zoom");
   click(modal,"Reset");
   $("journal-close").click();
   check(getComputedStyle(firstPara).fontSize===size+"px","reader reset");
 }
 const center=b=>doc.scrollTop+=b.getBoundingClientRect().top-doc.getBoundingClientRect().top+
   b.offsetHeight/2-(narrow.matches?100+(doc.clientHeight-100)*.44:Math.min(doc.clientHeight*.44,380));
 marker(tiny).click(); marker(paragraphs[16]).click();
 center(paragraphs[16]);
 await new Promise(resolve=>setTimeout(resolve,200));
 check(tiny.getBoundingClientRect().bottom<docTop() &&
   paragraphs[16].classList.contains("fixed") && !$("book-back").classList.contains("returning"),
   "last selected paragraph mistaken for leaving the selection");
 $("book-pin").click();
 center(tiny);
 await until(()=>tiny.classList.contains("in-scope"),"short paragraph not tracked");
 const sideMark=(node,width)=>{
   const style=getComputedStyle(node);
   check(style.backgroundColor==="rgba(0, 0, 0, 0)" && style.boxShadow.includes("inset") &&
     style.boxShadow.includes(width+"px 0px 0px 0px"),"expected only a left marker on "+node.className);
 };
 sideMark(tiny,2);
 $("book-right").click();
 await until(()=>tiny.classList.contains("fixed"),"opening chat did not fix target");
 leaveChat();
 sideMark(tiny,3);
 center(paragraphs[16]);
 await until(()=>$("book-back").textContent.includes("Back to"),"away label not shown");
 if(narrow.matches) $("book-strip").click();
 await until(()=>$("book-back").classList.contains("returning") && selectionBelowHeader(),"return link moved or not highlighted after scrolling");
 leaveChat();
 check(tiny.getBoundingClientRect().bottom>doc.getBoundingClientRect().top &&
   !$("book-back").classList.contains("returning") && readerFits(),"lost locked position");
 $("book-pin").click();
 {
   const longPara=paragraphs[16], range=document.createRange();
   center(longPara);
   range.selectNodeContents(longPara);
   const before=range.getBoundingClientRect().top;
   getSelection().removeAllRanges(); getSelection().addRange(range);
   await until(()=>!$("book-excerpt").hidden,"long selection preview missing");
   const preview=$("book-excerpt").firstElementChild;
   check(preview.textContent.includes("An example result") && preview.offsetHeight<30 &&
     $("book-excerpt").offsetHeight<=44 && readerFits() && aligned(range.getBoundingClientRect().top,before),
     "long preview wrapped, overflowed or moved selected words");
   checkReadingControls();
   $("book-pin").click();
   check($("book-excerpt").hidden && getSelection().isCollapsed,"unpin left selected words behind");
 }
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
     const disc=narrow.matches ? 36 : 44;
     check(aligned(start.width,disc) && aligned(start.height,disc),"reader logo size");
     requestAnimationFrame=()=>0; // Hold the movement still.
     seat.click();
     at(0);
     same(box(logo()),start,"logo jumped when the chat opened");
     same(box(pill),{left:start.left-3,top:start.top-3,width:disc+6,height:disc+6},"message box did not start as the logo rim");
     at(.5);
     check(aligned(box(logo()).width,disc) && box(pill).width>disc+6 && box(pill).width<box(frame).width &&
       box(pill).right-box(logo()).right<9,"message box does not follow the logo "+[who,box(pill).width,box(pill).right,box(logo()).right]);
     at(1);
     same(box(logo()),box($("book-model")),"logo jumped into the message box");
     same(box(pill),box(frame),"message box jumped into place");
     if(who==="gpt" && narrow.matches) same(box(logo()),start,"GPT logo moved on a phone");
     requestAnimationFrame=raf;
     leaveChat(); // Interrupting finishes the first change.
     requestAnimationFrame=()=>0;
     $("book-pin").textContent==="Unpin" || check(false,"interrupted transition lost the paragraph");
     at(0);
     same(box(logo()),start,"logo did not return to its place");
     requestAnimationFrame=raf;
     seat.click();
     await settled();
     check(!document.getAnimations().some(m=>m.effect.getTiming().duration===1000) && !$("book-left").offsetWidth &&
       $("book-model").classList.contains(who) && getComputedStyle(frame).opacity==="1","transition did not finish");
     leaveChat();
     await settled();
     same(box(logo()),start,"logo moved after returning");
   }
   $("book-pin").click();
   matchMedia=q=>q.includes("reduced-motion")?{matches:true}:watch(q);
 }
 doc.scrollTop=0; await tick();
 firstPara.click(); $("book-left").click();
 check($("book-model").classList.contains(PARTNER) && $("scroll").clientHeight>100,"reader chat");
 checkCompactEntry();
 check(selectionBelowHeader(),"selection toolbar moved when opening chat");
 check(["composer","book-shade"].every(id=>!parseFloat(getComputedStyle($(id)).borderTopWidth)),"line above the message box");
 const modelPanel=$("model-panel");
 // On a wide window or a portrait monitor the text stays next to the chat, and so does its review bar.
 const checkSplit=()=>{
   const box=n=>n.getBoundingClientRect(), text=box(doc), chat=box($("scroll")), entry=box(input.closest(".entry")), bar=box($("book-actions"));
   const middle=button=>{ const b=box(button); return button.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2)); };
   check(input.offsetWidth && entry.left>=chat.left && entry.right<=chat.right && entry.top>=chat.bottom-1,"message box left the chat "+[entry.left,entry.right,chat.left,chat.right]);
   check(innerHeight>innerWidth || aligned(text.bottom,innerHeight) && text.left>=entry.right,"the text lost its full height");
   check(reviewShown() && bar.left>=text.left && bar.right<=text.right && bar.top>=text.top && bar.bottom<=text.bottom &&
     Math.abs(bar.left+bar.right-text.left-text.right)<3 && readerFits() &&
     [...$("book-actions").querySelectorAll("button")].every(b=>b.scrollWidth<=b.clientWidth+1 && middle(b)),
     "review bar misplaced beside the chat "+[bar.left,bar.right,text.left,text.right]);
 };
 // The line between the panes can be dragged, remembers its place and resets on a double click.
 const checkDivider=()=>{
   const line=$("book-split"), upright=innerHeight>innerWidth, name=upright ? "split-tall" : "split-wide";
   const size=()=>{ const r=$("scroll").getBoundingClientRect(); return upright ? r.height : r.width; };
   const usual=size(), b=line.getBoundingClientRect(), x=b.left+b.width/2, y=b.top+b.height/2;
   check(line.contains(document.elementFromPoint(x,y)),"divider covered");
   line.setPointerCapture=()=>{};
   const drag=(dx,dy)=>{
     line.dispatchEvent(new PointerEvent("pointerdown",{clientX:x,clientY:y,button:0,bubbles:true,cancelable:true}));
     line.dispatchEvent(new PointerEvent("pointermove",{clientX:x+dx,clientY:y+dy,bubbles:true}));
     line.dispatchEvent(new PointerEvent("lostpointercapture",{bubbles:true}));
   };
   drag(60,-60);
   check(Math.abs(size()-usual-60)<8 && +localStorage.getItem(name)>0,"divider did not follow "+[usual,size()]);
   checkSplit();
   drag(3000,-3000); checkSplit(); drag(-3000,3000); checkSplit();
   line.ondblclick();
   check(Math.abs(size()-usual)<1 && !localStorage.getItem(name),"divider did not reset "+[usual,size()]);
 };
 // Beside the text only Hide chat and closing the reader end the split.
 const checkStaying=async()=>{
   const chat=$("scroll"), wait=()=>new Promise(resolve=>setTimeout(resolve,170));
   const stays=what=>check(chat.offsetWidth && input.offsetWidth && doc.offsetWidth && readerFits(),what+" closed the chat");
   const seen=node=>{ const a=node.getBoundingClientRect(), b=doc.getBoundingClientRect(); return a.bottom>b.top && a.top<b.bottom; };
   const all=()=>[...doc.querySelectorAll(".book-para")];
   stays("decision");
   const bars=[$("title").closest("header"),$("book-tools")].map(n=>n.getBoundingClientRect()), chatBox=chat.getBoundingClientRect(), textBox=doc.getBoundingClientRect();
   check($("title").offsetWidth>60 && $("chat-hide").offsetWidth && aligned(bars[0].left,chatBox.left) && aligned(bars[0].right,chatBox.right) &&
     aligned(bars[1].left,textBox.left) && aligned(bars[1].right,textBox.right) && $("book-back").textContent.startsWith("Pinned"),"each side needs its own bar");
   $("book-index").click(); [...pages.querySelectorAll(".book-list button")].at(-1).click(); await wait();
   check(!modal.open && doc.scrollTop>0,"contents did not move the text"); stays("contents");
   $("book-context").querySelector(".quote").click(); await wait();
   check(seen(doc.querySelector(".fixed")),"quote did not return to the paragraph"); stays("quote");
   $("book-find").click();
   const field=pages.querySelector("input"); field.value="a"; field.dispatchEvent(new Event("input")); await wait(); await wait();
   [...pages.querySelectorAll(".book-list button")].at(-1).click(); await wait();
   check(!modal.open,"search stayed open"); stays("search");
   const [a,b]=all(), number=p=>p.closest(".book-line").querySelector(".book-number");
   if($("book-pin").textContent==="Unpin") $("book-pin").click(); // Also releases a range left by an earlier check.
   stays("unpin");
   number(a).click(); stays("first paragraph of a range");
   check($("book-pin").textContent==="Cancel","range not started");
   $("book-back").click(); stays("return to the range start");
   number(b).click(); await wait(); stays("range");
   check(doc.querySelectorAll(".fixed").length===2 && $("book-context").textContent.includes("–¶"),"range not in the chat "+$("book-context").textContent+doc.querySelectorAll(".fixed").length);
   $("book-pin").click(); a.click(); stays("choosing a paragraph");
   $("book-menu").click();
   [...pages.querySelectorAll("button")].find(n=>n.querySelector(".draft-meta")).click(); await wait();
   check(!modal.open,"draft stayed open"); stays("draft");
   const old=[...$("log").querySelectorAll(".view-changes")].find(n=>n.dataset.outcome);
   old.click(); check(modal.open,"earlier version not shown"); $("journal-close").click(); stays("earlier version");
   // Reopening the reader brings the split back. Hiding the chat is remembered too.
   for(const shown of [true,false]){
     // The button that hides the chat stays on screen and brings it back.
     $("chat-hide").click(); await settled();
     { const b=$("chat-show").getBoundingClientRect();
       check(!input.offsetWidth && b.width>=40 && b.right<=$("book-index").getBoundingClientRect().left && !$("chat-hide").offsetWidth && readerFits() &&
         $("chat-show").contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2)),"no way back to the hidden chat"); }
     $("chat-show").click(); await settled(); stays("hiding and showing"); check($("chat-hide").title==="Hide chat" && !$("chat-show").offsetWidth,"toggle label");
     if(!shown) $("chat-hide").click();
     await settled();
     $("book-exit").click(); await until(()=>currentMode!=="book","reader still open");
     await book.open(); await until(()=>currentMode==="book" && doc.querySelector(".fixed,.in-scope"),"reader not reopened");
     check(!!input.offsetWidth===shown,"split not remembered "+shown);
   }
 };
 const viewChanges=row=>{
   click(row,"View changes");
   if(!splitView) return;
   checkSplit();
   checkDivider();
   leaveChat(); // The rest of the check reads without the chat.
 };
 const checkModelPanel=who=>{
   check(!modelPanel.hidden && modelPanel.dataset.agent===who &&
     modelPanel.querySelectorAll("fieldset").length===1 && modelPanel.querySelector("fieldset."+who+" select") &&
     !modelPanel.querySelector("input") && modelPanel.scrollWidth<=modelPanel.clientWidth+1 &&
     Math.abs(modelPanel.getBoundingClientRect().left+modelPanel.getBoundingClientRect().right-
       input.closest(".entry").getBoundingClientRect().left-input.closest(".entry").getBoundingClientRect().right)<3 &&
     modelPanel.getBoundingClientRect().right<=innerWidth+1 && modelPanel.getBoundingClientRect().top>=0,
     "avatar did not open just the selected model settings for "+who);
 };
 $("book-model").click();
 check(modelPanel.hidden,"logo in the message box opened model settings");
 {
   // The logo unfolds into a strip with the other speaker on top.
   $("toast").hidden=true; // Left over from an earlier check.
   const strip=()=>$("book-switch"), rect=n=>n.getBoundingClientRect(), log=$("scroll").scrollTop;
   await Promise.all(strip().getAnimations().map(a=>a.finished));
   const pick=strip().querySelector("button"), here=rect($("book-model")), above=rect(pick), frame=rect(strip());
   check(pick.classList.contains("gpt") && above.width===here.width && above.height===here.height && here.width===(narrow.matches ? 36 : 44) && aligned(above.left,here.left) &&
     above.bottom<here.top && frame.top>=0 && frame.right<=innerWidth && aligned(frame.bottom-here.bottom,above.top-frame.top) &&
     pick.contains(document.elementFromPoint(above.left+18,above.top+18)) &&
     $("book-model").contains(document.elementFromPoint(here.left+18,here.top+18)),"speaker strip layout");
   pick.click();
   check(!strip() && $("book-model").classList.contains("gpt") && input.placeholder.includes("GPT") &&
     Math.abs($("scroll").scrollTop-log)<2,"strip did not switch speaker");
   $("book-model").click();
   document.body.dispatchEvent(new PointerEvent("pointerdown",{bubbles:true}));
   check(!strip() && $("book-model").classList.contains("gpt"),"tap outside did not close the strip");
   $("book-model").click();
   input.value="Note"; input.dispatchEvent(new Event("input",{bubbles:true}));
   check(!strip() && $("book-model").hidden && $("send").offsetWidth,"strip stayed while writing");
   input.value=""; input.dispatchEvent(new Event("input",{bubbles:true}));
   $("book-model").click(); strip().querySelector("button").click();
 }
 showModels(true,PARTNER);
 checkModelPanel(PARTNER);
 check(modelPanel.querySelectorAll("select").length===(PARTNER==="gemini"?1:2),"unsupported effort settings");
 $("model-done").click();
 check(modelPanel.hidden && $("book-model").classList.contains(PARTNER),"model panel changed recipient");
 for(const who of ["user","gpt",PARTNER]){
   const row=messageNode({id:"reader-edges-"+who,who,text:wideText,ts:plan.ts,stage:"answer",status:"ok",
     book:{at:firstPara.dataset.block,keys:[firstPara.dataset.block]}});
   $("log").append(row);
   const discussionBox=$("log").getBoundingClientRect();
   const discussionInset=beside() && discussionBox.width<=400 ? 37 : inset; // A slim chat uses the phone's avatars.
   const bounds=row.querySelector(".bubble").getBoundingClientRect();
   check(aligned(bounds.left,discussionBox.left+discussionInset) &&
         aligned(bounds.right,discussionBox.right-discussionInset),"reader bubble edges "+[who,discussionBox.width,discussionInset,bounds.left-discussionBox.left,discussionBox.right-bounds.right,getComputedStyle(row).gridTemplateColumns]);
   check(row.querySelector(".chat-time").textContent.match(/^[0-9]+ [A-Za-z]+ \d\d:\d\d$/),"old message missing date or time");
   if(who!=="user"){
     row.querySelector(".face").click();
     checkModelPanel(who);
     $("model-done").click();
   }
   row.remove();
 }
 const excerptAtTop=()=>{
   const box=$("book-excerpt").getBoundingClientRect(),clear=$("book-clear-span").getBoundingClientRect();
   if(beside() || covering()) return selectionBelowHeader() && box.height>=40 && box.bottom<input.closest(".entry").getBoundingClientRect().top &&
     !$("book-context").offsetHeight && clear.width>=40 && !reviewShown() && readerFits();
   return selectionBelowHeader() && box.height>0 && (innerWidth>=1000 ? box.left>=$("book-back").getBoundingClientRect().right-1 && box.right<=$("book-range").getBoundingClientRect().left+1
       : box.top>=$("book-back").getBoundingClientRect().bottom-1) &&
     (narrow.matches || box.bottom<=doc.getBoundingClientRect().top) && clear.width>=(narrow.matches?44:40) && !reviewShown() && readerFits();
 };
 const selectStep=document.createRange(), sentence=firstPara.firstChild;
 selectStep.setStart(sentence,sentence.textContent.indexOf("step"));
 selectStep.setEnd(sentence,sentence.textContent.indexOf("step")+4);
 getSelection().removeAllRanges(); getSelection().addRange(selectStep);
 await until(()=>$("book-excerpt").textContent.includes("step"),"partner selection missing");
 check(excerptAtTop(),"partner preview misplaced");
 input.value="Is this readable?";
 $("book-clear-span").click();
 check($("book-excerpt").hidden && input.value==="Is this readable?" && firstPara.classList.contains("fixed") &&
   getSelection().isCollapsed,"clearing words lost the note or paragraph pin");
 getSelection().addRange(selectStep);
 await until(()=>$("book-excerpt").textContent.includes("step"),"cannot select words after clearing");
 await submit();
 await until(()=>$("log").querySelector("[data-live] .book-quote"),"live quote missing");
 const liveQuote=$("log").querySelector("[data-live] .book-quote");
 check(!liveQuote.closest(".msg").querySelector(".meta").textContent.includes("Review"),"live review tag");
 check(room.busy && readerFits(),"live review missing or reader overflowed");
 checkCompactEntry();
 check(liveQuote.textContent==="step" && liveQuote.nextElementSibling.matches(".bubble"),"unexpected live quote "+liveQuote.outerHTML);
 check($("book-excerpt").hidden && !$("book-excerpt").textContent.includes("step"),"word still limiting next note");
 check(firstPara.classList.contains("fixed"),"selection lost paragraph pin");
 tiny.click();
 check(tiny.classList.contains("fixed") && liveQuote.isConnected,"switching chapters dropped the live reply");
 drawLive();
 check($("log").querySelector("[data-live] .book-quote")?.textContent==="step","live message filtered by selection");
 await until(()=>!room.busy && room.messages.at(-1).book && room.messages.at(-1).who===PARTNER,"partner review missing");
 checkCompactEntry();
 const reviewId=room.messages.at(-1).id;
 const checkTimeOnly=node=>{
   const meta=node.querySelector(".meta");
   check(/^\d\d:\d\d$/.test(meta.querySelector(".chat-time").textContent) &&
     !/Revision|Review|First read/.test(meta.textContent),"redundant date or stage "+meta.textContent);
 };
 checkTimeOnly($("message-"+reviewId));
 checkTimeOnly($("log").querySelector(".msg.me"));
 const checkQuote=(id,text)=>{
   const card=$("message-"+id), quote=card.querySelector(".book-quote");
   check(quote?.textContent===text && quote.nextElementSibling.matches(".bubble") &&
     aligned(quote.getBoundingClientRect().left,card.querySelector(".bubble").getBoundingClientRect().left) &&
     quote.scrollWidth<=quote.clientWidth+1,"reply quote missing or misaligned");
 };
 checkQuote(reviewId,"step");
 firstPara.click();
 leaveChat();
 $("book-right").click();
 check($("log").textContent.includes("Change the adjective") && !$("log").textContent.includes("Earlier debate"),"shared review");
 leaveChat();
 const wordRange=document.createRange(), startNode=firstPara.firstChild;
 wordRange.setStart(startNode,startNode.textContent.indexOf("small"));
 wordRange.setEnd(startNode,startNode.textContent.indexOf("small")+5);
 getSelection().removeAllRanges(); getSelection().addRange(wordRange);
 await until(()=>$("book-excerpt").textContent.includes("small"),"word not pinned");
 check(excerptAtTop(),"reading preview misplaced");
 checkReadingControls();
 $("book-left").click();
 check(input.offsetWidth && $("book-excerpt").textContent.includes("small") && excerptAtTop(),"selection lost entering discussion");
 await swipeOn($("scroll"),100);
 await swipeOn(firstPara,-100);
 check($("book-model").classList.contains(PARTNER) && $("book-excerpt").textContent.includes("small"),"swipe lost words or recipient");
 leaveChat();
 checkReadingControls();
 $("book-right").click();
 check(excerptAtTop() && $("book-excerpt").textContent.includes("small"),"GPT preview misplaced");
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
 check($("book-excerpt").textContent.includes("small") && $("book-model").classList.contains("gpt"),"choosing model lost selection");
 const originalApi=api;
 api=async (path,...args)=>{if(path.endsWith("/book-turn"))throw Error("Offline");return originalApi(path,...args)};
 input.value="Use this advice"; input.dispatchEvent(new Event("input")); await submit();
 api=originalApi;
 check(input.value==="Use this advice" && !$("send").hidden && $("book-excerpt").textContent.includes("small") &&
   excerptAtTop(),"failed send lost selection");
 $("send").click();
 await until(()=>!room.busy && firstPara.querySelector("ins"),"reader suggestion");
 check(!input.value && $("send").hidden && $("book-model").offsetWidth,"logo not restored after sending");
 const sentCard=$("message-"+room.messages.at(-1).id);
 checkTimeOnly(sentCard);
 check(byline(sentCard)==="Sol 6.2 · high","GPT did not use selected settings");
 sentCard.querySelector(".face").click();
 checkModelPanel("gpt");
 chooseSetting(0,"");
 await until(()=>!room.choices.gpt.model && !room.choices.gpt.effort,"default model kept incompatible effort");
 check(byline(sentCard)==="Sol 6.2 · high","model switch relabeled a past turn");
 $("model-done").click();
 sideMark(firstPara,3);
 check(["ins","del"].every(tag=>getComputedStyle(firstPara.querySelector(tag)).backgroundColor!=="rgba(0, 0, 0, 0)"),
   "revision highlights lost");
 check(family(firstPara.querySelector("del"))===readerFont && family(firstPara.querySelector("ins"))===readerFont &&
   family(document.body)===textFont,"revision or chat font");
 check(room.messages.at(-1).who==="gpt" && firstPara.querySelector("del").textContent.trim()==="small","wrong replacement");
 const responseRow=$("message-"+room.messages.at(-1).id).querySelector(".book-response");
 check($("book-back").textContent.includes("¶1") && reviewShown()===splitView && !$("log").contains($("book-actions")) &&
   selectionBelowHeader() && responseRow.querySelectorAll("button").length===1 &&
   responseRow.querySelector("button").textContent==="View changes","review actions leaked into chat");
 viewChanges($("message-"+room.messages.at(-1).id));
 check(reviewShown() && selectionBelowHeader(),"pending review not reachable from chat");
 if(narrow.matches) await until(()=>reviewing() && getComputedStyle($("book-selection")).visibility==="hidden","selection row stayed during review");
 checkReadingControls();
 click($("book-actions"),"Preview");
 checkReadingControls();
 check(firstPara.textContent==="One 🪐 measured step." && readerFits(),"preview mismatch");
 click($("book-actions"),"Changes");
 click($("book-actions"),"Accept");
 await until(()=>!firstPara.querySelector("del") && firstPara.textContent.includes("measured"),"paragraph was not accepted");
 const checkOutcome=(id,accepted)=>{
   const decision=room.messages.find(m=>m.who==="system" && m.proposal===id);
   const link=$("message-"+id).querySelector(".book-response .view-changes");
   check(link?.textContent.trim()===(accepted?"Accepted":"Original kept") &&
     link.querySelector("svg") && link.getAttribute("aria-label").includes("View changes") &&
     (!decision || !$("message-"+decision.id)),"missing or duplicate outcome for "+id);
   return link;
 };
 checkOutcome(sentCard.id.slice("message-".length),true);
 checkReadingControls();
 drawLog();
 checkQuote(reviewId,"step");
 checkQuote(room.messages.findLast(m=>m.book && m.who==="gpt").id,"small");
 const oldEdit=room.messages.findLast(m=>m.book && m.who==="gpt");
 checkOutcome(oldEdit.id,true).click();
 check(modal.open && $("journal-title").textContent===oldEdit.book.label &&
   pages.textContent.includes("Accepted") && pages.querySelector(".history-prose ins")?.textContent.includes("measured"),
   "accepted status did not reopen its historical diff");
 $("journal-close").click();
 check(book.quotation({...oldEdit,book_quote:null}).textContent==="small","older quote followed accepted text");
 const oldReview={book:oldEdit.book,span:[6,14],proposal:oldEdit.id};
 check(book.quotation(oldReview).textContent==="measured" &&
   !book.quotation({...oldReview,proposal:"missing"}),"wrong version used to restore quote");
 const longSource="A long sentence. ".repeat(20)+"$x_2$";
 const longQuote=book.quotation({book_quote:longSource});
 check(longQuote.matches("details") && longQuote.textContent.endsWith("…"),"long quote covered reply");
 longQuote.open=true;
 await until(()=>longQuote.querySelector("math msub"),"expanded quote lost math");
 check($("log").querySelectorAll(".book-quote").length===2 && !$("log").querySelector(".me .book-quote"),
   "quote repeated on author or decision");
 doc.querySelector("h2 button").click();
 check(tiny.classList.contains("fixed") && !paragraphs[4].classList.contains("fixed"),"wrong section");
 $("book-index").click();
 check(pages.querySelectorAll(".book-list button:not(.book-expand)").length===4 && fits(),"contents");
 pages.querySelector(".book-list button").click();
 $("book-find").click(); const query=pages.querySelector(".book-query");
 query.value="measured"; query.dispatchEvent(new Event("input"));
 check(pages.querySelectorAll(".book-list button").length===1,"search draft");
 pages.querySelector(".book-list button").click();
 const part=paragraphs.at(-2);
 part.scrollIntoView();
 const titleNode=document.createTreeWalker(part.querySelector("strong"),NodeFilter.SHOW_TEXT).nextNode();
 const start=titleNode.data.indexOf("Learned");
 wordRange.setStart(titleNode,start); wordRange.setEnd(titleNode,start+7);
 getSelection().removeAllRanges(); getSelection().addRange(wordRange);
 await until(()=>$("book-excerpt").textContent.includes("Only “Learned”"),"word in title not pinned");
 $("book-right").click();
 input.value="Change this word"; await submit();
 await until(()=>!room.busy && part.querySelector("strong ins"),"title suggestion");
 viewChanges($("message-"+room.messages.at(-1).id));
 click($("book-actions"),"Accept");
 await until(()=>!part.querySelector("del") && part.querySelector("strong")?.textContent.includes("measured"),"title not accepted");
 const checkBookOrder=()=>{
   const wanted=room.messages.filter(m=>m.book && m.writing!=="decision").map(m=>"message-"+m.id);
   const shown=[...$("log").children].map(node=>node.id);
   check(shown.join()===wanted.join(),"reader lost or reordered messages across chapters");
   for(const meta of $("log").querySelectorAll(".me .meta")){
     check(meta.textContent===meta.querySelector("time").textContent+NAMES.user,"extra paragraph label beside nickname");
   }
   for(const m of room.messages.filter(m=>m.book && m.writing==="decision"))
     checkOutcome(m.proposal,!!Object.keys(m.revisions).length);
 };
 // Revisit an older paragraph after editing another chapter, then switch speakers.
 firstPara.click();
 $("book-left").click();
 checkBookOrder();
 {
   const test=turnCard({...oldEdit,id:"test-footer",steps:Array(12).fill("Check text"),secs:79});
   test.id="message-test-footer";
   $("log").append(test);
   const row=test.querySelector(".book-response"),summary=row.querySelector("summary");
   const bounds=()=>summary.getBoundingClientRect();
   const checkFooter=()=>{
     const button=row.querySelector("button").getBoundingClientRect();
     check(bounds().height>=44 && button.height>=44 && aligned(bounds().top,button.top) &&
       bounds().right<=button.left && row.scrollWidth<=row.clientWidth+1,
       "reply footer wrapped, overlapped or clipped on "+innerWidth);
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
 part.click();
 check(atEnd() && lastTurn.isConnected,"selecting a paragraph rebuilt the log or moved off latest");
 const browsing=chatPane.scrollHeight-chatPane.clientHeight-$("log").offsetTop-5>=80; // A tall pane may show the whole log.
 chatPane.scrollTop=$("log").offsetTop+5;
 if(browsing) await until(()=>!stick,"could not browse older reader messages");
 const topBefore=$("message-"+reviewId).getBoundingClientRect().top;
 firstPara.click();
 await swipeOn(chatPane,100);
 await swipeOn(firstPara,-100);
 await tick();
 check(stick!==browsing && (!browsing || Math.abs($("message-"+reviewId).getBoundingClientRect().top-topBefore)<2) &&
   $("book-model").classList.contains(PARTNER),"swipe moved older messages or changed recipient");
 leaveChat();
 $("book-right").click();
 await tick();
 check(stick!==browsing && lastTurn.isConnected && (!browsing || Math.abs($("message-"+reviewId).getBoundingClientRect().top-topBefore)<2),
   "lost chat reading position on paragraph or agent switch");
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
 check(currentMode!=="book","reader leaked to another chat");
 openThread(ids[1]); await wait(ids[1]);
 await until(()=>currentMode==="book" && doc.querySelector(".confirmed")?.textContent.includes("measured"),"reader draft not restored");
 $("book-left").click();
 checkBookOrder();
 check(atEnd(),"reopened discussion missed the most recent turn");
 leaveChat();
 // Keep the new reader open while the original chat submits a revision via its own API.
 const originalChat=room.title, originalBase=room.messages.findLast(m=>m.book).id;
 const sibling=await api("/api/threads",{project:room.project});
 openThread(sibling.id); await wait(sibling.id);
 input.value="/revise"; await submit();
 await until(()=>currentMode==="book" && doc.querySelectorAll(".confirmed").length===2,"shared draft not loaded");
 const newParagraphs=doc.querySelectorAll(".book-para");
 newParagraphs[1].click();
 $("book-right").click();
 input.value="Keep my unsent note";
 input.dispatchEvent(new Event("input"));
 leaveChat();
 $("book-menu").click();
 check($("journal-title").textContent.includes("Shared draft") && pages.textContent.includes(originalChat) &&
       $("journal-tools").textContent.includes("2 accepted paragraphs") && fits(),"draft attribution or geometry");
 check($("book-count").hidden && !pages.querySelector("select,.selection-tools") &&
   pages.querySelector('.draft-list [data-draft="Accepted"] small')?.textContent.includes("measured"),"draft preview or controls");
 click(pages,"History");
 pages.querySelector(".reference summary").click();
 await until(()=>pages.querySelector(".history-prose ins"),"version diff unavailable");
 checkInlineEdits(pages);
 check(pages.textContent.includes("Accepted") && pages.textContent.includes("measured") &&
       !pages.textContent.includes("A more precise word.") && !pages.textContent.includes("Change this word"),
       "shared history lost edits or leaked chat");
 click(modal,"Back to drafts");
 const source=await api("/api/threads/"+ids[1]+"/book",{});
 await api("/api/threads/"+ids[1]+"/book-turn",{base:originalBase,draft:source.drafts.version,
   path:source.chapters[0].path,stamp:source.chapters[0].stamp,at:newParagraphs[1].dataset.block,
   agent:"gpt",stage:"rewrite",text:"Change this sentence"});
 await until(()=>newParagraphs[1].querySelector("ins") && pages.textContent.includes("1 pending"),"live draft not synced");
 check(!room.messages.length && fits(),"foreign chat copied or overflow");
 check(!$("book-count").hidden && $("book-count").textContent==="1" &&
   $("journal-tools").textContent.includes("Excludes pending") &&
   pages.querySelector(".draft-list section")?.dataset.draft==="Pending","pending revision not prioritized");
 $("journal-close").click();
 $("book-right").click();
 await submit();
 check(input.value==="Keep my unsent note" && $("send-error").textContent.includes("changed"),"stale note sent or lost");
 input.value="";
 $("book-menu").click();
 const beforeReviewCopy=copied.length;
 click(modal,"Copy accepted edits");
 await until(()=>copied.length>beforeReviewCopy && !$("toast").hidden && $("toast").textContent.startsWith("Copied"),"missing copy confirmation");
 pages.querySelector('[data-draft="Pending"] .book-row > button').click();
 check(!modal.open && newParagraphs[1].classList.contains("fixed") && !$("book-actions").hidden,"pending link did not open the edit");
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
 await until(()=>currentMode==="book" && doc.querySelectorAll(".confirmed").length===3,"shared decision lost");
 checkOutcome(externalDecision.proposal,true);
 const confirmed=doc.querySelector(".book-para"), measured=confirmed.firstChild;
 const offset=measured.textContent.indexOf("measured");
 const removeWord=document.createRange();
 removeWord.setStart(measured,offset); removeWord.setEnd(measured,offset+8);
 getSelection().removeAllRanges(); getSelection().addRange(removeWord);
 await until(()=>$("book-excerpt").textContent.includes("measured"),"deletion selection missing");
 $("book-right").click();
 input.value="Remove this"; await submit();
 await until(()=>!room.busy && confirmed.querySelector("del"),"no deletion preview");
 const deletion=room.messages.at(-1);
 check(deletion.text==="Remove it." && deletion.book_quote==="measured" &&
   confirmed.querySelector("del").textContent.trim()==="measured" && !confirmed.querySelector("ins"),
   "selected deletion still pending as an empty code block");
 click($("message-"+reviewId),"Use feedback");
 const extend=pages.querySelectorAll("select")[1];
 extend.selectedIndex=1; extend.dispatchEvent(new Event("change"));
 pages.querySelector("textarea").value="Keep the example";
 check(!modal.textContent.includes("Draft with") && fits(),"feedback allowed conflicting changes");
 click(modal,"Review pending");
 check(!modal.open && reviewShown(),"feedback conflict did not return to pending edit");
 $("book-right").click();
 click($("message-"+reviewId),"Use feedback");
 check(pages.querySelector("textarea").value==="Keep the example","reviewing an overlap lost feedback notes");
 click(modal,"Cancel");
 input.value="这两段能不能合并一下"; await submit();
 check(modal.open && pages.textContent.includes("Review pending") && !pages.textContent.includes("Include next"),
   "ambiguous join allowed overwriting a pending edit");
 pages.querySelector(".book-row button").click();
 check(!modal.open && reviewShown() && input.value==="这两段能不能合并一下","pending link lost note");
 marker(confirmed).click(); marker(doc.querySelectorAll(".book-para")[1]).click();
 $("book-right").click();
 await submit();
 check(modal.open && pages.textContent.includes("Review pending"),"range join missed pending edit");
 pages.querySelector(".book-row button").click();
 input.value="";
 click($("book-actions"),"Preview");
 check(confirmed.textContent==="One 🪐 step." && readerFits(),"word deletion spacing or layout");
 click($("book-actions"),"Keep original");
 await until(()=>confirmed.textContent==="One 🪐 measured step.","failed to dismiss deletion");
 checkOutcome(deletion.id,false);
 // Joining changes the document, including the scope used by the next reader.
 const paraList=()=>doc.querySelectorAll(".book-para"), countBefore=paraList().length;
 const secondText=paraList()[1].textContent;
 {
   const before=room.messages.length, note="这两段能不能合并一下";
   paraList()[1].click();
   $("book-right").click();
   input.value=note; await submit();
   const options=pages.querySelectorAll(".book-row button");
   check(modal.open && options.length===2 && options[0].textContent.includes("Include previous") &&
     options[1].textContent.includes("Include next") && options[1].textContent.includes("Other text.") &&
     !room.busy && room.messages.length===before && input.value===note && fits(),"ambiguous merge guessed a direction");
   options[1].click();
   check(!modal.open && input.offsetWidth && input.value===note && doc.querySelectorAll(".fixed").length===2 &&
     $("book-back").textContent.includes("¶2–¶3") && readerFits(),"wrong join targets or note lost");
   await submit();
   await until(()=>paraList().length===countBefore-1 && $("book-actions").textContent.includes("Keep separate"),"no pair preview");
   check(reviewShown() && $("book-back").textContent.includes("¶2–3") &&
     !input.value && !room.busy && room.messages.length===before+1,"join launched worker or targeted wrong paragraph");
   if(splitView){ checkSplit(); leaveChat(); await tick(); } // The proposal appears beside the chat.
   checkReadingControls();
   click($("book-actions"),"Keep separate");
   await until(()=>paraList().length===countBefore,"pair rejection lost a paragraph");
 }
 paraList()[1].click();
 $("book-range").click();
 click(modal,"Join with previous paragraph");
 await until(()=>paraList().length===countBefore-1 && $("book-actions").textContent.includes("Keep separate"),"join not projected");
 check($("book-back").textContent.includes("¶1–2") && paraList()[0].classList.contains("fixed") && readerFits(),"join range or layout");
 click($("book-actions"),"Keep separate");
 await until(()=>paraList().length===countBefore,"join rejection did not restore source blocks");
 check(paraList()[1].textContent===secondText,"second paragraph was lost");
 paraList()[1].click();
 $("book-right").click();
 input.value="这里跟前面一段连起来"; await submit();
 await until(()=>paraList().length===countBefore-1 && $("book-actions").textContent.includes("Accept"),"chat join");
 click($("book-actions"),"Preview");
 check(paraList()[0].textContent==="One 🪐 measured step.\n"+secondText && readerFits(),"preview not one paragraph");
 click($("book-actions"),"Accept");
 await until(()=>paraList()[0].classList.contains("confirmed") && $("book-actions").hidden,"joined draft not accepted");
 checkOutcome(room.messages.at(-1).proposal,true);
 check(paraList().length===countBefore-1 && paraList()[1].textContent==="Other text.","join changed unrelated paragraphs");
 $("book-menu").click();
 click(pages,"History");
 check(pages.querySelectorAll("details.reference").length>=5,"earlier history missing after join");
 $("journal-close").click();
 const splitRange=document.createRange(), joinedNode=paraList()[0].firstChild;
 const boundary=joinedNode.textContent.indexOf("\n")+1;
 splitRange.setStart(joinedNode,boundary); splitRange.setEnd(joinedNode,boundary+2);
 getSelection().removeAllRanges(); getSelection().addRange(splitRange);
 await until(()=>$("book-excerpt").textContent.includes("Only"),"selection in joined paragraph");
 $("book-range").click();
 click(modal,"Split before selection");
 await until(()=>$("book-actions").textContent.includes("Accept") && paraList()[0].querySelector(".paragraph-break"),"no split preview");
 click($("book-actions"),"Preview");
 check(paraList()[0].textContent==="One 🪐 measured step.\n\n"+secondText && readerFits(),"split preview or layout");
 click($("book-actions"),"Accept");
 await until(()=>paraList().length===countBefore && $("book-actions").hidden,"split did not create independent paragraphs");
 paraList()[1].click();
 check($("book-back").textContent.includes("¶1–2.2") && paraList()[1].textContent===secondText &&
   !paraList()[0].classList.contains("fixed") && readerFits(),"split child not independent");
 paraList()[0].click();
 marker(paraList()[0]).click();
 check($("book-pin").textContent==="Cancel" && readerFits(),"range start");
 paraList()[1].click();
 check(paraList()[0].classList.contains("fixed") && paraList()[1].classList.contains("fixed") &&
   !paraList()[2].classList.contains("fixed") && readerFits(),"reader range not pinned");
 $("book-range").click();
 click(modal,"Join selected paragraphs");
 await until(()=>paraList().length===countBefore-1 && $("book-actions").textContent.includes("Keep separate"),"range join");
 click($("book-actions"),"Keep separate");
 await until(()=>paraList().length===countBefore,"range rejection");
 // Deleting a paragraph is a suggestion like any other, and can be undone from Drafts.
 paraList()[1].click();
 $("book-range").click();
 click(modal,"Delete paragraph");
 await until(()=>$("book-actions").textContent.includes("Accept") && paraList()[1].querySelector("del"),"no deletion diff");
 check(paraList()[1].querySelector("del").textContent.replace(/\s+/g," ").trim()===secondText.replace(/\s+/g," ").trim() && !$("book-actions").textContent.includes("Preview") &&
   paraList().length===countBefore && readerFits(),"deletion preview");
 click($("book-actions"),"Accept");
 await until(()=>paraList().length===countBefore-1 && $("book-actions").hidden,"deleted paragraph still in the text");
 check(paraList()[1].textContent==="Other text." && readerFits(),"wrong paragraph deleted");
 $("book-menu").click();
 const cutRow=[...pages.querySelectorAll(".book-row")].find(row=>row.textContent.includes("Restore"));
 check(cutRow.closest("[data-draft]").dataset.draft==="Accepted" && cutRow.querySelector("del") && fits() &&
   pages.textContent.includes("Edit a passage"),"deletion missing from Drafts");
 click(cutRow,"Restore");
 await until(()=>paraList().length===countBefore,"paragraph not restored");
 check(paraList()[1].textContent===secondText,"restored text differs");
 $("journal-close").click();
 // Turn earlier feedback on one paragraph into a reviewable range draft.
 paraList()[0].click();
 $("book-left").click();
 input.value="Suggest a new structure"; await submit();
 await until(()=>!room.busy && room.messages.at(-1).text.startsWith("1. "),"missing range advice");
 const advice=room.messages.at(-1);
 click($("message-"+advice.id),"Use feedback");
 const [fromPara,toPara]=pages.querySelectorAll("select");
 check(fromPara.selectedIndex===0 && toPara.selectedIndex===0 && fits(),"feedback expanded beyond its scope");
 toPara.selectedIndex=2; toPara.dispatchEvent(new Event("change"));
 pages.querySelector("textarea").value="Use this plan";
 click(modal,"Draft with "+NAMES[PARTNER]);
 await until(()=>!room.busy && room.messages.at(-1).text==="Reorganized." && $("book-actions").textContent.includes("Accept"),"range draft");
 const revision=room.messages.at(-1);
 check(advice.who===PARTNER && !advice.revisions && revision.who===PARTNER && $("book-model").classList.contains(PARTNER),
   "the open chat did not write the draft");
 check(revision.feedback===advice.id && revision.book.keys.length===3 &&
   room.messages.at(-2).text.includes("Use this plan"),"plan or notes lost");
 viewChanges($("message-"+revision.id));
 check(paraList()[1].querySelector("del") && readerFits() && $("book-back").textContent.includes("3 of 3"),"missing range diff");
 const written=$("book-actions").querySelector(".review-nav .face");
 check(written?.classList.contains(PARTNER) && written.offsetWidth && written.closest("button").title.includes(NAMES[PARTNER]),"draft has no author");
 const reads=$("book-context").querySelector(".first-read");
 check(reads.textContent==="GPT · First read","the writer would read its own draft first");
 marker(paraList()[2]).click();
 check($("book-actions").hidden && !$("book-range").hidden && readerFits(),"decision still active while selecting");
 $("book-pin").click();
 check(paraList()[1].querySelector("del") && !$("book-actions").hidden,"cancel lost the pending revision");
 click($("book-actions"),"Preview");
 check(paraList()[0].textContent==="Combined opening." && paraList()[1].hidden && !marker(paraList()[1]).offsetHeight &&
   paraList()[2].querySelector(".paragraph-break") && readerFits(),"range preview");
 click($("book-actions"),"Accept");
 await until(()=>paraList()[1].textContent==="The example." && paraList()[2].textContent==="Conclusion.","range changes missing");
 check(paraList()[0].textContent==="Combined opening." && paraList()[3].textContent==="Tiny paragraph." && readerFits(),"wrong reflow boundaries");
 check(marker(paraList()[0]).dataset.number==="1–2" && marker(paraList()[1]).dataset.number==="3.1","stale markers");
 marker(paraList()[0]).click(); marker(paraList()[1]).click();
 $("book-left").click();
 input.value="Read the pinned range"; await submit();
 await until(()=>!room.busy && room.messages.at(-1).text.startsWith("1. "),"range review failed");
 const selectedRange=room.messages.at(-1).book;
 check(selectedRange.keys.length===2 && selectedRange.keys[1]===paraList()[1].dataset.block,"wrong review selection");
 leaveChat();
 $("book-right").click();
 input.value="Revise the pinned range"; await submit();
 await until(()=>!room.busy && room.messages.at(-1).text==="Two edits." && $("book-back").textContent.includes("2 of 2"),
   "range revision not synced to reader");
 check(room.messages.at(-1).book.at===selectedRange.at && !room.messages.at(-1).feedback,"selection lost across agents");
 check(readerFits(),"reader overflow after switching agents");
 // Several changes: count, step through and continue after each decision.
 {
   const target=paraList()[4];
   leaveChat(); $("book-pin").click(); target.click();
   $("book-right").click();
   input.value="Revise this one too"; await submit();
   await until(()=>!room.busy && target.querySelector("ins"),"second change");
   const place=()=>$("book-actions").querySelector(".review-place")?.textContent || "";
   const id=room.messages.at(-1).id;
   viewChanges($("message-"+id));
   if(splitView) await tick(); // Let the review bar reflow after closing the chat.
   check(place().startsWith("2 of 2") && $("book-count").textContent==="2" && readerFits(),"change counter "+place());
   checkReadingControls();
   const step=label=>$("book-actions").querySelector('[aria-label="'+label+'"]').click();
   step("Next change"); check(place().startsWith("1 of 2") && place().includes("2 of 2 edited"),"next change "+place());
   checkReadingControls();
   step("Previous change"); check(place().startsWith("2 of 2"),"previous change");
   step("Previous change");
   input.value="Not sent yet";
   click($("book-actions"),"Keep original");
   await until(()=>$("book-count").textContent==="1","first decision");
   check($("book-actions").hidden && input.value==="Not sent yet","moved on with an unsent note");
   input.value="";
   await refresh();
   check(overview.waiting.some(item=>item.kind==="changes" && item.count===1),"pending change not in the waiting list");
   $("book-exit").click();
   if(narrow.matches) showSide(true);
   todo("changes").click();
   await until(()=>currentMode==="book" && target.isConnected===false && !$("book-actions").hidden,"waiting row did not open the change");
   check(!place().includes(" of ") && doc.querySelector(".fixed ins"),"single change shows a counter");
   await until(()=>room && !room.busy,"idle");
   // Leave two changes, decide the first, and expect the second.
   doc.querySelectorAll(".book-para")[0].click();
   $("book-right").click();
   input.value="And this one"; await submit();
   await until(()=>!room.busy && $("book-count").textContent==="2","two changes again");
   viewChanges($("message-"+room.messages.at(-1).id));
   check(place().startsWith("1 of 2"),"reading order");
   click($("book-actions"),"Keep original");
   await until(()=>$("book-count").textContent==="1" && !$("book-actions").hidden && doc.querySelector(".fixed ins"),"did not continue with the next change");
   // Beside the text a decision does not need to close the chat.
   if(splitView){ $("book-right").click(); checkSplit(); }
   click($("book-actions"),"Keep original");
   await until(()=>$("book-count").hidden && $("book-actions").hidden,"last decision");
   if(splitView) await checkStaying();
   await refresh();
   check($("waiting").hidden,"waiting list kept a decided change");
 }
 if(narrow.matches && !splitView){
   const shell=doc.closest(".room"), strip=$("book-strip"), shown=node=>getComputedStyle(node).visibility==="visible";
   $("book-pin").click();
   if($("book-pin").textContent==="Unpin") $("book-pin").click();
   doc.scrollTop=0; await tick();
   const line=doc.querySelectorAll(".book-para")[3];
   for(const y of [40,140,300]){
     doc.scrollTop=0; void doc.offsetHeight;
     const from=line.getBoundingClientRect().top;
     doc.scrollTop=y;
     check(aligned(from-line.getBoundingClientRect().top,doc.scrollTop),"bars moved the text at "+y);
     await tick();
   }
   await until(()=>shell.classList.contains("bars-away") && !shown($("book-tools")) && !shown($("book-selection")) && shown(strip),"bars stayed while reading on");
   check(strip.textContent.includes("¶") && (splitView || $("book-left").offsetWidth && $("book-right").offsetWidth),"position strip or speakers missing");
   doc.scrollTop-=40;
   await until(()=>!shell.classList.contains("bars-away") && shown($("book-tools")) && selectionBelowHeader(),"bars did not return");
   doc.scrollTop+=80;
   await until(()=>shown(strip),"bars did not hide again");
   strip.click();
   await until(()=>shown($("book-selection")),"strip tap did not return the bars");
   // The chat follows the finger. Stopping half way changes nothing.
   await until(()=>$("book-pin").textContent==="Pin","reader still pinned");
   const y=doc.scrollTop, point=x=>({clientX:x,clientY:300,identifier:1});
   const touch=(node,type,x,wait)=>node.dispatchEvent(Object.assign(new Event(type,{bubbles:true,cancelable:true}),
     {touches:type==="touchend"?[]:[point(x)],changedTouches:[point(x)]}));
   const from=innerWidth-60;
   matchMedia=watch; // With the real movement from here on.
   touch(line,"touchstart",from); touch(line,"touchmove",from-30); touch(line,"touchmove",from-90);
   check(shell.classList.contains("sliding") && aligned($("scroll").getBoundingClientRect().left,shell.clientWidth-90) &&
     aligned($("composer").getBoundingClientRect().left,0) && shown(doc),"chat does not follow the finger");
   {
     const pill=$("book-pill").getBoundingClientRect().width, full=input.closest(".entry").getBoundingClientRect().width;
     const show=$("chat-show").getBoundingClientRect(), name=$("book-index").getBoundingClientRect(), header=$("title").closest("header").getBoundingClientRect();
     check(aligned(header.left,shell.clientWidth-90) && show.width>=44 && name.left>=show.right-1,"headers overlap during a swipe "+[header.left,show.left,show.right,name.left]);
     check(aligned(pill,42+(full-42)*90/shell.clientWidth),"message box does not follow the finger "+[pill,full]);
   }
   await new Promise(r=>setTimeout(r,120));
   touch(line,"touchend",from-90);
   await settled();
   check(!shell.classList.contains("discuss") && !input.offsetWidth && $("book-pin").textContent==="Pin" &&
     getComputedStyle(doc).transform==="none" && Math.abs(doc.scrollTop-y)<1,"cancelled swipe changed the reader");
   checkReadingControls();
   touch(line,"touchstart",from); touch(line,"touchmove",from-30); touch(line,"touchmove",40);
   await new Promise(r=>setTimeout(r,120));
   touch(line,"touchend",40); await settled();
   check(shell.classList.contains("discuss") && input.offsetWidth && getComputedStyle($("scroll")).transform==="none","long swipe did not open the chat");
   await swipeOn($("scroll"),100);
   checkReadingControls();
 }
 // Applied edits leave the handoff but stay in the history.
 {
   const handoff=copied.length;
   $("book-menu").click();
   const accepted=pages.querySelectorAll('[data-draft="Accepted"] .book-row').length;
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
   group("Earlier").querySelector(".book-row button").click();
   check(pages.querySelector(".draft-history"),"applied edit lost its history");
   $("journal-close").click(); $("book-exit").click();
   await api("/api/test-land",{text:""});
   await book.open();
 }
 $("book-exit").click();
 check(currentMode==="ask" && !$("log").textContent.includes("Is this readable?"),"reader conversation leaked into chat");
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
   await until(()=>currentMode==="book" && !modal.open,"paper did not open");
   const paras=()=>[...doc.querySelectorAll(".book-para")], text=doc.textContent;
   check(paras().length===18 && !/Hidden|author/.test(text) && text.includes("Extra detail"),"paper content "+paras().length);
   const own=paras()[0], wide=document.createRange(); wide.selectNodeContents(own);
   await until(()=>!own.textContent.includes("$"),"unit not drawn");
   check(own.querySelector("strong").textContent.startsWith("Aim.") && !/lead|speed/.test(own.textContent),"own commands "+own.textContent);
   check(notation.selection(own,"\\lead{Aim}To test in \\speed{}.",wide)?.text.includes("speed{}"),"own command selection");
   paras()[9].click(); await tick();
   check($("book-pin").closest(".room").textContent.includes("¶10"),"continuous number");
   $("book-index").click();
   const names=[...pages.querySelectorAll(".book-list .book-row, .book-list > button")];
   check(names.length===2 && pages.textContent.includes("Methods") && pages.textContent.includes("More methods") && fits(),"two documents in contents");
   $("journal-close").click();
   // Reopening goes straight to the paper. Drafts can change it.
   $("book-exit").click(); await start();
   await until(()=>currentMode==="book" && paras().length===18,"choice not remembered");
   check(!modal.open,"asked again");
   $("book-menu").click(); click(pages,"Change manuscript");
   await until(()=>$("journal-title").textContent==="Choose manuscript" && box("supplement").checked,"change manuscript");
   box("supplement").click(); open().click();
   await until(()=>!modal.open && paras().length===17,"single paper");
   $("book-index").click();
   const rows=[...pages.querySelectorAll(".book-list button")].map(b=>b.textContent);
   check(rows.join("|")==="Abstract|Purpose|Introduction|Methods|Data" && fits(),"sections first "+rows.join("|"));
   click(pages,"Methods"); await until(()=>!modal.open,"contents navigation");
   $("book-exit").click();
 }
 await api("/api/done",{ok:true,width:innerWidth,height:innerHeight,dark:matchMedia("(prefers-color-scheme: dark)").matches,reduced,append_ms:times});
})().catch(err=>api("/api/done",{ok:false,error:String(err),stack:err.stack}));
'''.replace("ROOMS",json.dumps(ids)).replace("LOGIN",json.dumps(app.code)).replace("GAMMA",json.dumps(str(root/"gamma")))
    app.assets["/app.js"]=(kind,js+injected)
    threading.Thread(target=server.serve_forever,daemon=True).start()
    width = "320" if "--small" in sys.argv else "390" if "--mobile" in sys.argv else "1080" if "--portrait" in sys.argv else "720" if "--tall" in sys.argv else "1280"
    height = "1920" if "--portrait" in sys.argv else "1280" if "--tall" in sys.argv else "844"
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
