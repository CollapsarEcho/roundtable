"use strict";

// Lazy, same-origin KaTeX with native MathML. Every preview retains its exact
// source so selection, comparison and handoff continue to operate on TeX.
const notation = (() => {
  let loading, commands = {}, expanding = 0, macros = {}, citations = {}, crossrefs = {};
  const defaults = {
    "\\ensuremath":"{#1}", "\\symup":"\\mathrm{#1}", "\\symbfit":"\\boldsymbol{#1}",
    "\\symbf":"\\mathbf{#1}", "\\symbfup":"\\mathbf{#1}", "\\symcal":"\\mathcal{#1}", "\\symbb":"\\mathbb{#1}"
  };
  const symbols = {
    "\\%":"%", "\\&":"&", "\\_":"_", "\\#":"#", "\\$":"$", "\\,":"\u2009", "\\{":"{", "\\}":"}",
    "\\textdagger":"†", "\\textmu":"µ", "\\textdegree":"°", "\\times":"×",
    "\\pm":"±", "\\leq":"≤", "\\geq":"≥", "\\ldots":"…", "\\noindent":"",
    "\\textpm":"±", "\\texttimes":"×", "\\textendash":"–", "\\textemdash":"—",
    "\\textless":"<", "\\textgreater":">", "\\textbackslash":"\\", "\\textasciitilde":"~",
    "\\textbullet":"•", "\\enspace":"\u2002", "\\newline":" ", "\\par":"", "\\smallskip":"", "\\medskip":"", "\\bigskip":"", "--":"–", "---":"—", "\\quad":"\u2003", "\\qquad":"\u2003\u2003"
  };

  function load() {
    if (window.katex) return Promise.resolve();
    if (!loading) loading = new Promise(resolve => {
      // Start the font with KaTeX, before the first manuscript layout. A missing
      // font must never block reading or replace a valid expression with TeX.
      document.fonts.load('1em "XCharter Math"').catch(() => {});
      const script = document.createElement("script");
      script.src = "/katex-0.16.47.min.js";
      script.onload = () => resolve();
      script.onerror = () => { loading = null; resolve(); };
      document.head.append(script);
    });
    return loading;
  }

  function configure({commands:own = {}, macros:defs = {}, citations:labels = {}, crossrefs:refs = {}} = {}) {
    macros = defs;
    citations = labels;
    crossrefs = refs;
    commands = own;
    // The manuscript's own text commands, as named in its preamble.
    const names = Object.keys(own);
    atom = pattern(names.length ? ["\\\\(?<own>" + names.join("|") + ")\\s*\\{(?<ownText>" + field + ")\\}"] : []);
  }

  // Bounded TeX delimiters. A bare currency sign or escaped dollar stays text.
  const formula = /(?<!\\)\$\$(?:\\.|[^\\$]){1,8192}\$\$|(?<!\\)\$(?![\s$])(?:\\.|[^\\$]){1,4096}(?<!\s)\$|\\\([\s\S]{1,4096}?\\\)|\\\[[\s\S]{1,8192}?\\\]/g;
  const command = /\\(textsuperscript|textsubscript|eqref|ref)\*?\s*\{([^{}\n]{1,160})\}/;
  const styles = {textbf:"strong", textit:"i", emph:"em", texttt:"code", me:"strong", mbox:"span", pubdoi:"span", textgray:"small", url:"span", paragraph:"strong", subsubsection:"strong"};
  // Match a whole argument, including escaped braces and nested commands.
  // Limit nesting so malformed input stays literal without unbounded recursion.
  function argument(depth) {
    const nested = depth ? "|\\{" + argument(depth-1) + "\\}" : "";
    return "(?:[^{}\\\\]|\\\\[\\s\\S]" + nested + ")*";
  }
  const field = argument(5);
  const caption = new RegExp("\\\\caption\\*?\\s*(?:\\[[^\\]]*\\]\\s*)?\\{(" + field + ")\\}");
  const styled = new RegExp("\\\\(?<style>" + Object.keys(styles).join("|") + ")\\s*\\{(?<body>" + field + ")\\}");
  const cite = /\\(?<method>[Cc]itet|[Cc]itep|[Tt]extcite|[Pp]arencite|[Cc]iteauthor|citeyearpar|citeyear|cite)(?:\[(?<note>[^\]\n]*)\])?(?:\[(?<post>[^\]\n]*)\])?\s*\{(?<cite>[^{}]*)\}/;
  const record = new RegExp("^(\\s*\\\\(?:pubentry(?:\\[\\*\\])?|contributionblock)\\s*\\{)(" + field +
    ")(\\}\\s*\\{)(" + field + ")(?:(\\}\\s*\\{)(" + field + "))?(\\}\\s*)$");
  const meeting = /\\ismrmmeeting\{(?<meeting>\d{4})\}/;
  const href = new RegExp("\\\\href\\{[^{}\\n]*\\}\\{(?<linkText>" + field + ")\\}");
  const group = /(?<![\\\w])\{(?<literal>[a-zA-Z0-9]+)\}|\{\\"(?<umlaut>[a-zA-Z])\}/;
  const endGroup = /(?<endGroup>\\par\s*\\end(?:group|\{samepage\})(?:\s*\\(?:small|med|big)skip)?)(?=\s*$)/;
  const display = /\\begin\{(?<display>(?:equation|align|gather)\*?)\}[\s\S]*?\\end\{\k<display>\}/; // One that was just written into the text.
  const pattern = extra => new RegExp([...[formula, command, styled, cite, meeting, href, group, endGroup, display].map(r=>r.source),
    ...extra, /\\(?:[a-zA-Z]+(?:\{\})?|[%&#_$,{}])|~|(?<!-)---?(?!-)/.source].join("|"),"g");
  let atom = pattern([]);

  function clean(raw) {
    return raw.trim()
      .replace(/^\$\$([\s\S]*)\$\$$|^\$([\s\S]*)\$$|^\\\(([\s\S]*)\\\)$|^\\\[([\s\S]*)\\\]$/, "$1$2$3$4")
      .replace(/(?<!\\)%[^\n]*/g,"").replace(/\^\s*(?:\\circ(?![a-zA-Z])|\{\s*\\circ\s*\})/g,"\\degree ")
      .replace(/\\(?:begin|end)\{(?:equation\*?|subequations)\}|\\label\s*\{[^{}]*\}|\\(?:nonumber|notag)\b/g,"")
      .replace(/\\(begin|end)\{(align|gather)\*?\}/g, (_,op,env) =>
        "\\" + op + "{" + (env === "align" ? "aligned" : "gathered") + "}");
  }

  // Lines with their own numbers carry them in a last column, so that both stay level.
  function numberLines(table, numbers) {
    const add = (row, text) => {
      const cell = document.createElementNS("http://www.w3.org/1998/Math/MathML","mtd");
      const label = document.createElementNS(cell.namespaceURI,"mtext");
      label.textContent = text;
      cell.append(label);
      row.append(cell);
      return cell;
    };
    const rows = [...table.children], width = Math.max(...rows.map(row => row.children.length));
    const sides = (table.getAttribute("columnalign") || "center").split(" ");
    while (sides.length < width) sides.push(sides.at(-1));
    table.setAttribute("columnalign",["left",...sides.slice(0,width),"right"].join(" "));
    rows.forEach((row,i) => {
      while (row.children.length < width) add(row,"");
      add(row,numbers[i] || "").setAttribute("class","equation-number");
      row.prepend(document.createElementNS(row.namespaceURI,"mtd")); // As wide as the numbers, so the lines stay centred.
    });
  }

  // Some engines treat styled identifiers as plain italic variables. Use the
  // corresponding Unicode math glyphs in the preview only. TeX stays on data-tex.
  const latin = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
  const greek = "ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡϴΣΤΥΦΧΨΩ∇αβγδεζηθικλμνξοπρςστυφχψω∂ϵϑϰϕϱϖ";
  const digits = "0123456789";
  const alphabet = (letters,base) => Object.fromEntries([...letters].map((c,i) => [c,String.fromCodePoint(base+i)]));
  const variants = {
    bold: {...alphabet(latin,0x1d400),...alphabet(greek,0x1d6a8),...alphabet(digits,0x1d7ce)},
    "bold-italic": {...alphabet(latin,0x1d468),...alphabet(greek,0x1d71c)},
    "double-struck": {...alphabet(latin,0x1d538),...alphabet(digits,0x1d7d8),C:"ℂ",H:"ℍ",N:"ℕ",P:"ℙ",Q:"ℚ",R:"ℝ",Z:"ℤ"},
    script: {...alphabet(latin,0x1d49c),B:"ℬ",E:"ℰ",F:"ℱ",H:"ℋ",I:"ℐ",L:"ℒ",M:"ℳ",R:"ℛ",e:"ℯ",g:"ℊ",o:"ℴ"}
  };
  function setAlphabets(math) {
    for (const token of math.querySelectorAll("mi[mathvariant],mn[mathvariant]")) {
      const map = variants[token.getAttribute("mathvariant")];
      if (!map) continue;
      const letters = [...token.textContent];
      if (!letters.every(c => map[c])) continue;
      token.textContent = letters.map(c => map[c]).join("");
      token.setAttribute("mathvariant","normal");
    }
  }

  function render(raw, block = false, expression = raw, numbers = []) {
    const node = el("span",{class:"tex-preview" + (block ? " tex-display" : ""),"data-tex":raw,title:raw}, raw);
    const defs = macros;
    function draw() {
      if (!window.katex || expression.length > 12000) return;
      try {
        const host = document.createElement("span");
        window.katex.render(clean(expression),host,{
          displayMode:block, output:"mathml", throwOnError:true, trust:false,
          strict:"error", maxSize:10, maxExpand:500, macros:{...defaults,...defs}
        });
        const math = host.querySelector("math");
        if (!math) return;
        // The original, including delimiters, is already on the wrapper.
        math.querySelector("annotation")?.remove();
        setAlphabets(math);
        // WebKit can drop the accent or draw it through the top of a capital.
        // Keep the MathML structure, including the distinction between bar and overline.
        for (const bar of math.querySelectorAll("mover > mo:last-child")) {
          if (bar.textContent === "ˉ") {
            bar.textContent = "¯";
            bar.classList.add("math-bar");
          } else if (bar.textContent === "‾") bar.parentElement.classList.add("math-overline");
        }
        for (const sup of math.querySelectorAll(":is(msup,msubsup) > :last-child"))
          if (/^′+$/.test(sup.textContent)) sup.classList.add("math-prime");
        if (numbers.some(Boolean)) {
          const table = math.querySelector("mtable");
          numberLines(table,numbers);
          math.replaceChildren(table); // Without the wrappers it can take the full width.
          node.classList.add("numbered");
        }
        // Safari ignores the attribute that lines the rows up at their equals signs.
        for (const table of math.querySelectorAll("mtable[columnalign]")) {
          const sides = table.getAttribute("columnalign").split(" ");
          for (const row of table.children) [...row.children].forEach((cell,i) => cell.style.textAlign = sides[i] || sides.at(-1));
        }
        node.replaceChildren(math);
      } catch {
        node.classList.add("tex-fallback");
      }
    }
    if (window.katex) draw();
    else load().then(draw);
    return node;
  }

  function inline(raw) {
    return render(raw,raw.startsWith("$$") || raw.startsWith("\\["));
  }

  function citation(raw, {method,cite,note,post}) {
    const keys = cite.split(",").map(k => k.trim());
    const kind = method.toLowerCase();
    const bracket = ["citep","parencite","cite"].includes(kind);
    const attrs = {"data-tex":raw,title:raw};
    if (!keys.every(k => Object.hasOwn(citations,k))) {
      // A key cannot tell us the author list. Keep unresolved textual citations literal.
      if (!bracket || note != null) return el("span",attrs,raw);
      const short = keys.map(k => k.replace(/^([a-z]+)(\d{4}).*/i,"$1 $2"));
      return el("span",{...attrs,class:"book-cite"},"[" + short.join(", ") + "]");
    }
    const prefix = post != null && note ? note+" " : "";
    const suffix = (post ?? note) ? ", "+(post ?? note) : "";
    const labels = keys.map(k => {
      const [author,year] = citations[k];
      if (kind === "citeauthor") return author;
      if (kind === "citeyear") return year;
      if (kind === "citeyearpar") return "(" + year + ")";
      if (bracket) return author + " " + year;
      return author + " (" + prefix + year + suffix + ")";
    });
    const label = bracket ? "(" + prefix + labels.join("; ") + suffix + ")" : labels.join(", ");
    return el("span",{...attrs,class:bracket ? "book-cite" : ""},label.replaceAll("~","\u00a0"));
  }

  function reference(key) {
    return key && Object.hasOwn(crossrefs,key) ? crossrefs[key] : "";
  }

  function sourceSummary(title,text) {
    const type = /^(figure|table)\*?$/.exec(title)?.[1];
    const number = type && reference(text.match(/\\label\s*\{([^{}]+)\}/)?.[1]);
    const label = number ? (type === "figure" ? "Figure " : "Table ") + number : title;
    const body = caption.exec(text)?.[1].replace(/\s+/g," ").trim();
    if (!body) return [label + (title === "TeX" ? "" : " · TeX")];
    const preview = excerpt(body,140);
    return [label + " · ",...parts(preview),preview.length < body.length ? "…" : ""];
  }

  function recordMatch(text) {
    const match = record.exec(text);
    if (match && match[1].includes("\\pubentry") === (match[5] != null)) return match;
  }

  // Keep the command and separators in the selection map. Only the arguments are visible.
  function publication(match, previous, compare) {
    const contribution = match[1].includes("\\contributionblock");
    const node = el("span",{class:contribution ? "contribution" : "publication","data-format":""});
    for (let i=1; i<match.length; i++) {
      const text = match[i];
      if (text == null) continue;
      if (i%2) node.append(el("span",{"data-tex":text}));
      else {
        const content = el(i===2 ? "strong" : "span",{class:"pub-field"});
        if (i===2 && match[1].includes("[*]")) content.append(el("sup",{"data-tex":""},"* "));
        if (previous && previous[i] !== text) content.append(compare(previous[i],text,true));
        else content.append(...parts(text,true));
        node.append(content);
      }
    }
    return node;
  }

  function parts(text, inRecord = false, code = false) {
    const entry = recordMatch(text);
    if (entry) return [publication(entry)];
    const result = [];
    let last = 0;
    for (const m of text.matchAll(atom)) {
      const raw = m[0], key = raw.replace(/\{\}$/,"");
      let piece;
      if (code && raw[0] === "-") continue; // --option
      if (raw.startsWith("$") || raw.startsWith("\\(") || raw.startsWith("\\[")) piece = inline(raw);
      else if (m.groups.display) piece = render(raw,true);
      else if (m.groups.style) {
        // Keep the invisible delimiters separate so a word inside remains selectable.
        const open = raw.slice(0,raw.indexOf("{")+1);
        piece = el(styles[m.groups.style],{"data-format":""},el("span",{"data-tex":open}),
          ...parts(m.groups.body,inRecord,m.groups.style === "texttt"),el("span",{"data-tex":"}"}));
      } else if (m.groups.own) {
        const [style,before,after] = commands[m.groups.own], body = m.groups.ownText;
        piece = style === "ref" ? el("span",{"data-tex":raw,title:raw},before + (reference(body) || "[" + body + "]") + after) :
          el(style,{"data-format":""},el("span",{"data-tex":raw.slice(0,raw.indexOf("{")+1)},before),
            ...parts(body,inRecord),el("span",{"data-tex":"}"},after));
      } else if (m.groups.cite !== undefined) {
        piece = citation(raw,m.groups);
      } else if (m.groups.linkText !== undefined) {
        piece = el("span",{"data-tex":raw},...parts(m.groups.linkText,inRecord));
      } else if (m.groups.meeting) {
        piece = el("em",{"data-tex":raw},m.groups.meeting + " ISMRM & ISMRT Annual Meeting & Exhibition");
      } else if (inRecord && m.groups.literal) {
        piece = el("span",{"data-tex":raw},m.groups.literal);
      } else if (m.groups.umlaut) {
        piece = el("span",{"data-tex":raw},(m.groups.umlaut + "\u0308").normalize());
      } else if (m.groups.endGroup) {
        piece = el("span",{"data-tex":raw});
      } else if (m[1] === "ref" || m[1] === "eqref") {
        const number = reference(m[2]);
        const label = number && m[1] === "eqref" ? "(" + number + ")" : number;
        piece = el("span",{"data-tex":raw,title:raw},label || "[" + m[2] + "]");
      } else if (m[1]) {
        const label = Object.hasOwn(symbols,m[2]) ? symbols[m[2]] : m[2];
        piece = el(m[1] === "textsuperscript" ? "sup" : "sub",{"data-tex":raw},label);
      } else if (Object.hasOwn(macros,key) && macros[key].includes("$") && expanding < 3) {
        // Text with some mathematics in it, such as a unit.
        expanding++;
        try { piece = el("span",{"data-tex":raw,title:raw},...parts(macros[key])); }
        finally { expanding--; }
      } else if (Object.hasOwn(macros,key) && !macros[key].includes("#")) piece = render(raw,false,key);
      else if (raw === "~" || Object.hasOwn(symbols,key))
        piece = el("span",{"data-tex":raw},raw === "~" ? "\u00a0" : symbols[key]);
      else continue;
      if (last < m.index) result.push(text.slice(last,m.index));
      result.push(piece);
      last = m.index + raw.length;
    }
    if (last < text.length) result.push(text.slice(last));
    return result;
  }

  // Avoid exposing a half-cut command in a short selection or reading preview.
  function excerpt(text,limit) {
    if (text.length <= limit) return text;
    const entry = recordMatch(text);
    if (entry) text = entry.filter((s,i) => i && !(i%2) && s).join(" ");
    for (const m of text.matchAll(atom)) {
      if (m.index >= limit) break;
      const end = m.index + m[0].length;
      if (end > limit) return text.slice(0,end);
    }
    return text.slice(0,limit);
  }

  // Keep the markup balanced across diff runs. Compare matching styles inside.
  function styleDiff(left,right,compare) {
    const old = recordMatch(left), next = recordMatch(right);
    if (old && next && old[1] === next[1] && !!old[5] === !!next[5])
      return publication(next,old,compare);
    const a = styled.exec(left), b = styled.exec(right);
    if (a?.[0] === left && b?.[0] === right && a.groups.style === b.groups.style &&
        left.slice(0,left.indexOf("{")) === right.slice(0,right.indexOf("{"))) {
      return el(styles[a.groups.style],{},compare(a.groups.body,b.groups.body));
    }
  }

  // Keep formulae atomic in the word diff, even when only a subscript changed.
  function words(text) {
    if (recordMatch(text)) return [text];
    const result = [];
    const plain = s => result.push(...(s.match(/[ \t]*[a-zA-Z0-9]+|[ \t]*[^\s]|\s+/gu) || []));
    let last = 0;
    for (const m of text.matchAll(atom)) {
      plain(text.slice(last,m.index));
      result.push(m[0]);
      last = m.index + m[0].length;
    }
    plain(text.slice(last));
    return result;
  }

  function rawText(fragment) {
    for (const node of fragment.querySelectorAll("[data-tex]")) node.replaceWith(node.dataset.tex);
    return fragment.textContent;
  }

  function selection(container, source, selected) {
    const range = selected.cloneRange();
    const fieldAt = n => (n.nodeType === 1 ? n : n.parentElement)?.closest(".pub-field");
    if (fieldAt(range.startContainer) !== fieldAt(range.endContainer)) return;
    // Formulae are atomic. If a selection crosses a formatting boundary, include
    // both delimiters so replacing it cannot strand a closing or opening brace.
    function token(n,other) {
      const element = n.nodeType === 1 ? n : n.parentElement;
      let end = element.closest("[data-tex]");
      for (let group = element.closest("[data-format]"); group && !group.contains(other);
           group = group.parentElement?.closest("[data-format]")) end = group;
      return end;
    }
    const first = token(range.startContainer,range.endContainer), last = token(range.endContainer,range.startContainer);
    if (first) range.setStartBefore(first);
    if (last) range.setEndAfter(last);
    if (!container.contains(range.commonAncestorContainer) || rawText(container.cloneNode(true)) !== source) return;
    const prefix = range.cloneRange();
    prefix.selectNodeContents(container);
    prefix.setEnd(range.startContainer,range.startOffset);
    const text = rawText(range.cloneContents());
    if (!text.trim()) return;
    const start = [...rawText(prefix.cloneContents())].length;
    return {span:[start,start+[...text].length],text};
  }

  // The way back: from a place in the TeX source to the same words on the page. Formulae count as a whole.
  function range(container, source, [from,to]) {
    if (rawText(container.cloneNode(true)) !== source) return null;
    const found = document.createRange();
    let at = 0, started = false, done = false;
    (function visit(parent) {
      for (const node of parent.childNodes) {
        if (done) return;
        const tex = node.nodeType === 1 ? node.getAttribute("data-tex") : null;
        if (node.nodeType === 1 && tex == null) { visit(node); continue; }
        const size = tex == null ? node.length : tex.length;
        if (!started && at+size > from) {
          started = true;
          if (tex == null) found.setStart(node,from-at);
          else found.setStartBefore(node);
        }
        if (started && at+size >= to) {
          done = true;
          if (tex == null) found.setEnd(node,to-at);
          else found.setEndAfter(node);
        }
        at += size;
      }
    })(container);
    return done ? found : null;
  }
  return {load,configure,reference,formula,styled,inline,parts,sourceSummary,excerpt,words,styleDiff,render,selection,range};
})();
