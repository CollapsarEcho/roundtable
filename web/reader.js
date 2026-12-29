"use strict";

// One continuous document. Words are marked with comments, and a message in the chat can be about anything in
// view. Only a change under review has the focus.
function makeReader() {
  const panel = $("book"), article = $("book-pages"), shell = panel.closest(".room"), header = shell.querySelector(".top");
  const input = $("text"), partner = "__partner__";
  const speakers = [[$("book-left"),partner],[$("book-right"),"gpt"]];
  // On a phone the header floats over the page, so it can slide away without moving the text. Match --head in style.css.
  const tablet = matchMedia("(min-width: 600px) and (min-height: 600px) and (hover: none) and (pointer: coarse)");
  const bars = () => narrow.matches && !beside() ? tablet.matches ? 68 : 55 : 0;
  const paged = matchMedia("(max-width: 599px), (max-width: 860px) and (max-height: 899px), (max-width: 1049px) and (orientation: landscape), " + handheld);
  // Text and chat are both visible: side by side, or one above the other on a portrait monitor.
  const split = matchMedia("(min-width: 1050px) and (orientation: landscape), " +
    "(min-width: 600px) and (min-height: 900px) and (orientation: portrait) and (hover: hover)");
  const beside = () => talking && split.matches;
  // The chat is the ordinary one, with its own header and message box. The reader has its own bar. A wide
  // screen shows both, a phone one at a time.
  function arrange() {
    const apart = beside();
    shell.classList.toggle("apart",apart);
    shell.classList.toggle("discuss",!opened || talking); // The chat is on screen, alone or with the text.
    $("chat-hide").title = apart ? "Hide chat" : "Back to text";
    $("chat-hide").setAttribute("aria-label",$("chat-hide").title);
    // Two panes on one screen open and close. Two pages follow each other, so arrows lead there and back.
    for (const [id,arrow] of [["chat-show","back"],["chat-hide","forward"]])
      $(id).querySelector("use").setAttribute("href","#i-" + (split.matches ? "panel" : arrow));
    // The cross closes a pane. With one page at a time the chat's title has the way out.
    $("book-exit").hidden = !split.matches;
    // An ordinary chat keeps the arrow once its manuscript has been read.
    shell.classList.toggle("has-text",!active() && !split.matches && !!room?.has_book && wasRead());
    if (apart) { if ($("book-actions").parentElement !== shell) $("composer").before($("book-actions")); }
    else if ($("book-pill").nextElementSibling !== $("book-actions")) $("book-pill").after($("book-actions"));
  }
  function wasRead() {
    try { if (localStorage.getItem("reading-" + room.id)) return true; } catch {}
    return room.messages.some(m => m.book);
  }
  split.addEventListener("change",() => { arrange(); if (active() && following) { context(); locationBar(); } });
  // Drag the line between text and chat. Each layout remembers its own share for the chat.
  const divider = $("book-split"), tall = matchMedia("(orientation: portrait)");
  const shares = {wide:39, tall:44};
  function share(value) {
    const key = tall.matches ? "tall" : "wide", usual = value == null;
    const percent = Math.round(10*Math.min(75,Math.max(20,usual ? shares[key] : value)))/10;
    shell.style.setProperty("--chat-" + key,percent + (tall.matches ? "fr" : "%"));
    if (tall.matches) shell.style.setProperty("--text-tall",100-percent + "fr");
    divider.setAttribute("aria-orientation",tall.matches ? "horizontal" : "vertical");
    divider.setAttribute("aria-valuenow",Math.round(percent));
    return usual ? null : percent;
  }
  function resize(value, save = true) {
    const line = following, top = line?.node.getBoundingClientRect().top;
    const kept = share(value);
    const key = "split-" + (tall.matches ? "tall" : "wide");
    // Keep the same paragraph in place while the lines rewrap.
    if (line) panel.scrollTop += line.node.getBoundingClientRect().top - top;
    follow();
    if (save) try { kept == null ? localStorage.removeItem(key) : localStorage.setItem(key,kept); } catch {}
  }
  function savedShare() {
    let value;
    try { value = parseFloat(localStorage.getItem("split-" + (tall.matches ? "tall" : "wide"))); } catch {}
    share(Number.isFinite(value) ? value : null);
  }
  // What the pointer means as a share, and the share now on screen after the limits.
  function shareAt(e) {
    const text = panel.getBoundingClientRect(), chat = $("scroll").getBoundingClientRect(), room = shell.getBoundingClientRect();
    const header = shell.querySelector(".top").offsetHeight; // On a portrait monitor it lies between text and chat.
    return 100*(tall.matches ? (chat.bottom-header-e.clientY)/(chat.bottom-header-text.top) : (e.clientX-room.left)/room.width);
  }
  const shareNow = () => {
    const chat = $("scroll").getBoundingClientRect();
    return shareAt({clientX:chat.right, clientY:chat.top-shell.querySelector(".top").offsetHeight});
  };
  divider.onpointerdown = e => {
    if (e.button) return;
    e.preventDefault();
    divider.setPointerCapture(e.pointerId);
    divider.classList.add("dragging");
    let moved = false;
    divider.onpointermove = e => { moved = true; resize(shareAt(e),false); };
    divider.onlostpointercapture = () => {
      divider.onpointermove = divider.onlostpointercapture = null;
      divider.classList.remove("dragging");
      if (moved) resize(shareNow());
    };
  };
  divider.ondblclick = () => resize(null);
  divider.onkeydown = e => {
    const by = tall.matches ? {ArrowUp:2, ArrowDown:-2}[e.key] : {ArrowRight:2, ArrowLeft:-2}[e.key];
    if (!by) return;
    e.preventDefault();
    resize(shareNow()+by);
  };
  tall.addEventListener("change",savedShare);
  savedShare();
  let opened = false, talking = false, scribe, discussionOffset, chatHidden, swipe, motion, advance, stop = 0, lastY = 0, travel = 0;
  const blocks = new Map(), aliases = new Map(), paragraphs = [], headings = [];
  const shortLabel = item => item.label.split(" · ").at(-1); // "¶2" without its section.
  const locate = key => blocks.get(key) || aliases.get(key) || sets.get(key) || restoreRange(key);
  const saved = new Map(), pending = new Map();
  const sets = new Map(); // The change for one comment can lie in several paragraphs.
  let focus = null, following, diff = true, generation = 0, scrollTimer, size, arrived;
  let visibleHeading, shared, menuPage, historyPage, historyScope, menuScroll, fetching;
  const active = () => opened;
  let hand; // The paragraph that the author is editing: {b, was, shown, field}.
  const unsaved = new Map(); // Words that were not saved yet, by paragraph. The browser keeps them over a reload.
  // The review bar can wrap or move between the manuscript and the composer.
  new ResizeObserver(([entry]) => {
    $("toast").style.setProperty("--review-height", entry.target.offsetHeight + "px");
    placeFloats();
  }).observe($("book-actions"), {box:"border-box"});
  // Dragging the line or changing the message box moves the notice with its side.
  for (const node of [panel,$("composer")]) new ResizeObserver(() => {
    $("toast").style.setProperty("--composer-height",$("composer").offsetHeight + "px");
    if (!$("toast").hidden) placeFloats();
  }).observe(node);
  arrange();
  const flat = s => s.replace(/\s+/g," ").trim();
  const base = () => room.messages.findLast(m => m.book)?.id;
  const current = b => saved.get(b.key)?.revisions[b.key] ?? b.baseline ?? b.text;
  const candidate = () => focus && pending.get(focus.key); // The change under review.
  const targetText = b => candidate()?.revisions[b.key] ?? (pending.get(b.key)?.book.join
    ? pending.get(b.key).revisions[b.key] : current(b));
  const call = (path, data) => api("/api/threads/" + room.id + "/book" + path,
    {base:base(), draft:shared?.version, ...data}, 25);

  function readingArea() {
    const box = panel.getBoundingClientRect(), top = box.top + bars();
    const height = box.bottom - top;
    // A little above the middle, but never far down a tall portrait monitor.
    return {left:box.left, width:box.width, top, bottom:box.bottom, height, line:Math.min(.44*height,380)};
  }

  function showBars() {
    lastY = panel.scrollTop;
    travel = 0;
    shell.classList.remove("bars-away");
  }

  // Reading on hides the bars. Turning back, or reaching the top, returns them.
  function slideBars() {
    if (hand || talking && !split.matches) return showBars();
    const end = Math.max(1,panel.scrollHeight - panel.clientHeight);
    const y = Math.max(0,Math.min(end,panel.scrollTop)), step = y - lastY;
    $("book-strip").lastElementChild.style.transform = "scaleX(" + y / end + ")";
    lastY = y;
    travel = step * travel < 0 ? step : travel + step;
    if (y < bars() || travel < -12) shell.classList.remove("bars-away");
    else if (travel > 24) shell.classList.add("bars-away");
  }

  // Pending changes in reading order. The counter and the arrows share this list.
  function reviews() {
    const order = m => paragraphs.indexOf(blocks.get(locate(m.book.at).keys.values().next().value));
    return [...new Set(pending.values())].sort((a,b) => order(a) - order(b));
  }

  function visit(m) {
    uncover();
    choose(locate(m.book.at));
    jumpChange();
  }

  function turn(by) {
    const list = reviews(), i = list.indexOf(candidate());
    visit(list[(i + by + list.length) % list.length]);
  }

  async function review() {
    if (!active()) await open(false);
    if (!active()) return;
    await sync();
    if (!active()) return;
    const [first] = reviews();
    if (first) visit(first);
    else toast("No changes to review.");
  }

  function remember() {
    if (!active() || !following) return;
    try {
      localStorage.setItem("reading-" + room.id, JSON.stringify({
        at:focus?.key, seen:following.key, size, scribe, chatHidden, talking
      }));
    } catch {}
  }

  function close(switching = false) {
    ++generation;
    if (!active()) return;
    if (motion) { motion.done = null; settle(); }
    clearTimeout(scrollTimer);
    comments.finish(); // A comment still being written is kept.
    stopEditing(true);
    remember();
    if (!switching) localFlag("book-" + room.id, false);
    opened = talking = firstRead = false;
    shell.classList.remove("book-view","bars-away");
    discussionOffset = swipe = advance = null;
    showModels(false);
    $("send-error").textContent = "";
    article.replaceChildren();
    $("book-context").replaceChildren();
    blocks.clear(); aliases.clear(); saved.clear(); pending.clear(); sets.clear();
    comments.reset();
    paragraphs.length = headings.length = 0;
    focus = following = visibleHeading = shared = fetching = null;
    arrange();
    if (!switching) {
      stick = true;
      drawRoom(); grow();
    }
  }

  // A message already begun ("typed") brings the chat back on every screen. With one page at a time, a chat that was just
  // "chosen" stays in front of its text, and a "reload" returns to the page that was on screen.
  async function open(chat = true, how) {
    if (active()) return;
    const token = ++generation, id = room.id;
    input.blur();
    let data;
    try {
      [data] = await Promise.all([call("", {}), notation.load()]);
    } catch (error) {
      if (token === generation) toast(error.message);
      return;
    }
    if (token !== generation || room?.id !== id) return;
    const {chapters, drafts:initial} = data;
    if (!chapters.some(ch => ch.blocks.some(b => b.kind === "prose"))) {
      localFlag("book-" + id, false);
      toast("No paragraphs found in this file. Choose another one.");
      return manuscriptForm();
    }
    localFlag("book-" + id, true);
    let pos = {};
    try { pos = JSON.parse(localStorage.getItem("reading-" + id)) || {}; } catch {}
    scribe = [pos.scribe,pos.lastAgent].find(who => everyone.includes(who)) || "gpt";
    unsaved.clear();
    try { for (const [key,words] of JSON.parse(localStorage.getItem("unsaved-" + room.project)) || []) unsaved.set(key,words); } catch {}
    const read = stick ? null : $("scroll").scrollTop - $("log").offsetTop;
    opened = true;
    notation.configure(data);
    shell.classList.add("book-view");
    arrange();
    diff = true;
    size = Number(pos.size) || 0;
    article.style.setProperty("--adjust", size + "px");
    build(chapters);
    const first = paragraphs.find(b => b.path.endsWith("/introduction.tex")) || paragraphs[0];
    following = first;
    applyDraft(initial);
    if (pending.has(pos.at)) choose(locate(pos.at)); // Reloading keeps the change under review.
    sync();
    drawRoom(); grow();
    // The reader opens next to the chat, unless the author hid it there last time.
    chatHidden = !!pos.chatHidden;
    if (chat && !chatHidden && split.matches) discuss(true,false);
    const start = pos.seen ? locate(pos.seen) || first : headings.find(h => h.path === first.path);
    go(start, !pos.seen);
    if (how === "typed" || !split.matches && (how === "chosen" || how === "reload" && pos.talking)) {
      discussionOffset = read; // Somebody may have scrolled the chat while the text was loading.
      discuss(true,false);
    }
    if (Object.keys(initial.saved).some(k => !locate(k)) || Object.keys(initial.pending).some(k => !k.startsWith("comment:") && !pending.has(k))) {
      toast("The source changed. Earlier versions are in Drafts.");
    }
    document.fonts.ready.then(() => {
      if (token === generation && following === first && !pos.seen) go(start,true);
    });
  }

  const typeset = notation.parts;

  // Figures, tables and boxes are for reading only. The host has already sorted out their TeX.
  const lines = text => text.split("\n").flatMap((line,i) => i ? [el("br"),...typeset(line)] : typeset(line));

  function sheet({columns,head,rows}) {
    const table = el("table",{class:head || rows.some(row => row.rule) ? "" : "plain"}), parts = [el("thead"),el("tbody")];
    rows.forEach((row,i) => {
      const line = el("tr",{class:[row.rule && "rule",row.gap && "gap"].filter(Boolean).join(" ")});
      let at = 0;
      for (const {text,span = 1,align,under} of row.cells) {
        const {wrap} = columns[at], across = span === columns.length; // The title of a group stays in view.
        const cell = el(i < head ? "th" : "td",{},...(across ? [el("span",{class:"across"},...lines(text))] : lines(text)));
        cell.style.textAlign = align || columns[at].align;
        if (span > 1) cell.colSpan = span;
        else if (wrap) { cell.className = "wrap"; cell.style.minWidth = wrap + "em"; }
        if (under) cell.classList.add("under");
        at += span;
        line.append(cell);
      }
      parts[i < head ? 0 : 1].append(line);
    });
    table.append(...parts.filter(part => part.children.length));
    const wide = el("div",{class:"book-wide"},table);
    wide.addEventListener("scroll",() => wide.classList.toggle("moved",wide.scrollLeft > 0),{passive:true});
    return wide;
  }

  function float({kind,title,parts}) {
    const number = parts.map(part => notation.reference(part.label)).find(Boolean);
    const name = {figure:"Figure",table:"Table"}[kind] + (number ? " " + number : "");
    const node = el("figure",{class:"book-float","data-kind":kind},title && el("strong",{class:"box-title"},...typeset(title)));
    for (const part of parts) {
      if (part.image) {
        const src = "/api/threads/" + room.id + "/figure/" + part.image + "?v=" + part.version;
        const button = el("button",{type:"button",class:"book-image","aria-label":"Enlarge " + name,onclick:() => enlarge(name,src,part)},
          el("img",{loading:"lazy",decoding:"async",alt:name,width:part.width,height:part.height,src}));
        button.style.maxWidth = part.width + "px";
        node.append(button);
      } else if (part.missing) node.append(el("p",{class:"book-missing"},part.convert ?
        part.missing + " cannot be shown. The host needs pypdfium2 for PDF figures." : "Image file not found: " + part.missing));
      else if (part.caption) node.append(el("figcaption",{},el("strong",{},name)," ",...lines(part.caption)));
      else if (part.table) node.append(sheet(part.table));
      else if (part.list) node.append(el(part.ordered ? "ol" : "ul",{},...part.list.map(item => el("li",{},...lines(item)))));
      else if (part.text) node.append(el("p",{},...lines(part.text)));
    }
    return node;
  }

  // The printed number stands at the right. When a line is too wide for both, it moves below.
  function equation(b) {
    const numbers = (b.labels || []).map(keys => keys.map(notation.reference).findLast(Boolean)).map(n => n ? "(" + n + ")" : "");
    return el("div",{class:"book-equation"},notation.render(b.text,true,b.text,numbers.length > 1 ? numbers : []),
      numbers.length === 1 && numbers[0] ? el("span",{class:"equation-number"},numbers[0]) : null);
  }

  // The enlarged figure fits the window. A tap or a pinch zooms, a drag moves it.
  const viewer = $("figure-view"), stage = $("figure-stage"), large = $("figure-image");
  let scale = 1, pinch = null, shape;

  function scaleTo(next, x = innerWidth/2, y = innerHeight/2) {
    const old = large.getBoundingClientRect(), fx = (x-old.left)/old.width, fy = (y-old.top)/old.height;
    scale = Math.min(8,Math.max(1,next));
    large.style.width = Math.min(stage.clientWidth,stage.clientHeight*shape.width/shape.height)*scale + "px";
    const now = large.getBoundingClientRect();
    stage.scrollLeft += now.left + fx*now.width - x; // The point under the finger stays there.
    stage.scrollTop += now.top + fy*now.height - y;
  }

  function enlarge(name, src, part) {
    shape = part;
    $("figure-name").textContent = large.alt = name;
    large.style.width = "";
    large.src = src;
    viewer.showModal();
    scaleTo(1);
    const sharp = new Image();
    sharp.onload = () => { if (viewer.open && shape === part) large.src = sharp.src; };
    sharp.src = src + "&large";
  }

  $("figure-close").onclick = () => viewer.close();
  viewer.addEventListener("close",() => { shape = null; large.removeAttribute("src"); });
  stage.addEventListener("click", e => e.target === large ? scaleTo(scale > 1.05 ? 1 : 2.5,e.clientX,e.clientY) : viewer.close());
  stage.addEventListener("wheel", e => {
    if (!e.ctrlKey) return; // A pinch on a trackpad.
    e.preventDefault();
    scaleTo(scale*Math.exp(-e.deltaY/120),e.clientX,e.clientY);
  },{passive:false});
  const fingers = ([a,b]) => [Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY),(a.clientX+b.clientX)/2,(a.clientY+b.clientY)/2];
  stage.addEventListener("touchstart", e => { pinch = e.touches.length === 2 ? {scale,apart:fingers(e.touches)[0]} : null; },{passive:true});
  stage.addEventListener("touchmove", e => {
    if (!pinch || e.touches.length !== 2) return;
    e.preventDefault();
    const [apart,x,y] = fingers(e.touches);
    scaleTo(pinch.scale*apart/pinch.apart,x,y);
  },{passive:false});
  addEventListener("resize",() => { if (viewer.open) scaleTo(1); });

  function build(chapters) {
    blocks.clear(); aliases.clear();
    paragraphs.length = headings.length = 0;
    const doc = document.createDocumentFragment();
    let number = 0, appendix = 0;
    for (const ch of chapters) {
      let tag = "";
      if (ch.path.includes("appendix_")) tag = String.fromCharCode(65 + appendix++);
      else if (ch.blocks.some(b => b.level === 0 && b.text?.startsWith("\\chapter{"))) tag = String(++number);
      const section = el("section",{class:"book-chapter"});
      const stack = [], counters = [tag];
      let places = []; // Of the captions in the float just drawn.
      for (const b of ch.blocks) {
        b.path = ch.path; b.stamp = ch.stamp;
        if (b.kind === "tex") {
          if (/^\s*\\(?:newcommand|providecommand)\b/.test(b.text)) continue; // Set up commands, print nothing.
          const node = b.labels ? equation(b) : b.view ? float(b.view) : el("details",{class:"book-source"},
            el("summary",{},...notation.sourceSummary(b.title,b.text)),el("pre",{},b.text));
          places = node.querySelectorAll("figcaption");
          section.append(node);
          continue;
        }
        blocks.set(b.key,b);
        b.keys = new Set();
        if (b.kind === "heading") {
          stack.length = b.level;
          stack.push(b);
          counters.length = b.level + 1;
          const numbered = !!tag && !b.text?.includes("*{") && b.level < 4;
          if (b.level && numbered) counters[b.level] = (counters[b.level] || 0) + 1;
          b.tag = numbered ? counters.filter(Boolean).join(".") : "";
          b.label = (b.tag ? "§ " + b.tag + " · " : "") + b.title;
          b.paper = ch.paper;
          headings.push(b);
          b.node = el("h" + (1 + b.level),{class:"chapter-title"},b.tag && el("small",{},b.tag),...typeset(b.title));
        } else {
          b.heading = stack.at(-1);
          b.mark = b.caption == null ? "¶" + b.number : b.number; // Figure 2.1
          b.label = (b.section || ch.title) + " · " + b.mark; // The same name as in comments.py.
          for (const key of b.aliases || []) if (!aliases.has(key)) aliases.set(key,b);
          b.keys.add(b.key);
          b.node = el("p",{class:"book-para"});
          if (b.deleted) continue; // Listed in Drafts, no longer part of the text.
          stack.forEach(h => h.keys.add(b.key));
          paragraphs.push(b);
        }
        b.node.dataset.block = b.key;
        if (b.kind === "prose") {
          // The number names the place. It stays out of the paragraph's selectable text and TeX offsets.
          const number = el("span",{class:"book-number","data-number":b.mark,title:"Edit this text"});
          // A caption works like any paragraph. It only looks different and stays with its figure.
          const place = b.caption == null ? el("div") : places[b.caption] || el("figcaption",{class:"book-float"});
          place.classList.add("book-line");
          place.replaceChildren(number,b.node);
          place.classList.toggle("unsaved",unsaved.has(b.key));
          if (!place.parentNode) section.append(place);
        } else section.append(b.node);
      }
      doc.append(section);
    }
    article.replaceChildren(doc);
  }

  function render(b) {
    const text = current(b), proposed = targetText(b);
    const changed = candidate()?.revisions[b.key] != null && text !== proposed;
    b.node.hidden = changed && !diff && proposed === "";
    b.node.classList.toggle("show-diff",changed && diff);
    b.node.dataset.by = candidate()?.who || "";
    if (changed && diff && /\n[ \t]*\n/.test(proposed))
      b.node.replaceChildren(changes(text, proposed, prose));
    else if (changed && diff && (candidate()?.book.join || flat(text) !== flat(proposed)))
      b.node.replaceChildren(changes(flat(text), flat(proposed), typeset));
    else if (changed && diff) b.node.replaceChildren(changes(text, proposed, typeset));
    else b.node.replaceChildren(...prose(proposed));
    b.node.classList.toggle("confirmed",saved.has(b.key));
    comments.refresh();
  }

  // Neighbouring paragraphs as one scope: a section for a first read, or an earlier suggestion.
  function rangeOf(a, b) {
    if (a?.kind !== "prose" || b?.kind !== "prose" || a.path !== b.path || a === b) return;
    let start = paragraphs.indexOf(a), end = paragraphs.indexOf(b);
    if (start > end) [start,end] = [end,start];
    const group = paragraphs.slice(start,end+1), first = group[0], last = group.at(-1);
    const key = "range:" + first.key + ":" + last.key;
    const label = first.label + "–" + last.mark;
    return {key, label, kind:"range", node:first.node, path:first.path, stamp:first.stamp, heading:first.heading,
      keys:new Set(group.map(p=>p.key))};
  }

  function restoreRange(key) {
    if (key?.startsWith("range:")) {
      const [,start,end] = key.split(":");
      const a = blocks.get(start) || aliases.get(start), b = blocks.get(end) || aliases.get(end);
      return a === b ? a : rangeOf(a,b);
    }
  }

  // What each waiting change does to today's text comes from the host. Keep a scope that stayed the same.
  function placeSets(next, fresh) {
    const texts = next.fitted || {}, notes = new Map([...(shared?.history || []),...next.history].map(m => [m.id,m]));
    for (const [key,{keys}] of [...sets]) {
      const now = texts[key.slice(8)];
      if (fresh || !now || Object.keys(now).join() !== [...keys].join()) sets.delete(key);
    }
    for (const [id,text] of Object.entries(texts)) {
      const key = "comment:" + id, keys = Object.keys(text), first = blocks.get(keys[0]), m = notes.get(id);
      if (sets.has(key) || !m || !keys.every(k => blocks.has(k))) continue;
      sets.set(key,{key,label:m.book.label,kind:"set",node:first.node,path:first.path,stamp:first.stamp,heading:first.heading,keys:new Set(keys)});
    }
  }

  function validScope({at,keys}) {
    const here = locate(at)?.keys;
    return here?.size === keys.length && [...here].every((k,i) => k === keys[i]);
  }

  function applyDraft(next) {
    const previous = shared, former = candidate(), oldProposal = former?.id, oldFocus = focus;
    const structural = next.chapters;
    let offset;
    const editing = hand && {key:hand.b.key,was:hand.was,text:hand.field.value,sent:hand.sending,caret:hand.field === document.activeElement ? hand.field.selectionStart : null};
    if (structural) {
      stopEditing(true);
      // Paragraphs can coalesce or separate on another device. Follow the
      // source keys, preserving scroll position and unsent notes.
      offset = following?.node.getBoundingClientRect().top;
      const near = b => !b?.deleted ? b : paragraphs.find(p => p.path === b.path && p.line > b.line) ||
        paragraphs.findLast(p => p.path === b.path);
      const restore = b => b && near(locate(b.key) || locate(b.aliases?.[0]) ||
        (b.kind === "prose" && paragraphs.find(p => p.path === b.path && flat(p.text) === flat(current(b)))));
      build(structural);
      following = restore(following) || paragraphs[0];
      visibleHeading = following.heading;
      delete next.chapters;
    }
    placeSets(next,!!structural);
    if (previous) showDecisions(next.history);
    if (next.append) next.history = previous.history.concat(next.history);
    shared = next;
    const versions = new Map(next.history.map(m => [m.id,m]));
    saved.clear(); pending.clear();
    for (const [k,id] of Object.entries(next.saved)) if (locate(k)) saved.set(k,versions.get(id));
    for (const [k,id] of Object.entries(next.pending)) {
      const m = versions.get(id);
      if (sets.has(k)) pending.set(k,{...m,revisions:next.fitted[id]});
      else if (!m.edits && validScope(m.book)) pending.set(k,m);
    }
    $("book-count").hidden = !pending.size;
    $("book-count").textContent = String(pending.size);
    $("book-menu").setAttribute("aria-label","Drafts & handoff, " + pending.size + " pending");
    // The change under review may be decided by now, or lie in other paragraphs. A new version takes its place.
    const heir = former && !pending.has(focus.key) && [...pending.values()].find(m =>
      m.follows === former.id || m.comments?.some(id => former.comments?.includes(id)));
    const scope = heir ? locate(heir.book.at) : focus && pending.has(focus.key) ? locate(focus.key) : null;
    if (scope !== focus) { mark(focus,false); focus = scope; }
    if (candidate()?.id !== oldProposal) diff = true;
    // Keep the reading position and preview for unrelated edits.
    const changed = k => previous?.saved[k] !== next.saved[k];
    const reworded = b => previous?.fitted?.[oldProposal]?.[b.key] !== next.fitted?.[oldProposal]?.[b.key];
    const touched = oldFocus !== focus || oldProposal !== candidate()?.id ? new Set([...(oldFocus?.keys || []),...(focus?.keys || [])]) : new Set();
    for (const b of paragraphs)
      if (!previous || structural || changed(b.key) || reworded(b) || touched.has(b.key)) render(b);
    if (offset != null) {
      panel.scrollTop += following.node.getBoundingClientRect().top - offset;
      lastY = panel.scrollTop;
    }
    if (editing) { // Editing goes on unless the paragraph itself changed.
      const b = blocks.get(editing.key);
      if (b?.kind === "prose" && !b.deleted && current(b) === editing.was) { if (!hand) edit(b,editing); }
      else {
        stopEditing(!editing.sent || !b || flat(current(b)) !== flat(editing.text));
        if (!editing.sent) toast("The paragraph changed. Your words are kept. Tap its number to compare.");
      }
    }
    paint();
    // After a decision, continue with the change that took its place in the list.
    if (advance && ![...pending.values()].some(m => m.id === advance.id)) {
      const list = reviews(), next = list[advance.index] || list[0];
      advance = null;
      if (next && (!talking || split.matches)) visit(next);
    }
    if (journal.open && (page === menuPage || page === historyPage)) {
      const y = pages.scrollTop;
      if (page === menuPage) menu();
      else historyFor(historyScope);
      pages.scrollTop = y;
    }
  }

  // One request at a time. Whoever asks meanwhile waits for the same one.
  async function sync(force = false) {
    if (active() && !fetching && (force || room.draft_version !== shared.version)) fetching = load();
    return fetching;
  }

  async function load() {
    const token = generation;
    try {
      // If another edit arrived in transit, fetch again instead of painting a stale version.
      let next;
      do {
        const wanted = room.draft_version;
        next = await call("-drafts",{landed:shared.landed});
        if (token !== generation) return;
        if (wanted === room.draft_version) break;
      } while (next.version !== room.draft_version);
      room.draft_version = next.version;
      if (shared.version !== next.version || shared.landed !== next.landed) applyDraft(next);
    } catch (error) {
      if (token === generation) toast(error.message);
    } finally {
      if (token === generation) fetching = null;
    }
  }

  function mark(b, on) {
    b?.keys.forEach(k => blocks.get(k)?.node.classList.toggle("fixed",on));
  }

  // Put one change up for review, or none.
  function choose(scope) {
    if (scope) stopEditing(true); // One bar at a time.
    if (focus !== scope) {
      const old = focus;
      mark(old,false);
      focus = scope;
      diff = true;
      for (const b of [old,scope]) b?.keys.forEach(k => blocks.has(k) && render(blocks.get(k)));
    }
    paint();
    remember();
  }

  // While a change is under review, the next message is about it. The cross lets go of it.
  function context() {
    if (!talking) return;
    // Keep older messages in place when the line above the message box changes the height of the log.
    const scroll = $("scroll"), log = $("log");
    const offset = !stick ? scroll.scrollTop - log.offsetTop : 0;
    const place = candidate() && el("button",{type:"button",class:"quote",onclick:jumpChange},icon("edit"),el("strong",{},"This change"));
    if (place) place.title = "The next message is about this change. Tap to return to it";
    $("book-context").replaceChildren(...(place ? [place,el("button",{type:"button",id:"book-release",class:"unquote",title:"Write about something else",
      "aria-label":"Write about something else",onclick:() => choose(null)},icon("close"))] : []));
    if (offset > 0) scroll.scrollTop = log.offsetTop + offset;
    else follow();
  }

  // Older replies stored offsets only. Use their version, never today's draft.
  function earlierQuote(m) {
    if (!m.book || !m.span || !shared) return;
    const key = m.book.at, block = blocks.get(key);
    let text = m.previous?.[key];
    if (text == null && m.proposal) {
      text = shared.history.find(h => h.id === m.proposal)?.revisions[key];
    } else if (text == null && block?.stamp === m.book.stamp) {
      const request = room.messages.findLast(h => h.ts < m.ts && h.who === "user" && h.book?.at === key);
      if (!request) return;
      const savedAtSend = shared.history.findLast(h => h.ts < request.ts && h.who === "system" && key in h.revisions);
      text = savedAtSend?.revisions[key] ?? block.text;
    }
    if (text && [...text].length >= m.span[1]) return [...text].slice(...m.span).join("");
  }

  function quotation(m) {
    const source = m.book_quote || earlierQuote(m);
    if (!source) return null;
    const text = flat(source), preview = notation.excerpt(text,140);
    if (preview === text) return el("blockquote",{class:"book-quote"},...typeset(text));
    const quote = el("details",{class:"book-quote"});
    const label = el("summary",{},...typeset(preview),"…");
    quote.append(label);
    quote.ontoggle = () => label.replaceChildren(...typeset(quote.open ? text : preview+"…"));
    return quote;
  }

  // Above the user's own note. The number leads back to the passage, and so do the words unless they unfold.
  function quoted(m) {
    const quote = quotation(m), first = m.writing === "readback"; // A first read names its section.
    if (!m.book || !quote && !first) return quote;
    const link = action(first ? m.book.label : shortLabel(m.book),null,"place");
    link.title = "Go to " + m.book.label;
    return el("div",{class:"quoted",onclick:async e => {
      if (e.target.closest("summary") || !getSelection().isCollapsed) return;
      if (!active() && !await ready()) return;
      const b = locate(m.book.at);
      if (!b) return toast("This passage is no longer in the text.");
      uncover();
      go(blocks.get(b.keys.values().next().value));
    }},link,quote);
  }

  // What the next message goes with: a reply to use, comments, or the change under review.
  const about = () => active() && (using() ? "feedback" : comments.attached().length ? "comments" : candidate() && "change");

  // Several can discuss the text, but one of them changes it: whoever answers here, or else wrote it last.
  let pen; // Somebody else was chosen for the change under review.
  const writer = () => asked !== BOTH ? asked : !using() && candidate() && (pen?.change === candidate().id ? pen.seat : author(candidate())) || scribe;
  function setWriter(seat) {
    scribe = seat;
    pen = candidate() && {change:candidate().id,seat};
    remember();
    if (asked !== BOTH) ask(seat); else drawButtons();
  }

  function composer() {
    if (!active()) return;
    drawButtons();
    for (const button of $("book-actions").querySelectorAll("[data-idle]")) button.disabled = !!room.busy;
  }

  function paint() {
    mark(focus,true);
    const proposal = candidate(), area = $("book-actions");
    const several = proposal?.edits && focus.keys.size > 1; // Places a single request changed. Its line goes through them.
    area.replaceChildren();
    area.hidden = !proposal;
    if (proposal) {
      const list = reviews(), place = action(el("span",{},
        (list.length > 1 ? list.indexOf(proposal)+1 + " of " + list.length + (several ? "" : " · ") : "") + (several && list.length > 1 ? "" : shortLabel(focus))),
        jumpChange,"review-place");
      place.title = "Return to this change";
      // Worth the space only when some selected paragraphs stay as they are, or their number changes.
      const edited = editCount(proposal), all = proposal.book.keys.length;
      if (!several && focus.keys.size > 1 && edited.textContent !== all + " of " + all + " edited") place.firstElementChild.append(" · ",edited);
      const go = (sign,by,name) => {
        const button = action(icon(sign),() => turn(by),"review-step");
        button.setAttribute("aria-label",button.title = name);
        return button;
      };
      const by = author(proposal);
      if (by) place.title = "Written by " + NAMES[by] + ". Return to this change";
      const show = changes => {
        diff = changes;
        focus.keys.forEach(k => render(blocks.get(k)));
        paint(); jumpChange();
      };
      const discard = action("Discard", () => decide(false),"danger",true);
      discard.title = proposal.book.join ? "Keep the paragraphs separate" : "Keep the original text";
      if (proposal.edits) {
        if (proposal.comments.length) discard.title += ". The comment stays open";
        const asked = action(el("span",{},proposal.asked),nextPlace,"review-asked");
        asked.title = several ? "Go to the next place" : proposal.asked;
        asked.prepend(icon("feedback"));
        if (several) asked.append(el("small",{},count(focus.keys.size,"place")),icon("down"));
        area.append(asked);
      }
      area.append(...reviewBar(by, () => { if (asked !== BOTH) ask(by); discuss(true); }, [place,
        // A deletion has nothing left to preview.
        Object.values(proposal.revisions).some(Boolean) ? viewSwitch(diff,show) : null,
        list.length > 1 ? go("left",-1,"Previous change") : null,
        list.length > 1 ? go("right",1,"Next change") : null],
        discard, action("Accept", () => decide(true),"primary",true)));
    }
    context(); locationBar(); comments.draw();
    if (talking) follow();
  }

  // Binary search on actual laid-out blocks. Even a one-line paragraph can win.
  function nearest(items, y) {
    let a = 0, b = items.length;
    while (a < b) {
      const mid = (a+b) >> 1;
      if (items[mid].node.getBoundingClientRect().top <= y) a = mid+1;
      else b = mid;
    }
    if (a === 0 || a === items.length) return items[Math.max(0,a-1)];
    const prev = items[a-1], next = items[a];
    return y - prev.node.getBoundingClientRect().bottom <= next.node.getBoundingClientRect().top-y ? prev : next;
  }

  // Each formula or table that can scroll makes Safari split the page into more layers, and a long manuscript then
  // stutters. Only the wide ones on screen can be panned, and only while the text rests.
  const panning = article.getElementsByClassName("pan");
  function pannable() {
    const {top,bottom} = panel.getBoundingClientRect();
    const wide = [...article.querySelectorAll(".tex-preview,.book-wide")].filter(node => {
      const box = node.getBoundingClientRect();
      return box.bottom > top && box.top < bottom && node.scrollWidth > node.clientWidth;
    });
    for (const node of [...panning]) if (!wide.includes(node)) node.classList.remove("pan");
    for (const node of wide) {
      node.classList.add("pan");
      // The row names stay in view while the numbers move, if that leaves room for them.
      const name = node.querySelector("tbody td:first-child:not([colspan])");
      if (name) node.classList.toggle("stick",name.offsetWidth < node.clientWidth*.42);
    }
  }

  function locationBar() {
    pannable();
    const title = (visibleHeading || following.heading || following).title;
    const index = $("book-index").firstElementChild;
    if (index.dataset.title !== title) {
      index.dataset.title = title;
      index.replaceChildren(...typeset(title));
    }
    const at = following, name = at.section || title; // A paper counts through, so its section is enough.
    const strip = $("book-strip").firstElementChild, here = name + (at.mark ? " · " + at.mark : "");
    if (strip.dataset.here !== here) {
      strip.dataset.here = here;
      strip.replaceChildren(...typeset(name),here.slice(name.length));
      if (firstRead) { drawFirstRead(); composer(); } // It reads what is in view, also after scrolling beside the chat.
    }
  }

  function track() {
    if (!active() || !panel.clientHeight || arrived === panel.scrollTop) return;
    arrived = null;
    const area = readingArea(), line = area.top + Math.min(area.line,panel.scrollTop + 60); // At the start the first lines count.
    const visible = !diff && candidate() ? paragraphs.filter(p=>!p.node.hidden) : paragraphs;
    following = nearest(visible,line);
    visibleHeading = following.heading;
    const here = document.elementFromPoint(area.left + area.width/2,line);
    const chapter = here?.closest(".book-chapter");
    if (chapter && !chapter.contains(following.node))
      visibleHeading = blocks.get(chapter.querySelector("[data-block]").dataset.block);
    locationBar();
    remember();
  }

  function go(b, top = false) {
    if (!b) return;
    // Include the number above the text when navigating to a long paragraph.
    const r = (b.node.closest(".book-line") || b.node).getBoundingClientRect();
    const area = readingArea();
    const lift = top || r.height > .8*area.height ? 14 : area.line - r.height/2;
    panel.scrollTop += r.top - area.top - lift;
    showBars();
    // The destination counts as the place being read until the text moves, also when it is a short section.
    arrived = panel.scrollTop;
    const heading = b.kind === "heading";
    following = heading ? paragraphs.find(p => b.node.compareDocumentPosition(p.node) & Node.DOCUMENT_POSITION_FOLLOWING) || following : b;
    visibleHeading = heading ? b : b.heading;
    locationBar();
    remember();
  }

  // Show or hide the chat.
  function discuss(on, animate = true) {
    if (!active()) return;
    unfold(false);
    comments.finish();
    comments.fold();
    settle();
    if (!talking || split.matches) track(); // The text may have moved a moment ago.
    const from = talking, moving = animate && on !== from && !split.matches && !still() && $("composer").offsetWidth;
    const chat = moving && from && dock();
    if (chat) shell.classList.add("sliding");
    // The text keeps its place while its pane changes size. On a portrait monitor the pane gets shorter, so a change
    // under review moves back into view.
    const anchor = focus && on && split.matches && tall.matches ? blocks.get(focus.keys.values().next().value) : following;
    const place = () => anchor.node.getBoundingClientRect().top - panel.getBoundingClientRect().top, held = place();
    const review = $("book-actions").getBoundingClientRect();
    const oldWidth = panel.clientWidth, oldHeight = panel.clientHeight, opening = on && !from;
    // Keep the same line in the shared log when returning from the reader.
    if (!on && from) {
      input.blur();
      discussionOffset = stick ? null : $("scroll").scrollTop - $("log").offsetTop;
    }
    talking = on;
    if (split.matches) chatHidden = !on;
    arrange();
    showModels(false);
    drawButtons();
    remember();
    showBars();
    context(); locationBar(); comments.draw();
    if (panel.clientWidth !== oldWidth || (!paged.matches && panel.clientHeight !== oldHeight)) {
      if (anchor !== following || held > panel.clientHeight*.7) go(anchor);
      else { panel.scrollTop += place() - held; lastY = panel.scrollTop; track(); }
    }
    if (opening) {
      grow();
      stick = discussionOffset == null;
      foldLong();
      if (!stick) $("scroll").scrollTop = $("log").offsetTop + discussionOffset;
    }
    if (on) follow();
    if (moving) {
      morph(chat || dock(),on ? 0 : 1,review);
      glide(on ? 1 : 0);
    }
  }

  // Beside the chat the text is already in view. Only a covered page has to close the chat first.
  function uncover() {
    if (talking && !split.matches) discuss(false);
  }

  function jumpChange() {
    const k = Object.keys(candidate()?.revisions || {})[0];
    stop = 0;
    uncover();
    if (focus) go(blocks.get(k) || focus);
  }

  function nextPlace() {
    const keys = [...focus.keys];
    stop = (stop+1) % keys.length;
    uncover();
    go(blocks.get(keys[stop]));
  }

  // The chat stays when the text is closed. Its links open the text again.
  async function ready() {
    if (!active()) await open();
    return active();
  }

  function changeLink(change) {
    const link = action("View changes",() => view(change,link.dataset.outcome),"view-changes");
    link.dataset.change = change.id;
    link.title = change.book.label;
    return link;
  }

  // What became of each comment, below the answer to all of them. A single one needs no list: its link stands in
  // the closing row. The author thinks in comments, so a row shows its comment, not a paragraph.
  function answers(m) {
    const waiting = () => m.proposals.filter(p => pending.get(p.book.at)?.id === p.id).map(p => p.id);
    const several = m.answers.length > 1, number = id => m.answers.findIndex(a => a.id === id) + 1;
    const rows = several ? (m.proposals || []).map(p => [number(p.comments[0]),el("li",{},el("b",{},p.comments.map(number).join(", ")),
      el("span",{},(p.asked || "").replace(/\s+/g," ")),changeLink({...m,...p}))]) : [];
    for (const a of m.answers) if (a.note) rows.push([number(a.id),el("li",{},several ? el("b",{},number(a.id)) : null,el("span",{class:"bad"},a.note))]);
    if (!rows.length) return null;
    const every = m.proposals?.length > 1 && action("Accept all",async () => {
      const left = waiting();
      if (!left.length) return toast("These changes were already decided.");
      every.disabled = true;
      try {
        const {done,unfit} = await call("-review",{changes:left,accept:true});
        toast(count(done,"change") + " accepted." + (unfit ? " " + unfit + " overlapped with another change. " + (unfit > 1 ? "Their comments are" : "Its comment is") + " open again." : ""));
      } catch (error) { toast(error.message); }
      finally { every.disabled = !!room?.busy; }
    },"accept-all",true);
    return el("div",{class:"answers"},el("ol",{},...rows.sort((a,b) => a[0]-b[0]).map(r => r[1])),every || null);
  }

  function addRevision(row,message) {
    const link = changeLink(message);
    if (message.book.keys.length > 1 && !message.answers) {
      const count = editCount(message);
      link.title += " · " + count.textContent;
      row.append(count);
    }
    row.append(link);
  }

  // Match the exact proposal, including decisions made in another chat.
  // Keep the original note if this log doesn't contain that proposal.
  function showDecisions(records = shared?.history || room.messages) {
    let decided = false;
    for (const m of records) {
      if (m.who !== "system" || !m.proposal || !m.revisions) continue;
      const link = $("log").querySelector('.view-changes[data-change="' + m.proposal + '"]');
      if (!link) continue;
      $("message-" + m.id)?.remove();
      if (link.dataset.outcome) continue;
      const accepted = Object.keys(m.revisions).length > 0;
      const label = accepted ? "Accepted" : "Discarded";
      decided = true;
      link.dataset.outcome = label + " · " + clock(m.ts);
      link.classList.add(accepted ? "accepted" : "kept");
      link.replaceChildren(icon(accepted ? "approved" : "history"),label);
      link.title = "View changes · " + link.title + " · " + link.dataset.outcome;
      link.setAttribute("aria-label",label + " · View changes");
    }
    if (decided) for (const list of $("log").querySelectorAll(".answers:has(.accept-all)")) // For two changes or more.
      if (list.querySelectorAll(".view-changes:not([data-outcome])").length < 2) list.querySelector(".accept-all").remove();
  }

  async function view(message,outcome) {
    if (!active() && !await ready()) return;
    // A reply can be on screen a moment before the draft knows of it.
    if (!outcome && !shared?.history.some(h => h.id === message.id)) await sync(true);
    if (!outcome && pending.get(message.book.at)?.id === message.id) {
      return visit(message);
    }
    if (split.matches) go(message.book.keys.map(locate).find(Boolean));
    showPage(message.book.label);
    pages.append(el("p",{class:"hint"},outcome || "Earlier version"));
    showEdits(pages,message);
  }

  function editCount(message) {
    const values = Object.values(message.revisions);
    const count = values.reduce((n,t)=>n+(t ? t.split(/\n(?:[ \t]*\n)+/).length : 0),0);
    const label = message.book.keys.length === 1 ? message.book.label.split(" · ").at(-1)
      : values.length + " of " + message.book.keys.length + " edited";
    return el("span",{class:"hint"},label + (count !== values.length ? " → " + count + " ¶" : ""));
  }

  /* ---------- Editing by hand ---------- */

  // A paragraph opens in place, and its new words go straight to the working draft. No model and no chat is involved.
  // The words stand in one run. The host puts the line breaks of the source back.
  const typed = text => /(^|[^\\])%/.test(text) ? text : flat(text);

  const typedWords = () => hand.field.value !== hand.shown ? {was:hand.was,text:hand.field.value} : hand.older;

  function keepWords() {
    const words = new Map(unsaved), name = "unsaved-" + room.project, mine = hand && typedWords();
    if (mine) words.set(hand.b.key,mine);
    try { words.size ? localStorage.setItem(name,JSON.stringify([...words])) : localStorage.removeItem(name); } catch {}
  }

  // A paragraph that opens again after an update keeps its caret. On a touch screen the keyboard waits for a tap on
  // the word in question.
  function edit(b, again) {
    const caret = again ? again.caret : matchMedia("(hover: hover)").matches ? 0 : null;
    if (hand?.b === b) return hand.field.focus({preventScroll:true});
    const waiting = [...pending.values()].find(m => locate(m.book.at)?.keys.has(b.key));
    if (waiting) {
      visit(waiting);
      return toast("Accept or discard this change first.");
    }
    comments.finish();
    stopEditing(true);
    if (focus) choose(null);
    const was = current(b), kept = unsaved.get(b.key), shown = typed(was), fits = kept?.was === was;
    const field = el("textarea",{class:"by-hand",rows:1,spellcheck:true,autocomplete:"off","aria-label":"Text of " + b.label,value:fits ? kept.text : shown});
    const line = b.node.parentElement, save = action("",saveEdit);
    hand = {b,was,shown,field,line,save,older:fits ? null : kept};
    unsaved.delete(b.key);
    field.oninput = () => { fit(); nameSave(); keepWords(); };
    field.onkeydown = e => {
      if (e.isComposing) return;
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveEdit(); }
      if (e.key === "Escape") { e.stopPropagation(); if (field.value === shown) stopEditing(true); }
    };
    inPlace(line,() => {
      line.classList.add("editing");
      line.classList.remove("unsaved");
      line.firstElementChild.append(el("span",{class:"hand-acts"},action("Cancel",() => stopEditing()),save));
      line.append(field);
      if (kept && !fits) line.append(el("p",{class:"hint by-hand"},"Your unsaved words: ",kept.text));
      shell.classList.add("by-hand-open");
      nameSave();
      fit();
    });
    if (!again) { // The top bar comes back, and the line with the buttons stays in sight below it.
      const hidden = readingArea().top + 4 - line.getBoundingClientRect().top;
      if (hidden > 0) panel.scrollTop -= hidden;
    }
    showBars();
    if (caret != null) {
      field.focus({preventScroll:true});
      field.setSelectionRange(caret,caret);
    }
  }

  // Cancel and Save stand in the line of the number. The words keep their place on the screen when it grows for them.
  function inPlace(line, change) {
    const top = () => (line.querySelector("textarea") || line.querySelector(".book-para")).getBoundingClientRect().top;
    const before = top();
    change();
    panel.scrollTop += top() - before;
    lastY = panel.scrollTop;
  }

  function nameSave() {
    const cut = !hand.field.value.trim();
    hand.save.textContent = cut ? "Delete" : "Save";
    hand.save.className = cut ? "danger" : "primary";
    hand.save.disabled = !!hand.sending;
  }

  function fit() {
    if (!hand || CSS.supports("field-sizing","content")) return;
    const y = panel.scrollTop;
    hand.field.style.height = "auto";
    hand.field.style.height = hand.field.scrollHeight + "px";
    panel.scrollTop = y;
  }

  // Leaving for something else keeps the words. Cancel throws them away.
  function stopEditing(keep = false) {
    if (!hand) return;
    const {b,line} = hand, words = keep && typedWords();
    hand = null;
    if (words) unsaved.set(b.key,words);
    keepWords();
    inPlace(line,() => {
      line.classList.remove("editing");
      line.classList.toggle("unsaved",!!words);
      for (const node of line.querySelectorAll(".by-hand,.hand-acts")) node.remove();
      shell.classList.remove("by-hand-open");
    });
  }

  async function saveEdit() {
    const mine = hand;
    if (!mine || mine.sending) return;
    if (mine.field.value === mine.shown) return stopEditing();
    mine.sending = true;
    nameSave();
    try {
      await call("-edit",{path:mine.b.path,at:mine.b.key,was:mine.was,text:mine.field.value});
      await sync(true);
      if (hand === mine) stopEditing();
      unsaved.delete(mine.b.key);
      keepWords();
      blocks.get(mine.b.key)?.node.parentElement.classList.remove("unsaved");
    } catch (error) {
      mine.sending = false;
      if (hand === mine) nameSave();
      toast(error.message);
    }
  }

  function showEdits(container,m,scope = m.book) {
    // Older suggestions only recorded their parent proposal. Follow the actual
    // chain, not the most recent text in a different chat.
    const parent = m.proposal && shared.history.find(p => p.id === m.proposal);
    const by = m.hand ? "user" : m.who === "system" ? parent?.who : m.who;
    for (const [k,text] of Object.entries(m.revisions || {})) {
      if (m.book.at !== scope.at && !scope.keys.includes(k)) continue;
      const prior = m.previous?.[k] ?? parent?.revisions[k] ??
        shared.history.findLast(p => p.who === "system" && p.chat === (m.chat || room.id) &&
          p.ts < m.ts && k in p.revisions)?.revisions[k] ?? blocks.get(k)?.text;
      const line = el("p",{class:"history-prose","data-by":by || ""});
      if (/\n[ \t]*\n/.test(text)) line.append(...prose(text));
      else if (!prior || prior === text) line.append(...typeset(flat(text)));
      else if (!m.book.join && flat(prior) === flat(text)) line.append(changes(prior,text,typeset));
      else line.append(changes(flat(prior),flat(text),typeset));
      container.append(line);
    }
  }

  function fields() {
    return {path:focus.path, stamp:focus.stamp, at:focus.key, proposal:candidate()?.id};
  }

  async function decide(accept) {
    const m = candidate();
    // An unsent note is about this change, so stay here until it is sent or cleared.
    advance = input.value.trim() ? null : {id:m.id, index:reviews().indexOf(m)};
    for (const button of $("book-actions").querySelectorAll(".review-main button")) button.disabled = true;
    try {
      if (m.edits) await call("-review",{changes:[m.id],accept});
      else await call("-decision",{...fields(), accept});
      if (m.comments?.length && !accept) toast("Discarded. The comment is open again.");
    }
    catch (error) { advance = null; toast(error.message); paint(); }
  }

  // What is on screen, or the paragraphs given, if they are still there. "Here" in a message means these.
  function seen(keys) {
    const given = (keys || []).map(k => blocks.get(k) || aliases.get(k)).filter(b => b?.kind === "prose");
    if (given.length) return [given[0].key,given.at(-1).key];
    const {top,bottom} = readingArea(), foot = $("book-actions").hidden ? bottom : Math.min(bottom,$("book-actions").getBoundingClientRect().top);
    const visible = paragraphs.filter(b => {
      const box = b.node.getBoundingClientRect();
      return !b.node.hidden && box.bottom > top+8 && box.top < foot-8;
    });
    return [(visible[0] || following).key,(visible.at(-1) || following).key];
  }

  // A first read takes the section in view, up to the next heading.
  function section() {
    const own = paragraphs.filter(b => b.path === following.path && b.heading === following.heading);
    return own.length > 1 && rangeOf(own[0],own.at(-1)) || following;
  }

  async function read() {
    const scope = section(), agent = firstReader();
    if (!talking) discuss(true);
    await call("-turn",{path:scope.path,stamp:scope.stamp,at:scope.key,agent});
  }

  // During a review the message is a further wish for that change. Otherwise it goes with the comments, or alone.
  // What is said during a turn, or together with feedback, leaves both where they are.
  async function send({mode,text,...message}) {
    const alone = mode !== "ask" || room.busy || message.feedback, change = !alone && candidate(), ids = alone ? [] : change ?
      (change.comments || []).filter(id => room.comments.some(c => c.id === id)) : comments.attached().map(c => c.id);
    if (message.targets.length === 1 && (change || ids.length || message.feedback)) scribe = message.targets[0];
    const i = room.messages.findIndex(m => m.id === message.feedback); // It is about what was on screen for the question.
    const place = i >= 0 ? room.messages[i].book?.keys || room.messages.slice(0,i).findLast(m => m.who === "user")?.seen : change && [...focus.keys];
    await call("-send",{...message,mode,text,comments:ids,change:change ? change.id : undefined,seen:seen(place)});
    comments.sentOff(ids);
  }

  function navigate(b, top = false) {
    journal.close();
    uncover();
    const first = blocks.get(b.keys.values().next().value);
    if (top && first && first.node.offsetHeight < readingArea().line * .95) go(first);
    else go(b,top);
  }

  function index() {
    showPage("Contents");
    const list = el("nav",{class:"book-list"});
    // A single paper has no chapters to fold, so its sections come first.
    const single = headings[0].paper && headings.filter(h => !h.level).length === 1;
    let group = single && list;
    for (const h of headings) {
      if (single && !h.level) continue;
      const row = action(el("span",{},...typeset(h.label)), () => navigate(h,true));
      row.style.paddingInlineStart = (10+12*(h.level-!!single)) + "px";
      if (single && h.level === 1) row.classList.add("major");
      if (h === visibleHeading) row.setAttribute("aria-current","true");
      if (!h.level) {
        row.classList.add("major");
        const head = el("div",{class:"book-row"},row);
        group = el("div");
        if (headings.some(item => item.path === h.path && item.level > 0)) {
          const children = group;
          const toggle = action(icon("down"), () => {
            children.hidden = !children.hidden;
            toggle.setAttribute("aria-expanded",String(!children.hidden));
          },"book-expand");
          toggle.setAttribute("aria-label",h.title + " sections");
          children.hidden = visibleHeading?.path !== h.path;
          toggle.setAttribute("aria-expanded",String(!children.hidden));
          head.append(toggle);
        }
        list.append(head,group);
      } else group.append(row);
    }
    pages.append(list);
    list.querySelector('[aria-current]')?.scrollIntoView({block:"center"});
  }

  function search() {
    showPage("Search manuscript",null,true);
    const box = el("input",{type:"search",class:"book-query",placeholder:"Search text or headings", "aria-label":"Search text or headings"});
    const results = el("div",{class:"book-list"});
    function find() {
      results.replaceChildren();
      const query = flat(box.value).toLowerCase();
      if (!query) return;
      for (const b of blocks.values()) {
        const text = flat(b.kind==="heading" ? b.title : current(b));
        const i = text.toLowerCase().indexOf(query);
        if (i<0) continue;
        const row = action(el("small",{},b.label),() => navigate(b,b.kind==="heading"));
        row.append(text.slice(Math.max(0,i-34),i),el("mark",{},text.slice(i,i+query.length)),text.slice(i+query.length,i+query.length+64));
        results.append(row);
        if (results.childElementCount===60) break;
      }
      if (!results.childElementCount) results.append(el("p",{class:"hint"},"No matches."));
    }
    box.oninput = find;
    box.onkeydown = e => { if (!e.isComposing && e.key==="Enter") results.querySelector("button")?.click(); };
    pages.append(box,results);
    box.focus();
  }

  // About three lines, up to the end of a word.
  function sentence(text) {
    const part = notation.excerpt(text,200);
    return part.length < text.length ? part.replace(/\s+[^\s$]*$/,"") + "…" : part;
  }

  function zoom() {
    showPage("Text size");
    const sample = el("p",{class:"history-prose"},...typeset(sentence(flat(current(following || paragraphs[0])))));
    const set = n => {
      size = Math.max(-2,Math.min(8,n));
      article.style.setProperty("--adjust",size+"px");
      sample.style.fontSize = getComputedStyle(article).fontSize;
      go(following);
      remember();
    };
    sample.style.fontSize = getComputedStyle(article).fontSize;
    pages.append(sample);
    controls.append(action("A−",()=>set(size-2)),action("Reset",()=>set(0)),action("A+",()=>set(size+2)));
  }

  function timeline() {
    // Keep this chat's commentary, plus just the edits and decisions from other chats.
    return [...room.messages.filter(m => m.book).flatMap(m => [m,...(m.proposals || []).map(p => ({...m,text:"",proposals:null,...p}))]),
      ...shared.history.filter(m => m.chat !== room.id)]
      .filter(m => !shared.only || shared.only.includes(m.book.path)) // Another manuscript keeps its own drafts.
      .sort((a,b) => b.ts - a.ts);
  }

  // Accepted text and joined paragraphs lead back to the suggestion they came from.
  function author(m) {
    while (m && !speakers.some(([,seat]) => seat === m.who)) m = timeline().find(x => x.id === m.proposal);
    return m?.who;
  }

  // Someone who did not write the current wording reads it first.
  function firstReader() {
    const by = author([...section().keys].map(k => saved.get(k)).find(Boolean));
    return by ? speakers.find(([,seat]) => seat !== by)[1] : asked === BOTH ? partner : asked;
  }

  function origin(m) {
    return m.chat ? overview.threads.find(t => t.id === m.chat)?.title || m.title : room.title;
  }

  function menu() {
    menuPage = showPage("Shared draft · " + projectName(room));
    sync();
    const total = [...saved.keys()].filter(k => aliases.has(k) || blocks.get(k).aliases || current(blocks.get(k)) !== blocks.get(k).text).length;
    const copy = action("Copy accepted edits",() =>
      copyChecked(call("-copy",{}).then(r => r.text),"Copied. Paste into your project chat."),"primary");
    copy.disabled = !total;
    // A proposed join can cover multiple accepted paragraphs in a single row.
    if (total) tools.append(el("div",{class:"handoff-count"},count(total,"accepted paragraph"),
      pending.size ? " · Excludes pending" : null));
    controls.append(copy);
    const groups = new Map(["Pending","Accepted","Discussion","Source changed","Earlier"].map(tag=>[tag,[]]));
    const seen = new Set();
    const destinations = m => m.book.at === "comments" || m.edits && !pending.has(m.book.at) ? [] :
      m.book.layout ? Object.keys(m.revisions) : m.book.split || [m.book.at];
    for (const m of timeline()) for (const key of destinations(m)) {
      // List the new paragraphs instead of marking their superseded range as stale.
      if (m.book.layout) seen.add(m.book.at);
      const b = locate(key), at = b?.key || key;
      if (seen.has(at)) continue;
      seen.add(at);
      const proposal = pending.get(at);
      const accepted = saved.get(at) || m.book.keys.map(k => saved.get(k)).filter(Boolean).sort((a,b)=>b.ts-a.ts)[0];
      const source = proposal || accepted || m;
      const valid = !!b && (aliases.has(key) || m.book.split || m.book.layout || validScope((proposal || m).book));
      // An edit that is neither in the source nor able to reach it still needs attention.
      const lost = (shared.pending[at] && !pending.has(at)) || [...m.book.keys, ...Object.keys(m.revisions || {})].some(k => shared.saved[k] && !saved.has(k));
      const tag = !valid ? lost ? "Source changed" : "Earlier" : proposal ? "Pending" : accepted ? "Accepted" : "Discussion";
      const label = b?.label || m.book.label;
      const by = origin(source);
      const heading = el("span",{class:"draft-meta"},el("strong",{},label),
        proposal?.book.join ? el("span",{},"Join") : null,
        by && by !== room.title ? el("span",{},by) : null, stamp(source.ts));
      const link = action(heading,() => {
        if (!valid || b.deleted) return historyFor(m.book);
        if (!proposal) return navigate(b);
        journal.close();
        visit(proposal);
      });
      link.title = [label,by,clock(source.ts)].join(" · ");
      // Reflowed paragraphs share one decision. Preview each paragraph's own text.
      const cut = source.revisions?.[at] === "" && source.previous?.[at];
      const text = cut || (source.revisions?.[at] ?? (b?.kind === "prose" ? current(b) :
        Object.values(source.revisions || {}).find(Boolean)));
      if (text) link.append(el("small",{},el(cut ? "del" : "span",{},...typeset(notation.excerpt(flat(text),96)))));
      const scope = b?.aliases || m.book.layout ? {at,keys:[at],label} : m.book;
      const history = action("History",() => historyFor(scope));
      history.setAttribute("aria-label","History for " + label);
      const undo = b?.deleted && action("Restore", async () => {
        undo.disabled = true;
        try { await call("-restore",{path:b.path,stamp:b.stamp,at:b.key}); await sync(true); }
        catch (error) { toast(error.message); undo.disabled = false; }
      },"",true);
      undo?.setAttribute?.("aria-label","Restore " + label);
      groups.get(tag).push(el("div",{class:"book-row"},link,undo || null,history));
    }
    const list = el("div",{class:"draft-list"});
    for (const [tag,rows] of groups) {
      if (!rows.length) continue;
      const label = tag === "Pending" ? pending.size + " pending" : tag;
      list.append(el("section",{"data-draft":tag},el("h3",{},label), ...rows));
    }
    if (!list.childElementCount) list.append(el("p",{class:"hint"},"Your revisions and discussions will appear here."));
    pages.append(list,el("div",{class:"more-drafts"},
      action("Change manuscript",manuscriptForm),
      split.matches ? null : action("Leave manuscript",() => { journal.close(); close(); })));
  }

  function historyFor(scope) {
    if (page === menuPage) menuScroll = pages.scrollTop;
    const expanded = new Set(page === historyPage && scope === historyScope ?
      [...pages.querySelectorAll("details[open]")].map(d => d.dataset.entry) : []);
    historyScope = scope;
    historyPage = showPage(scope.label);
    const b = locate(scope.at);
    if (b?.aliases) scope = {...scope, at:b.key, keys:[b.key,...b.aliases]};
    for (const m of timeline()) {
      if (m.book.at !== scope.at && !scope.keys.includes(m.book.at) &&
          !scope.keys.some(k => m.book.keys.includes(k) || k in (m.revisions || {}))) continue;
      const label = m.who === "system" ? (m.hand ? "Edited by hand" : Object.keys(m.revisions || {}).length ? "Accepted" : "Kept original")
        : m.revisions ? (pending.get(m.book.at)?.id === m.id ? "Pending" : "Earlier suggestion") + " · " + speakerName(m)
        : speakerName(m);
      const heading = el("summary",{},el("span",{},el("strong",{},label),el("br"),origin(m) + " · " + clock(m.ts)));
      const entry = el("details",{class:"reference draft-history","data-entry":m.id,open:expanded.has(m.id)},heading);
      entry.ontoggle = () => {
        if (!entry.isConnected || !entry.open || entry.childElementCount > 1) return;
        if (m.text && m.who !== "system") {
          const quote = m.who !== "user" && quotation(m);
          if (quote) entry.append(quote);
          entry.append(markdown(m.text));
        }
        showEdits(entry,m,scope);
        if (entry.childElementCount === 1) entry.append(el("p",{},"The suggestion was dismissed."));
      };
      pages.append(entry);
    }
    controls.append(action("Back to drafts", () => { menu(); pages.scrollTop = menuScroll; }));
  }

  const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Where the message box and the logos in it sit while the chat is open.
  function dock() {
    const button = $("who"), logo = !!button.offsetWidth, logos = [...(logo ? button : $("stop").parentElement).querySelectorAll("svg")];
    return {box:input.closest(".entry").getBoundingClientRect(), icons:logos.filter(n => n.getClientRects().length).map(n => n.getBoundingClientRect()), logo, below:shell.getBoundingClientRect().bottom - $("scroll").getBoundingClientRect().bottom};
  }

  // Prepare the change between text (0) and chat (1). The logo of whoever answers carries the
  // message box with it, and lands in its lower row. Where the chat covers the text, it slides in like a sheet. It comes
  // from the left, where the arrow points and where it stands on a wide screen.
  function morph(chat, at, before) {
    shell.style.setProperty("--below",chat.below + "px");
    shell.classList.add("sliding");
    const both = asked === BOTH, [[seat],[other]] = speakers.toSorted((a,b) => (b[1] === asked) - (a[1] === asked));
    const bar = $("composer").getBoundingClientRect(), disc = seat.getBoundingClientRect(), actions = $("book-actions");
    const review = !actions.hidden && !split.matches && actions.getBoundingClientRect();
    const place = r => ({left:r.left-bar.left + "px", top:r.top-bar.top + "px", width:r.width + "px", height:r.height + "px"});
    const rim = review || {left:disc.left-3, top:disc.top-3, width:disc.width+6, height:disc.height+6};
    // Old controls are gone before new ones appear in the same place.
    const leaving = [{opacity:1},{opacity:0,offset:.5},{opacity:0}], arriving = [{opacity:0},{opacity:0,offset:.75},{opacity:1}];
    seat.classList.add("chosen");
    if (both) other.classList.add("chosen");
    const middle = r => [r.left+r.width/2,r.top+r.height/2];
    const travel = node => {
      const place = both && chat.icons.length > 1 ? speakers.findIndex(([n]) => n === node) : 0;
      const [x,y] = middle(node.getBoundingClientRect()), [left,top] = middle(chat.icons[place] || chat.box);
      return [node,{transform:"none", opacity:review ? 0 : 1}, // The review bar has no large logos.
        {transform:"translate(" + (left-x) + "px," + (top-y) + "px)", opacity:chat.logo && !both && $("who").dataset.seat === asked ? 1 : 0}];
    };
    const width = shell.clientWidth, steps = [
      [$("book-pill"),
        {...place(rim), borderRadius:review ? "18px" : "26px", background:review ? "var(--card)" : "var(--paper)",
          borderColor:review ? "var(--line)" : "transparent", boxShadow:"var(--float-shadow)"},
        {...place(chat.box), borderRadius:"26px", background:"var(--card)", borderColor:"var(--line)", boxShadow:"0 0 0 transparent"}],
      [$("book-shade"),{opacity:0},{opacity:1}],
      travel(seat),
      both ? travel(other) : [other,...(review ? [{opacity:0},{opacity:0}] : leaving)],
      [actions,...(split.matches && before?.width ? shifted(actions,before) : leaving)],
      [input,...arriving],
      [$("stop").parentElement,...(talking ? arriving : leaving)],
    ];
    if (talking) steps.push(...["first-read","reply-preview","book-line"].map(id => [$(id),...arriving]));
    if (paged.matches) {
      const move = (node, from, to) => steps.push([node,{transform:"translateX(" + from + "px)"},{transform:"translateX(" + to + "px)"}]);
      for (const node of [header,$("scroll")]) move(node,-width,0);
      move(panel,0,width/4);
    }
    motion = {at, moves:steps.map(([node,...frames]) => {
      const move = node.animate(frames,{duration:1000, fill:"both"});
      move.pause();
      return move;
    })};
    show(at);
  }

  // Beside the chat the review bar stays, and only travels with the text it belongs to.
  function shifted(node, before) {
    const now = node.getBoundingClientRect(), base = getComputedStyle(node).transform.replace("none","");
    const away = {transform:"translate(" + (before.left+before.width/2 - now.left-now.width/2) + "px," +
      (before.bottom-now.bottom) + "px) " + base}, here = {transform:base || "none"};
    return talking ? [away,here] : [here,away];
  }

  function show(at) {
    motion.at = at;
    for (const move of motion.moves) move.currentTime = at*1000;
  }

  // Finish the movement from wherever it is, quickly at first.
  function glide(end, done) {
    const run = motion, start = run.at, time = still() ? 0 : 140 + 140*Math.abs(end-start);
    run.done = done;
    let began;
    const step = now => {
      if (motion !== run) return;
      began ??= now;
      const t = time ? Math.min(1,(now-began)/time) : 1;
      if (t === 1) return settle();
      show(start + (end-start)*(1-(1-t)**3));
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function settle() {
    if (!motion) return;
    const {moves,done} = motion;
    motion = null;
    for (const move of moves) move.cancel();
    shell.classList.remove("sliding");
    for (const [seat] of speakers) seat.classList.remove("chosen");
    done?.();
  }

  // Swipe between the manuscript and its current discussion: right to the chat, left to the text, like pages that
  // lie side by side. Only the two reader buttons choose a different recipient for the author's note.
  function dragTo(dx) {
    if (!swipe.moving) {
      swipe.moving = true;
      if (swipe.opening) {
        discuss(true,false);
      }
      morph(dock(),swipe.opening ? 0 : 1);
    }
    show(Math.max(0,Math.min(1,(swipe.opening ? 0 : 1) + dx/shell.clientWidth)));
  }

  function release(start, commit) {
    const chat = start.opening === commit;
    glide(chat ? 1 : 0, () => {
      if (!chat) discuss(false,false);
    });
  }

  function cancelSwipe() {
    const start = swipe;
    swipe = null;
    if (start?.moving) release(start,false);
  }

  for (const pane of [panel,$("scroll")]) {
    pane.addEventListener("touchstart", e => {
      if (swipe) return cancelSwipe();
      if (motion || !active() || pane !== (talking ? $("scroll") : panel) || e.touches.length !== 1 ||
          !$("model-panel").hidden || journal.open ||
          e.target.closest("button:not(.book-image),a,summary,input,textarea,select,pre,.table,.tex-preview,.book-wide.pan")) return;
      const {clientX:x,clientY:y,identifier} = e.touches[0];
      if (x < 24 || x > innerWidth-24) return;
      swipe = {pane,opening:!talking,x,y,identifier,time:e.timeStamp,last:x,lastTime:e.timeStamp,speed:0};
    },{passive:true});
    pane.addEventListener("touchmove", e => {
      if (!swipe) return;
      const finger = e.touches[0], sign = swipe.opening ? 1 : -1;
      if (e.touches.length !== 1 || finger.identifier !== swipe.identifier) return cancelSwipe();
      const dx = finger.clientX-swipe.x, dy = finger.clientY-swipe.y;
      if (!swipe.moving && !swipe.across) {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
        if (Math.abs(dx) < Math.abs(dy)*1.5 || dx*sign < 0) { swipe = null; return; }
        swipe.across = true;
      }
      swipe.speed = (finger.clientX-swipe.last)*sign / Math.max(1,e.timeStamp-swipe.lastTime);
      swipe.last = finger.clientX;
      swipe.lastTime = e.timeStamp;
      if (paged.matches) dragTo(dx);
    },{passive:true});
    pane.addEventListener("touchcancel", cancelSwipe);
    pane.addEventListener("touchend", e => {
      const start = swipe, finger = e.changedTouches[0];
      swipe = null;
      if (!start?.across || !active()) return;
      if (e.cancelable) e.preventDefault();
      const far = (finger.clientX-start.x)*(start.opening ? 1 : -1);
      // A finger that rests before lifting is no longer a flick.
      const flick = start.speed > .35 && e.timeStamp-start.lastTime < 90;
      const commit = far > shell.clientWidth*.35 || (flick && far > 40);
      if (start.moving) release(start,commit);
      else if (far > 56) discuss(!talking);
    });
  }

  article.addEventListener("click", e => {
    const number = e.target.closest(".book-number");
    if (e.target.closest(".hand-acts")) return;
    if (number) return edit(blocks.get(number.nextElementSibling.dataset.block));
    if (e.target.closest(".by-hand")) return;
    if (hand && hand.field.value === hand.shown) stopEditing(true);
    if (!getSelection().isCollapsed) return;
    const node = e.target.closest(".book-para"), comment = node && comments.at(e.clientX,e.clientY,node);
    if (comment) {
      const change = pending.get("comment:" + comment.change);
      return comment.state === "changed" && change ? visit(change) : comments.open(comment);
    }
    // A tap elsewhere in the text puts the review away. The change keeps waiting.
    if (focus && !focus.keys.has(node?.dataset.block)) choose(null);
  });
  const comments = makeComments({active,locate,paragraphs,visit,split,still,call,
    inScope:path => paragraphs.some(b => b.path === path), wording:targetText,
    change:id => pending.get("comment:" + id),
    // The message is about something else for now: a first read, a plan, a debate, feedback or a change under review.
    aside:() => firstRead || currentMode !== "ask" || !!using() || !!candidate(), ready,
    release() { if (using()) quotes.delete(room.id); firstRead = false; currentMode = "ask"; drawComposer(); choose(null); },
    show(b, spot) {
      uncover();
      if (!spot) return go(b);
      const area = readingArea();
      if (spot.top < area.top+20 || spot.bottom > area.bottom-90) panel.scrollTop += spot.top - area.top - Math.min(area.line,area.height*.3);
    },
    redraw() { context(); composer(); }});
  document.addEventListener("selectionchange",() => { if (active() && !getSelection().isCollapsed) cancelSwipe(); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) sync(true); });
  $("book-strip").onclick = showBars;
  panel.addEventListener("scroll", () => {
    if (active()) slideBars();
    while (panning.length) panning[0].classList.remove("pan");
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(track,110);
  },{passive:true});
  new ResizeObserver(() => {
    if (!active() || !following) return;
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(track,120);
  }).observe(panel);
  // Reflow notes when the chat pane changes width.
  let inputWidth;
  new ResizeObserver(() => {
    if (active() && input.clientWidth !== inputWidth) {
      inputWidth = input.clientWidth;
      if (input.value) grow();
    }
  }).observe(input);
  $("chat-hide").onclick = () => active() ? discuss(false) : open(false);
  $("chat-show").onclick = () => discuss(true);
  $("book-index").onclick = index;
  $("book-size").onclick = zoom;
  $("book-find").onclick = search;
  $("book-menu").onclick = menu;
  $("book-exit").onclick = () => close();
  for (const [button,seat] of speakers) {
    button.append(face(seat));
    button.onclick = () => { ask(seat); discuss(true); };
  }
  return {active,talking:() => talking,open,close,arrange,sync,review,composer,about,writer,send,firstRead:read,addRevision,answers,showDecisions,setWriter,quoted,firstReader,
    uncover,comments,talk() { if (active() && !talking) discuss(true,false); },
    section:() => typeset((following.heading || following).title || shortLabel(following))};
}
