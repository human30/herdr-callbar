"""Signs in to ChatGPT in the browser, for calls without the Codex program, and keeps that working.

OpenAI documents none of this for other programs, and the README says what that means. It follows
the public source of Codex (https://github.com/openai/codex) and uses Codex's public ID, so
OpenAI's page says Codex. Taken from human30/is-chatgpt-mcp and cut down to one account.

The password is typed on OpenAI's page only. What comes here are tokens. They stay in one file that
only the user can read, they go to OpenAI and nowhere else, and nothing prints, logs or shows one.
"""

from __future__ import annotations

import base64
import fcntl
import hashlib
import hmac
import html
import json
import os
import secrets
import ssl
import sys
import tempfile
import threading
import time
from contextlib import contextmanager
from http.client import HTTPException
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Callable, Iterator, Optional
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import (
    HTTPRedirectHandler,
    HTTPSHandler,
    OpenerDirector,
    Request,
    build_opener,
)  # fmt: skip

from . import Problem, __version__

ISSUER = "https://auth.openai.com"
CLIENT_ID = "app_EMoamEEZ73f0CkXaXp7hrann"  # Codex's public one. This sign-in knows no other.
APP = "herdr-callbar"  # Every request says honestly who asks.
ABOUT = "https://api.openai.com/auth"  # Where a token says which account it is for.
FILE = "sign-in.json"
PORTS = (1455, 1457)  # OpenAI sends the browser back to these two only.

_SCOPES = "openid profile email offline_access"
_RENEW_BEFORE_S = 300
_PAGE_FOR_S = 900.0
_LOCK_WAIT_S = 60.0
_MAX_ANSWER = 1024 * 1024
# After these, only a new sign-in helps.
_OVER = frozenset({
    "invalid_grant", "invalid_refresh_token", "token_expired", "refresh_token_expired",
    "refresh_token_invalidated", "refresh_token_reused",
})  # fmt: skip


# -- talking to OpenAI --


class Refused(Exception):
    """OpenAI answered with an error. ``code`` is its own word for it, ``said`` its sentence."""

    def __init__(self, status: int, raw: bytes):
        self.status = status
        self.code, self.said = _error_in(raw)
        super().__init__(f"{self.said or self.code or 'no reason given'} (HTTP {status})")


class Unreachable(Exception):
    """OpenAI could not be reached, or stopped in the middle of an answer."""


def _error_in(raw: bytes) -> tuple[str, str]:
    """The code and the sentence, from the shapes that OpenAI uses for errors."""
    try:
        body = json.loads(raw)
    except ValueError:
        return "", ""
    body = body if isinstance(body, dict) else {}
    error, limit = body.get("error"), body.get("voice_limit_message")
    if isinstance(limit, dict) and limit.get("description_markdown"):
        return "voice_limit", str(limit["description_markdown"])[:300]
    if isinstance(error, str):
        return error, str(body.get("error_description") or "")[:300]
    if not isinstance(error, dict):
        error = {"message": body.get("detail") or body.get("message")}
    said = error.get("message")
    return str(error.get("code") or error.get("type") or ""), said[:300] if isinstance(said, str) else ""


class _StayHere(HTTPRedirectHandler):
    def redirect_request(self, *args: Any) -> None:
        return None  # A redirect would carry the token to an address nobody checked.


_opener: Optional[OpenerDirector] = None


def send(url: str, *, data: Optional[bytes] = None, headers: Any = None, timeout: float = 30) -> bytes:
    """Ask OpenAI and return the whole answer."""
    global _opener
    if _opener is None:
        context = ssl.create_default_context()
        if sys.platform == "darwin" and os.path.isfile("/etc/ssl/cert.pem"):
            # Python from python.org knows no certificates until its own script was run.
            context.load_verify_locations("/etc/ssl/cert.pem")
        _opener = build_opener(HTTPSHandler(context=context), _StayHere())
    about = {"User-Agent": f"{APP}/{__version__}", **(headers or {})}
    try:
        with _opener.open(Request(url, data=data, headers=about), timeout=timeout) as answer:
            return bytes(answer.read(_MAX_ANSWER))
    except HTTPError as exc:
        with exc:
            try:
                raw = exc.read(_MAX_ANSWER)
            except (OSError, HTTPException):
                raw = b""
        raise Refused(exc.code, raw) from None
    except (URLError, OSError, HTTPException) as exc:
        raise Unreachable(str(getattr(exc, "reason", None) or exc)[:200]) from None


def _trade(form: dict[str, str]) -> dict[str, Any]:
    """Trade a code or a refresh token for new tokens."""
    if form["grant_type"] == "refresh_token":
        raw, kind = json.dumps(form), "application/json"
    else:
        raw, kind = urlencode(form), "application/x-www-form-urlencoded"
    headers = {"Content-Type": kind, "Accept": "application/json"}
    try:
        found = json.loads(send(f"{ISSUER}/oauth/token", data=raw.encode(), headers=headers))
    except ValueError:
        raise Unreachable("the answer was not JSON") from None
    return found if isinstance(found, dict) else {}


def claims_in(token: str) -> dict[str, Any]:
    """What a token says about itself."""
    try:
        part = token.split(".")[1]
        found = json.loads(base64.urlsafe_b64decode(part + "=" * (-len(part) % 4)))
    except (ValueError, IndexError):
        return {}
    return found if isinstance(found, dict) else {}


def account_in(token: str) -> dict[str, Any]:
    about = claims_in(token).get(ABOUT)
    return about if isinstance(about, dict) else {}


# -- the sign-in on disk --


class Keeper:
    """The sign-in's file, and the only way to its access token."""

    def __init__(self, folder: str):
        self.path = os.path.join(folder, FILE)

    def read(self) -> dict[str, Any]:
        try:
            with open(self.path, encoding="utf-8") as handle:
                found = json.load(handle)
        except (OSError, ValueError):
            return {}
        return found if isinstance(found, dict) else {}

    def _save(self, record: dict[str, Any]) -> None:
        """Replace the file in one step, readable by the user only from its first byte on."""
        handle, draft = tempfile.mkstemp(dir=os.path.dirname(self.path), prefix=".new-")  # Mode 0600.
        try:
            with os.fdopen(handle, "w", encoding="utf-8") as out:
                json.dump(record, out, indent=1)
                out.flush()
                os.fsync(out.fileno())
            os.replace(draft, self.path)
        except BaseException:
            os.unlink(draft)
            raise

    @contextmanager
    def _alone(self) -> Iterator[None]:
        """One at a time, also beside ``callbar.py check``: a refresh token works only once."""
        handle = os.open(os.path.dirname(self.path), os.O_RDONLY)
        try:
            until = time.monotonic() + _LOCK_WAIT_S
            while True:
                try:
                    fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
                    break
                except BlockingIOError:
                    if time.monotonic() > until:
                        raise Problem("unreachable", "sign-in.json is in use") from None
                    time.sleep(0.05)
            yield
        finally:
            os.close(handle)  # This lets go of it.

    def token(self, turned_down: str = "") -> str:
        """An access token that works now. ``turned_down`` is one that OpenAI just didn't accept."""
        record = self.read()
        if not record:
            raise Problem("sign_in")
        if _fresh(record, turned_down):
            return str(record["access_token"])
        with self._alone():
            record = self.read()  # Somebody else may have renewed it in the meantime.
            if _fresh(record, turned_down):
                return str(record["access_token"])
            return self._renew(record, turned_down)

    def _renew(self, record: dict[str, Any], turned_down: str) -> str:
        old = str(record.get("refresh_token") or "")
        if not old:
            raise Problem("signed_out")
        try:
            answer = _trade({"grant_type": "refresh_token", "client_id": CLIENT_ID, "refresh_token": old})
        except Refused as exc:
            if exc.status < 500 and exc.code in _OVER:
                self._save({**record, "access_token": "", "refresh_token": "", "expires_at": 0})
                raise Problem("signed_out") from None
            problem = Problem("unreachable", str(exc))
        except Unreachable as exc:
            problem = Problem("unreachable", str(exc))
        else:
            record = {**record, **_tokens_in(answer, old)}
            self._save(record)
            return str(record["access_token"])
        # A hiccup on the way must not end a call while the old token has minutes left.
        if record.get("access_token") not in ("", turned_down) and _left(record) > 30:
            return str(record["access_token"])
        raise problem

    def take(self, answer: dict[str, Any]) -> None:
        """Keep a new sign-in, and end the one it replaces."""
        tokens = _tokens_in(answer)
        if not account_in(tokens["access_token"]).get("chatgpt_account_id"):
            _end(tokens["refresh_token"])
            raise Problem("sign_in_failed", "no ChatGPT account")
        email = str(claims_in(str(answer.get("id_token") or "")).get("email") or "")
        with self._alone():
            before = self.read().get("refresh_token")
            self._save({"about": "A ChatGPT sign-in. Never share this file.", "email": email, **tokens})
        if before:
            _end(str(before))

    def sign_out(self) -> Optional[bool]:
        """Forget the sign-in and have OpenAI end it. None when there was none, and False when
        OpenAI didn't confirm."""
        with self._alone():
            record = self.read()
            try:
                os.unlink(self.path)
            except FileNotFoundError:
                pass
        if not record:
            return None
        return not record.get("refresh_token") or _end(str(record["refresh_token"]))


def _end(refresh_token: str) -> bool:
    form = {"token": refresh_token, "token_type_hint": "refresh_token", "client_id": CLIENT_ID}
    kind = {"Content-Type": "application/json"}
    try:
        send(f"{ISSUER}/oauth/revoke", data=json.dumps(form).encode(), headers=kind, timeout=10)
    except (Refused, Unreachable):
        return False
    return True


def _left(record: dict[str, Any]) -> float:
    ends = record.get("expires_at")
    return ends - time.time() if isinstance(ends, (int, float)) else 0.0


def _fresh(record: dict[str, Any], turned_down: str) -> bool:
    token = record.get("access_token")
    return bool(token) and token != turned_down and _left(record) > _RENEW_BEFORE_S


def _tokens_in(answer: dict[str, Any], old_refresh: str = "") -> dict[str, Any]:
    """The part of a token answer that is kept, and only when it is whole."""
    access, refresh = answer.get("access_token"), answer.get("refresh_token") or old_refresh
    if not (isinstance(access, str) and access and isinstance(refresh, str) and refresh):
        raise Problem("sign_in_failed", "no usable answer")
    seconds = answer.get("expires_in")
    ends = time.time() + seconds if isinstance(seconds, (int, float)) else claims_in(access).get("exp")
    ends = float(ends) if isinstance(ends, (int, float)) else time.time() + 3600
    return {"access_token": access, "refresh_token": refresh, "expires_at": ends}


# -- signing in --


class _Listener(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


class SignIn:
    """One attempt: an address on this computer waits for what OpenAI's page sends back.

    ``page`` is to be opened in the browser. ``done`` is called from any thread with the problem
    or with None, and at most once.
    """

    def __init__(self, keeper: Keeper, words: dict[str, str], done: Callable[[Optional[Problem]], None]):
        self._keeper, self.words, self._done = keeper, words, done
        self._state, self._proof = secrets.token_hex(32), secrets.token_urlsafe(64)
        self._outcome: Optional[tuple[Optional[Problem]]] = None
        self._one = threading.Lock()
        self._server = self._listen()
        port = self._server.server_address[1]
        self.hosts = (f"127.0.0.1:{port}", f"localhost:{port}")
        self._back_to = f"http://127.0.0.1:{port}/auth/callback"
        digest = hashlib.sha256(self._proof.encode()).digest()
        self.page = f"{ISSUER}/oauth/authorize?" + urlencode({
            "response_type": "code",
            "client_id": CLIENT_ID,
            "redirect_uri": self._back_to,
            "scope": _SCOPES,
            "state": self._state,
            "code_challenge": base64.urlsafe_b64encode(digest).rstrip(b"=").decode(),
            "code_challenge_method": "S256",
            "id_token_add_organizations": "true",
            "codex_cli_simplified_flow": "true",
            "originator": APP,
            "prompt": "select_account",  # Or the page goes on with whoever is signed in there.
        })
        threading.Thread(target=self._server.serve_forever, args=(0.05,), daemon=True).start()
        self._later(_PAGE_FOR_S, self._expire)

    def _listen(self) -> _Listener:
        for port in PORTS:
            try:
                return _Listener(("127.0.0.1", port), _handler(self))
            except OSError:
                pass
        raise Problem("sign_in_ports")

    @staticmethod
    def _later(seconds: float, what: Callable[[], None]) -> None:
        timer = threading.Timer(seconds, what)
        timer.daemon = True
        timer.start()

    def _expire(self) -> None:
        with self._one:
            late = self._outcome is None
            if late:
                self._outcome = (Problem("sign_in_late"),)
        if late:
            self._done(Problem("sign_in_late"))
        self._close()

    def _close(self) -> None:
        """Doing it again is harmless."""
        self._server.shutdown()
        self._server.server_close()

    def cancel(self) -> None:
        with self._one:
            if self._outcome is None:
                self._outcome = (Problem("sign_in_late"),)
        self._close()

    def receive(self, query: dict[str, list[str]]) -> Optional[Problem]:
        """Finish with what the browser brought back. Strangers change nothing."""
        given = {name: values[0] for name, values in query.items()}
        if not hmac.compare_digest(given.get("state", "").encode(), self._state.encode()):
            return Problem("sign_in_late")
        with self._one:  # A reloaded page waits here and then sees how it ended.
            if self._outcome:
                return self._outcome[0]
            problem = self._finish(given)
            self._outcome = (problem,)
        self._done(problem)
        self._later(10, self._close)  # Long enough for a page that is loaded again.
        return problem

    def _finish(self, given: dict[str, str]) -> Optional[Problem]:
        try:
            if not given.get("code"):
                why = given.get("error_description") or given.get("error") or "no code"
                return Problem("sign_in_failed", why[:200])
            self._keeper.take(_trade({
                "grant_type": "authorization_code",
                "client_id": CLIENT_ID,
                "code": given["code"],
                "code_verifier": self._proof,
                "redirect_uri": self._back_to,
            }))  # fmt: skip
        except Problem as problem:
            return problem
        except (Refused, Unreachable) as exc:
            return Problem("sign_in_failed", str(exc))
        except OSError as exc:
            return Problem("sign_in_failed", str(exc.strerror))
        return None


_PAGE = """<!DOCTYPE html><html><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Callbar</title>
<style>:root {{ color-scheme: light dark }} body {{ margin: 0 auto; max-width: 32rem;
padding: 4rem 1.25rem; font: 16px/1.6 system-ui, sans-serif; word-break: keep-all }}</style>
<p>{said}</p></html>"""


def _handler(attempt: SignIn) -> type[BaseHTTPRequestHandler]:
    class Handler(BaseHTTPRequestHandler):
        timeout = 60

        def log_message(self, *args: Any) -> None:
            pass  # The address holds a code that works once.

        def do_GET(self) -> None:
            asked = urlsplit(self.path)
            if self.headers.get("Host") not in attempt.hosts or asked.path != "/auth/callback":
                self._reply(404, b"Not found", "text/plain")
                return
            problem, words = attempt.receive(parse_qs(asked.query)), attempt.words
            said = words[problem.code].format(problem.detail) if problem else words["signed_in_page"]
            page = _PAGE.format(said=html.escape(said.strip())).encode()
            self._reply(400 if problem else 200, page, "text/html; charset=utf-8")

        def _reply(self, code: int, body: bytes, kind: str) -> None:
            self.send_response(code)
            for name, value in (
                ("Content-Type", kind),
                ("Content-Length", str(len(body))),
                ("Cache-Control", "no-store"),
                ("Referrer-Policy", "no-referrer"),
                ("X-Content-Type-Options", "nosniff"),
                ("Content-Security-Policy",
                 "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'"),
            ):  # fmt: skip
                self.send_header(name, value)
            self.end_headers()
            self.wfile.write(body)

    return Handler
