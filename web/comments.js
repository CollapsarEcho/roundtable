"use strict";

// Comments on any words of the manuscript. They stay with the text on every device, and the author sends
// them together. The reader hands over what is needed to find words on the page and to move around in it.
function makeComments(reader) {
  const {operation, active, inScope, locate, wording, paragraphs, change, visit, show, aside, feedback, release, ready, call, redraw, split, still, foot, post, writer} = reader;
  const article = $("book-pages"), panel = $("book"), shell = panel.closest(".room");
  const box = $("comment-box"), list = $("comment-list"), capsule = $("book-notes");
  const touch = matchMedia("(hover: none) and (pointer: coarse)");
  const places = new Map(), choices = new Map(), removed = new Map(), attempts = new WeakMap(), versions = new Map();
  let editing, reselect, field, timer, pending, waiting, picked; // `picked`: the paragraphs of the words selected last.

  const paused = new Map();
  function pause(key) {
    if (editing && field.value.trim()) paused.set(key,{c:editing,text:field.value});
    shut();
  }
  function resume(key) {
    const pending = paused.get(key);
    if (!pending || editing) return;
    open(pending.c);
    if (!field) return;
    field.value = pending.text;
    field.dispatchEvent(new Event("input"));
    paused.delete(key);
    toast("Unsent comment restored");
  }

  const all = () => active() ? (room.comments || []).filter(c => inScope(c.path)) : [];
  // A change that no longer fits, or that somebody took back, leaves its comment open.
  // One whose change waits for the rest of its batch is still with the model.
  const state = c => c.held ? "sent" : c.state !== "changed" ? c.state : change(c.change) ? "changed" : "open";
  const unsent = () => all().filter(c => state(c) === "open");
  const attached = () => inOrder(unsent().filter(going())); // Also while an answer runs. They are next in line then.
  // Which comments go with the next message. Feedback takes those along that it answers. Once both have given their
  // feedback on a comment, it waits until the author picks one of the two, or ticks it again.
  function going() {
    if (aside()) return () => false;
    const source = feedback(), given = source ? answered(source) : heard();
    return c => source ? given.has(c.id) && choices.get(c.id) !== false : choices.get(c.id) ?? (!given.has(c.id) && !c.note?.startsWith("Check coverage"));
  }
  const both = m => m.stage === "paired_answer" && m.status === "ok";
  // The comments that a message answers. Others may have been sent in between.
  function asked(i) {
    const {asks} = room.messages[i], before = room.messages.slice(0,i);
    return (asks ? before.filter(m => asks.includes(m.id)) : [before.findLast(m => m.who === "user" && !m.aside)]).flatMap(m => m?.comments || []);
  }
  function answered(id) {
    const i = room.messages.findIndex(m => m.id === id);
    return new Set((i >= 0 && both(room.messages[i]) ? asked(i) : []).map(c => c.id));
  }
  function heard() {
    const words = new Map();
    room.messages.forEach((m,i) => {
      if (m.who === "user" && !m.aside) for (const c of m.comments || []) words.delete(c.id); // Asked again. Only the latest answer counts.
      if (both(m)) for (const c of asked(i)) words.set(c.id,c.text);
    });
    return new Set(unsent().filter(c => words.get(c.id) === c.text).map(c => c.id)); // Not when it was rewritten since.
  }

  /* ---------- Where a comment stands ---------- */

  const units = (text, points) => [...text].slice(0,points).join("").length;
  // The server follows each marked interval through revisions. Never jump to a nearby copy.
  function find(c) {
    return c.parts.map(part => {
      const {key,span,text} = part;
      let b = locate(key), at = -1;
      if (b?.deleted) return null;
      if (b?.kind !== "prose") b = null;
      if (b && !part.lost) {
        const pos = units(wording(b),span[0]);
        if (wording(b).startsWith(text,pos)) at = pos;
      }
      if (!b && !part.lost) {
        const others = paragraphs.filter(p => p.path === c.path && p !== b && wording(p).includes(text));
        if (others.length === 1 && wording(others[0]).indexOf(text) === wording(others[0]).lastIndexOf(text)) { b = others[0]; at = wording(b).indexOf(text); }
      }
      if (b && at >= 0 && part.context) {
        const [left,right] = part.context;
        if (!wording(b).slice(0,at).endsWith(left) || !wording(b).slice(at+text.length).startsWith(right)) at = -1;
      }
      return b && {b, part, words:at < 0 ? null : [at,at+text.length]};
    }).filter(Boolean);
  }
  // In an equation or table: the words as they are printed, or all of it.
  function printed(node, {text,shown}) {
    const range = document.createRange(), walk = document.createTreeWalker(node,NodeFilter.SHOW_TEXT), words = shown || text;
    range.selectNodeContents(node);
    for (let n; n = walk.nextNode();) if (n.data.includes(words)) {
      range.setStart(n,n.data.indexOf(words));
      range.setEnd(n,n.data.indexOf(words)+words.length);
      break;
    }
    return range;
  }
  // Some of its words are gone from the text. The comment stays, and says so.
  function outdated(c) {
    const found = find(c);
    return found.length < c.parts.length || found.some(p => !p.words);
  }
  const CHANGED = "The marked text has changed", UNFIT = "Another change rewrote these words. Send it again";
  function inOrder(comments) {
    const spot = new Map(comments.map(c => {
      const [first] = find(c);
      return [c, first ? paragraphs.indexOf(first.b) + (first.words ? first.words[0]/1e6 : 0) : 1e9];
    }));
    return comments.sort((a,b) => spot.get(a) - spot.get(b));
  }

  // The marks are painted over the text. Its nodes stay as they are, so selecting and comparing still work.
  const paints = window.CSS?.highlights && window.Highlight ? {comment:new Highlight(), "comment-open":new Highlight()} : null;
  if (paints) for (const [name,paint] of Object.entries(paints)) { paint.priority = name === "comment" ? 0 : 1; CSS.highlights.set(name,paint); }

  function mark() {
    pending = 0;
    places.clear();
    if (paints) for (const paint of Object.values(paints)) paint.clear();
    for (const node of article.querySelectorAll(".noted")) node.classList.remove("noted","noted-open");
    if (!active()) return;
    const drawn = all().filter(c => c.id !== editing?.id);
    if (editing) drawn.push(editing);
    for (const c of drawn) {
      const ranges = find(c).map(({b,words,part}) => words && !b.node.classList.contains("show-diff") &&
        (b.source ? printed(b.node,part) : notation.range(b.node,wording(b),words))).filter(Boolean);
      places.set(c.id,ranges);
      if (paints) for (const range of ranges) paints[c === editing ? "comment-open" : "comment"].add(range);
      // Safari does not paint such marks on formulas, so a formula carries its own.
      for (const range of ranges) {
        const around = range.commonAncestorContainer, near = around.nodeType === 1 ? around : around.parentElement;
        for (const node of near.querySelectorAll(".tex-preview")) if (range.intersectsNode(node)) node.classList.add("noted",...(c === editing ? ["noted-open"] : []));
      }
    }
  }
  function refresh() { pending ||= requestAnimationFrame(mark); }

  // The comment under a finger or the pointer. Where several overlap, the shortest one.
  function at(x, y, node) {
    const near = touch.matches ? 5 : 1, hits = [];
    for (const c of all()) for (const range of places.get(c.id) || []) {
      if (!node.contains(range.startContainer)) continue;
      if ([...range.getClientRects()].some(r => x >= r.left-near && x <= r.right+near && y >= r.top-near && y <= r.bottom+near))
        hits.push([range.toString().length,c]);
    }
    return hits.sort((a,b) => a[0]-b[0])[0]?.[1];
  }

  /* ---------- From selected words to a comment ---------- */

  // One part for each paragraph the selection touches. Headings in the contents and figures in between are left out.
  function pick(range) {
    const parts = [];
    let path;
    for (const b of paragraphs) {
      if (b.node.hidden || !range.intersectsNode(b.node)) continue;
      if (path && b.path !== path) break;
      if (b.node.classList.contains("show-diff")) return null;
      const part = document.createRange();
      part.selectNodeContents(b.node);
      if (part.compareBoundaryPoints(Range.START_TO_START,range) < 0) part.setStart(range.startContainer,range.startOffset);
      if (part.compareBoundaryPoints(Range.END_TO_END,range) > 0) part.setEnd(range.endContainer,range.endOffset);
      if (b.source) { // The page shows something else than its source. Words that stand there once are found, otherwise all of it is meant.
        const seen = part.toString().replace(/\s+/g," ").trim(), source = wording(b), at = source.indexOf(seen);
        if (part.collapsed || !seen) continue;
        const once = b.tag !== "Equation" && at >= 0 && source.indexOf(seen,at+1) < 0, start = [...source.slice(0,once ? at : 0)].length, text = once ? seen : source;
        parts.push({key:b.key,span:[start,start+[...text].length],text,...(once ? {} : {shown:b.tag === "Equation" ? b.mark : seen.slice(0,4000)})});
        path = b.path;
        continue;
      }
      let found = !part.collapsed && notation.selection(b.node,wording(b),part);
      if (!found) {
        if (!part.toString().trim()) continue;
        part.selectNodeContents(b.node); // A publication and the like count as a whole.
        found = notation.selection(b.node,wording(b),part);
        if (!found) continue;
      }
      parts.push({key:b.key,span:found.span,text:found.text});
      path = b.path;
    }
    for (const p of parts) {
      const block = locate(p.key), points = [...wording(block)], [a,b] = p.span;
      p.context = [points.slice(Math.max(0,a-24),a).join(""),points.slice(b,b+24).join("")];
      p.stamp = block.stamp;
    }
    return parts.length ? {path,parts} : undefined;
  }

  function selected() {
    const now = getSelection();
    return active() && !article.contains(document.activeElement?.closest("textarea")) && now.rangeCount && !now.isCollapsed && article.contains(now.getRangeAt(0).commonAncestorContainer) ? now.getRangeAt(0) : null;
  }

  // With a mouse the window opens when the button is let go. On a touch screen it waits until the handles rest,
  // stays clear of the keyboard, and follows a selection that still grows.
  function offer() {
    clearTimeout(timer);
    const range = selected(), picked = range && pick(range);
    if (picked === null) toast(reader.looking() ? "Tap Done before selecting this text." : "Choose Preview before selecting changed text.");
    if (!picked || (editing && (editing.id || field.value.trim()))) return;
    const c = reselect;
    reselect = null;
    open(c ? {...c,...picked,reselect:true,note:""} : {text:"",...picked},range.getBoundingClientRect());
  }
  document.addEventListener("selectionchange",() => {
    if (!touch.matches) return;
    clearTimeout(timer);
    if (selected() && document.activeElement !== field) timer = setTimeout(offer,260);
  });
  article.addEventListener("pointerdown",() => clearTimeout(timer));
  document.addEventListener("pointerup",event => {
    if (event.pointerType !== "mouse" || touch.matches || !selected() || box.contains(event.target)) return;
    clearTimeout(timer);
    timer = setTimeout(offer,180); // A third click may still take the whole paragraph.
  });

  /* ---------- The comment window ---------- */

  const quoteOf = c => c.parts.map(p => (p.shown || p.text).replace(/\s+/g," ").trim()).join(" ¶ ");
  function excerpt(text, limit) {
    const part = notation.excerpt(text,limit);
    return ["“",...notation.parts(part),part.length < text.length ? "…”" : "”"];
  }

  // What needs no words of its own goes out with one tap. What each request means stands in comments.py.
  const asksFor = c => [["polish","Polish"],["shorten","Shorten"],c.parts.length > 1 ? ["merge","Merge"] : ["connect","Connect"]];

  // The same form stands next to the words, and in the list above the message box.
  function form(c, place) {
    const quote = quoteOf(c), old = c.text;
    const input = el("textarea",{rows:2,maxLength:4000,placeholder:"Add a comment…","aria-label":"Comment",value:old});
    const words = action(el("span",{},...excerpt(quote,140)),() => { finish(); go(c); },"comment-quote");
    words.title = "Show in the text";
    const trash = action(icon("trash",false),() => c.id ? remove(c) : shut(),"comment-delete");
    trash.setAttribute("aria-label",trash.title = "Delete comment");
    const save = action("Save",() => keep(),"comment-save");
    save.title = "Keep it for later";
    const go = action(icon("above",false),() => { if (input.value.trim()) sendOff(); },"comment-send");
    const to = recipients();
    go.dataset.agent = to.length > 1 ? BOTH : to[0];
    go.setAttribute("aria-label",go.title = (to.length > 1 ? "Ask for feedback from " : "Send to ") + crowd(go.dataset.agent));
    const asks = c.id ? null : el("div",{class:"comment-asks",role:"group","aria-label":"Send at once"},...asksFor(c).map(([ask,name]) => {
      const button = action(name,() => put(name,ask,[writer()]));
      button.title = name + " with " + NAMES[writer()];
      return button;
    }));
    const route = el("div",{class:"comment-route"});
    const problem = el("p",{class:"problem",role:"alert"});
    const grow = () => {
      save.disabled = !input.value.trim();
      go.classList.toggle("idle",save.disabled);
      if (asks) asks.hidden = !save.disabled;
      route.textContent = asks && !asks.hidden ? "Quick edits · " + NAMES[writer()] + " writes" :
        (room.busy ? "Send next · " : "") + (to.length > 1 ? "Both review" : "Send to " + NAMES[to[0]]);
      input.style.height = "auto";
      input.style.height = input.scrollHeight + 2 + "px";
    };
    input.oninput = grow;
    input.onkeydown = event => {
      if (event.isComposing || event.keyCode === 229) return; // Enter can confirm an IME candidate.
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); finish(); }
      else if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); if (input.value.trim()) event.metaKey || event.ctrlKey ? sendOff() : keep(); }
    };
    // Copying right after selecting still takes the selected words, although the cursor is already here.
    input.oncopy = event => {
      if (input.value || input.selectionStart !== input.selectionEnd) return;
      event.clipboardData.setData("text/plain",quote);
      event.preventDefault();
    };
    const stale = c.id && outdated(c), hint = c.note || (stale ? CHANGED : "");
    const again = stale && action("Reselect text",() => {
      reselect = {...c,text:input.value};
      shut(); fold();
      const first = find(c)[0];
      if (first) show(first.b);
      getSelection().removeAllRanges();
      toast("Select the new text for this comment.");
    },"reselect");
    box.replaceChildren(words,hint ? el("p",{class:"hint"},hint,again || "") : "",asks || "",input,problem,el("div",{class:"comment-acts"},trash,save,route,go));
    box.hidden = false;
    field = input;
    if (place) place.append(box);
    else (touch.matches ? shell : panel).append(box);
    box.classList.toggle("in-list",!!place);
    grow();
  }

  function open(c, near) {
    if (editing) finish();
    if (editing) return;
    reselect = null;
    if (!c.id) picked = c.parts.map(p => p.key);
    if (c.id && state(c) === "sent") return toast(busyWith(c));
    if (!c.id && document.activeElement === $("text")) $("text").blur();
    editing = c;
    form(c);
    shell.classList.toggle("commenting",touch.matches);
    refresh();
    near ||= places.get(c.id)?.[0]?.getBoundingClientRect();
    if (touch.matches) dock(near);
    else {
      float(near);
      field.focus({preventScroll:true});
    }
  }
  const busyWith = c => c.held ? "This change comes together with the others." : c.queued ? "This comment is next in line." :
    NAMES[Object.keys(room.live || {})[0] || lead()] + " is working on this comment.";

  // Next to the text with a mouse. It scrolls along with its words.
  function float(near) {
    const area = panel.getBoundingClientRect(), width = Math.min(360,area.width-32);
    const left = near ? near.left + near.width/2 - width/2 : area.left + area.width/2 - width/2;
    box.style.width = width + "px";
    box.style.left = Math.max(16,Math.min(area.width-width-16,left-area.left)) + "px";
    const under = near ? near.bottom+10 : area.top+area.height/3, room = foot()-16-under;
    const over = near && box.offsetHeight > room && near.top-10-box.offsetHeight > area.top+60;
    box.style.top = (over ? near.top-10-box.offsetHeight : under) - area.top + panel.scrollTop + "px";
    if (!over && box.offsetHeight > room) panel.scrollBy({top:box.offsetHeight-room,behavior:still() ? "auto" : "smooth"});
  }
  // At the foot of the text on a touch screen, above the keyboard. The words stay in view.
  function dock(near) {
    const area = (!split.matches ? shell : box.classList.contains("over-chat") ? $("scroll") : panel).getBoundingClientRect();
    const width = Math.min(560,area.width-16);
    box.style.width = width + "px";
    box.style.left = area.left + (area.width-width)/2 + "px";
    box.style.top = "";
    const covered = near && near.bottom + 14 - (panel.getBoundingClientRect().bottom - box.offsetHeight - 14);
    if (covered > 0) panel.scrollBy({top:Math.min(covered,near.top - panel.getBoundingClientRect().top - 90),behavior:still() ? "auto" : "smooth"});
  }

  function shut() {
    clearTimeout(timer);
    if (!editing) return;
    editing = field = null;
    box.hidden = true;
    box.classList.remove("in-list","over-chat");
    shell.append(box); // Out of the list before that is drawn again.
    box.replaceChildren();
    for (const side of ["left","top","width"]) box.style[side] = "";
    shell.classList.remove("commenting");
    refresh();
  }
  // Leaving the window keeps what was typed. Only the bin throws it away.
  function finish() {
    if (!editing || box.querySelector(".comment-conflict")) return;
    const text = field.value.trim();
    if (text && text !== editing.text) keep();
    else shut();
  }

  function keep() {
    const text = field.value.trim();
    if (editing.id && !editing.reselect && text === editing.text) return shut();
    return put(text,text === editing.text ? editing.ask : undefined);
  }
  // Without waiting for others. The words in the message box stay there.
  function sendOff() {
    const text = field.value.trim();
    return put(text,text === editing.text ? editing.ask : undefined,recipients());
  }

  function conflict(c, message) {
    const current = room.comments.find(item => item.id === c.id);
    const problem = box.querySelector(".problem");
    if (!problem) return;
    const keep = action(current ? "Use latest" : "Close",() => {
      shut(); draw();
      if (current && !list.hidden) edit(current,list.querySelector('[data-comment="' + c.id + '"]'));
      else if (current) open(current);
    });
    const another = action("Save as new",() => {
      if (!field.value.trim()) return field.focus();
      editing = {path:c.path,parts:c.parts};
      put(field.value.trim());
    });
    problem.replaceChildren(message, current ? el("div",{class:"comment-latest"},current.text) : "",
      el("div",{class:"comment-conflict"},keep,another));
  }

  // Keep the same number on an ambiguous retry. Only undo this optimistic row, never a newer event.
  async function put(text, ask, to) {
    const c = editing;
    if (!c || !text || box.querySelector(".comment-conflict") && c.id) return;
    if (reader.stale()) {
      box.querySelector(".problem").textContent = "Manuscript changed. Your wording will stay here when you switch back.";
      return;
    }
    const fresh = !c.id, signature = JSON.stringify([text,ask,to]);
    let attempt = attempts.get(c);
    if (attempt?.signature !== signature) {
      attempt = {id:c.id || operation().slice(0,12),operation:operation(),signature};
      attempts.set(c,attempt);
    }
    const next = {...c,id:attempt.id,text,ask,revision:attempt.operation,state:to?.length === 1 ? "sent" : "open",note:""};
    const before = room.comments.find(x => x.id === c.id), chat = room.id;
    if (!fresh && (!before || before.revision !== c.revision)) return conflict(c,before ? "Updated elsewhere" : "Deleted elsewhere");
    room.comments = fresh ? [...room.comments,next] : room.comments.map(x => x === before ? next : x);
    versions.set(next.id,next.revision);
    choices.delete(next.id);
    shut();
    if (fresh) getSelection().removeAllRanges();
    draw();
    const comment = {id:next.id,path:next.path,parts:next.parts,text,ask,operation:attempt.operation,
      intent:fresh ? "create" : "update",revision:c.revision,reselect:c.reselect};
    try {
      await (to ? post(comment,to) : call("-comment",comment));
      if (to && room?.id === chat && room.comments.find(x => x.id === next.id)?.queued) toast("Queued for " + crowd(to[0]));
    } catch (error) {
      if (room?.id !== chat) return;
      room.comments = room.comments.flatMap(x => x !== next ? [x] : before ? [before] : []);
      if (before) versions.set(c.id,before.revision);
      draw();
      if (!active()) return toast(error.message);
      open(c);
      if (!field) return;
      field.value = fresh && ask ? "" : text;
      field.dispatchEvent(new Event("input"));
      if (/Updated elsewhere|Deleted elsewhere/.test(error.message)) conflict(c,error.message);
      else box.querySelector(".problem").textContent = error.message;
    }
  }

  async function remove(c) {
    const listed = !list.hidden, chat = room.id;
    if (!room.comments.some(x => x.id === c.id && x.revision === c.revision)) {
      if (editing === c) conflict(c,"Changed elsewhere");
      return;
    }
    shut();
    if (listed) removed.set(c.id,c);
    const optimistic = room.comments = room.comments.filter(x => x.id !== c.id);
    draw();
    try { await call("-comment",{id:c.id,intent:"remove",revision:c.revision,operation:operation(),remove:true}); }
    catch (error) {
      if (room?.id !== chat) return;
      removed.delete(c.id);
      if (room.comments === optimistic) room.comments = [...room.comments,c];
      draw(); toast(error.message);
    }
  }
  async function restore(c) {
    removed.delete(c.id);
    const op = operation(), next = {...c,state:"open",revision:op}, chat = room.id;
    versions.set(c.id,op);
    room.comments = [...room.comments,next];
    draw();
    try { await call("-comment",{id:c.id,path:c.path,parts:c.parts,text:c.text,ask:c.ask,operation:op,intent:"restore"}); }
    catch (error) {
      if (room?.id !== chat) return;
      room.comments = room.comments.filter(x => x !== next);
      draw(); toast(error.message);
    }
  }

  function go(c) {
    const [first] = find(c);
    if (!first) return toast("This passage is no longer in the text.");
    fold();
    show(first.b);
    mark();
    const range = places.get(c.id)?.[0];
    if (range) show(first.b,range.getBoundingClientRect());
  }

  /* ---------- In the chat ---------- */

  function fold() {
    if (list.hidden) return;
    finish();
    list.hidden = true;
    removed.clear();
    draw();
  }

  function row(c, goes, given) {
    if (removed.has(c.id)) return el("li",{class:"gone"},el("span",{},"Comment deleted"),action("Undo",() => restore(c)));
    const now = state(c), waits = now === "open", on = waits && goes(c);
    const about = now === "changed" ? "Change ready. Tap to review" : now === "sent" ? c.held ? "Change ready. Comes with the others" : c.queued ? "Next in line" : "Being answered" :
      [c.state === "changed" ? UNFIT : c.note || given.has(c.id) && "Both gave feedback",outdated(c) && CHANGED].filter(Boolean).join(" · ");
    const tick = waits ? el("button",{type:"button",class:"tick",role:"checkbox","aria-checked":String(on),
      "aria-label":on ? "Goes with the message" : "Left out of the message",title:on ? "Goes with the message" : "Left out of the message",
      onclick:() => {
        if (aside() || feedback() && !answered(feedback()).has(c.id)) release();
        const group = [...heard()]; // The first tick brings back all that both gave feedback on.
        if (!on && !feedback() && group.includes(c.id) && !group.some(id => choices.has(id))) for (const id of group) choices.set(id,true);
        choices.set(c.id,!on);
        draw(); redraw();
      }},icon("check")) : el("span",{class:"tick"},icon(now === "sent" ? "history" : "edit"));
    const body = el("button",{type:"button",class:"comment-text",onclick:() => {
      if (now === "changed") { fold(); return visit(change(c.change)); }
      if (now === "sent") return toast(busyWith(c));
      edit(c,line);
    }},el("small",{},...excerpt(quoteOf(c),90)),el("span",{},c.text),
      about ? el("em",{},about) : null);
    const cross = now === "sent" ? null : el("button",{type:"button",class:"drop","aria-label":"Delete comment",title:"Delete comment",onclick:() => remove(c)},icon("close"));
    const line = el("li",{"data-comment":c.id},tick,body,cross);
    return line;
  }

  // On a computer the row itself becomes the form. On a touch screen it opens above the keyboard.
  function edit(c, line) {
    if (editing) finish();
    if (editing) return;
    editing = c;
    if (!touch.matches && line) {
      form(c,line);
      line.classList.add("editing");
    } else {
      box.classList.add("over-chat");
      form(c);
      shell.classList.add("commenting");
      dock();
    }
    refresh();
    field.focus({preventScroll:true});
    field.setSelectionRange(field.value.length,field.value.length);
  }

  function draw() {
    waiting = false;
    refresh();
    const rows = unsent();
    for (const c of rows) {
      if (versions.has(c.id) && versions.get(c.id) !== c.revision) {
        choices.set(c.id,false);
        if (editing?.id === c.id) conflict(editing,"Updated elsewhere");
        else toast("Updated elsewhere. Check this comment before sending.");
      }
      versions.set(c.id,c.revision);
    }
    if (editing?.id && !room.comments.some(c => c.id === editing.id)) conflict(editing,"Deleted elsewhere");
    const sending = attached();
    capsule.hidden = !rows.length && list.hidden;
    capsule.classList.toggle("off",!sending.length);
    const n = sending.length && sending.length < rows.length ? sending.length + " of " + rows.length : rows.length;
    const label = firstRead && !room.busy ? " held" : rows.length === 1 ? " comment" : " comments";
    capsule.setAttribute("aria-label",n + label);
    capsule.replaceChildren(icon("feedback"),el("strong",{},n,el("span",{},label)),icon("down"));
    capsule.setAttribute("aria-expanded",String(!list.hidden));
    capsule.title = sending.length ? "They go with the next message" : "They stay for later";
    if (list.hidden) return redraw();
    if (editing && list.contains(box)) { waiting = true; return redraw(); } // Not under the author's hands.
    const shown = inOrder([...all(),...[...removed.values()].filter(c => !room.comments.some(x => x.id === c.id))]);
    if (!shown.length) list.hidden = true;
    const y = list.scrollTop;
    const goes = going(), given = heard();
    list.replaceChildren(el("ol",{},...shown.map(c => row(c,goes,given))));
    list.scrollTop = y;
    redraw();
  }

  capsule.onclick = () => {
    if (!list.hidden) return fold();
    showModels(false);
    $("toast").hidden = true; // It would lie on the list.
    list.hidden = false;
    draw();
  };

  // A tap outside keeps the comment and closes the window. A drag only scrolls.
  document.addEventListener("click",event => {
    const inside = node => event.composedPath().includes(node);
    if (editing && !inside(box)) {
      const listed = list.contains(box);
      finish();
      if (listed && waiting) draw();
    }
    if (!list.hidden && !inside(list) && !inside(capsule) && !inside(box) && !inside($("composer"))) fold();
  },true);
  document.addEventListener("keydown",event => {
    if (event.key !== "Escape" || event.isComposing) return;
    reselect = null;
    if (editing) finish();
    else fold();
  });

  // Above the author's own message: the comments that went with it. An answered one is done. A tap opens it again.
  function sent(m) {
    return el("details",{class:"quoted sent-comments"},el("summary",{},icon("feedback"),el("strong",{class:"place"},count(m.comments.length,"comment")),icon("down")),
      el("ol",{},...m.comments.map(c => el("li",{},action(el("span",{},el("small",{},...excerpt(c.quote.replace(/\s+/g," ").trim(),90)),c.text),async () => {
        if (!active() && !await ready()) return;
        let now = (room.comments || []).find(x => x.id === c.id);
        const revised = room.messages.some(x => x.answers?.some(a => a.id === c.id && a.change));
        if (!now && c.parts && !revised && active()) {
          restore({id:c.id,path:c.path,parts:c.parts,text:c.text,ask:c.ask});
          now = room.comments.find(x => x.id === c.id);
        }
        if (now && state(now) === "open") {
          list.hidden = false;
          draw();
          const line = list.querySelector('[data-comment="' + c.id + '"]');
          line?.scrollIntoView({block:"nearest"});
          return edit(now,line);
        }
        if (now && state(now) === "changed") return visit(change(now.change));
        if (now) return toast(busyWith(now));
        const b = locate(c.at);
        if (b) show(b);
        else toast("This passage is no longer in the text.");
      })))));
  }

  return {all,attached,at,open,edit,pause,resume,writing:() => !!editing,picked:() => picked,draw,mark,refresh,finish,fold,sent,pick,
    count:() => unsent().length,
    sentOff(ids) { for (const id of ids) choices.delete(id); fold(); },
    reset() { shut(); picked = reselect = null; list.hidden = true; choices.clear(); versions.clear(); removed.clear(); places.clear(); if (paints) for (const paint of Object.values(paints)) paint.clear(); }};
}
