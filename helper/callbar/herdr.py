"""Talks to agents through ``hc``, herdr-core's command. ``t7`` is here, ``vps/t7`` is on another
machine, and hc treats both alike, so nothing below knows the difference."""

from __future__ import annotations

import json
import subprocess
from typing import Any

from . import Problem
from .codex import find_program


class Refused(Exception):
    """hc said no. ``kind`` is its own word for the reason, e.g. blocked or unreachable."""

    def __init__(self, kind: str, message: str):
        super().__init__(message)
        self.kind, self.message = kind, message


class Herdr:
    def __init__(self, binary: str = ""):
        self._binary = binary

    def _hc(self, *args: str, timeout: float = 30.0) -> dict[str, Any]:
        command = [find_program("hc", self._binary), *args]
        try:
            done = subprocess.run(
                command, stdin=subprocess.DEVNULL, capture_output=True, timeout=timeout
            )
        except subprocess.TimeoutExpired:
            raise Refused("unavailable", "hc did not answer") from None
        except OSError as exc:
            raise Problem("no_hc", str(exc)) from None
        if done.returncode:
            said = done.stderr.decode("utf-8", "replace").strip()
            try:
                error = json.loads(said.splitlines()[-1])["error"]
                raise Refused(str(error.get("kind")), str(error.get("message")))
            except (ValueError, KeyError, IndexError, TypeError):
                raise Refused("unknown", said[-300:]) from None
        try:
            found = json.loads(done.stdout or b"{}")
        except ValueError:
            found = {}
        return found if isinstance(found, dict) else {}

    def send(self, address: str, text: str) -> dict[str, Any]:
        """Paste and press Enter. hc waits for a draft that a person is typing there."""
        return self._hc("send", "--json", "--", address, text, timeout=100)

    def wait(self, address: str, seconds: int) -> dict[str, Any]:
        return self._hc(
            "wait", "--json", "--timeout", str(seconds), "--", address, timeout=seconds + 30
        )

    def get(self, address: str) -> dict[str, Any]:
        return self._hc("get", "--json", "--", address)

    def read(self, address: str, lines: int = 0) -> str:
        found = self._hc("read", "--json", "--lines", str(lines), "--", address)
        return str(found.get("text") or "")

    def keys(self, address: str, *keys: str) -> None:
        self._hc("keys", "--json", "--", address, *keys)

    def interrupt(self, address: str) -> str:
        found = self._hc("interrupt", "--json", "--timeout", "6", "--", address)
        return str(found.get("outcome") or "")
