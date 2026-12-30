// The manuscript beside or behind the chat: type, bars, sections, gestures, the line between the panes, the model button.
openThread(ids[1]); await wait(ids[1]);
input.value="/revise";
await submit();
await until(()=>book.active() && $("book-pages").children.length===2,"continuous book missing");
// First read is a command. It becomes a capsule above the message box, and typed words go along as a wish.
const callFirstRead=async who=>{
  const frame=input.closest(".entry"), typed=input.value, chip=$("first-read"), before=frame.offsetHeight;
  input.value="/r"; input.dispatchEvent(new Event("input"));
  check([...$("command-list").querySelectorAll("code")].map(n=>n.textContent).join()==="/read","first read is not the only command with r");
  $("command-list").lastElementChild.click(); input.value=typed; grow();
  firstReadFits(who);
  check(chip.textContent.trim().replace(/\s+/g," ")==="First read" && (typed || Math.abs(frame.offsetHeight-before)<=1),"first read capsule "+[chip.textContent,before,frame.offsetHeight]);
};
navigator.clipboard.writeText=async text=>copied.push(text);
const paragraphs=[...doc.querySelectorAll(".book-para:not(.source)")];
checkInlineEdits($("book-pages"));
const readerFont=family(paragraphs[0]);
check(readerFont.split(",")[0].includes("Segoe UI") && readerFont.includes("system-ui") &&
  hasCJK(readerFont) && readerFont!==textFont,"manuscript font fallback chain");
const firstPara=paragraphs[0], tiny=paragraphs[3];
{
  const table=doc.querySelector(".book-wide table"), pub=doc.querySelector(".publication");
  check(table?.rows.length===2 && table.rows[0].textContent.includes("Example & test") &&
    table.querySelector("math msub") && table.parentNode.scrollWidth<=table.parentNode.clientWidth+1,"abbreviation table");
  check(!doc.querySelector(".book-source") && !doc.innerText.includes("newcommand"),"definition blocks exposed");
  const caption=doc.querySelector(".book-float figcaption"), text=caption.querySelector(".book-para");
  check(text.textContent==="Results from Table\u00a02.1 and Section\u00a02.3.3." &&
    caption.querySelector(".book-number").dataset.number==="Figure B.1" && !/[\\{}]/.test(caption.textContent),
    "figure caption or number "+caption.outerHTML);
  check(parseFloat(getComputedStyle(text).fontSize)<parseFloat(getComputedStyle(firstPara).fontSize),"caption looks like body text");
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
  const p=paragraphs.find(p=>p.textContent.startsWith(heading)), title=p.querySelector("strong");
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
    $("book-menu").title==="Drafts" && !$("book-menu").textContent.replace(/\d/g,""),"default interface language");
  { const b=$("book-menu").getBoundingClientRect(); check(b.width===knob && b.height===knob && getComputedStyle($("book-menu")).borderRadius==="50%" && b.right<=innerWidth,"the disc of the drafts "+[b.width,b.height,b.right]); }
  check(p.querySelector("msup") && p.querySelectorAll("math").length===2 &&
    p.textContent.includes("μ") && p.textContent.includes("10%"),"inline math or symbols");
  check(doc.querySelector(".book-equation math mfrac") && !doc.querySelector(".book-equation :is(button,pre,summary)") &&
    !doc.querySelector(".book-equation").textContent.includes("label"),"display equation or its source");
  const eq=doc.querySelector(".book-equation:has(.equation-number)"), ink=eq.querySelector("math").getBoundingClientRect(), line=eq.getBoundingClientRect();
  check(eq.querySelector(".equation-number")?.textContent==="(3.4a)" && Math.abs(ink.left+ink.right-line.left-line.right)<3,
    "formula shifted by its number");
  const tensors="$\\mathbf{D}+\\mathbb{C}+\\mathbb{W}+\\mathcal{L}+\\symbfit{\\theta}+\\mathbf{0}$";
  const sample=el("p",{},...notation.parts(tensors)), select=document.createRange();
  check(sample.textContent==="𝐃+ℂ+𝕎+ℒ+𝜽+𝟎","mathematical alphabets "+sample.textContent);
  select.selectNodeContents(sample.querySelector("mi"));
  check(notation.selection(sample,tensors,select)?.text===tensors,"tensor selection lost its TeX");
  const score="$z_k=(E_k-\\bar E)/\\sigma_E$";
  const prose=score+" and $d'=\\lambda d$, $x_k'$, $x''$, $E^2$, $\\overline{AB}$, $\\hat x$.";
  const inline=el("p",{class:"book-para"},...notation.parts(prose));
  $("book-pages").append(inline);
  const formula=inline.firstElementChild, bar=formula.querySelector("mover > mo");
  check(getComputedStyle(formula).verticalAlign==="baseline" && parseFloat(getComputedStyle(bar).paddingBottom)>0,
    "mean accent needs clearance without lowering the inline formula");
  check([...inline.querySelectorAll(".math-prime")].map(s=>s.textContent).join(",")==="′,′,′′" &&
    inline.querySelectorAll(".math-overline").length===1 && inline.querySelectorAll(".math-bar").length===1,
    "primes, numeric powers and different accents must stay distinct");
  select.selectNodeContents(bar);
  check(notation.selection(inline,prose,select)?.text===score,"selecting a bar lost the formula source");
  inline.remove();
  const symbolsLine=el("p",{class:"book-para"},...notation.parts("degrees $\\ell=0$, $2$ and $4$."));
  const tall=notation.inline("$\\frac{x^2}{\\sqrt{1+y_2}}$");
  const wide=notation.inline("$"+"x+".repeat(120)+"y$");
  symbolsLine.append(tall,wide);
  $("book-pages").append(symbolsLine);
  for(const node of symbolsLine.querySelectorAll(".tex-preview"))
    check(node.querySelector("math") && getComputedStyle(node).overflowY==="hidden","vertical formula scrollbar");
  check(tall.clientHeight+1>=tall.querySelector("math").getBoundingClientRect().height,"fraction clipped");
  // Only wide formulas on screen can be panned, and only at rest. Many scrollable ones make Safari stutter.
  const pans=node=>getComputedStyle(node).overflowX==="auto", before=doc.scrollTop;
  const scrolled=by=>new Promise(done=>{ doc.addEventListener("scroll",done,{once:true}); doc.scrollTop+=by; });
  check(!pans(wide),"formula off screen can scroll");
  wide.scrollIntoView({block:"center"});
  await until(()=>pans(wide),"wide math must scroll inside the line");
  wide.scrollLeft=40;
  check(wide.scrollLeft>0 && doc.scrollWidth<=doc.clientWidth+1 && !pans(tall),"wide math widens the page, or a short formula scrolls");
  await scrolled(-20);
  check(!doc.querySelector(".pan"),"formulas stay scrollable while the text moves");
  await until(()=>pans(wide) && wide.scrollLeft===40,"wide math lost its place");
  await scrolled(before-doc.scrollTop);
  await until(()=>!$("book-tools").getAnimations().length,"bars still moving");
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
check(barsInPlace(),"the header must sit above the manuscript");
check(readerFits() && doc.clientHeight>200 && firstPara.textContent.includes("small step"),"book layout or draft leak");
// Check end positions. The movement itself is covered by the scrolling checks below.
for(const node of [$("book-tools"),$("book-strip")]) node.style.transition="none";
if(splitView){ // The first /revise opens the reader next to the chat, with nothing chosen.
  check(beside() && !doc.querySelector(".fixed") && !$("book-context").children.length && $("title").offsetWidth,"reader did not open next to the chat");
  $("chat-hide").click(); await settled();
}
checkReadingControls();
const startScroll=doc.scrollTop;
doc.scrollTop=doc.scrollHeight;
check(paragraphs.at(-1).getBoundingClientRect().bottom<input.closest(".entry").getBoundingClientRect().top,
  "last paragraph cannot scroll clear of floating controls");
doc.scrollTop=startScroll;
matchMedia=q=>q.includes("reduced-motion")?{matches:true}:watch(q);
if(sheet.matches) {
  const open=()=>{ $("book-index").click(); return modal.getBoundingClientRect(); };
  const finger=(node,type,y,x=innerWidth/2)=>node.dispatchEvent(Object.assign(new Event(type,{bubbles:true,cancelable:true}),
    {touches:type==="touchend"?[]:[{clientX:x,clientY:y,identifier:1}],changedTouches:[{clientX:x,clientY:y,identifier:1}]}));
  const pull=async(node,from,by)=>{ finger(node,"touchstart",from); for(const part of [.3,.6,1]) { await new Promise(f=>setTimeout(f,30)); finger(node,"touchmove",from+by*part); }
    const top=modal.getBoundingClientRect().top; await new Promise(f=>setTimeout(f,120)); finger(node,"touchend",from+by); return top; };
  const area=open(), handle=getComputedStyle(modal,"::before");
  check(modal.open && aligned(area.bottom,innerHeight) && area.top>=40 && area.width>=Math.min(innerWidth,600)-1 && handle.width==="36px","not a bottom sheet "+[area.left,area.top,area.right,area.bottom,handle.width]);
  const head=modal.querySelector("header");
  check(aligned(await pull(head,area.top+20,40),area.top+40) && modal.open && aligned(modal.getBoundingClientRect().top,area.top),"a short pull should spring back");
  await pull(head,area.top+20,170); check(!modal.open,"pulling down does not close the sheet");
  open(); pages.style.cssText="max-height:60px"; pages.scrollTop=20;
  if(pages.scrollTop) { await pull(pages.firstElementChild,area.top+80,170); check(modal.open,"scrolling back closed the sheet"); }
  pages.style.cssText=""; pages.scrollTop=0;
  const rest=modal.getBoundingClientRect().top;
  finger(head,"touchstart",area.top+20); await new Promise(f=>setTimeout(f,600)); finger(head,"touchmove",area.top+220);
  check(aligned(modal.getBoundingClientRect().top,rest),"a long press moved the sheet "+[area.top,rest,modal.getBoundingClientRect().top,modal.style.translate,pages.scrollTop]); finger(head,"touchend",area.top+220);
  const words=el("textarea"); words.value="Not sent"; pages.append(words);
  await pull(head,modal.getBoundingClientRect().top+20,300); check(modal.open,"pulling down lost typed text");
  $("journal-close").click();
  const real=Object.getOwnPropertyDescriptor(window,"visualViewport");
  Object.defineProperty(window,"visualViewport",{configurable:true,value:{height:innerHeight-300,offsetTop:0,scale:1}}); clearKeyboard();
  const lifted=open(); check(aligned(lifted.bottom,innerHeight-300) && lifted.top>=40,"the keyboard covers the sheet "+[lifted.top,lifted.bottom]); $("journal-close").click();
  Object.defineProperty(window,"visualViewport",real); clearKeyboard();
  check(aligned(open().bottom,innerHeight),"the sheet stays up after the keyboard"); $("journal-close").click();
  still.disabled=true; const began=open(); check(reduced || began.top>area.top+10,"the sheet should rise"); still.disabled=false; $("journal-close").click();
  { // What starts with typing comes down from the top. Its field stays clear of the keyboard, and pushing up closes it.
    const place=box=>box.getBoundingClientRect(), profile=$("profile-dialog"), bar=box=>getComputedStyle(box,"::after").width==="36px" && getComputedStyle(box,"::before").content==="none";
    still.disabled=true; $("book-find").click(); check(reduced || place(modal).bottom<place(modal).height-10,"the search should come down"); still.disabled=false;
    const query=pages.querySelector(".book-query"), low=place(modal).height;
    check(place(modal).top===0 && low<innerHeight/2 && bar(modal) && document.activeElement===query && place(query).top<140,"search is not at the top "+[place(modal).top,low]);
    Object.defineProperty(window,"visualViewport",{configurable:true,value:{height:320,offsetTop:0,scale:1}}); clearKeyboard();
    query.value="e"; query.dispatchEvent(new Event("input"));
    const field=place(query).top; check(place(modal).top===0 && place(modal).bottom<=320-40 && pages.scrollHeight>pages.clientHeight && place(query).top===field,"results lie under the keyboard "+[place(modal).bottom,pages.scrollHeight,pages.clientHeight]);
    await pull(pages.querySelector("button"),200,-150); check(modal.open,"scrolling the results closed the search");
    Object.defineProperty(window,"visualViewport",real); clearKeyboard();
    await pull(modal.querySelector("header"),60,40); check(modal.open && place(modal).top===0,"pulling a top sheet down moved it");
    await pull(modal.querySelector("header"),60,-30); check(modal.open && place(modal).top===0,"a short push should spring back");
    await pull(modal.querySelector("header"),200,-170); check(!modal.open,"pushing up does not close the search");
    check(aligned(open().bottom,innerHeight) && !modal.classList.contains("down"),"contents should still rise from the bottom"); $("journal-close").click();
    $("profile").click(); check(place(profile).top===0 && place(profile).height<innerHeight/2+40 && bar(profile) && document.activeElement===$("nickname") && place(profile.querySelector(".primary")).bottom<=place(profile).bottom-20,"profile is not at the top");
    const push=async by=>{ const head=$("profile-title"); finger(head,"touchstart",200); for(const part of [.5,1]) { await new Promise(f=>setTimeout(f,30)); finger(head,"touchmove",200+by*part); } await new Promise(f=>setTimeout(f,120)); finger(head,"touchend",200+by); };
    const name=$("nickname").value; $("nickname").value="Not saved"; await push(-170); check(profile.open,"pushing up lost a typed name"); $("nickname").value=name; await push(-170); check(!profile.open,"pushing up does not close the profile");
  }
}
{
  const n=marker(firstPara), pos=n.getBoundingClientRect();
  const para=firstPara.getBoundingClientRect();
  check(n.matches("span.book-number") && n.dataset.number==="¶1" &&
    !firstPara.textContent.includes("¶") && pos.left>=0 && marker(tiny).dataset.number==="¶1","paragraph numbers");
  {
    const next=marker(paragraphs[1]).getBoundingClientRect();
    check(aligned(pos.bottom,para.top) && aligned(next.top,para.bottom) && aligned(pos.height,24) &&
      aligned(pos.left+parseFloat(getComputedStyle(n).paddingLeft),para.left+parseFloat(getComputedStyle(firstPara).paddingLeft)) &&
      para.width>=Math.min(doc.clientWidth,parseFloat(getComputedStyle($("book-pages")).maxWidth)||Infinity)-(!narrow.matches ? 42 : tablet ? 66 : 14),"numbers must sit between full-width paragraphs");
  }
  { // A number half behind the top bar comes into view when it is tapped. The text moves no further than that.
    const before=doc.scrollTop; n.click(); check(doc.querySelector("textarea.by-hand"),"the number does not open its paragraph"); firstPara.click();
    check(!doc.querySelector("textarea.by-hand") && doc.scrollTop<=before && before-doc.scrollTop<=28,"opening a paragraph moved the text "+[before,doc.scrollTop]);
    // A tap on a heading or on the text chooses nothing.
    const at=doc.scrollTop;
    for(const node of [firstPara,doc.querySelector("h1"),paragraphs[1]]) node.click();
    check(!doc.querySelector(".fixed,h1 button,h2 button") && !modal.open && $("book-actions").hidden && doc.scrollTop===at && !$("scroll").offsetHeight,"a tap in the text chose something");
    check(getComputedStyle(firstPara).boxShadow==="none","a mark next to the text being read");
  }
  await swipeOn(firstPara,100);
  check($("who").classList.contains("gpt") && $("who").querySelectorAll("svg").length===1,"a new chat should ask GPT");
  check(!$("book-line").offsetHeight && input.placeholder.startsWith("Ask or revise with GPT"),"something above the message box without comments");
  input.value="Keep these notes";
  input.dispatchEvent(new Event("input"));
  leaveChat();
  checkReadingControls();
  talkTo("gpt");
  const typeNote=text=>{
    input.value=text;
    input.dispatchEvent(new Event("input"));
  };
  const rect=node=>node.getBoundingClientRect();
  const checkChatSpeaker=who=>{
    const name=NAMES[who], typing=!!input.value.trim();
    const icon=$("who"), send=$("send"), seat=rect(icon), box=rect(input.closest(".entry"));
    check(barsInPlace() && !$("book-context").children.length && rect(input).left-box.left<4 && rect(input).bottom<=seat.top,
      "wrong controls in the "+name+" composer");
    check(seat.width===discSize && seat.height===discSize &&
      seat.left-box.left<10 && box.right-rect(send.querySelector("svg")).right<10 && send.classList.contains("idle")===!typing &&
      icon.classList.contains(who) && icon.querySelector("svg") && input.placeholder.includes(name) &&
      send.getAttribute("aria-label")==="Send to "+name && send.dataset.agent===who && send.querySelector("svg"),
      "wrong chat icon or recipient for "+name);
  };
  typeNote("");
  tapBox(); await settled();
  checkChatSpeaker("gpt");
  checkCompactEntry();
  const idleBox=rect($("send").querySelector("svg"));
  const idleHeight=$("composer").offsetHeight;
  typeNote("好");
  checkChatSpeaker("gpt");
  checkCompactEntry();
  check(aligned(idleBox.top,rect($("send").querySelector("svg")).top) && aligned(idleBox.left,rect($("send").querySelector("svg")).left),
    "the arrow moved while typing");
  receive({type:"busy",busy:"Working",writing:true});
  checkCompactEntry();
  check($("send").title==="Interject","a message during a turn");
  typeNote("");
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
  checkCompactEntry();
  typeNote("  ");
  checkChatSpeaker("gpt");
  typeNote("好");
  check($("composer").offsetHeight<=idleHeight+1 && !$("send").hidden,"a short note made the box taller "+
    [innerWidth,idleHeight,$("composer").offsetHeight,input.clientHeight,input.scrollHeight]);
  const note="两段合并之后，你觉得整体可以怎么润色？结合上下段分析";
  input.focus();
  typeNote(note);
  await tick();
  checkChatSpeaker("gpt");
  check(document.activeElement===input && input.selectionStart===note.length && readerFits() &&
    input.scrollHeight<=input.clientHeight+1,"expanding note lost caret or text");
  check(input.clientHeight<70 && rect($("send")).top+4>=rect(input).bottom-.5,"note or lower row geometry "+[input.clientWidth,input.clientHeight,input.scrollHeight,rect($("send")).top-rect(input).bottom]);
  await swipeOn($("scroll"),-100,160);
  await swipeOn($("scroll"),-24);
  await swipeOn($("scroll"),100);
  await swipeOn(input,-100);
  const wideTable=el("div",{class:"table"});
  $("scroll").append(wideTable);
  await swipeOn(wideTable,-100);
  wideTable.remove();
  checkChatSpeaker("gpt");
  const savedY=doc.scrollTop;
  await swipeOn($("scroll"),-100);
  checkReadingControls();
  await Promise.all(doc.getAnimations().map(anim=>anim.finished));
  checkReadingControls();
  if(narrow.matches) check(doc.scrollTop===savedY,"swipe moved the manuscript");
  await swipeOn(firstPara,-100);
  checkReadingControls();
  await swipeOn(firstPara,100);
  checkChatSpeaker("gpt");
  leaveChat();
  checkReadingControls();
  talkTo(PARTNER);
  checkChatSpeaker(PARTNER);
  await swipeOn($("scroll"),-100);
  checkReadingControls();
  await swipeOn(firstPara,100);
  checkChatSpeaker(PARTNER);
  check(input.value===note && readerFits(),"changing the recipient lost the note");
  typeNote(note.repeat(40));
  check((input.scrollHeight>input.clientHeight || innerHeight>1000) && $("composer").offsetHeight<innerHeight/2 && readerFits(),
    "long note obscures reading");
  typeNote("Keep these notes");
  leaveChat();
  checkReadingControls();
  check(input.value==="Keep these notes","returning to the text lost the note");
  talkTo("gpt");
  typeNote("");
  check($("send").classList.contains("idle"),"clearing a note left the arrow ready");
  checkCompactEntry();
  leaveChat();
}
{
  const size=narrow.matches && !tablet ? 16 : 17;
  check(family(firstPara)===readerFont && family(doc.querySelector("math"))!==readerFont &&
    getComputedStyle(firstPara).fontSize===size+"px","paper type or math changed");
  $("book-index").click();
  check(!modal.matches(":modal") && $("shade").offsetWidth===innerWidth,"a panel lacks its cover");
  // The status bar of an iPhone takes its colour from the page, so on a touch screen nothing may darken.
  const clear=n=>getComputedStyle(n).backgroundColor==="rgba(0, 0, 0, 0)";
  check(clear($("shade"))===(handsOn || modal.classList.contains("one-side")) && (!handsOn || getComputedStyle($("shade"),"::before").backgroundImage==="none"),"the ground changes behind a panel");
  $("shade").click(); check(!modal.open,"outside tap did not dismiss contents");
  if(!narrow.matches){ // The fold button beside the page answers the first click, also while a panel is open.
    const press=()=>{ const r=$("menu").getBoundingClientRect(), x=r.left+r.width/2, y=r.top+r.height/2; document.elementFromPoint(x,y).dispatchEvent(new MouseEvent("click",{bubbles:true,cancelable:true,clientX:x,clientY:y})); };
    for(let i=0;i<2;i++){
      const folded=$("app").matches(".side-closed"); $("book-index").click(); check(modal.open,"no contents"); press();
      check(!modal.open && $("app").matches(".side-closed")!==folded,"the fold button needs a second click"); await until(()=>!$("app").matches(".side-moving"),"the sidebar still moves");
    }
    await settled();
  }
  $("book-size").click();
  check([...$("journal-actions").children].every(b=>b.offsetWidth>0),"size controls disappeared after contents");
  const lastSize=$("journal-actions").lastElementChild;
  lastSize.focus();
  lastSize.dispatchEvent(new KeyboardEvent("keydown",{key:"Tab",bubbles:true,cancelable:true}));
  check(document.activeElement===$("journal-close"),"focus escaped the size panel");
  if(sheet.matches) for(const b of $("journal-actions").children){ // In the place of the message box.
    const r=b.getBoundingClientRect(), seat=modal.getBoundingClientRect();
    check(r.height===boxHeight && aligned(innerHeight-r.bottom,8) || modal.getAnimations().length && r.height===boxHeight && aligned(seat.bottom-r.bottom,8),"sheet button off the message box line "+[r.height,innerHeight-r.bottom]);
  }
  const sample=pages.querySelector(".history-prose");
  check(family(sample)===readerFont && fits(),"Aa preview");
  click(modal,"A+");
  check(getComputedStyle(firstPara).fontSize===(size+2)+"px" &&
    getComputedStyle(sample).fontSize===(size+2)+"px" && readerFits(),"reader zoom");
  click(modal,"Reset");
  modal.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true,cancelable:true}));
  check(!modal.open && getComputedStyle(firstPara).fontSize===size+"px","reader reset or Escape failed");
}
const center=b=>doc.scrollTop+=b.getBoundingClientRect().top-doc.getBoundingClientRect().top+
  b.offsetHeight/2-(narrow.matches?100+(doc.clientHeight-100)*.44:Math.min(doc.clientHeight*.44,380));
// The header names the section in view.
check($("book-index").textContent==="Introduction","the header does not name the first section");
doc.scrollTop=(tiny.getBoundingClientRect().top-docTop()+doc.scrollTop-50)/2;
await until(()=>$("book-index").textContent.includes("Brief section"),"section not tracked "+$("book-index").textContent);
center(paragraphs[16]);
await until(()=>$("book-index").textContent.includes("Details"),"next section not tracked");
if(narrow.matches && !beside()) $("book-strip").click();
await until(barsInPlace,"bars did not return");
// The contents lead to a section, also to a short one, and it stays the place until the text moves.
$("book-index").click();
[...pages.querySelectorAll(".book-list button")].find(b=>b.textContent.includes("Brief section")).click();
await tick();
await tick();
await tick();
check(!modal.open && $("book-index").textContent.includes("Brief section") && tiny.getBoundingClientRect().top>docTop() && book.section().length,"the contents led elsewhere "+$("book-index").textContent);
if(!reduced){
  // One message box for both. Its lower edge, logo and arrow stay where they are while the pages change. Side by side it
  // travels from its old place to the new one.
  matchMedia=watch;
  leaveChat(); await settled();
  const box=n=>n.getBoundingClientRect(), frame=input.closest(".entry"), time=splitView ? 300 : 1000, raf=requestAnimationFrame;
  const same=(a,b,what,sides=["left","top","width","height"])=>check(sides.every(k=>Math.abs(a[k]-b[k])<1.5),what+" "+JSON.stringify([a,b]));
  const at=p=>{
    const moves=document.getAnimations().filter(m=>m.effect.getTiming().duration===time);
    check(moves.length>5,"no transition");
    moves.forEach(m=>{ m.pause(); m.currentTime=p*time; });
  };
  const words=()=>{ const r=box(input), css=getComputedStyle(input); return r.left+parseFloat(css.paddingLeft); };
  const go=(on,p)=>{ requestAnimationFrame=()=>0; $(on ? "chat-show" : "chat-hide").click(); at(p); }; // Held still.
  const end=async on=>{ requestAnimationFrame=raf; $(on ? "chat-hide" : "chat-show").click(); await settled(); $(on ? "chat-show" : "chat-hide").click(); await settled(); }; // Interrupting finishes the first change.
  const under=[box(frame),box($("who")),box($("send")),words()];
  go(true,0);
  same(box(frame),under[0],"the message box jumped when the chat opened"); same(box($("who")),under[1],"the logo jumped"); check(Math.abs(words()-under[3])<1.5,"its words jumped "+[words(),under[3]]);
  at(.5);
  const half=box(frame);
  if(!splitView){
    check(aligned(half.bottom,under[0].bottom) && aligned(half.height,under[0].height),"the message box changes on the way "+[under[0].height,half.height]);
    same(box($("who")),under[1],"the logo moved"); same(box($("send")),under[2],"the arrow moved");
  } else check(half.left<under[0].left && half.width<=under[0].width+1,"the message box does not travel "+[half.left,half.width]);
  await end(true);
  const next=[box(frame),box($("who")),words()];
  check($("scroll").offsetHeight && !document.getAnimations().some(m=>m.effect.getTiming().duration===time),"transition did not finish");
  go(false,splitView ? 0 : 1); // On a phone one movement runs forwards and backwards.
  same(box(frame),next[0],"the message box jumped when the chat left"); same(box($("who")),next[1],"the logo jumped on the way back"); check(Math.abs(words()-next[2])<1.5,"its words jumped on the way back "+[words(),next[2]]);
  if(splitView) check(Math.abs(box($("scroll")).left-box(document.querySelector(".room")).left)<1.5 && $("scroll").offsetHeight,"the leaving chat jumped");
  await end(false);
  same(box(frame),under[0],"the message box did not return to its place");
  // Writing opens the second row, and an empty box closes it again. In a wide window the cursor goes along with the box.
  tapBox(); await settled();
  check(box(frame).height>=51+discSize-1 && aligned(box(frame).bottom,handsOn ? innerHeight-(tablet ? 8 : 4) : under[0].bottom) && box(input).bottom<=box($("who")).top,"no second row for writing "+[box(frame).height,innerHeight-box(frame).bottom]);
  if(splitView){ book.talk(); await settled(); check(document.activeElement===input,"the cursor stayed behind"); $("chat-hide").click(); await settled(); check(document.activeElement===input,"the cursor stayed in the chat"); }
  input.blur(); await settled(); same(box(frame),under[0],"the second row stayed");
  matchMedia=q=>q.includes("reduced-motion")?{matches:true}:watch(q);
}
{ // The title of a \paragraph begins the first line of its text, as in print. Alone before a formula it keeps a line of its own.
  const titles=[...doc.querySelectorAll(".run-in")], [lead,alone]=titles, line=lead.closest(".book-line"), para=line.querySelector(":scope > .book-para"), number=line.querySelector(".book-number");
  check(titles.length===2 && line.matches(".led") && !alone.closest(".book-line") && lead.querySelector(".tex-preview") && !para.textContent.includes("Noise"),"titles in the line "+titles.map(n=>n.outerHTML));
  line.scrollIntoView({block:"center"}); await tick();
  const range=document.createRange(), text=document.createTreeWalker(para,NodeFilter.SHOW_TEXT).nextNode(); range.setStart(text,0); range.setEnd(text,text.length);
  const t=lead.getBoundingClientRect(), rows=[...range.getClientRects()], left=para.getBoundingClientRect().left+parseFloat(getComputedStyle(para).paddingLeft);
  check(number.getBoundingClientRect().bottom<=t.top+1 && Math.abs(rows[0].top-t.top)<8 && rows[0].left>=t.right && rows[0].left-t.right<20 && rows.slice(1).every(r=>Math.abs(r.left-left)<1.5) && rows.length>1,"the text does not go on beside its title "+JSON.stringify([t,rows,left]));
  check(getComputedStyle(lead.querySelector(".tex-preview")).overflowY==="visible","a formula in a title is cut off");
  number.click(); await until(()=>line.querySelector("textarea"),"no editing below a title in the line"); check([...line.querySelectorAll("textarea")].map(f=>f.value.slice(0,8)).join()==="Noise in,The run-","title and text are not edited together");
  [...line.querySelectorAll("button")].find(b=>b.textContent==="Cancel").click(); await until(()=>!line.querySelector("textarea"),"editing did not end");
}
doc.scrollTop=0;
await tick();
talkTo(PARTNER);
check($("who").classList.contains(PARTNER) && $("scroll").clientHeight>100,"reader chat");
checkCompactEntry();
{ const room=document.querySelector(".room").getBoundingClientRect(), wheel=x=>$("app").dispatchEvent(new WheelEvent("wheel",{bubbles:true,clientX:x,deltaY:200}));
  if(innerWidth-room.right>50){ // Beside the text the wheel moves the text, beside the chat it does not.
    wheel(room.left-20); await tick(); check(!doc.scrollTop,"the wheel beside the chat moved the text");
    wheel(room.right+20); await tick(); check(doc.scrollTop===200,"the wheel does nothing beside the text "+doc.scrollTop); doc.scrollTop=0; await tick();
  } }
check(barsInPlace(),"the header moved when opening the chat");
check(["composer","book-shade"].every(id=>!parseFloat(getComputedStyle($(id)).borderTopWidth)),"line above the message box");
if(!narrow.matches && !reduced){
  // Beside the sidebar every part goes straight from its old place to its new one, also when the sidebar turns around on the way.
  // Where they do not share the screen, this holds for the whole chat, and for the text with the newest messages on a card.
  matchMedia=watch;
  for(const view of splitView ? ["both"] : ["chat","text"]){
  if(view==="text"){ leaveChat(); await settled(); $("chat-rise").click(); await settled(); }
  const paper=[...(splitView ? [doc] : []),$("book-pages"),$("book-index"),$("book-menu")], all=[...(view==="chat" ? [] : paper),...(view==="text" ? [$("book-card"),$("chat-rise")] : [$("title")]),$("log"),input.closest(".entry"),$("who"),$("send")];
  const parts=()=>all.map(n=>n.getBoundingClientRect().left);
  const hold=p=>sideMove.forEach(m=>{ m.pause(); m.currentTime=p*m.effect.getTiming().duration; }), near=(a,b)=>a.every((x,i)=>Math.abs(x-b[i])<1.5);
  const old=parts(); showSide(false); check(sideMove.length>(splitView && innerWidth>2400 ? 0 : 5),"the page does not slide"); hold(0); // With room to spare it moves as one piece.
  check(near(parts(),old),"parts jumped at the start "+JSON.stringify([old,parts()]));
  check(view!=="chat" || doc.getBoundingClientRect().right<=0,"the text came onto the screen");
  hold(.3); const some=parts(), panes=[doc,$("scroll")].map(n=>[n.scrollLeft,n.scrollWidth-n.clientWidth]);
  check(panes.every(([x])=>!x),"a pane scrolls sideways on the way "+JSON.stringify(panes));
  showSide(true); hold(0); check(near(parts(),some),"parts jumped when turning around "+JSON.stringify([some,parts()]));
  hold(1); check(near(parts(),old),"parts did not come back"); sideMove[0].finish(); await until(()=>!sideMove.length,"the movement did not end");
  showSide(false); hold(.3); const way=parts(); sideMove[0].finish(); await until(()=>!sideMove.length && !$("app").matches(".side-moving"),"the movement did not end");
  const now=parts(); check(way.every((x,i)=>x<=Math.max(old[i],now[i])+1.5 && x>=Math.min(old[i],now[i])-1.5),"parts went too far "+JSON.stringify([old,way,now]));
  check(old.some((x,i)=>Math.abs(x-now[i])>50),"nothing moved"); showSide(true); sideMove[0].finish(); await until(()=>!sideMove.length,"the movement did not end");
  if(view==="text"){ $("chat-rise").click(); await settled(); talkTo(PARTNER); await settled(); }
  }
  matchMedia=q=>q.includes("reduced-motion")?{matches:true}:watch(q);
}
if(narrow.matches){ // The projects list covers the whole height, also over a chat that lies on the manuscript.
  const side=$("side"), chatRoom=doc.closest(".room"), mode=chatRoom.className;
  $("menu").click();
  await until(()=>aligned(side.getBoundingClientRect().left,0) && !side.getAnimations().length,"projects list did not open from the reader's chat");
  const wide=side.getBoundingClientRect().width, hidden=[.03,.1,.3,.5,.7,.85,.97].flatMap(y=>[12,wide-12].map(x=>[x,innerHeight*y])).filter(p=>!side.contains(document.elementFromPoint(...p)));
  check(!hidden.length,"the chat covers the projects list at "+hidden.join(" | "));
  document.elementFromPoint(innerWidth-4,innerHeight/2).click();
  await until(()=>getComputedStyle(side).visibility==="hidden","projects list did not close");
  check(!chatRoom.ariaHidden && chatRoom.className===mode && $("scroll").clientHeight>100,"closing the projects list left the chat");
}
{ // What opens above the message box lies on the chat, not under it.
  const covered=node=>{ const r=node.getBoundingClientRect();
    const over=[.1,.5,.9].flatMap(y=>[.1,.5,.9].map(x=>[x,y,document.elementFromPoint(r.left+r.width*x,r.top+r.height*y)])).filter(p=>!node.contains(p[2]));
    return r.width<100 || r.height<40 || r.top<0 || over.length ? "covered "+[r.left,r.top,r.right,r.bottom].map(Math.round)+" by "+over.map(p=>[p[0],p[1],p[2]?.id||p[2]?.className||p[2]?.tagName]).join(" | ") : ""; };
  const passing=$("toast"); passing.style.visibility="hidden"; // A notice may lie on top for a moment.
  showModels(true,"gpt"); check(!covered(modelPanel),"model settings "+covered(modelPanel));
  { const entry=input.closest(".entry").getBoundingClientRect(), panel=modelPanel.getBoundingClientRect();
    check(panel.left>=entry.left-1 && panel.right<=entry.right+1,"model settings are wider than the message box "+[panel.left,panel.right,entry.left,entry.right]); }
  showModels(false);
  input.value="/"; input.setSelectionRange(1,1); input.dispatchEvent(new Event("input")); await tick();
  check(!$("command-list").hidden && !covered($("command-list")),"command list "+covered($("command-list")));
  const entry=input.closest(".entry").getBoundingClientRect(), list=$("command-list").getBoundingClientRect();
  check(list.left>=entry.left-1 && list.right<=entry.right+1,"command list is wider than the message box "+[list.left,list.right,entry.left,entry.right]);
  input.value=""; input.dispatchEvent(new Event("input")); check($("command-list").hidden,"command list stayed open"); passing.style.visibility="";
}
$("who").click();
check(modelPanel.hidden,"logo in the message box opened model settings");
{
  // The logo unfolds into three choices in the corner of the message box. The lowest logo stands where the button was. One tap picks.
  $("toast").hidden=true; // Left over from an earlier check.
  const strip=()=>$("who-strip"), rect=n=>n.getBoundingClientRect(), log=$("scroll").scrollTop;
  await Promise.all(strip().getAnimations().map(a=>a.finished));
  const row=who=>strip().querySelector("[data-seat="+who+"]"), on=()=>[...strip().children].filter(b=>b.getAttribute("aria-checked")==="true").map(b=>b.dataset.seat).join();
  const rows=[...strip().children].map(rect), here=rect($("who")), frame=rect(strip()), box=rect(input.closest(".entry")), logos=[...strip().querySelectorAll(".face")].map(rect), firsts=[...strip().querySelectorAll("svg:first-child")].map(rect);
  check([...strip().children].map(b=>b.dataset.seat).join()==="both,"+PARTNER+",gpt" && on()===PARTNER && aligned(frame.left,box.left) && aligned(frame.bottom,box.bottom) &&
    aligned(logos[2].left,here.left) && aligned(logos[2].top,here.top) && firsts.every(r=>aligned(r.left,firsts[0].left)) && rows.every((r,i)=>r.height===discSize+6 && r.width===rows[0].width && (!i || rows[i-1].bottom+1<r.top)) && frame.top>=0 && frame.right<rect($("send")).left &&
    row("both").querySelectorAll("svg").length===2 && [...row("both").querySelectorAll("svg")].every(s=>
      aligned(rect(s).left,firsts[0].left) && aligned(rect(s).top,firsts[0].top) && getComputedStyle(s).clipPath.startsWith("polygon(")) &&
    rows[0].width===rows[0].height && logos[0].right<=rows[0].right && !strip().querySelector(".icon") &&
    [...strip().children].every(b=>[8,rect(b).width-8].every(x=>b.contains(document.elementFromPoint(rect(b).left+x,rect(b).top+rect(b).height/2)))),"choices misplaced "+JSON.stringify([frame,box,here,logos,rows,firsts,on()]));
  // The chosen row alone is grey, whatever its colour.
  const tint=who=>getComputedStyle(row(who)).backgroundColor; check(tint(PARTNER)!==tint("gpt") && tint("both")===tint("gpt"),"the choice is not marked "+[tint(PARTNER),tint("gpt")]);
  // One tap picks and closes, also on the one that is chosen.
  row("both").click();
  check(!strip() && asked==="both" && $("who").classList.contains("both") && $("send").dataset.agent==="both","both chosen");
  $("who").click(); check(on()==="both","both not marked"); row("gpt").click();
  check(!strip() && asked==="gpt" && $("who").classList.contains("gpt") && input.placeholder.includes("GPT") && Math.abs($("scroll").scrollTop-log)<2,"one chosen");
  $("who").click(); row("gpt").click(); check(!strip() && asked==="gpt","a tap on the chosen one closes");
  // A quick second tap on the logo lands on the lowest row and must not change anything.
  $("who").click(); row(PARTNER).dispatchEvent(new MouseEvent("click",{bubbles:true,detail:2}));
  check(strip() && on()==="gpt" && asked==="gpt","a double tap chose somebody"); fold();
  $("who").focus(); $("who").click(); check(document.activeElement===row("gpt"),"the keyboard does not reach the choices");
  { const down=()=>document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"ArrowDown",bubbles:true,cancelable:true})); down(); check(document.activeElement===row("both"),"the arrows do not go round"); down(); check(document.activeElement===row(PARTNER),"the arrows do not move on"); }
  document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true})); check(!strip() && document.activeElement===$("who"),"escape lost the place"); $("who").blur();
  $("who").click();
  document.body.dispatchEvent(new PointerEvent("pointerdown",{bubbles:true}));
  check(!strip() && $("who").classList.contains("gpt"),"tap outside did not close the choices");
  $("who").click();
  input.value="Note"; input.dispatchEvent(new Event("input",{bubbles:true}));
  check(!strip() && $("who").offsetWidth && !$("send").classList.contains("idle"),"choices stayed while writing");
  // The partner can also be changed with words in the box.
  $("who").click(); row(PARTNER).click();
  check(input.value==="Note" && $("who").classList.contains(PARTNER) && $("send").dataset.agent===PARTNER,"switching while writing");
  input.value=""; input.dispatchEvent(new Event("input",{bubbles:true}));
}
showModels(true,PARTNER);
checkModelPanel(PARTNER);
check(modelPanel.querySelectorAll("select").length===(PARTNER==="gemini"?3:4),"unsupported effort settings");
$("model-done").click();
check(modelPanel.hidden && $("who").classList.contains(PARTNER),"model panel changed recipient");
for(const who of ["user","gpt",PARTNER]){
  const row=messageNode({id:"reader-edges-"+who,who,text:wideText,ts:plan.ts,stage:"answer",status:"ok",
    book:{at:firstPara.dataset.block,keys:[firstPara.dataset.block]}});
  $("log").append(row);
  const discussionBox=$("log").getBoundingClientRect();
  const bounds=row.querySelector(".bubble").getBoundingClientRect();
  check((who==="user" ? bounds.left>discussionBox.left+40 : aligned(bounds.left,discussionBox.left)) &&
        aligned(bounds.right,discussionBox.right),"reader bubble edges "+[who,discussionBox.width,bounds.left-discussionBox.left,discussionBox.right-bounds.right,getComputedStyle(row).gridTemplateColumns]);
  check(who==="user" ? !row.querySelector(".chat-time") : row.querySelector(".chat-time").textContent.match(/^[0-9]+ [A-Za-z]+ \d\d:\d\d$/),"old message missing date or time");
  if(who!=="user"){
    row.querySelector(".face").click();
    check(row.querySelector(".steps .speaker").offsetWidth && !row.querySelector(".steps ol").offsetHeight && modelPanel.hidden,"the logo does not name the model");
  }
  row.remove();
}
