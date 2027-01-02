"""ChatGPT Live without the Codex program: the call is asked for where Codex itself asks for it.

Unofficial. OpenAI documents none of this, and the README says what that means for the user. What
is sent follows the public source of Codex. All that is unofficial is in this file and in
``sign_in.py``, in case OpenAI closes this way.

Codex listens to a call on a line of its own. Here the page passes on what it hears on the call's
data channel (``heard``) and sends there what the voice is to be told.
"""

from __future__ import annotations

import json
import threading
import uuid
from typing import Any, Callable

from .. import Problem
from ..sign_in import APP, Keeper, Refused, Unreachable, account_in, send
from . import Answer, Brief
from .common import SPENT, appends, left_of

_SITE = "https://chatgpt.com/backend-api"
_CALLS = "/codex/realtime/calls?intent=quicksilver&architecture=avas"
_MODEL = "gpt-live-1.1-codex"  # The one that Codex asks for.


class WithoutCodex:
    def __init__(self, folder: str, allow_credits: bool):
        self.keeper = Keeper(folder)
        self._allow_credits = allow_credits
        self._lock = threading.Lock()
        self._line = ""  # Names the call that is on.
        self._on_event: Callable[..., None] = lambda *a: None

    def _ask(self, path: str, body: Any = None, seconds: float = 30, **more: str) -> bytes:
        token, renewed = self.keeper.token(), False
        data = None if body is None else json.dumps(body, ensure_ascii=False).encode()
        while True:
            about = account_in(token)
            region = about.get("chatgpt_data_residency") or about.get("chatgpt_compute_residency")
            headers = {
                "Authorization": f"Bearer {token}",
                "ChatGPT-Account-ID": str(about.get("chatgpt_account_id") or ""),
                "originator": APP,
                **({"x-openai-internal-codex-residency": str(region)} if region else {}),
                **({"Content-Type": "application/json"} if data else {}),
                **more,
            }
            try:
                return send(_SITE + path, data=data, headers=headers, timeout=seconds)
            except Refused as exc:
                if exc.status == 401 and not renewed:
                    token, renewed = self.keeper.token(turned_down=token), True
                    continue
                if exc.status == 401:
                    raise Problem("signed_out") from None
                spent = exc.code != "voice_limit" and SPENT.search(f"{exc.code} {exc}")
                raise Problem("spent" if spent else "refused", str(exc)) from None
            except Unreachable as exc:
                raise Problem("unreachable", str(exc)) from None

    def plan(self) -> dict[str, Any]:
        """What is left of the plan. Refuses whatever would be paid with credits."""
        try:
            found = json.loads(self._ask("/wham/usage"))
            limit = found.get("rate_limit") or {}
            windows = [limit.get(f"{name}_window") or {} for name in ("primary", "secondary")]
            reached = (found.get("rate_limit_reached_type") or {}).get("type")
        except (ValueError, AttributeError):
            raise Problem("plan_unknown") from None
        return left_of(
            [(window.get("used_percent"), window.get("reset_at")) for window in windows],
            bool(reached) or limit.get("allowed") is False,
            self._allow_credits,
        )

    def connect(self, offer: str, brief: Brief, on_event: Callable[..., None]) -> Answer:
        session: dict[str, Any] = {
            "model": _MODEL,
            "instructions": brief.instructions,
            "delegation": {"type": "client"},
        }
        if brief.history:
            session["initial_items"] = [
                {"type": "message", "role": role, "content": [
                    {"type": "output_text" if role == "assistant" else "input_text", "text": text}]}
                for role, text in brief.history
            ]  # fmt: skip
        line = str(uuid.uuid4())
        with self._lock:
            self._line, self._on_event = line, on_event
        names = {name: line for name in ("session-id", "thread-id", "x-session-id")}
        answer = self._ask(
            _CALLS, {"sdp": offer, "session": session}, 40, **names, **{"OpenAI-Alpha": "quicksilver=v2"}
        ).decode("utf-8", "replace")
        if not answer.startswith("v=0"):
            raise Problem("refused", "no call in the answer")
        return Answer(answer, line)

    def heard(self, line: str, events: list[Any]) -> None:
        for event in events:
            with self._lock:
                if not line or line != self._line:
                    return  # Of a call that is over.
                on_event = self._on_event
            if isinstance(event, dict):
                self._event(event, on_event)

    def _event(self, event: dict[str, Any], on_event: Callable[..., None]) -> None:
        kind, item, turn = event.get("type"), _dict(event.get("item")), _dict(event.get("turn"))
        if kind in ("input_transcript.added", "output_transcript.added"):
            role = "user" if kind.startswith("input") else "assistant"
            on_event("heard", role, str(item.get("text") or ""), False)
        elif kind == "turn.done" and turn.get("role") in ("user", "assistant"):
            on_event("heard", turn["role"], str(turn.get("transcript") or ""), True)
        elif kind == "delegation.created" and item.get("target") == "client":
            parts = item.get("content") if isinstance(item.get("content"), list) else []
            words = "".join(str(_dict(part).get("text") or "") for part in parts)
            on_event("wants", words.strip())
        elif kind == "error":
            error = event.get("error")
            said = _dict(error).get("message") or (error if isinstance(error, str) else event.get("message"))
            said = str(said or "")
            self.hang_up()
            on_event("over", "spent" if SPENT.search(said) else "dropped", said[:300])

    def tell(self, text: str) -> list[str]:
        return appends(text)

    def say(self, text: str) -> list[str]:
        return appends(text, "speakable")

    def hang_up(self) -> None:
        """The page ends the call itself. From here on nothing that it still passes on counts."""
        with self._lock:
            self._line = ""

    def close(self) -> None:
        self.hang_up()


def _dict(value: Any) -> dict[str, Any]:
    return value if isinstance(value, dict) else {}
