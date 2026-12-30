// The page around the chats: login, sidebar, profile, message box, how messages look, and a long chat.
check(!loginFont.includes("Roundtable"),"private font used before login");
check(textFont.split(",")[0].includes("Roundtable Sans") && textFont.includes("Anthropic Sans Text") && hasCJK(textFont),"page font");
const titleFont=family(document.querySelector(".side h1"));
check(["#text",".threads b",".body",".meta","#title"].every(q=>!document.querySelector(q) || getComputedStyle(document.querySelector(q)).fontVariantNumeric==="tabular-nums"),"digits lost their fixed width");
check(titleFont.split(",")[0].includes("Roundtable Serif") && hasCJK(titleFont),"only the name and large titles keep the serif");
check(family(document.querySelector(".add-project input")).split(",")[0].includes("Roundtable Mono"),"a path should be in the code font");
const touch = document.querySelector('link[rel="apple-touch-icon"]');
check(new URL(touch.href).pathname==="/apple-touch-icon.png","Home Screen should always get dark");
for(const selector of ["#login", "#empty"]){
  const img = document.querySelector(selector+" .table-art img");
  await img.decode();
  check(img.currentSrc===$("favicon").href && new URL(img.currentSrc).pathname===
    (lightTheme.matches ? "/icon-light.png" : "/apple-touch-icon.png"),"wrong theme in "+selector);
}
// The ring stands once, in the middle of the start page and of an empty chat. The button of the sidebar has two lines.
check(toggle.matches("button[aria-controls=side-content][aria-label]") && toggle.querySelector("use").getAttribute("href")==="#i-menu" &&
  $("app").querySelectorAll(".table-art").length===1 && $("empty").contains($("app").querySelector(".table-art")),"the ring belongs in the middle, once");
async function checkIcons(){
  const icons=[...$("agents").querySelectorAll("button")];
  const [gpt,partner]=icons;
  const ready=()=>icons.every(b=>b.ariaDisabled==="false");
  check(icons.length===2 && !$("agents").textContent.includes("Check again"),"expected only model icons");
  await until(ready,"initial status check");
  for(const [i,key] of ["gpt",PARTNER].entries()){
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
  { // Before a chat is chosen, the start page stands a little above the middle of the screen, also of a tall one and below a
    // status bar that the page cannot see. Three letters fit their tile.
    const kept=room, box=$("scroll").getBoundingClientRect(), mark=recentButton(overview.threads[0],"MRM"), tile=mark.firstElementChild;
    room=null; drawEmpty(); $("log").hidden=true; const seen=$("empty").getBoundingClientRect(), end=$("empty").lastElementChild.getBoundingClientRect().bottom;
    check(end<box.bottom,"the start page is cut off");
    for(const sky of [0,59]){ $("scroll").style.setProperty("--sky",sky+"px"); const r=$("empty").getBoundingClientRect(), above=r.top+sky, below=innerHeight-r.bottom;
      check(Math.abs(above/below-.8)<.02,"the start page is out of place "+[sky,above,below]); }
    // The app from the Home Screen finds the height of the status bar on a touch screen, whichever way it is held.
    const put=(on,name,value)=>Object.defineProperty(on,name,{value,configurable:true}), upright=innerHeight>innerWidth, sky=()=>$("scroll").style.getPropertyValue("--sky");
    put(navigator,"standalone",true); put(screen,"height",upright ? innerHeight+59 : innerWidth); put(screen,"width",upright ? innerWidth : innerHeight+59);
    measureSky(); check(sky()===(handsOn ? "59px" : "0px"),"height of the status bar "+sky());
    delete navigator.standalone; delete screen.height; delete screen.width; measureSky(); check(sky()==="0px","a browser tab has no status bar of its own "+sky());
    $("recents").append(mark); const words=document.createRange(); words.selectNodeContents(tile);
    check(words.getBoundingClientRect().width<=tile.offsetWidth-4,"a label wider than its tile"); mark.remove();
    room=kept; drawEmpty(); $("log").hidden=false; }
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
openThread(ids[0]);
await wait(ids[0]);
const heading=document.querySelector(".heading");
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
{ // The name in the sidebar leads to the start page. Words not sent yet wait in their chat.
  const home=$("home"), heard=events, type=text=>{ input.value=text; input.dispatchEvent(new Event("input")); }; type("Half a thought"); if(narrow.matches){ showSide(true); await Promise.all($("side").getAnimations().map(x=>x.finished)); }
  const r=home.getBoundingClientRect(); check(r.height>=44 && home.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)) && r.right<=$("side").getBoundingClientRect().right,"the name cannot be tapped");
  home.click(); await tick(); if(narrow.matches) await until(()=>!drawerOpen(),"the sidebar stayed open"); await Promise.all($("side").getAnimations().map(x=>x.finished));
  check(!room && !location.hash && heard.readyState===2 && !$("empty").hidden && $("empty").querySelector("h3")?.textContent==="Choose a chat, or start a new one" && !$("log").childElementCount && $("composer").hidden && $("plans").hidden &&
    !$("title").textContent && document.title==="Roundtable" && !document.querySelector('.side-list [aria-current="true"]'),"not the start page "+[$("empty").textContent,$("title").textContent,document.title,location.hash]);
  home.click(); await refresh(); check(!room && !$("empty").hidden,"a second tap changed the start page");
  openThread(ids[0]); await wait(ids[0]); check(input.value==="Half a thought" && location.hash==="#"+ids[0],"the words did not wait"); type("");
}
{ // One plan waits. Its number stays on the screen and off the icon of the next button.
  const badge=$("plan-count").getBoundingClientRect(), sign=$("plans").querySelector("svg").getBoundingClientRect();
  check($("title").textContent===room.title && $("plans").offsetWidth===knob && getComputedStyle($("plans")).color===getComputedStyle($("plan-count")).backgroundColor && $("plan-count").textContent==="1" && badge.right<=innerWidth-1 && badge.left>sign.left+sign.width/2 && badge.top>=0 && !$("chat-hide").offsetWidth,
    "expected the chat name and the plans "+[$("plan-count").textContent,badge.left,badge.right,innerWidth]);
}
$("title").click();
check($("chat-menu").offsetHeight>60 && $("chat-leave").hidden && [...$("chat-menu").children].filter(n=>!n.hidden).every(n=>{ const b=n.getBoundingClientRect(); return n.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2)); }),"chat menu");
$("chat-rename").click();
check($("chat-menu").hidden,"chat menu stayed open");
check(document.activeElement===$("rename") && $("rename").value===room.title,"title editing");
$("rename").dispatchEvent(new KeyboardEvent("keydown",{key:"Escape"}));
check($("rename").hidden && $("title").offsetWidth,"restore chat title");
check(!$("log").querySelector(".msg.me .face, .msg.me .meta"),"a portrait or a name at the user's own words");
check($("profile").querySelector(".face").textContent || $("profile").querySelector(".face img"),"initial missing");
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
  const icon=$("profile").querySelector(".face img");
  await icon.decode();
  check(icon.naturalWidth===160 && icon.naturalHeight===160 && NAMES.user==="Alex","photo not persisted");
  $("profile").click();
  $("photo-remove").click();
  $("nickname").value=originalName;
  await saveProfile();
  check(!userIcon && $("profile").querySelector(".face").textContent===initial(originalName),"photo removal");
}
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
openThread(ids[0]);
openThread(ids[1]);
openThread(ids[0]);
await wait(ids[0]);
check($("text").value==="draft for alpha","alpha draft lost");
const sendingA=submit();
openThread(ids[1]);
await wait(ids[1]);
await sendingA;
check($("text").value==="draft for beta" && !$("send").disabled,"late response");
await submit();
input.value="/";
drawCommands();
const listed=()=>$("command-list").hidden ? "" : [...$("command-list").querySelectorAll("code")].map(n=>n.textContent).join();
check(listed()==="/plan,/debate,/revise","command menu "+listed());
$("pick-0").click();
check(currentMode==="plan","plan command");
activateCommand("chat");
{ // During an answer there is nothing to start, and a begun command is not sent as a message.
  const count=room.messages.length, was=room.busy;
  room.busy="Working"; input.value="/"; drawCommands(); drawButtons(); check(!listed(),"commands offered during an answer");
  await submit(); await tick(); check(input.value==="/" && room.messages.length===count && $("send-error").textContent.startsWith("Wait"),"a slash went out as a message");
  room.busy=was; input.value=""; $("send-error").textContent=""; drawComposer(); grow();
}
{ // A blank chat shows what the first answer will use, and a tap changes it.
  const kept=room.messages; room.messages=[]; $("log").hidden=true; drawEmpty();
  const seats=()=>[...$("empty").querySelectorAll(".seats button:not(.swap)")], panel=$("model-panel");
  check(seats().length===2 && seats().every(b=>b.offsetHeight>=40 && b.querySelector(".face svg").getBoundingClientRect().width===20) && seats()[1].textContent==="Astra 6.3 · xhigh" &&
    Math.abs(seats()[0].getBoundingClientRect().left-seats()[1].getBoundingClientRect().left)<1 && $("scroll").scrollWidth<=$("scroll").clientWidth+1,"model lines on a blank page "+seats().map(b=>b.textContent));
  const ring=$("empty").getBoundingClientRect(), pair=$("empty").querySelector(".seats").getBoundingClientRect();
  check(Math.abs(ring.left+ring.right-pair.left-pair.right)<2,"model lines are not centred");
  { const room=$("scroll").getBoundingClientRect(), low=$("composer").hidden ? innerHeight : room.bottom, least=parseFloat(getComputedStyle($("scroll"),"::before").minHeight);
    check($("scroll").scrollHeight>$("scroll").clientHeight || Math.abs(ring.top/(low-ring.bottom)-.8)<.02 || Math.abs(ring.top-least)<2,"an empty chat is not in the middle "+[ring.top,low-ring.bottom,least]); }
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
input.value="";
grow();
const modelOptions=$("model-fields").querySelector("fieldset.gpt select").options;
check(modelOptions[0].text==="Default (Astra 6.3)" && modelOptions[1].text==="Astra 6.3" &&
      modelOptions[2].text==="Sol 6.2" && modelOptions[2].value==="gpt-6.2-sol","GPT model labels or IDs");
check(speakerName({who:"gpt",model:"gpt-6.2-sol",effort:"high"})==="Sol 6.2 · high" &&
      speakerName({who:"gpt",model:"gpt-6-luna"})==="Luna 6" &&
      modelLabel("gpt","GPT-6.1 Terra")==="Terra 6.1" &&
      modelLabel("gpt","GPT-6.3")==="GPT-6.3","GPT family and version format");
const message=m=>receive({type:"message",message:m});
room.candidate={message:"draft",state:"reviewed"};
message(plan);
const draft=$("message-draft"), steps=draft.querySelector(".steps");
check(byline(draft)==="Astra 6.3 · medium" && steps.querySelectorAll("li").length===1 && !steps.offsetHeight && draft.querySelector(".foot .copy") && draft.querySelector(".foot .chat-time"),"draft byline and closing row");
const y=$("composer").getBoundingClientRect().bottom;
check(draft.querySelector(".card.plan-card.decision:not(.optional)") && draft.querySelector(".plan-text").hidden &&
      draft.querySelector(".excerpt").textContent==="Long" && draft.querySelector(".card-what small").textContent===NAMES[PARTNER]+" agrees","initial plan disclosure "+draft.querySelector("header").textContent);
fromMenu(draft,"View plan");
steps.open=true;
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
  draft.querySelector(".card > header").click(); check(!draft.querySelector(".plan-text").hidden,"the title does not open the plan");
  draft.querySelector(".card > header").click(); check(draft.querySelector(".plan-text").hidden,"the title does not close the plan");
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
const shownButtons=()=>[...$("composer").querySelectorAll(".buttons > button")].filter(b=>b.offsetWidth); // Names of models are checked further below.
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
typeChat("One more point");
chatButton($("send"),"Interject");
typeChat("");
chatButton($("stop"),"Stop");
const agent={text:"",steps:[],stage:"answer",started:Date.now()/1000,model:"g-test",effort:"xhigh"};
receive({type:"live",all:{gpt:agent,[PARTNER]:{...agent,text:wideText,steps:["Reading"]}}});
const stream=liveNodes[PARTNER];
check(aligned(stream.body.getBoundingClientRect().right,$("log").getBoundingClientRect().right) &&
      aligned(stream.body.getBoundingClientRect().left,$("log").getBoundingClientRect().left),"stream misaligned");
{ // The time and the current step stand below a running answer.
  const foot=stream.now.parentElement, time=stream.time.getBoundingClientRect(), step=stream.now.getBoundingClientRect();
  const logo=foot.closest(".msg").querySelector(":scope > .face").getBoundingClientRect();
  check(time.left>logo.right && time.left-logo.right<12 && Math.abs(logo.top+logo.height/2-time.top-time.height/2)<2 && time.width && time.right<step.left && aligned(time.top,step.top) &&
    time.top>=stream.body.getBoundingClientRect().bottom-6 && !foot.querySelector(".face,button"),"closing row of a running answer");
}
check(getComputedStyle(stream.now.closest(".msg").querySelector(":scope > .face")).animationName==="working"===!reduced,"the logo below should breathe while an answer runs");
check(byline($("log").querySelector('[data-live="gpt"]'))==="Astra 6.3 · xhigh","stream byline");
const running=()=>$("log").querySelector('[data-live="'+PARTNER+'"]'), told=()=>running().querySelector(".steps");
running().querySelector(".face").click(); // The logo opens the steps so far, and later ones join them.
receive({type:"live",agent:PARTNER,step:"Searching"});
await until(()=>told().offsetHeight && [...told().querySelectorAll("li")].map(n=>n.textContent).join()==="Reading,Searching","steps of a running answer "+told().textContent);
receive({type:"live",agent:PARTNER,model:"new-model"});
check(byline($("log").querySelector('[data-live="'+PARTNER+'"]'))==="new-model · xhigh" && told().open && told().querySelectorAll("li").length===2,"reported model change");
receive({type:"live",agent:"gpt",delta:"Streaming"});
await until(()=>liveNodes.gpt.body.textContent==="Streaming","delta");
for (const stage of ["independent","critique","summary"]) {
  receive({type:"live",all:{gpt:{...agent,stage,text:'Analysis\n```roundtable-decision\n{"question":"Unfinished'}}});
  check(liveNodes.gpt.body.textContent==="Analysis","live choice leaked during "+stage);
}
liveNodes.gpt.list.closest(".msg").querySelector(".face").click();
message({...plan,id:"new",stage:"answer",text:"Final"});
receive({type:"live",all:{}});
check($("message-new").querySelector(".steps").open && !$("log").querySelector("[data-live]"),"the steps closed when the answer was done");
receive({type:"busy",busy:null});
check(draft===$("message-draft") && steps.open && !draft.querySelector(".approve").disabled,"history changed");
check(aligned($("composer").getBoundingClientRect().bottom,y),"composer shifted "+
  [innerWidth,innerHeight,y,$("composer").getBoundingClientRect().bottom]);
receive({type:"plan",plan:{id:"p",message:"draft",title:"Test",path:"plans/test.md"}});
message({id:"approved",who:"user",plan:"p",ts:1700000001});
check(!$("message-draft").querySelector(".approve") && $("plan-p").querySelector(".card.approved-card"),"approval");
check([...$("plan-p").querySelectorAll(".decide > button")].map(b=>b.textContent).join()==="Copy instructions,View plan" && $("plan-p").querySelector("header").textContent.includes("Approved"),"plan controls");
{ // Its main button hands it over. Without a saved file it says so.
  const real=api, sent=[]; api=async(path,body)=>{ sent.push([path,body]); return {brief:"Follow the plan",notice:""}; };
  const texts=[], write=copyChecked; copyChecked=async(value,done)=>{ texts.push(await value); done(); };
  click($("plan-p"),"Copy instructions"); await until(()=>texts.length,"no instructions"); check(texts[0]==="Follow the plan" && sent[0][0].endsWith("/handoff") && sent[0][1].plan==="p" && $("plan-p").querySelector(".primary").textContent==="Copied","hand-off from the card");
  copyChecked=write; api=async()=>({brief:"",notice:"The saved file is missing"}); click($("plan-p"),"View plan"); $("plan-p").querySelector(".more-button").click(); check(!$("plan-p").querySelector(".popup").hidden,"no further actions"); document.body.click(); api=real; if(modal.open) journal.close(); }
message({id:"q",text:"",status:"ok",stage:"answer",who:PARTNER,ts:1700000000,
  question:{question:"Which option?",options:["A","B"],recommended:0}});
const q=$("message-q");
check(q.querySelector(".card.feedback-card") && !q.querySelector("input:checked") &&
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
q.querySelector("textarea").value="own";
q.querySelector("textarea").dispatchEvent(new Event("input"));
check(q.querySelector("textarea").parentNode.contains(q.querySelector(".primary")) &&
  q.querySelector(".primary").textContent==="Answer","own answer has no button");
q.querySelectorAll("input")[1].click();
q.querySelector("textarea").value="details";
q.querySelector("textarea").dispatchEvent(new Event("input"));
drawLog();
check($("message-q").querySelector("input:checked") && $("message-q").querySelector("textarea").value==="details","lost selection");
click($("message-q"),"Confirm");
message({who:"user",id:"answer",text:"B",ts:1700000001,decision:true,reply_to:"q",selection:1});
check($("message-q").querySelector(".record:not([open])") && $("message-q").textContent.includes("Answered: B") && !$("message-answer"),"duplicate decision");
$("message-q").querySelector("summary").click();
drawLog();
check($("message-long").querySelector(".steps").open,"steps after reconnect");
check($("message-q").querySelector(".record.feedback-card[open]") &&
      document.querySelectorAll("#plan-p").length===1,"restored records");
$("message-q").querySelector("summary").click();
check(!$("message-q").querySelector(".record").open,"record cannot collapse");
const legacy={...plan,id:"old",stage:"answer",text:"Old approved plan"};
message(legacy);
const oldTitle="VeryLongPlanTitle".repeat(12);
receive({type:"plan",plan:{id:"old-plan",message:legacy.id,title:oldTitle,path:"plans/old.md"}});
message({id:"old-approval",who:"user",plan:"old-plan",ts:1700000002});
drawLog();
check($("plan-old-plan")?.querySelector(".card,.settled").textContent.includes("Approved"),"legacy approval lost");
check(!document.querySelector(".folded") && document.documentElement.scrollHeight<=innerHeight+1,"fold and scroll");
stick=true;
message({...plan,id:"summary",stage:"summary",text:"## Consensus\n"+"Keep the figure. ".repeat(900)+"\n\n## Disagreements\nNone.\n\n## Open questions\n- Scale bar\n\n## Next steps\nCheck the original."});
{ const name=$("message-summary").querySelector(".card-what strong"), words=name.textContent; name.textContent="A long question. ".repeat(40);
  check(name.offsetHeight<=2*parseFloat(getComputedStyle(name).lineHeight)+1,"a pasted question fills the card"); name.textContent=words; }
const sections=$("message-summary").querySelectorAll(".summary-section");
check(sections.length===4 && sections[2].querySelector("li").textContent==="Scale bar" &&
      $("message-summary").querySelector(".summary-card.optional"),"structured summary lost content");
if($("message-summary").querySelector(".bubble").offsetHeight>innerHeight){ // It shows in full and can be closed.
check(!$("message-summary").querySelector(".folded"),"summary closed by itself");
click($("message-summary"),"Show less");
const folded=$("message-summary").querySelector(".folded .summary-rows");
// Stacked headings occupy a separate row. Only the body is clamped.
const preview=sections[0].querySelector(".section-copy");
check(folded && preview.offsetHeight<55 && preview.scrollHeight>preview.clientHeight && sections[3].getBoundingClientRect().bottom<=folded.getBoundingClientRect().bottom+1,"fold hid disagreements or next steps");
foldLong($("message-summary"));
check($("message-summary").querySelectorAll(".bubble > .fold").length===1,"duplicate summary controls on resize");
click($("message-summary"),"Show full consensus");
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
{ // The card has the whole title. Once the talk goes on, one line with an arrow is left.
  const card=$("plan-old-plan").querySelector(".card.approved-card"), name=card.querySelector("strong");
  check(name.textContent===oldTitle && name.scrollHeight<=name.clientHeight+1 && name.clientHeight>46 && card.scrollWidth<=card.clientWidth+1,"title of an approved plan clipped "+[name.clientHeight,name.scrollHeight,card.scrollWidth,card.clientWidth]);
  message({id:"goes-on",who:"user",text:"Go on",ts:1700000003});
  const row=$("plan-old-plan").querySelector("button.settled"), caption=row.querySelector("strong"), arrow=row.lastElementChild.getBoundingClientRect();
  check(!$("plan-old-plan").querySelector(".card") && row.offsetHeight>=44 && arrow.width && arrow.right<=row.getBoundingClientRect().right &&
      caption.clientHeight<=2*parseFloat(getComputedStyle(caption).lineHeight)+1 && row.textContent.includes("Approved"),"long title displaced the arrow");
}
// One set of icons in two sizes, and room for a finger around the small controls.
check([...document.querySelectorAll(".icon use")].every(n=>document.querySelector(n.getAttribute("href"))?.matches("symbol")),"icon without a drawing");
check([...document.querySelectorAll(".icon")].filter(n=>n.getClientRects().length).every(n=>
  (tablet ? [21,28] : [18,24]).includes(n.getBoundingClientRect().width)),"icon squeezed or enlarged");
if(narrow.matches){
  check(getComputedStyle($("message-en").querySelector(".body p")).fontSize===(tablet ? "17px" : "16px"),"chat text smaller than the manuscript");
  check(reach($("title"))>=43,"chat title too small to tap: "+reach($("title")));
  const reply=[...$("log").querySelectorAll(".msg .reply")].find(n=>n.checkVisibility());
  reply.scrollIntoView({block:"center"});
  check(reach(reply)>=43,"reply arrow too small to tap: "+reach(reply));
  $("text").focus();
  check(getComputedStyle(document.querySelector(".entry")).boxShadow==="none","focus ring on a phone");
  $("text").blur();
}
message({...plan,id:"chat",stage:"answer",text:"## Consensus\nStill discussing."});
message({id:"notice",who:"system",text:"Stopped"});
check($("message-chat").matches(".msg") && $("message-notice").matches(".note"),"ordinary messages became cards");
message({id:"long-report",who:"user",report_for:"p",text:plan.text,ts:1700000003,imported:true});
const report=$("message-long-report");
check(report.querySelector(".card.report-card:not(.decision)") && !report.querySelector(".folded") && report.querySelector(".body").childElementCount===91,"long report not in full");
click(report,"Show less");
check(report.querySelector(".folded"),"report did not close");
click(report,"Show full report");
check(!report.querySelector(".folded"),"report did not open again");
click(report,"Show less");
// Measure the conversation column, independent of sidebars and scrollbar widths.
const column=$("log").getBoundingClientRect();
for(const who of ["user","gpt",PARTNER]){
  const mine=who==="user";
  const row=messageNode({id:"edges-"+who,who,text:wideText,ts:plan.ts,stage:"answer",status:"ok",...!mine && {steps:["Read a.py","Run b"]}});
  $("log").append(row);
  const avatar=row.querySelector(".face")?.getBoundingClientRect();
  const bubble=row.querySelector(".bubble"), full=bubble.getBoundingClientRect(), foot=row.querySelector(".foot");
  // Below an answer stand copy, reply and the time. The user's own words have none of them.
  if(mine) check(!foot.offsetHeight && !row.querySelector(".reply,.copy,.chat-time"),"buttons at the user's own words");
  else{
    const parts=[...foot.children], at=parts.map(n=>n.getBoundingClientRect()), glyph=parts[0].querySelector("svg").getBoundingClientRect();
    check(parts.map(n=>n.className).join()==="copy,reply,chat-time" && at.every((b,i)=>b.width && b.top>=full.bottom-6 && aligned(b.top,at[0].top) && (!i || b.left>=at[i-1].right-0.1)) &&
      glyph.left-avatar.right>8 && glyph.left-avatar.right<20 && !row.querySelector(".meta .reply,.meta .chat-time") && foot.scrollWidth<=foot.clientWidth+1,"closing row "+who+" "+JSON.stringify(at));
  }
  // The user keeps a bubble. The closing row of an answer starts with the logo, and a tap on it opens the model and the steps below.
  if(mine) {
    check(!avatar && !row.querySelector(".meta") && aligned(full.right,column.right) && full.width<=column.width*.86+1 && full.width>column.width*.8 &&
      getComputedStyle(bubble).paddingInlineStart===(narrow.matches ? "15px" : handsOn ? "20px" : "16px"),"the user's bubble");
    bubble.querySelector(".body").textContent="Hi"; const short=bubble.getBoundingClientRect();
    check(short.width<full.width/2 && aligned(short.right,full.right),"short message of the user");
  }
  else{
    check(aligned(full.left,column.left) && aligned(full.right,column.right) && getComputedStyle(bubble).padding==="0px" &&
      getComputedStyle(bubble).backgroundColor==="rgba(0, 0, 0, 0)","answer width "+who);
    const copy=foot.querySelector(".copy").getBoundingClientRect(), more=row.querySelector(".steps"), logo=row.querySelector(".face");
    check(aligned(avatar.left,column.left) && avatar.width===logoSize && Math.abs(avatar.top+avatar.height/2-copy.top-copy.height/2)<2 && avatar.top>=full.bottom-6 && !row.querySelector(".meta").offsetHeight &&
      aligned(row.getBoundingClientRect().top,full.top) && ["::before","::after"].every(end=>getComputedStyle(row,end).content==="none"),"the logo does not open the closing row "+who);
    row.scrollIntoView({block:"center"});
    const at=row.querySelector(".face svg").getBoundingClientRect(), press=(x,y)=>document.elementFromPoint(at.left+at.width/2+x,at.top+at.height/2+y)?.closest(".face,.copy");
    check([[0,0],[0,-18],[0,18],[12,0]].every(p=>press(...p)?.matches(".face")) && press(at.width/2+17,0).matches(".copy"),"the logo is hard to tap "+who);
    const high=row.offsetHeight, kept=foot.getBoundingClientRect().height;
    check(!more.offsetHeight && logo.getAttribute("aria-expanded")==="false","details open from the start "+who);
    logo.click(); await tick(); const open=more.getBoundingClientRect();
    check(open.height && more.textContent===NAMES[who]+"Read a.pyRun b" && aligned(open.left,column.left) && open.right<=column.right+1 && open.top>=foot.getBoundingClientRect().bottom-5 && open.top<=foot.getBoundingClientRect().bottom+8 &&
      foot.querySelector(".chat-time").offsetWidth && foot.getBoundingClientRect().height===kept && open.bottom<=$("scroll").getBoundingClientRect().bottom+1 && logo.getAttribute("aria-expanded")==="true" && $("model-panel").hidden,
      "the logo does not open the model and the steps "+who+" "+more.textContent+JSON.stringify([open,foot.getBoundingClientRect(),column]));
    logo.click(); await tick(); check(!more.offsetHeight && row.offsetHeight===high && logo.getAttribute("aria-expanded")==="false","the details do not go away again");
  }
  if(!handsOn && !narrow.matches) check(getComputedStyle(document.querySelector(".msg .body")).fontSize==="14px","chat text on a computer");
  row.remove();
}
if(handsOn){ // While writing, the keyboard covers the bar at the foot of the screen, and the message box comes down to it.
  const gap=()=>innerHeight-input.closest(".entry").getBoundingClientRect().bottom, calm=()=>until(()=>!document.getAnimations().some(a=>a.transitionProperty==="margin-bottom") && !input.closest(".entry").matches(".moving"),"the message box keeps moving");
  input.blur(); await calm(); const rest=gap(); input.focus(); await calm(); check(rest>=8 && aligned(gap(),tablet ? 8 : 4),"the gap above the keyboard "+[rest,gap()]); input.blur(); await calm(); check(aligned(gap(),rest),"the message box stays low "+[rest,gap()]);
}
{ // The words in a table stay whole. A wide one scrolls on its own.
  const cell="Fit the median error of the clinical group again, then compare it with the healthy volunteers. ", card=turnCard({id:"table",who:"gpt",status:"ok",stage:"answer",ts:1700000000,text:"| Abstract | Introduction | Recommendation |\n|---|---|---|\n| Part III | "+cell.repeat(3)+" | "+cell.repeat(3)+" |"});
  $("log").append(card); const lines=n=>{ const r=document.createRange(); r.selectNodeContents(n); return new Set([...r.getClientRects()].map(b=>Math.round(b.top))).size; };
  check([...card.querySelectorAll("th")].every(n=>lines(n)===1) && card.querySelector(".table").getBoundingClientRect().right<=column.right+1 && $("scroll").scrollWidth<=$("scroll").clientWidth,"words broken in a table "+[...card.querySelectorAll("th")].map(lines)); card.remove();
}
{ // The mode and its choices are capsules above the message box, like a reply: one tap each, and the keyboard stays.
  $("toast").hidden=true; const mode=document.querySelector(".mode"), r=n=>n.getBoundingClientRect(), entry=input.closest(".entry"), kept=asked, chips=()=>[...$("options").children].filter(n=>n.offsetWidth);
  ask(PARTNER);
  for(const [name,first,next,count] of [["plan",PARTNER,"gpt",2],["debate","2","3",3]]){
    activateCommand(name); await tick();
    const buttons=[...optionBox(name).children], [a,b]=chips(), press=new MouseEvent("mousedown",{bubbles:true,cancelable:true});
    check(mode.textContent==="/"+name && chips().length===2 && buttons.length===count && option(name)===first,"the choices of /"+name+" "+$("options").textContent);
    check([a,b].every(n=>n.offsetHeight===36 && r(n).right<=r(entry).right+1 && n.scrollWidth<=n.clientWidth+1 && getComputedStyle(n).backgroundColor===getComputedStyle(a).backgroundColor) && Math.abs(r(a).left-r(entry).left)<=1 && r(b).bottom+4<=r(entry).top && r(a).top===r(b).top,"the capsules of /"+name+" "+JSON.stringify([r(a),r(b),r(entry)]));
    const hit=(n,y)=>document.elementFromPoint(r(n).left+r(n).width/2,y)?.closest("button")===n; check(buttons.every(n=>n.offsetWidth>=36 && hit(n,r(n).top-9) && hit(n,r(n).bottom+1)),"small targets in /"+name+" "+JSON.stringify(buttons.map(n=>[r(n).top,r(n).bottom,...[-9,31].map(d=>{ const at=document.elementFromPoint(r(n).left+r(n).width/2,r(n).top+d); return at?.id || at?.className || at?.tagName; })])));
    const pick=buttons.find(n=>n.dataset.value===next); pick.dispatchEvent(press); pick.click(); check(press.defaultPrevented && option(name)===next && buttons.filter(n=>n.ariaChecked==="true").length===1 && document.activeElement===input,"a tap on a choice of /"+name);
  }
  { const real=api, sent=[]; api=async(path,body)=>{ sent.push(body); throw Error("Stop here"); }; input.value="Which one?"; input.dispatchEvent(new Event("input")); await submit(); check(sent[0]?.rounds===3 && sent[0].mode==="debate","the rounds were not sent "+JSON.stringify(sent));
    activateCommand("plan"); setOption("plan","gpt"); await submit(); check(sent[1]?.targets.join()==="gpt" && sent[1].mode==="plan","the author was not sent "+JSON.stringify(sent)); api=real; $("send-error").textContent=""; input.value=""; input.dispatchEvent(new Event("input")); }
  setOption("debate",2); $("clear-mode").click(); check(currentMode==="ask" && !chips().length,"the mode does not go"); ask(kept); input.blur(); await tick();
}
{ // A whole debate stands in one frame, half in the colour of each side. Its rounds pair both speakers, whichever finishes first.
  const said=(id,who,stage,group,label)=>({id,who,stage,group,label,status:"ok",ts:plan.ts,text:stage==="summary" ? "### Consensus\nUse vectors.\n\n### Next step\nAdd a test." : wideText});
  const own=(id,more)=>({id,who:"user",text:"One more point",ts:plan.ts,...more}), box=n=>n.getBoundingClientRect();
  const wholes=()=>[...$("log").querySelectorAll(":scope > .debate")], whole=()=>wholes().at(-1), had=wholes().length, before=[...room.messages];
  const ids=()=>[...whole().querySelectorAll(".msg, .note")].map(n=>n.id.replace("message-","") || "live-"+n.dataset.live).join(), wide=column.width>=600;
  room.busy="Debate"; message(own("r0")); message(said("r1","gpt","independent","g1"));
  check(wholes().length===had+1 && ids()==="r1","a debate has no frame from its first view on "+ids());
  for(const m of [said("r2",PARTNER,"independent","g1"),said("r3",PARTNER,"critique","g2","Critique, round 1"),said("r4","gpt","critique","g2","Critique, round 1"),said("r5","gpt","critique","g3","Critique, round 2")]) message(m);
  const checkRounds=()=>{
    const rounds=[...whole().querySelectorAll(":scope > .round")], frame=box(whole()), sides=[...whole().querySelectorAll(":scope > .side-line")], [left,right]=sides.map(box);
    check(rounds.map(n=>n.firstChild.textContent).join("|")==="Independent views|Critique|Critique, round 2" && $("log").querySelectorAll(":scope > .round").length===0,"round titles "+rounds.map(n=>n.firstChild.textContent).join("|"));
    check(whole().previousElementSibling.id==="message-r0" && aligned(frame.left,column.left-8) && aligned(frame.right,column.right+8) && aligned(left.left,frame.left) && aligned(right.right,frame.right) &&
      aligned(left.right,right.left) && aligned(left.bottom,frame.bottom) && getComputedStyle(sides[0]).borderLeftColor!==getComputedStyle(sides[1]).borderRightColor && $("scroll").scrollWidth<=$("scroll").clientWidth,"the frame around a debate "+JSON.stringify([frame,left,right]));
    const title=whole().querySelector(".debate-title"), logos=[...title.querySelectorAll(".face")], at=box(title);
    check(title.textContent==="Debate" && logos.map(n=>n.className).join()==="face "+PARTNER+",face gpt" && logos.every((n,i)=>getComputedStyle(n).color===getComputedStyle(sides[i])[i ? "borderRightColor" : "borderLeftColor"] && box(n).width===20) &&
      Math.abs(at.left+at.right-frame.left-frame.right)<1 && Math.abs(at.top+at.height/2-left.top-.75)<1,"the head of a debate "+JSON.stringify([title.textContent,at,left]));
    check(![...whole().querySelectorAll(".round .meta")].some(n=>n.offsetWidth),"round repeated in the byline");
    for(const round of rounds.slice(0,2)){
      const [a,b]=[PARTNER,"gpt"].map(who=>{ const node=round.querySelector(":scope > .msg."+who); return {face:box(node.querySelector(".face")),bubble:box(node.querySelector(".bubble"))}; });
      check([a,b].every(n=>aligned(n.face.left,n.bubble.left) && n.face.top>=n.bubble.bottom-6 && n.bubble.left>frame.left+10 && n.bubble.right<frame.right-10) && aligned(a.bubble.width,b.bubble.width) &&
        (wide ? aligned(a.bubble.top,b.bubble.top) && a.bubble.right<b.bubble.left : aligned(a.bubble.left,b.bubble.left) && (a.bubble.top>=b.face.bottom || b.bubble.top>=a.face.bottom)),"the two views of a round "+JSON.stringify([a,b]));
    }
  };
  checkRounds(); drawLog(); checkRounds(); refreshDecision("r1"); refreshDecision("r2"); checkRounds();
  { const card=turnCard({...said("ok","gpt","critique","g9"),text:"It holds.\n[No substantive objection]"}); check(card.querySelector(".agreed").textContent==="No substantive objection" && !card.querySelector(".bubble").textContent.includes("["),"the mark for the server is on the screen "+card.textContent); }
  receive({type:"live",all:{[PARTNER]:{...agent,group:"g3",stage:"critique",label:"Critique, round 2"}}});
  const last=[...$("log").querySelectorAll(".round")].at(-1);
  check(last.querySelectorAll(".msg").length===2 && last.querySelector("[data-live]") && wholes().length===had+1,"late speaker outside its round");
  message(own("r6",{aside:true})); check(whole().lastElementChild.id==="message-r6","interjection order");
  message(said("r7",PARTNER,"critique","g3","Critique, round 2"));
  check(!last.querySelector("[data-live]") && last.querySelectorAll(".msg").length===2,"finished reply overlaps its live card");
  receive({type:"live",all:{[PARTNER]:{...agent,stage:"summary",text:"Both agree"}}});
  const heads=()=>[...whole().querySelectorAll(".round-title")];
  { const name=heads().at(-1); // It has a name until its own heading arrives, and never two.
    const wrote=text=>{ room.live[PARTNER].text=text; fillLive(PARTNER,room.live[PARTNER]); };
    wrote("## Consensus\nBoth"); check(!name.offsetHeight && whole().lastElementChild.querySelector(".bubble h3"),"the running consensus is named twice"); wrote("Both agree"); check(name.offsetHeight>0,"the running consensus lost its name"); }
  check(whole().lastElementChild.dataset.live===PARTNER && heads().at(-1).textContent==="Consensus" && whole().lastElementChild.contains(heads().at(-1)) && box(heads().at(-1)).bottom<=box(whole().lastElementChild.querySelector(".bubble")).top && !whole().lastElementChild.querySelector(".meta"),"the consensus has no name while it is written "+heads().map(n=>n.textContent));
  message(said("r8",PARTNER,"summary")); receive({type:"live",all:{}}); room.busy=null;
  const card=whole().querySelector(".summary-card"), order="r1,r2,r3,r4,r5,r7,r6,r8";
  check(ids()===order && getComputedStyle(card).borderTopWidth==="0px" && aligned(box(card).left,box(whole().querySelector(".round")).left),"the consensus stands in a frame of its own "+ids());
  check(heads().map(n=>n.textContent).join("|")==="Independent views|Critique|Critique, round 2" && heads().every(n=>aligned(box(n).left,box(heads()[0]).left) && getComputedStyle(n).fontSize===getComputedStyle(heads()[0]).fontSize) &&
    card.firstElementChild.matches(".bubble") && card.querySelector(".body").textContent.startsWith("Consensus") && !card.querySelector("header") && aligned(box(card.querySelector(".body")).left,box(card).left),"the names of the rounds and the consensus "+heads().map(n=>[n.textContent,box(n).left]));
  // The chat goes on below the frame. A reload shows the same.
  message(own("r9")); message(said("r10","gpt","answer")); const after=()=>[...$("log").children].slice(-2).map(n=>n.id).join();
  check(after()==="message-r9,message-r10" && ids()===order && box(whole()).bottom<box($("message-r9")).top,"later messages stand in the debate");
  drawLog(); check(after()==="message-r9,message-r10" && ids()===order && wholes().length===had+1,"a reload changed the debate "+ids());
  { // Loading ends between two messages, never within a debate.
    const long=[1,2,3,4,5].map(i=>({...said("m"+i,"gpt","answer"),text:"x".repeat(4000)})), part=takePart([...room.messages,...long]).map(m=>m.id);
    check(part.join()==="r1,r2,r3,r4,r5,r6,r7,r8,r9,r10,m1,m2,m3,m4,m5","a debate was loaded in part "+part);
  }
  const review={gpt:{...agent,group:"g4",stage:"critique",label:"Critique, round 1"}};
  receive({type:"live",all:review}); check($("log").lastElementChild.dataset.live==="gpt" && wholes().length===had+1,"plan review shown as a debate"); receive({type:"live",all:{}});
  // Stopped after the first round: the frame stays and holds the note. Two old answers with nothing after them never had a debate.
  room.messages=[...before,own("r0"),said("r1","gpt","independent","g1"),said("r2",PARTNER,"independent","g1")]; drawLog();
  check(wholes().length===had && !$("message-r1").closest(".round") && $("message-r1").nextElementSibling.id==="message-r2","two old answers shown as a debate");
  room.busy="Debate"; drawLog(); room.busy=null; message({id:"r3",who:"system",text:"Stopped",ts:plan.ts}); check(ids()==="r1,r2,r3","a stopped debate "+ids());
  drawLog(); check(wholes().length===had+1 && ids()==="r1,r2,r3","a stopped debate after a reload");
  room.messages=before; drawLog();
}
for(const item of $("log").querySelectorAll(".card, .record, .settled, .note")){ // Cards stand in the column of the answers.
  const box=item.getBoundingClientRect();
  if(item.offsetWidth) check(aligned(box.left+box.right,column.left+column.right),"off center "+item.className);
  if(item.offsetWidth) check(aligned(box.width,column.width),"wrong width "+item.className+" "+[box.width,column.width]);
}
for(const item of document.querySelectorAll("#title, #text, #send, .threads b, .body, .meta, .card-what strong, .note, .acts button"))
  check(family(item)===textFont,"inconsistent font on "+(item.id||item.className||item.tagName));
for(const item of $("log").querySelectorAll(".card, .record, .settled"))
  check(item.scrollWidth<=item.clientWidth+1 && item.getBoundingClientRect().right<=innerWidth+1,"card overflow "+item.className);
await tick();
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
    jumpToSource("0"); check($("message-0").classList.contains("referenced") && Math.abs($("message-0").getBoundingClientRect().top-logTop()-12)<9 && !undrawn.length,"cannot go back to an early message");
    check([...$("log").children].map(x=>x.id).join()===Array.from({length:n+5},(_,i)=>"message-"+i).join(),"order of the whole chat");
    drawLog(); check($("log").childElementCount===n+5,"a reconnect dropped what was on the page"); stick=true; follow();
  }
}
{ // The message box of a chat rests in one row, opens for writing and folds again. The end of the chat stays above it.
  const type=text=>{ input.value=text; input.dispatchEvent(new Event("input",{bubbles:true})); };
  const high=()=>Math.round(input.closest(".entry").getBoundingClientRect().height), still=()=>until(()=>!input.closest(".entry").matches(".moving") && !input.closest(".entry").getAnimations().length,"the box did not settle");
  const last=()=>$("log").lastElementChild.getBoundingClientRect().bottom<=$("composer").getBoundingClientRect().top+1;
  room.busy=null; type(""); input.blur(); drawComposer(); await still(); checkCompactBox(); const rest=high(), slim=resting(); stick=true; follow();
  check(slim,"the message box does not rest in one row");
  if(!handsOn){ input.focus(); await still(); checkCompactBox(); check(high()===rest,"the cursor alone opened the message box"); type("W"); await still(); checkCompactBox(); check(high()>rest+30 && last(),"the first letter does not open it");
    type(""); await still(); check(high()>rest+30,"it folded under the cursor"); input.blur(); await still(); check(high()===rest,"it stays open without words"); }
  tapBox(); await still(); await tick(); checkCompactBox(); check(high()>rest+30 && last(),"tapping the message box "+[rest,high(),last()]);
  if(!handsOn){ $("who").focus(); await still(); check(high()>rest+30,"it folded while the keys go on to its buttons"); input.focus(); }
  type("Some words"); input.blur(); await still(); check(high()>rest+30,"the box folded over words"); type(""); await still(); check(high()===rest && last(),"the box did not fold "+[rest,high(),last()]);
}
{ // The start page is the logo and one line. The first use leads to the assistants and to a folder: one they know, or a path.
  const was={room,overview,api,newThread}, agents=overview.agents, box=$("empty"), sent=[], opened=[]; room=null; $("log").hidden=true;
  drawEmpty(); check(box.querySelector("h3").textContent==="Choose a chat, or start a new one" && !box.querySelector("button") && box.childElementCount===2,"the start page holds more than logo and line "+box.textContent);
  overview={...overview,projects:[],folders:[{path:"/home/me/paper",name:"paper",place:"~/paper"},{path:"/home/me/a/very/long/way/to/some/project",name:"project",place:"~/a/very/long/way/to/some/project"}]};
  api=async(path,body)=>{ if(body) sent.push([path,body.path]); if(body?.path==="/no") throw new Error("Folder not found"); return body ? {path:body.path} : overview; }; newThread=async path=>{ opened.push(path); };
  const command="claude auth login --claudeai"; overview.agents={...overview.agents,[PARTNER]:{online:false,note:"In the Linux terminal, run: "+command,warn:""},gpt:{online:true,note:"Signed in",warn:""}};
  drawEmpty(); const seats=()=>[...box.querySelectorAll(".seat-row")], wrote=copyChecked; let copied;
  check(seats().length===2 && seats()[1].querySelector("code").textContent===command && seats()[1].textContent.includes("Not signed in.") && seats()[0].textContent===NAMES.gpt+"Connected" && seats().every(n=>n.scrollWidth<=n.clientWidth+1),"the assistants to connect "+seats().map(n=>n.textContent).join(" | "));
  check(box.querySelector("h4").textContent==="1. Connect your assistants" && seats()[1].textContent.includes("Open a new terminal"),"the first step does not say what to do");
  check(projectName({project:"C:\\Projects\\City trees"})==="City trees","Windows project name");
  overview.agents[PARTNER].note="In PowerShell, run: "+command; drawAgents();
  check(seats()[1].querySelector("code").textContent===command && seats()[1].textContent.includes("Open PowerShell"),"Windows sign-in command");
  overview.agents[PARTNER].note="In the Linux terminal, run: "+command; drawAgents();
  { // What a new user needs comes first. One connected assistant can take both seats. Other pairs wait behind a button.
    const more=box.querySelector(".others"), spot=box.querySelector(".pair-spot"), alone=box.querySelector(".alone button"), choose=chooseSeats; let took;
    check(!spot.offsetHeight && more.ariaExpanded==="false" && box.querySelector(".seat-rows").getBoundingClientRect().bottom<=more.getBoundingClientRect().top && more.offsetHeight>=36,"the pairings come before the connection "+[spot.offsetHeight,more.ariaExpanded,more.offsetHeight,box.querySelector(".seat-rows").getBoundingClientRect().bottom,more.getBoundingClientRect().top]);
    if(PARTNER==="claude" || PARTNER==="gemini"){ chooseSeats=pair=>{ took=pair; }; check(alone.textContent==="Continue with "+NAMES.gpt+" only" && alone.offsetHeight>=44,"no way on with one assistant"); alone.click(); chooseSeats=choose; check(took.join()==="gpt-a,gpt-b","the wrong seats "+took); }
    more.click(); check(spot.offsetHeight && more.ariaExpanded==="true","the other assistants did not open"); }
  { // Coming back from the terminal looks again. Without news the page stays as it is.
    const mock=api, before={...overview.agents}, row=seats()[1]; let asked=[], ready=false;
    api=async(path,body)=>path==="/api/agents/check" ? (asked.push(body.agent),{[body.agent]:ready ? {online:true,note:"Signed in",warn:""} : before[body.agent]}) : mock(path,body);
    dispatchEvent(new Event("focus")); await tick(); check(asked.join()===PARTNER && row.isConnected,"no quiet look at the missing assistant "+asked);
    ready=true; dispatchEvent(new Event("focus")); await until(()=>seats()[1].textContent===NAMES[PARTNER]+"Connected","a new assistant was not noticed");
    check(!box.querySelector(".alone button"),"both are connected");
    api=mock; overview.agents={...before}; drawAgents(); }
  const tabs=[...box.querySelectorAll(".pair-tabs button")], tiles=()=>[...box.querySelectorAll(".pair")], pairs=new Set();
  check(tabs.map(t=>t.dataset.kind).join()==="gpt,claude,gemini,grok,qwen,deepseek" && tabs[0].ariaPressed==="true","GPT should lead the provider list");
  for (const tab of tabs) {
    tab.click(); drawAgents();
    check(tab.isConnected && tab.ariaPressed==="true" && tiles().length===6,"refresh dropped a pairing filter");
    for (const tile of tiles()) {
      const key=tile.dataset.pair, available=overview.pairs.some(p=>p.map(kindOf).sort().join("+")===key);
      pairs.add(key);
      check(key.split("+").includes(tab.dataset.kind) && tile.disabled===!available && tile.querySelectorAll("svg").length===2 && tile.scrollWidth<=tile.clientWidth+1,"invalid pairing "+key);
      if (!available) {
        check(tile.querySelector("small")?.textContent && (!/grok|qwen|deepseek/.test(key) || tile.textContent.includes("Not integrated")),"missing availability label "+key);
        tile.click();
      }
    }
  }
  check(!sent.length && pairs.size===21,"browsing changed the active pair");
  box.querySelector(".all-pairs").click();
  const all=[...pages.querySelectorAll(".pair")];
  check(journal.open && all.length===21 && new Set(all.map(b=>b.dataset.pair)).size===21 && all.every(b=>pairs.has(b.dataset.pair)) &&
    all.filter(b=>!b.disabled).length===3 && all[0].textContent.includes("GPT × 2") && pages.scrollWidth<=pages.clientWidth+1,"all pairings");
  journal.close(); tabs[0].click();
  copyChecked=async(value,done)=>{ copied=await value; done(); }; box.querySelector(".command button").click(); await until(()=>copied===command,"the command was not copied"); copyChecked=wrote;
  overview.agents[PARTNER]={online:true,note:"Signed in",warn:""}; drawAgents(); check(seats().every(n=>n.querySelector(".ok") && !n.querySelector("button")),"a connected assistant still asks for something");
  const form=box.querySelector(".connect"), rows=[...form.querySelectorAll(".folder")], field=form.querySelector("input");
  check(rows.length===2 && [...rows,form.querySelector(".row")].every(n=>n.offsetHeight>=(handsOn ? 44 : 34) && n.scrollWidth<=n.clientWidth+1 && n.getBoundingClientRect().right<=form.getBoundingClientRect().right+.5) && form.offsetWidth<=innerWidth-20 && rows[0].textContent==="paper~/paper","the folders to choose from "+form.textContent);
  { const [one,two]=(box.querySelector(".others").click(),[...box.querySelectorAll(".setup")].map(n=>n.getBoundingClientRect())), room=$("scroll"), side=innerWidth>=1050 && innerWidth>innerHeight; // Nothing is cut off where there is room for both steps in a row.
    check(side ? Math.abs(one.top-two.top)<1 && two.left>one.right && room.scrollHeight<=room.clientHeight+1 : two.top>one.bottom && Math.abs(one.left-two.left)<1,"the two steps of the first use "+JSON.stringify([one,two,room.scrollHeight,room.clientHeight])); }
  field.value="/no"; drawEmpty(); check(box.querySelector(".connect")===form && field.value==="/no","a refresh dropped the typed path");
  form.requestSubmit(); await until(()=>form.textContent.includes("Folder not found"),"no word about a wrong path"); check(!opened.length,"a wrong path opened a chat");
  rows[0].click(); await until(()=>opened.length,"the first chat did not open"); check(sent.at(-1).join()==="/api/projects,/home/me/paper" && opened[0]==="/home/me/paper","another folder was connected");
  ({room,overview,api,newThread}=was); overview.agents=agents; drawEmpty(); drawSide(); $("log").hidden=false;
}
{ // Two seats: one agent of each provider, or two independent ones of the same. An empty chat can still change them.
  const was={room,api,asked}, sent=[], agents=overview.seats;
  room={...room,messages:[],busy:"",choices:{}}; $("log").hidden=true; drawEmpty(); drawComposer();
  api=async(path,body)=>{ sent.push([path,body]); return {}; };
  const swap=()=>$("empty").querySelector(".swap"), options=()=>[...$("empty").querySelectorAll(".pairs .pair")];
  check(swap().offsetHeight>=40,"no way to change the assistants"); swap().click();
  check(options().length===6 && options().filter(n=>n.ariaPressed==="true").length===1 && options().every(n=>n.offsetHeight>=44 && n.scrollWidth<=n.clientWidth+1 && n.querySelectorAll(".face svg").length===2) &&
    options()[0].textContent.endsWith("GPT × 2") && $("scroll").scrollWidth<=$("scroll").clientWidth+1,"the choices of two assistants "+options().map(n=>n.textContent));
  options()[0].click(); await until(()=>sent.length && $("empty").querySelector(".seats"),"the choice was not sent");
  check(sent[0][0]==="/api/seats" && sent[0][1].seats.join()==="gpt-a,gpt-b" && sent[0][1].thread===room.id,"the wrong pair was sent "+JSON.stringify(sent[0]));
  receive({type:"seats",seats:["gpt-a","gpt-b"]});
  const lines=[...$("empty").querySelectorAll(".seats .speaker")].map(n=>n.textContent);
  check(lines.join()==="A · Astra 6.3 · xhigh,B · Astra 6.3 · xhigh" && asked==="gpt-a" && $("who").dataset.seat==="gpt-a" && $("who").querySelector(".letter").textContent==="A" && $("text").placeholder==="Message GPT A","two of a kind "+lines+" "+$("text").placeholder);
  check([...optionBox("plan").children].map(n=>n.dataset.value+" "+n.title).join()==="gpt-a GPT A drafts, GPT B critiques,gpt-b GPT B drafts, GPT A critiques","who drafts a plan");
  $("who").click(); const strip=[...$("who-strip").children], colors=strip.map(n=>getComputedStyle(n.querySelector("svg:last-of-type")).color);
  check(strip.map(n=>n.title).join()==="Both,GPT A,GPT B" && colors[1]!==colors[2] && colors[0]===colors[2],"the two are hard to tell apart "+colors); strip[2].click();
  check(asked==="gpt-b" && $("send").dataset.agent==="gpt-b","the second one was not chosen");
  check(!agentRows.find(a=>a.key===PARTNER).row.checkVisibility() || overview.seats.some(who=>kindOf(who)===PARTNER),"a provider without a seat is still listed");
  const cards=["gpt-a","gpt-b"].map(who=>turnCard({id:"twin-"+who,who,model:"g-test",effort:"medium",text:"View",stage:"independent",group:"twins",status:"ok",ts:1700000000}));
  room.messages=["gpt-a","gpt-b"].map(who=>({id:"twin-"+who,who,stage:"independent",group:"twins"})); room.busy="Debate"; findDebates();
  $("log").hidden=false; for(const [i,who] of ["gpt-a","gpt-b"].entries()) placeCard(cards[i],room.messages[i]);
  const whole=$("log").lastElementChild, lines2=[...whole.querySelectorAll(".side-line")].map((n,i)=>getComputedStyle(n)[i ? "borderRightColor" : "borderLeftColor"]);
  check(whole.matches(".debate") && [...whole.querySelectorAll(".debate-title .letter")].map(n=>n.textContent).join()==="A,B" && lines2[0]!==lines2[1],"a debate of two of a kind "+lines2);
  check(!cards[0].matches(".second") && cards[1].matches(".second") && cards[0].parentElement===cards[1].parentElement && cards[1].querySelector(".speaker").textContent.startsWith("B · "),"a round of two of a kind");
  const badge=cards[1].querySelector(".letter"), logo=badge.parentElement.querySelector("svg").getBoundingClientRect(), spot=badge.getBoundingClientRect();
  check(badge.checkVisibility() && Math.abs(spot.right-logo.right)<5 && Math.abs(spot.bottom-logo.bottom)<5,"the letter is away from its logo");
  whole.remove(); ({room,api}=was); overview.seats=agents; sit(room.seats); asked=was.asked; drawRoom(); drawAgents();
}
{ // The message box names the model beside the logo while it has two rows. A tap on the name brings up a card with the models and their efforts.
  const was={api,options:overview.options,asked}, type=text=>{ input.value=text; input.dispatchEvent(new Event("input",{bubbles:true})); }, rect=n=>n.getBoundingClientRect(), sent=[];
  const names=()=>[...$("model-names").children], sheet2=$("model-sheet"), strip=()=>sheet2.open ? sheet2.firstChild : popover(), still=()=>until(()=>!input.closest(".entry").matches(".moving") && !document.getAnimations().some(a=>["unfold","appear","rise"].includes(a.animationName) || a.transitionProperty==="translate"),"the message box keeps moving");
  const low=sheet.matches || matchMedia("(hover: none) and (pointer: coarse)").matches, outside=()=>low ? $("shade").click() : $("title").dispatchEvent(new PointerEvent("pointerdown",{bubbles:true}));
  // On a computer the card stands on the message box, on a touch screen at the foot of the screen.
  const placed=(box,entry)=>low ? aligned(box.bottom,innerHeight) && box.left>=0 && box.right<=innerWidth && box.top>=40 && !popover() : box.left>=entry.left-1 && box.right<=entry.right+1 && box.bottom<entry.top-5 && box.bottom>entry.top-12 && box.top>=rect(document.querySelector(".top")).bottom+6;
  const rows=column=>[...strip().querySelectorAll("[role=radiogroup]")[column].children], on=()=>[0,1].map(i=>rows(i).filter(n=>n.getAttribute("aria-checked")==="true").map(n=>n.textContent).join()).join("|"), all=["low","medium","high","xhigh","max"];
  overview.options={gpt:{model:"gpt-6.3-astra",effort:"xhigh",models:["6.3-Astra","6.2-Sol","6-Luna","6-Sol","5.6-Luna","5.6-Sol"].map(n=>({id:"gpt-"+n.toLowerCase(),name:"GPT-"+n,efforts:n==="6-Luna" ? ["low","medium"] : all}))},
    [PARTNER]:{model:"",effort:"",models:[{id:"f",name:"Big 5 (needs usage credits)",efforts:all},{id:"o",name:"Mid 5",efforts:all}]}};
  api=async(path,body)=>{ sent.push(body); room.choices={...room.choices,[body.agent]:{model:body.model,effort:body.effort}}; receive({type:"choices",choices:room.choices}); return {}; };
  $("toast").hidden=true; // Left over from an earlier check.
  const kept=room.choices; room.busy=null; room.choices={}; $("log").hidden=false; type(""); input.blur(); ask("gpt"); await still();
  check(resting() && !$("model-names").offsetWidth,"a model name in the single row");
  type("Some words"); await still();
  {
    const entry=()=>rect(input.closest(".entry")), frame=()=>rect(low ? sheet2 : strip()), here=()=>rect(names()[0]), mid=r=>r.top+r.height/2;
    check(names().length===1 && names()[0].textContent==="Astra 6.3 · xhigh" && here().height===32 && here().left>rect($("who")).right && here().left-rect($("who")).right<10 && here().right<rect($("send")).left-8 &&
      Math.abs(mid(here())-mid(rect($("who"))))<1 && here().top>=rect(input).bottom,"the model name beside the logo "+JSON.stringify([names().map(n=>n.textContent),here(),rect($("who"))]));
    check([-20,20].every(y=>document.elementFromPoint(here().left+20,mid(here())+y)?.closest("#model-names button")),"the model name is hard to tap");
    names()[0].click(); await still(); let box=frame();
    check(on()==="Astra 6.3|xhigh" && rows(0).map(n=>n.textContent).join()==="Astra 6.3,Sol 6.2,Luna 6,Sol 6,Luna 5.6,Sol 5.6" && rows(1).map(n=>n.textContent).join()===all.join() && names()[0].ariaExpanded!=="false","models and efforts "+on());
    check(placed(box,entry()) && [0,1].every(i=>rows(i).every(n=>n.offsetHeight>=(low ? 44 : i ? 36 : 38) && n.scrollWidth<=n.clientWidth+1)) &&
      [0,1].every(i=>rows(i).every(n=>rect(n).bottom>rect(n.parentElement).bottom || n.contains(document.elementFromPoint(rect(n).left+20,mid(rect(n)))))),"the list is out of place "+JSON.stringify([box,entry(),...[0,1].map(i=>rows(i).map(n=>[n.offsetHeight,n.scrollWidth,n.clientWidth,document.elementFromPoint(rect(n).left+20,mid(rect(n)))?.textContent.slice(0,12)]))]));
    check((low ? rect(strip().firstChild).height>=40 && strip().firstChild.textContent==="GPT" : strip().firstChild===rows(0)[0].parentElement) && mid(rect(rows(1)[0]))>mid(rect(rows(0)[0])) && new Set(rows(1).map(n=>Math.round(rect(n).top))).size===1,"the head of the card or its row of efforts");
    rows(1)[2].click(); check(!strip() && JSON.stringify(sent.at(-1))==='{"agent":"gpt","model":"","effort":"high"}' && names()[0].textContent==="Astra 6.3 · high" && input.value==="Some words","another effort "+JSON.stringify(sent));
    names()[0].click(); rows(0)[2].click(); check(JSON.stringify(sent.at(-1))==='{"agent":"gpt","model":"gpt-6-luna","effort":""}' && names()[0].textContent==="Luna 6","a model that lacks the effort "+JSON.stringify(sent.at(-1)));
    names()[0].click(); check(on()==="Luna 6|Default" && rows(1).length===3,"an effort nobody chose "+on()); rows(0)[0].click(); check(sent.at(-1).model==="" && names()[0].textContent==="Astra 6.3 · xhigh","back to the usual model");
    names()[0].click(); $("who").click(); check(!strip() && $("who-strip"),"two lists at once"); names()[0].click(); check(strip() && !$("who-strip"),"two lists at once, the other way");
    outside(); check(!strip(),"a tap outside leaves the list open"); await until(()=>names().every(n=>n.getAttribute("aria-expanded")==="false"),"the name still says that its card is open");
    { // On a computer the cursor stays where it was. On a touch screen the keyboard leaves and does not come back on its own. The box keeps its two rows and shows the choice.
      const written=()=>document.activeElement===input, tap=n=>n.dispatchEvent(new PointerEvent("pointerdown",{bubbles:true})), name=()=>names()[0].textContent;
      for(const words of ["Some words",""]){
        type(words); tapBox(); await still(); names()[0].click(); await still();
        check(low ? sheet2.contains(document.activeElement) : written(),"the focus with an open card is on "+(document.activeElement.id || document.activeElement.tagName));
        check(!!strip() && (low && !handsOn || !input.closest(".entry").matches(".slim")),"the message box folds under the card");
        rows(1)[1].click(); await still(); check(!strip() && written()===!handsOn && name()==="Astra 6.3 · medium" && !!$("model-names").offsetWidth && input.value===words,"after a choice "+[document.activeElement.id,name(),words]);
        if(handsOn){ names()[0].click(); await still(); rows(1)[3].click(); await still(); check(name()==="Astra 6.3 · xhigh" && !!$("model-names").offsetWidth && !written(),"a second choice without the keyboard "+name());
          names()[0].click(); await still(); outside(); await still(); check(!strip() && !!$("model-names").offsetWidth && !written(),"closed without a choice");
          tap($("title")); await still(); check(resting()===!words && !!$("model-names").offsetWidth===!!words,"the message box does not rest after a tap elsewhere");
          input.focus(); await still(); check(!!$("model-names").offsetWidth,"no name while writing"); input.blur(); await still(); check(!!$("model-names").offsetWidth===!!words,"the message box does not rest after writing"); }
        else { names()[0].click(); type("More words"); check(low || !strip(),"the card covers what is written next"); outside(); }
        input.blur(); room.choices={}; receive({type:"choices",choices:{}});
      }
      type("Some words"); await still(); }
    ask("both"); check(names().map(n=>n.textContent).join()===NAMES[PARTNER]+",Astra 6.3" && rect(names()[1]).right<rect($("send")).left-8 && rect(names()[0]).right<rect(names()[1]).left && names().every(n=>n.firstChild.scrollWidth<=n.firstChild.clientWidth+1),"both names "+names().map(n=>[n.textContent,rect(n).left,rect(n).right,n.firstChild.scrollWidth,n.firstChild.clientWidth]));
    names()[0].click(); await still(); box=frame(); check(on()==="Default|Default" && rows(0)[1].querySelector("small").textContent==="needs usage credits" && placed(box,entry()),"models without a known default "+on());
    names()[1].click(); await still(); box=frame(); check(strip().dataset.seat==="gpt" && placed(box,entry()),"the second list leaves the message box");
    { // With a keyboard there is less room. The list ends below the top and scrolls, the chosen model in view.
      overview.options.gpt.models=Array.from({length:30},(_,i)=>({id:i ? "m"+i : "gpt-6.3-astra",name:"GPT-6."+i+"-Sol",efforts:all}));
      names()[1].click(); if(!strip()) names()[1].click(); await still(); const long=frame(), list=rows(0)[0].parentElement, view=rect(list), first=rect(rows(0)[0]), last=rect(rows(1)[0]);
      check(placed(long,entry()) && first.top>=view.top-1 && first.bottom<=view.bottom+1 && last.top>=view.bottom && last.bottom<=long.bottom && (innerHeight>1500 || list.scrollHeight>list.clientHeight),"a long list leaves the screen "+JSON.stringify([long,view,first,last])); outside(); }
    type(""); input.blur(); await still(); check(!strip() && !!$("model-names").offsetWidth===!resting(),"the list stayed over a single row");
  }
  type(""); api=was.api; overview.options=was.options; room.choices=kept; ask(was.asked); input.blur(); await still();
}
