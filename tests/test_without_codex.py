"""The same helper without the Codex program: signing in by itself, and the page as its ears."""

import json
import os
import stat
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from unittest import mock
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlparse

import test_codex
from fake_chatgpt import FakeChatGPT, find_codex
from test_codex import AGENTS, HERE, OFFER, opener, until

from callbar import Problem, codex, sign_in
from callbar.engines import Brief, without_codex

HELPER = os.path.join(HERE, "..", "helper")


def visit(address):
    """Open a page as a browser would, and return its status and its words."""
    try:
        with opener.open(address, timeout=20) as answer:
            return answer.status, answer.read().decode()
    except HTTPError as error:
        return error.code, error.read().decode()


class Case(test_codex.Helper):
    signed_in = True

    def setUp(self):
        super().setUp()
        for where, name, value in (
            (sign_in, "ISSUER", self.fake.address),
            (sign_in, "PORTS", (0,)),
            (without_codex, "_SITE", self.fake.address + "/backend-api"),
        ):
            patch = mock.patch.object(where, name, value)
            patch.start()
            self.addCleanup(patch.stop)
        self.pages = []
        self.door.page.show = self.pages.append
        self.file = os.path.join(self.folder, "sign-in.json")
        if self.signed_in:
            self.sign_in()

    def codex(self):
        return ""

    def sign_in(self):
        self.ask("sign-in", {})
        until(lambda: self.pages, what="the page")
        found = visit(self.pages.pop())
        until(lambda: self.ask("state")["status"] == "ended", what="the end of signing in")
        return found

    def record(self):
        with open(self.file, encoding="utf-8") as handle:
            return json.load(handle)

    def change(self, **values):
        record = {**self.record(), **values}
        with open(self.file, "w", encoding="utf-8") as handle:
            json.dump(record, handle)


def nobody_has_codex(test):
    """Hides a Codex that is on this computer."""
    return mock.patch.multiple(codex, _EXTRA_PATH=[], _XCODE="/nowhere/{0}")(
        mock.patch.object(codex.shutil, "which", lambda name: name if os.path.isfile(name) else None)(test)
    )


@nobody_has_codex
class WithoutCodex(test_codex.Conversation, Case):
    """The same calls as with Codex, and here the page hears ChatGPT instead of it."""

    def setUp(self):
        super().setUp()
        self.fake.say = self.page_hears
        self.fake.drop = self.page_drops

    @property
    def line(self):
        return self.fake.lines[-1]

    def page_hears(self, event, line=None):
        self.ask("heard", {"line": line or self.line, "events": [event]})

    def page_drops(self):
        self.on = ""
        self.fake.left += 1
        self.ask("broken", {})

    def offer(self):
        super().offer()
        self.on = self.answers[-1].get("line")
        if self.on:
            self.fake.lines.append(self.on)

    def ordered(self, order):
        if order["do"] == "frames":
            told = [json.loads(frame) for frame in order["frames"]]
            self.fake.heard += [one for one in told if one.get("channel") != "commentary"]
        if order["do"] == "hang_up" and getattr(self, "on", ""):
            self.on = ""
            self.fake.left += 1

    def test_what_comes_late_from_a_call_before_is_left_out(self):
        self.dial()
        first = self.line
        self.fake.user("테스트", False)
        self.page_drops()
        until(lambda: len(self.fake.lines) == 2, 30, "the second call")
        until(lambda: self.ask("state")["status"] == "talking")
        self.page_hears({"type": "turn.done", "turn": {"role": "user", "transcript": "지워 줘"}}, first)
        self.fake.wants("nothing")
        self.fake.user("테스트 돌려 줘")
        until(lambda: self.agents.got(), what="the request")
        self.assertEqual(self.agents.got(), ["테스트 돌려 줘"])

    def test_an_error_on_the_line(self):
        self.dial()
        self.fake.say({"type": "error", "error": {"message": "You hit your usage limit."}})
        until(lambda: "한도를 다 썼어요" in self.ask("state")["message"])
        self.assertEqual(self.fake.left, 1)

    def test_strange_events_do_no_harm(self):
        self.dial()
        for event in (None, 3, {}, {"type": "turn.done"}, {"type": "turn.done", "turn": 4},
                      {"type": "delegation.created", "item": {"target": "client", "content": [1]}},
                      {"type": "input_transcript.added", "item": None}):  # fmt: skip
            self.page_hears(event)
        self.ask("heard", {"line": self.line, "events": 5})
        self.fake.user("테스트 돌려 줘")
        self.fake.wants("Run the tests")
        until(lambda: self.agents.got(), what="the request")
        self.assertEqual(self.ask("state")["status"], "talking")

    def test_the_sign_in_is_renewed(self):
        before = self.record()
        self.change(expires_at=time.time() + 100)
        self.assertEqual(self.engine.check(), {"left": 60})
        self.fake.turn_down_tokens()
        self.assertEqual(self.engine.check(), {"left": 60})
        self.assertEqual(self.fake.refreshed, 2)
        self.change(expires_at=0)
        askers = [threading.Thread(target=self.engine.check) for _ in range(5)]
        for asker in askers:
            asker.start()
        for asker in askers:
            asker.join()
        self.assertEqual(self.fake.refreshed, 3)  # A refresh token works only once.
        self.assertNotEqual(before["refresh_token"], self.record()["refresh_token"])
        self.assertEqual(stat.S_IMODE(os.stat(self.file).st_mode), 0o600)

        self.fake.sign_out_everywhere()
        self.change(expires_at=0)
        for _ in range(2):
            with self.assertRaises(Problem) as over:
                self.engine.check()
            self.assertEqual(over.exception.code, "signed_out")
        self.ask("agents", {"agents": AGENTS, "target": "t1"})
        self.ask("start", {})
        until(lambda: self.ask("state")["sign_in"], what="the offer to sign in again")
        self.assertIn("로그인이 풀렸어요", self.ask("state")["message"])

    def test_openai_out_of_reach(self):
        self.change(expires_at=time.time() + 100)
        with mock.patch.object(sign_in, "ISSUER", "http://127.0.0.1:9"):
            self.assertEqual(self.engine.check(), {"left": 60})  # The old token has minutes left.
            self.change(expires_at=0)
            with self.assertRaises(Problem) as away:
                self.engine.check()
        self.assertEqual(away.exception.code, "unreachable")
        self.assertEqual(self.engine.check(), {"left": 60})  # Nothing was lost over it.

    def test_when_the_way_is_closed(self):
        self.fake.closed = 404
        self.ask("agents", {"agents": AGENTS, "target": "t1"})
        self.ask("start", {})
        until(lambda: "HTTP 404" in self.ask("state")["message"], what="the reason")
        self.assertFalse(self.ask("state")["sign_in"])  # Signing in again would change nothing.

    def test_signing_out(self):
        last = self.record()["refresh_token"]
        self.assertIs(self.engine.sign_out(), True)
        self.assertEqual(self.fake.revoked, [last])
        self.assertFalse(os.path.exists(self.file))
        self.assertIsNone(self.engine.sign_out())


@nobody_has_codex
class SigningIn(Case):
    signed_in = False

    def dial(self):
        self.ask("agents", {"agents": AGENTS, "target": "t1"})
        self.ask("start", {})

    def test_the_bar_offers_it_and_the_next_call_works(self):
        self.tab()
        self.dial()
        state = until(lambda: self.ask("state")["sign_in"] and self.ask("state"), what="the offer")
        self.assertIn("로그인해 주세요", state["message"])
        self.ask("sign-in", {})
        until(lambda: self.pages, what="the page")
        state = self.ask("state")
        self.assertEqual((state["status"], state["sign_in"]), ("signing_in", False))
        self.assertIn("브라우저", state["message"])
        self.ask("start", {})  # Nothing starts while the user is at the browser.
        self.assertEqual(self.ask("state")["status"], "signing_in")

        status, page = visit(self.pages[0])
        self.assertEqual(status, 200)
        self.assertIn("로그인됐어요", page)
        state = until(lambda: self.ask("state")["good"] and self.ask("state"), what="the good news")
        self.assertEqual(state["status"], "ended")
        self.assertEqual(self.orders[-1:], [{"do": "hang_up"}])  # And no call starts by itself.
        self.assertEqual(stat.S_IMODE(os.stat(self.file).st_mode), 0o600)
        self.assertEqual(self.record()["email"], "a-person@example.com")
        self.dial()
        until(lambda: self.ask("state")["status"] == "talking", 30, "the call")

        kept = json.dumps(self.record())
        for shown in (json.dumps(self.ask("state")), page, json.dumps(self.orders)):
            for token in (self.record()["access_token"], self.record()["refresh_token"]):
                self.assertIn(token, kept)
                self.assertNotIn(token, shown)

    def test_a_no_and_strangers(self):
        self.fake.person = ""
        status, page = self.sign_in()
        self.assertEqual(status, 400)
        self.assertIn("The user said no.", page)
        state = self.ask("state")
        self.assertTrue(state["sign_in"])
        self.assertIn("The user said no.", state["message"])
        self.assertFalse(os.path.exists(self.file))

        self.ask("sign-in", {})
        until(lambda: self.pages, what="the page")
        attempt = self.engine._attempt
        for query in ("code=x", "code=x&state=guess"):
            self.assertEqual(visit(f"{attempt._back_to}?{query}")[0], 400)
        self.assertEqual(visit(attempt._back_to.replace("/auth/callback", "/"))[0], 404)
        self.assertEqual(self.ask("state")["status"], "signing_in")
        self.fake.person = "a"
        self.assertEqual(visit(self.pages.pop())[0], 200)
        until(lambda: self.ask("state")["good"])

    def test_stopping_and_running_out_of_time(self):
        self.ask("sign-in", {})
        until(lambda: self.pages, what="the page")
        self.ask("stop", {})
        until(lambda: self.ask("state")["status"] == "ended")
        self.assertEqual(self.ask("state")["message"], "")

        def closed():
            try:
                return visit(self.pages[0])[0] != 200
            except OSError:
                return True

        until(closed, what="closing the address")
        self.assertFalse(os.path.exists(self.file))
        with mock.patch.object(sign_in, "_PAGE_FOR_S", 0.3):
            self.ask("sign-in", {})
            until(lambda: "시간이 지났어요" in self.ask("state")["message"], what="the time running out")

    def test_while_codex_signs_in(self):
        with mock.patch.object(sign_in, "PORTS", (self.door.server_address[1],)):
            with mock.patch.object(sign_in._Listener, "allow_reuse_address", False):
                self.ask("sign-in", {})
                until(lambda: "다른 로그인 창" in self.ask("state")["message"], what="the reason")
        self.assertEqual(self.pages, [])

    def test_another_account_takes_the_place_of_the_first(self):
        self.sign_in()
        first = self.record()["refresh_token"]
        self.fake.person = "b"
        self.sign_in()
        self.assertEqual(self.record()["email"], "b-person@example.com")
        self.assertEqual(self.fake.revoked, [first])


OLD = """#!{python}
# A Codex from before calls: it knows everything but them.
import json, sys
for line in sys.stdin:
    asked = json.loads(line)
    method, answer = asked.get("method"), {{}}
    if method == "account/read": answer = {{"account": {{"type": "chatgpt"}}}}
    if method == "account/rateLimits/read": answer = {{"rateLimits": {{"primary": {{"usedPercent": 1}}}}}}
    if method == "thread/start": answer = {{"thread": {{"id": "t"}}}}
    said = {{"id": asked.get("id"), "result": answer}}
    if method == "thread/realtime/start":
        said = {{"id": asked["id"], "error": {{"code": -32600, "message": "Invalid request: unknown variant `v3`"}}}}
    if "id" in asked: print(json.dumps(said), flush=True)
"""


class WhichWay(Case):
    """Which of the two ways a call takes."""

    signed_in = False

    def setUp(self):
        super().setUp()
        self.old = os.path.join(self.folder, "old-codex")
        with open(self.old, "w", encoding="utf-8") as handle:
            handle.write(OLD.format(python=sys.executable))
        os.chmod(self.old, 0o755)

    def use(self, binary):
        self.engine._codex._codex._binary = binary
        self.engine._codex.close()

    def problem(self):
        with self.assertRaises(Problem) as found:
            self.engine.check()
        return found.exception.code

    @nobody_has_codex
    def test_what_is_said_when_neither_works(self):
        self.assertEqual(self.problem(), "sign_in")
        self.use("/nowhere/codex")
        self.assertEqual(self.problem(), "no_codex")  # The settings name one that isn't there.
        self.use(sys.executable)  # It is there and runs, and it is no Codex.
        self.assertEqual(self.problem(), "codex_broken")
        self.sign_in()
        self.assertEqual(self.engine.check(), {"left": 60})

    def test_a_codex_that_is_too_old_for_calls(self):
        self.use(self.old)
        self.assertEqual(self.engine.check(), {"left": 99})
        with self.assertRaises(Problem) as found:
            self.engine.connect(OFFER, Brief("Hello"), lambda *a: None)
        self.assertEqual(found.exception.code, "codex_old")
        self.sign_in()
        self.assertTrue(self.engine.connect(OFFER, Brief("Hello"), lambda *a: None).line)

    def test_codex_takes_over_when_the_other_way_is_closed(self):
        self.use(self.old)
        self.sign_in()
        self.assertEqual(self.engine.check(), {"left": 60})
        self.fake.closed = 403
        self.assertEqual(self.engine.check(), {"left": 99})
        self.fake.closed, self.fake.used = 0, 100
        self.assertEqual(self.problem(), "spent")  # But never to get around a limit.

    def test_xcode_s_own_codex_is_found(self):
        with tempfile.TemporaryDirectory() as home:
            top = os.path.join(home, "Library", "Developer", "Xcode", "CodingAssistant", "Agents", "codex")
            for at, version in enumerate(("0.99.0", "0.100.0")):
                os.makedirs(os.path.join(top, version, "bin"))
                os.symlink(self.old, os.path.join(top, version, "bin", "codex"))
                os.utime(os.path.join(top, version), (1000 + at, 1000 + at))
            os.makedirs(os.path.join(top, "half-downloaded"))
            with mock.patch.dict(os.environ, HOME=home, PATH="/nowhere"), mock.patch.object(codex, "_EXTRA_PATH", []):
                self.assertEqual(codex.find_program("codex"), os.path.join(top, "0.100.0", "bin", "codex"))
                self.use("")
                self.assertEqual(self.engine.check(), {"left": 99})
            # A script that somebody put in an ordinary place to start that one goes first.
            script = os.path.join(home, "codex")
            with open(script, "w", encoding="utf-8") as handle:
                handle.write(f'#!/bin/sh\nexec "$(ls -td "{top}"/0*/ | head -1)bin/codex" "$@"\n')
            os.chmod(script, 0o755)
            with mock.patch.dict(os.environ, HOME=home), mock.patch.object(codex.shutil, "which", lambda name: None):
                with mock.patch.object(codex, "_EXTRA_PATH", [home]):
                    self.assertEqual(codex.find_program("codex"), script)
                    self.engine._codex.close()
                    self.assertEqual(self.engine.check(), {"left": 99})

    @unittest.skipUnless(find_codex() or os.environ.get("CI"), "needs the Codex CLI")
    def test_the_sign_in_page_is_the_one_that_codex_opens(self):
        def parts(page):
            asked = {name: v[0] for name, v in parse_qs(urlparse(page).query).items()}
            self.assertEqual(asked.pop("originator").replace("_", "-"), "herdr-callbar")  # Said by both ways.
            self.assertTrue(asked.pop("state") and asked.pop("code_challenge"))
            back = urlparse(asked.pop("redirect_uri"))
            return urlparse(page).path, back.hostname, back.path, set(asked.pop("scope").split()), asked

        self.use(find_codex())
        connection = self.engine._codex._codex.connect()
        theirs = connection.request("account/login/start", {"type": "chatgpt"}, 20)
        connection.request("account/login/cancel", {"loginId": theirs["loginId"]}, 10)
        self.ask("sign-in", {})
        until(lambda: self.pages, what="the page")
        codex_s, ours = parts(theirs["authUrl"]), parts(self.pages[0])
        self.assertEqual(ours[:3], codex_s[:3])
        self.assertLess(ours[3], codex_s[3])  # Codex also asks for the user's connectors.
        self.assertEqual(ours[4], {**codex_s[4], "prompt": "select_account"})

    @unittest.skipUnless(find_codex() or os.environ.get("CI"), "needs the Codex CLI")
    def test_a_call_is_asked_for_as_codex_does_it(self):
        brief = Brief("Speak Korean.", [("user", "테스트 돌려 줘"), ("assistant", "네.")])
        self.use(find_codex())
        self.engine.connect(OFFER, brief, lambda *a: None)
        until(lambda: self.fake.lines, what="Codex joining the call")
        self.assertEqual((self.engine.tell("안녕"), self.engine.say("네")), ([], []))
        until(lambda: len(self.fake.heard) == 2, what="what the voice is told")
        by_codex = list(self.fake.heard)
        self.sign_in()
        self.engine.connect(OFFER, brief, lambda *a: None)
        told = [json.loads(one) for one in self.engine.tell("안녕") + self.engine.say("네")]
        calls = [(path, body) for path, body, _ in self.fake.seen if "/realtime/calls" in path]
        self.assertEqual(len(calls), 2)
        self.assertEqual(calls[0], calls[1])
        self.assertEqual(told, by_codex)


class InATerminal(unittest.TestCase):
    def setUp(self):
        self.fake = FakeChatGPT()
        self.addCleanup(self.fake.close)
        home = tempfile.TemporaryDirectory(prefix="callbar-home-")
        self.addCleanup(home.cleanup)
        self.env = {**os.environ, "HOME": home.name, "CALLBAR_HOME": os.path.join(home.name, "callbar"),
                    "PATH": "/usr/bin:/bin", "CALLBAR_NO_BROWSER": "1", "PYTHONUNBUFFERED": "1"}  # fmt: skip
        os.makedirs(self.env["CALLBAR_HOME"])
        with open(os.path.join(self.env["CALLBAR_HOME"], "config.json"), "w", encoding="utf-8") as handle:
            json.dump({"language": "en", "hc": os.path.join(HERE, "fake_hc.py"), "browser": "x"}, handle)

    def start(self, what):
        here, site = self.fake.address, self.fake.address + "/backend-api"
        code = (f"import sys; sys.path.insert(0, {HELPER!r}); sys.argv = ['', {what!r}]\n"
                "from callbar import codex, sign_in; from callbar.engines import without_codex\n"
                f"sign_in.ISSUER, sign_in.PORTS, without_codex._SITE = {here!r}, (0,), {site!r}\n"
                "codex._EXTRA_PATH = []\n"
                "from callbar.__main__ import main; sys.exit(main())")  # fmt: skip
        return subprocess.Popen([sys.executable, "-B", "-c", code], env=self.env, stdout=subprocess.PIPE, text=True)

    def run_it(self, what):
        running = self.start(what)
        said, _ = running.communicate(timeout=60)
        return running.returncode, said

    def test_in_and_out(self):
        code, said = self.run_it("check")
        self.assertEqual((code, said), (1, "Sign in to ChatGPT to make a call.\n"
                                           "Press the phone in Herdr, and the button to sign in shows up.\n"))  # fmt: skip
        self.assertEqual(self.run_it("sign-out"), (0, ""))
        running = self.start("sign-in")
        self.assertIn("Sign in in your browser", running.stdout.readline())
        status, page = visit(running.stdout.readline().strip())
        self.assertEqual(status, 200)
        self.assertIn("You are signed in", page)
        self.assertEqual(running.communicate(timeout=30)[0], "You are signed in. Press the phone to call.\n")
        self.assertEqual(running.returncode, 0)
        code, said = self.run_it("check")
        self.assertEqual((code, said), (0, "Everything is in place. 60% of your ChatGPT plan's limit is left.\n"))
        self.assertEqual(self.run_it("sign-out"), (0, "Signed out.\n"))
        self.assertEqual(os.listdir(self.env["CALLBAR_HOME"]), ["config.json"])


if __name__ == "__main__":
    unittest.main()
