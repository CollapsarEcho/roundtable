"use strict";

// One continuous document. The paragraph at the reading line and the target
// of an editorial turn deliberately have separate lifetimes.
function makeReader() {
  const panel = $("book"), article = $("book-pages"), shell = panel.closest(".room"), header = shell.querySelector(".top");
  const input = $("text"), partner = "__partner__";
  const speakers = [[$("book-left"),partner],[$("book-right"),"gpt"]];
  // The round buttons float over the page, on a phone the header too, so they can slide away without
  // moving the text. Match --head and --row in style.css.
  const tablet = matchMedia("(min-width: 600px) and (min-height: 600px) and (hover: none) and (pointer: coarse)");
  const rowHeight = () => tablet.matches ? 62 : 45;
  const bars = () => rowHeight() + (narrow.matches && !beside() ? tablet.matches ? 68 : 55 : 0);
  const paged = matchMedia("(max-width: 599px), (max-width: 860px) and (max-height: 899px), (max-width: 1049px) and (orientation: landscape), " + handheld);
  // Text and chat are both visible: side by side, or one above the other on a portrait monitor.
  const split = matchMedia("(min-width: 1050px) and (orientation: landscape), " +
    "(min-width: 600px) and (min-height: 900px) and (orientation: portrait) and (hover: hover)");
  const beside = () => !!agent && split.matches;
  // The chat is the ordinary one, with its own header and message box. The passage a note is about sits
  // above the message box like a reply. The reader has its own bar. A wide screen shows both, a phone one
  // at a time.
  function arrange() {
    const apart = beside();
    shell.classList.toggle("apart",apart);
    $("chat-hide").title = apart ? "Hide chat" : "Back to text";
    $("chat-hide").setAttribute("aria-label",$("chat-hide").title);
    // Two panes on one screen open and close. Two pages follow each other, so arrows lead there and back.
    for (const [id,arrow] of [["chat-show","back"],["chat-hide","forward"]])
      $(id).querySelector("use").setAttribute("href","#i-" + (split.matches ? "panel" : arrow));
    // The cross closes a pane. With one page at a time the reader leads to the chat, and the quote there lets go of the text.
    $("book-exit").hidden = !split.matches;
    // An ordinary chat keeps the arrow once its manuscript has been read.
    shell.classList.toggle("has-text",!active() && !split.matches && !!room?.has_book && wasRead());
    if (agent) { if ($("book-context").nextElementSibling !== $("book-excerpt")) $("book-context").after($("book-excerpt")); }
    else if ($("book-excerpt").parentElement !== $("book-selection")) $("book-selection").append($("book-excerpt"));
    if (apart) { if ($("book-actions").parentElement !== shell) $("composer").before($("book-actions")); }
    else if ($("book-pill").nextElementSibling !== $("book-actions")) $("book-pill").after($("book-actions"));
  }
  function wasRead() {
    try { if (localStorage.getItem("reading-" + room.id)) return true; } catch {}
    return room.messages.some(m => m.book);
  }
  split.addEventListener("change",() => { arrange(); if (active() && focus) { context(); locationBar(); } });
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
    const line = following || focus, top = line?.node.getBoundingClientRect().top;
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
    return 100*(tall.matches ? (chat.bottom-header-e.clientY)/(chat.bottom-header-text.top-rowHeight()) : (e.clientX-room.left)/room.width);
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
  let discussionOffset, lastAgent, chatHidden, swipe, motion, advance, lastY = 0, travel = 0;
  const changedNote = "This text changed. Tap the paragraph or select words again before sending.";
  const blocks = new Map(), aliases = new Map(), paragraphs = [], headings = [];
  const locate = key => blocks.get(key) || aliases.get(key) || restoreRange(key);
  const saved = new Map(), pending = new Map(), draftsByRoom = new Map();
  let focus, pinned, span, agent, following, diff, generation = 0, scrollTimer, size;
  let visibleHeading, shared, menuPage, historyPage, historyScope, menuScroll, fetching, reselect, rangeStart;
  const feedbackNotes = new Map();
  const active = () => currentMode === "book";
  // The review bar can wrap or move between the manuscript and the composer.
  new ResizeObserver(([entry]) => {
    $("toast").style.setProperty("--review-height", entry.target.offsetHeight + "px");
    placeFloats();
  }).observe($("book-actions"), {box:"border-box"});
  // Dragging the line or changing the message box moves the notice with its side.
  for (const node of [panel,$("composer")]) new ResizeObserver(() => { if (!$("toast").hidden) placeFloats(); }).observe(node);
  arrange();
  const flat = s => s.replace(/\s+/g," ").trim();
  const base = () => room.messages.findLast(m => m.book)?.id;
  const current = b => saved.get(b.key)?.revisions[b.key] ?? b.baseline ?? b.text;
  const candidate = () => pending.get(focus?.key);
  const pendingIn = (target, except) => [...pending.values()].find(m =>
    m !== except && m.book.keys.some(k => target.keys.has(k)));
  const nextTap = "Tap the last paragraph";
  const rangeHint = "Tap the last paragraph or cancel the range before sending.";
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
    if ((agent && !split.matches) || rangeStart || span) return showBars();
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
    choose(locate(m.book.at),true);
    jumpChange();
  }

  function turn(by) {
    const list = reviews(), i = list.indexOf(candidate());
    visit(list[(i + by + list.length) % list.length]);
  }

  async function review() {
    if (!active()) await open(false);
    if (!active()) return;
    clearRange();
    await sync();
    if (!active()) return;
    const [first] = reviews();
    if (first) visit(first);
    else toast("No changes to review.");
  }

  function remember() {
    if (!active() || !focus) return;
    try {
      localStorage.setItem("reading-" + room.id, JSON.stringify({
        at:focus.key, pin:pinned, seen:following?.key, size, lastAgent, chatHidden
      }));
    } catch {}
  }

  function close(switching = false) {
    ++generation;
    if (!active()) return;
    if (motion) { motion.done = null; settle(); }
    clearTimeout(scrollTimer);
    remember();
    if (!switching) localFlag("book-" + room.id, false);
    if (input.value) draftsByRoom.set(room.id, {text:input.value, at:focus.key, span, agent, base:base(),
      version:reselect ? undefined : shared.version});
    else draftsByRoom.delete(room.id);
    input.value = drafts.get(room.id) || "";
    currentMode = "ask";
    shell.classList.remove("book-view","discuss","bars-away","reviewing");
    discussionOffset = swipe = advance = null;
    showModels(false);
    for (const id of ["book-switch","book-model"]) $(id)?.remove();
    $("send").removeAttribute("data-agent");
    $("send-error").textContent = "";
    article.replaceChildren();
    $("book-context").replaceChildren();
    blocks.clear(); aliases.clear(); saved.clear(); pending.clear();
    feedbackNotes.clear();
    paragraphs.length = headings.length = 0;
    focus = following = span = agent = visibleHeading = shared = fetching = reselect = rangeStart = null;
    arrange();
    if (!switching) {
      stick = true;
      drawRoom(); grow();
    }
  }

  async function open(chat = true) {
    if (active()) return;
    const token = ++generation, id = room.id;
    input.blur();
    const fallback = () => {
      localFlag("book-" + id, false);
      if (chosen) manuscriptForm(true);
      else openPassage();
    };
    let chosen = false;
    let data;
    try {
      [data] = await Promise.all([call("", {}), notation.load()]);
    } catch (error) {
      if (token === generation) { toast(error.message); fallback(); }
      return;
    }
    if (token !== generation || room?.id !== id) return;
    const {chapters, drafts:initial} = data;
    if (!chapters.some(ch => ch.blocks.some(b => b.kind === "prose"))) {
      chosen = !!initial.only;
      if (chosen) toast("No paragraphs found in this file. Choose another one.");
      return fallback();
    }
    if (input.value) drafts.set(id,input.value);
    else drafts.delete(id);
    input.value = "";
    quotes.delete(id);
    localFlag("revise-" + id, false);
    localFlag("book-" + id, true);
    let pos = {};
    try { pos = JSON.parse(localStorage.getItem("reading-" + id)) || {}; } catch {}
    lastAgent = pos.lastAgent === partner ? partner : "gpt";
    currentMode = "book";
    notation.configure(data);
    shell.classList.add("book-view");
    arrange();
    $("paper").hidden = true;
    diff = true;
    size = Number(pos.size) || 0;
    article.style.setProperty("--adjust", size + "px");
    build(chapters);
    const draft = draftsByRoom.get(id);
    const restore = draft && locate(draft.at)?.key === draft.at && draft.base === base() && draft.version === initial.version;
    const first = paragraphs.find(b => b.path.endsWith("/introduction.tex")) || paragraphs[0];
    const dest = locate(restore ? draft.at : pos.at);
    focus = dest?.keys?.size ? dest : first;
    pinned = !!(dest && (restore || pos.pin));
    if (restore) { input.value = draft.text; span = draft.span; }
    applyDraft(initial);
    sync();
    drawRoom(); grow();
    // The reader opens next to the chat, unless the author hid it there last time.
    chatHidden = !!pos.chatHidden;
    if (chat && !restore && !chatHidden && split.matches) {
      const kept = pinned;
      discuss(lastAgent,false);
      if (!kept) choose(focus,false);
    }
    const where = locate(pos.seen) || focus;
    const start = pos.seen ? where : headings.find(h => h.path === first.path);
    go(start, !pos.seen);
    if (restore && draft.agent && (chat || split.matches)) discuss(draft.agent,false);
    if (draft && !restore) {
      showPage("Unsent note");
      pages.append(el("p", {}, "The draft or discussion changed. Check the selection before using this note."),el("p",{},draft.text));
      controls.append(action("Copy note", () => copyText(draft.text, "Note")));
    } else if (Object.keys(initial.saved).some(k => !locate(k)) || Object.keys(initial.pending).length !== pending.size) {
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
          b.node = el("h" + (1 + b.level),{},
            el("button",{type:"button",class:"chapter-title"},b.tag && el("small",{},b.tag),...typeset(b.title)));
        } else {
          b.heading = stack.at(-1);
          b.mark = b.caption == null ? "¶" + b.number : b.number; // Figure 2.1
          b.label = (b.heading?.tag ? "§ " + b.heading.tag : b.section || ch.title) + " · " + b.mark;
          for (const key of b.aliases || []) if (!aliases.has(key)) aliases.set(key,b);
          b.keys.add(b.key);
          b.node = el("p",{class:"book-para"});
          if (b.deleted) continue; // Listed in Drafts, no longer part of the text.
          stack.forEach(h => h.keys.add(b.key));
          paragraphs.push(b);
        }
        b.node.dataset.block = b.key;
        if (b.kind === "prose") {
          // Keep the number out of the paragraph's selectable text and TeX offsets.
          const number = el("button",{type:"button",class:"book-number","data-number":b.mark,
            "aria-label":"Select " + (b.caption == null ? "paragraph " : "") + b.number + " as a range endpoint",
            title:"Select a range by tapping the first and last paragraph numbers"});
          // A caption works like any paragraph. It only looks different and stays with its figure.
          const place = b.caption == null ? el("div") : places[b.caption] || el("figcaption",{class:"book-float"});
          place.classList.add("book-line");
          place.replaceChildren(number,b.node);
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
    if (changed && diff && /\n[ \t]*\n/.test(proposed))
      b.node.replaceChildren(changes(text, proposed, prose));
    else if (changed && diff && (candidate()?.book.join || flat(text) !== flat(proposed)))
      b.node.replaceChildren(changes(flat(text), flat(proposed), typeset));
    else if (changed && diff) b.node.replaceChildren(changes(text, proposed, typeset));
    else b.node.replaceChildren(...prose(proposed));
    b.node.classList.toggle("confirmed",saved.has(b.key));
  }

  function rangeOf(a, b) {
    if (a?.kind !== "prose" || b?.kind !== "prose" || a.path !== b.path || a === b) return;
    let start = paragraphs.indexOf(a), end = paragraphs.indexOf(b);
    if (start > end) [start,end] = [end,start];
    const group = paragraphs.slice(start,end+1), first = group[0], last = group.at(-1);
    const key = "range:" + first.key + ":" + last.key;
    const label = first.label + "–" + last.mark;
    return {key, label, kind:"range", node:first.node, path:first.path, stamp:first.stamp, heading:first.heading,
      keys:new Set(group.map(p=>p.key)), joinable:group.slice(1).every(p=>p.gap)};
  }

  function restoreRange(key) {
    if (key?.startsWith("range:")) {
      const [,start,end] = key.split(":");
      const a = blocks.get(start) || aliases.get(start), b = blocks.get(end) || aliases.get(end);
      return a === b ? a : rangeOf(a,b);
    }
  }

  function validScope({at,keys}) {
    const here = locate(at)?.keys;
    return here?.size === keys.length && [...here].every((k,i) => k === keys[i]);
  }

  function applyDraft(next) {
    const previous = shared, oldProposal = candidate()?.id, oldFocus = focus;
    const structural = next.chapters;
    let offset;
    if (structural) {
      // Paragraphs can coalesce or separate on another device. Follow the
      // source keys, preserving scroll position and unsent notes.
      offset = following?.node.getBoundingClientRect().top;
      const near = b => !b?.deleted ? b : paragraphs.find(p => p.path === b.path && p.line > b.line) ||
        paragraphs.findLast(p => p.path === b.path);
      const restore = b => b && near(locate(b.key) || locate(b.aliases?.[0]) ||
        (b.kind === "prose" && paragraphs.find(p => p.path === b.path && flat(p.text) === flat(current(b)))));
      build(structural);
      rangeStart = null;
      following = restore(following);
      focus = restore(focus) || following || paragraphs[0];
      following ||= focus;
      visibleHeading = following.heading;
      delete next.chapters;
    }
    if (previous) showDecisions(next.history);
    if (next.append) next.history = previous.history.concat(next.history);
    shared = next;
    const versions = new Map(next.history.map(m => [m.id,m]));
    saved.clear(); pending.clear();
    for (const [k,id] of Object.entries(next.saved)) if (locate(k)) saved.set(k,versions.get(id));
    for (const [k,id] of Object.entries(next.pending)) {
      const m = versions.get(id);
      if (validScope(m.book)) pending.set(k,m);
    }
    $("book-count").hidden = !pending.size;
    $("book-count").textContent = String(pending.size);
    $("book-menu").setAttribute("aria-label","Drafts & handoff, " + pending.size + " pending");
    refreshRecovery();
    // Keep the reading position, selected words and preview for unrelated edits.
    const changed = k => previous?.saved[k] !== next.saved[k];
    const affected = oldFocus.key !== focus.key || oldProposal !== candidate()?.id ||
      oldFocus.keys.size !== focus.keys.size || [...focus.keys].some(k=>!oldFocus.keys.has(k) || changed(k));
    if (previous && affected) {
      clearRange();
      if (input.value.trim() && !sending.has(room.id)) {
        reselect = true;
        $("send-error").textContent = changedNote;
      } else if (span) toast("This text changed. Check the selection before sending.");
      span = null;
      diff = true;
    }
    for (const b of paragraphs) {
      if (!previous || structural || changed(b.key) || (affected && focus.keys.has(b.key))) render(b);
    }
    if (offset != null) {
      panel.scrollTop += following.node.getBoundingClientRect().top - offset;
      lastY = panel.scrollTop;
    }
    paint();
    // After a decision, continue with the change that took its place in the list.
    if (advance && ![...pending.values()].some(m => m.id === advance.id)) {
      const list = reviews(), next = list[advance.index] || list[0];
      advance = null;
      if (next && (!agent || split.matches)) visit(next);
    }
    if (journal.open && (page === menuPage || page === historyPage)) {
      const y = pages.scrollTop;
      if (page === menuPage) menu();
      else historyFor(historyScope);
      pages.scrollTop = y;
    }
  }

  async function sync(force = false) {
    if (!active() || fetching || (!force && room.draft_version === shared.version)) return;
    const token = generation;
    fetching = true;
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
      if (token === generation) fetching = false;
    }
  }

  function mark(b, on) {
    b?.keys.forEach(k => {
      const node = blocks.get(k).node;
      node.classList.toggle("in-scope",on);
      node.classList.toggle("fixed",on && (pinned || !!rangeStart));
    });
  }

  function choose(b, lock, range = null) {
    if (!b?.keys?.size) return;
    clearRange();
    if (lock && reselect) {
      reselect = false;
      $("send-error").textContent = "";
    }
    if (focus !== b) {
      const old = focus, preview = candidate();
      mark(old,false);
      focus = b;
      diff = true;
      if (preview) old.keys.forEach(k => render(blocks.get(k)));
      if (candidate()) b.keys.forEach(k => render(blocks.get(k)));
    }
    pinned = lock;
    span = range;
    paint();
    remember();
  }

  function context() {
    if (!agent) return;
    // Keep older messages in place when the excerpt above the log changes height.
    const scroll = $("scroll"), log = $("log");
    const offset = !stick ? scroll.scrollTop - log.offsetTop : 0;
    const first = blocks.get(focus.keys.values().next().value);
    const excerpt = flat(targetText(first));
    const preview = notation.excerpt(excerpt,200);
    const trial = action(NAMES[firstReader()] + " · First read", () => send("",true).catch(error=>toast(error.message)),"",true);
    trial.title = "Read only this selection, without earlier discussion";
    trial.classList.add("first-read");
    $("book-context").replaceChildren(
      action(el("span",{},el("strong",{},focus.label),...typeset(preview)),showText,"quote"), trial);
    if (!split.matches) $("book-context").append(el("button",{type:"button",id:"book-leave",title:"Leave manuscript",
      "aria-label":"Leave manuscript",onclick:() => close()},icon("close")));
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

  function composer() {
    if (!active()) return;
    input.placeholder = agent ? "Ask or revise with " + NAMES[agent] + "…" : "";
    const send = $("send"), hasText = !!input.value.trim();
    send.hidden = !agent || !!room.busy || !hasText;
    if (agent) {
      send.dataset.agent = agent;
      send.setAttribute("aria-label",send.title = "Send to " + NAMES[agent]);
      $("book-model").hidden = !!room.busy || hasText;
      if ($("book-model").hidden) unfold(false);
    }
    for (const button of $("book-actions").querySelectorAll("[data-idle]")) button.disabled = !!room.busy;
  }

  function paint() {
    mark(rangeStart || focus,true);
    const excerptBar = $("book-excerpt");
    excerptBar.hidden = !!rangeStart || !span;
    if (excerptBar.hidden) {
      excerptBar.firstElementChild.replaceChildren();
    } else {
      const excerpt = flat([...targetText(focus)].slice(...span).join(""));
      const preview = notation.excerpt(excerpt,160);
      excerptBar.firstElementChild.replaceChildren("Only “",...typeset(preview),preview.length < excerpt.length ? "…”" : "”");
    }
    const proposal = candidate(), area = $("book-actions");
    area.replaceChildren();
    area.hidden = !!rangeStart || !proposal || !!span;
    if (!area.hidden) {
      const list = reviews(), place = action(el("span",{},
        (list.length > 1 ? list.indexOf(proposal)+1 + " of " + list.length + " · " : "") + focus.label.split(" · ").at(-1)),
        jumpChange,"review-place");
      place.title = "Return to this change";
      // Worth the space only when some selected paragraphs stay as they are, or their number changes.
      const edited = editCount(proposal), all = proposal.book.keys.length;
      if (focus.keys.size > 1 && edited.textContent !== all + " of " + all + " edited") place.firstElementChild.append(" · ",edited);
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
      area.append(...reviewBar(by, () => discuss(by), [place,
        // A deletion has nothing left to preview.
        Object.values(proposal.revisions).some(Boolean) ? viewSwitch(diff,show) : null,
        list.length > 1 ? go("left",-1,"Previous change") : null,
        list.length > 1 ? go("right",1,"Next change") : null],
        discard, action("Accept", () => decide(true),"primary",true)));
    }
    context(); locationBar(); composer();
    if (agent) follow();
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
    const area = readingArea(), pos = focus.node.getBoundingClientRect();
    // A long selection is still on screen after its opening paragraph scrolls past.
    const last = focus.keys.size > 1 && [...focus.keys].findLast(k => !blocks.get(k).node.hidden);
    const bottom = last ? blocks.get(last).node.getBoundingClientRect().bottom : pos.bottom;
    const away = (bottom < area.top || pos.top > area.bottom);
    const prefix = !pinned ? "Reading" : away ?
      (bottom < area.top ? "↑ Back to" : "↓ Back to") : candidate()?.book.join ? "Join" : "Pinned";
    const jump = $("book-back");
    jump.classList.toggle("returning", !rangeStart && pinned && away);
    const position = el("span", {class:pinned || rangeStart ? "pinned" : ""},rangeStart ? rangeStart.mark : prefix);
    const target = rangeStart ? "Tap last paragraph" : focus.label;
    jump.replaceChildren(icon(bottom < area.top ? "above" : "below",false),position, " ", el("strong",{},target));
    jump.title = rangeStart ? "Return to " + rangeStart.mark : "Return to " + focus.label;
    if (!rangeStart && candidate() && focus.keys.size > 1) jump.append(" ",editCount(candidate()));
    $("book-range").replaceChildren(icon(rangeStart ? "number" : "select",false),rangeStart ? "By number…" : "Selection");
    $("book-pin").replaceChildren(icon(rangeStart ? "close" : "pin",false),rangeStart ? "Cancel" : pinned ? "Unpin" : "Pin");
    $("book-pin").setAttribute("aria-pressed", String(pinned));
    // The review bar names the change. Keep the way back once the change scrolls off.
    // At the very top the selection row stays, so that no empty strip is left under the header.
    shell.classList.toggle("reviewing", !$("book-actions").hidden && !away && (!agent || split.matches) && panel.scrollTop >= rowHeight());
    const title = (visibleHeading || focus.heading || focus).title;
    const index = $("book-index").firstElementChild;
    if (index.dataset.title !== title) {
      index.dataset.title = title;
      index.replaceChildren(...typeset(title));
    }
    const at = following || focus, name = at.section || title; // A paper counts through, so its section is enough.
    const strip = $("book-strip").firstElementChild, here = name + (at.mark ? " · " + at.mark : "");
    if (strip.dataset.here !== here) {
      strip.dataset.here = here;
      strip.replaceChildren(...typeset(name),here.slice(name.length));
    }
  }

  function track() {
    if (!active() || !panel.clientHeight) return;
    const area = readingArea();
    const visible = !diff && candidate() ? paragraphs.filter(p=>!p.node.hidden) : paragraphs;
    following = nearest(visible,area.top + area.line);
    visibleHeading = following.heading;
    const here = document.elementFromPoint(area.left + area.width/2, area.top + area.line);
    const chapter = here?.closest(".book-chapter");
    if (chapter && !chapter.contains(following.node))
      visibleHeading = blocks.get(chapter.querySelector("[data-block]").dataset.block);
    if (!pinned && !rangeStart && focus !== following) choose(following,false);
    else { locationBar(); remember(); }
  }

  function go(b, top = false) {
    if (!b) return;
    // Include the number above the text when navigating to a long paragraph.
    const r = (b.node.closest(".book-line") || b.node).getBoundingClientRect();
    const area = readingArea();
    const lift = top || r.height > .8*area.height ? 14 : area.line - r.height/2;
    panel.scrollTop += r.top - area.top - lift;
    if (!$("book-actions").hidden) panel.scrollTop = Math.max(panel.scrollTop,rowHeight());
    showBars();
    track();
  }

  // The logo opens into a strip with both speakers. It is only there while the message box is empty.
  function unfold(open) {
    $("book-switch")?.remove();
    const logo = $("book-model");
    logo?.setAttribute("aria-expanded",String(open));
    if (!open || !logo) return;
    const other = speakers.find(([,seat]) => seat !== agent)[1], label = "Switch to " + NAMES[other];
    const pick = el("button",{type:"button",class:"face " + other,title:label,"aria-label":label,onclick:() => {
      const keyboard = pick === document.activeElement;
      discuss(other,false);
      if (keyboard) $("book-model").focus({preventScroll:true});
    }},...face(other).childNodes);
    logo.before(el("div",{id:"book-switch"},pick));
  }

  function discuss(who, animate = true) {
    if (!active()) return;
    unfold(false);
    settle();
    const from = agent, moving = animate && !!who !== !!from && !split.matches && !still() && $("composer").offsetWidth;
    const chat = moving && from && dock();
    if (chat) shell.classList.add("sliding");
    if (who && !pinned) choose(focus,true);
    // On a portrait monitor the text pane gets shorter. Keep the discussed paragraph in it.
    const stacked = split.matches && tall.matches;
    const anchor = span || (who && stacked) ? focus : following || focus;
    const review = $("book-actions").getBoundingClientRect();
    const oldWidth = panel.clientWidth, oldHeight = panel.clientHeight, opening = who && !agent;
    // Keep the same line in the shared log when returning from the reader.
    if (!who && agent) {
      input.blur();
      discussionOffset = stick ? null : $("scroll").scrollTop - $("log").offsetTop;
    }
    agent = who;
    if (split.matches) chatHidden = !who;
    shell.classList.toggle("discuss",!!who);
    arrange();
    showModels(false);
    $("book-model")?.remove();
    if (who) {
      lastAgent = who;
      remember();
      const label = "Chatting with " + NAMES[who] + ". Switch partner";
      const logo = el("button",{type:"button",id:"book-model",class:"face " + who,title:label,"aria-label":label,
        "aria-expanded":"false",onclick:() => unfold(!$("book-switch"))},...face(who).childNodes);
      $("stop").after(logo);
    }
    showBars();
    context(); locationBar(); composer();
    if (panel.clientWidth !== oldWidth || (!paged.matches && panel.clientHeight !== oldHeight)) go(anchor);
    if (opening) {
      grow();
      stick = discussionOffset == null;
      foldLong();
      if (!stick) $("scroll").scrollTop = $("log").offsetTop + discussionOffset;
    }
    if (who) follow();
    else remember();
    if (moving) {
      morph(chat || dock(),who || from,who ? 0 : 1,review);
      glide(who ? 1 : 0);
    }
  }

  // Beside the chat the text is already in view. Only a covered page has to close the chat first.
  function uncover() {
    if (agent && !split.matches) discuss(null);
  }

  function showText() {
    uncover();
    go(rangeStart || focus,focus.kind==="heading");
  }

  function jumpChange() {
    const k = Object.keys(candidate()?.revisions || {})[0];
    uncover();
    go(blocks.get(k) || focus);
  }

  function addRevision(row,message) {
    const link = action("View changes", () => view(message,link.dataset.outcome),"view-changes");
    link.title = message.book.label;
    if (message.book.keys.length > 1) {
      const count = editCount(message);
      link.title += " · " + count.textContent;
      row.append(count);
    }
    row.append(link);
  }

  // Match the exact proposal, including decisions made in another chat.
  // Keep the original note if this log doesn't contain that proposal.
  function showDecisions(records = shared.history) {
    for (const m of records) {
      if (m.who !== "system" || !m.proposal || !m.revisions) continue;
      const link = $("message-" + m.proposal)?.querySelector(".book-response .view-changes");
      if (!link) continue;
      $("message-" + m.id)?.remove();
      if (link.dataset.outcome) continue;
      const accepted = Object.keys(m.revisions).length > 0;
      const label = accepted ? "Accepted" : "Discarded";
      link.dataset.outcome = label + " · " + clock(m.ts);
      link.classList.add(accepted ? "accepted" : "kept");
      link.replaceChildren(icon(accepted ? "approved" : "history"),label);
      link.title = "View changes · " + link.title + " · " + link.dataset.outcome;
      link.setAttribute("aria-label",label + " · View changes");
    }
  }

  function view(message,outcome) {
    if (!outcome && pending.get(message.book.at)?.id === message.id) {
      choose(locate(message.book.at),true);
      jumpChange();
      return;
    }
    if (split.matches) go(locate(message.book.at));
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

  function reviseRange(message) {
    if (!active()) return;
    const writer = agent || lastAgent; // The chat that is open does the editing.
    if (message && room.busy) return toast("Wait for this turn to finish.");
    if (message && input.value.trim()) return toast("Finish your note before starting a range revision.");
    const scope = message?.book || rangeStart || focus;
    const keys = [...scope.keys];
    const items = paragraphs.filter(b=>b.path === scope.path);
    const first = locate(keys[0]), last = locate(keys.at(-1));
    if (!items.includes(first) || !items.includes(last)) return toast("The source changed. Select the current text.");
    const token = generation, version = shared.version, pageId = showPage(message ? "Use feedback" : "Selection");
    const start = el("select",{"aria-label":"First paragraph"});
    const end = el("select",{"aria-label":"Last paragraph"});
    if (!message) end.add(new Option("Choose last paragraph…",""));
    for (const b of items) {
      const label = b.mark + "  " + flat(b.node.textContent).slice(0,68);
      for (const box of [start,end]) box.add(new Option(label,b.key));
    }
    start.value = first.key;
    end.value = message || first !== last ? last.key : "";
    const summary = el("p",{class:"hint",role:"status"});
    const chapter = headings.find(h=>h.path===scope.path)?.title || scope.label;
    pages.append(el("strong",{class:"selection-title"},chapter));
    if (message) {
      const excerpt = message.text.trim().split(/\n\s*\n/)[0];
      pages.append(el("blockquote",{class:"book-quote reply-excerpt"},markdown(excerpt.slice(0,160)+(excerpt.length>160?"…":""))));
    }
    pages.append(el("div",{class:"paragraphs"},el("label",{},"From",start),el("label",{},"Through",end)),summary);
    const note = el("textarea",{class:"instructions",rows:"3","aria-label":"Revision instructions",
      placeholder:"Optional instructions for " + NAMES[writer] + "…"});
    if (message) {
      note.value = feedbackNotes.get(message.id) || "";
      pages.append(note,el("p",{class:"hint"},NAMES[writer] + " will use this reply and the latest draft. Review all changes before accepting."));
    }
    const currentTools = !message && !rangeStart && selectionTools(scope,version);
    let target, proposal;
    const draft = action(message ? "Draft with " + NAMES[writer] : "Select range",async()=>{
      if (version !== shared.version || token !== generation)
        return notice.textContent = "The draft changed. Reopen the range to check the latest text.";
      if (!message) {
        journal.close();
        getSelection().removeAllRanges();
        choose(target,true);
        showText();
        return;
      }
      const selected = target;
      draft.disabled = true;
      try {
        const text = "Revise the selected text using this feedback. Reorganize paragraphs as needed and keep what already works." +
          (note.value.trim() ? "\nAdditional instructions take priority\n" + note.value.trim() : "");
        await call("-turn",{path:target.path,stamp:target.stamp,at:target.key,proposal:proposal?.id,
          draft:version,agent:writer,stage:"rewrite",text,feedback:message.id});
        if (token !== generation || page !== pageId || !journal.open) return;
        feedbackNotes.delete(message.id);
        journal.close();
        choose(selected,true);
        discuss(writer);
        stick = true;
        follow();
      } catch (error) { notice.textContent = error.message; draft.disabled = false; }
    },"primary");
    function update() {
      const a = items[start.selectedIndex], b = items.find(item=>item.key === end.value);
      target = !b ? null : a === b ? a : rangeOf(a,b);
      proposal = pending.get(target?.key);
      const overlap = message && target && pendingIn(target,proposal);
      const reversed = b && items.indexOf(a) > items.indexOf(b);
      summary.textContent = reversed ? "" : !target ? "Or tap the first and last ¶ numbers in the text." : target.label + " · " + count(target.keys.size,"paragraph");
      if (currentTools) {
        // Keep the controls in place while the native phone picker closes.
        // The tools still apply to the original selection until the range is confirmed.
        currentTools.inert = a !== first || (b || a) !== last;
        draft.hidden = !b;
      }
      notice.textContent = reversed ? "Choose an end after the start." :
        overlap ? "Review the pending change in " + overlap.book.label + " first, or adjust the range." : "";
      draft.disabled = !target || !!notice.textContent;
      if (message) {
        const review = action("Review pending", () => {
          if (version !== shared.version || token !== generation)
            return notice.textContent = "The draft changed. Reopen Use feedback to check the latest text.";
          feedbackNotes.set(message.id,note.value);
          journal.close();
          view(overlap);
        });
        controls.replaceChildren(action("Cancel",()=>journal.close()),overlap && !reversed ? review : draft);
      }
    }
    start.onchange = end.onchange = update;
    update();
    if (currentTools) {
      pages.append(el("div",{class:"acts range-options"},draft),currentTools);
    }
  }

  function showEdits(container,m,scope = m.book) {
    // Older suggestions only recorded their parent proposal. Follow the actual
    // chain, not the most recent text in a different chat.
    const parent = m.proposal && shared.history.find(p => p.id === m.proposal);
    for (const [k,text] of Object.entries(m.revisions || {})) {
      if (m.book.at !== scope.at && !scope.keys.includes(k)) continue;
      const prior = m.previous?.[k] ?? parent?.revisions[k] ??
        shared.history.findLast(p => p.who === "system" && p.chat === (m.chat || room.id) &&
          p.ts < m.ts && k in p.revisions)?.revisions[k] ?? blocks.get(k)?.text;
      const line = el("p",{class:"history-prose"});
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
    // An unsent note belongs to this paragraph, so stay here until it is sent or cleared.
    advance = input.value.trim() ? null : {id:m.id, index:reviews().indexOf(m)};
    for (const button of $("book-actions").querySelectorAll(".review-main button")) button.disabled = true;
    try { await call("-decision",{...fields(), accept}); }
    catch (error) { advance = null; toast(error.message); paint(); }
  }

  function canRecover(message) {
    const current = pending.get(message.book.at);
    if (current?.id === message.proposal) return true;
    if (current?.proposal !== message.proposal) return false;
    const prior = room.messages.find(m => m.id === current.id);
    if (!prior?.recovered_from) return false;
    const [a,b] = message.span, [i,j] = prior.span;
    return a <= i && j <= b && j-i < b-a;
  }

  function refreshRecovery() {
    for (const button of $("log").querySelectorAll("[data-recover]")) {
      const message = room.messages.find(m => m.id === button.dataset.recover);
      button.hidden = !message || !canRecover(message);
    }
  }

  function recoveryButton(message) {
    const at = message.book.at;
    const button = action("Preview deletion", async () => {
      if (input.value.trim() || span) return toast("Finish your note or clear the selection first.");
      const token = generation;
      button.disabled = true;
      try {
        await call("-recover",{message:message.id,proposal:pending.get(at)?.id});
        if (token !== generation) return;
        await sync(true);
        if (token !== generation || input.value.trim() || span) return;
        choose(blocks.get(at),true);
        jumpChange();
      } catch (error) { toast(error.message); }
      finally { button.disabled = !!room?.busy; }
    },"",true);
    button.dataset.recover = message.id;
    button.hidden = !canRecover(message);
    return button;
  }

  function chooseJoin(scope, version) {
    showPage("Choose paragraphs to join");
    const list = el("div",{class:"book-list"});
    const i = paragraphs.indexOf(scope);
    const reviews = new Set();
    const currentReview = pendingIn(scope);
    if (currentReview) reviews.add(currentReview);
    function checked(run) {
      return () => {
        if (version !== shared.version || scope !== focus || rangeStart)
          return notice.textContent = "The draft or selection changed. Check the text and try again.";
        journal.close();
        getSelection().removeAllRanges();
        run();
      };
    }
    if (i >= 0 && !currentReview) for (const step of [-1,1]) {
      const other = paragraphs[i+step], pair = rangeOf(scope,other);
      if (!pair?.joinable) continue;
      const overlap = pendingIn(pair);
      if (overlap) {
        reviews.add(overlap);
        continue;
      }
      const button = action(el("strong",{},step < 0 ? "Include previous" : "Include next"," · "+other.mark),
        checked(() => { choose(pair,true); go(pair); }));
      button.append(el("small",{},...typeset(notation.excerpt(flat(current(other)),85))));
      list.append(el("div",{class:"book-row"},button));
    }
    pages.append(el("strong",{class:"selection-title"},scope.label),
      el("p",{class:"hint"},list.childElementCount ?
        "Pick the other paragraph, then send your note again." :
        reviews.size ? "Review the pending change before joining these paragraphs." :
        "Select two adjacent paragraphs in the text, then send your note again."),list);
    for (const m of reviews)
      list.append(el("div",{class:"book-row"},action("Review pending · "+m.book.label, checked(()=>view(m)))));
    controls.append(action("Back to text",checked(showText)));
  }

  async function send(text, first = false) {
    if (room.busy || !focus) return;
    if (rangeStart) throw Error(rangeHint);
    if (reselect && !first) throw Error(changedNote);
    if (!agent && !first) return false;
    const recipient = first ? firstReader() : agent;
    const stage = first ? "readback" : "rewrite"; // A question is answered without a draft.
    if (!pinned) choose(focus,true);
    if (!agent) discuss(recipient);
    const selected = first ? null : span;
    // Textarea focus and layout changes can re-emit the browser's old selection.
    // The pinned range remains available for a retry until the request succeeds.
    if (selected && article.contains(getSelection().anchorNode)) getSelection().removeAllRanges();
    const scope = focus, version = shared.version, token = generation;
    let result;
    try {
      result = await call("-turn",{...fields(),agent:recipient,stage,text,span:selected});
    } catch (error) {
      if (error.reason !== "join_selection") throw error;
      if (token === generation && scope === focus && version === shared.version && !journal.open)
        chooseJoin(scope,version);
      return false;
    }
    if ((result?.joined || result?.split) && active()) showText();
    // Consume this selection once. Keep a failed send or a newly selected range intact.
    if (selected && span === selected) {
      span = null;
      paint();
    }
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
    showPage("Search manuscript");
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
      go(following || focus);
      remember();
    };
    sample.style.fontSize = getComputedStyle(article).fontSize;
    pages.append(sample);
    controls.append(action("A−",()=>set(size-2)),action("Reset",()=>set(0)),action("A+",()=>set(size+2)));
  }

  function timeline() {
    // Keep this chat's commentary, plus just the edits and decisions from other chats.
    return [...room.messages.filter(m => m.book), ...shared.history.filter(m => m.chat !== room.id)]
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
    const by = author(candidate() || [...focus.keys].map(k => saved.get(k)).find(Boolean));
    return by ? speakers.find(([,seat]) => seat !== by)[1] : agent || partner;
  }

  function origin(m) {
    return m.chat ? overview.threads.find(t => t.id === m.chat)?.title || m.title : room.title;
  }

  async function restructure(path, options) {
    const token = generation;
    try {
      await call(path,{...fields(), ...options});
      if (token === generation) {
        getSelection().removeAllRanges();
        span = null;
        journal.close();
        showText();
      }
    } catch (error) {
      if (token !== generation) return;
      if (error.reason === "join_selection") chooseJoin(focus,shared.version);
      else toast(error.message);
    }
  }

  function selectionTools(scope, version) {
    const group = el("div",{class:"selection-tools"});
    function tool(label, run) {
      const button = action(label, () => {
        if (shared.version !== version || focus !== scope || rangeStart)
          return notice.textContent = "The selection changed. Reopen Selection to check the latest text.";
        run();
      },"",true);
      group.append(button);
      return button;
    }
    if (focus.caption != null) return group; // It stays one paragraph under its figure.
    if (span && !candidate()?.book.join) {
      for (const side of ["before","after"])
        tool("Split " + side + " selection", () => restructure("-split",{span,side}));
    } else if (!span && !candidate() && focus.kind === "prose") {
      if (focus.gap) tool("Join with previous paragraph", () => restructure("-join"));
    } else if (focus.joinable && !candidate()) {
      tool("Join selected paragraphs", () => restructure("-join"));
    }
    if (!span && !candidate() && focus.kind === "prose") tool("Delete paragraph", () => restructure("-delete"));
    if (group.childElementCount) group.prepend(el("h3",{},"Current · " + scope.label));
    return group;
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
    const destinations = m => m.book.layout ? Object.keys(m.revisions) : m.book.split || [m.book.at];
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
        journal.close();
        choose(b,true);
        if (proposal) jumpChange();
        else showText();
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
      action("Change manuscript",() => manuscriptForm(true)), action("Edit a passage",()=>{ journal.close(); openPassage(); })));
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
      const label = m.who === "system" ? (Object.keys(m.revisions || {}).length ? "Accepted" : "Kept original")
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

  function selection() {
    if (!active()) return;
    const sel = getSelection();
    if (sel.isCollapsed || !sel.rangeCount) return;
    cancelSwipe();
    const range = sel.getRangeAt(0);
    const start = range.startContainer;
    const node = (start.nodeType === 1 ? start : start.parentElement)?.closest(".book-para");
    if (!node) return;
    if (lockedRange()) return toast("Range pinned. Use Unpin before selecting words.");
    if (!node.contains(range.endContainer) || node.classList.contains("show-diff")) {
      if (span) { span = null; paint(); }
      toast(node.classList.contains("show-diff") ? "Choose Preview before selecting text." : "Tap the first and last paragraph numbers to select whole paragraphs.");
      return;
    }
    const b = blocks.get(node.dataset.block);
    const selection = b && notation.selection(node,targetText(b),range);
    if (selection) {
      const opening = $("book-excerpt").hidden;
      const top = opening && range.getBoundingClientRect().top;
      choose(b,true,selection.span);
      showBars();
      // The buttons don't push the text. Move it only if they would cover the words.
      const covered = opening && $("book-selection").getBoundingClientRect().bottom + 8 - top;
      if (covered > 0) panel.scrollTop -= covered;
    }
  }

  function startRange(b) {
    // Keep the original selection, preview and unsent note until both endpoints are known.
    getSelection().removeAllRanges();
    uncover();
    mark(focus,false);
    rangeStart = b;
    showBars();
    paint();
    toast(nextTap);
  }

  function clearRange() {
    if (!rangeStart) return;
    mark(rangeStart,false);
    rangeStart = null;
    if ($("send-error").textContent === rangeHint) $("send-error").textContent = "";
    if ($("toast").textContent === nextTap) $("toast").hidden = true;
  }

  function cancelRange() {
    clearRange();
    paint();
    track();
  }

  function lockedRange() {
    return pinned && !rangeStart && focus.keys.size > 1;
  }

  const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Where the message box and its button sit while the chat is open.
  function dock() {
    const button = [...document.querySelectorAll("#composer .buttons > *")].find(n => n.offsetWidth);
    return {box:input.closest(".entry").getBoundingClientRect(), icon:(button.id === "book-model" ? button : button.querySelector("svg")).getBoundingClientRect(),
      logo:button.id === "book-model", below:shell.getBoundingClientRect().bottom - $("scroll").getBoundingClientRect().bottom};
  }

  // Prepare the change between text (0) and chat (1). The chosen logo carries the
  // message box with it. Where the chat covers the text, it slides in like a sheet.
  function morph(chat, who, at, before) {
    shell.style.setProperty("--below",chat.below + "px");
    shell.classList.add("sliding");
    const [[seat],[other]] = speakers.toSorted((a,b) => (b[1] === who) - (a[1] === who));
    const bar = $("composer").getBoundingClientRect(), disc = seat.getBoundingClientRect(), actions = $("book-actions");
    const review = !actions.hidden && !split.matches && actions.getBoundingClientRect();
    const place = r => ({left:r.left-bar.left + "px", top:r.top-bar.top + "px", width:r.width + "px", height:r.height + "px"});
    const rim = review || {left:disc.left-3, top:disc.top-3, width:disc.width+6, height:disc.height+6};
    // Old controls are gone before new ones appear in the same place.
    const leaving = [{opacity:1},{opacity:0,offset:.5},{opacity:0}], arriving = [{opacity:0},{opacity:0,offset:.75},{opacity:1}];
    seat.classList.add("chosen");
    const width = shell.clientWidth, steps = [
      [$("book-pill"),
        {...place(rim), borderRadius:review ? "18px" : "27px", background:review ? "var(--card)" : "var(--paper)",
          borderColor:review ? "var(--line)" : "transparent", boxShadow:"var(--float-shadow)"},
        {...place(chat.box), borderRadius:"27px", background:"var(--card)", borderColor:"var(--line)", boxShadow:"0 0 0 transparent"}],
      [$("book-shade"),{opacity:0},{opacity:1}],
      [seat,{transform:"none", opacity:review ? 0 : 1}, // The review bar has no large logos.
        {transform:"translate(" + (chat.icon.left-disc.left) + "px," + (chat.icon.top-disc.top) + "px)", opacity:chat.logo ? 1 : 0}],
      [other,...(review ? [{opacity:0},{opacity:0}] : leaving)],
      [actions,...(split.matches && before?.width ? shifted(actions,before) : leaving)],
      [input,...arriving],
      [$("stop").parentElement,...(agent ? arriving : leaving)],
    ];
    if (agent) for (const quote of [$("book-context"),$("book-excerpt")]) steps.push([quote,...arriving]);
    if (paged.matches) {
      const move = (node, from, to) => steps.push([node,{transform:"translateX(" + from + "px)"},{transform:"translateX(" + to + "px)"}]);
      for (const node of [header,$("scroll")]) move(node,width,0);
      move(panel,0,-width/4);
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
    return agent ? [away,here] : [here,away];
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

  // Swipe between the manuscript and its current discussion. Only the two
  // reader buttons choose a different recipient for the author's note.
  function dragTo(dx) {
    if (!swipe.moving) {
      swipe.moving = true;
      if (swipe.opening) {
        swipe.pinned = pinned;
        discuss(lastAgent,false);
      }
      morph(dock(),agent,swipe.opening ? 0 : 1);
    }
    show(Math.max(0,Math.min(1,(swipe.opening ? 0 : 1) - dx/shell.clientWidth)));
  }

  function release(start, commit) {
    const chat = start.opening === commit;
    glide(chat ? 1 : 0, () => {
      if (!chat) discuss(null,false);
      if (start.opening && !commit && !start.pinned) {
        choose(focus,false);
        track();
      }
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
      if (motion || !active() || pane !== (agent ? $("scroll") : panel) || e.touches.length !== 1 ||
          rangeStart || !$("model-panel").hidden || journal.open ||
          e.target.closest("button:not(.book-image),a,summary,input,textarea,select,pre,.table,.tex-preview,.book-wide.pan")) return;
      const {clientX:x,clientY:y,identifier} = e.touches[0];
      if (x < 24 || x > innerWidth-24) return;
      swipe = {pane,opening:!agent,x,y,identifier,time:e.timeStamp,last:x,lastTime:e.timeStamp,speed:0};
    },{passive:true});
    pane.addEventListener("touchmove", e => {
      if (!swipe) return;
      const finger = e.touches[0], sign = swipe.opening ? -1 : 1;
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
      const far = (finger.clientX-start.x)*(start.opening ? -1 : 1);
      // A finger that rests before lifting is no longer a flick.
      const flick = start.speed > .35 && e.timeStamp-start.lastTime < 90;
      const commit = far > shell.clientWidth*.35 || (flick && far > 40);
      if (start.moving) release(start,commit);
      else if (far > 56) discuss(agent ? null : lastAgent);
    });
  }

  article.addEventListener("click", e => {
    const number = e.target.closest(".book-number");
    const node = number ? number.nextElementSibling : e.target.closest("[data-block]");
    if (!node || (!number && !getSelection().isCollapsed)) return;
    const b = blocks.get(node.dataset.block);
    if (!b.keys.size) return toast("This section has no editable text.");
    if (rangeStart || (e.shiftKey && pinned && focus.kind === "prose")) {
      if (b === rangeStart) return cancelRange();
      const group = rangeOf(rangeStart || focus,b);
      if (!group) return toast("Tap a different paragraph in the same chapter.");
      return choose(group,true);
    }
    if (number) return startRange(b);
    if (lockedRange()) return toast("Range pinned. Use Unpin or tap a paragraph number to select a new range.");
    choose(b,true);
    showBars();
  });
  document.addEventListener("selectionchange",selection);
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
  input.addEventListener("focus", () => { if (active() && !pinned && !rangeStart) choose(focus,true); });
  $("book-pin").onclick = () => {
    if (rangeStart) return cancelRange();
    if (pinned) {
      uncover();
      getSelection().removeAllRanges();
      choose(following || focus,false);
      track();
    } else choose(focus,true);
  };
  $("book-back").onclick = showText;
  $("chat-hide").onclick = () => active() ? discuss(null) : open(false);
  $("chat-show").onclick = () => rangeStart ? toast(rangeHint) : discuss(lastAgent);
  $("book-clear-span").onclick = () => {
    getSelection().removeAllRanges();
    span = null;
    paint();
  };
  document.addEventListener("pointerdown",event => {
    if ($("book-switch") && !event.target.closest("#book-switch, #book-model")) unfold(false);
  });
  document.addEventListener("keydown",event => { if (event.key === "Escape") unfold(false); });
  // Keep the phone keyboard as it is while switching.
  document.querySelector(".buttons").addEventListener("mousedown",event => {
    if (event.target.closest("#book-switch, #book-model")) event.preventDefault();
  });
  $("book-range").onclick = () => reviseRange();
  $("book-index").onclick = index;
  $("book-size").onclick = zoom;
  $("book-find").onclick = search;
  $("book-menu").onclick = menu;
  $("book-exit").onclick = () => close();
  for (const [button,seat] of speakers) {
    button.append(face(seat));
    button.onclick = () => rangeStart ? toast(rangeHint) : discuss(seat);
  }
  return {open,close,arrange,sync,review,composer,send,addRevision,showDecisions,reviseRange,quotation,recoveryButton,refreshRecovery};
}
