"""Agents to talk to, a voice to talk with, and nothing real behind either."""

import json
import os
import shutil
import sys
import tempfile
import threading
import time
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "helper"))

from callbar import Problem, call as call_module
from callbar.engines import Answer
from callbar.herdr import Herdr

PERMISSION = """\
● Bash(rm -rf build)

 Bash command
   rm -rf build
   Remove the build folder

 Do you want to proceed?
 ❯ 1. Yes
   2. Yes, and don't ask again for rm commands in ~/api
   3. No, and tell Claude what to do differently (esc)
"""


def until(check, seconds=12.0, what="it"):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        found = check()
        if found:
            return found
        time.sleep(0.03)
    raise AssertionError(f"{what} did not happen in {seconds:g} seconds")


class Agents:
    """The world of ``fake_hc.py``: what each agent got, and what it does next."""

    def __init__(self, folder):
        self.place = os.path.join(folder, "world.json")
        one = {"state": "idle", "kind": "", "turn": 3, "reports": True, "app": "claude-code",
               "screen": "Welcome", "got": [], "keys": [], "on_key": {}}  # fmt: skip
        world = {"down": [], "terminals": {
            "t1": one, "vps/t2": {**one, "app": "codex"}, "t3": {**one, "reports": False}}}  # fmt: skip
        with open(self.place, "w", encoding="utf-8") as handle:
            json.dump(world, handle)
        os.environ["FAKE_HC"] = self.place

    def change(self, action):
        import fcntl

        with open(self.place, "r+", encoding="utf-8") as handle:
            fcntl.flock(handle, fcntl.LOCK_EX)
            world = json.load(handle)
            result = action(world)
            handle.seek(0)
            handle.truncate()
            json.dump(world, handle, ensure_ascii=False)
        return result

    def see(self, address="t1"):
        return self.change(lambda world: world["terminals"][address])

    def got(self, address="t1"):
        return [text.split("\n")[0] for text in self.see(address)["got"]]

    def becomes(self, state, address="t1", kind="", says="", screen=None, **more):
        def action(world):
            found = world["terminals"][address]
            if found["state"] == "working" and state != "working":
                found["turn"] += 1
            found.update(state=state, kind=kind, **more)
            found["screen"] = screen if screen is not None else found["screen"] + says

        self.change(action)

    def cut(self, *machines):
        self.change(lambda world: world.update(down=list(machines)))


class Voice:
    """An engine that a test speaks through."""

    name = "Test voice"

    def __init__(self):
        self.told, self.said, self.notes, self.briefs = [], [], [], []
        self.signed = None  # What to call when the user is through with signing in.
        self.hung_up, self.problem, self.on_event = 0, None, None

    def check(self):
        if self.problem:
            raise self.problem
        return {"left": 80}

    def connect(self, offer, brief, on_event):
        self.briefs.append(brief)
        self.on_event = on_event
        return Answer("answer")

    def tell(self, text):
        self.told.append(text)
        return []

    def say(self, text):
        self.said.append(text)
        return []

    def quiet(self, text):
        self.notes.append(text)
        return [text]

    def hang_up(self):
        self.hung_up += 1

    def sign_in(self, words, done):
        self.signed = done
        return "https://sign-in.example/"

    def stop_sign_in(self):
        self.signed = None

    def close(self):
        pass

    # -- the user and the voice --

    def user(self, text, whole=True):
        self.on_event("heard", "user", text, whole)

    def voice(self, text, whole=True):
        self.on_event("heard", "assistant", text, whole)

    def wants(self, text):
        self.on_event("wants", text)


class Tab:
    def __init__(self):
        self.calls, self.gone, self.muted = 0, 0, False
        self.in_app, self.why = False, ""
        self.on_call = lambda: None

    def call(self):
        self.calls += 1
        threading.Thread(target=self.on_call, daemon=True).start()

    def hang_up(self):
        self.gone += 1

    def mute(self, on):
        self.muted = on

    def frames(self, frames):
        pass

    def show(self, address):
        self.shown = address


AGENTS = [
    {"address": "t1", "key": "claude", "name": "Claude Code", "space": "api", "machine": None,
     "status": "idle"},
    {"address": "vps/t2", "key": "codex", "name": "Codex", "space": "web", "machine": "vps",
     "status": "idle"},
    {"address": "t3", "key": "pi", "name": "Pi", "space": "notes", "machine": None,
     "status": "idle"},
]  # fmt: skip


class CallCase(unittest.TestCase):
    language = "ko"
    target = "t1"

    def setUp(self):
        self.folder = tempfile.mkdtemp(prefix="callbar-")
        self.addCleanup(shutil.rmtree, self.folder, True)
        self.agents = Agents(self.folder)
        self.voice, self.tab = Voice(), Tab()
        config = {"language": self.language}
        hc = Herdr(os.path.join(HERE, "fake_hc.py"))
        self.call = call_module.Call(self.voice, hc, config, self.tab)
        self.addCleanup(self.call.stop)

        def offer():
            try:
                self.call.offer("offer")
            except Problem:
                pass

        self.tab.on_call = offer
        self.call.set_agents(AGENTS, self.target)

    def dial(self):
        self.call.start()
        until(lambda: self.call.status == "talking", what="the call")

    def told(self, part, seconds=12.0):
        return until(lambda: next((t for t in self.voice.told if part in t), None), seconds,
                     f"telling {part!r} (told: {self.voice.told}, said: {self.voice.said})")  # fmt: skip

    def said(self, key, seconds=12.0):
        words = self.call.words[key]
        until(lambda: words in self.voice.said, seconds, f"saying {key} ({self.voice.said})")
