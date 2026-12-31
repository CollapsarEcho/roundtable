// Questions, plans and reports, live on two devices, and a debate.
openThread(ids[0]); await wait(ids[0]);
const dot=()=>$("projects").querySelector(".pending-dot");
const atBottom=()=>$("scroll").scrollHeight-$("scroll").scrollTop-$("scroll").clientHeight<3;
check(dot(),"missing sidebar marker");
if(narrow.matches) showSide(true);
await refresh();
check(!$("waiting").hidden && todo("question") && todo("plan") && !todo("changes") &&
  todo("question").textContent.includes(room.title),"waiting list");
for(const row of $("waiting").querySelectorAll(".todo"))
  check(row.offsetHeight===(narrow.matches || handsOn ? row.offsetHeight : 34) && row.offsetHeight>=(narrow.matches || handsOn ? 44 : 34) && row.scrollWidth<=row.clientWidth+1 && row.getBoundingClientRect().right<=$("side").getBoundingClientRect().right,"waiting row layout");
todo("question").click();
await tick();
{
  const box=$("log").querySelector(".choices").getBoundingClientRect(), pane=$("scroll").getBoundingClientRect();
  check(box.top>=pane.top && box.bottom<=pane.bottom && (!narrow.matches || $("menu").ariaExpanded==="false"),"waiting row did not open its question");
}
dot().nextElementSibling.click();
await wait(ids[0]);
await until(atBottom,"chat name jumped to an old review");
dot().click();
await tick();
{ // On a tall screen the whole chat may be in view.
  const box=$("log").querySelector(".decision:not(.optional)").getBoundingClientRect(), pane=$("scroll");
  check(box.top<pane.getBoundingClientRect().bottom && box.bottom>pane.getBoundingClientRect().top && (!atBottom() || pane.scrollHeight-pane.clientHeight<pane.clientHeight/2),"dot did not navigate to the pending decision");
}
dot().nextElementSibling.click();
await tick();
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
openThread(ids[0]);
await wait(ids[0]);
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
check($("log").querySelector("button.settled.plan-card")?.textContent.includes("Draft 1 · "),"old draft not in history "+[...$("log").querySelectorAll(".settled")].map(n=>n.textContent).join(" | "));
click($("log"),"Approve");
await until(()=>$("log").querySelector(".plan") && responses.some(e=>e.type==="plan"),"approval not synced");
await until(()=>!dot(),"marker persists after approval");
check($("waiting").hidden,"waiting list kept a finished decision");
check(!$("message-original-review").querySelector("button") && $("message-original-review").textContent.includes("test.py"),"earlier work not read-only");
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
const ready=()=>modal.open && $("journal-actions").textContent.includes("Copy instructions");
for(const [old,hint] of [["/delegate","top right"],["/model","in the message box"],["/run tests","retired"]]){
  const before=room.messages.length; input.value=old; await submit(); await tick();
  check($("send-error").textContent.includes(hint) && input.value===old && room.messages.length===before,"earlier command "+old);
}
input.value="";
input.dispatchEvent(new Event("input"));
$("send-error").textContent="";
// Outcomes are listed like the drafts: one folded entry for each matter. Its texts unfold, and one of them opens.
const heads=()=>[...pages.querySelectorAll(".matter .draft-head")], steps=()=>[...pages.querySelectorAll(".draft-places:not([hidden]) .step-row")];
const listed=async()=>{ $("plans").click(); await until(()=>modal.open && heads().length,"the list of outcomes"); };
const arrow=name=>pages.querySelector('.plan-step [title="'+name+' version"]'), at=()=>pages.querySelector(".plan-step > span").textContent;
const later=async()=>{ const m=pages.querySelector(".more-button"); m.click(); await tick();
  const menu=pages.querySelector(".popup").getBoundingClientRect(), box=modal.getBoundingClientRect(); check(menu.width && menu.left>=box.left && menu.right<=box.right+1 && menu.top>=m.getBoundingClientRect().bottom-1,"menu of the plan "+[menu.left,menu.right,menu.top]); };
await listed(); await until(()=>heads()[0].textContent.includes("Approved"),"the approval is not in the list");
check($("journal-title").textContent==="Outcomes · "+projectName(room) && heads().length===1 && !steps().length && heads()[0].getAttribute("aria-expanded")==="false" &&
  pages.querySelector("h3").textContent==="Today" && heads()[0].textContent.includes("Updated plan") && heads()[0].querySelector("small").textContent==="Plan · Approved · 2 drafts" && /^\d\d:\d\d$/.test(heads()[0].querySelector("time").textContent) && !pages.querySelector(".outcome-kinds") &&
  heads()[0].querySelector("use").getAttribute("href")==="#i-plan" && fits(),"list of plans "+pages.textContent);
heads()[0].click();
check(steps().map(b=>b.querySelector("strong").firstChild.textContent).join()==="Draft 2,Draft 1" && steps()[0].classList.contains("valid") && steps()[0].textContent.includes("approved") &&
  !steps()[1].classList.contains("valid") && steps().every(b=>b.offsetHeight>=44) && fits(),"texts of an entry "+pages.textContent);
steps()[1].click(); await tick();
check(at().startsWith("Draft 1") && pages.querySelector(".body").textContent.includes("Export") && arrow("Earlier").disabled && !arrow("Later").disabled && !$("journal-actions").childElementCount,"an earlier draft "+at());
$("journal-back").click(); await tick(); check(steps().length===2,"the entry folded up on the way back");
{ // A long name stays on its line and ends in dots.
  const name=heads()[0].querySelector("strong"), was=name.textContent, line=name.offsetHeight; name.textContent="Why the learned estimators transfer between scanners ".repeat(8);
  check(Math.abs(name.offsetHeight-line)<=1 && name.scrollWidth>name.clientWidth && fits(),"a long name "+[line,name.offsetHeight]); name.textContent=was;
}
steps()[1].click(); await tick(); arrow("Later").click();
await until(ready,"copy preview unavailable");
check(at().startsWith("Approved") && at().includes("Draft 2") && $("journal-title").textContent==="Updated plan" && !pages.querySelector(".body h3") && arrow("Later").disabled &&
  [...pages.querySelectorAll(".plan-step button:not(.popup button)")].every(b=>b.offsetWidth>=44 && b.offsetHeight>=44),"the approved text "+at());
check(family($("journal-body").querySelector(".body"))===textFont,"plan preview font");
check($("journal-body").textContent.includes("Verify the evidence"),"wrong handoff version");
check(fits(),"modal overflow "+[modal.scrollWidth,modal.clientWidth,modal.getBoundingClientRect().top,modal.getBoundingClientRect().bottom,innerHeight,$("journal-body").scrollWidth,$("journal-body").clientWidth,[...$("journal-actions").children].map(b=>b.offsetHeight)]);
$("journal-tools").querySelector("summary").click();
check(fits(),"expanded preview overflow");
const wide=[...$("journal-actions").children].map(b=>b.offsetWidth), full=[...modal.querySelectorAll("button")].find(b=>b.textContent==="Copy full plan");
click(modal,"Copy instructions");
await tick();
full.click();
await tick();
check([...$("journal-actions").children].every((b,i)=>b.textContent==="Copied" && b.querySelector("use").getAttribute("href")==="#i-check" && Math.abs(b.offsetWidth-wide[i])<2) && fits(),"the buttons do not say that they copied");
check(copied[0]===modal.querySelector("#journal-tools p").textContent&&copied[0].includes("/plans/")&&
  copied.every(c=>c.includes("/reports/rt-")) && copied[1].includes("# Updated plan")&&!copied.join("").includes("Later message"),"copied transcript or wrong instructions");
navigator.clipboard.writeText=()=>{throw Error("denied")};
full.click();
await tick();
check(!fallback.hidden&&fallback.value===copied[1]&&fallback.selectionEnd===copied[1].length&&fits(),"manual fallback");
await later(); click(modal,"Add report");
pages.querySelector("textarea").value="Report A";
click(modal,"Save report");
await until(()=>!modal.open&&responses.some(e=>e.message?.report_for)&&$("log").textContent.includes("Report A"),"report not synced");
const manual=$("log").querySelector(".report-card.card");
check(manual.querySelector(".card-what small").textContent==="Report" && manual.querySelector(".body").offsetHeight>0 && manual.closest(".msg").querySelector(".foot .copy"),"manual report hidden");
check(!$("log").querySelector(".approved-card.card") && $("log").querySelector(".plan .settled.approved-card").textContent.includes("Approved · Draft 2"),"a plan with a report still waits to be handed over");
check($("plans").offsetWidth && $("plan-count").hidden && Math.abs(centerY($("title"))-centerY($("plans")))<1,"plan button");
await listed(); await until(()=>heads()[0].textContent.includes("1 report") && steps().length===3,"the report is not in its entry"); steps()[0].click(); await tick();
check(at().startsWith("Report") && pages.textContent.includes("Report A") && [...$("journal-actions").children].map(b=>b.textContent).join()==="Update plan","missing earlier report "+at());
$("journal-close").click();
click(manual,"Update plan");
check(modal.open && pages.querySelector(".reference")?.textContent.includes("Report A"),"update dropped report");
pages.querySelector("textarea").value="A smaller validation set";
click(modal,"Draft update");
await until(()=>!modal.open&&!room.busy&&$("log").querySelector(".approve"),"new version");
const first=manual.closest(".msg").id;
check(room.messages.some(m=>m.base_plan && m.quote && "message-"+m.quote===first),"report source not attached");
click($("log"),"Approve");
await until(()=>Object.values(room.plans).some(p=>p.version===2),"v2 not saved");
check(!$(first).querySelector(".card") && $(first).querySelector(".settled.report-card").textContent.includes("Report · Draft 2"),"old report can still update plan "+$(first).textContent);
await listed(); await until(()=>steps().length===4 && heads()[0].textContent.includes("Approved"),"the new version is not in its entry");
check(heads().length===1 && heads()[0].textContent.includes("Approved v2") && steps().filter(b=>b.classList.contains("valid")).length===1 && steps()[0].textContent.includes("as v2") &&
  steps()[2].textContent.includes("v1, superseded"),"two current versions "+pages.textContent);
steps()[0].click();
await until(ready,"v2");
check(!pages.textContent.includes("Report A")&&pages.textContent.includes("A smaller"),"wrong report/lineage");
await api("/api/test-write",{});
await until(()=>responses.some(e=>e.message?.imported)&&$("log").textContent.includes("Checked in project."),"project report not synced");
check(!pages.textContent.includes("Checked in project.") && !dot(),"wrong version or pending indicator");
await until(()=>!arrow("Later").disabled && ready(),"the open plan does not notice the report");
arrow("Later").click(); await tick(); check(at().startsWith("Project report") && pages.textContent.includes("Checked in project.") && !$("journal-actions").childElementCount,"project report "+at());
arrow("Earlier").click(); await until(ready,"back to the plan"); arrow("Earlier").click(); await tick(); check(pages.textContent.includes("Report A"),"the first report "+at());
arrow("Earlier").click(); await tick();
check(!ready() && at().startsWith("Superseded") && at().includes("v1") && $("journal-status").textContent.includes("History only"),"superseded actions "+at());
$("journal-close").click();
{ // Another chat of the project lists them as well, and leads to where they came from.
  const {id}=await api("/api/threads",{project:room.project}); await refresh(); openThread(id); await wait(id); await until(()=>$("plans").offsetWidth,"no way to the plans from another chat");
  if(book.active()) book.close();
  await listed(); check(heads()[0].textContent.includes(overview.threads.find(t=>t.id===ids[0]).title),"the chat of a plan is not named "+pages.textContent);
  if(!steps().length) heads()[0].click(); steps().find(b=>b.classList.contains("valid")).click(); await until(ready,"a plan from another chat");
  check(pages.textContent.includes("Verify the evidence") && pages.textContent.includes("A smaller"),"text from another chat "+pages.textContent);
  pages.querySelector(".step-source").click(); await wait(ids[0]); await tick(); check(!modal.open && room.id===ids[0],"the way back to the chat");
}
peer.close();
openThread(ids[0]);
await wait(ids[0]);
while(drawEarlier());
// The whole chat, also on a low screen.
check($("log").querySelectorAll(".plan").length===2 && !$("log").querySelector(".decision"),"resolved cards reappeared");
const cards=$("log").querySelectorAll(".report-card");
check(cards.length===2 && cards[0].matches("button.settled") && cards[1].querySelector("small").textContent==="Project report · Draft 2 · earlier version" &&
      cards[1].textContent.includes("Checked in project.") && !cards[1].textContent.includes("Update plan") &&
      $("log").querySelector(".history-card summary").textContent.includes("Earlier local work") &&
      $("log").querySelector(".plan .history-card").textContent.includes("Superseded · Draft 2"),"report or history version");
click(cards[1],"View plan");
await until(()=>modal.open && pages.querySelector(".plan-step"),"plan of a report"); check(at().startsWith("Superseded") && at().includes("v1"),"report linked to wrong version "+at());
$("journal-close").click(); cards[0].click();
await until(()=>modal.open && pages.textContent.includes("Report A"),"the text of a settled report"); check(at().startsWith("Report"),"another text "+at());
fromMenu(pages.querySelector(".plan-step"),"Reply");
check(!modal.open && !$("reply-preview").hidden && quotes.has(room.id),"a reply from the plans");
check(!$("reply-preview").hidden && $("reply-preview").textContent.includes("Report · v1"),"report quote");
$("reply-preview").querySelector(".quote").click(); await until(()=>modal.open && pages.textContent.includes("Report A"),"a quote does not lead to a settled text"); $("journal-close").click();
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
  check($("chat-results").childElementCount===9,"older chats missing from search");
  $("search-close").click();
}
openThread(ids[1]);
await wait(ids[1]);
const earlier=$("message-opening");
check(byline(earlier)===NAMES[PARTNER],"legacy message should not borrow a model");
check(earlier.querySelector(".bubble").textContent==="Original analysis" &&
      earlier.querySelector("details:not([open])")?.textContent.includes("PNG") &&
      !earlier.querySelector("input,button:not(.reply,.copy,.face)"),"old debate still requires a choice");
input.value="/debate Compare formats";
await submit();
const summary=()=>$("log").querySelector(".decision.optional");
await until(()=>!room.busy && summary()?.textContent.includes("Which format?"),"debate did not finish");
check(!dot() && !$("log").querySelector(".choices,.decision:not(.optional)") &&
      room.messages.filter(m=>m.text==="Position").length===2 &&
      !$("log").textContent.includes("roundtable-decision"),"interrupted debate");
openThread(ids[1]);
await wait(ids[1]);
check(!dot() && !$("log").querySelector(".choices") && currentMode==="ask","choice on reconnect");
const partnerLabel=PARTNER==="claude" ? "Opus 5.6 · high" : "gemini-3.5-flash-lite";
check(byline(summary().closest(".msg"))==="Astra 6.3 · xhigh" &&
      [...$("log").querySelectorAll(".msg."+PARTNER)].some(m=>byline(m)===partnerLabel),"debate speaker after reconnect");
await refresh();
check($("projects").textContent.includes("Astra 6.3 · xhigh: Use vectors."),"sidebar byline");
for (const meta of $("log").querySelectorAll(".meta, .decision header"))
  check(meta.scrollWidth<=meta.clientWidth+1 && meta.getBoundingClientRect().right<=innerWidth+1,
    "speaker overflow "+meta.innerText+" "+meta.scrollWidth+"/"+meta.clientWidth);
const firstSummary=room.summary_card.message;
summary().closest(".msg").querySelector(".foot .reply").click();
const preview=$("reply-preview");
check(preview.textContent.includes("Use vectors.") && !preview.hidden && document.activeElement===input,"reply focus or preview");
input.value="Add a version for the web.";
openThread(ids[0]);
await wait(ids[0]);
check(preview.hidden && !input.value,"reply crossed rooms");
openThread(ids[1]);
await wait(ids[1]);
check(!preview.hidden && input.value.includes("web."),"reply draft lost");
check(asked==="gpt" && $("who").classList.contains("gpt"),"a new chat should ask GPT");
ask("both");
await submit();
ask("gpt");
await until(()=>!room.busy && summary()?.textContent.includes("Update consensus"),"stale summary not flagged");
check(preview.hidden && !summary().textContent.includes("Draft plan") && !dot(),"reply sent with wrong state");
const quoted=$("log").querySelector(".me .quote");
check(quoted && quoted.textContent.includes("Use vectors.") && quoted.scrollWidth<=quoted.clientWidth+1,"missing quote or overflow");
check(family(quoted)===textFont && family(quoted.closest(".me").querySelector(".body"))===textFont,"quote or user font");
click(summary(),"Update consensus");
await until(()=>!room.busy && summary()?.textContent.includes("Draft plan") && room.summary_card?.message!==firstSummary,"summary update");
const prior=$("message-"+firstSummary);
check(prior.querySelector("button.settled.summary-card") && !prior.textContent.includes("Draft plan"),"old summary actionable");
$("log").querySelector(".me .quote").click();
await until(()=>modal.open && at().startsWith("Consensus 1"),"no way from a quote to a settled text"); $("journal-close").click();
{ // Without a name of its own a consensus is listed under its question. Each kind can be listed alone. The latest leads on to its card, an earlier one is history.
  $("plans").click(); await until(()=>modal.open && pages.querySelector('.matter[data-kind=consensus]') && heads()[0].textContent.includes("Compare formats"),"no consensus among the outcomes");
  const pick=name=>[...pages.querySelectorAll(".outcome-kinds button")].find(b=>b.textContent===name), kinds=()=>[...new Set([...pages.querySelectorAll(".matter")].map(m=>m.dataset.outcome))].sort().join();
  check(kinds()==="consensus" && !pages.querySelector(".outcome-kinds"),"a choice of one kind");
  matters.push({...matters[0],id:"other",kind:"draft",state:"closed",drafts:1,steps:matters[0].steps.slice(0,1)}); listMatters();
  check(kinds()==="consensus,plan" && pick("All").getAttribute("aria-pressed")==="true" && heads()[0].textContent.includes("Consensus · Not used yet"),"kinds of outcomes "+pages.textContent);
  pick("Plans").click(); check(kinds()==="plan" && document.activeElement===pick("Plans") && fits(),"only plans "+kinds());
  pick("Consensus").click(); check(kinds()==="consensus" && fits(),"only consensus "+kinds()); pick("All").click(); check(kinds()==="consensus,plan","all outcomes "+kinds()); matters.pop(); listMatters();
  const next=()=>[...$("journal-actions").children].map(b=>b.textContent).join();
  heads()[0].click(); check(steps().map(b=>b.querySelector("strong").textContent).join()==="Consensus 2,Consensus 1" && $("plan-count").hidden,"versions of a consensus "+pages.textContent);
  steps()[1].click(); await tick(); check(at().startsWith("Consensus 1") && !next(),"an earlier consensus "+[at(),next()]);
  arrow("Later").click(); await tick(); check(at().startsWith("Consensus 2") && next()==="Continue in chat" && fits(),"the latest consensus "+[at(),next()]);
  click(modal,"Continue in chat"); await tick(); check(!modal.open && summary().getBoundingClientRect().bottom>0 && summary().getBoundingClientRect().top<innerHeight,"its card is out of sight");
}
click(summary(),"Draft plan");
await until(()=>!room.busy && $("log").querySelector(".approve"),"could not draft after debate");
await until(()=>$("plan-count").textContent==="1" && $("plan-count").offsetWidth,"the plans do not count what waits");
$("plans").click(); await until(()=>pages.querySelector('[data-draft="Pending"] .matter[data-kind=waiting]'),"the proposal does not wait in the list");
{ const open=pages.querySelector('[data-draft="Pending"] .draft-head'); if(!steps().length) open.click();
  check(pages.querySelector("h3").textContent==="1 to decide" && open.textContent.includes("GPT agrees") && steps().length===3,"a waiting plan "+pages.textContent);
  steps()[0].click(); await tick(); check(at().startsWith("To decide"),"the waiting text "+at());
  click(modal,"Decide in chat"); await tick(); const card=$("log").querySelector(".approve").getBoundingClientRect(); check(!modal.open && card.bottom>0 && card.top<innerHeight,"its card is out of sight"); }
check([...$("log").querySelectorAll(".settled.summary-card")].at(-1)?.textContent.includes("Consensus 2 · plan drafted"),"used summary not retained");
check($("log").querySelector(".decision .review-note summary")?.textContent==="Astra 6.3 · xhigh" && $("log").querySelector(".decision .review-note summary .face.gpt"),"review speaker");
const active=()=>$("log").querySelector(".card.plan-card");
active().closest(".msg").querySelector(".foot .reply").click();
ask("gpt");
input.value="Keep the captions, drop the appendix.";
await submit();
const feedback=()=>$("log").querySelector(".card.feedback-card");
await until(()=>!room.busy && feedback() && active()?.textContent.includes("Use discussion"),"reply to draft");
check(!active().querySelector(".approve"),"stale plan can be approved");
const own=feedback().querySelector(".feedback");
own.value="Neither, use PDF.";
own.dispatchEvent(new Event("input"));
click(feedback(),"Answer");
await until(()=>!room.busy && $("log").querySelector(".record.feedback-card summary")?.textContent.includes("Answered: Neither") && feedback(),"custom answer");
fromMenu(feedback(),"Close");
await until(()=>!feedback(),"close question");
click(active(),"Use discussion");
await until(()=>!room.busy && active()?.textContent.includes("Revised plan") && active().querySelector(".approve"),"revise from discussion");
fromMenu(active(),"Withdraw draft");
await until(()=>!active() && !dot(),"withdraw draft");
openThread(ids[1]);
await wait(ids[1]);
check(!$("log").querySelector(".decision") && $("log").textContent.includes("withdrawn") &&
      $("log").textContent.includes("Question closed") && $("log").querySelector(".me .quote"),"closed items after reload");
for(const item of $("log").querySelectorAll(".msg, .card, .record, .quote, .meta, .settled"))
  check(item.scrollWidth<=item.clientWidth+1 && item.getBoundingClientRect().right<=innerWidth+1,"reply overflow "+item.className);
{ // The browser reconnects with Last-Event-ID. Even a message already received live occurs only once.
  const before=room.messages.map(m=>m.id), stream=events;
  let resumed;
  stream.addEventListener("message",e=>{
    const data=JSON.parse(e.data);
    if(data.type==="snapshot") resumed=data;
  });
  input.value="Keep this note";
  await api("/api/test-reconnect",{});
  await until(()=>room.messages.at(-1)?.text==="Before disconnect","the live message was lost");
  await api("/api/test-reconnect",{drop:true});
  // Firefox waits several seconds before reconnecting.
  for(let i=0;i<100 && !resumed;i++) await new Promise(resolve=>setTimeout(resolve,100));
  check(resumed,"no snapshot after reconnect "+[stream.readyState,events===stream,room.messages.length-before.length]);
  check(resumed.base && resumed.room.messages.length===2 && room.messages.length===before.length+2 &&
    room.messages.slice(0,-2).every((m,i)=>m.id===before[i]) && room.messages.slice(-2).map(m=>m.text).join()==="Before disconnect,While offline" &&
    !room.busy && input.value==="Keep this note","reconnect lost history, duplicated a live message or cleared the input");
  // An unrecognized base must trigger a full snapshot without leaving the thread.
  stream.onmessage({data:JSON.stringify({type:"snapshot",base:"unknown",room:{id:room.id,messages:[]}})});
  const current=room;
  await until(()=>events!==stream && room!==current,"no fallback for a missing snapshot");
  check(room.messages.length===before.length+2 && input.value==="Keep this note","full recovery lost the chat");
}
