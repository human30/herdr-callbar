"""The helper's door: a page for the sound and a few calls for the bar, on this computer only."""

from __future__ import annotations

import hmac
import json
import os
import queue
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from socketserver import TCPServer
from typing import Any, Callable, Optional

from . import Problem, __version__
from .call import Call

_PAGE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "page.html")
_MAX_BODY = 256 * 1024
_LOOK_S = 20.0
_CALL_WAIT_S = 6.0
_APP_WAIT_S = 12.0
_OFFER_WAIT_S = 90.0  # Long enough for macOS's question about the microphone.
_BEAT_S = 5.0


class Page:
    """The page that carries the sound: in a browser tab or, on a Mac, in an app with no window.

    The newest page is the one in use. ``launch`` starts the app with the file that holds the
    page's address. When it can't be started, a browser takes over and ``why`` names the reason.
    """

    def __init__(self, url: str, folder: str, browser: str = "",
                 launch: Optional[Callable[[str], bool]] = None, why: str = ""):  # fmt: skip
        self.url, self._browser, self._launch, self.why = url, browser, launch, why
        self.in_app = launch is not None
        self.on_why: Callable[[], None] = lambda: None
        self._allowed = os.path.join(folder, "mic-allowed")
        self._address = os.path.join(folder, "address")
        self._tab: Optional[queue.Queue[Optional[dict[str, Any]]]] = None
        self._lock = threading.Lock()
        self._joined = threading.Event()
        self._settled = threading.Event()  # No offer is waited for. Every call gets a new one of these.
        self._settled.set()
        self._told: Any = None  # The page that was told to call, and for which call.

    def join(self, in_app: bool = False) -> "queue.Queue[Optional[dict[str, Any]]]":
        tab: queue.Queue[Optional[dict[str, Any]]] = queue.Queue()
        with self._lock:
            if in_app != self.in_app:  # A tab from before the app, or an app that came too late.
                tab.put({"do": "retire"})
                tab.put(None)
                return tab
            old, self._tab = self._tab, tab
            self._tell(self._settled)
        self._joined.set()
        if old:
            old.put({"do": "retire"})
            old.put(None)
        return tab

    def leave(self, tab: Any) -> bool:
        with self._lock:
            if self._tab is not tab:
                return False
            self._tab = None
            return True

    def _send(self, order: dict[str, Any]) -> bool:
        with self._lock:
            if self._tab is None:
                return False
            self._tab.put(order)
            return True

    def _ask(self, settled: threading.Event) -> bool:
        with self._lock:
            return self._tell(settled)

    def _tell(self, settled: threading.Event) -> bool:
        """With the lock held: tell the page to call, unless that was called off. So no such order
        follows a hang-up, and a page that joins just now isn't told twice, which would start it over."""
        if self._tab is None or settled.is_set():
            return False
        if self._told != (self._tab, settled):
            self._told = (self._tab, settled)
            self._tab.put({"do": "call"})
        return True

    def _answers(self, settled: threading.Event) -> bool:
        """Wait for the app's offer, which can hang on the user's yes for the microphone."""
        until = time.monotonic() + _OFFER_WAIT_S
        while not settled.wait(0.3):
            if self._tab is None:
                return False
            if time.monotonic() > until:
                settled.set()  # It is there and says nothing. Nobody waits for it any longer.
        return True

    def _call_app(self, settled: threading.Event) -> bool:
        assert self._launch is not None
        if self._ask(settled) and self._answers(settled):
            return True
        for _ in range(2):  # Once more, because it may have ended just as it was asked.
            if settled.is_set():
                return True
            self._joined.clear()
            handle = os.open(self._address, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(handle, "w", encoding="utf-8") as file:
                file.write(self.url)
            if not self._launch(self._address):
                return False
            if self._joined.wait(_APP_WAIT_S) and self._answers(settled):
                return True
        return False

    def call(self) -> threading.Thread:
        """Have the page make an offer. This returns at once, and what it takes to get one goes on
        in the thread it returns, until there is an offer, a hang-up or a newer call."""
        with self._lock:
            self._settled.set()
            settled = self._settled = threading.Event()
        calling = threading.Thread(target=self._call, args=(settled,), daemon=True)
        calling.start()
        return calling

    def _call(self, settled: threading.Event) -> None:
        """Ask the page that is there; open one if there is none or the old one sleeps."""
        if self.in_app:
            if self._call_app(settled):
                return
            with self._lock:
                if settled.is_set():
                    return
                self.in_app, self.why = False, "app_silent"
            self.on_why()
        if self._ask(settled) and settled.wait(_CALL_WAIT_S):
            return
        if settled.is_set():
            return
        # Behind the window once the microphone is allowed, in front as long as it isn't.
        quiet = os.path.exists(self._allowed)
        self._open(quiet)
        if quiet and not settled.wait(_CALL_WAIT_S * 2):
            self._open(False)

    def offered(self) -> None:
        with self._lock:
            self._settled.set()
        if not self.in_app:
            with open(self._allowed, "w", encoding="utf-8"):
                pass

    def hang_up(self) -> None:
        with self._lock:
            self._settled.set()
            if self._tab is not None:
                self._tab.put({"do": "hang_up"})

    def end(self) -> None:
        """The helper ends. The app ends with it, and a tab says so."""
        with self._lock:
            if self._tab is not None:
                self._tab.put(None)

    def mute(self, on: bool) -> None:
        self._send({"do": "mute", "on": on})

    def frames(self, frames: list[str]) -> None:
        if frames:
            self._send({"do": "frames", "frames": frames})

    def _open(self, quiet: bool) -> None:
        browse(self.url, self._browser, quiet)

    def show(self, address: str) -> None:
        browse(address)


def browse(address: str, browser: str = "", quiet: bool = False) -> None:
    """Open a page in ``browser`` or the user's usual one, and behind the window when ``quiet``."""
    if os.environ.get("CALLBAR_NO_BROWSER"):
        return
    if sys.platform == "darwin":
        command = ["open", *(["-g"] if quiet else []), *(["-a", browser] if browser else []), address]
    else:
        command = [browser or "xdg-open", address]
    try:
        subprocess.Popen(
            command, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL, start_new_session=True,
        )  # fmt: skip
    except OSError:
        pass  # Nothing opens, and the bar's message says what should have.


class Door(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, port: int, token: str):
        self.token = token
        self.call: Any = None
        self.page: Any = None
        self.seen = time.monotonic()
        self.over = threading.Event()  # Set when the helper was asked to end.
        super().__init__(("127.0.0.1", port), Handler)
        self.origin = f"http://127.0.0.1:{self.server_address[1]}"
        self.url = f"{self.origin}/{token}/"

    def server_bind(self) -> None:
        # Without HTTPServer's look-up of this computer's name, which can take seconds on a Mac.
        TCPServer.server_bind(self)
        self.server_name, self.server_port = self.server_address[:2]

    def serve(self, call: Call, page: Page) -> None:
        self.call, self.page = call, page
        threading.Thread(target=self.serve_forever, daemon=True).start()

    def leave(self) -> None:
        """Give the address back, so that a newer helper can have it."""
        self.shutdown()
        self.server_close()


class Handler(BaseHTTPRequestHandler):
    server: Door
    timeout = 60

    def log_message(self, *args: Any) -> None:
        pass

    def _head(self, code: int, kind: str, size: Optional[int] = None) -> None:
        self.send_response(code)
        self.send_header("Content-Type", kind)
        if size is not None:
            self.send_header("Content-Length", str(size))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; "
            "connect-src 'self'; media-src blob: mediastream:; frame-ancestors 'none'",
        )
        self.end_headers()

    def _reply(self, code: int, body: bytes, kind: str) -> None:
        self._head(code, kind, len(body))
        self.wfile.write(body)

    def _json(self, value: Any, code: int = 200) -> None:
        self._reply(code, json.dumps(value, ensure_ascii=False).encode(), "application/json")

    def _path(self) -> Optional[str]:
        """What was asked for, or None for a stranger: another site or a guessed address."""
        door = self.server
        token, _, rest = self.path.lstrip("/").partition("/")
        known = hmac.compare_digest(token.encode(), door.token.encode())
        own = self.headers.get("Host") == door.origin.split("//")[1]
        if not known or not own or self.headers.get("Origin") not in (None, door.origin):
            self._reply(404, b"Not found", "text/plain")
            return None
        door.seen = time.monotonic()
        return rest

    def do_GET(self) -> None:
        path = self._path()
        if path is None:
            return
        call = self.server.call
        name, _, query = path.partition("?")
        if name == "":
            with open(_PAGE, encoding="utf-8") as handle:
                text = {k[5:]: v for k, v in call.words.items() if k.startswith("page_")}
                page = handle.read().replace("/*WORDS*/{}", json.dumps(text, ensure_ascii=False))
            page = page.replace('lang="en"', f'lang="{call.language}"')
            self._reply(200, page.encode(), "text/html; charset=utf-8")
        elif name == "state":
            after = query.partition("after=")[2]
            with call.changed:
                if after.isdigit():
                    call.changed.wait_for(lambda: call.version != int(after), timeout=_LOOK_S)
            self._json(call.state())
        elif name == "hello":
            self._json({"version": __version__})
        elif name == "events":
            self._events("app=1" in query)
        else:
            self._reply(404, b"Not found", "text/plain")

    def _events(self, in_app: bool) -> None:
        page = self.server.page
        self._head(200, "text/event-stream")
        self.close_connection = True
        tab = page.join(in_app)
        try:
            while True:
                try:
                    order = tab.get(timeout=_BEAT_S)
                except queue.Empty:
                    self.wfile.write(b": still here\n\n")
                    self.wfile.flush()
                    if not in_app:  # An open tab is wanted. The app nobody sees ends with an idle helper.
                        self.server.seen = time.monotonic()
                    continue
                if order is None:
                    return
                self.wfile.write(f"data: {json.dumps(order, ensure_ascii=False)}\n\n".encode())
                self.wfile.flush()
        except OSError:
            pass
        finally:
            if page.leave(tab):
                self.server.call.page_lost()

    def do_POST(self) -> None:
        path = self._path()
        if path is None:
            return
        size = int(self.headers.get("Content-Length") or 0)
        if not 0 <= size <= _MAX_BODY:
            self._reply(413, b"Too large", "text/plain")
            return
        body = self.rfile.read(size)
        call, page = self.server.call, self.server.page
        if path == "offer":
            page.offered()
            try:
                answer = call.offer(body.decode("utf-8", "replace"))
                self._json({"sdp": answer.sdp, "line": answer.line})
            except Problem as problem:
                self._json({"error": problem.code}, 502)
            return
        try:
            asked = json.loads(body or b"{}")
            assert isinstance(asked, dict)
        except (ValueError, AssertionError):
            self._reply(400, b"Not JSON", "text/plain")
            return
        if path == "heard":
            events = asked.get("events")
            call.engine.heard(str(asked.get("line") or ""), events if isinstance(events, list) else [])
            self._json({})
            return
        if path == "mic":
            call.mic_refused()
        elif path == "silent":
            call.page_silent(bool(asked.get("on")))
        elif path == "broken":
            call.page_broken()
        elif path == "start":
            call.start()
        elif path == "stop":
            call.stop()
        elif path == "sign-in":
            call.sign_in()
        elif path == "mute":
            call.mute()
        elif path == "agents":
            agents = [a for a in asked.get("agents") or [] if isinstance(a, dict)]
            call.set_agents(agents[:200], str(asked.get("target") or ""))
        elif path == "answer":
            call.answer(str(asked.get("address")), str(asked.get("key")))
        elif path == "quit":
            self._json({"ok": True})
            self.server.over.set()
            return
        else:
            self._reply(404, b"Not found", "text/plain")
            return
        self._json(call.state())
