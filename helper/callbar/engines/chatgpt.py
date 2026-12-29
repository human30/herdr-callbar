"""ChatGPT Live on the user's plan, through the user's own signed-in Codex client.

Codex opens the call (``thread/realtime/start``, which OpenAI marks as experimental) and tells us
what is said. Whenever the voice hands over a request, Codex also starts a turn of its own model.
That turn is stopped at once: the request belongs to an agent in Herdr, and the plan shouldn't
pay for a second model. ``clientManagedHandoffs`` keeps Codex from answering the voice itself.
"""

from __future__ import annotations

import json
import re
import threading
from typing import Any, Callable, Optional

from .. import Problem
from ..codex import Codex, Connection, RpcFailed
from . import Brief

_ANSWER_WAIT_S = 45.0
_MAX_APPEND = 500  # Bytes in one append on the data channel, the same limit that Codex keeps.
_SPENT = re.compile(r"\b429\b|usage.?limit|limit (?:was |is )?reached|quota|allowance", re.I)
_MODEL = "gpt-6-luna"  # Never answers. A small one, in case a stop comes too late.


class ChatGPT:
    name = "ChatGPT"

    def __init__(self, config: dict[str, Any], folder: str):
        self._codex = Codex(config.get("codex", ""), folder, bool(config.get("allow_credits")))
        self._lock = threading.Lock()
        self._connection: Optional[Connection] = None
        self._thread = ""
        self._answer = ""
        self._refusal = ""
        self._ready = threading.Event()
        self._on_event: Callable[..., None] = lambda *a: None

    def check(self) -> dict[str, Any]:
        return self._codex.plan()

    def connect(self, offer: str, brief: Brief, on_event: Callable[..., None]) -> str:
        self.hang_up()
        self._codex.plan()
        connection = self._codex.connect()
        thread = self._codex.start_thread(_MODEL)
        self._answer = self._refusal = ""
        self._ready.clear()
        with self._lock:
            self._connection, self._thread, self._on_event = connection, thread, on_event
        connection.watch(thread, lambda method, params: self._event(thread, method, params))
        order: dict[str, Any] = {
            "threadId": thread,
            "version": "v3",
            "outputModality": "audio",
            "transport": {"type": "webrtc", "sdp": offer},
            "includeStartupContext": False,
            "clientManagedHandoffs": True,
            "prompt": brief.instructions,
        }
        if brief.history:
            order["initialItems"] = [{"role": r, "text": t} for r, t in brief.history]
        try:
            connection.request("thread/realtime/start", order, 60)
        except RpcFailed as exc:
            self.hang_up()
            raise self._problem(str(exc)) from None
        self._ready.wait(_ANSWER_WAIT_S)
        if not self._answer:
            refusal = self._refusal
            self.hang_up()
            raise self._problem(refusal)
        return self._answer

    @staticmethod
    def _problem(said: str) -> Problem:
        return Problem("spent" if _SPENT.search(said) else "refused", said[:300])

    def _event(self, thread: str, method: str, params: dict[str, Any]) -> None:
        if thread != self._thread:
            return
        if method == "thread/realtime/sdp":
            self._answer = str(params.get("sdp") or "")
            self._ready.set()
        elif method == "thread/realtime/transcript/delta":
            self._on_event("heard", str(params.get("role")), str(params.get("delta") or ""), False)
        elif method == "thread/realtime/transcript/done":
            self._on_event("heard", str(params.get("role")), str(params.get("text") or ""), True)
        elif method == "thread/realtime/itemAdded":
            item = params.get("item") or {}
            if item.get("type") == "handoff_request":
                self._on_event("wants", str(item.get("input_transcript") or "").strip())
        elif method == "turn/started":
            self._later("turn/interrupt", {"turnId": (params.get("turn") or {}).get("id")})
        elif method == "thread/realtime/error":
            self._over(str(params.get("message") or ""))
        elif method in ("thread/realtime/closed", "closed"):
            self._over("")

    def _over(self, said: str) -> None:
        if not self._ready.is_set():
            self._refusal = said or "closed"
            self._ready.set()
            return
        with self._lock:
            thread, self._thread = self._thread, ""
        if thread:
            code = "spent" if _SPENT.search(said) else "dropped"
            self._on_event("over", code, said[:300])
            self._leave(thread)

    def _later(self, method: str, params: dict[str, Any]) -> None:
        """Ask Codex without waiting: its reader thread calls us and must not wait for itself."""
        connection, thread = self._connection, self._thread

        def ask() -> None:
            try:
                assert connection is not None
                connection.request(method, {"threadId": thread, **params}, 15)
            except (RpcFailed, Problem):
                pass  # The turn or the call was over already.

        if connection and thread:
            threading.Thread(target=ask, daemon=True).start()

    def _append(self, method: str, params: dict[str, Any]) -> None:
        connection, thread = self._connection, self._thread
        if connection and thread:
            try:
                connection.request(method, {"threadId": thread, **params}, 15)
            except (RpcFailed, Problem):
                pass  # The call has just ended, and its end is reported by itself.

    def tell(self, text: str) -> None:
        self._append("thread/realtime/appendText", {"text": text, "role": "developer"})

    def say(self, text: str) -> None:
        self._append("thread/realtime/appendSpeech", {"text": text})

    def quiet(self, text: str) -> list[str]:
        # Codex's own append has no quiet kind, and without a channel the voice speaks it.
        return [
            json.dumps({
                "type": "session.context.append",
                "channel": "commentary",
                "content": [{"type": "input_text", "text": piece}],
            }, ensure_ascii=False)
            for piece in pieces(text, _MAX_APPEND)
        ]  # fmt: skip

    def hang_up(self) -> None:
        with self._lock:
            thread, self._thread = self._thread, ""
        if thread:
            self._leave(thread)

    def _leave(self, thread: str) -> None:
        connection = self._connection

        def leave() -> None:
            assert connection is not None
            for method in ("thread/realtime/stop", "thread/unsubscribe"):
                try:
                    connection.request(method, {"threadId": thread}, 10)
                except (RpcFailed, Problem):
                    pass
            connection.watch(thread, None)

        if connection:
            leaving = threading.Thread(target=leave, daemon=True)
            leaving.start()
            if threading.current_thread().name != "codex-reader":
                leaving.join(12)  # Never open a second call while the first one may still run.

    def close(self) -> None:
        self.hang_up()
        self._codex.close()


def pieces(text: str, limit: int) -> list[str]:
    """Pieces of at most ``limit`` bytes that never cut a letter in two."""
    found, now, size = [], "", 0
    for letter in text:
        width = len(letter.encode())
        if now and size + width > limit:
            found.append(now)
            now, size = "", 0
        now += letter
        size += width
    return [*found, now] if now else found
