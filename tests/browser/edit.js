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
  const source=room.messages.at(-1).revisions[b]; await api("/api/threads/"+room.id+"/book-edit",{path,at:b,was:source,text:before}); await until(()=>!field() && words()===before,"the other change did not arrive");
  check(line(n).classList.contains("unsaved"),"my words were lost"); marker(paras()[n]).click(); check(field().value===before && own.querySelector(".hint.by-hand").textContent.includes("My words."),"the two versions");
  tapText(n+1); check(!field() && line(n).classList.contains("unsaved"),"looking at both threw my words away"); marker(paras()[n]).click(); check(own.querySelector(".hint.by-hand")?.textContent.includes("My words."),"my words are gone"); click(acts(),"Cancel"); check(!own.querySelector(".by-hand,.hand-acts,.editing") && !line(n).classList.contains("unsaved"),"traces of the editor"); check(!localStorage.getItem("unsaved-"+room.project),"words left in the browser");
};
await newPaper();
input.value="/revise"; await submit(); await until(()=>modal.open,"manuscript chooser");
boxFor("manuscript").click(); click($("journal-actions"),"Open");
await until(()=>book.active() && !modal.open && doc.querySelector(".book-para"),"paper did not open");
atRest();
await checkEditing(paraList);
