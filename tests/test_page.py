"""Who carries the sound: the Mac's app without a window, or a browser when the app can't."""

import os
import queue
import shutil
import tempfile
import threading
import unittest
from urllib.request import ProxyHandler, build_opener

from world import CallCase, until

from callbar import call as call_module, server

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
        self.addCleanup(self.page.hang_up)
        return self.page.call()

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

    def test_an_app_that_says_nothing_is_not_waited_for_forever(self):
        wait, server._OFFER_WAIT_S = server._OFFER_WAIT_S, 0.1
        self.addCleanup(setattr, server, "_OFFER_WAIT_S", wait)
        calling = self.call()
        calling.join(5)
        self.assertEqual((calling.is_alive(), self.whys, len(self.launched)), (False, [], 1))

    def test_a_newer_call_takes_the_place_of_one_that_waits(self):
        app = self.page.join(in_app=True)
        first = self.call()
        self.assertEqual(self.orders(app), ["call"])
        self.page.hang_up()
        second = self.call()
        first.join(2)
        self.assertEqual((first.is_alive(), second.is_alive()), (False, True))
        self.assertEqual(self.orders(app), ["hang_up", "call"])
        self.page.offered()
        second.join(2)
        self.assertEqual((second.is_alive(), self.launched), (False, []))

    def test_an_app_that_joins_while_a_call_begins_is_told_once(self):
        go, calling = threading.Event(), self.page._call
        self.page._call = lambda settled: go.wait(5) and calling(settled)
        first = self.call()
        app = self.page.join(in_app=True)  # Before the thread of that call has come to ask it.
        go.set()
        self.assertEqual(self.orders(app), ["call"])
        again = self.page.join(in_app=True)  # Another one hasn't been told yet.
        self.assertEqual((self.orders(app), self.orders(again)), (["retire", None], ["call"]))
        self.page.offered()
        first.join(2)
        self.call()
        self.assertEqual((self.orders(again), self.launched), (["call"], []))

    def test_no_order_to_call_follows_a_hang_up(self):
        app = self.page.join(in_app=True)
        for _ in range(50):
            calling = self.page.call()
            self.page.hang_up()
            calling.join(2)
        orders = self.orders(app)
        self.assertEqual((orders[-1], orders.count("hang_up"), self.launched), ("hang_up", 50, []))
        self.assertNotIn(("call", "call"), list(zip(orders, orders[1:])))


class Silent(CallCase):
    """The Mac's app stays connected and makes no offer, when a call that dropped is dialled again."""

    def setUp(self):
        super().setUp()
        self.launched = []
        self.page = server.Page("http://127.0.0.1:1/secret/", self.folder,
                                launch=lambda file: self.launched.append(file) or True)  # fmt: skip
        self.app = self.page.join(in_app=True)
        self.addCleanup(self.page.hang_up)
        self.call.page = self.page
        self.call.start()
        self.assertEqual(self.order(), "call")
        self.page.offered()
        self.call.offer("offer")
        until(lambda: self.call.status == "talking")
        self.voice.on_event("over", "dropped", "")
        self.assertEqual(self.order(), "call")
        self.assertEqual(self.call.status, "rejoining")

    def order(self):
        """The next thing the app is told to do, apart from what it only passes on to the voice."""
        while (order := self.app.get(timeout=5))["do"] == "frames":
            pass
        return order["do"]

    def test_hanging_up_is_heard(self):
        self.call.stop()
        until(lambda: self.call.status == "ended", 2, "the end of the call")
        self.assertEqual((self.call.code, self.order()), ("", "hang_up"))

    def test_it_ends_by_itself(self):
        wait, call_module.START_S = call_module.START_S, 0.1
        self.addCleanup(setattr, call_module, "START_S", wait)
        until(lambda: self.call.status == "ended", 2, "the end of the call")
        self.assertEqual((self.call.code, self.order()), ("dropped", "hang_up"))
        self.assertEqual(self.launched, [])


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
