"""Project Markdown snapshots and their rebuildable decision index."""

import hashlib
import os
import re
import stat
import tempfile
import time
from contextlib import contextmanager
from pathlib import Path
import passage


def stamp(ts):
    return time.strftime("%Y-%m-%d %H:%M", time.localtime(ts))


def version(plan):
    return "v%d" % plan.get("version", 1)


def label(plan):
    return "%s · %s" % (plan["title"], version(plan))


def digest(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def location(board, relative, folder):
    path = Path(relative)
    if path.parent != Path(folder) or path.suffix != ".md" or (os.name == "nt" and ":" in path.name):
        raise ValueError("Invalid journal filename.")
    target = board / path
    if any(passage.is_link(p) for p in (board, target.parent, target)):
        raise ValueError("The journal path includes a symbolic link.")
    return target


def publish(path, text):
    """Make a complete snapshot visible in one step. Never replace an existing file."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=str(path.parent), prefix=".entry-")
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as handle:
            handle.write(text)
            handle.flush()
            os.fsync(handle.fileno())
        os.link(tmp, path)
    finally:
        Path(tmp).unlink(missing_ok=True)


REPORT_LIMIT = 100_000
REPORT_NAME = re.compile(r"(rt-[0-9a-f]{8,12}-v[1-9][0-9]*)(?:-[1-9][0-9]*)?\.md")


def report_key(plan):
    return "rt-%s-%s" % (plan["id"], version(plan))


def report_end(plan):
    # A useful back-link also marks the end of a complete delivery.
    return "[Approved plan](<../%s>)" % plan["file"]


def matches_report_end(plan, end):
    # A project may still be following a handoff copied before the upgrade.
    return end in (report_end(plan), "[对应定案](<../%s>)" % plan["file"])


def report_request(plan, directory):
    path = directory / (report_key(plan) + ".md")
    base = "" if path.is_absolute() else " Resolve the path relative to the plan file."
    return (
        "When finished or blocked, report who did the work, results for each acceptance criterion, evidence paths, "
        "unfinished work and open decisions. Include only information suitable for both reviewers.\n"
        f"Create a UTF-8 Markdown report at the following path.{base}\n"
        f"`{path}`\n"
        "If the file exists, add -2, -3, etc. before .md. Preserve previous reports. For automatic import, "
        "put this exact link on the last line without the backticks.\n"
        f"`{report_end(plan)}`\n"
        "If you cannot locate the plan or write the file, return the full report in the project chat and explain why."
    )


@contextmanager
def report_folder(board):
    """Stay in this board's reports folder even if a directory is replaced."""
    if os.name == "nt":
        with passage.folder(board, "") as root:
            (root / "reports").mkdir(exist_ok=True)
            with passage.folder(root, "reports") as folder:
                yield folder
        return
    flags = os.O_DIRECTORY | os.O_NOFOLLOW | os.O_RDONLY
    root = os.open(board, flags)
    try:
        try:
            folder = os.open("reports", flags, dir_fd=root)
        except FileNotFoundError:
            os.mkdir("reports", 0o700, dir_fd=root)
            folder = os.open("reports", flags, dir_fd=root)
        try:
            yield folder
        finally:
            os.close(folder)
    finally:
        os.close(root)


def incoming(board, keys, recorded):
    """Only read recognized deliveries. Ignore unfinished or unrelated files."""
    with report_folder(board) as folder:
        for name in sorted(os.listdir(folder)):
            match = REPORT_NAME.fullmatch(name)
            rel = "reports/" + name
            if not match or match[1] not in keys or rel in recorded:
                continue
            try:
                before = passage.file_info(folder, name)
                if not stat.S_ISREG(before.st_mode) or before.st_nlink != 1 or (os.name != "nt" and before.st_uid != os.getuid()):
                    continue
                limit = REPORT_LIMIT * 4 + 1024
                if not 0 < before.st_size <= limit:
                    continue
                fd = passage.read_fd(folder, name, report=True)
                with os.fdopen(fd, "rb") as stream:
                    if not os.path.samestat(before, os.fstat(fd)):
                        continue
                    raw = stream.read(limit + 1)
                    after = os.fstat(fd)
                if len(raw) != before.st_size or before.st_ctime_ns != after.st_ctime_ns or b"\0" in raw:
                    continue
                text, _, end = raw.decode("utf-8-sig").replace("\r\n", "\n").strip().rpartition("\n")
                text = text.strip()
            except (OSError, UnicodeError):
                continue
            if text and len(text) <= REPORT_LIMIT:
                yield match[1], end, rel, text


def handoff(board, plan, body):
    """No model call. Legacy files may have a separate, mutable run log."""
    title = label(plan)
    body = body.strip()
    notice = ""
    path = None
    try:
        target = location(board, plan["file"], "plans")
        if not target.is_file() or target.stat().st_size > 8000000:
            raise ValueError()
        text = target.read_bytes().decode("utf-8")
        if plan.get("digest"):
            if digest(text) != plan["digest"] or not text.endswith(body + "\n"):
                raise ValueError()
            body = text
        else:
            original = text.split("\n## Run history\n", 1)[0].strip()
            original = re.sub(r"\A---\napproved: \d{4}-\d\d-\d\d \d\d:\d\d\n"
                              r"drafted by: [^\n]+\nproject: [^\n]+\n---\n\n", "", original)
            if original != body:
                raise ValueError()
        path = str(target)
    except (OSError, ValueError):
        notice = "The saved file is missing or differs from the approved version. Only the original text is available."
    instruction = ""
    if path:
        instruction = (
            f"Read and follow the approved Roundtable plan “{title}”.\n\n{path}\n\n"
            "First verify the version against DECISIONS.md in the project board. Follow the project rules, scope "
            "and stop conditions. Use history and review notes only for context. If access fails, a newer version "
            "exists, or permissions or scope are unclear, stop and ask for confirmation."
            "\n\n" + report_request(plan, board / "reports")
        )
    return {"text": body, "brief": instruction, "notice": notice}


def quote(text):
    return "\n".join("> " + line for line in text.splitlines())


def plan_document(plan, parent, author, reviewer, review, body, origin):
    """The decision is frozen at approval. Later evidence belongs in its own report."""
    lines = [quote("Approved plan · %s · %s · Drafted by %s · Reviewed by %s" % (
        version(plan), stamp(plan["ts"]), author, reviewer)), quote("From " + origin)]
    if parent:
        lines.append("> [Previous version %s](<%s>)" % (version(parent), Path(parent["file"]).name))
        lines.append(quote("Reason for revision  " + plan["reason"]))
    if plan.get("rationale"):
        lines += [quote("Outstanding concerns  " + review), quote("Decision rationale  " + plan["rationale"])]
    else:
        lines.append("> The reviewer raised no substantive objections. Check the evidence for factual claims.")
    lines.append(quote(report_request(plan, Path("../reports"))))
    return "\n".join(lines) + "\n\n" + body.strip() + "\n"


def report_document(plan, message):
    return ("# %s · Project report\n\n[Approved plan](<../%s>) · %s · For review only\n\n%s\n"
            % (label(plan), plan["file"], stamp(message["ts"]), message["text"]))


HEADING = re.compile(r"^#{1,3}\s+(.+)$", re.M)
NAME = re.compile(r"\A\s*#[ \t]+(.+)\n\s*##")  # The name of a consensus stands above its sections.


def asked(messages, at):
    """The question that opened a debate. A few words such as "go on" give way to the question before."""
    found = ""
    for m in reversed(messages[:at]):
        if m["who"] != "user" or m.get("aside") or m.get("decision") or not m["text"].strip():
            continue
        text = re.sub(r"^(?:@\w+\s*)+", "", " ".join(m["text"].split()))
        found = found or text
        if len(text) >= 10:
            return text[:2000]
    return found[:2000]


def grouped(data):
    """The matters of a chat: a consensus, the drafts from it, what was approved and what came back.

    Every link was recorded when it arose. Nothing is concluded from two messages standing next to each other,
    except that a draft answers the request of its own turn."""
    messages, plans = data["messages"], data.get("plans", {})
    of, found = {}, []  # The matter of a message, and of the request for a draft
    adopted = {p["message"] for p in plans.values()}
    request, made, taken = {}, {}, {}  # What came from using a consensus: its changes, and the decisions that took them over

    def step(matter, m, kind, **more):
        if matter is None:
            matter = dict(steps=[], question=asked(messages, messages.index(m)))
            found.append(matter)
        n = sum(s["kind"] == kind for s in matter["steps"]) + 1
        matter["steps"].append(dict(message=m["id"], who=m["who"], kind=kind, n=n, ts=m["ts"], **more))
        of[m["id"]] = matter

    for m in messages:
        stage = m.get("stage") if m.get("status") == "ok" else None
        if m["who"] == "user" and not m.get("aside") and not m.get("plan"):
            request = m
        for p in m.get("proposals") or ():
            # A change to such a change counts as well, unless it came from something else.
            before = [made.get(i) for i in (p.get("follows") or m.get("follows"), *(p.get("replaces") or ()))]
            source = of.get(request["uses"]) if request.get("uses") else next(filter(None, before), None)
            if source is not None:
                made[p["id"]] = source
        if m["who"] == "system" and m.get("revisions") and m.get("proposal") in made:
            taken[m["id"]] = made[m["proposal"]]
        for i in m.get("undoes") or ():
            taken.pop(i, None)
        if stage == "summary":
            step(of.get(request.get("refresh_summary")), m, "consensus")
        elif stage in ("draft", "final"):
            base = plans.get(m.get("base_plan"), {}).get("message")
            source = [base, m.get("summary_of"), *(request.get(k) for k in ("revision_of", "summary_of", "reply_to", "id"))]
            step(next((of[s] for s in source if s in of), None), m, "draft")
            if request:
                of[request["id"]] = of[m["id"]]  # The second draft of a turn belongs to the first.
        elif m["id"] in adopted:
            step(None, m, "plan")
        elif m.get("report_for") in plans:
            source = of.get(plans[m["report_for"]]["message"])
            if source:
                step(source, m, "report", plan=m["report_for"], imported=bool(m.get("imported")))
    for matter in taken.values():
        matter["used"] = True
    return found


def named(step, matter, data, messages):
    """A draft and a consensus have a name of their own. Otherwise the question stands for it."""
    message = messages[step["message"]]
    if message.get("name"):
        return message["name"]  # Given later, to a text from before a consensus had a name.
    heading = {"draft": HEADING.search, "consensus": NAME.match}.get(step["kind"], lambda text: None)(message["text"])
    return (heading.group(1).strip(" *`#\r") if heading else matter["question"] or data["title"])[:240]


def names(data):
    """Title and number of every consensus and draft, for its card in the chat."""
    messages = {m["id"]: m for m in data["messages"]}
    return {s["message"]: dict(title=named(s, matter, data, messages), n=s["n"])
            for matter in grouped(data) for s in matter["steps"] if s["kind"] in ("consensus", "draft")}


def matters(data, candidate=None, busy=False, latest=None):
    """One entry for each matter of a chat, for the list of outcomes."""
    messages, plans = data["messages"], data.get("plans", {})
    closed = {m["closed_for"] for m in messages if m.get("closed_for")}
    ends = {m["plan"]: m["ts"] for m in messages if m.get("plan")}
    adopted = {p["message"]: p for p in plans.values()}
    replaced = {p["previous"] for p in plans.values() if p.get("previous")}
    items, by_id = [], {m["id"]: m for m in messages}
    for matter in grouped(data):
        steps = matter["steps"]
        for s in steps:
            if plan := adopted.get(s["message"]):
                s.update(plan=plan["id"], approved=plan.get("ts") or ends.get(plan["id"]) or s["ts"],
                         version=plan.get("version", 1), old=plan["id"] in replaced)
        current = next((s for s in reversed(steps) if "approved" in s and not s["old"]), None)
        drafts = [s for s in steps if s["kind"] == "draft"]
        last = drafts[-1] if drafts else steps[-1]
        waits = candidate and next((s for s in steps if s["message"] == candidate["message"]), None)
        item = dict(id=steps[0]["message"], state="", chat=data["id"], chat_title=data["title"],
                    drafts=len(drafts), reports=sum(s["kind"] == "report" for s in steps)
                    + sum(bool(t.get("report")) for s in steps if "approved" in s for t in plans[s["plan"]].get("tasks") or []))
        if waits:
            # A plan still under review is not waiting for the author yet.
            item.update(kind="draft" if busy or data.get("archived") else "waiting", ts=waits["ts"],
                        state="review" if busy and candidate["state"] == "incomplete" else candidate["state"])
            last = waits
        elif current:
            item.update(kind="approved", version=current["version"], ts=current["approved"])
            last = current
        elif drafts:
            item.update(kind="draft", state="closed" if last["message"] in closed else "", ts=last["ts"])
        else:
            last = [s for s in steps if s["kind"] == "consensus"][-1]
            item.update(kind="consensus", used=bool(matter.get("used")), ts=last["ts"], state="closed" if last["message"] in closed else
                        "open" if latest and latest["message"] == last["message"] else "")
        item["title"] = named(last, matter, data, by_id)
        if matter["question"][:240] != item["title"]:
            item["question"] = matter["question"]
        item["steps"] = steps[::-1]  # The latest first
        items.append(item)
    return items


START = "<!-- roundtable:index -->"
END = "<!-- /roundtable:index -->"


def index_text(board, rooms, existing):
    """Rebuild the managed portion from saved records. Keep handwritten notes intact."""
    rows, replaced, links = [], set(), set()
    for data in rooms:
        reports, approvals = {}, {}
        for msg in data["messages"]:
            if msg.get("report_for"):
                reports.setdefault(msg["report_for"], []).append(msg)
            if msg.get("plan"):
                approvals[msg["plan"]] = msg["ts"]
        for plan in data.get("plans", {}).values():
            path = location(board, plan["file"], "plans")
            title = re.sub(r"[<>\\\[\]\n]", "", label(plan))
            ts = plan.get("ts") or approvals.get(plan["id"]) or data["created"]
            status = " · Unresolved objections" if plan.get("rationale") else ""
            links.add(plan["file"])
            if path.is_file():
                title = "[%s](<%s>)" % (title, plan["file"])
            else:
                status += " · File missing. See the original chat."
            line = "- %s  %s%s" % (stamp(ts), title, status)
            for i, report in enumerate(reports.get(plan["id"], ()), 1):
                links.add(report["file"])
                file = location(board, report["file"], "reports")
                line += " · " + ("[Report %s](<%s>)" % (i, report["file"]) if file.is_file() else "Report missing")
            rows.append((ts, plan["id"], line))
            if plan.get("previous"):
                replaced.add(plan["previous"])
    if START in existing or END in existing:
        if existing.count(START) != 1 or existing.count(END) != 1 or existing.index(START) > existing.index(END):
            raise ValueError("Check the markers in DECISIONS.md.")
        managed = existing.split(START)[1].split(END)[0]
        prior = set(re.findall(r"\]\(<((?:plans|reports)/[^>]+)>\)", managed))
        if prior - links:
            raise ValueError("Existing entries have no matching chat record. DECISIONS.md was preserved.")
    else:
        # Migrate only known legacy links, preserving custom text and uncatalogued files.
        extra = []
        for line in existing.splitlines(keepends=True):
            old = re.fullmatch(r"- \d{4}-\d\d-\d\d(?: \d\d:\d\d)? \[.*\]\(<(plans/[^>]+)>\)", line.rstrip())
            if old and old[1] in links:
                continue
            extra.append(line)
        existing = "".join(extra)
        if not existing.startswith("# "):
            existing = "# %s · Roundtable\n\n" % board.name + existing
        first, _, tail = existing.partition("\n")
        existing = first + "\n\n" + START + "\n" + END + "\n" + tail
    block = [START, "## Current plans", ""]
    rows.sort(reverse=True)
    block.extend(line for _, key, line in rows if key not in replaced)
    if replaced:
        block.extend(["", "## Previous versions", ""])
        block.extend(line for _, key, line in rows if key in replaced)
    block.append(END)
    return existing.split(START)[0] + "\n".join(block) + existing.split(END)[1]
