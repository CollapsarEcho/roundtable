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
const tick=()=>new Promise(r=>setTimeout(()=>requestAnimationFrame(()=>r()),60)); // A frame has passed as well, also on a busy computer.
const until=async (condition,description)=>{
  for(let i=0;i<60&&!condition();i++)await tick();
  check(condition(),description);
};
const textFont=family(document.body);
const hasCJK=font=>font.includes("PingFang SC") && font.includes("Microsoft YaHei") && font.includes("Noto Sans CJK SC");
const submit=()=>send({preventDefault(){}});
const toggle = $("menu"), side = $("side"), content = $("side-content");
const main = document.querySelector(".room");
async function checkSide(open) {
  await Promise.all([side,main].flatMap(n=>n.getAnimations()).map(a=>a.finished)); await tick();
  const box=toggle.getBoundingClientRect(), rail=side.getBoundingClientRect();
  const cx=box.left+box.width/2, cy=box.top+box.height/2;
  check(toggle.getAttribute("aria-expanded")===String(open) &&
    (getComputedStyle(content).visibility==="visible")===open,"sidebar visibility");
  check(!!$("shortcuts").offsetWidth===(!open && !narrow.matches),"desktop-only shortcuts");
  if(narrow.matches) {
    check(toggle.closest(".top") && toggle===toggle.parentNode.firstElementChild && box.right<=$("title").closest(".heading").getBoundingClientRect().left &&
      main.clientWidth===innerWidth && (main.ariaHidden==="true")===open && !!$("side-shade").checkVisibility({visibilityProperty:true})===open,"mobile button or drawer");
    check(open ? rail.left===0 : rail.right<=0,"unexpected mobile rail");
    const ground=n=>getComputedStyle(n).backgroundColor, touch=matchMedia("(hover: none) and (pointer: coarse)").matches;
    check(!touch || ground(side)===ground(document.body) && ground($("side-shade"))==="rgba(0, 0, 0, 0)","the ground changes beside the sidebar");
    if(open) return;
  } else {
    const title=side.querySelector("h1").getBoundingClientRect();
    check(side.contains(toggle) && main.getBoundingClientRect().left===rail.right,"detached desktop rail");
    if(open) check(rail.right-box.right<20 && (rail.width===260 && rail.width-box.left-box.width/2===29 || !matchMedia("(hover: hover)").matches) && box.left>=title.right &&
      Math.abs(cy-title.top-title.height/2)<1,"button not aligned with sidebar heading");
    else check(rail.width>=44 && rail.width<85 && Math.abs(cx-rail.width/2)<=1 &&
      getComputedStyle(side.querySelector("h1")).visibility==="hidden","collapsed desktop rail");
  }
  check(box.width>=44 && box.height>=44 && toggle.contains(document.elementFromPoint(cx,cy)),"sidebar button tap target");
}
// Phones and touch screens show answers without bubbles. As in style.css.
const plain=matchMedia("(max-width: 599px), (max-width: 860px) and (max-height: 540px), (hover: none) and (pointer: coarse)");
const handsOn=matchMedia("(hover: none) and (pointer: coarse)").matches, tablet=handsOn && Math.min(innerWidth,innerHeight)>=600;
const boxHeight=tablet ? 60 : narrow.matches || handsOn ? 52 : 48, discSize=tablet ? 44 : narrow.matches || handsOn ? 36 : 32, knob=tablet ? 52 : narrow.matches || handsOn ? 44 : 36;
// A button may look 40px high when a finger just below it still counts, 44px in all.
const tapsBelow=node=>{ const r=node.getBoundingClientRect(); return r.height>=(narrow.matches || handsOn ? 40 : 36) && node.contains(document.elementFromPoint(r.left+r.width/2,r.bottom+3.5)); };
const centerY=node=>{const box=node.getBoundingClientRect();return box.top+box.height/2};
const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
const input=$("text");
const plan={id:"draft",who:"gpt",model:"g-test",effort:"medium",text:"Long\n\n"+"Line\n\n".repeat(90),stage:"draft",steps:["lookup"],secs:1,status:"ok",ts:1700000000};
const byline=node=>node.querySelector(".speaker")?.textContent;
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
const still=new CSSStyleSheet();
still.replaceSync("dialog,dialog::backdrop{transition:none!important}");
document.adoptedStyleSheets.push(still);
const wideText="path/to/a/file/".repeat(20);
const inset=plain.matches ? 0 : narrow.matches ? 39 : handsOn ? 50 : 42;
const reach=node=>{ // The height that takes a tap at the middle of a control.
  const box=node.getBoundingClientRect(), x=box.left+box.width/2, y=box.top+box.height/2;
  const hit=dy=>node.contains(document.elementFromPoint(x,y+dy));
  let up=0,down=0; while(up<30&&hit(-up-1))up++; while(down<30&&hit(down+1))down++;
  return up+down+1;
};
const times={};
const todo=kind=>$("waiting").querySelector(".todo."+kind);
const copied=[];
Object.defineProperty(navigator,"clipboard",{value:{writeText:async text=>copied.push(text)}});
const modal=$("journal");
const fits=()=>modal.scrollWidth<=modal.clientWidth+1&&modal.getBoundingClientRect().bottom<=innerHeight+1&&
  $("journal-body").scrollWidth<=$("journal-body").clientWidth+1&&[...$("journal-actions").children].every(b=>b.offsetHeight>=44);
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
const firstReadFits=who=>{
  const area=$("first-read").getBoundingClientRect(), box=input.closest(".entry").getBoundingClientRect(), cross=$("first-drop").getBoundingClientRect(), name=$("first-note").getBoundingClientRect();
  check(area.width>90 && area.height===36 && Math.abs(area.left-box.left)<=1 && area.right<=box.right+1 && area.bottom+4<=box.top && area.top>=0 &&
    $("first-read").classList.contains(who) && input.offsetWidth && input.placeholder==="What to look for (optional)" && input.scrollWidth<=input.clientWidth+1 && $("send").offsetWidth && name.width>=40 && name.height>=44 && name.right<=cross.left+1 &&
    cross.width>=40 && cross.height>=44 && $("first-drop").contains(document.elementFromPoint(cross.left+cross.width/2,cross.top+cross.height/2)),
    "first read capsule misplaced "+JSON.stringify([document.elementFromPoint(cross.left+cross.width/2,cross.top+cross.height/2)?.outerHTML.slice(0,160),$("first-read").className,area,box,cross,name,input.offsetWidth,input.placeholder]));
};
const doc=$("book");
// On a phone the header floats over the page instead of taking space from it.
const splitView=innerWidth>=1050 && innerWidth>innerHeight || innerWidth>=600 && innerHeight>=900 && innerHeight>innerWidth && !handsOn;
const stacked=splitView && innerHeight>innerWidth;
// The chat folds down to its message box.
const beside=()=>splitView && !!$("scroll").offsetHeight;
const covering=()=>!splitView && !!$("scroll").offsetHeight;
// Open the chat to ask one of them.
const talkTo=who=>{ ask(who); if(!$("scroll").offsetHeight) $("chat-show").click(); };
// On a phone the chat has the whole screen.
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
// The outer buttons at the top share their edges with the message box.
const offLine=(first,last)=>{
  const at=n=>n.getBoundingClientRect(), box=at(input.closest(".entry")), off=[at($(first)).left-box.left,$(last).offsetWidth ? at($(last)).right-box.right : 0];
  return off.some(x=>Math.abs(x)>.6) && off.join(" ");
};
// A name stands in the middle and only moves aside when it needs the room. Its neighbours stay clear of it.
const offCentre=(name,...others)=>{
  const at=n=>n.getBoundingClientRect(), n=at($(name)), bar=at($(name).closest(".top,#book-tools")), near=others.map(id=>at($(id))).filter(r=>r.width);
  const room=2*Math.min(...near.map(r=>r.left>n.left ? r.left-8-(bar.left+bar.width/2) : bar.left+bar.width/2-r.right-8)), off=n.left+n.width/2-bar.left-bar.width/2;
  return (Math.abs(off)>1 && n.width<room-2 || near.some(r=>r.left<n.right+7.5 && r.right>n.left-7.5)) && [off,n.width,room,...near.flatMap(r=>[r.left,r.right]),n.left,n.right].join(" ");
};
// The way the chat goes when it is folded and brought back, or the way to the other page.
const foldArrows=()=>["chat-hide","chat-show"].map(id=>$(id).querySelector("use").getAttribute("href").replace("#i-to-","")).join(" ");
const barsInPlace=()=>{
  const header=$("book-tools").getBoundingClientRect();
  const top=$("title").closest("header").getBoundingClientRect(), hit=(x,y)=>document.elementFromPoint(x,y);
  if(covering()){ // The ordinary chat, with nothing of the reader's bars showing through.
    const back=$("chat-hide").getBoundingClientRect();
    return $("title").offsetWidth>60 && $("title").contains(hit(top.left+$("title").getBoundingClientRect().left-top.left+5,top.top+top.height/2)) &&
      (!narrow.matches || !offLine("menu","plans") && aligned(back.left-$("menu").getBoundingClientRect().right,8)) &&
      $("chat-hide").title==="Back to text" && foldArrows()==="right left" && back.right<=$("title").getBoundingClientRect().left && $("chat-hide").contains(hit(back.left+back.width/2,back.top+back.height/2)) &&
      aligned($("scroll").getBoundingClientRect().top,narrow.matches ? top.top : top.bottom) && !offCentre("title","menu","plans","chat-hide") && aligned($("book-tools").getBoundingClientRect().top,top.top) &&
      getComputedStyle($("book-tools")).visibility==="hidden" && doc.getBoundingClientRect().right<=0 && doc.ariaHidden==="true" && (!narrow.matches || $("menu").closest(".top")===$("title").closest(".top"));
  }
  if(narrow.matches && !!$("menu").offsetWidth!==beside()) return false; // The projects button stays with the chat.
  if(foldArrows()!==(!splitView ? "right left" : stacked ? "down up" : "left right")) return false;
  { const b=$("chat-show").getBoundingClientRect(), index=$("book-index").getBoundingClientRect();
    if(beside() ? b.width : getComputedStyle($("chat-show")).visibility!=="hidden" && !(b.width===knob && b.right<=index.left && b.left>=header.left)) return false; }
  if(stacked && !beside() && !(input.offsetWidth && !top.width && !offLine("chat-show","book-menu"))) return false; // Only the message box is left of the chat.
  return (narrow.matches && !beside() || aligned(doc.getBoundingClientRect().top,header.bottom)) &&
    (!$("scroll").offsetHeight || aligned($("scroll").getBoundingClientRect().top,(beside() ? $("title").closest("header") : $("book-tools")).getBoundingClientRect().bottom)) &&
    (!beside() || innerWidth>innerHeight || cardInPlace());
};
// The message box stays at the foot of the text when the chat is away. On a touch screen it has one row until something is written.
const checkReadingControls=()=>{
  const at=n=>n.getBoundingClientRect(), dock=$("composer"), frame=at(input.closest(".entry")), paper=at(doc), seat=at($("who")), arrow=$("stop").hidden ? $("send") : $("stop"), tip=at(arrow);
  const sees=(n,dx=0,dy=0)=>{ const r=at(n); return n.contains(document.elementFromPoint(r.left+r.width/2+dx,r.top+r.height/2+dy)); };
  check(!$("scroll").offsetHeight && (!narrow.matches || stacked || document.activeElement!==input) && barsInPlace() && readerFits(),
    "unexpected reader layout "+[innerWidth,$("scroll").offsetHeight,document.activeElement.id,barsInPlace(),readerFits()]);
  check(input.offsetWidth && [$("who"),arrow].every(n=>[[-14,0],[14,0],[0,-14],[0,14]].every(([x,y])=>sees(n,x,y))) && sees(input),"the message box cannot be reached under the text");
  check(innerHeight-frame.bottom>=8 && innerHeight-frame.bottom<20 && aligned(seat.bottom,tip.bottom) && aligned(frame.bottom-seat.bottom,8) && seat.left-frame.left<10 && frame.right-tip.right<10 && seat.width===discSize,
    "message box out of place "+[innerHeight-frame.bottom,frame.bottom-seat.bottom,seat.left-frame.left]);
  const slim=(handsOn || narrow.matches && !stacked) && !input.value && document.activeElement!==input;
  check(slim ? aligned(frame.height,boxHeight) && at(input).left+parseFloat(getComputedStyle(input).paddingLeft)>=seat.right && at(input).right-parseFloat(getComputedStyle(input).paddingRight)<=tip.left : frame.height>boxHeight+20 && at(input).bottom<=seat.top,
    "rows of the message box "+[slim,frame.height,at(input).bottom,seat.top]);
  check(aligned(paper.bottom,innerHeight) && frame.left>=paper.left && frame.right<=paper.right,"the text does not run on under the message box");
  if($("book-actions").hidden && !$("book-line").offsetHeight && !stacked) check(doc.contains(document.elementFromPoint(frame.left+frame.width/2,frame.top-14)),"something covers the text above the message box");
  if(splitView) check(stacked ? !$("book-card").offsetHeight : $("chat-show").offsetWidth===knob,"no way back to the hidden chat");
  if(narrow.matches && !stacked){
    check(!offLine("chat-show","book-menu"),"buttons at the top are out of line with the message box "+offLine("chat-show","book-menu"));
  }
  check(!offCentre("book-index","chat-show","book-more"),"the name is off the middle "+offCentre("book-index","chat-show","book-more"));
  check(at($("book-menu")).left-at($("book-more")).right>=7.5,"the buttons at the right are too close");
  if(!reviewShown()) return;
  // The review bar stands on it, with a gap for the finger.
  const bar=at($("book-actions")), over=input.closest(".entry");
  check(at(over).top-bar.bottom>=7 && bar.top>paper.top+100 && ($("book-actions").querySelector(".review-author")?.offsetHeight ?? 44)>=(narrow.matches || handsOn ? 44 : 32),"the review bar crowds the message box "+[bar.bottom,at(over).top]);
  check([...$("book-actions").querySelectorAll("button")].filter(n=>n.offsetWidth).every(n=>{ const r=at(n); return n.scrollWidth<=n.clientWidth+1 && r.left>=bar.left && r.right<=bar.right && r.bottom<=bar.bottom && sees(n); }),"review bar in the reader");
  let edge=0;
  const lower=at($("book-actions").querySelector(".review-main"));
  if(splitView) return;
  for(const button of $("book-actions").querySelectorAll(".review-nav button")){
    if(innerWidth<=350 && button.matches(".review-place") && !button.offsetWidth) continue;
    const box=at(button);
    check(box.height>=44 && box.width>=40 && box.left>=bar.left && box.right<=bar.right && box.bottom<=lower.top+1,"review position row: "+button.textContent);
  }
  for(const button of $("book-actions").querySelectorAll(".review-main button")){
    const box=button.getBoundingClientRect();
    check(box.left>=edge && box.right<=innerWidth &&
      box.width>=44 && button.scrollWidth<=button.clientWidth+1 &&
      button.contains(document.elementFromPoint(box.left+box.width/2,box.top+box.height/2)),
      "review control clipped or misplaced: "+[button.textContent,innerWidth,box.left,box.width,button.scrollWidth,button.clientWidth]);
    edge=box.right;
  }
};
const marker=p=>p.previousElementSibling, tinyNow=()=>[...doc.querySelectorAll(".book-para")].find(p=>p.textContent==="Tiny paragraph.");
// The ordinary chat and the chat about the text share one box.
// Two rows: the words, and below them the model at the left and one round button at the right. On a touch screen
// it rests in one row until it is tapped or holds words.
const resting=()=>(handsOn || narrow.matches && !matchMedia("(min-width:1050px) and (orientation:landscape), (min-width:600px) and (min-height:900px) and (orientation:portrait) and (hover:hover)").matches) && !input.value && document.activeElement!==input;
const checkCompactBox=()=>{
  const rect=n=>n.getBoundingClientRect(), frame=rect(input.closest(".entry")), typed=!!input.value.trim();
  const seat=$("who"), button=$(room.busy && !typed ? "stop" : "send");
  const visible=[...input.closest(".entry").querySelectorAll(".buttons > *")].filter(b=>b.offsetWidth);
  if(room.busy && typed && visible[1]===$("stop")) visible.splice(1,1); // Stopping stays possible.
  check(visible.length===2 && visible[0]===seat && visible[1]===button,"expected the model and "+button.id+" in the message box, not "+visible.map(b=>b.id));
  const icon=rect(button.querySelector("svg")), face=rect(seat);
  const slim=resting(), pad=getComputedStyle(input);
  check(aligned(frame.height,slim ? boxHeight : 51+discSize) && [icon,face].every(b=>aligned(frame.bottom-b.bottom,8) && aligned(b.height,discSize) && (slim || rect(input).bottom<=b.top)) &&
    (!slim || rect(input).left+parseFloat(pad.paddingLeft)>=face.right && rect(input).right-parseFloat(pad.paddingRight)<=icon.left) &&
    aligned(face.left-frame.left,8) && aligned(frame.right-icon.right,8) && aligned(icon.width,discSize) &&
    aligned(face.width,discSize) && (slim || aligned(rect(input).width,frame.width-2)),
    "rows of the message box "+JSON.stringify([slim,button.id,frame,icon,face,rect(input)]));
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
const settled=()=>until(()=>!["sliding","rising","sinking","parting","moving"].some(c=>doc.closest(".room").matches("."+c+",:has(.entry."+c+")")) && ![$("composer"),input.closest(".entry")].some(n=>n.getAnimations().length),"swipe did not settle");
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
const sideMark=(node,width)=>{
  const style=getComputedStyle(node);
  check(style.backgroundColor==="rgba(0, 0, 0, 0)" && style.boxShadow.includes("inset") &&
    style.boxShadow.includes(width+"px 0px 0px 0px"),"expected only a left marker on "+node.className);
};
const modelPanel=$("model-panel");
// On a wide window or a portrait monitor the text stays next to the chat, and so does its review bar.
const checkSplit=()=>{
  const box=n=>n.getBoundingClientRect(), text=box(doc), chat=box($("scroll")), entry=box(input.closest(".entry")), bar=box($("book-actions"));
  const middle=button=>{ const b=box(button); return button.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2)); };
  const middleOf=id=>{ const b=box($(id)); return b.left+b.width/2; }, plans=$("plans"), hidden=plans.hidden; plans.hidden=false;
  { // The outer buttons of the chat share the edges of the message box, and the drafts are as far from the edge of their pane.
    const off=[box($(narrow.matches ? "menu" : "chat-hide")).left-entry.left, // A slim window has the button of the sidebar first.
      box(plans).right-entry.right,stacked ? box($("book-menu")).right-entry.right : text.right-box($("book-menu")).right-chat.right+entry.right];
    check(off.every(x=>Math.abs(x)<=.6),"the buttons at the top are out of line with the message box "+off);
    check(!offCentre("title","menu","plans","chat-hide") && !offCentre("book-index","book-more"),"a name is off the middle "+[offCentre("title","menu","plans","chat-hide"),offCentre("book-index","book-more")]);
  }
  if(stacked){ // The names of text and chat lie above each other, and so do the drafts and the plans.
    const off=[middleOf("title")-middleOf("book-index"),middleOf("plans")-middleOf("book-menu")];
    check(off.every(x=>Math.abs(x)<=.5),"the buttons of text and chat are not in line "+off);
  }
  plans.hidden=hidden;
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
    await tick(); await tick(); const during=top(), skims=line.closest(".room").matches(upright ? ".moving:not(.skim)" : ".moving.skim"); // The width only changes side by side.
    line.dispatchEvent(new PointerEvent("lostpointercapture",{bubbles:true})); check(skims && Math.abs(during-was)<30 && Math.abs(top()-was)<30,"the text jumped while the line moved "+[skims,was,during,top()]); line.ondblclick(); doc.scrollTop=from; await tick(); }
  drag(60,-60);
  check(Math.abs(size()-usual-60)<8 && +localStorage.getItem(name)>0,"divider did not follow "+[usual,size()]);
  checkSplit();
  drag(3000,-3000); checkSplit();
  if(upright){ // Pulled a little below its smallest height, the card springs back. Pulled further, it folds and keeps its height.
    line.ondblclick(); const low=Math.max(300,.2*innerHeight); drag(0,usual-low+50); checkSplit(); check(aligned(size(),low),"smallest card "+size());
    line.ondblclick(); drag(0,usual-low+120); check(!size() && !beside() && barsInPlace() && !localStorage.getItem(name),"the card did not fold "+size());
    $("chat-show").click(); check(beside() && Math.abs(size()-usual)<1,"the card lost its height "+size()); return;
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
  { // Text size, search and the way out wait in a menu below their button.
    const more=$("book-more"), menu=$("book-view"), hit=n=>{ const r=n.getBoundingClientRect(); return r.height>=(handsOn ? 44 : 36) && n.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)); };
    check(menu.hidden && more.getAttribute("aria-expanded")==="false","the menu of the text is open");
    more.click(); check(!menu.hidden && more.getAttribute("aria-expanded")==="true" && ["book-size","book-find","book-exit"].every(id=>hit($(id))) && menu.getBoundingClientRect().top>=more.getBoundingClientRect().bottom,"the menu of the text cannot be reached");
    check(aligned(menu.getBoundingClientRect().right,more.getBoundingClientRect().right) && menu.getBoundingClientRect().left>=doc.getBoundingClientRect().left,"the menu of the text is out of place");
    { const left=n=>{ const r=document.createRange(); r.selectNode(n.lastChild); return r.getBoundingClientRect().left; }, words=[...menu.children].map(left);
      check(words.every(x=>aligned(x,words[0])),"the words in the menu are not in line "+words); }
    more.click(); check(menu.hidden,"a second tap did not close the menu"); more.click(); $("title").click(); check(menu.hidden && !$("chat-menu").hidden,"two menus at once");
    more.click(); check(!menu.hidden && $("chat-menu").hidden,"two menus at once"); doc.click(); check(menu.hidden,"a tap beside the menu did not close it");
    more.click(); $("book-size").click(); check(menu.hidden && modal.open,"a choice did not close the menu"); $("journal-close").click();
  }
  for(const id of ["book-index","book-find","book-size","book-menu"]){
    $(id).click(); await wait(); check(modal.open,id+" did not open"); onSide(modal,true,id);
    $("journal-close").click();
  }
  const outside=()=>{ const node=document.elementFromPoint(3,innerHeight/2); check(node===$("shade"),"the page can be reached under a panel "+node?.id); node.click(); };
  $("book-index").click();
  { modal.click(); check(modal.open,"a click in a dialog closed it"); input.focus(); check(modal.contains(document.activeElement),"the focus left an open panel");
    outside(); check(!modal.open,"a click outside did not close the dialog");
    $("book-index").click(); const typed=el("textarea"); typed.value="Not sent"; pages.append(typed);
    outside(); check(modal.open,"a click outside lost typed text"); $("journal-close").click(); }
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
    const fold=$("chat-hide").getBoundingClientRect().left; $("chat-hide").click(); await settled();
    check(narrow.matches || aligned($("chat-show").getBoundingClientRect().left,fold),"the button that opens the chat is not where the one was that folds it");
    if(stacked) check(barsInPlace() && readerFits(),"the folded chat");
    else { const b=$("chat-show").getBoundingClientRect();
      check(!$("scroll").offsetHeight && input.offsetWidth && b.width===knob && b.right<=$("book-index").getBoundingClientRect().left && !$("chat-hide").offsetWidth && readerFits() &&
        $("chat-show").contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2)),"no way back to the hidden chat"); }
    $("chat-show").click(); await settled(); stays("hiding and showing"); check($("chat-hide").title==="Hide chat" && !$("chat-show").offsetWidth,"toggle label");
    if(!shown) $("chat-hide").click();
    await settled();
    leaveReader(); await until(()=>!book.active(),"reader still open");
    await book.open(); await until(()=>book.active() && doc.querySelector(".book-para"),"reader not reopened");
    check(!!$("scroll").offsetHeight===shown && input.offsetWidth,"split not remembered "+shown);
  }
};
const leaveReader=()=>{ // As the author does it: from the menu of the text, which is the same on every device, or from that of the chat's title.
  if(splitView || !$("scroll").offsetHeight){
    check(!$("book-exit").offsetWidth,"the way out shows before the menu is open"); $("book-more").click();
    const r=$("book-exit").getBoundingClientRect(); check(r.height>=(handsOn ? 44 : 36) && $("book-exit").textContent==="Leave manuscript" && $("book-exit").contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)),"no way out of the text");
    $("book-exit").click(); return check(!book.active() && $("book-view").hidden && !$("book-more").offsetWidth,"the menu does not leave the manuscript");
  }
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
  const now=()=>$(row.id) || row, ready=()=>[...now().querySelectorAll("button")].some(b=>b.textContent==="View changes" && b.offsetWidth);
  await until(ready,"nothing to view "+now().textContent.slice(0,200));
  click(now(),"View changes");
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
const holder=id=>room.messages.find(m=>m.id===id || m.proposals?.some(p=>p.id===id));
const checkOutcome=(id,accepted)=>{
  const decision=room.messages.find(m=>m.who==="system" && m.proposal===id);
  const link=$("message-"+holder(id).id).querySelector(".view-changes");
  check(link?.textContent.trim()===(accepted?"Accepted":"Discarded") &&
    link.querySelector("svg") && link.getAttribute("aria-label").includes("View changes") &&
    (!decision || !$("message-"+decision.id)),"missing or duplicate outcome for "+id);
  return link;
};
const paraList=()=>doc.querySelectorAll(".book-para");
const bar=$("book-actions");
const request=async text=>{ // A request without comments. The answer holds one change.
  if(!$("scroll").offsetHeight) talkTo("gpt");
  await settled();
  // The POST may finish before the new messages arrive. Do not reuse the previous suggestion.
  const previous=room.messages.at(-1)?.id;
  input.value=text; await submit();
  await until(()=>!room.busy && room.messages.at(-1)?.id!==previous && room.messages.at(-1)?.proposals && $("message-"+room.messages.at(-1).id),"no change for "+text);
  await book.sync(true); // The reply can arrive a moment before its change. The bar can open at once then.
  return room.messages.at(-1);
};
// Slides and bars go straight to their end positions. The reader's part covers the movement itself.
const atRest=()=>{
  for(const node of [$("book-tools"),$("book-strip")]) node.style.transition="none";
  matchMedia=q=>q.includes("reduced-motion")?{matches:true}:watch(q);
};
// Where the later parts begin: the chat with its text open.
const openText=async()=>{
  openThread(ids[1]); await wait(ids[1]);
  input.value="/revise"; await submit();
  await until(()=>book.active() && doc.querySelector(".book-para"),"the text did not open");
  atRest();
};
// A project whose paper is not at latex/main.tex, in a new chat.
const newPaper=async()=>{
  const project=(await api("/api/projects",{path:GAMMA})).path, chat=await api("/api/threads",{project});
  openThread(chat.id); await wait(chat.id);
};
const boxFor=name=>[...pages.querySelectorAll(".source-list label")].find(l=>l.textContent.includes(name)).querySelector("input");
