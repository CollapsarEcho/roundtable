"""Local language hints for manuscript actions. No chat excerpts go to a blind reader."""
import gzip
import json
import re
import unicodedata
from collections import Counter
from functools import lru_cache
from pathlib import Path


@lru_cache(maxsize=1)
def profiles():
    # ELD 2.0.3, Copyright 2023 Nito T.M. See NOTICE.txt for the data conversion.
    with gzip.open(Path(__file__).with_name("eld-2.0.3.json.gz"), "rt", encoding="ascii") as f:
        return json.load(f)


def detect(text):
    """Return a language code, or no vote when the text gives too little evidence."""
    # Quotes from the paper, equations and code often have a different language.
    text = re.sub(r'(?ms)^[ \t]*>[^\n]*|```.*?```|`[^`]*`|“[^”]*”|"[^"]*"|\$[^$]*\$|https?://\S+', " ", text[:4000])
    text = unicodedata.normalize("NFC", text)
    if re.search(r"[\u3041-\u3096\u30a1-\u30fa]", text):
        return "ja"
    if re.search(r"[\uac00-\ud7a3]", text):
        return "ko"
    if len(re.findall(r"[\u3400-\u9fff]", text)) >= 2:
        return "zh"
    if sum(c.isalpha() for c in text) < 6:
        return None

    # Match the word boundaries and four-byte windows in the offline profile.
    clean = "".join(c if c.isalpha() or unicodedata.category(c).startswith("M") else " " for c in text[:1000])
    grams = set()
    for word in clean.lower().split():
        raw = word.encode()[:70]
        for i in range(0, len(raw) - 4, 3):
            grams.add((b"" if i else b" ") + raw[i:i+4])
        grams.add((b" " if len(raw) <= 4 else b"") + raw[-4:] + b" ")
    scores = Counter()
    table = profiles()
    for gram in grams:
        scores.update(table.get(gram.hex(), {}))
    best = scores.most_common(2)
    if best and best[0][1] >= 180 and (len(best) == 1 or best[0][1] > best[1][1] * 1.05):
        return best[0][0]


def fallback(locale):
    """Only a browser language tag may enter the prompt, never arbitrary client text."""
    return locale if isinstance(locale, str) and re.fullmatch(r"[a-zA-Z]{2,3}(?:-[a-zA-Z]{4})?(?:-[a-zA-Z]{2}|-\d{3})?", locale) else "en"
