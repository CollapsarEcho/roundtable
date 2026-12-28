"use strict";

const $ = (id) => document.getElementById(id);
const NAMES = { __partner__: "__Partner__", gpt: "GPT", user: "Me" };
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
  placeFloats();
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { $("toast").hidden = true; }, 5000);
}

// With text and chat side by side, dialogs and notices open on the side the author is using.
let usingText = false;
for (const type of ["pointerdown","click","keydown"]) document.addEventListener(type, (event) => {
  const at = event.target instanceof Element ? event.target : null;
  if (!at || at === document.body || at.closest("dialog,#toast")) return;
  usingText = !!at.closest("#book,#book-tools,#book-selection,#book-actions");
}, true);

function placeFloats() {
  const room = document.querySelector(".room"), box = $("journal"), note = $("toast");
  const apart = room.classList.contains("apart"), placed = apart || !narrow.matches;
  for (const node of [box,note]) node.classList.toggle("placed",placed);
  box.classList.toggle("one-side",apart);
  if (!placed) return;
  let {left,top,right,bottom} = room.getBoundingClientRect(), foot = 26;
  if (apart) {
    const bar = usingText ? $("book-tools") : room.querySelector(".top"), body = $(usingText ? "book" : "scroll");
    ({left,right} = body.getBoundingClientRect());
    top = bar.getBoundingClientRect().top;
    bottom = (usingText ? body : $("composer")).getBoundingClientRect().bottom;
    foot = usingText ? Math.max(26,$("book-actions").offsetHeight + 26) : $("composer").offsetHeight + 8;
  } else if (currentMode === "book") foot = Math.max(76,$("book-actions").offsetHeight + 26);
  const set = (node, name, value) => node.style.setProperty(name,Math.round(value) + "px");
  for (const [name,value] of [["--side-left",left],["--side-top",top],["--side-width",right-left],["--side-height",bottom-top]]) set(box,name,value);
  set(note,"--at",(left+right)/2);
  set(note,"--foot",innerHeight-bottom+foot);
  set(note,"--room",Math.min(520,right-left-32));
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
  const manuscript = currentMode === "book" || currentMode === "revise";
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
  document.querySelectorAll(".msg.me .meta b").forEach(node => node.textContent = NAMES.user);
  document.querySelectorAll(".msg.me .face").forEach(node => node.replaceChildren(userMark(name)));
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

function chatRow(t, detail) {
  return el("li", {}, decisionDot(t),
    el("button", { type: "button", class: t.busy ? "busy" : "", title: t.title, "aria-current": String(room?.id === t.id),
      onclick: () => selectChat(t.id) },
      el("span", { class: "line" }, el("b", {}, t.title), el("time", {}, when(t.updated))),
      detail ? el("span", { class: "line" }, el("small", {}, detail)) : null));
}

const projectName = t => t.project.split("/").pop() || t.project;
function recentButton(t, label) {
  const project = projectName(t);
  let color = 0;
  for (const ch of project) color = (31 * color + ch.codePointAt(0)) >>> 0;
  const button = el("button", { type: "button", class: "shortcut", "data-chat": t.id,
    "aria-label": t.title + ", " + project, "aria-current": String(room?.id === t.id),
    onclick: () => selectChat(t.id) }, el("span", { class: label.length > 3 ? "compact" : "" }, label));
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
  const threads = overview.threads.slice(0, 6);
  const labels = recentLabels(threads);
  list.replaceChildren(...threads.map(t => recentButton(t, labels.get(t.id))));
}

function searchChats() {
  const query = $("chat-query").value.trim().toLowerCase();
  const matches = overview.threads.filter(t => (t.title + " " + projectName(t)).toLowerCase().includes(query));
  $("chat-results").replaceChildren(...matches.map(t => chatRow(t, projectName(t))));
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
    return el("button", { type:"button", class:"todo " + item.kind, title:text,
      onclick:() => selectChat(item.chat, changes ? "changes" : item.message) },
      el("b", {}, text), el("small", {}, { question:"Question", plan:"Plan", changes:"Manuscript" }[item.kind] + " · " + place));
  }), shown.length < items.length ? el("button", { type:"button", class:"link",
    onclick:() => { allWaiting = true; drawWaiting(); } }, "Show " + (items.length - shown.length) + " more") : "");
}

function drawSide() {
  drawProfile();
  drawWaiting();
  drawRecents();
  $("projects").replaceChildren(...overview.projects.map((project) => {
    const threads = overview.threads.filter((t) => t.project === project.path);
    return el("div", {},
      el("div", { class: "project-head" },
        el("strong", { title: project.path }, project.name),
        threads.length ? null : el("button", { class: "link", type: "button", title: "Removes it from this list only. No files are touched", onclick: () => removeProject(project.path) }, "Remove"),
        el("button", { class: "add", type: "button", title: "New chat", "aria-label": "New chat in " + project.name,
          disabled: !project.exists, onclick: () => newThread(project.path) }, icon("add"))),
      project.exists ? null : el("p", { class: "problem" }, "Folder missing: " + project.path),
      el("ul", { class: "threads" }, ...threads.map(t => {
        const preview = t.speaker ? speakerName(t.speaker) + ": " + t.preview : t.preview;
        return chatRow(t, t.busy ? "Typing…" : preview);
      })));
  }));
  drawAgents();
}

// Keep the icon buttons mounted while the sidebar updates, including during a tap.
const agentRows = ["__partner__", "gpt"].map(key => {
  const label = "Refresh " + NAMES[key] + " status";
  const button = el("button", { type: "button", title: label, "aria-label": label }, face(key));
  const info = el("div");
  const row = el("div", { class: "agent " + key }, button, info);
  $("agents").append(row);
  const item = { key, row, button, info };
  button.onclick = () => checkAgent(item, true);
  return item;
});

function drawAgents() {
  for (const { key, row, button, info } of agentRows) {
    const state = overview.agents[key] || { online: false, note: "Checking…" };
    row.classList.toggle("on", state.online);
    info.replaceChildren(el("strong", { title: state.online ? "Online" : "Offline" }, NAMES[key] + (state.online ? "" : " offline")),
      el("p", {}, button.ariaBusy === "true" ? "Checking…" : state.note));
    if (state.warn) info.append(el("p", {}, state.warn));
  }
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
  drawSide();
  drawEmpty();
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
    if (force) toast(NAMES[key] + " · " + error.message);
  } finally {
    if (item.request === request) {
      item.request = null;
      button.ariaDisabled = button.ariaBusy = "false";
      drawAgents();
    }
  }
}

function refreshVisibleLimits() {
  if ($("menu").getAttribute("aria-expanded") === "true")
    for (const item of agentRows) checkAgent(item);
}
setInterval(refreshVisibleLimits, 300000);
function refreshSide() {
  if (!document.hidden && !$("app").hidden && (!narrow.matches || $("menu").getAttribute("aria-expanded") === "true"))
    refresh().catch(() => {});
}
setInterval(refreshSide, 30000);
document.addEventListener("visibilitychange", () => { refreshVisibleLimits(); refreshSide(); });

async function newThread(project) {
  try {
    const { id } = await api("/api/threads", { project });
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

function showSide(open) {
  $("recent-hint").hidden = true;
  document.querySelector(".room").inert = narrow.matches && open;
  if (!open && $("side-content").contains(document.activeElement)) $("menu").focus({ preventScroll: true });
  $("app").classList.toggle("side-closed", !open);
  $("menu").setAttribute("aria-expanded", String(open));
  if (open) { refreshSide(); refreshVisibleLimits(); }
  else drawRecents();
}

function closeDrawer() {
  if (narrow.matches && !$("app").classList.contains("side-closed")) showSide(false);
}

function resetSide() {
  if (narrow.matches && $("chat-search").open) $("chat-search").close();
  // Move the button only across breakpoints to preserve its activity indicator.
  if (narrow.matches) document.querySelector(".top").prepend($("menu"));
  else document.querySelector(".side-head").append($("menu"));
  if (currentMode === "book") book.arrange();
  showSide(!narrow.matches && !localFlag("folded"));
}

/* ---------- Chat ---------- */

// Open the first pending decision, one specific message, or the first manuscript change.
function land(target) {
  if (target === "changes") return book.review();
  if (currentMode === "book") book.close();
  if ($("paper").classList.contains("reading")) setReading(false);
  const card = target === true ? $("log").querySelector(".decision:not(.optional)") : $("message-" + target);
  if (!card) return;
  stick = false;
  card.scrollIntoView({ block: "center" });
}

function openThread(id, pending = false) {
  closeDrawer();
  if (pending && room?.id === id) return land(pending);
  if (events) events.close();
  book.close(true);
  notation.configure();
  if (room) {
    if ($("text").value) drafts.set(room.id, $("text").value);
    else drafts.delete(room.id);
  }
  room = null;
  activeProposal = paperSpan = openingPassage = null;
  $("paper").classList.remove("reading");
  $("paper-expand").setAttribute("aria-pressed","false");
  $("paper-expand").setAttribute("aria-label","Expand passage");
  $("paper").hidden = true;
  $("log").replaceChildren();
  $("composer").hidden = $("plans").hidden = $("empty").hidden = true;
  $("send").disabled = true;
  $("send-error").textContent = $("text").value = "";
  $("title").textContent = "Loading…";
  history.replaceState(null, "", "#" + id);
  if (journal.open) journal.close();
  const stream = events = new EventSource("/api/threads/" + id + "/events");
  stream.onmessage = ({ data }) => {
    if (events !== stream) return;
    const event = JSON.parse(data);
    if (event.type === "snapshot" ? event.room.id !== id : room?.id !== id) return;
    receive(event, pending);
    if (pending && event.type === "snapshot") {
      const target = pending;
      pending = false;
      land(target);
    }
  };
  stream.onerror = () => {
    if (events !== stream) return;
    if (!room) $("title").textContent = "Reconnecting…";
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

function receive(event, landing = false) {
  if (event.type === "snapshot") {
    const fresh = !room || room.id !== event.room.id;
    const previousPage = selectedPlan;
    const previousBase = passageBase()?.id;
    room = event.room;
    if (currentMode !== "book" && journal.open && fallback.hidden && !pages.querySelector("textarea")) {
      if (previousPage && room.plans[previousPage]) viewPlan(room.plans[previousPage]);
      else plansMenu();
    }
    if (fresh) {
      stick = true;
      currentMode = passageBase() && localFlag("revise-" + room.id) ? "revise" : "ask";
      $("paper-role").selectedIndex = 0;
      $("sheet").hidden = false;
      hidePicker();
      showModels(false);
    }
    if (openingPassage && openingPassage === passageBase()?.id) {
      openingPassage = null;
      openPassage();
    } else if (currentMode === "book") {
      book.sync();
    } else if (currentMode === "revise") {
      // Reconnecting on the same draft must not drop a selection or a preview.
      if (fresh || previousBase !== passageBase()?.id) {
        if (!fresh) quotes.delete(room.id);
        drawPassage();
        if (fresh && room.has_book) {
          // A restored excerpt skipped the chapter picker that normally loads these.
          const stream = events;
          paperApi("chapter").then(data => {
            if (stream !== events || currentMode !== "revise") return;
            notation.configure(data);
            if (!paperSpan && getSelection().isCollapsed)
              drawPassage(activeProposal,!$("paper-text").classList.contains("selectable"));
          }).catch(() => {}); // The saved text stays readable without project access.
        }
      }
      $("paper").querySelectorAll("[data-idle]").forEach(b => b.disabled = !!room.busy);
    }
    drawRoom();
    drawSide();
    if (!fresh) refresh().catch(() => {});
    if (fresh) {
      $("text").value = drafts.get(room.id) || "";
      $("send").disabled = sending.has(room.id);
      grow();
      if (landing) return;
      if (room.has_book && localFlag("book-" + room.id)) book.open();
      else $("text").focus();
    }
  } else if (event.type === "comments") {
    room.comments = event.comments;
    if (currentMode === "book") book.comments.draw();
  } else if (event.type === "draft") {
    room.draft_version = event.version;
    if (currentMode === "book") book.sync();
    refreshSide();
  } else if (event.type === "message") {
    if (room.messages.some(m => m.id === event.message.id)) return;
    room.messages.push(event.message);
    if (event.message.kind === "passage") {
      if (event.message.id === openingPassage) {
        openingPassage = null;
        openPassage();
      } else if (currentMode === "revise") {
        quotes.delete(room.id);
        drawPassage();
        drawComposer();
      }
      refresh().catch(() => {});
    } else if (currentMode === "revise" && event.message.suggestion) {
      $("sheet").hidden = false;
      drawPassage(event.message);
    }
    if (event.message.closed_for) refresh().catch(() => {});
    if (event.message.report_for || event.message.plan) {
      refresh().catch(() => {});
      if (currentMode !== "book" && journal.open && !pages.querySelector("textarea")) {
        if (!selectedPlan) plansMenu();
        else if (selectedPlan === event.message.report_for) viewPlan(room.plans[selectedPlan]);
      }
    }
    appendMessage(event.message);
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
    if (journal.open && selectedPlan === plan.previous && !pages.querySelector("textarea")) viewPlan(room.plans[plan.previous]);
  } else if (event.type === "deferred") {
    room.deferred = event.deferred;
    const active = $("message-" + event.id)?.contains(document.activeElement);
    refreshDecision(event.id);
    if (active) {
      const card = $("message-" + event.id);
      (card.querySelector("input:checked") || card.querySelector(".resume, input"))?.focus({preventScroll:true});
    }
    refresh().catch(() => {});
  } else if (event.type === "choices") {
    room.choices = event.choices;
    drawModels();
  } else if (event.type === "title") {
    room.title = event.title;
    $("title").textContent = room.title;
    document.title = room.title + " · Roundtable";
    refresh().catch(() => {});
  } else if (event.type === "busy") {
    const flipped = !room.busy !== !event.busy;
    room.busy = event.busy;
    room.writing = event.writing;
    syncCards(event);
    drawComposer();
    if (flipped) {
      document.querySelectorAll("[data-idle]").forEach(b => b.disabled = !!room.busy);
      refresh().catch(() => {});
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
  $("chat-leave").hidden = currentMode !== "book";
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
  if (currentMode !== "book") book.arrange();
  $("composer").hidden = false;
  drawLog();
  drawComposer();
  drawModels();
}

function drawEmpty() {
  const box = $("empty");
  box.hidden = currentMode === "book" || !!room?.messages.some(m => !m.book);
  if (box.hidden) return;
  if (room) {
    box.replaceChildren(art(), el("h3", {}, "Start the conversation"),
      el("p", {}, "Type / for commands or @ to mention someone."));
  } else if (overview.projects.length) {
    const project = overview.projects.find((p) => p.exists);
    box.replaceChildren(art(), el("h3", {}, "Choose a chat, or start a new one"),
      project ? el("button", { class: "primary", type: "button", onclick: () => newThread(project.path) }, "New chat in " + project.name) : null);
  } else {
    box.replaceChildren(art(), el("h3", {}, "Add a project folder first"), el("p", {}, "Enter a WSL path in the sidebar, such as ~/projects/demo."));
  }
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
function more(...items) {
  const shut = () => {
    list.hidden = true;
    button.setAttribute("aria-expanded","false");
    shutMenu = null;
  };
  const list = el("div", { class: "popup", role: "menu", "aria-label": "More", hidden: true }, ...items);
  const button = el("button", { type: "button", class: "more-button", title: "More", "aria-label": "More",
    "aria-haspopup": "menu", "aria-expanded": "false", onclick: event => {
      event.stopPropagation();
      if (!list.hidden) return shut();
      shutMenu?.();
      list.hidden = false;
      button.setAttribute("aria-expanded","true");
      shutMenu = shut;
      // Open upwards unless the top of the chat is too close.
      const above = button.getBoundingClientRect().top - $("scroll").getBoundingClientRect().top;
      list.classList.toggle("below",above < list.offsetHeight + 12);
    } }, icon("more",false));
  for (const item of items) item.setAttribute("role","menuitem");
  return el("div", { class: "more" }, button, list);
}

function closeAction(m) {
  const start = action("Close", () => {
    confirm.disabled = !!room.busy;
    start.replaceWith(confirm, cancel);
    cancel.focus({preventScroll:true});
  }, "quiet", true);
  const confirm = action("Close item", e => act(e, "close", { message:m.id }), "quiet", true);
  const cancel = action("Cancel", () => {
    confirm.replaceWith(start);
    cancel.remove();
    start.disabled = !!room.busy;
    start.focus({preventScroll:true});
  }, "quiet");
  return start;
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
function reviewBar(by, chat, middle, discard, accept) {
  const logo = by && el("button", { type: "button", class: "review-author", title: "Written by " + NAMES[by] + ". Open the chat",
    "aria-label": "Chat with " + NAMES[by], onclick: chat }, face(by));
  return [el("div", { class: "review-nav" }, logo, ...middle), el("div", { class: "review-main" }, discard, accept)];
}

const cardIcon = kind => el("span", { class: "card-icon" }, icon(kind));

function resultCard(m, kind, label, ...content) {
  const report = kind === "report";
  return el("section", { class: "card " + kind + "-card" + (report ? "" : " decision"), "aria-label": label },
    el("header", {}, cardIcon(kind), el("div", { class: "meta" }, el("strong", {}, label),
      report ? null : speakerTag(m)), stamp(m.ts)), ...content);
}

function record(kind, label, title, ts, ...details) {
  return el("details", { class: "record " + kind + "-card" },
    el("summary", {}, cardIcon(kind),
      el("span", { class: "record-info" }, el("small", {}, label), el("strong", { title }, title)), stamp(ts),
      el("span", { class: "chevron", "aria-hidden": "true" })),
    el("div", { class: "record-body" }, ...details));
}

function planCard(id) {
  const plan = room.plans[id];
  const ts = plan.ts || room.messages.find(m => m.plan === id)?.ts;
  const old = superseded(id);
  return el("section", { class:"plan", id:"plan-"+id },
    record(old ? "history" : "approved", (old ? "Superseded" : "Approved") + " · " + version(plan), plan.title, ts,
      decisions(action("View plan",()=>viewPlan(plan),"primary"),
        ...(old ? [action("Add report",()=>editEntry(plan,false)), more()] :
          [action("Update plan",()=>editEntry(plan,true),"",true), more(action("Add report",()=>editEntry(plan,false)))])),
      ...(plan.tasks || []).map(t => t.report ? rec("Earlier report · " + t.provider,t.report) : null)));
}

function replyField(m, state, placeholder) {
  return el("textarea", { class: "feedback", rows: 2, maxLength: 1000, placeholder, "aria-label": placeholder,
    value: state.comment || "", oninput: e => { state.comment = e.target.value; editing.set(m.id, state); } });
}

function summaryBody(m) {
  const body = markdown(m.text);
  const headings = [...body.querySelectorAll(":scope > h3")];
  // Give each topic its own preview. Older free-form summaries keep their original layout.
  if (headings.length !== 4 || headings[0] !== body.firstElementChild) return body;
  body.classList.add("summary-rows");
  if (headings.some(h => h.textContent.length > 5)) body.classList.add("stacked");
  let section;
  for (const block of [...body.children]) {
    if (block.matches("h3")) {
      section = el("div", { class: "section-copy" });
      body.append(el("div", { class: "summary-section" }, block, section));
    } else section.append(block);
  }
  return body;
}

function summaryCard(m) {
  const stale = room.summary_card?.message === m.id && room.summary_card.stale;
  const card = resultCard(m, "summary", "Debate summary",
    el("div", { class: "bubble", "data-id": m.id }, summaryBody(m)),
    actions(stale ? action("Update summary", e => act(e,"update-summary",{message:m.id}),"",true)
      : action("Draft plan", e => act(e,"respond",{message:m.id}),"",true), closeAction(m)), turnInfo(m));
  card.classList.add("optional");
  return card;
}

function reportCard(m) {
  const plan = room.plans[m.report_for];
  const label = m.imported ? "Project report" : "Report";
  return resultCard(m, "report", plan ? label + " · " + version(plan) : label,
    plan && el("strong", {}, plan.title),
    el("div", { class: "bubble", "data-id": m.id }, markdown(m.text)),
    plan && actions(action("View plan",()=>viewPlan(plan),"link"),
      superseded(plan.id) ? el("span",{class:"hint"},"Earlier version") :
      action("Update plan",()=>editEntry(plan,true,m),"link",true)));
}

function planChoice(m) {
  const body = markdown(m.text);
  const heading = body.querySelector(":scope > h3:first-child, :scope > h4:first-child");
  const title = heading?.textContent || room.title;
  if (latestPlan !== m.id) {
    return record("plan", "Earlier draft", title, m.ts, speakerTag(m), body,
      ...room.messages.filter(r => r.review_of === m.id).map(reviewNote), turnInfo(m));
  }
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
    if (state.open) view.closest(".decision").scrollIntoView({ block: "nearest" });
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
    : disputed ? "Open concerns" : "Reviewed";
  const feedback = review && reviewNote(review);
  if (feedback && (disputed || incomplete)) feedback.open = true;
  const basedOn = room.plans[m.base_plan];
  return resultCard(m, "plan", "Plan",
    // The title and the excerpt open the plan as well.
    el("div", { class: "card-title", onclick: peek }, heading?.nextElementSibling ? heading : el("strong", {}, title),
      el("span", { class: disputed || outdated || (incomplete && !room.busy) ? "status attention" : "status" }, label)),
    preview,
    basedOn ? el("p",{class:"hint"},"Updates " + planLabel(basedOn)) : null,
    outdated ? el("p",{class:"hint"},"Revise from the discussion or give specific feedback.") : null,
    feedback, buttons, edit, content, turnInfo(m));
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
  const body = deferred ? actions(action("Resume",toggle,"link resume"),closeAction(m)) :
    el("div", { class: "edit question" }, m.text ? el("div", {class:"bubble", "data-id":m.id}, markdown(m.text)) : null, choices, own,
      actions(action("Later",toggle,"quiet"), closeAction(m)));
  const card = resultCard(m, "feedback", deferred ? "Feedback · Deferred" : "Feedback",
    el("strong", {}, q.question), body, turnInfo(m));
  if (deferred) card.classList.add("optional");
  return card;
}

function decisionMessage(m) {
  const reply = replies.get(m.id);
  if (reply?.closed_for || (m.stage === "summary" && !reply && latestSummary !== m.id)) {
    const summary = m.stage === "summary";
    const title = m.question?.question || (summary && m.text.split("\n").find(line => line.trim() && !line.startsWith("#")))
      || m.text.replace(/^#+\s*/,"").split("\n")[0] || room.title;
    const label = m.question ? "Feedback closed" : !summary ? "Draft withdrawn" :
      reply ? "Summary closed" : "Earlier summary";
    return record(m.question ? "feedback" : summary ? "summary" : "plan", label, title, m.ts,
      speakerTag(m), summary ? summaryBody(m) : markdown(m.text),
      m.question ? el("p", {class:"hint"}, m.question.options.join(" · ")) : null,
      ...room.messages.filter(r=>r.review_of===m.id).map(reviewNote), turnInfo(m));
  }
  if (reply) {
    const chosen = m.question?.options[reply.selection];
    if (reply.summary_of && isProposal(reply)) {
      const title = reply.text.match(/^#{1,3}\s+(.+)$/m)?.[1] || room.title;
      return record("summary", "Debate summary · Plan drafted", title, m.ts, speakerTag(m), summaryBody(m), turnInfo(m));
    }
    return record(m.question ? "feedback" : "plan", chosen ? "Selected" : m.question ? "Answered" : "Revision requested",
      chosen || m.question?.question || room.title, reply.ts,
      speakerTag(m),
      m.text ? markdown(m.text) : null, m.question ? el("strong", {}, m.question.question) : null,
      ...room.messages.filter(r=>r.review_of===m.id).map(reviewNote),
      reply.stage ? null : el("p", { class: "answer" }, reply.text), turnInfo(m));
  }
  if (m.question) return questionCard(m);
  if (approved.has(m.id)) return el("div", {}, planCard(approved.get(m.id)));
  if (m.stage === "summary") return summaryCard(m);
  return planChoice(m);
}

/* Approved versions only. No thread discovery, delivery, or state inference. */
const journal = $("journal"), pages = $("journal-body"), tools = $("journal-tools"), controls = $("journal-actions");
const notice = $("journal-status"), fallback = $("copy-manually");
let page = 0, selectedPlan = null;
const version = plan => "v" + (plan.version || 1);
const superseded = id => Object.values(room.plans).some(p => p.previous === id);
const planLabel = p => p.title + " · " + version(p);
const reportsFor = p => room.messages.filter(m => m.report_for === p.id);
const rec = (caption, text) => el("details", { class:"reference" }, el("summary", {}, caption), markdown(text));
const reviewNote = m => rec("Review · " + speakerName(m), m.text || "Review stopped.");
const projectReports = new Map();

function showPage(title, id = null) {
  page++;
  selectedPlan = id;
  $("journal-title").textContent = title;
  $("journal-back").hidden = !id;
  $("journal-back").onclick = () => plansMenu();
  notice.textContent = "";
  fallback.hidden = true;
  fallback.value = "";
  for (const area of [pages, tools, controls]) area.replaceChildren();
  pages.scrollTop = journal.querySelector("footer").scrollTop = 0;
  placeFloats();
  if (!journal.open) journal.showModal();
  $("journal-title").focus({preventScroll:true});
  return page;
}

function selectForCopy(text) {
  notice.textContent = "Text selected. Copy it manually.";
  fallback.value = text;
  fallback.hidden = false;
  fallback.focus(); fallback.select(); fallback.setSelectionRange(0, text.length);
}

async function copyText(text, label) {
  const request = page;
  fallback.hidden = true;
  try {
    await navigator.clipboard.writeText(text);
    if (page === request) notice.textContent = label + " copied.";
  } catch {
    if (page === request) selectForCopy(text);
  }
}

const currentPlans = () => Object.values(room.plans).filter(p => !superseded(p.id)).reverse();

// The button only takes up room once there is an approved plan to open.
function drawPlans() {
  const n = currentPlans().length, button = $("plans"), label = n === 1 ? "Approved plan" : n + " approved plans";
  button.hidden = !n;
  button.title = label;
  button.setAttribute("aria-label",label);
  $("plan-count").hidden = n < 2;
  $("plan-count").textContent = n;
}

async function saveChat() {
  try { toast("Saved to " + (await api("/api/threads/" + room.id + "/export", {})).path); }
  catch (error) { toast(error.message); }
}

function plansMenu(shortcut = false) {
  const active = currentPlans();
  if (shortcut && active.length === 1) return viewPlan(active[0]);
  showPage("Plans");
  if (!active.length) pages.append(el("p",{class:"hint"}, "Use /plan to draft a proposal, then approve it here in the chat."));
  for (const p of active) {
    const ts = p.ts || room.messages.find(m => m.plan === p.id)?.ts;
    const reports = reportsFor(p);
    const line = [ts && clock(ts), version(p), reports.length && count(reports.length,"report")].filter(Boolean).join(" · ");
    const item = action(p.title, () => viewPlan(p), "plan-item");
    item.append(el("small",{},line));
    pages.append(item);
  }
}

async function viewPlan(plan) {
  const request = showPage(version(plan),plan.id);
  const old = superseded(plan.id);
  const prior = room.plans[plan.previous];
  const next = Object.values(room.plans).find(p => p.previous === plan.id);
  const origin = room.messages.find(m => m.id === plan.message);
  const caption = [old ? "Superseded" : "Approved",version(plan),plan.ts && clock(plan.ts)].filter(Boolean);
  $("journal-title").textContent = caption.join(" · ");
  const step = (other,sign,title) => {
    const link = action(version(other), () => viewPlan(other), "link");
    link.title = title;
    link[sign === "left" ? "prepend" : "append"](icon(sign));
    return link;
  };
  pages.append(actions(prior && step(prior,"left","Earlier version"),
    next && step(next,"right","Later version"),
    action("Add report",()=>editEntry(plan,false),"link"),
    !old ? action("Update plan",()=>editEntry(plan,true),"link",true) : null));
  if (plan.reason) pages.append(el("p",{class:"hint"},plan.reason));
  if (plan.rationale) pages.append(el("p",{class:"hint"},"Decision · " + plan.rationale));
  if (origin) pages.append(markdown(origin.text));
  const review = room.messages.find(m => m.id === plan.review);
  if (review) pages.append(reviewNote(review));
  for (const r of reportsFor(plan)) pages.append(rec((r.imported ? "Project report" : "Report") + " · " + clock(r.ts),r.text));
  for (const t of plan.tasks || []) if (t.report) pages.append(rec("Earlier report · " + t.provider,t.report));
  if (old) { notice.textContent = "History only. Open the current version to hand it off."; return; }
  notice.textContent = "Checking the saved version…";
  try {
    const data = await api("/api/threads/" + room.id + "/handoff", { plan:plan.id }, 10);
    if (request !== page) return;
    notice.textContent = data.notice || "";
    if (data.brief) tools.append(el("details",{},el("summary",{},"Preview instructions & report path"),el("p",{},data.brief)));
    controls.append(action("Copy full plan",()=>copyText(data.text,"Plan")));
    if (data.brief) controls.append(action("Copy instructions",()=>copyText(data.brief,"Instructions"),"primary"));
  } catch (error) { if (request === page) notice.textContent = error.message; }
}

function editEntry(plan, updating, report = null) {
  const request = showPage(updating ? "Update plan" : "Add report",plan.id);
  const key = room.id + "/" + plan.id + "/" + updating + "/" + (report?.id || "");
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
    const source = room.id;
    try {
      await api("/api/threads/" + source + (updating ? "/update" : "/add-report"),
        { plan:plan.id,text:text.value,report:report?.id });
      if (projectReports.get(key) === text.value) projectReports.delete(key);
      if (request === page) { journal.close(); stick=true; follow(); }
    } catch (error) {
      if (request === page) { notice.textContent = error.message; text.readOnly=false; save.disabled=false; }
    }
  },"primary");
  controls.append(save);
  text.focus();
}

$("plans").onclick = () => plansMenu(true);
$("journal-close").onclick = () => journal.close();
/* A click outside closes a dialog. On phones it is a sheet that can also be pulled down.
   Neither works once something has been typed. */
const sheet = matchMedia("(max-width: 599px), (max-width: 860px) and (max-height: 540px), " + handheld); // As in style.css.
const typed = box => box === $("profile-dialog") ? pendingPhoto !== undefined || $("nickname").value !== NAMES.user :
  box === journal && [...pages.querySelectorAll("textarea,input:not([type=checkbox],[type=radio],.book-query)")].some(n => n.value.trim());
for (const box of [journal,$("chat-search"),$("profile-dialog")]) {
  const outside = event => {
    const area = box.getBoundingClientRect();
    return event.target === box && (event.clientX < area.left || event.clientX > area.right || event.clientY < area.top || event.clientY > area.bottom);
  };
  let pressedOutside = false, pull = null;
  box.addEventListener("pointerdown", event => { pressedOutside = outside(event); });
  box.addEventListener("click", event => {
    if (pressedOutside && outside(event) && !typed(box)) box.close();
    pressedOutside = false;
  });
  const drop = () => { pull = null; box.style.translate = box.style.transition = ""; };
  box.addEventListener("touchstart", event => {
    if (pull) drop();
    if (!sheet.matches || event.touches.length !== 1 || outside(event.touches[0]) ||
        event.target.closest("textarea,select,input,label")) return;
    // Text that is scrolled down scrolls back first.
    if (box.scrollTop > 0) return;
    for (let node = event.target; node !== box; node = node.parentElement) if (node.scrollTop > 0) return;
    const {clientX:x,clientY:y} = event.touches[0];
    pull = {x,y,last:y,time:event.timeStamp,speed:0,by:0};
  },{passive:true});
  box.addEventListener("touchmove", event => {
    if (!pull) return;
    if (event.touches.length !== 1) return drop();
    const {clientX:x,clientY:y} = event.touches[0], by = y-pull.y;
    // Up, sideways or after a long press, the finger scrolls or selects text.
    if (!pull.by && (by <= 0 || Math.abs(x-pull.x) > by || event.timeStamp-pull.time > 450)) return void (pull = null);
    event.preventDefault();
    pull.speed = (y-pull.last) / Math.max(1,event.timeStamp-pull.time);
    pull.last = y;
    pull.time = event.timeStamp;
    pull.by = Math.max(1,by);
    box.style.transition = "none";
    box.style.translate = "0 " + (typed(box) ? pull.by/4 : pull.by) + "px";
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
// Safari lays the keyboard over the page. A sheet with a text field then moves up by its height.
function clearKeyboard() {
  const {height,offsetTop,scale} = visualViewport, page = document.documentElement.style;
  const full = Math.max(innerHeight,document.documentElement.clientHeight);
  const shown = scale < 1.01 && full-height > 100; // Smaller differences are the browser's own bars.
  page.setProperty("--keyboard",(shown ? Math.max(0,Math.round(full-height-offsetTop)) : 0) + "px");
  page.setProperty("--seen",shown ? Math.round(height) + "px" : "100dvh");
}
for (const type of ["resize","scroll"]) visualViewport?.addEventListener(type,clearKeyboard);
journal.onclose = () => { if (!journal.open) { page++; selectedPlan=null; } };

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
  if (who !== "gpt") return name;
  return name.replace(/^gpt[- ](\d+(?:\.\d+)*)[- ]([a-z][a-z0-9]*)$/i,
    (_, version, family) => family[0].toUpperCase() + family.slice(1) + " " + version);
}

// Only the turn's own settings belong in its byline. @mentions still use stable names.
function speakerModel({ who, model }) {
  if (!model) return NAMES[who];
  const known = overview.options?.[who]?.models.find(m => m.id === model);
  return modelLabel(who, known?.name || model).replace(/ \(needs usage credits\)$/, "");
}

function speakerName(m) {
  return [speakerModel(m), m.effort].filter(Boolean).join(" · ");
}

function speakerTag(m) {
  return el("b", { class: "speaker " + m.who, title: NAMES[m.who] }, speakerModel(m),
    m.effort ? el("small", {}, " · " + m.effort) : null);
}

function face(who, interactive = false) {
  const logo = $("logo-" + who)?.content;
  const settings = interactive && ["__partner__", "gpt"].includes(who);
  const label = NAMES[who] + " · Model & effort";
  return el(settings ? "button" : "span", { class: "face " + who, ...(settings ?
    { type:"button", "aria-label":label, title:label, "aria-controls":"model-panel", onclick:()=>showModels(true,who) } :
    { "aria-hidden":"true" }) },
    who === "user" ? userMark(NAMES.user) :
    logo && logo.querySelector("path").getAttribute("d") ? logo.cloneNode(true) : initial(NAMES[who]));
}

/* A computer shows the avatar, a byline and a bubble. A phone starts an answer with a line that
   carries the logo and the model, gives the text the full width and closes with the `.foot` row.
   The row repeats what the byline holds on a computer. The style sheet shows one of the two. */
function bubble(who, meta, content, foot) {
  return el("article", { class: "msg " + (who === "user" ? "me" : who) }, face(who,true),
    el("div", { class: "stack" }, el("div", { class: "meta" }, ...meta), ...content,
      el("div", { class: "foot" }, ...foot)));
}

function turnInfo(message) {
  const steps = message.steps || [];
  const info = message.secs == null ? "" : spent(message.secs);
  if (!steps.length) return info ? el("p", { class: "now" }, info) : null;
  const total = count(steps.length, "step");
  const label = [info, total].filter(Boolean).join(" · ");
  const summary = message.book && info
    ? el("summary", {title:label, "aria-label":label}, info, el("span", {class:"step-count"}, " · " + total))
    : el("summary", {}, label);
  return el("details", { class: "steps" }, summary,
    el("ol", {}, ...steps.map(s => el("li", {}, s))));
}

/* Both speakers answer a debate round at the same time. Keep the pair together:
   facing each other where there is room, one below the other on a phone. */
const inDebate = m => ["independent","critique"].includes(m.stage) && !m.review_of && !m.book && !m.question;
const roundKey = m => m.group || labelOf(m) || m.stage;
const findRound = key => [...$("log").querySelectorAll(":scope > .round")].findLast(r => r.dataset.round === key);

function placeCard(card, m, before = null) {
  const log = $("log");
  if (!inDebate(m)) return log.insertBefore(card, before);
  const key = roundKey(m), seat = ":scope > .msg." + m.who;
  let round = findRound(key);
  // Older records have no group. Never pull a later debate into an earlier round.
  if (round && !m.group && (round.nextElementSibling || round.querySelector(seat + ":not([data-live])"))) round = null;
  if (!round) {
    const number = Number((m.label || "").match(/\d+/)?.[0]);
    const title = m.stage === "independent" ? "Independent views" : "Critique" + (number > 1 ? ", round " + number : "");
    round = el("section", { class:"round", "data-round":key, "aria-label":title }, el("p", { class:"round-title" }, title));
    log.insertBefore(round, before);
  }
  if (!card.dataset.live) round.querySelector(seat + "[data-live]")?.remove();
  round.append(card);
}

function turnCard(message) {
  const state = { stopped: "stopped, incomplete", error: "could not answer" }[message.status];
  const label = labelOf(message);
  const earlier = message.earlier_question;
  const single = message.answers?.length === 1; // One comment needs no number.
  const text = single ? message.text.replace(/^\s*\*\*C?1\.?\*\*\.?\s*/,"") : message.text;
  const stamp = () => chatStamp(message.ts,label), trouble = () => state && el("span",{class:"bad"},state);
  const card = bubble(message.who, [speakerTag(message), message.book || message.writing || inDebate(message) ? null : label,
    stamp(), trouble()],
    [text ? el("div", { class: "bubble", "data-id": message.id }, message.status === "error" ? el("div", { class: "body" }, text) : markdown(text)) : null,
    earlier ? rec("Earlier options", [earlier.question, ...earlier.options.map((s, i) =>
      "- " + s + (i === earlier.recommended ? " (Recommended)" : ""))].join("\n")) : null],
    [turnInfo(message), trouble(), stamp()]);
  const foot = card.querySelector(".foot");
  if (message.status === "error") card.classList.add("error");
  if (message.book && message.status === "ok") {
    const list = message.answers && book.answers(message);
    const change = message.revisions ? message : single && message.proposals?.[0];
    if (list) foot.before(list);
    if (change) book.addRevision(foot,{...message,...change});
    else if (!list && message.text && (message.answers ? !message.answers[0]?.id : ["guidance","rewrite"].includes(message.stage)))
      foot.append(action("Use feedback", () => book.useFeedback(message),"",true));
    if (foot.querySelector(".steps, .now, button")) foot.classList.add("book-response");
  } else if (!message.book && message.writing && message.status === "ok") {
    const button = message.suggestion ? action("Compare", () => openProposal(message)) :
      message.stage !== "rewrite" ? action("Use feedback", () => useFeedback(message)) : null;
    if (button) foot.append(actions(button));
  }
  return card;
}

function liveCard(agent, state) {
  const body = el("div", { class: "bubble" });
  const now = el("p", { class: "now" });
  const time = [0, 1].map(() => el("span", { class: "elapsed" }));
  liveNodes[agent] = { body, now, time, text: null };
  const label = ["book","revise"].includes(currentMode) || state.paired ? "" : labelOf(state);
  const card = bubble(agent, [speakerTag({ who: agent, ...state }), label ? el("span", {}, label) : null, time[0]],
    [body], [now, time[1]]);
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
    nodes.body.replaceChildren(text ? markdown(text) : el("span", { class: "typing" }, el("span", { class: "sr" }, "Typing"), el("i"), el("i"), el("i")));
  }
  nodes.now.textContent = state.steps.length ? state.steps[state.steps.length - 1] : "";
  const elapsed = spent(Math.max(0, Math.round(Date.now() / 1000 - state.started)));
  for (const node of nodes.time) node.textContent = elapsed;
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
  const node = $("message-" + id);
  if (!node) return;
  stick = false;
  const record = node.matches("details.record") ? node : node.querySelector(".record");
  if (record) record.open = true;
  const top = node.getBoundingClientRect().top - $("scroll").getBoundingClientRect().top;
  $("scroll").scrollTop += top - 12;
  node.classList.add("referenced");
  setTimeout(() => node.classList.remove("referenced"), 1600);
}

function quoteSnippet(m) {
  const plan = room.plans[m.report_for || approved.get(m.id)];
  const label = m.report_for ? "Report" : m.question ? "Feedback" : m.stage === "summary" ? "Summary" :
    isProposal(m) ? "Plan" : speakerModel(m);
  const excerpt = (m.question?.question || m.text).slice(0, 180).replace(/[#*>\x60]+/g, "").replace(/\s+/g," ").trim();
  return el("button", {type:"button", class:"quote", title:"Go to original", onclick:()=>jumpToSource(m.id)},
    el("strong", {}, plan ? label + " · " + version(plan) : label), el("span", {}, excerpt));
}

function setQuote(id) {
  if (id && currentMode === "revise") {
    const message = room.messages.find(m => m.id === id);
    if (message?.passage_id !== passageBase()?.id)
      return toast("Reply to this draft or close it to return to chat.");
    if (id !== activeProposal?.id && message.proposal !== activeProposal?.id)
      drawPassage(room.messages.find(m => m.id === message.proposal) || null);
  }
  if (id) quotes.set(room.id, id);
  else quotes.delete(room.id);
  drawQuote();
  $("text").focus({preventScroll:true});
  follow();
}

function drawQuote() {
  const preview = $("reply-preview");
  const id = room && quotes.get(room.id);
  const source = id && room.messages.find(m => m.id === id);
  preview.hidden = !source;
  preview.replaceChildren();
  if (source) preview.append(quoteSnippet(source),
    el("button", {type:"button", class:"unquote", "aria-label":"Cancel reply", onclick:()=>setQuote(null)}, icon("close")));
}

// A reader chat follows the room's append order, independently of the selected text.
function inTimeline(m) {
  return (currentMode === "book") === !!m?.book;
}

function messageNode(m) {
  let card;
  if (!inTimeline(m)) return null;
  if (m.review_of || m.closed_for) return null;
  if (m.kind === "passage") {
    card = record("plan", "Manuscript · " + m.label, m.text.replace(/\s+/g," ").slice(0,98), m.ts,
      el("div", {class:"raw-passage"}, m.text), actions(action("View draft", () => viewPassage(m))));
  } else if (m.report_for) card = reportCard(m);
  else if (m.task_id) {
    const t = room.tasks[m.task_id] || room.plans[m.source_plan]?.tasks?.find(t => t.id === m.task_id);
    const report = m.kind === "report";
    const text = report ? t?.report || m.text : t?.prompt || m.text;
    card = record(report ? "report" : "history", report ? "Earlier report" : "Earlier handoff",
      t?.provider || clock(m.ts), m.ts, markdown(text));
    if (!report && t?.report && !room.messages.some(x => x.task_id === m.task_id && x.kind === "report"))
      card.querySelector(".record-body").append(markdown(t.report));
  } else if (m.plan || m.reply_to) return null;
  else if (isPlan(m) || m.question || approved.has(m.id)) card = decisionMessage(m);
  else if (m.change) {
    const item = room.changes[m.change];
    if (!item) return null;
    card = record("history", "Earlier local work", item.status, m.ts,
      markdown([item.worktree,...(item.files || []).map(f=>f.path)].filter(Boolean).join("\n\n")));
  } else if (m.who === "user") {
    const source = m.quote && room.messages.find(x => x.id === m.quote);
    const about = m.aside ? "Interjection" : m.writing && !m.book ? version(m) : null;
    // The selected words stand above the note about them. Older notes left them to the answer.
    const quote = m.comments ? book.comments.sent(m) : m.book && (m.span || m.writing === "readback") && book.quoted(m.book_quote ? m :
      room.messages.slice(room.messages.indexOf(m) + 1).find(x => x.who !== "user") || m);
    card = m.decision ? el("p", { class: "note" }, m.text) : bubble("user",
      [about, el("b", {title:clock(m.ts)}, NAMES.user)], // The answers show the time. The author's own bubbles stay plain.
      [quote || null, m.bare ? null : el("div", { class: "bubble", "data-id": m.id }, source ? quoteSnippet(source) : null, markdown(m.text))],
      [about && el("span", {class:"about"}, about)]);
    if (m.book && ["join","split","delete"].includes(m.writing) && m.revisions) {
      const foot = card.querySelector(".foot");
      book.addRevision(foot,m);
      foot.classList.add("book-response");
    }
  } else if (m.who === "system") {
    card = el("p", { class: "note" + (m.status === "error" ? " bad" : "") }, m.text);
  } else card = turnCard(m);
  if (!m.book && !m.task_id && !m.change && !m.decision && m.status !== "error" && (m.who !== "system" || m.report_for)) {
    const bar = card.querySelector("header, .record-body, .meta");
    if (bar) {
      const replyButton = () => el("button", {type:"button", class:"reply", title:"Reply", "aria-label":"Reply",
        onclick:()=>setQuote(m.id)}, icon("reply"));
      const reply = replyButton();
      const foot = card.querySelector(".foot"), time = foot?.querySelector(":scope > .chat-time");
      if (time) time.after(replyButton());
      else foot?.append(replyButton());
      const menu = bar.querySelector(".popup");
      if (menu) {
        const item = action("Reply", () => setQuote(m.id));
        item.setAttribute("role","menuitem");
        menu.append(item);
      } else if (bar.matches(".record-body")) {
        reply.append("Reply");
        (bar.querySelector(".acts") || bar).append(reply);
      } else if (m.who === "user") bar.prepend(reply);
      else bar.append(reply);
    }
  }
  card.id = "message-" + m.id;
  return card;
}

// Preserve open records and their nested reviews or steps across server updates.
function keepOpen(before, after) {
  if (before.matches("details.record[open]") && after.matches("details.record")) after.open = true;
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
  old.replaceWith(node);
  if (m.question || m.stage === "summary" || m.report_for) foldLong(node);
  follow();
}

function appendMessage(message) {
  if (message.review_of) refreshDecision(message.review_of);
  if (message.plan) refreshDecision(room.plans[message.plan].message);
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
  // Late notes stay above replies that are still being written.
  const waiting = [...$("log").children].find(node => node.dataset.live ||
    (node.matches(".round") && !node.querySelector(".msg:not([data-live])")));
  placeCard(card, message, waiting);
  if (message.book && message.who === "system") book.showDecisions([message]);
  drawEmpty();
  foldLong(card);
  follow();
}

function drawLive() {
  const log = $("log");
  log.querySelectorAll("[data-live]").forEach(node => node.remove());
  liveNodes = {};
  const request = room.messages.findLast(m => m.who === "user");
  const speaking = Object.entries(room.live);
  if (inTimeline(request)) for (const [agent, state] of speaking) {
    // A plan review also uses the critique stage, but has a single speaker.
    state.paired = inDebate(state) && (speaking.length > 1 || !!findRound(roundKey(state)));
    const card = liveCard(agent, state);
    if (state.paired) placeCard(card, {...state, who:agent});
    else log.append(card);
  }
  for (const round of log.querySelectorAll(":scope > .round")) if (!round.querySelector(".msg")) round.remove();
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

// First load and reconnect only. Keep expansion state keyed by message, not position.
function drawLog() {
  const log = $("log");
  const latest = indexDecisions();
  const shown = room.messages.filter(m => !m.change || latest.get(m.change) === m.id);
  const blocks = shown.map(messageNode);
  for (const block of blocks) {
    const old = block && $(block.id);
    if (old) keepOpen(old, block);
  }
  log.replaceChildren();
  blocks.forEach((block, i) => { if (block) placeCard(block, shown[i]); });
  if (currentMode === "book") book.showDecisions();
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
      const top = box.closest(".msg, .card").getBoundingClientRect().top - $("scroll").getBoundingClientRect().top;
      if (!open && top < 0) $("scroll").scrollTop += top - 12;
    } });
    const show = (open) => {
      box.classList.toggle("folded", !open);
      button.textContent = open ? "Show less" : box.closest(".report-card") ? "Show full report" :
        box.closest(".summary-card") ? "Show full summary" : "Show more";
      button.setAttribute("aria-expanded", String(open));
    };
    show(!folded.has(box.dataset.id));
    const bar = box.nextElementSibling;
    if (bar?.matches(".acts")) bar.prepend(button);
    else box.append(button);
  }
}

function follow() {
  if (stick) $("scroll").scrollTop = $("scroll").scrollHeight;
}

/* ---------- Models and reasoning effort ---------- */

function drawModels() {
  if (!room || !overview.options) return;
  const single = $("model-panel").dataset.agent;
  $("model-fields").replaceChildren(...(single ? [single] : ["__partner__", "gpt"]).map((agent) => {
    const { models, model, effort } = overview.options[agent];
    const chosen = room.choices[agent] || {};
    const labels = models.map(m => [m.id, modelLabel(agent, m.name)]);
    const defaultLabel = model && (labels.find(([id]) => id === model)?.[1] || modelLabel(agent, model));
    const pick = (label, current, fallback, items, save) => {
      const box = el("select", { onchange: () => save(box.value) },
        el("option", { value: "" }, "Default" + (fallback ? " (" + fallback + ")" : "")),
        ...items.map(([value, text]) => el("option", { value }, text)));
      box.value = current || "";
      return el("label", {}, el("span", {}, label), box);
    };
    const save = async (next) => {
      try { await api("/api/threads/" + room.id + "/choose", { agent, ...next }); } catch (error) { toast(error.message); drawModels(); }
    };
    const active = models.find((m) => m.id === (chosen.model || model));
    const efforts = active ? active.efforts : ["low", "medium", "high", "xhigh", "max"];
    const participants = single ? NAMES[agent] : el("label", { class:"answers" }, el("input", { type:"checkbox", id:"ask-" + agent,
      checked:asked[agent], onchange:e=>ask(agent,e.target.checked) }), NAMES[agent]);
    return el("fieldset", { class: agent }, el("legend", {class:single ? "sr" : ""}, participants),
      pick("Model", chosen.model, defaultLabel, labels, (value) => {
        const next = models.find((m) => m.id === (value || model));
        save({ model: value, effort: !next || next.efforts.includes(chosen.effort) ? chosen.effort || "" : "" });
      }),
      efforts.length ? pick("Effort", chosen.effort, chosen.model ? "" : effort, efforts.map((e) => [e, e]), (value) => save({ model: chosen.model || "", effort: value })) : null);
  }));
}

function ask(agent, on) {
  asked[agent] = on;
  if (!asked.__partner__ && !asked.gpt) asked[agent === "__partner__" ? "gpt" : "__partner__"] = true;  // Keep at least one participant.
  drawComposer();
  drawModels();
}

function showModels(open, agent = "") {
  const panel = $("model-panel");
  panel.hidden = !open;
  if (open) {
    hidePicker();
    panel.dataset.agent = agent;
    panel.querySelector("strong").textContent = agent ? NAMES[agent] + " · Model & effort" : "Models";
    drawModels();
    $("model-done").focus({ preventScroll: true });
  }
}

/* ---------- Passages. Save accepted versions and isolate first reads. ---------- */
const passageBase = () => room?.messages.findLast(m => m.kind === "passage");
const paperApi = (key, data = {}) => api("/api/threads/" + room.id + "/" + key, {base:passageBase()?.id, ...data});
let openingPassage = null, activeProposal = null, paperSpan = null;
const partnerOf = a => a === "gpt" ? "__partner__" : "gpt";
function reader() {
  const [role, agent] = $("paper-role").value.split(":");
  return role === "rewrite" ? partnerOf(agent) : agent;
}

function openPassage(proposal = null) {
  if (currentMode === "book") book.close();
  if (!passageBase()) return passageForm(false, $("text").value);
  if (currentMode !== "revise") quotes.delete(room.id);
  currentMode = "revise";
  localFlag("revise-" + room.id, true);
  $("sheet").hidden = false;
  drawPassage(proposal);
  drawComposer();
  grow();
  foldLong();
  follow();
}

// The first /revise in a project asks which files hold the manuscript.
async function manuscriptForm(ask = false) {
  const chat = room.id, call = (path, data) => api("/api/threads/" + chat + "/book-" + path, data);
  let data;
  try { data = await call("files", {}); }
  catch (error) { return ask ? toast(error.message) : openPassage(); }
  if (room?.id !== chat) return;
  // Nothing to choose from. The passage form can still open a file by its path.
  if (!ask && !data.files.length) return openPassage();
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
      await call("source",{paths:[...picked(), typed.value.trim()].filter(Boolean)});
      if (request !== page || room?.id !== chat) return;
      room.has_book = true;
      journal.close();
      if (currentMode === "book") book.close();
      await book.open();
    } catch (error) {
      if (request === page) { notice.textContent = error.message; update(); }
    }
  },"primary");
  const picked = () => [...list.querySelectorAll("input:checked")].map(box => box.value);
  function update() { open.disabled = !picked().length && !typed.value.trim(); }
  pages.append(el("p",{class:"hint"},"Select the paper and, if you like, its supplement. Roundtable remembers this for the project and never changes the files."),
    ...(data.files.length ? [list] : []),typed);
  controls.append(action(passageBase() ? "Continue passage" : "Paste text instead",() => { journal.close(); openPassage(); },"quiet"),open);
  update();
}

function passageForm(edit = false, initial = "") {
  const chat = room.id, base = passageBase()?.id;
  const request = showPage(edit ? "Edit draft" : "Revise a passage");
  const box = el("textarea", {class:"raw-passage", rows:9, maxLength:16000, spellcheck:false, value:initial,
    placeholder:"Paste one or more paragraphs…", "aria-label":"Passage text"});
  const path = el("select", {"aria-label":"Chapter"}, el("option", {value:""}, "Paste text"));
  const start = el("select", {"aria-label":"First paragraph"}), end = el("select", {"aria-label":"Last paragraph"});
  const range = el("div", {class:"paragraphs",hidden:true}, el("label", {}, "From", start),el("label", {}, "Through", end));
  const save = action(edit ? "Save version" : "Open passage", async () => {
    save.disabled = true;
    try {
      const result = await paperApi(edit ? "save-passage" : "new-passage",
        {base, path:path.value, first:+start.value, last:+end.value, text:box.value});
      if (request !== page || room?.id !== chat) return;
      journal.close();
      if (!edit && !path.value && initial && $("text").value === initial) {
        $("text").value = "";
        drafts.delete(chat);
      }
      if (passageBase()?.id !== base) openPassage();
      else openingPassage = result.id; // The POST may beat its event.
    } catch (error) {
      if (request === page) { notice.textContent = error.message; save.disabled = false; }
    }
  }, "primary");
  if (!edit) {
    let paste = "", serial = 0;
    pages.append(el("div",{class:"chapter"},path), range);
    paperApi("chapter").then(data => {
      if (room?.id !== chat || request !== page) return;
      notation.configure(data);
      for (const file of data.files) path.add(new Option(file, file));
    }).catch(error => { if (request === page) notice.textContent = error.message; });
    path.onchange = async () => {
      const key = ++serial;
      if (!box.readOnly) paste = box.value;
      range.hidden = true;
      box.readOnly = !!path.value;
      box.value = path.value ? "" : paste;
      save.disabled = !!path.value;
      notice.textContent = "";
      if (!path.value) return;
      try {
        const {text, paragraphs} = await paperApi("chapter",{path:path.value});
        if (key !== serial || request !== page) return;
        if (!paragraphs.length) throw Error("No paragraphs found. Paste text instead.");
        const lines = text.split("\n");
        for (const input of [start,end]) {
          input.replaceChildren(...paragraphs.map(([i],n) => new Option("¶" + (n+1) + "  " + lines[i].slice(0,55), n+1)));
        }
        range.hidden = false;
        start.onchange = end.onchange = e => {
          if (+start.value > +end.value) {
            if (e.target === start) end.value = start.value;
            else start.value = end.value;
          }
          box.value = lines.slice(paragraphs[start.value-1][0], paragraphs[end.value-1][1]).join("\n");
          box.scrollTop = 0;
          save.disabled = [...box.value].length > 16000;
          notice.textContent = save.disabled ? "Select fewer paragraphs (16,000 characters maximum)." : "";
        };
        start.onchange({target:start});
      } catch (error) { if (key === serial && request === page) notice.textContent = error.message; }
    };
  }
  pages.append(box, el("p",{class:"hint"},"Saved in this chat only. Your project stays unchanged."));
  if (!edit) controls.append(action("Open a .tex file",() => manuscriptForm(true),"quiet"));
  controls.append(save);
}

function viewPassage(m) {
  const base = passageBase();
  if (m.id === base.id) return openPassage();
  showPage(m.label);
  pages.append(el("div",{class:"raw-passage"},...notation.parts(m.text)));
  controls.append(action("Copy text", () => copyText(m.text,"Text")),
    action(m.root === base.root ? "Restore as new" : "Resume passage", e =>
      saveVersion(e, {restore:m.id, base:base.id}), "", true));
}

async function saveVersion(event, data) {
  const button = event.currentTarget, chat = room.id, currentPage = page;
  button.disabled = true;
  try {
    const result = await paperApi("save-passage", data);
    if (room?.id !== chat) return;
    if (currentPage === page && journal.open) journal.close();
    if (data.restore && currentMode !== "revise") {
      if (passageBase().id === result.id) openPassage();
      else openingPassage = result.id;
    }
    toast("Saved in Roundtable. Project unchanged.");
  } catch (error) {
    if (journal.open) notice.textContent = error.message;
    else toast(error.message);
    button.disabled = false;
  }
}

async function copyPassage(base, instructions) {
  const value = instructions ? paperApi("copy-passage", {base:base.id}).then(r => r.text) : Promise.resolve(base.text);
  return copyChecked(value, instructions ? "Copied. Paste into your project chat." : "Text copied.");
}

async function copyChecked(value, success) {
  const chat = room.id;
  try {
    // Safari requires clipboard.write inside the original tap, before the source check completes.
    if (window.ClipboardItem && navigator.clipboard?.write) {
      const payload = value.then(text => new Blob([text], {type:"text/plain"}));
      await navigator.clipboard.write([new ClipboardItem({"text/plain":payload})]);
    } else await navigator.clipboard.writeText(await value);
    toast(success);
  } catch {
    try {
      const text = await value;
      if (room?.id !== chat) return;
      showPage("Copy manually");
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

function drawPassage(proposal = null, diff = !!proposal) {
  const base = passageBase();
  if (proposal?.id !== activeProposal?.id) {
    quotes.delete(room.id);
    drawQuote();
  }
  activeProposal = proposal;
  const versions = room.messages.filter(m => m.root === base.root);
  const shown = proposal?.suggestion || base.text;
  const previous = proposal ? base : versions.at(-2);
  const title = $("paper-toggle");
  title.textContent = base.label;
  title.setAttribute("aria-expanded", String(!$("sheet").hidden));
  $("paper-new").disabled = !!room.busy;
  const tabs = $("paper-tabs"), bar = $("paper-actions"), body = $("paper-text");
  const history = el("select", {"aria-label":"Draft versions", onchange:()=>{
    const saved = versions.find(m => m.id === history.value);
    history.value = base.id;
    viewPassage(saved);
  }}, ...versions.slice().reverse().map(m => new Option(version(m) + (m === base ? " · Current" : ""),m.id)));
  const show = changes => drawPassage(proposal,changes);
  tabs.hidden = !!proposal;
  tabs.replaceChildren(history, previous ? viewSwitch(diff,show,"Draft")
    : el("small",{class:"hint"},"Select text to limit edits"));
  // A saved version came from a suggestion or was typed by the user.
  body.dataset.by = (proposal || previous && room.messages.find(m => m.passage_id === previous.id && m.suggestion === shown))?.who || "user";
  body.replaceChildren(...(diff ? [changes(previous.text,shown)] : prose(shown)));
  body.scrollTop = 0;
  body.classList.toggle("selectable", !diff);
  paperSpan = null;
  $("paper-scope").hidden = true;
  bar.className = proposal ? "review-bar" : "acts";
  if (proposal) {
    const jump = () => {
      const change = body.querySelector("del,ins");
      if (change) body.scrollTop += change.getBoundingClientRect().top - body.getBoundingClientRect().top
        - Math.min(64,body.clientHeight/6);
    };
    const next = version({version:(base.version || 1) + 1});
    const place = action(el("span",{},version(base) + " → " + next), jump, "review-place");
    place.title = "Accept saves this as " + next + ". Return to the first change";
    const discard = action("Discard", () => drawPassage(), "danger");
    discard.title = "Keep " + version(base) + ". The suggestion stays in the chat";
    bar.replaceChildren(...reviewBar(proposal.who, () => { setReading(false); jumpToSource(proposal.id); }, [place,viewSwitch(diff,show)],
      discard, action("Accept", e => saveVersion(e, {proposal:proposal.id, base:base.id}), "primary", true)));
    requestAnimationFrame(jump);
  } else {
    bar.replaceChildren(action("Edit", () => passageForm(true, base.text), "", true),
      action("Copy text", () => copyPassage(base,false),"quiet"));
    if (base.text !== versions[0].text)
      bar.append(action("Copy for project", () => copyPassage(base,true), "primary"));
  }
}

function openProposal(m) {
  if (m.passage_id === passageBase().id) return openPassage(m);
  showPage("Earlier suggestion · " + version(m));
  const base = room.messages.find(x => x.id === m.passage_id);
  pages.append(el("div",{class:"history-prose","data-by":m.who},changes(base.text,m.suggestion)));
}

function useFeedback(m) {
  if (m.passage_id !== passageBase().id) return toast("This feedback is on an earlier draft.");
  if (currentMode !== "revise" || m.proposal !== activeProposal?.id)
    openPassage(room.messages.find(x => x.id === m.proposal) || null);
  $("paper-role").value = "rewrite:" + partnerOf(m.who);
  setQuote(m.id);
  drawComposer();
  $("text").placeholder = "Which points should the editor use?";
}

document.addEventListener("selectionchange", () => {
  const text = $("paper-text"), selected = getSelection();
  if (currentMode !== "revise" || !text.classList.contains("selectable") || !selected.rangeCount || selected.isCollapsed) return;
  const range = selected.getRangeAt(0);
  if (!text.contains(range.commonAncestorContainer) || !range.toString().trim()) return;
  const selection = notation.selection(text,activeProposal?.suggestion || passageBase().text,range);
  if (!selection) return;
  paperSpan = selection.span;
  $("paper-scope").replaceChildren("Only “",...notation.parts(notation.excerpt(selection.text.trim(),36)),"”",icon("close"));
  $("paper-scope").hidden = !$("paper-role").value.startsWith("rewrite:");
});
$("paper-scope").onclick = () => { paperSpan = null; $("paper-scope").hidden = true; getSelection().removeAllRanges(); };
$("paper-close").onclick = () => { setReading(false); activateCommand("chat"); foldLong(); follow(); };
$("paper-new").onclick = () => passageForm();
function setReading(expanded) {
  $("paper").classList.toggle("reading",expanded);
  $("paper-expand").setAttribute("aria-pressed",String(expanded));
  $("paper-expand").setAttribute("aria-label",expanded ? "Show discussion" : "Expand passage");
  $("sheet").hidden = false;
  $("paper-toggle").setAttribute("aria-expanded","true");
  if (!expanded) follow();
}
$("paper-expand").onclick = () => setReading(!$("paper").classList.contains("reading"));
const splitPaper = matchMedia("(min-width: 1160px)");
function sizePaper() {
  $("paper-toggle").disabled = splitPaper.matches;
  if (splitPaper.matches) setReading(false);
}
splitPaper.addEventListener("change",sizePaper);
sizePaper();
$("paper-toggle").onclick = () => {
  if ($("paper").classList.contains("reading")) return setReading(false);
  $("sheet").hidden = !$("sheet").hidden;
  $("paper-toggle").setAttribute("aria-expanded", String(!$("sheet").hidden));
  follow();
};

/* ---------- Composer ---------- */

let currentMode = "ask";
// A first read takes the passage alone. Its capsule stands above the message box, and words already typed wait.
let firstRead = false;
const hasPassage = () => currentMode === "book" || currentMode === "revise";
const book = makeReader();

function setFirstRead(on) {
  firstRead = on;
  drawComposer();
  grow();
  setAside();
  if (on) $("send").focus({preventScroll:true});
  else if (matchMedia("(hover: hover)").matches) $("text").focus({preventScroll:true});
}

// Comments stay behind during a first read, and their capsule shows it.
function setAside() {
  if (currentMode === "book") book.comments.draw();
  follow();
}

function drawFirstRead() {
  firstRead &&= hasPassage();
  $("first-read").hidden = $("first-hint").hidden = !firstRead;
  $("text").hidden = firstRead;
  if (!firstRead) return;
  const who = currentMode === "book" ? book.firstReader() : reader();
  $("first-read").className = who;
  $("first-read").setAttribute("aria-label","First read by " + NAMES[who]);
  $("first-read").firstElementChild.replaceWith(face(who));
  // It reads the section in view.
  $("first-note").replaceChildren(...(currentMode === "book" ? book.section() : []));
}

async function sendFirstRead() {
  const chat = room.id, mode = currentMode;
  if (room.busy || room.writing) return;
  $("send-error").textContent = "";
  $("send").disabled = true;
  sending.add(chat);
  try {
    if (mode === "book") await book.send("",true);
    else {
      const agent = reader();
      await paperApi("revise",{stage:"readback",agent,proposal:activeProposal?.id});
      if (room?.id === chat && currentMode === mode) $("paper-role").value = "guidance:" + agent;
    }
    if (room?.id !== chat || currentMode !== mode) return;
    firstRead = false;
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
  const busy = !!(room && room.busy);
  const current = currentMode;
  const writing = current === "revise";
  $("paper").hidden = !writing;
  $("paper-options").hidden = !writing || busy;
  const single = asked.__partner__ && asked.gpt ? "" : (asked.__partner__ ? "__Partner__" : "GPT");
  $("text").placeholder = busy ? "Add a message" : current === "ask"
    ? (single ? "Message " + single : "Message") + " · / for commands"
    : current === "debate" ? "What should they debate?" : "What should the plan cover?";
  document.querySelectorAll(".opt").forEach((node) => { node.hidden = busy || node.dataset.for !== current; });
  $("options").hidden = busy || current === "ask" || writing || current === "book";
  $("clear-mode").firstElementChild.textContent = "/" + current;
  drawButtons();
  if (writing) {
    const [stage, agent] = $("paper-role").value.split(":");
    const edit = stage === "rewrite";
    $("paper-role").className = agent;
    $("paper-scope").hidden = !edit || !paperSpan;
    $("text").placeholder = edit ? "What should change?" : "Explain your intent or ask a question";
  }
}

// One place for send and stop. Typing during a turn turns stop into an interjection.
function drawButtons() {
  const busy = !!room?.busy, typed = !firstRead && !!$("text").value.trim();
  if (currentMode === "book") {
    $("stop").hidden = !busy;
    return book.composer();
  }
  const quiet = currentMode === "revise" || !!room?.writing;
  $("stop").hidden = !busy || (typed && !quiet);
  $("send").hidden = busy && !$("stop").hidden;
  const label = busy ? "Interject" : { debate: "Start debate", plan: "Draft plan",
    revise: firstRead ? "First read" : $("paper-role").value.startsWith("rewrite:") ? "Revise" : "Review" }[currentMode] || "Send";
  $("send").title = label;
  $("send").setAttribute("aria-label", label);
}

/* Mentions in this message override the default speakers. */
const asked = { __partner__: true, gpt: true };

function targetsOf(text) {
  text = text.replace(/＠/g, "@");
  const all = /@(全体|所有人|all)/i.test(text);
  const named = { __partner__: /@__partner__/i.test(text), gpt: /@(gpt|codex)/i.test(text) };
  if (all) return ["__partner__", "gpt"];
  return ["__partner__", "gpt"].filter((a) => (named.__partner__ || named.gpt ? named : asked)[a]);
}

function grow() {
  const box = $("text");
  if (currentMode !== "book") drawButtons();
  if (firstRead) return box.form.classList.remove("long-note");
  // Keep the wide writing area until the note is cleared. Measuring the
  // wrapped note again at its new width would switch layouts on every input.
  if (currentMode !== "book" || !box.value) box.form.classList.remove("long-note");
  if (currentMode === "book" && !box.clientWidth) return;
  box.style.height = "auto";
  if (currentMode === "book" && box.value && !box.form.classList.contains("long-note") &&
      box.scrollHeight > box.clientHeight + 2) box.form.classList.add("long-note");
  box.style.height = (box.scrollHeight + (currentMode === "book" ? 0 : 2)) + "px";
}

/* Slash commands and mentions share keyboard and touch handling. */
const commands = {
  model: ["Models & effort", "models"],
  plan: ["Draft a plan", "plan"],
  debate: ["Compare views", "debate"],
  delegate: ["Copy an approved plan", "delegate"],
  revise: ["Revise manuscript", "edit"],
  read: ["First read, no notes", "read"],
};
function hidePicker() {
  $("mention").hidden = true;
  $("mention").replaceChildren();
  $("text").removeAttribute("aria-activedescendant");
}

function activateCommand(command) {
  hidePicker();
  showModels(false);
  $("send-error").textContent = "";
  if (command === "revise") return room.has_book ? book.open() : manuscriptForm();
  if (command === "read") {
    if (hasPassage()) setFirstRead(true);
    else $("send-error").textContent = "Open the text with /revise first.";
    return;
  }
  firstRead = false;
  if (currentMode === "book") {
    if (command === "model") {
      book.composer();
      grow();
      return showModels(true);
    }
    book.close();
  }
  if (currentMode !== "revise" || !["model","delegate"].includes(command)) {
    if (currentMode === "revise") {
      setReading(false);
      localFlag("revise-" + room.id, false);
      quotes.delete(room.id);
    }
    currentMode = { plan: "plan", debate: "debate" }[command] || "ask";
  }
  drawComposer();
  grow();
  if (command === "model") showModels(true);
  else if (command === "delegate") plansMenu(true);
  else $("text").focus({ preventScroll: true });
}

let picked = 0;

function mentionAt() {
  const box = $("text");
  if (box.selectionStart !== box.selectionEnd) return null;
  const before = box.value.slice(0, box.selectionStart);
  const slash = before.match(/(?:^|\s)[/／]([a-z]*)$/i);
  if (slash) {
    const word = slash[1].toLowerCase();
    const who = Object.keys(commands).filter(key => key.startsWith(word) &&
      (!room?.busy || key === "model" || key === "delegate") && (key !== "read" || hasPassage()));
    return who.length ? { slash: true, who, from: box.selectionStart - word.length - 1, to: box.selectionStart } : null;
  }
  if (currentMode !== "ask") return null;
  const typed = before.match(/(?:^|[^\w@＠])[@＠](\w*)$/);
  if (!typed) return null;
  const word = typed[1].toLowerCase();
  const who = ["__partner__", "gpt"].filter((a) => a.startsWith(word) && a !== word);
  return who.length ? { who, from: box.selectionStart - word.length - 1, to: box.selectionStart } : null;
}

function drawMention(index = 0) {
  const at = mentionAt();
  if (!at) return hidePicker();
  showModels(false);
  const menu = $("mention");
  menu.hidden = false;
  menu.classList.toggle("commands", !!at.slash);
  menu.setAttribute("aria-label", at.slash ? "Commands" : "Who to ask");
  picked = (index + at.who.length) % at.who.length;
  menu.replaceChildren(...at.who.map((agent, i) => el("li", { role: "option", id: "pick-" + i,
    class: at.slash ? "command" : agent, "aria-selected": String(i === picked),
    // iOS may blur the textarea and hide the list before a synthetic click arrives.
    ontouchstart: (e) => {
      if (e.touches.length !== 1) return;
      e.preventDefault();
      pick(agent, at);
    },
    onpointerdown: (e) => {
      if (e.pointerType === "touch" && "ontouchstart" in window) return;
      e.preventDefault();
      if (e.pointerType !== "mouse" && e.isPrimary) pick(agent, at);
    },
    onclick: () => pick(agent, at) }, ...(at.slash
      ? [icon(commands[agent][1]), el("code", {}, "/" + agent), el("small", {}, commands[agent][0])]
      : [face(agent), NAMES[agent]]))));
  $("text").setAttribute("aria-activedescendant", "pick-" + picked);
  const choice = menu.children[picked];
  if (choice.offsetTop < menu.scrollTop) menu.scrollTop = choice.offsetTop;
  if (choice.offsetTop + choice.offsetHeight > menu.scrollTop + menu.clientHeight)
    menu.scrollTop = choice.offsetTop + choice.offsetHeight - menu.clientHeight;
}

function pick(agent, at) {
  const box = $("text");
  if ($("mention").hidden || !at || !at.who.includes(agent)) return;
  const rest = box.value.slice(at.to);
  const name = at.slash ? "" : "@" + NAMES[agent] + (/^\s/.test(rest) ? "" : " ");
  hidePicker();
  box.focus({ preventScroll: true });
  box.setRangeText(name, at.from, at.to, "end");
  if (at.slash) return activateCommand(agent);
  grow();
}

function mentionKey(event) {
  if ($("mention").hidden || event.isComposing || event.keyCode === 229) return false;
  const at = mentionAt();
  if (!at) return false;
  if (event.key === "ArrowDown") drawMention(picked + 1);
  else if (event.key === "ArrowUp") drawMention(picked - 1);
  else if ((event.key === "Enter" && !event.shiftKey) || event.key === "Tab") pick(at.who[picked], at);
  else if (event.key === "Escape") hidePicker();
  else return false;
  event.preventDefault();
  return true;
}

async function send(event) {
  event.preventDefault();
  if (firstRead && room && !$("send").disabled) return sendFirstRead();
  const box = $("text");
  let text = box.value;
  if (!room || !(text.trim() || currentMode === "book" && book.ready()) || $("send").disabled) return;
  if (currentMode === "book" && !box.closest(".discuss")) return;
  if (/^\s*[/／]run(?:\s|$)/i.test(text)) {
    $("send-error").textContent = "Local Run has retired. Use /plan to discuss or /delegate to copy an approved plan.";
    return;
  }
  const command = text.match(/^\s*[/／](model|plan|debate|delegate|revise|read)(?:\s+|$)/i);
  if (!command && /^\s*[/／][a-z]*$/i.test(text) && mentionAt()?.slash) {
    box.focus({ preventScroll: true });
    drawMention();
    return;
  }
  if (command) {
    const key = command[1].toLowerCase();
    if (room.busy && !["model", "delegate"].includes(key)) {
      $("send-error").textContent = "Wait for this turn to finish before starting another.";
      return;
    }
    text = box.value = text.slice(command[0].length);
    activateCommand(key);
    if (!text.trim() || !["plan", "debate"].includes(key)) return;
  }
  const id = room.id;
  const current = currentMode;
  if (room.writing || (["book","revise"].includes(current) && room.busy)) return;
  const quote = quotes.get(id);
  const targets = current === "plan" ? [document.querySelector("input[name=author]:checked").value]
    : targetsOf(text);
  $("send-error").textContent = "";
  $("send").disabled = true;
  sending.add(id);
  try {
    if (current === "book") {
      if (await book.send(text) === false) return;
      if (currentMode !== current || room?.id !== id) return;
    } else if (current === "revise") {
      const [stage, agent] = $("paper-role").value.split(":");
      await paperApi("revise", {stage, agent, text, quote, proposal:activeProposal?.id,
        span:stage === "rewrite" ? paperSpan : null});
    } else await api("/api/threads/" + id + "/send", { text, mode: current, targets, quote, rounds: Number($("rounds").value) });
    if (quotes.get(id) !== quote && (current !== "revise" || quotes.has(id))) return;
    if (room?.id !== id) {
      if (drafts.get(id) === text) { drafts.delete(id); quotes.delete(id); }
      return;
    }
    if (box.value !== text) return;
    quotes.delete(id);
    drafts.delete(id);
    box.value = "";
    hidePicker();
    grow();
    stick = true;
    follow();
    if (current !== "revise" && current !== "book") currentMode = "ask";
    drawComposer();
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
  if (overview.threads.some((t) => t.id === wanted)) openThread(wanted);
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
  $("profile-dialog").showModal();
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
  $("project-error").textContent = "";
  try {
    await api("/api/projects", { path: $("project-path").value });
    $("project-path").value = "";
    await refresh();
  } catch (error) { $("project-error").textContent = error.message; }
});
$("composer").addEventListener("submit", send);
$("composer").addEventListener("change", drawComposer);
$("title").onclick = event => { event.stopPropagation(); chatMenu(room && $("chat-menu").hidden); };
$("chat-rename").onclick = editTitle;
$("chat-save").onclick = saveChat;
$("chat-leave").onclick = () => { chatMenu(false); book.close(); };
$("clear-mode").onclick = () => activateCommand("chat");
$("first-drop").onclick = () => setFirstRead(false);
$("composer").addEventListener("keydown", event => {
  if (!firstRead || !["Escape","Backspace"].includes(event.key)) return;
  event.preventDefault();
  setFirstRead(false);
});
// Safari on phones shows the pressed state only on pages that listen for touches.
document.addEventListener("touchstart", () => {}, {passive:true});
$("model-done").onclick = () => { showModels(false); $("text").focus({preventScroll:true}); };
$("text").addEventListener("input", () => {
  if (currentMode === "book") book.composer();
  grow(); drawMention();
});
$("text").addEventListener("click", () => drawMention());
$("text").addEventListener("blur", hidePicker);
$("text").addEventListener("keydown", (event) => {
  if (mentionKey(event)) return;
  if (event.key === "Escape" && !event.isComposing && currentMode !== "book") { // The manuscript stays open.
    if (currentMode !== "ask") activateCommand("chat");
    else if (room && quotes.has(room.id)) setQuote(null);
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
  $("chat-search").showModal();
};
$("chat-query").oninput = searchChats;
$("chat-query").onkeydown = event => {
  if (event.key === "Enter" && !event.isComposing && event.keyCode !== 229)
    $("chat-results").querySelector("button:not(.pending-dot)")?.click();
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
