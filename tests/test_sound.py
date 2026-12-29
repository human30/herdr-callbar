"""The sound itself: the real page in a real browser, with a made-up microphone and far end."""

import json
import os
import subprocess
import unittest
from urllib.request import Request

import test_codex
from test_codex import AGENTS, opener, until
from world import HERE


@unittest.skipUnless(os.environ.get("CALLBAR_SOUND"),
                     "opens Chrome; set CALLBAR_SOUND=1 with playwright-core and Codex installed")  # fmt: skip
class Sound(test_codex.Whole):
    # Only this file's own test runs here.
    for _name in [n for n in dir(test_codex.Whole) if n.startswith("test_")]:
        locals()[_name] = None

    def setUp(self):
        super().setUp()
        self.browser = subprocess.Popen(
            ["timeout", "100", "node", os.path.join(HERE, "browser.mjs")],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE,
        )  # fmt: skip
        self.addCleanup(self.browser.wait, 20)
        self.addCleanup(self.browser.stdout.close)
        self.addCleanup(self.browser.stdin.close)
        self.port = int(self.browser.stdout.readline())
        self.fake.pick_up = lambda offer: self.tell("pick-up", offer)["sdp"]

    def tell(self, what, body=""):
        url = f"http://127.0.0.1:{self.port}/{what}"
        with opener.open(Request(url, body.encode()), timeout=30) as answer:
            found = json.load(answer)
        self.assertNotIn("error", found)
        return found

    def test_sound_goes_both_ways(self):
        self.tell("open", self.door.url)
        self.assertIn("herdr에서 통화를 시작하세요", self.tell("note")["text"])
        self.ask("agents", {"agents": AGENTS, "target": "t1"})
        self.ask("start", {})
        until(lambda: self.ask("state")["status"] == "talking", 30, "the call")
        looks = []

        def heard():
            looks.append(self.tell("look"))
            return all(looks[-1][end]["energy"] > 0.0001 for end in ("far", "near"))

        try:
            until(heard, 20)
        except AssertionError:
            self.fail(f"no sound in one direction: {looks[-1]}")
        seen = looks[-1]
        self.assertEqual((seen["near"]["state"], seen["playing"]), ("connected", True))
        self.assertIn("통화 중", seen["text"])

        self.ask("mute", {"on": True})
        until(lambda: self.tell("look")["muted"], what="muting")
        self.ask("mute", {"on": False})
        until(lambda: not self.tell("look")["muted"], what="unmuting")

        self.fake.user("테스트 돌려 줘")
        self.fake.wants("Run the tests")
        until(lambda: any("Nothing is finished yet" in n for n in self.tell("look")["notes"]))

        self.fake.drop()  # The page dials again by itself, with no click.
        until(lambda: len(self.fake.lines) == 2, 30, "the second call")
        until(lambda: self.tell("look")["far"]["energy"] > 0.001, 20, "sound again")

        self.ask("stop", {})
        until(lambda: "시작하세요" in self.tell("note")["text"], what="hanging up")


if __name__ == "__main__":
    unittest.main()
