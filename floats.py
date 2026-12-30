"""Show a manuscript's figures and tables: find the images, convert PDF pages and read plain tables. Never runs TeX."""
import hashlib
import os
import posixpath
import re
import stat
import struct
import sys
import threading
import zlib

import manuscript
import passage
from manuscript import OPTION, braced


LIBRARY = None  # Folder with the optional pypdfium2, set by the app. PDF figures need it.
SUFFIXES = (".pdf", ".png", ".jpg", ".jpeg")
LIMIT = 40_000_000
PRINT = 1.6  # Screen pixels for one point on paper, so that a figure keeps its size next to the text.
PDFIUM = threading.Lock()  # The library handles one document at a time.
SIZES = {}  # (project, path) -> version, width and height of an unchanged file.
FILES = {}  # Project -> {id: path} of the images its manuscript includes.

MATH = r"(?<!\\)\$(?:\\.|[^$\\])*\$|\\\(.*?\\\)"
WORD = re.compile(MATH + r"|\\([A-Za-z]+)|\\.", re.S)
TOKEN = re.compile(r"\\begin\s*\{|\\end\s*\{|\\\\(?:\s*\*)?(?:\s*\[[^\]]*\])?|\\tabularnewline(?![A-Za-z])|\\.|[{}&]", re.S)
RULE = re.compile(r"\s*\\(?:(toprule|midrule|bottomrule|hline|addlinespace)(?![A-Za-z])\s*(?:\[[^\]]*\])?|"
                  r"(?:cmidrule|cline)\s*(?:\[[^\]]*\])?\s*(?:\([^)]*\))?\s*\{(\d+)-(\d+)\})")
STEP = re.compile(r"\\(begin|end)\s*\{([A-Za-z]+\*?)\}|\\(includegraphics|caption|label|resizebox)\*?(?![A-Za-z])")
TABULAR = {"tabular": 0, "tabular*": 1, "tabularx": 1, "tabulary": 1}  # Arguments before the column list.
WRAPPER = {"figure": 0, "figure*": 0, "table": 0, "table*": 0, "center": 0, "threeparttable": 0, "tablenotes": 0,
           "minipage": 1, "subfigure": 1, "subtable": 1, "wrapfigure": 2, "wraptable": 2, "sidewaystable": 0,
           "sidewaysfigure": 0, "small": 0, "footnotesize": 0, "scriptsize": 0}
UNWRAP = {"makecell": 0, "shortstack": 0, "multirow": 2, "textcolor": 1, "url": 0, "underline": 0, "textrm": 0,
          "textsf": 0, "textnormal": 0, "textsc": 0, "rotatebox": 1, "scalebox": 1}
DROP = {"hspace": 1, "vspace": 1, "phantom": 1, "hphantom": 1, "vphantom": 1, "label": 1, "setlength": 2, "addtolength": 2,
        "renewcommand": 2, "rule": 2, "cellcolor": 1, "rowcolor": 1, "color": 1, "centering": 0, "raggedright": 0,
        "raggedleft": 0, "arraybackslash": 0, "tiny": 0, "scriptsize": 0, "footnotesize": 0, "small": 0, "normalsize": 0,
        "bfseries": 0, "itshape": 0, "noindent": 0, "hfill": 0, "strut": 0, "protect": 0, "relax": 0, "nobreak": 0,
        "smallskip": 0, "medskip": 0, "bigskip": 0, "ignorespaces": 0}
SHOWN = ("ref eqref href textbf textit emph texttt textsuperscript textsubscript mbox me pubdoi ismrmmeeting times pm leq geq "
         "ldots quad qquad enspace noindent").split()  # Commands the reader typesets.


def uncomment(text):
    return re.sub(r"(?<!\\)((?:\\\\)*)%.*", r"\1", re.sub(r"^[ \t]*%.*\n?", "", text, flags=re.M))


def arguments(text, i, count):
    """Skip [options] and return the next arguments."""
    result = []
    for _ in range(count):
        while m := OPTION.match(text, i):
            i = m.end()
        value, i = braced(text, i)
        if value is None:
            raise ValueError("A command misses an argument.")
        result.append(value)
    return result, i


def closing(text, env, i):
    """Start and end of the \\end{…} that belongs to the environment opened before i."""
    depth = 1
    for m in re.compile(r"\\(begin|end)\s*\{" + re.escape(env) + r"\}").finditer(text, i):
        depth += 1 if m[1] == "begin" else -1
        if not depth:
            return m.span()
    raise ValueError("Unclosed environment.")


def cut(text):
    """Rows of cells, split outside groups and nested tables."""
    rows, last, depth = [[]], 0, 0
    for m in TOKEN.finditer(text):
        token = m[0]
        if token.startswith("\\begin"):
            depth += 2  # The environment, and the brace around its name.
        elif token.startswith("\\end"):
            pass  # The brace opens as the environment closes.
        elif token in "{}":
            depth += 1 if token == "{" else -1
        elif not depth and (token == "&" or token.startswith((r"\\", r"\tabularnewline"))):
            rows[-1].append(text[last:m.start()])
            last = m.end()
            if token != "&":
                rows.append([])
    rows[-1].append(text[last:])
    return rows


SIGNS = ((r"\{(\\[a-z]+)\}", r"\1"), (r"\\mathrm\s*\{([A-Za-z]+)\}", r"\1"), (r"(?<=\d)\s*\^\s*(?:\\circ|\{\\circ\})", "°"),
         (r"\s*\\times\s*", " × "), (r"\\pm\s*", "±"), (r"\\geq?\s*", "≥ "), (r"\\leq?\s*", "≤ "), (r"\\approx\s*", "≈ "),
         (r"\\[,;]", " "), ("-", "−"))


def figures(math):
    """Plain numbers as text, so that all the digits of a table look alike. Other mathematics stays."""
    text = math.strip("$") if math[0] == "$" else math[2:-2]
    for command, sign in SIGNS:
        text = re.sub(command, sign, text)
    script = r"([\^_])(?:\{([\d−]+)\}|(\d))"
    if not re.search(r"\d", text) or not re.fullmatch(r"(?:[\d.,:+−×±≥≤≈°/()\[\]\s]|\\%)*", re.sub(script, "", text)):
        return math
    return re.sub(script, lambda m: r"\text%sscript{%s}" % ("super" if m[1] == "^" else "sub", m[2] or m[3]), text)


def width(length):
    """A LaTeX length in em of the table text."""
    m = re.fullmatch(r"\s*([\d.]*)\s*(\\(?:text|line|column)width|mm|cm|in|pt|em|ex)\s*", length)
    if not m:
        return 12
    return round(float(m[1] or 1) * {"mm": .26, "cm": 2.6, "in": 6.6, "pt": .09, "em": 1, "ex": .45}.get(m[2], 36), 1)


class Reader:
    """The author's own commands and image folders, as named in the preamble."""

    def __init__(self, project):
        self.project = project
        self.files = {}
        lines = manuscript.preambles(project)
        source = "\n".join(lines)
        self.own, self.columns = {}, {}
        for m in re.finditer(r"\\newcolumntype\s*\{(\w)\}\s*(?=\{)", source):
            self.columns[m[1]] = braced(source, m.end())[0]
        styled, symbols = manuscript.text_commands(lines), manuscript.notation(lines)
        for m in re.finditer(r"\\(?:re)?(?:new|provide)command\*?\s*(?:\{\\([A-Za-z]+)\}|\\([A-Za-z]+))\s*(?:\[(\d)\])?\s*(?=\{)", source):
            name = m[1] or m[2]
            try:
                body = braced(source, m.end())[0]
            except ValueError:
                continue
            words = re.sub(MATH, "", body, flags=re.S)
            # Symbols and the styles the reader knows stay as they are. It draws them like in a paragraph.
            if name not in styled and ("\\" + name not in symbols or "\\" not in words or
                                       re.search(r"\\(?:text|emph)", words) and r"\ensuremath" not in words):
                self.own[name] = int(m[3] or 0), body
        self.shown = {*SHOWN, *styled, *(name[1:] for name in symbols)}
        self.folders = []
        for main in manuscript.mains(project):
            home = posixpath.dirname(main)
            paths = re.search(r"\\graphicspath\s*\{((?:\s*\{[^{}]*\})+)\s*\}", source)
            for sub in ["", *re.findall(r"\{([^{}]*)\}", paths[1] if paths else "")]:
                folder = posixpath.normpath(posixpath.join(home, sub))
                if folder not in self.folders:
                    self.folders.append(folder)

    def expand(self, text, depth=0):
        """Replace the author's text commands. KaTeX knows the ones inside mathematics."""
        out, i = [], 0
        while m := WORD.search(text, i):
            out.append(text[i:m.start()])
            i = m.end()
            if m[1] not in self.own or depth > 8:
                out.append(m[0])
                continue
            count, body = self.own[m[1]]
            values, i = arguments(text, i, count)
            if not count:
                i = re.compile(r"\{\}|\s*").match(text, i).end()
            body = re.sub(r"#(\d)", lambda n: values[int(n[1])-1] if 0 < int(n[1]) <= count else "", body)
            out.append(self.expand(body, depth+1))
        return "".join(out) + text[i:]

    def locate(self, name):
        """An image inside the project, looked up where LaTeX would."""
        name = name.strip().strip('"')
        for folder in self.folders:
            path = posixpath.normpath(posixpath.join(folder, name))
            if not path.isprintable() or path.startswith(("/", "../")):
                continue
            for suffix in ("",) if path.lower().endswith(SUFFIXES) else SUFFIXES:
                try:
                    return path + suffix, measure(self.project, path + suffix)
                except (OSError, ValueError):
                    continue
        return None, None

    def image(self, name):
        path, size = self.locate(name)
        if not path:
            return {"missing": posixpath.basename(name)}
        if not size:
            return {"missing": posixpath.basename(path), "convert": True}
        key = hashlib.sha256(path.encode()).hexdigest()[:16]
        self.files[key] = path
        return dict(zip(("image", "version", "width", "height"), (key, *size)))

    def words(self, text, strict=False):
        """One run of text in the form the reader typesets. A new line is a line break."""
        while m := re.search(r"\\begin\s*\{(tabular)\}", text):  # A cell with two lines.
            a, b = closing(text, m[1], m.end())
            _, start = arguments(text, m.end(), 1)
            rows = cut(text[start:a])
            if any(len(row) > 1 for row in rows):
                raise ValueError("A table inside a table.")
            text = text[:m.start()] + r"\\".join(row[0] for row in rows if row[0].strip()) + text[b:]
        if re.search(r"\\(?:begin|end)\s*\{", text):
            raise ValueError("Unknown layout.")
        text = re.sub(r"\s*\n\s*", " ", text)
        out, i, depth = [], 0, 0
        while m := re.compile(MATH + r"|\\\\(?:\s*\[[^\]]*\])?|\\([A-Za-z]+)\*?|\\.|[{}]", re.S).search(text, i):
            out.append(text[i:m.start()])
            i, name = m.end(), m[1]
            if name in UNWRAP:
                values, i = arguments(text, i, UNWRAP[name] + 1)
                gray = name == "textcolor" and re.fullmatch(r"(?i)(\w\w)\1\1|(?:light|dark)?gr[ae]y(?:!\d+)?|black!\d+", values[0])
                text, i = (r"\textgray{%s}" if gray else "%s") % values[-1] + text[i:], 0
            elif name in DROP:
                i = re.compile(r"\s*").match(text, arguments(text, i, DROP[name])[1]).end()
            elif name in ("newline", "linebreak", "par") or m[0].startswith(r"\\"):
                out.append(" " if depth else "\n")
            elif m[0].startswith(("$", r"\(")):
                out.append(figures(m[0]))
            else:
                depth += (m[0] == "{") - (m[0] == "}")
                if strict and name and name not in self.shown and not name.lower().startswith(("text", "cite")):
                    raise ValueError("Unknown command.")
                out.append({"\\ ": " ", "\\@": "", "\\/": "", "\\-": ""}.get(m[0], m[0]))
        text = "".join(out) + text[i:]
        marks = {"---": "—", "--": "–", "``": "“", "''": "”", "`": "‘", "'": "’", "{,}": ",", "{}": ""}
        text = re.sub(MATH + r"|\\texttt\s*\{[^{}]*\}|\\href\s*\{[^{}]*\}|\\[A-Za-z]+\{\}|---?|``?|''?|\{,?\}",
                      lambda m: marks.get(m[0], m[0]), text, flags=re.S)
        text = re.sub(r"(^|[\s~(–—])\{([^{}]*)\}", r"\1\2", text)
        return "\n".join(" ".join(line.split()) for line in text.split("\n")).strip()

    def layout(self, spec, depth=0):
        """Alignment of each column, with a width in em where its text wraps."""
        result, i, align = [], 0, None
        if depth > 4:
            raise ValueError("Unknown column.")
        while i < len(spec):
            c = spec[i]
            i += 1
            if c in "lcrS":
                result.append((align or {"l": "left", "c": "center"}.get(c, "right"), 0))
                i = m.end() if c == "S" and (m := OPTION.match(spec, i)) else i
            elif c in "pmbX":
                if c != "X":
                    (length,), i = arguments(spec, i, 1)
                result.append((align or "left", 12 if c == "X" else width(length)))
            elif c in "wW":
                (side, _), i = arguments(spec, i, 2)
                result.append(({"l": "left", "c": "center"}.get(side.strip(), "right"), 0))
            elif c == "*":
                (count, inner), i = arguments(spec, i, 2)
                result += self.layout(inner, depth+1) * min(int(count), 40)
            elif c == ">":
                (code,), i = arguments(spec, i, 1)
                align = "center" if r"\centering" in code else "right" if r"\raggedleft" in code else align
                continue
            elif c in "<@!":
                _, i = arguments(spec, i, 1)
                continue
            elif c in self.columns:
                result += self.layout(self.columns[c], depth+1)
            elif not c.isspace() and c != "|":
                raise ValueError("Unknown column.")
            if not c.isspace():
                align = None
        return result

    def table(self, spec, body):
        columns = self.layout(spec)
        rows, head, rule, gap = [], 0, False, False
        for cells in cut(body):
            while m := RULE.match(cells[0]):
                cells[0] = cells[0][m.end():]
                if m[2]:  # A line under some columns belongs to the cells above it.
                    a, b, at = int(m[2]), int(m[3]), 1
                    for cell in rows[-1]["cells"] if rows else ():
                        if a <= at <= b:
                            cell["under"] = True
                        at += cell.get("span", 1)
                elif m[1] == "addlinespace":
                    gap = True
                elif m[1] in ("midrule", "hline") and rows:
                    head, rule = head or len(rows), bool(head)
            if len(cells) == 1 and not cells[0].strip():
                gap = True
                continue
            row, at = [], 0
            for text in cells:
                cell = {}
                if m := re.match(r"\s*\\multicolumn(?=\s*\{)", text):
                    (span, side, text), _ = arguments(text, m.end(), 3)
                    cell = {"span": min(int(span), 40), "align": self.layout(side)[0][0]}
                cell["text"] = self.words(text)
                row.append(cell)
                at += cell.get("span", 1)
            if at > len(columns):
                raise ValueError("More cells than columns.")
            rows.append({"cells": row, **({"rule": True} if rule else {}), **({"gap": True} if gap and rows else {})})
            rule = gap = False
        if not rows:
            raise ValueError("An empty table.")
        # LaTeX never wraps a plain column. On a narrow screen a long one has to.
        longest = [0] * len(columns)
        for row in rows:
            at = 0
            for cell in row["cells"]:
                if cell.get("span", 1) == 1:
                    plain = re.sub(r"\\[A-Za-z]+|[{}$\\^_]", "", cell["text"])
                    longest[at] = max(longest[at], *map(len, plain.split("\n")))
                at += cell.get("span", 1)
        return {"columns": [{"align": a, **({"wrap": round(min(w or 13, .55*n), 1)} if w or n > 26 else {})}
                            for (a, w), n in zip(columns, longest)],
                "head": 0 if head == len(rows) else head, "rows": rows}

    def read(self, text, strict=False):
        """The parts of a float in reading order: image, caption, table, list and text."""
        parts, start, i = [], 0, 0

        def flush(end):
            for piece in re.split(r"\n[ \t]*\n|\\par(?![A-Za-z])", text[start:end]):
                if piece := self.words(piece, strict):
                    parts.append({"text": piece})

        while m := STEP.search(text, i):
            flush(m.start())
            i, env, name = m.end(), m[2], m[3]
            if m[1] == "end":
                pass
            elif env in TABULAR:
                a, b = closing(text, env, i)
                *_, spec = (found := arguments(text, i, TABULAR[env] + 1))[0]
                parts.append({"table": self.table(spec, text[found[1]:a])})
                i = b
            elif env in ("enumerate", "itemize"):
                a, b = closing(text, env, i)
                items = re.split(r"\\item(?![A-Za-z])\s*(?:\[[^\]]*\])?", text[i:a])[1:]
                parts.append({"list": [self.words(item, strict) for item in items], "ordered": env == "enumerate"})
                i = b
            elif env in WRAPPER:
                i = arguments(text, i, WRAPPER[env])[1]
                while option := OPTION.match(text, i):
                    i = option.end()
            elif env:
                raise ValueError("Unknown environment.")
            else:
                values, i = arguments(text, i, 3 if name == "resizebox" else 1)
                if name == "includegraphics":
                    parts.append(self.image(values[0]))
                elif name == "caption":
                    parts.append({"caption": self.words(values[0])})
                elif name == "label":
                    parts.append({"label": values[0]})
                else:
                    parts += self.read(values[2], strict)
            start = i
        flush(len(text))
        return parts

    def labels(self, block):
        """The labels of an equation, one list for each of its lines."""
        text = uncomment(block["text"])
        m = re.search(r"\\begin\s*\{((?:align|gather)\*?)\}", text)
        lines = cut(text[m.end():closing(text, m[1], m.end())[0]]) if m else [[text]]
        return [re.findall(r"\\label\s*\{([^{}]+)\}", " ".join(line)) for line in lines]

    def show(self, block):
        """What the reader shows in place of one TeX block."""
        env, text = block["title"], self.expand(uncomment(block["text"]))
        m = re.match(r"\s*\\IfFileExists(?=\s*\{)", text)
        if m:
            (name, text, other), _ = arguments(text, m.end(), 3)
            if not self.locate(name)[0]:
                parts = self.read(text)
                # The build leaves this figure out. Show its caption and name the missing file.
                if any("missing" in p for p in parts):
                    return {"kind": "figure", "parts": [p for p in parts if "text" not in p]}
                text = other
            return {"kind": "figure", "parts": self.read(text)}
        kind = next((k for k in ("figure", "table") if k in env and env in WRAPPER), None)
        if kind or env in TABULAR or env in WRAPPER:
            return {"kind": kind or "table", "parts": self.read(text)}
        if env in ("enumerate", "itemize"):
            return {"kind": "list", "parts": self.read(text, True)}
        # Any other environment is a titled box, as long as the reader knows everything in it.
        start = re.match(r"\s*\\begin\s*\{[^}]*\}", text).end()
        name = OPTION.match(text, start)
        title, start = braced(text, name.end() if name else start)
        return {"kind": "box", "title": self.words(title or (name and name[1]) or env.rstrip("*").capitalize(), True),
                "parts": self.read(text[start:closing(text, env, start)[0]], True)}


def drawn(reader, env, text):
    """How the page shows this source. The browser draws equations itself, but not their numbers."""
    try:
        block = dict(title=env, text=text)
        if re.fullmatch(r"(?:equation|align|gather|subequations)\*?", env):
            return dict(labels=reader.labels(block))
        return dict(view=reader.show(block))
    except (ValueError, AttributeError, IndexError, RecursionError):
        return {}  # The reader shows the source.


def attach(project, chapters):
    """Add what to show to every figure, table and box, and to every equation the numbers of its lines."""
    reader = Reader(project)
    for ch in chapters:
        for block in ch["blocks"]:
            if block["kind"] == "tex" and not re.match(r"\s*\\(?:newcommand|providecommand)\b", block["text"]) or "source" in block:
                block.update(drawn(reader, block.get("source") or block["title"], block["text"]))
    FILES[str(project)] = reader.files
    return chapters


def redraw(project, sources):
    """The same for sources that the author or a model changed, by their text."""
    reader = Reader(project) if sources else None
    result = {text: drawn(reader, env, text) for env, text in sources}
    if sources:
        FILES.setdefault(str(project), {}).update(reader.files)
    return result


def content(project, path):
    """A regular image file inside the project, without following links out of it."""
    sub, _, name = path.rpartition("/")
    with passage.folder(project, sub) as fd:
        file = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=fd)
        with os.fdopen(file, "rb") as stream:
            info = os.fstat(file)
            if not stat.S_ISREG(info.st_mode) or info.st_size > LIMIT:
                raise ValueError("Choose an image file up to 40 MB.")
            return stream.read(LIMIT), f"{info.st_mtime_ns:x}-{info.st_size:x}"


def pdfium():
    """The optional converter, from its own folder or the system. None when it is not installed."""
    if "pypdfium2" not in sys.modules:
        extra = [str(LIBRARY)] if LIBRARY else []
        sys.path[:0] = extra
        try:
            import pypdfium2
        except (ImportError, OSError):
            return None
        finally:
            for path in extra:
                sys.path.remove(path)
    return sys.modules["pypdfium2"]


def measure(project, path):
    """Version, width and height of an image. None if this computer cannot convert it."""
    sub, _, name = path.rpartition("/")
    with passage.folder(project, sub) as fd:
        info = os.stat(name, dir_fd=fd, follow_symlinks=False)
    version, key = f"{info.st_mtime_ns:x}-{info.st_size:x}", (str(project), path)
    if key not in SIZES or SIZES[key][0] != version:
        data, version = content(project, path)
        if data[:1024].find(b"%PDF-") >= 0:
            library = pdfium()
            if not library:
                return None
            try:
                with PDFIUM:
                    document = library.PdfDocument(data)
                    size = [round(n * PRINT) for n in document[0].get_size()]
                    document.close()
            except library.PdfiumError as reason:
                raise ValueError("Cannot open this PDF.") from reason
        else:
            size = pixels(data)
        if min(size) < 1:
            raise ValueError("An empty image.")
        SIZES[key] = version, *size
    return SIZES[key]


def pixels(data):
    if data.startswith(b"\x89PNG\r\n\x1a\n") and len(data) > 24:
        return struct.unpack(">II", data[16:24])
    i = 2
    while data.startswith(b"\xff\xd8") and i + 9 < len(data) and data[i] == 0xff:
        if 0xc0 <= data[i+1] <= 0xcf and data[i+1] not in (0xc4, 0xc8, 0xcc):
            return struct.unpack(">HH", data[i+5:i+9])[::-1]
        i += 2 + int.from_bytes(data[i+2:i+4], "big")
    raise ValueError("Only PDF, PNG and JPEG images can be shown.")


def png(bitmap):
    rows, line = bytes(bitmap.buffer), bitmap.width * bitmap.n_channels
    data = b"".join(b"\0" + rows[y:y+line] for y in range(0, bitmap.stride * bitmap.height, bitmap.stride))
    header = struct.pack(">IIBBBBB", bitmap.width, bitmap.height, 8, {1: 0, 3: 2, 4: 6}[bitmap.n_channels], 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + b"".join(
        struct.pack(">I", len(part)) + name + part + struct.pack(">I", zlib.crc32(name + part))
        for name, part in ((b"IHDR", header), (b"IDAT", zlib.compress(data, 6)), (b"IEND", b"")))


def picture(project, key, large=False):
    """Type and bytes of an image that the manuscript includes. A PDF becomes a PNG of its first page."""
    if key not in FILES.get(str(project), {}):  # After a restart, an open page still asks for its images.
        attach(project, manuscript.load(project))
    path = FILES[str(project)].get(key)
    if not path:
        raise ValueError("This figure is no longer in the manuscript.")
    data, _ = content(project, path)
    if data.startswith((b"\x89PNG\r\n\x1a\n", b"\xff\xd8")):
        return "image/png" if data[0] == 0x89 else "image/jpeg", data
    library = pdfium()
    if not library:
        raise ValueError("Install pypdfium2 to show PDF figures.")
    with PDFIUM:
        document = library.PdfDocument(data)
        try:
            w, h = document[0].get_size()
            scale = min(3000/w, 4200/h) if large else min(1600/w, 2400/h)
            bitmap = document[0].render(scale=scale, rev_byteorder=True)
            result = png(bitmap)
            bitmap.close()
        finally:
            document.close()
    return "image/png", result
