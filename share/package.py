"""Publish a standalone ZIP and keep each distinct release under archive/releases."""
import os
import shutil
import tempfile
from datetime import date
from itertools import count
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

FILES = (
    "README.md", "LICENSE", "start.sh", "Start Roundtable.bat", "win_native.py", "roundtable.py", "gemini_provider.py",
    "journal.py", "passage.py", "comments.py", "floats.py", "local_process.py", "tests/__init__.py", "tests/test_roundtable.py",
    "tests/test_windows.py",
    "languages/__init__.py", "languages/eld-2.0.3.json.gz", "languages/NOTICE.txt", "languages/LICENSE.txt",
    "tests/browser_test.py", *(f"tests/browser/{name}.js" for name in ("common", "page", "chat", "reader", "review", "changes", "comments", "edit")),
    "web/index.html", "web/style.css", "web/app.js", "web/reader.js", "web/comments.js", "manuscript.py",
    "web/math.js", "web/katex-0.16.47.min.js", "web/katex-LICENSE.txt",
    "web/XCharter-Math.woff2", "web/XCharter-Math-LICENSE.txt",
    "web/apple-touch-icon.png", "web/apple-touch-icon-light.png",
    "web/providers/grok.svg", "web/providers/qwen.svg", "web/providers/deepseek.svg", "web/providers/NOTICE.txt",
)


def build(root):
    root = root.resolve()
    releases = root / "archive" / "releases"
    latest = root / "Roundtable-latest.zip"
    if releases.resolve() != releases or latest.is_symlink():
        raise ValueError("Check the output paths for symbolic links.")
    releases.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=root) as tmp:
        draft = Path(tmp) / "release.zip"
        with ZipFile(draft, "w", compression=ZIP_DEFLATED) as archive:
            for name in FILES:
                source = root / name
                if source.resolve() != source or not source.is_file():
                    raise ValueError("Expected a regular file at " + name)
                archive.write(source, "roundtable/" + name)
        with ZipFile(draft) as archive:
            if archive.testzip() is not None:
                raise ValueError("ZIP verification failed.")

        payload = draft.read_bytes()
        stamp = date.today().strftime("%Y.%m.%d")
        for revision in count(1):
            suffix = "" if revision == 1 else f"-r{revision}"
            version = releases / f"Roundtable-{stamp}{suffix}.zip"
            try:
                os.link(draft, version)  # Atomic, never overwrite a release.
            except FileExistsError:
                if version.is_symlink() or version.read_bytes() != payload:
                    continue
            break
        # A normal copy works across Windows and WSL. Editing it cannot change the archive.
        if not latest.is_file() or latest.read_bytes() != payload:
            shutil.copyfile(draft, Path(tmp) / latest.name).replace(latest)
    return version, latest


if __name__ == "__main__":
    print(*build(Path(__file__).resolve().parents[1]), sep="\n")
