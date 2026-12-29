// Several changes at once, folded and narrow screens, edits applied in the project, and the chat with the text closed.
await openText();
{ // The text after two changes. The second one deletes one paragraph and splits another.
  talkTo("gpt");
  await settled();
  const previous=room.messages.at(-1)?.id;
  input.value="Is this readable?"; await submit();
  await until(()=>!room.busy && room.messages.at(-1)?.id!==previous && room.messages.at(-1)?.who==="gpt","no answer about the text");
  const accepted=async text=>{
    const m=await request(text);
    await api("/api/threads/"+room.id+"/book-review",{changes:[m.proposals[0].id],accept:true,draft:room.draft_version});
  };
  await accepted("[[Learned estimators|measured estimators]]"); await until(()=>doc.textContent.includes("measured estimators"),"the first change is missing");
  await accepted("[[One 🪐 small step.|Combined opening.]] [[Next paragraph.|]] [[Other text.|The example.\n\nConclusion.]]");
  await until(()=>paraList()[0].textContent==="Combined opening." && paraList()[2].textContent==="Conclusion.","the second change is missing");
  leaveChat(); await settled();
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
  talkTo("gpt"); await settled(); $("book-release").click();
  doc.scrollTop=0; await tick();
  const third=await request("[[Combined|Joined]]");
  check($("book-count").textContent==="2","two changes again");
  await viewChanges($("message-"+third.id));
  check(place().startsWith("1 of 2"),"reading order "+place());
  click(bar,"Discard");
  await until(()=>$("book-count").textContent==="1" && !bar.hidden && doc.querySelector(".fixed ins"),"did not continue with the next change");
  // Beside the text a decision does not need to close the chat.
  if(splitView){ talkTo("gpt"); checkSplit(); }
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
if(!stacked){ // Written under the text, the author stays with the text. A change shows itself there, and the way to the chat says when an answer waits.
  leaveChat(); await settled(); doc.scrollTop=0; await tick();
  const show=$("chat-show"), entry=input.closest(".entry"), box=n=>n.getBoundingClientRect(), alone=()=>!$("scroll").offsetHeight && book.active();
  const write=async text=>{ input.focus(); input.value=text; input.dispatchEvent(new Event("input",{bubbles:true})); await settled(); check(box(entry).height>=51+discSize-1 && $("send").offsetWidth,"no room to write "+box(entry).height); await submit(); };
  const drop=async()=>{ await until(()=>!room.busy && !bar.querySelector(":disabled"),"still busy"); click(bar,"Discard"); await until(()=>$("book-count").hidden && bar.hidden,"not discarded"); };
  await write("Is this readable?");
  check(alone() && !input.value && (document.activeElement===input)===splitView,"sending left the text, or the keyboard stayed "+document.activeElement.id);
  await until(()=>!room.busy && show.classList.contains("news"),"the way to the chat does not tell of an answer"); await settled();
  check(alone() && show.classList.contains("gpt") && show.title==="Show chat · new answer from GPT" && !reviewShown(),"an answer without a change "+show.title); checkReadingControls();
  const last=room.messages.at(-1).id; show.click(); await settled(); await tick();
  check($("scroll").offsetHeight && !show.classList.contains("news") && box($("message-"+last)).bottom<=box($("composer")).top+1,"the new answer is not in view");
  leaveChat(); await settled(); check(!show.classList.contains("news"),"the dot stayed after reading");
  await write("[[Combined|Joined]]"); await until(reviewShown,"the change did not show itself"); await tick(); await settled();
  check(alone() && doc.querySelector(".fixed ins") && !show.classList.contains("news"),"the change did not open in the text"); checkReadingControls();
  // Writing what should be different. A phone has no room for the review bar next to the keyboard, and a tap in the text only ends the writing.
  input.focus(); await settled();
  check(handsOn && !tablet ? !bar.offsetHeight : bar.offsetHeight && box(bar).bottom<=box(entry).top-7,"review bar while writing "+[bar.offsetHeight,box(bar).bottom,box(entry).top]);
  if(handsOn && !splitView){
    const p=doc.querySelectorAll(".book-para")[3], put={bubbles:true,cancelable:true,composed:true};
    p.dispatchEvent(new PointerEvent("pointerdown",{...put,pointerType:"touch"})); p.click(); await settled();
    check(document.activeElement!==input && reviewShown() && doc.querySelector(".fixed ins"),"a tap to end the writing put the change away"); checkReadingControls();
  }
  input.blur(); await settled();
  // Reading on takes the message box away. The change under review stays.
  if(narrow.matches && handsOn){
    doc.style.paddingBottom="1500px"; await tick(); for(const y of [40,140,300]){ doc.scrollTop=y; await tick(); }
    await until(()=>doc.closest(".room").classList.contains("bars-away"),"bars stayed"); await settled();
    check(box(entry).top>=innerHeight-1 && box(bar).bottom<=innerHeight-7 && box(bar).bottom>innerHeight-40 && bar.contains(document.elementFromPoint(box(bar).left+60,box(bar).bottom-20)),"the review bar left with the message box "+[box(entry).top,box(bar).bottom,innerHeight]);
    doc.style.paddingBottom=""; doc.scrollTop=0; await until(()=>!doc.closest(".room").classList.contains("bars-away"),"bars away at the top"); await settled();
  }
  await drop(); talkTo("gpt"); await settled(); leaveChat(); await settled();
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
  check(strip.textContent.includes("¶") && input.closest(".entry").getBoundingClientRect().top>=innerHeight,"no position strip, or the message box stayed");
  doc.scrollTop-=40;
  await until(()=>!shell.classList.contains("bars-away") && shown($("book-tools")) && barsInPlace(),"header did not return");
  doc.scrollTop+=80;
  await until(()=>shown(strip),"header did not hide again");
  strip.click();
  await until(()=>shown($("book-tools")),"strip tap did not return the header");
  const rests=what=>until(()=>!$("composer").getAnimations().length && aligned(input.closest(".entry").getBoundingClientRect().bottom,innerHeight-8),what);
  await rests("strip tap did not return the message box");
  // The chat follows the finger from the left, where the arrow in the reader points. Stopping half way changes nothing.
  check($("chat-show").querySelector("use").getAttribute("href")==="#i-back" && $("chat-hide").querySelector("use").getAttribute("href")==="#i-forward","arrows between text and chat");
  const y=doc.scrollTop, point=x=>({clientX:x,clientY:300,identifier:1});
  const touch=(node,type,x,wait)=>node.dispatchEvent(Object.assign(new Event(type,{bubbles:true,cancelable:true}),
    {touches:type==="touchend"?[]:[point(x)],changedTouches:[point(x)]}));
  const from=60;
  matchMedia=watch; // With the real movement from here on.
  { // Out of a text that has the whole screen the message box rises. It does not appear all at once.
    const low=()=>input.closest(".entry").getBoundingClientRect().top;
    doc.scrollTop+=80; await until(()=>low()>=innerHeight,"the message box stayed while reading on");
    touch(line,"touchstart",from); touch(line,"touchmove",from+30); touch(line,"touchmove",from+90);
    check(watch("(prefers-reduced-motion: reduce)").matches || low()>innerHeight-boxHeight-8,"the message box appeared all at once "+low()); await rests("the message box did not rise with the chat");
    await new Promise(r=>setTimeout(r,120)); touch(line,"touchend",from+90); await settled();
    doc.scrollTop=y; await until(()=>!shell.classList.contains("bars-away"),"header did not return"); await rests("message box away after a half swipe");
  }
  touch(line,"touchstart",from); touch(line,"touchmove",from+30); touch(line,"touchmove",from+90);
  check(shell.classList.contains("sliding") && aligned($("scroll").getBoundingClientRect().right,90) && doc.getBoundingClientRect().left>0 &&
    aligned($("composer").getBoundingClientRect().left,0) && shown(doc),"chat does not follow the finger");
  {
    const frame=input.closest(".entry").getBoundingClientRect(), full=51+discSize;
    const show=$("chat-show").getBoundingClientRect(), name=$("book-index").getBoundingClientRect(), header=$("title").closest("header").getBoundingClientRect();
    check(aligned(header.right,90) && show.width>=44 && name.left>=show.right-1,"headers overlap during a swipe "+[header.right,show.left,show.right,name.left]);
    check(aligned(frame.height,boxHeight+(full-boxHeight)*90/shell.clientWidth) && aligned(frame.bottom,innerHeight-8) && aligned($("who").getBoundingClientRect().bottom,frame.bottom-8),"message box does not follow the finger "+[frame.height,boxHeight+(full-boxHeight)*90/shell.clientWidth,frame.bottom,innerHeight,$("who").getBoundingClientRect().bottom]);
  }
  await new Promise(r=>setTimeout(r,120));
  touch(line,"touchend",from+90);
  await settled();
  check(!shell.classList.contains("discuss") && !$("scroll").offsetHeight &&
    getComputedStyle(doc).transform==="none" && Math.abs(doc.scrollTop-y)<1,"cancelled swipe changed the reader");
  checkReadingControls();
  touch(line,"touchstart",from); touch(line,"touchmove",from+30); touch(line,"touchmove",innerWidth-40);
  await new Promise(r=>setTimeout(r,120));
  touch(line,"touchend",innerWidth-40); await settled();
  check(shell.classList.contains("discuss") && $("scroll").offsetHeight && getComputedStyle($("scroll")).transform==="none","long swipe did not open the chat");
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
    check(!$("scroll").offsetHeight,"the arrow should show the text, not the chat");
    // One message box: what is typed stays, with the text or without it.
    check(input.offsetWidth && input.value==="A line begun without the text","the message did not come along to the text");
    talkTo("gpt"); await until(()=>$("scroll").offsetHeight,"chat not open");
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
