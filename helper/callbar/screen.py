"""Reads an agent's terminal: its answer to a message, and the question it stopped at.

Core never guesses from the screen what an agent is doing, and neither does this file: it is asked
only after the agent itself reported that it finished or that it is blocked.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Optional

from .ears import bare

MAX_ANSWER = 3600  # Bytes. A voice remembers little, and an answer to be spoken is short.
_FRAME = re.compile(r"[\u2500-\u259f\u2800-\u28ff]+")
_PROMPT = re.compile(r"^\s*[❯›>](?:\s|$)")
_CHROME = re.compile(
    r"\? for shortcuts|esc to (?:interrupt|cancel|exit)|ctrl\+\w to |shift\+tab|accept edits|"
    r"context left|tokens? used|bypass permissions|/help for|enter to (?:select|confirm|send)|"
    r"press (?:enter|esc)\b|↑/↓|tab to ",
    re.I,
)
_OPTION = re.compile(r"^\s*(?:[❯›>*●○◉◯→▶▸]\s*)?(\d)[.)]\s+(\S.*)$")
_POINTED = re.compile(r"^\s*[❯›>*●◉→▶▸]\s*\d[.)]")
_CLOCK = re.compile(r"\b(?:\d+m ?)?\d+(?:\.\d+)?s\b|\b\d+:\d\d(?::\d\d)?\b")
_YES_NO = re.compile(r"[\[(]\s*y(?:es)?\s*/\s*n(?:o)?\s*[\])]", re.I)
_RULE = re.compile(r"^\s*[╭┌]?[─━]{20,}[╮┐]?\s*$")
_BAR = re.compile(r"^\s*┃")


def _plain(line: str) -> str:
    return _FRAME.sub(" ", line).rstrip()


def _without_box(lines: list[str]) -> list[str]:
    """Cut the box that the user types into: a prompt with nothing but footers below it."""
    for at in range(len(lines) - 1, max(-1, len(lines) - 15), -1):
        line = lines[at]
        if _PROMPT.match(line) and not _OPTION.match(line):
            return lines[:at]
        if line.strip() and not _CHROME.search(line):
            break
    return lines


def _below(lines: list[str], message: str) -> Optional[list[str]]:
    """The lines after the last place where ``message`` stands. It may be wrapped there."""
    whole = bare(message)
    wanted = whole[:60]
    for at in range(len(lines) - 1, -1, -1) if wanted else ():
        here = bare(lines[at])
        if not here or not (wanted.startswith(here[:60]) or wanted in here):
            continue
        if wanted not in bare(" ".join(lines[at:at + 8])):
            continue
        left = len(whole)
        while at < len(lines) and left > 0:
            left -= len(bare(lines[at]))
            at += 1
        return lines[at:]
    return None


def answer_to(text: str, *messages: str) -> str:
    """What stands below the first of ``messages`` that is on the screen, at most ``MAX_ANSWER``
    bytes of its end."""
    shown = [_plain(line) for line in text.splitlines()]
    found = (_below(shown, message) for message in messages)
    lines = _without_box(next((below for below in found if below is not None), shown[-60:]))
    tidy: list[str] = []
    for line in lines:
        if not _CHROME.search(line) and (line.strip() or (tidy and tidy[-1])):
            tidy.append(line.strip())
    answer = "\n".join(tidy).strip()
    raw = answer.encode()
    if len(raw) > MAX_ANSWER:
        cut = raw[-MAX_ANSWER:].decode("utf-8", "ignore")
        answer = "… " + (cut.partition("\n")[2] or cut).strip()
    return answer


@dataclass
class Question:
    """What an agent waits for. ``options`` are the choices on its screen, by their digit."""

    text: str
    kind: str = ""  # permission, question or auth, when the agent said so
    options: dict[str, str] = field(default_factory=dict)
    pointed: str = ""  # The option that Enter would confirm.
    yes_no: bool = False

    @property
    def mark(self) -> str:
        """Tells this question from the next one that looks alike. A clock may tick beside it."""
        still = _CLOCK.sub("", self.text)
        return bare(still) + "|" + "|".join(self.options.values())


def _said(lines: list[str]) -> list[str]:
    return [line.strip() for line in lines if line.strip() and not _CHROME.search(line)]


def question_on(text: str, kind: str = "", said: str = "") -> Question:
    lines = [_plain(line) for line in text.splitlines()]
    last: Optional[int] = None
    for at in range(len(lines) - 1, max(-1, len(lines) - 45), -1):
        if _OPTION.match(lines[at]):
            last = at
            break
    options: dict[str, str] = {}
    pointed, first = "", len(lines)
    if last is not None:
        at = last
        while at >= 0 and at > last - 24:
            found = _OPTION.match(lines[at])
            if found:
                number = found.group(1)
                if number in options:
                    break
                options[number] = found.group(2).strip()
                first = at
                if _POINTED.match(lines[at]):
                    pointed = number
                if number == "1":
                    break
            at -= 1
        if "1" not in options:
            options, pointed, first = {}, "", len(lines)
    above = _said(lines[:first])
    if options:  # A dialog is opened by a rule, or has a bar beside it. What it asks stands within.
        shown = text.splitlines()
        ends = (lambda line: not _BAR.match(line)) if _BAR.match(shown[first]) else _RULE.match
        rule = next((at for at in range(first - 1, -1, -1) if ends(shown[at])), -1)
        above = _said(lines[rule + 1:first]) or above
    asked = "\n".join(above[-8:])
    if said and bare(said) not in bare(asked):
        asked = f"{said}\n{asked}".strip()
    return Question(
        text=asked[-900:],
        kind=kind,
        options=dict(sorted(options.items())),
        pointed=pointed,
        yes_no=not options and bool(_YES_NO.search("\n".join(lines[-8:]))),
    )
