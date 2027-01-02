"""The installer in an empty home: what it puts there, what it starts, what it leaves behind."""

import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import unittest
from urllib.request import ProxyHandler, build_opener

from fake_chatgpt import FakeChatGPT, find_codex
from world import HERE

TOP = os.path.dirname(HERE)
opener = build_opener(ProxyHandler({}))


class Install(unittest.TestCase):
    def setUp(self):
        self.home = os.path.realpath(tempfile.mkdtemp(prefix="callbar-home-"))
        self.addCleanup(shutil.rmtree, self.home, True)
        self.herdr = os.path.join(self.home, ".config", "herdr-app")
        self.helper = os.path.join(self.home, ".local", "share", "herdr-callbar", "callbar.py")
        self.env = {**os.environ, "HOME": self.home, "LANG": "ko_KR.UTF-8"}
        for name in ("XDG_CONFIG_HOME", "HERDR_APP_HOME", "CALLBAR_HOME", "LC_ALL"):
            self.env.pop(name, None)
        with socket.socket() as free:
            free.bind(("127.0.0.1", 0))
            self.port = free.getsockname()[1]
        self.settings(port=self.port, codex="/nowhere/codex", hc=os.path.join(HERE, "fake_hc.py"),
                      language="ko")  # A Mac would go by its own language.
        self.addCleanup(self.run_helper, "stop")

    def settings(self, **values):
        folder = os.path.join(self.home, ".config", "herdr-callbar")
        os.makedirs(folder, exist_ok=True)
        with open(os.path.join(folder, "config.json"), "w", encoding="utf-8") as handle:
            json.dump(values, handle)

    def command(self, *command):
        done = subprocess.run(command, env=self.env, capture_output=True, timeout=60)
        return done.returncode, done.stdout.decode() + done.stderr.decode()

    def run_helper(self, what):
        place = self.helper if os.path.exists(self.helper) else os.path.join(TOP, "helper", "callbar.py")
        return self.command(sys.executable, "-B", place, what)

    def install(self, *more):
        return self.command(sys.executable, os.path.join(TOP, "install"), *more)

    def files(self):
        return sorted(
            os.path.relpath(os.path.join(folder, name), self.home)
            for folder, _inner, names in os.walk(self.home)
            for name in names
            if ".config/herdr-callbar" not in folder and "/codex" not in folder
        )

    def bar(self, name):
        with open(os.path.join(self.herdr, "mods", "callbar", name), encoding="utf-8") as handle:
            return handle.read()

    def test_without_herdr_nothing_is_written(self):
        code, said = self.install()
        self.assertEqual((code, self.files()), (1, []))
        self.assertIn("Open herdr-app once", said)

    def test_in_again_and_out(self):
        os.makedirs(os.path.join(self.herdr, "mods", "mine"))
        os.makedirs(os.path.join(self.herdr, "themes"))
        own = [os.path.join(self.herdr, *p) for p in (("mods", "mine", "main.js"), ("themes", "a.json"))]
        for place in own:
            with open(place, "w", encoding="utf-8") as handle:
                handle.write("{}")
        before = self.files()

        code, said = self.install()
        self.assertEqual(code, 0, said)
        self.assertIn("설정에 적힌 Codex가 없어요: /nowhere/codex", said)
        self.assertIn("전화 버튼을 누르면 로그인 버튼이 나와요", said)
        self.assertIn('const lang = "ko"', self.bar("lang.js"))
        self.assertFalse([f for f in self.files() if f.endswith((".pyc", ".new"))])
        for name in ("themes/quiet-night.json", "layouts/quiet.json", "mods/quiet/icons/send.svg",
                     "mods/quiet/from-herdr-chat/LICENSE"):  # fmt: skip
            self.assertIn(".config/herdr-app/" + name, self.files())
        self.assertFalse([f for f in self.files() if f.endswith(("gpui-kit.d.ts", "jsconfig.json"))])
        whole = self.files()

        self.assertIn("(0 files written)", self.install()[1])
        self.settings(port=self.port, codex="/nowhere/codex", language="en")
        self.assertIn("(2 files written)", self.install()[1])
        self.assertIn('const lang = "en"', self.bar("lang.js"))
        self.assertIn('const lang = "en"', self.bar("../quiet/lang.js"))
        self.assertEqual(self.files(), whole)

        for place in ("mods/quiet/gpui-kit.d.ts", "mods/callbar/jsconfig.json", "data/quiet/p.png"):
            os.makedirs(os.path.dirname(os.path.join(self.herdr, place)), exist_ok=True)
            open(os.path.join(self.herdr, place), "w").close()  # What Herdr and the page leave there.
        self.command(sys.executable, self.helper, "language")  # Without -B, so Python leaves its own files.
        self.assertTrue([f for f in self.files() if f.endswith(".pyc")])
        with open(os.path.join(self.home, ".config", "herdr-callbar", "sign-in.json"), "w") as handle:
            handle.write('{"access_token": "", "refresh_token": ""}')  # One that OpenAI has ended already.
        code, said = self.install("--remove")
        self.assertIn("Signed out.", said)
        self.assertFalse(os.path.exists(os.path.join(self.home, ".config", "herdr-callbar", "sign-in.json")))
        self.assertEqual((code, self.files()), (0, before), said)
        self.assertFalse(os.path.exists(os.path.dirname(self.helper)))

    @unittest.skipUnless(sys.platform == "darwin", "needs a Mac")
    def test_a_mac_gets_its_app(self):
        os.makedirs(self.herdr)
        self.env["DEVELOPER_DIR"] = "/nowhere"
        code, said = self.install()
        self.assertEqual(code, 0, said)
        self.assertIn("통화할 때 브라우저가 열려요", said)

        self.env["DEVELOPER_DIR"] = "/Library/Developer/CommandLineTools"  # Few people have all of Xcode.
        code, said = self.install()
        self.assertEqual(code, 0, said)
        app = os.path.join(os.path.dirname(self.helper), "Callbar.app")
        program = os.path.join(app, "Contents", "MacOS", "Callbar")
        made = os.stat(program).st_mtime_ns
        self.assertEqual(self.command("codesign", "--verify", "--strict", app)[0], 0)
        self.install()
        self.assertEqual(os.stat(program).st_mtime_ns, made)  # Or macOS would ask for the microphone again.
        self.assertNotIn("브라우저", said)

    def test_the_installed_helper_starts_and_stops(self):
        os.makedirs(self.herdr)
        self.install()
        code, said = self.run_helper("start")
        self.assertEqual(code, 0, said)
        url = json.loads(said)["url"]
        self.assertTrue(url.startswith(f"http://127.0.0.1:{self.port}/"))
        with opener.open(url + "state", timeout=5) as answer:
            self.assertEqual(json.load(answer)["status"], "idle")
        self.assertEqual(json.loads(self.run_helper("start")[1])["url"], url)  # Still the same one.

        self.install()  # An update ends the old helper, and the next start gets the same address.
        with self.assertRaises(OSError):
            opener.open(url + "hello", timeout=5)
        self.assertEqual(json.loads(self.run_helper("start")[1])["url"], url)
        self.assertEqual(self.run_helper("stop")[0], 0)

    @unittest.skipUnless(find_codex() or os.environ.get("CI"), "needs the Codex CLI")
    def test_check_says_what_a_call_needs(self):
        fake = FakeChatGPT()
        self.addCleanup(fake.close)
        self.env["CODEX_HOME"] = fake.codex_home(os.path.join(self.home, "codex"))
        self.settings(port=self.port, codex=find_codex(), language="ko",
                      hc=os.path.join(HERE, "fake_hc.py"))  # fmt: skip
        self.assertEqual(self.run_helper("check"),
                         (0, "필요한 게 다 있어요. ChatGPT 구독 한도는 60% 남았어요.\n"))  # fmt: skip
        self.env["CODEX_HOME"] = os.path.join(self.home, "codex-empty")
        os.makedirs(self.env["CODEX_HOME"])
        code, said = self.run_helper("check")
        self.assertEqual(code, 1)
        self.assertIn("ChatGPT에 로그인해 주세요", said)


if __name__ == "__main__":
    unittest.main()
