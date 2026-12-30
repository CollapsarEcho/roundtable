"""Verify publication without writing into the real release directory."""
import gzip
import os
import re
import shutil
import socket
import subprocess
import tempfile
import time
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path
from zipfile import ZipFile

from share.package import FILES, build


class Package(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        for name in (*FILES, "archive/legacy/history.md", "demo/plans/private.md",
                     "GUIDE.zh.md", "service.sh", "web/avatar.png", "profile.json", "access-code"):
            source = self.root / name
            source.parent.mkdir(parents=True, exist_ok=True)
            source.write_text(name)

    def test_share_files_have_no_personal_profile(self):
        project = Path(__file__).resolve().parents[1]
        self.assertEqual({name for name in FILES if name.endswith(".png")},
                         {"web/apple-touch-icon.png", "web/apple-touch-icon-light.png"})
        self.assertNotIn("profile.json", FILES)
        self.assertEqual([name for name in FILES if name.endswith(".woff2")], ["web/XCharter-Math.woff2"])
        for name in FILES:
            if not name.endswith((".png", ".woff2")):
                with self.subTest(name=name):
                    data = (project / name).read_bytes()
                    if name.endswith(".json.gz"):
                        data = gzip.decompress(data)
                    self.assertNotRegex(data.decode("utf-8"), r"(?i)collapsar(?!echo/roundtable)|\bYJY\b")

    def test_bundled_provider_icons(self):
        project = Path(__file__).resolve().parents[1]
        self.assertIn("web/providers/NOTICE.txt", FILES)
        for name in ("Grok", "Qwen", "DeepSeek"):
            path = f"web/providers/{name.lower()}.svg"
            with self.subTest(name=name):
                self.assertIn(path, FILES)
                svg = ET.parse(project / path).getroot()
                self.assertEqual(svg.get("viewBox"), "0 0 24 24")
                self.assertEqual(svg.get("fill"), "currentColor")
                self.assertEqual(svg.findtext("{*}title"), name)
                self.assertEqual([node.tag.rsplit("}", 1)[-1] for node in svg], ["title", "path"])
                self.assertRegex(svg.find("{*}path").get("d"), r"^[Mm][MmZzLlHhVvCcSsQqTtAa0-9., +\-]+$")

    def test_distinct_releases_and_independent_latest(self):
        first, latest = build(self.root)
        original = first.read_bytes()
        self.assertEqual(original, latest.read_bytes())
        self.assertFalse(first.samefile(latest))
        self.assertEqual((first, latest), build(self.root))
        with ZipFile(latest) as archive:
            self.assertEqual({archive.read(n).decode() for n in archive.namelist()}, set(FILES))
            self.assertEqual(archive.read("roundtable/README.md"), b"README.md")
            self.assertEqual(archive.read("roundtable/start.sh"), b"start.sh")
        (self.root / "web/app.js").write_text("new version")
        second, _ = build(self.root)
        self.assertNotEqual(first, second)
        self.assertEqual(original, first.read_bytes())
        self.assertEqual(second.read_bytes(), latest.read_bytes())
        self.assertEqual(set(first.parent.glob("*.zip")), {first, second})
        self.assertEqual(list(self.root.glob("*.zip")), [latest])

    def test_broken_input_does_not_replace_the_last_package(self):
        first, latest = build(self.root)
        file = self.root / "README.md"
        file.rename(file.with_suffix(".old"))
        with self.assertRaises(ValueError):
            build(self.root)
        file.symlink_to(self.root / "access-code")
        with self.assertRaises(ValueError):
            build(self.root)
        self.assertEqual(first.read_bytes(), latest.read_bytes())
        self.assertEqual(list(first.parent.glob("*.zip")), [first])

    def test_the_package_starts_without_questions_and_shows_the_link(self):
        project, package, home = Path(__file__).resolve().parents[1], self.root / "new", self.root / "home"
        home.mkdir()
        for name in FILES:
            target = package / name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy(project / name, target)
        busy = socket.socket()
        self.addCleanup(busy.close)
        try:
            busy.bind(("127.0.0.1", 8765))  # Something else may use the usual port.
            busy.listen()
        except OSError:
            pass
        run = subprocess.Popen(["bash", "start.sh"], cwd=package, env=dict(os.environ, HOME=str(home)), stdin=subprocess.DEVNULL,
                               stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        self.addCleanup(run.stdout.close)
        try:
            os.set_blocking(run.stdout.fileno(), False)
            text = ""
            for _ in range(100):
                text += (run.stdout.read() or b"").decode()
                if "Ctrl+C" in text:
                    break
                time.sleep(.1)
            link = re.search(r"Open this private link in your web browser:\s+http://localhost:(\d+)/#code=\S+", text)
            self.assertTrue(link, text)
            self.assertNotEqual("8765", link[1])
            socket.create_connection(("127.0.0.1", int(link[1])), 5).close()
            self.assertNotIn("offline", text)
        finally:
            run.terminate()
            run.wait(10)
