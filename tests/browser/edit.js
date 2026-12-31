// The author changes a paragraph by hand: in place, without a model, and out of the chat's way.
if(!narrow.matches){ // A folded sidebar is remembered. The next visit starts with it, before the page is shown.
  if(!sessionStorage.getItem("again")){ sessionStorage.setItem("again","1"); localFlag("folded",true); location.reload(); await new Promise(()=>{}); }
  await until(()=>main.offsetWidth,"the page did not open with a folded sidebar");
  check($("app").matches(".side-closed") && !$("app").matches(".side-moving"),"the sidebar was not folded at the start");
  localFlag("folded",false); showSide(true); await checkSide(true); await until(()=>!sideMove.length,"the sidebar did not unfold");
}
// Exercise the fallback in one phone profile, with native sizing in the others.
if (reduced) {
  still.insertRule("textarea.by-hand { field-sizing: fixed !important; }");
  const supports = CSS.supports.bind(CSS);
  CSS.supports = (property, ...args) => property !== "field-sizing" && supports(property, ...args);
}
const checkEditing=async paras=>{
  // An equation or a title that was just written into a paragraph is drawn, not shown as TeX.
  for(const env of ["equation","align*","gather"]){ const div=el("div",{},...prose("One.\n\\begin{"+env+"}\nx = y^2 \\label{eq:n}\n\\end{"+env+"}\nTwo.")); document.body.append(div); await until(()=>div.querySelector("math"),"a new "+env+" is not drawn"); check(div.querySelector(".tex-display") && !/begin|label/.test([...div.childNodes].filter(x=>x.nodeType===3).map(x=>x.data).join("")),"TeX beside a new "+env); div.remove(); }
  { const div=el("div",{},...prose("\\paragraph{New title.}\nText.")); check(div.querySelector("strong")?.textContent.includes("New title."),"a new title is not bold "+div.innerHTML); }
  const own=$("book-pages"), area=$("book-actions"), rect=n=>n.getBoundingClientRect(), field=()=>own.querySelector("textarea"), line=n=>paras()[n].parentElement, acts=()=>own.querySelector(".hand-acts"), keys=()=>[...acts()?.children||[]].map(b=>b.textContent).join();
  const type=text=>{ field().value=text; field().dispatchEvent(new Event("input")); }, tapText=n=>{ getSelection().removeAllRanges(); paras()[n].click(); };
  if(!splitView && $("scroll").offsetHeight){ $("chat-hide").click(); await settled(); }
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
  { type(Array(14).fill(before).join(" ")); const number=marker(paras()[n]).closest(".book-number").style, edge=()=>rect(doc).top+(narrow.matches && !beside() ? parseFloat(getComputedStyle(doc.closest(".room")).getPropertyValue("--head")) : 0);
    doc.scrollTop+=rect(field()).top-rect(doc).top+rect(field()).height/2; await tick(); await tick();
    check(rect(field()).top<rect(doc).top && Math.abs(rect(marker(paras()[n])).top-edge())<=2 && [...acts().children].every(sees) && !doc.closest(".room").classList.contains("bars-away"),"the buttons scrolled away "+JSON.stringify([rect(field()).top,rect(marker(paras()[n])).top,edge()]));
    number.setProperty("--above","150px"); await tick(); check(Math.abs(rect(marker(paras()[n])).top-rect(doc).top-150)<=1 && sees(save()),"the keyboard pushed the buttons out of sight"); number.removeProperty("--above");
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
  const source=room.messages.at(-1).revisions[b]; await api("/api/threads/"+room.id+"/book-edit",{scope:book.scope(),path,at:b,was:source,text:before}); await until(()=>!field() && words()===before,"the other change did not arrive");
  check(line(n).classList.contains("unsaved"),"my words were lost"); marker(paras()[n]).click(); check(field().value===before && own.querySelector(".hint.by-hand").textContent.includes("My words."),"the two versions");
  tapText(n+1); check(!field() && line(n).classList.contains("unsaved"),"looking at both threw my words away"); marker(paras()[n]).click(); check(own.querySelector(".hint.by-hand")?.textContent.includes("My words."),"my words are gone"); click(acts(),"Cancel"); check(!own.querySelector(".by-hand,.hand-acts,.editing") && !line(n).classList.contains("unsaved"),"traces of the editor"); check(!localStorage.getItem("unsaved-"+room.project),"words left in the browser");
};
await newPaper();
input.value="/revise"; await submit(); await until(()=>modal.open,"manuscript chooser");
boxFor("manuscript").click(); click($("journal-actions"),"Open");
await until(()=>book.active() && !modal.open && doc.querySelector(".book-para"),"paper did not open");
atRest();
await checkEditing(paraList);

{ // Everything that the printed contents leave out can be changed: a title with its text, an equation and the cells of a table.
  const own=$("book-pages"), fields=()=>[...own.querySelectorAll("textarea.by-hand")], put=(f,text)=>{ f.value=text; f.dispatchEvent(new Event("input")); }, save=()=>click(own.querySelector(".hand-acts"),"Save");
  const led=()=>own.querySelector(".run-in").closest(".book-line"), text=()=>led().querySelector(":scope > .book-para");
  const formula=()=>[...own.querySelectorAll(".source")].find(n=>n.querySelector(".book-equation")), cells=()=>own.querySelector(".book-float .source"), open=n=>n.closest(".book-line").querySelector(":scope > .book-number").click();
  const done=async(what,ok)=>{ save(); await until(()=>!fields().length && ok(),what+" not saved "+$("toast").textContent); };
  led().scrollIntoView({block:"center"}); await tick();
  open(text()); check(fields().map(f=>f.value).join("|")==="Fit of $x_2$.|The text goes on beside its title." && fields()[0].matches(".title"),"title and text "+fields().map(f=>f.value));
  check(fields()[0].getBoundingClientRect().bottom<=fields()[1].getBoundingClientRect().top+1 && !led().querySelector(".run-in").checkVisibility({visibilityProperty:true}),"the fields overlap, or the old title shows");
  const name=()=>own.querySelector(".hand-acts").lastElementChild; put(fields()[0]," "); check(name().textContent==="Save" && !name().disabled,"a title cannot go"); put(fields()[1],""); check(name().textContent==="Delete","title and text cannot go together "+name().textContent);
  put(fields()[0],"Bias of $x_2$."); put(fields()[1],"The text goes on."); await book.sync(true);
  check(fields().map(f=>f.value).join("|")==="Bias of $x_2$.|The text goes on.","reloading lost the title");
  await done("title and text",()=>led().querySelector(".run-in").textContent.startsWith("Bias of") && text().textContent==="The text goes on.");
  led().querySelector(".run-in .book-para").click(); await tick(); if(fields().length) click(own.querySelector(".hand-acts"),"Cancel");
  open(formula()); check(fields().length===1 && fields()[0].value==="\\begin{equation}\na=b\n\\end{equation}","source of the equation");
  put(fields()[0],"\\begin{equation}\na=b"); save(); await until(()=>$("toast").textContent.startsWith("Keep the first"),"a broken equation was accepted"); check(fields().length===1,"its words are gone");
  put(fields()[0],"\\begin{equation}\na=\\frac{c}{d}\n\\end{equation}"); await done("the equation",()=>formula().querySelector("mfrac"));
  $("book-menu").click(); await until(()=>pages.querySelector(".draft-head"),"no drafts"); [...pages.querySelectorAll(".draft-head")].find(h=>h.textContent.includes("Equation")).click(); await settled(); // Drawn, with its source below.
  check(formula()?.querySelector("mfrac") && formula().querySelector(".source-diff ins")?.textContent.includes("frac") && !/false|undefined/.test($("book-actions").textContent),"the changed equation "+$("book-actions").textContent); click($("book-actions"),"Done"); await settled(); check(!formula().querySelector(".source-diff"),"the comparison stays");
  open(cells()); check(fields()[0].value.startsWith("\\begin{tabular}{lr}"),"source of the table"); put(fields()[0],fields()[0].value.replace("27","31")); await done("the table",()=>cells().querySelector("table")?.textContent.includes("31"));
  { // The title goes with its text, comes into sight again in Drafts, and Undo brings it back.
    const heads=own.querySelectorAll(".chapter-title").length, bold=()=>own.querySelector(".run-in"), draft=async word=>{ $("book-menu").click(); await until(()=>pages.querySelector(".draft-head"),"no drafts"); [...pages.querySelectorAll(".draft-head")].find(h=>h.textContent.includes(word)).click(); await settled(); };
    open(text()); put(fields()[0],""); await done("a text without its title",()=>!bold() && own.querySelectorAll(".chapter-title").length===heads-1 && own.textContent.includes("The text goes on."));
    await draft("Fit of"); check(own.querySelector("strong .book-para del")?.textContent.includes("Bias"),"the deleted title is not shown"); click($("book-actions"),"Undo"); await until(()=>bold()?.textContent.startsWith("Bias of") && $("book-actions").hidden,"the title did not come back "+$("toast").textContent); await settled(); }
  // A comment on what is printed there reaches the source.
  const words=(node,word)=>{ const walk=document.createTreeWalker(node,NodeFilter.SHOW_TEXT), range=document.createRange(); for(let n; n=walk.nextNode();) if(n.data.includes(word)){ range.setStart(n,n.data.indexOf(word)); range.setEnd(n,n.data.indexOf(word)+word.length); return range; } };
  const one=book.comments.pick(words(cells(),"Raw")).parts, all=book.comments.pick(words(formula(),"c")).parts, title=book.comments.pick(words(led().querySelector(".run-in"),"Bias")).parts;
  check(one.length===1 && one[0].text==="Raw" && !one[0].shown,"words in a table "+JSON.stringify(one)); check(all.length===1 && all[0].shown==="Equation" && all[0].text.includes("\\frac"),"an equation "+JSON.stringify(all));
  check(title.length===1 && title[0].text==="Bias","words in a title "+JSON.stringify(title));
  $("book-index").click(); await until(()=>pages.querySelector(".book-list"),"no contents"); check(![...pages.querySelectorAll(".book-list button")].some(b=>b.textContent.includes("Bias")) && [...pages.querySelectorAll(".book-list button")].some(b=>b.textContent.includes("Data")),"the contents go deeper than in print");
}
