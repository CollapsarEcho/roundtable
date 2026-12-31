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
    await api("/api/threads/"+room.id+"/book-review",{scope:book.scope(),changes:[m.proposals[0].id],accept:true,draft:room.draft_version});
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
  input.value="Not sent yet"; input.dispatchEvent(new Event("input",{bubbles:true}));
  step("Next change"); await settled();
  const pinned=$("book-context");
  check(pinned.offsetWidth && pinned.classList.contains("pinned") && place().startsWith("2 of 2"),"a note silently switched proposals");
  pinned.querySelector(".quote").click(); await settled();
  check(place().startsWith("1 of 2") && !pinned.classList.contains("pinned"),"the note did not return to its original change");
  click(bar,"Discard");
  await until(()=>$("book-count").textContent==="1","first decision");
  check(bar.hidden && input.value==="Not sent yet" && pinned.textContent.includes("Unavailable"),"moved on with an unsent note");
  const before=room.messages.length;
  await submit();
  check($("send-error").textContent.includes("no longer available") && room.messages.length===before,"a stale note became a new request");
  $("book-release").click();
  check(!pinned.children.length && input.value==="Not sent yet" && !$("send-error").textContent,"detaching lost the words or kept the error");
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
  const slim=narrow.matches && !beside(), shown=node=>getComputedStyle(node).visibility==="visible";
  doc.scrollTop=0; await tick(); doc.scrollTop=40; await tick(); doc.scrollTop=300; await tick();
  await until(()=>shown($("book-tools"))!==slim && ($("book-strip").offsetWidth>0 && shown($("book-strip")))===slim,"header while reading on");
  doc.scrollTop-=40;
  await until(()=>shown($("book-tools")) && barsInPlace(),"header did not return");
}
{ // Written under the text, the author stays with the text. A change shows itself there, and the way to the chat says when an answer waits.
  leaveChat(); await settled(); doc.scrollTop=0; await tick();
  const show=$("chat-show"), rise=$("chat-rise"), entry=input.closest(".entry"), box=n=>n.getBoundingClientRect(), alone=()=>!$("scroll").offsetHeight && book.active();
  const write=async text=>{ input.focus(); input.value=text; input.dispatchEvent(new Event("input",{bubbles:true})); await settled(); check(box(entry).height>=51+discSize-1 && $("send").offsetWidth,"no room to write "+box(entry).height); await submit(); };
  const drop=async()=>{ await until(()=>!room.busy && !bar.querySelector(":disabled"),"still busy"); click(bar,"Discard"); await until(()=>$("book-count").hidden && bar.hidden,"not discarded"); };
  await write("Is this readable?");
  check(alone() && !input.value && (document.activeElement===input)===(!narrow.matches && !handsOn),"sending left the text, or the keyboard stayed "+document.activeElement.id);
  await until(()=>!room.busy && rise.classList.contains("news"),"the arrow does not tell of an answer"); await settled();
  check(alone() && rise.classList.contains("gpt") && rise.title==="Show latest messages · new answer from GPT" && !reviewShown(),"an answer without a change "+rise.title); checkReadingControls();
  const last=room.messages.at(-1).id; show.click(); await settled(); await tick();
  check($("scroll").offsetHeight && !rise.classList.contains("news") && box($("message-"+last)).bottom<=box($("composer")).top+1,"the new answer is not in view");
  leaveChat(); await settled(); check(!rise.classList.contains("news"),"the dot stayed after reading");
  await write("[[Combined|Joined]]"); await until(reviewShown,"the change did not show itself"); await tick(); await settled();
  check(alone() && doc.querySelector(".fixed ins") && !rise.classList.contains("news"),"the change did not open in the text"); checkReadingControls();
  // A reconnect can replace the last busy event after the reader already has the new draft.
  await until(()=>!room.busy,"the change is still being written");
  const actions=()=>[...bar.querySelectorAll(".review-main button")];
  const reconnected=busy=>receive({type:"snapshot",room:{...room,busy}});
  receive({type:"busy",busy:"Working"});
  check(actions().length===3 && actions().every(b=>b.disabled),"review enabled during an answer");
  reconnected(null);
  check(reviewShown() && actions().every(b=>!b.disabled) && doc.querySelector(".fixed ins"),"review stayed disabled after reconnecting to the same draft");
  rise.click(); await settled();
  reconnected("Working");
  check(actions().every(b=>b.disabled),"reconnecting during an answer left the review enabled");
  reconnected(null);
  rise.click(); await settled();
  check(reviewShown() && actions().every(b=>!b.disabled),"the latest messages covered a stale review after reconnecting");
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
    const shell=doc.closest(".room");
    shell.style.setProperty("--dock","34px"); // Leave room for a phone's home indicator.
    doc.style.paddingBottom="1500px"; await tick(); for(const y of [40,140,300]){ doc.scrollTop=y; await tick(); }
    await until(()=>doc.closest(".room").classList.contains("bars-away"),"bars stayed"); await settled();
    check(!rise.offsetHeight && box(entry).top>=innerHeight && aligned(box(bar).bottom,innerHeight-34) && bar.contains(document.elementFromPoint(box(bar).left+60,box(bar).bottom-20)),"the review bar left with the message box "+[box(entry).top,box(bar).bottom,innerHeight]);
    shell.style.removeProperty("--dock");
    doc.style.paddingBottom=""; doc.scrollTop=0; await until(()=>!doc.closest(".room").classList.contains("bars-away"),"bars away at the top"); await settled();
  }
  await drop(); talkTo("gpt"); await settled(); leaveChat(); await settled();
}
{ // The arrow above the message box brings up the newest messages as a card over the text. The text stands still.
  const rise=$("chat-rise"), card=$("book-card"), shell=doc.closest(".room"), entry=input.closest(".entry"), box=n=>n.getBoundingClientRect(), key=doc.querySelector(".book-para").dataset.block;
  const high=Math.max(innerHeight*(innerHeight>=1000 ? .333 : .4),Math.min(320,innerHeight-80)), up=()=>shell.classList.contains("peek"), middle=n=>{ const b=box(n); return n.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2)); };
  const ask=text=>api("/api/threads/"+room.id+"/book-send",{scope:book.scope(),draft:room.draft_version,comments:[],seen:[key,key],agent:"gpt",text});
  const drop=async()=>{ await until(()=>!room.busy && !bar.querySelector(":disabled"),"still busy"); click(bar,"Discard"); await until(()=>$("book-count").hidden && bar.hidden,"not discarded"); };
  const raised=what=>{ const c=box(card), talk=box($("scroll")), e=box(entry), a=box(rise), last=$("message-"+room.messages.at(-1).id);
    check(up() && !book.talking() && aligned(c.height,high) && aligned(c.bottom,innerHeight) && aligned(a.top+15,c.top) && aligned(a.left+a.width/2,c.left+c.width/2) && talk.top>=c.top+15 && talk.bottom<=e.top && e.left>=c.left && e.right<=c.right &&
      middle(rise) && middle($("who")) && readerFits() && rise.title==="Hide latest messages" && rise.getAttribute("aria-expanded")==="true","the card is out of place "+what+" "+[up(),high,c.top,c.bottom,a.top,talk.top,talk.bottom,e.top]);
    check(!last || !last.offsetHeight || box(last).bottom<=talk.bottom+1 && box(last).bottom>talk.bottom-90,"the newest message is not in view "+what+" "+[last && box(last).bottom,talk.bottom]);
    const words=$("log").querySelector(".msg:not(.me) .body"); check(!words || box(words).left>=box(entry).left-1 && box(words).right<=box(entry).right+1,"messages wider than the message box "+[box(words).left,box(words).right,box(entry).left,box(entry).right]); };
  const lowered=what=>{ check(!up() && !card.offsetHeight && !$("scroll").offsetHeight && rise.getAttribute("aria-expanded")==="false" && rise.title.startsWith("Show latest messages"),"the card stayed "+what); };
  talkTo("gpt"); await settled(); check(!rise.offsetWidth,"an arrow in the whole chat"); leaveChat(); await settled(); doc.scrollTop=0; await tick(); checkReadingControls();
  rise.click(); await settled(); raised("after a tap"); if(narrow.matches) check(barsInPlace() || !splitView,"bars");
  { const seat=box($("who")).top; rise.click(); await settled(); lowered("after a second tap"); check(aligned(box($("who")).top,seat),"the message box moved with the card"); checkReadingControls(); }
  // An answer lights the arrow. In the open card it simply appears.
  await ask("Is this readable?"); await until(()=>rise.classList.contains("news") && !room.busy,"the arrow does not tell of an answer"); await settled();
  rise.click(); await settled(); await tick(); raised("with a new answer"); check(!rise.classList.contains("news"),"the dot stayed on the open card");
  await ask("Is this readable?"); await until(()=>!room.busy,"no answer"); await tick(); await tick(); raised("after an answer"); check(!rise.classList.contains("news"),"a dot on the open card");
  // Its links work. View changes puts the card away, and a change also shows itself once the card is folded.
  await ask("[[Combined|Joined]]"); await until(()=>!$("book-count").hidden && !room.busy,"no change came"); await tick(); await settled();
  check(up() && !reviewShown(),"a change got in the way of the card");
  { const link=[...$("log").querySelectorAll(".view-changes")].at(-1); check(middle(link),"View changes cannot be reached"); link.click(); }
  await until(()=>reviewShown() && !card.offsetHeight,"View changes did not put the card away"); await settled(); lowered("under review"); check(doc.querySelector(".fixed ins"),"no change in the text"); checkReadingControls();
  toast("Saved. A longer notice shows how it stays clear of the review bar."); await tick(); check(box($("toast")).bottom<=box(bar).top,"notice covers the review bar"); $("toast").hidden=true;
  rise.click(); await settled(); raised("during a review"); check(!bar.offsetHeight && $("book-context").offsetHeight,"the review bar fills the card");
  rise.click(); await settled(); check(reviewShown(),"the review bar did not come back"); await drop();
  rise.click(); await settled(); await ask("[[Combined|Joined]]"); await until(()=>!$("book-count").hidden && !room.busy,"no change came"); await tick(); await settled();
  rise.click(); await settled(); await until(reviewShown,"the change did not show itself after the card"); await drop();
  // The keyboard of a touch screen takes the room of the card, which comes back after the writing.
  rise.click(); await settled(); input.focus(); await settled();
  check(up()===!handsOn && (!handsOn || !rise.offsetHeight),"the card next to the keyboard"); input.blur(); await settled(); raised("after writing");
  input.focus(); input.value="Is this readable?"; input.dispatchEvent(new Event("input",{bubbles:true})); await settled(); await submit(); if(handsOn) input.blur(); await until(()=>!room.busy,"no answer"); await settled(); await tick(); raised("after sending"); input.blur(); await settled();
  // Escape, and the whole chat in its place.
  document.body.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true,cancelable:true})); await settled(); lowered("after Escape");
  rise.click(); await settled(); $("chat-show").click(); await settled(); check(!up() && !card.offsetHeight && !rise.offsetWidth && book.talking() && barsInPlace(),"the whole chat did not take the place of the card"); leaveChat(); await settled(); lowered("after the whole chat");
  // With real movement: the text and the message box stand still, also at the end of the text and when the author changes direction half way.
  { const reduced=matchMedia, still=reduced("(prefers-reduced-motion: reduce)").matches && watch("(prefers-reduced-motion: reduce)").matches; matchMedia=watch;
    const all=[...doc.querySelectorAll(".book-para")], line=()=>all.find(p=>box(p).top>box(doc).top+90) || all.at(-1), size=[doc.clientWidth,doc.clientHeight].join();
    for(const where of [0,.5,1]){
      doc.scrollTop=where*(doc.scrollHeight-doc.clientHeight); await tick(); shell.classList.remove("bars-away"); await tick(); await settled();
      const p=line(), y=box(p).top, seat=box(entry).top, stays=what=>check(Math.abs(box(p).top-y)<.5 && aligned(box(entry).top,seat) && [doc.clientWidth,doc.clientHeight].join()===size,what+" moved the text at "+where+" "+[y,box(p).top,seat,box(entry).top]);
      const start=box(rise).top; rise.click(); stays("raising"); check(still || Math.abs(box(rise).top-start)<30 && box(card).top>innerHeight-60,"the card jumps up "+[start,box(rise).top,box(card).top]);
      await tick(); stays("the card on its way up"); if(where!==.5) await settled(); stays("the card"); const from=box(card).top;
      rise.click(); stays("folding"); check(still || shell.classList.contains("sinking") && box(card).top>=from-1 && (where===.5 || box(card).top<from+60),"the card jumps down "+[from,box(card).top]);
      await settled(); stays("the folded card"); lowered("at "+where);
    }
    check(!document.getAnimations().some(a=>a.effect.target===card),"a movement was left behind");
    // A pull at the upper edge moves the card. A short one lets it spring back, a longer one folds it.
    doc.scrollTop=0; await tick(); rise.click(); await settled(); for(const grip of [card,rise]) grip.setPointerCapture=()=>{};
    const pull=(grip,by)=>{ const x=box(card).left+40, y=box(card).top+8, put={clientX:x,button:0,bubbles:true,cancelable:true};
      grip.dispatchEvent(new PointerEvent("pointerdown",{...put,clientY:y})); grip.dispatchEvent(new PointerEvent("pointermove",{...put,clientY:y+by}));
      const now=box(card).top; grip.dispatchEvent(new PointerEvent("lostpointercapture",{bubbles:true})); if(grip===rise) rise.click(); return now; };
    const top=box(card).top; check(card.contains(document.elementFromPoint(box(card).left+40,top+8)),"the edge of the card cannot be reached "+[document.elementFromPoint(box(card).left+40,top+8)?.id,document.elementFromPoint(box(card).left+40,top+8)?.className,top,box($("scroll")).top,getComputedStyle(card).pointerEvents]);
    check(aligned(pull(card,30),top+30),"the card does not follow a pull"); await settled(); raised("after a short pull");
    check(aligned(pull(rise,40),top+40),"the card does not follow its arrow"); await settled(); await tick(); raised("after a short pull at the arrow");
    pull(rise,120); await settled(); lowered("after a long pull"); await tick(); await tick(); rise.click(); await settled(); raised("after a pull and a tap"); matchMedia=reduced;
    // A comment on words near the foot of the text opens clear of the card, and of the message box while that is folded.
    if(!handsOn) for(const low of [false,true]){
      if(low){ rise.click(); await settled(); }
      doc.scrollTop=0; await tick();
      const foot=(low ? entry : card).getBoundingClientRect().top, p=all.findLast(p=>box(p).bottom<foot-6), r=document.createRange(); r.selectNodeContents(p);
      check(p,"no paragraph above the card"); book.comments.open({text:"",...book.comments.pick(r)},r.getBoundingClientRect());
      const b=$("comment-box"); await until(()=>b.offsetHeight && box(b).bottom<=foot && box(b).top>=box(doc).top,"the comment is covered "+low+" "+[box(b).top,box(b).bottom,foot]);
      book.comments.finish(); check(b.hidden && !room.comments.length,"an empty comment was kept"); }
    else { rise.click(); await settled(); } }
  leaveChat(); await settled();
}
if(narrow.matches && !splitView){
  const shell=doc.closest(".room"), strip=$("book-strip"), shown=node=>getComputedStyle(node).visibility==="visible";
  leaveChat(); await settled();
  shell.style.setProperty("--dock","34px");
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
  await settled();
  const fill=()=>strip.querySelector("i").getBoundingClientRect(), page=doc.getBoundingClientRect();
  const progressFits=()=>Math.abs(fill().width-page.width*doc.scrollTop/(doc.scrollHeight-doc.clientHeight))<1;
  check(!strip.textContent && aligned(fill().left,page.left) && aligned(fill().top,page.top) && fill().height>0 && fill().height<=3 && progressFits(),"reading progress does not fit the page");
  check(!$("chat-rise").offsetHeight && input.closest(".entry").getBoundingClientRect().top>=innerHeight,"the arrow or message box stayed");
  const pages=$("book-pages");
  pages.style.paddingBottom="2000px";
  await until(progressFits,"progress did not follow a change in text height");
  pages.style.paddingBottom="";
  shell.style.removeProperty("--dock");
  doc.scrollTop-=40;
  await until(()=>!shell.classList.contains("bars-away") && shown($("book-tools")) && barsInPlace(),"header did not return");
  doc.scrollTop+=80;
  await until(()=>shown(strip),"header did not hide again");
  const target=document.elementFromPoint(page.left+page.width/2,page.top+12);
  check(strip.contains(target),"the progress line is too hard to tap");
  target.click();
  await until(()=>shown($("book-tools")),"strip tap did not return the header");
  const rests=what=>until(()=>!$("composer").getAnimations().length && aligned(input.closest(".entry").getBoundingClientRect().bottom,innerHeight-8),what);
  await rests("strip tap did not return the message box");
  check($("chat-rise").offsetHeight,"the arrow did not return with the message box");
  // The chat follows the finger from the left. Stopping half way changes nothing.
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
    const frame=input.closest(".entry").getBoundingClientRect();
    const show=$("chat-show").getBoundingClientRect(), name=$("book-index").getBoundingClientRect(), header=$("title").closest("header").getBoundingClientRect();
    check(aligned(header.right,90) && show.width>=44 && name.left>=show.right-1,"headers overlap during a swipe "+[header.right,show.left,show.right,name.left]);
    check(aligned(frame.height,boxHeight) && aligned(frame.bottom,innerHeight-8) && aligned($("who").getBoundingClientRect().bottom,frame.bottom-8),"the message box moves under the finger "+[frame.height,frame.bottom,innerHeight,$("who").getBoundingClientRect().bottom]);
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
  const write=navigator.clipboard.writeText;
  navigator.clipboard.writeText=async()=>{ throw Error("Clipboard unavailable"); };
  click(modal,"Copy accepted edits");
  await until(()=>$("journal-title").textContent==="Ready to copy","no manual copy fallback");
  check(copied.length===handoff && $("copy-manually").value.includes("[Replacement]"),"manual copy reported success or lost the edits");
  navigator.clipboard.writeText=write;
  $("journal-close").click();
  $("book-menu").click();
  click(modal,"Copy accepted edits");
  await until(()=>copied.length>handoff,"final handoff");
  $("journal-close").click();
  // The project's editor applies them while this page stays open.
  const before=$("book").innerText.replace(/\s+/g," "), at=doc.scrollTop;
  await api("/api/test-land",{text:copied.at(-1)});
  $("book-menu").click();
  click(pages,"Check source again");
  await until(()=>/\b([1-9]\d*) of \1 copied edits found in source/.test(pages.querySelector(".handoff-state")?.textContent),
    "the source check did not confirm the copied changes");
  $("journal-close").click();
  await settled();
  check($("book").innerText.replace(/\s+/g," ")===before,"applied edits changed the open text");
  check(Math.abs(doc.scrollTop-at)<3,"applied edits moved the reader "+[at,doc.scrollTop]);
  $("book-menu").click();
  const group=name=>pages.querySelector('[data-draft="'+name+'"]');
  check(accepted && !group("Accepted") && !group("Source changed") && $("journal-actions").querySelector("button").disabled && fits(),
    "applied edits still wait for a handoff "+[accepted,pages.innerText]);
  const fold=group("Earlier").querySelector(".draft-group"), rest=()=>group("Earlier").querySelector(".draft-entry")?.offsetHeight;
  check(!rest() && /^Earlier · \d+$/.test(fold.textContent.trim()) && fold.offsetHeight>=44,"earlier changes are not folded "+fold.textContent); fold.click(); check(rest() && fits(),"earlier changes do not unfold");
  const paper=[...group("Earlier").querySelectorAll(".draft-entry")].filter(n=>n.textContent.includes("Found in source"));
  check(paper.length && paper.every(n=>![...n.querySelectorAll("button")].some(b=>b.textContent==="Undo")),"applied edits are not marked "+group("Earlier").textContent);
  paper[0].querySelector(".draft-head").click(); paper[0].querySelector(".place-row")?.click(); await settled();
  check(!modal.open && doc.querySelector(".show-diff") && $("book-actions").textContent.includes("Found in source") && !$("book-actions").textContent.includes("Undo"),"applied edit cannot be looked up in the text "+$("book-actions").textContent);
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
  // The ordinary chat keeps the button to the text. Computers have their own pane buttons.
  const arrow=$("chat-hide"), r=arrow.getBoundingClientRect();
  check(!!r.width===!splitView,"button to the text in an ordinary chat");
  if(r.width){
    check(arrow.title==="Back to text" && foldArrows()==="right left" && r.width===knob && r.height===knob &&
      arrow.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)) && Math.abs(centerY(arrow)-centerY($("title")))<1 &&
      (!narrow.matches || !offLine("menu","plans")),"arrow placement");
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
  check(pair.every(n=>[...n.querySelectorAll(".foot button")].filter(b=>b.offsetWidth).every(b=>b.offsetHeight>=(tablet ? 40 : narrow.matches || handsOn ? 36 : 32) && b.getBoundingClientRect().right<=innerWidth)) && readerFits(),"closing row of an answer");
  activateCommand("plan"); await tick();
  check(book.active() && $("options").offsetWidth && input.placeholder==="What should the plan cover?" && $("who").hidden && !$("send").hidden && readerFits() &&
    [...optionBox("plan").children].every(n=>n.checkVisibility()),"a plan next to the text "+JSON.stringify([book.active(),$("options").offsetWidth,input.placeholder,$("who").hidden,$("send").hidden,readerFits(),[...optionBox("plan").children].map(n=>n.checkVisibility()),document.documentElement.scrollWidth,innerWidth]));
  $("clear-mode").click(); check(book.active() && !$("options").offsetWidth && $("who").offsetWidth,"plan not cancelled");
  const quoted=room.messages.at(-1).id; setQuote(quoted); check(!$("reply-preview").hidden && readerFits(),"reply next to the text"); setQuote(null);
  openThread(ids[0]); await wait(ids[0]); ask("gpt");
  openThread(ids[1]); await wait(ids[1]); await until(()=>book.active() && doc.querySelector(".book-para"),"text not reopened");
  check(asked==="gpt" && $("who").classList.contains("gpt"),"a chat did not open with GPT"); leaveReader();
  openThread(ids[0]); await wait(ids[0]);
  check(asked==="gpt" && $("who").classList.contains("gpt") && input.placeholder==="Message GPT · / for commands","the other chat did not open with GPT");
  toast("Copied. A long notice should leave the assistant and send buttons reachable."); await tick();
  check($("toast").getBoundingClientRect().bottom <= $("composer").getBoundingClientRect().top, "notice covers ordinary chat controls");
  await settled(); checkCompactBox(); openThread(ids[1]); await wait(ids[1]); await settled(); checkCompactBox();
  $("toast").hidden=true;
}
