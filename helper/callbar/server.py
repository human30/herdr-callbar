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
from typing import Any, Optional

from . import Problem, __version__
from .call import Call

_PAGE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "page.html")
_MAX_BODY = 256 * 1024
_LOOK_S = 20.0
_CALL_WAIT_S = 6.0


class Page:
    """The browser tab that carries the sound. The newest one is the one in use."""

    def __init__(self, url: str, folder: str, browser: str = ""):
        self.url, self._browser = url, browser
        self._allowed = os.path.join(folder, "mic-allowed")
        self._tab: Optional[queue.Queue[Optional[dict[str, Any]]]] = None
        self._lock = threading.Lock()
        self._offered = threading.Event()
        self.wanted = False
        self.call_state: Any = None

    def join(self) -> "queue.Queue[Optional[dict[str, Any]]]":
        tab: queue.Queue[Optional[dict[str, Any]]] = queue.Queue()
        with self._lock:
            old, self._tab = self._tab, tab
        if old:
            old.put({"do": "retire"})
            old.put(None)
        if self.wanted:
            tab.put({"do": "call"})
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

    def call(self) -> None:
        """Have a tab make an offer; open one if there is none or the old one sleeps."""
        self.wanted = True
        self._offered.clear()
        if self._send({"do": "call"}) and self._offered.wait(_CALL_WAIT_S):
            return
        if not self.wanted:
            return
        # Behind the window once the microphone is allowed, in front as long as it isn't.
        quiet = os.path.exists(self._allowed)
        self._open(quiet)
        if quiet and not self._offered.wait(_CALL_WAIT_S * 2) and self.wanted:
            self._open(False)

    def offered(self) -> None:
        self.wanted = False
        self._offered.set()
        with open(self._allowed, "w", encoding="utf-8"):
            pass

    def hang_up(self) -> None:
        self.wanted = False
        self._offered.set()
        self._send({"do": "hang_up"})

    def mute(self, on: bool) -> None:
        self._send({"do": "mute", "on": on})

    def frames(self, frames: list[str]) -> None:
        if frames:
            self._send({"do": "frames", "frames": frames})

    def _open(self, quiet: bool) -> None:
        if os.environ.get("CALLBAR_NO_BROWSER"):
            return
        if sys.platform == "darwin":
            command = ["open", *(["-g"] if quiet else []),
                       *(["-a", self._browser] if self._browser else []), self.url]  # fmt: skip
        else:
            command = [self._browser or "xdg-open", self.url]
        try:
            subprocess.Popen(
                command, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL, start_new_session=True,
            )  # fmt: skip
        except OSError:
            pass  # The bar says that no tab opened.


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
            self._events()
        else:
            self._reply(404, b"Not found", "text/plain")

    def _events(self) -> None:
        page = self.server.page
        self._head(200, "text/event-stream")
        self.close_connection = True
        tab = page.join()
        try:
            while True:
                try:
                    order = tab.get(timeout=5)
                except queue.Empty:
                    self.wfile.write(b": still here\n\n")
                    self.wfile.flush()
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
                self._json({"sdp": call.offer(body.decode("utf-8", "replace"))})
            except Problem as problem:
                self._json({"error": problem.code}, 502)
            return
        try:
            asked = json.loads(body or b"{}")
            assert isinstance(asked, dict)
        except (ValueError, AssertionError):
            self._reply(400, b"Not JSON", "text/plain")
            return
        if path == "mic":
            call.mic_refused()
        elif path == "silent":
            call.page_silent(bool(asked.get("on")))
        elif path == "broken":
            call.post(call._event, "over", "dropped", "webrtc")
        elif path == "start":
            call.start()
        elif path == "stop":
            call.stop()
        elif path == "mute":
            call.mute(bool(asked.get("on")))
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
