"""What both ways to ChatGPT Live share: the words on a call's data channel and the plan's limit."""

from __future__ import annotations

import json
import re
import time
from typing import Any

from .. import Problem

SPENT = re.compile(r"\b429\b|usage.?limit|limit (?:was |is )?reached|quota|allowance", re.I)
_MAX_APPEND = 500  # Bytes in one message, the same limit that Codex keeps.


def appends(text: str, channel: str = "") -> list[str]:
    """Messages that give the voice ``text``. Without a channel it tells the user about it,
    ``speakable`` is a line to speak, and ``commentary`` is only for the voice to know."""
    return [
        json.dumps({
            "type": "session.context.append",
            **({"channel": channel} if channel else {}),
            "content": [{"type": "input_text", "text": piece}],
        }, ensure_ascii=False)
        for piece in pieces(text, _MAX_APPEND)
    ]  # fmt: skip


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


def left_of(windows: list[tuple[Any, Any]], reached: bool, allow_credits: bool) -> dict[str, Any]:
    """What is left, from each limit's used percent and the time when it starts anew. Refuses
    whatever would be paid with money or credits."""
    known = [(float(used), resets) for used, resets in windows if _number(used) and used >= 0]
    full = [resets for used, resets in known if used >= 100]
    if (full or reached) and not allow_credits:
        resets = [at for at in full if _number(at)]
        raise Problem("spent", time.strftime("%m-%d %H:%M", time.localtime(max(resets))) if resets else "")
    if not known:
        raise Problem("plan_unknown")
    return {"left": max(0, round(100 - max(used for used, _ in known)))}


def _number(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)
