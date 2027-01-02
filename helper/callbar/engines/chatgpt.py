"""ChatGPT Live on the user's plan. There are two ways to it, and a call takes the first that works:

1. ``without_codex.py``, when the user signed in here. That sign-in is made for nothing but this.
2. ``with_codex.py``, when there is a Codex program that is signed in to ChatGPT.

When neither works, the bar offers the sign-in for the first one.
"""

from __future__ import annotations

from typing import Any, Callable, Optional

from .. import Problem
from ..sign_in import SignIn
from . import Answer, Brief
from .common import appends
from .with_codex import WithCodex
from .without_codex import WithoutCodex


class ChatGPT:
    name = "ChatGPT"

    def __init__(self, config: dict[str, Any], folder: str):
        credits = bool(config.get("allow_credits"))
        self._own = WithoutCodex(folder, credits)
        self._codex = WithCodex(str(config.get("codex") or ""), folder, credits)
        self._way: Any = None  # The one that the call goes through.
        self._attempt: Optional[SignIn] = None

    def _pick(self) -> tuple[Any, dict[str, Any]]:
        """The way to take, and what is left of its plan."""
        found = []
        for way in (self._own, self._codex):
            try:
                return way, way.plan()
            except Problem as problem:
                if problem.code == "spent":
                    raise  # Going on with another sign-in would be a way around the limit.
                found.append(problem)
        own, codex = found
        # That there is no Codex, or none signed in to ChatGPT, is fine. That it fails has to be said.
        fails = codex.detail if codex.code == "no_codex" else codex.code not in ("signed_out", "paid_sign_in")
        raise codex if own.code == "sign_in" and fails else own

    def check(self) -> dict[str, Any]:
        way = self._way
        return dict(way.plan() if way else self._pick()[1])

    def connect(self, offer: str, brief: Brief, on_event: Callable[..., None]) -> Answer:
        self.hang_up()
        way, _ = self._pick()
        self._way = way
        answer: Answer = way.connect(offer, brief, on_event)
        return answer

    def heard(self, line: str, events: list[Any]) -> None:
        self._own.heard(line, events)

    def tell(self, text: str) -> list[str]:
        return list(self._way.tell(text)) if self._way else []

    def say(self, text: str) -> list[str]:
        return list(self._way.say(text)) if self._way else []

    def quiet(self, text: str) -> list[str]:
        # Codex's own append has no quiet kind, and without a channel the voice speaks it.
        return appends(text, "commentary")

    def hang_up(self) -> None:
        self._way = None
        for way in (self._own, self._codex):  # Either may be in the middle of starting a call.
            way.hang_up()

    def sign_in(self, words: dict[str, str], done: Callable[[Optional[Problem]], None]) -> str:
        self.stop_sign_in()
        self._attempt = SignIn(self._own.keeper, words, done)
        return self._attempt.page

    def stop_sign_in(self) -> None:
        attempt, self._attempt = self._attempt, None
        if attempt:
            attempt.cancel()

    def sign_out(self) -> Optional[bool]:
        return self._own.keeper.sign_out()

    def close(self) -> None:
        self.stop_sign_in()
        self._own.close()
        self._codex.close()
