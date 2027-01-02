"""The page of the quiet layout: its own code on a made-up stage, and the layout it stands in."""

import json
import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import unittest

from world import HERE, PERMISSION

from callbar.screen import question_on

TOP = os.path.dirname(HERE)
SCREENS = [
    PERMISSION,
    PERMISSION.replace("❯ 1", "  1").replace("  2. Yes", "❯ 2. Yes"),
    "Overwrite the file? [y/N]",
    "Which one?\n│ > 1) Blue   │\n│   2) Green  │\n│ enter to select │",
    "Steps so far:\n 1. looked\n 2. found\n\nNow what?\n › 1. Go on\n   2. Stop",
    "It said 3. nothing",
    "Before that\n" + "─" * 40 + "\n▶ Run this command?\n$ make\n▶ 1. Approve once\n  2. Reject",
    "  ┃  Said before\n\n  ┃  Which one?\n  ┃\n  ┃  1. Blue\n  ┃     Like the sky\n  ┃  2. Green\n  ┃  ↑↓ select  enter submit",
    "",
]


class Page(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "needs node")
    def test_its_own_code(self):
        stage = tempfile.mkdtemp(prefix="quiet-stage-")
        self.addCleanup(shutil.rmtree, stage, True)
        subprocess.run([sys.executable, os.path.join(HERE, "stage", "set.py"), stage, "ask"], check=True)
        subprocess.run([sys.executable, os.path.join(HERE, "stage", "agents.py"), stage], check=True)
        with open(os.path.join(stage, "agents.json"), encoding="utf-8") as handle:
            for one in json.load(handle):
                for pid in [one["pid"], *one.get("servers", [])]:
                    self.addCleanup(os.kill, pid, signal.SIGKILL)
        with open(os.path.join(stage, "world.json"), encoding="utf-8") as handle:
            terminals = json.load(handle)["terminals"]
        for one in terminals:
            if one["argv"][0] in ("codex", "agy"):  # These two are real, if sleeping, processes.
                self.addCleanup(os.kill, one["pid"], signal.SIGKILL)
        read = [question_on(screen) for screen in SCREENS]
        with open(os.path.join(stage, "screens.json"), "w", encoding="utf-8") as handle:
            json.dump({"screens": SCREENS, "read": [
                {"text": q.text, "options": [list(pair) for pair in q.options.items()], "pointed": q.pointed, "yesNo": q.yes_no} for q in read
            ]}, handle)  # fmt: skip
        done = subprocess.run(["node", "--test", "--test-reporter=spec", os.path.join(HERE, "page.mjs")],
                              env={**os.environ, "STAGE": stage}, capture_output=True, timeout=120)  # fmt: skip
        self.assertEqual(done.returncode, 0, done.stdout.decode()[-6000:] + done.stderr.decode()[-2000:])


class Chat(unittest.TestCase):
    @unittest.skipUnless(shutil.which("node"), "needs node")
    def test_a_replaced_agent_and_a_refused_message(self):
        done = subprocess.run(["node", "--test", "--test-reporter=spec", os.path.join(HERE, "chat.mjs")],
                              capture_output=True, timeout=60)  # fmt: skip
        self.assertEqual(done.returncode, 0, done.stdout.decode()[-6000:] + done.stderr.decode()[-2000:])


class Stage(unittest.TestCase):
    def test_it_speaks_english_too(self):
        stage = tempfile.mkdtemp(prefix="quiet-stage-")
        self.addCleanup(shutil.rmtree, stage, True)
        subprocess.run([sys.executable, os.path.join(HERE, "stage", "set.py"), stage, "btw", "en"], check=True)
        texts = [os.path.join(folder, name) for folder, _inner, names in os.walk(stage) for name in names if "json" in name]
        self.assertGreater(len(texts), 5)
        for path in texts:
            with open(path, encoding="utf-8") as handle:
                text = handle.read()
            self.assertEqual(re.findall("[가-힣]+", text), [], path)
            if path.endswith("world.json"):
                for one in json.loads(text)["terminals"]:
                    if one["argv"][0] in ("codex", "agy"):
                        os.kill(one["pid"], signal.SIGKILL)


class Layout(unittest.TestCase):
    def setUp(self):
        with open(os.path.join(TOP, "layouts", "quiet.json"), encoding="utf-8") as handle:
            self.root = json.load(handle)

    def nodes(self, node=None, floating=True):
        node = node or self.root
        yield node
        for child in [*node.get("children", []), *(node.get("floating", []) if floating else [])]:
            yield from self.nodes(child, floating)

    def test_names_are_there_once(self):
        ids = [n["id"] for n in self.nodes()]
        self.assertEqual(len(ids), len(set(ids)))
        for name in ("side", "view", "page", "terminals", "panel"):  # The mod asks for these.
            self.assertIn(name, ids)

    def test_shows_what_exists(self):
        with open(os.path.join(TOP, "mods", "quiet", "main.js"), encoding="utf-8") as handle:
            parts = handle.read().split("PARTS = {")[1].split("}")[0]
        for node in self.nodes():
            content = node.get("content") or {}
            if content.get("mod") == "quiet":
                self.assertIn(content["props"]["part"] + ":", parts)
        for theme in self.root["theme"].values():
            self.assertTrue(os.path.exists(os.path.join(TOP, "themes", theme + ".json")), theme)

    def test_herdr_finds_the_bar_seated(self):
        # Herdr docks a mod it sees for the first time unless the layout shows it, and it looks for
        # that among the blocks but not among the floating ones.
        seats = [n for n in self.nodes(floating=False) if (n.get("content") or {}).get("mod") == "callbar"]
        self.assertEqual([n.get("hidden") for n in seats], [True])


if __name__ == "__main__":
    unittest.main()
