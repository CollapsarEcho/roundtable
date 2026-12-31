"use strict";

// One continuous document. Words are marked with comments, and a message in the chat can be about anything in
// view. Only a change under review has the focus.
function makeReader() {
  const panel = $("book"), article = $("book-pages"), shell = panel.closest(".room"), header = shell.querySelector(".top");
  const input = $("text"), entry = input.closest(".entry"), dock = $("composer");
  // On a phone the header floats over the page, so it can slide away without moving the text. Match --head in style.css.
  let awake = false; // See fit(). The first drawing of the page asks for it already.
  const touch = matchMedia("(hover: none) and (pointer: coarse)");
  const tablet = matchMedia("(min-width: 600px) and (min-height: 600px) and (hover: none) and (pointer: coarse)");
  const bars = () => narrow.matches && !beside() ? tablet.matches ? 68 : 55 : 0;
  const paged = matchMedia("(max-width: 1049px), (orientation: portrait)");
  // Text and chat are both visible: side by side, or one above the other on a portrait monitor.
  const split = matchMedia("(min-width: 1050px) and (orientation: landscape)");
  const beside = () => talking && split.matches;
  // Only the text is on screen. The message box stays with it everywhere, so the author can write while reading.
  const folded = () => !!opened && !talking;
  const chatting = () => talking; // Its messages are on screen.
  const card = $("book-card"), rise = $("chat-rise");
  let peeking = false, resume = false; // The newest part of the chat lies over the text as a card, or will again after writing.
  const away = node => active() && talking && paged.matches && panel.contains(node); // In the text while it waits beside the screen.
  // The chat is the ordinary one, with its own header and message box. The reader has its own bar. A wide
  // screen shows both, a phone one at a time.
  function arrange() {
    const apart = beside();
    shell.classList.toggle("apart",apart);
    shell.classList.toggle("text-only",folded());
    shell.classList.toggle("peek",peeking);
    rise.setAttribute("aria-expanded",String(peeking));
    shell.classList.toggle("discuss",!opened || talking); // The chat is on screen, alone or with the text.
    $("chat-hide").title = apart ? "Hide chat" : "Back to text";
    $("chat-hide").setAttribute("aria-label",$("chat-hide").title);
    // The same button at the same end of the bar folds the chat away and brings it back. Its arrow shows the way the chat goes.
    // With one page at a time it shows the way to the other page: the chat at the left, the text at the right.
    const [hide,show] = split.matches ? ["left","right"] : ["right","left"];
    for (const [id,way] of [["chat-hide",hide],["chat-show",show]]) $(id).querySelector("use").setAttribute("href","#i-to-" + way);
    // An ordinary chat keeps the button once its manuscript has been read.
    shell.classList.toggle("has-text",!active() && !split.matches && !!room?.has_book && wasRead());
    panel.ariaHidden = active() && talking && paged.matches ? "true" : null;
    if (away(document.activeElement)) document.activeElement.blur();
    if (apart) { if ($("book-actions").parentElement !== shell) $("composer").before($("book-actions")); }
    else if ($("book-shade").nextElementSibling !== $("book-actions")) $("book-shade").after($("book-actions"));
    fit();
  }
  function wasRead() {
    try { if (localStorage.getItem("reading-" + room.id)) return true; } catch {}
    return room.messages.some(m => m.book);
  }
  split.addEventListener("change",() => {
    arrange();
    if (active() && following) { context(); locationBar(); grow(); }
  });
  // Drag the line between text and chat.
  const divider = $("book-split");
  function share(value) {
    const usual = value == null, percent = Math.round(10*Math.min(75,Math.max(20,usual ? 39 : value)))/10;
    shell.style.setProperty("--chat-wide",percent + "%");
    divider.setAttribute("aria-valuenow",Math.round(percent));
    return usual ? null : percent;
  }
  function resize(value, save = true) {
    const line = following, top = line?.node.getBoundingClientRect().top;
    const kept = share(value);
    // Keep the same paragraph in place while the lines rewrap.
    if (line) panel.scrollTop += line.node.getBoundingClientRect().top - top;
    follow();
    if (save) try { kept == null ? localStorage.removeItem("split-wide") : localStorage.setItem("split-wide",kept); } catch {}
  }
  // While the line is dragged, only what is on screen follows. That works if the browser knows how tall the rest is.
  function skim() {
    shell.classList.add("moving");
    const whole = panel.scrollHeight;
    shell.classList.add("skim");
    if (Math.abs(panel.scrollHeight - whole) > .01*whole + 60) shell.classList.remove("skim");
  }
  // Another width for the page, in one step. The paragraph in view stays where it is.
  function rewrap(change) {
    if (!active() || !panel.clientHeight) return void change();
    track();
    const node = following.node, top = node.getBoundingClientRect().top;
    change();
    panel.scrollTop += node.getBoundingClientRect().top - top;
    arrived = lastY = panel.scrollTop;
  }
  // Let go, everything takes its new shape at once, around the paragraph in view.
  function lay() {
    if (!shell.classList.contains("moving")) return;
    const top = following?.node.getBoundingClientRect().top;
    shell.classList.remove("moving","skim");
    if (following) panel.scrollTop += following.node.getBoundingClientRect().top - top;
    follow();
  }
  function savedShare() {
    let value;
    try { value = parseFloat(localStorage.getItem("split-wide")); } catch {}
    share(Number.isFinite(value) ? value : null);
  }
  // What the pointer means as a share, and the share now on screen after the limits.
  function shareAt(e) {
    const room = shell.getBoundingClientRect();
    return 100*(e.clientX-room.left)/room.width;
  }
  const shareNow = () => shareAt({clientX:$("scroll").getBoundingClientRect().right});
  divider.onpointerdown = e => {
    if (e.button) return;
    e.preventDefault();
    divider.setPointerCapture(e.pointerId);
    divider.classList.add("dragging");
    track(); // The text may have moved a moment ago.
    let moved = false, at = null, frame = 0;
    const step = () => { // Once for each picture, however often the pointer reports.
      cancelAnimationFrame(frame);
      frame = 0;
      if (!at) return;
      const {clientX} = at;
      at = null;
      moved = true;
      if (!shell.classList.contains("moving")) skim();
      resize(shareAt({clientX}),false);
    };
    divider.onpointermove = e => {
      at = e;
      frame ||= requestAnimationFrame(step);
    };
    divider.onlostpointercapture = () => {
      step();
      divider.onpointermove = divider.onlostpointercapture = null;
      divider.classList.remove("dragging");
      if (moved) resize(shareNow()); // Before the whole text takes its shape, which happens once.
      lay();
    };
  };
  divider.ondblclick = () => resize(null);
  divider.onkeydown = e => {
    const by = {ArrowRight:2, ArrowLeft:-2}[e.key];
    if (!by) return;
    e.preventDefault();
    resize(shareNow()+by);
  };
  savedShare();
  // While only the text is on screen, the arrow above the message box brings up the newest part of the chat as a card. It
  // slides out from below the message box, and the text behind it stands still.
  const parts = [card,$("scroll")];
  let slide;
  function peek(on, animate = true, pulled = 0) {
    if (!active() || on === peeking || on && talking) return;
    const from = rise.getBoundingClientRect(), down = endSlide(); // Half way, it turns around where it is.
    if (on) {
      unfold(false);
      comments.finish();
      comments.fold();
    }
    const y = panel.scrollTop, moves = animate && !still();
    peeking = on;
    shell.classList.toggle("sinking",!on && moves);
    arrange();
    panel.scrollTop = y;
    showBars();
    context(); drawNews();
    if (on) {
      heard.clear();
      drawNews(); remember();
      stick = true;
      foldLong(); follow();
    } else if (!resume) offer();
    if (!moves) return placeFloats();
    const high = card.offsetHeight, lift = from.top + pulled - rise.getBoundingClientRect().top;
    glideCard(down ?? (on ? high : pulled),on ? 0 : high,from.height && rise.offsetHeight ? lift : 0);
  }
  function glideCard(from, to, lift) {
    const move = (node,a,b) => node.animate([{translate:"0 " + a + "px"},{translate:"0 " + b + "px"}],{duration:280,easing:"cubic-bezier(.2,.8,.2,1)"});
    slide = [...parts.map(node => move(node,from,to)),move(rise,lift,0)];
    slide[0].onfinish = endSlide;
  }
  // The card follows a pull at its upper edge, and folds when it is let go further down.
  let pulledAway = false;
  for (const grip of [card,rise]) grip.addEventListener("pointerdown",e => {
    pulledAway = false;
    if (!peeking || e.button) return;
    if (grip === card) e.preventDefault(); // Not a selection.
    endSlide();
    grip.setPointerCapture(e.pointerId);
    let by = 0;
    const put = way => { for (const node of [...parts,rise]) node.style.translate = way; };
    const follow = now => {
      const y = now.clientY - e.clientY;
      if (!pulledAway && y < 5) return;
      pulledAway = true;
      put("0 " + (by = Math.max(0,y)) + "px");
    };
    grip.addEventListener("pointermove",follow);
    grip.addEventListener("lostpointercapture",() => {
      grip.removeEventListener("pointermove",follow);
      put("");
      setTimeout(() => { pulledAway = false; }); // After the click that may follow.
      if (!by || !peeking) return;
      if (by > 60) peek(false,true,by);
      else if (!still()) glideCard(by,0,by);
    },{once:true});
  });
  // Ends the movement, and tells how far down the card was.
  function endSlide() {
    if (!slide) return;
    const down = Math.max(0,card.getBoundingClientRect().bottom - shell.getBoundingClientRect().bottom);
    for (const move of slide) { move.onfinish = null; move.cancel(); }
    slide = null;
    shell.classList.remove("sinking");
    placeFloats();
    return down;
  }
  const fresh = new Set(), heard = new Set(); // While the chat is folded: changes that wait to be shown, and who answered.
  let latest; // The last message when the chat was folded.
  let opened = false, talking = false, scribe, discussionOffset, chatHidden, swipe, motion, advance, stop = {}, lastY = 0, travel = 0;
  const blocks = new Map(), aliases = new Map(), paragraphs = [], headings = [];
  const shortLabel = item => item.label.split(" · ").at(-1); // "¶2" without its section.
  const locate = key => blocks.get(key) || aliases.get(key) || sets.get(key) || restoreRange(key);
  const saved = new Map(), pending = new Map();
  const sets = new Map(); // The change for one comment can lie in several paragraphs.
  let focus = null, following, diff = true, generation = 0, scrollTimer, size, arrived;
  let visibleHeading, shared, menuPage, menuScroll, fetching, loading, saving;
  let past = null; // An earlier change that the text shows for now.
  const spread = new Set(); // The changes in Drafts that list their places.
  const active = () => opened;
  let hand; // The paragraph that the author is editing: {b, was, shown, field}. `all` also has the title at its beginning.
  const unsaved = new Map(); // Words that were not saved yet, by paragraph. The browser keeps them over a reload.
  // The review bar can wrap or move between the manuscript and the composer.
  new ResizeObserver(() => {
    sink();
    placeFloats();
  }).observe($("book-actions"), {box:"border-box"});
  // A notice stays clear of the arrow above the message box.
  const noteFoot = () => $("toast").style.setProperty("--composer-height",dock.offsetHeight + (folded() && !peeking && rise.offsetHeight ? 41 : 0) + "px");
  // Dragging the line or changing the message box moves the notice with its side.
  for (const node of [panel,dock]) new ResizeObserver(() => {
    noteFoot();
    sink();
    if (!$("toast").hidden) placeFloats();
  }).observe(node);
  arrange();
  const flat = s => s.replace(/\s+/g," ").trim();
  const base = () => room.messages.findLast(m => m.book)?.id;
  const current = b => saved.get(b.key)?.revisions[b.key] ?? b.baseline ?? b.text;
  const candidate = () => focus && pending.get(focus.key); // The change under review.
  // Keep the address of an unfinished note with the chat's text, even when another change comes into view.
  const notes = new Map();
  const note = () => input.value.trim() && notes.get(room?.id);
  const targetText = b => candidate()?.revisions[b.key] ?? (pending.get(b.key)?.book.join
    ? pending.get(b.key).revisions[b.key] : current(b));
  let changedSource = null;
  const draftKey = () => JSON.stringify([room.id,shared?.roots]);
  const operation = () => [...crypto.getRandomValues(new Uint8Array(8))].map(n => n.toString(16).padStart(2,"0")).join("");
  function sourceChanged(next) {
    if (!active() || !shared || next.scope === shared.scope) return;
    changedSource = next.roots || [];
    showBars();
    locationBar();
    composer();
    toast("Manuscript changed. Tap Reload manuscript to switch.");
    if (journal.open && page === menuPage) menu();
  }
  async function reloadSource() {
    const chat = talking;
    journal.close();
    close(true); // Keep the draft note tied to the old manuscript until the author detaches it.
    await open(chat);
  }
  async function call(path, data) {
    const url = "/api/threads/" + room.id + "/book", token = generation;
    if (changedSource && path && path !== "-drafts") throw Error("The manuscript selection changed. Reload the manuscript.");
    try {
      return await api(url + path,{base:base(), draft:shared?.version, scope:shared?.scope,...data},25);
    } catch (error) {
      if (token === generation && error.message.includes("manuscript selection changed")) sync(true);
      if (data.operation && (!error.status || error.status >= 500)) {
        // A dropped acknowledgement must never replay a model request automatically.
        if (token === generation) toast(path === "-send" ? "Checking send…" : "Checking save…");
        const status = await api(url + "-status",{operation:data.operation,comment:path === "-comment" ? data.id : undefined},5).catch(() => null);
        if (status?.recorded) {
          if (token === generation) toast(path === "-send" ? "Request received" : "Saved");
          return status;
        }
      }
      throw error;
    }
  }

  function readingArea() {
    const box = panel.getBoundingClientRect(), top = box.top + bars();
    const bottom = foot(box), height = bottom - top;
    // A little above the middle, but never far down a tall portrait monitor. It stays put when the message box moves away.
    return {left:box.left, width:box.width, top, bottom, height, line:Math.min(.44*(peeking ? height : box.bottom - top),380)};
  }
  // Where the text in view ends. The card and, without the chat, the message box lie over its lower part.
  function foot(box = panel.getBoundingClientRect()) {
    return peeking ? shell.getBoundingClientRect().bottom - card.offsetHeight :
      folded() ? Math.min(box.bottom,dock.getBoundingClientRect().top) : box.bottom;
  }

  // At the start the first lines count.
  const readingLine = (area = readingArea()) => area.top + Math.min(area.line,panel.scrollTop + 60);

  function showBars() {
    lastY = panel.scrollTop;
    travel = 0;
    shell.classList.remove("bars-away");
  }

  // How far the message box moves down to make room. A change under review stays, and takes its place.
  function sink() {
    const bar = $("book-actions"), stays = bar.parentElement === dock && bar.offsetHeight;
    dock.style.setProperty("--sink",(stays ? dock.offsetHeight - bar.offsetTop - stays : dock.offsetHeight + 60) + "px");
  }

  function progress() {
    const end = Math.max(1,panel.scrollHeight - panel.clientHeight);
    const y = Math.max(0,Math.min(end,panel.scrollTop));
    $("book-strip").querySelector("i").style.transform = "scaleX(" + y / end + ")";
    return y;
  }

  // Reading on hides the bars and the message box. Turning back, or reaching the top, returns them.
  function slideBars() {
    if (hand || peeking || talking && !split.matches || document.activeElement === input) return showBars();
    const y = progress(), step = y - lastY;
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
        at:focus?.key, place:stop.of === focus && focus ? [...focus.keys][stop.n] : undefined,
        seen:following.key, size, chatHidden, talking, heard:[...heard]
      }));
    } catch {}
  }

  function close(switching = false) {
    ++generation;
    loading = saving = null;
    clearLoading();
    if (!active()) return;
    if (motion) { motion.done = null; settle(); }
    endCarry();
    clearTimeout(scrollTimer);
    if (changedSource) comments.pause(draftKey());
    else comments.finish(); // A comment still being written is kept.
    changedSource = null;
    stopEditing(true);
    remember();
    if (!switching) { localFlag("book-" + room.id, false); notes.delete(room.id); }
    endSlide();
    opened = talking = firstRead = peeking = resume = false;
    fresh.clear(); heard.clear(); drawNews();
    part = null;
    shell.classList.remove("book-view","bars-away");
    discussionOffset = swipe = advance = null;
    showModels(false);
    $("send-error").textContent = "";
    article.replaceChildren();
    $("book-context").replaceChildren();
    blocks.clear(); aliases.clear(); saved.clear(); pending.clear(); sets.clear();
    comments.reset();
    paragraphs.length = headings.length = 0;
    focus = following = visibleHeading = shared = fetching = past = whole = null;
    stop = {};
    arrange();
    if (!switching) {
      stick = true;
      drawRoom(); grow();
    }
  }

  // With one page at a time, a chat stays in front of its text when it was just "chosen" or holds a message already begun
  // ("typed"). A "reload" returns to the page that was on screen.
  const loadingMessage = "Opening manuscript…";
  function clearLoading() {
    if ($("toast").textContent === loadingMessage) $("toast").hidden = true;
  }
  function open(chat = true, how) {
    if (active()) return;
    // A tap on "Back to text" can overtake an automatic restore of the chat.
    // Keep the latest destination while sharing the same request.
    if (loading) {
      loading.chat = chat;
      loading.how = how;
      return loading.promise;
    }
    const request = loading = {chat,how};
    request.promise = openManuscript(request).finally(() => {
      if (loading === request) {
        loading = null;
        clearLoading();
      }
    });
    setTimeout(() => { if (loading === request) toast(loadingMessage); },160);
    return request.promise;
  }
  async function openManuscript(request) {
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
    const {chapters, drafts:initial} = data, {chat,how} = request;
    if (!chapters.some(ch => ch.blocks.some(b => b.kind === "prose"))) {
      localFlag("book-" + id, false);
      toast("No paragraphs found in this file. Choose another one.");
      return manuscriptForm();
    }
    localFlag("book-" + id, true);
    if (!input.value.trim()) notes.delete(id); // A send may have finished while this chat was in the background.
    let pos = {};
    try { pos = JSON.parse(localStorage.getItem("reading-" + id)) || {}; } catch {}
    scribe = lead();
    unsaved.clear();
    try { for (const [key,words] of JSON.parse(localStorage.getItem("unsaved-" + room.project)) || []) unsaved.set(key,words); } catch {}
    const read = stick ? null : $("scroll").scrollTop - $("log").offsetTop;
    opened = true;
    // Choose the final column width before laying out the manuscript and its math.
    chatHidden = !!pos.chatHidden;
    talking = chat && split.matches && !chatHidden;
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
    if (talking) discuss(!chatHidden,false);
    if (folded()) for (const seat of pos.heard || []) heard.add(seat);
    drawNews();
    const start = pos.seen ? locate(pos.seen) || first : headings.find(h => h.path === first.path);
    go(start, !pos.seen);
    if (manyPlaces()) {
      const target = note(), key = target && target.at === focus.key ? target.key : pos.place;
      if (target?.all && target.at === focus.key && target.keys.length === focus.keys.size) { whole = focus; paint(); }
      if (focus.keys.has(key)) stand([...focus.keys].indexOf(key));
      else drawPlace();
    }
    if (!split.matches && (["typed","chosen"].includes(how) || how === "reload" && pos.talking)) {
      discussionOffset = read; // Somebody may have scrolled the chat while the text was loading.
      discuss(true,false);
    }
    comments.resume(draftKey());
    if (Object.keys(initial.saved).some(k => !locate(k)) || Object.keys(initial.pending).some(k => !k.startsWith("comment:") && !pending.has(k))) {
      toast("The source changed. Earlier versions are in Drafts.");
    }
    document.fonts.ready.then(() => {
      // Not once the reader has moved on.
      if (token === generation && following === first && !pos.seen && arrived === panel.scrollTop) go(start,true);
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
        const {wrap} = columns[at], across = span > 1 && span === columns.length; // The title of a group stays in view.
        const cell = el(i < head ? "th" : "td",{},...(across ? [el("span",{class:"across"},...lines(text))] : lines(text)));
        if (i < head && span === 1) cell.scope = "col";
        cell.style.textAlign = align || columns[at].align;
        if (span > 1) cell.colSpan = span;
        else if (wrap) { cell.className = "wrap"; cell.style.minWidth = wrap + "em"; }
        // Let phrases wrap at word boundaries before breaking hyphenated names or numeric results.
        else if (/\p{L}\s+\p{L}/u.test(text)) cell.className = "phrase";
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

  // An equation, a table or a box as it is printed. The host says how to draw a changed one.
  function draw(b, text = b.text) {
    const {labels,view} = text === b.text ? b : shared?.drawn?.[text] || {}, cells = b.cells != null && view?.parts.find(part => part.table);
    return labels ? equation({text,labels}) : cells ? sheet(cells.table) : view ? float(view) : el("details",{class:"book-source"},
      el("summary",{},...notation.sourceSummary(b.source || b.title,text)),el("pre",{},text));
  }
  const plainly = text => [document.createTextNode(text)];
  const sourceDiff = (was, now) => el("pre",{class:"source-diff"},changes(was,now,plainly));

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
    showPanel(viewer);
    scaleTo(1);
    const sharp = new Image();
    sharp.onload = () => { if (viewer.open && shape === part) large.src = sharp.src; };
    sharp.src = src + "&large";
  }

  $("figure-close").onclick = () => viewer.close();
  viewer.addEventListener("close",() => { shape = null; large.removeAttribute("src"); raiseNotice(); });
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
      let places = [], tables = []; // Of the captions and tables in the float just drawn.
      for (const b of ch.blocks) {
        b.path = ch.path; b.stamp = ch.stamp;
        if (b.kind === "tex") {
          if (/^\s*\\(?:newcommand|providecommand)\b/.test(b.text)) continue; // Set up commands, print nothing.
          const node = draw(b);
          places = node.querySelectorAll("figcaption");
          tables = node.querySelectorAll(".book-wide");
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
          b.above = stack.findLast(h => h && !h.titled);
          if (!b.titled) headings.push(b); // The others are not in the printed contents. Their words belong to the text.
          b.node = el("h" + (1 + b.level),{class:"chapter-title"},b.tag && el("small",{},b.tag),...typeset(b.title));
          b.node.classList.toggle("run-in",/^\s*\\paragraph\b/.test(b.text || ""));
          b.node.classList.toggle("titled",!!b.titled);
        } else {
          b.heading = stack.findLast(h => h && !h.titled);
          b.own = b.lead && stack.at(-1);
          b.mark = b.caption == null && !b.lead && !b.source ? "¶" + b.number : b.number; // Figure 2.1, Equation 2.1, or the words of a title
          b.label = (b.section || ch.title) + " · " + b.mark; // The same name as in comments.py.
          for (const key of b.aliases || []) if (!aliases.has(key)) aliases.set(key,b);
          b.keys.add(b.key);
          b.node = el(b.lead ? "span" : b.source ? "div" : "p",{class:"book-para" + (b.source ? " source" : "")});
          if (b.deleted && b.lead) { b.own.node.remove(); b.own.gone = true; } // The heading goes with its words.
          if (b.deleted) { b.home = section; b.after = section.lastElementChild; continue; } // Listed in Drafts, no longer part of the text.
          stack.forEach(h => h.keys.add(b.key));
          paragraphs.push(b);
        }
        b.node.dataset.block = b.key;
        if (b.lead) b.own.node.replaceChildren(b.node); // The words of the title just drawn. They can be changed like any others.
        else if (b.kind === "prose") {
          // The number names the place. It stays out of the paragraph's selectable text and TeX offsets.
          const number = el("span",{class:"book-number","data-number":b.tag || b.mark,title:"Edit this text"});
          // A caption works like any paragraph. It only looks different and stays with its figure.
          const place = b.caption != null ? places[b.caption] || el("figcaption",{class:"book-float"}) : el("div");
          if (tables[b.cells]) tables[b.cells].replaceWith(place); // The cells of a table stay in its float.
          place.classList.add("book-line");
          place.replaceChildren(number,b.node);
          // As in print, the title of a \paragraph stands at the beginning of its first line. Any title is edited with its text.
          const lead = section.lastElementChild;
          if (b.caption == null && !b.source && lead?.matches(".titled")) {
            b.titled = blocks.get(lead.firstElementChild.dataset.block);
            if (lead.matches(".run-in")) number.after(lead);
            else number.before(lead);
            place.classList.add("led");
          }
          place.classList.toggle("unsaved",unsaved.has(b.key) || unsaved.has(b.titled?.key));
          if (!place.parentNode) section.append(place);
        } else section.append(b.node);
      }
      doc.append(section);
    }
    article.replaceChildren(doc);
  }

  function render(b) {
    const earlier = past?.at.get(b.key);
    if (earlier) {
      const {was,now,path} = earlier.piece;
      b.node.hidden = !earlier.first;
      b.node.classList.toggle("show-diff",earlier.first);
      b.node.dataset.by = past.c.by || "";
      const known = b.source && now && (now === b.text || shared?.drawn?.[now]); // An older version is no longer drawn.
      b.node.replaceChildren(...(!earlier.first ? [] : b.source ? [...(known ? [draw(b,now)] : []),sourceDiff(was,now)] : [difference(was,now)]));
      return comments.refresh();
    }
    const text = current(b), proposed = targetText(b);
    if (b.lead) b.own.title = b.own.label = text; // For the search.
    const changed = candidate()?.revisions[b.key] != null && text !== proposed;
    b.node.hidden = changed && !diff && proposed === "";
    if (b.lead) b.own.node.hidden = b.node.hidden;
    b.node.classList.toggle("show-diff",changed && diff);
    b.node.dataset.by = candidate()?.who || "";
    if (b.source) b.node.replaceChildren(...(proposed ? [draw(b,proposed)] : []),...(changed && diff ? [sourceDiff(text,proposed)] : []));
    else if (changed && diff && /\n[ \t]*\n/.test(proposed))
      b.node.replaceChildren(changes(text, proposed, prose));
    else if (changed && diff && (candidate()?.book.join || flat(text) !== flat(proposed)))
      b.node.replaceChildren(changes(flat(text), flat(proposed), typeset));
    else if (changed && diff) b.node.replaceChildren(changes(text, proposed, typeset));
    else b.node.replaceChildren(...prose(proposed));
    b.node.classList.toggle("confirmed",saved.has(b.key));
    comments.refresh();
  }

  const running = b => !b.lead && !b.source; // The same as in scope() of manuscript.py.
  // Neighbouring paragraphs as one scope: a section for a first read, or an earlier suggestion.
  function rangeOf(a, b) {
    if (a?.kind !== "prose" || b?.kind !== "prose" || a.path !== b.path || a === b) return;
    let start = paragraphs.indexOf(a), end = paragraphs.indexOf(b);
    if (start > end) [start,end] = [end,start];
    const group = paragraphs.slice(start,end+1).filter(p => running(p) || p === a || p === b), first = group[0], last = group.at(-1);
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
      const {length} = keys, rest = length < m.book.keys.length; // Some places are decided already.
      sets.set(key,{key,label:rest ? first.label + (length > 1 ? " +" + (length-1) : "") : m.book.label,kind:"set",node:first.node,path:first.path,stamp:first.stamp,heading:first.heading,keys:new Set(keys)});
    }
  }

  function validScope({at,keys}) {
    const here = locate(at)?.keys;
    return here?.size === keys.length && [...here].every((k,i) => k === keys[i]);
  }

  // A deleted paragraph has no line of its own. The next one stands for its place.
  const near = b => !b?.deleted ? b : paragraphs.find(p => p.path === b.path && p.line > b.line) || paragraphs.findLast(p => p.path === b.path);

  function applyDraft(next) {
    const looked = past && {id:past.c.id, n:place()};
    if (past) hidePast(true);
    const previous = shared, former = candidate(), oldProposal = former?.id, oldFocus = focus;
    const structural = next.chapters, known = new Set([...pending.values()].map(m => m.id));
    let offset;
    const typing = hand?.all.find(one => one.field === document.activeElement);
    const editing = hand && {key:hand.b.key,all:hand.all.map(one => ({key:one.b.key,was:one.was,text:one.field.value})),sent:hand.sending,
      at:typing?.b.key,caret:typing ? typing.field.selectionStart : null};
    if (structural) {
      stopEditing(true);
      // Paragraphs can coalesce or separate on another device. Follow the
      // source keys, preserving scroll position and unsent notes.
      offset = following?.node.getBoundingClientRect().top;
      const restore = b => b && near(locate(b.key) || locate(b.aliases?.[0]) ||
        (b.kind === "prose" && paragraphs.find(p => p.path === b.path && flat(p.text) === flat(current(b)))));
      build(structural);
      following = restore(following) || paragraphs[0];
      visibleHeading = following.heading;
      delete next.chapters;
    }
    placeSets(next,!!structural);
    const added = next.history;
    if (next.append) next.history = previous.history.concat(added);
    shared = next;
    if (previous) showDecisions(added);
    renewUses();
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
    // Two pending suggestions can share the original comment after one paragraph was written anew.
    const heir = former && [...pending.values()].find(m => !known.has(m.id) && (
      m.follows === former.id || m.replaces?.includes(former.id) ||
      !m.follows && !m.replaces?.length && m.comments?.some(id => former.comments?.includes(id))));
    const scope = heir ? locate(heir.book.at) : focus && pending.has(focus.key) ? locate(focus.key) : null;
    if (scope !== focus) { mark(focus,false); focus = scope; whole = null; }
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
      const now = key => blocks.has(key) && !blocks.get(key).deleted ? current(blocks.get(key)) : null;
      if (b?.kind === "prose" && !b.deleted && editing.all.every(one => now(one.key) === one.was)) { if (!hand) edit(b,editing); }
      else if (!editing.sent || editing.all.every(one => now(one.key) == null || flat(now(one.key)) !== flat(one.text) && flat(now(one.key)) !== flat(one.was))) {
        stopEditing(true);
        if (!editing.sent) toast("The paragraph changed. Your words are kept. Tap its number to compare.");
      }
    }
    paint();
    // After a decision, continue with the next place, or with the change that took its place in the list.
    if (advance && candidate()?.id === advance.id && advance.left > places().length) {
      const n = Math.max(0,places().findIndex(b => b.key === advance.next)), b = places()[n], area = readingArea(), box = b.node.getBoundingClientRect();
      advance = null;
      if (shown(b) && box.top >= area.top && box.bottom <= area.bottom) stand(n); // It is on screen, so the text stays where it is.
      else if (!talking || split.matches) toPlace(n);
    } else if (advance && ![...pending.values()].some(m => m.id === advance.id)) {
      const list = reviews(), next = list[advance.index] || list[0];
      advance = null;
      if (next && (!talking || split.matches)) visit(next);
    }
    if (previous && folded()) for (const m of pending.values()) if ((!m.chat || m.chat === room.id) && !known.has(m.id)) fresh.add(m.id);
    offer();
    const again = looked && !focus && record().find(c => c.id === looked.id);
    if (again && !again.waits) showPast(again,looked.n,false);
    if (journal.open && page === menuPage) {
      const y = pages.scrollTop;
      menu();
      pages.scrollTop = y;
    }
  }

  // One request at a time. Whoever asks meanwhile waits for the same one.
  async function sync(force = false, checkSource = false) {
    if (checkSource && fetching) await fetching;
    if (saving && !force) return saving.catch(() => {});
    if (active() && !fetching && (force || room.draft_version !== shared.version)) fetching = load(checkSource);
    return fetching;
  }

  // A draft event can arrive before the decision response. Use the appended
  // records only on their original base, and never replace a newer device's version.
  async function saveDecision(path, data) {
    const token = generation, before = shared;
    let updated = false;
    try {
      const result = await call(path,{...data,landed:before.landed,include_draft:true});
      const next = result.drafts;
      if (token === generation && next && next.scope === before.scope && shared === before && !fetching &&
          (room.draft_version === before.version || room.draft_version === next.version)) {
        room.draft_version = next.version;
        applyDraft(next);
        updated = true;
      }
      return result;
    } finally {
      if (token === generation) {
        saving = null;
        if (!updated) await sync(true);
      }
    }
  }

  async function load(checkSource) {
    const token = generation;
    try {
      // If another edit arrived in transit, fetch again instead of painting a stale version.
      let next;
      do {
        const wanted = room.draft_version;
        next = await call("-drafts",{landed:shared.landed,check_source:checkSource});
        if (token !== generation) return;
        if (wanted === room.draft_version) break;
      } while (next.version !== room.draft_version);
      if (shared.scope !== next.scope) return sourceChanged(next);
      room.draft_version = next.version;
      if (checkSource || shared.version !== next.version || shared.landed !== next.landed) applyDraft(next);
      if (checkSource) toast("Source checked");
    } catch (error) {
      if (token === generation) toast(error.message);
    } finally {
      if (token === generation) fetching = null;
    }
  }

  // Without the chat its links are out of reach, so a change from this chat comes under review by itself. The page stays
  // where it is, and nothing interrupts what the author is writing.
  function offer() {
    if (!fresh.size || past || peeking) return; // The card shows the answer. Its change waits until the card is away.
    if (!folded() || candidate()) fresh.clear(); // The review bar also leads to the others.
    else if (!hand && !comments.writing() && !input.value.trim()) {
      const change = reviews().find(m => fresh.has(m.id));
      fresh.clear();
      if (change) choose(locate(change.book.at));
    }
    drawNews();
  }
  for (const type of ["input","click","keyup"]) shell.addEventListener(type,() => { if (fresh.size) setTimeout(offer); });

  // An answer without a change waits in the chat. The way there says so. Of several comments, some may only be answered.
  function hear(m) {
    if (!folded() || peeking || !isAgent(m.who)) return;
    if (m.answers ? m.answers.every(a => a.change) : m.book && m.revisions) return;
    heard.add(m.who);
    drawNews();
    showBars();
    remember();
  }

  function drawNews() {
    const from = peeking ? [] : [...new Set([...heard,...reviews().filter(m => fresh.has(m.id)).map(author)].filter(Boolean))];
    rise.classList.toggle("news",!!from.length);
    for (const seat of Object.keys(NAMES)) rise.classList.toggle(seat,from.length === 1 && from[0] === seat);
    rise.title = peeking ? "Hide latest messages" : "Show latest messages" + (from.length ? " · new answer from " + from.map(seat => NAMES[seat]).join(" and ") : "");
    rise.setAttribute("aria-label",rise.title);
  }

  function mark(b, on) {
    b?.keys.forEach(k => blocks.get(k)?.node.classList.toggle("fixed",on));
  }

  // Put one change up for review, or none.
  function choose(scope) {
    if (scope) { stopEditing(true); if (past) hidePast(true); } // One bar at a time.
    if (focus !== scope) {
      const old = focus;
      whole = null;
      mark(old,false);
      focus = scope;
      diff = true;
      for (const b of [old,scope]) b?.keys.forEach(k => blocks.has(k) && render(blocks.get(k)));
    }
    paint();
    remember();
  }

  function selection() {
    const change = candidate();
    if (!change?.edits) return null;
    const index = stop.of === focus ? stop.n : manyPlaces() ? place() : 0;
    const key = [...focus.keys][index], keys = unit(index);
    const all = whole === focus;
    const label = all ? "All " + count(keys.length,"place") : localLabel(key);
    return {at:focus.key, key, keys, all, label, scope:shared.scope};
  }

  const sameTarget = (a,b) => a && b && a.at === b.at && a.scope === b.scope && a.keys.join() === b.keys.join();
  const detached = "This suggestion is no longer available. Tap × to detach your note.";
  function pendingNote(target) {
    const m = pending.get(target.at);
    return m && target.scope === shared.scope && target.keys.every(k => k in m.revisions) ? m : null;
  }
  function returnTo(target) {
    if (!target) return jumpChange();
    if (!pendingNote(target)) return toast(detached);
    uncover();
    const scope = locate(target.at);
    if (scope !== focus) choose(scope);
    const index = [...focus.keys].indexOf(target.key);
    if (!shown(places()[index])) {
      diff = true;
      focus.keys.forEach(k => render(blocks.get(k)));
    }
    whole = target.all && target.keys.length === focus.keys.size ? focus : null;
    stand(index);
    paint();
    toPlace(index);
  }

  // The range controls on the card and beside the keyboard make the same choice.
  function setRange(all) {
    const bound = sameTarget(note(),selection());
    whole = all ? focus : null;
    if (bound) notes.set(room.id,selection());
    paint();
  }

  function hint() {
    const target = note() || selection();
    return target && (manyPlaces() || narrow.matches) ? "Revise " + (target.all ? target.label.toLowerCase() : target.label) + "…" : "What should be different?";
  }

  // The chip replaces the card while the phone keyboard is up. Its cross releases the note, never the suggestion.
  function context() {
    // Keep older messages in place when the line above the message box changes the height of the log.
    const scroll = $("scroll"), log = $("log");
    const offset = !stick ? scroll.scrollTop - log.offsetTop : 0;
    const chip = $("book-context"), here = selection(), target = note() || here;
    const away = target && !sameTarget(target,here), several = !away && manyPlaces() && !allLinked();
    chip.classList.toggle("pinned",!!away);
    chip.classList.toggle("ranges",!!several);
    const parts = [];
    if (target || candidate()) {
      const label = several ? localLabel(here.key) : target?.label || "This change";
      const gone = away && !pendingNote(target);
      const place = action(el("strong",{},label),() => {
        if (several && whole === focus) setRange(false);
        else returnTo(target);
      },"quote");
      if (gone) place.append(el("span",{},"Unavailable"));
      place.prepend(icon("edit"));
      place.title = gone ? detached : several && target.all ? "Revise only " + label : "Return to " + label;
      parts.push(place);
      if (several) {
        place.setAttribute("aria-pressed",String(!target.all));
        const all = action("All " + count(focus.keys.size,"place"),() => setRange(true),"note-all");
        all.setAttribute("aria-pressed",String(target.all));
        all.title = "Use all places of this change";
        parts.push(all);
      }
      parts.push(el("button",{type:"button",id:"book-release",class:"unquote",title:"Write about something else",
        "aria-label":"Write about something else",onclick:() => {
          notes.delete(room.id);
          $("send-error").textContent = "";
          choose(null);
        }},icon("close")));
    }
    chip.replaceChildren(...parts);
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
  const about = () => active() && (using() ? "feedback" : comments.attached().length ? "comments" : !room.busy && (note() || candidate()) && "change");

  // Both can discuss the text, but one of them changes it: whoever answers here, or else the one chosen to write.
  const writer = () => asked !== BOTH ? asked : scribe;
  function setWriter(seat) {
    if (asked !== BOTH) return ask(seat);
    scribe = seat;
    drawButtons();
  }

  function composer() {
    if (!active()) return;
    drawButtons();
    const area = $("book-actions"), status = area.querySelector(".review-status");
    for (const button of area.querySelectorAll("[data-idle]")) button.disabled = !!room.busy || !!changedSource;
    if (status) {
      const offline = events && events.readyState !== EventSource.OPEN;
      status.hidden = !room.busy && !changedSource && !offline;
      status.textContent = changedSource ? "Reload manuscript" : offline ? "Checking connection…" :
        room.busy ? (room.writing ? "Writing…" : "Waiting for reply…") : "";
    }
    offer();
  }

  function paint() {
    mark(focus,true);
    const proposal = candidate(), area = $("book-actions");
    const several = proposal?.edits && focus.keys.size > 1; // Places a single request changed. Its line goes through them.
    area.replaceChildren();
    area.hidden = !proposal && !past;
    const go = (sign,press,label) => {
      const button = action(icon(sign),press,"review-step");
      button.setAttribute("aria-label",button.title = label);
      return button;
    };
    // The request or comment. With several places it also counts them, and arrows lead up and down through the text.
    const request = (asked,many,sign = "feedback") => {
      const line = action(el("span",{},asked),many || past ? () => toPlace(place()) : jumpChange,"review-asked");
      line.title = asked;
      line.prepend(icon(sign));
      return many ? el("div",{class:"review-places"},line,el("small",{"aria-live":"polite"}),
        go("up",() => stepPlace(-1),"Previous place"),go("down",() => stepPlace(1),"Next place")) : line;
    };
    if (past) {
      const {c,spots} = past, seat = everyone.includes(c.by) ? c.by : null;
      const undo = c.undoable && action("Undo",() => takeBack(c,undo),"take-back",true);
      if (undo) undo.title = c.back ? "Wait for a decision again" : "Bring back the earlier words";
      area.append(request(c.title,spots.length > 1,c.hand ? "edit" : "feedback"),
        ...reviewBar(seat,() => { setWriter(seat); if (!folded()) discuss(true); },[el("span",{class:"review-place"},el("span"))],
          undo || "",action("Done",() => hidePast(),"primary")));
    }
    if (proposal) {
      const list = reviews(), name = action(el("span",{},
        (list.length > 1 ? list.indexOf(proposal)+1 + " of " + list.length + (several ? "" : " · ") : "") + (several && list.length > 1 ? "" : shortLabel(focus))),
        several ? () => toPlace(place()) : jumpChange,"review-place");
      name.title = "Return to this change";
      if (several && list.length < 2) name.firstElementChild.dataset.place = ""; // It names the place that is marked.
      // Worth the space only when some selected paragraphs stay as they are, or their number changes.
      const edited = editCount(proposal), all = proposal.book.keys.length;
      if (!several && focus.keys.size > 1 && edited.textContent !== all + " of " + all + " edited") name.firstElementChild.append(" · ",edited);
      const by = author(proposal);
      if (by) name.title = "Written by " + NAMES[by] + ". Return to this change";
      const show = changes => {
        const n = several && place();
        diff = changes;
        focus.keys.forEach(k => render(blocks.get(k)));
        paint();
        if (several && shown(places()[n])) toPlace(n); else jumpChange(); // Both views show the same place.
      };
      const word = whole === focus ? " " + count(focus.keys.size,"place") : "";
      const scope = several && !allLinked() && action("All " + count(focus.keys.size,"place"),() => {
        setRange(true);
        area.querySelector(".review-scope").focus({preventScroll:true});
      },"review-scope");
      if (scope) {
        scope.setAttribute("aria-pressed",String(!!word));
        scope.title = "Review or revise all places of this change";
      }
      const step = lastStep(proposal), back = step && action(icon("undo"),() => stepBack(step,back),"review-step");
      if (step) back.setAttribute("aria-label",back.title = "Undo the last decision");
      const discard = action("Discard" + word, () => decide(false),"danger",true);
      const partner = proposal.edits && everyone.includes(by) && otherSeat(by);
      const rewrite = partner ? action(el("span",{},"Rewrite"), () => decide(null,partner),"review-rewrite " + partner,true) : null;
      if (rewrite) {
        rewrite.prepend(face(partner));
        rewrite.setAttribute("aria-label",rewrite.title = "Reject this wording and ask " + NAMES[partner] +
          (word ? " to rewrite all places" : " to rewrite it"));
      }
      discard.title = proposal.book.join ? "Keep the paragraphs separate" : "Keep the original text";
      if (proposal.edits) {
        if (several && !word) discard.title = "Keep the original text here";
        else if (proposal.comments.length && !step) discard.title += ". The comment stays open";
        area.append(request(proposal.asked,several));
      }
      area.append(...reviewBar(by, () => { setWriter(by); if (!folded()) discuss(true); }, [name,
        // A deletion has nothing left to preview.
        Object.values(proposal.revisions).some(Boolean) ? viewSwitch(diff,show) : null,
        list.length > 1 ? go("left",() => turn(-1),"Previous change") : null,
        list.length > 1 ? go("right",() => turn(1),"Next change") : null],
        discard, rewrite, action("Accept" + word, () => decide(true),"primary",true)));
      const main = area.querySelector(".review-main");
      if (scope || back) {
        const single = scope && action("This place",() => {
          setRange(false);
          area.querySelector(".review-unit").focus({preventScroll:true});
        },"review-unit");
        if (single) single.setAttribute("aria-pressed",String(!word));
        main.before(el("div",{class:"review-range"},back || null,single || el("span",{class:"review-unit"},"Last place"),scope || null));
      }
      main.before(el("div",{class:"review-status",role:"status",hidden:true}));
    }
    drawPlace(); locationBar(); comments.draw();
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
    if (talking && !split.matches) return;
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

  document.fonts.addEventListener("loadingdone",() => { if (active()) pannable(); }); // Letters of another width.

  function locationBar() {
    pannable();
    const title = changedSource ? "Reload manuscript" : (visibleHeading || following.heading || following).title;
    const index = $("book-index").firstElementChild;
    if (index.dataset.title !== title) {
      index.dataset.title = title;
      index.replaceChildren(...typeset(title));
      index.parentNode.title = index.textContent; // In full, since a long one is cut off.
    }
    if (firstRead) { drawFirstRead(); composer(); } // It reads what is in view, also after scrolling beside the chat.
  }

  function track() {
    if (!active() || !panel.clientHeight || arrived === panel.scrollTop) return;
    arrived = null;
    const area = readingArea(), line = readingLine();
    const visible = !diff && candidate() ? paragraphs.filter(p=>!p.node.hidden) : paragraphs;
    following = nearest(visible,line);
    visibleHeading = following.heading;
    const here = document.elementFromPoint(area.left + area.width/2,line);
    const chapter = here?.closest(".book-chapter");
    if (chapter && !chapter.contains(following.node))
      visibleHeading = blocks.get(chapter.querySelector("[data-block]").dataset.block);
    locationBar();
    drawPlace();
    remember();
  }

  function go(b, top = false) {
    if (!b) return;
    // Include the number above the text when navigating to a long paragraph.
    const r = (b.node.closest(".book-line") || b.node).getBoundingClientRect();
    const area = readingArea();
    // On a short phone the arrow and review card can cover the normal reading line.
    let {line,height} = area;
    if (folded() && narrow.matches && focus?.keys.has(b.key)) {
      const sliding = motion ? $("book-actions").offsetHeight + 8 : 0;
      height = panel.getBoundingClientRect().bottom - area.top - dock.offsetHeight - parseFloat(getComputedStyle(dock).marginBottom) - sliding - 48;
      line = Math.min(line,height/2);
    }
    const lift = top || r.height > .8*height ? 14 : line - r.height/2;
    panel.scrollTop += r.top - area.top - lift;
    showBars();
    // The destination counts as the place being read until the text moves, also when it is a short section.
    arrived = panel.scrollTop;
    const heading = b.kind === "heading";
    following = heading ? paragraphs.find(p => b.node.compareDocumentPosition(p.node) & Node.DOCUMENT_POSITION_FOLLOWING) || following : b;
    visibleHeading = heading ? b.titled ? b.above : b : b.heading;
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
    endSlide();
    endCarry();
    if (on) peeking = resume = false; // The whole chat takes the place of the card.
    const from = chatting(), moves = animate && on !== from && !still() && dock.offsetWidth, moving = moves && !split.matches;
    const before = moves && stance(), writing = split.matches && document.activeElement === input;
    // Keep the text visible throughout a slide. Toggling inherited visibility in
    // between layout reads makes WebKit restyle every formula twice.
    if (moving || swipe?.moving) shell.classList.add("sliding");
    // The text keeps its place while its pane changes size.
    const anchor = following;
    const gap = () => anchor.node.getBoundingClientRect().top - panel.getBoundingClientRect().top;
    const held = !paged.matches ? gap() : 0;
    const oldWidth = panel.clientWidth, oldHeight = panel.clientHeight, opening = on && !from;
    // Keep the same line in the shared log when returning from the reader.
    if (!on && from) {
      if (!writing) input.blur();
      discussionOffset = stick ? null : $("scroll").scrollTop - $("log").offsetTop;
      latest = room.messages.at(-1)?.id;
    }
    if (on && folded() && latest !== room.messages.at(-1)?.id) discussionOffset = null; // Up to what is new.
    talking = on;
    if (split.matches) chatHidden = !on;
    if (on) { fresh.clear(); heard.clear(); drawNews(); }
    arrange();
    showModels(false);
    drawButtons();
    remember();
    showBars();
    context(); locationBar(); comments.draw();
    if (!paged.matches && (panel.clientWidth !== oldWidth || panel.clientHeight !== oldHeight)) {
      if (held > panel.clientHeight*.7) go(anchor);
      else { panel.scrollTop += gap() - held; lastY = panel.scrollTop; track(); }
    }
    if (folded()) grow();
    if (opening) {
      grow();
      stick = discussionOffset == null;
      foldLong();
      if (!stick) $("scroll").scrollTop = $("log").offsetTop + discussionOffset;
    }
    if (on) follow();
    if (writing) input.focus({preventScroll:true}); // The cursor goes along.
    if (moving) {
      const after = stance();
      morph(on ? before : after,on ? after : before,on ? 0 : 1);
      glide(on ? 1 : 0);
    } else if (before) carry(on,before);
  }

  // Beside the chat the text is already in view. Only a covered page has to close the chat first.
  function uncover() {
    if (talking && !split.matches) discuss(false);
    peek(false);
  }

  function jumpChange() {
    const k = Object.keys(candidate()?.revisions || {})[0];
    uncover();
    if (focus?.keys.has(k)) toPlace([...focus.keys].indexOf(k));
    else if (focus) go(focus);
  }

  // The places of one change. The arrows start from the place in view, also after scrolling by hand.
  const places = () => past ? past.spots.map(p => p.blocks[0]) : [...focus.keys].map(k => blocks.get(k)), shown = b => !b.node.hidden; // Preview hides paragraphs that go.
  function place() {
    // Keep the last visible mark when the keyboard, chat or a reflow moves the reading line.
    if (stop.of === (past || focus) && (stop.y === panel.scrollTop || !past &&
        (peeking || talking && !split.matches || touch.matches && document.activeElement === input || note()))) return stop.n;
    const all = places();
    return Math.max(0,all.indexOf(nearest(all.filter(shown),readingLine())));
  }
  function toPlace(n) {
    uncover();
    go(places()[n]);
    stand(n);
  }
  function stand(n) {
    stop = {of:past || focus,n,y:panel.scrollTop};
    drawPlace(true);
    remember();
  }
  // A decision is about the place that is marked in the text, together with those that only make sense with it, or about
  // all places at once.
  let whole = null;
  const manyPlaces = () => candidate()?.edits && focus.keys.size > 1;
  const linkedTo = key => shared.linked?.[candidate().id]?.find(group => group.includes(key));
  const allLinked = () => linkedTo(focus.keys.values().next().value)?.length === focus.keys.size;
  function localLabel(key) {
    const linked = linkedTo(key);
    if (!linked) return blocks.get(key).mark;
    const marks = linked.map(k => blocks.get(k).mark).join(" + ");
    return marks.length <= 16 ? marks : count(linked.length,"linked place");
  }
  function unit(n = place()) {
    const keys = [...focus.keys];
    return whole === focus ? keys : linkedTo(keys[n]) || [keys[n]];
  }
  function stepPlace(by) {
    uncover();
    const all = places(), area = readingArea();
    let n = place();
    const box = all[n].node.getBoundingClientRect(), low = Math.min(area.bottom,$("book-actions").getBoundingClientRect().top);
    // The nearest one may itself be the next one that way, also when it lies behind the review bar.
    if (by < 0 ? box.bottom > area.top : box.top < low)
      do n = (n + by + all.length) % all.length; while (!shown(all[n]));
    toPlace(n);
  }
  function drawPlace(moved = false) {
    const line = $("book-actions").querySelector(".review-places small"), index = line ? place() : 0;
    const now = new Set(!past && manyPlaces() ? unit(index) : []);
    for (const node of [...article.getElementsByClassName("here")]) if (!now.has(node.dataset.block)) node.classList.remove("here");
    for (const k of now) blocks.get(k).node.classList.add("here");
    if (past) {
      const {c,spots} = past, text = [c.status === "Earlier" ? c.fate : c.status,when(c.ts),c.fate !== CHANGED && spots[place()].moved && CHANGED].filter(Boolean).join(" · ");
      const node = $("book-actions").querySelector(".review-place > span");
      if (node.textContent !== text) node.textContent = text;
    }
    if (!line) return;
    const n = index + 1, text = n + " of " + places().length;
    moved ||= index !== stop.n || stop.of !== (past || focus);
    stop = {of:past || focus,n:index,y:panel.scrollTop};
    if (line.dataset.text !== text) line.replaceChildren(line.dataset.text = text,el("span",{}," places"));
    if (past) return;
    const marks = [...now].map(k => blocks.get(k).mark), pair = whole !== focus && marks.length > 1 ? marks.join(" and ") + " belong together, so one decision covers them" : "";
    const name = $("book-actions").querySelector(".review-place > span[data-place]");
    if (name) name.textContent = whole === focus ? marks[0] + " +" + (marks.length-1) : marks.join(" + ");
    const range = $("book-actions").querySelector(".review-unit");
    if (range?.matches("button")) {
      const key = [...focus.keys][index], linked = linkedTo(key);
      range.textContent = linked ? linked.length + " linked places" : "Only " + blocks.get(key).mark;
      range.title = "Review or revise " + localLabel(key);
    }
    for (const button of $("book-actions").querySelectorAll(".review-main .danger,.review-main .primary")) {
      button.setAttribute("aria-label",button.textContent + (whole === focus ? "" : pair ? " " + marks.join(" and ") + " together" : " this place"));
    }
    line.classList.toggle("paired",!!pair);
    line.title = pair;
    if (moved) { context(); drawButtons(); }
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

  // The change that an answer or a consensus led to: one that waits, else one that is in the text. A change to that change
  // counts as well, unless it came from something else. Nothing is left of what was discarded.
  function use(id) {
    const list = room.messages;
    let used = null;
    for (let i = list.length - 1; i >= 0; --i) {
      if (list[i].uses !== id) continue;
      const end = list.findIndex((m,n) => n > i && m.who === "user" && !m.aside), made = list.slice(i + 1,end < 0 ? list.length : end).flatMap(m => (m.proposals || []).map(p => ({...m,...p})));
      for (let change of made) {
        for (let next; change && fate(change.id) === "waits" && (next = successor(change.id));) change = next.uses && next.uses !== id ? null : next;
        const end = change && fate(change.id);
        if (end === "waits") return change;
        if (end === "used") used ||= {...change,used:true};
      }
    }
    return used;
  }
  // The shared history covers other chats, and this chat already has a decision made a moment ago. Many buttons ask, so the
  // records are gone through only when there are new ones.
  let decided = {};
  function decisionsOn(id) {
    const own = room.messages, others = shared?.history || [];
    if (decided.own !== own || decided.others !== others || decided.size !== own.length + others.length) {
      const back = new Set(), steps = new Map(), known = new Set();
      for (const list of [others,own]) for (const m of list) for (const i of m.undoes || []) back.add(i);
      for (const list of [others,own]) for (const m of list) {
        if (m.who !== "system" || !m.proposal || !m.revisions || back.has(m.id) || known.has(m.id)) continue;
        known.add(m.id);
        steps.get(m.proposal)?.push(m) || steps.set(m.proposal,[m]);
      }
      decided = {own,others,size:own.length + others.length,steps};
    }
    return decided.steps.get(id) || [];
  }
  function fate(id) {
    const steps = decisionsOn(id);
    return !steps.length || steps.at(-1).left ? "waits" : steps.some(m => Object.keys(m.revisions).length) ? "used" : "discarded";
  }
  function useLink(change) {
    const link = changeLink(change);
    if (!change.used) return link;
    const [part,all] = tally(change.id), label = part < all ? "Accepted " + part + " of " + all : "Accepted";
    link.dataset.outcome = label + " · " + clock(decisionsOn(change.id).at(-1).ts);
    link.classList.add("accepted");
    link.replaceChildren(icon("approved"),"Used");
    link.title = "View changes · " + link.title + " · " + link.dataset.outcome;
    link.setAttribute("aria-label","Used · View changes");
    return link;
  }

  // What became of each comment, below the answer to all of them. A single one needs no list: its link stands in
  // the closing row. The author thinks in comments, so a row shows its comment, not a paragraph.
  function answers(m) {
    const batch = m.batch ? inBatch(m) : [m], all = batch.flatMap(x => x.answers), changes = batch.flatMap(x => (x.proposals || []).map(p => ({...x,...p})));
    const waiting = () => changes.filter(p => pending.get(p.book.at)?.id === p.id).map(p => p.id);
    // The numbers belong to the words of one answer. Together with earlier ones, each row stands for itself.
    const several = all.length > 1, place = id => all.findIndex(a => a.id === id) + 1, number = (...ids) => several && batch.length === 1 ? el("b",{},ids.map(place).filter(Boolean).join(", ")) : null;
    const rows = several ? changes.map(p => [batch.length === 1 ? place(p.comments[0]) : 0,el("li",{},number(...p.comments),
      el("span",{},(p.asked || "").replace(/\s+/g," ")),changeLink(p))]) : [];
    for (const a of all) if (a.note) rows.push([place(a.id),el("li",{},number(a.id),el("span",{class:"bad"},a.note))]);
    if (!rows.length) return null;
    const every = changes.length > 1 && action("Accept " + count(changes.length,"change"),async () => {
      if (saving) return toast("Saving…");
      if (!active() && !await ready()) return;
      const left = waiting(), token = generation;
      if (!left.length) return toast("No matching changes in this manuscript.");
      if (every.textContent !== "Accept " + count(left.length,"change")) {
        every.textContent = "Accept " + count(left.length,"change");
        return toast("Check the updated list before accepting.");
      }
      every.removeAttribute("data-idle");
      every.disabled = true;
      every.textContent = "Saving…";
      try {
        saving = saveDecision("-review",{changes:left,accept:true});
        const {done,unfit,conflicts} = await saving;
        if (token !== generation) return;
        for (const [id,reason] of Object.entries(conflicts || {})) {
          const link = every.closest(".answers")?.querySelector('[data-change="' + id + '"]');
          if (link) {
            link.title = reason + " · Review separately";
            link.textContent = "Review separately";
            link.closest("li").querySelector("span").textContent = reason + " · " + changes.find(c => c.id === id).asked;
          }
        }
        toast(count(done,"change") + " accepted." + (unfit ? " " + unfit + " left for individual review." : ""));
      } catch (error) { if (token === generation) toast(error.message); }
      finally {
        every.dataset.idle = "";
        every.disabled = !!room?.busy;
        every.textContent = "Accept " + count(waiting().length,"change");
      }
    },"accept-all",true);
    return el("div",{class:"answers"},el("ol",{},...rows.sort((a,b) => a[0]-b[0]).map(r => r[1])),every || null);
  }

  // Answers to comments that came one after the other. Their changes are shown together, below the last one.
  const inBatch = m => room.messages.filter(x => x.batch === m.batch && x.answers);
  function rank(m) {
    if (!m.batch) return "alone";
    if (m.batch === room.batch) return "waits";
    const batch = inBatch(m);
    return batch.length < 2 ? "alone" : batch.at(-1) === m ? "last" : "earlier";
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
    const links = new Map([...$("log").querySelectorAll(".view-changes[data-change]:not([data-use])")].map(link => [link.dataset.change,link]));
    for (const m of records) {
      if (m.undoes) { // Undone, so the change waits again.
        const link = links.get(m.reopens);
        if (!link?.dataset.outcome) continue;
        delete link.dataset.outcome;
        link.classList.remove("accepted","kept");
        link.replaceChildren("View changes");
        link.removeAttribute("aria-label");
        link.title = m.book.label;
      }
      if (m.who !== "system" || !m.proposal || !m.revisions) continue;
      const link = links.get(m.proposal);
      if (!link) continue;
      $("message-" + m.id)?.remove();
      if (link.dataset.outcome || m.left) continue; // Some of its places still wait.
      const [used,all] = m.places ? tally(m.proposal) : [Object.keys(m.revisions).length], accepted = used > 0;
      const label = !accepted ? "Discarded" : used < all ? "Accepted " + used + " of " + all : "Accepted";
      link.dataset.outcome = label + " · " + clock(m.ts);
      link.classList.add(accepted ? "accepted" : "kept");
      link.replaceChildren(icon(accepted ? "approved" : "history"),label);
      link.title = "View changes · " + link.title + " · " + link.dataset.outcome;
      link.setAttribute("aria-label",label + " · View changes");
    }
    for (const [id,link] of links) if (!link.dataset.outcome && overtaken(id)) {
      link.dataset.outcome = "Replaced by a newer change";
      link.classList.add("kept");
      link.replaceChildren(icon("history"),"Replaced");
      link.title = "View changes · " + link.title + " · " + link.dataset.outcome;
      link.setAttribute("aria-label","Replaced · View changes");
    }
    for (const list of $("log").querySelectorAll(".answers:has(.accept-all)")) {
      const n = list.querySelectorAll(".view-changes:not([data-outcome])").length;
      const button = list.querySelector(".accept-all");
      if (n < 2) button.remove();
      else if (button.hasAttribute("data-idle")) button.textContent = "Accept " + count(n,"change");
    }
  }

  // How many places of a change were accepted, and how many were decided on.
  function tally(id) {
    const steps = decisionsOn(id).filter(m => m.places), sum = list => list.reduce((n,m) => n + m.places.length,0);
    return [sum(steps.filter(m => Object.keys(m.revisions).length)),sum(steps)];
  }

  // A later change took the place of this one before it was decided. The same rule as in manuscript.py.
  const overtaken = id => !!successor(id);
  function successor(id) {
    if (shared && Object.values(shared.pending).includes(id)) return null;
    let old = null, uses = null;
    for (const m of room.messages) {
      if (m.who === "user" && !m.aside) uses = m.uses;
      for (const p of m.proposals || []) {
        if (old && (p.replaces?.includes(id) || (p.follows || m.follows) === id || p.comments.some(c => old.comments.includes(c)))) return {...m,...p,uses};
        if (p.id === id) old = p;
      }
    }
    return null;
  }

  async function view(message,outcome) {
    if (!active() && !await ready()) return;
    // A reply can be on screen a moment before the draft knows of it.
    if (!outcome && pending.get(message.book.at)?.id !== message.id) await sync(true);
    if (!outcome && pending.get(message.book.at)?.id === message.id) {
      return visit(message);
    }
    const c = record().find(c => c.id === message.id);
    if (c) look(c);
  }

  function editCount(message) {
    const values = Object.values(message.revisions);
    const count = values.reduce((n,t)=>n+(t ? t.split(/\n(?:[ \t]*\n)+/).length : 0),0);
    const label = message.book.keys.length === 1 ? message.book.label.split(" · ").at(-1)
      : values.length + " of " + message.book.keys.length + " edited";
    return el("span",{class:"hint"},label + (count !== values.length ? " → " + count + " ¶" : ""));
  }

  /* ---------- What became of each change ---------- */

  // The words before a change. Older suggestions only recorded their parent, so follow the actual chain and not the
  // most recent text in another chat.
  function prior(m, k) {
    return m.previous?.[k] ?? (m.proposal && shared.history.find(p => p.id === m.proposal)?.revisions[k]) ??
      shared.history.findLast(p => p.who === "system" && p.chat === (m.chat || room.id) && p.ts < m.ts && k in p.revisions)?.revisions[k] ??
      blocks.get(k)?.text ?? "";
  }

  // The places of a change with their words before and after. Paragraphs that were joined or split are one place.
  const sectionOf = item => item.label.split(" · ").slice(0,-1).join(" · "); // "Introduction · ¶2" without its number.
  function pieces(m, here) {
    const left = {...m.revisions}, found = [], path = m.book.path;
    const add = (at,keys,was) => {
      const parts = keys.map(k => left[k]), now = parts.join("\n\n");
      for (const k of keys) delete left[k];
      // Once the words are in the paper, their paragraph has another key.
      const own = keys.map(k => blocks.get(k)), match = own.every(b => b?.kind === "prose") ? own :
        now ? now.split(/\n(?:[ \t]*\n)+/).map(t => here.words.get(path + "\n" + flat(t))) : [];
      const there = match.length && match.every(Boolean) ? match : [];
      found.push({at,path,was,now,blocks:there,name:there[0]?.mark || (m.book.keys.length > 1 ? "" : shortLabel(m.book)) || "¶",
        section:sectionOf(there[0] || m.book)});
    };
    for (const op of m.book.layout?.length ? m.book.layout : [m.book]) {
      const keys = op.split || [op.at];
      if ((op.join || op.split) && keys.every(k => k in left))
        add(op.at,keys,op.join?.some(k => k in (m.previous || {})) ? op.join.map(k => m.previous[k]).filter(Boolean).join("\n\n") : prior(m,op.at));
    }
    for (const k of Object.keys(left)) add(k,[k],prior(m,k));
    return found;
  }

  // Everything that was asked for or done by hand, newest first. One request is one change, however many paragraphs it touched.
  const CHANGED = "Changed since then";
  function record() {
    const all = timeline().filter(m => m.revisions), back = new Set(all.flatMap(m => m.undoes || [])), known = new Set(all.map(m => m.id));
    // Where each paragraph stands, by its key and by its words.
    const here = {order:new Map([...blocks.keys()].map((k,i) => [k,i])), words:new Map(paragraphs.map(b => [b.path + "\n" + flat(current(b)),b]))};
    const done = new Map();
    here.decided = all.filter(m => m.who === "system" && !m.undoes && !back.has(m.id));
    for (const m of here.decided) {
      const id = known.has(m.proposal) ? m.proposal : m.id;
      done.set(id,[...(done.get(id) || []),m]); // One record for each file.
    }
    return all.filter(m => !m.undoes && !back.has(m.id) && (m.who !== "system" || done.get(m.id)?.includes(m)))
      .map(m => describe(m,done.get(m.id) || [],here)).sort((a,b) => b.ts - a.ts);
  }
  function describe(m, done, here) {
    const at = m.book.at, waits = pending.get(at)?.id === m.id, keys = d => Object.keys(d.revisions);
    const accepted = done.filter(d => keys(d).length), mine = d => keys(d).every(k => saved.get(k)?.id === d.id);
    const spot = p => here.order.get(p.blocks[0]?.key) ?? 1e9;
    const list = (waits ? [pending.get(at)] : accepted.length ? accepted : [m]).flatMap(d => pieces(d,here)).sort((a,b) => spot(a) - spot(b));
    for (const p of list) p.moved = !p.blocks.length || (accepted.length && !waits ? p.now ? flat(p.blocks.map(current).join(" ")) !== flat(p.now) : !p.blocks[0].deleted :
      !waits && flat(current(p.blocks[0])) !== flat(p.was));
    // Never decided, and its paragraph went another way since: a thing of the past, whatever the source says.
    const passed = !waits && here.decided.some(d => d.ts > m.ts && d.proposal !== m.id && keys(d).some(k => k in m.revisions));
    const lost = shared.pending[at] === m.id && !waits && !passed || accepted.some(d => keys(d).some(k => shared.saved[k] === d.id && !saved.has(k)));
    const status = waits ? "Pending" : lost ? "Source changed" : accepted.length ? accepted.some(d => keys(d).some(k => saved.get(k)?.id === d.id)) ? "Accepted" : "Earlier" :
      done.length ? "Discarded" : "Earlier";
    // Decided place by place: how many wait, or how many were accepted.
    const all = m.book.keys.length, used = accepted.reduce((n,d) => n + (d.places?.length || 0),0), cut = done.some(d => d.places);
    const part = cut && (waits ? list.length + " of " + all + " places left" : used && used < all ? used + " of " + all + " places" : null);
    const label = m.book.label, model = m.who === "system" ? done[0].proposal && author(m) : author(m);
    return {id:m.id, at, waits, status, part, used, pieces:list, hand:m.hand, by:m.hand || m.who === "user" ? "user" : model || "", back:m.who !== "system",
      ts:(done[0] || m).ts, chat:origin(done[0] || m), label, title:m.asked || (m.hand ? "Edited by hand" : m.who === "system" && !m.proposal ? "Paragraph restored" : label),
      fate:accepted.length ? accepted.every(d => shared.found?.includes(d.id)) ? "Found in source" : list.some(p => p.moved) ? CHANGED : "Accepted in draft" : done.length ? "" : "Replaced by a newer change",
      undoable:!lost && (accepted.length ? accepted.every(mine) : !!done.length && !!m.edits)};
  }
  const difference = (was, now) => /\n[ \t]*\n/.test(was + now) ? changes(was,now,prose) : flat(was) === flat(now) ? changes(was,now,typeset) : changes(flat(was),flat(now),typeset);

  // The text shows an earlier change in its place, as it was decided. Nothing is altered by looking.
  function showPast(c, n = 0, move = true) {
    if (past) hidePast(true);
    if (move) { stopEditing(true); comments.finish(); choose(null); }
    const spots = c.pieces.filter(p => p.blocks.length), at = new Map();
    for (const piece of spots) piece.blocks.forEach((b,i) => at.set(b.key,{piece,first:!i}));
    past = {c,spots,at,keys:new Set(at.keys()),lines:[]};
    for (const k of at.keys()) {
      const b = blocks.get(k);
      if (b.deleted) { // It has no line in the text.
        const line = el("div",{class:"book-line"},el("span",{class:"book-number","data-number":b.mark || "¶"}),b.lead ? el("strong",{},b.node) : b.node);
        b.node.dataset.block = k;
        if (b.after?.isConnected) b.after.parentElement.matches(".led") ? b.after.parentElement.before(line) : b.after.after(line); else b.home.prepend(line);
        past.lines.push(line);
      }
      render(b);
    }
    mark(past,true);
    paint();
    if (move) toPlace(Math.max(0,spots.indexOf(c.pieces[n])));
  }
  function hidePast(quiet) {
    const {keys,lines} = past, top = following?.node.getBoundingClientRect().top;
    mark(past,false);
    past = null;
    for (const line of lines) line.remove();
    for (const k of keys) if (blocks.has(k)) render(blocks.get(k));
    following = near(following) || paragraphs[0];
    if (quiet) return;
    if (following?.node.isConnected && !following.node.hidden) panel.scrollTop += following.node.getBoundingClientRect().top - top;
    paint();
    offer();
  }

  // From Drafts or from the chat: a waiting change comes under review, any other one is shown as it was.
  function look(c, n = 0) {
    if (!c.waits && !c.pieces.some(p => p.blocks.length)) return gone(c);
    if (journal.open) journal.close();
    uncover();
    if (!c.waits) return showPast(c,n);
    visit(pending.get(c.at));
    const i = [...focus.keys].indexOf(c.pieces[n]?.at);
    if (i > 0) toPlace(i);
  }
  // Its paragraphs are no longer in the text, so the words stand on a page of their own.
  function gone(c) {
    const from = journal.open && page === menuPage;
    if (from) menuScroll = pages.scrollTop;
    showPage(c.title);
    pages.append(el("p",{class:"hint"},[c.label,when(c.ts),"No longer in the text"].join(" · ")),
      ...c.pieces.map(p => el("p",{class:"history-prose","data-by":c.by},difference(p.was,p.now))));
    if (from) controls.append(action("Back to drafts",() => { menu(); pages.scrollTop = menuScroll; }));
  }

  async function takeBack(c, button) {
    const n = past?.c.id === c.id ? place() : 0, b = c.pieces[n]?.blocks[0];
    if (button) button.disabled = true;
    try { await call("-undo",{change:c.id}); }
    catch (error) { toast(error.message); if (button) button.disabled = false; return; }
    await sync(true);
    const again = pending.get(c.at);
    if (again) look(record().find(x => x.id === c.id),n);
    else { if (journal.open) journal.close(); uncover(); if (b && blocks.has(b.key)) go(blocks.get(b.key)); }
  }

  /* ---------- Editing by hand ---------- */

  // A paragraph opens in place, and its new words go straight to the working draft. No model and no chat is involved.
  // The words stand in one run. The host puts the line breaks of the source back.
  const typed = text => /(^|[^\\])%/.test(text) ? text : flat(text);

  const typedWords = one => one.field.value !== one.shown ? {was:one.was,text:one.field.value} : one.older;
  const untouched = () => hand.all.every(one => one.field.value === one.shown);

  function keepWords() {
    const words = new Map(unsaved), name = "unsaved-" + room.project;
    for (const one of hand?.all || []) if (typedWords(one)) words.set(one.b.key,typedWords(one));
    try { words.size ? localStorage.setItem(name,JSON.stringify([...words])) : localStorage.removeItem(name); } catch {}
  }

  // A paragraph that opens again after an update keeps its caret. On a touch screen the keyboard waits for a tap on
  // the word in question.
  function edit(b, again) {
    if (past) hidePast();
    if (b.deleted) return;
    const caret = again ? again.caret : matchMedia("(hover: hover)").matches ? 0 : null;
    if (hand?.b === b) return hand.field.focus({preventScroll:true});
    const waiting = [...pending.values()].find(m => [b,b.titled].some(x => x && locate(m.book.at)?.keys.has(x.key)));
    if (waiting) {
      visit(waiting);
      return toast("Accept or discard this change first.");
    }
    comments.finish();
    stopEditing(true);
    if (focus) choose(null);
    const line = b.node.parentElement, save = action("",saveEdit);
    const open = b => {
      const was = current(b), kept = unsaved.get(b.key), shown = b.source ? was : typed(was), fits = kept?.was === was;
      const field = el("textarea",{class:"by-hand" + (b.lead ? " title" : b.source ? " tex" : ""),rows:1,spellcheck:!b.source,autocomplete:"off",
        "aria-label":"Text of " + b.label,value:fits ? kept.text : shown});
      if (b.source) field.autocapitalize = "off";
      unsaved.delete(b.key);
      field.oninput = () => { fitHandEditor(); nameSave(); keepWords(); };
      field.onkeydown = e => {
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveEdit(); }
        else if (e.key === "Enter" && b.lead) { e.preventDefault(); hand.field.focus({preventScroll:true}); } // A title has one line.
        if (e.key === "Escape") { e.stopPropagation(); if (untouched()) stopEditing(true); }
      };
      return {b,was,shown,field,older:fits ? null : kept};
    };
    hand = {...open(b),line,save};
    hand.all = b.titled ? [open(b.titled),hand] : [hand];
    inPlace(line,() => {
      line.classList.add("editing");
      clearKeyboard();
      line.classList.remove("unsaved");
      line.querySelector(":scope > .book-number").append(el("span",{class:"hand-acts"},action("Cancel",() => stopEditing()),save));
      for (const one of hand.all) line.append(one.field,...(one.older ? [el("p",{class:"hint by-hand"},"Your unsaved words: ",one.older.text)] : []));
      shell.classList.add("by-hand-open");
      nameSave();
      fitHandEditor();
    });
    if (!again) { // The top bar comes back, and the line with the buttons stays in sight below it.
      const hidden = readingArea().top + 4 - line.getBoundingClientRect().top;
      if (hidden > 0) panel.scrollTop -= hidden;
    }
    showBars();
    if (caret != null) {
      const {field} = hand.all.find(one => one.b.key === again?.at) || hand;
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
    const empty = one => !one.field.value.trim(), whole = !!hand.b.float; // A caption and the cells of a table stay in it.
    const cut = hand.all.every(empty) && !whole;
    hand.save.textContent = cut ? "Delete" : "Save";
    hand.save.className = cut ? "danger" : "primary";
    hand.save.disabled = !!hand.sending || empty(hand) && whole;
  }

  function fitHandEditor() {
    if (!hand || CSS.supports("field-sizing","content")) return;
    const y = panel.scrollTop;
    for (const {field} of hand.all) {
      field.style.height = "auto";
      field.style.height = field.scrollHeight + "px";
    }
    panel.scrollTop = y;
  }

  // Leaving for something else keeps the words. Cancel throws them away.
  function stopEditing(keep = false) {
    if (!hand) return;
    const {all,line} = hand, words = keep && all.filter(typedWords);
    hand = null;
    for (const one of words || []) unsaved.set(one.b.key,typedWords(one));
    keepWords();
    inPlace(line,() => {
      line.classList.remove("editing");
      line.classList.toggle("unsaved",!!words?.length);
      for (const node of line.querySelectorAll(".by-hand,.hand-acts")) node.remove();
      shell.classList.remove("by-hand-open");
    });
  }

  async function saveEdit() {
    const mine = hand;
    if (!mine || mine.sending) return;
    if (untouched()) return stopEditing();
    mine.sending = true;
    nameSave();
    try {
      const edits = mine.all.filter(one => one.field.value !== one.shown)
        .map(one => ({path:one.b.path,at:one.b.key,was:one.was,text:one.field.value}));
      await call("-edit",{edits});
      await sync(true);
      if (hand === mine) stopEditing();
      for (const one of mine.all) unsaved.delete(one.b.key);
      keepWords();
      blocks.get(mine.b.key)?.node.parentElement.classList.remove("unsaved");
    } catch (error) {
      mine.sending = false;
      if (hand === mine) nameSave();
      toast(error.message);
    }
  }

  function fields() {
    return {path:focus.path, stamp:focus.stamp, at:focus.key, proposal:candidate()?.id};
  }

  async function decide(accept, partner = null) {
    const m = candidate(), token = generation;
    if (!m) return;
    if (saving) return toast("Saving…");
    const keys = [...focus.keys], many = manyPlaces(), n = many ? place() : 0, mine = many ? unit(n) : keys, part = mine.length < keys.length;
    if (part) { // Never about a place that is out of sight.
      const area = readingArea(), box = blocks.get(keys[n]).node.getBoundingClientRect();
      if (box.bottom <= area.top || box.top >= area.bottom) return toPlace(n);
    }
    // An unsent note is about this change, so stay here until it is sent or cleared.
    advance = partner || (!part && input.value.trim()) ? null : {id:m.id, index:reviews().indexOf(m), left:keys.length, next:part && keys.slice(n).concat(keys).find(k => !mine.includes(k))};
    const actions = $("book-actions").querySelector(".review-main");
    for (const button of actions.querySelectorAll("button")) {
      // Incoming comments refresh the composer before the decision returns.
      button.removeAttribute("data-idle");
      button.disabled = true;
    }
    if (!partner) actions.querySelector(accept ? ".primary" : ".danger").textContent = "Saving…";
    try {
      const scope = part ? {places:mine} : {};
      if (partner) saving = saveDecision("-rewrite",{change:m.id,locale:navigator.language,...scope});
      else if (m.edits) saving = saveDecision("-review",{changes:[m.id],accept,...scope});
      else saving = saveDecision("-decision",{...fields(),accept});
      const done = await saving;
      if (token !== generation) return;
      if (partner) setWriter(done.agent);
      if (done.open) toast("Discarded. The comment is open again.");
    }
    catch (error) {
      if (token === generation) { advance = null; toast(error.message); }
    } finally {
      // A failed refresh must not leave the original controls stuck on "Saving".
      if (token === generation && actions.isConnected) paint();
    }
  }

  // The last decision about some places of a change of which others still wait.
  function lastStep(m) {
    if (!m.edits || focus.keys.size >= m.book.keys.length) return null;
    const back = new Set(shared.history.flatMap(x => x.undoes || []));
    return shared.history.findLast(x => x.proposal === m.id && x.places && !back.has(x.id));
  }
  async function stepBack(step, button) {
    if (saving) return toast("Saving…");
    button.disabled = true;
    try { await call("-undo",{change:step.step}); await sync(true); }
    catch (error) { toast(error.message); button.disabled = false; return; }
    const n = candidate()?.id === step.proposal ? places().findIndex(b => step.places.some(k => b.key === k || b.aliases?.includes(k))) : -1;
    if (n >= 0) toPlace(n);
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

  // A first read takes the section in view, up to the next heading, unless the author chose another part.
  let part = null; // {key, name}
  const span = own => own.length > 1 && rangeOf(own[0],own.at(-1)) || own[0];
  const around = () => span(paragraphs.filter(b => running(b) && b.path === following.path && b.heading === following.heading)) || following;
  function section() {
    const chosen = part && locate(part.key);
    if (!chosen) part = null;
    return chosen || around();
  }
  // A heading with everything below it.
  function under(h) {
    const i = headings.indexOf(h), next = headings.findIndex((x,n) => n > i && (x.path !== h.path || x.level <= h.level));
    const own = new Set(headings.slice(i,next < 0 ? undefined : next));
    return span(paragraphs.filter(b => running(b) && (own.has(b.heading) || !h.level && b.path === h.path)));
  }

  async function read(text) {
    const scope = section(), agent = firstReader();
    await call("-turn",{path:scope.path,stamp:scope.stamp,at:scope.key,agent,text,locale:navigator.language});
  }

  // Which part to read: the section in view, the paragraphs selected last, or any chapter or section with all below it.
  function readWhat() {
    showPage("What to read");
    const take = (scope,name) => { part = scope && {key:scope.key,name}; journal.close(); drawFirstRead(); composer(); };
    const row = (title,note,scope,name) => {
      const button = action(el("span",{},title),() => take(scope,name));
      button.append(el("small",{},...note));
      if (part?.key === scope?.key) button.setAttribute("aria-current","true");
      return button;
    };
    const keys = (comments.picked() || []).map(k => blocks.get(k)).filter(b => b?.kind === "prose" && b.path);
    const words = keys.length && span([...new Set([keys[0],keys.at(-1)])]);
    const whole = headings[0].paper && headings.filter(h => !h.level).length === 1 && under(headings[0]);
    pages.append(el("div",{class:"book-list first-parts"},
      row("The section in view",typeset(around().label),null),
      whole ? row("The whole text",typeset(headings[0].title),whole,["All"]) : null,
      words ? row("The paragraphs selected last",typeset(words.label),words,[words.label]) : null));
    contents(h => { const scope = under(h); if (scope) take(scope,[h.title + (headings[headings.indexOf(h)+1]?.level > h.level ? " · all" : "")]); },
      part && headings.find(h => under(h)?.key === part.key));
  }

  // During a review the message is a further wish for that change. Otherwise it goes with the comments, or alone.
  // What is said during a turn, or together with feedback, leaves both where they are.
  let attempt;
  async function send({mode,text,...message}) {
    const alone = mode !== "ask", follow = !alone && !message.feedback;
    if (follow && note() && room.busy) throw Error("Wait for the reply or tap × to detach your note.");
    const target = follow && !room.busy && (note() || selection());
    const change = follow && !room.busy && (target ? pendingNote(target) : candidate());
    if (target && !change) throw Error(detached);
    const ids = alone ? [] : change ?
      (change.comments || []).filter(id => room.comments.some(c => c.id === id)) : comments.attached().map(c => c.id);
    const i = room.messages.findIndex(m => m.id === message.feedback); // It is about what was on screen for the question.
    const place = i >= 0 ? room.messages[i].book?.keys || room.messages.slice(0,i).findLast(m => m.who === "user")?.seen : target?.keys || change && [...focus.keys];
    const versions = Object.fromEntries(ids.map(id => [id,room.comments.find(c => c.id === id)?.revision ?? null]));
    const data = {...message,mode,text,comments:ids,versions,change:change ? change.id : undefined,places:target?.keys,seen:seen(place)};
    const signature = JSON.stringify([room.id,shared.scope,data]);
    if (attempt?.signature !== signature) attempt = {signature,operation:operation()};
    await call("-send",{...data,operation:attempt.operation});
    attempt = null;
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
    contents(h => navigate(h,true),visibleHeading);
  }

  function contents(choose, here) {
    const list = el("nav",{class:"book-list"});
    // A single paper has no chapters to fold, so its sections come first.
    const single = headings[0].paper && headings.filter(h => !h.level).length === 1;
    let group = single && list;
    for (const h of headings) {
      if (single && !h.level) continue;
      const row = action(el("span",{},...typeset(h.label)), () => choose(h));
      row.style.paddingInlineStart = (10+12*(h.level-!!single)) + "px";
      if (single && h.level === 1) row.classList.add("major");
      if (h === here) row.setAttribute("aria-current","true");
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
          children.hidden = (here || visibleHeading)?.path !== h.path;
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
        if (b.gone || b.kind === "prose" && !running(b)) continue; // A title is found as a heading.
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
    // Changes that wait for the rest of their batch are not there yet.
    return [...room.messages.filter(m => m.book && !(m.batch && m.batch === room.batch)).flatMap(m => [m,...(m.proposals || []).map(p => ({...m,text:"",proposals:null,...p}))]),
      ...shared.history.filter(m => m.chat !== room.id)]
      .filter(m => !shared.only || shared.only.includes(m.book.path)) // Another manuscript keeps its own drafts.
      .sort((a,b) => b.ts - a.ts);
  }

  // Accepted text and joined paragraphs lead back to the suggestion they came from.
  function author(m) {
    while (m && !isAgent(m.who)) m = timeline().find(x => x.id === m.proposal);
    return m?.who;
  }

  // Someone who did not write the current wording reads it first.
  function firstReader() {
    const by = author([...section().keys].map(k => saved.get(k)).find(Boolean));
    return by ? everyone.find(seat => seat !== by) : asked === BOTH ? everyone[0] : asked;
  }

  function origin(m) {
    return m.chat ? overview.threads.find(t => t.id === m.chat)?.title || m.title : room.title;
  }

  function menu() {
    menuPage = showPage("Drafts · " + projectName(room));
    if (changedSource) {
      pages.append(el("p",{class:"hint"},"Manuscript changed from " + shared.roots.join(", ") + " to " + changedSource.join(", ") + "."));
      controls.append(action("Reload manuscript",reloadSource,"primary"));
      return;
    }
    sync();
    const check = action("Check source again",async () => {
      check.disabled = true;
      check.textContent = "Checking…";
      await sync(true,true);
      if (check.isConnected) { check.textContent = "Check source again"; check.disabled = false; }
    });
    const total = [...saved.keys()].filter(k => aliases.has(k) || blocks.get(k).aliases || current(blocks.get(k)) !== blocks.get(k).text).length;
    const receiptKey = "copied-" + shared.scope;
    let last;
    try { last = JSON.parse(sessionStorage.getItem(receiptKey)); } catch {}
    const copy = action("Copy accepted edits",() => {
      const current = shared, request = call("-copy",{});
      copyChecked(request.then(r => r.text),async () => {
        const {records} = await request;
        last = {at:Date.now()/1000,records};
        try { sessionStorage.setItem(receiptKey,JSON.stringify(last)); } catch {}
        if (shared !== current) return;
        copied(copy,sum,"Paste into your project chat");
        receipt();
      },"Ready to copy");
    },"primary");
    copy.disabled = !total || !!shared.missing?.length;
    const groups = new Map(["Pending","Accepted","Source changed","Discarded","Earlier"].map(tag => [tag,[]]));
    for (const c of record()) groups.get(c.status).push(c);
    // It counts what the list shows: changes, whatever number of paragraphs each has.
    const sum = el("div",{class:"handoff-count"},count(groups.get("Accepted").length + groups.get("Pending").filter(c => c.used).length,"accepted change"),pending.size ? " · Excludes pending" : null);
    if (total) tools.append(sum);
    controls.append(copy);
    const found = groups.get("Earlier").filter(c => c.fate === "Found in source").length;
    const state = el("small",{role:"status"});
    function receipt() {
      const ids = last?.records || [], matches = ids.filter(id => shared.found?.includes(id)).length;
      const progress = ids.length ? matches + " of " + ids.length + " copied edits found in source" : found ? found + " found in source" : "";
      state.textContent = [total && "Accepted in draft",last && "Copied " + clock(last.at),progress,"Build not verified"].filter(Boolean).join(" · ");
    }
    receipt();
    pages.append(el("div",{class:"handoff-state"},el("div",{},el("strong",{},shared.roots.join(" · ")),state),check));
    if (shared.missing?.length) pages.append(el("p",{class:"problem"},"Missing manuscript files · " + shared.missing.join(", ")));
    const list = el("div",{class:"draft-list"});
    for (const [tag,items] of groups) {
      if (!items.length) continue;
      const label = tag === "Pending" ? pending.size + " pending" : tag;
      // What is settled for good waits folded.
      const settled = ["Discarded","Earlier"].includes(tag), body = el("div",{hidden:settled && !spread.has(tag)});
      const fill = () => { if (!body.hidden && !body.firstChild) body.append(...items.map(draftRow)); }; // There can be hundreds.
      fill();
      const fold = settled && action(tag + " · " + items.length,() => {
        body.hidden = !body.hidden;
        fill();
        if (body.hidden) spread.delete(tag); else spread.add(tag);
        fold.setAttribute("aria-expanded",String(!body.hidden));
      },"draft-group");
      if (fold) { fold.append(icon("down")); fold.setAttribute("aria-expanded",String(!body.hidden)); }
      list.append(el("section",{"data-draft":tag},el("h3",{},fold || label),body));
    }
    if (!list.childElementCount) list.append(el("p",{class:"hint"},"Your changes will appear here."));
    pages.append(list,el("div",{class:"more-drafts"},
      action("Change manuscript",manuscriptForm)));
  }

  // Folded, an entry says what was asked, who wrote it and how many places it touched. Open, it lists them.
  function draftRow(c) {
    const several = c.pieces.length > 1, sections = [...new Set(c.pieces.map(p => p.section))];
    const facts = [c.part ? c.part : several ? count(c.pieces.length,"place") : c.title === c.label ? null : c.label,
      several ? sections[0] + (sections.length > 1 ? " +" + (sections.length-1) : "") : null, when(c.ts),
      c.chat && c.chat !== room.title ? c.chat : null, c.status === "Earlier" ? c.fate : c.status === "Source changed" ? "The paper has other words here" : c.status === "Accepted" && c.pieces.some(p => p.moved) ? CHANGED : null];
    const list = several && el("ol",{class:"draft-places",hidden:!spread.has(c.id)});
    const head = action(el("span",{class:"draft-mark"},c.by && c.by !== "user" ? face(c.by) : icon("edit")),() => {
      if (!several) return look(c);
      list.hidden = !list.hidden;
      if (list.hidden) spread.delete(c.id); else spread.add(c.id);
      unfoldRow();
    },"draft-head");
    head.append(el("span",{class:"draft-what"},el("strong",{},...typeset(c.title)),el("small",{},facts.filter(Boolean).join(" · "))));
    head.title = c.title + (c.by ? " · " + NAMES[c.by] : "");
    const unfoldRow = () => {
      head.setAttribute("aria-expanded",String(!list.hidden));
      if (!list.hidden && !list.childElementCount) list.append(...c.pieces.flatMap((p,n) =>
        [sections.length > 1 && p.section !== c.pieces[n-1]?.section ? el("li",{class:"place-section"},...typeset(p.section)) : null,placeRow(c,p,n)]).filter(Boolean));
    };
    if (several) { head.append(icon("down")); unfoldRow(); }
    const undo = c.undoable && action("Undo",() => takeBack(c,undo),"",true);
    if (undo) undo.title = c.back ? "Back to its changes" : "Bring back the earlier words";
    return el("div",{class:"draft-entry"},el("div",{class:"book-row"},head,undo || null),list || null);
  }
  function placeRow(c, p, n) {
    const go = action(el("strong",{},p.name),() => p.blocks.length || c.waits ? look(c,n) : gone(c),"place-row");
    go.append(el("span",{"data-by":c.by},...glimpse(p.was,p.now)));
    // One deleted paragraph can come back while the rest of the change stays.
    const b = c.status === "Accepted" && !p.now && p.blocks[0]?.deleted && !p.moved && p.blocks[0];
    const restore = b && action("Restore",async () => {
      restore.disabled = true;
      try { await call("-restore",{path:b.path,stamp:b.stamp,at:b.key}); await sync(true); }
      catch (error) { toast(error.message); restore.disabled = false; }
    },"",true);
    restore?.setAttribute?.("aria-label","Restore " + p.name);
    return el("li",{},go,restore || null);
  }
  // The first words that changed, with a few before them.
  function glimpse(was, now) {
    const a = notation.words(flat(was)), b = notation.words(flat(now));
    let i = 0, j = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) ++i;
    while (j < a.length-i && j < b.length-i && a.at(-1-j) === b.at(-1-j)) ++j;
    const from = Math.max(0,i-5), cut = words => words.slice(from,Math.max(i,words.length-j)+12).join("");
    return [from ? "… " : "",changes(cut(a),cut(b),typeset)];
  }

  const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

  // When the keyboard opens, keep the marked words in the space above the note. A later scroll is the reader's own.
  let keyboardTimer;
  function showMark() {
    clearTimeout(keyboardTimer);
    if (!folded() || !touch.matches || tablet.matches || document.activeElement !== input) return;
    const target = selection(), y = panel.scrollTop;
    if (!target || note() && !sameTarget(note(),target)) return;
    keyboardTimer = setTimeout(() => {
      if (!folded() || document.activeElement !== input || panel.scrollTop !== y || !sameTarget(target,selection())) return;
      const b = blocks.get(target.key), node = b?.node;
      if (!node || node.hidden) return;
      const top = Math.max(visualViewport.offsetTop,panel.getBoundingClientRect().top + bars()) + 6;
      const bottom = dock.getBoundingClientRect().top - 8;
      const box = node.getBoundingClientRect();
      if (box.bottom <= top || box.top >= panel.getBoundingClientRect().bottom || bottom <= top) return;
      const words = box.height <= bottom-top ? box : (node.querySelector("ins,del") || node).getBoundingClientRect();
      if (words.bottom > bottom) panel.scrollTop += Math.min(words.bottom-bottom,Math.max(0,words.top-top));
    },220);
  }

  // The message box is the same one with the chat and with the text. It rests in one row, and opens to two for writing. On
  // a computer the cursor often stands in it already, so there it opens for a click or the first letter.
  function fit(smooth) {
    if (motion) return;
    const at = document.activeElement, used = touch.matches ? at === input : awake && entry.contains(at);
    const slim = !input.value && !used && !entry.matches(".held");
    if (slim === entry.classList.contains("slim")) return;
    const from = smooth && !still() && entry.offsetWidth && stance(), until = performance.now() + 200;
    entry.classList.toggle("slim",slim);
    if (!slim) sizeInput();
    else if (!$("model-sheet").open) showCard(null);
    const keep = () => { follow(); if (from && performance.now() < until) requestAnimationFrame(keep); };
    keep(); // The end of the chat stays above the box.
    if (!from) return;
    const [[box,...heights],[words,...places]] = reshape(from,stance()), options = {duration:180, easing:"ease-out"};
    entry.classList.add("moving");
    box.animate(heights,options).onfinish = () => { if (!motion) entry.classList.remove("moving"); };
    words.animate(places,options);
  }
  // The keyboard leaves no room for the card, which comes back when the writing is done.
  shell.addEventListener("focusin",e => {
    if (!peeking || !touch.matches || !e.target.matches("textarea,input") || $("scroll").contains(e.target)) return;
    resume = e.target === input;
    peek(false);
  });
  input.addEventListener("blur",() => { if (resume) { resume = false; peek(folded()); } });
  // After sending, the text has the whole screen again, without the keyboard.
  const rest = () => {
    awake = false;
    if (!input.value && room && notes.delete(room.id) && active()) context();
    if (folded() && (touch.matches || narrow.matches)) input.blur();
    fit(true);
  };
  input.addEventListener("pointerdown",() => { awake = true; fit(true); });
  input.addEventListener("input",() => {
    awake = document.activeElement === input;
    if (active()) {
      if (!input.value.trim()) {
        if (notes.delete(room.id)) context();
      } else if (!note() && !firstRead && currentMode === "ask" && about() === "change" && candidate()?.edits) {
        notes.set(room.id,selection());
      }
    }
    fit(true);
  });
  input.addEventListener("focus",() => { if (active()) showBars(); fit(true); });
  entry.addEventListener("focusout",e => { // Not when the keys go on to its buttons or models, or another window comes to the front.
    if (!touch.matches && (entry.contains(e.relatedTarget) || $("model-sheet").contains(e.relatedTarget) || document.activeElement === input)) return;
    awake = false;
    fit(true);
  });

  // Where the box is, and where its first line of words starts, counted from its lower left corner.
  function stance(slim = entry.classList.contains("slim")) {
    const was = entry.classList.contains("slim");
    entry.classList.toggle("slim",slim);
    const box = entry.getBoundingClientRect(), words = input.getBoundingClientRect(), css = getComputedStyle(input);
    const at = {left:box.left, width:box.width, height:box.height, bottom:box.bottom, column:following?.node.getBoundingClientRect().left || 0,
      x:words.left-box.left+parseFloat(css.paddingLeft), y:box.bottom-words.top-parseFloat(css.paddingTop)-parseFloat(css.lineHeight)/2,
      bar:$("book-actions").getBoundingClientRect(), top:header.getBoundingClientRect(), log:$("scroll").getBoundingClientRect()};
    entry.classList.toggle("slim",was);
    return at;
  }

  // From one row to two and back. The lower edge and the buttons stay, and the words pass the logo on the way up, never
  // under it.
  function reshape(a, b) {
    const css = getComputedStyle(input), slim = entry.classList.contains("slim");
    entry.classList.remove("slim");
    const x = parseFloat(css.paddingLeft), y = parseFloat(css.paddingTop) + parseFloat(css.lineHeight)/2;
    entry.classList.toggle("slim",slim);
    const words = (x1, s) => ({transform:"translate(" + (x1-x) + "px," + (s.height-s.y-y) + "px)"});
    const high = a.height < b.height ? b : a, low = high === a ? b : a;
    return [[entry,{height:a.height + "px"},{height:b.height + "px"}],
      [input,words(a.x,a),{...words(low.x,high),offset:high === b ? .55 : .45},words(b.x,b)]];
  }

  // Prepare the change between text (0) and chat (1). Where the chat covers the text, it slides in like a sheet. It comes
  // from the left, where it stands on a wide screen. The message box stays where it is.
  function morph(text, chat, at) {
    const width = shell.clientWidth, gap = 8;
    $("scroll").style.setProperty("--below",shell.getBoundingClientRect().bottom - chat.log.bottom + "px");
    shell.classList.add("sliding");
    const writing = Math.abs(text.height-chat.height) > 1; // Only then the box changes on the way.
    if (writing) { entry.classList.remove("slim"); entry.classList.add("moving"); }
    // What the review bar stands on, without the line that names it in the chat.
    const line = $("book-line"), rows = [$("options"),$("first-read"),$("reply-preview"),$("book-notes").hidden ? null : line];
    const under = rows.reduce((sum,row) => sum + (row?.offsetHeight ? row.offsetHeight + parseFloat(getComputedStyle(dock).rowGap) : 0),text.height + gap);
    $("book-actions").style.setProperty("--under",under + "px");
    const across = (node, from, to) => [node,{transform:"translateX(" + from + "px)"},{transform:"translateX(" + to + "px)"}];
    const steps = [...[header,$("scroll"),$("book-shade")].map(node => across(node,-width,0)), across(panel,0,width/4),
      across($("book-actions"),0,width), ...(writing ? reshape(text,chat) : [])]; // The chat pushes the review bar out ahead of it.
    if ($("book-notes").hidden) steps.push([line,{opacity:0},{opacity:0,offset:.6},{opacity:1}]);
    motion = {at, moves:steps.map(([node,...frames]) => {
      const move = node.animate(frames,{duration:1000, fill:"both"});
      move.pause();
      return move;
    })};
    show(at);
  }

  // Side by side the message box travels between the chat and the foot of the text. The text moves over with it.
  let carrying;
  function carry(on, was) {
    const now = stance(), dx = was.left-now.left, dy = was.bottom-now.bottom, home = shell.getBoundingClientRect();
    const run = (node, ...frames) => node.animate(frames,{duration:300, easing:"cubic-bezier(.3,.7,.1,1)"});
    const from = (node, x, y = 0) => run(node,{translate:x + "px " + y + "px"},{translate:"0px 0px"});
    const moves = [run(entry,{translate:dx + "px " + dy + "px", width:was.width + "px"},{translate:"0px 0px", width:now.width + "px"}),
      from(panel,was.column-now.column), ...["first-read","reply-preview","book-line"].map(id => from($(id),dx,dy))];
    const middle = r => r.left + r.width/2;
    // The review bar keeps clear of the box: over it while both are at the foot of the text, at its side afterwards.
    if (was.bar.width && now.bar.width) {
      const x = middle(was.bar)-middle(now.bar), y = was.bar.bottom-now.bar.bottom, at = (x,y) => ({translate:x + "px " + y + "px"});
      moves.push(run($("book-actions"),at(x,y),on ? {...at(.2*x,y),offset:.8} : {...at(.8*x,0),offset:.2},at(0,0)));
    }
    if (on) for (const node of [$("book-shade"),divider]) moves.push(run(node,{opacity:0},{opacity:0,offset:.9},{opacity:1}));
    if (!on) {
      // The chat fades where it stood.
      shell.classList.add("parting");
      for (const [node,box] of [[header,was.top],[$("scroll"),was.log]]) {
        for (const side of ["left","top"]) node.style.setProperty("--" + side,box[side] - home[side] + "px");
        for (const side of ["width","height"]) node.style.setProperty("--" + side,box[side] + "px");
      }
    }
    const away = {translate:"-40px 0px", opacity:0}, here = {translate:"0px 0px", opacity:1};
    for (const node of [header,$("scroll")]) moves.push(on ? run(node,away,here) : run(node,here,{...away,offset:.5},away));
    carrying = moves;
    moves[0].onfinish = endCarry;
  }
  function endCarry() {
    if (!carrying) return;
    for (const move of carrying) { move.onfinish = null; move.cancel(); }
    carrying = null;
    shell.classList.remove("parting");
    placeFloats();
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
    entry.classList.remove("moving");
    fit();
    done?.();
  }

  // Swipe between the manuscript and its current discussion: right to the chat, left to the text, like pages that
  // lie side by side.
  function dragTo(dx) {
    if (!swipe.moving) {
      swipe.moving = true;
      if (swipe.opening) {
        const text = stance();
        discuss(true,false);
        morph(text,stance(),0);
      } else morph(stance(!input.value),stance(),1);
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
      if (motion || !active() || pane !== (chatting() ? $("scroll") : panel) || e.touches.length !== 1 ||
          !$("model-panel").hidden || journal.open ||
          e.target.closest("button:not(.book-image),a,summary,input,textarea,select,pre,.table,.tex-preview,.book-wide.pan")) return;
      const {clientX:x,clientY:y,identifier} = e.touches[0];
      if (x < 24 || x > innerWidth-24) return;
      swipe = {pane,opening:!chatting(),x,y,identifier,time:e.timeStamp,last:x,lastTime:e.timeStamp,speed:0};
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
      else if (far > 56) discuss(!chatting());
    });
  }

  // On a touch screen a tap in the text first ends the writing below it. It does nothing else.
  let wrote = false;
  article.addEventListener("pointerdown",e => { wrote = e.pointerType !== "mouse" && document.activeElement === input; });
  article.addEventListener("click", e => {
    if (wrote) { wrote = false; return input.blur(); }
    const number = e.target.closest(".book-number");
    if (e.target.closest(".hand-acts")) return;
    if (number) return edit(blocks.get(number.parentElement.querySelector(":scope > .book-para").dataset.block));
    if (e.target.closest(".by-hand")) return;
    if (hand && untouched()) stopEditing(true);
    if (!getSelection().isCollapsed) return;
    const node = e.target.closest(".book-para"), comment = node && comments.at(e.clientX,e.clientY,node);
    const at = !past && manyPlaces() ? [...focus.keys].indexOf(node?.dataset.block) : -1;
    if (comment && !(at >= 0 && focus.key === "comment:" + comment.change)) {
      const change = pending.get("comment:" + comment.change);
      return comment.state === "changed" && change ? visit(change) : comments.open(comment);
    }
    // A tap elsewhere in the text puts the review away. The change keeps waiting.
    if (at >= 0) stand(at); // The place to decide on.
    if (focus && !focus.keys.has(node?.dataset.block)) choose(null);
    if (past && !past.keys.has(node?.dataset.block)) hidePast();
  });
  const comments = makeComments({foot,operation,stale:() => !!changedSource,looking:() => !!past,active,locate,paragraphs,visit,split,still,call,
    inScope:path => paragraphs.some(b => b.path === path), wording:targetText,
    change:id => pending.get("comment:" + id),
    // The message is about something else for now: a first read, a plan, a debate or a change under review.
    aside:() => firstRead || !room.busy && (currentMode !== "ask" || !using() && !!(note() || candidate())), feedback:() => using(), ready,
    release() { if (using()) quotes.delete(room.id); notes.delete(room.id); firstRead = false; currentMode = "ask"; drawComposer(); choose(null); },
    show(b, spot) {
      uncover();
      if (!spot) return go(b);
      const area = readingArea();
      if (spot.top < area.top+20 || spot.bottom > area.bottom-90) panel.scrollTop += spot.top - area.top - Math.min(area.line,area.height*.3);
    },
    // One comment on its own. A change has one writer: with both chosen, the one who wrote the latest change goes on.
    post:(comment,targets) => call("-send",{mode:"ask",operation:comment.operation,comment,targets,seen:seen(comment.parts.map(p => p.key)),locale:navigator.language}),
    writer:() => { const to = recipients(); return to.length === 1 ? to[0] : room.messages.findLast(m => everyone.includes(m.who) && m.proposals?.length)?.who || lead(); },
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
  const reflow = new ResizeObserver(() => {
    if (!active() || !following) return;
    progress(); // Rotation, a new font or a loaded figure can change the range without a scroll.
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(track,120);
  });
  reflow.observe(panel);
  reflow.observe(article,{box:"border-box"});
  // Reflow notes when the chat pane changes width.
  let inputWidth;
  new ResizeObserver(() => {
    if (active() && input.clientWidth !== inputWidth) {
      inputWidth = input.clientWidth;
      if (input.value) grow();
    }
  }).observe(input);
  // The buttons to the chat and back leave the cursor in the message box.
  for (const way of [$("chat-hide"),$("chat-show")])
    way.addEventListener("mousedown",e => { if (active() && split.matches && document.activeElement === input) e.preventDefault(); });
  $("chat-hide").onclick = () => active() ? discuss(false) : open(false);
  $("chat-show").onclick = () => discuss(true);
  rise.onclick = () => { if (!pulledAway) peek(!peeking); };
  document.addEventListener("keydown",e => {
    if (e.key !== "Escape" || !peeking || e.defaultPrevented || e.isComposing || openPanel() || !$("model-panel").hidden || comments.writing() || hand) return;
    peek(false);
  });
  $("book-index").onclick = () => changedSource ? reloadSource() : index();
  $("book-size").onclick = zoom;
  $("book-find").onclick = search;
  $("book-menu").onclick = menu;
  $("book-exit").onclick = () => close();
  return {active,sourceChanged,scope:() => shared?.scope,away,fit,use,useLink,rewrap,rest,foot,talking:() => talking,hear,open,close,arrange,sync,review,composer,about,hint,showMark,writer,send,firstRead:read,addRevision,answers,rank,showDecisions,setWriter,quoted,firstReader,
    uncover,comments,talk() { if (active() && !talking) discuss(true,false); },
    readWhat, readHere() { part = null; },
    section:() => section() && part ? part.name.flatMap(t => typeset(t)) : typeset((following.heading || following).title || shortLabel(following))};
}
