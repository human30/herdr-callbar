"""The whole helper with the real Codex client, a made-up ChatGPT behind it and a made-up hc."""

import json
import os
import shutil
import tempfile
import threading
import time
import unittest
from http.client import HTTPConnection
from urllib.error import HTTPError
from urllib.parse import urlparse
from urllib.request import ProxyHandler, Request, build_opener

from fake_chatgpt import ANSWER_SDP, FakeChatGPT, find_codex
from world import AGENTS, HERE, PERMISSION, Agents, until

from callbar import codex, engines
from callbar.call import Call
from callbar.herdr import Herdr
from callbar.server import Door, Page

OFFER = "v=0\r\no=- 2 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\n"
codex.PROVIDER = "mock"
os.environ["CALLBAR_NO_BROWSER"] = "1"
opener = build_opener(ProxyHandler({}))


class Helper(unittest.TestCase):
    """The helper on its own address, and what the bar and the page do with it."""

    launch = None  # What starts the Mac's app, in the tests that use it.
    line = ""  # How the answers to the page name a call. Codex needs no name.

    def codex(self):
        return find_codex()

    def setUp(self):
        self.folder = os.path.realpath(tempfile.mkdtemp(prefix="callbar-"))
        self.addCleanup(shutil.rmtree, self.folder, True)
        self.fake = FakeChatGPT()
        self.addCleanup(self.fake.close)
        self.agents = Agents(self.folder)
        prior = os.environ.get("CODEX_HOME")
        self.addCleanup(
            lambda: os.environ.__setitem__("CODEX_HOME", prior) if prior is not None else os.environ.pop("CODEX_HOME", None)
        )
        os.environ["CODEX_HOME"] = self.fake.codex_home(os.path.join(self.folder, "codex"))
        config = {"codex": self.codex(), "language": "ko"}
        self.engine = engines.build("chatgpt", config, self.folder)
        self.addCleanup(self.engine.close)
        self.door = Door(0, "t" * 32)
        self.addCleanup(self.door.leave)
        page = Page(self.door.url, self.folder, launch=self.launch)
        self.call = Call(self.engine, Herdr(os.path.join(HERE, "fake_hc.py")), config, page)
        self.addCleanup(self.call.stop)
        self.door.serve(self.call, page)
        self.orders, self.answers = [], []

    # -- what the bar and the page do --

    def ask(self, path, body=None):
        data = None if body is None else json.dumps(body).encode()
        with opener.open(self.door.url + path, data, timeout=40) as answer:
            return json.load(answer)

    def tab(self, offers=True):
        """A browser tab: it follows its orders and makes an offer when told to call."""
        where = urlparse(self.door.url)
        line = HTTPConnection(where.hostname, where.port, timeout=60)
        line.request("GET", where.path + "events")
        stream = line.getresponse()

        def follow():
            for raw in stream:
                if raw.startswith(b"data: "):
                    order = json.loads(raw[6:])
                    self.orders.append(order)
                    self.ordered(order)
                    if order["do"] == "call" and offers:
                        threading.Thread(target=self.offer, daemon=True).start()

        threading.Thread(target=follow, daemon=True).start()
        return line

    def ordered(self, order):
        """For a page that has more to do than to make its offers."""

    def offer(self):
        try:
            with opener.open(self.door.url + "offer", OFFER.encode(), timeout=60) as answer:
                self.answers.append(json.load(answer))
        except HTTPError as error:
            self.answers.append(json.load(error))

    def dial(self):
        self.tab()
        self.ask("agents", {"agents": AGENTS, "target": "t1"})
        self.ask("start", {})
        until(lambda: self.ask("state")["status"] == "talking", 30, "the call")
        until(lambda: self.fake.lines, what="Codex joining the call")


class Conversation:
    """What a call does, whichever way it goes."""

    def test_a_whole_conversation(self):
        self.dial()
        self.assertEqual(self.answers, [{"sdp": ANSWER_SDP, "line": self.line}])
        (call,) = self.fake.sent("/realtime/calls")
        self.assertIn("Speak Korean", call["session"]["instructions"])
        self.fake.user("테스트 돌려", False)
        self.fake.wants("Run the tests")
        self.fake.user(" 줘", False)
        until(lambda: self.agents.got(), what="the request")
        self.assertEqual(self.agents.got(), ["테스트 돌려 줘"])
        until(lambda: any("Nothing is finished yet" in json.dumps(o) for o in self.orders))
        quiet = json.loads(next(o for o in self.orders if o["do"] == "frames")["frames"][0])
        self.assertEqual(quiet["channel"], "commentary")

        self.agents.becomes("blocked", kind="permission", screen=PERMISSION,
                            on_key={"1": {"state": "working", "screen": "> 테스트 돌려 줘"}})  # fmt: skip
        until(lambda: "[QUESTION]" in self.fake.told(), what="the question")
        self.assertEqual(self.ask("state")["question"]["options"]["1"], "Yes")
        self.fake.say({"type": "turn.done", "turn": {"role": "assistant", "transcript": "허락할까요?"}})
        self.fake.user("응 허락해 줘")
        until(lambda: self.agents.see()["keys"] == ["1"], what="the yes")

        answer = "● 고쳤어요. " + "아주 긴 설명이에요. " * 60 + "\n마지막 줄이에요."
        self.agents.becomes("done", says="\n" + answer)
        until(lambda: "마지막 줄이에요." in self.fake.told(), what="the result")
        self.assertIn("[RESULT] Claude Code (api) answered “테스트 돌려 줘”:\n● 고쳤어요.", self.fake.told())
        spoken = [x for x in self.fake.heard if x.get("channel") == "speakable"]
        self.assertEqual(spoken[0]["content"][0]["text"], self.call.words["answered"])
        self.assertEqual(self.fake.asked(), [])  # The plan paid for no second model.

        self.ask("stop", {})
        until(lambda: self.fake.left == 1, what="hanging up")
        self.assertEqual(self.orders[-1]["do"], "hang_up")
        self.assertEqual(self.ask("state")["message"], "")

    def test_a_dropped_call_is_dialled_again(self):
        self.dial()
        self.fake.user("테스트 돌려 줘")
        self.fake.wants("Run the tests")
        until(lambda: self.agents.got(), what="the request")
        self.fake.drop()
        until(lambda: len(self.fake.lines) == 2, 30, "the second call")
        until(lambda: self.ask("state")["status"] == "talking")
        second = self.fake.sent("/realtime/calls")[1]["session"]
        self.assertIn("Don't greet again", second["instructions"])
        self.assertIn("테스트 돌려 줘", json.dumps(second["initial_items"], ensure_ascii=False))
        until(lambda: self.fake.left == 1, what="the first call's end")
        self.agents.becomes("done", says="\n● 통과했어요.")
        until(lambda: "통과했어요" in self.fake.told(), what="the result")

    def test_spent_and_refused(self):
        self.fake.used = 100
        self.ask("agents", {"agents": AGENTS, "target": "t1"})
        self.tab()
        self.ask("start", {})
        until(lambda: self.ask("state")["status"] == "ended", 30)
        self.assertIn("한도를 다 썼어요", self.ask("state")["message"])
        self.assertEqual(self.fake.sent("/realtime/calls"), [])
        self.fake.used = 10
        self.fake.pick_up = lambda offer: None
        self.ask("start", {})
        until(lambda: "받지 않았어요" in self.ask("state")["message"], 30)
        self.assertIn("No voice on this plan", self.ask("state")["message"])

    def test_strangers_get_nothing(self):
        def status(url, body=None, **headers):
            try:
                return opener.open(Request(url, body, headers), timeout=5).status
            except HTTPError as error:
                return error.code

        url = self.door.url
        self.assertEqual(status(url), 200)
        self.assertEqual(status(self.door.origin + "/guess/state"), 404)
        self.assertEqual(status(url + "state", Origin="http://evil.example"), 404)
        self.assertEqual(status(url + "start", b"{}", Origin="null"), 404)
        self.assertEqual(status(url + "state", Host="evil.example"), 404)
        self.assertEqual(status(url + "answer", b"[]"), 400)

    def test_the_newest_tab_wins_and_a_closed_one_ends_the_call(self):
        first = self.tab(offers=False)
        until(lambda: self.door.page._tab)
        self.dial()
        self.assertIn({"do": "retire"}, self.orders)
        first.close()
        time.sleep(0.5)
        self.assertEqual(self.ask("state")["status"], "talking")

    def test_the_bar_hears_of_changes_at_once(self):
        version = self.ask("state")["version"]
        began = time.monotonic()
        threading.Timer(0.5, self.ask, ("agents", {"agents": AGENTS, "target": "t1"})).start()
        self.assertEqual(self.ask(f"state?after={version}")["target"], "t1")
        self.assertLess(time.monotonic() - began, 5)


@unittest.skipUnless(
    find_codex() or os.environ.get("CI"), "needs the Codex CLI: npm install -g @openai/codex"
)
class WithCodex(Conversation, Helper):
    pass


if __name__ == "__main__":
    unittest.main()
