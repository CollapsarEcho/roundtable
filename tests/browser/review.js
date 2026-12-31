// A request changes the text: look at it, accept, undo, hand off, and read the same draft from another chat.
await openText();
const paragraphs=[...doc.querySelectorAll(".book-para:not(.source)")], firstPara=paragraphs[0], readerFont=family(firstPara);
leaveChat(); await settled(); talkTo(PARTNER); await settled();
input.value="Is this readable?";
await submit();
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
check([...$("log").querySelectorAll(".msg.me")].every(n=>!n.querySelector(".chat-time")),"a time on the author's own message");
check([...$("message-"+reviewId).querySelectorAll("button")].some(b=>b.textContent==="Use feedback") && !$("message-"+reviewId).querySelector(".view-changes"),"an answer without changes "+$("message-"+reviewId).textContent);
leaveChat();
talkTo("gpt");
check($("log").textContent.includes("Change the adjective") && $("log").textContent.includes("Supplement noted"),"one chat for the text and everything else");
input.value="Kept words";
activateCommand("read");
check(input.offsetWidth && $("first-note").textContent==="Introduction" && !$("send").hidden,"first read does not name its section "+$("first-note").textContent);
$("first-drop").click();
check(input.value==="Kept words" && input.offsetWidth,"cancelled first read lost the words");
input.value="";
book.composer();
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
input.value=wish;
input.dispatchEvent(new Event("input"));
await submit();
api=originalApi;
check(input.value===wish && !$("send").hidden,"failed send lost the words");
$("send").click();
await until(()=>!room.busy && room.messages.at(-1).proposals,"no suggestion");
check(!input.value && $("send").classList.contains("idle") && $("who").offsetWidth,"the box is not empty after sending");
const sentCard=$("message-"+room.messages.at(-1).id);
checkTimeOnly(sentCard);
check(byline(sentCard)==="Sol 6.2 · high","GPT did not use selected settings");
showModels(true,"gpt");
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
{ // Next to the chat the two decisions lie on the line of the message box, otherwise the bar stands right above it. They are clear of the switch above them.
  const [no,rewrite,yes]=[...$("book-actions").querySelectorAll(".review-main button")].map(n=>n.getBoundingClientRect()), bar=$("book-actions").getBoundingClientRect();
  check(rewrite.left>no.right && rewrite.right<yes.left,"partner rewrite is not between the two decisions");
  const above=Math.max(...[...$("book-actions").querySelectorAll(".review-nav button")].map(n=>n.getBoundingClientRect().bottom));
  check(yes.top-above>=8 && yes.left-no.right>=12 && yes.height<=44 && [...$("book-actions").querySelectorAll(".review-main button")].every(tapsBelow),"decisions too close or too tall "+[above,yes.top,no.right,yes.left,yes.height]);
  const entry=input.closest(".entry").getBoundingClientRect(), gap=entry.top-bar.bottom;
  check(beside() ? aligned(bar.bottom,entry.bottom) && aligned(yes.top+yes.height/2,entry.bottom-8-discSize/2) : gap>=8 && gap<=14 && aligned(bar.left+bar.width/2,entry.left+entry.width/2),
    "decisions off the line of the message box "+[bar.bottom,yes.top,yes.height,entry.top,entry.bottom]);
}
checkReadingControls();
check(["chat-show","book-more","book-menu"].every(id=>$(id).offsetWidth===knob && $(id).offsetHeight===knob) && $("book-index").offsetHeight===knob,"reader buttons too small to tap");
{
  const menu=$("book-menu"), look=getComputedStyle(menu), badge=getComputedStyle($("book-count"));
  check(look.color===badge.backgroundColor && badge.color!==badge.backgroundColor && look.backgroundColor!==getComputedStyle($("book-more")).backgroundColor && look.backgroundColor===getComputedStyle($("plans")).backgroundColor,"drafts and plans do not stand apart");
  // The section's name stands in the middle. The buttons stay in place, however long it is.
  const name=$("book-index").querySelector("strong"), shown=[...name.childNodes], row=()=>["book-more","book-menu"].map(id=>$(id).getBoundingClientRect().left), usual=row();
  check($("book-index").title===name.textContent,"the full name is not at hand "+$("book-index").title);
  for(const words of ["Data","Part I: Learned estimators for QTI and their transfer between scanners and field strengths, seen in volunteers and in patients of two hospitals"]){
    name.replaceChildren(words); const now=row(), cut=name.scrollWidth>name.clientWidth+1;
    check(now.every((x,i)=>aligned(x,usual[i])) && !offCentre("book-index","chat-show","book-more") && (words.length<20 ? !cut : cut || innerWidth>1100) && name.offsetWidth>30 && readerFits(),
      "a name of "+words.length+" letters moves the buttons "+[now,usual,cut,offCentre("book-index","chat-show","book-more")]);
  }
  name.replaceChildren(...shown);
  const count=$("book-count").getBoundingClientRect();
  check(!$("book-count").hidden && count.top>=0 && count.right<=innerWidth-2,"the count of the drafts "+[count.top,count.right]);
}
const viewing=()=>[...$("book-actions").querySelectorAll(".review-view [aria-pressed=true]")].map(n=>n.textContent).join();
check(viewing()==="Changes","the bar should say changes are shown");
click($("book-actions"),"Preview");
checkReadingControls();
check(viewing()==="Preview","the bar should say the preview is shown");
check(firstPara.textContent==="One 🪐 measured step." && readerFits(),"preview mismatch");
click($("book-actions"),"Changes");
for (const [partner,word] of [[PARTNER,"short"],["gpt","measured"]]) {
  const button=$("book-actions").querySelector(".review-rewrite"), prior=room.messages.at(-1).proposals[0].id;
  check(button.querySelector(".face."+partner) && button.title.includes(NAMES[partner]),"wrong partner for rewrite");
  button.click();
  await until(()=>!room.busy && room.messages.at(-1).follows===prior && firstPara.querySelector("ins")?.textContent.trim()===word,
    "no new version from "+partner);
  check(room.messages.at(-1).who===partner && $("book-count").textContent==="1" && firstPara.querySelector("del").textContent.trim()==="small",
    "rewrite was accepted or left two suggestions");
  checkReadingControls();
}
click($("book-actions"),"Accept");
await until(()=>!firstPara.querySelector("del") && firstPara.textContent.includes("measured"),"paragraph was not accepted");
const edited=room.messages.findLast(m=>m.proposals), changeId=edited.proposals[0].id;
checkOutcome(changeId,true);
checkReadingControls();
drawLog();
checkOutcome(changeId,true).click();
await until(()=>!$("book-actions").hidden,"accepted status did not reopen its change");
check(!modal.open && /Accepted · \d\d:\d\d/.test($("book-actions").textContent) && firstPara.querySelector("ins")?.textContent.includes("measured") && firstPara.querySelector("del").textContent.includes("small") && readerFits(),
  "accepted status did not reopen its change in the text "+[$("book-actions").textContent,firstPara.textContent]);
await settled();
click($("book-actions"),"Done");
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
  { // Closing a panel gives the focus back to the text that was touched before. No frame may appear around a whole page of it.
    const framed=n=>{ n.focus({preventScroll:true,focusVisible:true}); return n.matches(":focus-visible") && getComputedStyle(n).outlineStyle!=="none"; }, had=document.activeElement;
    check(!framed(doc) && !framed(side),"a frame around the whole text"); check(framed($("who"))===!handsOn,"a button on a touch screen keeps a frame, or lacks one on a computer");
    had.focus({preventScroll:true}); if(document.activeElement!==had) document.activeElement.blur(); }
  check(!viewer.open && doc.offsetWidth,"figure did not close");
}
$("book-index").click();
check(pages.querySelectorAll(".book-list button:not(.book-expand)").length===4 && fits(),"contents");
pages.querySelector(".book-list button").click();
$("book-find").click();
const query=pages.querySelector(".book-query");
query.value="measured";
query.dispatchEvent(new Event("input"));
check(pages.querySelectorAll(".book-list button").length===1,"search draft");
pages.querySelector(".book-list button").click();
const part=paragraphs.at(-2);
part.scrollIntoView();
await tick();
talkTo("gpt");
input.value="[[Learned estimators|measured estimators]]";
await submit();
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
talkTo(PARTNER);
checkBookOrder();
{
  const test=turnCard({...oldEdit,id:"test-footer",steps:Array(12).fill("Check text"),secs:79});
  test.id="message-test-footer";
  $("log").append(test);
  const row=test.querySelector(".foot"), logo=test.querySelector(".face"), steps=test.querySelector(".steps");
  const checkFooter=()=>{ // The logo, copy, reply and the time from the left, the change at the right, all on one line.
    const parts=[logo,...row.children].filter(n=>n.checkVisibility()), at=parts.map(n=>n.getBoundingClientRect());
    const names=parts.map(n=>n.className.split(" ")[0]).filter(n=>n!=="hint").join();
    check(names==="face,copy,reply,chat-time,view-changes" && at.every((b,i)=>Math.abs(b.top+b.height/2-at[0].top-at[0].height/2)<1 && (!i || b.left>=at[i-1].right-0.1)) &&
      row.scrollWidth<=row.clientWidth+1 && !row.textContent.includes("1 min"),"closing row wrapped, overlapped or clipped on "+innerWidth+" "+names+JSON.stringify(at));
    row.scrollIntoView({block:"center"});
    for(const n of parts.slice(1,3)) check(reach(n)>=(handsOn || narrow.matches ? 43 : 39) && n.offsetWidth>=(handsOn || narrow.matches ? 34 : 30),"too small to tap: "+n.className+" "+[reach(n),n.offsetWidth]);
  };
  checkFooter();
  logo.click();
  book.showDecisions([{id:"kept",who:"system",proposal:"test-footer",ts:oldEdit.ts,revisions:{}}]);
  check(steps.querySelector("ol").offsetHeight && row.querySelector("button.kept"),
    "updating a footer collapsed its steps");
  logo.click();
  checkFooter();
  test.remove();
}
const chatPane=$("scroll"), lastTurn=$("log").lastElementChild;
const atEnd=()=>chatPane.scrollHeight-chatPane.clientHeight-chatPane.scrollTop<2;
check(atEnd(),"reader did not open on latest message");
const browsing=chatPane.scrollHeight-chatPane.clientHeight-$("log").offsetTop-5>=80;
// A tall pane may show the whole log.
chatPane.scrollTop=$("log").offsetTop+5;
if(browsing) await until(()=>!stick,"could not browse older reader messages");
const topBefore=$("message-"+reviewId).getBoundingClientRect().top;
await swipeOn(chatPane,-100);
await swipeOn(firstPara,100);
await tick();
check(stick!==browsing && (!browsing || Math.abs($("message-"+reviewId).getBoundingClientRect().top-topBefore)<2) &&
  $("who").classList.contains(PARTNER),"swipe moved older messages or changed recipient");
leaveChat();
talkTo("gpt");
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
openThread(ids[0]);
await wait(ids[0]);
check(!book.active(),"reader leaked to another chat");
openThread(ids[1]);
await wait(ids[1]);
await until(()=>book.active() && doc.querySelector(".confirmed")?.textContent.includes("measured"),"reader draft not restored");
// Choosing a chat shows the chat. On a phone the text waits behind it, at the old place, and the arrow leads there.
{ const front=()=>[!!$("scroll").offsetHeight,shell().classList.contains("sliding")].join(), shell=()=>doc.closest(".room"), spot=()=>JSON.parse(localStorage.getItem("reading-"+room.id));
  check(splitView ? !$("scroll").offsetHeight : book.talking() && front()==="true,false" && (doc.getBoundingClientRect().left>=innerWidth || !doc.checkVisibility({checkVisibilityCSS:true}) || !doc.contains(document.elementFromPoint(innerWidth/2,innerHeight/2))),"the chosen chat is not in front "+front());
  if(!splitView){
    check($("chat-hide").checkVisibility() && atEnd(),"no way on to the text");
    // A reload returns to the page that was on screen, whichever it was.
    const again=async()=>{ const id=room.id; openThread(ids[0]); await wait(ids[0]); openThread(id,false,"reload"); await wait(id); await until(()=>book.active() && doc.querySelector(".book-para"),"text not back after a reload"); };
    await again(); check(book.talking() && $("scroll").offsetHeight,"a reload in the chat went to the text");
    $("chat-hide").click(); await settled(); check(!book.talking() && !$("scroll").offsetHeight,"the arrow does not lead to the text"); const seen=spot().seen;
    await again(); check(!book.talking() && !$("scroll").offsetHeight && spot().seen===seen,"a reload in the text lost the page");
    openThread(ids[0]); await wait(ids[0]); openThread(ids[1]); await wait(ids[1]); $("chat-hide").click(); await until(()=>book.active() && !book.talking() && !$("scroll").offsetHeight && doc.querySelector(".book-para"),"the arrow does not work while the text is loading"); check(spot().seen===seen,"the place in the text was lost");
  }
}
if(!$("scroll").offsetHeight) talkTo(PARTNER);
checkBookOrder();
check(atEnd(),"reopened discussion missed the most recent turn");
leaveChat();
// Keep the new reader open while the original chat submits a revision via its own API.
const originalChat=room.title;
const sibling=await api("/api/threads",{project:room.project});
openThread(sibling.id);
await wait(sibling.id);
input.value="/revise";
await submit();
await until(()=>book.active() && doc.querySelectorAll(".confirmed").length===2,"shared draft not loaded");
const newParagraphs=doc.querySelectorAll(".book-para");
talkTo("gpt");
input.value="Keep my unsent note";
input.dispatchEvent(new Event("input"));
leaveChat();
$("book-menu").click();
check($("journal-title").textContent.startsWith("Drafts · ") && pages.textContent.includes(originalChat) &&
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
await api("/api/threads/"+ids[1]+"/book-send",{scope:source.drafts.scope,draft:source.drafts.version,comments:[],seen:[nextKey,nextKey],agent:"gpt",text:"[[Next|measured]]"});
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
await settled();
await tick();
{
  const notice=$("toast").getBoundingClientRect(), bar=$("book-actions").getBoundingClientRect();
  check(notice.height>0 && notice.top>=0 && notice.bottom+7.9<=bar.top,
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
openThread(ids[1]);
await wait(ids[1]);
await until(()=>book.active() && doc.querySelectorAll(".confirmed").length===3,"shared decision lost");
checkOutcome(externalDecision.proposal,true);
const countBefore=paraList().length;
const confirmed=paraList()[0], secondText=paraList()[1].textContent;
doc.scrollTop=0;
await tick();
{ // A further wish for one of two places takes only this one. The other goes on waiting as it was.
  const [first,second]=paraList(), word="measured paragraph", ins=p=>p.querySelector("ins")?.textContent.trim();
  const open=async m=>{ if(!$("scroll").offsetHeight) talkTo("gpt"); await settled(); await viewChanges($("message-"+m.id)); await settled(); };
  const both=await request("[[🪐 measured|🪐 exact]] [["+word+"|changed paragraph]]");
  await open(both);
  const chip=$("book-context"), active=()=>chip.querySelector("[aria-pressed=true]")?.textContent;
  const type=text=>{ input.value=text; input.dispatchEvent(new Event("input",{bubbles:true})); };
  const at=n=>n.getBoundingClientRect(), selected=n=>bar.querySelector(".review-unit").textContent==="Only ¶"+n && active()==="¶"+n;
  check(selected(1) && input.placeholder.includes("¶1") && !chip.offsetWidth,"the first place should be the default");
  second.click(); await tick();
  check(selected(2) && input.placeholder.includes("¶2"),"the note did not follow the tapped paragraph");
  input.focus(); type("Revise this."); await settled();
  if(handsOn && !tablet) {
    const buttons=[...chip.querySelectorAll("button")];
    check(!bar.offsetHeight && chip.offsetHeight===36 && buttons.length===3 && readerFits() &&
      at(chip).bottom<at(input).top && buttons.every(b=>b.offsetHeight>=44 && b.offsetWidth>=40 &&
      b.contains(document.elementFromPoint(at(b).left+b.offsetWidth/2,at(b).top+b.offsetHeight/2))),
      "the range selector above the keyboard is hidden, cut off or unreachable "+[chip.offsetHeight,bar.offsetHeight,at(chip).bottom,at(input).top]);
    const viewport=Object.getOwnPropertyDescriptor(window,"visualViewport");
    for (const offsetTop of [0,95]) {
      Object.defineProperty(window,"visualViewport",{configurable:true,value:{height:305,offsetTop,scale:1}});
      clearKeyboard(); type("Additional explanation. ".repeat(18)); await settled();
      check(at($("send")).bottom<=offsetTop+305 && at(chip).top>=offsetTop+80 && selected(2) && readerFits(),
        "keyboard covered the note or changed its target "+[offsetTop,at(chip).top,at($("send")).bottom]);
    }
    Object.defineProperty(window,"visualViewport",viewport);
    clearKeyboard(); type("Revise this."); await settled();
  }
  chip.querySelector(".note-all").click(); await tick();
  check(active()==="All 2 places" && bar.querySelector(".review-scope").getAttribute("aria-pressed")==="true" &&
        input.value==="Revise this." && document.activeElement===input,"choosing all dropped the cursor or lost the note");
  const calls=[], real=api;
  api=async(path,data)=>{ if(path.endsWith("/book-send")) { calls.push(data); throw Error("Offline"); } return real(path,data); };
  await submit();
  check(calls[0].places.join()===[first.dataset.block,second.dataset.block].join() && input.value==="Revise this.","all places lost on a failed send");
  chip.querySelector(".quote").click(); await tick();
  check(selected(2) && input.value==="Revise this.","did not return to the original paragraph");
  doc.scrollTop=doc.scrollHeight; await new Promise(r=>setTimeout(r,200));
  check(selected(2),"a scroll retargeted a note");
  input.blur(); await settled(); bar.querySelector('[title="Previous place"]').click(); await tick();
  if(second.classList.contains("here")) bar.querySelector('[title="Previous place"]').click();
  check(chip.classList.contains("pinned") && chip.offsetWidth && first.classList.contains("here"),"a note changed places with the arrow");
  await submit(); api=real;
  check(calls[1].places.join()===second.dataset.block && calls[1].seen.every(k=>k===second.dataset.block) && calls[1].change===both.proposals[0].id,
        "the note was sent for another place");
  chip.querySelector(".quote").click(); await tick();
  check(selected(2) && !chip.classList.contains("pinned") && second.classList.contains("here"),"the chip did not bring the selected passage back");
  talkTo("gpt"); await settled();
  check($("book-count").textContent==="1" && ins(first)==="exact" && ins(second)==="changed","two places of a change "+[ins(first),ins(second)]);
  const one=await request("[["+word+"|altered paragraph]]"); await settled();
  check($("book-count").textContent==="2" && ins(second)==="altered" && !$("message-"+both.id).textContent.includes("Replaced"),"a further wish for one place "+[$("book-count").textContent,ins(first),ins(second),$("message-"+both.id).textContent]);
  await open(both);
  check(ins(first)==="exact" && !second.querySelector("ins") && readerFits(),"the place that was left alone "+[ins(first),ins(second)]);
  for(let n=2;n;n--){ click(bar,"Discard"); await until(()=>($("book-count").textContent||"0")===String(n-1),"not discarded "+n); if(n>1) await open(one); }
  doc.scrollTop=0; await tick();
}
const deletion=await request("[[🪐 measured |🪐 ]]");
await viewChanges($("message-"+deletion.id));
check(confirmed.querySelector("del").textContent.trim()==="measured" && !confirmed.querySelector("ins"),"deleted word");
click(bar,"Preview");
check(confirmed.textContent==="One 🪐 step." && readerFits(),"word deletion spacing or layout");
// While a change is under review the next message is about it. The cross lets go of it and leaves the change waiting.
talkTo("gpt");
await settled();
{
  const capsule=$("book-context"), r=capsule.getBoundingClientRect(), release=$("book-release").getBoundingClientRect();
  check(capsule.textContent==="¶1" && capsule.querySelector("strong").scrollWidth<=capsule.querySelector("strong").clientWidth && r.height===36 && r.bottom+4<=input.closest(".entry").getBoundingClientRect().top && r.right<=innerWidth &&
    release.width>=40 && release.height>=44 && input.placeholder===(narrow.matches ? "Revise ¶1…" : "What should be different?"),"the change above the message box "+[capsule.textContent,r.height,release.width]);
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
  if(!$("scroll").offsetHeight) talkTo("gpt");
  await viewChanges($("message-"+again.id));
  click(bar,"Discard");
  await until(()=>confirmed.textContent==="One 🪐 measured step.","failed to dismiss the change");
  checkOutcome(again.proposals[0].id,false);
}
// Advice becomes a change. It stands above the message box, which takes a note. The change may join, split and delete paragraphs.
talkTo(PARTNER);
await settled();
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
  // It goes along with the message box to the page with the text only, and back.
  if(!splitView){ $("chat-hide").click(); await settled(); check(line.offsetWidth && seat.offsetWidth && line.getBoundingClientRect().bottom<=input.closest(".entry").getBoundingClientRect().top,"no capsule over the text"); goes("under the text"); talkTo(PARTNER); await settled(); goes("back in the chat"); }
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
const revision=room.messages.at(-1), usedAs=()=>$("message-"+reviewId).querySelector("[data-use]").textContent;
check(usedAs()==="View changes","the advice does not show its change "+usedAs());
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
{ click(bar,"Changes"); const said=room.messages.length, marks=()=>[...paraList()].map((p,i)=>p.classList.contains("here") ? i : -1).filter(i=>i>=0).join(), at=()=>bar.querySelector(".review-places small")?.textContent, buttons=()=>[...bar.querySelectorAll(".review-range button:not(.review-unit),.review-main button")].map(b=>b.textContent || b.title).join();
  check(marks()==="0" && at()==="1 of 3 places" && buttons()==="All 3 places,Discard,Rewrite,Accept" && bar.querySelector(".review-place").textContent==="¶1" && readerFits(),"the first place is not marked "+[marks(),at(),buttons()]);
  bar.querySelector(".review-scope").click(); check(marks()==="0,1,2" && buttons()==="All 3 places,Discard 3 places,Rewrite,Accept 3 places" && document.activeElement===bar.querySelector(".review-scope") && readerFits(),"not all of them "+[marks(),buttons(),document.activeElement?.className,bar.clientWidth,bar.scrollWidth]);
  bar.querySelector(".review-unit").click(); paraList()[1].click(); check(marks()==="1" && at()==="2 of 3 places" && buttons()==="All 3 places,Discard,Rewrite,Accept","a tap does not choose the place "+[marks(),at(),getSelection().toString().slice(0,60),getSelection().isCollapsed]);
  bar.querySelector('[title="Previous place"]').click(); await settled(); check(marks()==="0","the arrow leaves the mark behind "+marks());
  click(bar,"Accept"); await until(()=>at()==="1 of 2 places" && paraList()[0].textContent==="Combined opening.","the first place alone "+[at(),paraList()[0].textContent]); await settled();
  check(marks()==="1" && !paraList()[0].querySelector("ins,del") && paraList()[1].querySelector("del") && paraList()[2].querySelector("ins") && buttons()==="Undo the last decision,All 2 places,Discard,Rewrite,Accept" && $("book-count").textContent==="1" && readerFits(),"what waits after the first decision "+[marks(),buttons(),$("book-count").textContent]);
  click(bar,"Discard"); await until(()=>!at() && buttons()==="Undo the last decision,Discard,Rewrite,Accept","the last place "+[at(),buttons()]); await settled();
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
cutRow.querySelector(".place-row").click();
await settled();
{ const gone=[...doc.querySelectorAll(".book-line")].find(n=>n.querySelector("del")?.textContent.trim()===secondText.trim());
  check(!modal.open && gone && gone.previousElementSibling.contains(paraList()[0]) && $("book-actions").textContent.includes("2 of 3 places") && readerFits(),"the deleted paragraph is not in its place "+[$("book-actions").textContent,gone?.textContent]);
  click($("book-actions"),"Done"); check(!gone.isConnected && paraList().length===countBefore,"the deleted paragraph stayed"); }
$("book-menu").click();
check(!wholeEntry().querySelector(".draft-places").hidden,"the entry folded by itself");
click(wholeEntry(),"Restore");
await until(()=>paraList().length===countBefore+1,"paragraph not restored");
check(paraList()[1].textContent===secondText,"restored text differs "+paraList()[1].textContent);
await until(()=>pages.textContent.includes("Paragraph restored") && wholeEntry().textContent.includes("Changed since then"),"what followed is not marked "+pages.textContent);
check(![...wholeEntry().querySelectorAll("button")].some(b=>b.textContent==="Undo") && pages.querySelectorAll('[data-draft="Accepted"] .draft-entry').length>=3,"a change that others build on can be undone");
$("journal-close").click();
// Someone who did not write the section reads it first.
doc.scrollTop=0;
await tick();
if(!$("scroll").offsetHeight) talkTo(PARTNER);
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
  check(paraList()[0].getBoundingClientRect().bottom>docTop() && (beside() || !$("scroll").offsetHeight),"the place does not lead to the text");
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
{ // What a debate agreed on goes into the text like any advice: a capsule, an optional note, one who writes, and a change to review.
  if(!beside() && !$("scroll").offsetHeight){ talkTo(PARTNER); await settled(); }
  const debated=()=>$("log").querySelector(".card.summary-card"), chip=$("reply-preview").firstElementChild, word=[...paraList()].flatMap(p=>p.textContent.match(/[A-Za-z]{6,}/g) || []).find(w=>[...paraList()].filter(p=>p.textContent.includes(w)).length===1);
  activateCommand("debate"); input.value="Is the opening clear?"; input.dispatchEvent(new Event("input")); await submit();
  await until(()=>!room.busy && debated(),"no consensus while the text is open");
  const buttons=()=>[...debated().querySelectorAll(".acts button")].filter(b=>b.offsetWidth), names=()=>buttons().map(b=>b.textContent).join(), id=room.summary_card.message;
  debated().querySelector(".acts").scrollIntoView({block:"center"}); await tick();
  check(names()==="Use consensus,Draft plan," && buttons().every(b=>b.offsetHeight>=(matchMedia("(hover: none)").matches ? 44 : 30) && Math.abs(centerY(b)-centerY(buttons()[0]))<2 && b.scrollWidth<=b.clientWidth+1 && b.getBoundingClientRect().right<=debated().closest(".debate").getBoundingClientRect().right-4) && debated().scrollWidth<=debated().clientWidth+1,"ways on from a consensus "+names());
  click(debated(),"Use consensus"); await tick();
  check(chip.textContent.startsWith("Use consensus") && chip.textContent.includes("Use consensusUse vectors") && !chip.classList.contains("off") && book.about()==="feedback" && $("send").dataset.agent!=="both" && !$("send").classList.contains("idle"),"the consensus is not attached "+chip.textContent);
  input.value="[["+word+"|Agreed]]"; input.dispatchEvent(new Event("input")); await submit();
  await until(()=>!room.busy && room.messages.at(-1).proposals?.length,"no change from the consensus "+room.messages.at(-1).text);
  const asked=$("message-"+room.messages.at(-2).id);
  check(room.messages.at(-2).uses===id && asked.querySelector(".quote").textContent.startsWith("Use consensus") && !quotes.size,"the request does not show the consensus "+asked.textContent);
  await until(()=>$("book-count").textContent==="1","the change does not wait"); 
  // The button keeps what became of it. Only what is in the text counts as used, and what was discarded can be used again.
  const states=()=>[...debated().querySelectorAll(".acts > button")].map(b=>b.textContent).join(), menu=()=>[...debated().querySelectorAll(".popup button")].map(b=>b.textContent).join(), change=room.messages.at(-1).proposals[0].id;
  check(names()==="View changes,Draft plan," && debated().querySelector(".round-title").textContent==="Consensus" && menu()==="Close","a consensus with a change to decide on "+names());
  room.busy="Working"; renewUses(); check(states()==="Writing…,Draft plan" && [...debated().querySelectorAll(".acts > button")].every(b=>b.disabled),"a consensus that is being put to use "+states());
  const asks=room.messages.findLast(m=>m.who==="user"); asks.uses=null; asks.summary_of=id; renewUses(); check(states().endsWith("Drafting plan…"),"a plan that is being drafted "+states());
  delete asks.summary_of; asks.uses=id; room.busy=null; renewUses(); check(states()==="View changes,Draft plan","the end of a turn "+states());
  click(debated(),"View changes"); await until(()=>!bar.hidden && doc.querySelector("ins"),"the change does not open from the consensus"); await settled();
  click(bar,"Accept"); await until(()=>states()==="Used,Draft plan" && $("book-count").hidden,"an accepted change is not marked "+states()); await settled();
  check(menu()==="Use again,Close" && debated().querySelector(".view-changes").dataset.outcome.startsWith("Accepted · "),"what is left to do with a used consensus "+menu());
  await api("/api/threads/"+room.id+"/book-undo",{scope:book.scope(),change,draft:room.draft_version}); await until(()=>states()==="View changes,Draft plan","undone, but still marked as used "+states()); await settled();
  await api("/api/threads/"+room.id+"/book-review",{scope:book.scope(),changes:[change],accept:false,draft:room.draft_version}); await until(()=>states()==="Use consensus,Draft plan" && $("book-count").hidden,"a discarded change blocks the consensus "+states());
  if(!beside() && !$("scroll").offsetHeight){ talkTo(PARTNER); await settled(); }
  check(names()==="Use consensus,Draft plan," && menu()==="Close","the consensus cannot be used again "+names());
  book.close(); await tick(); check(names()==="Draft plan,","a consensus goes into a closed text "+names());
}
