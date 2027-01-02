"""Voice engines. The rest of the helper knows this much about an engine and nothing more.

An engine is a class with

``name``      for the panel;
``check()``   what is left of its allowance, as ``{"left": percent or None}``; raises ``Problem``
              when a call can't be paid the way the user chose;
``connect(offer, brief, on_event)``  takes the page's WebRTC offer and returns an ``Answer``;
``heard(line, events)``  what the page heard on the data channel of the call named ``line``. Only
              for an engine whose answers name one;
``tell(text)``   gives the voice facts to put into its own words;
``say(text)``    gives the voice a line to speak as it stands;
``quiet(text)``  gives the voice facts that must not be spoken unasked;
``hang_up()``    ends the call on the engine's side. It may be called twice;
``close()``      frees whatever it started.

``tell``, ``say`` and ``quiet`` return the messages that the page has to send on its data channel,
and an empty list when the engine has passed the words on itself.

An engine that the user signs in to here raises one of ``strings.SIGN_IN`` when that is missing, and has

``sign_in(words, done)``  returns the page to open in the browser, and calls ``done`` with a
              ``Problem`` or None when the user is through;
``stop_sign_in()``  forgets that page;
``sign_out()``      ends the sign-in. None when there was none, False when that wasn't confirmed.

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


@dataclass
class Answer:
    """The other end of a call. ``line`` names it when the page has to pass on what it hears."""

    sdp: str
    line: str = ""


def build(name: str, config: dict[str, Any], folder: str) -> Any:
    """``folder`` is Callbar's own, for what an engine has to keep."""
    if name == "chatgpt":
        from .chatgpt import ChatGPT

        return ChatGPT(config, folder)
    raise Problem("no_engine", name)
