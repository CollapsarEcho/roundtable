// The manuscript chooser, then comments on any words: sent together, decided one by one, and more of them while a model answers.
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
  check(box.querySelector(".comment-quote").textContent.includes("Background 0") && box.querySelector(".comment-save").disabled &&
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
  talkTo("gpt");
  await settled();
  const seat=$("who"), arrow=$("send"), entry=input.closest(".entry");
  check(notes.textContent==="4 comments" && !notes.classList.contains("off") && !$("book-context").textContent && input.placeholder==="Note for "+NAMES[arrow.dataset.agent]+" (optional)","comments above the message box "+notes.textContent);
  check(seat.offsetWidth && !arrow.hidden && !arrow.disabled && !arrow.classList.contains("idle") && rect(arrow).right<=rect(entry).right && (resting() || rect(input).bottom<=rect(seat).top) && input.scrollWidth<=input.clientWidth+1 &&
    [...entry.querySelectorAll(".buttons > button")].filter(b=>b.offsetWidth).length===2 && rect(notes).height===36 && rect(notes).bottom+4<=rect(entry).top,"the message box with comments");
  // The model button names who writes, and hands over to the other one, also with words in the box. Both can give feedback.
  await tick(); await tick(); // A notice moves up when the capsules make the message box taller.
  { const was=arrow.dataset.agent, other=everyone.find(who=>who!==was), swap=()=>{ const next=everyone.find(who=>who!==seat.dataset.seat); seat.click(); check($("who-strip").children.length===3,"comments leave three choices"); $("seat-"+next).click(); check(!$("who-strip"),"choices stayed"); };
    check(seat.dataset.seat===was && was!=="both","who writes the change");
    input.value="x"; grow(); swap(); await settled(); await tick();
    check(seat.dataset.seat===other && arrow.dataset.agent===other && !arrow.hidden && notes.textContent==="4 comments" && input.placeholder==="Note for "+NAMES[other]+" (optional)","the comments did not go to the other partner");
    input.value=""; grow(); swap(); await settled(); await tick(); check(arrow.dataset.agent===was,"not back with the first partner");
    seat.click(); $("seat-both").click(); await tick();
    check(arrow.dataset.agent==="both" && seat.classList.contains("both") && input.placeholder==="Feedback from both · note optional" && arrow.title==="Ask for feedback from both" && !notes.classList.contains("off") && (resting() || input.scrollWidth<=input.clientWidth+1 && input.clientHeight<=(narrow.matches || handsOn ? 44 : 40)) && !arrow.classList.contains("idle"),"both and the comments "+JSON.stringify([input.placeholder,arrow.title,input.clientHeight]));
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
    check(top.bottom+8<=low.top && low.bottom+4<=rect(entry).top && low.top-taps.bottom>=8 && notes.classList.contains("off") && notes.textContent==="3 held","first read above the comments "+[top.bottom,low.top,low.bottom,taps.bottom,notes.className,notes.textContent]);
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
  await until(()=>!room.busy && room.messages.at(-1)?.answers,"no answer to the comments "+$("send-error").textContent);
  await tick();
  const reply=$("message-"+room.messages.at(-1).id), mine=$("message-"+room.messages.at(-2).id), answers=()=>[...reply.querySelectorAll(".answers li")];
  check(!mine.querySelector(".bubble") && mine.querySelector(".sent-comments summary").textContent==="3 comments" && room.title==="Make it shorter","sent comments "+room.title);
  check(answers().map(l=>l.textContent).join("|")==="1Make it shorterView changes|2Join these twoView changes" && answers().every(l=>getComputedStyle(l).borderTopWidth==="0px") && reply.querySelector(".accept-all") &&
    !reply.textContent.includes("<<<") && answers().every(l=>l.offsetHeight>=44 && l.scrollWidth<=l.clientWidth+1),"changes for each comment "+answers().map(l=>l.textContent));
  mine.querySelector("summary").click();
  check(mine.querySelectorAll("li").length===3 && mine.scrollWidth<=mine.clientWidth+1,"sent comments do not open");
  // An answer settles a comment. A tap on it in the bubble opens it again.
  await until(()=>!notes.offsetWidth,"the capsule of the answered comments stays");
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
    const covered=rect(P[2]).top>=rect(bar).top; down.click(); await tick(); if(covered){ check(at()==="1 of 2 places" && seen(P[2]),"a place behind the review bar was passed over "+at()); down.click(); await tick(); }
    click(bar,"Preview"); await tick(); const kept=bar.querySelector(".review-places small").textContent; click(bar,"Changes"); await tick();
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
    if(!$("scroll").offsetHeight) talkTo("gpt"); await settled(); notes.click(); await tick();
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
  if(bar.hidden){ if(!$("scroll").offsetHeight) talkTo("gpt"); await settled(); click(answers()[0],"View changes"); await settled(); }
  click(bar,"Discard"); await until(()=>bar.hidden,"not discarded");
  await until(()=>room.comments.find(c=>c.text==="Make it shorter").state==="open" && P[1].textContent.startsWith("Background 0") && marks().length===1,"the comment is not open again");
  if(!$("scroll").offsetHeight) talkTo("gpt");
  await settled();
  check(answers().map(l=>l.querySelector(".view-changes").textContent).join()==="Discarded,Accepted" && !reply.querySelector(".accept-all"),"outcomes in the chat "+answers().map(l=>l.textContent));
  // Comments written while a model works can be sent at once. All changes come together, after the last answer.
  { const chatOn=async()=>{ if(!$("scroll").offsetHeight){ talkTo("gpt"); await settled(); } }, textOn=async()=>{ if(!splitView && $("scroll").offsetHeight){ $("chat-hide").click(); await settled(); } };
    const onward=()=>api("/api/test-onward",{}), about=text=>[...list.querySelectorAll("li")].find(l=>l.textContent.includes(text))?.querySelector("em")?.textContent, find=text=>room.comments.find(c=>c.text===text), notesOf=async f=>{ if(list.hidden) notes.click(); await tick(); const found=f(); book.comments.fold(); return found; };
    await chatOn(); await notesOf(()=>list.querySelector(".tick").click()); check(arrow.classList.contains("idle"),"the first comment stays for later");
    await textOn(); await write("Set 4",words(P[5],"Background 4")); await chatOn();
    check(notes.textContent==="1 of 2 comments" && !arrow.classList.contains("idle"),"one comment to send "+notes.textContent); const said=room.messages.length; await submit();
    await until(()=>room.busy && find("Set 4").state==="sent" && $("stop").offsetWidth && !arrow.offsetWidth,"no answer runs");
    await textOn(); await write("Set 5",words(P[6],"Background 5")); await write("Set 6",words(P[7],"Background 6")); await chatOn();
    check(room.busy && !notes.classList.contains("off") && notes.textContent==="2 of 3 comments" && input.placeholder==="Note for "+NAMES[arrow.dataset.agent]+" (optional)" && arrow.title==="Send next" && [$("stop"),arrow].every(b=>b.offsetWidth && b.contains(document.elementFromPoint(rect(b).left+rect(b).width/2,rect(b).top+rect(b).height/2))) && rect(arrow).left-rect($("stop")).right===12 && rect(seat).right<rect($("stop")).left && readerFits(),"new comments cannot be sent during an answer "+[notes.textContent,input.placeholder,arrow.title,readerFits(),$("stop").offsetWidth,arrow.offsetWidth,rect(arrow).left-rect($("stop")).right,rect(seat).right,rect($("stop")).left,...[$("stop"),arrow].map(b=>document.elementFromPoint(rect(b).left+rect(b).width/2,rect(b).top+rect(b).height/2)?.outerHTML.slice(0,80))]);
    await submit(); await until(()=>find("Set 5").queued && find("Set 6").queued && !arrow.offsetWidth && $("stop").offsetWidth,"the comments are not next in line "+$("send-error").textContent);
    check(room.messages.length===said+2 && room.messages.at(-1).comments.length===2 && !$("send-error").textContent && notes.textContent==="1 comment","what was sent "+notes.textContent);
    check((await notesOf(()=>[about("Set 4"),about("Set 5"),list.querySelectorAll(".drop").length])).join()==="Being answered,Next in line,1","where the comments stand");
    await onward(); await until(()=>room.messages.at(-1).batch && find("Set 4").held,"no first answer"); await tick(); await tick();
    const cards=()=>room.messages.filter(m=>m.batch).map(m=>$("message-"+m.id));
    check(room.busy && cards().length===1 && !cards()[0].querySelector(".view-changes,.answers") && cards()[0].querySelector(".with-others").textContent==="Waits for the others" && cards()[0].querySelector(".foot").scrollWidth<=cards()[0].querySelector(".foot").clientWidth+1,"the first change is offered on its own "+cards()[0].textContent);
    check($("book-count").hidden && bar.hidden && P[5].textContent.startsWith("Background 4") && !doc.querySelector(".show-diff") && !document.querySelector("#chat-show.news"),"the first change came up before the others");
    check((await notesOf(()=>[about("Set 4"),about("Set 5")])).join()==="Change ready. Comes with the others,Being answered","where the comments stand after the first answer");
    $("book-menu").click(); await tick(); check(!pages.querySelector('[data-draft="Pending"]') && ![...pages.querySelectorAll(".draft-entry")].some(n=>n.textContent.includes("Set 4")),"Drafts shows a change that waits for others"); $("journal-close").click();
    await onward(); await until(()=>!room.busy && cards().length===2 && !$("book-count").hidden,"no second answer"); await chatOn(); await tick();
    const lines=()=>[...cards()[1].querySelectorAll(".answers li")], every=()=>cards()[1].querySelector(".accept-all");
    check(every()?.textContent==="Accept 3 changes","batch action does not say how many changes");
    check($("book-count").textContent==="3" && !cards()[0].querySelector(".with-others,.view-changes,.answers") && lines().map(l=>l.querySelector("span").textContent+l.querySelector("button").textContent).join()==="Set 4View changes,Set 5View changes,Set 6View changes" && !cards()[1].querySelector(".answers b") && every() && !every().disabled,
      "the changes do not come together "+[$("book-count").textContent,cards().map(n=>n.textContent)]);
    click(lines()[0],"View changes"); await until(()=>!bar.hidden && P[5].querySelector("ins"),"the first of them does not open"); await settled();
    check(/1 of 3|1\/3/.test(bar.textContent) && readerFits(),"the others are not next to it "+bar.textContent);
    await chatOn(); every().click(); await until(()=>[5,6,7].every(n=>P[n].textContent.startsWith("Setting "+(n-1))) && room.comments.length===1 && $("book-count").hidden,"not accepted together "+$("toast").textContent);
    await until(()=>lines().every(l=>l.querySelector(".view-changes").textContent==="Accepted") && !every(),"outcomes of the batch "+cards()[1].textContent);
    // A suggestion that was never decided, and whose paragraph then went another way, is a thing of the past.
    const act=(name,body)=>api("/api/threads/"+room.id+"/"+name,{scope:book.scope(),...body}), entryOf=text=>[...pages.querySelectorAll(".draft-entry")].find(n=>n.textContent.includes(text));
    await textOn(); await write("Set 7",words(P[8],"Background 7")); await chatOn(); await submit(); await until(()=>room.busy,"not sent"); await onward();
    await until(()=>!room.busy && $("book-count").textContent==="1","no suggestion for Set 7"); const was7=P[8].textContent, part7=find("Set 7").parts[0], change7=find("Set 7").change;
    await act("book-edit",{path:find("Set 7").path,at:part7.key,was:part7.text===was7 ? part7.text : room.messages.at(-1).proposals[0].previous[part7.key],text:"Written by hand."});
    await until(()=>P[8].textContent.trim()==="Written by hand." && $("book-count").hidden,"not edited by hand");
    $("book-menu").click(); await tick(); pages.querySelector('[data-draft="Earlier"] .draft-group').click();
    check(entryOf("Set 7")?.closest("[data-draft]").dataset.draft==="Earlier" && entryOf("Set 7").textContent.includes("Replaced by a newer change") && !pages.querySelector('[data-draft="Source changed"]'),"an old suggestion asks for attention "+entryOf("Set 7")?.closest("[data-draft]").textContent);
    click(entryOf("Edited by hand"),"Undo"); await until(()=>P[8].textContent===was7 && $("book-count").textContent==="1","the suggestion is not back"); $("journal-close").click();
    await act("book-review",{changes:[change7],accept:false,draft:room.draft_version}); await until(()=>$("book-count").hidden && find("Set 7").state==="open","not discarded"); await chatOn();
    // Instead of deciding on a change, the author talks on and turns the answer into a new one. It takes the place of the first.
    { await submit(); await until(()=>room.busy,"Set 7 not sent again"); await onward(); await until(()=>!room.busy && $("book-count").textContent==="1" && find("Set 7").state==="changed","no change to talk about"); await tick();
      const before=room.messages.at(-1), old=before.proposals[0], link=()=>$("message-"+before.id).querySelector(".view-changes");
      link().click(); await until(()=>!bar.hidden && P[8].querySelector("ins"),"the first change does not open"); await settled(); await chatOn();
      check($("book-context").textContent===marker(P[8]).dataset.number,"no change to talk about in the message box"); $("book-release").click(); input.value="Is that right?"; input.dispatchEvent(new Event("input")); await submit();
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
  // One tap sends a usual request. What the author typed goes alone too. Other comments and the message box stay as they are.
  { const textOn=async()=>{ if(!splitView && $("scroll").offsetHeight){ $("chat-hide").click(); await settled(); } };
    talkTo("gpt"); await settled(); await textOn(); const asks=()=>box.querySelector(".comment-asks"), names=()=>[...asks().children].map(b=>b.textContent).join(), go=()=>box.querySelector(".comment-send");
    const kept=JSON.stringify(room.comments), count=()=>room.messages.length, settle=async n=>{ await until(()=>!room.busy && count()===n+2 && room.messages.at(-1).text==="Fine as it is.","no answer to a single comment "+$("toast").textContent); await tick(); };
    input.value="Not yet sent"; input.dispatchEvent(new Event("input"));
    await choose(words(P[2],"Background 1",P[3],"Background 2")); check(names()==="Polish,Shorten,Merge" && inside(),"requests for two paragraphs "+names()); box.querySelector(".comment-delete").click();
    await choose(words(P[1],"Background 0"));
    check(names()==="Polish,Shorten,Connect" && go().classList.contains("idle") && inside() && [...asks().children].every(b=>{ const k=rect(b); return rect(asks()).right<=rect(box).right && [k.top-3,k.bottom+3].every(y=>b.contains(document.elementFromPoint(k.left+k.width/2,y))); }),"requests in the comment window "+names());
    { const [a,b,c]=[...asks().children].map(rect), arrow=rect(go().querySelector("svg")); check(c.right<b.left && b.right<a.left && Math.abs(a.right-arrow.right)<=1,"the requests do not start at the right "+JSON.stringify([a.right,arrow.right])); }
    go().click(); check(!box.hidden,"an empty comment was sent");
    let n=count(); click(asks(),"Polish"); check(box.hidden,"the window stayed open"); await settle(n);
    check(room.messages.at(-2).comments.length===1 && room.messages.at(-2).comments[0].ask==="polish" && JSON.stringify(room.comments)===kept && input.value==="Not yet sent","Polish changed something else "+JSON.stringify(room.comments));
    await textOn(); await choose(words(P[1],"Background 0")); type("Just this one"); check(asks().hidden && !go().classList.contains("idle") && inside(),"the window with words in it");
    n=count(); go().click(); await settle(n);
    check(room.messages.at(-2).comments[0].text==="Just this one" && !room.messages.at(-2).comments[0].ask && JSON.stringify(room.comments)===kept && input.value==="Not yet sent","a typed comment did not go alone");
    { const real=window.fetch; await textOn(); await choose(words(P[1],"Background 0")); window.fetch=(url,...rest)=>String(url).includes("book-send") ? Promise.reject(new TypeError("offline")) : real(url,...rest);
      click(asks(),"Polish"); await until(()=>!box.hidden && box.querySelector(".problem").textContent,"no word about the failed request"); window.fetch=real;
      check(!field().value && names().startsWith("Polish") && !asks().hidden && JSON.stringify(room.comments)===kept,"a failed request left something behind"); box.querySelector(".comment-delete").click(); }
    // Lose just the HTTP acknowledgement after the request was durably posted.
    { const real=api; let checks=0,sends=0;
      api=async(path,...args)=>{ const reply=await real(path,...args);
        if(path.endsWith("/book-send")){ sends++; throw Error("Lost acknowledgement"); }
        if(path.endsWith("/book-status")) checks++;
        return reply; };
      try {
        await textOn(); await choose(words(P[1],"Background 0")); type("Just this one, once.");
        n=count(); go().click(); await settle(n); await until(()=>checks===1,"did not check the receipt");
        check(sends===1 && box.hidden && room.messages.at(-2).comments[0].text==="Just this one, once.","a retry duplicated the request");
      } finally { api=real; }
    }
    input.value=""; input.dispatchEvent(new Event("input")); $("toast").hidden=true; }
};
// The first /revise in a project without main.tex asks for the manuscript.
{
  const start=async()=>{ input.value="/revise"; await submit(); };
  const box=boxFor;
  atRest(); await newPaper();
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
  check(paras().length===23 && !/Hidden|author/.test(text) && text.includes("Extra detail"),"paper content "+paras().length);
  const own=paras()[0], wide=document.createRange(); wide.selectNodeContents(own);
  await until(()=>!own.textContent.includes("$"),"unit not drawn");
  check(own.querySelector("strong").textContent.startsWith("Aim.") && !/lead|speed/.test(own.textContent),"own commands "+own.textContent);
  check(notation.selection(own,"\\lead{Aim}To test in \\speed{}.",wide)?.text.includes("speed{}"),"own command selection");
  // Safari leaves formulas out of painted marks, so a formula in a comment has a mark of its own.
  { const {path,parts}=book.comments.pick(wide), noted=()=>[...doc.querySelectorAll(".noted")];
    room.comments=[{id:"0123456789ab",state:"open",text:"Which unit?",path,parts}]; book.comments.draw(); await until(()=>noted().length,"no mark on a formula");
    check(noted().length===own.querySelectorAll(".tex-preview").length && noted().every(n=>own.contains(n)) && noted().length,"formula without a mark "+noted().length);
    room.comments=[]; book.comments.draw(); await until(()=>!noted().length,"the mark on a formula stayed"); }
  check(marker(paras()[9]).dataset.number==="¶10","continuous number");
  $("book-index").click();
  const names=[...pages.querySelectorAll(".book-list .book-row, .book-list > button")];
  check(names.length===2 && pages.textContent.includes("Methods") && pages.textContent.includes("More methods") && fits(),"two documents in contents");
  $("journal-close").click();
  // Reopening goes straight to the paper. Drafts can change it.
  leaveReader(); await start();
  await until(()=>book.active() && paras().length===23,"choice not remembered");
  check(!modal.open,"asked again");
  $("book-menu").click(); click(pages,"Change manuscript");
  await until(()=>$("journal-title").textContent==="Choose manuscript" && box("supplement").checked,"change manuscript");
  box("supplement").click(); open().click();
  await until(()=>!modal.open && paras().length===22,"single paper");
  $("book-index").click();
  const rows=[...pages.querySelectorAll(".book-list button")].map(b=>b.textContent);
  check(rows.join("|")==="Abstract|Purpose|Introduction|Methods|Data" && fits(),"sections first "+rows.join("|"));
  click(pages,"Methods"); await until(()=>!modal.open,"contents navigation");
  await checkComments(paras);
  // Feedback needs the text. It is out of the way while the text is closed.
  room.messages.push({id:"stand-in",who:"gpt",status:"ok",stage:"answer",text:"Shorten the opening.",ts:1}); setQuote("stand-in",true);
  book.close(); check(quotes.size===1 && !attachedQuote() && $("reply-preview").hidden && !$("who").hidden,"feedback without the text "+[quotes.size,!!attachedQuote(),$("reply-preview").hidden,$("who").hidden,book.active(),room.busy,input.value]);
  // Leaving keeps the comments for the next time.
  await start(); await until(()=>book.active() && paras().length===22,"paper not reopened");
  check(using()==="stand-in" && !$("reply-preview").hidden && $("book-notes").classList.contains("off") && room.comments.length===1,"feedback did not come back with the text");
  setQuote(null); room.messages.pop(); check(book.about()==="comments" && !$("book-notes").classList.contains("off"),"comments did not come back with the text");
  check(room.comments.length===1 && $("book-notes").textContent==="1 comment","comments lost when leaving "+$("book-notes").textContent);
  if(!splitView){ leaveChat(); await settled(); }
  // Another device edits a comment while this page has unsaved wording.
  const path="/api/threads/"+room.id+"/book-", old=room.comments[0], windowBox=$("comment-box");
  book.comments.open(old); const field=windowBox.querySelector("textarea");
  field.value="Keep these words"; field.dispatchEvent(new Event("input"));
  const edited=await api(path+"comment",{scope:book.scope(),intent:"update",id:old.id,revision:old.revision,
    operation:"aabbcc100020",parts:old.parts,path:old.path,text:"Updated on the other device"});
  await until(()=>windowBox.querySelector(".comment-conflict"),"editing conflict was silent");
  check(field.value==="Keep these words" && windowBox.textContent.includes("Updated on the other device"),"lost one side of the edit");
  click(windowBox,"Save as new");
  await until(()=>room.comments.length===2 && windowBox.hidden,"save as new did not keep both");
  check(room.comments.some(c=>c.text==="Keep these words") && room.comments.some(c=>c.revision===edited.revision),"another device was overwritten");
  // A stale selection is never silently adopted. The manuscript can be reloaded in place.
  const files=await api(path+"files",{}), prior=book.scope();
  book.comments.open(room.comments.find(c=>c.id===old.id));
  const writing=windowBox.querySelector("textarea");
  writing.value="Still working on this"; writing.dispatchEvent(new Event("input"));
  await api(path+"source",{scope:prior,paths:files.files.map(f=>f.path)});
  await until(()=>$("book-index").textContent.includes("Reload manuscript"),"the other selection is missing");
  check(book.scope()===prior && paras().length===22,"the source replaced the open reader");
  $("book-index").click();
  await until(()=>book.active() && book.scope()!==prior && paras().length===23,"could not open the new manuscript");
  check(windowBox.hidden && !room.comments.some(c=>c.text==="Still working on this"),"the old wording moved to the new manuscript");
  await api(path+"source",{scope:book.scope(),paths:files.chosen});
  await until(()=>$("book-index").textContent.includes("Reload manuscript"),"the earlier manuscript did not return");
  $("book-index").click();
  await until(()=>book.active() && paras().length===22 && windowBox.querySelector("textarea")?.value==="Still working on this","unsubmitted wording was lost");
  windowBox.querySelector("textarea").value="";
  book.comments.finish();
  if(!splitView && book.talking()){ leaveChat(); await settled(); }
  leaveReader();
}
