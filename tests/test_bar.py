"""The bar's own code against the real helper: what it shows and what its buttons do."""

import json
import os
import shutil
import subprocess
import unittest

from world import HERE, PERMISSION, CallCase, until

from callbar import Problem
from callbar.server import Door


@unittest.skipUnless(shutil.which("node"), "needs node")
class Bar(CallCase):
    def setUp(self):
        super().setUp()
        self.door = Door(0, "t" * 32)
        self.addCleanup(self.door.leave)
        self.call.agents, self.call.target = [], ""
        self.door.serve(self.call, self.tab)
        self.bar = subprocess.Popen(["node", os.path.join(HERE, "bar.mjs")],
                                    stdin=subprocess.PIPE, stdout=subprocess.PIPE)  # fmt: skip
        self.addCleanup(self.bar.wait, 10)
        self.addCleanup(self.bar.stdout.close)
        self.addCleanup(self.bar.stdin.close)
        answer = {"code": 0, "stdout": json.dumps({"url": self.door.url}), "stderr": ""}
        self.do("look", set={"exec": answer})

    def do(self, what, target="", **more):
        self.bar.stdin.write(json.dumps({"do": what, "id": target, **more}).encode() + b"\n")
        self.bar.stdin.flush()
        return json.loads(self.bar.stdout.readline())

    def shows(self, *parts, seconds=10):
        def look():
            seen = self.do("look")
            return seen if all(any(p in t for t in seen["text"]) for p in parts) else None

        return until(look, seconds, f"showing {parts} (now {self.do('look')['text']})")

    def test_a_call_from_the_bar(self):
        self.shows("말로 시키기", "Claude Code", "API")
        began = self.do("click", "call")
        self.assertIn("연결하고 있어요…", began["text"])
        self.shows("듣고 있어요", "한도 80% 남음", "0:0")
        self.assertEqual((self.call.target, len(self.call.agents)), ("t1", 2))
        self.assertEqual(self.call.agents[1]["machine"], "vps")

        self.do("focus", "vps/t2")  # Looking at another agent is enough to talk to it.
        until(lambda: self.call.target == "vps/t2")
        self.voice.user("로그 봐 줘")
        self.voice.wants("Look at the log")
        self.shows("로그 봐 줘", "일하는 중")

        self.agents.becomes("blocked", "vps/t2", "permission", screen=PERMISSION,
                            on_key={"1": {"state": "working", "screen": "ok"}})  # fmt: skip
        self.shows("Codex (WEB, vps) · 대답을 기다려요", "rm -rf build", "1. Yes")
        self.do("click", "choice-1")
        until(lambda: self.agents.see("vps/t2")["keys"] == ["1"])
        self.shows("일하는 중")

        self.do("click", "mic")
        until(lambda: self.tab.muted)
        self.do("command", "mute")
        until(lambda: not self.tab.muted)

        self.do("reload")  # Saving a mod file starts the bar anew in the middle of a call.
        self.shows("로그 봐 줘", "일하는 중")
        self.do("click", "call")
        self.shows("말로 시키기")
        self.assertEqual(self.call.status, "ended")

    def test_an_agent_called_by_name_stays(self):
        self.do("click", "call")
        self.shows("듣고 있어요")
        self.voice.user("코덱스한테 테스트 돌리라고 해 줘")
        self.voice.wants("Ask Codex to run the tests")
        until(lambda: self.agents.got("vps/t2"))
        until(lambda: self.do("look")["shared"].get("callbar.pick") == "vps/t2")
        self.shows("Codex", "WEB · vps")
        until(lambda: not self.call.moved)
        self.assertEqual(self.call.target, "vps/t2")

    def test_over_the_page_there_is_only_the_call(self):
        self.assertEqual(self.do("look", set={"placement": {"edge": "top"}})["text"], [])
        self.do("command", "toggle")  # The page's own button does this.
        self.shows("듣고 있어요", "0:0")
        self.voice.user("테스트 돌려 줘")
        self.voice.wants("Run the tests")
        self.shows("테스트 돌려 줘", "Claude Code · 일하는 중")
        self.assertTrue(self.do("look")["shared"]["callbar.over"])  # So that the page makes room.
        self.do("click", "call")
        until(lambda: self.do("look")["status"] == "ended")
        self.assertFalse(self.do("look")["shared"]["callbar.over"])
        self.voice.problem = Problem("sign_in")
        self.do("command", "toggle")
        self.shows("ChatGPT에 로그인해 주세요", "로그인", "닫기")
        self.assertTrue(self.do("look")["shared"]["callbar.over"])
        gone = self.do("click", "dismiss")
        self.assertEqual((gone["text"], gone["shared"]["callbar.over"]), ([], False))

    def test_signing_in_from_the_bar(self):
        for placement in (None, {"edge": "top"}):
            self.do("look", set={"placement": placement})
            self.voice.problem = Problem("sign_in")
            self.do("command", "toggle")
            self.shows("ChatGPT에 로그인해 주세요", "로그인")
            self.do("click", "sign-in")
            self.shows("열린 브라우저에서")
            self.assertEqual(self.tab.shown, "https://sign-in.example/")
            self.do("command", "toggle")  # The phone calls it off.
            until(lambda: self.do("look")["status"] == "ended" and self.voice.signed is None)

            self.do("command", "toggle")
            self.shows("로그인")
            self.do("click", "sign-in")
            until(lambda: self.voice.signed)(None)
            self.voice.problem = None
            self.assertNotIn("로그인", self.shows("로그인됐어요")["text"])
            self.assertEqual(self.tab.calls, 0)  # No call starts by itself.
        self.do("command", "toggle")
        self.shows("듣고 있어요")

    def test_what_went_wrong_is_said(self):
        self.voice.problem = Problem("refused", "No voice on this plan.")
        self.do("click", "call")
        self.assertNotIn("로그인", self.shows("No voice on this plan.")["text"])
        self.do("look", set={"exec": {"code": 1, "stdout": "", "stderr": "python3: not found"}})
        self.do("click", "call")
        self.shows("도우미를 켜지 못했어요")

    def test_the_list_of_agents(self):
        self.do("look", set={"props": {"list": True, "overlay": "o1"}})
        self.shows("지금 보고 있는 에이전트", "Claude Code", "WEB · vps · 쉬는 중")
        self.assertEqual(self.do("click", "vps/t2")["shared"], {"callbar.pick": "vps/t2"})


if __name__ == "__main__":
    unittest.main()
