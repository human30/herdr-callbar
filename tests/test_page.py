"""Who carries the sound: the Mac's app without a window, or a browser when the app can't."""

import os
import queue
import shutil
import tempfile
import threading
import unittest
from urllib.request import ProxyHandler, build_opener

from world import CallCase, until

from callbar import server

opener = build_opener(ProxyHandler({}))


class Carrier(unittest.TestCase):
    def setUp(self):
        os.environ["CALLBAR_NO_BROWSER"] = "1"
        self.folder = tempfile.mkdtemp(prefix="callbar-page-")
        self.addCleanup(shutil.rmtree, self.folder)
        wait, server._APP_WAIT_S = server._APP_WAIT_S, 0.3
        self.addCleanup(setattr, server, "_APP_WAIT_S", wait)
        self.launched, self.whys = [], []
        self.starts = True
        self.page = server.Page("http://127.0.0.1:1/secret/", self.folder, launch=self.launch)
        self.page.on_why = lambda: self.whys.append(self.page.why)

    def launch(self, address):
        """The app joins a moment after it was started, as the real one does."""
        self.launched.append(address)
        if self.starts:
            threading.Timer(0.05, lambda: setattr(self, "app", self.page.join(in_app=True))).start()
        return True

    def orders(self, tab):
        found = []
        while True:
            try:
                order = tab.get(timeout=0.2)
            except queue.Empty:
                return found
            found.append(order and order["do"])

    def call(self):
        calling = threading.Thread(target=self.page.call, daemon=True)
        calling.start()
        self.addCleanup(self.page.hang_up)
        return calling

    def test_the_app_is_started_once_and_stays(self):
        calling = self.call()
        until(lambda: hasattr(self, "app"))
        with open(self.launched[0], encoding="utf-8") as handle:
            self.assertEqual(handle.read(), "http://127.0.0.1:1/secret/")
        self.assertEqual(os.stat(self.launched[0]).st_mode & 0o777, 0o600)  # It holds the secret.
        self.assertEqual(self.orders(self.app), ["call"])
        self.assertTrue(calling.is_alive())  # It waits as long as the user looks at macOS's question.
        self.page.offered()
        calling.join(2)
        self.assertFalse(calling.is_alive())

        calling = self.call()
        self.assertEqual(self.orders(self.app), ["call"])
        self.page.offered()
        calling.join(2)
        self.assertEqual((len(self.launched), self.whys), (1, []))

    def test_a_tab_from_before_is_sent_away(self):
        self.assertEqual(self.orders(self.page.join()), ["retire", None])
        self.call()
        until(lambda: hasattr(self, "app"))
        self.assertEqual(self.orders(self.page.join()), ["retire", None])
        self.assertEqual(self.orders(self.app), ["call"])

    def test_an_app_that_ended_is_started_again(self):
        self.call()
        until(lambda: hasattr(self, "app"))
        self.page.leave(self.app)  # In the middle of the question for the microphone.
        until(lambda: len(self.launched) == 2)
        self.assertTrue(self.page.in_app)

    def test_a_browser_takes_over_from_an_app_that_does_not_start(self):
        self.starts = False
        self.call()
        until(lambda: self.whys == ["app_silent"])
        self.assertEqual(self.orders(self.page.join(in_app=True)), ["retire", None])  # Too late.
        self.assertEqual(self.orders(self.page.join()), ["call"])

    def test_hanging_up_before_the_app_is_there(self):
        self.starts = False
        calling = self.call()
        until(lambda: self.launched)
        self.page.hang_up()
        calling.join(2)
        self.assertEqual((calling.is_alive(), self.whys), (False, []))


class Idle(CallCase):
    def seen(self, in_app):
        beat, server._BEAT_S = server._BEAT_S, 0.05
        self.addCleanup(setattr, server, "_BEAT_S", beat)
        door = server.Door(0, "t" * 32)
        self.addCleanup(door.leave)
        page = server.Page(door.url, self.folder, launch=(lambda _file: True) if in_app else None)
        door.serve(self.call, page)
        with opener.open(door.url + ("events?app=1" if in_app else "events"), timeout=5) as stream:
            stream.readline()
            before = door.seen
            for _ in range(6):
                stream.readline()
            page.end()
            return door.seen - before

    def test_only_an_open_tab_keeps_the_helper_awake(self):
        self.assertGreater(self.seen(in_app=False), 0)
        self.assertEqual(self.seen(in_app=True), 0)


class Reasons(CallCase):
    def test_the_bar_says_why_a_browser_opens(self):
        self.tab.why = "no_app"
        self.tab.on_call = lambda: None
        self.call.start()
        until(lambda: self.call.state()["status"] == "starting")
        self.assertIn("브라우저로 걸어요", self.call.state()["message"])

    def test_an_app_that_may_not_hear(self):
        self.tab.in_app, self.tab.on_call = True, lambda: None
        self.call.start()
        until(lambda: self.call.state()["status"] == "starting")
        self.call.mic_refused()
        until(lambda: self.call.state()["status"] == "ended")
        self.assertIn("시스템 설정", self.call.state()["message"])


if __name__ == "__main__":
    unittest.main()
