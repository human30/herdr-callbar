"""Talks to the user's own Codex client through ``codex app-server``.

The ChatGPT sign-in stays where OpenAI's client keeps it: this file never reads, holds or sends
a credential. It starts the installed ``codex`` command and exchanges JSON lines with it.
Taken from human30/is-chatgpt-mcp and cut down to what one voice call needs.
"""

from __future__ import annotations

import itertools
import json
import os
import re
import shutil
import subprocess
import threading
import time
from typing import Any, Callable, Optional

from . import Problem, __version__

# A gateway set as Codex's default provider would bill somebody else, so it is never used.
PROVIDER = "openai"

# Everything else stays out of the client's environment. OPENAI_API_KEY above all: Codex can
# fall back to it, and then a call is billed per token.
_KEPT_ENV = {
    "ALL_PROXY", "CODEX_HOME", "DBUS_SESSION_BUS_ADDRESS", "HOME", "HTTPS_PROXY", "HTTP_PROXY",
    "LANG", "LC_ALL", "LC_CTYPE", "LOGNAME", "NO_PROXY", "PATH", "SHELL", "SSL_CERT_DIR",
    "SSL_CERT_FILE", "TMPDIR", "USER", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_RUNTIME_DIR",
    "__CF_USER_TEXT_ENCODING",
}  # fmt: skip
_QUIET = [
    "item/agentMessage/delta",
    "item/reasoning/summaryPartAdded",
    "item/reasoning/summaryTextDelta",
    "item/reasoning/textDelta",
    "item/commandExecution/outputDelta",
    "thread/realtime/outputAudio/delta",
]
# The Codex behind the voice is never to do anything, so whatever it would ask is declined.
_DECLINED: dict[str, Any] = {
    "item/commandExecution/requestApproval": {"decision": "decline"},
    "item/fileChange/requestApproval": {"decision": "decline"},
    "item/permissions/requestApproval": {"permissions": {}},
    "mcpServer/elicitation/request": {"action": "decline", "content": None},
    "item/tool/requestUserInput": {"answers": {}},
}
_EXTRA_PATH = [os.path.expanduser("~/.local/bin"), "/opt/homebrew/bin", "/usr/local/bin"]

Watcher = Callable[[str, dict[str, Any]], None]


class RpcFailed(Exception):
    """Codex answered a request with an error."""


def find_program(name: str, chosen: str = "") -> str:
    """A program's full path. Apps started from a dock have a short PATH, so look around."""
    found = shutil.which(os.path.expanduser(chosen or name))
    if found:
        return found
    if chosen:
        raise Problem(f"no_{name}")
    for folder in _EXTRA_PATH:
        place = os.path.join(folder, name)
        if os.path.isfile(place) and os.access(place, os.X_OK):
            return place
    raise Problem(f"no_{name}")


def environment() -> dict[str, str]:
    env = {k: v for k, v in os.environ.items() if k.upper() in _KEPT_ENV}
    folders = [f for f in env.get("PATH", "").split(os.pathsep) if f]
    env["PATH"] = os.pathsep.join(folders + [f for f in _EXTRA_PATH if f not in folders])
    return env


class Connection:
    """One running ``codex app-server`` and everything that waits for its messages."""

    def __init__(self, command: list[str], cwd: str):
        self._ids = itertools.count(1)
        self._lock = threading.Lock()
        self._write_lock = threading.Lock()
        self._pending: dict[int, dict[str, Any]] = {}
        self._watchers: dict[str, Watcher] = {}
        self._errors: list[str] = []
        self.closed = threading.Event()
        try:
            self._process = subprocess.Popen(
                command,
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                cwd=cwd,
                env=environment(),
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
        except OSError as exc:
            raise Problem("codex_broken", str(exc.strerror)) from None
        threading.Thread(target=self._read, name="codex-reader", daemon=True).start()
        threading.Thread(target=self._drain_errors, daemon=True).start()

    # -- wire --

    def _send(self, message: dict[str, Any]) -> None:
        raw = json.dumps(message, ensure_ascii=False, separators=(",", ":")).encode(
            "utf-8", "replace"
        )
        with self._write_lock:
            try:
                assert self._process.stdin is not None
                self._process.stdin.write(raw + b"\n")
                self._process.stdin.flush()
            except (OSError, ValueError):
                self._end()

    def request(self, method: str, params: Any = None, timeout: float = 60.0) -> dict[str, Any]:
        number = next(self._ids)
        slot: dict[str, Any] = {"done": threading.Event()}
        with self._lock:
            self._pending[number] = slot
        message: dict[str, Any] = {"id": number, "method": method}
        if params is not None:
            message["params"] = params
        if not self.closed.is_set():
            self._send(message)
        else:
            slot["done"].set()
        answered = slot["done"].wait(timeout)
        with self._lock:
            self._pending.pop(number, None)
        answer = slot.get("answer")
        if answer is None:
            if answered:
                raise Problem("codex_broken", self.last_words())
            raise Problem("codex_broken", f"no answer to {method}")
        if "error" in answer:
            error = answer["error"]
            said = error.get("message") if isinstance(error, dict) else error
            raise RpcFailed(str(said or "unknown error")[:600])
        result = answer.get("result")
        return result if isinstance(result, dict) else {}

    def notify(self, method: str) -> None:
        self._send({"method": method})

    def watch(self, thread_id: str, watcher: Optional[Watcher]) -> None:
        """Send this thread's events to ``watcher``; None ends that."""
        with self._lock:
            if watcher is None:
                self._watchers.pop(thread_id, None)
            else:
                self._watchers[thread_id] = watcher

    def _read(self) -> None:
        assert self._process.stdout is not None
        for line in self._process.stdout:
            try:
                message = json.loads(line.decode("utf-8", "replace"))
            except ValueError:
                continue
            if isinstance(message, dict):
                self._receive(message)
        self._end()

    def _receive(self, message: dict[str, Any]) -> None:
        method = message.get("method")
        if not isinstance(method, str):
            with self._lock:
                slot = self._pending.get(message.get("id"))  # type: ignore[arg-type]
            if slot:
                slot["answer"] = message
                slot["done"].set()
            return
        if "id" in message:
            reply: dict[str, Any] = {"id": message["id"]}
            if method in _DECLINED:
                reply["result"] = _DECLINED[method]
            else:
                reply["error"] = {"code": -32601, "message": "Not supported by this client"}
            self._send(reply)
            return
        params = message.get("params")
        params = params if isinstance(params, dict) else {}
        with self._lock:
            watcher = self._watchers.get(str(params.get("threadId")))
        if watcher:
            watcher(method, params)

    def _drain_errors(self) -> None:
        assert self._process.stderr is not None
        for line in self._process.stderr:
            self._errors.append(line.decode("utf-8", "replace").strip())
            del self._errors[:-20]

    def last_words(self) -> str:
        said = re.sub(r"\x1b\[[0-9;]*m", "", " ".join(self._errors[-3:]))
        return re.sub(r"(?i)(bearer\s+|\bsk-|\beyJ)\S+", r"\1[hidden]", said)[-400:]

    def _end(self) -> None:
        with self._lock:
            if self.closed.is_set():
                return
            self.closed.set()
            waiting = list(self._pending.values())
            watchers = list(self._watchers.values())
        for slot in waiting:
            slot["done"].set()
        for watcher in watchers:
            watcher("closed", {})

    def close(self) -> None:
        """Codex shuts down by itself when its input ends."""
        try:
            if self._process.stdin:
                self._process.stdin.close()
            self._process.wait(5)
        except (OSError, ValueError, subprocess.TimeoutExpired):
            self._process.kill()


class Codex:
    """The user's Codex client: started for a call, stopped when nobody talks any more."""

    def __init__(self, binary: str, folder: str, allow_credits: bool = False):
        self._binary, self._folder, self._allow_credits = binary, folder, allow_credits
        self._connection: Optional[Connection] = None
        self._lock = threading.RLock()

    def connect(self) -> Connection:
        with self._lock:
            if self._connection and not self._connection.closed.is_set():
                return self._connection
            os.makedirs(self._folder, exist_ok=True)
            command = [find_program("codex", self._binary), "app-server"]
            connection = Connection(command, self._folder)
            info = {"name": "herdr_callbar", "title": "Herdr Callbar", "version": __version__}
            wants = {"experimentalApi": True, "optOutNotificationMethods": _QUIET}
            try:
                connection.request("initialize", {"clientInfo": info, "capabilities": wants}, 30)
            except (RpcFailed, Problem) as exc:
                connection.close()
                raise Problem("codex_broken", str(exc)) from None
            connection.notify("initialized")
            self._connection = connection
            return connection

    def close(self) -> None:
        with self._lock:
            if self._connection:
                self._connection.close()
            self._connection = None

    def plan(self) -> dict[str, Any]:
        """What is left of the plan. Refuses whatever would be paid with money or credits."""
        connection = self.connect()
        try:
            account = connection.request("account/read", {"refreshToken": False}).get("account")
            if not isinstance(account, dict):
                raise Problem("signed_out")
            if account.get("type") != "chatgpt":
                raise Problem("paid_sign_in")
            limits = connection.request("account/rateLimits/read")
        except RpcFailed as exc:
            raise Problem("codex_broken", str(exc)) from None
        bucket = limits.get("rateLimits")
        bucket = bucket if isinstance(bucket, dict) else {}
        windows = [w for w in (bucket.get("primary"), bucket.get("secondary")) if _used(w) >= 0]
        full = [w for w in windows if _used(w) >= 100]
        reached = bucket.get("rateLimitReachedType") or limits.get("ordinaryUsageAllowed") is False
        if (full or reached) and not self._allow_credits:
            resets = [w["resetsAt"] for w in full if isinstance(w.get("resetsAt"), (int, float))]
            raise Problem("spent", time.strftime("%m-%d %H:%M", time.localtime(max(resets)))
                          if resets else "")  # fmt: skip
        if not windows:
            raise Problem("plan_unknown")
        return {"left": max(0, round(100 - max(_used(w) for w in windows)))}

    def start_thread(self, model: str) -> str:
        """The locked conversation that Codex wants behind a voice. It has no tools."""
        connection = self.connect()
        off = (
            "apps", "browser_use", "computer_use", "goals", "hooks", "image_generation",
            "memories", "multi_agent", "multi_agent_v2", "plugins", "shell_tool", "view_image",
        )  # fmt: skip
        try:
            config = connection.request("config/read", {"includeLayers": False}).get("config")
        except RpcFailed:
            config = {}
        servers = config.get("mcp_servers") if isinstance(config, dict) else None
        order = {
            "ephemeral": True,
            "approvalPolicy": "never",
            "sandbox": "read-only",
            "modelProvider": PROVIDER,
            "model": model,
            "cwd": self._folder,
            "config": {
                "features": dict.fromkeys(off, False),
                "mcp_servers": {name: {"enabled": False} for name in servers or {}},
                "agents": {"enabled": False},
                "skills": {"include_instructions": False, "bundled": {"enabled": False}},
                "web_search": "disabled",
            },
        }
        try:
            started = connection.request("thread/start", order, 60)
        except RpcFailed as exc:
            raise Problem("codex_broken", str(exc)) from None
        return str((started.get("thread") or {}).get("id") or "")


def _used(window: Any) -> float:
    used = window.get("usedPercent") if isinstance(window, dict) else None
    return float(used) if isinstance(used, (int, float)) else -1.0
