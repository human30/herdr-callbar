"""Voice engines. The rest of the helper knows this much about an engine and nothing more.

An engine is a class with

``name``      for the panel;
``check()``   what is left of its allowance, as ``{"left": percent or None}``; raises ``Problem``
              when a call can't be paid the way the user chose;
``connect(offer, brief, on_event)``  takes the page's WebRTC offer and returns the answer;
``tell(text)``   gives the voice facts to put into its own words;
``say(text)``    gives the voice a line to speak as it stands;
``quiet(text)``  frames that the page sends on its own data channel, for facts that must not be
              spoken unasked; an empty list when the engine has no such thing;
``hang_up()``    ends the call on the engine's side. It may be called twice;
``close()``      frees whatever it started.

``on_event(kind, *values)`` is called from any thread with

``heard, role, text, whole``  words of ``user`` or ``assistant``; ``whole`` is the final text of
              that turn and replaces the partial ones;
``wants, text``  the voice hands over a request, in its own words;
``over, code, detail``  the call ended from the other side: ``dropped``, ``spent`` or ``refused``.

Muse Realtime Voice and Gemini Live both fit this: their function call is ``wants``.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from .. import Problem


@dataclass
class Brief:
    """What a voice is told when a call starts."""

    instructions: str
    history: list[tuple[str, str]] = field(default_factory=list)  # (role, text), oldest first


def build(name: str, config: dict[str, Any], folder: str) -> Any:
    if name == "chatgpt":
        from .chatgpt import ChatGPT

        return ChatGPT(config, folder)
    raise Problem("no_engine", name)
