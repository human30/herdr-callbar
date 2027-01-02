"""The sound itself: the real page, with a made-up microphone and a far end in Chrome.

With Codex and without it, in a browser tab and, on a Mac, in the app without a window.
"""

import json
import os
import stat
import subprocess
import sys
import tempfile
import threading
import unittest
from urllib.request import Request

import test_codex
import test_without_codex
from test_codex import AGENTS, opener, until
from world import HERE

from callbar import mac

WANTED = unittest.skipUnless(
    os.environ.get("CALLBAR_SOUND"),
    "opens Chrome; set CALLBAR_SOUND=1 with playwright-core and Codex installed",
)
ON_A_MAC = unittest.skipUnless(sys.platform == "darwin", "needs a Mac")


@WANTED
class Sound(test_codex.Helper):
    def setUp(self):
        super().setUp()
        self.chrome = subprocess.Popen(["node", os.path.join(HERE, "browser.mjs")],
                                       stdin=subprocess.PIPE, stdout=subprocess.PIPE)  # fmt: skip
        self.addCleanup(self.chrome.wait, 20)
        self.addCleanup(self.chrome.stdout.close)
        self.addCleanup(self.chrome.stdin.close)
        self.port = int(self.chrome.stdout.readline())
        self.fake.pick_up = lambda offer: self.tell("pick-up", offer)["sdp"]

    def tell(self, what, body=""):
        url = f"http://127.0.0.1:{self.port}/{what}"
        with opener.open(Request(url, body.encode()), timeout=30) as answer:
            found = json.load(answer)
        self.assertNotIn("error", found)
        return found

    def look(self):
        return self.tell("look")

    def open(self):
        self.tell("open", self.door.url)
        self.assertIn("herdr에서 통화를 시작하세요", self.tell("note")["text"])

    def dial(self):
        self.ask("agents", {"agents": AGENTS, "target": "t1"})
        self.ask("start", {})
        until(lambda: self.ask("state")["status"] == "talking", 40,
              f"the call ({self.ask('state')})")  # fmt: skip

    def test_sound_goes_both_ways(self):
        self.open()
        self.dial()
        looks = []

        def heard():  # The sound can be there a moment before the page calls itself connected.
            looks.append(self.look())
            flows = all(looks[-1][end]["energy"] > 0.0001 for end in ("far", "near"))
            return flows and looks[-1]["near"]["state"] == "connected" and "통화 중" in looks[-1]["text"]

        try:
            until(heard, 20)
        except AssertionError:
            self.fail(f"no sound in one direction: {looks[-1]}")
        self.assertTrue(looks[-1]["playing"])

        self.ask("mute", {})
        until(lambda: self.look()["muted"], what="muting")
        self.ask("mute", {})
        until(lambda: not self.look()["muted"], what="unmuting")

        self.fake.user("테스트 돌려 줘")
        self.fake.wants("Run the tests")
        until(lambda: any("Nothing is finished yet" in n for n in self.look()["notes"]))
        self.assertEqual(self.agents.got(), ["테스트 돌려 줘"])
        self.agents.becomes("done", says="\n● 통과했어요.")
        until(lambda: "통과했어요" in self.fake.told(), what="the result")

        self.fake.drop()  # The page dials again by itself, with no click.
        until(lambda: len(self.fake.lines) == 2, 30, "the second call")
        until(lambda: self.look()["far"]["energy"] > 0.001, 20, "sound again")

        self.ask("stop", {})
        until(lambda: "시작하세요" in self.look()["text"], what="hanging up")


@WANTED
class SoundWithoutCodex(Sound, test_without_codex.Case):
    """The same call, and the page tells the helper what ChatGPT says on the call's own channel."""

    def setUp(self):
        super().setUp()
        self.fake.say = lambda event: self.tell("say", json.dumps(event))
        self.fake.drop = lambda: self.tell("drop")
        self.fake.told = lambda: "".join(self.tell("look")["notes"])
        answer = self.fake.pick_up
        self.fake.pick_up = lambda offer: (self.fake.lines.append(offer), answer(offer))[1]

    def test_sound_goes_both_ways(self):
        super().test_sound_goes_both_ways()
        until(lambda: "session.close" in self.fake.told(), what="telling ChatGPT that it is over")


@ON_A_MAC
class SoundInTheApp(Sound):
    """The same call, and every order reaches a page that is nowhere on the screen."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.home = tempfile.TemporaryDirectory(prefix="callbar-app-")
        cls.app = os.path.join(cls.home.name, "Callbar.app")
        mac.build(cls.app, "-DCALLBAR_TEST")
        cls.addClassCleanup(cls.home.cleanup)

    def launch(self, address):
        self.assertEqual(stat.S_IMODE(os.stat(address).st_mode), 0o600)
        self.running = subprocess.Popen(
            [os.path.join(self.app, "Contents", "MacOS", "Callbar"), address], stdout=subprocess.PIPE,
            env={**os.environ, "CALLBAR_SCRIPT": os.path.join(HERE, "near.js")},
        )  # fmt: skip
        self.addCleanup(self.running.stdout.close)
        self.addCleanup(self.running.wait, 10)
        self.addCleanup(self.running.kill)

        def read():
            for line in self.running.stdout:
                if line.startswith(b"{"):
                    self.report = json.loads(line)

        threading.Thread(target=read, daemon=True).start()
        return True

    def look(self):
        return {**self.tell("look"), **self.report}

    def open(self):
        pass  # Nobody opens anything here: starting the call does.

    def test_sound_goes_both_ways(self):
        super().test_sound_goes_both_ways()
        self.assertEqual(self.report["visible"], "visible")  # Or WebKit would put it to sleep.
        self.dial()  # The app is still there, and takes the next call too.
        self.assertIsNone(self.running.poll())
        self.ask("stop", {})
        self.door.page.end()  # The helper ends, and the app with it.
        until(lambda: self.running.poll() is not None, 15, "the app's end")


@ON_A_MAC
class SoundInTheAppWithoutCodex(SoundInTheApp, SoundWithoutCodex):
    """As most people on a Mac have it: no Codex and no browser window."""


@ON_A_MAC
@unittest.skipUnless(os.environ.get("CALLBAR_MIC"), "needs a Mac that lets Callbar hear")
class TheAppAsInstalled(Sound):
    """The very app that users get, started the way it is for them, with a real sound device."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.home = tempfile.TemporaryDirectory(prefix="callbar-app-")
        cls.app = os.path.join(cls.home.name, "Callbar.app")
        mac.build(cls.app)
        cls.addClassCleanup(cls.home.cleanup)

    def launch(self, address):
        return mac.launch(address, self.app)

    def running(self):
        found = subprocess.run(["pgrep", "-f", self.app], capture_output=True).stdout
        return found.split()

    def test_sound_goes_both_ways(self):
        self.dial()
        until(lambda: self.look()["far"]["packets"] > 50, 20, "the microphone's sound")
        self.assertEqual(len(self.running()), 1)
        self.ask("stop", {})
        self.door.page.end()
        until(lambda: not self.running(), 15, "the app's end")


if __name__ == "__main__":
    unittest.main()
