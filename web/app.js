"use strict";

const $ = (id) => document.getElementById(id);
const NAMES = { __partner__: "__Partner__", gpt: "GPT", user: "Me" };
// A table has two seats: one agent of each provider, or two independent agents of the same one, called A and B.
const KINDS = ["__partner__","gpt"], kindOf = who => who.split("-")[0], letterOf = who => (who.split("-")[1] || "").toUpperCase();
for (const kind of KINDS) for (const letter of "ab") NAMES[kind + "-" + letter] = NAMES[kind] + " " + letter.toUpperCase();
const isAgent = who => KINDS.includes(kindOf(who || ""));
let overview = { projects: [], threads: [], agents: {} };
let room = null;       // Current chat
const drafts = new Map(), quotes = new Map(), sending = new Set();
let events = null;     // Live connection
let liveNodes = {};    // Streaming replies
let stick = true;      // Follow the latest message
const folded = new Set();       // Long messages the reader closed
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === "class") node.className = value;
    else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (key in node) node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.filter((child) => child !== null && child !== undefined));
  return node;
}

async function api(path, body, seconds) {
  const options = body === undefined ? {} : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  };
  const abort = new AbortController();
  const timer = seconds ? setTimeout(() => abort.abort(), seconds * 1000) : 0;
  options.signal = abort.signal;
  let response;
  try {
    response = await fetch(path, options);
  } catch {
    const problem = abort.signal.aborted ? "No response after " + seconds + " seconds." : "Cannot reach Roundtable.";
    const hint = location.protocol === "https:" ? "Check your VPN connection and the address." : "Check the background service and any SSH tunnel.";
    throw new Error(problem + " " + hint);
  } finally {
    clearTimeout(timer);
  }
  const data = await response.json().catch(() => ({}));
  if (response.status === 401 && path !== "/api/login") showLogin();
  if (!response.ok) throw Object.assign(new Error(data.error || "Something went wrong (" + response.status + ")"), { reason: data.reason, status: response.status });
  return data;
}

function toast(text) {
  $("toast").textContent = text;
  $("toast").hidden = false;
  raiseNotice();
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { $("toast").hidden = true; }, 5000);
}
// A notice lies on top of everything, also of a panel that opens or closes while it is there.
function raiseNotice() {
  const note = $("toast");
  if (note.hidden) return;
  if (note.matches(":popover-open")) note.hidePopover();
  note.showPopover?.();
  placeFloats();
}
// With a window it goes below, with a sheet or the sidebar of a phone above what stands at the foot.
// `foot` takes the height of the notice.
function noticeSpot() {
  const panel = [...document.querySelectorAll("dialog[open]")].at(-1);
  if (panel) {
    const {left,right,bottom} = panel.getBoundingClientRect(), slides = sheet.matches && panel.id !== "figure-view";
    if (slides && panel.classList.contains("down")) return {left,right,foot:() => keys+26};
    const under = innerHeight-bottom, tall = panel.offsetHeight, inside = (panel.querySelector("footer")?.offsetHeight || 14) + 12;
    // A sheet with little in it keeps its title and buttons free.
    if (slides) return {left,right,foot:high => keys + (tall > inside+high+60 ? inside : tall+12)};
    return {left,right,foot:high => under > high+24 ? under-high-12 : under+inside};
  }
  if (!narrow.matches || $("app").classList.contains("side-closed")) return null;
  return {left:0,right:$("side").offsetWidth,foot:() => innerHeight-$("agents").getBoundingClientRect().top+8};
}

// With text and chat side by side, dialogs and notices open on the side the author is using.
let usingText = false;
for (const type of ["pointerdown","click","keydown"]) document.addEventListener(type, (event) => {
  const at = event.target instanceof Element ? event.target : null;
  if (!at || at === document.body || at.closest("dialog,#toast,#shade")) return;
  usingText = !!at.closest("#book,#book-tools,#book-selection,#book-actions");
}, true);

function placeFloats() {
  const room = document.querySelector(".room"), box = $("journal"), note = $("toast");
  const apart = room.classList.contains("apart");
  const placed = apart || !narrow.matches, spot = !note.hidden && noticeSpot();
  const set = (node, name, value) => node.style.setProperty(name,Math.round(value) + "px");
  const noticeAt = (left, right, foot) => {
    set(note,"--at",(left+right)/2);
    set(note,"--room",Math.min(520,right-left-32));
    set(note,"--foot",foot(note.offsetHeight));
  };
  box.classList.toggle("placed",placed);
  note.classList.toggle("placed",placed || !!spot);
  box.classList.toggle("one-side",apart);
  if (spot) noticeAt(spot.left,spot.right,spot.foot);
  if (!placed) return;
  let {left,top,right,bottom} = room.getBoundingClientRect(), foot = 26;
  if (apart) {
    const bar = usingText ? $("book-tools") : room.querySelector(".top"), body = $(usingText ? "book" : "scroll");
    ({left,right} = body.getBoundingClientRect());
    top = bar.getBoundingClientRect().top;
    bottom = usingText ? book.foot() : $("composer").getBoundingClientRect().bottom;
    foot = usingText ? Math.max(26,$("book-actions").offsetHeight + 26) : $("composer").offsetHeight + 8;
  } else if (book.active()) foot = 12 + bottom - Math.min(...[room.matches(".peek") ? $("composer") : $("chat-rise"),$("book-actions"),$("composer")].filter(n => n.offsetHeight).map(n => n.getBoundingClientRect().top));
  else foot = $("composer").offsetHeight + 24;
  for (const [name,value] of [["--side-left",left],["--side-top",top],["--side-width",right-left],["--side-height",bottom-top]]) {
    set(box,name,value);
    if (apart) set($("shade"),name,value);
  }
  if (!spot) noticeAt(left,right,() => innerHeight-bottom+foot);
  // A side dragged very small lends its dialog some of the other one.
  const grow = (from, to, least, limit) => {
    const size = Math.min(limit,Math.max(least,to-from)), start = Math.min(limit-size,Math.max(0,(from+to-size)/2));
    return [start,limit-start-size,size];
  };
  const [l,r,w] = grow(left,right,344,innerWidth), [t,b,h] = grow(top,bottom,420,innerHeight);
  box.style.setProperty("--spot",[t,r,b,l].map(n => Math.round(n) + "px").join(" "));
  set(box,"--wide",Math.min(608,w-24));
  set(box,"--high",Math.min(840,h-24));
}
addEventListener("resize", placeFloats);

/* ---------- Markdown rendering with DOM nodes ---------- */

function inline(text) {
  const out = document.createDocumentFragment();
  const pattern = /(`+)([\s\S]+?)\1|\*\*([\s\S]+?)\*\*|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>()，。；、）]+)|(?<![\w*])\*(?!\s)([^*\n]+?)(?<!\s)\*(?![\w*])/g;
  const manuscript = !!room?.has_book;
  const plain = s => manuscript && s.includes("\\") ? notation.parts(s) : [s];
  let last = 0;
  const tokens = new RegExp(pattern.source + "|(" + notation.formula.source + ")" +
    (manuscript ? "|" + notation.styled.source : ""), "g");
  for (const m of text.matchAll(tokens)) {
    out.append(...plain(text.slice(last, m.index)));
    last = m.index + m[0].length;
    if (m[1]) out.append(el("code", {}, m[2].trim()));
    else if (m[3]) out.append(el("strong", {}, inline(m[3])));
    else if (m[4]) out.append(link(m[5], inline(m[4])));
    else if (m[6]) out.append(link(m[6], m[6]));
    else if (m[7]) out.append(el("em", {}, inline(m[7])));
    else if (m[8]) out.append(notation.inline(m[8]));
    else out.append(...notation.parts(m[0]));
  }
  out.append(...plain(text.slice(last)));
  return out;
}

function link(href, content) {
  return el("a", { href, target: "_blank", rel: "noopener noreferrer" }, content);
}

function lines(text) {
  const out = document.createDocumentFragment();
  const rows = text.split("\n");
  for (let i=0; i<rows.length; ++i) {
    const line = rows[i], open = line.trim();
    if (open === "$$" || open === "\\[") {
      const end = open === "$$" ? "$$" : "\\]";
      let j = i + 1;
      while (j < rows.length && rows[j].trim() !== end) j++;
      if (j < rows.length) {
        out.append(notation.render(rows.slice(i,j+1).join("\n").trim(),true));
        i = j;
        continue;
      }
    }
    if (i) out.append(el("br"));
    out.append(inline(line));
  }
  return out;
}

const cells = (row) => row.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));
const LIST = /^(\s*)([-*+•]|\d{1,3}[.)、])\s+(.*)$/;

function markdown(text) {
  const out = el("div", { class: "body" });
  const rows = text.replace(/\r\n?/g, "\n").replace(/\t/g, "    ").split("\n");
  let i = 0;
  while (i < rows.length) {
    const row = rows[i];
    if (!row.trim()) { i++; continue; }
    const fence = row.match(/^\s*(`{3,}|~{3,})/);
    if (fence) {
      const code = [];
      for (i++; i < rows.length && !rows[i].trim().startsWith(fence[1]); i++) code.push(rows[i]);
      i++;
      out.append(el("pre", {}, el("code", {}, code.join("\n"))));
      continue;
    }
    const head = row.match(/^(#{1,6})\s+(.*?)\s*#*$/);
    if (head) { out.append(el(head[1].length < 3 ? "h3" : "h4", {}, inline(head[2]))); i++; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(row)) { out.append(el("hr")); i++; continue; }
    if (row.includes("|") && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(rows[i + 1] || "")) {
      const body = el("tbody");
      const table = el("table", {}, el("thead", {}, el("tr", {}, ...cells(row).map((c) => el("th", {}, inline(c))))), body);
      for (i += 2; i < rows.length && rows[i].includes("|"); i++) {
        body.append(el("tr", {}, ...cells(rows[i]).map((c) => el("td", {}, inline(c)))));
      }
      out.append(el("div", { class: "table" }, table));
      continue;
    }
    if (/^\s*>/.test(row)) {
      const quote = [];
      for (; i < rows.length && /^\s*>/.test(rows[i]); i++) quote.push(rows[i].replace(/^\s*>\s?/, ""));
      out.append(el("blockquote", {}, lines(quote.join("\n"))));
      continue;
    }
    if (LIST.test(row)) { i = list(rows, i, out); continue; }
    const para = [];
    for (; i < rows.length && rows[i].trim() && !/^\s*(#{1,6}\s|>|`{3}|~{3})/.test(rows[i]) && !(para.length && LIST.test(rows[i])); i++) para.push(rows[i]);
    if (!para.length) para.push(rows[i++]);
    out.append(el("p", {}, lines(para.join("\n"))));
  }
  return out;
}

function list(rows, i, parent) {
  const stack = [];
  let item = null;
  for (; i < rows.length; i++) {
    const m = rows[i].match(LIST);
    if (!m) {
      if (!rows[i].trim()) {
        const next = rows[i + 1] || "";
        if (LIST.test(next) || /^\s{2,}\S/.test(next)) continue;
        break;
      }
      if (!item || !/^\s{2,}/.test(rows[i])) break;
      item.append(el("br"), inline(rows[i].trim()));
      continue;
    }
    const depth = m[1].length;
    const ordered = /\d/.test(m[2]);
    while (stack.length && depth < stack[stack.length - 1].depth) stack.pop();
    let top = stack[stack.length - 1];
    if (!top || depth > top.depth + 1) {
      const node = el(ordered ? "ol" : "ul");
      if (ordered) node.start = parseInt(m[2], 10);
      (item && top ? item : parent).append(node);
      top = { depth, node };
      stack.push(top);
    } else if (stack.length === 1 && ordered !== (top.node.tagName === "OL")) {
      break;
    }
    item = el("li", {}, inline(m[3]));
    top.node.append(item);
  }
  return i;
}

/* ---------- Sidebar ---------- */

function initial(name) {
  return (Array.from(name.trim())[0] || "?").toUpperCase();
}

let userIcon = "";
function userMark(name, icon = userIcon) {
  return icon ? el("img", { src: icon, alt: "" }) : initial(name);
}

function drawProfile() {
  const name = overview.nickname || "Me";
  const avatar = $("profile").querySelector(".face");
  const icon = overview.avatar || "";
  if (NAMES.user === name && userIcon === icon && avatar.hasChildNodes()) return;
  userIcon = icon;
  NAMES.user = name;
  $("profile").querySelector("strong").textContent = NAMES.user;
  avatar.replaceChildren(userMark(name));
}

function chatAbbreviation(title) {
  const text = title.normalize("NFKC").replace(/^(?:@\S+\s+)+/, "");
  const experiment = text.match(/(?:^|[^a-z])exp[-_ ]?(\d{1,4})(?!\d)/i);
  if (experiment) return experiment[1];
  const words = text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]|[\p{L}\p{N}]+/gu) || [];
  const [first, second] = words;
  if (!first) return initial(title);
  if (/^[A-Z\d]{2,3}$/.test(first)) return first;
  return initial(first) + (second ? initial(second) : Array.from(first)[1] || "");
}

function recentLabels(threads) {
  // Resolve collisions independently of activity order, so a reply doesn't swap labels.
  const labels = new Map(), used = new Set();
  for (const t of [...threads].sort((a, b) => a.id.localeCompare(b.id))) {
    const base = chatAbbreviation(t.title);
    let label = base;
    if (used.has(label)) {
      const last = t.title.match(/[\p{L}\p{N}]/gu)?.pop();
      if (last && !/^\d+$/.test(base) && t.title !== "New chat") label = initial(base) + last;
      const stem = /^[a-z]{2}$/i.test(base) ? base : initial(base);
      for (let i = 2; used.has(label); i++) label = /^\d+$/.test(base) ? base + String.fromCharCode(96 + i) : stem + i;
    }
    labels.set(t.id, label);
    used.add(label);
  }
  return labels;
}

function selectChat(id, pending = false) {
  if ($("chat-search").open) $("chat-search").close();
  if (pending || room?.id !== id) return openThread(id, pending);
  closeDrawer();
  stick = true;
  follow();
}

function decisionDot(t) {
  return t.pending ? el("button", { type: "button", class: "pending-dot", title: "Go to pending decision",
    "aria-label": "Go to pending decision in " + t.title, onclick: () => selectChat(t.id, true) }) : null;
}

function chatRow(t, detail, more = "") {
  return el("li", { "data-row": t.id }, decisionDot(t),
    el("button", { type: "button", class: "chat " + more + (t.busy ? " busy" : ""), title: [t.title, detail].filter(Boolean).join("\n"), "aria-current": String(room?.id === t.id),
      onclick: () => selectChat(t.id) },
      el("span", { class: "line" }, el("b", {}, t.title), el("time", {}, when(t.updated))),
      detail ? el("span", { class: "line" }, el("small", {}, detail)) : null));
}

/* Chats that are done leave the list and stay in Archived. A new message brings a chat back. */
const undoable = new Map();
let held = null; // The chat a finger rested on shows what a pointer would show.
function sideRow(t, detail, more) {
  if (undoable.has(t.id)) return el("li", { class: "gone" }, el("span", {}, "Archived"),
    el("button", { type: "button", onclick: () => archive(t, false) }, "Undo"));
  const row = chatRow(t, detail, more), name = t.archived ? "Move back to its project" : "Archive";
  row.classList.toggle("held", held === t.id);
  if (!t.busy) row.append(el("button", { type: "button", class: "away", title: name, "aria-label": name + ": " + t.title,
    onclick: () => archive(t, !t.archived, true) }, icon(t.archived ? "restore" : "archive")));
  return row;
}

async function archive(t, away, listed = false) {
  held = null;
  clearTimeout(undoable.get(t.id));
  undoable.delete(t.id);
  try {
    await api("/api/threads/" + t.id + "/archive", { archived: away });
    if (away && listed) undoable.set(t.id, setTimeout(() => { undoable.delete(t.id); drawSide(); }, 6000));
    if (away && room?.id === t.id) {
      const left = overview.threads.filter(o => o.id !== t.id && !o.archived);
      const next = left.find(o => o.project === t.project) || left[0];
      if (next) openThread(next.id, false, listed ? "kept" : "chosen");
    }
    if (!listed) toast(away ? "Archived. You find it at the end of the sidebar." : "Back in its project.");
    await refresh();
  } catch (error) { toast(error.message); }
}

{
  const list = $("side-content");
  let timer, from, done = false;
  const hold = id => {
    held = id;
    for (const row of list.querySelectorAll("[data-row]")) row.classList.toggle("held", row.dataset.row === id);
  };
  list.addEventListener("pointerdown", event => {
    const row = event.target.closest?.("[data-row]");
    clearTimeout(timer);
    done = false;
    if (held && row?.dataset.row !== held) hold(null);
    if (event.pointerType === "mouse" || !row || event.target.closest(".away, .pending-dot")) return;
    from = event;
    timer = setTimeout(() => { done = true; hold(row.dataset.row); }, 450);
  });
  list.addEventListener("pointermove", event => {
    if (from && Math.hypot(event.clientX - from.clientX, event.clientY - from.clientY) > 8) clearTimeout(timer);
  });
  for (const type of ["pointerup", "pointercancel"]) list.addEventListener(type, () => clearTimeout(timer));
  list.addEventListener("click", event => { if (done) { done = false; event.preventDefault(); event.stopPropagation(); } }, true);
  list.addEventListener("contextmenu", event => { if (held) event.preventDefault(); });
}

/* A project folds to its name. Each device remembers which ones. */
function groupName(sign, name, key, open, ...rest) {
  const button = el("button", { type: "button", class: "group-name", "aria-expanded": String(open), onclick: () => {
    const now = !button.closest(".group").classList.toggle("shut");
    button.setAttribute("aria-expanded", String(now));
    localFlag(key, key === "show-archived" ? now : !now);
  } }, icon(sign), el("strong", {}, name), ...rest, icon("down"));
  return button;
}

const projectName = t => t.project.split(/[\\/]/).pop() || t.project;
function recentButton(t, label) {
  const project = projectName(t);
  let color = 0;
  for (const ch of project) color = (31 * color + ch.codePointAt(0)) >>> 0;
  const button = el("button", { type: "button", class: "shortcut", "data-chat": t.id,
    "aria-label": t.title + ", " + project, "aria-current": String(room?.id === t.id),
    onclick: () => selectChat(t.id) }, el("span", { class: label.length > 2 ? "compact" : "" }, label));
  const hint = $("recent-hint");
  function show() {
    const box = button.getBoundingClientRect();
    hint.replaceChildren(el("b", {}, t.title), el("small", {}, project + " · " + when(t.updated)));
    hint.hidden = false;
    hint.style.top = Math.max(6, Math.min(box.top + (box.height - hint.offsetHeight) / 2, innerHeight - hint.offsetHeight - 6)) + "px";
  }
  return el("div", { class: "recent color-" + color % 5, onpointerenter: show, onfocusin: show,
    onpointerleave: () => hint.hidden = true, onfocusout: () => hint.hidden = true }, button, decisionDot(t));
}

let recentsDeferred = false;
function drawRecents() {
  if (narrow.matches || !$("app").classList.contains("side-closed")) return;
  const list = $("recents");
  // Keep the intended target still during pointer and keyboard navigation.
  recentsDeferred = !!list.childElementCount && (list.matches(":hover") || !!list.querySelector(":focus-visible"));
  if (recentsDeferred) {
    for (const b of list.querySelectorAll(".shortcut")) b.setAttribute("aria-current", String(b.dataset.chat === room?.id));
    return;
  }
  $("recent-hint").hidden = true;
  const threads = overview.threads.filter(t => !t.archived).slice(0, 6);
  const labels = recentLabels(threads);
  list.replaceChildren(...threads.map(t => recentButton(t, labels.get(t.id))));
}

function searchChats() {
  const query = $("chat-query").value.trim().toLowerCase();
  const matches = overview.threads.filter(t => (t.title + " " + projectName(t)).toLowerCase().includes(query));
  $("chat-results").replaceChildren(...matches.map(t => chatRow(t, projectName(t) + (t.archived ? " · Archived" : ""))));
  if (!matches.length) $("chat-results").append(el("li", { class: "hint" }, "No matching chats"));
}

/* Everything that needs an answer, across chats. One tap opens the exact place. */
let allWaiting = false;
function drawWaiting() {
  const items = overview.waiting || [];
  const shown = allWaiting ? items : items.slice(0, 4);
  $("waiting").hidden = !items.length;
  $("waiting").lastElementChild.replaceChildren(...shown.map(item => {
    const chat = overview.threads.find(t => t.id === item.chat);
    const changes = item.kind === "changes";
    const text = changes ? count(item.count, "change") + " to review" : item.text;
    const place = changes ? projectName(chat) : chat.title;
    return el("button", { type:"button", class:"todo " + item.kind, title:text + "\n" + place,
      onclick:() => selectChat(item.chat, changes ? "changes" : item.message) },
      el("b", {}, text), el("small", {}, el("span", {}, { question:"Question", plan:"Plan", changes:"Manuscript" }[item.kind] + " · "), place));
  }), shown.length < items.length ? el("button", { type:"button", class:"link",
    onclick:() => { allWaiting = true; drawWaiting(); } }, "Show " + (items.length - shown.length) + " more") : "");
}

function drawSide() {
  drawProfile();
  drawWaiting();
  drawRecents();
  $("projects").replaceChildren(...overview.projects.map((project) => {
    const all = overview.threads.filter((t) => t.project === project.path), threads = all.filter(t => !t.archived || undoable.has(t.id));
    const key = "folded-" + project.path, open = !localFlag(key), name = groupName("folder", project.name, key, open);
    name.title = project.path;
    return el("div", { class: "group" + (open ? "" : " shut") },
      el("div", { class: "project-head" }, name,
        all.length ? null : el("button", { class: "link", type: "button", title: "Removes it from this list only. No files are touched", onclick: () => removeProject(project.path) }, "Remove"),
        el("button", { class: "add", type: "button", title: "New chat", "aria-label": "New chat in " + project.name,
          disabled: !project.exists, onclick: () => newThread(project.path) }, icon("add"))),
      project.exists ? null : el("p", { class: "problem" }, "Folder missing: " + project.path),
      el("ul", { class: "threads" }, ...threads.map(t => {
        const preview = t.speaker ? speakerName(t.speaker) + ": " + t.preview : t.preview;
        return sideRow(t, t.busy ? "Typing…" : preview);
      })));
  }));
  const away = overview.threads.filter(t => t.archived && !undoable.has(t.id) && overview.projects.some(p => p.path === t.project));
  const open = localFlag("show-archived");
  $("archived").replaceChildren(...away.length ? [el("div", { class: "group" + (open ? "" : " shut") },
    el("div", { class: "project-head" }, groupName("archive", "Archived", "show-archived", open, el("span", { id: "archived-count" }, away.length))),
    el("ul", { class: "threads" }, ...away.map(t => sideRow(t, projectName(t), "of"))))] : []);
  drawAgents();
}

// Keep the icon buttons mounted while the sidebar updates, including during a tap.
const agentRows = [...KINDS].reverse().map(key => {
  const label = "Refresh " + NAMES[key] + " status";
  const button = el("button", { type: "button", title: label, "aria-label": label }, face(key));
  const info = el("div");
  const row = el("div", { class: "agent " + key }, button, info);
  $("agents").append(row);
  const item = { key, row, button, info };
  button.onclick = () => checkAgent(item, true);
  return item;
});

// A provider that sits neither in new chats nor in this one stays out of sight.
const seated = key => [...(overview.seats || KINDS),...(room ? everyone : [])].some(who => kindOf(who) === key);
function drawAgents() {
  for (const { key, row, button, info } of agentRows) {
    const state = overview.agents[key] || { online: false, note: "Checking…" };
    row.hidden = !seated(key);
    row.classList.toggle("on", state.online);
    info.replaceChildren(el("strong", { title: state.online ? "Online" : "Offline" }, NAMES[key] + (state.online ? "" : " offline")),
      el("p", {}, button.ariaBusy === "true" ? "Checking…" : state.note));
    if (state.warn) info.append(el("p", {}, state.warn));
  }
  drawSetup();
}

async function refresh() {
  const previous = { ...overview.agents };
  const profile = overview;
  const request = refresh.latest = api("/api/state", undefined, 10);
  const data = await request;
  if (request !== refresh.latest) return;
  for (const { key } of agentRows) {
    if (overview.agents[key] !== previous[key]) data.agents[key] = overview.agents[key];
  }
  if (overview !== profile) {
    data.nickname = overview.nickname;
    data.avatar = overview.avatar;
  }
  overview = data;
  if (!room) sit(overview.seats || KINDS);
  drawSide();
  drawEmpty();
  if (room) { drawPlans(); drawButtons(); }
}

async function checkAgent(item, force = false) {
  const { key, button } = item;
  if ($("app").hidden || document.hidden || button.ariaBusy === "true" || (item.request && !force)) return;
  // A tap takes priority over a cached check started when the drawer opened.
  const request = item.request = api("/api/agents/check", { agent: key, force }, 65);
  if (force) {
    button.ariaDisabled = button.ariaBusy = "true";
    drawAgents();
  }
  try {
    const agents = await request;
    if (item.request === request) overview.agents[key] = agents[key];
  } catch (error) {
    // A phone drops a long request when the page leaves the screen. That says nothing about the connection.
    const reached = !error.status && await refresh().then(() => true,() => false);
    if (force) toast(NAMES[key] + " · " + (reached ? "The check was interrupted. Tap the logo to try again." : error.message));
  } finally {
    if (item.request === request) {
      item.request = null;
      button.ariaDisabled = button.ariaBusy = "false";
      drawAgents();
    }
  }
}

function refreshVisibleLimits() {
  if ($("menu").getAttribute("aria-expanded") === "true" || $("empty").querySelector(".seat-rows"))
    for (const item of agentRows) if (seated(item.key)) checkAgent(item);
}
setInterval(refreshVisibleLimits, 300000);
// Someone installs or signs in to an assistant in a terminal and comes back. The setup page looks again by itself.
window.addEventListener("focus", () => {
  if ($("app").hidden || !$("empty").querySelector(".seat-rows button")) return;
  for (const item of agentRows) if (seated(item.key) && overview.agents[item.key]?.online === false && item.button.ariaBusy !== "true" && !item.quiet) {
    item.quiet = true;
    api("/api/agents/check", { agent: item.key, force: true }, 65).then(agents => {
      if (JSON.stringify(agents[item.key]) === JSON.stringify(overview.agents[item.key])) return; // Nothing moves under a finger.
      overview.agents[item.key] = agents[item.key];
      drawAgents();
    }).catch(() => {}).finally(() => { item.quiet = false; });
  }
});
function refreshSide() {
  if (!document.hidden && !$("app").hidden && (!narrow.matches || $("menu").getAttribute("aria-expanded") === "true"))
    refresh().catch(() => {});
}
setInterval(refreshSide, 30000);
document.addEventListener("visibilitychange", () => { refreshVisibleLimits(); refreshSide(); });

async function newThread(project) {
  try {
    const { id } = await api("/api/threads", { project });
    localFlag("folded-" + project, false);
    await refresh();
    openThread(id);
  } catch (error) { toast(error.message); }
}

async function removeProject(path) {
  try { await api("/api/projects/remove", { path }); await refresh(); } catch (error) { toast(error.message); }
}

/* Remember the desktop sidebar state. Start with the mobile drawer closed. */
// A touch screen held upright, or too narrow for text and chat side by side, works like a phone. As in style.css.
const handheld = "(hover: none) and (pointer: coarse) and (orientation: portrait), (hover: none) and (pointer: coarse) and (max-width: 1049px)";
const narrow = matchMedia("(max-width: 860px), " + handheld);

function localFlag(key, value) {
  try {
    if (value !== undefined) localStorage.setItem(key, value ? "1" : "");
    return !!localStorage.getItem(key);
  } catch { return !!value; }
}

const chatRoom = document.querySelector(".room"), drawerOpen = () => narrow.matches && !$("app").classList.contains("side-closed");
// Beside the room of a very wide screen the wheel moves what is next to it.
$("app").addEventListener("wheel", event => {
  if (event.target !== $("app") || event.ctrlKey) return;
  const shown = [$("scroll"),$("book")].filter(node => node.offsetWidth);
  shown.at(event.clientX < chatRoom.getBoundingClientRect().left ? 0 : -1)?.scrollBy(0,event.deltaY);
}, { passive: true });
function showSide(open) {
  $("recent-hint").hidden = true;
  // A cover keeps the page out of reach under the drawer. The browser's own `inert` goes through the whole manuscript.
  const under = narrow.matches && open;
  chatRoom.ariaHidden = under ? "true" : null;
  if (under && chatRoom.contains(document.activeElement)) $("side").focus({ preventScroll: true });
  if (!open && $("side-content").contains(document.activeElement)) $("menu").focus({ preventScroll: true });
  const app = $("app");
  // A kept folded sidebar comes up before the page is shown. Then there is nothing to slide.
  if (!narrow.matches && app.classList.contains("side-closed") === open && chatRoom.offsetWidth && !matchMedia("(prefers-reduced-motion: reduce)").matches) moveRoom(open);
  else {
    endSideMove();
    book.rewrap(() => app.classList.toggle("side-closed", !open));
  }
  $("menu").setAttribute("aria-expanded", String(open));
  if (open) { refreshSide(); refreshVisibleLimits(); }
  else drawRecents();
  raiseNotice();
}

// Beside the sidebar the page takes its new width with the tap, a single time. Then each part slides from where it stood
// to its place, so nothing goes too far and comes back. Another tap on the way turns it around.
const roomParts = {left: ".top, .starts, #book-tools, #chat-show, #book, #book-pages, #scroll, #log, #composer, #composer > :not(i), .entry, #comment-box, #book-card",
  middle: ".heading, #book-index, #empty, #book-actions, #book-split", right: ".ends"};
let sideMove = [];
function moveRoom(open) {
  const app = $("app"), nodes = [chatRoom,...chatRoom.querySelectorAll(Object.values(roomParts).join())].filter(node => node.getClientRects().length && node.getBoundingClientRect().right > 0); // Not the text that waits beside the screen.
  const ends = nodes.map(node => node.matches(roomParts.middle) ? .5 : node.matches(roomParts.right) ? 1 : 0);
  const places = () => nodes.map((node, i) => { const box = node.getBoundingClientRect(); return box.left + ends[i]*box.width; });
  const entry = $("text").closest(".entry"), before = places(), wide = entry.offsetWidth;
  endSideMove();
  book.rewrap(() => app.classList.toggle("side-closed", !open));
  follow();
  const now = places(), room = entry.offsetWidth, way = new Map(nodes.map((node, i) => [node,before[i] - now[i]]));
  app.classList.add("side-moving");
  // A pane goes along with its content, or it would cut off the edge. Beside the chat its own edge is what shows.
  if (way.has($("log"))) way.set($("scroll"),way.get($("log")));
  if (way.has($("book-pages")) && !(chatRoom.matches(".apart") && $("scroll").getBoundingClientRect().right < now[nodes.indexOf($("book"))] + 20))
    way.set($("book"),way.get($("book-pages")));
  for (const node of nodes) { // What stands inside a moving part only makes up the difference.
    const outer = nodes.findLast(other => other !== node && other.contains(node)), by = way.get(node) - (way.get(outer) || 0);
    if (node !== chatRoom && Math.abs(by) < .5 && node !== entry) continue;
    const from = {translate:by + "px 0"}, to = {translate:"0 0"};
    if (node === entry) { from.width = wide + "px"; to.width = room + "px"; } // The arrow at its end comes along.
    sideMove.push(node.animate([from,to],{duration:220, easing:"cubic-bezier(.3,.7,.1,1)"}));
  }
  sideMove[0].onfinish = () => { endSideMove(); raiseNotice(); };
}
function endSideMove() {
  for (const move of sideMove) { move.onfinish = null; move.cancel(); }
  sideMove = [];
  $("app").classList.remove("side-moving");
}

function closeDrawer() {
  if (drawerOpen()) showSide(false);
}

function resetSide() {
  if (narrow.matches && $("chat-search").open) $("chat-search").close();
  // Move the button only across breakpoints to preserve its activity indicator.
  if (narrow.matches) document.querySelector(".top .starts").prepend($("menu"));
  else document.querySelector(".side-head").append($("menu"));
  book.arrange();
  showSide(!narrow.matches && !localFlag("folded"));
}

/* ---------- Chat ---------- */

// The list of plans is on screen. Other pages use the same window.
const plansOpen = () => journal.open && listing;

// Open the first pending decision, one specific message, or the first manuscript change.
function land(target) {
  if (target === "changes") return book.review();
  book.talk();
  const card = reach(() => target === true ? $("log").querySelector(".decision:not(.optional)") : $("message-" + target));
  if (!card) return;
  stick = false;
  card.scrollIntoView({ block: "center" });
}

// The chat leaves the screen. Words not sent yet wait for its return.
function leaveThread() {
  if (events) events.close();
  events = null;
  book.close(true);
  notation.configure();
  if (room) {
    if ($("text").value) drafts.set(room.id, $("text").value);
    else drafts.delete(room.id);
  }
  room = null;
  $("log").replaceChildren();
  $("composer").hidden = $("plans").hidden = true;
  showEmpty(false);
  $("send").disabled = true;
  $("send-error").textContent = $("text").value = "";
  if (journal.open) journal.close();
}

// The name in the sidebar leads back to the start page.
function goHome() {
  closeDrawer();
  leaveThread();
  $("title").textContent = "";
  document.title = "Roundtable";
  history.replaceState(null, "", location.pathname);
  sit(overview.seats || KINDS);
  drawEmpty();
  drawSide();
  refresh().catch(() => {});
}
$("home").onclick = goHome;

function openThread(id, pending = false, how = "chosen") {
  if (how !== "kept") closeDrawer();
  if (pending && room?.id === id) return land(pending);
  leaveThread();
  $("title").textContent = "Loading…";
  history.replaceState(null, "", "#" + id);
  connectThread(id, pending, how);
}

function connectThread(id, pending, how) {
  const stream = events = new EventSource("/api/threads/" + id + "/events?resume");
  let checkpoint, prefix;
  stream.onmessage = ({ data, lastEventId }) => {
    if (events !== stream) return;
    const event = JSON.parse(data);
    if (event.type === "snapshot" ? event.room.id !== id : room?.id !== id) return;
    if (event.type === "snapshot") {
      if (event.base) {
        if (event.base !== checkpoint) { // A fresh stream asks for the entire history without closing the reader.
          stream.close();
          return connectThread(id, pending, how);
        }
        event.room.messages = prefix.concat(event.room.messages);
      }
      checkpoint = lastEventId;
      prefix = event.room.messages.slice(); // Live events append to the room, never to the saved prefix.
    }
    receive(event, pending, how);
    if (pending && event.type === "snapshot") {
      const target = pending;
      pending = false;
      land(target);
    }
  };
  stream.onerror = () => {
    if (events !== stream) return;
    if (!room) $("title").textContent = "Reconnecting…";
    else if (book.active()) book.composer();
    if (stream.readyState === EventSource.CLOSED) api("/api/state").catch((error) => toast(error.message));
  };
}

function syncCards(event) {
  if ("candidate" in event) {
    room.candidate = event.candidate;
    if (room.candidate) refreshDecision(room.candidate.message);
  }
  if ("summary_card" in event) {
    const before = room.summary_card;
    room.summary_card = event.summary_card;
    if (latestSummary && (before?.message !== room.summary_card?.message || before?.stale !== room.summary_card?.stale))
      refreshDecision(latestSummary);
  }
}

function receive(event, landing = false, how) {
  if (event.type === "snapshot") {
    const fresh = !room || room.id !== event.room.id;
    room = event.room;
    sit(room.seats);
    renewPlans();
    if (fresh) {
      stick = true;
      currentMode = "ask";
      asked = lead();
      hideCommands();
      showModels(false);
    }
    if (book.active()) {
      book.sync(true);
      // Reconnecting can skip comment and busy events without changing the draft.
      // Refresh the open reader's comments and review buttons even in that case.
      book.comments.draw();
    }
    drawRoom();
    drawSide();
    if (!fresh) refresh().catch(() => {});
    if (fresh && !$("plans").hidden && mattersOf !== room.project) setTimeout(() => { if (room) loadMatters().catch(() => {}); },800); // So that the list opens at once.
    if (fresh) {
      $("text").value = drafts.get(room.id) || "";
      $("send").disabled = sending.has(room.id);
      grow();
      if (landing) return;
      if (room.has_book && localFlag("book-" + room.id)) book.open(true, $("text").value ? "typed" : how);
      else if (!matchMedia("(hover: none)").matches) $("text").focus(); // On a touch screen the box rests until it is tapped.
    }
  } else if (event.type === "comments") {
    room.comments = event.comments;
    if (book.active()) book.comments.draw();
  } else if (event.type === "source") {
    room.has_book = !!event.roots.length;
    book.sourceChanged(event);
    refreshSide();
  } else if (event.type === "draft") {
    room.draft_version = event.version;
    if (book.active()) book.sync();
    refreshSide();
  } else if (event.type === "message") {
    if (room.messages.some(m => m.id === event.message.id)) return;
    room.messages.push(event.message);
    if (event.message.closed_for) refresh().catch(() => {});
    if (event.message.report_for || event.message.plan) {
      refresh().catch(() => {});
    }
    if (event.message.report_for || event.message.plan || event.message.closed_for || isPlan(event.message)) {
      drawPlans();
      renewPlans();
    }
    appendMessage(event.message);
    book.hear(event.message);
    syncCards(event);
  } else if (event.type === "plan") {
    const plan = event.plan;
    room.plans[plan.id] = plan;
    approved.set(plan.message, plan.id);
    drawPlans();
    editing.delete(plan.message);
    refreshDecision(plan.message);
    if (plan.previous && room.plans[plan.previous]) {
      refreshDecision(room.plans[plan.previous].message);
      for (const report of room.messages) if (report.report_for === plan.previous) refreshDecision(report.id);
    }
  } else if (event.type === "deferred") {
    room.deferred = event.deferred;
    const active = $("message-" + event.id)?.contains(document.activeElement);
    refreshDecision(event.id);
    if (active) {
      const card = $("message-" + event.id);
      (card.querySelector("input:checked") || card.querySelector(".resume, input"))?.focus({preventScroll:true});
    }
    refresh().catch(() => {});
  } else if (event.type === "seats") {
    sit(room.seats = event.seats);
    asked = lead();
    drawEmpty();
    drawAgents();
    drawModels();
    grow();
  } else if (event.type === "choices") {
    room.choices = event.choices;
    drawModels();
    drawEmpty();
    drawButtons();
  } else if (event.type === "archived") {
    room.archived = event.archived;
    refresh().catch(() => {});
  } else if (event.type === "title") {
    room.title = event.title;
    $("title").textContent = room.title;
    document.title = room.title + " · Roundtable";
    refresh().catch(() => {});
  } else if (event.type === "busy") {
    const flipped = !room.busy !== !event.busy, batch = room.batch !== event.batch && room.batch;
    room.busy = event.busy;
    room.writing = event.writing;
    room.batch = event.batch;
    syncCards(event);
    drawComposer();
    if (flipped) {
      if (book.active()) book.comments.draw();
      renewUses();
      document.querySelectorAll("[data-idle]").forEach(b => b.disabled = !!room.busy);
      if (book.active()) book.composer();
      refresh().catch(() => {});
      renewPlans();
    }
    if (batch) { // Complete. Its changes come up together.
      for (const m of room.messages) if (m.batch === batch) refreshDecision(m.id);
      book.showDecisions();
    }
  } else if (event.type === "live") {
    if (event.all) { room.live = event.all; drawLive(); return; }
    const state = room.live[event.agent];
    if (!state) return;
    if ("model" in event) {
      state.model = event.model;
      drawLive();
    }
    if ("text" in event) state.text = event.text;
    if ("delta" in event) state.text += event.delta;
    if ("step" in event) state.steps.push(event.step);
    scheduleLive();
  }
}

/* Rename in place. Enter or blur saves the title. Escape cancels. */
function chatMenu(open) {
  $("chat-menu").hidden = !open;
  $("chat-leave").hidden = !book.active();
  $("chat-archive").textContent = room?.archived ? "Move out of Archived" : "Archive";
  $("chat-archive").disabled = !!room?.busy;
  $("title").setAttribute("aria-expanded",String(!!open));
}

function editTitle() {
  if (!room) return;
  const box = $("rename"), shown = $("title").parentElement, { id, title } = room;
  const close = (save) => {
    if (box.hidden) return;
    const value = box.value.trim();
    box.hidden = true;
    shown.hidden = false;
    if (save && value && value !== title) api("/api/threads/" + id + "/rename", { title: value }).catch((error) => toast(error.message));
  };
  box.value = title;
  box.onblur = () => close(true);
  box.onkeydown = (event) => {
    if (event.isComposing || event.keyCode === 229) return;  // Enter can confirm an IME candidate.
    if (event.key === "Enter") { event.preventDefault(); close(true); }
    if (event.key === "Escape") close(false);
  };
  shown.hidden = true;
  box.hidden = false;
  box.focus();
  box.select();
}

function drawRoom() {
  $("title").textContent = room.title;
  document.title = room.title + " · Roundtable";
  drawPlans();
  book.arrange();
  $("composer").hidden = false;
  drawLog();
  drawComposer();
  drawModels();
}

// The line above an answer, before there is one. It shows what the first answer will use.
function seatLine(who) {
  return el("button", { type:"button", class:who, title:NAMES[who] + " · Model & effort", "aria-controls":"model-panel", onclick:() => showModels(true,who) },
    face(who), speakerTag(nextTurn(who)));
}

// Until somebody chooses, both agents of one provider use the settings of that provider.
const choiceOf = who => room.choices[who] || room.choices[kindOf(who)] || {};
// The effort of a default model is known. A model chosen here brings its own default, which nobody tells.
const usualEffort = who => choiceOf(who).model ? "" : overview.options[who].effort;
const nextTurn = who => ({ who, model: choiceOf(who).model || overview.options[who].model, effort: choiceOf(who).effort || usualEffort(who) });

// The catalogue is for discovery. Only the exact seat IDs advertised by this
// server can be sent, even when the picker shows GPT first or lists a pair twice.
const pairNames = { gpt:"GPT", claude:"Claude", gemini:"Gemini", grok:"Grok", qwen:"Qwen", deepseek:"DeepSeek" };
const providers = Object.keys(pairNames);
const pairKey = seats => seats.map(kindOf).sort().join("+");
const pairLabel = (a,b) => a === b ? pairNames[a] + " × 2" : pairNames[a] + " + " + pairNames[b];
const pairCount = providers.length * (providers.length + 1) / 2;

function pairing(a, b, chosen, pick) {
  if (b === "gpt") [a,b] = [b,a];
  const key = pairKey([a,b]), seats = overview.pairs.find(p => pairKey(p) === key);
  let reason = "";
  if (!seats) {
    if ([a,b].some(x => !["gpt","claude","gemini"].includes(x))) reason = "Not integrated";
    else if (a !== b && a !== "gpt") reason = "Separate modes";
    else reason = pairNames[b] + " mode";
  }
  return el("button", { type:"button", class:"pair", disabled:!seats, "data-pair":key,
    "aria-pressed":String(key === pairKey(chosen)), onclick:() => { if (seats) pick(seats); } },
    el("span", {}, face(a), face(a === b ? b + "-b" : b)), el("strong", {}, pairLabel(a,b)),
    reason ? el("small", {}, reason) : null);
}

function pairPicker(chosen) {
  const box = el("div", { class:"pairs" });
  const title = "All " + pairCount + " pairings";
  const tabs = el("div", { class:"pair-tabs", role:"group", "aria-label":"Show pairings by assistant" });
  const grid = el("div", { class:"pair-grid", role:"group" });
  const hint = el("p", { class:"pair-hint" });
  const current = chosen.map(kindOf);
  const otherMode = KINDS.includes("gemini") ? "Claude" : "Gemini";
  const modeHelp = otherMode === "Gemini" ? "Gemini mode requires a separate launch and an API key." : "Restart in Claude mode to use Claude Code.";
  function filter(kind) {
    for (const button of tabs.children) button.setAttribute("aria-pressed", String(kind === button.dataset.kind));
    grid.setAttribute("aria-label", "Pairings with " + pairNames[kind]);
    grid.replaceChildren(...providers.map(b => pairing(kind, b, chosen, chooseSeats)));
    const notes = [];
    if (!current.includes(kind)) notes.push("Selected · " + pairLabel(current[1],current[0]));
    if (kind === "gpt" || pairNames[kind] === otherMode) notes.push(modeHelp);
    if (current[0] === current[1]) notes.push("Two independent sessions share the same usage limits.");
    hint.textContent = notes.join(" ");
  }
  for (const kind of providers) tabs.append(el("button", {type:"button", "data-kind":kind, onclick:()=>filter(kind)},
    face(kind), pairNames[kind]));
  const all = el("button", { type:"button", class:"all-pairs", "aria-haspopup":"dialog", onclick:() => {
    showPage(title);
    const doubles = [], mixed = [];
    for (const [i,a] of providers.entries()) for (const b of providers.slice(i)) {
      (a === b ? doubles : mixed).push(pairing(a,b,chosen, pair => {
        journal.close();
        chooseSeats(pair);
      }));
    }
    for (const [label,items] of [["Same provider",doubles],["Different providers",mixed]]) {
      pages.append(el("h3", {class:"pair-group"}, label, el("small", {}, items.length)),
        el("div", { class:"pair-grid", role:"group", "aria-label":label }, ...items));
    }
    pages.append(el("p", {class:"hint"}, modeHelp + " Claude and Gemini use separate launch modes."));
  } }, title, icon("right"));
  box.append(el("div", {class:"pair-title"}, el("h4", {}, "Choose your assistants"), all), tabs, grid, hint);
  filter(current.includes("gpt") ? "gpt" : current[0]);
  return box;
}

let changingSeats = false;
async function chooseSeats(pair) {
  if (changingSeats) return;
  if (pair.join() === (room ? everyone : overview.seats).join()) return drawEmpty();
  changingSeats = true;
  try {
    await api("/api/seats", { seats: pair, thread: room?.id });
    overview.seats = pair;
    if (!room) sit(pair);
    drawEmpty();
    drawAgents();
    refreshVisibleLimits();
  } catch (error) { toast(error.message); }
  finally { changingSeats = false; }
}

function showEmpty(on) {
  $("empty").hidden = !on;
  $("scroll").classList.toggle("bare",on); // Then it stands in the middle of the screen.
  $("chat-rise").hidden = on; // There is no message to look at yet.
  return on;
}
function drawEmpty() {
  const box = $("empty");
  if (!showEmpty(!room?.messages.some(m => !m.hand))) return;
  if (room) {
    box.replaceChildren(art(), el("h3", {}, "Start the conversation"),
      el("p", {}, book.active() ? "Ask about the text, or select words in it to comment." : "Type / for commands or @ to choose who answers."),
      overview.options ? el("div", { class: "seats" }, ...everyone.map(seatLine), changeSeats()) : null);
  } else if (overview.projects.length) box.replaceChildren(art(), el("h3", {}, "Choose a chat, or start a new one"));
  else if (!box.querySelector(".connect")) // A path being typed stays.
    box.replaceChildren(art(), el("h3", {}, "Set up Roundtable"),
      el("section", { class: "setup" }, el("h4", {}, "1. Connect your assistants"),
        el("p", {}, "One subscription is enough to start."), el("div", { class: "seat-rows" }), el("div", { class: "alone" }),
        overview.pairs?.length > 1 ? otherAssistants() : "", el("div", { class: "pair-spot", hidden: true })),
      el("section", { class: "setup" }, el("h4", {}, "2. Choose a project folder"),
        el("p", { class: "readers" }), connectForm()));
  drawSetup();
}
// Before the first message the table can still change. New chats then start with the same two.
function changeSeats() {
  if (room.messages.length || room.busy || !(overview.pairs?.length > 1)) return null;
  const button = el("button", { type: "button", class: "swap", onclick: () => {
    const picker = pairPicker(everyone);
    button.parentElement.replaceWith(picker);
    if (matchMedia("(hover: hover)").matches) picker.querySelector(".pair[aria-pressed=true]")?.focus({ preventScroll: true });
  } }, el("span", { class: "face", "aria-hidden": "true" }, icon("swap")), "Change assistants");
  return button;
}

// Most people start with the usual pair. All others wait behind one button.
function otherAssistants() {
  const button = el("button", { type: "button", class: "others", "aria-expanded": "false", onclick: () => {
    const spot = $("empty").querySelector(".pair-spot");
    spot.hidden = !spot.hidden;
    button.ariaExpanded = String(!spot.hidden);
  } }, "Use other assistants", icon("down"));
  return button;
}
// With one of the two connected nobody has to sign up for the other: the same assistant can take both seats.
function drawAlone(box) {
  const kinds = overview.seats?.map(kindOf) || [], ready = kinds.filter(kind => overview.agents[kind]?.online);
  const twice = kinds[0] !== kinds[1] && ready.length === 1 && overview.pairs?.find(pair => pair.every(who => kindOf(who) === ready[0]));
  box.querySelector(".alone").replaceChildren(...twice ? [el("button", { type: "button", onclick: () => chooseSeats(twice) }, "Continue with " + pairNames[ready[0]] + " only")] : []);
}

// The first use begins with the two assistants: connected, or the command that connects them.
function drawSetup() {
  const box = $("empty"), rows = box.querySelector(".seat-rows");
  if (!rows) return;
  const spot = box.querySelector(".pair-spot"), selection = overview.seats?.join();
  // Login checks refresh independently. Keep the user's current filter and focus.
  if (overview.pairs?.length > 1 && spot.dataset.seats !== selection) {
    spot.dataset.seats = selection;
    spot.replaceChildren(pairPicker(overview.seats));
  }
  const names = everyone[1] === "gpt" ? [...everyone].reverse() : everyone;
  box.querySelector(".readers").textContent = names.some(who => kindOf(who) === "gemini") ?
    "Gemini reads shared text only. Your files stay unchanged." :
    names.map(who => NAMES[who]).join(" and ") + " read it when you ask them. Your files stay unchanged.";
  rows.replaceChildren(...agentRows.filter(item => seated(item.key)).map(item => {
    const { key, button } = item, state = overview.agents[key], busy = button.ariaBusy === "true" || !state;
    const [why, shell, command] = (state?.note || "").split(/In (the Linux terminal|PowerShell), run: /);
    const row = el("div", { class: "seat-row " + key }, face(key), el("strong", {}, NAMES[key]));
    if (busy || state.online) row.append(el("span", { class: busy ? "" : "ok" }, busy ? "Checking…" : icon("check"), busy ? "" : "Connected"));
    else {
      row.append(el("button", { type: "button", onclick: () => checkAgent(item, true) }, "Check again"),
        el("p", {}, command ? (why.trim() || "Not signed in.") +
          (shell === "PowerShell" ? " Open PowerShell on the computer and run this." : " Open a new terminal on the computer and run this.") : why));
      if (command) {
        const copy = el("button", { type: "button", title: "Copy command", "aria-label": "Copy command for " + NAMES[key],
          onclick: () => copyChecked(Promise.resolve(command), () => { copy.replaceChildren(icon("check")); }) }, icon("copy"));
        row.append(el("div", { class: "command" }, el("code", {}, command), copy));
      }
    }
    return row;
  }));
  drawAlone(box);
  rows.classList.toggle("ready",!rows.querySelector("button")); // Nothing left to do. The style sheet must not look for the buttons itself: Safari would restyle the page on every tap.
}

// Then a folder: one that the two already know on this computer, or a path of one's own.
function connectForm() {
  const path = el("input", { placeholder: $("project-path").placeholder, "aria-label": "Path of the folder", autocomplete: "off", autocapitalize: "off", spellcheck: false });
  const problem = el("p", { class: "problem", role: "alert" }), known = overview.folders || [];
  return el("form", { class: "connect", onsubmit: event => { event.preventDefault(); connect(path.value, problem); } },
    ...known.map(folder => el("button", { type: "button", class: "folder", title: folder.path, onclick: () => connect(folder.path, problem) },
      icon("folder"), el("span", {}, el("strong", {}, folder.name), el("small", {}, folder.place)), icon("right"))),
    el("div", { class: "row" }, path, el("button", { class: "primary" }, "Connect")), problem);
}
// The first project opens its first chat at once.
async function connect(path, problem) {
  problem.textContent = "";
  try {
    const first = !overview.projects.length, added = await api("/api/projects", { path });
    await refresh();
    if (first) await newThread(added.path);
    return true;
  } catch (error) { problem.textContent = error.message; }
}

const count = (n, word) => n + " " + word + (n === 1 ? "" : "s");

function when(ts) {
  const date = new Date(ts * 1000);
  return date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })
    : date.toLocaleDateString("en-GB", { month: "short", day: "numeric" });
}

const clock = (ts) => new Date(ts * 1000).toLocaleString("en-GB", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
const chatHour = new Intl.DateTimeFormat("en-GB", { hour:"2-digit", minute:"2-digit" });
const chatDate = new Intl.DateTimeFormat("en-GB", { day:"numeric", month:"short" });
let chatDay = new Date().toDateString();
function chatTime(date) {
  return (date.toDateString() === chatDay ? "" : chatDate.format(date) + " ") + chatHour.format(date);
}
function chatStamp(ts, label) {
  const date = new Date(ts * 1000);
  if (!Number.isFinite(date.getTime())) return null;
  return el("time", {class:"chat-time", dateTime:date.toISOString(), title:[label,clock(ts)].filter(Boolean).join(" · ")}, chatTime(date));
}
function refreshChatDay() {
  const today = new Date().toDateString();
  if (today === chatDay) return;
  chatDay = today;
  for (const stamp of $("log").querySelectorAll(".chat-time"))
    stamp.textContent = chatTime(new Date(stamp.dateTime));
  follow();
}
const spent = (s) => (s < 60 ? s + " s" : Math.floor(s / 60) + " min " + (s % 60) + " s");

const PLAN_STAGES = ["draft", "final", "summary"];

async function act(event, action, body, problem = null) {
  if (!room) return;
  const button = event.currentTarget;
  button.disabled = true;
  problem?.replaceChildren();
  try { await api("/api/threads/" + room.id + "/" + action, body); }
  catch (error) {
    button.disabled = false;
    if (!problem) return toast(error.message);
    const [summary, ...lines] = error.message.split("\n");
    problem.append(el("p", { class: "problem" }, summary));
    if (lines.length) problem.append(el("details", {}, el("summary", {}, "Details"),
      el("pre", {}, lines.join("\n"))));
  }
}

/* Decisions stay attached to their source. A reply is a durable chat event. */
const replies = new Map(), approved = new Map(), editing = new Map();
let latestPlan = null, latestSummary = null;
const isPlan = m => m.status === "ok" && PLAN_STAGES.includes(m.stage);
const isProposal = m => isPlan(m) && m.stage !== "summary";
const stamp = ts => ts ? el("time", { title: clock(ts) }, when(ts)) : null;
const actions = (...buttons) => el("div", { class: "acts" }, ...buttons);
// One main button, one second choice, and the rest in a menu.
const decisions = (...buttons) => el("div", { class: "acts decide" }, ...buttons);
function action(label, onclick, style = "", idle = false) {
  return el("button", { type: "button", class: style, onclick,
    ...(idle ? { "data-idle": "", disabled: !!room.busy } : {}) }, label);
}

// Seldom used actions wait behind "…". Only one of these menus is open at a time.
let shutMenu = null;
// The button opens its list of choices. One list is open at a time.
function dropdown(button, list) {
  const shut = () => {
    list.hidden = true;
    button.setAttribute("aria-expanded","false");
    shutMenu = null;
  };
  button.onclick = event => {
    event.stopPropagation();
    if (!list.hidden) return shut();
    shutMenu?.();
    chatMenu(false);
    list.hidden = false;
    button.setAttribute("aria-expanded","true");
    shutMenu = shut;
    // Open upwards unless the top of the chat is too close.
    const above = button.getBoundingClientRect().top - (button.closest("#journal-body")?.getBoundingClientRect().top ?? logTop());
    list.classList.toggle("below",above < list.offsetHeight + 12);
  };
}
// Where the messages start. On a phone they run on behind the buttons at the top.
const logTop = () => $("scroll").getBoundingClientRect().top + (parseFloat(getComputedStyle($("scroll")).scrollPaddingTop) || 0);

function more(...items) {
  const list = el("div", { class: "popup", role: "menu", "aria-label": "More", hidden: true }, ...items);
  const button = el("button", { type: "button", class: "more-button", title: "More", "aria-label": "More",
    "aria-haspopup": "menu", "aria-expanded": "false" }, icon("more",false));
  dropdown(button, list);
  for (const item of items) item.setAttribute("role","menuitem");
  return el("div", { class: "more" }, button, list);
}

function icon(name, small = true) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const use = document.createElementNS(svg.namespaceURI, "use");
  svg.setAttribute("class", small ? "icon small" : "icon");
  svg.setAttribute("aria-hidden", "true");
  use.setAttribute("href", "#i-" + name);
  svg.append(use);
  return svg;
}
// Changes under review look the same in a manuscript and in a single passage.
function viewSwitch(diff, show, plain = "Preview") {
  const view = (label, changes) => {
    const button = action(label, () => { if (diff !== changes) show(changes); });
    button.setAttribute("aria-pressed", String(diff === changes));
    return button;
  };
  return el("div", { class: "review-view", role: "group", "aria-label": "Show the text with changes or as it would read" },
    view("Changes", true), view(plain, false));
}
function reviewBar(by, chat, middle, ...main) {
  const logo = by && el("button", { type: "button", class: "review-author", title: "Written by " + NAMES[by] + ". Open the chat",
    "aria-label": "Chat with " + NAMES[by], onclick: chat }, face(by));
  return [el("div", { class: "review-nav" }, logo, ...middle), el("div", { class: "review-main" }, ...main)];
}

/* What a discussion leads to: a consensus, a plan, a report or a question. A frame means that something can still be done.
   Whoever wrote it stands above, the closing row below, as with any other answer. What is settled is one line without a
   frame, with the name it has in the list of plans. */
const cardIcon = kind => el("span", { class: "card-icon" }, icon(kind));
const joined = facts => facts.filter(Boolean).flatMap((fact, i) => i ? [" · ", fact] : [fact]);
const cardTitle = (title, facts) => el("span", { class: "card-what" }, el("strong", { title }, title), el("small", {}, ...joined(facts)));
const closing = (m, text = m.text) => [text ? copyButton(text) : null, replyButton(m), chatStamp(m.ts)];
// In the column of the answers, without a speaker.
const plain = (...nodes) => el("article", { class: "msg outcome" }, el("div", { class: "stack" }, ...nodes));

const cardHead = (kind, title, facts) => el("header", {}, cardIcon(kind), cardTitle(title,facts));

function resultCard(kind, label, title, facts, ...content) {
  return el("section", { class: "card " + kind + "-card", "aria-label": label }, cardHead(kind,title,facts), ...content);
}

// It leads to the text among the outcomes.
function settled(kind, title, facts, open) {
  return el("button", { type: "button", class: "settled " + kind + "-card", onclick: open }, cardIcon(kind), cardTitle(title,facts), icon("right"));
}

// It opens on the spot: an answered question, or work from before the plans had a list.
function record(kind, title, facts, m, ...details) {
  const answers = !m.task_id && !m.change;
  return plain(el("details", { class: "record " + kind + "-card" },
    el("summary", { class: "settled" }, cardIcon(kind), cardTitle(title,[...facts,chatStamp(m.ts)]), icon("down")),
    el("div", { class: "record-body" }, ...details, answers ? el("div", { class: "foot" }, isAgent(m.who) ? face(m.who,true) : null, replyButton(m)) : null, answers && isAgent(m.who) ? behind(m) : null)));
}

const draftName = m => m?.matter ? "Draft " + m.matter.n : null;
const nameOf = m => m.matter?.title || m.text.match(/^#{1,3}\s+(.+)$/m)?.[1] || room.title;

// An approved plan is handed over next. It is settled once the talk goes on or a report has come back.
function planCard(id) {
  const plan = room.plans[id], old = superseded(id), draft = room.messages.find(m => m.id === plan.message);
  const end = room.messages.findIndex(m => m.plan === id), ts = plan.ts || room.messages[end]?.ts;
  const handed = room.messages.some((m, i) => m.report_for === id || end >= 0 && i > end && m.who === "user" && !m.decision && !m.report_for);
  const facts = [old ? "Superseded" : "Approved", draftName(draft), chatStamp(ts)], view = () => viewPlan(plan);
  if (old || handed || end < 0) return el("div", { class: "plan", id: "plan-" + id }, settled(old ? "history" : "approved",plan.title,facts,view));
  const copy = action("Copy instructions", () => copyChecked(api("/api/threads/" + room.id + "/handoff",{ plan:id },10).then(({ brief, notice }) => {
    if (!brief) throw new Error(notice);
    return brief;
  }), () => copied(copy)), "primary");
  return el("div", { class: "plan", id: "plan-" + id }, resultCard("approved","Approved plan",plan.title,facts,
    decisions(copy, action("View plan",view), more(action("Update plan",() => editEntry(plan,true),"",true),
      action("Add report",() => editEntry(plan,false)), action("Reply",() => setQuote(plan.message))))));
}

function replyField(m, state, placeholder) {
  return el("textarea", { class: "feedback", rows: 2, maxLength: 1000, placeholder, "aria-label": placeholder,
    value: state.comment || "", oninput: e => { state.comment = e.target.value; editing.set(m.id, state); } });
}

function summaryBody(m, named = false) {
  const body = markdown(m.text);
  const headings = [...body.querySelectorAll(":scope > h3")];
  // The name of the consensus stands directly above the first topic. A card with a head shows it there.
  const name = headings[0] === body.firstElementChild && headings[0]?.nextElementSibling?.matches("h3") ? headings.shift() : null;
  if (name) { name.className = "summary-name"; if (named) name.remove(); }
  // Give each topic its own preview. Older free-form summaries keep their original layout.
  if (headings.length !== 4 || headings[0].previousElementSibling !== (named ? null : name)) return body;
  body.classList.add("summary-rows");
  if (headings.some(h => h.textContent.length > 5)) body.classList.add("stacked");
  let section;
  for (const block of [...body.children]) {
    if (block === name) continue;
    if (block.matches("h3")) {
      section = el("div", { class: "section-copy" });
      body.append(el("div", { class: "summary-section" }, block, section));
    } else section.append(block);
  }
  return body;
}

const consensusName = m => "Consensus" + (m.matter?.n > 1 ? " " + m.matter.n : "");
const usedInText = m => book.use(m.id)?.used && "used in the text";

/* An answer or a consensus is put to use with its own button, and the button keeps what became of it: being written, a change
   to look at, or used. What was discarded can be used again. */
const asking = () => room.busy ? room.messages.findLast(m => m.who === "user" && !m.aside) : null; // The request that runs now.
const waiting = label => Object.assign(action(label,null,"running"),{disabled:true});
function useButton(m, label) {
  const runs = asking()?.uses === m.id, change = !runs && book.use(m.id);
  const button = runs ? waiting("Writing…") : change ? book.useLink(change) : book.active() ? action(label, () => setQuote(m.id,true),"use-feedback",true) : null;
  if (button) button.dataset.use = m.id;
  return button;
}
function consensusActs(m) {
  const stale = room.summary_card?.message === m.id && room.summary_card.stale, turn = asking(), use = useButton(m,"Use consensus"), used = use?.matches(".accepted");
  // While the text is open, what was agreed can go straight into it. A plan is for work elsewhere.
  return decisions(stale && use?.matches(".use-feedback") ? null : use,
    turn?.summary_of === m.id ? waiting("Drafting plan…") : turn?.refresh_summary === m.id ? waiting("Updating…") :
      stale ? action("Update consensus", e => act(e,"update-summary",{message:m.id}),"",true) : action("Draft plan", e => act(e,"respond",{message:m.id}),"",true),
    more(...(used && !stale && book.active() ? [action("Use again", () => setQuote(m.id,true),"",true)] : []),
      action("Close", e => act(e,"close",{message:m.id}),"",true)));
}
// At the start and end of a turn, and with every decision on a change.
function renewUses() {
  const ids = new Set(room.messages.flatMap(m => m.who === "user" ? [m.uses,m.summary_of,m.refresh_summary] : []));
  for (const id of ids) {
    const card = id && $("message-" + id), m = card && room.messages.find(x => x.id === id);
    if (!m) continue;
    const old = card.querySelector(".summary-card > .acts, .foot > [data-use]");
    if (!old) { if (card.querySelector(".settled.summary-card") && !card.isEqualNode(messageNode(m))) refreshDecision(id); continue; }
    const next = old.matches(".acts") ? consensusActs(m) : useButton(m,"Use feedback");
    if (!next) old.remove();
    else if (!old.isEqualNode(next)) old.replaceWith(next); // An open menu or the focus stays otherwise.
  }
}

// In a debate the consensus is the last round. The question already stands above the frame. The text usually begins with its
// own heading, and only without one it needs a name like the other rounds.
const roundTitle = (...facts) => el("p", { class: "round-title" }, ...joined(facts));
const headed = text => /^\s*#{1,6}\s/.test(text);

function summaryCard(m) {
  return el("section", { class: "card summary-card", "aria-label": "Consensus" },
    !debates.has(m.id) ? cardHead("summary",nameOf(m),[consensusName(m)]) : headed(m.text) ? null : roundTitle(consensusName(m)),
    el("div", { class: "bubble", "data-id": m.id }, summaryBody(m,!debates.has(m.id))),
    consensusActs(m));
}

function reportCard(m) {
  const plan = room.plans[m.report_for], label = m.imported ? "Project report" : "Report";
  const next = plan && Object.values(room.plans).find(p => p.previous === plan.id);
  const facts = [label, (next || plan?.previous) && draftName(room.messages.find(x => x.id === plan.message)), next && next.ts <= m.ts && "earlier version"];
  // The new version has taken it up. One that comes later is still to be read.
  if (next && next.ts > m.ts) return plain(settled("report",plan.title,[...facts,chatStamp(m.ts)],() => viewText(m.id)));
  return plain(resultCard("report", label, plan?.title || room.title, facts,
    el("div", { class: "bubble", "data-id": m.id }, markdown(m.text)),
    plan && decisions(next ? null : action("Update plan",() => editEntry(plan,true,m),"",true), action("View plan",() => viewPlan(plan)))),
    el("div", { class: "foot" }, ...closing(m)));
}

function planChoice(m) {
  const body = markdown(m.text);
  const heading = body.querySelector(":scope > h3:first-child, :scope > h4:first-child"), title = heading?.textContent || nameOf(m);
  heading?.remove(); // The card has it as its title.
  const state = editing.get(m.id) || {};
  const content = el("div", { class: "plan-text", hidden: !state.open }, body);
  const intro = body.querySelector(":scope > p")?.textContent;
  const preview = intro && intro !== title ? el("p", { class: "excerpt", hidden: !!state.open, onclick: () => peek() }, intro) : null;
  const unfold = () => {
    stick = false;
    state.open = !state.open;
    editing.set(m.id, state);
    content.hidden = !state.open;
    if (preview) preview.hidden = state.open;
    view.textContent = state.open ? "Hide plan" : "View plan";
    view.setAttribute("aria-expanded", String(state.open));
    if (state.open) view.closest(".card").scrollIntoView({ block: "nearest" });
  };
  const view = action(state.open ? "Hide plan" : "View plan", unfold);
  const peek = () => { if (getSelection().isCollapsed) unfold(); };
  view.setAttribute("aria-expanded", String(!!state.open));
  const candidate = room.candidate?.message === m.id ? room.candidate : null;
  const review = room.messages.find(r => r.id === candidate?.review);
  const disputed = candidate?.state === "disputed";
  const outdated = candidate?.state === "outdated";
  const incomplete = !candidate || candidate.state === "incomplete";
  if (state.deciding && !disputed) {
    state.revising = state.deciding = false;
    state.comment = "";
  }
  const input = replyField(m, state, "What should change?");
  const submit = action("Send feedback", e => {
    if (!input.value.trim()) return input.focus();
    if (state.deciding) act(e, "approve", {message:m.id,rationale:input.value});
    else act(e, "respond", {message:m.id,comment:input.value});
  }, "primary", true);
  const edit = el("div", {class:"edit"}, input, actions(submit, action("Cancel", () => toggle(false))));
  const revise = action("Revise", () => toggle(true),disputed ? "primary" : "",true);
  const buttons = decisions(...(disputed ? [revise,action("Decide…",()=>toggle(true,true))] :
    [outdated ? action("Use discussion",e=>act(e,"respond",{
      message:m.id,comment:"Use the latest discussion and feedback. Keep the other constraints and explain what changed."}),"primary",true)
      : incomplete ? action("Retry review",e=>act(e,"retry-review",{message:m.id}),"primary",true)
      : action("Approve", e=>act(e,"approve",{message:m.id}),"primary approve",true), revise]),
    more(view, action("Withdraw draft", e=>act(e,"close",{message:m.id}),"warn",true)));
  function toggle(open,deciding=false) {
    if (state.deciding !== deciding && state.revising) input.value = state.comment = "";
    state.revising = open;
    state.deciding = deciding;
    editing.set(m.id,state);
    edit.hidden = !open;
    buttons.hidden = open;
    input.placeholder = deciding ? "Why approve despite the open concerns?" : "What should change?";
    input.setAttribute("aria-label",input.placeholder);
    submit.textContent = deciding ? "Approve with reason" : "Send feedback";
    if (open) input.focus();
  }
  edit.hidden = !state.revising;
  buttons.hidden = !!state.revising;
  if (state.revising) toggle(true,state.deciding);
  const label = outdated ? (room.busy ? "New input" : "Revision needed")
    : incomplete ? (room.busy ? "In review" : "Review incomplete")
    : disputed ? "Open concerns" : NAMES[otherSeat(m.who)] + " agrees";
  const feedback = review && reviewNote(review);
  if (feedback && (disputed || incomplete)) feedback.open = true;
  const basedOn = room.plans[m.base_plan];
  const card = resultCard("plan", "Plan", title,
    [draftName(m), disputed || outdated || (incomplete && !room.busy) ? el("b", { class: "attention" }, label) : label],
    preview,
    basedOn ? el("p",{class:"hint"},"Updates " + planLabel(basedOn)) : null,
    outdated ? el("p",{class:"hint"},"Revise from the discussion or give specific feedback.") : null,
    content, feedback, buttons, edit);
  card.querySelector("header").onclick = peek; // The title opens the plan as well.
  return card;
}

function questionCard(m) {
  const q = m.question, state = editing.get(m.id) || {};
  const input = replyField(m, state, "Write your own answer");
  input.rows = 1;
  // Choosing the same option again clears it. Arrow keys also arrive as clicks.
  function choose(event, index) {
    if (state.selection === index) {
      delete state.selection;
      event.target.checked = false;
    } else state.selection = index;
    editing.set(m.id, state);
    enableConfirm();
  }
  const choices = el("div", { class: "choices", role: "radiogroup", "aria-label": q.question },
    ...q.options.map((label, index) => el("div", { class: "choice" }, el("label", {},
      el("input", { type: "radio", name: "choice-" + m.id, checked: state.selection === index,
        onclick: e => choose(e, index) }),
      el("span", {}, label, q.recommended === index ? el("small", {}, "Recommended") : null)))));
  const own = el("div", { class: "choice" }, input);
  const confirm = action("Confirm", e => act(e, "respond", {
    message: m.id, selection: state.selection, comment: input.value
  }), "primary");
  function enableConfirm() {
    const selected = state.selection != null;
    const ready = selected || !!input.value.trim();
    input.placeholder = selected ? "Add a comment (optional)" : "Write your own answer";
    input.setAttribute("aria-label", input.placeholder);
    confirm.textContent = !selected && ready ? "Answer" : "Confirm";
    confirm.toggleAttribute("data-idle", ready);
    confirm.disabled = !ready || !!room.busy;
    confirm.hidden = !ready;
    // The button sits beside the answer it will send.
    const place = selected ? choices.children[state.selection] : own;
    if (confirm.parentNode !== place) place.append(confirm);
  }
  input.addEventListener("input", enableConfirm);
  enableConfirm();
  const deferred = room.deferred?.includes(m.id);
  const toggle = e => act(e,"defer",{message:m.id,later:!deferred});
  const close = more(action("Close", e => act(e,"close",{message:m.id}),"",true));
  return resultCard("feedback", "Question", q.question, ["Question", deferred && "for later"],
    ...(deferred ? [actions(action("Resume",toggle,"resume"),close)] :
      [el("div", { class: "edit question" }, m.text ? el("div", {class:"bubble", "data-id":m.id}, markdown(m.text)) : null, choices, own),
        actions(action("Later",toggle),close)]));
}

function questionRecord(m, reply) {
  const q = m.question, chosen = q.options[reply.selection], words = !reply.closed_for && (reply.comment || !chosen && !reply.stage && reply.text);
  return record("feedback", q.question, [reply.closed_for ? "Question closed" : "Answered" + (chosen || words ? ": " + (chosen || words) : "")], m,
    m.text ? markdown(m.text) : null, el("p", { class: "hint" }, q.options.join(" · ")), words ? el("p", { class: "answer" }, words) : null);
}

function decisionMessage(m) {
  if (approved.has(m.id)) return plain(planCard(approved.get(m.id)));
  const reply = replies.get(m.id), summary = m.stage === "summary";
  if (m.question && reply) return questionRecord(m,reply);
  if (!m.question && (reply || m.id !== (summary ? latestSummary : latestPlan))) {
    const end = summary ? reply?.closed_for ? "closed" : reply ? "plan drafted" : usedInText(m) :
      reply?.closed_for ? "withdrawn" : reply && !reply.stage && "revision requested";
    const name = summary ? consensusName(m) : draftName(m) || "Draft", last = summary && debates.has(m.id);
    return plain(last ? roundTitle(name) : null, settled(summary ? "summary" : "plan",nameOf(m),[last ? null : name,end,chatStamp(m.ts)],() => viewText(m.id)));
  }
  const card = m.question ? questionCard(m) : summary ? summaryCard(m) : planChoice(m), waits = !summary && !room.deferred?.includes(m.id);
  card.classList.add("decision");
  card.classList.toggle("optional",!waits);
  return bubble(m.who,null,[card],closing(m,m.question ? [m.text,m.question.question,m.question.options.map(o => "- " + o).join("\n")].filter(Boolean).join("\n\n") : m.text),behind(m));
}

/* The outcomes of the project: plans, consensus and reports. The server says what belongs together. */
const journal = $("journal"), pages = $("journal-body"), tools = $("journal-tools"), controls = $("journal-actions");
const notice = $("journal-status"), fallback = $("copy-manually");
let page = 0, listing = false, shownStep = null; // The list of outcomes, or one of its texts
const version = plan => "v" + (plan.version || 1);
const superseded = id => Object.values(room.plans).some(p => p.previous === id);
const planLabel = p => p.title + " · " + version(p);
const rec = (caption, text) => el("details", { class:"reference" }, el("summary", {}, caption), markdown(text));
const reviewNote = m => el("details", { class: "reference review-note" },
  el("summary", { title: "Review" }, face(m.who), speakerName(m)), said(m.text || "Review stopped."));
const projectReports = new Map();

// A page that starts with typing comes down from the top on a phone. There its field stays clear of the keyboard.
function showPage(title, id = null, typing = false) {
  page++;
  if (journal.open && sheet.matches && typing !== journal.classList.contains("down") && !matchMedia("(prefers-reduced-motion: reduce)").matches)
    journal.animate({translate:["0 " + (typing ? -100 : 100) + "%","none"]},{duration:320,easing:"cubic-bezier(.32,.72,0,1)"});
  journal.classList.toggle("down",typing);
  listing = false;
  shownStep = null;
  pages.style.minHeight = "";
  $("journal-title").textContent = title;
  $("journal-title").title = "";
  $("journal-back").hidden = !id;
  $("journal-back").onclick = () => plansMenu();
  notice.textContent = "";
  fallback.hidden = true;
  fallback.value = "";
  for (const area of [pages, tools, controls]) area.replaceChildren();
  pages.scrollTop = journal.querySelector("footer").scrollTop = 0;
  placeFloats();
  showPanel(journal);
  $("journal-title").focus({preventScroll:true});
  return page;
}

function selectForCopy(text) {
  notice.textContent = "Text selected. Copy it manually.";
  fallback.value = text;
  fallback.hidden = false;
  fallback.focus(); fallback.select(); fallback.setSelectionRange(0, text.length);
}

// The button itself says that it copied, for a moment. A line above it can say what comes next.
function copied(button, line, next) {
  if (button.timer) return;
  const before = [[button,...button.childNodes]];
  button.style.minWidth = button.offsetWidth + "px";
  button.replaceChildren(icon("check"),"Copied");
  if (line) {
    before.push([line,...line.childNodes]);
    line.replaceChildren(next);
  }
  button.timer = setTimeout(() => {
    button.timer = 0;
    button.style.minWidth = "";
    for (const [node,...words] of before) node.replaceChildren(...words);
  },3000);
}

async function copyText(event, text) {
  const request = page, button = event.currentTarget;
  fallback.hidden = true;
  notice.textContent = "";
  try {
    await navigator.clipboard.writeText(text);
    copied(button);
  } catch {
    if (page === request) selectForCopy(text);
  }
}

// The button leads to everything the talks of the project led to. Its number says what waits for a decision.
function drawPlans() {
  const mine = t => t?.project === room.project;
  const n = overview.waiting.filter(w => w.kind === "plan" && mine(overview.threads.find(t => t.id === w.chat))).length;
  const button = $("plans"), label = "Outcomes" + (n ? ", " + n + " to decide" : "");
  button.hidden = !room.messages.some(isPlan) && !Object.keys(room.plans).length && !overview.threads.some(t => mine(t) && t.plans);
  button.title = "Outcomes";
  button.setAttribute("aria-label",label);
  $("plan-count").hidden = !n;
  $("plan-count").textContent = n;
}

async function saveChat() {
  try { toast("Saved to " + (await api("/api/threads/" + room.id + "/export", {})).path); }
  catch (error) { toast(error.message); }
}

// One entry for each matter, the way the drafts are listed: folded, the latest first, under its day.
let matters = [], mattersOf = null, listTop = 0, only = null; // Only one kind of outcome, or all
const spreadMatters = new Set();
async function loadMatters() {
  const { id, project } = room, request = loadMatters.latest = api("/api/threads/" + id + "/plans", {}, 10), { items } = await request;
  if (room?.project !== project) return false;
  if (request !== loadMatters.latest) return loadMatters.latest.then(() => true); // A later answer knows more.
  const changed = mattersOf !== project || JSON.stringify(items) !== JSON.stringify(matters);
  matters = items;
  mattersOf = project;
  return changed;
}

async function plansMenu() {
  const known = mattersOf === room.project, at = page;
  if (known) listMatters();
  try {
    const changed = await loadMatters();
    if (known && plansOpen()) listTop = pages.scrollTop;
    if (known ? changed && plansOpen() : at === page) listMatters();
  } catch (error) { if (!known) toast(error.message); }
}

// Something was drafted, approved or reported. The list knows it before it is opened, and an open page follows.
async function renewPlans() {
  if (mattersOf !== room.project) return;
  const at = page;
  if (!await loadMatters().catch(() => false) || at !== page || !plansOpen() && !shownStep || !fallback.hidden) return;
  const top = pages.scrollTop;
  if (plansOpen()) listMatters();
  else await openStep(shownStep.chat,shownStep.message);
  pages.scrollTop = top;
}

const longDay = ts => {
  const date = new Date(ts * 1000), today = new Date(), other = date.getFullYear() !== today.getFullYear();
  if (date.toDateString() === today.toDateString()) return "Today";
  today.setDate(today.getDate() - 1);
  return date.toDateString() === today.toDateString() ? "Yesterday" :
    date.toLocaleDateString("en-GB",{ day:"numeric", month:"long", ...(other ? { year:"numeric" } : {}) });
};
const hour = (ts, beside) => {
  const date = new Date(ts * 1000);
  return (beside && date.toDateString() !== new Date(beside * 1000).toDateString() ? chatDate.format(date) + " " : "") + chatHour.format(date);
};
const otherSeat = who => everyone.find(seat => seat !== who);
// The sign and its colour say what an entry is, the words beside it how far it got. A new kind needs a line here and one for its colour.
const OUTCOMES = { plan:{ name:"Plan", all:"Plans", icon:"plan" }, consensus:{ name:"Consensus", all:"Consensus", icon:"summary" } };
const outcomeOf = c => c.kind === "consensus" ? "consensus" : "plan"; // The others are the states of a plan.
const reached = text => el("span",{class:"reached"},icon("check"),text);
function planState(c) {
  const by = c.steps.find(s => s.kind === "draft")?.who;
  const review = { reviewed:NAMES[otherSeat(by)] + " agrees", disputed:"Open concerns", outdated:"Revision needed",
    incomplete:"Review incomplete", review:"In review" }[c.state];
  if (c.kind === "approved") return [reached("Approved" + (c.version > 1 ? " v" + c.version : "")),c.drafts > 1 && count(c.drafts,"draft")];
  if (c.kind === "consensus") return [c.used ? reached("Used in the text") : c.state === "closed" ? "Closed" : "Not used yet"];
  return review ? ["Draft " + c.drafts,review] : [c.state === "closed" ? "Withdrawn" : "Not approved",c.drafts > 1 && count(c.drafts,"draft")];
}

function listMatters() {
  showPage("Outcomes · " + projectName(room));
  listing = true;
  const kinds = Object.keys(OUTCOMES).filter(k => matters.some(c => outcomeOf(c) === k));
  if (!kinds.includes(only)) only = null;
  if (kinds.length > 1) pages.append(el("div",{class:"outcome-kinds",role:"group","aria-label":"Show"},...[null,...kinds].map(k =>
    el("button",{type:"button","aria-pressed":String(only === k),onclick:() => {
      const tall = pages.offsetHeight;
      only = k;
      listTop = 0;
      listMatters();
      pages.style.minHeight = "min(" + tall + "px, 100dvh - 180px)"; // A shorter list does not move the buttons away from the finger.
      pages.querySelector(".outcome-kinds [aria-pressed=true]").focus({preventScroll:true});
    }},k ? OUTCOMES[k].all : "All"))));
  const list = el("div",{class:"draft-list"}), groups = new Map([["waiting",[]]]);
  for (const c of matters) {
    if (only && outcomeOf(c) !== only) continue;
    const day = c.kind === "waiting" ? "waiting" : longDay(c.ts);
    if (!groups.has(day)) groups.set(day,[]);
    groups.get(day).push(c);
  }
  for (const [day,items] of groups) if (items.length)
    list.append(el("section",{"data-draft":day === "waiting" ? "Pending" : "Day"},
      el("h3",{},day === "waiting" ? items.length + " to decide" : day),el("div",{},...items.map(matterRow))));
  if (!list.childElementCount) list.append(el("p",{class:"hint"},"What you settle here, such as a plan or a consensus, is listed here."));
  pages.append(list);
  pages.scrollTop = listTop;
}

function matterRow(c) {
  const several = c.steps.length > 1, kind = OUTCOMES[outcomeOf(c)];
  const list = several && el("ol",{class:"draft-places",hidden:!spreadMatters.has(c.id)});
  const head = action(el("span",{class:"draft-mark"},icon(kind.icon)),() => {
    if (!several) return openStep(c.chat,c.steps[0].message);
    list.hidden = !list.hidden;
    if (list.hidden) spreadMatters.delete(c.id); else spreadMatters.add(c.id);
    unfold();
  },"draft-head");
  const facts = [el("b",{},kind.name),...planState(c),c.reports && count(c.reports,"report"),c.chat !== room.id && c.chat_title];
  head.append(el("span",{class:"draft-what"},el("strong",{},c.title),el("small",{},...joined(facts))),
    el("time",{},c.kind === "waiting" ? when(c.ts) : hour(c.ts)),icon(several ? "down" : "right"));
  head.title = c.title;
  const unfold = () => {
    head.setAttribute("aria-expanded",String(!list.hidden));
    if (!list.hidden && !list.childElementCount) list.append(...c.steps.map(s => el("li",{},stepRow(c,s))));
  };
  if (several) unfold();
  return el("div",{class:"draft-entry matter","data-kind":c.kind,"data-outcome":outcomeOf(c)},el("div",{class:"book-row"},head),list || null);
}

const stepName = (c, s) => s.kind === "draft" ? "Draft " + s.n : s.kind === "consensus" ? "Consensus" + (c.steps.some(x => x.kind === "consensus" && x.n > 1) ? " " + s.n : "") :
  s.kind === "plan" ? "Plan" : s.imported ? "Project report" : "Report";
const stepMark = s => s.kind === "report" ? icon("report") : face(s.who);
function stepRow(c, s) {
  const row = action(stepMark(s),() => openStep(c.chat,s.message),"step-row" + (s.approved && !s.old ? " valid" : ""));
  const many = c.steps.some(x => x.old), note = !s.approved ? null :
    s.old ? "v" + s.version + ", superseded" : "approved " + (many ? "as v" + s.version + " " : "") + hour(s.approved,s.ts);
  row.append(el("strong",{},stepName(c,s),note ? el("small",{},note) : null),el("time",{},hour(s.ts,c.kind === "waiting" ? Date.now()/1000 : c.ts)));
  return row;
}

// One consensus, draft, approved plan or report. The arrows go along the entry: up to what came later, down to what came before.
async function openStep(chat, message) {
  const c = matters.find(x => x.chat === chat && x.steps.some(s => s.message === message));
  if (!c) return toast("This text is unavailable.");
  if (plansOpen()) listTop = pages.scrollTop;
  const at = c.steps.findIndex(s => s.message === message), s = c.steps[at];
  const request = showPage(c.title,message), title = $("journal-title");
  title.title = c.title;
  shownStep = { chat, message };
  const state = s.approved ? s.old ? "Superseded" : "Approved" : c.kind === "waiting" && s === c.steps.find(x => x.kind === "draft") ? "To decide" : stepName(c,s);
  const facts = [s.approved && c.steps.some(x => x.old) && "v" + s.version,state !== stepName(c,s) && stepName(c,s),clock(s.approved || s.ts),chat !== room.id && c.chat_title];
  const source = el("button",{type:"button",class:"step-source",title:"Show in chat","aria-label":"Show in chat",onclick:() => showStep(chat,message)},stepMark(s));
  const move = (by, name, sign) => el("button",{type:"button",title:name,"aria-label":name,disabled:!c.steps[at+by],
    onclick:() => openStep(chat,c.steps[at+by].message)},icon(sign));
  const line = el("div",{class:"plan-step"},source,el("span",{},el("strong",{},state),el("small",{},facts.filter(Boolean).join(" · "))),
    ...(c.steps.length > 1 ? [move(-1,"Later version","up"),move(1,"Earlier version","down")] : []));
  pages.append(line);
  let data;
  try {
    data = chat === room.id ? { message:room.messages.find(m => m.id === message), plan:room.plans[s.plan],
      review:room.messages.findLast(m => m.review_of === message), reply:replies.get(message) } : await api("/api/threads/" + chat + "/plan-step",{ message },10);
  } catch (error) { if (request === page) notice.textContent = error.message; return; }
  if (request !== page) return;
  const items = [], plan = data.plan && { ...data.plan, chat }, origin = data.message, now = c.steps.find(x => x.approved && !x.old);
  if (plan && s.kind !== "report") {
    items.push(...(s.old ? [] : [action("Update plan",() => editEntry(plan,true),"",chat === room.id)]),action("Add report",() => editEntry(plan,false)));
  }
  if (chat === room.id) items.push(action("Reply",() => { journal.close(); setQuote(message); }));
  if (items.length) line.append(more(...items));
  if (plan?.reason) pages.append(el("p",{class:"hint"},plan.reason));
  if (plan?.rationale) pages.append(el("p",{class:"hint"},"Decision · " + plan.rationale));
  const body = s.kind === "consensus" ? summaryBody(origin) : markdown(origin.text), first = body.firstElementChild;
  // The window names the plan already, unless the name was too long for it.
  if (/^H[3-6]$/.test(first?.tagName) && first.textContent.trim() === c.title && title.scrollHeight <= title.clientHeight+1) first.remove();
  pages.append(body);
  if (data.review) pages.append(reviewNote(data.review));
  if (c.question && ["consensus","plan"].includes(s.kind)) pages.append(rec("Your question",c.question));
  if (s.kind === "draft" && data.reply?.reply_to && !data.reply.stage) pages.append(rec("Your request",data.reply.text));
  for (const t of plan?.tasks || []) if (t.report) pages.append(rec("Earlier report · " + t.provider,t.report));
  // The cards in the chat hold the decisions: approve or revise a draft, draft a plan from a consensus.
  const next = state === "To decide" ? "Decide in chat" : c.kind === "consensus" && c.state === "open" && !at && "Continue in chat";
  if (next) controls.append(action(next,() => showStep(chat,message),"primary"));
  if (s.kind === "report") {
    const approvedPlan = now?.plan === s.plan && now;
    if (approvedPlan) controls.append(action("Update plan",() => editEntry({ id:s.plan,title:c.title,version:now.version,message:now.message,chat },true,origin),"",chat === room.id));
  }
  if (s.old) notice.textContent = "History only. Open the current version to hand it off.";
  if (!plan || s.old || s.kind === "report") return;
  notice.textContent = "Checking the saved version…";
  try {
    const handoff = await api("/api/threads/" + chat + "/handoff", { plan:plan.id }, 10);
    if (request !== page) return;
    notice.textContent = handoff.notice || "";
    if (handoff.brief) tools.append(el("details",{},el("summary",{},"Preview instructions & report path"),el("p",{},handoff.brief)));
    controls.append(action("Copy full plan",e=>copyText(e,handoff.text)));
    if (handoff.brief) controls.append(action("Copy instructions",e=>copyText(e,handoff.brief),"primary"));
  } catch (error) { if (request === page) notice.textContent = error.message; }
}

function showStep(chat, message) {
  journal.close();
  openThread(chat,message);
}

// From the chat straight to the text of a step.
async function viewText(message, chat = room.id, plan = null) {
  if (mattersOf !== room.project || !matters.some(c => c.chat === chat && c.steps.some(s => s.message === message && (!plan || s.plan === plan))))
    try { await loadMatters(); } catch (error) { return toast(error.message); }
  openStep(chat,message);
}
const viewPlan = plan => viewText(plan.message,plan.chat,plan.id);

function editEntry(plan, updating, report = null) {
  const request = showPage(updating ? "Update plan" : "Add report",plan.id,true);
  const source = plan.chat || room.id, key = source + "/" + plan.id + "/" + updating + "/" + (report?.id || "");
  const text = el("textarea", { class:"feedback", rows:updating ? 4 : 8, maxLength: updating ? 2000 : 100000,
    placeholder:updating ? "What changed, and why?" : "Paste results, evidence or a project report path",
    "aria-label":updating ? "Revision instructions" : "Project report", value:projectReports.get(key) || "",
    oninput: () => projectReports.set(key,text.value) });
  pages.append(el("strong",{},planLabel(plan)));
  if (report) pages.append(rec("Report · " + clock(report.ts),report.text));
  pages.append(text,el("p",{class:"hint"},updating ?
    "The current version stays in effect until you approve the revision." :
    "Both participants can use this report in later discussion. Pasting a path saves the path only."));
  $("journal-back").onclick = () => viewPlan(plan);
  const save = action(updating ? "Draft update" : "Save report", async () => {
    if (!text.value.trim()) return text.focus();
    save.disabled = true;
    text.readOnly = true;
    try {
      await api("/api/threads/" + source + (updating ? "/update" : "/add-report"),
        { plan:plan.id,text:text.value,report:report?.id });
      if (projectReports.get(key) === text.value) projectReports.delete(key);
      if (request === page) { // Its chat goes on with it.
        journal.close();
        if (source !== room.id) return openThread(source);
        stick = true;
        follow();
      }
    } catch (error) {
      if (request === page) { notice.textContent = error.message; text.readOnly=false; save.disabled=false; }
    }
  },"primary");
  controls.append(save);
  text.focus();
}

$("plans").onclick = () => { listTop = 0; only = null; plansMenu(); };
$("journal-close").onclick = () => journal.close();
/* A click outside closes a dialog. On phones it is a sheet that can also be pulled back to its edge.
   Neither works once something has been typed. */
const sheet = matchMedia("(max-width: 599px), (max-width: 860px) and (max-height: 540px), " + handheld); // As in style.css.
const typed = box => box === $("profile-dialog") ? pendingPhoto !== undefined || $("nickname").value !== NAMES.user :
  box === journal && [...pages.querySelectorAll("textarea,input:not([type=checkbox],[type=radio],.book-query)")].some(n => n.value.trim());
// No panel uses showModal(). It marks the rest of the page as inert, so the browser goes through the whole manuscript
// again on every opening and closing. A cover, the focus and the keys keep the author in the panel instead.
const panels = [$("figure-view"),$("chat-search"),$("profile-dialog"),$("model-sheet"),journal], openPanel = () => panels.find(box => box.open);
function showPanel(box) {
  if (!box.open) box.show();
  raiseNotice();
}
const enterPanel = box => (box.querySelector("[autofocus]") || box.querySelector("input,button")).focus({preventScroll:true});
$("shade").onclick = event => {
  const box = openPanel();
  if (!box || typed(box)) return;
  const apart = box.matches(".one-side");
  box.close();
  // Beside the page the sidebar answers the first click: its fold button always, the rest where the cover leaves it bright.
  if (narrow.matches) return;
  const under = document.elementsFromPoint(event.clientX,event.clientY).find(node => $("side").contains(node));
  under?.closest(apart ? "button, a" : "#menu")?.click();
};
document.addEventListener("keydown",event => {
  const box = openPanel();
  if (!box || event.isComposing || event.defaultPrevented) return;
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopImmediatePropagation(); // What lies under the panel stays open.
    box.close();
  } else if (event.key === "Tab") {
    const stops = [...box.querySelectorAll("button,input,textarea,select,summary,a[href],[tabindex='0']")].filter(n => !n.disabled && n.getClientRects().length);
    const first = stops[0], last = stops.at(-1), at = event.target;
    if (!box.contains(at) || (event.shiftKey ? at === first || at.matches("[tabindex='-1']") : at === last)) {
      event.preventDefault();
      (event.shiftKey ? last : first)?.focus();
    }
  }
});
document.addEventListener("focusin",event => {
  const box = openPanel();
  if (box) { if (!box.contains(event.target)) enterPanel(box); }
  else if (drawerOpen() && chatRoom.contains(event.target)) $("side").focus({preventScroll:true});
  else if (book.away(event.target)) $("text").focus({preventScroll:true});
});
for (const box of [journal,$("chat-search"),$("profile-dialog"),$("model-sheet")]) {
  box.addEventListener("close",raiseNotice);
  let pull = null;
  const way = () => box.classList.contains("down") ? -1 : 1; // Up to the top edge, or down to the bottom.
  const drop = () => { pull = null; box.style.translate = box.style.transition = ""; };
  box.addEventListener("touchstart", event => {
    if (pull) drop();
    if (!sheet.matches && box !== $("model-sheet") || event.touches.length !== 1 || event.target.closest("textarea,select,input,label")) return;
    // Text that can still scroll the same way scrolls first.
    const scrolls = node => way() > 0 ? node.scrollTop > 0 :
      node.scrollHeight-node.clientHeight-node.scrollTop > 1 && getComputedStyle(node).overflowY !== "visible";
    if (scrolls(box)) return;
    for (let node = event.target; node !== box; node = node.parentElement) if (scrolls(node)) return;
    const {clientX:x,clientY:y} = event.touches[0];
    pull = {x,y,last:y,time:event.timeStamp,speed:0,by:0};
  },{passive:true});
  box.addEventListener("touchmove", event => {
    if (!pull) return;
    if (event.touches.length !== 1) return drop();
    const {clientX:x,clientY:y} = event.touches[0], by = (y-pull.y)*way();
    // The other way, sideways or after a long press, the finger scrolls or selects text.
    if (!pull.by && (by <= 0 || Math.abs(x-pull.x) > by || event.timeStamp-pull.time > 450)) return void (pull = null);
    event.preventDefault();
    pull.speed = (y-pull.last)*way() / Math.max(1,event.timeStamp-pull.time);
    pull.last = y;
    pull.time = event.timeStamp;
    pull.by = Math.max(1,by);
    box.style.transition = "none";
    box.style.translate = "0 " + way()*(typed(box) ? pull.by/4 : pull.by) + "px";
  },{passive:false});
  box.addEventListener("touchend", event => {
    if (!pull) return;
    const {by,speed,time} = pull;
    drop();
    if (by > 8 && event.cancelable) event.preventDefault(); // Not a tap on what lies under the finger.
    const flick = speed > .5 && event.timeStamp-time < 90;
    if (!typed(box) && by > 8 && (flick || by > Math.min(160,box.offsetHeight*.35))) box.close();
  });
  box.addEventListener("touchcancel", () => pull && drop());
}
// Safari lays the keyboard over the page and may push the page up. Sheets stay in the part that can be seen.
// Only what uses these measures gets them. On the page itself they would restyle the whole manuscript every time.
let keys = 0;
function clearKeyboard() {
  const {height,offsetTop,scale} = visualViewport;
  const full = Math.max(innerHeight,document.documentElement.clientHeight);
  const shown = scale < 1.01 && full-height > 100; // Smaller differences are the browser's own bars.
  keys = shown ? Math.max(0,Math.round(full-height-offsetTop)) : 0;
  const measures = {"--keyboard":keys + "px", "--above":(shown ? Math.round(offsetTop) : 0) + "px", "--seen":shown ? Math.round(height) + "px" : "100dvh"};
  for (const node of [journal,$("chat-search"),$("profile-dialog"),$("toast"),$("book"),$("comment-box"),$("composer"),$("text"),...document.querySelectorAll(".editing > .book-number")])
    for (const name in measures) if (node && node.style.getPropertyValue(name) !== measures[name]) node.style.setProperty(name,measures[name]);
  if (shown) book.showMark();
}
for (const type of ["resize","scroll"]) visualViewport?.addEventListener(type,clearKeyboard);
// From the Home Screen the page begins below the status bar and does not know its height. What stands in the middle of the
// screen has to count it.
function measureSky() {
  const app = navigator.standalone || matchMedia("(display-mode: standalone)").matches;
  const sides = [screen.width,screen.height], whole = matchMedia("(orientation: portrait)").matches ? Math.max(...sides) : Math.min(...sides);
  const sky = whole - innerHeight, high = app && matchMedia("(hover: none) and (pointer: coarse)").matches && sky > 0 && sky < 80 ? sky : 0; // A window on a tablet is no full screen.
  for (const node of [$("login"),$("scroll")]) node.style.setProperty("--sky",high + "px");
}
addEventListener("resize",measureSky);
measureSky();
// A panel fills up after it opened. A notice over it moves along.
for (const node of [journal,journal.querySelector("footer")]) new ResizeObserver(() => { if (!$("toast").hidden) placeFloats(); }).observe(node);
journal.onclose = () => { if (!journal.open) { page++; listing = false; shownStep = null; } };

const art = () => $("table-art").content.firstElementChild.cloneNode(true);

// Only the tab icon changes. Keep the saved Home Screen image independent.
const lightTheme = matchMedia("(prefers-color-scheme: light)");
function updateFavicon() {
  $("favicon").href = lightTheme.matches ? "__LIGHT_ICON__" : "__DARK_ICON__";
}
lightTheme.addEventListener("change", updateFavicon);
updateFavicon();

// Use the stage to label older records in English.
function labelOf({ stage, label, version, proposal }) {
  if (["rewrite","readback","guidance"].includes(stage))
    return label + (version ? " · v" + version + (proposal ? " suggestion" : "") : "");
  if (stage === "critique") return "Critique, round " + ((label || "").match(/\d+/) || [1])[0];
  return { summary: "Summary", draft: "Draft plan", final: "Revised plan", execute: "Run", review: "Review" }[stage] || "";
}

// Codex labels can use either a space or a hyphen before the family name.
function modelLabel(who, name) {
  if (kindOf(who) !== "gpt") return name;
  return name.replace(/^gpt[- ](\d+(?:\.\d+)*)[- ]([a-z][a-z0-9]*)$/i,
    (_, version, family) => family[0].toUpperCase() + family.slice(1) + " " + version);
}

// Only the turn's own settings belong in its byline.
function speakerModel({ who, model }) {
  if (!model) return NAMES[who];
  const known = overview.options?.[who]?.models.find(m => m.id === model), letter = letterOf(who);
  return (letter ? letter + " · " : "") + modelLabel(who, known?.name || model).replace(/ \(needs usage credits\)$/, "");
}

function speakerName(m) {
  return [speakerModel(m), m.effort].filter(Boolean).join(" · ");
}

function speakerTag(m) {
  return el("b", { class: "speaker " + m.who, title: NAMES[m.who] }, speakerModel(m),
    m.effort ? el("small", {}, " · " + m.effort) : null);
}

function face(who, interactive = false) {
  const logo = $("logo-" + kindOf(who))?.content, letter = letterOf(who);
  const settings = interactive && isAgent(who);
  const label = NAMES[who] + " · Details";
  return el(settings ? "button" : "span", { class: "face " + who, ...(settings ?
    { type:"button", "aria-label":label, title:label, "aria-expanded":"false", onclick:e => lookBehind(e.currentTarget.closest(".msg")) } :
    { "aria-hidden":"true" }) },
    who === "user" ? userMark(NAMES.user) :
    logo && logo.querySelector("path").getAttribute("d") ? logo.cloneNode(true) : initial(NAMES[who]),
    letter ? el("i", { class: "letter" }, letter) : null);
}

/* The logo of an answer opens what stands behind it, below the closing row: the model that wrote it and its working steps,
   if there were any. The logo is the only switch, so the summary stays hidden. */
const stepLine = step => el("li", {}, step);
const behind = m => el("details", { class: "steps", ontoggle: e =>
  e.target.closest(".msg")?.querySelector("button.face").setAttribute("aria-expanded",String(e.target.open)) },
  el("summary", { hidden: true }), speakerTag(m), el("ol", {}, ...(m.steps || []).map(stepLine)));
function lookBehind(card) {
  const box = card.querySelector("details.steps");
  box.open = !box.open;
  if (box.open) box.scrollIntoView({ block: "nearest" });
}

/* Only the user's words stand in a bubble. An answer has the full width and closes with the row `.foot`: its logo, copy, reply
   and the time at the left, the way into the text at the right. */
function bubble(who, label, content, foot, more = null) {
  const mine = who === "user";
  return el("article", { class: "msg " + (mine ? "me" : who) }, mine ? null : face(who,true),
    el("div", { class: "stack" }, mine ? null : el("div", { class: "meta" }, label), ...content,
      el("div", { class: "foot" }, ...foot), more));
}

function copyButton(text) {
  const button = el("button", { type:"button", class:"copy", title:"Copy", "aria-label":"Copy", onclick:async () => {
    try { await navigator.clipboard.writeText(text); }
    catch { return toast("This browser did not allow copying. Select the text instead."); }
    show("check","Copied");
    clearTimeout(button.timer);
    button.timer = setTimeout(show,1600,"copy","Copy");
  } });
  const show = (name, label) => { button.title = label; button.setAttribute("aria-label",label); button.replaceChildren(icon(name)); };
  show("copy","Copy");
  return button;
}

const replyButton = m => el("button", {type:"button", class:"reply", title:"Reply", "aria-label":"Reply",
  onclick:()=>setQuote(m.id)}, icon("reply"));

/* Both speakers answer a debate round at the same time. Keep the pair together: side by side where there is room,
   one below the other on a phone. */
const inDebate = m => ["independent","critique"].includes(m.stage) && !m.review_of && !m.book && !m.question;
const roundKey = m => m.group || labelOf(m) || m.stage;
/* A whole debate stands in one frame: from its first round to the consensus, with what the user said in between. It is named
   after the message that started it. Two answers with nothing after them are an older kind of chat and stand as ordinary answers. */
let debates = new Map(), turnStart = ""; // Message to debate, and the message that started what runs now.
const cutShort = m => m.who === "system" && (m.status === "error" || /^(Stopped|Debate incomplete)/.test(m.text));
function findDebates() {
  const turns = [[]];
  for (const m of room.messages) {
    if (m.who === "user" && !m.aside) turns.push([]);
    turns.at(-1).push(m);
  }
  debates = new Map();
  turnStart = turns.at(-1)[0]?.id || "";
  for (const list of turns) {
    const first = list.findIndex(inDebate), end = list.findLastIndex(m => m.stage === "summary");
    if (first < 0 || end < first && !(room.busy && list === turns.at(-1)) && !list.some(m => cutShort(m) || inDebate(m) && m.stage === "critique")) continue;
    const last = end > first ? end : list.findLastIndex(m => inDebate(m) || cutShort(m) || m.aside);
    for (const m of list.slice(first,last + 1)) debates.set(m.id,list[0].id);
  }
}
const debateNode = (id, log = $("log")) => [...log.children].findLast(node => node.dataset.debate === id);
const findRound = (key, whole) => [...whole?.querySelectorAll(":scope > .round") || []].findLast(r => r.dataset.round === key);

const newDebate = id => el("section", { class:"debate", "data-debate":id, "aria-label":"Debate" },
  ...everyone.map(seat => el("i", { class:"side-line " + seat })),
  el("p", { class:"debate-title" }, face(everyone[0]), "Debate", face(everyone[1])));

function placeCard(card, m, before = null, log = $("log")) {
  const live = !!card.dataset.live, id = live ? turnStart : debates.get(m.id);
  const inside = live ? m.paired || m.stage === "summary" && !!debateNode(id,log) : debates.has(m.id);
  if (!inside) return log.insertBefore(card, before && before.parentElement !== log ? before.closest(".debate") : before);
  const whole = debateNode(id,log) || log.insertBefore(newDebate(id),before);
  if (before?.parentElement !== whole) before = null;
  if (!inDebate(m)) {
    if (live) { // Its name stands there from the start, until the text brings a heading.
      const name = liveNodes[m.who].name = roundTitle("Consensus");
      name.hidden = headed(m.text);
      card.querySelector(".meta").replaceWith(name);
    }
    return whole.insertBefore(card,before);
  }
  const key = roundKey(m), seat = ":scope > .msg." + m.who;
  let round = findRound(key,whole);
  // Older records have no group. Never pull a later debate into an earlier round.
  if (round && !m.group && (round.nextElementSibling || round.querySelector(seat + ":not([data-live])"))) round = null;
  if (!round) {
    const number = Number((m.label || "").match(/\d+/)?.[0]);
    const title = m.stage === "independent" ? "Independent views" : "Critique" + (number > 1 ? ", round " + number : "");
    round = el("section", { class:"round", "data-round":key, "aria-label":title }, roundTitle(title));
    whole.insertBefore(round,before);
  }
  if (!live) round.querySelector(seat + "[data-live]")?.remove();
  card.classList.toggle("second", m.who === everyone[1]);
  round.append(card);
}

// A critique without an objection ends with a mark for the server. The reader gets words.
const AGREED = "[No substantive objection]";
function said(text) {
  const all = text.trimEnd();
  if (!all.endsWith(AGREED)) return markdown(text);
  const body = markdown(all.slice(0,-AGREED.length));
  body.append(el("p", { class: "agreed" }, icon("check"), AGREED.slice(1,-1)));
  return body;
}
const ADVICE = ["answer","paired_answer","independent","critique","guidance","rewrite"];
function turnCard(message) {
  const state = { stopped: "stopped, incomplete", error: "could not answer" }[message.status];
  const label = labelOf(message);
  const earlier = message.earlier_question;
  const single = message.answers?.length === 1; // One comment needs no number.
  const text = single ? message.text.replace(/^\s*\*\*C?1\.?\*\*\.?\s*/,"") : message.text;
  const failed = message.status === "error";
  const card = bubble(message.who, message.book || message.writing || debates.has(message.id) ? null : label,
    [text ? el("div", { class: "bubble", "data-id": message.id }, failed ? el("div", { class: "body" }, text) : said(text)) : null,
    earlier ? rec("Earlier options", [earlier.question, ...earlier.options.map((s, i) =>
      "- " + s + (i === earlier.recommended ? " (Recommended)" : ""))].join("\n")) : null],
    [text && !failed ? copyButton(text) : null, failed ? null : replyButton(message),
      chatStamp(message.ts,label), state && el("span",{class:"bad"},state)], behind(message));
  const foot = card.querySelector(".foot");
  let settled = false;
  if (failed) card.classList.add("error");
  if (message.book && message.status === "ok") {
    const part = book.rank(message), shown = ["alone","last"].includes(part);
    const list = message.answers && shown && book.answers(message);
    const change = message.revisions ? message : single && part === "alone" && message.proposals?.[0];
    if (part === "waits" && message.proposals) foot.append(el("span",{class:"with-others"},"Waits for the others"));
    if (list) foot.before(list);
    if (change) book.addRevision(foot,{...message,...change});
    settled = !!list || !!change || !shown;
  }
  // While the text is open, any answer can be put into it.
  const use = !settled && text && message.status === "ok" && !message.answers?.[0]?.id && ADVICE.includes(message.stage) && useButton(message,"Use feedback");
  if (use) foot.append(use);
  return card;
}

function liveCard(agent, state) {
  const body = el("div", { class: "bubble" });
  const now = el("p", { class: "now" });
  const time = el("span", { class: "elapsed" });
  const label = state.stage === "rewrite" || state.paired ? "" : labelOf(state);
  const more = behind({ who: agent, ...state }), card = bubble(agent, label || null, [body], [time, now], more);
  liveNodes[agent] = { body, now, time, list: more.lastChild, text: null };
  card.dataset.live = agent;
  fillLive(agent, state);
  return card;
}

function fillLive(agent, state) {
  const nodes = liveNodes[agent];
  if (!nodes) return;
  if (nodes.text !== state.text) {
    nodes.text = state.text;
    const text = state.text.split(/^[ \t]*```(?:roundtable-decision|edits)/m, 1)[0];
    nodes.body.replaceChildren(text ? said(text) : el("span", { class: "sr" }, "Typing"));
    if (nodes.name) nodes.name.hidden = headed(text);
  }
  nodes.now.textContent = state.steps.length ? state.steps[state.steps.length - 1] : "";
  nodes.list.append(...state.steps.slice(nodes.list.childElementCount).map(stepLine));
  nodes.time.textContent = spent(Math.max(0, Math.round(Date.now() / 1000 - state.started)));
}

function scheduleLive() {
  if (scheduleLive.pending) return;
  scheduleLive.pending = true;
  setTimeout(() => {
    scheduleLive.pending = false;
    if (!room) return;
    for (const [agent, state] of Object.entries(room.live)) fillLive(agent, state);
    follow();
  }, 80);
}

function jumpToSource(id) {
  const node = reach(() => $("message-" + id));
  if (!node) return;
  stick = false;
  const record = node.querySelector(".record");
  if (record) record.open = true;
  const top = node.getBoundingClientRect().top - logTop();
  $("scroll").scrollTop += top - 12;
  node.classList.add("referenced");
  setTimeout(() => node.classList.remove("referenced"), 1600);
}

// What is settled shows its text among the plans.
function toSource(id) {
  const row = reach(() => $("message-" + id))?.querySelector("button.settled");
  if (row) row.click(); else jumpToSource(id);
}

// A message that another one is about: a reply to it, or feedback or a consensus that goes into the text.
function quoteSnippet(m, use = false) {
  const plan = room.plans[m.report_for || approved.get(m.id)];
  const label = m.report_for ? "Report" : m.question ? "Question" : m.stage === "summary" ? "Consensus" :
    isProposal(m) ? "Plan" : speakerModel(m);
  const agreed = m.stage === "summary";
  const excerpt = (m.question?.question || (agreed ? m.text.replace(/^(#.*$|\s*[-*]\s+)/gm,"") : m.text)).slice(0, 180).replace(/[#*>\x60]+/g, "").replace(/\s+/g," ").trim();
  return el("button", {type:"button", class:"quote", title:"Go to original", onclick:()=>toSource(m.id)}, icon(use ? "edit" : "reply"),
    el("strong", {}, use ? agreed ? "Use consensus" : "Use feedback" : plan ? label + " · " + version(plan) : label), el("span", {}, excerpt));
}

/* What the next message goes with stands above the box as capsules. The purple ones go with it, the grey ones wait.
   One message at a time, either to reply to or to use as feedback. Feedback takes along the comments that it answers.
   Other comments and a change under review wait, and so does feedback during a turn, a first read, a plan or a debate,
   or while the text is closed. */
function attachedQuote() {
  const quote = room && quotes.get(room.id);
  return quote && (!quote.use || book.active()) ? quote : null;
}
const using = () => { const quote = attachedQuote(); return quote?.use && !room.busy ? quote.id : null; };

function setQuote(id, use = false) {
  if (id) quotes.set(room.id, {id, use});
  else quotes.delete(room.id);
  if (use) { // The latest choice counts.
    firstRead = false;
    currentMode = "ask";
  }
  drawComposer(); grow();
  // The words are optional with feedback, so no keyboard opens for them.
  if (id && !use || matchMedia("(hover: hover)").matches) $("text").focus({preventScroll:true});
  setAside();
}

function drawQuote() {
  const quote = attachedQuote(), source = quote && room.messages.find(m => m.id === quote.id);
  const line = $("reply-preview"), chip = line.firstElementChild;
  line.hidden = !source;
  chip.classList.toggle("off",firstRead || !!quote?.use && !(using() && currentMode === "ask"));
  chip.replaceChildren(...(source ? [quoteSnippet(source,quote.use),
    el("button", {type:"button", class:"unquote", title:quote.use ? "Cancel feedback" : "Cancel reply", "aria-label":quote.use ? "Cancel feedback" : "Cancel reply",
      onclick:()=>setQuote(null)}, icon("close"))] : []));
}

function messageNode(m) {
  let card;
  if (m.review_of || m.closed_for || m.hand || m.undoes) return null; // What the author changes by hand stays out of the chat.
  if (m.kind === "passage") { // Earlier versions kept a pasted passage in the chat.
    card = record("history", m.text.replace(/\s+/g," ").slice(0,98), ["Manuscript · " + m.label], m, el("div", {class:"raw-passage"}, m.text));
  } else if (m.report_for) card = reportCard(m);
  else if (m.task_id) {
    const t = room.tasks[m.task_id] || room.plans[m.source_plan]?.tasks?.find(t => t.id === m.task_id);
    const report = m.kind === "report";
    const text = report ? t?.report || m.text : t?.prompt || m.text;
    const rest = !report && t?.report && !room.messages.some(x => x.task_id === m.task_id && x.kind === "report");
    card = record(report ? "report" : "history", report ? "Earlier report" : "Earlier handoff", [t?.provider], m, markdown(text), rest ? markdown(t.report) : null);
  } else if (m.plan || m.reply_to) return null;
  else if (isPlan(m) || m.question || approved.has(m.id)) card = decisionMessage(m);
  else if (m.change) {
    const item = room.changes[m.change];
    if (!item) return null;
    card = record("history", "Earlier local work", [item.status], m, markdown([item.worktree,...(item.files || []).map(f=>f.path)].filter(Boolean).join("\n\n")));
  } else if (m.who === "user") {
    const from = m.uses || m.quote, source = from && room.messages.find(x => x.id === from);
    const origin = source && quoteSnippet(source,!!m.uses);
    origin?.classList.add("quoted");
    // The selected words stand above the note about them. Older notes left them to the answer.
    const quote = m.comments ? book.comments.sent(m) : m.book && (m.span || m.writing === "readback") && book.quoted(m.book_quote ? m :
      room.messages.slice(room.messages.indexOf(m) + 1).find(x => x.who !== "user") || m);
    // The answers show the time. The author's own bubbles stay plain.
    card = m.decision ? el("p", { class: "note" }, m.text) : bubble("user",null,
      [origin || null, quote || null, m.bare ? null : el("div", { class: "bubble", "data-id": m.id }, markdown(m.text))],
      [m.aside && el("span", {class:"about"}, "Interjection")]);
    if (m.book && ["join","split","delete"].includes(m.writing) && m.revisions) book.addRevision(card.querySelector(".foot"),m);
  } else if (m.who === "system") {
    card = el("p", { class: "note" + (m.status === "error" ? " bad" : "") }, m.text);
  } else card = turnCard(m);
  card.id = "message-" + m.id;
  return card;
}

// Preserve open records and their nested reviews or steps across server updates.
function keepOpen(before, after) {
  for (const open of before.querySelectorAll("details[open]")) {
    const match = [...after.querySelectorAll("details")].find(d => d.className === open.className &&
      (!d.matches(".reference") || d.firstChild.textContent === open.firstChild.textContent));
    if (match) match.open = true;
  }
}

function refreshDecision(id) {
  const old = $("message-" + id);
  if (!old) return;
  const m = room.messages.find(m => m.id === id);
  const node = messageNode(m);
  keepOpen(old, node);
  node.classList.toggle("second",old.matches(".second")); // Its column in a round of a debate.
  old.replaceWith(node);
  if (m.question || m.stage === "summary" || m.report_for) foldLong(node);
  follow();
}

function appendMessage(message) {
  findDebates();
  if (message.review_of) refreshDecision(message.review_of);
  if (message.plan) refreshDecision(room.plans[message.plan].message);
  if (message.report_for) refreshDecision(room.plans[message.report_for]?.message);
  if (message.uses || message.summary_of || message.refresh_summary || message.proposals || message.proposal || message.undoes) renewUses();
  if (message.who === "user" && !message.decision && !message.report_for) // The talk goes on after an approval.
    for (const card of $("log").querySelectorAll(".approved-card.card")) refreshDecision(card.closest(".msg").id.slice(8));
  const handled = message.reply_to || message.closed_for;
  if (handled) {
    room.deferred = room.deferred?.filter(mid => mid !== handled);
    replies.set(handled, message);
    editing.delete(handled);
    refreshDecision(handled);
  }
  if (message.stage === "summary" && isPlan(message)) {
    const previous = latestSummary;
    latestSummary = message.id;
    if (previous && !replies.has(previous)) refreshDecision(previous);
  }
  if (isProposal(message)) {
    if (message.summary_of) {
      replies.set(message.summary_of, message);
      refreshDecision(message.summary_of);
    }
    const previous = latestPlan;
    latestPlan = message.id;
    if (previous && !approved.has(previous) && !replies.has(previous)) refreshDecision(previous);
  }
  const card = messageNode(message);
  if (!card) return;
  const written = $("log").querySelector('[data-live="' + message.who + '"]');
  if (written) keepOpen(written, card);
  // Late notes stay above replies that are still being written.
  const waiting = [...$("log").querySelectorAll(":scope > *, :scope > .debate > *")].find(node => node.dataset.live ||
    (node.matches(".round") && !node.querySelector(".msg:not([data-live])")));
  placeCard(card, message, waiting);
  if (message.book && message.who === "system" || message.proposals) book.showDecisions([message]);
  drawEmpty();
  foldLong(card);
  follow();
}

function drawLive() {
  const log = $("log"), before = [...log.querySelectorAll("[data-live]")];
  before.forEach(node => node.remove());
  liveNodes = {};
  findDebates();
  const speaking = Object.entries(room.live);
  for (const [agent, state] of speaking) {
    // A plan review also uses the critique stage, but has a single speaker.
    state.paired = inDebate(state) && (speaking.length > 1 || !!findRound(roundKey(state),debateNode(turnStart)));
    const card = liveCard(agent, state), last = before.find(node => node.dataset.live === agent);
    if (last) keepOpen(last, card);
    placeCard(card, {...state, who:agent});
  }
  for (const part of log.querySelectorAll(".round, .debate")) if (!part.querySelector(".msg")) part.remove();
  follow();
}

function indexDecisions() {
  replies.clear();
  approved.clear();
  latestPlan = latestSummary = null;
  const latest = new Map();
  for (const plan of Object.values(room.plans)) approved.set(plan.message, plan.id);
  for (const m of room.messages) {
    if (m.reply_to || m.closed_for) replies.set(m.reply_to || m.closed_for, m);
    if (m.stage === "summary" && isPlan(m)) latestSummary = m.id;
    if (isProposal(m)) {
      if (m.summary_of) replies.set(m.summary_of, m);
      latestPlan = m.id;
    }
    if (m.change) latest.set(m.change, m.id);
  }
  for (const id of [...replies.keys(), ...approved.keys()]) editing.delete(id);
  return latest;
}

/* A chat can have many hundred messages. Only the recent ones are on the page, so that the page stays quick.
   Earlier ones come in as the reader scrolls up, or when something leads to them. */
let undrawn = []; // Not on the page yet.

// Takes the last messages of a list: at least eight, and more while they are short. Never half a debate.
function takePart(list, from = list.length) {
  const same = i => debates.has(list[i].id) && debates.get(list[i].id) === debates.get(list[i-1].id);
  let taken = list.length - from, size = 0;
  for (; from > 0 && (taken < 8 || taken < 30 && size < 12000 || from < list.length && same(from)); taken++) size += list[--from].text?.length || 0;
  return list.splice(from);
}

function drawEarlier() {
  if (!undrawn.length) return false;
  const log = $("log"), scroll = $("scroll"), first = log.firstElementChild, part = el("div"), list = takePart(undrawn);
  for (const m of list) { const node = messageNode(m); if (node) placeCard(node, m, null, part); }
  const top = first?.getBoundingClientRect().top, nodes = [...part.children];
  scroll.style.overflowAnchor = "none"; // The browser must not correct the position a second time.
  log.prepend(...nodes);
  book.showDecisions();
  for (const node of nodes) foldLong(node);
  if (first && !stick) scroll.scrollTop += first.getBoundingClientRect().top - top;
  else follow();
  requestAnimationFrame(() => scroll.style.overflowAnchor = "");
  return true;
}

function reach(find) {
  let node;
  while (!(node = find()) && drawEarlier());
  return node;
}

// First load and reconnect only. Keep expansion state keyed by message, not position.
function drawLog() {
  const log = $("log");
  const latest = indexDecisions();
  findDebates();
  // A decision shows at its change. It needs a line of its own only when the change is not in this chat.
  const changes = new Set(room.messages.flatMap(m => m.status !== "ok" || !m.book ? [] : [m.revisions && m.id, ...(m.proposals || []).map(p => p.id)]));
  const shown = room.messages.filter(m => (!m.change || latest.get(m.change) === m.id) && !(m.who === "system" && m.revisions && changes.has(m.proposal)));
  // After a reconnect, the same part as before.
  const kept = log.querySelector("[id^='message-']")?.id.slice(8), from = kept ? shown.findIndex(m => m.id === kept) : -1;
  undrawn = shown;
  const list = from < 0 ? takePart(undrawn) : takePart(undrawn, from), blocks = list.map(messageNode);
  for (const block of blocks) {
    const old = block && $(block.id);
    if (old) keepOpen(old, block);
  }
  log.replaceChildren();
  blocks.forEach((block, i) => { if (block) placeCard(block, list[i]); });
  book.showDecisions();
  drawEmpty();
  foldLong();
  drawLive();
}

/* Messages show in full. One longer than a screen can be closed at its end, down to a short preview.
   Structured summaries keep all four topics there. */
function foldLong(root = $("log")) {
  const bubbles = [...root.querySelectorAll(".bubble[data-id]")];
  for (const button of root.querySelectorAll("button.fold")) button.remove();
  for (const box of bubbles) box.classList.remove("folded");
  const long = bubbles.filter((box) => box.offsetHeight > innerHeight);
  for (const box of long) {
    const button = el("button", { type: "button", class: "fold", onclick: () => {
      const open = box.classList.contains("folded");
      if (open) folded.delete(box.dataset.id); else folded.add(box.dataset.id);
      stick = false;
      show(open);
      // Return to the message start when collapsing partway through.
      const top = box.closest(".msg").getBoundingClientRect().top - logTop();
      if (!open && top < 0) $("scroll").scrollTop += top - 12;
    } });
    const show = (open) => {
      box.classList.toggle("folded", !open);
      button.textContent = open ? "Show less" : box.closest(".report-card") ? "Show full report" :
        box.closest(".summary-card") ? "Show full consensus" : "Show more";
      button.setAttribute("aria-expanded", String(open));
    };
    show(!folded.has(box.dataset.id));
    box.append(button);
  }
}

function follow() {
  const box = $("scroll");
  if (!stick || !box.clientHeight) return;
  if (undrawn.length && box.scrollHeight < 2.5*box.clientHeight) return void drawEarlier(); // It comes back here.
  box.scrollTop = box.scrollHeight;
}

/* ---------- Models and reasoning effort ---------- */

function drawModels() {
  if (!room || !overview.options) return;
  const first = $("model-panel").dataset.agent; // The one that was tapped.
  $("model-fields").replaceChildren(...[...everyone].sort((a, b) => (b === first) - (a === first)).map((agent) => {
    const { models, model } = overview.options[agent];
    const chosen = choiceOf(agent);
    const labels = models.map(m => [m.id, modelLabel(agent, m.name)]);
    const defaultLabel = model && (labels.find(([id]) => id === model)?.[1] || modelLabel(agent, model));
    const pick = (label, current, fallback, items, save) => {
      const box = el("select", { onchange: () => save(box.value) },
        el("option", { value: "" }, "Default" + (fallback ? " (" + fallback + ")" : "")),
        ...items.map(([value, text]) => el("option", { value }, text)));
      box.value = current || "";
      return el("label", {}, el("span", {}, label), box);
    };
    const save = next => choose(agent,next);
    const active = models.find((m) => m.id === (chosen.model || model));
    const efforts = active ? active.efforts : ["low", "medium", "high", "xhigh", "max"];
    return el("fieldset", { class: agent }, el("legend", {}, NAMES[agent]),
      pick("Model", chosen.model, defaultLabel, labels, (value) => save({ model: value })),
      efforts.length ? pick("Effort", chosen.effort, usualEffort(agent), efforts.map((e) => [e, e]), (value) => save({ effort: value })) : null);
  }));
}
// Another model keeps the effort if it knows it.
async function choose(agent, { model, effort }) {
  const now = choiceOf(agent), { models, model: usual } = overview.options[agent];
  if (effort == null) {
    const next = models.find(m => m.id === (model || usual));
    effort = !next || next.efforts.includes(now.effort) ? now.effort || "" : "";
  }
  try { await api("/api/threads/" + room.id + "/choose", { agent, model: model ?? now.model ?? "", effort }); }
  catch (error) { toast(error.message); drawModels(); }
}

function showModels(open, agent) {
  const panel = $("model-panel");
  panel.hidden = !open;
  if (open) {
    hideCommands();
    panel.dataset.agent = agent;
    drawModels();
    $("model-done").focus({ preventScroll: true });
  }
}

/* ---------- Manuscript files and changes ---------- */

// The first /revise in a project asks which files hold the manuscript.
async function manuscriptForm() {
  const chat = room.id, call = (path, data) => api("/api/threads/" + chat + "/book-" + path, data);
  let data;
  try { data = await call("files", {}); }
  catch (error) { return toast(error.message); }
  if (room?.id !== chat) return;
  const request = showPage("Choose manuscript"), known = new Set(data.files.map(f => f.path));
  for (const path of data.chosen) if (!known.has(path)) data.files.unshift({path});
  // The folder in use comes first, then the most recently changed.
  const used = f => data.chosen.includes(f.path), folders = new Map();
  for (const file of [...data.files.filter(used), ...data.files.filter(f => !used(f))]) {
    const at = file.path.lastIndexOf("/"), folder = file.path.slice(0,Math.max(0,at));
    if (!folders.has(folder)) folders.set(folder,[]);
    folders.get(folder).push({...file, name:file.path.slice(at+1)});
  }
  const list = el("div",{class:"source-list"});
  for (const [folder,files] of folders) list.append(el("fieldset",{},el("legend",{title:folder},folder || "Project folder"),
    ...files.sort((a,b) => a.name.localeCompare(b.name)).map(f => el("label",{},
      el("input",{type:"checkbox",value:f.path,checked:data.chosen.includes(f.path),onchange:update}),
      el("span",{},f.name), stamp(f.ts)))));
  const typed = el("input",{type:"text","aria-label":"Path of a .tex file",placeholder:"Or paste the path of a .tex file",
    autocapitalize:"none",autocomplete:"off",spellcheck:false,oninput:update});
  const open = action("Open", async () => {
    open.disabled = true;
    try {
      await call("source",{scope:data.scope,paths:[...picked(), typed.value.trim()].filter(Boolean)});
      if (request !== page || room?.id !== chat) return;
      room.has_book = true;
      journal.close();
      book.close(true);
      await book.open();
    } catch (error) {
      if (request === page) { notice.textContent = error.message; update(); }
    }
  },"primary");
  const picked = () => [...list.querySelectorAll("input:checked")].map(box => box.value);
  function update() { open.disabled = !picked().length && !typed.value.trim(); }
  pages.append(el("p",{class:"hint"},data.files.length ? "Select the paper and, if you like, its supplement. Roundtable remembers this for the project and never changes the files." :
      "No .tex file with a document was found in this project."),
    ...(data.files.length ? [list] : []),typed);
  controls.append(open);
  update();
}

async function copyChecked(value, done, manualTitle = "Copy manually") {
  const chat = room?.id;
  try {
    // Safari requires clipboard.write inside the original tap, before the source check completes.
    if (window.ClipboardItem && navigator.clipboard?.write) {
      const payload = value.then(text => new Blob([text], {type:"text/plain"}));
      await navigator.clipboard.write([new ClipboardItem({"text/plain":payload})]);
    } else await navigator.clipboard.writeText(await value);
    done();
  } catch {
    try {
      const text = await value;
      if (room?.id !== chat) return;
      showPage(manualTitle);
      selectForCopy(text);
    } catch (error) { toast(error.message); }
  }
}

// Keep source line wraps out of the typography without changing selection offsets.
function prose(text) {
  return text.split(/(\n[ \t]*\n+)/).flatMap((part,i) =>
    i%2 ? el("span",{class:"paragraph-break"},part) : notation.parts(part));
}

function changes(before, after, format = prose) {
  const left = notation.words(before), right = notation.words(after);
  let a = left.length, b = right.length, k = 0;
  while (k < a && k < b && left[k] === right[k]) ++k;
  while (a > k && b > k && left[a-1] === right[b-1]) { --a; --b; }
  const out = document.createDocumentFragment();
  if (a-k===1 && b-k===1) {
    const styled = notation.styleDiff(left[k],right[k],(x,y,inRecord)=>
      changes(x,y,inRecord ? s=>notation.parts(s,true) : format));
    if (styled) {
      out.append(...format(left.slice(0,k).join("")),styled,...format(left.slice(a).join("")));
      return out;
    }
  }
  let run = "", tag = "";
  function flush() {
    if (run) out.append(...(tag ? [el(tag,{},...format(run))] : format(run)));
    run = "";
  }
  function add(next, word) { if (next !== tag) flush(); tag = next; run += word; }
  add("",left.slice(0,k).join(""));
  // Bound memory for large paste operations. A large rewrite is one replacement.
  const shared = new Set(left.slice(k,a));
  const overlap = right.slice(k,b).filter(word => shared.has(word) && /[\p{L}\p{N}]/u.test(word)).length;
  if ((a-k+1)*(b-k+1) > 1500000 || (b-k>12 && overlap*4<b-k)) {
    while (a<left.length && /^[.,。!?！？;:]$/.test(left[a])) { a++; b++; }
    add("del",left.slice(k,a).join("")); add("ins",right.slice(k,b).join(""));
  } else {
    const n = b-k+1, lcs = new Uint16Array((a-k+1)*n);
    const at = (i,j) => (i-k)*n+j-k;
    for (let i=a-1; i>=k; i--) for (let j=b-1; j>=k; j--)
      lcs[at(i,j)] = left[i] === right[j] ? 1+lcs[at(i+1,j+1)] : Math.max(lcs[at(i+1,j)],lcs[at(i,j+1)]);
    let i=k, j=k;
    while (i<a || j<b) {
      if (i<a && j<b && left[i] === right[j]) { add("",left[i++]); j++; }
      else if (j===b || (i<a && lcs[at(i+1,j)] >= lcs[at(i,j+1)])) add("del",left[i++]);
      else add("ins",right[j++]);
    }
  }
  add("",left.slice(a).join(""));
  flush();
  return out;
}

/* ---------- Composer ---------- */

// What the next message starts: an answer, a plan or a debate. The manuscript can be open during all of them.
let currentMode = "ask";
// Who sits at the table, and who answers: one of them or both. A chat always opens with GPT, or with A of two.
const BOTH = "both";
let everyone = KINDS;
const lead = () => everyone.includes("gpt") ? "gpt" : everyone[0];
let asked = lead();
function sit(seats) {
  if (seats.join() === everyone.join() && optionBox("plan").childElementCount) return;
  everyone = seats;
  offer("plan",seats.map((who, i) => [who,NAMES[who] + " drafts, " + NAMES[seats[1 - i]] + " critiques",el("span", { class: "face", "aria-hidden": "true" }, ...seatFace(who)),NAMES[who]]),seats[0]);
}
// What belongs to /debate and /plan stands in capsules above the message box: all choices side by side, one tap each.
const optionBox = mode => document.querySelector(".opt[data-for=" + mode + "] > [role=radiogroup]");
const option = mode => optionBox(mode).querySelector("[aria-checked=true]").dataset.value;
function setOption(mode, value) {
  for (const each of optionBox(mode).children) each.setAttribute("aria-checked",String(each.dataset.value === String(value)));
}
function offer(mode, choices, first) {
  optionBox(mode).replaceChildren(...choices.map(([value,title,...words]) => el("button", { type: "button", role: "radio", class: mode === "plan" ? value : "",
    "data-value": value, title, "aria-label": title, onclick: () => setOption(mode,value) }, ...words)));
  setOption(mode,first);
}
offer("debate",[1,2,3].map(n => [n,n + (n > 1 ? " rounds" : " round") + " of critique",String(n)]),2);
// A first read takes a part of the text alone, and a wish of the author if there is one. Its capsule stands above the message box.
let firstRead = false;
const book = makeReader();

function ask(who) {
  asked = who;
  drawComposer();
}

// The button at the left of the lower row shows who gets the message. It unfolds into the choices, and one tap picks:
// both together, or one of them. Both can discuss, but only one writes a change, so then there are two choices.
const crowd = who => who === BOTH ? "both" : NAMES[who];
const seatFace = who => who !== BOTH ? [...face(who).childNodes] : everyone.map(seat => {
  const mark = face(seat).firstChild;
  mark.classList?.add(seat);
  return mark;
});
let writes;
function drawWho(who, change) {
  const button = $("who"), label = change ? NAMES[who] + " writes the change" : "Talking with " + crowd(who);
  if (writes !== !!change) unfold(false);
  writes = !!change;
  if (button.dataset.seat !== who) {
    unfold(false);
    button.dataset.seat = who;
    button.className = "face " + who;
    button.replaceChildren(...seatFace(who));
  }
  button.dataset.change = change ? "yes" : "";
  button.title = label + (change ? ". Change who writes" : ". Change who answers");
  button.setAttribute("aria-label",button.title);
}
let called = false; // Called with an @. Then the keys in the message box move through the choices.
function unfold(open, tap) {
  $("who-strip")?.remove();
  if (open) showCard(null);
  called = false;
  if ($("command-list").hidden) $("text").removeAttribute("aria-activedescendant");
  const logo = $("who"), change = !!logo.dataset.change;
  logo.setAttribute("aria-expanded",String(open));
  if (!open) return;
  logo.before(el("div",{id:"who-strip",role:"radiogroup","aria-label":change ? "Who writes" : "Who answers"},...(change ? everyone : [BOTH,...everyone]).map(who => {
    const name = who === BOTH ? "Both" : NAMES[who];
    return el("button",{type:"button",id:"seat-" + who,role:"radio",class:who,"data-seat":who,"aria-checked":String(who === logo.dataset.seat),title:name,"aria-label":name,onclick:event => {
      // Only a second tap in the same spot can accidentally pick the logo underneath.
      if (tap && event.detail && event.timeStamp-tap.timeStamp < (event.detail > 1 ? 300 : 180) &&
          Math.hypot(event.clientX-tap.clientX,event.clientY-tap.clientY) < 12) return;
      dropSign();
      fold();
      if (change) book.setWriter(who); else ask(who);
    }},el("span",{class:"face","aria-hidden":"true"},...seatFace(who)));
  })));
}
function fold() {
  const inside = $("who-strip")?.contains(document.activeElement);
  unfold(false);
  if (inside) $("who").focus({preventScroll:true});
}
$("who").onclick = event => {
  unfold(!$("who-strip"),event);
  if (!event.detail) $("who-strip")?.querySelector("[aria-checked=true]").focus({preventScroll:true}); // Opened with the keyboard.
};

// The name of the model stands beside the logo while the message box has two rows. A tap brings up a card: the models, and
// in the row nearest to the finger how hard to think. One tap picks. On a computer the card stands above the message box.
// On a touch screen the keyboard makes room for it at the foot of the screen.
function popover() { return document.querySelector(".entry > #model-card"); } // The reader asks early.
function drawNames(to) {
  const next = room && overview.options ? to.filter(who => overview.options[who]?.models.length).map(nextTurn) : [];
  const shown = JSON.stringify(next);
  if ($("model-names").dataset.shown === shown) return;
  showCard(null);
  $("model-names").dataset.shown = shown;
  $("model-names").replaceChildren(...next.map(turn => {
    const title = NAMES[turn.who] + " · Model & effort";
    return el("button",{type:"button",class:turn.who,"data-seat":turn.who,title,"aria-label":title + ": " + speakerName(turn),"aria-haspopup":"true","aria-expanded":"false",
      onclick:event => showCard(popover()?.dataset.seat === turn.who ? null : event.currentTarget)},
      speakerTag(next.length > 1 ? {...turn,effort:""} : turn)); // Two names need the room.
  }));
}
function showCard(name) {
  const drawer = $("model-sheet");
  popover()?.remove();
  if (drawer.open) drawer.close();
  for (const each of $("model-names").children) each.setAttribute("aria-expanded",String(each === name));
  if (!name) return;
  unfold(false);
  const who = name.dataset.seat, {models,model} = overview.options[who], now = nextTurn(who), usual = usualEffort(who);
  const list = (label, current, rows, save) => el("div",{role:"radiogroup","aria-label":label},...rows.map(([value,text]) => {
    const [title,note] = text.split(/ \((?=[^)]*\)$)/); // “Needs usage credits” stands at the end of the row.
    return el("button",{type:"button",role:"radio","aria-checked":String(value === (current || "")),onclick:() => { showCard(null); save(value); }},
      el("span",{},title),note ? el("small",{},note.slice(0,-1)) : null);
  }));
  const known = models.find(m => m.id === now.model), usually = ["","Default"], entry = name.closest(".entry");
  const touch = matchMedia("(hover: none) and (pointer: coarse)").matches, low = sheet.matches || touch;
  const card = el("div",{id:"model-card",class:who,"data-seat":who,tabindex:"-1",autofocus:low},
    low ? el("strong",{},...seatFace(who),NAMES[who]) : null,
    list("Model",now.model,[...(model ? [] : [usually]),...models.map(m => [m.id,modelLabel(who,m.name)])],value => choose(who,{model:value === model ? "" : value})),
    known?.efforts.length === 0 ? null :
      list("Effort",now.effort,[...(usual ? [] : [usually]),...(known?.efforts || ["low","medium","high","xhigh","max"]).map(e => [e,e])],value => choose(who,{effort:value === usual ? "" : value})));
  const box = entry.getBoundingClientRect();
  if (low) {
    drawer.replaceChildren(card);
    drawer.style.setProperty("--at",box.left + "px");
    drawer.style.setProperty("--wide",box.width + "px");
    // A keyboard that a script brings back covers the message box, because Safari only lifts the page for a tap. So it stays
    // away, and the box keeps its two rows with the new name until the next tap.
    if (touch) { entry.classList.toggle("held",!$("text").value); $("text").blur(); }
    showPanel(drawer);
  } else { // It starts above the name, stays within the message box and ends below the round buttons at the top.
    entry.append(card);
    card.style.left = Math.max(0,Math.min(name.getBoundingClientRect().left - box.left,entry.clientWidth - card.offsetWidth)) + "px";
    card.style.maxHeight = box.top - document.querySelector(".top").getBoundingClientRect().bottom - 16 + "px";
  }
  const rows = card.querySelector("[role=radiogroup]"), chosen = rows.querySelector("[aria-checked=true]");
  if (chosen) rows.scrollTop = chosen.offsetTop - (rows.clientHeight - chosen.offsetHeight)/2;
}
$("model-sheet").addEventListener("close",() => { for (const each of $("model-names").children) each.setAttribute("aria-expanded","false"); });
$("text").addEventListener("focus",() => letGo());
function letGo() {
  const held = document.querySelector(".entry.held");
  held?.classList.remove("held");
  return !!held;
}
document.addEventListener("pointerdown",event => {
  if ((!event.target.closest(".entry, #model-sheet, #shade") || event.target.closest("#send")) && letGo()) book.fit(true);
  if ($("who-strip") && !event.target.closest("#who-strip, #who")) unfold(false);
  if (popover() && !event.target.closest("#model-card, #model-names")) showCard(null);
});
document.addEventListener("keydown",event => {
  if (event.key === "Escape") return fold(), showCard(null);
  const row = document.activeElement?.closest("#who-strip button, #model-card button, .opt button");
  const key = {ArrowLeft:"ArrowUp",ArrowRight:"ArrowDown"}[event.key] || event.key; // The efforts stand side by side.
  if (!row || !["ArrowUp","ArrowDown"].includes(key)) return;
  event.preventDefault();
  beside(row,key).focus({preventScroll:true});
});
const beside = (row, key) => key === "ArrowUp" ? row.previousElementSibling || row.parentElement.lastElementChild : row.nextElementSibling || row.parentElement.firstElementChild;
// An @ in the message calls the choices. It only stays as a character when somebody writes on. The mark starts on the
// other one, so @ and Enter change over.
const signed = () => { const box = $("text"), at = box.selectionStart; return at === box.selectionEnd && /(?:^|[^\w@＠])[@＠]$/.test(box.value.slice(0,at)); };
function callChoices() {
  if ($("who").hidden || !signed()) return;
  unfold(true);
  called = true;
  mark($("seat-" + everyone.find(who => who !== $("who").dataset.seat)));
}
function mark(row) {
  for (const each of $("who-strip").children) each.classList.toggle("marked",each === row);
  $("text").setAttribute("aria-activedescendant",row.id);
}
function dropSign() {
  const box = $("text"), at = box.selectionStart;
  if (!called || !signed()) return;
  box.setRangeText("",at - 1,at,"end");
  grow();
}
function choiceKey(event) {
  if (!called || event.isComposing || event.keyCode === 229) return false;
  const row = document.querySelector("#who-strip .marked");
  if (["ArrowUp","ArrowDown"].includes(event.key)) mark(beside(row,event.key));
  else if (event.key === "Enter" && !event.shiftKey || event.key === "Tab") row.click();
  else if (event.key === "Escape") { dropSign(); unfold(false); }
  else return false;
  event.preventDefault();
  return true;
}
// Keep the phone keyboard as it is while switching.
$("composer").addEventListener("mousedown",event => {
  if (event.target.closest("#who-strip, #who, #model-card, #model-names, .opt") ||
      document.activeElement === $("text") && event.target.closest("#book-context, .book-view #send")) event.preventDefault();
});

function setFirstRead(on) {
  firstRead = on;
  book.readHere();
  drawComposer();
  grow();
  setAside();
  if (matchMedia("(hover: hover)").matches) $("text").focus({preventScroll:true});
}

// Comments stay behind during a first read, and their capsule shows it.
function setAside() {
  if (book.active()) book.comments.draw();
  follow();
}

function drawFirstRead() {
  firstRead &&= book.active();
  $("first-read").hidden = !firstRead;
  if (!firstRead) return;
  const who = book.firstReader();
  $("first-read").className = who;
  $("first-read").setAttribute("aria-label","First read by " + NAMES[who]);
  $("first-read").firstElementChild.replaceWith(face(who));
  $("first-note").firstElementChild.replaceChildren(...book.section());
}

async function sendFirstRead() {
  const chat = room.id;
  if (room.busy) return;
  $("send-error").textContent = "";
  $("send").disabled = true;
  sending.add(chat);
  try {
    const wish = $("text").value;
    await book.firstRead(wish.trim());
    if (room?.id !== chat) return;
    if ($("text").value === wish) { $("text").value = ""; drafts.delete(chat); }
    book.rest();
    firstRead = false;
    book.readHere();
    drawComposer(); grow();
    stick = true; setAside();
  } catch (error) {
    if (room?.id === chat) $("send-error").textContent = error.message;
  } finally {
    sending.delete(chat);
    if (room?.id === chat) $("send").disabled = false;
  }
}

function drawComposer() {
  drawQuote();
  drawFirstRead();
  const busy = !!room?.busy;
  document.querySelectorAll(".opt").forEach((node) => { node.hidden = busy || node.dataset.for !== currentMode; });
  $("options").hidden = busy || currentMode === "ask";
  $("clear-mode").previousElementSibling.textContent = "/" + currentMode;
  $("book-context").classList.toggle("off",busy || firstRead || currentMode !== "ask" || !!using());
  drawButtons();
}

// The lower row of the message box: who gets the message at the left, the arrow at the right. The arrow is pale while there
// is nothing to send. During a turn it is stop, until something is typed that can still join in.
function drawButtons() {
  const busy = !!room?.busy, words = $("text").value, typed = !!words.trim(), plain = busy || currentMode === "ask";
  const about = plain && !(firstRead && !busy) && book.about(); // Feedback, comments or a change that the message belongs to.
  const direct = ["feedback","comments"].includes(about), ready = typed || direct || firstRead && !busy;
  $("stop").hidden = !busy; // Next to the arrow once there is something to add.
  $("send").hidden = busy && !ready;
  $("send").classList.toggle("idle",!ready);
  $("who").hidden = firstRead || !plain;
  if ($("who").hidden) unfold(false);
  const to = firstRead ? [book.firstReader()] : !plain ? everyone : recipients(), who = to.length > 1 ? BOTH : to[0];
  $("send").dataset.agent = who;
  $("send").title = busy ? direct ? "Send next" : "Interject" : { debate: "Start debate", plan: "Draft plan" }[currentMode] ||
    (firstRead ? "First read by " : about === "comments" && who === BOTH ? "Ask for feedback from " : "Send to ") + crowd(who);
  $("send").setAttribute("aria-label",$("send").title);
  $("text").placeholder = busy && !direct ? "Add a message" : firstRead ? "What to look for (optional)" : currentMode === "debate" ? "What should they debate?" :
    currentMode === "plan" ? "What should the plan cover?" : direct ? (who === BOTH ? "Feedback from both · note optional" : "Note for " + NAMES[who] + " (optional)") :
    about ? book.hint() : book.active() ? (asked === BOTH ? "Discuss with both…" : "Ask or revise with " + NAMES[asked] + "…") :
    (asked === BOTH ? "Message" : "Message " + NAMES[asked]) + (letterOf(asked) ? "" : " · / for commands");
  if (!$("who").hidden) drawWho(who,about && about !== "comments");
  drawNames(to);
}

// Both can discuss, also comments. Feedback to use and a change under review go to the one who writes.
function recipients() {
  const to = asked === BOTH ? everyone : [asked];
  return to.length > 1 && !room?.busy && ["feedback","change"].includes(book.about()) ? [book.writer()] : to;
}

function grow() {
  drawButtons();
  book.fit();
  sizeInput();
}
function sizeInput() {
  const box = $("text");
  if (!box.clientWidth || box.closest(".slim")) return;
  box.style.height = "auto";
  box.style.height = box.scrollHeight + "px";
}

/* Slash commands. */
const commands = {
  plan: ["Draft a plan", "plan"],
  debate: ["Compare views", "debate"],
  revise: ["Revise manuscript", "edit"],
  read: ["First read of a part", "read"],
};
// Earlier names. Someone may still type them.
const retired = {
  run: "Local Run has retired. Use /plan, then copy the plan once it is approved.",
  model: "Tap the name of the model in the message box to change its settings.",
  delegate: "Approved plans open from the icon at the top right.",
};
function hideCommands() {
  $("command-list").hidden = true;
  $("command-list").replaceChildren();
  $("text").removeAttribute("aria-activedescendant");
}

function activateCommand(command) {
  hideCommands();
  showModels(false);
  $("send-error").textContent = "";
  drawButtons();
  if (command === "revise") return book.active() ? book.uncover() : room.has_book ? book.open() : manuscriptForm();
  if (command === "read") {
    if (!book.active()) return $("send-error").textContent = "Open the text with /revise first.";
    currentMode = "ask";
    return setFirstRead(true);
  }
  firstRead = false;
  currentMode = ["plan","debate"].includes(command) ? command : "ask";
  // Whoever is chosen drafts the plan.
  if (command === "plan" && asked !== BOTH) setOption("plan",asked);
  if (book.active()) book.comments.draw();
  drawComposer();
  grow();
  $("text").focus({ preventScroll: true });
}

let picked = 0;

function commandAt() {
  const box = $("text");
  if (box.selectionStart !== box.selectionEnd) return null;
  const slash = box.value.slice(0, box.selectionStart).match(/(?:^|\s)[/／]([a-z]*)$/i);
  if (!slash) return null;
  const word = slash[1].toLowerCase();
  // The text is either still to be opened or there to be read.
  const names = room?.busy ? [] : Object.keys(commands).filter(key => key.startsWith(word) && key !== (book.active() ? "revise" : "read"));
  return names.length ? { names, from: box.selectionStart - word.length - 1, to: box.selectionStart } : null;
}

function drawCommands(index = 0) {
  const at = commandAt();
  if (!at) return hideCommands();
  showModels(false);
  const menu = $("command-list");
  menu.hidden = false;
  picked = (index + at.names.length) % at.names.length;
  menu.replaceChildren(...at.names.map((name, i) => el("li", { role: "option", id: "pick-" + i, "aria-selected": String(i === picked),
    // iOS may blur the textarea and hide the list before a synthetic click arrives.
    ontouchstart: (e) => {
      if (e.touches.length !== 1) return;
      e.preventDefault();
      pick(name, at);
    },
    onpointerdown: (e) => {
      if (e.pointerType === "touch" && "ontouchstart" in window) return;
      e.preventDefault();
      if (e.pointerType !== "mouse" && e.isPrimary) pick(name, at);
    },
    onclick: () => pick(name, at) }, icon(commands[name][1]), el("code", {}, "/" + name), el("small", {}, commands[name][0]))));
  $("text").setAttribute("aria-activedescendant", "pick-" + picked);
  const choice = menu.children[picked];
  if (choice.offsetTop < menu.scrollTop) menu.scrollTop = choice.offsetTop;
  if (choice.offsetTop + choice.offsetHeight > menu.scrollTop + menu.clientHeight)
    menu.scrollTop = choice.offsetTop + choice.offsetHeight - menu.clientHeight;
}

function pick(name, at) {
  const box = $("text");
  if ($("command-list").hidden) return;
  hideCommands();
  box.focus({ preventScroll: true });
  box.setRangeText("", at.from, at.to, "end");
  activateCommand(name);
}

function commandKey(event) {
  if ($("command-list").hidden || event.isComposing || event.keyCode === 229) return false;
  const at = commandAt();
  if (!at) return false;
  if (event.key === "ArrowDown") drawCommands(picked + 1);
  else if (event.key === "ArrowUp") drawCommands(picked - 1);
  else if ((event.key === "Enter" && !event.shiftKey) || event.key === "Tab") pick(at.names[picked], at);
  else if (event.key === "Escape") hideCommands();
  else return false;
  event.preventDefault();
  return true;
}

async function send(event) {
  event.preventDefault();
  if (firstRead && room && !room.busy && !$("send").disabled) return sendFirstRead();
  const box = $("text");
  let text = box.value;
  if (!room || $("send").disabled || !(text.trim() || currentMode === "ask" && ["feedback","comments"].includes(book.about()))) return;
  const gone = text.match(/^\s*[/／](run|model|delegate)(?:\s|$)/i);
  if (gone) {
    $("send-error").textContent = retired[gone[1].toLowerCase()];
    return;
  }
  const command = text.match(/^\s*[/／](plan|debate|revise|read)(?:\s+|$)/i) || text.match(/^\s*[/／]([a-z]*)$/i);
  const key = command && Object.keys(commands).find(name => name.startsWith(command[1].toLowerCase()));
  if (key && key !== command[1].toLowerCase() && commandAt()) {
    box.focus({ preventScroll: true });
    drawCommands();
    return;
  }
  if (key) {
    if (room.busy) {
      $("send-error").textContent = "Wait for this turn to finish before starting another.";
      return;
    }
    text = box.value = text.slice(command[0].length);
    activateCommand(key);
    if (!text.trim() || !["plan", "debate"].includes(key)) return;
  }
  const id = room.id;
  const mode = room.busy ? "ask" : currentMode, kept = quotes.get(id), use = mode === "ask" && using();
  // Feedback that has to wait stays where it is.
  const goes = kept && (use || !kept.use), done = () => { if (goes) quotes.delete(id); };
  const message = { text, mode, quote:kept && !kept.use ? kept.id : undefined, feedback:use || undefined, rounds:Number(option("debate")), targets:mode === "debate" ? everyone :
    mode === "plan" ? [option("plan")] : recipients() };
  $("send-error").textContent = "";
  $("send").disabled = true;
  sending.add(id);
  try {
    if (book.active()) await book.send(message);
    else await api("/api/threads/" + id + "/send", message);
    if (quotes.get(id) !== kept) return;
    if (room?.id !== id) {
      if (drafts.get(id) === text) { drafts.delete(id); done(); }
      return;
    }
    if (box.value !== text) return;
    done();
    drafts.delete(id);
    box.value = "";
    book.rest();
    hideCommands();
    grow();
    stick = true;
    follow();
    currentMode = "ask";
    drawComposer();
    if (book.active()) book.comments.draw();
  } catch (error) {
    if (room?.id === id) $("send-error").textContent = error.message;
  } finally {
    sending.delete(id);
    if (room?.id === id) $("send").disabled = false;
  }
}

/* ---------- Login and startup ---------- */

function showLogin() {
  if (events) events.close();
  $("chat-search").close();
  $("recent-hint").hidden = true;
  $("app").hidden = true;
  $("login").hidden = false;
  $("code").focus();
}

async function login(code) {
  const button = $("login-form").querySelector("button");
  button.disabled = true;
  button.textContent = "Signing in…";
  try {
    await api("/api/login", { code }, 10);
    await start();
    $("code").value = "";
  } finally {
    button.disabled = false;
    button.textContent = "Enter";
  }
}

async function start() {
  await refresh();
  $("login").hidden = true;
  $("app").hidden = false;
  const wanted = location.hash.slice(1);
  if (overview.threads.some((t) => t.id === wanted)) openThread(wanted, false, "reload");
  refreshVisibleLimits();
}

let pendingPhoto, profileSession = 0;
const photoFile = $("photo-file"), profileSave = $("profile-form").querySelector(".primary");
function previewProfile() {
  const src = pendingPhoto === undefined ? userIcon : pendingPhoto;
  $("initial").replaceChildren(userMark($("nickname").value, src));
  $("photo-choose").textContent = src ? "Change photo" : "Choose photo";
  $("photo-remove").hidden = !src;
}
$("profile").addEventListener("click", () => {
  ++profileSession;
  pendingPhoto = undefined;
  photoFile.value = "";
  $("nickname").value = NAMES.user;
  previewProfile();
  $("profile-error").textContent = "";
  showPanel($("profile-dialog"));
});
$("nickname").addEventListener("input", () => {
  if (!$("initial").querySelector("img")) previewProfile();
});
$("photo-choose").addEventListener("click", () => photoFile.click());
$("photo-remove").addEventListener("click", () => {
  pendingPhoto = "";
  $("profile-error").textContent = "";
  previewProfile();
});
photoFile.addEventListener("change", async () => {
  const file = photoFile.files[0];
  if (!file) return;
  const session = profileSession;
  photoFile.value = "";
  profileSave.disabled = $("photo-choose").disabled = $("photo-remove").disabled = true;
  $("profile-error").textContent = "";
  let photo;
  try {
    if (file.size > 12 * 1024 * 1024 || !["image/jpeg","image/png","image/webp"].includes(file.type))
      throw new Error();
    photo = await createImageBitmap(file);
    if (!$("profile-dialog").open || session !== profileSession) return;
    // Send only a thumbnail, without the original image or its metadata.
    const canvas = el("canvas", {width:160, height:160});
    const size = Math.min(photo.width, photo.height);
    canvas.getContext("2d").drawImage(photo, (photo.width-size)/2, (photo.height-size)/2, size, size, 0, 0, 160, 160);
    pendingPhoto = canvas.toDataURL("image/png");
    previewProfile();
  } catch {
    if (session === profileSession) $("profile-error").textContent = "Choose a JPG, PNG or WebP image up to 12 MB.";
  } finally {
    photo?.close();
    profileSave.disabled = $("photo-choose").disabled = $("photo-remove").disabled = false;
  }
});
$("profile-cancel").addEventListener("click", () => $("profile-dialog").close());
$("profile-form").addEventListener("submit", async event => {
  event.preventDefault();
  if (profileSave.disabled) return;
  profileSave.disabled = true;
  try {
    const nickname = $("nickname").value;
    if (nickname !== NAMES.user || pendingPhoto !== undefined) {
      const avatar = pendingPhoto?.split(",").pop();
      const saved = await api("/api/profile", { nickname, avatar }, 10);
      overview = {...overview, ...saved};
      drawProfile();
    }
    $("profile-dialog").close();
  } catch (error) { $("profile-error").textContent = error.message; }
  finally { profileSave.disabled = false; }
});

$("login-art").replaceWith(art());
$("login-form").addEventListener("submit", (event) => {
  event.preventDefault();
  $("login-error").textContent = "";
  login($("code").value).catch((error) => { $("login-error").textContent = error.message; });
});
$("add-project").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!await connect($("project-path").value, $("project-error"))) return;
  $("project-path").value = "";
  $("add-project").classList.remove("open");
});
// On a computer the field for a new project opens from its line and closes again when it is left empty.
$("project-new").onclick = () => { $("add-project").classList.add("open"); $("project-path").focus(); };
$("add-project").addEventListener("keydown", event => {
  if (event.key !== "Escape") return;
  $("project-path").value = $("project-error").textContent = "";
  $("add-project").classList.remove("open");
  $("project-new").focus();
});
$("add-project").addEventListener("focusout", event => {
  if ($("add-project").contains(event.relatedTarget) || $("project-path").value.trim()) return;
  $("project-error").textContent = "";
  $("add-project").classList.remove("open");
});
$("composer").addEventListener("submit", send);
$("composer").addEventListener("change", drawComposer);
$("title").onclick = event => { event.stopPropagation(); shutMenu?.(); chatMenu(room && $("chat-menu").hidden); };
$("chat-rename").onclick = editTitle;
dropdown($("book-more"), $("book-view"));
$("book-view").addEventListener("click", () => $("book-more").focus({ preventScroll: true }), true); // The choice itself is gone when its page closes.
$("chat-save").onclick = saveChat;
$("chat-archive").onclick = () => { chatMenu(false); archive(room, !room.archived); };
$("chat-leave").onclick = () => { chatMenu(false); book.close(); };
$("clear-mode").onclick = () => activateCommand("chat");
$("first-drop").onclick = () => setFirstRead(false);
$("first-note").onclick = () => book.readWhat();
$("composer").addEventListener("keydown", event => {
  if (!firstRead || event.defaultPrevented || event.key !== "Escape" && (event.key !== "Backspace" || $("text").value)) return;
  event.preventDefault();
  setFirstRead(false);
});
// Safari on phones shows the pressed state only on pages that listen for touches.
document.addEventListener("touchstart", () => {}, {passive:true});
$("model-done").onclick = () => { showModels(false); $("text").focus({preventScroll:true}); };
$("text").addEventListener("input", () => {
  unfold(false); showCard(null);
  grow(); drawCommands(); callChoices();
});
$("text").addEventListener("click", () => drawCommands());
$("text").addEventListener("blur", hideCommands);
$("text").addEventListener("keydown", (event) => {
  if (commandKey(event) || choiceKey(event)) return;
  if (event.key === "Escape" && !event.isComposing && (currentMode !== "ask" || attachedQuote())) { // The manuscript stays open.
    event.preventDefault(); // Done with this. The next one folds the card with the latest messages.
    if (currentMode !== "ask") activateCommand("chat");
    else setQuote(null);
  }
  // Let the IME handle Enter during composition.
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing && event.keyCode !== 229) send(event);
});
$("stop").addEventListener("click", () => room && api("/api/threads/" + room.id + "/stop", {}).catch((error) => toast(error.message)));
function resumeRecents() {
  if (recentsDeferred) requestAnimationFrame(drawRecents);
}
$("recents").addEventListener("pointerleave", resumeRecents);
$("recents").addEventListener("focusout", resumeRecents);
$("recents").addEventListener("scroll", () => $("recent-hint").hidden = true);
$("recents").addEventListener("click", () => $("recent-hint").hidden = true);
$("find-chat").onclick = () => {
  $("chat-query").value = "";
  searchChats();
  showPanel($("chat-search"));
};
$("chat-query").oninput = searchChats;
$("chat-query").onkeydown = event => {
  if (event.key === "Enter" && !event.isComposing && event.keyCode !== 229)
    $("chat-results").querySelector(".chat")?.click();
};
$("search-close").onclick = () => $("chat-search").close();
$("menu").addEventListener("click", (event) => {
  event.stopPropagation();
  const open = $("menu").getAttribute("aria-expanded") !== "true";
  if (!narrow.matches) localFlag("folded", !open);
  showSide(open);
});
narrow.addEventListener("change", resetSide);
resetSide();
document.addEventListener("click", (event) => { if (!$("side").contains(event.target)) closeDrawer();
  if (event.target.isConnected && !event.target.closest('#model-panel,[aria-controls="model-panel"]')) showModels(false); chatMenu(false); shutMenu?.(); });
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") { chatMenu(false); shutMenu?.(); $("recent-hint").hidden = true; closeDrawer(); showModels(false); }
});
$("scroll").addEventListener("scroll", () => {
  const box = $("scroll");
  stick = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  if (room && undrawn.length && box.clientHeight && box.scrollTop < 1.5*box.clientHeight && !chatRoom.matches(".text-only:not(.peek)")) drawEarlier();
});
// A late font swap can change line wrapping. Leave readers of older messages in place.
document.fonts?.addEventListener("loadingdone", () => {
  if (room && stick) { foldLong(); follow(); }
});
let width = innerWidth;
addEventListener("resize", () => {
  if (innerWidth === width) return;  // A mobile keyboard only changes the height.
  width = innerWidth;
  if (room) { foldLong(); follow(); }
});
setInterval(() => {
  if (!room || document.hidden) return;
  refreshChatDay();
  if (Object.keys(room.live).length) scheduleLive();
}, 1000);

(async () => {
  const code = new URLSearchParams(location.hash.slice(1)).get("code");
  try {
    if (code) {
      history.replaceState(null, "", location.pathname);
      await login(code);
    } else {
      await start();
    }
  } catch (error) {
    showLogin();
    if (code || error.status !== 401) $("login-error").textContent = error.message;
  }
})();
