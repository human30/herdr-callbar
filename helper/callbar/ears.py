"""What the user said, handed out once.

A voice hands a request over before the last words are written, sometimes in the middle of a
sentence. So words are kept here until somebody takes them: none is lost and none goes out twice.
"""

from __future__ import annotations

import difflib
import time
from dataclasses import dataclass
from typing import Callable

# Words that nobody asked for within this time were small talk with the voice.
KEEP_S = 20.0


def bare(text: str) -> str:
    """Only letters and digits, so that a corrected comma or space changes nothing."""
    return "".join(c for c in text.casefold() if c.isalnum())


def rest_after(whole: str, taken: str) -> str:
    """What ``whole`` says beyond ``taken``, although the final text may correct earlier words."""
    a, b = bare(taken), bare(whole)
    if not a:
        return whole.strip()
    if b.startswith(a):
        end = len(a)
    elif len(b) <= len(a) + 1:
        return ""  # The same words, spelled better.
    else:
        blocks = difflib.SequenceMatcher(None, a, b, autojunk=False).get_matching_blocks()
        end = max((m.b + m.size + (len(a) - m.a - m.size) for m in blocks if m.size), default=0)
    seen = 0
    for place, letter in enumerate(whole):
        if seen >= end:
            return whole[place:].strip(" \t\n.,!?…")
        seen += len(bare(letter))
    return ""


def alike(a: str, b: str) -> bool:
    return difflib.SequenceMatcher(None, bare(a), bare(b), autojunk=False).ratio() > 0.4


@dataclass
class _Said:
    text: str
    at: float


class Ears:
    def __init__(self, clock: Callable[[], float] = time.monotonic):
        self._clock = clock
        self._waiting: list[_Said] = []
        self._open = ""  # The turn that is being spoken now, as heard so far.
        self._gone = ""  # The part of it that was taken already.
        self.last = -1e9  # When the last word came.
        self.began = -1e9  # When the turn of that word began.

    def hear(self, text: str, whole: bool) -> bool:
        """True when a turn ends with words that its already taken part did not have."""
        now = self._clock()
        if text.strip() and (not self._open or self._open == self._gone and now - self.last > 1.5):
            self.began = now
        if not whole:
            self._open += text
            if text.strip():
                self.last = now
            return False
        final = text if text.strip() else self._open
        if self._gone and not alike(final, self._open):
            self._open = self._gone = ""  # The end of the turn before this one never came.
            self.began = now
        left = rest_after(final, self._gone)
        if left:
            self._waiting.append(_Said(left, now))
        late = bool(left and bare(self._gone))
        self._open = self._gone = ""
        return late

    def quiet_for(self) -> float:
        return self._clock() - self.last

    def _parts(self) -> list[str]:
        fresh = self._clock() - KEEP_S
        self._waiting = [s for s in self._waiting if s.at >= fresh]
        now = self._open[len(self._gone):].strip()
        return [s.text for s in self._waiting] + ([now] if bare(now) else [])

    def waiting(self) -> str:
        return " ".join(self._parts())

    def take(self) -> str:
        words = self.waiting()
        self._waiting, self._gone = [], self._open
        return " ".join(words.split())
